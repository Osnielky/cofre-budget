/* Mirror of apps/api/src/cards/card-types.ts (CardView / CardProfileView) — keep in sync. */

export type AprType = 'purchase' | 'balance_transfer' | 'cash_advance' | 'special';
export interface CardApr { type: AprType; percentage: number; balanceSubjectTo: number | null; interestCharged: number | null }
export type LiabilitiesStatus = 'synced' | 'unsupported' | 'not_consented' | 'pending' | 'manual';

export interface CardView {
  accountId: string;
  bankName: string;
  accountName: string;
  last4: string | null;
  balance: number;
  provider: 'manual' | 'plaid';
  plaidItemId: string | null;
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
  hasBankData: boolean;
  /* Rates, fees, rewards and benefits from the card's documents; null until one is confirmed. */
  terms: CardTermsView | null;
  documents: CardDocumentsSummary;
  /* Closure (bank-accounts/closure.ts): a closed card leaves the deck and the totals, keeps its history. */
  closedOn: string | null;
  closedSource: 'manual' | 'bank' | null;
  missingFromBankSince: string | null;
}

export type CardGoal = 'pay_off_debt' | 'cashback' | 'travel' | 'build_credit';
export type ScoreBand = '<580' | '580-669' | '670-739' | '740-799' | '800+';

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

/* A checking account shown as a debit card. Mirror of DebitView in apps/api/src/cards/card-types.ts. */
export interface DebitView {
  accountId: string;
  bankName: string;
  accountName: string;
  last4: string | null;
  balance: number;
  spentThisMonth: number;
  provider: 'manual' | 'plaid';
  plaidItemStatus: string | null;
  /* Closure (bank-accounts/closure.ts): a closed card leaves the deck and the totals, keeps its history. */
  closedOn: string | null;
  closedSource: 'manual' | 'bank' | null;
  missingFromBankSince: string | null;
}

/* Months of spending and payments on one card plus its daily balance snapshots — the data
   behind the chart on /cards. Mirror of apps/api/src/cards/activity.ts — keep in sync. */
export interface CardMonth { month: string; spent: number; paid: number; count: number }
export interface CardActivity {
  accountId: string;
  /** First day of the oldest month → today. */
  from: string;
  to: string;
  /** Oldest first, one per calendar month, zero-filled. */
  months: CardMonth[];
  /** Daily snapshots inside [from, to], ascending; empty when the history has none. */
  balances: { date: string; balance: number }[];
  /** Credit cards: for the utilization band on the chart. */
  creditLimit: number | null;
}

/* ── Card documents and terms. Mirror of apps/api/src/cards/documents/document-types.ts — keep in sync. ── */

export const DOCUMENT_KINDS = ['welcome_kit', 'agreement', 'rewards_rules', 'score_letter', 'statement_notice', 'other'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const REWARD_CATEGORIES = [
  'dining', 'groceries', 'gas', 'travel', 'streaming', 'drugstore', 'transit', 'online_retail', 'wholesale', 'home_improvement', 'other',
] as const;
export type RewardCategory = (typeof REWARD_CATEGORIES)[number];

export type RateKind = 'purchase' | 'balance_transfer' | 'cash_advance' | 'penalty';
export interface IntroRate { apr: number; endsOn: string | null; endsText: string | null; offerId: string | null; postingBy: string | null }
export interface RateTerm { kind: RateKind; apr: number; variable: boolean; label: string | null; intro: IntroRate | null }

export type FeeKind = 'balance_transfer' | 'cash_advance' | 'foreign_transaction' | 'late_payment' | 'annual' | 'returned_payment' | 'custom_pay_plan';
export interface FeeTerm {
  kind: FeeKind; pct: number | null; min: number | null; max: number | null; flat: number | null;
  introPct: number | null; introUntil: string | null; note: string | null;
}

export type CapPeriod = 'quarter' | 'year' | 'month';
export interface RewardCap { amount: number; period: CapPeriod; sharedWith: number[] }
export interface RewardTier { rate: number; categories: RewardCategory[]; choice: boolean; cap: RewardCap | null }
export type RewardUnit = 'cashback' | 'points' | 'miles';
export interface RewardsTerms {
  unit: RewardUnit; pointValueCents: number; base: { rate: number }; tiers: RewardTier[];
  exclusions: string[]; bonusProgram: { name: string; note: string } | null;
}

export type BenefitKind = 'extended_warranty' | 'purchase_protection' | 'travel_assistance' | 'roadside' | 'rental_car' | 'other';
export interface BenefitTerm { kind: BenefitKind; summary: string }
export interface ChoiceCategory { category: RewardCategory; setOn: string }
export type CardNetwork = 'visa' | 'mastercard' | 'amex' | 'discover';

export interface CardTermsInput {
  productName: string | null; network: CardNetwork | null; creditLine: number | null; cashCreditLine: number | null;
  rates: RateTerm[]; fees: FeeTerm[]; rewards: RewardsTerms | null; benefits: BenefitTerm[];
  gracePeriodDays: number | null; termsAsOf: string | null;
}
export interface CardTermsView extends CardTermsInput {
  choiceCategory: ChoiceCategory | null;
  sourceDocumentIds: string[];
  manualFields: string[];
  updatedAt: string;
}

export type CreditScoreSource = 'experian' | 'equifax' | 'transunion' | 'other';
export interface CreditScoreTerm { score: number; source: CreditScoreSource; asOf: string }
export type Confidence = 'high' | 'medium' | 'low';
export type ConfidenceKey = 'productName' | 'creditLine' | 'rates' | 'fees' | 'rewards' | 'benefits' | 'creditScore';
export interface DigestSection { section: string; points: string[] }

export interface ExtractedCardDocument {
  kind: DocumentKind; termsAsOf: string | null; terms: CardTermsInput; creditScore: CreditScoreTerm | null;
  digest: DigestSection[]; confidence: Partial<Record<ConfidenceKey, Confidence>>;
}

export type ExtractionStatus = 'none' | 'pending' | 'done' | 'failed';
export interface CardDocumentView {
  id: string; bankAccountId: string; kind: DocumentKind; fileName: string; mimeType: string; byteSize: number;
  pageCount: number | null; uploadedAt: string; termsAsOf: string | null;
  extractionStatus: ExtractionStatus; extractionError: string | null;
  extracted: ExtractedCardDocument | null; hasDigest: boolean; hasText: boolean;
}
export interface CardDocumentsSummary { count: number; latestKind: DocumentKind | null; latestAt: string | null }
export const NO_DOCUMENTS: CardDocumentsSummary = { count: 0, latestKind: null, latestAt: null };

/* Mirror of apps/api/src/cards/math/deadlines.math.ts. */
export type DeadlineKind = 'intro_purchase_end' | 'intro_transfer_end' | 'transfer_window_close' | 'transfer_fee_intro_end' | 'choice_change';
export interface Deadline { kind: DeadlineKind; on: string; daysLeft: number; then: string }
