/* Rewards on the owner's own cards: which rate a category earns, which card to use,
   how much bonus spend a cap has left, and what a year's spend earned. Pure. */
import type { CardTermsView, RewardCategory, RewardTier, RewardsTerms } from '../documents/document-types';
import { periodBounds, PERIODS_PER_YEAR } from './periods';

export interface RateHit { rate: number; tierIndex: number | null; viaChoice: boolean }

/** Does this tier pay on the category today? A choice tier pays only on the owner's pick. */
function tierPays(terms: CardTermsView, tier: RewardTier, category: RewardCategory): { pays: boolean; viaChoice: boolean } {
  /* A choice tier that lists no options lets the owner pick any category (the API's
     setChoiceCategory accepts any pick then; the web mirrors this in rateFor). */
  const listed = tier.choice && tier.categories.length === 0 ? true : tier.categories.includes(category);
  if (!listed) return { pays: false, viaChoice: false };
  if (!tier.choice) return { pays: true, viaChoice: false };
  return { pays: terms.choiceCategory?.category === category, viaChoice: true };
}

export function rewardRateFor(terms: CardTermsView, category: RewardCategory, _today: string): RateHit {
  const rewards = terms.rewards;
  if (!rewards) return { rate: 0, tierIndex: null, viaChoice: false };
  let best: RateHit = { rate: rewards.base.rate, tierIndex: null, viaChoice: false };
  rewards.tiers.forEach((tier, i) => {
    const { pays, viaChoice } = tierPays(terms, tier, category);
    if (pays && tier.rate > best.rate) best = { rate: tier.rate, tierIndex: i, viaChoice };
  });
  return best;
}

/** Dollars earned per dollar spent at `rate`: cash back is a percent, points are rate × their value. */
export function valuePerDollar(rate: number, rewards: RewardsTerms): number {
  return rewards.unit === 'cashback' ? rate / 100 : (rate * rewards.pointValueCents) / 100;
}

export interface CardRanking { accountId: string; name: string; rate: number; centsPer100: number; viaChoice: boolean }

export function bestCardFor(cards: { accountId: string; name: string; terms: CardTermsView | null }[], category: RewardCategory, today: string): CardRanking[] {
  const out: CardRanking[] = [];
  for (const c of cards) {
    if (!c.terms?.rewards) continue;
    const hit = rewardRateFor(c.terms, category, today);
    out.push({
      accountId: c.accountId, name: c.name, rate: hit.rate,
      centsPer100: Math.round(valuePerDollar(hit.rate, c.terms.rewards) * 10_000),
      viaChoice: hit.viaChoice,
    });
  }
  return out.sort((a, b) => b.centsPer100 - a.centsPer100 || a.name.localeCompare(b.name));
}

export interface CapRoom { tierIndex: number; cap: number; spent: number; left: number; resetsOn: string }

/** Tiers that share one cap, as index groups (a tier with no sharedWith is its own group). */
function capGroups(tiers: RewardTier[]): number[][] {
  const seen = new Set<number>();
  const groups: number[][] = [];
  tiers.forEach((tier, i) => {
    if (!tier.cap || seen.has(i)) return;
    const group = [i, ...tier.cap.sharedWith.filter((j) => j !== i && tiers[j]?.cap)].sort((a, b) => a - b);
    group.forEach((j) => seen.add(j));
    groups.push(group);
  });
  return groups;
}

export function capHeadroom(terms: CardTermsView, spentInPeriodByTier: number[], today: string): CapRoom[] {
  const tiers = terms.rewards?.tiers ?? [];
  const out: CapRoom[] = [];
  for (const group of capGroups(tiers)) {
    const cap = tiers[group[0]].cap!;
    const spent = Math.round(group.reduce((sum, j) => sum + (spentInPeriodByTier[j] ?? 0), 0) * 100) / 100;
    const left = Math.max(0, Math.round((cap.amount - spent) * 100) / 100);
    const { resetsOn } = periodBounds(cap.period, today);
    for (const j of group) out.push({ tierIndex: j, cap: cap.amount, spent, left, resetsOn });
  }
  return out.sort((a, b) => a.tierIndex - b.tierIndex);
}

/**
 * What a year of spend (by reward category) earns on this card, in dollars. Each
 * tier pays its rate on the spend it covers up to its cap × periods per year — a
 * cap shared by several tiers is one yearly pool, filled by the higher rate first —
 * and the base rate pays on everything above a cap or outside every tier.
 */
export function annualRewardsValue(spend: Partial<Record<RewardCategory, number>>, terms: CardTermsView, _today: string): number {
  const rewards = terms.rewards;
  if (!rewards) return 0;
  const tiers = rewards.tiers;
  const poolLeft = new Map<number, number>(); // group leader index → yearly bonus spend left
  const leaderOf = new Map<number, number>();
  for (const group of capGroups(tiers)) {
    const cap = tiers[group[0]].cap!;
    poolLeft.set(group[0], cap.amount * PERIODS_PER_YEAR[cap.period]);
    group.forEach((j) => leaderOf.set(j, group[0]));
  }

  /* Highest-rate tiers draw on a shared pool first. */
  const order = tiers.map((t, i) => ({ t, i })).sort((a, b) => b.t.rate - a.t.rate);
  let total = 0;
  const remaining: Partial<Record<RewardCategory, number>> = { ...spend };
  for (const { t, i } of order) {
    for (const category of t.categories) {
      const amount = remaining[category] ?? 0;
      if (amount <= 0 || !tierPays(terms, t, category).pays) continue;
      let bonus = amount;
      const leader = leaderOf.get(i);
      if (leader !== undefined) {
        const left = poolLeft.get(leader) ?? 0;
        bonus = Math.min(amount, left);
        poolLeft.set(leader, left - bonus);
      }
      total += bonus * valuePerDollar(t.rate, rewards);
      remaining[category] = amount - bonus;
    }
  }
  for (const amount of Object.values(remaining)) total += (amount ?? 0) * valuePerDollar(rewards.base.rate, rewards);
  return Math.round(total * 100) / 100;
}
