# Cards page: compact card view, card chart, closed cards — design

Status: shipped 2026-12-16 (plan docs/superpowers/plans/2026-12-16-cards-compact-view-closed-cards.md). Builds on `2026-10-15-credit-card-expert-design.md` (the page) and `2026-12-15-card-documents-design.md` (terms block).

## Intent

The owner looked at the Cards page with five Bank of America and Chase cards and said three things: the selected-card panel is tall and mostly dashes, a selected card should show a chart, and people close cards — Cofre needs a way to record that, ideally noticing it on its own when the bank stops reporting the card, without losing the card's history.

Why it matters: the Cards page is where the credit card expert lives. A panel that spends two rows on "—" hides the numbers that are there; a card with no chart gives no sense of how it is used; and a closed card that keeps sitting in the deck and in the utilization total makes every figure on the page a little wrong.

## Goals

1. The selected card's panel fits in roughly half its current height on a laptop and shows only what is known, with one line for what is missing.
2. Every selected card (credit or debit) shows a 12-month chart: spending bars per month with the balance line over them.
3. A card can be marked closed by hand, with a date, and reopened.
4. When a bank-linked account stops appearing in the bank's account list across syncs, Cofre asks the owner whether it was closed, instead of silently keeping a stale balance.
5. A closed card keeps every transaction, snapshot, document and term. It leaves the deck, the utilization total, the tiles, the tips, net worth and the Ask Cofre snapshot, but stays reachable under a "Closed cards" fold and in Transactions / Reports history.

## Non-goals

- No change to the deck carousel itself, the strategy tips' logic, the card goals form or the terms block.
- No automatic closing without confirmation.
- No live rewards or a card catalog (still "coming soon" for rewards).
- No closure of checking / savings / investment accounts from the Cards page. The data model allows it (it is an account field), Settings exposes it for every account, but this spec designs the Cards experience for cards only.
- No backfill of balance history before 2026-12-02; the line starts where the history starts.

## Anti-goals

- Closing a card must never delete or hide its transactions from budgets, Reports or Transactions. History is the point.
- Never close a card on one missed sync. Banks and Plaid drop accounts from a list temporarily.
- Never fake a chart. A month with no transactions is a zero bar; a day with no snapshot is a gap, not an interpolated value.

## Constraints

- Entities and migrations are explicit (`config/entities.ts`, `migrations/index.ts`); `synchronize` is off; `npm run migration:generate` then `migration:check`.
- Every number on the web comes from a tested pure module; recharts tooltips use `ChartTooltipContent`; chart series colours are the CVD-safe set via `useThemeColors()`; `--color-primary` never a series.
- Text floor `text-fine`; one `.btn-gold` per view; StatTile for figure tiles; `Sheet` for any drawer; `PageHeader` unchanged.
- Check at 375 / 768 / 1440.
- Never log amounts, names or tokens. Closure detection logs item id and account id only.
- Plaid: `refreshBalances` in `plaid.service.ts` is the only place that sees the bank's current account list. Detection hooks there; nothing else calls Plaid.

## Approaches

### Chart data

- **A. One per-card activity endpoint (chosen).** `GET /cards/:accountId/activity` buckets the account's transactions by month on the server and returns the daily balance snapshots alongside, in one response. Works for credit and debit cards; the balance line needs data only the server has.
- B. Compute spending on the client from the year's transactions the tips already load. No endpoint, but no balance line, and the year's list is only loaded when some card has terms.

### Closure detection

- **A. Absence across syncs, then ask (chosen).** First sync where the bank's list lacks the account stamps `missingFromBankSince`; once the account has been missing for at least 7 days and the item is healthy, the owner is asked "Did you close this card?" and answers Closed or Still open. Manual close is always available.
- B. Close on first absence. Simpler, but a bank hiccup pulls a live card out of the totals without asking.
- C. Manual close only. Safe, but the owner must notice the stale card themselves — the thing they asked Cofre to notice.

## Design

### 1. Data model

`bank_accounts` gains four nullable columns (migration `BankAccountClosure`):

