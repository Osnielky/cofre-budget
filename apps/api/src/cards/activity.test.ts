import { describe, it, expect } from 'vitest';
import { bucketMonths, monthKeys, rangeFor } from './activity';

describe('card activity buckets', () => {
  it('monthKeys lists every month inclusive', () => {
    expect(monthKeys('2026-01-01', '2026-03-15')).toEqual(['2026-01', '2026-02', '2026-03']);
  });

  it('rangeFor covers 12 calendar months ending today', () => {
    expect(rangeFor('2026-12-16', 12)).toEqual({ from: '2026-01-01', to: '2026-12-16' });
    expect(rangeFor('2026-02-10', 3)).toEqual({ from: '2025-12-01', to: '2026-02-10' });
  });

  it('credit: charges are spent, payments are paid, months zero-filled', () => {
    const m = bucketMonths(
      [{ date: '2026-11-03', amount: -40.25 }, { date: '2026-11-20', amount: 100 }, { date: '2026-12-01', amount: -9.99 }],
      ['2026-10', '2026-11', '2026-12'],
      'credit',
    );
    expect(m).toEqual([
      { month: '2026-10', spent: 0, paid: 0, count: 0 },
      { month: '2026-11', spent: 40.25, paid: 100, count: 2 },
      { month: '2026-12', spent: 9.99, paid: 0, count: 1 },
    ]);
  });

  it('no rows → every month zero', () => {
    const m = bucketMonths([], monthKeys('2026-01-01', '2026-12-16'), 'credit');
    expect(m).toHaveLength(12);
    expect(m.every((x) => x.count === 0 && x.spent === 0 && x.paid === 0)).toBe(true);
  });
});
