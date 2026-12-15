import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { validateChoiceCategory, validateConfirmBody, validateTermsInput } from './terms-validation';

const base = {
  productName: 'Gold', network: 'amex', creditLine: 5000, cashCreditLine: null,
  rates: [{ kind: 'purchase', apr: 21.5, variable: true, label: null, intro: null }],
  fees: [{ kind: 'annual', pct: null, min: null, max: null, flat: 250, introPct: null, introUntil: null, note: null }],
  rewards: { unit: 'points', pointValueCents: 1, base: { rate: 1 }, tiers: [{ rate: 4, categories: ['dining', 'groceries'], choice: false, cap: { amount: 25000, period: 'year', sharedWith: [] } }], exclusions: [], bonusProgram: null },
  benefits: [{ kind: 'purchase_protection', summary: 'Covers theft for 90 days' }],
  gracePeriodDays: 25, termsAsOf: '2026-12-01',
};

describe('validateTermsInput', () => {
  it('accepts a full body and keeps its values', () => {
    const t = validateTermsInput(base);
    expect(t.productName).toBe('Gold');
    expect(t.rates[0]).toEqual({ kind: 'purchase', apr: 21.5, variable: true, label: null, intro: null });
    expect(t.rewards?.tiers[0].cap).toEqual({ amount: 25000, period: 'year', sharedWith: [] });
    expect(t.benefits[0].kind).toBe('purchase_protection');
  });

  it('rejects an APR over 100', () => {
    expect(() => validateTermsInput({ ...base, rates: [{ ...base.rates[0], apr: 120 }] })).toThrow(BadRequestException);
    expect(() => validateTermsInput({ ...base, rates: [{ ...base.rates[0], intro: { apr: 101, endsOn: null, endsText: null, offerId: null, postingBy: null } }] })).toThrow(BadRequestException);
  });

  it('rejects an unknown rate or fee kind and a bad date', () => {
    expect(() => validateTermsInput({ ...base, rates: [{ ...base.rates[0], kind: 'mystery' }] })).toThrow(BadRequestException);
    expect(() => validateTermsInput({ ...base, fees: [{ ...base.fees[0], kind: 'mystery' }] })).toThrow(BadRequestException);
    expect(() => validateTermsInput({ ...base, termsAsOf: '12/01/2026' })).toThrow(BadRequestException);
  });

  it('drops unknown keys and fills missing fields with null or empty lists', () => {
    const t = validateTermsInput({ productName: 'Blue', id: 'evil', userId: 'u9', rates: [{ kind: 'purchase', apr: 19, variable: false, extra: 1 }] }) as Record<string, unknown>;
    expect(Object.keys(t).sort()).toEqual(['benefits', 'cashCreditLine', 'creditLine', 'fees', 'gracePeriodDays', 'network', 'productName', 'rates', 'rewards', 'termsAsOf']);
    expect(t.rates).toEqual([{ kind: 'purchase', apr: 19, variable: false, label: null, intro: null }]);
    expect(t.fees).toEqual([]);
    expect(t.rewards).toBeNull();
  });
});

describe('validateChoiceCategory', () => {
  it('rejects a choice category outside the key set', () => {
    expect(() => validateChoiceCategory({ category: 'crypto' })).toThrow(BadRequestException);
    expect(() => validateChoiceCategory({ category: 'gas', setOn: 'yesterday' })).toThrow(BadRequestException);
  });
  it('defaults setOn to today', () => {
    const c = validateChoiceCategory({ category: 'gas' }, '2026-12-15');
    expect(c).toEqual({ category: 'gas', setOn: '2026-12-15' });
  });
});

describe('validateConfirmBody', () => {
  it('reads terms, score, kind and the edited fields', () => {
    const c = validateConfirmBody({ terms: base, creditScore: { score: 712, source: 'experian', asOf: '2026-11-26' }, kind: 'welcome_kit', editedFields: ['creditLine', 'bogus'] });
    expect(c.terms?.creditLine).toBe(5000);
    expect(c.creditScore).toEqual({ score: 712, source: 'experian', asOf: '2026-11-26' });
    expect(c.kind).toBe('welcome_kit');
    expect(c.editedFields).toEqual(['creditLine']);
  });
  it('accepts an empty body (confirm what was extracted) and rejects a score out of range', () => {
    expect(validateConfirmBody({})).toEqual({ terms: null, creditScore: undefined, kind: null, editedFields: [] });
    expect(() => validateConfirmBody({ creditScore: { score: 900, source: 'experian', asOf: '2026-11-26' } })).toThrow(BadRequestException);
  });
});
