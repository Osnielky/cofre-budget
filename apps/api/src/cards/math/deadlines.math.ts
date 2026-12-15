/* Every dated term on a card, soonest first, with what follows it. Pure. */
import type { CardTermsView, RateTerm } from '../documents/document-types';
import { daysBetween, firstOfNextMonth, sameMonth } from './periods';

export type DeadlineKind = 'intro_purchase_end' | 'intro_transfer_end' | 'transfer_window_close' | 'transfer_fee_intro_end' | 'choice_change';
export interface Deadline { kind: DeadlineKind; on: string; daysLeft: number; then: string }

const KIND_ORDER: DeadlineKind[] = ['choice_change', 'transfer_window_close', 'transfer_fee_intro_end', 'intro_purchase_end', 'intro_transfer_end'];

export function describeRate(rate: RateTerm): string {
  return `${rate.apr}%${rate.variable ? ' variable' : ''}`;
}

export function deadlines(terms: CardTermsView, today: string): Deadline[] {
  const out: Deadline[] = [];
  const push = (kind: DeadlineKind, on: string | null, then: string) => {
    if (on && on >= today) out.push({ kind, on, daysLeft: daysBetween(today, on), then });
  };

  for (const rate of terms.rates) {
    if (!rate.intro) continue;
    if (rate.kind === 'purchase') push('intro_purchase_end', rate.intro.endsOn, describeRate(rate));
    if (rate.kind === 'balance_transfer') {
      push('transfer_window_close', rate.intro.postingBy, `new transfers at ${describeRate(rate)}`);
      push('intro_transfer_end', rate.intro.endsOn, describeRate(rate));
    }
  }
  const transferFee = terms.fees.find((f) => f.kind === 'balance_transfer' && f.introPct !== null && f.introUntil);
  if (transferFee) push('transfer_fee_intro_end', transferFee.introUntil, transferFee.pct !== null ? `${transferFee.pct}% fee` : 'the regular fee');

  const choiceTier = terms.rewards?.tiers.find((t) => t.choice);
  if (choiceTier && terms.choiceCategory && sameMonth(terms.choiceCategory.setOn, today)) {
    push('choice_change', firstOfNextMonth(today), `you can change the ${choiceTier.rate}% category`);
  }

  return out.sort((a, b) => a.on.localeCompare(b.on) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}
