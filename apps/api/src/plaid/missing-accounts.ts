/* Which of an item's accounts the bank's list no longer names. Pure: the Plaid service
   feeds it the rows it knows and the account ids Plaid just returned (from the live
   /accounts/balance/get on the Sync button, or the cached /accounts/get on webhooks and
   the daily sweep). `stamp` = open rows to mark missing today; `clear` = rows the bank
   lists again whose stamp or "Still open" dismissal should be forgotten. An empty list
   means the call told us nothing — nothing is stamped. */
import type { BankAccount } from '../bank-accounts/bank-account.entity';

export interface MissingDetection { stamp: BankAccount[]; clear: BankAccount[] }

export function detectMissing(known: BankAccount[], listedIds: Set<string>, _today: string): MissingDetection {
  if (listedIds.size === 0) return { stamp: [], clear: [] };
  const stamp: BankAccount[] = [];
  const clear: BankAccount[] = [];
  for (const a of known) {
    if (!a.plaidAccountId) continue;
    if (listedIds.has(a.plaidAccountId)) {
      if (a.missingFromBankSince || a.missingDismissedAt) clear.push(a);
      continue;
    }
    if (a.closedOn || a.missingFromBankSince || a.missingDismissedAt) continue;
    stamp.push(a);
  }
  return { stamp, clear };
}
