# Cards: compact view, card chart, closed cards — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The selected card on /cards shows only what is known plus a 12-month spending + balance chart; any account can be marked closed (by hand, or confirmed after the bank stops listing it) and leaves every total while keeping its history.

**Architecture:** Closure is four nullable columns on `bank_accounts` with one pure helper module on each side. `GET /bank-accounts` hides closed accounts unless `?includeClosed=1`, so the web's net-worth math and pickers are safe by default; the Cards page reads closed cards through `/cards` and `/cards/debit`, which now carry the closure fields. Plaid's balance refresh becomes one `applyAccountList` step fed by the live `/accounts/balance/get` (Sync button) or the cached `/accounts/get` (webhook + daily sweep), and that step stamps / clears "missing from bank". A new `GET /cards/:accountId/activity` buckets the account's transactions by month and returns the daily balance snapshots; the web draws it with recharts and rebuilds `SelectedCardPanel` around pure `lib/cards/panel.ts` decisions.

**Tech Stack:** NestJS 11 + TypeORM (Postgres; sqlite in tests), Next.js 16 / React 19, recharts, motion, vaul `Sheet`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-cards-compact-view-closed-cards-design.md`

## Global Constraints

- Entities and migrations are imported explicitly (`config/entities.ts`, `migrations/index.ts`); `synchronize` is off; after the entity change run `npm run migration:generate -- BankAccountClosure`, add the class to `migrations/index.ts`, then `npm run migration:check` exits 0.
- Never spread a request body onto an entity; copy named fields.
- Every web figure comes from a tested pure module; recharts `<Tooltip>` uses `makeChartTheme(c).tooltip`; series colours from `useThemeColors()` (`c.orange` bars, `c.sky` line); `--color-primary` never a series.
- Text floor `text-fine`; one `.btn-gold` per view; `Sheet` for drawers; `StatTile` for figure tiles; in-page sticky `top-0`.
- Check every web task at 375 / 768 / 1440 with the `browse` skill (login as `ui-tester@example.com` / `UiTest!2026pass`, cookie jar in the scratchpad; see memory `ui-test-account`).
- Never log amounts, names, emails or tokens. Detection logs item id and account id only.
- Copy pinned by the spec: `MISSING_DAYS = 7`; "Did you close this card?"; "Yes, closed" / "Still open"; "Mark as closed"; "Its transactions, documents and history stay. It leaves your totals and the deck."; "You still owe $X on it. Cofre keeps syncing it and keeps it out of your totals."; "N details missing" / "1 detail missing"; "No activity in the last 12 months"; "Balance history since <Mon D>" / "No balance history yet"; "Closed <Mon YYYY> · by you" / "· reported by your bank"; "Closed cards (N)"; "1 card may be closed — review".
- Chart decision (settles the spec's "placed by date on a time axis"): recharts cannot mix a category axis (months) with a time axis in one `ComposedChart`, so the balance line is the **last snapshot inside each month** (and today's for the current month), one point per month on the same axis. Record as a ruling in the ledger when executing.
- Commit after every task; do not push.

## Review Focus

1. A Plaid account the owner left unticked in Plaid's update-mode selection: stamped missing once, "Still open" silences it until the bank lists it again; a later real disappearance asks again — test in Task 3 ("dismissed account is not stamped again; re-listing clears the dismissal").
2. A manual card marked closed with a balance owed: it stays out of net worth and utilization, the Cards fold shows it, Reopen brings it back with the same balance — test in Task 2 (`PATCH` round trip keeps `balance`) and Task 7 (`splitClosed` and `keyFigures` on a closed card).
3. A card with 12 months of charges but no snapshots at all (manual, never synced after 2026-12-02): bars draw, no line, caption "No balance history yet" — test in Task 7 (`activityCaption` with empty balances, `chartRows` yields `balance: null` for every month).
4. A brand-new card with no transactions and one snapshot: the endpoint zero-fills 12 months and the chart renders "No activity in the last 12 months" — test in Task 4 (`bucketMonths` with no rows → 12 zero months) and Task 7 (`activityCaption` → the no-activity branch when every `count` is 0).
5. Closing the card the deck currently shows: the deck selects the next open card and the fold grows by one; closing the **last** open card leaves the deck empty with the "No cards yet" box replaced by the fold — test in Task 7 (`nextSelectionAfterClose(deck, closedId)`), browser check in Task 9.

---

### Task 1: Closure columns, migration, pure helpers

**Files:**
- Modify: `apps/api/src/bank-accounts/bank-account.entity.ts`
- Create: `apps/api/src/bank-accounts/closure.ts`, `apps/api/src/bank-accounts/closure.test.ts`
- Create (generated): `apps/api/src/migrations/<ts>-BankAccountClosure.ts`; Modify: `apps/api/src/migrations/index.ts`, `apps/api/src/migrations/migrations.test.ts:84`

**Interfaces:**
- Produces: `BankAccount.closedOn: string | null` (`date`), `closedSource: 'manual' | 'bank' | null`, `missingFromBankSince: string | null` (`date`), `missingDismissedAt: Date | null` (`timestamp`, Postgres `timestamptz` not needed — follow the entity's `CreateDateColumn` type).
- Produces: `closure.ts` — `MISSING_DAYS = 7`; `type ClosedSource = 'manual' | 'bank'`; `isClosed(a: { closedOn: string | null }): boolean`; `closurePrompt(a: { provider: string; closedOn: string | null; missingFromBankSince: string | null }, today: string): boolean`; `validateClosedOn(value: unknown, today: string): string` (returns the ISO day; throws `BadRequestException` on a non-`YYYY-MM-DD` string, an invalid calendar day or a day after `today`); `daysBetween(fromIso: string, toIso: string): number`.

- [ ] **Step 1: Write the failing tests**

```ts
// closure.test.ts
describe('closure helpers', () => {
  it('isClosed reads closedOn', () => {
    expect(isClosed({ closedOn: null })).toBe(false);
    expect(isClosed({ closedOn: '2026-03-04' })).toBe(true);
  });
  it('prompts only a Plaid account missing for 7 days or more', () => {
    const base = { provider: 'plaid', closedOn: null, missingFromBankSince: '2026-12-09' };
    expect(closurePrompt(base, '2026-12-16')).toBe(true);
    expect(closurePrompt(base, '2026-12-15')).toBe(false);
    expect(closurePrompt({ ...base, provider: 'manual' }, '2026-12-16')).toBe(false);
    expect(closurePrompt({ ...base, closedOn: '2026-12-10' }, '2026-12-16')).toBe(false);
    expect(closurePrompt({ ...base, missingFromBankSince: null }, '2026-12-16')).toBe(false);
  });
  it('validateClosedOn accepts today and the past, refuses the future and junk', () => {
    expect(validateClosedOn('2026-12-16', '2026-12-16')).toBe('2026-12-16');
    expect(validateClosedOn('2026-02-28', '2026-12-16')).toBe('2026-02-28');
    expect(() => validateClosedOn('2026-12-17', '2026-12-16')).toThrow(BadRequestException);
    expect(() => validateClosedOn('2026-02-30', '2026-12-16')).toThrow(BadRequestException);
    expect(() => validateClosedOn('yesterday', '2026-12-16')).toThrow(BadRequestException);
    expect(() => validateClosedOn(42, '2026-12-16')).toThrow(BadRequestException);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --root apps/api src/bank-accounts/closure.test.ts`
Expected: FAIL — cannot find module `./closure`.

- [ ] **Step 3: Add the four columns to the entity and write `closure.ts`**

Entity: `@Column({ type: 'date', nullable: true }) closedOn: string | null;` `@Column({ type: 'varchar', length: 8, nullable: true }) closedSource: string | null;` `@Column({ type: 'date', nullable: true }) missingFromBankSince: string | null;` `@Column({ type: 'timestamp', nullable: true }) missingDismissedAt: Date | null;` with a comment block quoting the spec's meanings.

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run --root apps/api src/bank-accounts/closure.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Generate the migration and register it**

Run: `npm run migration:generate -- BankAccountClosure` then add `BankAccountClosure<ts>` to `apps/api/src/migrations/index.ts` in timestamp order. Open the generated file: it must contain exactly four `ALTER TABLE "bank_accounts" ADD` statements and nothing else; delete anything else it diffed and investigate why it was there.
Run: `npm run migration:check`
Expected: exit 0.

- [ ] **Step 6: Teach the adopt-a-synced-db case about the columns**

In `migrations.test.ts` next to the `users.lastSeenAt` drop (line 84) add four `ALTER TABLE "${SYNCED}"."bank_accounts" DROP COLUMN "<col>"` lines for `closedOn`, `closedSource`, `missingFromBankSince`, `missingDismissedAt`.
Run: `npx vitest run --root apps/api src/migrations`
Expected: PASS (2 tests; skips cleanly if Postgres is down — it is up locally).

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/bank-accounts/bank-account.entity.ts apps/api/src/bank-accounts/closure.ts apps/api/src/bank-accounts/closure.test.ts apps/api/src/migrations
git commit -m "feat(accounts): closure columns on bank_accounts + pure closure helpers"
```

---

### Task 2: Bank-accounts API — hide closed by default, close / reopen, still-open

**Files:**
- Modify: `apps/api/src/bank-accounts/bank-accounts.service.ts:39-75`, `apps/api/src/bank-accounts/bank-accounts.controller.ts`
- Create: `apps/api/src/bank-accounts/bank-accounts.closure.test.ts` (scaffold copied from `bank-accounts.default-cash.test.ts`)

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces: `findAllByUser(userId: string, opts: { includeClosed?: boolean } = {})` — default excludes rows with `closedOn !== null`; the returned objects carry the four columns. `setClosure(id: string, userId: string, body: unknown): Promise<BankAccount>` — body `{ closedOn: string | null; source?: 'manual' | 'bank' }`. `markStillOpen(id: string, userId: string): Promise<BankAccount>`. Routes: `GET /bank-accounts?includeClosed=1`, `PATCH /bank-accounts/:id/closure`, `POST /bank-accounts/:id/still-open`.

- [ ] **Step 1: Write the failing tests**

```ts
describe('account closure', () => {
  it('hides closed accounts unless asked', async () => {
    // seed: checking (open) + credit with closedOn '2026-03-04'
    expect((await service.findAllByUser(userId)).map((a) => a.accountName)).toEqual(['Checking']);
    expect((await service.findAllByUser(userId, { includeClosed: true })).length).toBe(2);
  });
  it('closes with a date and a default manual source, and reopens with null', async () => {
    const closed = await service.setClosure(creditId, userId, { closedOn: '2026-11-30' });
    expect(closed.closedOn).toBe('2026-11-30'); expect(closed.closedSource).toBe('manual'); expect(Number(closed.balance)).toBe(420.5);
    const open = await service.setClosure(creditId, userId, { closedOn: null });
    expect(open.closedOn).toBeNull(); expect(open.closedSource).toBeNull(); expect(open.missingFromBankSince).toBeNull();
  });
  it("'bank' source is only accepted when the bank stopped listing it", async () => {
    await expect(service.setClosure(creditId, userId, { closedOn: '2026-11-30', source: 'bank' })).rejects.toBeInstanceOf(BadRequestException);
    await repo.update(creditId, { missingFromBankSince: '2026-11-30' });
    const closed = await service.setClosure(creditId, userId, { closedOn: '2026-11-30', source: 'bank' });
    expect(closed.closedSource).toBe('bank'); expect(closed.missingFromBankSince).toBeNull();
  });
  it('refuses a future date and another user\'s account', async () => {
    await expect(service.setClosure(creditId, userId, { closedOn: '2999-01-01' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setClosure(creditId, 'someone-else', { closedOn: '2026-11-30' })).rejects.toBeInstanceOf(NotFoundException);
  });
  it('still-open clears the stamp and records the dismissal', async () => {
    await repo.update(creditId, { missingFromBankSince: '2026-11-30' });
    const a = await service.markStillOpen(creditId, userId);
    expect(a.missingFromBankSince).toBeNull(); expect(a.missingDismissedAt).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --root apps/api src/bank-accounts/bank-accounts.closure.test.ts`
Expected: FAIL — `setClosure is not a function` / the first test gets 2 accounts.

- [ ] **Step 3: Implement**

`findAllByUser`: add the `opts` parameter; filter `accounts = accounts.filter((a) => includeClosed || a.closedOn === null)` after the default-cash seeding (the seeding check still looks at every row, so a user whose only account is closed does not get a second cash account). `setClosure`: load by id, 404 unless `account.userId === userId`; `closedOn === null` → clear the three fields; else `validateClosedOn(body.closedOn, todayIso())`, `source` must be `'manual'` (default) or `'bank'` (400 unless `missingFromBankSince` is set), set `closedOn`, `closedSource`, clear `missingFromBankSince`; save. `markStillOpen`: 404 rule, clear `missingFromBankSince`, set `missingDismissedAt = new Date()`, save. Controller: `@Get() list(@Request() req, @Query('includeClosed') includeClosed?: string)` → `{ includeClosed: includeClosed === '1' || includeClosed === 'true' }`; `@Patch(':id/closure')` and `@Post(':id/still-open')` (`@HttpCode(200)`).

- [ ] **Step 4: Run to verify it passes, then the module's suite**

Run: `npx vitest run --root apps/api src/bank-accounts src/net-worth-goal src/ai-agent`
Expected: PASS (the net-worth and Ask Cofre suites still pass: they call `findAllByUser(userId)` and now get open accounts only, which is the spec).

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/bank-accounts
git commit -m "feat(accounts): close / reopen an account, still-open, closed hidden from GET /bank-accounts by default"
```

---

### Task 3: Plaid — one account-list step, missing-account detection on every path

**Files:**
- Create: `apps/api/src/plaid/missing-accounts.ts`, `apps/api/src/plaid/missing-accounts.test.ts`, `apps/api/src/plaid/plaid.service.missing-accounts.test.ts` (scaffold from `plaid.service.add-accounts.test.ts`, whose `makeService` stubs `accountsBalanceGet`; add `accountsGet` to the stub)
- Modify: `apps/api/src/plaid/plaid.service.ts:311-325, 333-356, 413-440, 441-451`

**Interfaces:**
- Consumes: `BankAccount` closure columns (Task 1).
- Produces: `missing-accounts.ts` — `detectMissing(known: BankAccount[], listedIds: Set<string>, today: string): { stamp: BankAccount[]; clear: BankAccount[] }` (pure: `stamp` = open rows with a `plaidAccountId` not in `listedIds`, `missingFromBankSince === null` and `missingDismissedAt === null`; `clear` = rows in `listedIds` with `missingFromBankSince !== null || missingDismissedAt !== null`; closed rows never in `stamp`; when `listedIds` is empty both arrays are empty). `PlaidService.applyAccountList(item, accounts: PlaidAccountLike[], opts: { adopt: boolean }): Promise<BankAccount[]>` (private; `PlaidAccountLike` = the fields `accountFromPlaid` reads), `refreshBalances(item, token, opts)` = live balances → `applyAccountList`, `refreshAccountList(item, token)` = `accountsGet` → `applyAccountList({ adopt: false })`; `syncByExternalItemId` calls `refreshAccountList` after `runSync`; `resyncItemFromScratch` calls `refreshBalances(item, token, { adopt: false })` instead of its own loop.

- [ ] **Step 1: Write the failing pure tests**

```ts
describe('detectMissing', () => {
  const open = (id: string, extra = {}) => ({ plaidAccountId: id, closedOn: null, missingFromBankSince: null, missingDismissedAt: null, ...extra }) as BankAccount;
  it('stamps an open account the bank no longer lists and leaves listed ones alone', () => {
    const r = detectMissing([open('a'), open('b')], new Set(['a']), '2026-12-16');
    expect(r.stamp.map((x) => x.plaidAccountId)).toEqual(['b']); expect(r.clear).toEqual([]);
  });
  it('never stamps a closed or dismissed account, nor one already stamped', () => {
    const r = detectMissing([open('c', { closedOn: '2026-01-01' }), open('d', { missingDismissedAt: new Date() }), open('e', { missingFromBankSince: '2026-12-01' })], new Set(), '2026-12-16');
    expect(r.stamp).toEqual([]);
  });
  it('clears stamp and dismissal when the bank lists the account again', () => {
    const r = detectMissing([open('f', { missingFromBankSince: '2026-12-01', missingDismissedAt: new Date() })], new Set(['f']), '2026-12-16');
    expect(r.clear.map((x) => x.plaidAccountId)).toEqual(['f']);
  });
  it('does nothing on an empty list', () => {
    expect(detectMissing([open('g')], new Set(), '2026-12-16')).toEqual({ stamp: [], clear: [] });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --root apps/api src/plaid/missing-accounts.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `detectMissing`; run to verify it passes**

Run: `npx vitest run --root apps/api src/plaid/missing-accounts.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 4: Write the failing service tests**

```ts
describe('PlaidService missing-account detection', () => {
  it('syncItem stamps missingFromBankSince on an account the live balance list lacks', async () => { /* seed item with checking + credit rows; stub accountsBalanceGet → only checking; syncItem; credit.missingFromBankSince === today, checking null */ });
  it('a later sync that lists it again clears the stamp and the dismissal', async () => { /* stamp + dismiss by hand, stub lists both, syncItem → both null */ });
  it('a dismissed account is not stamped again while still missing', async () => { /* missingDismissedAt set, missingFromBankSince null, stub lacks it, syncItem → still null */ });
  it('a closed account keeps getting its balance and is never stamped', async () => { /* credit.closedOn set, stub lists it with current 12.34 → balance 12.34, missingFromBankSince null; stub lacks it on a second sync → still null */ });
  it('an empty or failed balance response stamps nothing', async () => { /* stub returns { accounts: [] } → nothing stamped; stub throws → syncItem rejects, nothing stamped */ });
  it('the webhook path reads /accounts/get and detects too', async () => { /* stub accountsGet → only checking; syncByExternalItemId(item.itemId) → credit stamped; balance from accountsGet written */ });
  it('resyncItemFromScratch goes through the same step', async () => { /* stub accountsBalanceGet lacks credit → stamped after resync */ });
});
```

- [ ] **Step 5: Run to verify it fails**

Run: `npx vitest run --root apps/api src/plaid/plaid.service.missing-accounts.test.ts`
Expected: FAIL — `missingFromBankSince` stays null / `accountsGet` never called.

- [ ] **Step 6: Implement**

Extract the body of `refreshBalances` into `applyAccountList(item, accounts, opts)`: the existing loop (balance write, last4 backfill, adopt), then `detectMissing(known, new Set(accounts.map((a) => a.account_id)), todayKey())` → save `stamp` rows with `missingFromBankSince = today` (log `Account <id> missing from bank list on item <id>`) and `clear` rows with both fields null; then `this.balances?.record(refreshed)`. Closed rows stay in the loop (balance + snapshot) — only `detectMissing` excludes them. `refreshBalances` = `accountsBalanceGet` → `applyAccountList`. `refreshAccountList` = `accountsGet` → `applyAccountList({ adopt: false })`; the webhook path wraps it in try/catch that logs the Plaid error code only (a webhook sync must still succeed when the account list call fails). `resyncItemFromScratch` replaces its loop with `await this.refreshBalances(item, accessToken, { adopt: false })`. `todayKey` is the one `balance-history.service.ts` already uses — export it from there or from `common/dates`.

- [ ] **Step 7: Run to verify it passes, then the Plaid suite**

Run: `npx vitest run --root apps/api src/plaid`
Expected: PASS (every existing Plaid test still green: `add-accounts`, `resync`, `sweep`, `institution-cap`).

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/plaid apps/api/src/bank-accounts/balance-history.service.ts
git commit -m "feat(plaid): detect accounts the bank stopped listing on every sync path; one applyAccountList step"
```

---

### Task 4: Cards API — closure fields on the views, per-card activity endpoint

**Files:**
- Modify: `apps/api/src/cards/card-types.ts` (CardView, DebitView), `apps/api/src/cards/credit-cards.service.ts:44-100, 213-240`, `apps/api/src/cards/cards.controller.ts`
- Create: `apps/api/src/cards/activity.ts`, `apps/api/src/cards/activity.test.ts`; extend `apps/api/src/cards/credit-cards.debit.test.ts` (sqlite scaffold with transactions) with the endpoint cases

**Interfaces:**
- Consumes: closure columns.
- Produces: `CardView` and `DebitView` gain `closedOn: string | null; closedSource: 'manual' | 'bank' | null; missingFromBankSince: string | null`. `activity.ts`: `interface CardMonth { month: string; spent: number; paid: number; count: number }`; `interface CardActivity { accountId: string; from: string; to: string; months: CardMonth[]; balances: { date: string; balance: number }[]; creditLimit: number | null }`; `monthKeys(from: string, to: string): string[]` (inclusive `YYYY-MM` list); `rangeFor(today: string, months: number): { from: string; to: string }` (`from` = first day of the month `months − 1` months before today's month, `to` = today); `bucketMonths(rows: { date: string; amount: number }[], keys: string[], kind: 'credit' | 'checking'): CardMonth[]` — credit: `amount < 0` → `spent += |amount|`, `amount > 0` → `paid += amount` (the stored sign: charges negative, payments positive); checking: same signs (outflow negative = spent, inflow positive = paid); every key present, zero-filled, rounded to cents. `CreditCardsService.activityFor(userId: string, accountId: string, months: number, today: string = todayIso()): Promise<CardActivity>` — 404 unless the account is the caller's and `credit` or `checking`; `months` clamped 1..24; rows = non-split-parent transactions on the account in `[from, to]` (checking rows pass `isCashFlowTx` like the debit tile; credit rows all count); balances from `AccountBalanceSnapshot` in range ascending, `Math.abs(balance)` for credit. Route `GET /cards/:accountId/activity?months=12`.

- [ ] **Step 1: Write the failing pure tests**

```ts
describe('card activity buckets', () => {
  it('monthKeys lists every month inclusive', () => { expect(monthKeys('2026-01-01', '2026-03-15')).toEqual(['2026-01', '2026-02', '2026-03']); });
  it('rangeFor covers 12 calendar months ending today', () => { expect(rangeFor('2026-12-16', 12)).toEqual({ from: '2026-01-01', to: '2026-12-16' }); });
  it('credit: charges are spent, payments are paid, months zero-filled', () => {
    const m = bucketMonths([{ date: '2026-11-03', amount: -40.25 }, { date: '2026-11-20', amount: 100 }, { date: '2026-12-01', amount: -9.99 }], ['2026-10', '2026-11', '2026-12'], 'credit');
    expect(m).toEqual([{ month: '2026-10', spent: 0, paid: 0, count: 0 }, { month: '2026-11', spent: 40.25, paid: 100, count: 2 }, { month: '2026-12', spent: 9.99, paid: 0, count: 1 }]);
  });
  it('no rows → every month zero', () => { expect(bucketMonths([], monthKeys('2026-01-01', '2026-12-16'), 'credit').every((x) => x.count === 0)).toBe(true); expect(bucketMonths([], monthKeys('2026-01-01', '2026-12-16'), 'credit')).toHaveLength(12); });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run --root apps/api src/cards/activity.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `activity.ts`; verify it passes**

Run: `npx vitest run --root apps/api src/cards/activity.test.ts` → PASS (4 tests).

- [ ] **Step 4: Write the failing service tests (in `credit-cards.debit.test.ts`, which already seeds accounts + transactions on sqlite; add `AccountBalanceSnapshot` to its entity list)**

```ts
describe('GET /cards/:id/activity', () => {
  it('buckets a credit card and returns its snapshots and limit', async () => { /* seed 3 charges + 1 payment across two months, 2 snapshots → months zero-filled to 12, balances length 2 (abs), creditLimit from the detail */ });
  it('a checking account skips rows the cash-flow rule excludes', async () => { /* a transfer-category row is not counted */ });
  it('404 on another user\'s account, a savings account, or an unknown id', async () => {});
  it('listForUser and listDebitForUser carry closedOn / closedSource / missingFromBankSince', async () => { /* close one card by repo.update → view.closedOn === '2026-03-04' */ });
});
```

- [ ] **Step 5: Run to verify it fails** — `activityFor is not a function`; views lack `closedOn`.

- [ ] **Step 6: Implement** `toView` + the debit mapper additions, `activityFor` (inject `Repository<AccountBalanceSnapshot>` as an `@Optional()` trailing constructor param so the older hand-built tests keep working; without it `balances: []`), the controller route (`@Get(':accountId/activity')` placed **before** `@Patch(':accountId')`; `@Query('months')` parsed with `Number`, default 12).

- [ ] **Step 7: Run to verify it passes, then the cards suite**

Run: `npx vitest run --root apps/api src/cards src/ai-agent` → PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/api/src/cards
git commit -m "feat(cards): closure fields on card views; GET /cards/:id/activity — months of spent / paid + balance snapshots"
```

---

### Task 5: Ask Cofre knows closed accounts

**Files:**
- Modify: `apps/api/src/ai-agent/ai-snapshot.ts:12-20, 49-51`, `apps/api/src/ai-agent/ai-read-tools.service.ts:181-210, 244-247`, `apps/api/src/ai-agent/ai-chat.service.ts` (system prompt + `get_accounts` description)
- Test: `apps/api/src/ai-agent/ai-snapshot.test.ts`, `apps/api/src/ai-agent/ai-read-tools.service.test.ts`

**Interfaces:**
- Consumes: `findAllByUser(userId, { includeClosed: true })`, `isClosed`.
- Produces: `SnapshotInput.closedAccounts: { name: string; closedOn: string }[]` (default `[]`); snapshot line `Closed: <name> (<Mon YYYY>); …` after the Accounts line, only when non-empty. `getAccounts` returns `{ open: [...today's shape], closed: [{ id, name, type, closedOn, source }] }`.

- [ ] **Step 1: Write the failing tests** — snapshot: `buildSnapshot({ …, closedAccounts: [{ name: 'Cash Back Visa', closedOn: '2026-04-15' }] })` contains `Closed: Cash Back Visa (Apr 2026)` and the Accounts line does not name it; read tools: `getAccounts` with one closed account → `closed` has it, `open` does not.
- [ ] **Step 2: Run** `npx vitest run --root apps/api src/ai-agent` → FAIL on the new cases.
- [ ] **Step 3: Implement**; `getSnapshot` requests `includeClosed: true` once and splits with `isClosed`. Prompt sentence (stable prompt text, before the cache breakpoint): "A closed card's past spending still counts in spending history; its balance and limit no longer count toward utilization or net worth." `get_accounts` description: "List the user's open bank accounts and balances, plus any accounts they closed (with the close date)."
- [ ] **Step 4: Run** `npx vitest run --root apps/api src/ai-agent` → PASS.
- [ ] **Step 5: Commit** `git commit -am "feat(ai): Ask Cofre sees closed accounts separately"` (stage the three files explicitly).

---

### Task 6: Demo — a third, closed card

**Files:**
- Modify: `apps/api/src/demo/demo-seed.ts:16-19, 94-102, ~200-260`, `apps/api/src/demo/demo.service.ts:222-228`, `apps/api/src/demo/demo.service.test.ts:74`

**Interfaces:**
- Produces: `DemoAccount.closedOn?: string` (ISO day) and `closedSource?: 'manual'`; account `{ key: 'cashback', bankName: 'Capital One', accountName: 'Cash Back Visa', accountType: 'credit', openingBalance: 0, balance: 0, color: '#D03027', last4: '4410', liability: true, closedOn: ymd(year, 4, 15), closedSource: 'manual' }`; the service copies `closedOn` / `closedSource` when present.

- [ ] **Step 1: Failing test** — in `demo.service.test.ts` change the account count to 8 and add: the account named `Cash Back Visa` has `closedOn` ending `-04-15` and `closedSource === 'manual'`; its newest transaction is dated on or before `closedOn`; `generateDemoData` yields between 25 and 60 rows on `cashback`, all dated `<= closedOn` and the sum of its amounts is 0 (paid off at close).
- [ ] **Step 2: Run** `npx vitest run --root apps/api src/demo` → FAIL (7 ≠ 8).
- [ ] **Step 3: Implement** the account, a monthly generator for months 1..4 of the seed year (groceries / gas / dining charges, one payment per month equal to that month's charges), and the service copy. No card details, no terms.
- [ ] **Step 4: Run** `npx vitest run --root apps/api src/demo` → PASS.
- [ ] **Step 5: Commit** `git add apps/api/src/demo && git commit -m "feat(demo): a closed Cash Back Visa so visitors see the closed-cards fold"`.

---

### Task 7: Web pure modules — types mirror, closure, deck split, panel decisions, activity rows, notices

**Files:**
- Modify: `apps/web/src/lib/cards/types.ts`, `apps/web/src/lib/cards/deck.ts`, `apps/web/src/lib/cards/card-notice.ts`, `apps/web/src/lib/dashboard/types.ts:7-10` (`BankAccount` gains `closedOn?: string | null`, `provider?: string`)
- Create: `apps/web/src/lib/accounts/closure.ts` + test, `apps/web/src/lib/cards/panel.ts` + test, `apps/web/src/lib/cards/activity.ts` + test; extend `deck.test.ts`, `card-notice.test.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `CardView` / `DebitView` + the three closure fields; `CardMonth`, `CardActivity` (mirrors of Task 4).
  - `lib/accounts/closure.ts`: `isClosed`, `closurePrompt`, `MISSING_DAYS` (same contracts as the API), `closedLabel(closedOn: string, source: 'manual' | 'bank' | null): string` → `Closed Mar 2026 · by you` / `Closed Mar 2026 · reported by your bank`; `stillOweLine(balance: number): string | null` → `You still owe $420.50 on it. Cofre keeps syncing it and keeps it out of your totals.` or null at 0.
  - `deck.ts`: `splitClosed(cards: CardView[], debit: DebitView[]): { open: { cards: CardView[]; debit: DebitView[] }; closed: DeckEntry[] }`; `nextSelectionAfterClose(deck: DeckEntry[], closedId: string): string | null` (the entry after it, else the one before, else null).
  - `panel.ts`: `type KeyFigure = { id: 'balance' | 'available' | 'due' | 'rewards' | 'spent'; label: string; value: number | null; text?: string; tone?: 'green' }`; `keyFigures(entry: DeckEntry): KeyFigure[]` (credit: Balance, Available (`value: null` → caller renders "Add a limit"), Next payment (`text` = `Dec 20 · $35.00 min` / `Dec 20` / `$35.00 min`, value null when neither), Rewards only when non-null; a closed credit card drops Available and Next payment; debit: Balance + Spent this month); `type Fact = { label: string; text: string }`; `knownFacts(card: CardView): Fact[]` in the spec's order with the spec's texts (`Purchase APR 24.74%`, `Promo APR 0% until Mar 4, 2027`, `Statement $412.00 · Nov 28`, `Last payment $200.00 · Nov 20`); `missingSummary(card: CardView): { count: number; label: string } | null` over {limit, purchase APR, due date}; `termsOpenByDefault(card: CardView): boolean` (terms or `documents.count > 0`).
  - `activity.ts`: `type ChartRow = { month: string; label: string; spent: number; paid: number; balance: number | null }`; `chartRows(a: CardActivity, today: string): ChartRow[]` (label `Jan`…; balance = last snapshot dated inside the month, today's snapshot for the current month when present, else null); `activityTotals(months: CardMonth[]): { spent: number; paid: number; count: number }`; `activityCaption(a: CardActivity, today: string): string | null` → `No activity in the last 12 months` when `count === 0`; `No balance history yet` when `balances` is empty; `Balance history since Dec 2` when the first snapshot is after `from`; null otherwise; `utilizationMark(creditLimit: number | null): number | null` = `limit × 0.3`.
  - `card-notice.ts`: `CardNotice.kind` gains `'maybe_closed' | 'closed'`; `cardNotice` returns `maybe_closed` first when `closurePrompt(card, today)` (message `Your bank stopped listing this card on Dec 9. Did you close it?`) and `closed` for a closed card (message `closedLabel(...)`, no action), before every other kind.

- [ ] **Step 1: Write the failing tests** (one file each; the key cases):

```ts
// closure.test.ts
expect(closedLabel('2026-03-04', 'manual')).toBe('Closed Mar 2026 · by you');
expect(closedLabel('2026-03-04', 'bank')).toBe('Closed Mar 2026 · reported by your bank');
expect(stillOweLine(420.5)).toBe('You still owe $420.50 on it. Cofre keeps syncing it and keeps it out of your totals.');
expect(stillOweLine(0)).toBeNull();
// deck.test.ts
it('splitClosed keeps closed cards out of the deck and lists them as entries', …);
it('nextSelectionAfterClose picks the next card, then the previous, then null', …);
// panel.test.ts
it('keyFigures: credit with limit → Balance, Available, Next payment, Rewards hidden when null', …);
it('keyFigures: due text combines date and minimum', () => expect(keyFigures(entry).find((f) => f.id === 'due')!.text).toBe('Dec 20 · $35.00 min'));
it('keyFigures: a closed card shows Balance only', …);
it('knownFacts lists only known values in order', () => expect(knownFacts(card).map((f) => f.text)).toEqual(['Purchase APR 24.74%', 'Statement $412.00 · Nov 28']));
it('missingSummary counts limit, purchase APR, due date', () => { expect(missingSummary(bare)).toEqual({ count: 3, label: '3 details missing' }); expect(missingSummary(oneMissing).label).toBe('1 detail missing'); expect(missingSummary(full)).toBeNull(); });
// activity.test.ts
it('chartRows takes the last snapshot of each month and null where none', …);
it('activityTotals sums', …);
it('activityCaption: no activity / no history / history since / null', …);
// card-notice.test.ts
it('maybe_closed wins over add_details after 7 missing days', …);
it('closed card reads its closed label', …);
```

- [ ] **Step 2: Run** `npx vitest run --root apps/web src/lib/cards src/lib/accounts` → FAIL on every new case.
- [ ] **Step 3: Implement** the modules above. `shortDay` / `longDate` for the labels come from `lib/cards/terms.ts`; `fmt` from `app/(app)/debts/format`.
- [ ] **Step 4: Run** `npx vitest run --root apps/web src/lib/cards src/lib/accounts` → PASS; `npx tsc -p apps/web/tsconfig.json --noEmit 2>&1 | grep -v "\.next/types\|ChatMarkdown.test"` → no output.
- [ ] **Step 5: Commit** `git add apps/web/src/lib && git commit -m "feat(cards): web helpers — closure labels, deck split, compact panel decisions, chart rows, closed notices"`.

---

### Task 8: Web — the card chart and the compact panel

**Files:**
- Create: `apps/web/src/app/(app)/cards/components/CardActivityChart.tsx`, `apps/web/src/app/(app)/cards/components/CardMenu.tsx`
- Rewrite: `apps/web/src/app/(app)/cards/components/SelectedCardPanel.tsx`
- Modify: `apps/web/src/app/(app)/cards/page.tsx` (remove the Utilization-trend `ComingSoonPanel`; the lower grid becomes `lg:grid-cols-2`)

**Interfaces:**
- Consumes: Task 7 helpers; `useApi<CardActivity>(`/cards/${id}/activity?months=12`, EMPTY)`; `makeChartTheme`, `useThemeColors`, `ChartTooltipContent` through the theme; `PanelSkeleton`.
- Produces: `CardActivityChart({ accountId, kind: 'credit' | 'debit', creditLimit, today })` (`data-testid="card-activity"`; header "Last 12 months" + `Spent $X · Paid $Y`; `Show payments` toggle as a `StretchTabs` xs strip `Spending | Spending + payments`, default first; 160px tall below `sm`, 200px from `sm`; a dashed `ReferenceLine` at `utilizationMark(limit)` labelled `30%` on the balance axis; the caption from `activityCaption`). When `activityCaption` returns `No activity in the last 12 months` the chart area is replaced by that one line; while loading it shows `PanelSkeleton skeleton="chart"`. `CardMenu({ items })` — the ⋯ button whose menu is a fixed portal placed by `placeMenu` (reuse from `lib/ui/menuPlacement.ts`), items `{ label, onClick, tone?: 'rose' }`; `SelectedCardPanel` new props: `onClose: (entry: DeckEntry) => void`, `onReopen: (entry: DeckEntry) => void`, `onStillOpen: (card: CardView) => void`, `onConfirmClosed: (card: CardView) => void`; layout per spec §3 — header row (name, last4, pills: CREDIT/DEBIT, OVERDUE, CLOSED; `Edit details` small neutral button; `CardMenu` with Mark as closed / Reopen), key-figure row (`grid grid-cols-2 sm:grid-cols-4`, values 22px via `Money`), the limit bar with `3% of $13,400`, the chart, the facts line (`knownFacts` joined with ` · `, `break-words`), the notice line (one line; `maybe_closed` carries the two inline buttons **Yes, closed** / **Still open**), the missing line (`missingSummary` label + the action as a text link `Add details` / `Enable card details` — no full-width `.btn-gold`), then two folds: `Terms & documents` (TermsBlock, open per `termsOpenByDefault`) and `Recent activity`.

- [ ] **Step 1: Build** the three components. The chart's `ComposedChart` data = `chartRows`; `<Bar dataKey="spent" fill={c.orange} maxBarSize={22} radius={[3,3,0,0]} />`, `<Bar dataKey="paid" fill={c.green} …/>` only when the toggle is on, `<Line type="monotone" dataKey="balance" stroke={c.sky} connectNulls={false} dot={false} yAxisId="right" />`, left `YAxis` money, right `YAxis` money `orientation="right"` hidden below `sm` (`hide` prop via `useNarrowScreen`), `<Tooltip {...theme.tooltip} formatter=…>` naming `Spent`, `Paid`, `Balance`. No change to the deck.
- [ ] **Step 2: Type-check** `npx tsc -p apps/web/tsconfig.json --noEmit 2>&1 | grep -v "\.next/types\|ChatMarkdown.test"` → no output.
- [ ] **Step 3: Browser check** (API rebuilt with `npm run build:api` and restarted; `npm run dev:web` running): at 1440 the first credit card's panel is under 480px tall (`document.querySelector('[data-testid="selected-card"]').getBoundingClientRect().height`); the chart renders bars for months with rows and the caption reads `No balance history yet` or `Balance history since …`; the facts line shows only known values; the missing line reads `N details missing — Add details`; at 768 and 375 the key figures go 2-up and the chart is 160px with no right axis. Screenshots to the scratchpad only.
- [ ] **Step 4: Run** `npm run test:dashboard` → PASS.
- [ ] **Step 5: Commit** `git add "apps/web/src/app/(app)/cards" && git commit -m "feat(cards): compact selected-card panel with a 12-month spending + balance chart"`.

---

### Task 9: Web — closed cards on the Cards page

**Files:**
- Create: `apps/web/src/components/accounts/CloseAccountSheet.tsx`, `apps/web/src/app/(app)/cards/components/ClosedCardsFold.tsx`
- Modify: `apps/web/src/app/(app)/cards/page.tsx`, `SelectedCardPanel.tsx` (wire the four handlers)

**Interfaces:**
- Consumes: `splitClosed`, `nextSelectionAfterClose`, `closedLabel`, `stillOweLine`, `closurePrompt`; `PATCH /bank-accounts/:id/closure`, `POST /bank-accounts/:id/still-open`.
- Produces: `CloseAccountSheet({ open, accountName, balance, defaultDate, today, onCancel, onConfirm(closedOn: string) })` (`data-testid="close-account"`; title `Mark as closed`; date input default `defaultDate` max `today`; the spec's two sentences, the owe line when `balance > 0`; confirm `.btn-gold` `Mark as closed`, `data-testid="close-account-confirm"`). `ClosedCardsFold({ entries: DeckEntry[], selectedId, onView(id) })` (`data-testid="closed-cards"`; header `Closed cards (N)`, folded by default, one slim row per entry: type icon chip in the entry's accent, name ·· last4, bank, `closedLabel`, **View**). Page: `const { open, closed } = splitClosed(cards, debit)`; deck from `open`; `TotalUtilization`, `StatTiles`, `StrategyPanel`, `deckSubtitle` get `open.cards`; selecting a closed card sets `selectedId` to it and the panel renders it with the CLOSED pill (the deck keeps its own index); the banner `1 card may be closed — review` (`data-testid="maybe-closed-banner"`, amber, above the deck) when any open card has `closurePrompt` true, clicking selects the first such card; handlers: `closeCard(entry, closedOn, source)` → PATCH then `load()` + `setSelectedId(nextSelectionAfterClose(deck, entry.id))`; `reopen(entry)` → PATCH `{ closedOn: null }` then `load()`; `stillOpen(card)` → POST then `load()`; `confirmClosed(card)` opens the sheet pre-filled with `missingFromBankSince` and PATCHes with `source: 'bank'`. The "No cards yet" box shows only when `deck.length === 0 && closed.length === 0`; with closed cards only, the fold shows alone.

- [ ] **Step 1: Build** the two components and wire the page.
- [ ] **Step 2: Type-check** as in Task 8.
- [ ] **Step 3: Browser check** at 1440 / 768 / 375 on ui-tester: ⋯ → Mark as closed → sheet → confirm → the card leaves the deck, `Closed cards (1)` appears, the subtitle and utilization drop it; open the fold → View → the panel shows the CLOSED pill and the chart; ⋯ → Reopen → back in the deck. Then `psql`: set `missingFromBankSince = today − 8 days` on one of ui-tester's Plaid credit accounts → reload → banner + notice with Yes, closed / Still open → Still open clears it (`missingDismissedAt` set in the DB); set it again and choose Yes, closed → the sheet pre-fills the date, confirm → closed with `closedSource = 'bank'`. Leave ui-tester with every card open and the two stamps cleared.
- [ ] **Step 4: Run** `npm run test:dashboard` → PASS.
- [ ] **Step 5: Commit** `git add apps/web/src && git commit -m "feat(cards): closed cards — fold under the deck, mark as closed / reopen, did-you-close-it prompt"`.

---

### Task 10: Web — Settings, Transactions and Reports know closed accounts

**Files:**
- Modify: `apps/web/src/app/(app)/settings/page.tsx` (every `fetch(`${API}/bank-accounts`)` that fills the accounts list → `?includeClosed=1`; `bankGroups` splits `list` into open / closed; the closed ones render after the open rows under a `text-fine` `Closed` sub-header, greyed (`opacity-60`), with `closedLabel` in place of the type + last-4 line and **Reopen** in the icon cluster; open rows gain a **Mark as closed** icon button (reuse `CloseAccountSheet`); the bank header count reads `3 accounts · 1 closed`; the summary strip totals skip closed; the phone expanded chips gain the same two actions; a flagged account's row shows the `maybe_closed` line with Yes, closed / Still open), `apps/web/src/app/(app)/transactions/page.tsx:432` (`useApi('/bank-accounts?includeClosed=1')`; option label `${a.bankName} · ${a.accountName}${a.closedOn ? ' (closed)' : ''}`), `apps/web/src/hooks/useReportsData.ts:32` (same key and label where the account filter renders).
- Test: `apps/web/src/lib/settings/bankGroups.ts` — extract the grouping memo into a pure `groupAccountsByBank(accounts)` returning `{ bankName, open, closed, … }` with a test (`bankGroups.test.ts`: a closed account lands in `closed`, the header count string).

- [ ] **Step 1: Failing test** for `groupAccountsByBank` (count label `3 accounts · 1 closed`, `closed` list, totals skip closed).
- [ ] **Step 2: Run** `npx vitest run --root apps/web src/lib/settings` → FAIL.
- [ ] **Step 3: Implement** and wire the three pages.
- [ ] **Step 4: Browser check** at 1440 / 768 / 375: Settings → Bank Accounts shows the closed sub-group and the actions; Transactions' account select lists the closed card with `(closed)`; the dashboard net-worth card and Goals do not count a closed card (close one in Settings, check the dashboard figure drops by its balance, reopen).
- [ ] **Step 5: Run** `npm run test:dashboard` → PASS.
- [ ] **Step 6: Commit** `git add apps/web/src && git commit -m "feat(accounts): closed accounts in Settings, Transactions and Reports filters"`.

---

### Task 11: Documentation

**Files:**
- Modify: `CLAUDE.md` (`bank-accounts/` row: closure columns, routes, default exclusion; `plaid/` row: `applyAccountList`, detection on every path, `/accounts/get` on webhooks; `cards/` row: activity endpoint; `app/cards/` row: compact panel, chart, closed cards; `ai-agent/` row: closed accounts), `docs/BACKLOG.md` (shipped paragraph; follow-ups: closing checking / savings from their own pages, a closed card's balance paydown reminder, per-day balance line once snapshots are dense), the spec status line → `shipped 2026-12-16 (plan docs/superpowers/plans/2026-12-16-cards-compact-view-closed-cards.md)`.

- [ ] **Step 1: Write the rows and the backlog entries.**
- [ ] **Step 2: Run both suites** — `npm run test:api` and `npm run test:dashboard` serially (not beside a build) → PASS; `npm run build:api` → ok.
- [ ] **Step 3: Commit** `git add CLAUDE.md docs && git commit -m "docs(cards): compact view, card chart, closed cards shipped"`.
