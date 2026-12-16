import { describe, it, expect } from 'vitest';
import { groupAccounts, monthFlowByAccount, balanceText, accountMeta, flowText, compactMoney } from './accountsPanel';
import { acct, tx } from './derive.test';

describe('groupAccounts', () => {
  it('splits accounts into spending, assets and credit sections with subtotals, biggest first', () => {
    const groups = groupAccounts([
      acct({ id: 'card', accountType: 'credit', balance: 296.69 }),
      acct({ id: 'chk', accountType: 'checking', balance: 3267.15 }),
      acct({ id: 'sav', accountType: 'savings', balance: 6411.56 }),
      acct({ id: 'ira', accountType: 'investment', balance: 41000 }),
      acct({ id: 'cash', accountType: 'cash', balance: 100 }),
      acct({ id: 'loan', accountType: 'loan', balance: 393.57 }),
    ]);
    expect(groups.map((g) => g.id)).toEqual(['spending', 'assets', 'credit']);
    expect(groups[0].accounts.map((a) => a.id)).toEqual(['sav', 'chk', 'cash']);
    expect(groups[0].total).toBeCloseTo(9778.71, 2);
    expect(groups[1].accounts.map((a) => a.id)).toEqual(['ira']);
    expect(groups[2].accounts.map((a) => a.id)).toEqual(['loan', 'card']);
    expect(groups[2].total).toBeCloseTo(690.26, 2);
    expect(groups.map((g) => g.label)).toEqual(['Cash & spending', 'Investments & assets', 'Credit & loans']);
  });
  it('leaves out empty sections', () => {
    const groups = groupAccounts([acct({ id: 'chk', accountType: 'checking', balance: 10 })]);
    expect(groups.map((g) => g.id)).toEqual(['spending']);
  });
  it('treats a negative liability balance as the amount owed', () => {
    const [g] = groupAccounts([acct({ id: 'card', accountType: 'credit', balance: -50 })]);
    expect(g.total).toBe(50);
  });
});

describe('monthFlowByAccount', () => {
  it('sums money in and out per account across every row, transfers included', () => {
    const flow = monthFlowByAccount([
      tx({ id: '1', amount: 3250, bankAccount: acct({ id: 'chk' }) }),
      tx({ id: '2', amount: -2100, bankAccount: acct({ id: 'chk' }) }),
      tx({ id: '3', amount: -45.5, bankAccount: acct({ id: 'card' }), categoryRef: null }),
      tx({ id: '4', amount: 200, bankAccount: null }),
    ]);
    expect(flow.get('chk')).toEqual({ in: 3250, out: 2100, net: 1150, count: 2 });
    expect(flow.get('card')).toEqual({ in: 0, out: 45.5, net: -45.5, count: 1 });
    expect(flow.has('none')).toBe(false);
  });
});

describe('row text', () => {
  it('shows a liability as owed, never a negative zero', () => {
    expect(balanceText(acct({ accountType: 'credit', balance: 296.69 }))).toEqual({ text: '−$296.69', tone: 'debt' });
    expect(balanceText(acct({ accountType: 'credit', balance: 0 }))).toEqual({ text: '$0.00', tone: 'zero' });
    expect(balanceText(acct({ accountType: 'checking', balance: 3267.15 }))).toEqual({ text: '$3,267.15', tone: 'asset' });
  });
  it('names the type, the last 4 and the bank', () => {
    expect(accountMeta(acct({ accountType: 'checking', last4: '4821', bankName: 'Chase' }))).toBe('Checking ··4821 · Chase');
    expect(accountMeta(acct({ accountType: 'credit', bankName: 'Bank of America' }))).toBe('Credit Card · Bank of America');
    expect(accountMeta(acct({ accountType: 'cash', bankName: 'Personal' }))).toBe('Cash · Personal');
  });
  it('describes the month flow in one short phrase', () => {
    expect(flowText({ in: 3250, out: 2100, net: 1150, count: 2 })).toEqual({ text: '+$1,150 this month', short: '+$1,150', tone: 'up' });
    expect(flowText({ in: 0, out: 45.5, net: -45.5, count: 1 })).toEqual({ text: '−$46 this month', short: '−$46', tone: 'down' });
    expect(flowText({ in: 100, out: 100, net: 0, count: 2 })).toEqual({ text: '$0 net this month', short: '$0 net', tone: 'flat' });
    expect(flowText(undefined)).toEqual({ text: 'No activity this month', short: 'No activity', tone: 'flat' });
  });
  it('compacts money for the headline strip without a doubled dollar sign', () => {
    expect(compactMoney(51080.56)).toBe('$51.1k');
    expect(compactMoney(690.26)).toBe('$690.26');
    expect(compactMoney(1250000)).toBe('$1.25M');
  });
});
