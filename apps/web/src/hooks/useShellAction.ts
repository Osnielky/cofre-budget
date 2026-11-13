'use client';

import { useEffect, useRef } from 'react';
import { subscribeShellActions, type ShellAction, type ShellActionType } from '@/lib/shell/actions';

/* A page's side of lib/shell/actions.ts: "when the shell asks for one of these,
   run this". Subscribes for the page's lifetime; an action parked before the
   page mounted (the palette asked from another page, then navigated here) runs
   on mount. The handler is read from a ref, so a page may pass a fresh closure
   on every render without resubscribing. */
export function useShellAction(types: readonly ShellActionType[], handler: (a: ShellAction) => void): void {
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; });
  const key = types.join(',');
  useEffect(() => subscribeShellActions(key.split(',') as ShellActionType[], (a) => ref.current(a)), [key]);
}