| Column | Type | Meaning |
|---|---|---|
| `closedOn` | date | The day the owner says the account closed. Null = open. |
| `closedSource` | text | `'manual'` or `'bank'` (confirmed after detection). Null when open. |
| `missingFromBankSince` | date | First sync day the bank's list lacked this Plaid account. Null when listed or manual. |
| `missingDismissedAt` | timestamp | Set by "Still open"; while set the account is not stamped again. Cleared when the bank lists it again. |

Pure helpers in `bank-accounts/closure.ts` (API) and `lib/accounts/closure.ts` (web mirror, both tested):

- `isClosed(account)` → `closedOn !== null`.
- `closurePrompt(account, today)` → `true` when `provider === 'plaid'`, open, `missingFromBankSince` is at least `MISSING_DAYS` (7) before `today`.
- `validateClosedOn(dateIso, today)` → the date must be a valid ISO day, not after today.

### 2. API

**Close / reopen.** `PATCH /bank-accounts/:id/closure` with `{ closedOn: string | null, source?: 'manual' | 'bank' }`:
- A date closes the account (`closedSource` defaults to `'manual'`; `'bank'` only when `missingFromBankSince` is set), clears `missingFromBankSince`.
- `null` reopens: `closedOn`, `closedSource` and `missingFromBankSince` all null.
- 404 when the account is not the caller's; 400 on an invalid or future date.
- Returns the account view.

**Dismiss a detection.** `POST /bank-accounts/:id/still-open` clears `missingFromBankSince` and sets `missingDismissedAt = now` — a fourth column, timestamp, nullable. While it is set the account is never stamped again, so an account the owner deliberately left unticked in Plaid's account selection is asked about once and then left alone. Both fields clear when the bank lists the account again, so a later real disappearance asks again. No 30-day nag.

**Detection in `refreshBalances`.** After the loop over Plaid's accounts, for every `known` account with a `plaidAccountId` that Plaid did not list in this response and that is open: set `missingFromBankSince = today` when it is null and `missingDismissedAt` is null; when an account that had `missingFromBankSince` or `missingDismissedAt` set is listed again, clear both (a later disappearance asks again). Only runs when Plaid returned a successful response with at least one account — an empty list or an item error never stamps anything.

**Closed means "does not count", never "stops syncing".** A closed Plaid account the bank still lists keeps getting its balance, its liabilities report (`applyPlaidReport`) and its daily snapshot, so the owner watches a closed card's balance go to zero and the chart's line continues past the close date; only the totals ignore it. A closed manual account keeps the balance the owner last entered. `resyncItemFromScratch` has its own balance loop today; it is routed through `refreshBalances` so there is one place that sees the bank's list.

**Detection runs daily, not only on the Sync button.** Today `refreshBalances` runs only from `syncItem` (Settings → Sync) and the add-accounts flow; the webhook path and the daily `PlaidSweepService` call `runSync` alone, so on their own they would never notice a vanished account. The `/transactions/sync` response's `accounts` lists only accounts with transactions in that page, so it cannot stand in. Instead `syncByExternalItemId` (webhook + sweep) calls `refreshAccountList(item, token)` = `/accounts/get` — the cached account list, no live balance refresh, not billed as a Balance call — and runs the same detection and balance write over it; `syncItem` keeps the live `/accounts/balance/get`. Both share one private `applyAccountList(item, accounts, { adopt })`. Verified in the pinned SDK (plaid 42.2.0: `accountsGet`, `AccountsGetResponse.accounts`).

