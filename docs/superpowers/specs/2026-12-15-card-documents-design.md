# Card documents — design (stage one of "the advisor knows my cards")

Date: 2026-12-15. Status: shipped 2026-12-15 (stage one; plan `docs/superpowers/plans/2026-12-15-card-documents.md`). Plan gating and demo seed decided in review.

## Intent and why

When a credit card arrives, the envelope holds everything the issuer will ever
tell the owner about it: the intro APR and the day it ends, the go-to rates,
every fee, the rewards structure with its caps and exclusions, the benefits
and the credit score the bank priced the card on. Today Cofre keeps none of
it. Plaid Liabilities gives the current APRs, limit and statement; the owner
can type a promo end date. Ask Cofre is told, in its system prompt, that it
does not know any card's rewards or fees and must never claim one card earns
more.

The owner wants to upload that envelope once, keep it, and have Ask Cofre use
it: "which card for groceries this month", "what does a cash advance cost me",
"my 0% ends when, and what should I do before then", and later (stage two)
"should I replace this card or add one, given how I spend". This document is
stage one: documents and the owner's own cards. Stage two (the market catalog
and the replace / add advice) is a separate design that reuses the terms
schema defined here.

Builds on the credit card expert design
(`2026-10-15-credit-card-expert-design.md`): phase 1 shipped; this is the
"offer analysis" extraction turned toward cards the owner already holds, with
the file kept.

## Goals

- A PDF (or image) of a card's mailer, agreement, rewards rules or score
  letter can be attached to a credit card from the Cards page and is kept.
- The owner can open any stored document later, from the card.
- Claude extracts a fixed set of **terms** from it once, into a structured,
  tested shape; the owner confirms before anything is written.
- Ask Cofre reads the terms (not the PDF) on every turn it needs them, and can
  read a condensed **digest** of a document on demand for questions the terms
  do not cover.
- The advisor math that only needs the owner's own cards: best card for a
  spend category, promo and fee deadlines, cap headroom, what a cash advance /
  foreign purchase / late payment costs on each card.
- The Cards page shows the terms on the picked card and surfaces the deadlines.

## Non-goals (stage two or later)

- A market catalog, "replace this card", "get another card", apply links.
- Sending the full PDF to Claude on a chat turn.
- Reading statements for balances (Plaid does that).
- Credit score retrieval from a bureau; the score comes only from a letter the
  owner uploads.

## Anti-goals

- Advice that quotes a rate or a reward the document does not state. Every
  figure the advisor uses must come from a confirmed terms record, and the
  answer must say when the terms were read.
- A stale record that looks current. Terms carry `termsAsOf`; the choice
  category and anything the owner changes at the bank carry their own
  "set on" date.
- Logging or emailing anything from a document. The files hold the owner's
  name, address, score and account digits.

## Constraints

- The API bundle externalises every `node_modules` dependency
  (`NxAppWebpackPlugin`, `generatePackageJson`), so `pdf-parse` is an ordinary
  dependency, like `geoip-lite`.

- No object storage exists; the API has Postgres only. Support screenshots
  already store bytes in `bytea` through raw queries (sqlite tests create the
  table by hand). Same pattern here.
- Claude already reads PDFs natively (document block, base64, up to 100 pages
  / 32 MB). The API's Anthropic client lives in `ai-chat.service.ts`; the
  model is `claude-sonnet-5-5`.
- Ask Cofre's per-user cost is bounded by message caps (Pro 25 / day, Elite
  400 / month). An extraction of a 30-page scan is roughly 50k input tokens,
  about the cost of ten chat turns, so it must be counted and capped.
- Card data is free on every plan (phase 1 decision); **advice** sits under
  Ask Cofre's plan gating. Card documents are advice: the whole feature
  (upload, storage, terms, the new tools) is Pro / Elite (owner's decision,
  2026-12-15). A Basic user sees the block with an upgrade prompt on the
  Upload button — the Cards page's first paywall, so it must read as an
  invitation, not a wall: one line on what the advisor learns from a card's
  documents and the `/pricing` link.
- Demo users (visitors and Rockefeller) are read-only for anything that costs
  money or sends email: `@BlockedInDemo`. The demo seed (`demo-seed.ts`)
  gives Rockefeller's credit cards invented `card_terms` rows — go-to and
  intro rates with one promo ending within 60 days, fees, a rewards structure
  with a choice tier and a quarterly cap, benefits — so every panel, notice,
  tip and Ask Cofre tool shows in the demo; **no document is seeded** (a
  fabricated bank mailer is never stored). `wipe()` and the reset-owner flow
  list the three new tables plus `ai_usage_events` (owner's decision,
  2026-12-15).
