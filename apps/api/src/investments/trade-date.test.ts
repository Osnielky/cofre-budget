import { describe, expect, it } from 'vitest';
import { isNyseHoliday, previousBusinessDay, tradeDateFromPosting } from './trade-date';

describe('NYSE calendar', () => {
  it('knows the 2026 market holidays, observed dates included', () => {
    for (const d of ['2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25']) {
      expect(isNyseHoliday(d), d).toBe(true);
    }
    expect(isNyseHoliday('2026-07-04')).toBe(false); // a Saturday: the holiday is observed on Friday the 3rd
    expect(isNyseHoliday('2026-11-27')).toBe(false); // the Friday after Thanksgiving is a (short) trading day
    expect(isNyseHoliday('2027-12-24')).toBe(true);  // Christmas 2027 falls on a Saturday → observed Friday
    expect(isNyseHoliday('2028-01-02')).toBe(false); // New Year's 2028 falls on a Saturday → NOT observed on Friday Dec 31 (NYSE rule), nor moved to Monday
  });
  it('previousBusinessDay skips weekends and holidays', () => {
    expect(previousBusinessDay('2026-12-01')).toBe('2026-11-30');
    expect(previousBusinessDay('2026-11-30')).toBe('2026-11-27'); // Monday → Friday
    expect(previousBusinessDay('2026-11-27')).toBe('2026-11-25'); // over Thanksgiving
    expect(previousBusinessDay('2026-01-02')).toBe('2025-12-31'); // over New Year's Day
    expect(previousBusinessDay('2026-12-01', 2)).toBe('2026-11-27');
  });
});

describe('tradeDateFromPosting', () => {
  it('moves a posting date back one business day under T+1 (from 2024-05-28)', () => {
    expect(tradeDateFromPosting('2026-12-01')).toBe('2026-11-30');
    expect(tradeDateFromPosting('2026-03-05')).toBe('2026-03-04');
    expect(tradeDateFromPosting('2024-05-29')).toBe('2024-05-28');
  });
  it('moves it back two business days before T+1 began', () => {
    expect(tradeDateFromPosting('2024-05-24')).toBe('2024-05-22');
  });
});
