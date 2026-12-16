import { describe, it, expect } from 'vitest';
import { accountCountLabel, groupAccountsByBank, settingsTotals } from './bankGroups';

const acct = (over: Record<string, unknown> = {}) => ({
  id: 'a1', bankName: 'Chase', accountName: 'Checking', accountType: 'checking', balance: 100, currency: 'USD',
  color: '#123456', provider: 'manual', plaidItemId: null as string | null, plaidStatus: null as string | null,
  closedOn: null as string | null, missingFromBankSince: null as string | null, ...over,
});

describe('groupAccountsByBank', () => {
  it('puts a closed account in the bank\'s closed list, not its open rows', () => {
    const groups = groupAccountsByBank([
      acct({ id: 'a1' }),
      acct({ id: 'a2', accountName: 'Freedom', accountType: 'credit', balance: 300, closedOn: '2026-03-04' }),
      acct({ id: 'a3', bankName: 'Ally', accountName: 'Savings', accountType: 'savings' }),
    ], () => '#000');
    expect(groups.map((g) => g.bankName)).toEqual(['Chase', 'Ally']);
    expect(groups[0].list.map((a) => a.id)).toEqual(['a1']);
    expect(groups[0].closed.map((a) => a.id)).toEqual(['a2']);
    expect(groups[0].countLabel).toBe('2 accounts · 1 closed');
    expect(groups[1].countLabel).toBe('1 account');
    expect(groups[1].closed).toEqual([]);
  });
  it('keeps a bank whose only account is closed, with its colour from the closed row', () => {
    const [g] = groupAccountsByBank([acct({ closedOn: '2026-03-04', color: '' })], () => '#abc');
    expect(g.list).toEqual([]);
    expect(g.closed).toHaveLength(1);
    expect(g.color).toBe('#abc');
    expect(g.countLabel).toBe('1 account · 1 closed');
  });
  it('reads the connection flags from the open accounts only', () => {
    const [g] = groupAccountsByBank([
      acct({ id: 'a1', provider: 'plaid', plaidItemId: 'i', plaidStatus: 'error', closedOn: '2026-01-01' }),
      acct({ id: 'a2', provider: 'plaid', plaidItemId: 'i', plaidStatus: 'active' }),
    ], () => '#000');
    expect(g.broken).toBeNull();
    expect(g.syncable.map((a) => a.id)).toEqual(['a2']);
  });
});

describe('accountCountLabel', () => {
  it('counts every account and names the closed ones', () => {
    expect(accountCountLabel(3, 0)).toBe('3 accounts');
    expect(accountCountLabel(3, 1)).toBe('3 accounts · 1 closed');
    expect(accountCountLabel(2, 2)).toBe('2 accounts · 2 closed');
  });
});

describe('settingsTotals', () => {
  it('skips closed accounts and non-USD ones', () => {
    const t = settingsTotals([
      acct({ id: 'a1', balance: 1000 }),
      acct({ id: 'a2', accountType: 'credit', balance: 250 }),
      acct({ id: 'a3', accountType: 'credit', balance: 900, closedOn: '2026-03-04' }),
      acct({ id: 'a4', balance: 50, currency: 'EUR' }),
      acct({ id: 'a5', provider: 'plaid', plaidItemId: 'i', plaidStatus: 'active', balance: 10 }),
    ], (type) => type === 'credit');
    expect(t).toEqual({ assets: 1010, owed: 250, net: 760, synced: 1, broken: 0, open: 4 });
  });
});
