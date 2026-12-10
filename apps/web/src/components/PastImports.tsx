'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { importChipLabel, importDateLabel, importRowMeta, type ImportRecord } from '@/lib/transactions/sourceFilter';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

interface Props {
  accountId: string;
  /** Open the ledger on this import's rows. Default: navigate to /transactions?importId=… */
  onView?: (imp: ImportRecord) => void;
  /** An import was undone (its rows are gone) — reload lists and balances. */
  onUndone?: () => void;
}

/* The CSV imports an account has had: when, which file, what range, how many
   rows — with "View" (the ledger filtered to that import) and "Undo" (removes
   every row the import created; a two-step inline confirm). Rendered inside
   the import dialog, under the drop zone. */
export default function PastImports({ accountId, onView, onUndone }: Props) {
  const router = useRouter();
  const [imports, setImports] = useState<ImportRecord[] | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}/transactions/imports?accountId=${encodeURIComponent(accountId)}`, { credentials: 'include' });
      setImports(res.ok ? await res.json() : []);
    } catch { setImports([]); }
  }, [accountId]);
  useEffect(() => { load(); }, [load]);

  function view(imp: ImportRecord) {
    if (onView) { onView(imp); return; }
    const p = new URLSearchParams({ importId: imp.id, account: imp.bankAccountId });
    if (imp.fromDate && imp.toDate) { p.set('from', imp.fromDate); p.set('to', imp.toDate); }
    router.push(`/transactions?${p}`);
  }

  async function undo(imp: ImportRecord) {
    setBusyId(imp.id); setNotice(null);
    try {
      const res = await fetch(`${API}/transactions/imports/${imp.id}`, { method: 'DELETE', credentials: 'include' });
      if (!res.ok) throw new Error();
      const data = await res.json().catch(() => ({ removed: imp.remaining }));
      const n = Number(data.removed ?? imp.remaining);
      setNotice({ tone: 'ok', text: `Undone — ${n} transaction${n === 1 ? '' : 's'} removed.` });
      await load();
      onUndone?.();
    } catch {
      setNotice({ tone: 'error', text: 'Could not undo this import. Try again.' });
    } finally { setBusyId(null); setConfirmId(null); }
  }

  if (imports === null || imports.length === 0) {
    return notice ? <Notice notice={notice} /> : null;
  }

  return (
    <div className="mt-2" data-testid="past-imports">
      <div className="flex items-baseline justify-between px-1 mb-1.5">
        <p className="text-xs font-semibold shrink-0" style={{ color: 'var(--color-text-secondary)' }}>Past imports</p>
        {/* The hint only from sm: on a phone it wrapped the heading onto two lines. */}
        <p className="hidden sm:block text-fine" style={{ color: 'var(--color-text-muted)' }}>
          View shows the rows in the ledger · Undo removes them
        </p>
      </div>
      {notice && <Notice notice={notice} />}
      <ul className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--color-border)' }}>
        {imports.map((imp, i) => {
          const confirming = confirmId === imp.id;
          const busy = busyId === imp.id;
          return (
            <li key={imp.id} data-testid="past-import-row"
              className="flex flex-col sm:flex-row sm:items-center gap-x-3 gap-y-1.5 px-3 py-2.5"
              style={{ borderTop: i === 0 ? undefined : '1px solid var(--color-border)', background: confirming ? 'color-mix(in srgb, var(--color-rose) 6%, transparent)' : undefined }}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate" style={{ color: 'var(--color-text-primary)' }}>
                  {importChipLabel(imp)}
                </p>
                <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>
                  {importDateLabel(imp.createdAt)} · {importRowMeta(imp)}
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {confirming ? (
                  <>
                    <span className="text-fine mr-1" style={{ color: 'var(--color-text-secondary)' }}>
                      Remove {imp.remaining} row{imp.remaining === 1 ? '' : 's'}?
                    </span>
                    <button type="button" onClick={() => undo(imp)} disabled={busy} data-testid="past-import-undo-confirm"
                      className="px-2.5 py-1 text-xs font-semibold rounded-lg text-white disabled:opacity-50"
                      style={{ background: 'var(--color-rose)' }}>
                      {busy ? 'Undoing…' : 'Yes, undo'}
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)} disabled={busy}
                      className="px-2.5 py-1 text-xs font-medium rounded-lg hover:bg-[var(--color-elevated)]"
                      style={{ color: 'var(--color-text-secondary)' }}>
                      Keep
                    </button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => view(imp)} disabled={imp.remaining === 0} data-testid="past-import-view"
                      className="px-2.5 py-1 text-xs font-medium rounded-lg hover:bg-[var(--color-elevated)] disabled:opacity-40"
                      style={{ color: 'var(--color-primary)', border: '1px solid var(--color-border)' }}>
                      View
                    </button>
                    <button type="button" onClick={() => setConfirmId(imp.id)} data-testid="past-import-undo"
                      className="px-2.5 py-1 text-xs font-medium rounded-lg hover:bg-[var(--color-elevated)]"
                      style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                      Undo
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Notice({ notice }: { notice: { tone: 'ok' | 'error'; text: string } }) {
  const color = notice.tone === 'ok' ? 'var(--color-green)' : 'var(--color-card-orange)';
  return (
    <p className="text-xs px-3 py-2 mb-1.5 rounded-lg" data-testid="past-imports-notice"
      style={{ color, background: `color-mix(in srgb, ${color} 10%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 25%, transparent)` }}>
      {notice.text}
    </p>
  );
}
