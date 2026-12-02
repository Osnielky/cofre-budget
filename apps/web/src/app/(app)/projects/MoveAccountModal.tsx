'use client';

import { useEffect, useState } from 'react';
import { isClosed } from '@/lib/projects/closure';
import { footprintSentence } from '@/lib/projects/footprint';
import { FootprintChoice, useAccountFootprint } from './useAccountFootprint';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';
const FOLLOWING = new Set(['trading', 'investing']);
const inputStyle = { background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' };

interface ProjectLite { id: string; name: string; type: string; status: string; icon: string }

/** Move a followed account to another trading / investing project, or to a new one.
    POST /projects/:id/accounts/:accountId/move; the link keeps its metadata. */
export default function MoveAccountModal({ projectId, account, onClose, onMoved }: {
  projectId: string; account: { id: string; bankName: string; accountName: string };
  onClose: () => void; onMoved: (target: { id: string; type: string }) => Promise<void>;
}) {
  const [projects, setProjects] = useState<ProjectLite[] | null>(null);
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [targetId, setTargetId] = useState('');
  const [newName, setNewName] = useState(`${account.bankName} holdings`);
  const [newType, setNewType] = useState<'investing' | 'trading'>('investing');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const footprint = useAccountFootprint(projectId, account.id);
  const [unlink, setUnlink] = useState(true);
  const sentence = footprint ? footprintSentence(footprint) : null;

  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/projects`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: ProjectLite[]) => {
        if (cancelled) return;
        const options = list.filter((p) => p.id !== projectId && FOLLOWING.has(p.type) && !isClosed(p.status));
        setProjects(options);
        if (options.length === 0) setMode('new'); else setTargetId(options[0].id);
      })
      .catch(() => { if (!cancelled) { setProjects([]); setMode('new'); } });
    return () => { cancelled = true; };
  }, [projectId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null);
    try {
      const cleanup = unlink && (footprint?.total ?? 0) > 0;
      const body = { ...(mode === 'existing' ? { targetProjectId: targetId } : { newProject: { name: newName.trim(), type: newType } }), unlinkTransactions: cleanup };
      const r = await fetch(`${API}/projects/${projectId}/accounts/${account.id}/move`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.message ?? 'Could not move the account');
      const target = await r.json();
      await onMoved({ id: target.id, type: target.type });
      onClose();
    } catch (err: unknown) { setError(err instanceof Error ? err.message : 'Could not move the account'); }
    finally { setBusy(false); }
  }

  const choice = (on: boolean) => ({
    background: on ? 'color-mix(in srgb, var(--color-primary) 14%, transparent)' : 'transparent',
    border: `1px solid ${on ? 'color-mix(in srgb, var(--color-primary) 45%, transparent)' : 'var(--color-border)'}`,
    color: on ? 'var(--color-text-primary)' : 'var(--color-text-secondary)',
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form onSubmit={submit} data-testid="move-account" className="w-full max-w-md flex flex-col gap-4 p-5 rounded-2xl" style={{ background: 'var(--color-elevated)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)' }}>
        <div>
          <p className="font-bold text-sm" style={{ color: 'var(--color-text-primary)' }}>Move {account.bankName} · {account.accountName}</p>
          <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
            The account and its whole history go to the other project; nothing is re-downloaded.
            {sentence ? ` ${sentence}` : ''}
          </p>
        </div>
        <FootprintChoice footprint={footprint} checked={unlink} onChange={setUnlink} />

        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Where to">
          <button type="button" role="radio" aria-checked={mode === 'existing'} disabled={!projects?.length} onClick={() => setMode('existing')}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-left disabled:opacity-40" style={choice(mode === 'existing')}>
            An existing project
            <span className="block text-fine font-medium mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{projects == null ? 'Loading…' : projects.length ? `${projects.length} can take it` : 'None can take it'}</span>
          </button>
          <button type="button" role="radio" aria-checked={mode === 'new'} onClick={() => setMode('new')}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-left" style={choice(mode === 'new')}>
            A new project
            <span className="block text-fine font-medium mt-0.5" style={{ color: 'var(--color-text-muted)' }}>Investing or trading</span>
          </button>
        </div>

        {mode === 'existing' ? (
          <label className="flex flex-col gap-1 text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
            Project
            <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-xl outline-none normal-case tracking-normal font-medium" style={inputStyle}>
              {(projects ?? []).map((p) => <option key={p.id} value={p.id}>{p.icon} {p.name} · {p.type === 'investing' ? 'Investing' : 'Trading'}</option>)}
            </select>
          </label>
        ) : (
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <label className="flex flex-col gap-1 text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
              Name
              <input value={newName} onChange={(e) => setNewName(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-xl outline-none normal-case tracking-normal font-medium" style={inputStyle} />
            </label>
            <label className="flex flex-col gap-1 text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
              Type
              <select value={newType} onChange={(e) => setNewType(e.target.value as 'investing' | 'trading')} className="px-3 py-2 text-sm rounded-xl outline-none normal-case tracking-normal font-medium" style={inputStyle}>
                <option value="investing">🌱 Investing</option>
                <option value="trading">📈 Trading</option>
              </select>
            </label>
          </div>
        )}

        {mode === 'new' && newType === 'investing' && (
          <p className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
            An Investing project reads the account's value over time: what you added, what it is worth now, and the gain or loss in between — the right lens for a brokerage or an IRA you hold for years.
          </p>
        )}
        {error && <p className="text-xs" style={{ color: 'var(--color-rose)' }} role="alert">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="px-3 py-2 text-xs font-semibold rounded-xl" style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>Cancel</button>
          <button type="submit" disabled={busy || (mode === 'existing' && !targetId) || (mode === 'new' && !newName.trim())} className="px-4 py-2 text-xs font-semibold rounded-xl text-white btn-gold disabled:opacity-50">{busy ? 'Moving…' : 'Move account'}</button>
        </div>
      </form>
    </div>
  );
}
