'use client';

/* "Terms & documents" under a credit card's facts: what Cofre knows about the card's
   rates, fees, rewards and benefits (from its documents or typed by hand), the choice
   category, the stored documents (open / delete) and the way in — Upload document (Pro+;
   Basic sees the upgrade note) or Edit terms. */

import { useEffect, useState } from 'react';
import type { CardDocumentView, CardView } from '@/lib/cards/types';
import { describeFee, describeRate, describeRewards, termsAsOfLabel, longDate, RATE_KIND_LABELS } from '@/lib/cards/terms';
import { documentAction, documentKindLabel, POLL_MS, upgradeNote } from '@/lib/cards/documents';
import { useApi } from '@/hooks/useApi';
import ChoiceCategoryControl from './ChoiceCategoryControl';
import UploadDocumentSheet from './UploadDocumentSheet';
import ReviewTermsSheet, { type ReviewTarget } from './ReviewTermsSheet';
import { MUTED } from './panel';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';
const NO_DOCS: CardDocumentView[] = [];

const FEE_LABELS: Record<string, string> = {
  balance_transfer: 'Balance transfer', cash_advance: 'Cash advance', foreign_transaction: 'Foreign transaction',
  late_payment: 'Late payment', annual: 'Annual fee', returned_payment: 'Returned payment', custom_pay_plan: 'Pay-over-time plan',
};
const BENEFIT_LABELS: Record<string, string> = {
  extended_warranty: 'Extended warranty', purchase_protection: 'Purchase protection', travel_assistance: 'Travel assistance',
  roadside: 'Roadside dispatch', rental_car: 'Rental car coverage', other: 'Benefit',
};
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Props {
  card: CardView; plan: 'free' | 'pro' | 'elite' | undefined; today: string; onCardChanged: (card: CardView) => void;
  /** Inside the panel's Terms & documents fold: no border or heading of its own. */
  embedded?: boolean;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] sm:grid-cols-[8rem_1fr] gap-x-3 gap-y-1 text-sm">
      <dt className="text-xs pt-0.5" style={MUTED}>{label}</dt>
      <dd className="min-w-0 flex flex-col gap-1">{children}</dd>
    </div>
  );
}

function Chip({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'green' }) {
  return (
    <span className="inline-flex items-center text-fine px-2 py-0.5 rounded-full"
      style={{ border: '1px solid var(--color-border)', color: tone === 'green' ? 'var(--color-green)' : 'var(--color-text-secondary)' }}>{children}</span>
  );
}

function DocumentRow({ doc, accountId, onDeleted, onReview, onChanged }: {
  doc: CardDocumentView; accountId: string; onDeleted: () => void; onReview: (doc: CardDocumentView) => void; onChanged: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    const res = await fetch(`${API}/cards/${accountId}/documents/${doc.id}`, { method: 'DELETE', credentials: 'include' }).catch(() => null);
    setBusy(false);
    if (res?.ok) onDeleted(); else setConfirm(false);
  }
  async function retry() {
    setBusy(true);
    await fetch(`${API}/cards/${accountId}/documents/${doc.id}/extract`, { method: 'POST', credentials: 'include' }).catch(() => null);
    setBusy(false);
    onChanged();
  }
  const action = documentAction(doc);
  const status = action === 'reading' ? ' · reading…' : action === 'retry' ? ' · not read' : action === 'review' ? ' · read, not saved yet' : '';
  return (
    <li data-testid="card-document" className="flex items-center gap-2 text-sm min-w-0">
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium">{documentKindLabel(doc.kind)}</span>
        <span style={MUTED}> · {doc.fileName} · {longDate(doc.uploadedAt.slice(0, 10))}{status}</span>
      </span>
      {confirm ? (
        <span className="flex items-center gap-2 shrink-0 text-xs">
          <span style={MUTED}>Delete?</span>
          <button type="button" disabled={busy} onClick={remove} className="font-semibold" style={{ color: 'var(--color-rose)' }}>Yes</button>
          <button type="button" onClick={() => setConfirm(false)} className="font-semibold" style={{ color: 'var(--color-primary)' }}>Keep</button>
        </span>
      ) : (
        <span className="flex items-center gap-1 shrink-0">
          {action === 'review' && (
            <button type="button" data-testid="document-review" onClick={() => onReview(doc)}
              className="btn-gold text-xs font-semibold px-2.5 py-1 rounded-lg">Review</button>
          )}
          {action === 'retry' && (
            <button type="button" disabled={busy} onClick={retry} className="text-xs font-semibold px-2 py-1 rounded-lg hover:bg-(--color-surface)" style={{ color: 'var(--color-primary)' }}>Try again</button>
          )}
          <a href={`${API}/cards/${accountId}/documents/${doc.id}/file`} target="_blank" rel="noopener noreferrer"
            className="text-xs font-semibold px-2 py-1 rounded-lg hover:bg-(--color-surface)" style={{ color: 'var(--color-primary)' }}>Open</a>
          <button type="button" onClick={() => setConfirm(true)} aria-label={`Delete ${doc.fileName}`}
            className="text-xs px-2 py-1 rounded-lg hover:bg-(--color-surface)" style={MUTED}>✕</button>
        </span>
      )}
    </li>
  );
}

