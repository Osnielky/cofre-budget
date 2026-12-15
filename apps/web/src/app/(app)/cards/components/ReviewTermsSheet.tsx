'use client';

/* Check what Claude read before it lands on the card (confirm mode: POST …/confirm), or
   edit the card's terms by hand (edit mode: PUT …/terms). Every field is editable; a group
   the model was unsure about carries an amber "check this" chip. */

import { useEffect, useState } from 'react';
import type {
  BenefitKind, CapPeriod, CardDocumentView, CardNetwork, CardView, Confidence, ConfidenceKey, CreditScoreSource, DocumentKind, FeeKind, RateKind, RewardCategory, RewardUnit,
} from '@/lib/cards/types';
import { DOCUMENT_KINDS, REWARD_CATEGORIES } from '@/lib/cards/types';
import { emptyDraft, fromDraft, toDraft, type DraftFee, type DraftRate, type DraftTier, type TermsDraft } from '@/lib/cards/terms-draft';
import { REWARD_CATEGORY_LABELS } from '@/lib/cards/terms';
import { documentKindLabel } from '@/lib/cards/documents';
import Sheet from '@/components/motion/Sheet';
import { MUTED } from './panel';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

export type ReviewTarget = { mode: 'confirm'; doc: CardDocumentView } | { mode: 'edit' };

interface Props { target: ReviewTarget | null; card: CardView; today: string; onClose: () => void; onSaved: (card: CardView) => void }

const RATE_KINDS: { value: RateKind; label: string }[] = [
  { value: 'purchase', label: 'Purchases' }, { value: 'balance_transfer', label: 'Balance transfers' }, { value: 'cash_advance', label: 'Cash advances' }, { value: 'penalty', label: 'Penalty' },
];
const FEE_KINDS: { value: FeeKind; label: string; fields: (keyof Pick<DraftFee, 'pct' | 'min' | 'max' | 'flat' | 'introPct' | 'introUntil'>)[] }[] = [
  { value: 'annual', label: 'Annual fee', fields: ['flat'] },
  { value: 'balance_transfer', label: 'Balance transfer', fields: ['pct', 'min', 'introPct', 'introUntil'] },
  { value: 'cash_advance', label: 'Cash advance', fields: ['pct', 'min'] },
  { value: 'foreign_transaction', label: 'Foreign transaction', fields: ['pct'] },
  { value: 'late_payment', label: 'Late payment', fields: ['max'] },
  { value: 'returned_payment', label: 'Returned payment', fields: ['max'] },
  { value: 'custom_pay_plan', label: 'Pay-over-time plan', fields: ['pct', 'flat'] },
];
const FEE_FIELD_LABELS: Record<string, string> = { pct: '%', min: 'Min $', max: 'Up to $', flat: '$', introPct: 'Intro %', introUntil: 'Intro until' };
const BENEFIT_KINDS: { value: BenefitKind; label: string }[] = [
  { value: 'extended_warranty', label: 'Extended warranty' }, { value: 'purchase_protection', label: 'Purchase protection' }, { value: 'travel_assistance', label: 'Travel assistance' },
  { value: 'roadside', label: 'Roadside dispatch' }, { value: 'rental_car', label: 'Rental car coverage' }, { value: 'other', label: 'Other' },
];
const NETWORKS: CardNetwork[] = ['visa', 'mastercard', 'amex', 'discover'];
const SCORE_SOURCES: CreditScoreSource[] = ['experian', 'equifax', 'transunion', 'other'];

