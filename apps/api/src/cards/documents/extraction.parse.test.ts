import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { ExtractionParseError, monthEndFromText, parseExtraction } from './extraction.parse';

const fixture = readFileSync(join(__dirname, 'fixtures/welcome-kit.extracted.json'), 'utf8');
const base = () => JSON.parse(fixture);

describe('parseExtraction', () => {
  it('parses the welcome kit fixture', () => {
    const out = parseExtraction(fixture);
    expect(out.kind).toBe('welcome_kit');
    expect(out.termsAsOf).toBe('2026-11-26');
    expect(out.terms.creditLine).toBe(6000);
    expect(out.terms.cashCreditLine).toBe(1200);
    const purchase = out.terms.rates.find((r) => r.kind === 'purchase')!;
    expect(purchase).toMatchObject({ apr: 24.74, variable: true, intro: { apr: 0, endsOn: '2028-03-31', endsText: 'statement closing date in March 2028', offerId: 'LR3302237' } });
    const transfer = out.terms.rates.find((r) => r.kind === 'balance_transfer')!;
    expect(transfer.intro?.postingBy).toBe('2027-01-25');
    expect(out.terms.rates.filter((r) => r.kind === 'cash_advance').map((r) => r.apr)).toEqual([27.74, 29.49]);
    expect(out.terms.rates.find((r) => r.kind === 'penalty')?.apr).toBe(29.99);
    expect(out.terms.fees.find((f) => f.kind === 'balance_transfer')).toMatchObject({ pct: 5, introPct: 3, introUntil: '2027-01-25' });
    expect(out.terms.fees.find((f) => f.kind === 'cash_advance')).toMatchObject({ pct: 5 });
    expect(out.terms.fees.find((f) => f.kind === 'foreign_transaction')).toMatchObject({ pct: 3 });
    expect(out.terms.fees.find((f) => f.kind === 'late_payment')).toMatchObject({ max: 41 });
    expect(out.terms.rewards?.unit).toBe('cashback');
    expect(out.terms.rewards?.base.rate).toBe(1);
    expect(out.terms.rewards?.tiers[0]).toMatchObject({ rate: 3, choice: true, cap: { amount: 2500, period: 'quarter', sharedWith: [1] } });
    expect(out.terms.rewards?.tiers[1]).toMatchObject({ rate: 2, categories: ['groceries', 'wholesale'] });
    expect(out.terms.gracePeriodDays).toBe(25);
    expect(out.creditScore).toEqual({ score: 712, source: 'experian', asOf: '2026-11-26' });
    expect(out.digest.length).toBeGreaterThan(0);
    expect(out.confidence.rates).toBe('high');
  });

  it('derives a month-end from endsText when endsOn is missing', () => {
    expect(monthEndFromText('statement closing date in March 2028', '2026-11-26')).toBe('2028-03-31');
    expect(monthEndFromText('through January 25, 2027', '2026-11-26')).toBe('2027-01-25');
    expect(monthEndFromText('nothing dated', '2026-11-26')).toBeNull();
  });

  it('strips percent signs and rejects impossible APRs', () => {
    const raw = base();
    raw.terms.rates = [
      { kind: 'purchase', apr: '24.74%', variable: true, label: null, intro: null },
      { kind: 'cash_advance', apr: 140, variable: true, label: null, intro: null },
    ];
    const out = parseExtraction(JSON.stringify(raw));
    expect(out.terms.rates).toHaveLength(1);
    expect(out.terms.rates[0].apr).toBe(24.74);
  });

  it('drops an unknown reward category to other and an unknown kind to other', () => {
    const raw = base();
    raw.kind = 'brochure';
    raw.terms.rewards.tiers[1].categories = ['groceries', 'pet supplies'];
    const out = parseExtraction(JSON.stringify(raw));
    expect(out.kind).toBe('other');
    expect(out.terms.rewards?.tiers[1].categories).toEqual(['groceries', 'other']);
  });

  it('drops unknown keys and keeps nulls where the document says nothing', () => {
    const raw = base();
    raw.terms.somethingElse = 1;
    raw.terms.gracePeriodDays = null;
    raw.creditScore = null;
    const out = parseExtraction(JSON.stringify(raw)) as any;
    expect(out.terms.somethingElse).toBeUndefined();
    expect(out.terms.gracePeriodDays).toBeNull();
    expect(out.creditScore).toBeNull();
  });

  it('rejects a credit score outside 300–850', () => {
    const raw = base();
    raw.creditScore.score = 9000;
    expect(parseExtraction(JSON.stringify(raw)).creditScore).toBeNull();
  });

  it('throws invalid_json on prose with no object', () => {
    expect(() => parseExtraction('Sorry, I could not read this document.')).toThrow(ExtractionParseError);
    try { parseExtraction('no json here'); } catch (e) { expect((e as ExtractionParseError).code).toBe('invalid_json'); }
  });

  it('throws invalid_shape when terms is missing', () => {
    try { parseExtraction('{"kind":"agreement"}'); expect.fail('should throw'); } catch (e) { expect((e as ExtractionParseError).code).toBe('invalid_shape'); }
  });

  it('reads the object out of surrounding prose', () => {
    const out = parseExtraction(`Here is the result:\n${fixture}\nDone.`);
    expect(out.kind).toBe('welcome_kit');
  });

  it('caps the digest', () => {
    const raw = base();
    raw.digest = Array.from({ length: 50 }, (_, i) => ({ section: `S${i}`, points: Array.from({ length: 20 }, (_, j) => `p${j}`) }));
    const out = parseExtraction(JSON.stringify(raw));
    expect(out.digest).toHaveLength(40);
    expect(out.digest[0].points).toHaveLength(12);
  });
});
