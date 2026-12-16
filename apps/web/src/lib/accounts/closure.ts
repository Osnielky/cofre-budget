/* Web mirror of apps/api/src/bank-accounts/closure.ts — keep in sync. A closed account
   means "does not count" (deck, utilization, net worth), never "stops syncing". */
import { fmt } from '@/app/(app)/debts/format';

/** Days an account must be missing from the bank's list before Cofre asks about it. */
export const MISSING_DAYS = 7;

export type ClosedSource = 'manual' | 'bank';

export function isClosed(a: { closedOn: string | null | undefined }): boolean {
  return a.closedOn !== null && a.closedOn !== undefined;
}

function utcDay(iso: string): number {
  return Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
}

/** Whole days from one ISO day to another (negative when `toIso` is earlier). */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((utcDay(toIso) - utcDay(fromIso)) / 86_400_000);
}

/** True when an open Plaid account has been missing from the bank's list for MISSING_DAYS or more. */
export function closurePrompt(
  a: { provider: string; closedOn: string | null; missingFromBankSince: string | null },
  today: string,
): boolean {
  if (a.provider !== 'plaid' || isClosed(a) || !a.missingFromBankSince) return false;
  return daysBetween(a.missingFromBankSince, today) >= MISSING_DAYS;
}

/** "Mar 2026" */
export function monthYear(iso: string): string {
  return new Date(utcDay(iso)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "Closed Mar 2026 · by you" / "Closed Mar 2026 · reported by your bank". */
export function closedLabel(closedOn: string, source: ClosedSource | null): string {
  const base = `Closed ${monthYear(closedOn)}`;
  if (source === 'manual') return `${base} · by you`;
  if (source === 'bank') return `${base} · reported by your bank`;
  return base;
}

/** The Mark-as-closed sheet's warning when a balance remains; null at zero. */
export function stillOweLine(balance: number): string | null {
  if (Math.abs(balance) < 0.005) return null;
  return `You still owe $${fmt(balance)} on it. Cofre keeps syncing it and keeps it out of your totals.`;
}
