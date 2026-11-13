/* Keyboard shortcuts of the signed-in shell (components/CommandPalette.tsx listens):

     ⌘K / Ctrl+K   open or close the command palette (works inside inputs too)
     g then a key  go to a page: g d dashboard, g t transactions, … (GO_KEYS)
     n             new transaction

   Single-key shortcuts never fire while the person is typing in a field, and
   `g` arms for ARM_MS only. Pure: the reducer takes the key and the clock. */

import { ACCOUNT_PAGES, NAV_ITEMS } from './nav';

export const GO_KEYS: { key: string; href: string }[] = [
  { key: 'd', href: '/dashboard' },
  { key: 'a', href: '/ask-cofre' },
  { key: 't', href: '/transactions' },
  { key: 'b', href: '/budgets' },
  { key: 'r', href: '/reports' },
  { key: 'g', href: '/goals' },
  { key: 'c', href: '/cards' },
  { key: 'l', href: '/debts' },
  { key: 'p', href: '/projects' },
  { key: 's', href: '/settings' },
];

/** Every page of the map has a go-key, and no two share one (test). */
export const GO_KEY_PAGES: string[] = [...NAV_ITEMS.map((i) => i.href), ...ACCOUNT_PAGES.filter((p) => p.href !== '/admin').map((p) => p.href)];

/** The keys shown beside a page in the palette: ["G", "D"] for the dashboard, null for a page without one. */
export function shortcutFor(href: string): string[] | null {
  const go = GO_KEYS.find((k) => k.href === href);
  return go ? ['G', go.key.toUpperCase()] : null;
}

export const ARM_MS = 1500;

export interface ShortcutState { armedAt: number | null }
export const IDLE: ShortcutState = { armedAt: null };

export interface ShortcutResult {
  state: ShortcutState;
  /** Navigate here. */
  go?: string;
  /** Run this. */
  action?: 'new-transaction';
}

/** Feeds one plain key press (no modifiers, not in a field) to the g-prefix machine. */
export function reduceShortcut(state: ShortcutState, key: string, now: number): ShortcutResult {
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (state.armedAt !== null && now - state.armedAt <= ARM_MS) {
    const go = GO_KEYS.find((g) => g.key === k);
    return go ? { state: IDLE, go: go.href } : { state: IDLE };
  }
  if (k === 'g') return { state: { armedAt: now } };
  if (k === 'n') return { state: IDLE, action: 'new-transaction' };
  return { state: IDLE };
}

/** ⌘K on a Mac, Ctrl+K elsewhere; either modifier is accepted everywhere. */
export function isPaletteChord(e: { key: string; metaKey: boolean; ctrlKey: boolean; altKey?: boolean }): boolean {
  return (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k';
}

/** A key press that lands in a field belongs to the field. */
export function isEditableTarget(t: { tagName?: string; isContentEditable?: boolean } | null | undefined): boolean {
  if (!t) return false;
  const tag = (t.tagName ?? '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true;
}

export function isMacPlatform(platform: string | undefined): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform ?? '');
}

/** The modifier key's name for the hint beside "K". */
export function modKeyLabel(isMac: boolean): string {
  return isMac ? '⌘' : 'Ctrl';
}
