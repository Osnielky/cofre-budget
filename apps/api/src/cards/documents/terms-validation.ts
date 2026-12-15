/* Strict validation of hand-typed terms bodies. Unlike extraction.parse.ts (which
   quietly drops what the model got wrong), a person editing a field is told why it
   was refused. Unknown keys are dropped; a body is never spread onto an entity. */
import { BadRequestException } from '@nestjs/common';
import {
  BENEFIT_KINDS, CARD_NETWORKS, CREDIT_SCORE_SOURCES, DOCUMENT_KINDS, FEE_KINDS, RATE_KINDS, REWARD_CATEGORIES,
  type BenefitTerm, type CardTermsInput, type ChoiceCategory, type CreditScoreTerm, type DocumentKind, type FeeTerm,
  type IntroRate, type RateTerm, type RewardCap, type RewardTier, type RewardsTerms,
} from './document-types';
import { TERMS_FIELDS } from './terms-merge';

type Obj = Record<string, unknown>;
const MAX_MONEY = 10_000_000;
const MAX_TEXT = 300;
const MAX_LIST = 40;

function asObject(body: unknown, what = 'body'): Obj {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException(`Expected ${what} to be a JSON object`);
  return body as Obj;
}

function oneOf<T extends readonly string[]>(set: T, v: unknown, field: string): T[number] {
  if (typeof v !== 'string' || !(set as readonly string[]).includes(v)) throw new BadRequestException(`${field} must be one of ${set.join(', ')}`);
  return v as T[number];
}

function optionalOneOf<T extends readonly string[]>(set: T, v: unknown, field: string): T[number] | null {
  return v === null || v === undefined ? null : oneOf(set, v, field);
}

function text(v: unknown, field: string, required = false): string | null {
  if (v === null || v === undefined) {
    if (required) throw new BadRequestException(`${field} is required`);
    return null;
  }
  if (typeof v !== 'string') throw new BadRequestException(`${field} must be text`);
  const t = v.trim().slice(0, MAX_TEXT);
  if (!t && required) throw new BadRequestException(`${field} is required`);
  return t || null;
}

function texts(v: unknown, field: string): string[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) throw new BadRequestException(`${field} must be a list`);
  return v.slice(0, MAX_LIST).map((x) => text(x, field, true) as string);
}

function number(v: unknown, field: string, min: number, max: number, required = false): number | null {
  if (v === null || v === undefined) {
    if (required) throw new BadRequestException(`${field} is required`);
    return null;
  }
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) throw new BadRequestException(`${field} must be a number between ${min} and ${max}`);
  return Math.round(v * 100) / 100;
}

const pct = (v: unknown, field: string, required = false) => number(v, field, 0, 100, required);
const money = (v: unknown, field: string, required = false) => number(v, field, 0, MAX_MONEY, required);

function bool(v: unknown, field: string, fallback: boolean | null = null): boolean {
  if (typeof v === 'boolean') return v;
  if ((v === null || v === undefined) && fallback !== null) return fallback;
  throw new BadRequestException(`${field} must be true or false`);
}

export function isoDate(v: unknown, field: string, required = false): string | null {
  if (v === null || v === undefined) {
    if (required) throw new BadRequestException(`${field} is required`);
    return null;
  }
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v) : null;
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d) return v as string;
  }
  throw new BadRequestException(`${field} must be a YYYY-MM-DD date`);
}

function list<T>(v: unknown, field: string, each: (x: unknown, at: string) => T): T[] {
  if (v === null || v === undefined) return [];
  if (!Array.isArray(v)) throw new BadRequestException(`${field} must be a list`);
  if (v.length > MAX_LIST) throw new BadRequestException(`${field} may hold at most ${MAX_LIST} entries`);
  return v.map((x, i) => each(x, `${field}[${i}]`));
}

function intro(v: unknown, at: string): IntroRate | null {
  if (v === null || v === undefined) return null;
  const o = asObject(v, at);
  return {
    apr: pct(o.apr, `${at}.apr`, true) as number,
    endsOn: isoDate(o.endsOn, `${at}.endsOn`),
    endsText: text(o.endsText, `${at}.endsText`),
    offerId: text(o.offerId, `${at}.offerId`),
    postingBy: isoDate(o.postingBy, `${at}.postingBy`),
  };
}

function rate(v: unknown, at: string): RateTerm {
  const o = asObject(v, at);
  return {
    kind: oneOf(RATE_KINDS, o.kind, `${at}.kind`),
    apr: pct(o.apr, `${at}.apr`, true) as number,
    variable: bool(o.variable, `${at}.variable`, true),
    label: text(o.label, `${at}.label`),
    intro: intro(o.intro, `${at}.intro`),
  };
}

function fee(v: unknown, at: string): FeeTerm {
  const o = asObject(v, at);
  return {
    kind: oneOf(FEE_KINDS, o.kind, `${at}.kind`),
    pct: pct(o.pct, `${at}.pct`),
    min: money(o.min, `${at}.min`),
    max: money(o.max, `${at}.max`),
    flat: money(o.flat, `${at}.flat`),
    introPct: pct(o.introPct, `${at}.introPct`),
    introUntil: isoDate(o.introUntil, `${at}.introUntil`),
    note: text(o.note, `${at}.note`),
  };
}

