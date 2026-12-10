/* The ledger's "Source" filter (bank sync / CSV import / by hand / recurring) and
   the "one import" view a CSV import record opens. Pure. */

export type SourceFilter = 'all' | 'plaid' | 'csv' | 'manual' | 'recurring';

export const SOURCE_FILTERS: { id: SourceFilter; label: string; short: string }[] = [
  { id: 'all',       label: 'Source: All',        short: 'All sources' },
  { id: 'plaid',     label: 'Source: Bank sync',  short: 'Bank sync' },
  { id: 'csv',       label: 'Source: CSV import', short: 'CSV import' },
  { id: 'manual',    label: 'Source: By hand',    short: 'By hand' },
  { id: 'recurring', label: 'Source: Recurring',  short: 'Recurring' },
];

export const isSourceFilter = (v: string): v is SourceFilter => SOURCE_FILTERS.some((s) => s.id === v);

/** A row passes when its source matches, and — with an import picked — only when it came from that import. */
export function matchesSource(tx: { source: string; importId?: string | null }, filter: SourceFilter, importId: string | null): boolean {
  if (importId && tx.importId !== importId) return false;
  if (filter !== 'all' && tx.source !== filter) return false;
  return true;
}

export interface ImportChipInput { fileName: string | null; fromDate: string | null; toDate: string | null; remaining: number }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const md = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/** "stmt.csv · Sep 2 – Sep 23, 2026 · 143 rows" for the chip that marks the one-import view. */
export function importChipLabel(imp: ImportChipInput): string {
  const parts = [imp.fileName || 'CSV import'];
  if (imp.fromDate && imp.toDate) {
    const year = imp.toDate.slice(0, 4);
    parts.push(imp.fromDate === imp.toDate ? `${md(imp.fromDate)}, ${year}` : `${md(imp.fromDate)} – ${md(imp.toDate)}, ${year}`);
  }
  parts.push(`${imp.remaining} row${imp.remaining === 1 ? '' : 's'}`);
  return parts.join(' · ');
}

/** One CSV import run as `GET /transactions/imports` returns it. */
export interface ImportRecord extends ImportChipInput {
  id: string;
  bankAccountId: string;
  imported: number;
  skipped: number;
  createdAt: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "143 imported · 3 duplicates skipped · 3 since deleted" — what a past import did and what is left of it. */
export function importRowMeta(imp: Pick<ImportRecord, 'imported' | 'skipped' | 'remaining'>): string {
  const parts = [`${imp.imported} imported`];
  if (imp.skipped > 0) parts.push(`${plural(imp.skipped, 'duplicate')} skipped`);
  const gone = imp.imported - imp.remaining;
  if (gone > 0) parts.push(`${gone} since deleted`);
  return parts.join(' · ');
}

/** The day an import ran, in the viewer's zone: "Dec 1, 2026". */
export function importDateLabel(createdAt: string): string {
  const d = new Date(createdAt);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}
