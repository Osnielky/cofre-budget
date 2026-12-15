import { describe, it, expect } from 'vitest';
import { costOf } from './cost.math';
import { kitTerms, TODAY } from './fixture';

describe('costOf', () => {
  it('a $500 cash advance = $25 fee + $12.29 interest at 29.49%', () => {
    expect(costOf(kitTerms(), { kind: 'cash_advance', amount: 500 }, TODAY)).toMatchObject({ fee: 25, apr: 29.49, firstMonthInterest: 12.29, total: 37.29 });
  });
  it('foreign $100 = $3', () => {
    expect(costOf(kitTerms(), { kind: 'foreign', amount: 100 }, TODAY)).toMatchObject({ fee: 3, apr: null, firstMonthInterest: 0, total: 3 });
  });
  it('late = $41 with the penalty APR', () => {
    expect(costOf(kitTerms(), { kind: 'late', amount: 1000 }, TODAY)).toMatchObject({ fee: 41, apr: 29.99, firstMonthInterest: 24.99, total: 65.99 });
  });
  it('a balance transfer inside the window costs the intro fee at 0%, after it the full fee at the go-to rate', () => {
    expect(costOf(kitTerms(), { kind: 'balance_transfer', amount: 1000 }, TODAY)).toMatchObject({ fee: 30, apr: 0, firstMonthInterest: 0, total: 30 });
    expect(costOf(kitTerms(), { kind: 'balance_transfer', amount: 1000 }, '2027-02-01')).toMatchObject({ fee: 50, apr: 24.74, firstMonthInterest: 20.62, total: 70.62 });
  });
  it('is null when the terms lack the kind', () => {
    expect(costOf({ ...kitTerms(), fees: [], rates: [] }, { kind: 'foreign', amount: 100 }, TODAY)).toBeNull();
  });
});
