import { describe, it, expect } from 'vitest';
import { activityCaption, activityTotals, chartRows, utilizationMark } from './activity';
import type { CardActivity } from './types';

const activity = (over: Partial<CardActivity> = {}): CardActivity => ({
  accountId: 'c1', from: '2026-10-01', to: '2026-12-16',
  months: [
    { month: '2026-10', spent: 120, paid: 100, count: 3 },
    { month: '2026-11', spent: 0, paid: 0, count: 0 },
    { month: '2026-12', spent: 80.5, paid: 0, count: 2 },
  ],
  balances: [
    { date: '2026-11-03', balance: 300 }, { date: '2026-11-28', balance: 250 },
    { date: '2026-12-15', balance: 310 }, { date: '2026-12-16', balance: 330.5 },
  ],
  creditLimit: 5000, ...over,
});

describe('chartRows', () => {
  it('takes the last snapshot of each month and null where none', () => {
    expect(chartRows(activity(), '2026-12-16')).toEqual([
      { month: '2026-10', label: 'Oct', spent: 120, paid: 100, balance: null },
      { month: '2026-11', label: 'Nov', spent: 0, paid: 0, balance: 250 },
      { month: '2026-12', label: 'Dec', spent: 80.5, paid: 0, balance: 330.5 },
    ]);
  });
});

describe('activityTotals', () => {
  it('sums spent, paid and the row count', () => {
    expect(activityTotals(activity().months)).toEqual({ spent: 200.5, paid: 100, count: 5 });
  });
});

describe('activityCaption', () => {
  it('no activity / no history / history since / nothing', () => {
    expect(activityCaption(activity({ months: activity().months.map((m) => ({ ...m, spent: 0, paid: 0, count: 0 })) }), '2026-12-16')).toBe('No activity in the last 3 months');
    expect(activityCaption(activity({ balances: [] }), '2026-12-16')).toBe('No balance history yet');
    expect(activityCaption(activity(), '2026-12-16')).toBe('Balance history since Nov 3');
    expect(activityCaption(activity({ balances: [{ date: '2026-10-01', balance: 1 }, ...activity().balances] }), '2026-12-16')).toBeNull();
  });
});

describe('utilizationMark', () => {
  it('is 30% of the limit, null without one', () => {
    expect(utilizationMark(5000)).toBe(1500);
    expect(utilizationMark(null)).toBeNull();
  });
});
