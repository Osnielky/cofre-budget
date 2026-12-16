'use client';

/* The cards the owner closed, folded under the deck: one slim row each with the closed
   label and a View button that shows the card in the panel (CLOSED pill, chart, history).
   The deck never holds a closed card; this is the only way to open one. */

import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { DeckEntry } from '@/lib/cards/deck';
import { closedLabel } from '@/lib/accounts/closure';
import { durations } from '@/lib/motion/tokens';
import { PANEL, MUTED } from './panel';

interface Props { entries: DeckEntry[]; selectedId: string | null; onView: (id: string) => void }

function closedOf(e: DeckEntry) {
  return e.kind === 'credit' ? { on: e.card.closedOn, source: e.card.closedSource } : { on: e.account.closedOn, source: e.account.closedSource };
}

export default function ClosedCardsFold({ entries, selectedId, onView }: Props) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;
  return (
    <div className="rounded-2xl px-4 py-2 sm:px-5" style={PANEL} data-testid="closed-cards">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full flex items-center justify-between gap-3 py-1.5 text-sm font-semibold">
        <span>Closed cards <span style={MUTED}>({entries.length})</span></span>
        <motion.svg animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduce ? 0 : durations.fast }}
          width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </motion.svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul key="rows" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduce ? 0 : durations.base }} className="overflow-hidden">
            {entries.map((e) => {
              const c = closedOf(e);
              const active = e.id === selectedId;
              return (
                <li key={e.id} className="flex items-center gap-3 py-2 text-sm" style={{ borderTop: '1px solid var(--color-border)' }} data-testid="closed-card-row">
                  <span className="shrink-0 w-9 h-6 rounded-md flex items-center justify-center text-badge font-bold uppercase" aria-hidden="true"
                    style={{ background: `color-mix(in srgb, ${e.accent} 30%, transparent)`, color: 'var(--color-text-secondary)', border: `1px solid color-mix(in srgb, ${e.accent} 50%, transparent)` }}>
                    {e.kind === 'credit' ? 'CC' : 'DB'}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-baseline gap-2 min-w-0">
                      <span className="font-semibold truncate">{e.name}</span>
                      {e.last4 && <span className="shrink-0 text-xs tabular-nums" style={MUTED}>·· {e.last4}</span>}
                    </span>
                    <span className="block text-xs truncate" style={MUTED}>{e.bank}{c.on ? ` · ${closedLabel(c.on, c.source)}` : ''}</span>
                  </span>
                  <button type="button" onClick={() => onView(e.id)} aria-pressed={active} data-testid="closed-card-view"
                    className="shrink-0 text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-(--color-elevated)"
                    style={{ border: `1px solid ${active ? 'var(--color-primary)' : 'var(--color-border)'}`, color: active ? 'var(--color-primary)' : undefined }}>
                    {active ? 'Viewing' : 'View'}
                  </button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