function cap(v: unknown, at: string): RewardCap | null {
  if (v === null || v === undefined) return null;
  const o = asObject(v, at);
  const shared = Array.isArray(o.sharedWith) ? o.sharedWith : [];
  return {
    amount: money(o.amount, `${at}.amount`, true) as number,
    period: oneOf(['quarter', 'year', 'month'] as const, o.period, `${at}.period`),
    sharedWith: shared.filter((i): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < MAX_LIST),
  };
}

function tier(v: unknown, at: string): RewardTier {
  const o = asObject(v, at);
  return {
    rate: pct(o.rate, `${at}.rate`, true) as number,
    categories: list(o.categories, `${at}.categories`, (c, where) => oneOf(REWARD_CATEGORIES, c, where)),
    choice: bool(o.choice, `${at}.choice`, false),
    cap: cap(o.cap, `${at}.cap`),
  };
}

function rewards(v: unknown, at: string): RewardsTerms | null {
  if (v === null || v === undefined) return null;
  const o = asObject(v, at);
  const base = asObject(o.base ?? { rate: 0 }, `${at}.base`);
  const bonus = o.bonusProgram === null || o.bonusProgram === undefined ? null : asObject(o.bonusProgram, `${at}.bonusProgram`);
  return {
    unit: oneOf(['cashback', 'points', 'miles'] as const, o.unit, `${at}.unit`),
    pointValueCents: number(o.pointValueCents ?? 1, `${at}.pointValueCents`, 0.01, 100) as number,
    base: { rate: pct(base.rate ?? 0, `${at}.base.rate`) as number },
    tiers: list(o.tiers, `${at}.tiers`, tier),
    exclusions: texts(o.exclusions, `${at}.exclusions`),
    bonusProgram: bonus ? { name: text(bonus.name, `${at}.bonusProgram.name`, true) as string, note: text(bonus.note, `${at}.bonusProgram.note`) ?? '' } : null,
  };
}

function benefit(v: unknown, at: string): BenefitTerm {
  const o = asObject(v, at);
  return { kind: oneOf(BENEFIT_KINDS, o.kind, `${at}.kind`), summary: text(o.summary, `${at}.summary`, true) as string };
}

/** A full or partial terms body → a complete CardTermsInput (missing fields null / empty). */
export function validateTermsInput(body: unknown): CardTermsInput {
  const o = asObject(body);
  return {
    productName: text(o.productName, 'productName'),
    network: optionalOneOf(CARD_NETWORKS, o.network, 'network'),
    creditLine: money(o.creditLine, 'creditLine'),
    cashCreditLine: money(o.cashCreditLine, 'cashCreditLine'),
    rates: list(o.rates, 'rates', rate),
    fees: list(o.fees, 'fees', fee),
    rewards: rewards(o.rewards, 'rewards'),
    benefits: list(o.benefits, 'benefits', benefit),
    gracePeriodDays: number(o.gracePeriodDays, 'gracePeriodDays', 0, 60),
    termsAsOf: isoDate(o.termsAsOf, 'termsAsOf'),
  };
}

export function validateChoiceCategory(body: unknown, today: string = new Date().toISOString().slice(0, 10)): ChoiceCategory {
  const o = asObject(body);
  return {
    category: oneOf(REWARD_CATEGORIES, o.category, 'category'),
    setOn: isoDate(o.setOn, 'setOn') ?? today,
  };
}

export function validateCreditScore(v: unknown, at = 'creditScore'): CreditScoreTerm | null {
  if (v === null || v === undefined) return null;
  const o = asObject(v, at);
  const score = number(o.score, `${at}.score`, 300, 850, true) as number;
  if (!Number.isInteger(score)) throw new BadRequestException(`${at}.score must be a whole number`);
  return { score, source: oneOf(CREDIT_SCORE_SOURCES, o.source, `${at}.source`), asOf: isoDate(o.asOf, `${at}.asOf`, true) as string };
}

export interface ConfirmBody {
  /* null = confirm the extracted terms as they are. */
  terms: CardTermsInput | null;
  /* undefined = take the extracted score; null = store no score. */
  creditScore: CreditScoreTerm | null | undefined;
  kind: DocumentKind | null;
  editedFields: string[];
}

export function validateConfirmBody(body: unknown): ConfirmBody {
  const o = asObject(body ?? {});
  const edited = Array.isArray(o.editedFields) ? o.editedFields.filter((f): f is string => typeof f === 'string' && (TERMS_FIELDS as readonly string[]).includes(f)) : [];
  return {
    terms: o.terms === null || o.terms === undefined ? null : validateTermsInput(o.terms),
    creditScore: o.creditScore === undefined ? undefined : validateCreditScore(o.creditScore),
    kind: optionalOneOf(DOCUMENT_KINDS, o.kind, 'kind'),
    editedFields: edited,
  };
}
