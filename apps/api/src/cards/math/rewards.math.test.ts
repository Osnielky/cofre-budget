import { describe, it, expect } from 'vitest';
import { annualRewardsValue, bestCardFor, capHeadroom, rewardRateFor, valuePerDollar } from './rewards.math';
import { kitTerms, TODAY } from './fixture';
import type { CardTermsView } from '../documents/document-types';

const chosen = kitTerms({ category: 'online_retail', setOn: '2026-12-01' });

describe('rewardRateFor', () => {
  it('returns 3 for the chosen category and 1 for an unchosen choice category', () => {
    expect(rewardRateFor(chosen, 'online_retail', TODAY)).toEqual({ rate: 3, tierIndex: 0, viaChoice: true });
    expect(rewardRateFor(chosen, 'gas', TODAY)).toEqual({ rate: 1, tierIndex: null, viaChoice: false });
    expect(rewardRateFor(kitTerms(), 'gas', TODAY)).toEqual({ rate: 1, tierIndex: null, viaChoice: false });
  });
  it('a choice tier that lists no categories pays on whatever the owner picked', () => {
    const open: CardTermsView = { ...chosen, rewards: { ...chosen.rewards!, tiers: [{ ...chosen.rewards!.tiers[0], categories: [] }, chosen.rewards!.tiers[1]] } };
    expect(rewardRateFor(open, 'online_retail', TODAY)).toEqual({ rate: 3, tierIndex: 0, viaChoice: true });
    expect(rewardRateFor(open, 'gas', TODAY)).toEqual({ rate: 1, tierIndex: null, viaChoice: false });
  });
  it('returns 2 for groceries', () => {
    expect(rewardRateFor(chosen, 'groceries', TODAY)).toEqual({ rate: 2, tierIndex: 1, viaChoice: false });
    expect(rewardRateFor(chosen, 'other', TODAY)).toEqual({ rate: 1, tierIndex: null, viaChoice: false });
  });
  it('a card without rewards earns 0', () => {
    expect(rewardRateFor({ ...kitTerms(), rewards: null }, 'groceries', TODAY)).toEqual({ rate: 0, tierIndex: null, viaChoice: false });
  });
});

describe('bestCardFor', () => {
  const grocery2: CardTermsView = {
    ...kitTerms(),
    rewards: { unit: 'cashback', pointValueCents: 1, base: { rate: 1 }, tiers: [{ rate: 2, categories: ['groceries', 'online_retail'], choice: false, cap: null }], exclusions: [], bonusProgram: null },
  };
  const points: CardTermsView = {
    ...kitTerms(),
    rewards: { unit: 'points', pointValueCents: 1.25, base: { rate: 1 }, tiers: [{ rate: 2, categories: ['online_retail'], choice: false, cap: null }], exclusions: [], bonusProgram: null },
  };
  it('ranks a 3% choice card above a 2% grocery card and omits a card without terms', () => {
    const ranked = bestCardFor([
      { accountId: 'b', name: 'Freedom', terms: grocery2 },
      { accountId: 'a', name: 'Cash Rewards', terms: chosen },
      { accountId: 'c', name: 'Gold', terms: null },
      { accountId: 'd', name: 'Points', terms: points },
    ], 'online_retail', TODAY);
    expect(ranked.map((r) => [r.accountId, r.rate, r.centsPer100, r.viaChoice])).toEqual([
      ['a', 3, 300, true], ['d', 2, 250, false], ['b', 2, 200, false],
    ]);
  });
  it('values points by their cents', () => {
    expect(valuePerDollar(2, points.rewards!)).toBeCloseTo(0.025);
    expect(valuePerDollar(3, chosen.rewards!)).toBeCloseTo(0.03);
  });
});

describe('capHeadroom', () => {
  it('pools the shared quarterly cap and resets on 2027-01-01', () => {
    const rows = capHeadroom(chosen, [1800, 400], TODAY);
    expect(rows).toEqual([
      { tierIndex: 0, cap: 2500, spent: 2200, left: 300, resetsOn: '2027-01-01' },
      { tierIndex: 1, cap: 2500, spent: 2200, left: 300, resetsOn: '2027-01-01' },
    ]);
    expect(capHeadroom(chosen, [3000, 0], TODAY)[0].left).toBe(0);
  });
  it('is empty without capped tiers', () => {
    expect(capHeadroom({ ...kitTerms(), rewards: null }, [], TODAY)).toEqual([]);
  });
});

describe('annualRewardsValue', () => {
  it('applies the $2,500 quarterly cap four times', () => {
    // 15,000 of groceries: 10,000 at 2% + 5,000 at 1%; 1,000 of dining with no choice set earns the base 1%.
    expect(annualRewardsValue({ groceries: 15000, dining: 1000 }, kitTerms(), TODAY)).toBeCloseTo(260);
  });
  it('shares the cap between the 3% and 2% tiers, higher rate first', () => {
    // chosen online_retail 8,000 + groceries 4,000: 8,000 at 3% + 2,000 at 2% + 2,000 at 1% = 240 + 40 + 20
    expect(annualRewardsValue({ online_retail: 8000, groceries: 4000 }, chosen, TODAY)).toBeCloseTo(300);
  });
  it('is zero without rewards', () => {
    expect(annualRewardsValue({ groceries: 500 }, { ...kitTerms(), rewards: null }, TODAY)).toBe(0);
  });
});
