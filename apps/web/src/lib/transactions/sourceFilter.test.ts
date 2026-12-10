import { describe, it, expect } from 'vitest';
import { SOURCE_FILTERS, isSourceFilter, matchesSource, importChipLabel, importRowMeta, importDateLabel } from './sourceFilter';

describe('source filter', () => {
  it('offers every source the ledger stores, "all" first', () => {
    expect(SOURCE_FILTERS.map((s) => s.id)).toEqual(['all', 'plaid', 'csv', 'manual', 'recurring']);
    expect(isSourceFilter('csv')).toBe(true);
    expect(isSourceFilter('bogus')).toBe(false);
  });

  it('matches rows by source and, when an import is picked, by that import only', () => {
    const csv = { source: 'csv', importId: 'imp-1' };
    const otherCsv = { source: 'csv', importId: 'imp-2' };
    const plaid = { source: 'plaid', importId: null };
    expect(matchesSource(plaid, 'all', null)).toBe(true);
    expect(matchesSource(plaid, 'csv', null)).toBe(false);
    expect(matchesSource(csv, 'csv', null)).toBe(true);
    expect(matchesSource(csv, 'all', 'imp-1')).toBe(true);
    expect(matchesSource(otherCsv, 'all', 'imp-1')).toBe(false);
    expect(matchesSource(plaid, 'all', 'imp-1')).toBe(false);
  });

  it('labels the active import chip with its file, dates and row count', () => {
    expect(importChipLabel({ fileName: 'stmt-sep.csv', fromDate: '2026-09-02', toDate: '2026-09-23', remaining: 143 }))
      .toBe('stmt-sep.csv · Sep 2 – Sep 23, 2026 · 143 rows');
    expect(importChipLabel({ fileName: null, fromDate: '2026-09-02', toDate: '2026-09-02', remaining: 1 }))
      .toBe('CSV import · Sep 2, 2026 · 1 row');
    expect(importChipLabel({ fileName: 'a.csv', fromDate: null, toDate: null, remaining: 0 })).toBe('a.csv · 0 rows');
  });
});

describe('importRowMeta', () => {
  const base = { id: 'i1', bankAccountId: 'a', fileName: 'x.csv', fromDate: null, toDate: null, imported: 143, skipped: 3, remaining: 143, createdAt: '2026-12-01T15:00:00.000Z' };
  it('names what the run did', () => {
    expect(importRowMeta(base)).toBe('143 imported · 3 duplicates skipped');
  });
  it('says how many rows have since been removed by hand', () => {
    expect(importRowMeta({ ...base, remaining: 140 })).toBe('143 imported · 3 duplicates skipped · 3 since deleted');
  });
  it('skips the duplicates part when there were none', () => {
    expect(importRowMeta({ ...base, skipped: 0 })).toBe('143 imported');
  });
  it('singulars', () => {
    expect(importRowMeta({ ...base, imported: 1, skipped: 1, remaining: 0 })).toBe('1 imported · 1 duplicate skipped · 1 since deleted');
  });
});

describe('importDateLabel', () => {
  it('reads the day the import ran in the viewer\'s zone', () => {
    const d = new Date(2026, 11, 1, 15, 0);
    expect(importDateLabel(d.toISOString())).toBe('Dec 1, 2026');
  });
});
