import type { CardView, Deadline, RewardCategory, RewardsTerms } from './types';
import { capRooms, deadlineTitle, deadlinesFor, introAprFor, rateFor, REWARD_CATEGORY_LABELS, valuePerDollar, type CapRoom } from './terms';
import { aprOf, totalUtilization } from './utilization';
import { cardNotice } from './card-notice';

/* Numbers and tips for the /cards overview. Everything here comes from the user's real
   card data — when a fact is missing the result is null, never an estimate. */

export type UtilizationRating = 'Excellent' | 'Good' | 'High' | 'Very high';

export function utilizationRating(ratio: number): UtilizationRating {
  if (ratio < 0.1) return 'Excellent';
  if (ratio < 0.3) return 'Good';
  if (ratio < 0.5) return 'High';
  return 'Very high';
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const cardName = (c: CardView) => c.officialName ?? c.accountName;
const money0 = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const lowerLabel = (c: RewardCategory) => { const l = REWARD_CATEGORY_LABELS[c]; return l.charAt(0).toLowerCase() + l.slice(1); };

function utcDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function shortDate(iso: string): string {
  return new Date(utcDay(iso)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/* Limit minus balance over cards with a known limit; an over-limit card adds 0. */
export function availableCredit(cards: CardView[]): { available: number; pct: number } | null {
  let available = 0;
  let limit = 0;
  for (const c of cards) {
    if (!c.creditLimit || c.creditLimit <= 0) continue;
    available += Math.max(0, c.creditLimit - c.balance);
    limit += c.creditLimit;
  }
  if (limit === 0) return null;
  return { available: r2(available), pct: Math.round((available / limit) * 100) };
}

/* The card carrying a balance with the highest purchase APR — the one to pay first. */
export function highestApr(cards: CardView[]): { accountId: string; name: string; apr: number; monthlyInterest: number } | null {
  let best: { accountId: string; name: string; apr: number; monthlyInterest: number } | null = null;
  for (const c of cards) {
    const apr = aprOf(c, 'purchase');
    if (apr === null || c.balance <= 0) continue;
    if (!best || apr > best.apr) {
      best = { accountId: c.accountId, name: cardName(c), apr, monthlyInterest: r2((c.balance * apr) / 1200) };
    }
  }
  return best;
}

export function nextPayment(cards: CardView[], today: string): { accountId: string; name: string; date: string; minimumPayment: number | null } | null {
  let next: { accountId: string; name: string; date: string; minimumPayment: number | null } | null = null;
  for (const c of cards) {
    const due = c.nextPaymentDueDate;
    if (!due || due < today) continue;
    if (!next || due < next.date) next = { accountId: c.accountId, name: cardName(c), date: due, minimumPayment: c.minimumPayment };
  }
  return next;
}

export type TipKind = 'utilization' | 'pay_first' | 'due_soon' | 'missing_data' | 'best_card' | 'cap_room' | 'deadline';
export interface StrategyTip { kind: TipKind; title: string; detail: string; tone: 'good' | 'warn' | 'info' }

const DUE_SOON_DAYS = 7;
/* A cap with less than this much bonus-rate spend left is worth a tip (spec: $300). */
const CAP_ROOM_UNDER = 300;
const MAX_TIPS = 6;

/* Up to six tips, most useful first. `spendByCategory` (this quarter's spend by reward
   category) unlocks the best-card tip; `spentByTier` (per card id, per tier) the cap-room tip. */
export function strategyTips(
  cards: CardView[],
  today: string,
  spendByCategory?: Partial<Record<RewardCategory, number>>,
  spentByTier?: Record<string, number[]>,
): StrategyTip[] {
  const tips: StrategyTip[] = [];

  const { ratio } = totalUtilization(cards);
  if (ratio !== null) {
    const pct = Math.round(ratio * 100);
    tips.push(ratio < 0.3
      ? { kind: 'utilization', title: 'Keep utilization under 30%', detail: `You're at ${pct}% — good for your credit score.`, tone: 'good' }
      : { kind: 'utilization', title: 'Bring utilization under 30%', detail: `You're at ${pct}%. Paying balances down below 30% can lift your credit score.`, tone: 'warn' });
  }

  const top = highestApr(cards);
  if (top) {
    tips.push({
      kind: 'pay_first',
      title: `Pay ${top.name} first`,
      detail: `Highest APR (${top.apr}%) — about ${money(top.monthlyInterest)}/month in interest at its current balance.`,
      tone: 'info',
    });
  }

  const due = nextPayment(cards, today);
  if (due && (utcDay(due.date) - utcDay(today)) / 86_400_000 <= DUE_SOON_DAYS) {
    tips.push({
      kind: 'due_soon',
      title: `Payment due ${shortDate(due.date)}`,
      detail: due.minimumPayment !== null ? `${money(due.minimumPayment)} minimum on ${due.name}.` : `Payment due on ${due.name}.`,
      tone: 'warn',
    });
  }

  const withTerms = cards.filter((c) => c.terms);
  let soonest: { card: CardView; deadline: Deadline } | null = null;
  for (const c of withTerms) {
    const d = deadlinesFor(c.terms!, today)[0];
    if (d && (!soonest || d.on < soonest.deadline.on)) soonest = { card: c, deadline: d };
  }
  if (soonest) {
    const days = soonest.deadline.daysLeft;
    const when = days <= 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days`;
    tips.push({
      kind: 'deadline',
      title: deadlineTitle(soonest.deadline, introAprFor(soonest.card.terms!, soonest.deadline)),
      detail: `${when} — then ${soonest.deadline.then}.`,
      tone: days <= 30 ? 'warn' : 'info',
    });
  }

  if (spendByCategory && withTerms.length > 0) {
    /* The catch-all bucket is skipped: "use this card for everything else" names no decision. */
    const top = (Object.entries(spendByCategory) as [RewardCategory, number][]).filter(([k, v]) => k !== 'other' && v > 0).sort((a, b) => b[1] - a[1])[0];
    if (top) {
      const [category] = top;
      const ranked = withTerms
        .map((c) => { const hit = rateFor(c.terms!, category); return { card: c, rate: hit.rate, value: valuePerDollar(hit.rate, c.terms!.rewards!) }; })
        .filter((r) => r.card.terms!.rewards)
        .sort((a, b) => b.value - a.value || cardName(a.card).localeCompare(cardName(b.card)));
      const best = ranked[0];
      if (best && best.rate > 0) {
        const word = (rate: number, rw: RewardsTerms, first: boolean) =>
          rw.unit === 'cashback' ? `${rate}%${first ? ' back' : ''}` : `${rate}x ${rw.unit}`;
        const othersBest = ranked[1];
        const lead = word(best.rate, best.card.terms!.rewards!, true);
        tips.push({
          kind: 'best_card',
          title: `Use ${cardName(best.card)} for ${lowerLabel(category)}`,
          detail: othersBest
            ? `${lead} — your other cards earn ${word(othersBest.rate, othersBest.card.terms!.rewards!, false)}.`
            : `${lead} — the only card whose rewards Cofre knows.`,
          tone: 'good',
        });
      }
    }
  }

  if (spentByTier) {
    let tightest: { card: CardView; room: CapRoom } | null = null;
    for (const c of withTerms) {
      for (const room of capRooms(c.terms!, spentByTier[c.accountId] ?? [], today)) {
        if (room.left < CAP_ROOM_UNDER && (!tightest || room.left < tightest.room.left)) tightest = { card: c, room };
      }
    }
    if (tightest) {
      const rates = tightest.room.tierIndexes.map((i) => `${tightest!.card.terms!.rewards!.tiers[i].rate}%`);
      const tiers = rates.length > 1 ? `${rates.slice(0, -1).join(', ')} and ${rates[rates.length - 1]} tiers reset` : `${rates[0]} tier resets`;
      tips.push({
        kind: 'cap_room',
        title: `${money0(tightest.room.left)} of bonus-rate room left on ${cardName(tightest.card)}`,
        detail: `The ${tiers} ${shortDate(tightest.room.resetsOn)}.`,
        tone: 'info',
      });
    }
  }

  const missing = cards.filter((c) => {
    const kind = cardNotice(c, today)?.kind;
    return kind === 'add_details' || kind === 'enable';
  }).length;
  if (missing > 0) {
    tips.push({
      kind: 'missing_data',
      title: missing === 1 ? '1 card is missing details' : `${missing} cards are missing details`,
      detail: 'Add the APR and limit (or enable card details) so these tips cover every card.',
      tone: 'info',
    });
  }

  return tips.slice(0, MAX_TIPS);
}
