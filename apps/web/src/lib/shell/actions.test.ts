import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTION_PAGE, PENDING_TTL_MS, dispatchShellAction, pendingShellAction, resetShellActions, subscribeShellActions } from './actions';

beforeEach(() => resetShellActions());

describe('shell actions', () => {
  it('runs on a mounted subscriber that takes the type and parks nothing', () => {
    const handler = vi.fn();
    subscribeShellActions(['new-transaction'], handler);
    expect(dispatchShellAction({ type: 'new-transaction' })).toBe(true);
    expect(handler).toHaveBeenCalledWith({ type: 'new-transaction' });
    expect(pendingShellAction()).toBeNull();
  });

  it('parks the action when no mounted page takes it and hands it to the next subscriber', () => {
    const other = vi.fn();
    subscribeShellActions(['new-budget'], other);
    expect(dispatchShellAction({ type: 'record-payment' }, 1000)).toBe(false);
    expect(other).not.toHaveBeenCalled();
    expect(pendingShellAction()).toEqual({ type: 'record-payment' });

    const debts = vi.fn();
    subscribeShellActions(['record-payment'], debts, 1500);
    expect(debts).toHaveBeenCalledWith({ type: 'record-payment' });
    expect(pendingShellAction()).toBeNull();
  });

  it('drops a parked action older than the TTL instead of popping a stale form', () => {
    dispatchShellAction({ type: 'new-budget' }, 0);
    const budgets = vi.fn();
    subscribeShellActions(['new-budget'], budgets, PENDING_TTL_MS + 1);
    expect(budgets).not.toHaveBeenCalled();
    expect(pendingShellAction()).toBeNull();
  });

  it('a later dispatch replaces the parked one, and unsubscribing stops delivery', () => {
    dispatchShellAction({ type: 'new-budget' }, 0);
    dispatchShellAction({ type: 'transactions-filter', account: 'a1' }, 1);
    expect(pendingShellAction()).toEqual({ type: 'transactions-filter', account: 'a1' });

    const handler = vi.fn();
    const off = subscribeShellActions(['transactions-filter'], handler, 2);
    expect(handler).toHaveBeenCalledTimes(1);
    off();
    expect(dispatchShellAction({ type: 'transactions-filter', search: 'x' })).toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('maps every action type to the page that takes it', () => {
    expect(ACTION_PAGE['new-transaction']).toBe('/transactions');
    expect(ACTION_PAGE['transactions-filter']).toBe('/transactions');
    expect(ACTION_PAGE['new-budget']).toBe('/budgets');
    expect(ACTION_PAGE['record-payment']).toBe('/debts');
  });
});
