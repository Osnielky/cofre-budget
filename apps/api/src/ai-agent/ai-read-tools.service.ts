import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { isClosed } from '../bank-accounts/closure';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Transaction } from '../transactions/transaction.entity';
import { TransactionsService } from '../transactions/transactions.service';
import { CategoriesService } from '../categories/categories.service';
import { BudgetsService } from '../budgets/budgets.service';
import { NetWorthGoalService } from '../net-worth-goal/net-worth-goal.service';
import { BankAccountsService } from '../bank-accounts/bank-accounts.service';
import { DebtsService } from '../debts/debts.service';
import { TRACKING_TYPES } from '../bank-accounts/account-types';
import { computeSavingsTrend } from './ai-savings-trend.math';
import { computeSafeToSpend } from './ai-safe-to-spend.math';
import type { SavingsTrendWidgetData, SafeToSpendWidgetData } from './ai-message.entity';
import { ProjectsService } from '../projects/projects.service';
import { CreditCardsService } from '../cards/credit-cards.service';
import { summarizeCreditCards, type AiCreditCardsSummary } from './ai-credit-cards.summary';
import { monthKeyOf, type SnapshotInput } from './ai-snapshot';
import { CardDocumentsService } from '../cards/documents/card-documents.service';
import { REWARD_CATEGORIES, type CardTermsView, type DigestSection, type DocumentKind, type RewardCategory } from '../cards/documents/document-types';
import { rewardCategoryOf } from '../cards/math/reward-categories';
import { bestCardFor, capHeadroom, type CardRanking } from '../cards/math/rewards.math';
import { deadlines, type Deadline } from '../cards/math/deadlines.math';
import { costOf, type Cost, type CostKind } from '../cards/math/cost.math';
import { quarterOf } from '../cards/math/periods';

/** Today as YYYY-MM-DD in the server's zone (the ledger's dates are plain days). */
export function localDate(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export interface CardHeadroom { accountId: string; name: string; cap: number; spent: number; left: number; resetsOn: string }
export interface BestCardAnswer { category: RewardCategory; from: 'category' | 'merchant' | 'default'; ranked: CardRanking[]; headroom: CardHeadroom[] }
export interface CardDeadline { accountId: string; name: string; deadline: Deadline }
export type CardDocumentDigest = { kind: DocumentKind; termsAsOf: string | null; digest: DigestSection[]; text: string | null } | { error: 'not_found' };

/* The text layer rides along with a named section only while it is short enough to be
   one tool result, never the whole 30-page kit. */
const MAX_INLINE_TEXT = 6000;

export interface GetTransactionsArgs {
  startDate?: string;
  endDate?: string;
  categoryId?: string;
  uncategorizedOnly?: boolean;
  merchant?: string;
  accountId?: string;
  /** Also return brokerage buys / sells. Off by default: a trade moves money between the
      cash and the holdings of one investment account, so it is neither income nor spending. */
  includeTrades?: boolean;
  limit?: number;
}

/** Plaid Investments rows carry `plaidCategory = [type, subtype]`; `buy` / `sell` is a trade
    (same rule as the web's lib/transactions/trades.ts). The column is a simple-array, i.e. a
    comma-joined string, so the type is the text before the first comma. */
export const NOT_A_TRADE_SQL = "(tx.plaidCategory IS NULL OR NOT (tx.plaidCategory LIKE 'buy,%' OR tx.plaidCategory LIKE 'sell,%' OR tx.plaidCategory IN ('buy', 'sell')))";

function currentMonthKey(): string {
  return monthKeyOf(new Date());
}

function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
}

export interface SpendingSummaryArgs {
  startDate: string;
  endDate: string;
  groupBy: 'category' | 'merchant' | 'month';
}

export interface SpendingGroup { name: string; total: number; count: number }

/** Groups past this many are folded into one "Other (N more)" row. */
const MAX_GROUPS = 25;

