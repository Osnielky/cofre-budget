/* Actions the shell asks a page to perform: the command palette and the keyboard
   shortcuts say "add a transaction" or "show this account" and the page that owns
   the form or the filter does it. Two cases, one call:

     the page is mounted   → its subscriber runs the action at once
     it is not             → the action is parked, the caller navigates there, and
                             the page takes it when it mounts (within PENDING_TTL_MS,
                             so a stale request never pops a form days later)

   Pure module state so it can be tested without React; hooks/useShellAction.ts
   wraps subscribeShellActions for pages. */

export type ShellAction =
  | { type: 'new-transaction' }
  | { type: 'new-budget' }
  | { type: 'record-payment' }
  | { type: 'transactions-filter'; account?: string; category?: string; search?: string };

export type ShellActionType = ShellAction['type'];

/** The page that takes each action: where the caller navigates when nobody took it. */
export const ACTION_PAGE: Record<ShellActionType, string> = {
  'new-transaction': '/transactions',
  'new-budget': '/budgets',
  'record-payment': '/debts',
  'transactions-filter': '/transactions',
};

export const PENDING_TTL_MS = 10_000;

type Listener = { types: ReadonlySet<ShellActionType>; handler: (a: ShellAction) => void };
const listeners = new Set<Listener>();
let pending: { action: ShellAction; at: number } | null = null;

/** Runs the action on every mounted subscriber that takes it; parks it otherwise. Returns true when someone took it. */
export function dispatchShellAction(action: ShellAction, now: number = Date.now()): boolean {
  let handled = false;
  for (const l of listeners) {
    if (l.types.has(action.type)) { l.handler(action); handled = true; }
  }
  if (!handled) pending = { action, at: now };
  return handled;
}

/** A page's subscription. A parked action of one of these types runs at once. Returns the unsubscribe. */
export function subscribeShellActions(
  types: readonly ShellActionType[], handler: (a: ShellAction) => void, now: number = Date.now(),
): () => void {
  const l: Listener = { types: new Set(types), handler };
  listeners.add(l);
  if (pending && l.types.has(pending.action.type)) {
    const { action, at } = pending;
    pending = null;
    if (now - at <= PENDING_TTL_MS) handler(action);
  }
  return () => { listeners.delete(l); };
}

/** The parked action, if any (tests and diagnostics). */
export function pendingShellAction(): ShellAction | null {
  return pending?.action ?? null;
}

export function resetShellActions(): void {
  listeners.clear();
  pending = null;
}
