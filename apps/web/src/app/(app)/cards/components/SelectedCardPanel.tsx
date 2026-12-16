'use client';

/* The card the deck has picked, compact: a header row (name, last 4, pills, Edit details, ⋯),
   one line of key figures, the limit bar, the 12-month chart, one line of known facts, the
   card's notice, one line for what is missing, then two folds — Terms & documents and
   Recent activity. Slides in from the side the user moved toward. Only what is known is
   drawn; `lib/cards/panel.ts` decides what shows. */

import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { CardView, DebitView } from '@/lib/cards/types';
import type { DeckEntry } from '@/lib/cards/deck';
import { utilization, utilizationLevel, LEVEL_COLOR } from '@/lib/cards/utilization';
import { cardNotice } from '@/lib/cards/card-notice';
import { keyFigures, knownFacts, missingSummary, termsOpenByDefault } from '@/lib/cards/panel';
import { closedLabel, isClosed } from '@/lib/accounts/closure';
import { fmt } from '@/app/(app)/debts/format';
import { Money, MoneyGroup } from '@/components/motion/Money';
import { springs, durations, slideVariants } from '@/lib/motion/tokens';
import { PANEL, MUTED } from './panel';
import RecentActivity from './RecentActivity';
import TermsBlock from './TermsBlock';
import CardActivityChart from './CardActivityChart';
import CardMenu from './CardMenu';

type Plan = 'free' | 'pro' | 'elite' | undefined;

interface Props {
  entry: DeckEntry;
  direction: 1 | -1;
  today: string;
  /** The viewer's plan: card documents and terms are Pro+; Basic sees the upgrade note. */
  plan: Plan;
  onEdit: (card: CardView) => void;
  onEnable: (card: CardView) => void;
  /** A terms / document action returned a fresh card view. */
  onCardChanged: (card: CardView) => void;
  /** ⋯ → Mark as closed (opens the close sheet) / Reopen. */
  onClose: (entry: DeckEntry) => void;
  onReopen: (entry: DeckEntry) => void;
  /** The "did you close it?" notice: Still open silences it, Yes, closed opens the close sheet pre-filled. */
  onStillOpen: (card: CardView) => void;
  onConfirmClosed: (card: CardView) => void;
}

function Pill({ children, tone }: { children: ReactNode; tone: 'neutral' | 'rose' | 'muted' }) {
  const color = tone === 'rose' ? 'var(--color-rose)' : tone === 'muted' ? 'var(--color-text-muted)' : 'var(--color-text-secondary)';
  return (
    <span className="inline-flex items-center text-fine font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full"
      style={{ color, border: `1px solid ${tone === 'rose' ? color : 'var(--color-border)'}` }}>{children}</span>
  );
}

const linkBtn = 'font-semibold underline underline-offset-2';
const smallBtn = 'text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-(--color-elevated)';

function Header({ entry, closed, onEdit, menu }: { entry: DeckEntry; closed: boolean; onEdit?: () => void; menu: ReactNode }) {
  const provider = entry.kind === 'credit' ? entry.card.provider : entry.account.provider;
  const closedOn = entry.kind === 'credit' ? entry.card.closedOn : entry.account.closedOn;
  const closedSource = entry.kind === 'credit' ? entry.card.closedSource : entry.account.closedSource;
  const overdue = entry.kind === 'credit' && entry.card.isOverdue && !closed;
  const status = closed && closedOn ? closedLabel(closedOn, closedSource) : provider === 'plaid' ? 'Synced with your bank' : 'Added by hand';
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-bold leading-snug flex items-baseline gap-2 min-w-0">
          <span className="truncate">{entry.name}</span>
          {entry.last4 && <span className="shrink-0 text-sm font-medium tabular-nums" style={MUTED}>·· {entry.last4}</span>}
        </h2>
        <p className="text-xs truncate" style={MUTED}>{entry.bank} · {status}</p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        {overdue && <Pill tone="rose">Overdue</Pill>}
        {closed && <Pill tone="muted">Closed</Pill>}
        <Pill tone="neutral">{entry.kind}</Pill>
        {onEdit && <button type="button" onClick={onEdit} className={`${smallBtn} hidden sm:inline-flex`} style={{ border: '1px solid var(--color-border)' }}>Edit details</button>}
        {menu}
      </div>
    </div>
  );
}