const round2 = (n: number) => +n.toFixed(2);

@Injectable()
export class AiReadToolsService {
  constructor(
    @InjectRepository(Transaction) private txRepo: Repository<Transaction>,
    private transactions: TransactionsService,
    private categories: CategoriesService,
    private budgets: BudgetsService,
    private netWorthGoal: NetWorthGoalService,
    private bankAccounts: BankAccountsService,
    private debts: DebtsService,
    private creditCards: CreditCardsService,
    private projects: ProjectsService,
    @Optional() private cardDocuments?: CardDocumentsService,
  ) {}

  async getTransactions(userId: string, args: GetTransactionsArgs) {
    const qb = this.txRepo.createQueryBuilder('tx')
      .leftJoinAndSelect('tx.categoryRef', 'categoryRef')
      .leftJoinAndSelect('tx.bankAccount', 'bankAccount')
      .leftJoinAndSelect('tx.projectCategoryRef', 'projectCategoryRef')
      .where('tx.userId = :userId', { userId })
      .andWhere('tx.isSplitParent = false')
      .orderBy('tx.date', 'DESC')
      .limit(Math.min(args.limit ?? 100, 500));

    if (args.startDate) qb.andWhere('tx.date >= :start', { start: args.startDate });
    if (args.endDate) qb.andWhere('tx.date <= :end', { end: args.endDate });
    if (args.categoryId) qb.andWhere('tx.categoryId = :categoryId', { categoryId: args.categoryId });
    // Tracking accounts (investment, mortgage, other assets/liabilities) are net-worth only;
    // their internal movements never need a category, so don't offer them for review.
    // A row linked to a project or a debt is categorized by that link (the app's own
    // convention: such rows carry categoryId = null), so it is not "uncategorized".
    if (args.uncategorizedOnly) qb.andWhere('tx.categoryId IS NULL AND tx.projectId IS NULL AND tx.debtId IS NULL AND (bankAccount.accountType IS NULL OR bankAccount.accountType NOT IN (:...tracking))', { tracking: ['investment', 'mortgage', 'other_asset', 'other_liability'] });
    if (args.accountId) qb.andWhere('tx.bankAccountId = :accountId', { accountId: args.accountId });
    if (!args.includeTrades) qb.andWhere(NOT_A_TRADE_SQL);
    if (args.merchant) qb.andWhere('(tx.merchantName ILIKE :m OR tx.name ILIKE :m)', { m: `%${args.merchant}%` });

    const rows = await qb.getMany();
    return rows.map((t) => ({
      id: t.id, date: t.date, name: t.name, merchantName: t.merchantName ?? null,
      amount: Number(t.amount), categoryId: t.categoryId ?? null, category: t.categoryRef?.name ?? null,
      accountId: t.bankAccountId ?? null, account: t.bankAccount?.accountName ?? null,
      projectId: t.projectId ?? null, projectCategory: t.projectCategoryRef?.name ?? null,
      debtId: t.debtId ?? null,
      ...(t.plaidCategory?.length && ['buy', 'sell'].includes(t.plaidCategory[0]) ? { trade: `${t.plaidCategory[0]}${t.plaidCategory[1] && t.plaidCategory[1] !== t.plaidCategory[0] ? ` (${t.plaidCategory[1]})` : ''}` } : {}),
    }));
  }

