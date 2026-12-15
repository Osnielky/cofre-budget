/* Shapes shared by the card-documents entities, the extraction parser, the advisor
   math and the API responses. apps/web/src/lib/cards/types.ts mirrors the view
   types — keep in sync. Spec: docs/superpowers/specs/2026-12-15-card-documents-design.md */

export const DOCUMENT_KINDS = ['welcome_kit', 'agreement', 'rewards_rules', 'score_letter', 'statement_notice', 'other'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const REWARD_CATEGORIES = [
  'dining', 'groceries', 'gas', 'travel', 'streaming', 'drugstore', 'transit', 'online_retail', 'wholesale', 'home_improvement', 'other',
] as const;
export type RewardCategory = (typeof REWARD_CATEGORIES)[number];

export const RATE_KINDS = ['purchase', 'balance_transfer', 'cash_advance', 'penalty'] as const;
export type RateKind = (typeof RATE_KINDS)[number];

export interface IntroRate {
  apr: number;
  /* The last day the intro rate applies; null when the document gives only a phrase. */
  endsOn: string | null;
  /* "statement closing date in March 2028" — kept so the UI can show the bank's wording. */
  endsText: string | null;
  offerId: string | null;
  /* Transactions must post by this day to qualify (balance-transfer windows). */
  postingBy: string | null;
}

export interface RateTerm {
  kind: RateKind;
  /* The go-to (post-intro) APR, percent. */
  apr: number;
  variable: boolean;
  label: string | null;
  intro: IntroRate | null;
}

export const FEE_KINDS = ['balance_transfer', 'cash_advance', 'foreign_transaction', 'late_payment', 'annual', 'returned_payment', 'custom_pay_plan'] as const;
export type FeeKind = (typeof FEE_KINDS)[number];

export interface FeeTerm {
  kind: FeeKind;
  pct: number | null;
  min: number | null;
  max: number | null;
  flat: number | null;
  introPct: number | null;
  introUntil: string | null;
  note: string | null;
}

export type CapPeriod = 'quarter' | 'year' | 'month';

export interface RewardCap {
  amount: number;
  period: CapPeriod;
  /* Indexes of other tiers that share this cap (a combined quarterly cap). */
  sharedWith: number[];
}

export interface RewardTier {
  rate: number;
  categories: RewardCategory[];
  /* The owner picks one of `categories` at the bank (choiceCategory). */
  choice: boolean;
  cap: RewardCap | null;
}

export type RewardUnit = 'cashback' | 'points' | 'miles';

export interface RewardsTerms {
  unit: RewardUnit;
  /* Cents per point / mile; 1 for cashback. */
  pointValueCents: number;
  base: { rate: number };
  tiers: RewardTier[];
  exclusions: string[];
  bonusProgram: { name: string; note: string } | null;
}

export const BENEFIT_KINDS = ['extended_warranty', 'purchase_protection', 'travel_assistance', 'roadside', 'rental_car', 'other'] as const;
export type BenefitKind = (typeof BENEFIT_KINDS)[number];

export interface BenefitTerm {
  kind: BenefitKind;
  summary: string;
}

export interface ChoiceCategory {
  category: RewardCategory;
  /* The day the owner set it at the bank. */
  setOn: string;
}

export const CARD_NETWORKS = ['visa', 'mastercard', 'amex', 'discover'] as const;
export type CardNetwork = (typeof CARD_NETWORKS)[number];

/* What a document (or the owner, by hand) states about a card. */
export interface CardTermsInput {
  productName: string | null;
  network: CardNetwork | null;
  creditLine: number | null;
  cashCreditLine: number | null;
  rates: RateTerm[];
  fees: FeeTerm[];
  rewards: RewardsTerms | null;
  benefits: BenefitTerm[];
  gracePeriodDays: number | null;
  termsAsOf: string | null;
}

export interface CardTermsView extends CardTermsInput {
  choiceCategory: ChoiceCategory | null;
  sourceDocumentIds: string[];
  manualFields: string[];
  updatedAt: string;
}

export const CREDIT_SCORE_SOURCES = ['experian', 'equifax', 'transunion', 'other'] as const;
export type CreditScoreSource = (typeof CREDIT_SCORE_SOURCES)[number];

export interface CreditScoreTerm {
  score: number;
  source: CreditScoreSource;
  asOf: string;
}

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];
export const CONFIDENCE_KEYS = ['productName', 'creditLine', 'rates', 'fees', 'rewards', 'benefits', 'creditScore'] as const;
export type ConfidenceKey = (typeof CONFIDENCE_KEYS)[number];

export interface DigestSection {
  section: string;
  points: string[];
}

/* What one extraction call returns, after parseExtraction. */
export interface ExtractedCardDocument {
  kind: DocumentKind;
  termsAsOf: string | null;
  terms: CardTermsInput;
  creditScore: CreditScoreTerm | null;
  digest: DigestSection[];
  confidence: Partial<Record<ConfidenceKey, Confidence>>;
}

export const EXTRACTION_STATUSES = ['none', 'pending', 'done', 'failed'] as const;
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number];

export interface CardDocumentView {
  id: string;
  bankAccountId: string;
  kind: DocumentKind;
  fileName: string;
  mimeType: string;
  byteSize: number;
  pageCount: number | null;
  uploadedAt: string;
  termsAsOf: string | null;
  extractionStatus: ExtractionStatus;
  extractionError: string | null;
  /* Only while status is `done` and the owner has not confirmed yet. */
  extracted: ExtractedCardDocument | null;
  hasDigest: boolean;
  hasText: boolean;
}

export interface CardDocumentsSummary {
  count: number;
  latestKind: DocumentKind | null;
  latestAt: string | null;
}

export const NO_DOCUMENTS: CardDocumentsSummary = { count: 0, latestKind: null, latestAt: null };
