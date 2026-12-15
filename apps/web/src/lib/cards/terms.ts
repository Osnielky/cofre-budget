/* Plain-language readings of a card's terms, plus the small pieces of reward math the
   Cards page needs (the API's cards/math is the authority; this mirrors what the tiles
   show, never anything the advisor says). Dates are YYYY-MM-DD strings. */
import type {
  CardTermsView, ChoiceCategory, Deadline, DeadlineKind, FeeTerm, RateTerm, RewardCategory, RewardsTerms,
} from './types';

export const REWARD_CATEGORY_LABELS: Record<RewardCategory, string> = {
  dining: 'Dining', groceries: 'Groceries', gas: 'Gas & EV charging', travel: 'Travel', streaming: 'Streaming',
  drugstore: 'Drugstores', transit: 'Transit', online_retail: 'Online shopping', wholesale: 'Wholesale clubs',
  home_improvement: 'Home improvement', other: 'Everything else',
};

const RATE_KIND_LABELS: Record<RateTerm['kind'], string> = {
  purchase: 'purchases', balance_transfer: 'balance transfers', cash_advance: 'cash advances', penalty: 'penalty',
};

function utcDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
export function longDate(iso: string): string {
  return new Date(utcDay(iso)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
export function shortDay(iso: string): string {
  return new Date(utcDay(iso)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
export function daysBetween(from: string, to: string): number {
  return Math.round((utcDay(to) - utcDay(from)) / 86_400_000);
}
const pct = (n: number) => `${n}%`;
const money = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const lower = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);

/** Is the intro still ahead of `today`? An undated intro (phrase only) counts as running. */
export function introRunning(rate: RateTerm, today: string): boolean {
  return !!rate.intro && (rate.intro.endsOn === null || rate.intro.endsOn >= today);
}

export function describeRate(r: RateTerm, today: string): string {
  if (r.kind === 'penalty') return `up to ${pct(r.apr)} (penalty)`;
  const goTo = `${pct(r.apr)}${r.variable ? ' variable' : ''}`;
  if (!introRunning(r, today)) return goTo;
  const until = r.intro!.endsOn ? longDate(r.intro!.endsOn) : r.intro!.endsText ? `the ${r.intro!.endsText}` : 'the intro period ends';
  return `${pct(r.intro!.apr)} until ${until}, then ${goTo}`;
}

export function describeFee(f: FeeTerm, today: string): string {
  if (f.kind === 'annual') return f.flat !== null ? `${money(f.flat)} a year` : f.note ?? 'annual fee';
  if (f.pct !== null) {
    const base = f.kind === 'foreign_transaction' ? `${pct(f.pct)} of each purchase` : pct(f.pct);
    const bounds = f.min !== null && f.max !== null ? ` (${money(f.min)}–${money(f.max)})` : f.min !== null ? ` (${money(f.min)} minimum)` : f.max !== null ? ` (up to ${money(f.max)})` : '';
    if (f.introPct !== null && f.introUntil && f.introUntil >= today) return `${pct(f.introPct)} until ${longDate(f.introUntil)}, then ${pct(f.pct)}${bounds}`;
    return `${base}${bounds}`;
  }
  if (f.max !== null) return `up to ${money(f.max)}`;
  if (f.flat !== null) return money(f.flat);
  return f.note ?? '—';
}

function rateWord(rw: RewardsTerms, rate: number): string {
  return rw.unit === 'cashback' ? pct(rate) : `${rate}x ${rw.unit}`;
}

function listCategories(categories: RewardCategory[]): string {
  const labels = categories.map((c) => lower(REWARD_CATEGORY_LABELS[c]));
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} & ${labels[labels.length - 1]}`;
}

export function describeRewards(rw: RewardsTerms, choice: ChoiceCategory | null): string[] {
  const lines: string[] = [];
  rw.tiers.forEach((tier) => {
    if (tier.choice) {
      const pick = choice && tier.categories.includes(choice.category)
        ? `${REWARD_CATEGORY_LABELS[choice.category]} (set ${shortDay(choice.setOn)})`
        : 'not set yet';
      lines.push(`${rateWord(rw, tier.rate)} in a category you choose — ${pick}`);
    } else {
      lines.push(`${rateWord(rw, tier.rate)} ${listCategories(tier.categories)}`);
    }
  });
  lines.push(`${rateWord(rw, rw.base.rate)} on everything else`);
  const seen = new Set<number>();
  rw.tiers.forEach((tier, i) => {
    if (!tier.cap || seen.has(i)) return;
    const group = [i, ...tier.cap.sharedWith.filter((j) => j !== i && rw.tiers[j]?.cap)];
    group.forEach((j) => seen.add(j));
    const rates = group.map((j) => pct(rw.tiers[j].rate));
    const tiers = rates.length > 1 ? `${rates.slice(0, -1).join(', ')} and ${rates[rates.length - 1]} tiers` : `${rates[0]} tier`;
    lines.push(`${money(tier.cap.amount)} / ${tier.cap.period} cap on the ${tiers}`);
  });
  return lines;
}

const DEADLINE_TITLES: Record<DeadlineKind, (introApr: number) => string> = {
  intro_purchase_end: (apr) => `${pct(apr)} on purchases ends`,
  intro_transfer_end: (apr) => `${pct(apr)} on balance transfers ends`,
  transfer_window_close: () => 'Balance-transfer window closes',
  transfer_fee_intro_end: () => 'Intro transfer fee ends',
  choice_change: () => 'Choice category unlocks',
};

export function deadlineTitle(d: Deadline, introApr = 0): string {
  return `${DEADLINE_TITLES[d.kind](introApr)} ${longDate(d.on)}`;
}

export function daysLeftLabel(days: number): string {
  if (days <= 0) return 'today';
  return days === 1 ? '1 day' : `${days} days`;
}

export function deadlineLabel(d: Deadline, introApr = 0): string {
  return `${deadlineTitle(d, introApr)} (${daysLeftLabel(d.daysLeft)}) — then ${d.then}`;
}

export function choiceCategoryOptions(rw: RewardsTerms): { value: RewardCategory; label: string }[] {
  const tier = rw.tiers.find((t) => t.choice);
  if (!tier) return [];
  /* A choice tier that lists no options lets the owner pick any category (API rule). */
  const values = tier.categories.length > 0 ? tier.categories : (Object.keys(REWARD_CATEGORY_LABELS) as RewardCategory[]).filter((c) => c !== 'other');
  return values.map((value) => ({ value, label: REWARD_CATEGORY_LABELS[value] }));
}

/** Does this tier cover the category? A choice tier with no listed options covers any. */
export function tierLists(tier: { choice: boolean; categories: RewardCategory[] }, category: RewardCategory): boolean {
  return tier.choice && tier.categories.length === 0 ? true : tier.categories.includes(category);
}

export function termsAsOfLabel(t: CardTermsView): string {
  return t.sourceDocumentIds.length > 0 && t.termsAsOf ? `Terms read on ${longDate(t.termsAsOf)}` : 'Terms entered by hand';
}

/* ── Small reward math mirrored from apps/api/src/cards/math (tiles only). ── */

export function rateFor(terms: CardTermsView, category: RewardCategory): { rate: number; tierIndex: number | null; viaChoice: boolean } {
  const rw = terms.rewards;
  if (!rw) return { rate: 0, tierIndex: null, viaChoice: false };
  let best = { rate: rw.base.rate, tierIndex: null as number | null, viaChoice: false };
  rw.tiers.forEach((tier, i) => {
    if (!tierLists(tier, category)) return;
    const pays = tier.choice ? terms.choiceCategory?.category === category : true;
    if (pays && tier.rate > best.rate) best = { rate: tier.rate, tierIndex: i, viaChoice: tier.choice };
  });
  return best;
}

export function valuePerDollar(rate: number, rw: RewardsTerms): number {
  return rw.unit === 'cashback' ? rate / 100 : (rate * rw.pointValueCents) / 100;
}

export function quarterResetsOn(today: string): string {
  const [y, m] = today.split('-').map(Number);
  const endM = Math.floor((m - 1) / 3) * 3 + 3;
  return endM === 12 ? `${y + 1}-01-01` : `${y}-${String(endM + 1).padStart(2, '0')}-01`;
}

/** First day of the cap period that holds `today`. */
export function periodStart(period: 'quarter' | 'year' | 'month', today: string): string {
  const [y, m] = today.split('-').map(Number);
  if (period === 'year') return `${y}-01-01`;
  const startM = period === 'quarter' ? Math.floor((m - 1) / 3) * 3 + 1 : m;
  return `${y}-${String(startM).padStart(2, '0')}-01`;
}

export function periodResetsOn(period: 'quarter' | 'year' | 'month', today: string): string {
  const [y, m] = today.split('-').map(Number);
  if (period === 'quarter') return quarterResetsOn(today);
  if (period === 'year') return `${y + 1}-01-01`;
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

export interface CapRoom { tierIndexes: number[]; cap: number; spent: number; left: number; resetsOn: string }

/** One entry per cap pool (shared caps are one pool). */
export function capRooms(terms: CardTermsView, spentByTier: number[], today: string): CapRoom[] {
  const tiers = terms.rewards?.tiers ?? [];
  const seen = new Set<number>();
  const out: CapRoom[] = [];
  tiers.forEach((tier, i) => {
    if (!tier.cap || seen.has(i)) return;
    const group = [i, ...tier.cap.sharedWith.filter((j) => j !== i && tiers[j]?.cap)].sort((a, b) => a - b);
    group.forEach((j) => seen.add(j));
    const spent = group.reduce((sum, j) => sum + (spentByTier[j] ?? 0), 0);
    out.push({ tierIndexes: group, cap: tier.cap.amount, spent, left: Math.max(0, tier.cap.amount - spent), resetsOn: periodResetsOn(tier.cap.period, today) });
  });
  return out;
}

const KIND_ORDER: DeadlineKind[] = ['choice_change', 'transfer_window_close', 'transfer_fee_intro_end', 'intro_purchase_end', 'intro_transfer_end'];

/** Every dated term, soonest first (mirror of the API's deadlines()). */
export function deadlinesFor(terms: CardTermsView, today: string): Deadline[] {
  const out: Deadline[] = [];
  const push = (kind: DeadlineKind, on: string | null, then: string) => {
    if (on && on >= today) out.push({ kind, on, daysLeft: daysBetween(today, on), then });
  };
  const goTo = (r: RateTerm) => `${pct(r.apr)}${r.variable ? ' variable' : ''}`;
  for (const rate of terms.rates) {
    if (!rate.intro) continue;
    if (rate.kind === 'purchase') push('intro_purchase_end', rate.intro.endsOn, goTo(rate));
    if (rate.kind === 'balance_transfer') {
      push('transfer_window_close', rate.intro.postingBy, `new transfers at ${goTo(rate)}`);
      push('intro_transfer_end', rate.intro.endsOn, goTo(rate));
    }
  }
  const fee = terms.fees.find((f) => f.kind === 'balance_transfer' && f.introPct !== null && f.introUntil);
  if (fee) push('transfer_fee_intro_end', fee.introUntil, fee.pct !== null ? `${pct(fee.pct)} fee` : 'the regular fee');
  const choiceTier = terms.rewards?.tiers.find((t) => t.choice);
  if (choiceTier && terms.choiceCategory && terms.choiceCategory.setOn.slice(0, 7) === today.slice(0, 7)) {
    const [y, m] = today.split('-').map(Number);
    push('choice_change', m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`, `you can change the ${pct(choiceTier.rate)} category`);
  }
  return out.sort((a, b) => a.on.localeCompare(b.on) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

/** The intro APR a deadline refers to, for its title. */
export function introAprFor(terms: CardTermsView, d: Deadline): number {
  const kind = d.kind === 'intro_purchase_end' ? 'purchase' : d.kind === 'intro_transfer_end' ? 'balance_transfer' : null;
  return kind ? terms.rates.find((r) => r.kind === kind && r.intro)?.intro?.apr ?? 0 : 0;
}

export { RATE_KIND_LABELS };
