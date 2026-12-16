/* Shapes shared by the cards module's entities, pure helpers and API responses.
   apps/web/src/lib/cards/types.ts mirrors CardView / CardProfileView — keep in sync. */
import type { CardDocumentsSummary, CardTermsView, CreditScoreSource } from './documents/document-types';

export type AprType = 'purchase' | 'balance_transfer' | 'cash_advance' | 'special';

export interface CardApr {
  type: AprType;
  percentage: number;
  /* Plaid-only; null for APRs typed in by hand. */
  balanceSubjectTo: number | null;
  interestCharged: number | null;
}

/* synced: Plaid Liabilities data present · unsupported: bank or card doesn't offer it ·
   not_consented: Item linked before Liabilities, needs update-mode consent ·
   pending: Plaid still extracting · manual: not a Plaid account */
export type LiabilitiesStatus = 'synced' | 'unsupported' | 'not_consented' | 'pending' | 'manual';

/* What Plaid reports for one credit account. Any field may be null. */
export interface PlaidCardData {
  creditLimit: number | null;
  officialName: string | null;
  aprs: CardApr[] | null;
  lastStatementBalance: number | null;
  lastStatementDate: string | null;
  minimumPayment: number | null;
  nextPaymentDueDate: string | null;
  lastPaymentAmount: number | null;
  lastPaymentDate: string | null;
  isOverdue: boolean | null;
}

export interface CardView {
  accountId: string;
  bankName: string;
  accountName: string;
  last4: string | null;
  /* Amount owed, always >= 0. */
  balance: number;
  provider: 'manual' | 'plaid';
  plaidItemId: string | null;
  /* PlaidItem.status ('active' | 'error' …); null for manual cards. */
  plaidItemStatus: string | null;
  creditLimit: number | null;
  officialName: string | null;
  aprs: CardApr[];
  lastStatementBalance: number | null;
  lastStatementDate: string | null;
  minimumPayment: number | null;
  nextPaymentDueDate: string | null;
  lastPaymentAmount: number | null;
  lastPaymentDate: string | null;
  isOverdue: boolean | null;
  promoAprEndsOn: string | null;
  rewardsBalance: number | null;
  liabilitiesStatus: LiabilitiesStatus;
  manualFields: string[];
  liabilitiesSyncedAt: string | null;
  /* True when a Plaid snapshot exists, so "Use bank data" can restore it. */
  hasBankData: boolean;
  /* Confirmed from the card's documents or typed by hand; null until then. */
  terms: CardTermsView | null;
  documents: CardDocumentsSummary;
  /* Closure (bank-accounts/closure.ts): the day the owner closed it, who said so, and the
     first day the bank's list lacked it (open cards only). */
  closedOn: string | null;
  closedSource: 'manual' | 'bank' | null;
  missingFromBankSince: string | null;
}

export const CARD_GOALS = ['pay_off_debt', 'cashback', 'travel', 'build_credit'] as const;
export type CardGoal = (typeof CARD_GOALS)[number];

export const SCORE_BANDS = ['<580', '580-669', '670-739', '740-799', '800+'] as const;
export type ScoreBand = (typeof SCORE_BANDS)[number];

export interface CardProfileView {
  goal: CardGoal | null;
  annualFeeOk: boolean | null;
  creditScoreBand: ScoreBand | null;
  monthlyDebtBudget: number | null;
  plannedPurchaseAmount: number | null;
  plannedPurchaseNote: string | null;
  creditScore: number | null;
  creditScoreSource: CreditScoreSource | null;
  creditScoreAsOf: string | null;
}

/* A checking account shown as a debit card on /cards. */
export interface DebitView {
  accountId: string;
  bankName: string;
  accountName: string;
  last4: string | null;
  balance: number;
  /* Money out this month, excluding transfers, savings moves and debt payments
     (same rule as net-worth cash flow). */
  spentThisMonth: number;
  provider: 'manual' | 'plaid';
  plaidItemStatus: string | null;
  closedOn: string | null;
  closedSource: 'manual' | 'bank' | null;
  missingFromBankSince: string | null;
}
