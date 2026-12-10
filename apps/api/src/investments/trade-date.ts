/* Plaid dates every investment transaction by its POSTING date, so a buy or sell
   arrives one business day after the broker's trade date (US equities settle T+1
   since 2024-05-28; T+2 before). The engine, the by-month figures and the broker's
   own statements all think in trade dates, so Plaid trades are moved back here.
   Pure: the NYSE calendar is computed by rule (no fetch). */

const T1_SINCE = '2024-05-28';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));
const parse = (s: string) => utc(Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10)));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

/** The n-th (1-based) given weekday (0 = Sunday) of a month; n = -1 for the last one. */
function nthWeekday(y: number, m: number, weekday: number, n: number): Date {
  if (n > 0) {
    const first = utc(y, m, 1);
    const offset = (weekday - first.getUTCDay() + 7) % 7;
    return addDays(first, offset + (n - 1) * 7);
  }
  const last = utc(y, m + 1, 0);
  const back = (last.getUTCDay() - weekday + 7) % 7;
  return addDays(last, -back);
}

/** Easter Sunday (Gregorian, Anonymous algorithm). */
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return utc(y, month, day);
}

/** A fixed-date holiday as the NYSE observes it: Saturday → Friday, Sunday → Monday.
    New Year's Day on a Saturday is NOT observed (the exchange does not close the previous December 31). */
function observed(y: number, m: number, d: number, newYear = false): Date | null {
  const day = utc(y, m, d);
  const wd = day.getUTCDay();
  if (wd === 6) return newYear ? null : addDays(day, -1);
  if (wd === 0) return addDays(day, 1);
  return day;
}

const holidayCache = new Map<number, Set<string>>();
/** NYSE full-day closures of a year. */
export function nyseHolidays(year: number): Set<string> {
  let set = holidayCache.get(year);
  if (set) return set;
  const days: (Date | null)[] = [
    observed(year, 1, 1, true),            // New Year's Day
    nthWeekday(year, 1, 1, 3),             // Martin Luther King Jr. Day
    nthWeekday(year, 2, 1, 3),             // Washington's Birthday
    addDays(easter(year), -2),             // Good Friday
    nthWeekday(year, 5, 1, -1),            // Memorial Day
    year >= 2022 ? observed(year, 6, 19) : null, // Juneteenth
    observed(year, 7, 4),                  // Independence Day
    nthWeekday(year, 9, 1, 1),             // Labor Day
    nthWeekday(year, 11, 4, 4),            // Thanksgiving
    observed(year, 12, 25),                // Christmas
  ];
  set = new Set(days.filter((d): d is Date => d != null).map(iso));
  holidayCache.set(year, set);
  return set;
}

export const isNyseHoliday = (date: string): boolean => nyseHolidays(Number(date.slice(0, 4))).has(date);

const isBusinessDay = (d: Date) => d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !nyseHolidays(d.getUTCFullYear()).has(iso(d));

/** The n-th business day before `date` (weekends and NYSE holidays skipped). */
export function previousBusinessDay(date: string, n = 1): string {
  let d = parse(date);
  let left = n;
  while (left > 0) {
    d = addDays(d, -1);
    if (isBusinessDay(d)) left -= 1;
  }
  return iso(d);
}

/** The broker's trade date for a Plaid-posted buy / sell. */
export function tradeDateFromPosting(postingDate: string): string {
  return previousBusinessDay(postingDate, postingDate >= T1_SINCE ? 1 : 2);
}
