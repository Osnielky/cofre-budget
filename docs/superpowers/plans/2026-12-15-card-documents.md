# Card Documents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A credit card's mailer / agreement / rewards rules / score letter can be uploaded to the card, is kept, is read once by Claude into confirmed structured terms, and feeds Ask Cofre and the Cards page with rates, fees, rewards, deadlines and costs.

**Architecture:** New `card_documents` + `card_document_blobs` + `card_terms` tables beside the existing `credit_card_details`; one background Claude call per upload writes `card_documents.extracted`, the owner confirms it into `card_terms` (and the limit / promo end into `credit_card_details`); pure advisor math in `apps/api/src/cards/math/` is read by new Ask Cofre tools and by the Cards page. Extraction is metered through a small `ai_usage_events` table both Ask Cofre usage counters add in. Deviation from the spec, decided here: the reward-category mapping is a pure name-based function (`rewardCategoryOf`) in stage one, not a per-user `reward_category_map` table — a table without its editor adds nothing; the table and editor arrive with the catalog in stage two.

**Tech Stack:** NestJS 11 + TypeORM (Postgres; sqlite in tests), `@anthropic-ai/sdk` (document / image blocks, `claude-sonnet-5-5`), `pdf-parse@1.1.4`, multer (`FileInterceptor`), Next.js 16 / React 19 / Tailwind v4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-card-documents-design.md` (and the parent `docs/superpowers/specs/2026-10-15-credit-card-expert-design.md` for the reward category keys).

## Global Constraints

- Entities and migrations are imported explicitly (`config/entities.ts`, `migrations/index.ts`); after an entity change run `npm run migration:generate -- CardDocuments` then `npm run migration:check` (exit 0).
- Never spread a request body onto an entity; copy fields one by one or through a validator.
- Never log a document's text, digest, extracted values, file name or any amount; log ids, kinds, page counts, byte sizes and token counts only.
- The whole feature is Pro / Elite: documents and terms controllers carry `@UseGuards(JwtAuthGuard, PlanGuard)` + `@RequiresPlan('pro', 'elite')`; uploads, extraction, confirm, terms writes and delete are `@BlockedInDemo()`.
- Extraction counts **3** Ask Cofre units (`EXTRACTION_UNITS`) per attempt; at most **10** extractions per user per hour (DB count, 429 `CARD_EXTRACTION_RATE`); allowance exhausted → 403 `AI_MESSAGE_LIMIT` with the chat's body.
- Files: PDF ≤ 20 MB and ≤ 60 pages; JPEG / PNG ≤ 5 MB server-side (the browser downscales over 4 MB); HEIC and everything else → 400 `Unsupported file type. Save it as a PDF or JPEG first.`
- Model `claude-sonnet-5-5`, `thinking: { type: 'adaptive' }`, `output_config: { effort: 'low' }`, `max_tokens: 8192`, no streaming, wrapped in `timed('anthropic', 'extractCardDocument', …)`.
- A document never writes terms by itself; only confirm does. On a Plaid-synced card (`liabilitiesStatus === 'synced'`) confirm never writes `aprs`.
- Reward category keys: `dining | groceries | gas | travel | streaming | drugstore | transit | online_retail | wholesale | home_improvement | other`.
- Web: pure helpers in `lib/`, tested; every figure that changes on a click uses `Money`; `.btn-gold` is one per view; `text-fine` floor; check 375 / 768 / 1440.
- Commit after every task; never `git push`.
- Revert `apps/web/next-env.d.ts` churn before committing.

## Review Focus

1. **A second document with nulls must not erase confirmed terms** (a score letter after the welcome kit): `mergeTerms` keeps every existing field the incoming terms leave null — test in Task 6.
2. **An intro window written as "statement closing date in March 2028"** must become `endsOn = 2028-03-31` with `endsText` kept, and `promoAprEndsOn` must take the *earliest* intro end across rates — tests in Tasks 2 and 6.
3. **The choice tier only earns its rate for the owner's chosen category**; with no choice set it earns nothing above base, and the rewards description says "not set" — tests in Tasks 7 and 10.
4. **A `pending` row older than 10 minutes reads as `failed`** so a recycled instance never leaves the sheet polling forever — test in Task 5.
5. **Ownership probing returns 404, never 403**, on every documents / terms route for a card or document that is not the caller's — tests in Tasks 4 and 6.

---

### Task 1: Types, entities, migration, registration, wipe

**Files:**
- Create: `apps/api/src/cards/documents/document-types.ts`
- Create: `apps/api/src/cards/documents/card-document.entity.ts`
- Create: `apps/api/src/cards/documents/card-document-blob.entity.ts`
- Create: `apps/api/src/cards/documents/card-terms.entity.ts`
- Create: `apps/api/src/ai-agent/ai-usage-event.entity.ts`
- Create: `apps/api/src/migrations/<ts>-CardDocuments.ts` (generated)
- Modify: `apps/api/src/cards/card-profile.entity.ts` (three columns)
- Modify: `apps/api/src/config/entities.ts`, `apps/api/src/migrations/index.ts`
- Modify: `apps/api/src/demo/demo.service.ts:137-160` (`wipe`), `apps/api/src/data-reset/data-reset.service.ts` (bank-accounts scope)
- Modify: `apps/api/src/cards/card-types.ts` (`CardProfileView` + `CardView.terms` / `documents`)
- Test: `apps/api/src/migrations/migrations.test.ts` (existing; needs local Postgres)

**Interfaces:**
- Produces (in `document-types.ts`, all exported):
  ```ts
  export const DOCUMENT_KINDS = ['welcome_kit', 'agreement', 'rewards_rules', 'score_letter', 'statement_notice', 'other'] as const;
  export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
  export const REWARD_CATEGORIES = ['dining', 'groceries', 'gas', 'travel', 'streaming', 'drugstore', 'transit', 'online_retail', 'wholesale', 'home_improvement', 'other'] as const;
  export type RewardCategory = (typeof REWARD_CATEGORIES)[number];
  export type RateKind = 'purchase' | 'balance_transfer' | 'cash_advance' | 'penalty';
  export interface IntroRate { apr: number; endsOn: string | null; endsText: string | null; offerId: string | null; postingBy: string | null }
  export interface RateTerm { kind: RateKind; apr: number; variable: boolean; label: string | null; intro: IntroRate | null }
  export type FeeKind = 'balance_transfer' | 'cash_advance' | 'foreign_transaction' | 'late_payment' | 'annual' | 'returned_payment' | 'custom_pay_plan';
  export interface FeeTerm { kind: FeeKind; pct: number | null; min: number | null; max: number | null; flat: number | null; introPct: number | null; introUntil: string | null; note: string | null }
  export interface RewardCap { amount: number; period: 'quarter' | 'year' | 'month'; sharedWith: number[] }
  export interface RewardTier { rate: number; categories: RewardCategory[]; choice: boolean; cap: RewardCap | null }
  export interface RewardsTerms { unit: 'cashback' | 'points' | 'miles'; pointValueCents: number; base: { rate: number }; tiers: RewardTier[]; exclusions: string[]; bonusProgram: { name: string; note: string } | null }
  export type BenefitKind = 'extended_warranty' | 'purchase_protection' | 'travel_assistance' | 'roadside' | 'rental_car' | 'other';
  export interface BenefitTerm { kind: BenefitKind; summary: string }
  export interface ChoiceCategory { category: RewardCategory; setOn: string }
  export type CardNetwork = 'visa' | 'mastercard' | 'amex' | 'discover';
  export interface CardTermsInput { productName: string | null; network: CardNetwork | null; creditLine: number | null; cashCreditLine: number | null; rates: RateTerm[]; fees: FeeTerm[]; rewards: RewardsTerms | null; benefits: BenefitTerm[]; gracePeriodDays: number | null; termsAsOf: string | null }
  export interface CardTermsView extends CardTermsInput { choiceCategory: ChoiceCategory | null; sourceDocumentIds: string[]; manualFields: string[]; updatedAt: string }
  export type CreditScoreSource = 'experian' | 'equifax' | 'transunion' | 'other';
  export interface CreditScoreTerm { score: number; source: CreditScoreSource; asOf: string }
  export type Confidence = 'high' | 'medium' | 'low';
  export type ConfidenceKey = 'productName' | 'creditLine' | 'rates' | 'fees' | 'rewards' | 'benefits' | 'creditScore';
  export interface DigestSection { section: string; points: string[] }
  export interface ExtractedCardDocument { kind: DocumentKind; termsAsOf: string | null; terms: CardTermsInput; creditScore: CreditScoreTerm | null; digest: DigestSection[]; confidence: Partial<Record<ConfidenceKey, Confidence>> }
  export type ExtractionStatus = 'none' | 'pending' | 'done' | 'failed';
  export interface CardDocumentView { id: string; bankAccountId: string; kind: DocumentKind; fileName: string; mimeType: string; byteSize: number; pageCount: number | null; uploadedAt: string; termsAsOf: string | null; extractionStatus: ExtractionStatus; extractionError: string | null; extracted: ExtractedCardDocument | null; hasDigest: boolean; hasText: boolean }
  export interface CardDocumentsSummary { count: number; latestKind: DocumentKind | null; latestAt: string | null }
  ```
- Produces entities: `CardDocument` (`card_documents`: id uuid, userId, bankAccountId (FK BankAccount cascade, indexed), kind varchar, fileName varchar(255), mimeType varchar(40), byteSize int, pageCount int nullable, uploadedAt CreateDateColumn, textLayer text nullable, digest simple-json nullable, extracted simple-json nullable, extractionStatus varchar default `'none'`, extractionError varchar nullable, extractionStartedAt timestamp nullable, attempts int default 0, termsAsOf date nullable); `CardDocumentBlob` (`card_document_blobs`: documentId uuid PK, data bytea, mimeType varchar(40)) — never loaded through the entity in services, raw queries only, like `support_screenshots`; `CardTerms` (`card_terms`: bankAccountId uuid PK + FK BankAccount cascade, userId indexed, productName, network, creditLine decimal(12,2), cashCreditLine decimal(12,2), rates / fees / rewards / choiceCategory / benefits simple-json, gracePeriodDays int, termsAsOf date, sourceDocumentIds simple-array, manualFields simple-array, createdAt, updatedAt); `AiUsageEvent` (`ai_usage_events`: id uuid, userId indexed, kind varchar, units int, createdAt indexed).
- Produces on `CardProfile`: `creditScore: number | null` (int), `creditScoreSource: CreditScoreSource | null`, `creditScoreAsOf: string | null` (date); on `CardProfileView` the same three; on `CardView`: `terms: CardTermsView | null; documents: CardDocumentsSummary` (filled by Task 6; until then `toView` sets `terms: null, documents: { count: 0, latestKind: null, latestAt: null }`).

- [ ] **Step 1: Write `document-types.ts` with the exports above, then the four entities and the profile columns.** `simple-json` columns are typed with the interfaces; `rates` / `fees` / `benefits` default `[]` is set in code (`CardTerms` create), not the DB.
- [ ] **Step 2: Register.** Add `CardDocument, CardDocumentBlob, CardTerms, AiUsageEvent` to `ENTITIES`; add `CardDocument, CardTerms, AiUsageEvent` to `CardsModule.forFeature` (blob is raw-SQL only) and `AiUsageEvent` to `AiAgentModule.forFeature`. In `demo.service.ts` `wipe()` add, after `del(CardProfile …)`: `del(CardTerms, { userId })`, `del(AiUsageEvent, { userId })`, and for documents: collect ids `em.getRepository(CardDocument).findBy({ userId })` → raw `DELETE FROM card_document_blobs WHERE "documentId" IN (…)` (only when `has(CardDocumentBlob)`) → `del(CardDocument, { userId })`. In `data-reset.service.ts` the `bankAccounts` scope does the same three before deleting accounts (cascade would drop rows but not raw blobs on sqlite; do it explicitly).
- [ ] **Step 3: Generate the migration.** Run: `npm run migration:generate -- CardDocuments`; add the class to `migrations/index.ts`; open the file and add a header comment (what the three tables hold, that blobs are raw-SQL only). Run: `npm run migration:check` → exit 0.
- [ ] **Step 4: Run the schema and type checks.** Run: `npx vitest run --root apps/api src/migrations/migrations.test.ts` → PASS (or skipped without Postgres, then run `npm run migration:check` again); `npx tsc -p apps/api/tsconfig.app.json --noEmit` → no errors; `npm run test:api` → all green (the sqlite suites that list entities by hand are untouched).
- [ ] **Step 5: Commit.** `git add -A apps/api/src && git commit -m "feat(cards): card documents, terms and AI usage event schema"`

---

### Task 2: Extraction parser (pure)

**Files:**
- Create: `apps/api/src/cards/documents/extraction.parse.ts`
- Test: `apps/api/src/cards/documents/extraction.parse.test.ts`
- Create fixture: `apps/api/src/cards/documents/fixtures/welcome-kit.extracted.json` (invented owner data: no name, address or real score; score 712)

**Interfaces:**
- Produces: `parseExtraction(raw: string): ExtractedCardDocument` — finds the first `{` … last `}` of `raw`, `JSON.parse`, validates, drops unknown keys, normalises; throws `ExtractionParseError` (exported, `code: 'invalid_json' | 'invalid_shape'`) otherwise. Also `monthEndFromText(text: string, asOf: string): string | null` — "statement closing date in March 2028" → `2028-03-31`; "through January 25, 2027" → `2027-01-25`; no date → null.
- Rules: APRs numbers in `[0, 100]` (strings like "24.74%" accepted and stripped); money ≥ 0; dates `YYYY-MM-DD` after normalising `Month D, YYYY`; `intro.endsOn` null + `endsText` present → `endsOn = monthEndFromText(endsText, termsAsOf ?? today)`; unknown `kind` → `'other'`; unknown reward category → `'other'`; a tier with no categories and `choice: false` dropped; `digest` capped at 40 sections × 12 points × 240 chars; `confidence` values outside the three levels dropped; `creditScore` outside 300–850 → null.

- [ ] **Step 1: Write the failing tests** in `extraction.parse.test.ts`:
  - `parses the welcome kit fixture` — loads the fixture, expects `kind: 'welcome_kit'`, `terms.creditLine: 6000`, `terms.cashCreditLine: 1200`, a purchase rate `{ apr: 24.74, variable: true, intro: { apr: 0, endsOn: '2028-03-31', endsText: 'statement closing date in March 2028', offerId: 'LR3302237' } }`, a balance_transfer rate whose `intro.postingBy === '2027-01-25'`, two cash_advance rates (27.74 and 29.49), a penalty rate 29.99, fees: balance_transfer `{ pct: 5, introPct: 3, introUntil: '2027-01-25' }`, cash_advance `{ pct: 5 }`, foreign_transaction `{ pct: 3 }`, late_payment `{ max: 41 }`, rewards `unit: 'cashback'`, `base.rate: 1`, tier `{ rate: 3, choice: true, cap: { amount: 2500, period: 'quarter', sharedWith: [1] } }` and tier `{ rate: 2, categories: ['groceries', 'wholesale'] }`, `gracePeriodDays: 25`, `creditScore: { score: 712, source: 'experian', asOf: '2026-11-26' }`, `digest.length > 0`.
  - `derives a month-end from endsText when endsOn is missing` — `monthEndFromText('statement closing date in March 2028', '2026-11-26') === '2028-03-31'`; `monthEndFromText('nothing dated', '2026-11-26') === null`.
  - `strips percent signs and rejects impossible APRs` — `"24.74%"` → 24.74; apr 140 → the rate is dropped.
  - `drops an unknown reward category to other and an unknown kind to other`.
  - `throws invalid_json on prose with no object` and `throws invalid_shape when terms is missing`.
  - `caps the digest` — 50 sections in → 40 out.
- [ ] **Step 2: Run** `npx vitest run --root apps/api src/cards/documents/extraction.parse.test.ts` → FAIL (module not found).
- [ ] **Step 3: Write the fixture** as the JSON the model is asked for (shape = `ExtractedCardDocument`, values from the test above, digest with sections "Rewards at a glance", "Interest rates", "Fees", "Benefits", "Credit score", 3–6 points each) and implement `parseExtraction` / `monthEndFromText` / `ExtractionParseError`.
- [ ] **Step 4: Run** the file → PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(cards): parse a card document extraction into terms"`