  /** Cash-flow rows in a date range: the dashboard's `inCashFlow` rule (no transfer / savings
   *  categories, no debt payments, no tracking accounts) plus no split parents and no trades. */
  private cashFlowRows(userId: string, startDate: string, endDate: string, bankAccountId?: string) {
    const qb = this.txRepo.createQueryBuilder('tx')
      .leftJoin('tx.categoryRef', 'cat')
      .leftJoin('tx.bankAccount', 'ba')
      .select(['tx.amount', 'tx.date', 'tx.name', 'tx.merchantName'])
      .addSelect('cat.name', 'categoryName')
      .where('tx.userId = :userId', { userId })
      .andWhere('tx.isSplitParent = false')
      .andWhere('tx.date >= :start AND tx.date <= :end', { start: startDate, end: endDate })
      .andWhere("(cat.type IS NULL OR cat.type NOT IN ('transfer', 'savings'))")
      .andWhere('tx.debtId IS NULL')
      .andWhere('(ba.accountType IS NULL OR ba.accountType NOT IN (:...tracking))', { tracking: [...TRACKING_TYPES] })
      .andWhere(NOT_A_TRADE_SQL);
    if (bankAccountId) qb.andWhere('tx.bankAccountId = :bankAccountId', { bankAccountId });
    return qb.getRawMany<{ tx_amount: string; tx_date: string; tx_name: string; tx_merchantName: string | null; categoryName: string | null }>();
  }

  /** Spending in a period, grouped — one small answer to "where does my money go" instead
   *  of a hundred raw rows. Only money out; income and refunds are left out. */
  async getSpendingSummary(userId: string, args: SpendingSummaryArgs) {
    const rows = await this.cashFlowRows(userId, args.startDate, args.endDate);
    const groups = new Map<string, SpendingGroup>();
    let total = 0;
    for (const r of rows) {
      const amount = Number(r.tx_amount);
      if (!(amount < 0)) continue;
      const name = args.groupBy === 'category' ? (r.categoryName ?? 'Uncategorized')
        : args.groupBy === 'merchant' ? (r.tx_merchantName || r.tx_name)
          : String(r.tx_date).slice(0, 7);
      const g = groups.get(name) ?? { name, total: 0, count: 0 };
      g.total += -amount;
      g.count += 1;
      groups.set(name, g);
      total += -amount;
    }
    let list = [...groups.values()].map((g) => ({ ...g, total: round2(g.total) }));
    list.sort(args.groupBy === 'month' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.total - a.total);
    if (list.length > MAX_GROUPS + 1) {
      const rest = list.slice(MAX_GROUPS);
      list = [...list.slice(0, MAX_GROUPS), {
        name: `Other (${rest.length} more)`,
        total: round2(rest.reduce((s, g) => s + g.total, 0)),
        count: rest.reduce((s, g) => s + g.count, 0),
      }];
    }
    return { period: { startDate: args.startDate, endDate: args.endDate }, groupBy: args.groupBy, total: round2(total), groups: list };
  }

  /** Everything the per-turn snapshot (ai-snapshot.ts) words for the model. Each part is
   *  gathered on its own so one failing lookup never blocks the chat. */
  async getSnapshot(userId: string, focusMonth: string | null): Promise<SnapshotInput> {
    const today = new Date();
    const month = focusMonth ?? monthKeyOf(today);
    const settle = async <T,>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

    const [accounts, categories, goal, budgets, rows] = await Promise.all([
      settle(this.bankAccounts.findAllByUser(userId, { includeClosed: true }), []),
      settle(this.categories.findAllByUser(userId), []),
      settle(this.netWorthGoal.get(userId).then((g) => ({ current: Number(g.current), target: Number(g.target), projectedDate: g.projectedDate ?? null })), null),
      settle(this.budgets.findWithSpent(userId, month), []),
      settle(this.cashFlowRows(userId, `${month}-01`, lastDayOf(month)), null),
    ]);

    let income = 0;
    let spending = 0;
    for (const r of rows ?? []) {
      const amount = Number(r.tx_amount);
      if (amount > 0) income += amount; else spending -= amount;
    }
    const spendingBudgets = budgets.filter((b) => b.category?.type !== 'income' && !b.projectCategoryId);

    return {
      today,
      focusMonth,
      accounts: accounts.filter((a) => !isClosed(a)).map((a) => ({ name: a.accountName, type: a.accountType, balance: Number(a.balance) })),
      closedAccounts: accounts.filter((a) => isClosed(a)).map((a) => ({ name: a.accountName, closedOn: a.closedOn! })),
      netWorth: goal,
      month: rows ? {
        key: month, income: round2(income), spending: round2(spending),
        budgeted: round2(spendingBudgets.reduce((s, b) => s + Number(b.amount), 0)),
        budgetSpent: round2(spendingBudgets.reduce((s, b) => s + Number(b.spent ?? 0), 0)),
      } : null,
      categories: categories.map((c) => ({ name: c.name, type: c.type })),
    };
  }

