import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { CardView } from '../card-types';
import { CardProfile } from '../card-profile.entity';
import { CreditCardsService } from '../credit-cards.service';
import { CardDocument } from './card-document.entity';
import { CardDocumentsService } from './card-documents.service';
import { CardTerms } from './card-terms.entity';
import type { CardTermsInput, CardTermsView, CreditScoreTerm } from './document-types';
import { mergeTerms, presentFields, scoreBand } from './terms-merge';
import { validateChoiceCategory, validateConfirmBody, validateTermsInput } from './terms-validation';

const today = () => new Date().toISOString().slice(0, 10);
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/* A card's terms: written only by a confirmed extraction or a hand edit. */
@Injectable()
export class CardTermsService {
  constructor(
    @InjectRepository(CardTerms) private terms: Repository<CardTerms>,
    @InjectRepository(CardDocument) private docs: Repository<CardDocument>,
    @InjectRepository(CardProfile) private profiles: Repository<CardProfile>,
    private documents: CardDocumentsService,
    private cards: CreditCardsService,
  ) {}

  async get(userId: string, accountId: string): Promise<CardTermsView | null> {
    await this.documents.ownCard(userId, accountId);
    const row = await this.terms.findOneBy({ bankAccountId: accountId, userId });
    return row ? termsView(row) : null;
  }

  /** Hand-typed terms: every field given becomes manual. */
  async put(userId: string, accountId: string, body: unknown): Promise<CardView> {
    const input = validateTermsInput(body);
    const account = await this.documents.ownCard(userId, accountId);
    const existing = await this.terms.findOneBy({ bankAccountId: accountId, userId });
    const { next, manualFields } = mergeTerms(existing ? termsView(existing) : null, input, presentFields(input));
    await this.save(userId, accountId, existing, next, manualFields, null);
    await this.cards.applyTerms(account, next, today());
    return this.cards.getCard(userId, accountId);
  }

  async setChoiceCategory(userId: string, accountId: string, body: unknown): Promise<CardView> {
    const choice = validateChoiceCategory(body);
    await this.documents.ownCard(userId, accountId);
    const row = await this.terms.findOneBy({ bankAccountId: accountId, userId });
    const tiers = row?.rewards?.tiers.filter((t) => t.choice) ?? [];
    if (tiers.length === 0) throw new BadRequestException("This card's rewards have no category you pick");
    if (!tiers.some((t) => t.categories.length === 0 || t.categories.includes(choice.category))) {
      throw new BadRequestException(`${choice.category} is not one of this card's choice categories`);
    }
    row!.choiceCategory = choice;
    await this.terms.save(row!);
    return this.cards.getCard(userId, accountId);
  }

  /** The owner confirmed what a document says: fold it onto the card. */
  async confirm(userId: string, accountId: string, documentId: string, body: unknown): Promise<CardView> {
    const input = validateConfirmBody(body);
    const account = await this.documents.ownCard(userId, accountId);
    const doc = await this.documents.own(userId, documentId);
    if (doc.bankAccountId !== accountId) throw new NotFoundException('Document not found');
    const view = this.documents.toView(doc);
    if (view.extractionStatus !== 'done' || !doc.extracted) throw new ConflictException('This document has not been read yet');

    const incoming: CardTermsInput = input.terms ?? doc.extracted.terms;
    const score: CreditScoreTerm | null = input.creditScore === undefined ? doc.extracted.creditScore : input.creditScore;
    const existing = await this.terms.findOneBy({ bankAccountId: accountId, userId });
    const { next, manualFields } = mergeTerms(existing ? termsView(existing) : null, incoming, input.editedFields);
    next.termsAsOf = latest(existing?.termsAsOf ?? null, incoming.termsAsOf, doc.extracted.termsAsOf);
    await this.save(userId, accountId, existing, next, manualFields, documentId);
    await this.cards.applyTerms(account, next, today());

    if (score) {
      const profile = (await this.profiles.findOneBy({ userId })) ?? this.profiles.create({ userId });
      profile.creditScore = score.score;
      profile.creditScoreSource = score.source;
      profile.creditScoreAsOf = score.asOf;
      profile.creditScoreBand = scoreBand(score.score);
      await this.profiles.save(profile);
    }

    await this.docs.update({ id: doc.id }, {
      extracted: null,
      ...(input.kind ? { kind: input.kind } : doc.kind === 'other' && doc.extracted.kind !== 'other' ? { kind: doc.extracted.kind } : {}),
      ...(doc.termsAsOf ? {} : { termsAsOf: doc.extracted.termsAsOf }),
    });
    return this.cards.getCard(userId, accountId);
  }

  /** One `find` for a list of cards (the card list reads terms without a query per card). */
  async viewsFor(accountIds: string[]): Promise<Map<string, CardTermsView>> {
    if (accountIds.length === 0) return new Map();
    const rows = await this.terms.findBy({ bankAccountId: In(accountIds) });
    return new Map(rows.map((r) => [r.bankAccountId, termsView(r)]));
  }

  private async save(userId: string, accountId: string, existing: CardTerms | null, next: CardTermsInput, manualFields: string[], documentId: string | null): Promise<CardTerms> {
    const row = existing ?? this.terms.create({ userId, bankAccountId: accountId, sourceDocumentIds: [], manualFields: [], choiceCategory: null });
    row.productName = next.productName;
    row.network = next.network;
    row.creditLine = next.creditLine;
    row.cashCreditLine = next.cashCreditLine;
    row.rates = next.rates;
    row.fees = next.fees;
    row.rewards = next.rewards;
    row.benefits = next.benefits;
    row.gracePeriodDays = next.gracePeriodDays;
    row.termsAsOf = next.termsAsOf;
    row.manualFields = manualFields;
    if (documentId && !row.sourceDocumentIds.includes(documentId)) row.sourceDocumentIds = [...row.sourceDocumentIds, documentId];
    return this.terms.save(row);
  }
}

function latest(...dates: (string | null)[]): string | null {
  return dates.reduce<string | null>((best, d) => (d && (!best || d > best) ? d : best), null);
}

export function termsView(row: CardTerms): CardTermsView {
  return {
    productName: row.productName ?? null,
    network: row.network ?? null,
    creditLine: num(row.creditLine),
    cashCreditLine: num(row.cashCreditLine),
    rates: row.rates ?? [],
    fees: row.fees ?? [],
    rewards: row.rewards ?? null,
    benefits: row.benefits ?? [],
    gracePeriodDays: row.gracePeriodDays ?? null,
    termsAsOf: row.termsAsOf ?? null,
    choiceCategory: row.choiceCategory ?? null,
    sourceDocumentIds: row.sourceDocumentIds ?? [],
    manualFields: row.manualFields ?? [],
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : new Date(row.updatedAt).toISOString(),
  };
}
