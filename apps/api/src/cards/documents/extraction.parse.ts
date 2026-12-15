/* Turns the model's answer into an ExtractedCardDocument: finds the JSON object,
   validates every field against document-types, normalises numbers and dates,
   drops what it does not know. Pure; the only place model output is trusted. */
import {
  BENEFIT_KINDS, CARD_NETWORKS, CONFIDENCE_KEYS, CONFIDENCE_LEVELS, CREDIT_SCORE_SOURCES, DOCUMENT_KINDS, FEE_KINDS,
  RATE_KINDS, REWARD_CATEGORIES,
  type BenefitTerm, type CardTermsInput, type Confidence, type ConfidenceKey, type CreditScoreTerm, type DigestSection,
  type DocumentKind, type ExtractedCardDocument, type FeeTerm, type IntroRate, type RateTerm, type RewardCategory,
  type RewardCap, type RewardTier, type RewardsTerms,
} from './document-types';

export class ExtractionParseError extends Error {
  constructor(public readonly code: 'invalid_json' | 'invalid_shape', message: string) {
    super(message);
    this.name = 'ExtractionParseError';
  }
}

const DIGEST_MAX_SECTIONS = 40;
const DIGEST_MAX_POINTS = 12;
const DIGEST_MAX_CHARS = 240;
const TEXT_MAX = 300;

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function oneOf<T extends readonly string[]>(set: T, v: unknown): T[number] | null {
  return typeof v === 'string' && (set as readonly string[]).includes(v) ? (v as T[number]) : null;
}

function text(v: unknown, max = TEXT_MAX): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

