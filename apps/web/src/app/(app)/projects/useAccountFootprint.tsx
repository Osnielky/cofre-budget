'use client';

import { useEffect, useState } from 'react';
import { footprintSentence, type AccountFootprint } from '@/lib/projects/footprint';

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

/** The checkbox both dialogs share. `projectName` names the source project where "this project" would be ambiguous (the project form). */
export function FootprintChoice({ footprint, checked, onChange, projectName }: { footprint: AccountFootprint | null; checked: boolean; onChange: (v: boolean) => void; projectName?: string }) {
  if (!footprint || footprint.total === 0) return null;
  const here = projectName ?? 'this project';
  return (
    <label className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl cursor-pointer" data-testid="footprint-choice"
      style={{ background: 'color-mix(in srgb, var(--color-amber) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--color-amber) 30%, transparent)' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--color-primary)] w-4 h-4 mt-0.5 shrink-0" />
      <span className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
        <strong style={{ color: 'var(--color-text-primary)' }}>Also unlink {footprint.total === 1 ? 'that transaction' : `those ${footprint.total} transactions`} from {here}.</strong>{' '}
        They go back to your regular ledger, uncategorized, so {projectName ? `${projectName}'s` : "this project's"} income and expenses no longer count money that belongs to the account.
      </span>
    </label>
  );
}

/** Under a picked account that another project follows (project form): it moves here on save, what it left there, the clean-up choice. */
export function MoveFromNote({ accountId, fromProjectId, fromProjectName, cleanup, onCleanup }: {
  accountId: string; fromProjectId: string; fromProjectName: string; cleanup: boolean; onCleanup: (v: boolean) => void;
}) {
  const footprint = useAccountFootprint(fromProjectId, accountId);
  const sentence = footprint ? footprintSentence(footprint)?.replace('in this project', `in ${fromProjectName}`) : null;
  return (
    <div className="flex flex-col gap-2 px-4 pb-3" data-testid="move-from-note">
      <p className="text-fine leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
        Moves here from <strong style={{ color: 'var(--color-text-primary)' }}>{fromProjectName}</strong> when you save — its history comes along and {fromProjectName} stops following it.
        {sentence ? ` ${sentence}` : ''}
      </p>
      <FootprintChoice footprint={footprint} checked={cleanup} onChange={onCleanup} projectName={fromProjectName} />
    </div>
  );
}
