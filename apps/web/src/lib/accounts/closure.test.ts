import { describe, it, expect } from 'vitest';
import { MISSING_DAYS, closedLabel, closurePrompt, isClosed, stillOweLine } from './closure';

describe('closure (web mirror)', () => {
  it('isClosed reads closedOn', () => {
    expect(isClosed({ closedOn: '2026-03-04' })).toBe(true);
    expect(isClosed({ closedOn: null })).toBe(false);
  });
  it('closurePrompt asks after MISSING_DAYS for an open Plaid account only', () => {
    const a = { provider: 'plaid', closedOn: null, missingFromBankSince: '2026-12-02' };
    expect(MISSING_DAYS).toBe(7);
    expect(closurePrompt(a, '2026-12-09')).toBe(true);
    expect(closurePrompt(a, '2026-12-08')).toBe(false);
    expect(closurePrompt({ ...a, closedOn: '2026-12-05' }, '2026-12-20')).toBe(false);
    expect(closurePrompt({ ...a, provider: 'manual' }, '2026-12-20')).toBe(false);
    expect(closurePrompt({ ...a, missingFromBankSince: null }, '2026-12-20')).toBe(false);
  });
  it('closedLabel names the month and who closed it', () => {
    expect(closedLabel('2026-03-04', 'manual')).toBe('Closed Mar 2026 · by you');
    expect(closedLabel('2026-03-04', 'bank')).toBe('Closed Mar 2026 · reported by your bank');
    expect(closedLabel('2026-03-04', null)).toBe('Closed Mar 2026');
  });
  it('stillOweLine speaks only when a balance remains', () => {
    expect(stillOweLine(420.5)).toBe('You still owe $420.50 on it. Cofre keeps syncing it and keeps it out of your totals.');
    expect(stillOweLine(0)).toBeNull();
  });
});
