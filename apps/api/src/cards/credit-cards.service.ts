import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BankAccount } from '../bank-accounts/bank-account.entity';
import { PlaidItem } from '../plaid/plaid-item.entity';
import { Transaction } from '../transactions/transaction.entity';
import { isCashFlowTx } from '../net-worth-goal/net-worth-history.math';
import { CreditCardDetail } from './credit-card-detail.entity';
import { CardProfile } from './card-profile.entity';
import type { CardProfileView, CardView, DebitView, LiabilitiesStatus, PlaidCardData } from './card-types';
import { MANUAL_FIELDS, mergePlaidData, mergeSnapshot } from './detail-merge';
import { validateDetailPatch, validateProfile } from './card-validation';
import { monthBounds } from '../common/dates/month-bounds';
import { NO_DOCUMENTS, type CardDocumentsSummary, type CardTermsInput, type CardTermsView } from './documents/document-types';
import { CardTerms } from './documents/card-terms.entity';
import { CardDocumentsService } from './documents/card-documents.service';
import { applyTermsToDetails } from './documents/terms-merge';
import { termsView } from './documents/terms-view';
import { AccountBalanceSnapshot } from '../bank-accounts/account-balance-snapshot.entity';
import { bucketMonths, monthKeys, rangeFor, type CardActivity } from './activity';
import { todayKey } from '../bank-accounts/balance-history.service';

export interface PlaidCardReport {
  plaidAccountId: string;
  data: PlaidCardData;
  status: LiabilitiesStatus;
}

const PROFILE_FIELDS = ['goal', 'annualFeeOk', 'creditScoreBand', 'monthlyDebtBudget', 'plannedPurchaseAmount', 'plannedPurchaseNote'] as const;

/* Postgres returns decimals as strings; sqlite as numbers. */
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

@Injectable()
export class CreditCardsService {
  constructor(
    @InjectRepository(CreditCardDetail) private details: Repository<CreditCardDetail>,
    @InjectRepository(CardProfile) private profiles: Repository<CardProfile>,
    @InjectRepository(BankAccount) private accounts: Repository<BankAccount>,
    @InjectRepository(PlaidItem) private items: Repository<PlaidItem>,
    @InjectRepository(Transaction) private transactions: Repository<Transaction>,
    /* Optional so the older tests that build the service by hand keep working. */
    @Optional() @InjectRepository(CardTerms) private terms?: Repository<CardTerms>,
    @Optional() private documents?: CardDocumentsService,
    @Optional() @InjectRepository(AccountBalanceSnapshot) private snapshots?: Repository<AccountBalanceSnapshot>,
  ) {}

  /** Months of spending / payments on a credit or checking account plus its daily balance
   *  snapshots — the chart on /cards. 404 unless the account is the caller's and a card. */
  async activityFor(userId: string, accountId: string, months: number, today: string = todayKey()): Promise<CardActivity> {
    const account = await this.accounts.findOneBy({ id: accountId, userId });
    if (!account || (account.accountType !== 'credit' && account.accountType !== 'checking')) throw new NotFoundException('Card not found');
    const kind = account.accountType as 'credit' | 'checking';
    const { from, to } = rangeFor(today, months);
    const rows = await this.transactions.createQueryBuilder('tx')
      .leftJoinAndSelect('tx.categoryRef', 'categoryRef')
      .where('tx.userId = :userId', { userId })
      .andWhere('tx.bankAccountId = :accountId', { accountId })
      .andWhere('tx.isSplitParent = :split', { split: false })
      .andWhere('tx.date >= :from AND tx.date <= :to', { from, to })
      .getMany();
    const counted = kind === 'checking'
      ? rows.filter((t) => isCashFlowTx({ date: t.date, amount: t.amount, debtId: t.debtId ?? null, categoryType: t.categoryRef?.type ?? null, accountType: 'checking' }))
      : rows;
    const snaps = this.snapshots
      ? await this.snapshots.find({ where: { bankAccountId: accountId }, order: { date: 'ASC' } })
      : [];
    const balances = snaps
      .filter((s) => s.date >= from && s.date <= to)
      .map((s) => ({ date: s.date, balance: kind === 'credit' ? Math.abs(Number(s.balance)) : Number(s.balance) }));
    const creditLimit = kind === 'credit' ? num((await this.ensureDetail(account)).creditLimit) : null;
    return {
      accountId,
      from,
      to,
      months: bucketMonths(counted.map((t) => ({ date: t.date, amount: Number(t.amount) })), monthKeys(from, to), kind),
      balances,
      creditLimit,
    };
  }

