/* An account the owner closed (by hand, or confirmed after the bank stopped listing it).
   Closed means "does not count" — it leaves net worth, utilization, the Cards deck and
   the Ask Cofre snapshot — never "stops syncing": a closed Plaid account the bank still
   lists keeps its balance, liabilities report and daily snapshot. The web mirror is
   apps/web/src/lib/accounts/closure.ts — keep in sync. */
import { BadRequestException } from '@nestjs/common';

/** Days an account must be missing from the bank's list before Cofre asks about it. */
export const MISSING_DAYS = 7;

export type ClosedSource = 'manual' | 'bank';
export const CLOSED_SOURCES: readonly ClosedSource[] = ['manual', 'bank'];

export function isClosed(a: { closedOn: string | null }): boolean {
  return a.closedOn !== null && a.closedOn !== undefined;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whole days from one ISO day to another (negative when `toIso` is earlier). */
export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10));
  const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** True when an open Plaid account has been missing from the bank's list for MISSING_DAYS or more. */
export function closurePrompt(
  a: { provider: string; closedOn: string | null; missingFromBankSince: string | null },
  today: string,
): boolean {
  if (a.provider !== 'plaid' || isClosed(a) || !a.missingFromBankSince) return false;
  return daysBetween(a.missingFromBankSince, today) >= MISSING_DAYS;
}

function isCalendarDay(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** The close date a client sent: an ISO day, a real calendar day, not after today. */
export function validateClosedOn(value: unknown, today: string): string {
  if (typeof value !== 'string' || !ISO_DAY.test(value) || !isCalendarDay(value)) {
    throw new BadRequestException('Enter the close date as a calendar day.');
  }
  if (value > today) throw new BadRequestException('The close date cannot be in the future.');
  return value;
}