  /** Projects (side ventures, flips, businesses) with the categories each one accepts. */
  async getProjects(userId: string) {
    const rows = await this.projects.findAllByUser(userId);
    return rows.map((p) => ({
      id: p.id, name: p.name, type: p.type, icon: p.icon, status: p.status,
      closed: p.status !== 'active',
      expenses: p.expenses, income: p.income, transactionCount: p.txCount,
      categories: p.categories.map((c) => ({ id: c.id, name: c.name, type: c.type, description: c.description ?? null })),
    }));
  }

  async getCategories(userId: string) {
    const rows = await this.categories.findAllByUser(userId);
    return rows.map((c) => ({ id: c.id, name: c.name, type: c.type, wantNeed: c.wantNeed }));
  }

  async getBudgets(userId: string, args: { month?: string }) {
    const rows = await this.budgets.findWithSpent(userId, args.month ?? currentMonthKey());
    return rows.map((b) => ({
      id: b.id, categoryId: b.categoryId, category: b.category?.name ?? null,
      amount: Number(b.amount), spent: b.spent, remaining: b.remaining, percentage: b.percentage,
    }));
  }

  getNetWorthSummary(userId: string) {
    return this.netWorthGoal.get(userId);
  }

  /** Open accounts with balances, plus the ones the user closed (with the close date) —
   *  a closed card still has history but never counts toward utilization or net worth. */
  async getAccounts(userId: string) {
    const rows = await this.bankAccounts.findAllByUser(userId, { includeClosed: true });
    return {
      open: rows.filter((a) => !isClosed(a)).map((a) => ({ id: a.id, name: a.accountName, type: a.accountType, balance: Number(a.balance) })),
      closed: rows.filter((a) => isClosed(a)).map((a) => ({ id: a.id, name: a.accountName, type: a.accountType, closedOn: a.closedOn!, source: a.closedSource ?? null })),
    };
  }

  /** The user's open credit cards — `listForUser` returns closed ones too (the Cards page
   *  folds them), but a closed card never counts toward utilization and is never recommended. */
  private async openCards(userId: string) {
    const cards = await this.creditCards.listForUser(userId);
    return cards.filter((c) => !isClosed(c));
  }

  async getCreditCards(userId: string): Promise<AiCreditCardsSummary> {
    const [cards, profile] = await Promise.all([this.openCards(userId), this.creditCards.getProfile(userId)]);
    return summarizeCreditCards(cards, profile);
  }

  /* ---- Card terms (the owner's own cards; math in cards/math, never in the model) ---- */

  private async cardsWithNames(userId: string): Promise<{ accountId: string; name: string; terms: CardTermsView | null }[]> {
    const cards = await this.openCards(userId);
    return cards.map((c) => ({ accountId: c.accountId, name: c.officialName ?? c.accountName, terms: c.terms ?? null }));
  }