---

### Task 3: Ask Cofre usage events

**Files:**
- Modify: `apps/api/src/ai-agent/ai-usage.ts` (add `export const EXTRACTION_UNITS = 3;`)
- Modify: `apps/api/src/ai-agent/ai-conversations.service.ts` (inject `Repository<AiUsageEvent>`; add `countUsageSince`, `recordUsage`)
- Modify: `apps/api/src/ai-agent/ai-chat.controller.ts:19-25`, `apps/api/src/ai-agent/ai-conversations.controller.ts` (`usage`) — call `countUsageSince` instead of `countUserMessagesSince`
- Test: `apps/api/src/ai-agent/ai-usage-events.test.ts` (sqlite: `User, AiConversation, AiMessage, AiUsageEvent`)

**Interfaces:**
- Produces: `AiConversationsService.countUsageSince(userId: string, since: Date): Promise<number>` = `countUserMessagesSince` + `SUM(units)` of `ai_usage_events` since; `AiConversationsService.recordUsage(userId: string, kind: string, units: number): Promise<void>`.

- [ ] **Step 1: Write the failing test** `counts user messages plus usage events in the window` — one conversation with 2 user messages + 1 assistant message, `recordUsage(u, 'card_extraction', 3)` → `countUsageSince(u, windowStart) === 5`; an event dated before `since` is not counted.
- [ ] **Step 2: Run** `npx vitest run --root apps/api src/ai-agent/ai-usage-events.test.ts` → FAIL.
- [ ] **Step 3: Implement**; existing callers of `countUserMessagesSince` in the two controllers switch to `countUsageSince`. Check the service constructor's existing test scaffolds (`ai-chat.limits.test.ts`) still construct it — add the repository argument there.
- [ ] **Step 4: Run** `npx vitest run --root apps/api src/ai-agent` → PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(ai): usage events count toward the Ask Cofre allowance"`