function KeyFigures({ entry, onAddLimit }: { entry: DeckEntry; onAddLimit: () => void }) {
  const figs = keyFigures(entry);
  return (
    <MoneyGroup>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-10" data-testid="key-figures">
        {figs.map((f) => (
          <div key={f.id} className="min-w-0">
            <dt className="text-xs" style={MUTED}>{f.label}</dt>
            <dd className="text-xl sm:text-[22px] font-bold tabular-nums leading-tight truncate" style={f.tone === 'green' ? { color: 'var(--color-green)' } : undefined}>
              {f.value !== null ? <Money value={f.value} />
                : f.id === 'available' ? <button type="button" onClick={onAddLimit} className={`${linkBtn} text-sm`} style={{ color: 'var(--color-primary)' }}>Add a limit</button>
                : f.text ? <span className="text-base sm:text-lg">{f.text}</span>
                : <span style={MUTED}>—</span>}
            </dd>
          </div>
        ))}
      </dl>
    </MoneyGroup>
  );
}

function LimitBar({ card, reduce }: { card: CardView; reduce: boolean }) {
  const ratio = utilization(card.balance, card.creditLimit);
  if (ratio === null || card.creditLimit === null) return null;
  const color = LEVEL_COLOR[utilizationLevel(ratio)];
  const pct = Math.min(ratio * 100, 100);
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--color-elevated)' }}
        role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Card utilization">
        <motion.div className="h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${pct}%` }}
          transition={reduce ? { duration: 0 } : { ...springs.soft, delay: 0.1 }} style={{ background: color }} />
      </div>
      <p className="text-fine tabular-nums shrink-0" style={MUTED}>
        <span className="font-semibold" style={{ color }}>{Math.round(ratio * 100)}%</span> of ${fmt(card.creditLimit)}
      </p>
    </div>
  );
}

function Fold({ title, summary, open, onToggle, testId, children }: { title: string; summary?: string; open: boolean; onToggle: () => void; testId?: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <div className="pt-3" style={{ borderTop: '1px solid var(--color-border)' }} data-testid={testId}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-center justify-between gap-3 py-1 text-sm font-semibold">
        <span className="flex items-baseline gap-2 min-w-0"><span>{title}</span>{summary && <span className="text-xs font-normal truncate" style={MUTED}>{summary}</span>}</span>
        <motion.svg animate={{ rotate: open ? 180 : 0 }} transition={{ duration: reduce ? 0 : durations.fast }}
          width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </motion.svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reduce ? 0 : durations.base }} className="overflow-hidden">
            <div className="pt-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CreditDetail({ card, reduce, today, plan, onEdit, onEnable, onCardChanged, onStillOpen, onConfirmClosed }: {
  card: CardView; reduce: boolean; today: string; plan: Plan; onEdit: () => void; onEnable: () => void; onCardChanged: (card: CardView) => void;
  onStillOpen: () => void; onConfirmClosed: () => void;
}) {
  const closed = isClosed(card);
  const notice = cardNotice(card, today, { termsAvailable: plan === 'pro' || plan === 'elite' });
  const facts = knownFacts(card);
  const missing = closed ? null : missingSummary(card);
  const action = notice?.kind === 'enable' ? { label: 'Enable card details', onClick: onEnable } : { label: 'Add details', onClick: onEdit };
  const [termsOpen, setTermsOpen] = useState(() => termsOpenByDefault(card));

  return (
    <>
      <LimitBar card={card} reduce={reduce} />
      <CardActivityChart accountId={card.accountId} kind="credit" creditLimit={card.creditLimit} today={today} />

      {facts.length > 0 && (
        <p className="text-xs break-words leading-relaxed" data-testid="card-facts" style={{ color: 'var(--color-text-secondary)' }}>
          {facts.map((f, i) => <span key={f.label}>{i > 0 && <span style={MUTED}> · </span>}{f.text}</span>)}
        </p>
      )}

      {notice && notice.kind !== 'closed' && (
        <p className="rounded-xl px-3 py-2 text-xs flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="card-notice" data-kind={notice.kind}
          style={{ background: notice.kind === 'maybe_closed' ? 'color-mix(in srgb, var(--color-card-amber) 14%, transparent)' : 'var(--color-elevated)', color: 'var(--color-text-secondary)' }}>
          <span>{notice.message}</span>
          {notice.kind === 'reconnect' && <a href="/settings" className={linkBtn} style={{ color: 'var(--color-primary)' }}>Go to Settings</a>}
          {notice.kind === 'maybe_closed' && (
            <span className="flex items-center gap-2">
              <button type="button" onClick={onConfirmClosed} className={linkBtn} style={{ color: 'var(--color-primary)' }} data-testid="confirm-closed">Yes, closed</button>
              <button type="button" onClick={onStillOpen} className={linkBtn} style={{ color: 'var(--color-text-secondary)' }} data-testid="still-open">Still open</button>
            </span>
          )}
        </p>
      )}

      {missing && (
        <p className="text-fine" data-testid="card-missing" style={MUTED}>
          {missing.label} — <button type="button" onClick={action.onClick} className={linkBtn} style={{ color: 'var(--color-primary)' }}>{action.label}</button>
        </p>
      )}

      <button type="button" onClick={onEdit} className={`${smallBtn} sm:hidden self-start`} style={{ border: '1px solid var(--color-border)' }}>Edit details</button>

      <Fold title="Terms & documents" open={termsOpen} onToggle={() => setTermsOpen((o) => !o)} testId="terms-fold"
        summary={card.terms ? undefined : card.documents.count > 0 ? `${card.documents.count} document${card.documents.count === 1 ? '' : 's'}` : 'Nothing yet'}>
        <TermsBlock card={card} plan={plan} today={today} onCardChanged={onCardChanged} embedded />
      </Fold>
    </>
  );
}