const INPUT: React.CSSProperties = { background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' };
const inputCls = 'px-2.5 py-1.5 rounded-lg text-sm min-w-0 w-full';

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-xs min-w-0 ${className ?? ''}`} style={MUTED}>
      {label}
      {children}
    </label>
  );
}

function Group({ title, confidence, onAdd, addLabel, children }: { title: string; confidence?: Confidence; onAdd?: () => void; addLabel?: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2.5 pt-3" style={{ borderTop: '1px solid var(--color-border)' }}>
      <div className="flex items-center justify-between gap-2">
        <legend className="font-semibold text-sm flex items-center gap-2">
          {title}
          {confidence === 'low' && (
            <span className="text-fine font-semibold px-2 py-0.5 rounded-full" style={{ color: 'var(--color-amber)', border: '1px solid var(--color-amber)' }}>check this</span>
          )}
        </legend>
        {onAdd && <button type="button" onClick={onAdd} className="text-xs font-semibold" style={{ color: 'var(--color-primary)' }}>+ {addLabel}</button>}
      </div>
      {children}
    </fieldset>
  );
}

function Remove({ onClick, label }: { onClick: () => void; label: string }) {
  return <button type="button" onClick={onClick} aria-label={label} className="text-xs px-2 py-1 rounded-lg self-end hover:bg-(--color-elevated)" style={MUTED}>✕</button>;
}

function Form({ target, card, today, onClose, onSaved }: { target: ReviewTarget; card: CardView; today: string; onClose: () => void; onSaved: (card: CardView) => void }) {
  const extracted = target.mode === 'confirm' ? target.doc.extracted : null;
  const [draft, setDraft] = useState<TermsDraft>(() =>
    extracted ? toDraft(extracted.terms) : card.terms ? toDraft(card.terms) : emptyDraft());
  const [edited, setEdited] = useState<Set<string>>(() => new Set());
  const [kind, setKind] = useState<DocumentKind>(extracted?.kind ?? (target.mode === 'confirm' ? target.doc.kind : 'other'));
  const [score, setScore] = useState(() => extracted?.creditScore ? { ...extracted.creditScore, score: String(extracted.creditScore.score), keep: true } : null);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState('');
  const confidence = extracted?.confidence ?? {};

  const touch = (field: keyof TermsDraft) => setEdited((prev) => (prev.has(field) ? prev : new Set(prev).add(field)));
  function patch<K extends keyof TermsDraft>(field: K, value: TermsDraft[K]) { touch(field); setDraft((d) => ({ ...d, [field]: value })); }
  const setRate = (i: number, r: Partial<DraftRate>) => patch('rates', draft.rates.map((x, j) => (j === i ? { ...x, ...r } : x)));
  const setFee = (i: number, f: Partial<DraftFee>) => patch('fees', draft.fees.map((x, j) => (j === i ? { ...x, ...f } : x)));
  const setTier = (i: number, t: Partial<DraftTier>) => draft.rewards && patch('rewards', { ...draft.rewards, tiers: draft.rewards.tiers.map((x, j) => (j === i ? { ...x, ...t } : x)) });
  const lowScore: Confidence | undefined = confidence['creditScore' as ConfidenceKey];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { terms, errors: errs } = fromDraft(draft);
    if (score?.keep) {
      const n = Number(score.score);
      if (!Number.isInteger(n) || n < 300 || n > 850) errs.push('Credit score must be a whole number between 300 and 850');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(score.asOf)) errs.push('Credit score date must be a date');
    }
    setErrors(errs);
    if (errs.length || !terms) return;
    setSaving(true); setFailed('');
    try {
      const res = target.mode === 'confirm'
        ? await fetch(`${API}/cards/${card.accountId}/documents/${target.doc.id}/confirm`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            terms, kind, editedFields: [...edited],
            creditScore: score ? (score.keep ? { score: Number(score.score), source: score.source, asOf: score.asOf } : null) : null,
          }),
        })
        : await fetch(`${API}/cards/${card.accountId}/terms`, {
          method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(terms),
        });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(typeof body?.message === 'string' ? body.message : '');
      }
      onSaved(await res.json());
      onClose();
    } catch (err) {
      setFailed(err instanceof Error && err.message ? err.message : 'Could not save. Check the values and try again.');
    } finally {
      setSaving(false);
    }
  }

  const digest = extracted?.digest ?? [];

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" data-testid="review-terms">
      {target.mode === 'confirm' && (
        <p className="text-xs" style={MUTED}>
          This is what Cofre read in <span className="font-semibold">{target.doc.fileName}</span>. Fix anything that is off, then save it to this card. Nothing changes until you do.
        </p>
      )}

      {target.mode === 'confirm' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Document">
            <select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)} className={inputCls} style={INPUT}>
              {DOCUMENT_KINDS.map((k) => <option key={k} value={k}>{documentKindLabel(k)}</option>)}
            </select>
          </Field>
          <Field label="Terms as of">
            <input type="date" value={draft.termsAsOf} max={today} onChange={(e) => patch('termsAsOf', e.target.value)} className={inputCls} style={INPUT} />
          </Field>
        </div>
      )}

      <Group title="Card" confidence={confidence.productName ?? confidence.creditLine}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Product name"><input value={draft.productName} onChange={(e) => patch('productName', e.target.value)} className={inputCls} style={INPUT} /></Field>
          <Field label="Network">
            <select value={draft.network} onChange={(e) => patch('network', e.target.value as CardNetwork | '')} className={inputCls} style={INPUT}>
              <option value="">—</option>
              {NETWORKS.map((n) => <option key={n} value={n}>{n === 'amex' ? 'American Express' : n.charAt(0).toUpperCase() + n.slice(1)}</option>)}
            </select>
          </Field>
          <Field label="Credit line ($)"><input inputMode="decimal" value={draft.creditLine} onChange={(e) => patch('creditLine', e.target.value)} className={inputCls} style={INPUT} /></Field>
          <Field label="Cash credit line ($)"><input inputMode="decimal" value={draft.cashCreditLine} onChange={(e) => patch('cashCreditLine', e.target.value)} className={inputCls} style={INPUT} /></Field>
          <Field label="Grace period (days)"><input inputMode="numeric" value={draft.gracePeriodDays} onChange={(e) => patch('gracePeriodDays', e.target.value)} className={inputCls} style={INPUT} /></Field>
          {target.mode === 'edit' && (
            <Field label="Terms as of"><input type="date" value={draft.termsAsOf} max={today} onChange={(e) => patch('termsAsOf', e.target.value)} className={inputCls} style={INPUT} /></Field>
          )}
        </div>
      </Group>

      <Group title="Rates" confidence={confidence.rates} addLabel="Add rate"
        onAdd={() => patch('rates', [...draft.rates, { kind: 'purchase', apr: '', variable: true, label: null, intro: null }])}>
        {draft.rates.length === 0 && <p className="text-xs" style={MUTED}>No rates yet.</p>}
        {draft.rates.map((r, i) => (
          <div key={i} className="flex flex-col gap-2 rounded-xl p-2.5" style={{ background: 'var(--color-elevated)' }}>
            <div className="grid grid-cols-[1fr_5rem_auto_auto] gap-2 items-end">
              <Field label="Applies to">
                <select value={r.kind} onChange={(e) => setRate(i, { kind: e.target.value as RateKind })} className={inputCls} style={INPUT}>
                  {RATE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
              </Field>
              <Field label="APR %"><input inputMode="decimal" value={r.apr} onChange={(e) => setRate(i, { apr: e.target.value })} className={inputCls} style={INPUT} /></Field>
              <label className="flex items-center gap-1.5 text-xs pb-2" style={MUTED}>
                <input type="checkbox" checked={r.variable} onChange={(e) => setRate(i, { variable: e.target.checked })} /> variable
              </label>
              <Remove onClick={() => patch('rates', draft.rates.filter((_, j) => j !== i))} label={`Remove rate ${i + 1}`} />
            </div>
            {r.intro ? (
              <div className="grid grid-cols-[5rem_1fr_auto] gap-2 items-end">
                <Field label="Intro APR %"><input inputMode="decimal" value={r.intro.apr} onChange={(e) => setRate(i, { intro: { ...r.intro!, apr: e.target.value } })} className={inputCls} style={INPUT} /></Field>
                <Field label="Intro ends on"><input type="date" value={r.intro.endsOn} onChange={(e) => setRate(i, { intro: { ...r.intro!, endsOn: e.target.value } })} className={inputCls} style={INPUT} /></Field>
                <Remove onClick={() => setRate(i, { intro: null })} label={`Remove intro rate ${i + 1}`} />
              </div>
            ) : (
              <button type="button" onClick={() => setRate(i, { intro: { apr: '0', endsOn: '', endsText: null, offerId: null, postingBy: '' } })}
                className="text-xs font-semibold self-start" style={{ color: 'var(--color-primary)' }}>+ Intro rate</button>
            )}
            {r.kind === 'balance_transfer' && r.intro && (
              <Field label="Transfers must post by"><input type="date" value={r.intro.postingBy} onChange={(e) => setRate(i, { intro: { ...r.intro!, postingBy: e.target.value } })} className={inputCls} style={INPUT} /></Field>
            )}
          </div>
        ))}
      </Group>

      <Group title="Fees" confidence={confidence.fees} addLabel="Add fee"
        onAdd={() => patch('fees', [...draft.fees, { kind: 'annual', pct: '', min: '', max: '', flat: '', introPct: '', introUntil: '', note: null }])}>
        {draft.fees.length === 0 && <p className="text-xs" style={MUTED}>No fees yet.</p>}
        {draft.fees.map((f, i) => {
          const spec = FEE_KINDS.find((k) => k.value === f.kind) ?? FEE_KINDS[0];
          return (
            <div key={i} className="flex flex-col gap-2 rounded-xl p-2.5" style={{ background: 'var(--color-elevated)' }}>
              <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                <Field label="Fee">
                  <select value={f.kind} onChange={(e) => setFee(i, { kind: e.target.value as FeeKind })} className={inputCls} style={INPUT}>
                    {FEE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </select>
                </Field>
                <Remove onClick={() => patch('fees', draft.fees.filter((_, j) => j !== i))} label={`Remove fee ${i + 1}`} />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {spec.fields.map((field) => (
                  <Field key={field} label={FEE_FIELD_LABELS[field]}>
                    <input type={field === 'introUntil' ? 'date' : 'text'} inputMode={field === 'introUntil' ? undefined : 'decimal'} value={f[field]}
                      onChange={(e) => setFee(i, { [field]: e.target.value })} className={inputCls} style={INPUT} />
                  </Field>
                ))}
              </div>
            </div>
          );
        })}
      </Group>

      <Group title="Rewards" confidence={confidence.rewards}
        addLabel={draft.rewards ? 'Add tier' : 'Add rewards'}
        onAdd={() => patch('rewards', draft.rewards
          ? { ...draft.rewards, tiers: [...draft.rewards.tiers, { rate: '', categories: [], choice: false, cap: null }] }
          : { unit: 'cashback', pointValueCents: '1', base: '1', tiers: [], exclusions: [], bonusProgram: null })}>
        {!draft.rewards && <p className="text-xs" style={MUTED}>This card earns no rewards.</p>}
        {draft.rewards && (
          <>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Earns">
                <select value={draft.rewards.unit} onChange={(e) => patch('rewards', { ...draft.rewards!, unit: e.target.value as RewardUnit })} className={inputCls} style={INPUT}>
                  <option value="cashback">Cash back</option><option value="points">Points</option><option value="miles">Miles</option>
                </select>
              </Field>
              <Field label={draft.rewards.unit === 'cashback' ? 'Base %' : 'Base x'}>
                <input inputMode="decimal" value={draft.rewards.base} onChange={(e) => patch('rewards', { ...draft.rewards!, base: e.target.value })} className={inputCls} style={INPUT} />
              </Field>
              {draft.rewards.unit !== 'cashback' && (
                <Field label="¢ per point">
                  <input inputMode="decimal" value={draft.rewards.pointValueCents} onChange={(e) => patch('rewards', { ...draft.rewards!, pointValueCents: e.target.value })} className={inputCls} style={INPUT} />
                </Field>
              )}
            </div>
            {draft.rewards.tiers.map((t, i) => (
              <div key={i} className="flex flex-col gap-2 rounded-xl p-2.5" style={{ background: 'var(--color-elevated)' }}>
                <div className="grid grid-cols-[5rem_1fr_auto] gap-2 items-end">
                  <Field label={draft.rewards!.unit === 'cashback' ? 'Rate %' : 'Rate x'}>
                    <input inputMode="decimal" value={t.rate} onChange={(e) => setTier(i, { rate: e.target.value })} className={inputCls} style={INPUT} />
                  </Field>
                  <label className="flex items-center gap-1.5 text-xs pb-2" style={MUTED}>
                    <input type="checkbox" checked={t.choice} onChange={(e) => setTier(i, { choice: e.target.checked })} /> owner picks one category
                  </label>
                  <Remove onClick={() => patch('rewards', { ...draft.rewards!, tiers: draft.rewards!.tiers.filter((_, j) => j !== i) })} label={`Remove tier ${i + 1}`} />
                </div>
                <div className="flex flex-wrap gap-1" role="group" aria-label={`Tier ${i + 1} categories`}>
                  {REWARD_CATEGORIES.filter((c) => c !== 'other').map((c: RewardCategory) => {
                    const on = t.categories.includes(c);
                    return (
                      <button key={c} type="button" aria-pressed={on}
                        onClick={() => setTier(i, { categories: on ? t.categories.filter((x) => x !== c) : [...t.categories, c] })}
                        className="text-fine px-2 py-0.5 rounded-full"
                        style={{ border: `1px solid ${on ? 'var(--color-primary)' : 'var(--color-border)'}`, color: on ? 'var(--color-primary)' : 'var(--color-text-secondary)', background: on ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'transparent' }}>
                        {REWARD_CATEGORY_LABELS[c]}
                      </button>
                    );
                  })}
                </div>
                {t.cap ? (
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-end">
                    <Field label="Cap $"><input inputMode="decimal" value={t.cap.amount} onChange={(e) => setTier(i, { cap: { ...t.cap!, amount: e.target.value } })} className={inputCls} style={INPUT} /></Field>
                    <Field label="Per">
                      <select value={t.cap.period} onChange={(e) => setTier(i, { cap: { ...t.cap!, period: e.target.value as CapPeriod } })} className={inputCls} style={INPUT}>
                        <option value="month">Month</option><option value="quarter">Quarter</option><option value="year">Year</option>
                      </select>
                    </Field>
                    <Remove onClick={() => setTier(i, { cap: null })} label={`Remove cap ${i + 1}`} />
                  </div>
                ) : (
                  <button type="button" onClick={() => setTier(i, { cap: { amount: '', period: 'quarter', sharedWith: [] } })} className="text-xs font-semibold self-start" style={{ color: 'var(--color-primary)' }}>+ Spending cap</button>
                )}
              </div>
            ))}
          </>
        )}
      </Group>

      <Group title="Benefits" confidence={confidence.benefits} addLabel="Add benefit"
        onAdd={() => patch('benefits', [...draft.benefits, { kind: 'other', summary: '' }])}>
        {draft.benefits.length === 0 && <p className="text-xs" style={MUTED}>No benefits listed.</p>}
        {draft.benefits.map((b, i) => (
          <div key={i} className="grid grid-cols-[9rem_1fr_auto] gap-2 items-start">
            <select value={b.kind} onChange={(e) => patch('benefits', draft.benefits.map((x, j) => (j === i ? { ...x, kind: e.target.value as BenefitKind } : x)))} className={inputCls} style={INPUT}>
              {BENEFIT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
            <textarea rows={2} value={b.summary} onChange={(e) => patch('benefits', draft.benefits.map((x, j) => (j === i ? { ...x, summary: e.target.value } : x)))} className={inputCls} style={INPUT} />
            <Remove onClick={() => patch('benefits', draft.benefits.filter((_, j) => j !== i))} label={`Remove benefit ${i + 1}`} />
          </div>
        ))}
      </Group>

      {score && (
        <Group title="Credit score" confidence={lowScore}>
          <label className="flex items-center gap-2 text-xs" style={MUTED}>
            <input type="checkbox" checked={score.keep} onChange={(e) => setScore({ ...score, keep: e.target.checked })} /> Save this score to my card profile
          </label>
          {score.keep && (
            <div className="grid grid-cols-3 gap-2">
              <Field label="Score"><input inputMode="numeric" value={score.score} onChange={(e) => setScore({ ...score, score: e.target.value })} className={inputCls} style={INPUT} /></Field>
              <Field label="Bureau">
                <select value={score.source} onChange={(e) => setScore({ ...score, source: e.target.value as CreditScoreSource })} className={inputCls} style={INPUT}>
                  {SCORE_SOURCES.map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
                </select>
              </Field>
              <Field label="As of"><input type="date" value={score.asOf} max={today} onChange={(e) => setScore({ ...score, asOf: e.target.value })} className={inputCls} style={INPUT} /></Field>
            </div>
          )}
        </Group>
      )}

      {digest.length > 0 && (
        <details className="text-xs pt-3" style={{ borderTop: '1px solid var(--color-border)' }}>
          <summary className="font-semibold text-sm cursor-pointer">What else the document says</summary>
          <div className="flex flex-col gap-2 pt-2">
            {digest.map((s) => (
              <div key={s.section}>
                <p className="font-semibold" style={{ color: 'var(--color-text-secondary)' }}>{s.section}</p>
                <ul className="list-disc pl-4" style={MUTED}>{s.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
              </div>
            ))}
          </div>
        </details>
      )}

      {(errors.length > 0 || failed) && (
        <div className="text-xs flex flex-col gap-0.5" role="alert" style={{ color: 'var(--color-rose)' }}>
          {failed && <p>{failed}</p>}
          {errors.map((e) => <p key={e}>{e}</p>)}
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-1 sticky bottom-0 py-3" style={{ background: 'var(--popover-bg)' }}>
        <button type="submit" disabled={saving} className="btn-gold px-4 py-2.5 rounded-xl text-sm font-semibold" data-testid="review-save">
          {saving ? 'Saving…' : target.mode === 'confirm' ? 'Save to this card' : 'Save terms'}
        </button>
        <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-semibold" style={{ border: '1px solid var(--color-border)' }}>
          {target.mode === 'confirm' ? 'Keep the file only' : 'Cancel'}
        </button>
      </div>
    </form>
  );
}

export default function ReviewTermsSheet({ target, card, today, onClose, onSaved }: Props) {
  /* Keep the last target while the sheet animates closed. */
  const [shown, setShown] = useState<ReviewTarget | null>(target);
  const current = target ?? shown;
  useEffect(() => { if (target) setShown(target); }, [target]);
  const key = current ? (current.mode === 'confirm' ? `confirm-${current.doc.id}` : `edit-${card.terms?.updatedAt ?? 'new'}`) : 'none';
  return (
    <Sheet open={!!target} onOpenChange={(o) => { if (!o) onClose(); }}
      title={current?.mode === 'confirm' ? 'Check what Cofre read' : 'Edit card terms'}
      description="Rates, fees, rewards and benefits of this card." className="md:max-w-xl">
      {current && <Form key={key} target={current} card={card} today={today} onClose={onClose} onSaved={onSaved} />}
    </Sheet>
  );
}