/* "24.74%" → 24.74; "$2,500" → 2500; numbers pass through; anything else null. */
function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const n = Number(v.replace(/[%$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function pct(v: unknown): number | null {
  const n = num(v);
  return n !== null && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null;
}

function money(v: unknown): number | null {
  const n = num(v);
  return n !== null && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function intOrNull(v: unknown, min: number, max: number): number | null {
  const n = num(v);
  return n !== null && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (year: number, month1: number) => new Date(Date.UTC(year, month1, 0)).getUTCDate();

/* Accepts YYYY-MM-DD, "Month D, YYYY" and "Month YYYY" (→ the month's last day). */
function isoDate(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    if (m >= 1 && m <= 12 && d >= 1 && d <= lastDayOf(y, m)) return s;
    return null;
  }
  const long = /^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (long) {
    const m = MONTHS.indexOf(long[1].toLowerCase()) + 1;
    const d = Number(long[2]);
    const y = Number(long[3]);
    if (m >= 1 && d >= 1 && d <= lastDayOf(y, m)) return `${y}-${pad(m)}-${pad(d)}`;
    return null;
  }
  const monthYear = /^([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (monthYear) {
    const m = MONTHS.indexOf(monthYear[1].toLowerCase()) + 1;
    const y = Number(monthYear[2]);
    if (m >= 1) return `${y}-${pad(m)}-${pad(lastDayOf(y, m))}`;
  }
  return null;
}

/* The date a phrase like "statement closing date in March 2028" or "through January
   25, 2027" points at; a bare month becomes its last day. Null without a dated month. */
export function monthEndFromText(textValue: string, _asOf: string): string | null {
  const full = /([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/.exec(textValue);
  if (full) {
    const d = isoDate(`${full[1]} ${full[2]}, ${full[3]}`);
    if (d) return d;
  }
  const monthYear = /([A-Za-z]+)\s+(\d{4})/.exec(textValue);
  if (monthYear) return isoDate(`${monthYear[1]} ${monthYear[2]}`);
  return null;
}

function parseIntro(v: unknown, asOf: string): IntroRate | null {
  if (!isObj(v)) return null;
  const apr = pct(v.apr);
  if (apr === null) return null;
  const endsText = text(v.endsText);
  let endsOn = isoDate(v.endsOn);
  if (!endsOn && endsText) endsOn = monthEndFromText(endsText, asOf);
  return { apr, endsOn, endsText, offerId: text(v.offerId, 40), postingBy: isoDate(v.postingBy) };
}

function parseRate(v: unknown, asOf: string): RateTerm | null {
  if (!isObj(v)) return null;
  const kind = oneOf(RATE_KINDS, v.kind);
  const apr = pct(v.apr);
  if (!kind || apr === null) return null;
  return { kind, apr, variable: v.variable === true, label: text(v.label), intro: parseIntro(v.intro, asOf) };
}

function parseFee(v: unknown): FeeTerm | null {
  if (!isObj(v)) return null;
  const kind = oneOf(FEE_KINDS, v.kind);
  if (!kind) return null;
  const fee: FeeTerm = {
    kind, pct: pct(v.pct), min: money(v.min), max: money(v.max), flat: money(v.flat),
    introPct: pct(v.introPct), introUntil: isoDate(v.introUntil), note: text(v.note),
  };
  if (fee.pct === null && fee.min === null && fee.max === null && fee.flat === null && fee.introPct === null) return null;
  return fee;
}

function parseCap(v: unknown): RewardCap | null {
  if (!isObj(v)) return null;
  const amount = money(v.amount);
  const period = v.period === 'quarter' || v.period === 'year' || v.period === 'month' ? v.period : null;
  if (amount === null || amount <= 0 || !period) return null;
  const sharedWith = Array.isArray(v.sharedWith) ? v.sharedWith.map((i) => intOrNull(i, 0, 50)).filter((i): i is number => i !== null) : [];
  return { amount, period, sharedWith };
}

function parseTier(v: unknown): RewardTier | null {
  if (!isObj(v)) return null;
  const rate = pct(v.rate);
  if (rate === null) return null;
  const categories: RewardCategory[] = Array.isArray(v.categories)
    ? v.categories.map((c) => oneOf(REWARD_CATEGORIES, c) ?? 'other')
    : [];
  const choice = v.choice === true;
  if (categories.length === 0 && !choice) return null;
  return { rate, categories, choice, cap: parseCap(v.cap) };
}

function parseRewards(v: unknown): RewardsTerms | null {
  if (!isObj(v)) return null;
  const unit = v.unit === 'cashback' || v.unit === 'points' || v.unit === 'miles' ? v.unit : null;
  const base = isObj(v.base) ? pct(v.base.rate) : null;
  if (!unit || base === null) return null;
  const pointValue = num(v.pointValueCents);
  const tiers = Array.isArray(v.tiers) ? v.tiers.map(parseTier).filter((t): t is RewardTier => t !== null) : [];
  const exclusions = Array.isArray(v.exclusions) ? v.exclusions.map((e) => text(e)).filter((e): e is string => e !== null).slice(0, 20) : [];
  const bonus = isObj(v.bonusProgram) && text(v.bonusProgram.name) ? { name: text(v.bonusProgram.name)!, note: text(v.bonusProgram.note) ?? '' } : null;
  return {
    unit,
    pointValueCents: unit === 'cashback' ? 1 : pointValue !== null && pointValue > 0 && pointValue <= 10 ? pointValue : 1,
    base: { rate: base },
    tiers,
    exclusions,
    bonusProgram: bonus,
  };
}

function parseBenefit(v: unknown): BenefitTerm | null {
  if (!isObj(v)) return null;
  const summary = text(v.summary);
  if (!summary) return null;
  return { kind: oneOf(BENEFIT_KINDS, v.kind) ?? 'other', summary };
}

function parseTerms(v: unknown, asOf: string): CardTermsInput {
  if (!isObj(v)) throw new ExtractionParseError('invalid_shape', 'terms is not an object');
  return {
    productName: text(v.productName, 120),
    network: oneOf(CARD_NETWORKS, v.network),
    creditLine: money(v.creditLine),
    cashCreditLine: money(v.cashCreditLine),
    rates: Array.isArray(v.rates) ? v.rates.map((r) => parseRate(r, asOf)).filter((r): r is RateTerm => r !== null) : [],
    fees: Array.isArray(v.fees) ? v.fees.map(parseFee).filter((f): f is FeeTerm => f !== null) : [],
    rewards: parseRewards(v.rewards),
    benefits: Array.isArray(v.benefits) ? v.benefits.map(parseBenefit).filter((b): b is BenefitTerm => b !== null).slice(0, 12) : [],
    gracePeriodDays: intOrNull(v.gracePeriodDays, 0, 60),
    termsAsOf: isoDate(v.termsAsOf),
  };
}

function parseScore(v: unknown): CreditScoreTerm | null {
  if (!isObj(v)) return null;
  const score = intOrNull(v.score, 300, 850);
  const asOf = isoDate(v.asOf);
  if (score === null || !asOf) return null;
  return { score, source: oneOf(CREDIT_SCORE_SOURCES, v.source) ?? 'other', asOf };
}

function parseDigest(v: unknown): DigestSection[] {
  if (!Array.isArray(v)) return [];
  const out: DigestSection[] = [];
  for (const s of v) {
    if (!isObj(s)) continue;
    const section = text(s.section, 80);
    if (!section) continue;
    const points = Array.isArray(s.points) ? s.points.map((p) => text(p, DIGEST_MAX_CHARS)).filter((p): p is string => p !== null).slice(0, DIGEST_MAX_POINTS) : [];
    if (points.length === 0) continue;
    out.push({ section, points });
    if (out.length === DIGEST_MAX_SECTIONS) break;
  }
  return out;
}

function parseConfidence(v: unknown): Partial<Record<ConfidenceKey, Confidence>> {
  const out: Partial<Record<ConfidenceKey, Confidence>> = {};
  if (!isObj(v)) return out;
  for (const key of CONFIDENCE_KEYS) {
    const level = oneOf(CONFIDENCE_LEVELS, v[key]);
    if (level) out[key] = level;
  }
  return out;
}

export function parseExtraction(raw: string, today: string = new Date().toISOString().slice(0, 10)): ExtractedCardDocument {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) throw new ExtractionParseError('invalid_json', 'no JSON object in the answer');
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new ExtractionParseError('invalid_json', 'the answer is not valid JSON');
  }
  if (!isObj(parsed)) throw new ExtractionParseError('invalid_shape', 'the answer is not an object');
  if (!isObj(parsed.terms)) throw new ExtractionParseError('invalid_shape', 'terms is missing');

  const termsAsOf = isoDate(parsed.termsAsOf) ?? isoDate(parsed.terms.termsAsOf);
  const asOf = termsAsOf ?? today;
  const terms = parseTerms(parsed.terms, asOf);
  if (!terms.termsAsOf) terms.termsAsOf = termsAsOf;
  const kind: DocumentKind = oneOf(DOCUMENT_KINDS, parsed.kind) ?? 'other';
  return {
    kind,
    termsAsOf,
    terms,
    creditScore: parseScore(parsed.creditScore),
    digest: parseDigest(parsed.digest),
    confidence: parseConfidence(parsed.confidence),
  };
}