---

### Task 4: Documents service and routes (store / list / open / delete)

**Files:**
- Create: `apps/api/src/cards/documents/card-documents.service.ts`
- Create: `apps/api/src/cards/documents/card-documents.controller.ts`
- Create: `apps/api/src/cards/documents/file-checks.ts` (pure: `checkUpload(file: { mimetype: string; size: number }): { ok: true; kind: 'pdf' | 'image' } | { ok: false; message: string }`)
- Modify: `apps/api/src/cards/cards.module.ts` (provider + controller), `package.json` (`pdf-parse@1.1.4`, `@types/pdf-parse`)
- Test: `apps/api/src/cards/documents/card-documents.service.test.ts` (sqlite; creates `card_document_blobs` by hand like the support tests), `file-checks.test.ts`

**Interfaces:**
- Produces:
  ```ts
  class CardDocumentsService {
    constructor(docs: Repository<CardDocument>, accounts: Repository<BankAccount>, ds: DataSource)
    store(userId: string, accountId: string, file: { originalname: string; mimetype: string; size: number; buffer: Buffer }): Promise<CardDocumentView>  // 404 when the card is not the caller's credit card; 400 from checkUpload; pdf: pageCount + textLayer via pdf-parse (text capped 200k chars, null when under 200 chars — a scan), 400 `This PDF has N pages; the limit is 60.`
    list(userId: string, accountId: string): Promise<CardDocumentView[]>  // newest first
    get(userId: string, documentId: string): Promise<CardDocumentView>  // 404 when not the caller's
    file(userId: string, documentId: string): Promise<{ data: Buffer; mimeType: string; fileName: string }>  // raw query on the blob table; 404
    remove(userId: string, documentId: string): Promise<{ removed: true }>  // blob then row
    summaryFor(accountIds: string[]): Promise<Map<string, CardDocumentsSummary>>  // one GROUP BY, used by Task 6
    toView(doc: CardDocument): CardDocumentView  // `extracted` only when status done; hasDigest/hasText booleans; a `pending` row whose extractionStartedAt is older than 10 min reads as `failed` with error 'timeout' (view-level, row untouched)
  }
  ```
