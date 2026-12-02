# Investing projects — design

**Date:** 2026-12-02 · **Status:** approved in conversation, building

## Why

The owner's Trading project followed both a Charles Schwab brokerage and a
futures prop firm. Its headline strip added the prop firm's evaluation fees to
the brokerage's dividends and called the sum "Trading P&L", and the brokerage's
November 2026 gain — the value of positions still held rising — never appeared
anywhere, because the trading engine counts only closed trades, income and fees.

Two activities, two questions:

- **Investing** — "how is my money growing?" Value, what I added, gain or loss,
  dividends, holdings, pace toward the goal.
- **Trading** — "am I profitable as a trader?" P&L, win rate, evaluations paid,
  payouts, pass rate.

One project type cannot answer both with one strip. This spec adds the
**Investing** project type, the **account balance history** its headline needs,
an **account move** so the existing mix is fixed in one click, and two engine
repairs found on the owner's real rows.

## 1. Account balance history

### Table

`account_balance_snapshots` — `AccountBalanceSnapshot` entity:

| column | type | note |
|---|---|---|
| id | uuid | |
| userId | uuid | indexed |
| bankAccountId | uuid | FK → bank_accounts, `onDelete: CASCADE` |
| date | date | |
| balance | decimal(14,2) | the account's `balance` on that day |
| updatedAt | timestamp | |

Unique on (`bankAccountId`, `date`); the last write of the day wins.

### When a row is written

`BalanceHistoryService.record(accounts)` upserts today's balance for each
account passed. Never throws (logs a warning): a failed snapshot must not
break a sync or a page. Called from:

- every Plaid balance refresh (`syncItem`, `resyncItemFromScratch`, the
  exchange paths, the webhook sync) — one call per item with its accounts;
- `BankAccountsService.create` and `update` when `balance` is in the patch;
- `NetWorthGoalService` wherever it records the net-worth snapshot (Goals /
  dashboard loads): `record(all the user's accounts)`. This is what gives a
  manual account daily coverage and what seeds every account on the first
  visit after this ships.

History starts the day it ships. A period whose start is before the first
snapshot has no start value; the API says so (`startValue: null`,
`firstKnownDate`) and the UI shows "history starts <date>" instead of a gain.

### Reading

`valueAt(snapshots, date)` (pure, `investments/portfolio.ts`): the last
snapshot on or before `date`, else `null`. `valueSeries(snapshots, months)`
gives one point per month end for the chart plus today.

## 2. Engine repairs (`investments/performance.ts`)

**A sell with no lot is not a short.** Today a `sell` that exceeds the long
position opens a short lot. That is right for a real short sale (Plaid subtype
contains `short`) and wrong when Cofre's history simply starts after the buy —
the owner's Schwab history opens on "sell 4 SOXL" and every later SOXL buy
"covered" that phantom. New rule: a `sell` whose subtype does not contain
`short` and whose quantity exceeds the long position books the excess as
**sold with unknown cost**: its proceeds go to `unknownBasisProceeds`, the
symbol is listed in `unknownBasisSymbols`, no lot opens, nothing is realized.
A `sell short` still opens a short lot; a buy against a short lot still covers.
`mergePerformance` sums the proceeds and unions the symbols.

**Splits are out of scope.** SOXS reverse-split between December 2025 and
November 2026; without a Plaid `transfer` row for it the lots keep the old
share count and price. Documented in BACKLOG; the balance-based headline
(section 3) is unaffected because it never reads lots.

## 3. Investing project type

### API

- `projects.type = 'investing'`. It is an ongoing operation: `TERMINABLE_TYPES`
  gains `investing` (closes as `terminated`), in both the API and web copies.
- `ProjectsService` — the "only a trading project follows accounts" rule
  becomes `FOLLOWING_TYPES = ['trading', 'investing']`. `replaceLinks`,
  `addManualAccount`, `updateAccountMeta`, `removeAccount` use it. Default link
  metadata on an investing project is `broker` / `active` regardless of
  provider.
- **Move an account** — `POST /projects/:id/accounts/:accountId/move` with
  `{ targetProjectId }` or `{ newProject: { name, type: 'investing' | 'trading' } }`.
  Both projects must belong to the caller and be following types; the link
  row moves (metadata kept), `transactions.tradingAccountId` attributions to
  that account under the source project are cleared. Returns the target
  project. 400 when the target already follows the account or is not a
  following type.
