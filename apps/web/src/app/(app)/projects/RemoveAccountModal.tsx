'use client';

import { useState } from 'react';
import { footprintSentence } from '@/lib/projects/footprint';
import { FootprintChoice, useAccountFootprint } from './useAccountFootprint';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

/** Stop following an account, and optionally send every row it left in the project back to the ledger.
    DELETE /projects/:id/accounts/:accountId?unlinkTransactions= */
export default function RemoveAccountModal({ projectId, account, onClose, onRemoved }: {
  projectId: string; account: { id: string; bankName: string; accountName: string };
  onClose: () => void; onRemoved: (result: { unlinked: number }) => Promise<void>;
}) {
  const footprint = useAccountFootprint(projectId, account.id);
  const [unlink, setUnlink] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentence = footprint ? footprintSentence(footprint) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const cleanup = unlink && (footprint?.total ?? 0) > 0;
      const r = await fetch(`${API}/projects/${projectId}/accounts/${account.id}${cleanup ? '?unlinkTransactions=true' : ''}`, { method: 'DELETE', credentials: 'include' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.message ?? 'Could not remove the account');
      const result = await r.json().catch(() => ({ unlinked: 0 }));
      await onRemoved(result);
      onClose();
    } catch (err: unknown) { setError(err instanceof Error ? err.message : 'Could not remove the account'); }
    finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form onSubmit={submit} data-testid="remove-account" className="w-full max-w-md flex flex-col gap-4 p-5 rounded-2xl" style={{ background: 'var(--color-elevated)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)' }}>
        <div>
          <p className="font-bold text-sm" style={{ color: 'var(--color-text-primary)' }}>Remove {account.bankName} · {account.accountName} from this project</p>
          <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
            The account stays in Settings with all its history; the project just stops reading it.
            {sentence ? ` ${sentence}` : footprint ? ' Nothing else in the project is tied to it.' : ' Checking what it left in the project…'}
          </p>
        </div>
        <FootprintChoice footprint={footprint} checked={unlink} onChange={setUnlink} />
        {error && <p className="text-xs" style={{ color: 'var(--color-rose)' }} role="alert">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="px-3 py-2 text-xs font-semibold rounded-xl" style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>Cancel</button>
          <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-semibold rounded-xl disabled:opacity-50" style={{ color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 45%, transparent)', background: 'color-mix(in srgb, var(--color-rose) 12%, transparent)' }}>
            {busy ? 'Removing…' : unlink && (footprint?.total ?? 0) > 0 ? 'Remove & clean up' : 'Remove from project'}
          </button>
        </div>
      </form>
    </div>
  );
}
