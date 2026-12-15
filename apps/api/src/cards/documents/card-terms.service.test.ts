import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { User } from '../../users/user.entity';
import { BankAccount } from '../../bank-accounts/bank-account.entity';
import { PlaidItem } from '../../plaid/plaid-item.entity';
import { CreditCardDetail } from '../credit-card-detail.entity';
import { CardProfile } from '../card-profile.entity';
import { CreditCardsService } from '../credit-cards.service';
import { CardDocument } from './card-document.entity';
import { CardTerms } from './card-terms.entity';
import { CardDocumentsService } from './card-documents.service';
import { CardTermsService } from './card-terms.service';
import { parseExtraction } from './extraction.parse';

const extracted = parseExtraction(readFileSync(join(__dirname, 'fixtures', 'welcome-kit.extracted.json'), 'utf8'), '2026-12-15');

describe('CardTermsService', () => {
  let ds: DataSource;
  let cards: CreditCardsService;
  let documents: CardDocumentsService;
  let service: CardTermsService;
  let u1: string; let u2: string; let card: string; let otherCard: string; let docId: string;

  const doc = async (userId: string, accountId: string, status = 'done') => {
    const repo = ds.getRepository(CardDocument);
    const row = await repo.save(repo.create({
      userId, bankAccountId: accountId, kind: 'other', fileName: 'kit.pdf', mimeType: 'application/pdf', byteSize: 10, pageCount: 1,
      extractionStatus: status, extracted: status === 'done' ? extracted : null, digest: extracted.digest,
    } as any));
    return (row as any).id as string;
  };

  beforeEach(async () => {
    ds = new DataSource({
      type: 'better-sqlite3', database: ':memory:', dropSchema: true,
      entities: [User, BankAccount, PlaidItem, CreditCardDetail, CardProfile, CardDocument, CardTerms], synchronize: true,
    });
    await ds.initialize();
    const users = ds.getRepository(User);
    u1 = (await users.save(users.create({ email: 'a@example.com', name: 'A', plan: 'pro' } as any)) as any).id;
    u2 = (await users.save(users.create({ email: 'b@example.com', name: 'B', plan: 'pro' } as any)) as any).id;
    const accounts = ds.getRepository(BankAccount);
    const mk = async (userId: string) =>
      (await accounts.save(accounts.create({ userId, bankName: 'Bank of America', accountName: 'Cash Rewards', accountType: 'credit', balance: 0, currency: 'USD', color: '#000', provider: 'manual' } as any)) as any).id;
    card = await mk(u1); otherCard = await mk(u2);
    documents = new CardDocumentsService(ds.getRepository(CardDocument), accounts, ds);
    cards = new CreditCardsService(
      ds.getRepository(CreditCardDetail), ds.getRepository(CardProfile), accounts, ds.getRepository(PlaidItem),
      {} as any, ds.getRepository(CardTerms), documents,
    );
    service = new CardTermsService(ds.getRepository(CardTerms), ds.getRepository(CardDocument), ds.getRepository(CardProfile), documents, cards);
    docId = await doc(u1, card);
  });

  it('confirm writes terms, details, the score band and clears extracted', async () => {
    const view = await service.confirm(u1, card, docId, {});
    expect(view.terms?.productName).toBe('Customized Cash Rewards');
    expect(view.terms?.rates).toHaveLength(5);
    expect(view.terms?.rates[0].intro?.endsOn).toBe('2028-03-31');
    expect(view.terms?.sourceDocumentIds).toEqual([docId]);
    expect(view.terms?.manualFields).toEqual([]);
    expect(view.terms?.termsAsOf).toBe('2026-11-26');
    expect(view.creditLimit).toBe(6000);
    expect(view.promoAprEndsOn).toBe('2028-03-31');
    expect(view.aprs.map((a) => a.type)).toEqual(['purchase', 'balance_transfer', 'cash_advance', 'special']);
    expect(view.manualFields.sort()).toEqual(['aprs', 'creditLimit', 'promoAprEndsOn']);
    expect(view.documents).toMatchObject({ count: 1, latestKind: 'welcome_kit' });
    const profile = await cards.getProfile(u1);
    expect(profile).toMatchObject({ creditScore: 712, creditScoreSource: 'experian', creditScoreAsOf: '2026-11-26', creditScoreBand: '670-739' });
    const row = await ds.getRepository(CardDocument).findOneByOrFail({ id: docId });
    expect(row.extracted).toBeNull();
    expect(row.kind).toBe('welcome_kit');
    expect(row.digest?.length).toBeGreaterThan(0);
  });

  it('confirm with edited terms marks them manual and a later confirm keeps them', async () => {
    const edited = { ...extracted.terms, gracePeriodDays: 21 };
    const first = await service.confirm(u1, card, docId, { terms: edited, editedFields: ['gracePeriodDays'] });
    expect(first.terms?.gracePeriodDays).toBe(21);
    expect(first.terms?.manualFields).toEqual(['gracePeriodDays']);
    const second = await doc(u1, card);
    const next = await service.confirm(u1, card, second, {});
    expect(next.terms?.gracePeriodDays).toBe(21);
    expect(next.terms?.sourceDocumentIds).toEqual([docId, second]);
  });

  it('confirm refuses a document that is still pending with 409', async () => {
    const pending = await doc(u1, card, 'pending');
    await expect(service.confirm(u1, card, pending, {})).rejects.toBeInstanceOf(ConflictException);
  });

  it("confirm on another user's card is 404", async () => {
    await expect(service.confirm(u2, card, docId, {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.confirm(u2, otherCard, docId, {})).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.confirm(u1, otherCard, docId, {})).rejects.toBeInstanceOf(NotFoundException);
    expect(await service.get(u1, card)).toBeNull();
  });

  it('put marks every given field manual', async () => {
    const view = await service.put(u1, card, { productName: 'Cash Rewards', creditLine: 6500, rates: [{ kind: 'purchase', apr: 22.99, variable: true }] });
    expect(view.terms?.manualFields.sort()).toEqual(['creditLine', 'productName', 'rates']);
    expect(view.creditLimit).toBe(6500);
    expect(view.aprs).toEqual([{ type: 'purchase', percentage: 22.99, balanceSubjectTo: null, interestCharged: null }]);
    await expect(service.put(u2, card, { productName: 'x' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('put is the owner\'s word: an empty fees list clears the fees and a null credit line clears it', async () => {
    await service.confirm(u1, card, docId, {});
    expect((await service.get(u1, card))?.fees.length).toBeGreaterThan(0);
    const view = await service.put(u1, card, { fees: [], creditLine: null, rates: [{ kind: 'purchase', apr: 22.99, variable: true }] });
    expect(view.terms?.fees).toEqual([]);
    expect(view.terms?.creditLine).toBeNull();
    expect(view.terms?.rates.map((r) => r.apr)).toEqual([22.99]);
  });

  it('setChoiceCategory refuses a card without a choice tier and accepts one of the tier\'s options', async () => {
    await expect(service.setChoiceCategory(u1, card, { category: 'gas' })).rejects.toBeInstanceOf(BadRequestException);
    await service.confirm(u1, card, docId, {});
    await expect(service.setChoiceCategory(u1, card, { category: 'groceries' })).rejects.toBeInstanceOf(BadRequestException);
    const view = await service.setChoiceCategory(u1, card, { category: 'online_retail', setOn: '2026-12-01' });
    expect(view.terms?.choiceCategory).toEqual({ category: 'online_retail', setOn: '2026-12-01' });
  });

  it('listForUser carries terms and the documents summary', async () => {
    await service.confirm(u1, card, docId, {});
    const list = await cards.listForUser(u1);
    expect(list).toHaveLength(1);
    expect(list[0].terms?.productName).toBe('Customized Cash Rewards');
    expect(list[0].documents.count).toBe(1);
    const other = await cards.listForUser(u2);
    expect(other[0].terms).toBeNull();
    expect(other[0].documents).toEqual({ count: 0, latestKind: null, latestAt: null });
  });
});
