/* The one-line result of "Add accounts" on a connected bank (Plaid update mode with
   account selection), shown in the Settings notice. Pure. */
import { accountTypeLabel } from '@/lib/accountTypes';

export interface AddedAccount { accountName: string; accountType: string }

export function addAccountsNotice(added: AddedAccount[], bankName: string): string {
  if (added.length === 0) {
    return `No new accounts were added from ${bankName}. In the bank's screen, tick the new account so Plaid shares it with Cofre.`;
  }
  if (added.length === 1) {
    return `Added ${added[0].accountName} (${accountTypeLabel(added[0].accountType)}) from ${bankName}. Its transactions are syncing now.`;
  }
  return `Added ${added.length} accounts from ${bankName}: ${added.map((a) => a.accountName).join(', ')}. Their transactions are syncing now.`;
}
