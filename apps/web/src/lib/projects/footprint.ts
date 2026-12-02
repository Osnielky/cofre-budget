/* What a followed account left in a project's ledger (GET /projects/:id/accounts/:accountId/footprint)
   and the sentence the Remove / Move dialogs show for it. Pure. */

export interface AccountFootprint {
  onAccount: number;
  transfers: number;
  attributed: number;
  total: number;
  purchaseTx: boolean;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function footprintSentence(f: AccountFootprint): string | null {
  if (f.total === 0) return null;
  const parts: string[] = [];
  if (f.onAccount) parts.push(`${f.onAccount} on the account`);
  if (f.transfers) parts.push(`${plural(f.transfers, 'transfer', 'transfers')} to or from it`);
  if (f.attributed) parts.push(`${f.attributed} attributed to it`);
  const head = `${plural(f.total, 'transaction', 'transactions')} in this project ${f.total === 1 ? 'is' : 'are'} tied to this account: ${parts.join(', ')}.`;
  return f.purchaseTx ? `${head} One of them is the project's purchase / initial deposit.` : head;
}