- Routes (`@Controller('cards/:accountId/documents')`, `@UseGuards(JwtAuthGuard, PlanGuard)`, `@RequiresPlan('pro','elite')`): `GET` list; `POST` (`FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } })`, `@BlockedInDemo()`) → `store` then Task 5's `extraction.start` (wired in Task 5; until then returns the stored view); `GET :id`; `GET :id/file` (`Content-Type`, `Content-Disposition: inline; filename="…"` with the name sanitised to `[A-Za-z0-9._-]`, `Cache-Control: private, no-store`); `DELETE :id` (`@BlockedInDemo()`).

- [ ] **Step 1: Write the failing tests.** `file-checks.test.ts`: pdf 20 MB ok; pdf 20 MB + 1 → message names 20 MB; jpeg 5 MB ok, 6 MB → names 5 MB; `image/heic` → `Unsupported file type. Save it as a PDF or JPEG first.`. `card-documents.service.test.ts`: `stores a pdf with its page count and lists it newest first` (a test helper `tinyPdf(pages: string[]): Buffer` writes a minimal valid PDF by hand — catalog, pages tree, one page + content stream per entry, xref — no library); `a scan keeps no text layer` (image upload → `hasText: false`); `refuses a card that is not the caller's with 404`; `refuses a checking account with 404`; `opens the bytes for the owner and 404 for anyone else`; `delete removes the row and the blob`; `a pending row older than ten minutes reads as failed`.
- [ ] **Step 2: Run** both files → FAIL.
- [ ] **Step 3: Install** `npm i pdf-parse@1.1.4 && npm i -D @types/pdf-parse`; implement service, controller, `file-checks.ts`; register in `CardsModule`.
- [ ] **Step 4: Run** `npx vitest run --root apps/api src/cards` → PASS; `npm run build:api` → succeeds (pdf-parse external).
- [ ] **Step 5: Commit.** `git commit -m "feat(cards): store, list, open and delete a card's documents"`

---

### Task 5: Extraction service (background Claude call)

**Files:**
- Create: `apps/api/src/cards/documents/extraction.client.ts` (`ExtractionClient` interface + `AnthropicExtractionClient`)
- Create: `apps/api/src/cards/documents/extraction.prompt.ts` (`EXTRACTION_INSTRUCTIONS` constant: the stable instruction text, with the JSON shape spelled out field by field, "null when the document does not state it", the reward category keys, "digest: the document's own headings in order, 3–8 short points each")
- Create: `apps/api/src/cards/documents/card-extraction.service.ts`
- Modify: `card-documents.controller.ts` (`POST` upload calls `start`; add `POST :id/extract`), `cards.module.ts`
- Test: `apps/api/src/cards/documents/card-extraction.service.test.ts` (sqlite + a fake `ExtractionClient`)

**Interfaces:**
- Consumes: `parseExtraction` (Task 2), `AiConversationsService.countUsageSince / recordUsage` + `EXTRACTION_UNITS` (Task 3), `CardDocumentsService` (Task 4), `messageUsage / usageWindowStart` (`ai-usage.ts`).
- Produces:
  ```ts
  export interface ExtractionClient { extract(file: { data: Buffer; mimeType: string }, instructions: string): Promise<{ text: string; inputTokens: number; outputTokens: number }> }
  class CardExtractionService {
    constructor(docs: Repository<CardDocument>, ds: DataSource, conversations: AiConversationsService, @Optional() client?: ExtractionClient)  // default AnthropicExtractionClient
    start(user: { id: string; plan: string; isDemo?: boolean }, documentId: string): Promise<CardDocumentView>  // 403 AI_MESSAGE_LIMIT when remaining < EXTRACTION_UNITS; 429 CARD_EXTRACTION_RATE when ≥ 10 attempts in the last hour (count of card_documents.attempts bumps is not time-stamped — count ai_usage_events kind 'card_extraction' in the last hour instead); records usage, sets pending + extractionStartedAt + attempts++, fires runExtraction (not awaited, errors caught), returns the pending view
    runExtraction(documentId: string): Promise<void>  // reads the blob, calls the client inside timed(), parseExtraction, writes kind / termsAsOf / digest / extracted / done; on any error writes failed + extractionError code ('model_error' | 'invalid_json' | 'invalid_shape' | 'timeout'); logs tokens only
  }
  ```
- `AnthropicExtractionClient.extract` builds `messages.create({ model, max_tokens: 8192, thinking: { type: 'adaptive' }, output_config: { effort: 'low' }, system: [{ type: 'text', text: instructions, cache_control: { type: 'ephemeral' } }], messages: [{ role: 'user', content: [ fileBlock, { type: 'text', text: 'Return the JSON object only.' } ] }] })` where `fileBlock` is `{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }` for PDFs and `{ type: 'image', source: { type: 'base64', media_type, data } }` for images; returns the joined text blocks.

