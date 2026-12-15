import { describe, expect, it } from 'vitest';
import { rewardCategoryOf, spendByRewardCategory } from './reward-categories';
import type { Transaction } from '@/lib/dashboard/types';

const tx = (name: string, amount: number, category: string | null, accountType = 'checking'): Transaction => ({
  id: name, name, amount, date: '2026-10-01', source: 'manual',
  categoryRef: category ? { id: category, name: category, icon: '', color: '', type: 'expense' } : null,
  bankAccount: { id: 'a', bankName: 'B', accountName: 'A', accountType, color: '', balance: 0 },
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
