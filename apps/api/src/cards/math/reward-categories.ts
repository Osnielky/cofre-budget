/* Maps a budget category's name to the reward category key a card's terms use.
   Stage one is a name match on the default categories; a per-user editable map is
   a stage-two follow-up (spec: reward_category_map). */
import type { RewardCategory } from '../documents/document-types';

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
