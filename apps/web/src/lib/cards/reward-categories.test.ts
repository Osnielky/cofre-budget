import { describe, expect, it } from 'vitest';
import { rewardCategoryOf, spendByRewardCategory, spentByTier } from './reward-categories';
import { kitTerms } from './terms.fixture';
import type { Transaction } from '@/lib/dashboard/types';

const tx = (name: string, amount: number, category: string | null, accountType = 'checking', account = 'a', date = '2026-10-01'): Transaction => ({
  id: name, name, amount, date, source: 'manual',
  categoryRef: category ? { id: category, name: category, icon: '', color: '', type: 'expense' } : null,
  bankAccount: { id: account, bankName: 'B', accountName: 'A', accountType, color: '', balance: 0 },
  projectId: null,
});

describe('rewardCategoryOf', () => {
  it('mirrors the API mapping of budget category names to reward categories', () => {
    expect(rewardCategoryOf('Groceries')).toBe('groceries');
    expect(rewardCategoryOf('Dining & Restaurants')).toBe('dining');
    expect(rewardCategoryOf('Gas')).toBe('gas');
    expect(rewardCategoryOf('Home Depot runs')).toBe('home_improvement');
    expect(rewardCategoryOf('Rent')).toBe('other');
    expect(rewardCategoryOf('')).toBe('other');
  });
});

describe('spendByRewardCategory', () => {
  it('sums money out per reward category and skips income, transfers and tracking accounts', () => {
    const rows = [
      tx('Whole Foods', -120.5, 'Groceries'),
      tx('Trader Joes', -79.5, 'Groceries'),
      tx('Shell', -40, 'Gas'),
      tx('Paycheck', 2500, 'Income'),
      tx('Brokerage buy', -500, 'Groceries', 'investment'),
      tx('Rent', -1800, 'Rent'),
    ];
    expect(spendByRewardCategory(rows)).toEqual({ groceries: 200, gas: 40, other: 1800 });
  });
});

describe('spentByTier', () => {
  it('sums this cap period\'s money out on the card per tier, counting the choice tier only on the chosen category', () => {
    const terms = kitTerms({ category: 'gas', setOn: '2026-10-01' });
    const rows = [
      tx('Shell', -40, 'Gas'),
      tx('Whole Foods', -100, 'Groceries'),
      tx('Costco', -50, 'Groceries', 'checking', 'b'),
      tx('Chipotle', -30, 'Dining'),
      tx('Shell Sep', -500, 'Gas', 'checking', 'a', '2026-09-30'),
      tx('Refund', 20, 'Gas'),
    ];
    expect(spentByTier(terms, rows, 'a', '2026-10-16')).toEqual([40, 100]);
    expect(spentByTier(kitTerms(), rows, 'a', '2026-10-16')).toEqual([0, 100]);
  });
});
