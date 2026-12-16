'use client';

import PageHeader from '@/components/PageHeader';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PlaidLauncher from '@/components/PlaidLauncher';
import { useUser } from '@/components/UserProvider';
import TotalUtilization from './components/TotalUtilization';
import StatTiles from './components/StatTiles';
import CardDeck from './components/CardDeck';
import SelectedCardPanel from './components/SelectedCardPanel';
import StrategyPanel from './components/StrategyPanel';
import ComingSoonPanel from './components/ComingSoonPanel';
import CardDetailDrawer from './components/CardDetailDrawer';
import CardProfileForm from './components/CardProfileForm';
import ClosedCardsFold from './components/ClosedCardsFold';
import CloseAccountSheet from '@/components/accounts/CloseAccountSheet';
import type { CardView, DebitView } from '@/lib/cards/types';
import { itemsNeedingFirstSync } from '@/lib/cards/first-sync';
import { buildDeck, deckSubtitle, nextSelectionAfterClose, selectionIndex, splitClosed, wrapIndex, type DeckEntry, resolveDeckPick } from '@/lib/cards/deck';
import { closurePrompt } from '@/lib/accounts/closure';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function CardsPage() {
  const { user } = useUser();
  const [cards, setCards] = useState<CardView[]>([]);
  const [debit, setDebit] = useState<DebitView[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<CardView | null>(null);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [consentItemId, setConsentItemId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);

  const firstSynced = useRef<Set<string>>(new Set());

  const fetchCards = useCallback(
    () => fetch(`${API}/cards`, { credentials: 'include' })
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((d): CardView[] => (Array.isArray(d) ? d : [])),
    [],
  );

  const load = useCallback(() => {
    fetchCards()
      .then(async (list) => {
        setCards(list);
        // Items linked before card details existed never synced; do it once per visit, best effort.
        const todo = itemsNeedingFirstSync(list).filter((id) => !firstSynced.current.has(id));
        if (todo.length === 0) return;
        todo.forEach((id) => firstSynced.current.add(id));
        await Promise.all(todo.map((id) =>
          fetch(`${API}/plaid/liabilities/${id}/complete`, { method: 'POST', credentials: 'include' }).catch(() => null)));
        const fresh = await fetchCards().catch(() => null);
        if (fresh) setCards(fresh);
      })
      .catch(() => setError('Could not load your cards.'))
      .finally(() => setLoading(false));
  }, [fetchCards]);
  useEffect(() => { load(); }, [load]);

  // Debit cards are a secondary view: a failure here just leaves them out of the deck.
  const loadDebit = useCallback(() => {
    fetch(`${API}/cards/debit`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setDebit(Array.isArray(d) ? d : []))
      .catch(() => undefined);
  }, []);
  useEffect(() => { loadDebit(); }, [loadDebit]);

  const clearHandoff = () => {
    setLinkToken(null); setConsentItemId(null);
    sessionStorage.removeItem('plaidLinkToken');
    sessionStorage.removeItem('plaidLinkMode');
    sessionStorage.removeItem('plaidReconnectItemId');
  };

  async function enable(card: CardView) {
    if (!card.plaidItemId) return;
    setError('');
    const res = await fetch(`${API}/plaid/liabilities-token/${card.plaidItemId}`, { method: 'POST', credentials: 'include' }).catch(() => null);
    if (!res?.ok) { setError('Could not open your bank. Try again in a moment.'); return; }
    const { link_token } = await res.json();
    // Survives the OAuth round trip; see settings/plaid-oauth-redirect.
    sessionStorage.setItem('plaidLinkToken', link_token);
    sessionStorage.setItem('plaidLinkMode', 'liabilities');
    sessionStorage.setItem('plaidReconnectItemId', card.plaidItemId);
    setConsentItemId(card.plaidItemId);
    setLinkToken(link_token);
  }

  const onSuccess = useCallback(async () => {
    if (consentItemId) {
      await fetch(`${API}/plaid/liabilities/${consentItemId}/complete`, { method: 'POST', credentials: 'include' }).catch(() => null);
    }
    clearHandoff();
    load();
  }, [consentItemId, load]);


  const today = localToday();
  const replaceCard = useCallback((updated: CardView) => setCards((prev) => prev.map((c) => (c.accountId === updated.accountId ? updated : c))), []);
  /* Closed cards never ride the carousel: the deck, the subtitle, utilization and the strategy
     tips read only the open ones; the fold under the deck is the way to a closed card. */
  const { open, closed } = useMemo(() => splitClosed(cards, debit), [cards, debit]);
  const deck = useMemo(() => buildDeck(open.cards, open.debit), [open]);
  const closedSelected = closed.find((e) => e.id === selectedId) ?? null;
  /* While a closed card is viewed the carousel stays on the last open card (it reports every
     index it settles on, so snapping it to 0 would steal the selection back). */
  const lastOpenId = useRef<string | null>(null);
  const index = selectionIndex(deck, closedSelected ? lastOpenId.current : selectedId);
  const selected: DeckEntry | null = closedSelected ?? deck[index] ?? null;
  if (!closedSelected && selected) lastOpenId.current = selected.id;
  const flagged = useMemo(() => open.cards.filter((c) => closurePrompt(c, today)), [open.cards, today]);

  /* Mark as closed: the sheet collects the date; `source` is 'bank' when the prompt started it. */
  const [closing, setClosing] = useState<{ entry: DeckEntry; source: 'manual' | 'bank'; defaultDate: string } | null>(null);
  const [closingBusy, setClosingBusy] = useState(false);
  const [closingError, setClosingError] = useState<string | null>(null);
  const reloadAll = useCallback(() => { load(); loadDebit(); }, [load, loadDebit]);

  async function patchClosure(id: string, body: { closedOn: string | null; source?: 'manual' | 'bank' }): Promise<string | null> {
    const res = await fetch(`${API}/bank-accounts/${id}/closure`, {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) return null;
    const msg = await res?.json().then((j: { message?: string | string[] }) => (Array.isArray(j.message) ? j.message[0] : j.message)).catch(() => undefined);
    return msg || 'Could not save. Try again in a moment.';
  }

  async function confirmClose(closedOn: string) {
    if (!closing) return;
    setClosingBusy(true); setClosingError(null);
    const err = await patchClosure(closing.entry.id, { closedOn, source: closing.source });
    setClosingBusy(false);
    if (err) { setClosingError(err); return; }
    const next = nextSelectionAfterClose(deck, closing.entry.id);
    setClosing(null);
    setSelectedId(next);
    reloadAll();
  }

  async function reopen(entry: DeckEntry) {
    setError('');
    const err = await patchClosure(entry.id, { closedOn: null });
    if (err) { setError(err); return; }
    setSelectedId(entry.id);
    reloadAll();
  }

  async function stillOpen(card: CardView) {
    setError('');
    const res = await fetch(`${API}/bank-accounts/${card.accountId}/still-open`, { method: 'POST', credentials: 'include' }).catch(() => null);
    if (!res?.ok) { setError('Could not save. Try again in a moment.'); return; }
    reloadAll();
  }

  const openCloseSheet = (entry: DeckEntry) => setClosing({ entry, source: 'manual', defaultDate: today });
  const confirmClosed = (card: CardView) => {
    const entry = deck.find((e) => e.id === card.accountId);
    if (!entry) return;
    setClosing({ entry, source: 'bank', defaultDate: card.missingFromBankSince ?? today });
  };
  const closingBalance = closing ? (closing.entry.kind === 'credit' ? closing.entry.card.balance : 0) : 0;

  /* Picking a card: remember which way the user went so the detail slides the same way.
     Across the loop seam (last → first) the shortest way wins. */
  const choose = useCallback((next: number, source: 'carousel' | 'user') => {
    const id = resolveDeckPick(deck, next, { index, closedViewed: !!closedSelected, source });
    if (!id) return; // the carousel echoing its resting index while a closed card is viewed
    const n = deck.length;
    const i = wrapIndex(next, n);
    if (i !== index) {
      const forward = ((i - index) + n) % n;
      setDirection(forward <= n / 2 ? 1 : -1);
    } else if (closedSelected) {
      setDirection(-1); // back from the fold to the card in front
    }
    setSelectedId(id);
  }, [deck, index, closedSelected]);
  const select = useCallback((next: number) => choose(next, 'carousel'), [choose]);
  const pick = useCallback((next: number) => choose(next, 'user'), [choose]);

  return (
    <div className="contents">
      <main className="flex-1 overflow-y-auto pt-14 md:pt-0">
        <div className="p-4 sm:p-6 flex flex-col gap-5">
          <PageHeader title="Cards" subtitle={loading ? 'Loading your cards…' : `${deckSubtitle(deck)} · one place`} />

          {error && <p className="text-sm" style={{ color: 'var(--color-rose)' }} role="alert">{error}</p>}

          {!loading && deck.length === 0 && closed.length === 0 && !error && (
            <div className="rounded-2xl p-6 text-sm" style={{ background: 'var(--color-surface)', border: 'var(--glass-border)' }}>
              No cards yet. Connect your bank or add a credit card or checking account in{' '}
              <a href="/settings" className="font-semibold underline" style={{ color: 'var(--color-primary)' }}>Settings</a>.
            </div>
          )}

          {!loading && flagged.length > 0 && (
            <button type="button" data-testid="maybe-closed-banner" onClick={() => setSelectedId(flagged[0].accountId)}
              className="w-full text-left rounded-xl px-4 py-2.5 text-sm flex items-center justify-between gap-3"
              style={{ background: 'color-mix(in srgb, var(--color-card-amber) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--color-card-amber) 40%, transparent)' }}>
              <span>{flagged.length === 1 ? '1 card may be closed' : `${flagged.length} cards may be closed`} — your bank stopped listing {flagged.length === 1 ? 'it' : 'them'}.</span>
              <span className="font-semibold shrink-0" style={{ color: 'var(--color-primary)' }}>Review →</span>
            </button>
          )}

          {!loading && (deck.length > 0 || closed.length > 0) && (
            <div className="flex flex-col gap-5">
              {/* One column at every width: the deck across the top, the picked card's detail under it, then the summary. */}
              {deck.length > 0 && (
                <div className="min-w-0">
                  <CardDeck deck={deck} index={index} onSelect={select} onPick={pick} />
                </div>
              )}
              <ClosedCardsFold entries={closed} selectedId={closedSelected?.id ?? null} onView={(id) => { setDirection(1); setSelectedId(id); }} />
              {selected && (
                <SelectedCardPanel entry={selected} direction={direction} today={today} plan={user?.plan} onEdit={setEditing} onEnable={enable} onCardChanged={replaceCard}
                  onClose={openCloseSheet} onReopen={reopen} onStillOpen={stillOpen} onConfirmClosed={confirmClosed} />
              )}
              {open.cards.length > 0 && (
                <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
                  <TotalUtilization cards={open.cards} />
                  <StatTiles cards={open.cards} today={today} />
                </div>
              )}
            </div>
          )}

          {!loading && open.cards.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <StrategyPanel cards={open.cards} today={today} />
              <ComingSoonPanel title="Rewards & opportunities"
                body="Rewards earned per card and where you could earn more. Plaid doesn’t report rewards — this arrives with Cofre’s card catalog." />
            </div>
          )}

          <CardProfileForm />
        </div>

        {linkToken && <PlaidLauncher token={linkToken} onSuccess={onSuccess} onExit={clearHandoff} />}
        <CardDetailDrawer card={editing} onClose={() => setEditing(null)}
          onSaved={replaceCard} />
        <CloseAccountSheet open={closing !== null} accountName={closing?.entry.name ?? ''} balance={closingBalance}
          defaultDate={closing?.defaultDate ?? today} today={today} busy={closingBusy} error={closingError}
          onCancel={() => { setClosing(null); setClosingError(null); }} onConfirm={confirmClose} />
      </main>
    </div>
  );
}
