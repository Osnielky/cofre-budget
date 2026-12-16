/* What the compact selected-card panel shows: the key-figure row, the inline fact line,
   the "N details missing" line and whether the terms fold starts open. Pure, tested. */
import type { CardView } from './types';
import type { DeckEntry } from './deck';
import { aprOf } from './utilization';
import { longDate, shortDay } from './terms';
import { isClosed } from '@/lib/accounts/closure';
import { fmt } from '@/app/(app)/debts/format';

export type KeyFigure = {
  id: 'balance' | 'available' | 'due' | 'rewards' | 'spent';
  label: string;
  /** The money figure; null when unknown (Available without a limit → "Add a limit"; Next payment → `text` or "—"). */
  value: number | null;
  text?: string;
  tone?: 'green';
};

const money = (n: number) => `$${fmt(n)}`;

/** Credit: Balance · Available · Next payment (· Rewards). Closed credit: Balance (· Rewards). Debit: Balance · Spent this month. */
export function keyFigures(entry: DeckEntry): KeyFigure[] {
  if (entry.kind === 'debit') {
    return [
      { id: 'balance', label: 'Balance', value: entry.account.balance },
      { id: 'spent', label: 'Spent this month', value: entry.account.spentThisMonth },
    ];
  }
  const card = entry.card;
  const figs: KeyFigure[] = [{ id: 'balance', label: 'Balance', value: card.balance }];
  if (!isClosed(card)) {
    figs.push({ id: 'available', label: 'Available', value: card.creditLimit === null ? null : Math.round((card.creditLimit - card.balance) * 100) / 100 });
    const due: KeyFigure = { id: 'due', label: 'Next payment', value: null };
    const parts: string[] = [];
    if (card.nextPaymentDueDate) parts.push(shortDay(card.nextPaymentDueDate));
    if (card.minimumPayment !== null) parts.push(`${money(card.minimumPayment)} min`);
    if (parts.length) due.text = parts.join(' · ');
    figs.push(due);
  }
  if (card.rewardsBalance !== null) figs.push({ id: 'rewards', label: 'Rewards', value: card.rewardsBalance, tone: 'green' });
  return figs;
}

export type Fact = { label: string; text: string };

/** Only the facts with a value, in a fixed order: purchase APR, promo APR, balance-transfer APR,
    cash-advance APR, statement (with date), last payment (with date). */
export function knownFacts(card: CardView): Fact[] {
  const facts: Fact[] = [];
  const pct = (n: number) => `${n}%`;
  const purchase = aprOf(card, 'purchase');
  if (purchase !== null) facts.push({ label: 'Purchase APR', text: `Purchase APR ${pct(purchase)}` });
  if (card.promoAprEndsOn) {
    const special = aprOf(card, 'special') ?? card.terms?.rates.find((r) => r.intro?.endsOn === card.promoAprEndsOn)?.intro?.apr ?? null;
    facts.push({ label: 'Promo APR', text: special === null ? `Promo APR until ${longDate(card.promoAprEndsOn)}` : `Promo APR ${pct(special)} until ${longDate(card.promoAprEndsOn)}` });
  }
  const transfer = aprOf(card, 'balance_transfer');
  if (transfer !== null) facts.push({ label: 'Balance transfer APR', text: `Balance transfer APR ${pct(transfer)}` });
  const cash = aprOf(card, 'cash_advance');
  if (cash !== null) facts.push({ label: 'Cash advance APR', text: `Cash advance APR ${pct(cash)}` });
  if (card.lastStatementBalance !== null) {
    facts.push({ label: 'Statement', text: `Statement ${money(card.lastStatementBalance)}${card.lastStatementDate ? ` · ${shortDay(card.lastStatementDate)}` : ''}` });
  }
  if (card.lastPaymentAmount !== null) {
    facts.push({ label: 'Last payment', text: `Last payment ${money(card.lastPaymentAmount)}${card.lastPaymentDate ? ` · ${shortDay(card.lastPaymentDate)}` : ''}` });
  }
  return facts;
}

/** How many of {limit, purchase APR, due date} are unknown; null when none. */
export function missingSummary(card: CardView): { count: number; label: string } | null {
  let count = 0;
  if (card.creditLimit === null) count += 1;
  if (aprOf(card, 'purchase') === null) count += 1;
  if (!card.nextPaymentDueDate) count += 1;
  if (count === 0) return null;
  return { count, label: `${count} detail${count === 1 ? '' : 's'} missing` };
}

/** The Terms & documents fold starts open when there is something in it. */
export function termsOpenByDefault(card: CardView): boolean {
  return card.terms !== null || card.documents.count > 0;
}
