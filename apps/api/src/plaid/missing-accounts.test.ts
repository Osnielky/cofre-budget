import { describe, it, expect } from 'vitest';
import type { BankAccount } from '../bank-accounts/bank-account.entity';
import { detectMissing } from './missing-accounts';

const open = (id: string, extra: Partial<BankAccount> = {}) =>
  ({ plaidAccountId: id, closedOn: null, missingFromBankSince: null, missingDismissedAt: null, ...extra }) as BankAccount;

describe('detectMissing', () => {
  it('stamps an open account the bank no longer lists and leaves listed ones alone', () => {
    const r = detectMissing([open('a'), open('b')], new Set(['a']), '2026-12-16');
    expect(r.stamp.map((x) => x.plaidAccountId)).toEqual(['b']);
    expect(r.clear).toEqual([]);
  });

  it('never stamps a closed or dismissed account, nor one already stamped', () => {
    const r = detectMissing(
      [open('c', { closedOn: '2026-01-01' }), open('d', { missingDismissedAt: new Date() }), open('e', { missingFromBankSince: '2026-12-01' })],
      new Set(['zzz']),
      '2026-12-16',
    );
    expect(r.stamp).toEqual([]);
  });

  it('clears stamp and dismissal when the bank lists the account again', () => {
    const r = detectMissing([open('f', { missingFromBankSince: '2026-12-01', missingDismissedAt: new Date() })], new Set(['f']), '2026-12-16');
    expect(r.clear.map((x) => x.plaidAccountId)).toEqual(['f']);
    expect(r.stamp).toEqual([]);
  });

  it('does nothing on an empty list', () => {
    expect(detectMissing([open('g')], new Set(), '2026-12-16')).toEqual({ stamp: [], clear: [] });
  });
});