**Every reader of accounts.** `GET /bank-accounts` **excludes closed accounts by default**; `?includeClosed=1` returns them too, with the new fields (`closedOn`, `closedSource`, `missingFromBankSince`, `missingDismissedAt`). Excluding by default is the safe side: the dashboard's net-worth card, the Goals mix, the Settings summary strip, the command palette, the CSV / reconcile pickers, the projects account checklist and the Plaid merge-review candidates all read that list on the web, and a consumer nobody remembered must not count a closed card. Callers that ask for closed ones: Settings → Bank Accounts (the Closed sub-group), the Transactions and Reports account filters (history), and the Cards page (which reads `/cards` and `/cards/debit`, both returning closed cards with `closedOn`). The following API readers skip closed accounts:
- `NetWorthGoalService.currentNetWorth` (assets and liabilities). `BalanceHistoryService.record` keeps recording closed Plaid accounts the bank still lists (see "does not count, never stops syncing").
- `AiReadToolsService.getSnapshot` accounts list and `get_accounts` (closed ones listed in a separate `closed` array with their close date so the bot can answer "when did I close X").
- `CreditCardsService.listForUser` returns closed cards too (the Cards page needs them for the fold) with `closedOn` on `CardView`; `GET /cards/debit` likewise on `DebitView`.
- Plaid `refreshBalances`: closed accounts still get their balance and snapshot while listed; detection never stamps a closed account.
- Transactions, budgets, reports, categorization, CSV import: unchanged. A closed card's rows stay in the ledger and the account remains pickable in the Transactions account filter (history).
- Recurring materialiser: a rule whose account is closed still materialises (the owner may still pay it); out of scope to change.