  async listForUser(userId: string): Promise<CardView[]> {
    const cards = await this.accounts.find({ where: { userId, accountType: 'credit' }, order: { createdAt: 'ASC' } });
    if (cards.length === 0) return [];
    const ids = cards.map((c) => c.id);
    const [items, termsRows, summaries] = await Promise.all([
      this.items.find({ where: { userId } }),
      this.terms ? this.terms.findBy({ bankAccountId: In(ids) }) : Promise.resolve([] as CardTerms[]),
      this.documents ? this.documents.summaryFor(ids) : Promise.resolve(new Map<string, CardDocumentsSummary>()),
    ]);
    const statusByItem = new Map(items.map((i) => [i.id, i.status]));
    const termsByCard = new Map(termsRows.map((t) => [t.bankAccountId, termsView(t)]));
    const views: CardView[] = [];
    for (const account of cards) {
      const detail = await this.ensureDetail(account);
      views.push(toView(account, detail, account.plaidItemId ? statusByItem.get(account.plaidItemId) ?? null : null, {
        terms: termsByCard.get(account.id) ?? null,
        documents: summaries.get(account.id) ?? NO_DOCUMENTS,
      }));
    }
    return views;
  }

  /* Checking accounts, shown as debit cards, with this month's spending. */
  async listDebitForUser(userId: string, now: Date = new Date()): Promise<DebitView[]> {
    const accounts = await this.accounts.find({ where: { userId, accountType: 'checking' }, order: { createdAt: 'ASC' } });
    if (accounts.length === 0) return [];
    const { start, end } = monthBounds(now);
    const rows = await this.transactions.createQueryBuilder('tx')
      .leftJoinAndSelect('tx.categoryRef', 'categoryRef')
      .where('tx.userId = :userId', { userId })
      .andWhere('tx.bankAccountId IN (:...ids)', { ids: accounts.map((a) => a.id) })
      .andWhere('tx.isSplitParent = :split', { split: false })
      .andWhere('tx.amount < 0')
      .andWhere('tx.date >= :start AND tx.date <= :end', { start, end })
      .getMany();
    const spent = new Map<string, number>();
    for (const t of rows) {
      if (!isCashFlowTx({ date: t.date, amount: t.amount, debtId: t.debtId ?? null, categoryType: t.categoryRef?.type ?? null, accountType: 'checking' })) continue;
      spent.set(t.bankAccountId, (spent.get(t.bankAccountId) ?? 0) + Math.abs(Number(t.amount)));
    }
    const items = await this.items.find({ where: { userId } });
    const statusByItem = new Map(items.map((i) => [i.id, i.status]));
    return accounts.map((a) => ({
      accountId: a.id,
      bankName: a.bankName,
      accountName: a.accountName,
      last4: a.last4 ?? null,
      balance: Number(a.balance),
      spentThisMonth: Math.round((spent.get(a.id) ?? 0) * 100) / 100,
      provider: a.provider === 'plaid' ? 'plaid' : 'manual',
      plaidItemStatus: a.plaidItemId ? statusByItem.get(a.plaidItemId) ?? null : null,
      closedOn: a.closedOn ?? null,
      closedSource: (a.closedSource as 'manual' | 'bank' | null) ?? null,
      missingFromBankSince: a.missingFromBankSince ?? null,
    }));
  }

