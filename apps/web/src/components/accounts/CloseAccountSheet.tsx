'use client';

/* "Mark as closed" for a card or account: one date (default today, never in the future),
   what stays and what leaves, and the warning when a balance is still owed. Shared by the
   Cards page and Settings → Bank Accounts. Nothing is sent until the owner confirms. */

import { useEffect, useState } from 'react';
import Sheet from '@/components/motion/Sheet';
import { stillOweLine } from '@/lib/accounts/closure';

interface Props {
  open: boolean;
  accountName: string;
  /** The account's current balance (a liability's owed amount) — drives the "You still owe" line. */
  balance: number;
  /** The close date the sheet opens with: today, or the day the bank stopped listing it. */
  defaultDate: string;
  today: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (closedOn: string) => void;
}

export default function CloseAccountSheet({ open, accountName, balance, defaultDate, today, busy = false, error = null, onCancel, onConfirm }: Props) {
  const [date, setDate] = useState(defaultDate);
  useEffect(() => { if (open) setDate(defaultDate); }, [open, defaultDate]);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;
  const owe = stillOweLine(balance);

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onCancel(); }} title="Mark as closed" description={`Mark ${accountName} as closed`}>
      <div className="flex flex-col gap-4 text-sm" data-testid="close-account">
        <p className="font-semibold truncate">{accountName}</p>
        <label className="flex flex-col gap-1">
          <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>When did it close?</span>
          <input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} data-testid="close-account-date"
            className="px-3 py-2 rounded-lg text-sm" style={{ background: 'var(--color-elevated)', border: `1px solid ${valid ? 'var(--color-border)' : 'var(--color-rose)'}` }} />
          {!valid && <span className="text-xs" style={{ color: 'var(--color-rose)' }}>Pick a day up to today.</span>}
        </label>
        <p style={{ color: 'var(--color-text-secondary)' }}>Its transactions, documents and history stay. It leaves your totals and the deck.</p>
        {owe && <p className="rounded-xl px-3 py-2 text-xs" style={{ background: 'color-mix(in srgb, var(--color-card-amber) 14%, transparent)', color: 'var(--color-text-secondary)' }}>{owe}</p>}
        {error && <p className="text-xs" role="alert" style={{ color: 'var(--color-rose)' }}>{error}</p>}
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onCancel} className="flex-1 px-3 py-2.5 rounded-xl text-sm font-semibold hover:bg-(--color-elevated)" style={{ border: '1px solid var(--color-border)' }}>Cancel</button>
          <button type="button" onClick={() => valid && onConfirm(date)} disabled={!valid || busy} data-testid="close-account-confirm"
            className="btn-gold flex-1 px-3 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-60">{busy ? 'Saving…' : 'Mark as closed'}</button>
        </div>
      </div>
    </Sheet>
  );
}
