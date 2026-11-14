'use client';

import Link from 'next/link';

/* Settings → Accounts & data → Data & privacy. Until 2026-11-13 "Data" was a red
   tab at the end of the strip that opened the reset dialog on click; it is a
   panel now, so the destructive action has a description beside it and the
   privacy policy link lives with it. The dialog itself (DataResetModal) is
   unchanged and opens from the button. */
export default function DataPanel({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-col gap-4 max-w-2xl">
      <div className="rounded-2xl p-5 flex flex-col sm:flex-row sm:items-start gap-4"
        style={{ background: 'var(--color-surface)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)' }}>
        <span className="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center"
          style={{ background: 'color-mix(in srgb, var(--color-rose) 12%, transparent)', color: 'var(--color-rose)' }} aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" />
          </svg>
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>Reset data</p>
          <p className="text-sm mt-1" style={{ color: 'var(--color-text-secondary)' }}>
            Start over with part of your data: transactions, categories, budgets, debts, projects or accounts.
            You pick what goes and see a count before anything is deleted. Your login and plan stay.
          </p>
          <button type="button" onClick={onReset} data-testid="reset-data"
            className="mt-3 px-4 py-2 text-sm font-semibold rounded-xl cursor-pointer transition-colors"
            style={{ color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 40%, transparent)', background: 'color-mix(in srgb, var(--color-rose) 8%, transparent)' }}>
            Reset data…
          </button>
        </div>
      </div>

      <div className="rounded-2xl p-5" style={{ background: 'var(--color-surface)', border: 'var(--glass-border)' }}>
        <p className="text-sm font-bold" style={{ color: 'var(--color-text-primary)' }}>Your data</p>
        <p className="text-sm mt-1" style={{ color: 'var(--color-text-secondary)' }}>
          Bank connections are read-only through Plaid and Cofre never stores your bank credentials. Receipts come from the
          email you connect under Integrations. What we keep and why is in the{' '}
          <Link href="/privacy" className="font-semibold" style={{ color: 'var(--color-primary)' }}>Privacy Policy</Link>.
        </p>
      </div>
    </div>
  );
}
