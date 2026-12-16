# Cofre — Backlog (Version 1)

Pending work toward the v1 feature list. Items already shipped (login,
manual income/expense, categories, monthly budget, dashboard, dark/light themes,
plus extras: bank accounts, Plaid, CSV import, projects, debts) are not listed.

## Designed & ready to build

- **Mobile-first responsive design** — spec approved, pending implementation.
  Bottom tab bar + "More" sheet on mobile, shared `AppShell`, per-page passes.
  Spec: [docs/superpowers/specs/2026-06-17-mobile-first-responsive-design.md](superpowers/specs/2026-06-17-mobile-first-responsive-design.md)

- **Credit card expert** — spec approved; phase 1 (card data: Plaid Liabilities
  sync, manual entry, `/cards` page, card goals) shipped 2026-10-15. Remaining,
  each with its own plan:
  2. Card catalog — `card_products`, seed of popular US cards, admin editing,
     account↔product linking, reward-category mapping.
  3. Advisor — rewards / payoff / balance-transfer / offer math + Ask Cofre tools
     (best card per category, debt payoff plan, new-card recommendations).
  4. Offer analysis — attach a mailer (image/PDF) or paste text in Ask Cofre,
     AI term extraction, confirm, analyze.
  5. Affiliate links — disclosed apply links on winning cards only (ranking never
     sees commission), click tracking, network feed import.

  **Card documents & terms shipped 2026-12-15** (stage one of a two-stage cut
  of phases 2–4, Pro / Elite): upload a card's welcome kit / agreement / notice,
  Claude reads it once in the background (3 Ask Cofre messages, 10 an hour),
  the owner confirms the terms onto the card, Ask Cofre gets best-card /
  deadlines / cost / read-document tools, the Cards page shows terms, the
  choice category and the stored files. Spec:
  [docs/superpowers/specs/2026-12-15-card-documents-design.md](superpowers/specs/2026-12-15-card-documents-design.md).
  **Stage two** (own plan): the card catalog (`card_products`, seeded popular
  cards with their public terms) so the advisor can say *replace* / *add* —
  "a Citi Custom Cash would earn $140 more a year on your dining" — with the
  same math (`cards/math`) run over catalog terms instead of the owner's.

  **Compact card view, card chart, closed cards shipped 2026-12-16:** the
  selected card's panel is one header row, one line of key figures, the limit
  bar, a 12-month spending + balance chart (`GET /cards/:id/activity`), one
  line of known facts and one "N details missing" line (~435px for a bare card
  at 1440, was ~720); a card or account can be **marked closed** (⋯ menu on the
  Cards page, Settings → Bank Accounts) or **reopened** — its history, documents
  and terms stay, it leaves the deck, utilization, net worth, the Ask Cofre
  snapshot and every `GET /bank-accounts` reader (closed accounts are excluded
  unless `?includeClosed=1`); a Plaid account the bank stops listing is stamped
  on every sync path and after 7 days Cofre asks "Did you close this card?"
  (Yes, closed / Still open). The demo has a closed Cash Back Visa. Spec:
  [docs/superpowers/specs/2026-12-16-cards-compact-view-closed-cards-design.md](superpowers/specs/2026-12-16-cards-compact-view-closed-cards-design.md).

  Shipped early from phase 3 (2026-10-16): Ask Cofre `get_credit_cards` tool and
  per-account transactions, so it can compare cards on APR, interest cost,
  utilization and spend per card. It still can't compare rewards — that needs the
  phase 2 catalog.

  Cards page redesign shipped 2026-10-16 (stat tiles, Credit/Debit/All tabs,
  payment-strategy tips). Its "Coming soon" panels still need: a daily snapshot of
  card balances for the utilization-trend chart, and the phase 2 catalog for
  rewards. The debit detail and "All transactions" link to /transactions without
  an account filter — add `?account=` support to the Transactions page.

  **Card deck (2026-11-04)** — the grid and the Credit / Debit / All tabs became a
  3D carousel picker (Embla) with the selected card's full detail under it,
  animated figures (NumberFlow) and the edit form in the app sheet (Vaul).
  Follow-ups: remember the picked card across visits (`sessionStorage`);
  a "swipe to switch" hint the first time on a phone; `GET /transactions`
  for the activity list carries category and account joins the panel never
  reads — a slim `?fields=` or a `/cards/:id/activity` endpoint would cut the
  payload; the deck art has no issuer logos by design, but the card *colour*
  table (`lib/cards/card-colors.ts`) knows only a dozen products — grow it.
  Spec: [docs/superpowers/specs/2026-11-04-cards-deck-design.md](superpowers/specs/2026-11-04-cards-deck-design.md)

  Phase 1 follow-ups: confirm before discarding edits in the card sheet
  (dialog role, Escape, focus and scroll lock came with Vaul on 2026-11-04);
  a sync landing within
  milliseconds of a manual edit can overwrite it; editing only the promo APR
  marks the purchase APR as hand-entered too; `useBankData` should 400 when no
  bank snapshot exists; tests for the `LIABILITIES` webhook branch and
  `syncLiabilitiesByExternalItemId`.
  Spec: [docs/superpowers/specs/2026-10-15-credit-card-expert-design.md](superpowers/specs/2026-10-15-credit-card-expert-design.md)

