# Investing dashboard: trade dates and the trading-book view

**Date:** 2026-12-10
**Status:** shipped (local commit, not yet pushed)
**Builds on:** [2026-12-02-investing-projects-design.md](2026-12-02-investing-projects-design.md), [2026-10-29-trading-performance-design.md](2026-10-29-trading-performance-design.md)

## Intent

The owner opened the Investing project for their Schwab brokerage on November 2026
and saw Realized +$1,229.98 where the broker's statement says +$2,375.93. The ask
was two things at once: find why the months do not match the real outcome, and turn
the page into a dashboard a trader would actually use.

## Why the months were wrong

Deposits, dividends and fees already matched the broker to the cent, so the engine's
money math was not the problem. Plaid's `date` on a buy / sell is the **posting
(settlement) date**: one business day after the trade under T+1 (since 2024-05-28;
two days before). Every trade therefore sat one day late, and every trade closed on
the last day of a month was booked in the next one. November's Nov 30 closes
(+$1,146) were landing in December.

Verified by replaying the owner's 924-row Schwab CSV with posting dates through
`toActivityRow` and the engine: with the correction every month from April matches a
long / short FIFO replay of the broker file to the cent (Nov +$2,375.93, Dec
+$1,551.09). March still differs by the documented cash-in-lieu folding from the
split work.

## Decisions

- **Correct the date on read, only for Plaid trades.** `investments/trade-date.ts`
  moves a posting date back one business day (two before 2024-05-28) over
  rule-based NYSE holidays. `toActivityRow` applies it only when `source === 'plaid'`
  and the type is `buy` / `sell`. Deposits, dividends, fees, splits and CSV / manual
  rows keep their dates. The stored row is not rewritten, so the Transactions page's
  Trades tab still shows the posting date (backlog).
- **Split legs first in a day.** Rows now carry trade dates, so the pre-split
  purchases Plaid posts on the split day are really the day before; the engine
  applies a day's split legs before its trades (`sideRank`: split −1, buys 0,
  sells 1).
- **The account is an active trading book.** Offered two readings: buy-and-hold
  (value growth leads) or active book (the period's result leads). The owner
  accepted the active-book pick. The period's **net result** (realized + income −
  fees) is the headline; value growth and unrealized stay as the supporting line
  and tiles.
- **Period-granular figures from the API.** `PortfolioFigures.daily`
  (`PortfolioDay`: date / realized / income / fees / trades) joins the earlier
  `symbols`; both merge across accounts in `combinePortfolios`. The web derives
  everything else in pure helpers (`netResult`, `resultHeadline`,
  `cumulativeDaily`, `calendarMonth`, `tradeQuality`).

## Approaches considered

1. **Shift the stored dates on sync** (rewrite `transactions.date` in the mapper).
   Rejected: it changes what the user sees in the ledger and the Trades tab against
   what the broker's own export shows, and a later Plaid change would need a data
   migration to undo.
2. **Shift on read in the engine input** (chosen). One place, reversible, only the
   investment views change, and the rule is testable in isolation.
3. **Ask Plaid for a trade date.** Not available: the investment transaction has a
   single `date`.

For the page: a buy-and-hold hero (value start → end) versus a trading-book hero
(net result with the P&L curve and calendar). Chosen the latter for this owner;
the buy-and-hold figures are still on the page one row down.

## What shipped

- API: `trade-date.ts` (+ tests), `toActivityRow` correction, `sideRank` order,
  `PortfolioFigures.daily`, a service test proving a Plaid BUY on Nov 25 / SELL on
  Dec 1 realizes in November.
- Web (`InvestingSection.tsx`): `ResultHero`, `PnlCurve`, `PnlCalendar` (Month
  view), `TradeQualityStrip`, `SymbolBars`; the live Unrealized tile reads
  "Unrealized P&L · today". Checked at 375 and 1440.
- Docs: CLAUDE.md `investments/` row and the web `app/projects/investing` row;
  BACKLOG "Investing dashboard (2026-12-10) follow-ups".

## Left to the builder / backlog

- Trades tab on the Transactions page shows the posting date.
- Per-position unrealized by period, mark-to-market days in the calendar.
- The trading project view does not carry the new panels yet.
- NYSE holidays only; a non-US broker would be off by a day around its own.