  async updateDetail(userId: string, accountId: string, body: unknown): Promise<CardView> {
    const patch = validateDetailPatch(body);
    const account = await this.ownedCreditAccount(userId, accountId);
    const detail = await this.ensureDetail(account);
    const edited = new Set(detail.manualFields ?? []);
    for (const key of MANUAL_FIELDS) {
      if (!(key in patch)) continue;
      (detail as unknown as Record<string, unknown>)[key] = patch[key];
      edited.add(key);
    }
    detail.manualFields = [...edited];
    detail.manualEditedAt = new Date();
    await this.details.save(detail);
    return this.viewOf(account, detail);
  }

  async useBankData(userId: string, accountId: string): Promise<CardView> {
    const account = await this.ownedCreditAccount(userId, accountId);
    if (account.provider !== 'plaid') throw new BadRequestException('This card is not connected to a bank');
    const detail = await this.ensureDetail(account);
    detail.manualFields = [];
    detail.manualEditedAt = null;
    if (detail.plaidData) Object.assign(detail, mergePlaidData({ manualFields: [], manualEditedAt: null }, detail.plaidData).values);
    await this.details.save(detail);
    return this.viewOf(account, detail);
  }

  /* Called by PlaidService for each credit account on an Item. Unknown accounts, other
     users' accounts and non-credit accounts are skipped. */
  async applyPlaidReport(userId: string, report: PlaidCardReport): Promise<void> {
    const account = await this.accounts.findOneBy({ userId, plaidAccountId: report.plaidAccountId });
    if (!account || account.accountType !== 'credit') return;
    const detail = await this.ensureDetail(account);
    const merged = mergePlaidData({ manualFields: detail.manualFields ?? [], manualEditedAt: detail.manualEditedAt }, report.data);
    Object.assign(detail, merged.values);
    detail.manualFields = merged.manualFields;
    detail.plaidData = mergeSnapshot(detail.plaidData, report.data);
    detail.liabilitiesStatus = report.status;
    if (report.status === 'synced') detail.liabilitiesSyncedAt = new Date();
    await this.details.save(detail);
  }

  async getProfile(userId: string): Promise<CardProfileView | null> {
    const profile = await this.profiles.findOneBy({ userId });
    return profile ? profileView(profile) : null;
  }

  async saveProfile(userId: string, body: unknown): Promise<CardProfileView> {
    const input = validateProfile(body);
    const profile = (await this.profiles.findOneBy({ userId })) ?? this.profiles.create({ userId });
    for (const key of PROFILE_FIELDS) {
      if (key in input) (profile as unknown as Record<string, unknown>)[key] = input[key];
    }
    return profileView(await this.profiles.save(profile));
  }

  /** One card with its terms and documents summary. */
  async getCard(userId: string, accountId: string): Promise<CardView> {
    const account = await this.ownedCreditAccount(userId, accountId);
    return this.viewOf(account, await this.ensureDetail(account));
  }

  /** Confirmed or hand-typed terms change the detail row (limit, promo end, APRs on an
   *  unsynced card); every written field becomes manual. */
  async applyTerms(account: BankAccount, terms: CardTermsInput, today: string): Promise<void> {
    const detail = await this.ensureDetail(account);
    const { patch, manualFields } = applyTermsToDetails({ liabilitiesStatus: detail.liabilitiesStatus, manualFields: detail.manualFields ?? [] }, terms, today);
    if (Object.keys(patch).length === 0) return;
    Object.assign(detail, patch);
    detail.manualFields = manualFields;
    detail.manualEditedAt = new Date();
    await this.details.save(detail);
  }

  private async ownedCreditAccount(userId: string, accountId: string): Promise<BankAccount> {
    const account = await this.accounts.findOneBy({ id: accountId, userId });
    if (!account || account.accountType !== 'credit') throw new NotFoundException('Card not found');
    return account;
  }