**Per-card activity.** `GET /cards/:accountId/activity?months=12` (JWT, every plan; the account must be the caller's and of type `credit` or `checking`, else 404):

```ts
interface CardActivity {
  accountId: string;
  from: string; to: string;            // first day of the oldest month → today
  months: CardMonth[];                 // oldest first, one per calendar month, zero-filled
  balances: { date: string; balance: number }[];  // daily snapshots in [from, to], ascending; may be empty
  creditLimit: number | null;          // credit cards; for the utilization band on the chart
}
interface CardMonth { month: string; spent: number; paid: number; count: number }
```

- `spent` = money out on the account (credit: charges; debit: outflows that pass the cash-flow rule as with the debit tile today). `paid` = money in (credit: payments and refunds; debit: deposits). Both are positive numbers. Transfers linked as `card_payment` count as `paid` on the card, as today's convention.
- One `GROUP BY` month query over `transactions` plus one `find` on `account_balance_snapshots`. `months` clamps to 1..24.
- Pure bucketing in `cards/activity.ts` (tested): `bucketMonths(rows, from, to)` and `monthKeys(from, to)`.

### 3. Web: the compact selected-card panel

`SelectedCardPanel.tsx` is reorganised; `lib/cards/panel.ts` (pure, tested) decides what shows.

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Customized Cash Rewards Visa Signature ·· 3057   CREDIT  [Edit] [⋯]      │
│ Bank of America · Synced with your bank                                  │
│                                                                          │
│ Balance        Available            Next payment          Rewards        │
│ $393.57        $13,006.43           Dec 20 · $0.00 min    —              │
│ ▮▮░░░░░░░░░░░░ 3% of $13,400                                             │
│                                                                          │
│ Last 12 months                              Spent $4,120 · Paid $4,010   │
│ ┃ ▇ ▇▇ ▇ ▇▇▇ ▇ ▇ ▇▇ ▇  ── balance line ──                                │
│ J F M A M J J A S O N D                                                  │
│                                                                          │
│ Purchase APR 24.74% · Statement $0.00 · Last payment $0.00 Nov 20        │
│ 3 details missing — Add details                                          │
│ ▸ Terms & documents    ▸ Recent activity                                 │
└──────────────────────────────────────────────────────────────────────────┘
```

Rules (`panel.ts`):

- `keyFigures(card)` → four slots: Balance; Available (or "Add a limit" link when no limit); Next payment (due date + minimum, "—" when neither); Rewards (hidden slot when null, the row is then three wide). On debit: Balance, Spent this month, and nothing else.
- `knownFacts(card)` → the inline fact line: only facts with a value, in this order: purchase APR, promo APR (with its end date), balance-transfer APR, cash-advance APR, statement balance (with date), last payment (with date). Rendered as `label value` pairs separated by middots, wrapping on phones. Empty → the line is not rendered.
- `missingSummary(card)` → `{ count, label }`: how many of {limit, purchase APR, due date} are unknown; label "3 details missing", "1 detail missing"; null when none. Rendered as one `text-fine` line with the existing Add details / Enable card details action as a text link, not a full-width `.btn-gold` bar. The card's `cardNotice` (overdue, promo ending, needs reconnect, no terms) still shows above it when present, one line.
- The limit bar stays, one line under the key figures, with `3% of $13,400` as its caption.
- Terms & documents (`TermsBlock`) and Recent activity are two folded rows (`<details>`-style disclosure like Recent activity today). The terms block opens by default when the card has terms or a document; closed otherwise.
- The Edit details action moves into the header as a small neutral button; the ⋯ menu holds **Mark as closed** (and **Reopen** on a closed card) and, for a Plaid card, nothing else.

Heights: the key-figure row is one line of 22px values (StatTile `size="sm"` look, but inline, not four separate cards); the chart is 160px tall on phones, 200px from `sm`. Target: the panel for a card with no bank details is under 480px tall at 1440 (today it is about 720px).

### 4. Web: the card chart

`components/CardActivityChart.tsx`, fed by `useApi<CardActivity>(`/cards/${id}/activity?months=12`)`, cached per card for the visit (same pattern as `RecentActivity`).

- recharts `ComposedChart`: `spent` as bars (theme **orange** for credit, since it is money out; on debit the same), `paid` as a second, lighter bar only when the "Show payments" toggle is on (off by default: two bars per month gets busy on phones), and `balance` as a line on a right axis from the snapshots (theme **sky**). The balance line has one point per month — the last snapshot inside that month, today's for the current month — on the same month axis as the bars (recharts cannot mix a category axis with a time axis in one chart; decided while planning); months before the history starts have bars and no line.
- Credit limit: a dashed reference line at 30% of the limit on the balance axis, labelled "30%", when the limit is known — the utilization band everyone on the page already talks about.
- Header: "Last 12 months" and the period totals `Spent $X · Paid $Y` from `lib/cards/activity.ts` (pure, tested): `activityTotals(months)`, `activityCaption(activity, today)` ("Balance history since Dec 2" when the snapshots start inside the range; "No balance history yet" when empty; nothing when the line covers the range).
- Tooltip: shared `ChartTooltipContent`, month label, spent, paid, and the balance on the nearest snapshot day when hovering the line.
- Empty states: no transactions in 12 months → the chart is replaced by one line "No activity in the last 12 months" (a brand-new or closed-long-ago card). Loading → `PanelSkeleton skeleton="chart"`.
- The chart replaces the "Utilization trend — Coming soon" panel in the lower grid: that panel is removed and the row becomes Payment strategy + Rewards & opportunities (two columns from `lg`).

### 5. Web: closed cards

- `buildDeck(cards, debit)` takes only open entries; `lib/cards/deck.ts` gains `splitClosed(cards, debit)` → `{ open, closed }` (tested). The summary tiles, total utilization, strategy tips and the deck subtitle read `open` only.
- Under the deck (above the selected card's panel) a folded row **Closed cards (2)** (`data-testid="closed-cards"`) lists each closed card as a slim line: `CardArt size="sm"`-style chip or the type icon, name ·· last 4, bank, "Closed Mar 2026 · by you" or "· reported by your bank", and **View** which selects it: the panel shows it with a CLOSED pill, no key-figure "Available", the chart (history), facts, terms, recent activity, and **Reopen** in the ⋯ menu. The deck does not move; selecting a closed card is done from the fold, not the carousel. The row is hidden when there are no closed cards.
- **Mark as closed** opens a small `Sheet`: "When did it close?" date input (default today, max today), one sentence: "Its transactions, documents and history stay. It leaves your totals and the deck.", confirm `.btn-gold` **Mark as closed**. On success the card moves to the fold and the deck selects the next open card.
- **Detection prompt.** For every open Plaid card with `closurePrompt(card, today)` true, an amber `cardNotice` kind `maybe_closed` shows on that card's panel: "Your bank stopped listing this card on <date>. Did you close it?" with two inline actions: **Yes, closed** (PATCH closure with `source: 'bank'`, `closedOn` = `missingFromBankSince`, editable in the same Sheet pre-filled) and **Still open** (POST still-open). Also a one-line banner above the deck when any card is in this state: "1 card may be closed — review" that scrolls / selects it.
- Settings → Bank Accounts: each account row's menu gains **Mark as closed** / **Reopen**; closed accounts render under a per-bank "Closed" sub-group at the end of the bank card, greyed, with the close date; the bank header's count reads "3 accounts · 1 closed"; the summary strip (Assets / Owed / Net) skips them. The same `maybe_closed` line shows on a flagged account's row with the two actions.
- Every other page: Transactions' account filter lists closed accounts with "(closed)" after the name; Reports / Budgets / Dashboard unchanged (their figures come from transactions, not account balances, except net worth which the API already filters).

### 6. Ask Cofre

- `get_accounts` adds `closed: [{ name, type, closedOn, source }]`; the snapshot's Accounts line omits closed ones and adds "Closed: Card X (Mar 2026)" when any exist.
- System prompt sentence: a closed card's history still counts in spending; its balance and limit do not count toward utilization or net worth.

### 7. Demo

The demo has two credit cards today (Blue Cash Everyday, Sapphire Preferred), both carrying seeded terms that the card-documents demo relies on, so neither is closed. The seed adds a **third, closed card** — a generic store-brand-free name such as "Cash Back Visa" at a third bank, `last4` invented, no terms, no documents — with ten months of ordinary card spending and payments ending at `closedOn`, eight months before the seed date, balance 0, `closedSource: 'manual'`. Visitors see the fold, the greyed Settings row and the chart on a closed card. `demo.service.test.ts` asserts 8 accounts (was 7). No detection state is seeded.

### 8. Tests

API: `closure.test.ts` (pure), `bank-accounts.closure.test.ts` (PATCH / still-open / 404 / future date / `includeClosed` default off), `plaid.service.missing-accounts.test.ts` (stamp on absence, clear when listed again, no stamp on empty response or item error, never stamp a closed or dismissed account, closed account still gets its balance, webhook path reads `/accounts/get` and detects too, resync goes through the same code), `net-worth-goal` closed-skip case, `cards/activity.test.ts` (buckets, zero fill, debit vs credit sign), `credit-cards.service.test.ts` activity endpoint 404 on another user's account, `ai-snapshot` closed line, demo seed count 8, migrations test adopts the new columns.
Web: `lib/cards/panel.test.ts`, `lib/cards/activity.test.ts`, `lib/cards/deck.test.ts` (`splitClosed`), `lib/accounts/closure.test.ts`. Browser check at 375 / 768 / 1440: panel height, chart, mark closed → fold → reopen, the detection notice with a hand-stamped `missingFromBankSince`.

## What is left to the builder

- Exact column widths and the phone layout of the key-figure row (two-up on phones is expected).
- Whether the "Show payments" toggle is a `StretchTabs` xs strip or a checkbox.
- The ⋯ menu's component (reuse the Transactions row menu + `placeMenu`).
- Query shape for the month buckets (one `GROUP BY` with `to_char` on Postgres and `strftime` on sqlite, as `totalsByMonth` does).
- Copy of the Settings sub-group header.

## Open questions settled by the author

- Closure is an account field, not a card-only concept, so Settings can close any account; the Cards page only surfaces it for cards.
- Reopening a card that the bank still does not list leaves `missingFromBankSince` null; the next sync stamps it again and the prompt returns after 7 days (the owner may have reopened by mistake).
- A card closed with a balance still owed is allowed (the bank keeps billing a closed card): while the bank lists it, the balance keeps syncing and the chart keeps drawing, but it is not counted in net worth or utilization. The Mark-as-closed sheet says "You still owe $X on it. Cofre keeps syncing it and keeps it out of your totals." when the balance is non-zero. If the owner wants the debt tracked, they can record it as a debt (out of scope to automate).
- Calls made after the builder check (2026-12-16): detection also runs on the daily sweep and webhooks through the free `/accounts/get` list, not only on the Sync button; `GET /bank-accounts` hides closed accounts unless asked, because the web computes net worth and several pickers from that list; "Still open" silences an account until the bank lists it again rather than nagging every 30 days; closed accounts keep syncing; the demo gains a third, closed card instead of closing one of the two that carry terms.