- [ ] **Step 1: Write the failing tests** with a fake client returning the Task 2 fixture text: `start records 3 units, marks pending and finishes done with the parsed terms`; `start refuses when the allowance has fewer than 3 units left (403 AI_MESSAGE_LIMIT)`; `start refuses the eleventh extraction in an hour (429 CARD_EXTRACTION_RATE)`; `a client error marks the document failed with model_error`; `prose without JSON marks it failed with invalid_json`; `a retry on a failed document counts again`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the client, prompt, service and routes (upload = `store` → `start`; `POST :id/extract` = `start`, both `@BlockedInDemo()`).
- [ ] **Step 4: Run** `npx vitest run --root apps/api src/cards src/ai-agent` → PASS; `npx tsc -p apps/api/tsconfig.app.json --noEmit` → clean.
- [ ] **Step 5: Hand check (owner's machine).** `npm run build:api && node dist/apps/api/main.js`; upload the real mailer with curl as the ui-tester (Pro) user; poll `GET …/documents/:id` until `done`; confirm `extracted.terms.rates` carries the 0% intro ending `2028-03-31`. Do not paste any value in the commit or the report.
- [ ] **Step 6: Commit.** `git commit -m "feat(cards): extract a card document's terms with Claude in the background"`

---

### Task 6: Terms: merge, confirm, read, choice category, CardView

**Files:**
- Create: `apps/api/src/cards/documents/terms-merge.ts` (pure)
- Create: `apps/api/src/cards/documents/terms-validation.ts` (pure: `validateTermsInput(body: unknown): CardTermsInput`, `validateChoiceCategory(body: unknown): ChoiceCategory`, `validateConfirmBody(body: unknown): { terms: CardTermsInput; creditScore: CreditScoreTerm | null; kind: DocumentKind | null; editedFields: string[] }`)
- Create: `apps/api/src/cards/documents/card-terms.service.ts`, `card-terms.controller.ts`
- Modify: `apps/api/src/cards/credit-cards.service.ts` (`listForUser` / `viewOf` fill `terms` + `documents`; inject `Repository<CardTerms>` and `CardDocumentsService.summaryFor`), `cards.module.ts`, `card-documents.controller.ts` (`POST :id/confirm`)
- Test: `terms-merge.test.ts`, `terms-validation.test.ts`, `card-terms.service.test.ts` (sqlite)

**Interfaces:**
- Produces (pure):
  ```ts
  mergeTerms(existing: CardTermsView | null, incoming: CardTermsInput, editedFields: string[]): { next: CardTermsInput; manualFields: string[] }
    // a null / empty-array incoming field keeps the existing value; an existing manual field is kept unless it is in editedFields (then it stays manual); non-manual fields take the incoming value when present
  earliestIntroEnd(rates: RateTerm[], today: string): string | null   // earliest intro.endsOn ≥ today
  applyTermsToDetails(detail: { liabilitiesStatus: LiabilitiesStatus; manualFields: string[] }, terms: CardTermsInput, today: string): { patch: Partial<Pick<CreditCardDetail, 'creditLimit' | 'promoAprEndsOn' | 'aprs'>>; manualFields: string[] }
    // creditLimit ← creditLine (when not null); promoAprEndsOn ← earliestIntroEnd; aprs ← from rates only when liabilitiesStatus !== 'synced' (purchase / balance_transfer / cash_advance go-to rates, plus a 'special' entry for a running intro), each written field added to manualFields
  ```
- Produces (service):
  ```ts
  class CardTermsService {
    get(userId, accountId): Promise<CardTermsView | null>
    put(userId, accountId, body: unknown): Promise<CardView>              // validateTermsInput; every non-null field becomes manual; applies to details; returns the card
    setChoiceCategory(userId, accountId, body: unknown): Promise<CardView>  // 400 when the card's rewards have no choice tier
    confirm(userId, accountId, documentId, body: unknown): Promise<CardView>  // 404 unless the document is the caller's and belongs to accountId; 409 when extractionStatus !== 'done'; mergeTerms → save; applyTermsToDetails → details.save; creditScore → profile (score, source, asOf, and creditScoreBand derived: <580, 580-669, 670-739, 740-799, 800+); kind override; sourceDocumentIds += documentId; termsAsOf = max; document.extracted = null
  }
  ```
- Routes: `@Controller('cards/:accountId/terms')` (Pro/Elite): `GET`, `PUT` (`@BlockedInDemo`), `PATCH choice-category` (`@BlockedInDemo`); on the documents controller `POST :id/confirm` (`@BlockedInDemo`). `CardView.terms` is the view (null when no row); `CardView.documents` from `summaryFor`.

- [ ] **Step 1: Write the failing tests.** `terms-merge.test.ts`: `a second document with nulls keeps the confirmed rates` (Review Focus 1); `an edited field becomes manual and a later extraction cannot replace it`; `earliestIntroEnd picks the soonest future intro end and ignores past ones`; `applyTermsToDetails writes the limit and promo end but not aprs on a synced card`; `writes aprs with a special intro entry on a manual card`. `terms-validation.test.ts`: `rejects an APR over 100`, `rejects a choice category outside the key set`, `drops unknown keys`. `card-terms.service.test.ts`: `confirm writes terms, details, the score band and clears extracted`; `confirm refuses a document that is still pending with 409`; `confirm on another user's card is 404` (Review Focus 5); `put marks every given field manual`; `setChoiceCategory refuses a card without a choice tier`; `listForUser carries terms and the documents summary`.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement** the three pure modules, the service, the controller and the `CreditCardsService` changes (one `find` of `card_terms` by account ids + `summaryFor`, no per-card queries).
- [ ] **Step 4: Run** `npx vitest run --root apps/api src/cards` → PASS; `npm run test:api` → all green.
- [ ] **Step 5: Commit.** `git commit -m "feat(cards): confirm extracted terms onto a card; terms read, edit and choice category"`

---

### Task 7: Advisor math (pure)

**Files:**
- Create: `apps/api/src/cards/math/reward-categories.ts`, `rewards.math.ts`, `deadlines.math.ts`, `cost.math.ts`, `periods.ts`
- Test: one `.test.ts` beside each

**Interfaces (all exported, pure, dates are `YYYY-MM-DD` strings):**
```ts
// reward-categories.ts
rewardCategoryOf(categoryName: string): RewardCategory   // lower-cased name match: groceries→groceries; 'food & dining', restaurants, dining→dining; transport, gas, fuel→gas; travel, flights, hotels→travel; subscriptions, streaming→streaming; health, pharmacy, drugstore→drugstore; transit→transit; shopping, online→online_retail; wholesale, costco, sam's→wholesale; 'home improvement', hardware→home_improvement; else other
// periods.ts
quarterOf(today: string): { start: string; end: string; resetsOn: string }   // calendar quarters
periodBounds(period: 'quarter' | 'year' | 'month', today: string): { start: string; end: string; resetsOn: string }
daysBetween(from: string, to: string): number
// rewards.math.ts
rewardRateFor(terms: CardTermsView, category: RewardCategory, today: string): { rate: number; tierIndex: number | null; viaChoice: boolean }
bestCardFor(cards: { accountId: string; name: string; terms: CardTermsView | null }[], category: RewardCategory, today: string): { accountId: string; name: string; rate: number; centsPer100: number; viaChoice: boolean }[]   // centsPer100 = rate × (unit === 'cashback' ? 1 : pointValueCents) × 100  (3% cashback → 300; 2x points at 1.25¢ → 250); cards without terms omitted; sorted by centsPer100 desc, ties by name
capHeadroom(terms: CardTermsView, spentInPeriodByTier: number[], today: string): { tierIndex: number; cap: number; spent: number; left: number; resetsOn: string }[]   // one entry per capped tier (sharedWith tiers pooled)
annualRewardsValue(spend: Partial<Record<RewardCategory, number>>, terms: CardTermsView, today: string): number   // dollars; capped tiers earn the tier rate up to cap×(periods per year), base above
// deadlines.math.ts
type Deadline = { kind: 'intro_purchase_end' | 'intro_transfer_end' | 'transfer_window_close' | 'transfer_fee_intro_end' | 'choice_change'; on: string; daysLeft: number; then: string }
deadlines(terms: CardTermsView, today: string): Deadline[]   // only on ≥ today, soonest first; `then` = "24.74% variable", "5% fee", "you can change the 3% category" (choice_change = first of next month when choiceCategory.setOn is in the current month)
// cost.math.ts
costOf(terms: CardTermsView, q: { kind: 'cash_advance' | 'foreign' | 'late' | 'balance_transfer'; amount: number }, today: string): { fee: number; apr: number | null; firstMonthInterest: number; total: number; note: string } | null   // cash_advance: fee = max(pct×amount, min ?? 0) capped by max, apr = highest cash_advance rate, interest = amount×apr/1200; foreign: fee only; late: fee = max ?? flat ?? 0, apr = penalty rate, interest on amount; balance_transfer: introPct while today ≤ introUntil else pct, apr = running intro ? intro.apr : rate; null when the terms lack the kind
```

- [ ] **Step 1: Write the failing tests** with a `terms` fixture = the Task 2 welcome kit terms, today `2026-12-15`: `rewardRateFor returns 3 for the chosen category and 1 for an unchosen choice category` (Review Focus 3); `returns 2 for groceries`; `bestCardFor ranks a 3% choice card above a 2% grocery card and omits a card without terms`; `capHeadroom pools the shared quarterly cap and resets on 2027-01-01`; `annualRewardsValue applies the $2,500 quarterly cap four times`; `deadlines lists the transfer window (2027-01-25), the intro end (2028-03-31) and skips past dates`; `costOf a $500 cash advance = $25 fee + $12.29 interest at 29.49%`; `costOf foreign $100 = $3`; `costOf late = $41 with the penalty APR`; `rewardCategoryOf('Food & Dining') === 'dining'`, `('Transport') === 'gas'`, `('Candy & Sweets') === 'other'`.
- [ ] **Step 2: Run** `npx vitest run --root apps/api src/cards/math` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(cards): advisor math on the owner's own cards"`

---

### Task 8: Ask Cofre tools and prompt

**Files:**
- Modify: `apps/api/src/ai-agent/ai-credit-cards.summary.ts` (`AiCreditCard.terms: AiCardTerms | null; documents: number`), `ai-read-tools.service.ts` (four methods), `ai-chat.service.ts` (four `betaTool`s + prompt line), `ai-agent.module.ts` (import `CardDocument`, `CardTerms` repos or use `CardTermsService` / `CardDocumentsService` exported from `CardsModule`)
- Test: `ai-credit-cards.summary.test.ts`, `ai-read-tools.service.test.ts` (new cases), `ai-chat.limits.test.ts` untouched

**Interfaces:**
- Consumes: Task 7 math; `CardTermsService.get`, `CardDocumentsService.get` (Tasks 4, 6); `cashFlowRows` (existing private helper in read tools — widen to accept `bankAccountId?`).
- Produces: `AiCardTerms = Omit<CardTermsView, 'manualFields' | 'sourceDocumentIds' | 'updatedAt'>`; read-tool methods:
  ```ts
  getBestCardFor(userId, args: { category?: RewardCategory; merchant?: string }, today = localDate()): Promise<{ category: RewardCategory; from: 'category' | 'merchant' | 'default'; ranked: ReturnType<typeof bestCardFor>; headroom: { accountId: string; name: string; left: number; resetsOn: string }[] }>
    // merchant → the category of the newest transaction whose merchantName/name contains it (case-insensitive) → rewardCategoryOf; neither → 'other'; headroom from this quarter's spend per card (cashFlowRows by bankAccountId, rows mapped through rewardCategoryOf, summed per capped tier)
  getCardDeadlines(userId, today): Promise<{ accountId: string; name: string; deadline: Deadline }[]>  // all cards, soonest first
  getCardCost(userId, args: { accountId: string; kind: 'cash_advance' | 'foreign' | 'late' | 'balance_transfer'; amount: number }, today): Promise<ReturnType<typeof costOf> | { error: 'no_terms' | 'not_found' }>
  readCardDocument(userId, args: { documentId: string; section?: string }): Promise<{ kind: DocumentKind; termsAsOf: string | null; digest: DigestSection[]; text: string | null } | { error: 'not_found' }>
    // section given → only sections whose name includes it (case-insensitive); text only when a section is named and textLayer length < 6000
  ```
- Tool declarations (names / descriptions are the contract): `get_best_card_for` ("Which of the user's cards earns most for a spend category or merchant, with cents per $100 and how much bonus-rate room is left this quarter."), `get_card_deadlines` ("Every dated card term: intro APR ends, balance-transfer windows, fee changes, when the choice category can change."), `get_card_cost` ("What a cash advance, foreign purchase, late payment or balance transfer of a given amount costs on one card: fee, APR, first-month interest."), `read_card_document` ("A condensed digest of one uploaded card document (ids from get_credit_cards → documents) for questions the terms do not cover.").
- Prompt: replace the sentence `You do not know any card's rewards program or fees — never claim one card earns more unless the user gives the terms.` with `A card's rewards, rates and fees are known only through its "terms" (from documents the user uploaded) — quote them only from tool results and say "terms read on <termsAsOf>"; when a card has no terms, say they can upload the card's welcome kit or agreement on the Cards page and do not guess. get_best_card_for, get_card_deadlines and get_card_cost do the math; never compute rewards yourself.`

- [ ] **Step 1: Write the failing tests.** Summary: `carries the terms and the document count per card`. Read tools (sqlite scaffold + stubbed `CardTermsService` / cards): `getBestCardFor resolves a merchant to its category through the ledger`; `getBestCardFor reports quarterly headroom from this quarter's spend on the card`; `getCardCost returns no_terms for a card without terms`; `readCardDocument filters sections and never returns another user's document`.
- [ ] **Step 2: Run** `npx vitest run --root apps/api src/ai-agent` → FAIL.
- [ ] **Step 3: Implement** tools, summary, prompt. Export `CardTermsService` and `CardDocumentsService` from `CardsModule`.
- [ ] **Step 4: Run** `npm run test:api` → PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(ai): Ask Cofre reads card terms, best card, deadlines, costs and document digests"`

---

### Task 9: Demo seed

**Files:**
- Modify: `apps/api/src/demo/demo-seed.ts` (`DemoCardTerms`, `cardTerms: DemoCardTerms[]` on `DemoData`), `apps/api/src/demo/demo.service.ts` (`writeCards` saves `CardTerms` when `hasMetadata(CardTerms)`)
- Test: `apps/api/src/demo/demo-seed.test.ts` (new case), `demo.service.test.ts` (entity list + one assertion)

**Interfaces:**
- Produces: `cardTerms` = two rows: `amex` → cashback, base 1, tiers `[{ rate: 3, categories: ['groceries'], cap: { amount: 6000, period: 'year' } }, { rate: 3, categories: ['online_retail', 'gas'] }]`, rates purchase 24.99 variable with `intro { apr: 0, endsOn: today + 45 days }`, fees foreign 2.7, late max 40, cash_advance pct 5 min 10, benefits purchase_protection + extended_warranty, gracePeriodDays 25, termsAsOf = today − 400 days, productName the existing `officialName`; `sapphire` → points `pointValueCents 1.25`, base 1, tiers `[{ rate: 3, categories: ['dining', 'streaming'] }, { rate: 2, categories: ['travel'] }]`, fees annual flat 95, foreign 0, benefits travel_assistance + rental_car, rates purchase 27.24 variable, no intro. `choiceCategory` null on both.

- [ ] **Step 1: Write the failing test** `seeds terms for both demo cards with one promo ending within 60 days`.
- [ ] **Step 2: Run** `npx vitest run --root apps/api src/demo` → FAIL.
- [ ] **Step 3: Implement** seed + write + wipe (wipe done in Task 1; verify `reset-owner` path goes through `wipe`).
- [ ] **Step 4: Run** `npx vitest run --root apps/api src/demo` → PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(demo): seed card terms for the demo cards"`

---

### Task 10: Web types and pure helpers

**Files:**
- Modify: `apps/web/src/lib/cards/types.ts` (mirror Task 1 types: `CardTermsView`, `CardTermsInput`, `CardDocumentView`, `ExtractedCardDocument`, `CardView.terms` / `documents`, profile score fields, `RewardCategory`, `REWARD_CATEGORIES`, `DOCUMENT_KINDS`, and the `Deadline` type from Task 7)
- Create: `apps/web/src/lib/cards/terms.ts`, `apps/web/src/lib/cards/documents.ts`
- Modify: `apps/web/src/lib/cards/card-notice.ts` (kinds `promo_ending`, `no_terms`), `apps/web/src/lib/cards/overview.ts` (`strategyTips` + three tip kinds), `apps/web/src/lib/cards/detail-form.ts` untouched
- Test: `terms.test.ts`, `documents.test.ts`, `card-notice.test.ts`, `overview.test.ts`

**Interfaces (exported):**
```ts
// terms.ts
REWARD_CATEGORY_LABELS: Record<RewardCategory, string>   // 'Dining', 'Groceries', 'Gas & EV charging', 'Travel', 'Streaming', 'Drugstores', 'Transit', 'Online shopping', 'Wholesale clubs', 'Home improvement', 'Everything else'
describeRate(r: RateTerm, today: string): string   // "0% until Mar 31, 2028, then 24.74% variable" · "24.74% variable" · "up to 29.99% (penalty)"
describeFee(f: FeeTerm, today: string): string    // "3% until Jan 25, 2027, then 5%" · "5%" · "3% of each purchase" · "up to $41" · "$95 a year"
describeRewards(rw: RewardsTerms, choice: ChoiceCategory | null): string[]   // one line per tier then base: "3% in a category you choose — Gas & EV charging (set Dec 15)" / "… — not set yet", "2% groceries & wholesale clubs", "1% on everything else", "$2,500 / quarter cap on the 2% and 3% tiers"
deadlineLabel(d: Deadline): string   // "0% on purchases ends Mar 31, 2028 (471 days) — then 24.74% variable"
choiceCategoryOptions(rw: RewardsTerms): { value: RewardCategory; label: string }[]   // the choice tier's categories, else []
termsAsOfLabel(t: CardTermsView): string   // "Terms read on Nov 26, 2026" / "Terms entered by hand"
// documents.ts
documentKindLabel(k: DocumentKind): string   // 'Welcome kit', 'Card agreement', 'Rewards rules', 'Credit score letter', 'Notice', 'Document'
upgradeNote(): { title: string; body: string; href: '/pricing' }   // "Teach Cofre this card" / "Upload a card's welcome kit or agreement and Ask Cofre learns its rewards, rates, fees and deadlines. Available on Pro and Elite."
POLL_MS = 3000
needsDownscale(file: { type: string; size: number }): boolean   // jpeg/png over 4 MB
acceptLabel(): string   // "PDF, JPEG or PNG · 20 MB · 60 pages"
extractionErrorLabel(code: string | null): string
// card-notice.ts additions, after the existing kinds in priority:
//   promo_ending: an intro rate with endsOn within 60 days → "0% on purchases ends <Mon D> — then <apr>% applies."
//   no_terms: terms === null and the card has APR + limit → "Upload this card's welcome kit so Cofre knows its rewards and fees."
// overview.ts additions (StrategyTip kinds): 'best_card' ("Use <card> for groceries" / "2% back — your other cards earn 1%."), 'cap_room' ("$420 of bonus-rate room left on <card>" / "The 3% tier resets Jan 1."), 'deadline' (the soonest deadlineLabel across cards); best_card needs spend → signature becomes strategyTips(cards, today, spendByCategory?: Partial<Record<RewardCategory, number>>) and best_card only appears when spendByCategory is given.
```

- [ ] **Step 1: Write the failing tests**: `describeRate` three shapes; `describeFee` four shapes; `describeRewards` says "not set yet" without a choice (Review Focus 3) and names the pick with its date; `deadlineLabel`; `choiceCategoryOptions` empty without a choice tier; `documentKindLabel`; `needsDownscale`; notice: `promo_ending appears for an intro ending in 30 days and not for one in 90`, `no_terms is quieter than add_details`; tips: `best_card names the top earner for the biggest spend category`, `cap_room appears under $500 of room`, `deadline tip is the soonest`.
- [ ] **Step 2: Run** `npx vitest run --root apps/web src/lib/cards` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; `npx tsc -p apps/web/tsconfig.json --noEmit` → clean (ignore the stale `.next/types` noise if present).
- [ ] **Step 5: Commit.** `git commit -m "feat(cards): web types and helpers for card terms and documents"`

---

### Task 11: Cards page UI

**Files:**
- Create: `apps/web/src/app/(app)/cards/components/TermsBlock.tsx`, `UploadDocumentSheet.tsx`, `ReviewTermsSheet.tsx`, `ChoiceCategoryControl.tsx`
- Modify: `SelectedCardPanel.tsx` (render `TermsBlock` under the facts; new props `plan`, `onCardChanged`), `StrategyPanel.tsx` (reads the year-to-date transactions through `useApi` with the key from `lib/dashboard/keys.ts` — the same cached list the dashboard uses — sums money-out per `rewardCategoryOf(tx.category?.name)` and passes `spendByCategory`; the web gets `lib/cards/reward-categories.ts` as a copy of the API mapping, tested by one case), `page.tsx` (plan from `useUser()`, `onCardChanged` replaces the card in state), `CardDetailDrawer.tsx` untouched
- Test: component behaviour is covered by the helpers; browser check below.

**Behaviour:**
- `TermsBlock` (`data-testid="card-terms"`): heading row "Terms & documents" + `termsAsOfLabel`; rows Rates / Fees / Rewards / Benefits (chips) built from Task 10 helpers; `ChoiceCategoryControl` when `choiceCategoryOptions` is non-empty (select + "Changed at the bank on" date input, `PATCH /cards/:id/terms/choice-category`, `Money`-free); document list (`card-document` rows: kind label, file name, date, **Open** = `<a target="_blank" href="${API}/cards/:accountId/documents/:id/file">`, ✕ with inline confirm → `DELETE`); **Upload document** button (neutral style) → on `plan === 'free'` a popover with `upgradeNote()` and a `/pricing` link (`data-testid="terms-upgrade"`), else `UploadDocumentSheet`; **Edit terms** link → `ReviewTermsSheet` in edit mode (`PUT`).
- `UploadDocumentSheet` (app `Sheet`): drop zone + file input (`accept=".pdf,image/jpeg,image/png"`), `acceptLabel()`; JPEG / PNG over 4 MB drawn on a canvas at max 2,500 px long edge and re-encoded JPEG 0.85 before upload; `POST` multipart `file`; then polls `GET …/documents/:id` every `POLL_MS` until `done` / `failed`; states: Uploading → "Reading the document… this takes about a minute" (`.skel` bars) → opens `ReviewTermsSheet` with `extracted`; `failed` → `extractionErrorLabel` + **Try again** (`POST …/extract`) and **Keep the file only** (closes; the row stays listed); 403 `AI_MESSAGE_LIMIT` → the chat's message; 429 → "Up to 10 documents an hour — try again later."
- `ReviewTermsSheet`: groups Rates / Fees / Rewards / Benefits / Score; each field editable (APR and money inputs reuse the validation style of `detail-form.ts`); low-confidence groups get an amber "check this" chip; "Terms as of" date; kind select; buttons **Save to this card** (`POST …/confirm` with `{ terms, creditScore, kind, editedFields }`) and **Keep the file only**. In edit mode: `PUT …/terms`, no score, no kind.
- Phones: the block stacks, document rows one line, sheets are bottom sheets; from `md` sheets are side panels.

- [ ] **Step 1: Build the components and wire the page.**
- [ ] **Step 2: Browser check** with the `browse` skill against the local web + API (ui-tester, Pro) at 375 / 768 / 1440: the block on a card without terms (notice + Upload), the upgrade popover on a Basic user (temporarily set `plan` on ui-tester, restore after), upload the real mailer → progress → review sheet → save → rows render, choice category set, Open opens the PDF, delete with confirm. Screenshots to the scratchpad only.
- [ ] **Step 3: Run** `npm run test:dashboard` → PASS; `npx tsc -p apps/web/tsconfig.json --noEmit` → clean; revert `apps/web/next-env.d.ts` if changed.
- [ ] **Step 4: Commit.** `git commit -m "feat(cards): terms & documents on the Cards page — upload, review, choice category"`

---

### Task 12: Privacy, docs, final verification

**Files:**
- Modify: `apps/web/src/app/privacy/page.tsx` (one sentence in the Ask Cofre paragraph: "Card documents you upload on the Cards page are stored in your account, sent to Anthropic once to read the card's terms, and never used for anything else; you can delete them at any time."), `CLAUDE.md` (`cards/` row: documents, terms, extraction, math, usage units; `ai-agent/` row: the four tools; the Cards page row: Terms & documents block), `docs/BACKLOG.md` (stage two bullet: catalog + replace / add advice; follow-ups: reward category map editor, HEIC, attachment in chat, full-text search), the spec's Status line → shipped date.
- Test: full suites.

- [ ] **Step 1: Edit** the four files.
- [ ] **Step 2: Run** `npm run test:api && npm run test:dashboard` → both green; `npm run build:api` and `npm run build:web` → succeed.
- [ ] **Step 3: Commit.** `git commit -m "docs(cards): card documents shipped — CLAUDE.md, backlog, privacy"`
- [ ] **Step 4: Update memory** (`project-session-state.md`: last commit, "not pushed").