  /** Which card to use for a category (or a merchant, resolved through the ledger's newest
   *  matching row), with the bonus-rate room left this quarter on each capped card. */
  async getBestCardFor(userId: string, args: { category?: string; merchant?: string }, today: string = localDate()): Promise<BestCardAnswer> {
    let category: RewardCategory = 'other';
    let from: BestCardAnswer['from'] = 'default';
    if (args.category && (REWARD_CATEGORIES as readonly string[]).includes(args.category)) {
      category = args.category as RewardCategory;
      from = 'category';
    } else if (args.merchant?.trim()) {
      const m = `%${args.merchant.trim().toLowerCase()}%`;
      const row = await this.txRepo.createQueryBuilder('tx')
        .leftJoinAndSelect('tx.categoryRef', 'categoryRef')
        .where('tx.userId = :userId', { userId })
        .andWhere('(LOWER(tx.merchantName) LIKE :m OR LOWER(tx.name) LIKE :m)', { m })
        .orderBy('tx.date', 'DESC')
        .getOne();
      if (row) {
        category = row.categoryRef ? rewardCategoryOf(row.categoryRef.name) : 'other';
        from = 'merchant';
      }
    }

    const cards = await this.cardsWithNames(userId);
    const ranked = bestCardFor(cards, category, today);
    const quarter = quarterOf(today);
    const headroom: CardHeadroom[] = [];
    for (const card of cards) {
      const tiers = card.terms?.rewards?.tiers ?? [];
      if (!card.terms || !tiers.some((t) => t.cap)) continue;
      const rows = await this.cashFlowRows(userId, quarter.start, quarter.end, card.accountId);
      const spend: Partial<Record<RewardCategory, number>> = {};
      for (const r of rows) {
        const amount = Number(r.tx_amount);
        if (amount >= 0) continue;
        const key = rewardCategoryOf(r.categoryName ?? '');
        spend[key] = (spend[key] ?? 0) + Math.abs(amount);
      }
      const chosen = card.terms.choiceCategory?.category ?? null;
      const spentByTier = tiers.map((t) => t.categories
        .filter((c) => (t.choice ? c === chosen : true))
        .reduce((sum, c) => sum + (spend[c] ?? 0), 0));
      const seen = new Set<string>();
      for (const room of capHeadroom(card.terms, spentByTier, today)) {
        const key = `${room.cap}|${room.spent}|${room.resetsOn}`;
        if (seen.has(key)) continue;
        seen.add(key);
        headroom.push({ accountId: card.accountId, name: card.name, cap: room.cap, spent: room.spent, left: room.left, resetsOn: room.resetsOn });
      }
    }
    return { category, from, ranked, headroom };
  }

  /** Every dated term across the user's cards, soonest first. */
  async getCardDeadlines(userId: string, today: string = localDate()): Promise<CardDeadline[]> {
    const cards = await this.cardsWithNames(userId);
    return cards
      .flatMap((c) => (c.terms ? deadlines(c.terms, today).map((deadline) => ({ accountId: c.accountId, name: c.name, deadline })) : []))
      .sort((a, b) => a.deadline.on.localeCompare(b.deadline.on));
  }

  async getCardCost(userId: string, args: { accountId: string; kind: CostKind; amount: number }, today: string = localDate()): Promise<Cost | { error: 'no_terms' | 'not_found' }> {
    const cards = await this.cardsWithNames(userId);
    const card = cards.find((c) => c.accountId === args.accountId);
    if (!card) return { error: 'not_found' };
    if (!card.terms) return { error: 'no_terms' };
    return costOf(card.terms, { kind: args.kind, amount: Number(args.amount) || 0 }, today) ?? { error: 'no_terms' };
  }

  /** The digest of one uploaded document; a named section narrows it and may add the text layer. */
  /** By document id, or by card: the newest document on that card whose read finished. */
  async readCardDocument(userId: string, args: { documentId?: string; accountId?: string; section?: string }): Promise<CardDocumentDigest> {
    if (!this.cardDocuments) return { error: 'not_found' };
    let documentId = args.documentId;
    if (!documentId && args.accountId) {
      const docs = await this.cardDocuments.list(userId, args.accountId).catch(() => []);
      documentId = docs.find((d) => d.extractionStatus === 'done')?.id;
    }
    if (!documentId) return { error: 'not_found' };
    let row: { kind: DocumentKind; termsAsOf: string | null; digest: DigestSection[] | null; textLayer: string | null };
    try {
      row = await this.cardDocuments.own(userId, documentId);
    } catch (err) {
      if (err instanceof NotFoundException) return { error: 'not_found' };
      throw err;
    }
    const wanted = args.section?.trim().toLowerCase();
    const digest = (row.digest ?? []).filter((s) => !wanted || s.section.toLowerCase().includes(wanted));
    const text = wanted && row.textLayer && row.textLayer.length < MAX_INLINE_TEXT ? row.textLayer : null;
    return { kind: row.kind, termsAsOf: row.termsAsOf, digest, text };
  }

