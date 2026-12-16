import type { CardView, RateTerm } from './types';
import { aprOf } from './utilization';
import { introRunning, RATE_KIND_LABELS, shortDay } from './terms';
import { closedLabel, closurePrompt, isClosed } from '@/lib/accounts/closure';

export type CardNotice = { kind: 'closed' | 'maybe_closed' | 'reconnect' | 'enable' | 'pending' | 'add_details' | 'promo_ending' | 'no_terms'; message: string };

/* A promo ending inside this window is worth a line on the card. */
export const PROMO_ENDING_DAYS = 60;

const todayIso = () => new Date().toISOString().slice(0, 10);

function daysUntil(from: string, to: string): number {
  const day = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/** The soonest running intro rate that ends within PROMO_ENDING_DAYS. */
export function promoEnding(card: CardView, today: string): RateTerm | null {
  let soonest: RateTerm | null = null;
  for (const r of card.terms?.rates ?? []) {
    if (!introRunning(r, today) || !r.intro?.endsOn) continue;
    if (daysUntil(today, r.intro.endsOn) > PROMO_ENDING_DAYS) continue;
    if (!soonest || r.intro.endsOn < soonest.intro!.endsOn!) soonest = r;
  }
  return soonest;
}

/* The one thing a card tile should ask of the user, most urgent first. `termsAvailable`
   is true for a viewer whose plan has card documents (Pro / Elite); Basic never sees
   "upload" prompts — the panel shows the upgrade note instead. */
export function cardNotice(card: CardView, today: string = todayIso(), opts: { termsAvailable?: boolean } = {}): CardNotice | null {
  if (isClosed(card)) {
    return { kind: 'closed', message: closedLabel(card.closedOn!, card.closedSource) };
  }
  if (closurePrompt(card, today)) {
    return { kind: 'maybe_closed', message: `Your bank stopped listing this card on ${shortDay(card.missingFromBankSince!)}. Did you close it?` };
  }
  if (card.provider === 'plaid' && card.plaidItemStatus === 'error') {
    return { kind: 'reconnect', message: 'This bank needs to be reconnected in Settings.' };
  }
  if (card.liabilitiesStatus === 'not_consented') {
    return { kind: 'enable', message: "Allow Cofre to read this card's APR, statement and due date." };
  }
  if (card.liabilitiesStatus === 'pending') {
    return { kind: 'pending', message: 'Your bank is still sending card details.' };
  }
  const missing = aprOf(card, 'purchase') === null || card.creditLimit === null;
  if ((card.liabilitiesStatus === 'unsupported' || card.liabilitiesStatus === 'manual') && missing) {
    return {
      kind: 'add_details',
      message: card.liabilitiesStatus === 'unsupported'
        ? "Your bank doesn't share card details — add the APR and limit yourself."
        : 'Add the APR and limit so Cofre can advise on this card.',
    };
  }
  if (card.liabilitiesStatus === 'synced' && missing) {
    return { kind: 'add_details', message: 'Your bank didn’t send the APR or limit — add them yourself.' };
  }
  const promo = promoEnding(card, today);
  if (promo) {
    return { kind: 'promo_ending', message: `${promo.intro!.apr}% on ${RATE_KIND_LABELS[promo.kind]} ends ${shortDay(promo.intro!.endsOn!)} — then ${promo.apr}% applies.` };
  }
  if (opts.termsAvailable && card.terms === null && !missing) {
    return { kind: 'no_terms', message: "Upload this card's welcome kit so Cofre knows its rewards and fees." };
  }
  return null;
}
