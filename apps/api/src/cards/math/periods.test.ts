import { describe, it, expect } from 'vitest';
import { daysBetween, periodBounds, quarterOf } from './periods';

describe('periods', () => {
  it('quarterOf gives the calendar quarter and its reset day', () => {
    expect(quarterOf('2026-12-15')).toEqual({ start: '2026-10-01', end: '2026-12-31', resetsOn: '2027-01-01' });
    expect(quarterOf('2026-02-03')).toEqual({ start: '2026-01-01', end: '2026-03-31', resetsOn: '2026-04-01' });
  });
  it('periodBounds covers month, quarter and year', () => {
    expect(periodBounds('month', '2026-12-15')).toEqual({ start: '2026-12-01', end: '2026-12-31', resetsOn: '2027-01-01' });
    expect(periodBounds('quarter', '2026-12-15')).toEqual({ start: '2026-10-01', end: '2026-12-31', resetsOn: '2027-01-01' });
    expect(periodBounds('year', '2026-06-15')).toEqual({ start: '2026-01-01', end: '2026-12-31', resetsOn: '2027-01-01' });
  });
  it('daysBetween counts calendar days', () => {
    expect(daysBetween('2026-12-15', '2027-01-25')).toBe(41);
    expect(daysBetween('2026-12-15', '2026-12-15')).toBe(0);
    expect(daysBetween('2027-01-25', '2026-12-15')).toBe(-41);
  });
});
