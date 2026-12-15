/* Pure rules for folding confirmed or hand-typed terms onto a card. */
import type { CardApr, LiabilitiesStatus, ScoreBand } from '../card-types';
import type { CardTermsInput, CardTermsView, RateTerm } from './document-types';

export const TERMS_FIELDS = [
  'productName', 'network', 'creditLine', 'cashCreditLine', 'rates', 'fees', 'rewards', 'benefits', 'gracePeriodDays', 'termsAsOf',
] as const satisfies readonly (keyof CardTermsInput)[];
export type TermsField = (typeof TERMS_FIELDS)[number];

export const EMPTY_TERMS: CardTermsInput = {
  productName: null, network: null, creditLine: null, cashCreditLine: null,
  rates: [], fees: [], rewards: null, benefits: [], gracePeriodDays: null, termsAsOf: null,
};

/** A field counts as given when it is not null and, for a list, not empty. */
export function isPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return Array.isArray(value) ? value.length > 0 : true;
}

export function presentFields(terms: CardTermsInput): TermsField[] {
  return TERMS_FIELDS.filter((f) => isPresent(terms[f]));
}

/**
 * Folds `incoming` onto what the card already has. A field the incoming terms do not
 * state keeps its value (a second document never erases the first). A field the owner
 * edited by hand is manual: a later extraction leaves it alone unless this very call
 * edits it again. `editedFields` are the fields the owner changed in this call.
 */
export function mergeTerms(existing: CardTermsView | null, incoming: CardTermsInput, editedFields: string[]): { next: CardTermsInput; manualFields: string[] } {
  const manual = new Set((existing?.manualFields ?? []).filter((f): f is TermsField => (TERMS_FIELDS as readonly string[]).includes(f)));
  const edited = new Set(editedFields.filter((f): f is TermsField => (TERMS_FIELDS as readonly string[]).includes(f)));
  const next: CardTermsInput = { ...EMPTY_TERMS };
  for (const field of TERMS_FIELDS) {
    const current = existing ? existing[field] : EMPTY_TERMS[field];
    const given = incoming[field];
    const keep = manual.has(field) && !edited.has(field);
    const value = !keep && isPresent(given) ? given : current;
    (next as Record<TermsField, unknown>)[field] = value ?? EMPTY_TERMS[field];
    if (edited.has(field)) manual.add(field);
  }
  return { next, manualFields: TERMS_FIELDS.filter((f) => manual.has(f)) };
}

/** The soonest intro-rate end on or after `today`; null when none is running. */
export function earliestIntroEnd(rates: RateTerm[], today: string): string | null {
  let best: string | null = null;
  for (const r of rates) {
    const end = r.intro?.endsOn;
    if (!end || end < today) continue;
    if (!best || end < best) best = end;
  }
  return best;
}

const GO_TO_KINDS: ReadonlyArray<{ kind: RateTerm['kind']; type: CardApr['type'] }> = [
  { kind: 'purchase', type: 'purchase' },
  { kind: 'balance_transfer', type: 'balance_transfer' },
  { kind: 'cash_advance', type: 'cash_advance' },
];

/**
 * What the terms change on the card's detail row: the credit limit, the promo end
 * (soonest running intro) and — only on a card the bank does not sync — the APR list
 * (one go-to rate per kind plus a 'special' entry for the running intro). Every written
 * field becomes manual so a later Plaid refresh does not undo the document.
 */
export function applyTermsToDetails(
  detail: { liabilitiesStatus: LiabilitiesStatus; manualFields: string[] },
  terms: CardTermsInput,
  today: string,
): { patch: { creditLimit?: number; promoAprEndsOn?: string; aprs?: CardApr[] }; manualFields: string[] } {
  const patch: { creditLimit?: number; promoAprEndsOn?: string; aprs?: CardApr[] } = {};
  const manual = new Set(detail.manualFields);

  if (terms.creditLine !== null) { patch.creditLimit = terms.creditLine; manual.add('creditLimit'); }
  const promo = earliestIntroEnd(terms.rates, today);
  if (promo) { patch.promoAprEndsOn = promo; manual.add('promoAprEndsOn'); }

  /* Only a card the bank will never price: `pending` is a sync on its way, and a manual
     `aprs` would lock its live rate out until "Use bank data". */
  const neverSynced = detail.liabilitiesStatus === 'manual' || detail.liabilitiesStatus === 'unsupported' || detail.liabilitiesStatus === 'not_consented';
  if (neverSynced && terms.rates.length > 0) {
    const aprs: CardApr[] = [];
    for (const { kind, type } of GO_TO_KINDS) {
      const first = terms.rates.find((r) => r.kind === kind);
      if (first) aprs.push({ type, percentage: first.apr, balanceSubjectTo: null, interestCharged: null });
    }
    const running = terms.rates.find((r) => r.intro && (r.intro.endsOn === null || r.intro.endsOn >= today));
    if (running?.intro) aprs.push({ type: 'special', percentage: running.intro.apr, balanceSubjectTo: null, interestCharged: null });
    if (aprs.length) { patch.aprs = aprs; manual.add('aprs'); }
  }
  return { patch, manualFields: [...manual] };
}

/** The profile band a numeric score falls in. */
export function scoreBand(score: number): ScoreBand {
  if (score < 580) return '<580';
  if (score < 670) return '580-669';
  if (score < 740) return '670-739';
  if (score < 800) return '740-799';
  return '800+';
}