- **Portfolio** — `GET /investments/portfolio?projectId=&period=` (or
  `accountId=`); `period` ∈ `month` (this month) · `ytd` · `12m` · `all`
  (default `ytd`). Every plan. Shape:

```ts
interface PeriodFigures {
  from: string; to: string;
  startValue: number | null;   // null when history starts after `from`
  firstKnownDate: string | null;
  endValue: number;
  contributions: number; withdrawals: number; netDeposits: number;
  gain: number | null;         // endValue − startValue − netDeposits
  realized: number; income: number; fees: number;
  unrealized: number | null;   // gain − realized − income + fees
  unknownBasisProceeds: number;
}
interface AccountPortfolio {
  account: AccountRef; meta: AccountMeta;
  period: PeriodFigures;
  series: { date: string; value: number }[];           // month ends in range + today
  byMonth: { month: string; in: number; out: number; income: number; realized: number }[];
  holdings: OpenPosition[]; unknownBasisSymbols: string[];
  bySymbol: SymbolSummary[];
}
interface ProjectPortfolio {
  project: { id: string; name: string };
  accounts: AccountPortfolio[];
  combined: { period: PeriodFigures; series; byMonth };
}
```

Realized, income and fees are **month-granular** (summed from the engine's
`byMonth` inside the period), deposits and values are **date-granular**. Every
period the UI offers is month-aligned, so the two agree. `portfolio.ts` is
pure and tested; `InvestmentsService.portfolio*` gathers rows and snapshots.

- **Ask Cofre** — `get_projects` already returns `type`; the system prompt's
  project line names investing projects as "the user's long-term holdings;
  gains there are value growth, not budget income".

### Web

- **Create / edit form** — `PROJECT_TYPES` and `MAIN_TYPES` gain
  `investing` (🌱 "Investing", hint "Brokerage, IRA, long-term holdings").
  The accounts checklist shows for `trading` and `investing`; the notice says
  the project reads the accounts' own activity and nothing is categorized. No
  purchase price field (it is 0); the date is "Start date".
- **Overview card** (`lib/projects/overview.ts` `headlineFigures`): an
  investing card shows **Value**, **Gain YTD**, **Added YTD** from the
  portfolio request (`InvestingHeadline`, fetched like `TradingHeadline`).
- **Detail** — `app/(app)/projects/investing/InvestingSection.tsx`:
  1. period strip (`StretchTabs`: This month · YTD · 12 months · All time) and
     an account switcher when several accounts are followed;
  2. the **headline block** — three lines a person reads top to bottom:
     *Account value* start → end · *You added / took out* · **Gain or loss**;
     when `startValue` is null the gain line says "history starts <date>";
  3. **breakdown tiles** — Realized (closed trades), Dividends & interest,
     Fees, Unrealized (positions still held), each with one-line help;
  4. **value over time** — the snapshot series as an area chart (recharts,
     shared tooltip body), empty state until two points exist;
  5. **money in and out by month** — paired bars, reuses the Money in/out
     panel pattern;
  6. **dividends & interest by month** — bars;
  7. **holdings** — open positions: symbol, name, quantity, average cost, cost
     basis (no current price yet; says so);
  8. a notice when `unknownBasisSymbols` is non-empty: "N sells had no
     matching purchase in Cofre's history (SYMBOLS); their proceeds
     ($X) are not counted as gains."
  Pure helpers + tests in `lib/projects/investing.ts` (period labels, the
  headline sentences, tile toning).
- **Move** — on the trading account header (`AccountHeader`) a "Move to…"
  button opens a small modal: pick another following project or type a name
  for a new Investing project; calls the move endpoint, reloads both
  projects, selects the target. The same button exists on the investing
  account header for the reverse move.

## 4. Out of scope (BACKLOG)

- Split / reverse-split handling without a Plaid transfer row.
- Tagging symbols inside an investing account as "trading" so they feed
  trade stats.
- Plaid Holdings: current prices, unrealized per position, cost basis from
  the broker.
- Backfilling balance history from the net-worth snapshots (single total,
  cannot be split per account).

## 5. Tests

- `balance-history.service.test.ts` (sqlite): record upserts per day, cascade
  on account delete.
- `portfolio.test.ts` (pure): valueAt, periodFigures with and without a start
  value, month-granular realized vs date-granular deposits, combined.
- `performance.test.ts`: sell without lot → unknown basis; sell short still
  opens a short; merge sums.
- `projects.move-account.test.ts` (sqlite): move to existing, move to new,
  rejections.
- web `lib/projects/investing.test.ts`, `overview.test.ts` (investing card).
