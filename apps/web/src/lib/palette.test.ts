import { describe, expect, it } from 'vitest';
import { NAV_ITEMS } from './nav';
import { paletteGroups, recentMerchants } from './palette';

const base = { accounts: [], categories: [], merchants: [] };

describe('paletteGroups', () => {
  it('lists the three write actions first, then every page of the map plus Settings', () => {
    const groups = paletteGroups(base);
    expect(groups.map((g) => g.id)).toEqual(['actions', 'pages']);
    expect(groups[0].items.map((i) => i.label)).toEqual(['Add transaction', 'Add budget', 'Record a debt payment']);
    expect(groups[0].items[0].keys).toEqual(['N']);
    const pages = groups[1].items;
    expect(pages.map((i) => i.label)).toEqual([...NAV_ITEMS.map((i) => i.label), 'Settings']);
    expect(pages[0]).toMatchObject({ icon: 'dashboard', keys: ['G', 'D'], run: { kind: 'navigate', href: '/dashboard' } });
  });

  it('shows Admin only to admins', () => {
    const labels = (admin: boolean) => paletteGroups({ ...base, isAdmin: admin })[1].items.map((i) => i.label);
    expect(labels(false)).not.toContain('Admin');
    expect(labels(true)).toContain('Admin');
  });

  it('turns accounts, categories and merchants into Transactions filters', () => {
    const groups = paletteGroups({
      accounts: [{ id: 'a1', bankName: 'Chase', accountName: 'Checking', last4: '1234', color: '#123' }, { id: 'a2', bankName: 'Ally', accountName: 'Savings' }],
      categories: [{ id: 'c1', name: 'Groceries', icon: '🛒', type: 'expense' }, { id: 'c2', name: 'Salary', icon: '💼', type: 'income' }],
      merchants: ['Trader Joe'],
    });
    expect(groups.map((g) => g.id)).toEqual(['actions', 'pages', 'accounts', 'categories', 'merchants']);
    const [acc] = groups[2].items;
    expect(acc).toMatchObject({ label: 'Checking', hint: 'Chase · ····1234', color: '#123', run: { kind: 'action', action: { type: 'transactions-filter', account: 'a1' } } });
    expect(groups[2].items[1].hint).toBe('Ally');
    expect(groups[3].items[0]).toMatchObject({ label: 'Groceries', glyph: '🛒', run: { kind: 'action', action: { type: 'transactions-filter', category: 'c1' } } });
    expect(groups[3].items[1].hint).toBe('Income');
    expect(groups[4].items[0].run).toEqual({ kind: 'action', action: { type: 'transactions-filter', search: 'Trader Joe' } });
  });
});

describe('recentMerchants', () => {
  it('returns the newest distinct names, newest first, capped', () => {
    const rows = [
      { name: 'Costco', date: '2026-11-01' },
      { name: 'Shell', date: '2026-11-09' },
      { name: 'costco ', date: '2026-11-08' },
      { name: '', date: '2026-11-10' },
      { name: 'Netflix', date: '2026-10-30' },
    ];
    expect(recentMerchants(rows)).toEqual(['Shell', 'costco', 'Netflix']);
    expect(recentMerchants(rows, 2)).toEqual(['Shell', 'costco']);
    expect(recentMerchants([])).toEqual([]);
  });
});