function DebitDetail({ account, today }: { account: DebitView; today: string }) {
  return (
    <>
      <CardActivityChart accountId={account.accountId} kind="debit" creditLimit={null} today={today} />
      {account.plaidItemStatus === 'error' && !isClosed(account) && (
        <p className="rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--color-elevated)', color: 'var(--color-text-secondary)' }}>
          This bank connection needs attention.{' '}
          <a href="/settings" className={linkBtn} style={{ color: 'var(--color-primary)' }}>Reconnect in Settings</a>
        </p>
      )}
    </>
  );
}

export default function SelectedCardPanel({ entry, direction, today, plan, onEdit, onEnable, onCardChanged, onClose, onReopen, onStillOpen, onConfirmClosed }: Props) {
  const reduce = !!useReducedMotion();
  const [activityOpen, setActivityOpen] = useState(false);
  const v = slideVariants(direction, reduce);
  const closed = entry.kind === 'credit' ? isClosed(entry.card) : isClosed(entry.account);
  const menu = <CardMenu items={closed ? [{ label: 'Reopen', onClick: () => onReopen(entry) }] : [{ label: 'Mark as closed', onClick: () => onClose(entry), tone: 'rose' }]} />;
  return (
    <div className="rounded-2xl p-4 sm:p-5 overflow-hidden" style={PANEL} data-testid="selected-card">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={entry.id} initial={v.initial} animate={v.animate} exit={v.exit}
          transition={reduce ? { duration: 0 } : { ...springs.soft, opacity: { duration: durations.fast } }}
          className="flex flex-col gap-3.5">
          <Header entry={entry} closed={closed} menu={menu} onEdit={entry.kind === 'credit' ? () => onEdit(entry.card) : undefined} />
          <KeyFigures entry={entry} onAddLimit={() => entry.kind === 'credit' && onEdit(entry.card)} />
          {entry.kind === 'credit'
            ? <CreditDetail card={entry.card} reduce={reduce} today={today} plan={plan} onEdit={() => onEdit(entry.card)} onEnable={() => onEnable(entry.card)}
                onCardChanged={onCardChanged} onStillOpen={() => onStillOpen(entry.card)} onConfirmClosed={() => onConfirmClosed(entry.card)} />
            : <DebitDetail account={entry.account} today={today} />}
          <RecentActivity accountId={entry.id} open={activityOpen} onToggle={() => setActivityOpen((o) => !o)} />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
