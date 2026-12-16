/* Settings → Bank Accounts: one card per bank. Pure: the page hands in the accounts list
   (GET /bank-accounts?includeClosed=1) and renders what comes back. A closed account sits
   in the bank's `closed` list — never in its open rows, its connection flags or the
   summary strip — so a card the owner closed stops counting without losing its place. */
import { isClosed } from '@/lib/accounts/closure';

export interface GroupableAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountType: string;
  balance: number | string;
  currency: string;
  color: string;
  provider: string;
  plaidItemId: string | null;
  plaidStatus?: string | null;
  plaidNewAccounts?: boolean;
  closedOn?: string | null;
}

export interface BankGroup<A extends GroupableAccount> {
  bankName: string;
  /** Open accounts, in list order — the rows the card shows first. */
  list: A[];
  /** Closed accounts, rendered greyed under a "Closed" sub-header. */
  closed: A[];
  /** The account whose colour and logo the header uses (first open one, else first closed). */
  first: A;
  color: string;
  connected: A[];
  broken: A | null;
  syncable: A[];
  newAccounts: boolean;
  /** "3 accounts · 1 closed" */
  countLabel: string;
}

/** "3 accounts", "3 accounts · 1 closed" — `total` counts open and closed together. */
export function accountCountLabel(total: number, closed: number): string {
  const base = `${total} account${total === 1 ? '' : 's'}`;
  return closed > 0 ? `${base} · ${closed} closed` : base;
}

export function groupAccountsByBank<A extends GroupableAccount>(accounts: A[], fallbackColor: (a: A) => string): BankGroup<A>[] {
  const m = new Map<string, A[]>();
  for (const a of accounts) { const l = m.get(a.bankName); if (l) l.push(a); else m.set(a.bankName, [a]); }
  return Array.from(m, ([bankName, all]) => {
    const list = all.filter((a) => !isClosed(a));
    const closed = all.filter((a) => isClosed(a));
    const first = list[0] ?? closed[0];
    const color = first.color || fallbackColor(first);
    const connected = list.filter((a) => a.provider === 'plaid');
    const broken = connected.find((a) => a.plaidStatus === 'error') ?? null;
    const syncable = connected.filter((a) => a.plaidItemId && a.plaidStatus !== 'error');
    /* Plaid's "new accounts available" webhook flagged this bank's connection. */
    const newAccounts = !broken && syncable.some((a) => a.plaidNewAccounts);
    return { bankName, list, closed, first, color, connected, broken, syncable, newAccounts, countLabel: accountCountLabel(all.length, closed.length) };
  });
}

/** The summary strip. USD only, open accounts only — a closed card's balance is not owed in the totals. */
export function settingsTotals<A extends GroupableAccount>(accounts: A[], isLiability: (type: string) => boolean) {
  let assets = 0, owed = 0;
  const open = accounts.filter((a) => !isClosed(a));
  for (const a of open) {
    if (a.currency !== 'USD') continue;
    const b = Number(a.balance);
    if (isLiability(a.accountType)) { if (b > 0) owed += b; } else assets += b;
  }
  return {
    assets, owed, net: assets - owed,
    synced: open.filter((a) => a.provider === 'plaid' && a.plaidStatus !== 'error').length,
    broken: open.filter((a) => a.plaidStatus === 'error').length,
    open: open.length,
  };
}
