/* What the command palette lists (components/CommandPalette.tsx draws it):

     Actions     add a transaction · add a budget · record a payment
     Pages       the page map (lib/nav.ts) plus Settings and, for admins, Admin
     Accounts    each bank account → Transactions filtered to it
     Categories  each category → Transactions filtered to it
     Recent      the merchants of the newest rows → Transactions searched for them

   Pure: builds the groups from plain data so the order and the wording are
   tested here; cmdk does the fuzzy matching on `label` + `keywords`. */

import { ACCOUNT_PAGES, NAV_ITEMS, type NavIcon } from './nav';
import type { ShellAction } from './shell/actions';
import { shortcutFor } from './shortcuts';

export type PaletteRun =
  | { kind: 'navigate'; href: string }
  | { kind: 'action'; action: ShellAction };

export interface PaletteItem {
  id: string;
  label: string;
  /** Muted text at the right (bank and last 4, a category's type). */
  hint?: string;
  /** Keys drawn as kbd caps at the right (a page's go-keys, N for a new transaction). */
  keys?: string[];
  /** Extra words cmdk may match on top of the label. */
  keywords?: string[];
  /** For pages: the icon of the page map. */
  icon?: NavIcon | 'settings' | 'admin';
  /** A category's own icon (an emoji) or an account's colour, drawn by the surface. */
  glyph?: string;
  color?: string;
  run: PaletteRun;
}

export interface PaletteGroup {
  id: 'actions' | 'pages' | 'accounts' | 'categories' | 'merchants';
  heading: string;
  items: PaletteItem[];
}

export interface PaletteInput {
  accounts: { id: string; bankName: string; accountName: string; last4?: string | null; color?: string }[];
  categories: { id: string; name: string; icon?: string; type?: string }[];
  merchants: string[];
  isAdmin?: boolean;
}

export const MERCHANT_LIMIT = 8;

export function paletteGroups({ accounts, categories, merchants, isAdmin = false }: PaletteInput): PaletteGroup[] {
  const groups: PaletteGroup[] = [
    {
      id: 'actions', heading: 'Actions',
      items: [
        { id: 'action:new-transaction', label: 'Add transaction', keys: ['N'], keywords: ['new', 'expense', 'income'], run: { kind: 'action', action: { type: 'new-transaction' } } },
        { id: 'action:new-budget', label: 'Add budget', keywords: ['new', 'limit'], run: { kind: 'action', action: { type: 'new-budget' } } },
        { id: 'action:record-payment', label: 'Record a debt payment', keywords: ['loan', 'pay'], run: { kind: 'action', action: { type: 'record-payment' } } },
      ],
    },
    {
      id: 'pages', heading: 'Pages',
      items: [
        ...NAV_ITEMS.map((p): PaletteItem => ({
          id: `page:${p.href}`, label: p.label, icon: p.icon, keys: shortcutFor(p.href) ?? undefined, keywords: ['go to', 'open'],
          run: { kind: 'navigate', href: p.href },
        })),
        ...ACCOUNT_PAGES.filter((p) => p.href !== '/admin' || isAdmin).map((p): PaletteItem => ({
          id: `page:${p.href}`, label: p.label, icon: p.href === '/admin' ? 'admin' : 'settings', keys: shortcutFor(p.href) ?? undefined, keywords: ['go to', 'open'],
          run: { kind: 'navigate', href: p.href },
        })),
      ],
    },
    {
      id: 'accounts', heading: 'Accounts',
      items: accounts.map((a): PaletteItem => ({
        id: `account:${a.id}`, label: a.accountName,
        hint: a.last4 ? `${a.bankName} · ····${a.last4}` : a.bankName,
        keywords: [a.bankName, a.last4 ?? ''].filter(Boolean), color: a.color,
        run: { kind: 'action', action: { type: 'transactions-filter', account: a.id } },
      })),
    },
    {
      id: 'categories', heading: 'Categories',
      items: categories.map((c): PaletteItem => ({
        id: `category:${c.id}`, label: c.name, glyph: c.icon || undefined,
        hint: c.type === 'income' ? 'Income' : undefined, keywords: ['category'],
        run: { kind: 'action', action: { type: 'transactions-filter', category: c.id } },
      })),
    },
    {
      id: 'merchants', heading: 'Recent merchants',
      items: merchants.map((m): PaletteItem => ({
        id: `merchant:${m}`, label: m, keywords: ['merchant', 'transactions'],
        run: { kind: 'action', action: { type: 'transactions-filter', search: m } },
      })),
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** The newest distinct merchant names, newest first; a name is one merchant whatever its case or spacing. */
export function recentMerchants(rows: { name: string; date: string }[], limit: number = MERCHANT_LIMIT): string[] {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of sorted) {
    const name = r.name.trim();
    const key = name.toLowerCase().replace(/\s+/g, ' ');
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}
