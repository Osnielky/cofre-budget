/* Pure helpers for the dashboard's Accounts panel: every account the user has, in three
   sections with subtotals, each row carrying what the account is and what moved on it this
   month. Money text here is display-only; the net-worth figures come from the API. */

import { accountTypeLabel, accountTypeMeta } from '@/lib/accountTypes';
import type { BankAccount, Transaction } from './types';

export type AccountGroupId = 'spending' | 'assets' | 'credit';

export interface AccountGroup {
  id: AccountGroupId;
  label: string;
  accounts: BankAccount[];
  /** Sum of the absolute balances (a liability's total is the amount owed). */
  total: number;
}

const GROUP_LABEL: Record<AccountGroupId, string> = {
  spending: 'Cash & spending',
  assets: 'Investments & assets',
  credit: 'Credit & loans',
};

function groupOf(a: BankAccount): AccountGroupId {
  const meta = accountTypeMeta(a.accountType);
  if (meta.kind === 'liability') return 'credit';
  return meta.group === 'tracking' ? 'assets' : 'spending';
}

const abs = (a: BankAccount) => Math.abs(Number(a.balance || 0));

/** Spending → assets → credit, biggest balance first inside each; empty sections dropped. */
export function groupAccounts(accounts: BankAccount[]): AccountGroup[] {
  const order: AccountGroupId[] = ['spending', 'assets', 'credit'];
  return order
    .map((id) => {
      const rows = accounts.filter((a) => groupOf(a) === id).sort((x, y) => abs(y) - abs(x));
      return { id, label: GROUP_LABEL[id], accounts: rows, total: rows.reduce((s, a) => s + abs(a), 0) };
    })
    .filter((g) => g.accounts.length > 0);
}

export interface AccountFlow { in: number; out: number; net: number; count: number }

/** Money in / out per account over the given rows — every row counts (a transfer still
 *  moves this account's balance), so it is the account's own movement, not cash flow. */
export function monthFlowByAccount(transactions: Transaction[]): Map<string, AccountFlow> {
  const out = new Map<string, AccountFlow>();
  for (const t of transactions) {
    const id = t.bankAccount?.id;
    if (!id) continue;
    const f = out.get(id) ?? { in: 0, out: 0, net: 0, count: 0 };
    const amt = Number(t.amount) || 0;
    if (amt >= 0) f.in = round2(f.in + amt); else f.out = round2(f.out + Math.abs(amt));
    f.net = round2(f.in - f.out);
    f.count += 1;
    out.set(id, f);
  }
  return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const money2 = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money0 = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export type BalanceTone = 'asset' | 'debt' | 'zero';

/** A liability reads as owed (−$296.69); a zero balance is $0.00 with no sign. */
export function balanceText(a: BankAccount): { text: string; tone: BalanceTone } {
  const value = abs(a);
  if (value === 0) return { text: money2(0), tone: 'zero' };
  const debt = accountTypeMeta(a.accountType).kind === 'liability';
  return { text: `${debt ? '−' : ''}${money2(value)}`, tone: debt ? 'debt' : 'asset' };
}

/** "Checking ··4821 · Chase" — what the account is, then where it lives. */
export function accountMeta(a: BankAccount): string {
  const type = accountTypeLabel(a.accountType);
  const digits = a.last4 ? ` ··${a.last4}` : '';
  return `${type}${digits} · ${a.bankName}`;
}

export type FlowTone = 'up' | 'down' | 'flat';

/** One short phrase for the month's movement on the account, whole dollars; `short` is the
 *  phone version without the "this month" words (the panel's subtitle names the month there). */
export function flowText(f: AccountFlow | undefined): { text: string; short: string; tone: FlowTone } {
  const phrase = (short: string, tone: FlowTone) => ({ text: `${short} this month`, short, tone });
  if (!f || f.count === 0) return phrase('No activity', 'flat');
  const size = Math.round(Math.abs(f.net)); // round the magnitude: Math.round(-45.5) is -45
  if (size === 0) return phrase('$0 net', 'flat');
  return f.net > 0 ? phrase(`+${money0(size)}`, 'up') : phrase(`−${money0(size)}`, 'down');
}

/** $690.26 · $51.1k · $1.25M — the headline strip's compact money, one dollar sign. */
export function compactMoney(n: number): string {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `$${(a / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (a >= 10_000) return `$${(a / 1000).toFixed(1)}k`;
  return money2(a);
}
