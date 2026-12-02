'use client';

import { useEffect, useState } from 'react';
import type { AccountFootprint } from '@/lib/projects/footprint';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

/** The rows an account left in a project, loaded once for a Remove / Move dialog; null while loading or on error. */
export function useAccountFootprint(projectId: string, accountId: string): AccountFootprint | null {
  const [value, setValue] = useState<AccountFootprint | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/projects/${projectId}/accounts/${accountId}/footprint`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((f) => { if (!cancelled) setValue(f); })
      .catch(() => { if (!cancelled) setValue(null); });
    return () => { cancelled = true; };
  }, [projectId, accountId]);
  return value;
}

/** The checkbox both dialogs share. */
export function FootprintChoice({ footprint, checked, onChange }: { footprint: AccountFootprint | null; checked: boolean; onChange: (v: boolean) => void }) {
  if (!footprint || footprint.total === 0) return null;
  return (
    <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl cursor-pointer" data-testid="footprint-choice"
      style={{ background: 'color-mix(in srgb, var(--color-amber) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--color-amber) 30%, transparent)' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--color-primary)] w-4 h-4 mt-0.5 shrink-0" />
      <span className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
        <strong style={{ color: 'var(--color-text-primary)' }}>Also unlink {footprint.total === 1 ? 'that transaction' : `those ${footprint.total} transactions`} from this project.</strong>{' '}
        They go back to your regular ledger, uncategorized, so this project's income and expenses no longer count money that belongs to the account.
      </span>
    </label>
  );
}