  /* Lazily creates the detail row. Two requests can race to create it; the unique
     index on bankAccountId makes the loser fail, and it re-reads the winner's row. */
  private async ensureDetail(account: BankAccount): Promise<CreditCardDetail> {
    const existing = await this.details.findOneBy({ bankAccountId: account.id });
    if (existing) return existing;
    try {
      return await this.details.save(this.details.create({
        userId: account.userId,
        bankAccountId: account.id,
        liabilitiesStatus: account.provider === 'plaid' ? 'pending' : 'manual',
        manualFields: [],
      }));
    } catch (err) {
      const winner = await this.details.findOneBy({ bankAccountId: account.id });
      if (winner) return winner;
      throw err;
    }
  }

  private async viewOf(account: BankAccount, detail: CreditCardDetail): Promise<CardView> {
    const [item, termsRow, summaries] = await Promise.all([
      account.plaidItemId ? this.items.findOneBy({ id: account.plaidItemId }) : Promise.resolve(null),
      this.terms ? this.terms.findOneBy({ bankAccountId: account.id }) : Promise.resolve(null),
      this.documents ? this.documents.summaryFor([account.id]) : Promise.resolve(new Map<string, CardDocumentsSummary>()),
    ]);
    return toView(account, detail, item?.status ?? null, {
      terms: termsRow ? termsView(termsRow) : null,
      documents: summaries.get(account.id) ?? NO_DOCUMENTS,
    });
  }
}

type ViewExtras = { terms: CardTermsView | null; documents: CardDocumentsSummary };
const NO_EXTRAS: ViewExtras = { terms: null, documents: NO_DOCUMENTS };

function toView(account: BankAccount, d: CreditCardDetail, plaidItemStatus: string | null, extras: ViewExtras = NO_EXTRAS): CardView {
  return {
    accountId: account.id,
    bankName: account.bankName,
    accountName: account.accountName,
    last4: account.last4 ?? null,
    // Plaid reports amount owed as a positive `current`; negative means overpaid, not debt.
    // Manual accounts may have owed amounts typed as negatives.
    balance: account.provider === 'plaid' ? Math.max(0, Number(account.balance)) : Math.abs(Number(account.balance)),
    provider: account.provider === 'plaid' ? 'plaid' : 'manual',
    plaidItemId: account.plaidItemId ?? null,
    plaidItemStatus,
    closedOn: account.closedOn ?? null,
    closedSource: (account.closedSource as 'manual' | 'bank' | null) ?? null,
    missingFromBankSince: account.missingFromBankSince ?? null,
    creditLimit: num(d.creditLimit),
    officialName: d.officialName,
    aprs: d.aprs ?? [],
    lastStatementBalance: num(d.lastStatementBalance),
    lastStatementDate: d.lastStatementDate,
    minimumPayment: num(d.minimumPayment),
    nextPaymentDueDate: d.nextPaymentDueDate,
    lastPaymentAmount: num(d.lastPaymentAmount),
    lastPaymentDate: d.lastPaymentDate,
    isOverdue: d.isOverdue,
    promoAprEndsOn: d.promoAprEndsOn,
    rewardsBalance: num(d.rewardsBalance),
    liabilitiesStatus: d.liabilitiesStatus,
    manualFields: d.manualFields ?? [],
    liabilitiesSyncedAt: d.liabilitiesSyncedAt ? new Date(d.liabilitiesSyncedAt).toISOString() : null,
    hasBankData: d.plaidData !== null && d.plaidData !== undefined,
    terms: extras.terms,
    documents: extras.documents,
  };
}

function profileView(p: CardProfile): CardProfileView {
  return {
    goal: p.goal ?? null,
    annualFeeOk: p.annualFeeOk ?? null,
    creditScoreBand: p.creditScoreBand ?? null,
    monthlyDebtBudget: num(p.monthlyDebtBudget),
    plannedPurchaseAmount: num(p.plannedPurchaseAmount),
    plannedPurchaseNote: p.plannedPurchaseNote ?? null,
    creditScore: p.creditScore ?? null,
    creditScoreSource: p.creditScoreSource ?? null,
    creditScoreAsOf: p.creditScoreAsOf ?? null,
  };
}
