'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import { useApi } from '@/hooks/useApi';
import { useUser } from './UserProvider';
import { transactionsKey, yearRange } from '@/lib/dashboard/keys';
import type { BankAccount, Category, Transaction } from '@/lib/dashboard/types';
import { paletteGroups, recentMerchants, type PaletteItem, type PaletteRun } from '@/lib/palette';
import { ACTION_PAGE, dispatchShellAction } from '@/lib/shell/actions';
import { IDLE, isEditableTarget, isMacPlatform, isPaletteChord, modKeyLabel, reduceShortcut, type ShortcutState } from '@/lib/shortcuts';
import { NAV_ICONS, AdminIcon, SettingsIcon } from './NavIcons';

/* The command palette and the shell's keyboard shortcuts (CLAUDE.md →
   components/CommandPalette.tsx). ⌘K / Ctrl+K opens it on every app page;
   the Search row in the sidebar and the magnifier in the phone top bar open it
   by touch. It lists what lib/palette.ts builds — actions, pages, accounts,
   categories, recent merchants — from the same cached lists the pages read
   (hooks/useApi), fetched only once the palette has been opened.

   Choosing a page navigates. Choosing an action dispatches it through
   lib/shell/actions.ts: the page that owns the form or the filter runs it if
   it is mounted, else the action is parked and we navigate to that page,
   which takes it on mount (hooks/useShellAction.ts).

   The shortcuts live here too so there is one keydown listener: g + a letter
   goes to a page, n starts a transaction (lib/shortcuts.ts decides, this file
   only forwards). Both stay quiet inside inputs and while the palette is open. */

interface PaletteApi {
  open: () => void;
  /** "⌘" on a Mac, "Ctrl" elsewhere — for the hints beside "K". */
  modKey: string;
}

const PaletteContext = createContext<PaletteApi | null>(null);

export function useCommandPalette(): PaletteApi | null {
  return useContext(PaletteContext);
}

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [modKey, setModKey] = useState('Ctrl');
  useEffect(() => { setModKey(modKeyLabel(isMacPlatform(navigator.platform))); }, []);
  const api = useMemo<PaletteApi>(() => ({ open: () => setOpen(true), modKey }), [modKey]);
  return (
    <PaletteContext.Provider value={api}>
      {children}
      <CommandPalette open={open} setOpen={setOpen} />
    </PaletteContext.Provider>
  );
}

