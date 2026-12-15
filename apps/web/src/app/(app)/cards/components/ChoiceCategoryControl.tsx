'use client';

/* The "3% in a category you choose" tier: which category the owner picked at the bank and
   when. The bank only lets it change once a month, so the date matters for the deadline. */

import { useState } from 'react';
import type { CardView, RewardCategory } from '@/lib/cards/types';
import { choiceCategoryOptions, shortDay } from '@/lib/cards/terms';
import { MUTED } from './panel';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

const INPUT = { background: 'var(--color-elevated)', border: '1px solid var(--color-border)' } as const;

export default function ChoiceCategoryControl({ card, onCardChanged }: { card: CardView; onCardChanged: (card: CardView) => void }) {
  const rewards = card.terms?.rewards;
  const options = rewards ? choiceCategoryOptions(rewards) : [];
  const current = card.terms?.choiceCategory ?? null;
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<RewardCategory | ''>(current?.category ?? '');
  const [setOn, setSetOn] = useState(current?.setOn ?? new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  if (options.length === 0) return null;

  async function save() {
    if (!category) return;
    setSaving(true); setFailed('');
    try {
      const res = await fetch(`${API}/cards/${card.accountId}/terms/choice-category`, {
        method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, setOn }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({})))?.message ?? '');
      onCardChanged(await res.json());
      setOpen(false);
    } catch (e) {
      setFailed(e instanceof Error && e.message ? e.message : 'Could not save the category.');
    } finally {
      setSaving(false);
    }
  }

  const label = current ? options.find((o) => o.value === current.category)?.label : null;
  return (
    <div data-testid="choice-category" className="flex flex-col gap-2 rounded-xl px-3 py-2.5" style={{ background: 'var(--color-elevated)' }}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs" style={MUTED}>Category you chose at the bank</p>
          <p className="text-sm font-semibold truncate">{label ? `${label} · set ${shortDay(current!.setOn)}` : 'Not set yet'}</p>
        </div>
        <button type="button" onClick={() => setOpen((o) => !o)} className="shrink-0 text-xs font-semibold underline" style={{ color: 'var(--color-primary)' }}>
          {open ? 'Cancel' : current ? 'Change' : 'Set it'}
        </button>
      </div>
      {open && (
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-col sm:flex-row sm:items-end gap-2">
          <label className="flex flex-col gap-1 text-xs flex-1" style={MUTED}>
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value as RewardCategory)} className="px-3 py-2 rounded-lg text-sm" style={{ ...INPUT, color: 'var(--color-text-primary)' }}>
              <option value="" disabled>Pick one…</option>
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs" style={MUTED}>
            Changed at the bank on
            <input type="date" value={setOn} onChange={(e) => setSetOn(e.target.value)} className="px-3 py-2 rounded-lg text-sm" style={{ ...INPUT, color: 'var(--color-text-primary)' }} />
          </label>
          <button type="submit" disabled={saving || !category} className="btn-gold px-3 py-2 rounded-lg text-sm font-semibold disabled:opacity-60">{saving ? 'Saving…' : 'Save'}</button>
        </form>
      )}
      {failed && <p className="text-xs" style={{ color: 'var(--color-rose)' }}>{failed}</p>}
    </div>
  );
}
