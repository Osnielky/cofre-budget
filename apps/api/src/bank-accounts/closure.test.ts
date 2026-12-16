import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { closurePrompt, isClosed, validateClosedOn } from './closure';

describe('closure helpers', () => {
  it('isClosed reads closedOn', () => {
    expect(isClosed({ closedOn: null })).toBe(false);
    expect(isClosed({ closedOn: '2026-03-04' })).toBe(true);
  });

  it('prompts only a Plaid account missing for 7 days or more', () => {
    const base = { provider: 'plaid', closedOn: null, missingFromBankSince: '2026-12-09' };
    expect(closurePrompt(base, '2026-12-16')).toBe(true);
    expect(closurePrompt(base, '2026-12-15')).toBe(false);
    expect(closurePrompt({ ...base, provider: 'manual' }, '2026-12-16')).toBe(false);
    expect(closurePrompt({ ...base, closedOn: '2026-12-10' }, '2026-12-16')).toBe(false);
    expect(closurePrompt({ ...base, missingFromBankSince: null }, '2026-12-16')).toBe(false);
  });

  it('validateClosedOn accepts today and the past, refuses the future and junk', () => {
    expect(validateClosedOn('2026-12-16', '2026-12-16')).toBe('2026-12-16');
    expect(validateClosedOn('2026-02-28', '2026-12-16')).toBe('2026-02-28');
    expect(() => validateClosedOn('2026-12-17', '2026-12-16')).toThrow(BadRequestException);
    expect(() => validateClosedOn('2026-02-30', '2026-12-16')).toThrow(BadRequestException);
    expect(() => validateClosedOn('yesterday', '2026-12-16')).toThrow(BadRequestException);
    expect(() => validateClosedOn(42, '2026-12-16')).toThrow(BadRequestException);
  });
});
