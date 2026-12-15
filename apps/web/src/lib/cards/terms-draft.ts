/* The review / edit sheet's editable copy of a card's terms: every number is a string
   while the owner types, and fromDraft() turns it back into the API's CardTermsInput or
   names what is wrong. Pure; the sheet only renders it. */
import type {
  BenefitTerm, CapPeriod, CardNetwork, CardTermsInput, FeeKind, RateKind, RewardCategory, RewardUnit,
} from './types';

export interface DraftIntro { apr: string; endsOn: string; endsText: string | null; offerId: string | null; postingBy: string }
export interface DraftRate { kind: RateKind; apr: string; variable: boolean; label: string | null; intro: DraftIntro | null }
export interface DraftFee { kind: FeeKind; pct: string; min: string; max: string; flat: string; introPct: string; introUntil: string; note: string | null }
export interface DraftTier { rate: string; categories: RewardCategory[]; choice: boolean; cap: { amount: string; period: CapPeriod; sharedWith: number[] } | null }
export interface DraftRewards {
  unit: RewardUnit; pointValueCents: string; base: string; tiers: DraftTier[];
  exclusions: string[]; bonusProgram: { name: string; note: string } | null;
}
export interface TermsDraft {
  productName: string; network: CardNetwork | ''; creditLine: string; cashCreditLine: string;
  rates: DraftRate[]; fees: DraftFee[]; rewards: DraftRewards | null; benefits: BenefitTerm[];
  gracePeriodDays: string; termsAsOf: string;
}

const str = (v: number | string | null | undefined) => (v === null || v === undefined ? '' : String(v));

export function emptyDraft(): TermsDraft {
  return { productName: '', network: '', creditLine: '', cashCreditLine: '', rates: [], fees: [], rewards: null, benefits: [], gracePeriodDays: '', termsAsOf: '' };
}

export function toDraft(t: CardTermsInput): TermsDraft {
  return {
    productName: t.productName ?? '',
    network: t.network ?? '',
    creditLine: str(t.creditLine),
    cashCreditLine: str(t.cashCreditLine),
    rates: t.rates.map((r) => ({
      kind: r.kind, apr: str(r.apr), variable: r.variable, label: r.label,
      intro: r.intro ? { apr: str(r.intro.apr), endsOn: r.intro.endsOn ?? '', endsText: r.intro.endsText, offerId: r.intro.offerId, postingBy: r.intro.postingBy ?? '' } : null,
    })),
    fees: t.fees.map((f) => ({
      kind: f.kind, pct: str(f.pct), min: str(f.min), max: str(f.max), flat: str(f.flat), introPct: str(f.introPct), introUntil: f.introUntil ?? '', note: f.note,
    })),
    rewards: t.rewards ? {
      unit: t.rewards.unit, pointValueCents: str(t.rewards.pointValueCents), base: str(t.rewards.base.rate),
      tiers: t.rewards.tiers.map((tier) => ({
        rate: str(tier.rate), categories: [...tier.categories], choice: tier.choice,
        cap: tier.cap ? { amount: str(tier.cap.amount), period: tier.cap.period, sharedWith: [...tier.cap.sharedWith] } : null,
      })),
      exclusions: [...t.rewards.exclusions], bonusProgram: t.rewards.bonusProgram ? { ...t.rewards.bonusProgram } : null,
    } : null,
    benefits: t.benefits.map((b) => ({ ...b })),
    gracePeriodDays: str(t.gracePeriodDays),
    termsAsOf: t.termsAsOf ?? '',
  };
}

/* "" → null; "$1,200.50" / "24.74%" → number; anything else → undefined (an error). */
export function parseNum(raw: string): number | null | undefined {
  const s = raw.trim().replace(/[$,\s%x]/gi, '');
  if (s === '') return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : undefined;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function fromDraft(d: TermsDraft): { terms: CardTermsInput | null; errors: string[] } {
  const errors: string[] = [];
  const num = (raw: string, what: string): number | null => {
    const n = parseNum(raw);
    if (n === undefined) { errors.push(`${what} must be a number`); return null; }
    return n;
  };
  const req = (raw: string, what: string): number => num(raw, what) ?? (errors.push(`${what} is required`), 0);
  const date = (raw: string, what: string): string | null => {
    if (raw.trim() === '') return null;
    if (!DATE.test(raw.trim())) { errors.push(`${what} must be a date`); return null; }
    return raw.trim();
  };
  const text = (raw: string): string | null => (raw.trim() === '' ? null : raw.trim());

  const terms: CardTermsInput = {
    productName: text(d.productName),
    network: d.network === '' ? null : d.network,
    creditLine: num(d.creditLine, 'Credit line'),
    cashCreditLine: num(d.cashCreditLine, 'Cash credit line'),
    rates: d.rates.map((r, i) => ({
      kind: r.kind, apr: req(r.apr, `Rate ${i + 1} APR`), variable: r.variable, label: r.label,
      intro: r.intro ? {
        apr: req(r.intro.apr, `Rate ${i + 1} intro APR`), endsOn: date(r.intro.endsOn, `Rate ${i + 1} intro end`),
        endsText: r.intro.endsText, offerId: r.intro.offerId, postingBy: date(r.intro.postingBy, `Rate ${i + 1} posting deadline`),
      } : null,
    })),
    fees: d.fees.map((f, i) => ({
      kind: f.kind, pct: num(f.pct, `Fee ${i + 1} percent`), min: num(f.min, `Fee ${i + 1} minimum`), max: num(f.max, `Fee ${i + 1} maximum`),
      flat: num(f.flat, `Fee ${i + 1} amount`), introPct: num(f.introPct, `Fee ${i + 1} intro percent`), introUntil: date(f.introUntil, `Fee ${i + 1} intro end`), note: f.note,
    })),
    rewards: d.rewards ? {
      unit: d.rewards.unit, pointValueCents: num(d.rewards.pointValueCents, 'Point value') ?? 1, base: { rate: num(d.rewards.base, 'Base rate') ?? 0 },
      tiers: d.rewards.tiers.map((t, i) => ({
        rate: req(t.rate, `Tier ${i + 1} rate`), categories: t.categories, choice: t.choice,
        cap: t.cap ? { amount: req(t.cap.amount, `Tier ${i + 1} cap`), period: t.cap.period, sharedWith: t.cap.sharedWith } : null,
      })),
      exclusions: d.rewards.exclusions, bonusProgram: d.rewards.bonusProgram,
    } : null,
    benefits: d.benefits.filter((b) => b.summary.trim() !== '').map((b) => ({ kind: b.kind, summary: b.summary.trim() })),
    gracePeriodDays: num(d.gracePeriodDays, 'Grace period'),
    termsAsOf: date(d.termsAsOf, 'Terms as of'),
  };
  return { terms: errors.length ? null : terms, errors };
}