## Not started (rough effort)

- **Privacy policy** — small. Static `/privacy` page + footer link.
- **Export data** — small/medium. Endpoint to dump transactions (+ budgets/debts)
  as CSV/JSON + a download button.
- **Savings goals** — medium. New module + page; mirrors the Debts/Projects pattern.
- ~~**Spending reports**~~ — shipped 2026-10-27 as `/reports` (spec
  `docs/superpowers/specs/2026-10-27-reports-page-design.md`). Follow-ups: saved
  report presets, PDF export, scheduled email reports, comparing two arbitrary
  periods, `?account=` filter.
- **Weekly safe-to-spend number** — medium. Calc (income − bills − budgeted/spent,
  ÷ weeks left) surfaced on the dashboard. Partly depends on Bills existing.
- **Bills / reminders** — medium/large. Recurring-bill model + due dates;
  in-app/email reminders are easy, but *automatic scheduled* reminders need
  Cloud Scheduler (deferred infra).
- **Personal tax preparation** — large. Help users prepare personal taxes from
  their Cofre data: tax-category tagging of transactions, deductible-expense
  summaries, income totals, year-end report/export. Needs its own brainstorm +
  spec. When built, request "Personal tax preparation" as an added use case in
  the Plaid dashboard (approval currently filed under "Personal budgeting and
  financial advice"); investment cost basis would need the Plaid Investments product.
- **English / Spanish (i18n)** — large. i18n infra (e.g. next-intl) + translating
  every page. Touches everything; do deliberately.
- **Premium plan structure** — large. `user.plan` field exists; needs free/pro
  limits + gating + upgrade UI + billing (Stripe is its own mini-project).

## UI follow-ups (from the 2026-10-19 responsive + theme pass)

- **Insights column at `lg`** — small. The Transactions "Financial Intelligence"
  column now only renders at `xl` (below that it squeezed the list to ~250px).
  At 1024–1279px a collapsible toggle would bring it back without the squeeze.
- **Theme coverage on public pages** — small. The auth shell, landing page and
  pricing page still hardcode Cobalt blues/gold; they ignore `data-theme`.
- **Recharts container warnings** — small. Every `ResponsiveContainer` logs a
  "width(-1)/height(-1)" warning on first paint; a `minWidth={0}` or an initial
  size on the wrapper would silence it.
- **`nx lint web` fails on `dev`** — small. Pre-existing: `react-hooks/exhaustive-deps`
  "definition not found" (plugin not registered in the flat config) and several
  `no-empty-function` hits in `ThemeProvider`/`UserProvider`.

## Suggested order

Quick wins (privacy, export) → savings goals + reports (reuse existing patterns)
→ mobile responsive → bills + safe-to-spend (together) → i18n & billing last.

## Category merge follow-ups (2026-10-20)

- **Undo for a merge** — medium. Merging is one-way today. An undo would need a
  snapshot of the old category plus every row it owned (transactions, budgets,
  rules), like the AI pending-action undo payload.
- **Merge from the transactions category picker** — small. Today merge lives only
  in Settings → Categories; the row picker could offer "merge into…" when two
  near-identical names show up side by side.
- **Suggest duplicates** — medium. Flag categories with near-identical names
  (case, plural, "&" vs "and") on the Categories tab and offer merge in one click.

## Demo follow-ups (2026-10-20)

- **Billing tab in the demo** — small. Checkout shows a plain alert for demo
  visitors; a styled inline notice would match the rest of the app.
- **Demo persona switcher** — medium. One seed today (Rockefeller). A second,
  leaner persona (student / single account) would show the Free plan path.
- **Scheduled sweep** — small. Stale sandboxes are swept on `/demo/start` and at
  boot; a Cloud Scheduler ping would keep the table tidy on quiet days.
- **Hide demo users from admin stats** — small. Visitor sandboxes count as
  users in `/admin` totals until they are swept; filter `isDemo` out.

## Traffic analytics follow-ups (2026-10-21)

- **Country / device breakdown** — small. The beacon could send the viewport class; the
  API could map IP → country before hashing (no IP stored). Only worth it with volume.
- **Weekly email digest** — small. Visitors, signups and demo starts for the week, sent
  to ADMIN_EMAILS via Resend.

## Problem reports follow-ups (2026-10-21)

- Comment thread per ticket (user replies to the admin's reply) instead of one reply field.
- More than one image per report; short screen recordings.
- Slack / Discord webhook on new tickets, besides the admin email.
- Move `support_screenshots` to Cloud Storage behind the same endpoint if volume grows.
- Let signed-out visitors report from the landing page (today: the support email).
- Sidebar label could show the count of open replies the user has not read yet.

## Prospect analytics follow-ups (2026-10-23)

- Returning-visitor tracking (first-party visitor id in localStorage) to see new vs returning prospects and which pre-signup visits became customers — needs a consent notice for EU visitors and a privacy-policy change; offered and parked.
- Time on site is first-to-last view within a day; a leave beacon (`visibilitychange`) would make single-page visits measurable.
- Refresh the GeoLite2 data on a schedule (geoip-lite ships a snapshot; `npm update geoip-lite` picks up newer data).
- (2026-10-30: the panel gained the funnel bars, a 7-day average, referrer and page kind tags, depth and hour / weekday panels — `lib/admin/traffic.ts`.) Still open: drop known crawler referrer hosts at ingest the way user agents are (aicrawler.store passed the UA filter), and a per-channel conversion table (signups by referrer kind) once signups carry their entry referrer.

## Growth follow-ups (2026-10-26)

Phase 1 of the go-to-market plan shipped: three free calculators under `/tools`,
compare pages under `/compare/<slug>`, `/mint-alternative`, and trial starts /
paying customers in the admin funnel. Plan:
[docs/marketing/2026-10-26-go-to-market-plan.md](marketing/2026-10-26-go-to-market-plan.md),
spec: [docs/superpowers/specs/2026-10-26-growth-pages-design.md](superpowers/specs/2026-10-26-growth-pages-design.md).

- **Monthly price check** — recurring chore. `competitors.test.ts` fails when
  `pricesCheckedOn` is 120 days old; re-check the four pricing pages and bump it.
- **Blog route** — medium. `/blog` on the same domain with MDX or plain TSX posts,
  OG image per post, sitemap entries; first ten titles are in the plan.
- **Referral program** — medium. `referrals` table, code on Settings, Stripe
  coupon at checkout, one free month of Pro for both sides.
- **Milestone share image** — small/medium. Generated 1200×630 card when a Road
  to $1M level is reached, with a share button on Goals.
- **Onboarding drip** — medium. Day 0 / 2 / 7 / 13 emails through `MailService`;
  needs a scheduler (Cloud Scheduler → admin endpoint).
- **Trial-end banner** — small. In-app notice three days before `trialEnd`.
- **Calculator chart** — small. The millionaire calculator returns a yearly
  `series`; draw it (recharts, CVD-safe palette) above the milestones.
- **Testimonials** — once real quotes exist, add them to the landing spec's
  allowed claims and to the landing page.

## International readiness (2026-10-26)

Visitors are arriving from Germany, France and India as well as the US. What
limits them today, and what was done:

- **Bank sync is US-only** — Plaid Link is pinned to the US. Now configurable:
  `PLAID_COUNTRY_CODES` (default `US`, parsed by `plaid/plaid-countries.ts`).
  To add Canada / UK / EU: enable the country for the client in the Plaid
  dashboard first, then add it to the env var in `deploy/ci-deploy.sh`. Copy on
  the landing page, pricing cards, billing tab, settings and compare pages now
  says "US banks" and points everyone else at manual accounts + CSV import.
- **Display currency** — medium/large. Accounts store a `currency` (Plaid or
  `USD`), but about 80 formatting sites in the web app print `$` with `en-US`.
  Proposed: one `currency` + `locale` preference on the user (Settings →
  Account), a single `formatMoney(cents)` in `lib/money.ts` that reads them from
  a provider, and a sweep replacing the inline templates. No conversion between
  currencies in v1: one display currency per user; a Plaid account in another
  currency shows its own code beside the amount. Needs its own spec.
- **Language (Spanish first)** — large; already listed above under i18n.
- **Dates** — `en-US` month/day order everywhere; falls out of the locale
  preference above.
- **Pricing** — Stripe charges in USD and accepts international cards; fine for
  now. Local prices (EUR, INR) are a Stripe Prices change plus `PLAN_PRICES`
  per currency, later.

## Billing follow-ups (2026-11-04)

- **Stripe dashboard settings** — done 2026-11-04, recorded in CLAUDE.md
  (`billing/` row). Re-check after any Stripe dashboard change: retry windows
  under one month, cancel + uncollectible after retries, trial reminder off,
  payment-method-update links to Settings → Billing.
- **Decline reasons for Link** — Stripe returns only "The payment failed." for
  Link / bank declines; the logged `decline_code` (WARNING, `billing.operation`)
  is the only clue. If it stays empty for Link, read the PaymentIntent's
  `last_payment_error` in `payOverdue` and log that instead.

## Plaid Investments follow-ups (2026-10-28)

Spec: [docs/superpowers/specs/2026-10-28-plaid-investments-design.md](superpowers/specs/2026-10-28-plaid-investments-design.md).
Live since 2026-10-29 (Plaid approved; `PLAID_INVESTMENTS_ENABLED=true`). Trades
(buy / sell) sit on the Transactions page's **Trades** tab, out of every other tab,
count, stat and Ask Cofre's default list (`lib/transactions/trades.ts`).

- **Trading performance phase 1 shipped 2026-10-29** (spec
  `2026-10-29-trading-performance-design.md`): structured trade columns, FIFO
  engine, `GET /investments/performance` (per account and per project), trading
  project ↔ several accounts (`project_accounts`) with a Performance section that
  shows each account on its own and all of them combined. Next phases, in order:
  1. Broker CSV import with presets (Schwab, Fidelity, Robinhood, IBKR, Tradovate)
     through the existing CSV importer: date, symbol, side, quantity, price, fees.
  2. ~~Plaid Holdings for current value and unrealized P&L on open positions~~ —
     shipped 2026-12-08 for **Investing** projects (`GET /investments/holdings`,
     lazy, cached 10 min per item, no plan gating yet). The trading project's
     open-positions panel still shows cost only — reuse the endpoint there.
  3. Options and futures (contract multipliers), and importing the broker's own
     realized-gain report to reconcile lot methods other than FIFO.
  4. Roll the engine's net result into the trading project's closure P&L, and give
     Ask Cofre a `get_trading_performance` tool.
- An Investments page: the Trades tab is the holding place. Once holdings land
  move trades there with positions, cost basis and realized gains per ticker for
  investors who do not want a project; the Transactions page keeps only cash
  activity.
- Reuse `GET /investments/holdings` (shipped 2026-12-08 for Investing projects) on
  the Goals page (one allocation donut across every brokerage) and as an Ask Cofre
  tool (`get_holdings`: positions, unrealized P&L, allocation).
- Revisit plan gating once real usage shows how many brokerages a Pro user links:
  Plaid's confirmed fee is $0.35 per Item per month (Investments Transactions), per
  bank login, so one or two fit inside Pro's $2 margin and Elite gating is not needed
  yet.
- Auto-link a brokerage deposit/withdrawal to its checking-side transfer (same
  amount, ±3 days) so the transfer-kind dialog is pre-filled. (2026-10-30: the
  Performance section now lists deposits and cash-outs and the picker refuses to
  file a followed account's money under a project category — the auto-link is the
  remaining manual step for a weekly recurring deposit.)
- **Trading accounts phase B** — trade import for unconnected accounts (TopstepX,
  Tradovate CSV → `closed_trade` rows), trade statistics (expectancy, drawdown,
  streaks, by weekday), full trade list. Spec §3 and §5.
- A restore action for `transaction_tombstones` (admin or Settings) instead of SQL.
- **Cutover for investment activity (found 2026-11-03).** `syncInvestments` dedupes
  only by Plaid's `investment_transaction_id`, so merging a brokerage account onto a
  manual one that holds imported trades pulls up to 730 days of buys, sells,
  dividends and deposits on top of them, and Performance counts every closed trade
  twice. Mirror `runSync`: honour the merge's cutover date, and match rows on or
  after it by date + amount + symbol + quantity against non-Plaid rows (consuming
  each once) before inserting. Until then the review dialog's merge is safe for
  checking / credit only; a brokerage with imported trades should be cleared first.

## CSV import follow-ups (2026-12-10)

Shipped: import records (`csv_imports`, `transactions.importId`), the Source filter,
the one-import view (`?importId=`), Past imports under the import dialog with
View / Undo. Left open:

- **Undo does not restore an asset's balance.** An import that sent `finalBalance`
  overwrote the account balance; undo recalculates only a liability's owed figure
  (from its rows). For checking / savings the balance stays where the CSV put it —
  store the pre-import balance on the record and restore it when nothing newer
  touched the account.
- **Imports before 2026-12-10 have no record** (`importId = null`): they show under
  Source → CSV import but cannot be undone as a unit. No backfill is possible (no
  per-run marker in the rows).
- **One list across accounts** in Settings → Accounts & data (today the list is per
  account, inside its import dialog), with the account in each row.
- **Undo a Plaid resync / sync page** the same way: `transaction_tombstones` already
  keeps removed rows; added rows have no per-sync marker yet.
- **Re-import after undo** skips nothing (the duplicate check is per row and the rows
  are gone), which is the intent — but a *partial* undo (some rows deleted by hand
  first) then re-import brings those back. Acceptable; note it in the dialog if
  anyone trips on it.

## Bank connections

- **New accounts at a connected bank** — shipped 2026-12-10: sync adopts accounts Plaid
  lists that Cofre has no row for, the `NEW_ACCOUNTS_AVAILABLE` webhook flags the bank
  and Settings has "+ Add accounts" (Link update mode with account selection). Left:
  an adopted account is always a new row — if the user already tracked it by hand
  (CSV import), the merge-review dialog does not run for it; offer the review there.
  Also: the flag is only cleared by "Add accounts", not when a sync adopts the account
  on its own.

## Investing projects follow-ups (2026-12-02)

- **By symbol panel (2026-12-10) follow-ups:** the trading view's "By symbol" list is
  still whole-history — give it the same period-aware `symbols` figure (needs a period
  on the trading read); a symbol's unrealized move inside the period (needs priced
  holdings at both ends — only possible once the balance history is per position);
  a tap on a symbol row filtering the Closed trades panel to that ticker.

Spec: [docs/superpowers/specs/2026-12-02-investing-projects-design.md](superpowers/specs/2026-12-02-investing-projects-design.md).
Shipped: the `investing` project type, `GET /investments/portfolio`, per-account
balance history (`account_balance_snapshots`), the account move endpoint and the
engine fix for sells with no purchase in the history.

- ~~**Stock splits.**~~ Shipped 2026-12-10: Plaid does send a split as a pair of
  `transfer` / `split` legs (the old leg sometimes under the CUSIP's name); the
  engine pairs them and re-bases the lots, counts cash in lieu as realized and reads
  a directionless transfer's sign. Left: a split on a **manual / CSV** account has no
  legs at all — a "record a split" action on the holding (ratio + date) would cover it.
  ~~**Settlement dating.**~~ Fixed 2026-12-10: Plaid's date on a buy / sell is the
  posting (settlement) date, one business day after the trade under T+1; the
  portfolio read moves every Plaid trade back to its trade date
  (`investments/trade-date.ts`, rule-based NYSE holidays, T+2 before 2024-05-28), so
  months match the broker's statement. Left: the **Transactions page Trades tab**
  still lists the posting date (the row itself is not rewritten); the holiday rules
  are NYSE only (a non-US broker on Plaid would be off by a day around its own
  holidays); a Plaid row that Plaid itself already dates on the trade date (none seen
  so far) would move one day too far.
- **Investing dashboard (2026-12-10) follow-ups:** the result hero, P&L curve, daily
  calendar, trade-quality strip and symbol bars read the period's closed trades, so
  the open positions' move inside the period is still one residual figure
  (Unrealized tile) — per-position unrealized by period needs priced holdings at both
  ends; the daily calendar counts a day green / red on realized + income − fees only
  (no mark-to-market); the trading project view has none of the new panels yet
  (give `AccountView` the same `daily` / `symbols` figures); March on the owner's
  account still differs from the broker by the documented cash-in-lieu folding.
- **Fractional-share cost after a split.** The cash-in-lieu row is counted as
  realized while the fraction's cost stays in the surviving lots (≈ $35 once per
  split on the owner's account). Trimming it would mean pairing the next day's
  cash-in-lieu row with the split's fractional remainder.
- **Symbol tagging for rows with no symbol** (manual / CSV investment rows): let the
  user set symbol, quantity and price on a row so the engine can read it.
- ~~**Plaid Holdings** for live prices → unrealized P&L per holding~~ — shipped
  2026-12-08 (the Investing dashboard: positions table, allocation donut, KPI tiles,
  Refresh). Left: **decide plan gating** — Plaid lists Holdings at ≈ $0.18 per Item
  per month and Cofre only calls it when someone opens an Investing project with a
  connected account (cached 10 min per item), so watch real usage before gating it
  to Elite; a **value curve from priced holdings** instead of the daily balance
  snapshot; a per-position unrealized figure on the Projects overview card.
- **Backfill the balance history** from the net-worth snapshots' dates for users
  who had a single investment account (its balance can be inferred when it was
  the only account of its type) — or accept that history starts on ship day.
- **Period-granular unknown-cost proceeds**: the engine reports the whole-history
  figure; a month bucket would let the notice say how much fell in the period.
- **Move the followed account from Settings → Bank Accounts** too (today only
  from the project's account header).

## Card documents follow-ups (2026-12-15)

- **Reward category map editor.** `rewardCategoryOf` is a name match on the
  default categories (API `cards/math/reward-categories.ts`, web copy
  `lib/cards/reward-categories.ts` — keep both in step). A per-user
  `reward_category_map` (budget category → reward category) in Settings →
  Categories would make "Costco" or a renamed category land on the right tier.
- **PDF parsing off the main thread.** `pdf-parse` runs in the API process under
  a 20 s timeout; a crafted PDF can still burn that long on the event loop.
  Move it to a `worker_threads` worker (or a Cloud Run job) if a hostile upload
  ever shows up in the slow-request log.
- **Charging on a model outage.** A `model_error` read (Anthropic down, bad key)
  still charges 3 units, as the spec says (one row per attempt). If outages
  ever hit real users, refund the row on `model_error` only — not on parse
  errors, which are the model's answer.
- **Intro-rate aware interest.** The Facts row and the pay-first tip estimate
  monthly interest from the go-to purchase APR while a 0% intro is running
  (the promo shows beside it). `aprOf(card, 'special')` with `promoAprEndsOn`
  is enough to use 0% until the date.
- **HEIC photos.** iPhones shoot HEIC; the upload accepts PDF / JPEG / PNG.
  Convert in the browser (`heic2any`) or on the API before a user hits it.
- **Attach in chat.** "Here's my new card's letter" inside Ask Cofre, routed to
  the same upload + confirm path, with the proposal card as the confirm step.
- **Full-text search over the text layer** (`card_documents.text`) so "what did
  the agreement say about late fees" reads the exact clause, not the digest.
- **Plan gating of the stored files on downgrade.** A Pro user who moves to
  Basic keeps the rows but the Pro+ guard hides them; decide whether Basic can
  still open / delete (read-only access is the kinder default).

## Cards compact view & closed cards follow-ups (2026-12-16)

- **Close a checking or savings account from its own page.** Mark as closed /
  Reopen live on the Cards page (credit + debit) and Settings → Bank Accounts;
  a savings, investment or loan account can only be closed from Settings.
  Goals and Projects could offer the same ⋯ menu on their account rows.
- **Paydown reminder on a closed card.** `stillOweLine` tells the owner the
  balance stays owed, but nothing nags after that. A dashboard / Ask Cofre
  nudge when a closed card still carries a balance past its due date.
- **Daily balance line.** The card chart puts one balance point per month (the
  last snapshot inside it). Once `account_balance_snapshots` has months of
  daily coverage, a daily line (or a 30-day zoom) shows statement cycles.
- **Add details from a closed card.** A closed card hides the "N details
  missing" line (ruled in the plan ledger: the owner stops maintaining it);
  Edit details still works. If owners ask for it, show the line greyed instead.
- **Review-pass minors (2026-12-16), deferred:** a closed card still draws the
  limit bar and the chart's 30% line (hide both when closed); `closurePrompt`
  ignores item health — the spec asks only while the item is healthy (add
  `plaidItemStatus !== 'error'`); the Settings desktop flagged line prints the
  raw ISO stamp date (use `shortDay`); `stillOweLine` with a credit balance
  reads "owe $-50.00" (return null for ≤ 0); the spec-listed `net-worth-goal`
  closed-skip test is missing (exclusion rests on `findAllByUser`'s default);
  the transfer-link, `LinkTransferModal` and CSV-import pickers omit closed
  accounts (reopen first to backfill); Cards / Settings close with raw `fetch`
  and never `mutate` the SWR `/bank-accounts` key (dashboard stale ≤ 10 s);
  `setClosure` validates "today" in server UTC while the sheet's `max` is the
  browser day (a 400 east of UTC early in the morning); a bank whose accounts
  are all closed has no Sync / Reconnect button in Settings; `lastOpenId` is
  written during render in `cards/page.tsx`; the projects edit checklist hides
  a closed followed account so it cannot be unticked; a lone balance snapshot
  renders a dot, not a line; the "may be closed" prompt never surfaces for
  debit entries on the Cards page (Settings shows it).
- **Reopen when the bank lists it again.** `detectMissing` clears the stamp and
  dismissal when a missing account reappears, but a card the owner marked
  closed *from the prompt* (`closedSource = 'bank'`) stays closed. Offer
  "Your bank lists this card again — reopen?" in that case.

## Ask Cofre advisor follow-ups (2026-11-05)

Shipped: advisor-scoped system prompt (declines anything that is not this
user's finances), cached prefix, per-turn `<snapshot>`, 20-message history
window, `get_spending_summary`, Sonnet 5.5 at low effort, token/cache log line.
Checks: `docs/ask-cofre-eval.md`.

- **Measure before trusting the settings.** Run the eval list on the demo
  account and read `cacheReadInputTokens` in the `Ask Cofre turn` log. If low
  effort misses tool calls or reads shallow, move to `medium`; if the snapshot
  is routinely ignored, shorten it or move the category list into a tool.
- **Recurring charges tool.** "Which subscriptions can I cancel?" still relies
  on the model spotting repeats in a merchant summary. A `get_recurring`
  tool over the recurring-rules module (merchant, cadence, amount, last seen)
  would make that one call and exact.
- **Snapshot for Elite power users.** The snapshot lists every category name;
  a user with 60+ categories pays ~300 extra tokens a turn. Cap the list or
  group by type if it shows up in the usage numbers.
- **Automated eval.** The hand-run list could become a vitest file that calls
  the model on the demo seed and grades decline / number-sourcing behaviour
  with a judge — only worth it once the prompt changes more than monthly.

## Monarch gap list (2026-10-27)

What Monarch Money offers that Cofre does not, from monarchmoney.com/features
and 2026 reviews, in the order worth closing them. Cofre already matches
Monarch on bank sync, category budgets with rollover, rules, recurring
detection, net worth, goals (Road to $1M) and beats it on AI (Ask Cofre),
credit-card expertise, projects, debts and Gmail receipts.

1. **Data export** — small. CSV/JSON of transactions, budgets, accounts, debts
   from Settings → Account. Table-stakes trust feature; also a landing claim.
2. ~~**Reports page**~~ — shipped 2026-10-27 (`/reports`): money-flow Sankey,
   insights, pace line, categories with drill-down, merchants, cash flow, net
   worth, CSV export. Data export (item 1) is partly covered by its export menu;
   a Settings-level "export everything" (accounts, budgets, debts) is still open.
3. **Recurring calendar + upcoming bills** — small/medium. Month calendar of
   expected charges (from recurring rules + detection) and an "Upcoming this
   week" strip on the dashboard. Data already exists.
4. **Savings goals** — medium. Named goals funded from an account with a target
   and date; progress from balances/transfers; separate from the $1M ladder.
5. **Alerts / notifications** — medium. Budget overspend, large transaction,
   bill due, sync broken. Email first (MailService), in-app bell second (it is
   a placeholder today). Scheduled ones need Cloud Scheduler.
6. **Light theme** — small. Every registry theme is dark; add one light entry.
7. **Two-factor auth** — small/medium. TOTP on password accounts.
8. **Household sharing** — large. Invite a partner to one budget, personal /
   partner / shared views, advisor read-only access.
9. **Investment holdings** — mostly done 2026-12-08: per-holding positions,
   allocation and unrealized P&L via Plaid Holdings live in the Investing project
   dashboard. Left: a standalone Investments page for people who do not want a
   project, and the Goals allocation donut.
10. **Native mobile apps** — large. Cheap bridge first: PWA install prompt +
    web push (manifest already ships). Native wrappers (Capacitor) later.
11. **Flex budgeting** — medium. Monarch's second method: fixed / flexible /
    non-monthly buckets instead of per-category lines.
12. **Transaction tags** — small. Free-form tags beside categories; filter by tag.
Not worth copying: Zillow/vehicle auto-valuation (no public API; manual asset
accounts already cover it), Amazon order matching.
