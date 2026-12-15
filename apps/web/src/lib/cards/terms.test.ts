import { describe, it, expect } from 'vitest';
import { choiceCategoryOptions, deadlineLabel, describeFee, describeRate, describeRewards, rateFor, REWARD_CATEGORY_LABELS, termsAsOfLabel } from './terms';
import { kitTerms } from './terms.fixture';

const TODAY = '2026-12-15';
const t = kitTerms();

describe('describeRate', () => {
  it('reads an intro, a plain variable rate and a penalty', () => {
    expect(describeRate(t.rates[0], TODAY)).toBe('0% until Mar 31, 2028, then 24.74% variable');
    expect(describeRate(t.rates[2], TODAY)).toBe('27.74% variable');
    expect(describeRate(t.rates[4], TODAY)).toBe('up to 29.99% (penalty)');
  });
  it('falls back to the bank\'s wording when the intro has no date, and drops a past intro', () => {
    expect(describeRate({ ...t.rates[0], intro: { ...t.rates[0].intro!, endsOn: null } }, TODAY)).toBe('0% until the statement closing date in March 2028, then 24.74% variable');
    expect(describeRate(t.rates[0], '2028-04-01')).toBe('24.74% variable');
  });
});

describe('describeFee', () => {
  it('reads the four fee shapes', () => {
    expect(describeFee(t.fees[0], TODAY)).toBe('3% until Jan 25, 2027, then 5%');
    expect(describeFee(t.fees[1], TODAY)).toBe('5%');
    expect(describeFee(t.fees[2], TODAY)).toBe('3% of each purchase');
    expect(describeFee(t.fees[3], TODAY)).toBe('up to $41');
    expect(describeFee({ kind: 'annual', pct: null, min: null, max: null, flat: 95, introPct: null, introUntil: null, note: null }, TODAY)).toBe('$95 a year');
    expect(describeFee({ ...t.fees[1], min: 10 }, TODAY)).toBe('5% ($10 minimum)');
  });
});

describe('describeRewards', () => {
  it('says "not set yet" without a choice and names the pick with its date', () => {
    expect(describeRewards(t.rewards!, null)).toEqual([
      '3% in a category you choose — not set yet',
      '2% groceries & wholesale clubs',
      '1% on everything else',
      '$2,500 / quarter cap on the 3% and 2% tiers',
    ]);
    expect(describeRewards(t.rewards!, { category: 'gas', setOn: '2026-12-15' })[0]).toBe('3% in a category you choose — Gas & EV charging (set Dec 15)');
  });
  it('values points', () => {
    expect(describeRewards({ unit: 'points', pointValueCents: 1.25, base: { rate: 1 }, tiers: [{ rate: 3, categories: ['dining', 'streaming'], choice: false, cap: null }], exclusions: [], bonusProgram: null }, null)).toEqual([
      '3x points dining & streaming',
      '1x points on everything else',
    ]);
  });
});

describe('deadlineLabel', () => {
  it('names the deadline with days left and what follows', () => {
    expect(deadlineLabel({ kind: 'intro_purchase_end', on: '2028-03-31', daysLeft: 472, then: '24.74% variable' })).toBe('0% on purchases ends Mar 31, 2028 (472 days) — then 24.74% variable');
    expect(deadlineLabel({ kind: 'transfer_window_close', on: '2027-01-25', daysLeft: 41, then: 'new transfers at 24.74% variable' })).toBe('Balance-transfer window closes Jan 25, 2027 (41 days) — then new transfers at 24.74% variable');
    expect(deadlineLabel({ kind: 'choice_change', on: '2027-01-01', daysLeft: 1, then: 'you can change the 3% category' })).toBe('Choice category unlocks Jan 1, 2027 (1 day) — then you can change the 3% category');
  });
});

describe('choiceCategoryOptions / termsAsOfLabel / labels', () => {
  it('lists the choice tier\'s categories, empty without one', () => {
    expect(choiceCategoryOptions(t.rewards!).map((o) => o.value)).toEqual(['gas', 'online_retail', 'dining', 'travel', 'drugstore', 'home_improvement']);
    expect(choiceCategoryOptions(t.rewards!)[0].label).toBe('Gas & EV charging');
    expect(choiceCategoryOptions({ ...t.rewards!, tiers: [t.rewards!.tiers[1]] })).toEqual([]);
    const open = { ...t.rewards!, tiers: [{ ...t.rewards!.tiers[0], categories: [] }, t.rewards!.tiers[1]] };
    expect(choiceCategoryOptions(open).map((o) => o.value)).toHaveLength(10);
    const chosen = { ...kitTerms({ category: 'online_retail', setOn: '2026-12-01' }), rewards: open };
    expect(rateFor(chosen, 'online_retail')).toEqual({ rate: 3, tierIndex: 0, viaChoice: true });
    expect(rateFor(chosen, 'gas').rate).toBe(1);
  });
  it('says where the terms came from', () => {
    expect(termsAsOfLabel(t)).toBe('Terms read on Nov 26, 2026');
    expect(termsAsOfLabel({ ...t, sourceDocumentIds: [], termsAsOf: null })).toBe('Terms entered by hand');
  });
  it('labels every reward category', () => {
    expect(REWARD_CATEGORY_LABELS.other).toBe('Everything else');
    expect(Object.keys(REWARD_CATEGORY_LABELS)).toHaveLength(11);
  });
});