function CommandPalette({ open, setOpen }: { open: boolean; setOpen: (o: boolean) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useUser();
  const [query, setQuery] = useState('');

  /* Runs the chosen entry: a page navigates; an action goes to the page that owns
     it, navigating there when it is not the open one. */
  const run = useCallback((r: PaletteRun) => {
    setOpen(false);
    if (r.kind === 'navigate') { router.push(r.href); return; }
    const handled = dispatchShellAction(r.action);
    if (!handled) router.push(ACTION_PAGE[r.action.type]);
  }, [router, setOpen]);

  /* One keydown listener for the chord and the g-prefix shortcuts. */
  const openRef = useRef(open);
  openRef.current = open;
  const stateRef = useRef<ShortcutState>(IDLE);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isPaletteChord(e)) { e.preventDefault(); setOpen(!openRef.current); return; }
      if (openRef.current || e.metaKey || e.ctrlKey || e.altKey) return;
      if (isEditableTarget(e.target as HTMLElement | null)) return;
      const r = reduceShortcut(stateRef.current, e.key, Date.now());
      stateRef.current = r.state;
      if (r.go) { e.preventDefault(); router.push(r.go); }
      else if (r.action === 'new-transaction') { e.preventDefault(); run({ kind: 'action', action: { type: 'new-transaction' } }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router, run, setOpen]);

  /* Close on navigation and clear the query on close. */
  useEffect(() => { setOpen(false); }, [pathname, setOpen]);
  useEffect(() => { if (!open) setQuery(''); }, [open]);

  /* Lists: the cached entries the pages share; nothing is requested until the
     palette has opened once. */
  const [everOpened, setEverOpened] = useState(false);
  useEffect(() => { if (open) setEverOpened(true); }, [open]);
  const txKey = useMemo(() => { const { from, to } = yearRange(); return transactionsKey(from, to); }, []);
  const { data: accounts } = useApi<BankAccount[]>(everOpened ? '/bank-accounts' : null, []);
  const { data: categories } = useApi<Category[]>(everOpened ? '/categories' : null, []);
  const { data: transactions } = useApi<Transaction[]>(everOpened ? txKey : null, []);
  const groups = useMemo(() => paletteGroups({
    accounts, categories, merchants: recentMerchants(transactions), isAdmin: !!user?.isAdmin,
  }), [accounts, categories, transactions, user?.isAdmin]);

  return (
    <Command.Dialog
      open={open} onOpenChange={setOpen} label="Command palette" loop
      className="flex flex-col flex-1 min-h-0"
      overlayClassName="fixed inset-0 z-[60]"
      contentClassName="fixed z-[60] left-1/2 -translate-x-1/2 top-[10vh] sm:top-[14vh] w-[min(600px,calc(100vw-24px))] max-h-[min(72vh,560px)] flex flex-col rounded-2xl overflow-hidden outline-none"
    >
      <div className="flex items-center gap-2.5 px-4 border-b" style={{ borderColor: 'var(--color-border)' }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" style={{ color: 'var(--color-text-muted)' }}>
          <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
        </svg>
        <Command.Input
          value={query} onValueChange={setQuery} autoFocus
          placeholder="Search pages, accounts, categories, merchants…"
          className="flex-1 min-w-0 h-12 bg-transparent outline-none text-base placeholder:opacity-60"
          style={{ color: 'var(--color-text-primary)' }}
        />
        <kbd className="hidden sm:inline-flex items-center h-5 px-1.5 rounded-md text-fine font-semibold" style={kbdStyle}>esc</kbd>
      </div>
      <Command.List className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2 py-2" data-testid="palette-list">
        <Command.Empty className="px-3 py-8 text-sm text-center" style={{ color: 'var(--color-text-secondary)' }}>
          Nothing matches.
        </Command.Empty>
        {groups.map((g) => (
          <Command.Group key={g.id} heading={g.heading} className="palette-group">
            {g.items.map((item) => (
              <Command.Item
                key={item.id} value={`${item.label} ${(item.keywords ?? []).join(' ')}`}
                onSelect={() => run(item.run)}
                className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm select-none"
                style={{ color: 'var(--color-text-primary)' }}
                data-palette-item={item.id}
              >
                <ItemGlyph item={item} />
                <span className="flex-1 min-w-0 truncate">{item.label}</span>
                {item.hint && <span className="text-fine truncate max-w-[40%]" style={{ color: 'var(--color-text-muted)' }}>{item.hint}</span>}
                {item.keys && (
                  <span className="hidden sm:flex items-center gap-1" aria-label={`Shortcut ${item.keys.join(' ')}`}>
                    {item.keys.map((k, i) => <kbd key={i} className="inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-md text-fine font-semibold" style={kbdStyle}>{k}</kbd>)}
                  </span>
                )}
              </Command.Item>
            ))}
          </Command.Group>
        ))}
      </Command.List>
      <div className="hidden sm:flex items-center gap-4 px-4 py-2 border-t text-fine" style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-muted)' }}>
        <span><kbd style={kbdStyle} className="px-1 rounded">↑↓</kbd> move</span>
        <span><kbd style={kbdStyle} className="px-1 rounded">↵</kbd> open</span>
        <span className="ml-auto">Press <kbd style={kbdStyle} className="px-1 rounded">g</kbd> then a letter to jump to a page</span>
      </div>
    </Command.Dialog>
  );
}

const kbdStyle = {
  background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)',
  fontFamily: 'inherit',
};

/** The leading mark of a row: the page's icon, an account's colour chip, a category's emoji, a plus for actions. */
function ItemGlyph({ item }: { item: PaletteItem }) {
  const box = 'w-6 h-6 rounded-md flex items-center justify-center shrink-0';
  if (item.icon) {
    const Icon = item.icon === 'settings' ? SettingsIcon : item.icon === 'admin' ? AdminIcon : NAV_ICONS[item.icon];
    return <span className={box} style={{ color: 'var(--color-text-secondary)' }}><Icon size={17} /></span>;
  }
  if (item.color) {
    return <span className={box}><span className="w-2.5 h-2.5 rounded-full" style={{ background: item.color }} /></span>;
  }
  if (item.glyph) return <span className={`${box} text-[15px] leading-none`} aria-hidden="true">{item.glyph}</span>;
  if (item.id.startsWith('action:')) {
    return (
      <span className={box} style={{ color: 'var(--color-primary)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </span>
    );
  }
  return (
    <span className={box} style={{ color: 'var(--color-text-muted)' }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 9l1.5-4h15L21 9" /><path d="M3 9h18v11H3z" /><path d="M9 20v-6h6v6" />
      </svg>
    </span>
  );
}