export default function TermsBlock({ card, plan, today, onCardChanged, embedded = false }: Props) {
  const available = plan === 'pro' || plan === 'elite';
  const docs = useApi<CardDocumentView[]>(available ? `/cards/${card.accountId}/documents` : null, NO_DOCS);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [review, setReview] = useState<ReviewTarget | null>(null);
  const terms = card.terms;
  const note = upgradeNote();

  function changed(next: CardView) {
    onCardChanged(next);
    docs.mutate();
  }

  /* A read that outlives the upload sheet still lands: while any document is being read,
     refresh the list so its row turns into Review on its own. */
  const reading = docs.data.some((d) => d.extractionStatus === 'pending');
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => docs.mutate(), POLL_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading]);

  return (
    <section data-testid="card-terms" className={`flex flex-col gap-3 ${embedded ? '' : 'pt-3'}`} style={embedded ? undefined : { borderTop: '1px solid var(--color-border)' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {!embedded && <h3 className="font-semibold text-sm">Terms &amp; documents</h3>}
          <p className="text-xs" style={MUTED}>
            {terms ? termsAsOfLabel(terms) : available ? 'Cofre does not know this card’s rewards, rates or fees yet.' : 'Rewards, rates, fees and deadlines read from the card’s paperwork.'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {available && terms && (
            <button type="button" onClick={() => setReview({ mode: 'edit' })} className="text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-(--color-elevated)"
              style={{ border: '1px solid var(--color-border)' }}>Edit terms</button>
          )}
          <button type="button" data-testid="terms-upload" onClick={() => (available ? setUploadOpen(true) : setUpgradeOpen((o) => !o))}
            className="text-xs font-semibold px-2.5 py-1.5 rounded-lg hover:bg-(--color-elevated)" style={{ border: '1px solid var(--color-border)' }}>
            Upload document
          </button>
        </div>
      </div>

      {upgradeOpen && !available && (
        <div data-testid="terms-upgrade" className="rounded-xl px-3 py-2.5 text-sm flex flex-col gap-1" style={{ background: 'var(--color-elevated)' }}>
          <p className="font-semibold">{note.title}</p>
          <p className="text-xs" style={{ color: 'var(--color-text-secondary)' }}>{note.body}</p>
          <a href={note.href} className="text-xs font-semibold underline self-start" style={{ color: 'var(--color-primary)' }}>See plans →</a>
        </div>
      )}

      {terms && (
        <dl className="flex flex-col gap-2.5">
          {terms.rates.length > 0 && (
            <Row label="Rates">
              {terms.rates.map((r, i) => (
                <span key={`${r.kind}-${i}`} className="break-words"><span style={MUTED}>{r.label ?? capitalize(RATE_KIND_LABELS[r.kind])}: </span>{describeRate(r, today)}</span>
              ))}
            </Row>
          )}
          {terms.fees.length > 0 && (
            <Row label="Fees">
              {terms.fees.map((f, i) => (
                <span key={`${f.kind}-${i}`} className="break-words"><span style={MUTED}>{FEE_LABELS[f.kind] ?? f.kind}: </span>{describeFee(f, today)}</span>
              ))}
            </Row>
          )}
          {terms.rewards && (
            <Row label="Rewards">
              {describeRewards(terms.rewards, terms.choiceCategory).map((line) => <span key={line}>{line}</span>)}
            </Row>
          )}
          {terms.benefits.length > 0 && (
            <Row label="Benefits">
              <span className="flex flex-wrap gap-1">
                {terms.benefits.map((b, i) => <Chip key={`${b.kind}-${i}`}>{BENEFIT_LABELS[b.kind] ?? 'Benefit'}</Chip>)}
              </span>
            </Row>
          )}
          {(terms.creditLine !== null || terms.gracePeriodDays !== null) && (
            <Row label="Account">
              <span className="flex flex-wrap gap-1">
                {terms.creditLine !== null && <Chip>Credit line ${terms.creditLine.toLocaleString('en-US')}</Chip>}
                {terms.cashCreditLine !== null && <Chip>Cash line ${terms.cashCreditLine.toLocaleString('en-US')}</Chip>}
                {terms.gracePeriodDays !== null && <Chip tone="green">{terms.gracePeriodDays}-day grace period</Chip>}
              </span>
            </Row>
          )}
        </dl>
      )}

      {available && terms?.rewards && <ChoiceCategoryControl key={terms.updatedAt} card={card} onCardChanged={changed} />}

      {available && docs.data.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {docs.data.map((doc) => (
            <DocumentRow key={doc.id} doc={doc} accountId={card.accountId} onDeleted={() => docs.mutate()} onChanged={() => docs.mutate()}
              onReview={(d) => setReview({ mode: 'confirm', doc: d })} />
          ))}
        </ul>
      )}

      {available && (
        <>
          <UploadDocumentSheet open={uploadOpen} accountId={card.accountId} onOpenChange={setUploadOpen}
            onDocumentChanged={() => docs.mutate()}
            onExtracted={(doc) => { setUploadOpen(false); setReview({ mode: 'confirm', doc }); }} />
          <ReviewTermsSheet target={review} card={card} today={today} onClose={() => setReview(null)} onSaved={changed} />
        </>
      )}
    </section>
  );
}
