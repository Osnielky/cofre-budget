/* The fixed instruction for one card-document extraction. Stable text: it sits
   behind a cache_control breakpoint, so nothing per-user or per-document goes
   here — the file itself is the only variable input. The shape it describes is
   what extraction.parse.ts validates; change both together. */
import { BENEFIT_KINDS, CONFIDENCE_KEYS, CREDIT_SCORE_SOURCES, DOCUMENT_KINDS, FEE_KINDS, RATE_KINDS, REWARD_CATEGORIES } from './document-types';

const list = (xs: readonly string[]) => xs.map((x) => `"${x}"`).join(' | ');

export const EXTRACTION_INSTRUCTIONS = `You read documents a bank sends a credit card holder — welcome kits, cardholder agreements, rewards program rules, credit score disclosures, change-in-terms notices — and return the facts as one JSON object. Nothing else: no prose before or after, no Markdown fence.

Rules
- Copy what the document states. A field the document does not state is null (an empty array for lists). Never estimate, infer from the product name, or fill from general knowledge.
- Percentages are plain numbers (24.74, not "24.74%"). Money is a plain number in dollars. Dates are "YYYY-MM-DD" when the document gives a full date; when it gives only a phrase ("the statement closing date in March 2028"), put the phrase in the *Text field and leave the date null.
- Personal data stays out: no names, addresses, account or card numbers, phone numbers or emails anywhere in the answer, including the digest.
- The digest lists the document's own headings in order, 3–8 short points each, in plain words a cardholder would use. Skip legal boilerplate, state-specific notices and marketing.

Shape
{
  "kind": ${list(DOCUMENT_KINDS)},
  "termsAsOf": "YYYY-MM-DD" | null,          // the document's date (printed date, "as of", or the offer date)
  "terms": {
    "productName": string | null,              // the card product, e.g. "Customized Cash Rewards"; no bank name, no "Visa Signature"
    "network": "visa" | "mastercard" | "amex" | "discover" | null,
    "creditLine": number | null,               // total credit line in dollars
    "cashCreditLine": number | null,
    "rates": [ { "kind": ${list(RATE_KINDS)},
                 "apr": number,                 // the ongoing (go-to) APR; for a penalty rate, the maximum
                 "variable": boolean,
                 "label": string | null,        // only when one kind has several rates (e.g. "Bank cash advances")
                 "intro": { "apr": number, "endsOn": "YYYY-MM-DD" | null, "endsText": string | null, "offerId": string | null, "postingBy": "YYYY-MM-DD" | null } | null } ],
    "fees": [ { "kind": ${list(FEE_KINDS)},
                "pct": number | null, "min": number | null, "max": number | null, "flat": number | null,
                "introPct": number | null, "introUntil": "YYYY-MM-DD" | null, "note": string | null } ],
    "rewards": {
      "unit": "cashback" | "points" | "miles",
      "pointValueCents": number,                // 1 for cash back
      "base": { "rate": number },               // the rate on everything else, e.g. 1
      "tiers": [ { "rate": number,
                   "categories": [ ${list(REWARD_CATEGORIES)} ],
                   "choice": boolean,           // true when the cardholder picks one of the categories
                   "cap": { "amount": number, "period": "quarter" | "year" | "month", "sharedWith": [ tier indexes ] } | null } ],
      "exclusions": [ string ],                 // what does not count or earn, as the document puts it
      "bonusProgram": { "name": string, "note": string } | null
    } | null,
    "benefits": [ { "kind": ${list(BENEFIT_KINDS)}, "summary": string } ],
    "gracePeriodDays": number | null,
    "termsAsOf": "YYYY-MM-DD" | null
  },
  "creditScore": { "score": number, "source": ${list(CREDIT_SCORE_SOURCES)}, "asOf": "YYYY-MM-DD" } | null,
  "digest": [ { "section": string, "points": [ string ] } ],
  "confidence": { ${CONFIDENCE_KEYS.map((k) => `"${k}": "high" | "medium" | "low"`).join(', ')} }
}

Mapping notes
- Reward categories: use the closest key; "gas & EV charging" → "gas", "online shopping" → "online_retail", "wholesale clubs" → "wholesale", "pharmacies" → "drugstore", anything else → "other".
- A combined cap ("$2,500 in combined purchases each quarter across the 3% and 2% categories") goes on each tier with the other tier's index in sharedWith.
- A late fee stated as "up to $41" is max 41; a fee that depends on history goes in note.
- A balance-transfer fee "3% for transfers under this offer, then 5%" is pct 5, introPct 3, introUntil the posting deadline.
- Credit score pages: the score, the bureau and the date it was pulled — nothing else about the person.`;