- The web mirrors API types in `lib/cards/types.ts`; pure helpers are tested
  with Vitest; every page is checked at 375 / 768 / 1440.

## Approaches considered

1. **Facts only.** Extract a fixed field set, drop the file. Cheapest; the
   owner loses the document and the bot cannot answer beyond the fields.
   Rejected once the owner asked to keep the file for later.
2. **Facts + stored file + digest (chosen).** Keep the bytes, extract the
   fields, and have the same extraction write a section-by-section digest the
   bot can read on demand. Full text is kept only when the PDF has a text
   layer (free to extract); scans get the digest only. One Claude call per
   upload, bounded.
3. **Facts + full OCR transcript.** Have Claude transcribe every page. Gives
   the bot everything, but a 30-page scan is ~40k output tokens per upload
   (several dollars at list price) and the transcript would still be too big
   for a chat turn. Rejected; the digest covers the questions that matter and
   the owner has the original.

## The design

### Data

**`card_documents`** (new entity, one row per uploaded file)

| Column | Notes |
|---|---|
| `id` uuid | |
| `userId`, `bankAccountId` | owner and the credit card it belongs to; FK cascade on account delete |
| `kind` | `welcome_kit` \| `agreement` \| `rewards_rules` \| `score_letter` \| `statement_notice` \| `other`; set by extraction, editable |
| `fileName`, `mimeType`, `byteSize`, `pageCount` | |
| `uploadedAt` | |
| `textLayer` text, nullable | the PDF's own text when it has one (`pdf-parse`), capped at 200k chars; null for scans and images |
| `digest` jsonb, nullable | `[{ section: string, points: string[] }]` written by the extraction; sections are the document's own headings in order; capped at ~3k words total |
| `extractionStatus` | `none` \| `pending` \| `done` \| `failed`; `extractionError` text nullable (a code, never model text) |
| `extracted` jsonb, nullable | the parsed `ExtractedCardDocument` awaiting review; set when extraction finishes, **cleared on confirm** (the confirmed values live in `card_terms`), so closing the sheet never costs a second call and a document is confirmed at most once |
| `termsAsOf` date, nullable | the effective date the extraction found (the letter's date, "beginning <date>", "as of <date>"), else the upload day |

**`card_document_blobs`** — `documentId` PK, `data bytea`, `mimeType`. Same
split as `support_screenshots`: the bytes are only read by the download
endpoint and the extraction, through raw queries.

**`card_terms`** (new entity, one row per credit card, upserted by confirmed
extractions and by hand edits)

| Column | Notes |
|---|---|
| `bankAccountId` PK, `userId` | |
| `productName` | "Customized Cash Rewards" |
| `network` | visa \| mastercard \| amex \| discover \| null |
| `creditLine`, `cashCreditLine` | |
| `rates` jsonb | `RateTerm[]`: `{ kind: purchase \| balance_transfer \| cash_advance \| penalty, apr, variable: boolean, intro?: { apr, endsOn: 'YYYY-MM-DD' \| null, endsText?: string, offerId?: string, postingBy?: 'YYYY-MM-DD' }, label?: string }` — `endsText` keeps "statement closing date in March 2028" when no exact day exists and `endsOn` is then the last day of that month |
| `fees` jsonb | `FeeTerm[]`: `{ kind: balance_transfer \| cash_advance \| foreign_transaction \| late_payment \| annual \| returned_payment \| custom_pay_plan, pct?: number, min?: number, max?: number, flat?: number, introPct?: number, introUntil?: 'YYYY-MM-DD', note?: string }` |
| `rewards` jsonb, nullable | `{ unit: cashback \| points \| miles, pointValueCents: number, base: { rate }, tiers: [{ rate, categories: RewardCategory[], choice?: boolean, cap?: { amount, period: quarter \| year \| month, sharedWith?: tierIndex[] } }], exclusions: string[], bonusProgram?: { name, note } }`; `RewardCategory` is the spec's key set (`dining`, `groceries`, `gas`, `travel`, `streaming`, `drugstore`, `transit`, `online_retail`, `wholesale`, `home_improvement`, `other`) |
| `choiceCategory` jsonb, nullable | `{ category: RewardCategory, setOn: 'YYYY-MM-DD' }` — the owner's current pick at the bank, **set by the owner, never by extraction** (the document says only the default) |
| `benefits` jsonb | `[{ kind: extended_warranty \| purchase_protection \| travel_assistance \| roadside \| rental_car \| other, summary: string }]` |
| `gracePeriodDays` | |
| `termsAsOf` date | the newest `termsAsOf` among the documents that fed the row |
| `sourceDocumentIds` uuid[] | which documents the row was confirmed from |
| `manualFields` text[] | like `credit_card_details`: a field the owner edited is not overwritten by a later extraction |
| timestamps | |

**`card_profiles`** gains `creditScore` int nullable, `creditScoreSource`
(`experian` \| `equifax` \| `transunion` \| `other`), `creditScoreAsOf`
date. A score letter fills them; `creditScoreBand` is derived from the score
when the score is set (the band stays the user-entered fallback).

**`credit_card_details`** is also written by a confirmed extraction, through
the existing manual-override rule: `creditLimit`, `aprs` (purchase /
balance_transfer / cash_advance from `rates`, the *go-to* rate, with the intro
rate in a `special` entry while it runs) and `promoAprEndsOn` (the earliest
intro `endsOn`). `creditLimit` and `promoAprEndsOn` count as manual edits
(`manualFields` + `manualEditedAt`), so Plaid cannot overwrite a limit the
document states. `aprs` is written **only when Plaid Liabilities is not
feeding the card** (`liabilitiesStatus` manual / unsupported / not_consented)
and is then marked manual; on a synced card the bank's live variable APR keeps
refreshing `credit_card_details.aprs` and `card_terms.rates` holds the
document's view with the intro windows. A newer Plaid statement still
refreshes statement fields as before.

Migration: `CardDocuments` (three tables + the three profile columns +
indexes on `card_documents (userId, bankAccountId)`). Entities go in
`config/entities.ts`.

### Extraction

`cards/documents/extract.service.ts`: one non-chat Claude call per upload.

- Input: the file as a `document` (PDF) or `image` block plus a fixed
  instruction (stable text with a cache breakpoint, like the chat prompt).
- Output: a single JSON object matching `ExtractedCardDocument` — `kind`,
  `termsAsOf`, `productName`, `network`, `creditLine`, `cashCreditLine`,
  `rates`, `fees`, `rewards`, `benefits`, `gracePeriodDays`, `creditScore`
  block, `digest`, and `confidence` per top-level field (`high` \| `medium`
  \| `low`). A field the document does not cover is null, never guessed.
  Parsed and validated by a pure, tested `parseExtraction()` in
  `cards/documents/extraction.parse.ts` (unknown keys dropped, dates
  normalised, APRs as numbers 0–100, caps as positive numbers); anything that
  fails validation marks the document `failed` with a code.
- Model `claude-sonnet-5-5`, adaptive thinking, effort `low`, streaming off
  (single JSON), `max_tokens` 8k. Wrapped in `timed('anthropic',
  'extractCardDocument')`. The call logs token counts only.
- Runs **in the background**: the extract endpoint marks the row `pending`
  and returns at once; the web polls `GET …/documents/:id` every 3 s until
  `done` / `failed` and then opens the Review sheet. Inline was rejected
  because production reaches the API through the web service's Next
  rewrites, which have their own timeout. A `pending` row older than 10
  minutes is read as `failed` (the instance may have been recycled).
- Cost control: extraction needs an Ask Cofre plan (Pro / Elite; `PlanGuard`),
  is `@BlockedInDemo`, counts **three** messages against the owner's Ask Cofre
  allowance through a small `ai_usage_events` table (`userId`, `kind`,
  `units`, `createdAt`; one row of 3 units per extraction attempt, retries
  included) that both usage counters add to `countUserMessagesSince` (the
  chat controller and the conversations controller's usage endpoint, through
  one shared helper) — and is
  rate-limited to 10 extractions per hour per user (a DB count; the throttler
  is per IP). Files: PDF (20 MB, 60 pages, checked with `pdf-parse` before the
  call), JPEG or PNG (the browser downscales anything over 4 MB on a canvas
  before upload, since the Messages API caps an image block at 5 MB). HEIC is
  refused with "Save it as a PDF or JPEG first": the API cannot read it and a
  native converter is not worth a build change for a format scanners never
  produce. Over a cap → 400 naming the cap.

### Confirming

Extraction never writes terms by itself. The API answers the upload with the
document row and the parsed `ExtractedCardDocument`; the web shows a
**Review terms** sheet (the app `Sheet`): the fields grouped as Rates / Fees /
Rewards / Benefits / Score, low-confidence ones highlighted and every field
editable, a "Terms as of <date>" row, and a "Save to this card" button.
`POST /cards/:accountId/documents/:id/confirm` takes the (possibly edited)
terms and:

1. upserts `card_terms` honouring `manualFields` (a hand-edited field is kept
   unless the owner changed it in this sheet, which marks it manual),
2. writes `credit_card_details` through `applyTermsToDetails()` (pure, tested),
3. writes the score to the profile when the document had one,
4. appends the document to `sourceDocumentIds` and bumps `termsAsOf`.

A document can also be stored without confirming (the sheet's "Keep the file
only"): the file and digest stay, no terms change.

### Reading

- `GET /cards/:accountId/documents` — list (no bytes). `GET
  /cards/:accountId/documents/:id/file` — the bytes, owner only,
  `Content-Disposition: inline`. `DELETE …/:id` removes the file and its row;
  terms already confirmed from it stay (the row keeps the id in
  `sourceDocumentIds` for history, the link just no longer resolves).
- `GET /cards/:accountId/terms` / `PUT` (hand edits, same shape) /
  `PATCH …/terms/choice-category` for the monthly pick.
- `GET /cards` (`CardView`) gains `terms: CardTermsView | null` so the Cards
  page needs no second request, and `documents: { count, latestKind,
  latestAt }`.

### Advisor math (`apps/api/src/cards/math/`, pure, tested, no I/O)

Inputs are `CardTermsView` plus spend figures; nothing here reads the DB.

- `rewardRateFor(terms, category, today)` → the effective rate for a category
  on a card, honouring the choice category and the exclusions; and
  `bestCardFor(cards, category, today)` → ranked cards with cents per $100.
- `capHeadroom(terms, spentThisPeriod, today)` → how much bonus-rate spend is
  left in the quarter, and the date the cap resets.
- `deadlines(terms, today)` → every dated term: intro purchase APR end, intro
  transfer window close, transfer-fee intro end, choice-category change
  eligibility; each with days left and the rate or fee that follows.
- `costOf(terms, { kind: cash_advance \| foreign \| late \| balance_transfer,
  amount })` → fee + first-month interest, and the APR applied.
- `annualRewardsValue(spendByRewardCategory, terms)` — the spec's phase 3
  function, used here for "this card earned you about $X this year".

Spend by reward category comes from a `reward_category_map` as the spec
describes (reward key ↔ the user's category ids, seeded by default category
names, editable in the card profile section). Stage one seeds and uses it;
the editor UI is a stage-two follow-up unless the seed misses badly.

### Ask Cofre

- `get_credit_cards` adds, per card, the `terms` summary (rates with intro
  end dates, fees, rewards tiers with caps and the current choice category,
  benefits as kinds, `termsAsOf`) and `documents.count`.
- New read tools in `ai-read-tools.service.ts`, declared in
  `ai-chat.service.ts`:
  - `get_best_card_for { category?: RewardCategory, merchant?: string }` —
    the math's ranking plus cap headroom from this quarter's spend.
  - `get_card_deadlines` — every dated term across cards, soonest first.
  - `get_card_cost { accountId, kind, amount }` — `costOf`.
  - `read_card_document { documentId, section?: string }` — the digest (one
    section when asked, else all), the text layer only when a section is
    named and the text is under 6k chars; never the bytes.
- System prompt: replace the "you do not know any card's rewards or fees"
  sentence with: quote rewards, rates and fees only from `terms`, say "terms
  read on <termsAsOf>", and when a card has no terms, say the owner can
  upload the card's documents on the Cards page. Keep the existing
  utilization and highest-APR guidance. The snapshot does not change (terms
  are a tool call away; keeping them out keeps the prefix small).
- The chat composer gets no attachment button in this stage; upload lives on
  the Cards page (one place to manage the files).

### Cards page (web)

- `SelectedCardPanel` gains a **Terms & documents** block under the facts:
  - the terms as compact rows (Rates: purchase 0% until Mar 2028 then 24.74%
    variable; Fees: transfer 3% until Jan 25 2027 then 5%, cash advance 5%,
    foreign 3%, late up to $41; Rewards: 3% choice (Gas & EV, set Dec 15) ·
    2% groceries & wholesale · 1% all · $2,500 / quarter cap; Benefits:
    chips), "Terms read on <date>" and an Edit link that opens the terms
    sheet;
  - a **Choice category** control when `rewards.tiers` has a `choice` tier:
    a select plus "Changed at the bank on <date>";
  - the document list: kind icon, file name, date, Open (new tab) and ✕;
  - **Upload document** (`.btn-gold` is already taken by the card's primary
    action; this is the neutral style) opening a drop zone sheet; after
    upload the extraction runs and the Review terms sheet opens. On Basic the
    button opens a small upgrade note instead (`lib/cards/documents.ts`
    `upgradeNote`), and the terms rows show the hand-entered facts only.
- `cardNotice` gains, after the existing kinds, `promo_ending` (an intro
  rate ends within 60 days: "0% on purchases ends <date>, then 24.74%") and
  `no_terms` (a card with APR and limit but no terms: "Upload this card's
  welcome kit so Cofre knows its rewards and fees") — lowest priority.
- `strategyTips` adds tips from the math: the best card per category you
  actually spend in, cap headroom when a cap is within $300, the soonest
  deadline.
- Pure helpers + tests: `lib/cards/terms.ts` (`describeRate`, `describeFee`,
  `describeRewards`, `deadlineLabel`, `choiceCategoryOptions`),
  `lib/cards/documents.ts` (`documentKindLabel`, `uploadNotice`).
- Phones: the block stacks, the document rows become one line each, the
  terms sheet is the bottom sheet.

### Privacy and logging

- Never log a document's text, digest, extracted values or file name. Log
  the document id, kind, page count, bytes and token counts.
- The download endpoint checks ownership and returns 404 otherwise (never 403,
  so ids cannot be probed).
- `DataResetModal` (Settings → Data & privacy) also deletes documents and
  terms; account deletion cascades.
- Privacy policy: a sentence that uploaded card documents are stored, sent to
  Anthropic once for extraction and never used for anything else.

### Errors

| Case | Response |
|---|---|
| Unsupported type / over 20 MB / over 60 pages | 400 with the limit named |
| Not an Ask Cofre plan | 403 `PLAN_UPGRADE_REQUIRED` (the existing `PlanGuard` + `@RequirePlan`) |
| Demo | 403 `DEMO_READ_ONLY` |
| Allowance exhausted | 403 `AI_MESSAGE_LIMIT`, the body the chat returns |
| Extraction failed (model error, invalid JSON) | the document is stored with `extractionStatus: failed`; the web offers "Try again" (a new call, counted again) or "Keep the file only" |
| Account is not a credit card | 400 |

### Testing

- API (sqlite): `card-documents.service.test.ts` — store, list, delete,
  ownership, the confirm flow writing terms + details + profile with
  `manualFields` honoured; `extraction.parse.test.ts` — the parser on a
  fixture built from the owner's mailer with the personal fields replaced
  (never commit the real file); `cards/math/*.test.ts` — every function,
  including the choice category, cap reset dates, intro windows that end on
  a "statement closing date in <month>"; `ai-read-tools` tests for the new
  tools; `migrations.test.ts` keeps the schema honest.
- Web: `lib/cards/terms.test.ts`, `documents.test.ts`, `card-notice.test.ts`
  (new kinds and their order), `overview.test.ts` (new tips).
- Hand-run: upload the real mailer locally, confirm, ask Ask Cofre the four
  questions in the intent; check 375 / 768 / 1440.

### Left to the builder

- The exact prompt text and JSON schema; the digest's section cap.
- The default `reward_category_map` seed names.
- Whether the Review terms sheet reuses `detail-form.ts` validation for the
  APR / limit fields (preferred) or has its own.

## Decisions taken in this document (the owner's calls)

- Keep the file; the bot reads a digest, not the PDF (2026-12-15).
- Stage one covers the owner's own cards; the market catalog and replace /
  add advice are stage two (2026-12-15).
- The whole feature is Pro / Elite; Basic sees an upgrade note on the Cards
  page (2026-12-15).
- The demo seeds card terms for Rockefeller's cards, never a document
  (2026-12-15).

## Decisions proposed here (Claude's calls, correct me)

- Bytes in Postgres, not a bucket.
- Extraction gated to Ask Cofre plans and counted as three messages.
- Terms are never written without the owner's confirmation.
- The choice category is owner-set, with a date, never extracted.
- The credit score is stored as a number with its source and date, band
  derived.
- No attachment button in the chat composer in this stage.
- HEIC refused; JPEG / PNG downscaled in the browser; PDF is the main path.
- On a Plaid-synced card the document never overrides the live APR; it does
  set the limit and the promo end.
- The extraction result is persisted until confirmed; retries are a new call.
- Extraction runs in the background with polling.