  async getDebts(userId: string) {
    const rows = await this.debts.findAll(userId);
    return rows.map((d) => ({
      id: d.id, borrowerName: d.borrowerName, direction: d.direction,
      status: d.status, remaining: d.remaining, principal: Number(d.principal),
    }));
  }

  async getSavingsTrend(userId: string): Promise<SavingsTrendWidgetData> {
    const months = 6;
    const now = new Date();
    const keys = Array.from({ length: months }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i), 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });

    const rows = await this.txRepo.createQueryBuilder('tx')
      .leftJoin('tx.categoryRef', 'cat')
      .leftJoin('tx.bankAccount', 'ba')
      .select('SUBSTRING(tx.date::text, 1, 7)', 'month')
      .addSelect('COALESCE(SUM(tx.amount), 0)', 'net')
      .where('tx.userId = :userId', { userId })
      .andWhere("(cat.type IS NULL OR cat.type NOT IN ('transfer', 'savings'))")
      .andWhere('tx.debtId IS NULL')
      .andWhere('(ba."accountType" IS NULL OR ba."accountType" NOT IN (:...tracking))', { tracking: [...TRACKING_TYPES] })
      .andWhere('SUBSTRING(tx.date::text, 1, 7) IN (:...keys)', { keys })
      .groupBy("SUBSTRING(tx.date::text, 1, 7)")
      .getRawMany<{ month: string; net: string }>();

    const byMonth = new Map(rows.map((r) => [r.month, parseFloat(r.net)]));
    const monthlyNets = keys.map((k) => ({ month: k, net: byMonth.get(k) ?? 0 }));
    const { projected, sixMonthAvg } = computeSavingsTrend(monthlyNets, now);

    const [transactionCount, accounts] = await Promise.all([
      this.txRepo.count({ where: { userId } }),
      this.bankAccounts.findAllByUser(userId),
    ]);

    return { months: monthlyNets, projected, sixMonthAvg, transactionCount, accountCount: accounts.length };
  }

  async getSafeToSpend(userId: string, args: { month?: string } = {}): Promise<SafeToSpendWidgetData> {
    const month = args.month ?? currentMonthKey();
    const now = new Date();
    const [y, m] = month.split('-').map(Number);
    const startDate = `${month}-01`;
    const endDate = new Date(y, m, 0).toISOString().slice(0, 10);

    const incomeRow = await this.txRepo.createQueryBuilder('tx')
      .leftJoin('tx.categoryRef', 'cat')
      .select('COALESCE(SUM(tx.amount), 0)', 'total')
      .where('tx.userId = :userId', { userId })
      .andWhere("cat.type = 'income'")
      .andWhere('tx.date >= :start AND tx.date <= :end', { start: startDate, end: endDate })
      .getRawOne<{ total: string }>();
    const incomeSoFar = parseFloat(incomeRow?.total ?? '0');

    const budgetRows = await this.budgets.findWithSpent(userId, month);
    const plannedSpending = budgetRows
      .filter((b) => b.category?.type !== 'income' && !b.projectCategoryId)
      .reduce((s, b) => s + Number(b.amount), 0);

    const result = computeSafeToSpend({ incomeSoFar, plannedSpending, now });
    return { month, ...result };
  }
}
