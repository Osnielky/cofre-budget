/* Mirror of apps/api/src/cards/math/reward-categories.ts — keep the rules identical.
   Maps a budget category's name to the reward category key a card's terms use. */
import type { CardTermsView, RewardCategory } from './types';
import { periodStart, tierLists } from './terms';
import type { Transaction } from '@/lib/dashboard/types';
import { inCashFlow } from '@/lib/dashboard/derive';

const RULES: ReadonlyArray<[RewardCategory, RegExp]> = [
  ['groceries', /grocer|supermarket/],
  ['dining', /dining|restaurant|food|coffee|cafe|takeout|take-out|fast food/],
  ['gas', /\bgas\b|fuel|transport|car\b|auto|ev charg/],
  ['travel', /travel|flight|hotel|airline|vacation|airbnb|lodging/],
  ['streaming', /subscription|streaming|netflix|spotify/],
  ['drugstore', /health|pharmac|drugstore|drug store|cvs|walgreens/],
  ['transit', /transit|commut|subway|bus\b|train|metro|rail/],
  ['wholesale', /wholesale|costco|sam'?s club|bj'?s/],
  ['home_improvement', /home improvement|hardware|home depot|lowe'?s/],
  ['online_retail', /shopping|online|amazon|retail/],
];

export function rewardCategoryOf(categoryName: string): RewardCategory {
  const name = (categoryName || '').toLowerCase();
  for (const [key, re] of RULES) if (re.test(name)) return key;
  return 'other';
}

/** Per reward tier of `terms`: this cap period's money out on the card that the tier pays on
    (the choice tier only on the chosen category). Mirror of the API's spentByTier in
    ai-read-tools.service.ts getBestCardFor. A tier without a cap counts its quarter. */
export function spentByTier(terms: CardTermsView, rows: Transaction[], accountId: string, today: string): number[] {
  const tiers = terms.rewards?.tiers ?? [];
  const chosen = terms.choiceCategory?.category ?? null;
  return tiers.map((tier) => {
    const from = periodStart(tier.cap?.period ?? 'quarter', today);
    let sum = 0;
    for (const t of rows) {
      const amount = Number(t.amount);
      if (!(amount < 0) || !inCashFlow(t) || t.bankAccount?.id !== accountId || t.date < from || t.date > today) continue;
      const key = rewardCategoryOf(t.categoryRef?.name ?? '');
      if (!tierLists(tier, key)) continue;
      if (tier.choice && key !== chosen) continue;
      sum -= amount;
    }
    return +sum.toFixed(2);
  });
}

/** Money out per reward category (the dashboard's cash-flow rule; income and transfers skipped). */
export function spendByRewardCategory(rows: Transaction[]): Partial<Record<RewardCategory, number>> {
  const out: Partial<Record<RewardCategory, number>> = {};
  for (const t of rows) {
    const amount = Number(t.amount);
    if (!(amount < 0) || !inCashFlow(t)) continue;
    const key = rewardCategoryOf(t.categoryRef?.name ?? '');
    out[key] = +((out[key] ?? 0) - amount).toFixed(2);
  }
  return out;
}
