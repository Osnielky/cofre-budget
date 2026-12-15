import { describe, it, expect } from 'vitest';
import { rewardCategoryOf } from './reward-categories';

describe('rewardCategoryOf', () => {
  it('maps the default category names', () => {
    expect(rewardCategoryOf('Food & Dining')).toBe('dining');
    expect(rewardCategoryOf('Restaurants')).toBe('dining');
    expect(rewardCategoryOf('Groceries')).toBe('groceries');
    expect(rewardCategoryOf('Transport')).toBe('gas');
    expect(rewardCategoryOf('Fuel')).toBe('gas');
    expect(rewardCategoryOf('Travel')).toBe('travel');
    expect(rewardCategoryOf('Flights & Hotels')).toBe('travel');
    expect(rewardCategoryOf('Subscriptions')).toBe('streaming');
    expect(rewardCategoryOf('Health')).toBe('drugstore');
    expect(rewardCategoryOf('Pharmacy')).toBe('drugstore');
    expect(rewardCategoryOf('Transit pass')).toBe('transit');
    expect(rewardCategoryOf('Shopping')).toBe('online_retail');
    expect(rewardCategoryOf('Costco')).toBe('wholesale');
    expect(rewardCategoryOf("Sam's Club")).toBe('wholesale');
    expect(rewardCategoryOf('Home Improvement')).toBe('home_improvement');
    expect(rewardCategoryOf('Hardware store')).toBe('home_improvement');
  });
  it('falls back to other', () => {
    expect(rewardCategoryOf('Candy & Sweets')).toBe('other');
    expect(rewardCategoryOf('')).toBe('other');
  });
});
