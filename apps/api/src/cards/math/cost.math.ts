/* What one action costs on a card: the fee the terms state plus the first month of
   interest at the rate that applies. Pure; null when the terms do not cover the kind. */
import type { CardTermsView, FeeTerm, RateTerm } from '../documents/document-types';

export type CostKind = 'cash_advance' | 'foreign' | 'late' | 'balance_transfer';
export interface CostQuery { kind: CostKind; amount: number }
export interface Cost { fee: number; apr: number | null; firstMonthInterest: number; total: number; note: string }

const round = (n: number) => Math.round(n * 100) / 100;
const money = (n: number) => `$${round(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function pctFee(fee: FeeTerm, amount: number, pct: number | null): number {
  if (pct === null) return fee.flat ?? 0;
  let value = (pct / 100) * amount;
  if (fee.min !== null) value = Math.max(value, fee.min);
  if (fee.max !== null) value = Math.min(value, fee.max);
  return value;
}

function highest(rates: RateTerm[], kind: RateTerm['kind']): RateTerm | null {
  return rates.filter((r) => r.kind === kind).sort((a, b) => b.apr - a.apr)[0] ?? null;
}

export function costOf(terms: CardTermsView, q: CostQuery, today: string): Cost | null {
  const amount = Math.max(0, q.amount);
  const interest = (apr: number | null) => (apr === null ? 0 : (amount * apr) / 1200);
  const result = (fee: number, apr: number | null, note: string): Cost => {
    const firstMonthInterest = round(interest(apr));
    return { fee: round(fee), apr, firstMonthInterest, total: round(fee + firstMonthInterest), note };
  };

  if (q.kind === 'cash_advance') {
    const fee = terms.fees.find((f) => f.kind === 'cash_advance');
    const rate = highest(terms.rates, 'cash_advance');
    if (!fee && !rate) return null;
    const feeValue = fee ? pctFee(fee, amount, fee.pct) : 0;
    return result(feeValue, rate?.apr ?? null, `${money(feeValue)} fee${rate ? ` plus interest from day one at ${rate.apr}%` : ''}`);
  }
  if (q.kind === 'foreign') {
    const fee = terms.fees.find((f) => f.kind === 'foreign_transaction');
    if (!fee) return null;
    const feeValue = pctFee(fee, amount, fee.pct);
    return result(feeValue, null, `${fee.pct ?? 0}% of the dollar amount`);
  }
  if (q.kind === 'late') {
    const fee = terms.fees.find((f) => f.kind === 'late_payment');
    const penalty = highest(terms.rates, 'penalty');
    if (!fee && !penalty) return null;
    const feeValue = fee ? (fee.max ?? fee.flat ?? 0) : 0;
    return result(feeValue, penalty?.apr ?? null, `${money(feeValue)} late fee${penalty ? ` and the ${penalty.apr}% penalty rate on the balance` : ''}`);
  }
  // balance_transfer
  const fee = terms.fees.find((f) => f.kind === 'balance_transfer');
  const rate = terms.rates.find((r) => r.kind === 'balance_transfer') ?? null;
  if (!fee && !rate) return null;
  const introFeeApplies = fee?.introPct !== null && fee?.introPct !== undefined && (fee.introUntil === null || fee.introUntil >= today);
  const feeValue = fee ? pctFee(fee, amount, introFeeApplies ? fee.introPct : fee.pct) : 0;
  const intro = rate?.intro ?? null;
  const introApplies = !!intro && (intro.endsOn === null || intro.endsOn >= today) && (intro.postingBy === null || intro.postingBy >= today);
  const apr = introApplies ? intro!.apr : rate?.apr ?? null;
  const note = introApplies
    ? `${money(feeValue)} fee, then ${intro!.apr}% until ${intro!.endsOn ?? intro!.endsText ?? 'the intro period ends'}`
    : `${money(feeValue)} fee at ${rate ? `${rate.apr}%` : 'the regular rate'}`;
  return result(feeValue, apr, note);
}
