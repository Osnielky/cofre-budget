'use client';

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import RecurringPanel, { emptyRecurring, occurrenceDates, type RecurringState } from '@/components/RecurringPanel';
import DatePicker from '@/components/DatePicker';
import { Stagger, StaggerItem } from '@/components/motion/stagger';
import PageHeader, { HeaderAction } from '@/components/PageHeader';
import PeriodPicker from '@/components/PeriodPicker';
import { normalizePeriod, resolvePeriod, thisMonth, type Period } from '@/lib/period';
import { useShellAction } from '@/hooks/useShellAction';
import { useApi } from '@/hooks/useApi';

const EMPTY_LIST: never[] = [];
import { StretchTabs, type StretchTabItem } from '@/components/ui/StretchTabs';
import { useUser } from '@/components/UserProvider';
import CsvImportModal from '@/components/CsvImportModal';
import ImportReconcileModal from '@/components/ImportReconcileModal';
import { summarizeImports } from '@/lib/import/multiFile';
import type { FileImportOutcome, ImportSummary } from '@/lib/import/multiFile';
import BankSelect, { BANKS } from '@/components/BankSelect';
import BankLogo from '@/components/BankLogo';
import CategoryFormModal from '@/components/CategoryFormModal';
import AccountTypeIcon from '@/components/AccountTypeIcon';
import LinkIcon from '@/components/LinkIcon';
import InfoIcon from '@/components/InfoIcon';
import { ACCOUNT_GROUPS, accountTypeLabel, accountTypeMeta, isImportable, isLiability, isTrackingAccount } from '@/lib/accountTypes';
import type { TransferKind } from '@/lib/transactions/transferKind';
// Lazy: pulls in @dnd-kit (~19 KB gz) only when someone opens the split modal.
const SplitTransactionModal = dynamic(() => import('@/components/SplitTransactionModal'), { ssr: false });
import { InsightsPanel, SubscriptionStore } from './InsightsPanel';
import { buildRecurringMap, normalize } from './recurring';
import { followedAccountFor } from '@/lib/projects/followed';
import { pickProjectSuggestion } from '@/lib/transactions/suggestions';
import { groupTransactions, isGroupBy, DEFAULT_GROUP_BY, GROUP_BY_OPTIONS, type GroupBy, type GroupKind } from '@/lib/transactions/grouping';
import Sheet from '@/components/motion/Sheet';
import { splitTrades, summarizeTrades } from '@/lib/transactions/trades';
import { SOURCE_FILTERS, isSourceFilter, matchesSource, importChipLabel, type SourceFilter, type ImportRecord } from '@/lib/transactions/sourceFilter';
import { openPropAccount } from '@/lib/projects/trading';
import { isClosed, closureKind, selectableProjects } from '@/lib/projects/closure';
import LinkTransferModal from '@/components/LinkTransferModal';
import StatStrip from './StatStrip';
import CategoryChooser from '@/components/transactions/CategoryChooser';
import { useNarrowScreen } from '@/hooks/useNarrowScreen';
import { placeMenu, type MenuAnchor, type MenuPlacement } from '@/lib/ui/menuPlacement';

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

/* Mirrors DELETABLE_SOURCES in the API's TransactionsService. Plaid rows are
   owned by the bank feed — the next sync would bring a deleted one back — so
   they get no delete control rather than one that fails. */
const DELETABLE_SOURCES = new Set(['manual', 'recurring', 'csv']);
/** Width of the per-row ⋮ / delete-confirm menu (a fixed portal, see `placeMenu`). */
const ROW_MENU_WIDTH = 210;

interface PickerPos { top: number; left: number; width: number; maxHeight: number; origin: string }

/** Where to put the category picker for a given trigger.
 *
 *  It scales with the viewport rather than using a fixed 220x360 box, and when
 *  neither side of the trigger has room for a usable list it centres the panel
 *  instead of squeezing it into a sliver. Always clamped inside the viewport.
 */
function placePicker(rect: DOMRect): PickerPos {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const GAP = 8;
  const MARGIN = 16;
  /** Below this the list is too short to scan; centre instead of anchoring. */
  const COMFORTABLE = 340;

  const width = Math.round(Math.min(460, Math.max(280, vw - MARGIN * 2)));
  const cap = Math.round(Math.min(620, vh - MARGIN * 2));

  const spaceBelow = vh - rect.bottom - GAP - MARGIN;
  const spaceAbove = rect.top - GAP - MARGIN;

  // Right-align to the trigger, then keep the whole panel on screen.
  const left = Math.round(Math.min(Math.max(MARGIN, rect.right - width), vw - width - MARGIN));

  /** Keep the panel fully on screen — the trigger itself may be scrolled out of view. */
  const clampTop = (top: number, h: number) =>
    Math.round(Math.min(Math.max(MARGIN, top), Math.max(MARGIN, vh - h - MARGIN)));

  if (spaceBelow >= Math.min(cap, COMFORTABLE)) {
    const maxHeight = Math.min(cap, spaceBelow);
    return { top: clampTop(rect.bottom + GAP, maxHeight), left, width, maxHeight, origin: 'top right' };
  }
  if (spaceAbove >= Math.min(cap, COMFORTABLE)) {
    const maxHeight = Math.min(cap, spaceAbove);
    return { top: clampTop(rect.top - GAP - maxHeight, maxHeight), left, width, maxHeight, origin: 'bottom right' };
  }
  // Neither side fits: centre it vertically so the full list is usable.
  const maxHeight = Math.min(cap, vh - MARGIN * 2);
  return { top: clampTop((vh - maxHeight) / 2, maxHeight), left, width, maxHeight, origin: 'center' };
}

interface Category { id: string; name: string; icon: string; color: string; type: string }
interface BankAccount { id: string; bankName: string; accountName: string; accountType: string; color: string; provider: string; plaidItemId: string | null; last4?: string | null; closedOn?: string | null }
interface ProjectCategory { id: string; name: string; icon: string; color: string }
interface Project { id: string; name: string; icon: string; color: string; status: string; type?: string; imageUrl?: string | null; purchaseTxId: string | null; purchasePrice?: number; categories?: ProjectCategory[]; accounts?: { id: string; bankName: string; accountName: string; kind?: 'broker' | 'prop_firm'; status?: 'active' | 'evaluation' | 'funded' | 'failed' | 'closed' }[] }
interface TransferMatch { id: string; name: string; amount: number; date: string; bankAccount: BankAccount | null }
interface Transaction {
  id: string; name: string; merchantName: string | null; amount: number; date: string; source: string; pending: boolean;
  categoryId: string | null; categoryRef: Category | null;
  bankAccountId: string; bankAccount: BankAccount | null;
  projectId: string | null;
  projectCategoryId: string | null;
  tradingAccountId?: string | null;
  transferAccountId: string | null;
  transferAccount: BankAccount | null;
  counterpartTxId: string | null;
  debtId: string | null;
  parentId: string | null;
  isSplitParent: boolean;
  note: string | null;
  receiptId: string | null;
  categorizedByRuleId: string | null;
  categorizedByRule: { id: string; matchValue: string } | null;
  /** Plaid's `[type, subtype]`; `buy` / `sell` marks a brokerage trade (lib/transactions/trades.ts). */
  plaidCategory?: string[] | null;
  /** The CSV import run that created the row (lib/transactions/sourceFilter.ts). */
  importId?: string | null;
}
interface DebtLite { id: string; borrowerName: string; remaining: number; status: 'open' | 'paid'; direction: 'lent' | 'owed' }

type Filter    = 'all' | 'uncategorized' | 'expense' | 'income' | 'recurring' | 'trades';

/* Non-bank group accents. Hex (not CSS vars) because the group header appends
   alpha suffixes to the colour, exactly as it does with a bank account's colour. */
const GROUP_COLORS: Record<Exclude<GroupKind, 'bank'>, string> = {
  day: '#7C8BA1', income: '#22C55E', expense: '#F97316', other: '#38BDF8', recurring: '#A855F7', 'one-time': '#64748B',
};
const GROUP_ICONS: Record<Exclude<GroupKind, 'bank'>, string> = {
  day: 'M3 5h18v16H3z M3 10h18 M8 3v4 M16 3v4',
  income: 'M12 19V5 M5 12l7-7 7 7',
  expense: 'M12 5v14 M19 12l-7 7-7-7',
  other: 'M7 7h13l-3-3 M17 17H4l3 3',
  recurring: 'M21 12a9 9 0 1 1-3-6.7L21 8 M21 3v5h-5',
  'one-time': 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M12 6v6l4 2',
};

type RuleToast =
  | { kind: 'created'; matchLabel: string; matchStrategy?: 'exact' | 'prefix' }
  | { kind: 'duplicate'; matchLabel: string }
  | { kind: 'error'; matchLabel: string; reason?: string }
  | { kind: 'categorized'; tx: Transaction; categoryId: string; categoryLabel: string; categoryIcon?: string };

const glass: React.CSSProperties = {
  background: 'var(--color-surface)',
  backdropFilter: 'var(--glass-blur)',
  WebkitBackdropFilter: 'var(--glass-blur)',
  border: 'var(--glass-border)',
  boxShadow: 'var(--glass-shadow)',
};

/* ── date helpers ──────────────────────────────────────────────── */
function formatDate(d: string) {
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}
function formatAmount(n: number) {
  const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2 });
  return n >= 0 ? `+$${abs}` : `-$${abs}`;
}
/* TYPE_META kept only as a fallback label map; icons now use AccountTypeIcon */
const TYPE_META: Record<string, string> = { savings: '🏦', investment: '📈', cash: '💵', loan: '🤝' };

/* ═══════════════════════════════════════════════════════════════ */
export default function TransactionsPage() {
  const { user } = useUser();
  /* The viewed period — a month (the whole month, so future-dated rows still show), a
     relative preset or a custom range — is one value, picked in the header's PeriodPicker. */
  const [period, setPeriod]         = useState<Period>(() => thisMonth());
  const range = useMemo(() => resolvePeriod(period, new Date()), [period]);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [prevTransactions, setPrevTransactions] = useState<Transaction[]>([]);
  const [sortMode, setSortMode] = useState<'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc'>('date-desc');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  /* Where the rows came from (bank sync / CSV / by hand / recurring), and the
     "one import" view: every row of a single CSV run, opened from the import
     dialog's Past imports list, the toast after an import, or ?importId=. The
     record itself (file name, range, count) is fetched when only the id is known. */
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [importFilter, setImportFilter] = useState<{ id: string; record: ImportRecord | null } | null>(null);
  useEffect(() => {
    if (!importFilter || importFilter.record) return;
    const { id } = importFilter;
    fetch(`${API}/transactions/imports`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : []))
      .then((list: ImportRecord[]) => {
        const record = list.find((r) => r.id === id) ?? null;
        setImportFilter((cur) => (cur && cur.id === id ? { id, record } : cur));
      })
      .catch(() => { /* the chip falls back to the row count */ });
  }, [importFilter]);

  /* Deep links from Reports (and anywhere else): ?from&to&account&category&filter&source&importId.
     Read once on mount from the location rather than useSearchParams, which
     would need a Suspense boundary around this whole page. */
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const from = p.get('from'), to = p.get('to');
    if (from && to && /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to) {
      setPeriod(normalizePeriod({ kind: 'custom', from, to }));
    }
    const account = p.get('account'); if (account) setAccountFilter(account);
    const category = p.get('category'); if (category) setCategoryFilter(category);
    if (p.get('filter') === 'uncategorized') setFilter('uncategorized');
    const source = p.get('source'); if (source && isSourceFilter(source)) setSourceFilter(source);
    const importId = p.get('importId'); if (importId) setImportFilter({ id: importId, record: null });
  }, []);
  const [categories, setCategories]     = useState<Category[]>([]);
  const [accounts, setAccounts]         = useState<BankAccount[]>([]);
  const [projects, setProjects]         = useState<Project[]>([]);
  const [loading, setLoading]           = useState(true);
  const [syncing, setSyncing]           = useState(false);
  const [filter, setFilter]             = useState<Filter>('all');
  const [groupBy, setGroupByState]      = useState<GroupBy>(DEFAULT_GROUP_BY);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('cofre:txGroupBy');
      if (isGroupBy(saved)) setGroupByState(saved);
    } catch { /* storage unavailable — keep the default */ }
  }, []);
  /* The Financial Intelligence column (xl only) is a toggle in the header that remembers
     its state; closed by default (2026-11-14) so the ledger has the width. While it is
     closed a picked row opens in the bottom sheet, as below xl. */
  const [insightsOpen, setInsightsOpenState] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem('cofre:txInsights') === 'open') setInsightsOpenState(true); } catch { /* keep closed */ }
  }, []);
  function setInsightsOpen(open: boolean) {
    setInsightsOpenState(open);
    try { localStorage.setItem('cofre:txInsights', open ? 'open' : 'closed'); } catch { /* ignore */ }
  }
  function setGroupBy(g: GroupBy) {
    setGroupByState(g);
    try { localStorage.setItem('cofre:txGroupBy', g); } catch { /* ignore */ }
  }
  const [search, setSearch]             = useState('');
  const narrow = useNarrowScreen();
  const filtersActive = !!search || accountFilter !== 'all' || categoryFilter !== 'all' || sourceFilter !== 'all' || !!importFilter || sortMode !== 'date-desc';
  const clearFilters = () => { setSearch(''); setAccountFilter('all'); setCategoryFilter('all'); setSourceFilter('all'); setImportFilter(null); setSortMode('date-desc'); };
  /* Phones: sort / account / category / group-by live in a bottom sheet behind one
     "Filters" button beside the search box; the badge counts the non-default ones. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersBadge = (sortMode !== 'date-desc' ? 1 : 0) + (accountFilter !== 'all' ? 1 : 0) + (categoryFilter !== 'all' ? 1 : 0) + (sourceFilter !== 'all' ? 1 : 0);
  const sheetBadge = narrow ? filtersBadge : (sortMode !== 'date-desc' ? 1 : 0) + (groupBy !== DEFAULT_GROUP_BY ? 1 : 0);
  const [openPickerId, setOpenPickerId] = useState<string | null>(null);
  const [pickerPos, setPickerPos]       = useState<PickerPos | null>(null);
  const [updatingId, setUpdatingId]     = useState<string | null>(null);
  const [importAccount, setImportAccount]       = useState<BankAccount | null>(null);
  const [showImportPicker, setShowImportPicker] = useState(false);
  const [showFileImport, setShowFileImport]     = useState(false);
  const [showAddAccForm, setShowAddAccForm]     = useState(false);
  const [addingAcc, setAddingAcc]               = useState(false);
  const [addAccError, setAddAccError]           = useState('');
  const [newAcc, setNewAcc] = useState({ bankName: '', accountName: '', accountType: 'checking', color: '#9B6DFF', currency: 'USD', openingBalance: '' });
  const [newAccTypeOpen, setNewAccTypeOpen] = useState(false);
  const pickerRef     = useRef<HTMLDivElement>(null);
  const importBtnRef  = useRef<HTMLDivElement>(null);

  const [pickerProjectDrill, setPickerProjectDrill]   = useState<string | null>(null);
  const [pickerShowPurchasePrompt, setPickerShowPurchasePrompt] = useState(false);
  const [pickerTransferStep, setPickerTransferStep]   = useState(false);
  const [pickerSearch, setPickerSearch]               = useState('');
  const [rowMenuTxId, setRowMenuTxId] = useState<string | null>(null);
  const [rowMenuAnchor, setRowMenuAnchor] = useState<MenuAnchor | null>(null);
  const [rowMenuPos, setRowMenuPos]   = useState<MenuPlacement | null>(null);
  const [deletingRuleId, setDeletingRuleId] = useState<string | null>(null);
  const rowMenuRef = useRef<HTMLDivElement>(null);
  const [transferMatches, setTransferMatches]         = useState<TransferMatch[]>([]);
  const [transferMatchesLoading, setTransferMatchesLoading] = useState(false);
  const [linkingProj, setLinkingProj]                 = useState(false);
  const [deleteConfirmId, setDeleteConfirmId]         = useState<string | null>(null);
  const [editingTxId, setEditingTxId]                 = useState<string | null>(null);
  const [transferModal, setTransferModal]             = useState<{ tx: Transaction; categoryId: string } | null>(null);
  const [transferModalMatches, setTransferModalMatches] = useState<Transaction[]>([]);
  const [transferModalLoading, setTransferModalLoading] = useState(false);
  const [markAsSaleConfirm, setMarkAsSaleConfirm]     = useState<string | null>(null); // projectId
  const [markAsSaleSaving, setMarkAsSaleSaving]       = useState(false);

  const [showNewCatModal, setShowNewCatModal] = useState(false);
  const [newCatForTxId, setNewCatForTxId]     = useState<string | null>(null);
  const [showManualTx, setShowManualTx]   = useState(false);
  const [manualTxSaving, setManualTxSaving] = useState(false);
  const [manualTxError, setManualTxError] = useState('');
  /* The command palette and the n key (components/CommandPalette.tsx): open the
     form, or filter to an account / category, or search a merchant across the
     year so the rows are there whatever month is open. */
  useShellAction(['new-transaction', 'transactions-filter'], (a) => {
    if (a.type === 'new-transaction') { setManualTxError(''); setShowManualTx(true); return; }
    if (a.type !== 'transactions-filter') return;
    if (a.account) setAccountFilter(a.account);
    if (a.category) setCategoryFilter(a.category);
    if (a.search !== undefined) { setSearch(a.search); setPeriod({ kind: 'preset', preset: 'ytd' }); }
  });
  const [manualAccOpen, setManualAccOpen] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const EMPTY_MANUAL_TX = { name: '', amountStr: '', sign: '-' as '+' | '-', date: today, bankAccountId: '', categoryId: '', debtId: '', note: '', projectId: '', projectCategoryId: '' };
  const [manualTx, setManualTx] = useState({ name: '', amountStr: '', sign: '-' as '+' | '-', date: today, bankAccountId: '', categoryId: '', debtId: '', note: '', projectId: '', projectCategoryId: '' });
  const [recurring, setRecurring] = useState<RecurringState>(() => emptyRecurring(new Date().toISOString().slice(0, 10)));
  const [debts, setDebts] = useState<DebtLite[]>([]);
  const [splitTx, setSplitTx] = useState<Transaction | null>(null);
  const [selectedTx, setSelectedTx]       = useState<Transaction | null>(null);
  const [subscriptions, setSubscriptions] = useState<SubscriptionStore>({});

  const [importToast, setImportToast] = useState<ImportSummary | null>(null);
  const importToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [ruleToast, setRuleToast] = useState<RuleToast | null>(null);
  const ruleToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Only open projects can be picked. `projects` stays complete on purpose —
     every row pill and the detail panel look a project up by id, so a closed
     project must still resolve or historical transactions lose their label. */
  const openProjects = useMemo(() => selectableProjects(projects), [projects]);

  /* name → most-recently-used category (cross-period, loaded once) */
  const [categoryHints, setCategoryHints] = useState<Record<string, { id: string; name: string; icon: string; color: string }>>({});
  const [projectHints, setProjectHints]   = useState<Record<string, { projectId: string; projectCategoryId: string; catName: string; catIcon: string; catColor: string }>>({});

  const [budgetWidth, setBudgetWidth] = useState(256);

  useEffect(() => {
    const saved = localStorage.getItem('budgetWidth');
    if (saved) setBudgetWidth(Number(saved));
    try {
      const subs = localStorage.getItem('cofre:subscriptions');
      if (subs) setSubscriptions(JSON.parse(subs));
    } catch { /* ignore malformed data */ }
  }, []);
  const dragRef = useRef<{ active: boolean; startX: number; startWidth: number }>({ active: false, startX: 0, startWidth: 0 });

  function startBudgetResize(e: React.MouseEvent) {
    e.preventDefault();
    dragRef.current = { active: true, startX: e.clientX, startWidth: budgetWidth };
    function onMove(ev: MouseEvent) {
      if (!dragRef.current.active) return;
      const delta = dragRef.current.startX - ev.clientX;
      const next = Math.min(480, Math.max(180, dragRef.current.startWidth + delta));
      setBudgetWidth(next);
    }
    function onUp() {
      dragRef.current.active = false;
      setBudgetWidth((w) => { localStorage.setItem('budgetWidth', String(w)); return w; });
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  const ACC_COLORS = ['#9B6DFF', '#4FBF7F', '#F07A3E', '#F5C842', '#4BA8D8', '#E879A0'];

  const from = range.from;
  const to   = range.to;

  /* A bulk import (e.g. six months of brokerage history) often lands entirely
     outside the currently-viewed month — switch to a custom range covering it
     and scope the account filter to what was just imported, so the list isn't
     left showing "No transactions found" right after a successful import. */
  function jumpToImportedRange(summary: ImportSummary) {
    if (!summary.dateRange) return;
    const alreadyVisible = summary.dateRange.from >= from && summary.dateRange.to <= to;
    if (!alreadyVisible) setPeriod(normalizePeriod({ kind: 'custom', from: summary.dateRange.from, to: summary.dateRange.to }));
    // One account → focus it; a batch spread over several → show them all.
    setAccountFilter(summary.accounts.length === 1 ? summary.accounts[0].id : 'all');
  }

  /* "View" on a past import: period over its range, that account, only its rows. */
  function viewImport(imp: ImportRecord) {
    setImportAccount(null);
    if (imp.fromDate && imp.toDate) setPeriod(normalizePeriod({ kind: 'custom', from: imp.fromDate, to: imp.toDate }));
    setAccountFilter(imp.bankAccountId);
    setImportFilter({ id: imp.id, record: imp });
  }

  /* Shared by both import modals. A batch of files arrives as one call. */
  function handleImported(results: FileImportOutcome[]) {
    setImportAccount(null);
    setShowFileImport(false);
    const summary = summarizeImports(results);
    jumpToImportedRange(summary);
    // One record (one dialog run, or one file) → open the ledger on exactly its rows.
    setImportFilter(summary.importIds.length === 1 ? { id: summary.importIds[0], record: null } : null);
    loadTransactions();
    setImportToast(summary);
    if (importToastTimer.current) clearTimeout(importToastTimer.current);
    importToastTimer.current = setTimeout(() => setImportToast(null), 6000);
  }

  /* Previous window (for stat deltas + insight card): the month before, the same number
     of whole months, or the same-length span immediately before a custom range. */
  const prevRange = useMemo(() => ({ from: range.prevFrom, to: range.prevTo, label: range.prevLabel }), [range]);

  /* A deep link (?from&to, ?importId) changes the period right after mount, so two
     loads run at once; only the newest may write the list, or the month's empty
     answer lands after the linked range's rows and the page reads "No transactions". */
  const loadSeq = useRef(0);
  const loadTransactions = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      // Explicit limit: the API default is 500, which silently cut a busy month or a custom range.
      const params = new URLSearchParams({ limit: '5000' });
      if (from) params.set('from', from);
      if (to)   params.set('to', to);
      const cur = fetch(`${API}/transactions?${params}`, { credentials: 'include' }).then((r) => r.json());
      const prev = prevRange
        ? fetch(`${API}/transactions?from=${prevRange.from}&to=${prevRange.to}&limit=5000`, { credentials: 'include' })
            .then((r) => r.json()).catch(() => [])
        : Promise.resolve([]);
      const [data, prevData] = await Promise.all([cur, prev]);
      if (seq !== loadSeq.current) return; // a newer load is in flight
      setTransactions(Array.isArray(data) ? data : []);
      setPrevTransactions(Array.isArray(prevData) ? prevData : []);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [from, to, prevRange]);


  /* Reference lists come from the shared cache (hooks/useApi), so arriving from
     another page paints them at once; the page keeps its own copies because it
     appends to them locally (new category, new account) before the cache
     revalidates. The hint maps are this page's alone. */
  const cachedCategories = useApi<Category[]>('/categories', EMPTY_LIST as Category[]).data;
  const cachedAccounts = useApi<BankAccount[]>('/bank-accounts', EMPTY_LIST as BankAccount[]).data;
  /* Closed accounts stay out of the forms but belong in the account filter: their history is still here. */
  const withClosedAccounts = useApi<BankAccount[]>('/bank-accounts?includeClosed=1', EMPTY_LIST as BankAccount[]).data;
  const closedAccounts = useMemo(() => (Array.isArray(withClosedAccounts) ? withClosedAccounts.filter((a) => a.closedOn) : []), [withClosedAccounts]);
  const cachedProjects = useApi<Project[]>('/projects', EMPTY_LIST as Project[]).data;
  const cachedDebts = useApi<DebtLite[]>('/debts', EMPTY_LIST as DebtLite[]).data;
  useEffect(() => { if (Array.isArray(cachedCategories)) setCategories(cachedCategories); }, [cachedCategories]);
  useEffect(() => { if (Array.isArray(cachedAccounts)) setAccounts(cachedAccounts); }, [cachedAccounts]);
  useEffect(() => { if (Array.isArray(cachedProjects)) setProjects(cachedProjects); }, [cachedProjects]);
  useEffect(() => { if (Array.isArray(cachedDebts)) setDebts(cachedDebts); }, [cachedDebts]);
  useEffect(() => {
    Promise.all([
      fetch(`${API}/transactions/category-hints`, { credentials: 'include' }).then((r) => r.json()),
      fetch(`${API}/transactions/project-hints`, { credentials: 'include' }).then((r) => r.json()).catch(() => ({})),
    ]).then(([hints, pHints]) => {
      if (hints && typeof hints === 'object') setCategoryHints(hints);
      if (pHints && typeof pHints === 'object') setProjectHints(pHints);
    }).catch(() => {});
  }, []);

  useEffect(() => { loadTransactions(); }, [loadTransactions]);

  /* Escape closes the category picker — it can be a large centred panel now,
     so leaving the keyboard with no way out would be a trap. */
  useEffect(() => {
    if (!openPickerId) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpenPickerId(null);
      setPickerProjectDrill(null);
      setPickerTransferStep(false);
      setPickerSearch('');
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openPickerId]);

  /* The picker is position:fixed against a rect captured at open time, so an
     outside scroll or a resize detaches it from its row. Close on both.
     Scrolling the picker's OWN list must not close it. */
  useEffect(() => {
    if (!openPickerId) return;
    const close = () => {
      setOpenPickerId(null);
      setPickerProjectDrill(null);
      setPickerTransferStep(false);
      setPickerSearch('');
    };
    const onScroll = (e: Event) => {
      const t = e.target as Node;
      if (pickerRef.current && (pickerRef.current === t || pickerRef.current.contains(t))) return;
      close();
    };
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [openPickerId]);

  /* close pickers on outside click */
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (openPickerId && pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setOpenPickerId(null);
        setPickerProjectDrill(null);
        setPickerTransferStep(false);
        setPickerSearch('');
        setMarkAsSaleConfirm(null);
      }
      if (showImportPicker && importBtnRef.current && !importBtnRef.current.contains(e.target as Node)) {
        // When the add-account sub-form is open, BankSelect's portal dropdown is outside importBtnRef —
        // ignore clicks on any element that has data-bank-select on it or its ancestors.
        const isInsideBankSelectPortal = !!(e.target as Element)?.closest?.('[data-bank-select]');
        if (isInsideBankSelectPortal) return;
        setShowImportPicker(false);
        setShowAddAccForm(false);
        setAddAccError('');
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [openPickerId, showImportPicker]);

  /** The row menu is a fixed portal: it opens under its trigger, right-aligned,
   *  and flips above it when the row sits near the bottom of the window. The
   *  first paint uses the trigger alone (height unknown); the layout effect then
   *  measures the rendered menu and re-places it before the user sees it, and
   *  again whenever its content changes (action list ↔ delete confirm). */
  const openRowMenuAt = (trigger: HTMLElement) => {
    const r = trigger.getBoundingClientRect();
    const anchor = { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    setRowMenuAnchor(anchor);
    setRowMenuPos(placeMenu(anchor, { width: ROW_MENU_WIDTH, height: 0 }, { width: window.innerWidth, height: window.innerHeight }));
  };
  useLayoutEffect(() => {
    const el = rowMenuRef.current;
    if (!rowMenuTxId || !rowMenuAnchor || !el) return;
    const next = placeMenu(rowMenuAnchor, { width: ROW_MENU_WIDTH, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    setRowMenuPos((prev) => (prev && prev.top === next.top && prev.left === next.left ? prev : next));
  }, [rowMenuTxId, rowMenuAnchor, deleteConfirmId, deletingRuleId, narrow]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (rowMenuTxId && rowMenuRef.current && !rowMenuRef.current.contains(e.target as Node)) {
        setRowMenuTxId(null);
        setDeleteConfirmId(null);
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [rowMenuTxId]);

  /* ── category assign ──
     Returns true if the assignment request succeeded, false otherwise, so
     callers can decide whether it's safe to proceed with a dependent action
     like creating a categorization rule. */
  async function assignCategory(txId: string, categoryId: string | null, keepOpen = false): Promise<boolean> {
    setUpdatingId(txId);
    if (!keepOpen) setOpenPickerId(null);

    /* If assigning a real budget category, fully unlink from any project */
    if (categoryId) {
      const tx = transactions.find((t) => t.id === txId);
      if (tx?.projectId) {
        await fetch(`${API}/projects/${tx.projectId}/unlink/${txId}`, {
          method: 'PATCH', credentials: 'include',
        });
        setTransactions((prev) => prev.map((t) =>
          t.id === txId ? { ...t, projectId: null, projectCategoryId: null } : t,
        ));
      }
    }

    const txBefore = transactions.find((t) => t.id === txId);
    const res = await fetch(`${API}/transactions/${txId}/category`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      credentials: 'include', body: JSON.stringify({ categoryId }),
    });
    if (!res.ok) {
      setUpdatingId(null);
      // Never fail silently: the row would look categorized until the next reload.
      setRuleToast({ kind: 'error', matchLabel: txBefore?.name ?? '', reason: 'Could not save the category. Please try again.' });
      if (ruleToastTimer.current) clearTimeout(ruleToastTimer.current);
      ruleToastTimer.current = setTimeout(() => setRuleToast(null), 6000);
      return false;
    }
    const updated: Transaction = await res.json();
    const counterpartId = !categoryId ? txBefore?.counterpartTxId : null;
    setTransactions((prev) => prev.map((t) => {
      if (t.id === txId) return {
        ...t,
        categoryId: updated.categoryId,
        categoryRef: updated.categoryRef,
        debtId: updated.debtId ?? null,
        categorizedByRuleId: updated.categorizedByRuleId ?? null,
        categorizedByRule: updated.categorizedByRule ?? null,
        ...(!categoryId && { transferAccountId: null, transferAccount: null, counterpartTxId: null }),
      };
      if (counterpartId && t.id === counterpartId) return {
        ...t, transferAccountId: null, transferAccount: null, counterpartTxId: null,
      };
      return t;
    }));
    /* Keep hints fresh so newly-categorized names suggest immediately on other rows */
    if (categoryId && updated.categoryRef) {
      const tx = transactions.find((t) => t.id === txId);
      if (tx) {
        const { id, name, icon, color } = updated.categoryRef;
        setCategoryHints((prev) => ({ ...prev, [tx.name]: { id, name, icon, color } }));
      }
    }
    setUpdatingId(null);
    if (categoryId && updated.categoryRef && updated.categoryRef.type !== 'transfer') {
      if (ruleToastTimer.current) clearTimeout(ruleToastTimer.current);
      const mergedTx: Transaction = { ...(txBefore as Transaction), ...updated };
      setRuleToast({ kind: 'categorized', tx: mergedTx, categoryId, categoryLabel: updated.categoryRef.name, categoryIcon: updated.categoryRef.icon });
      ruleToastTimer.current = setTimeout(() => setRuleToast(null), 6000);
    } else {
      setRuleToast((prev) => (prev?.kind === 'categorized' && prev.tx.id === txId ? null : prev));
    }
    return true;
  }

  async function createRule(tx: Transaction, categoryId: string) {
    const matchLabel = tx.merchantName || tx.name;
    const res = await fetch(`${API}/categorization-rules`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'include', body: JSON.stringify({ transactionId: tx.id, categoryId }),
    });
    if (ruleToastTimer.current) clearTimeout(ruleToastTimer.current);
    if (res.status === 409) {
      setRuleToast({ kind: 'duplicate', matchLabel });
      ruleToastTimer.current = setTimeout(() => setRuleToast(null), 6000);
      return;
    }
    if (!res.ok) {
      setRuleToast({ kind: 'error', matchLabel });
      ruleToastTimer.current = setTimeout(() => setRuleToast(null), 6000);
      return;
    }
    const rule = await res.json();
    setRuleToast({
      kind: 'created',
      matchLabel: rule?.matchValue || matchLabel,
      matchStrategy: rule?.matchStrategy,
    });
    ruleToastTimer.current = setTimeout(() => setRuleToast(null), 6000);
    // No refetch: the rule changes nothing that is already on screen.
  }

  async function uncategorizeOne(tx: Transaction) {
    setRowMenuTxId(null);
    await assignCategory(tx.id, null);
  }

  async function deleteRuleFromRow(tx: Transaction) {
    if (!tx.categorizedByRuleId) return;
    const matchLabel = tx.categorizedByRule?.matchValue || tx.merchantName || tx.name;
    setDeletingRuleId(tx.categorizedByRuleId);
    setRowMenuTxId(null);
    const res = await fetch(`${API}/categorization-rules/${tx.categorizedByRuleId}`, { method: 'DELETE', credentials: 'include' });
    setDeletingRuleId(null);
    if (!res.ok) {
      if (ruleToastTimer.current) clearTimeout(ruleToastTimer.current);
      setRuleToast({ kind: 'error', matchLabel, reason: `Couldn't delete the rule for "${matchLabel}".` });
      ruleToastTimer.current = setTimeout(() => setRuleToast(null), 6000);
      return;
    }
    loadTransactions();
  }

  async function assignDebt(txId: string, debtId: string | null) {
    setUpdatingId(txId);
    setOpenPickerId(null);
    const res = await fetch(`${API}/transactions/${txId}/debt`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ debtId }),
    });
    if (!res.ok) { setUpdatingId(null); return; }
    const updated: Transaction = await res.json();
    setTransactions((prev) => prev.map((t) =>
      t.id === txId
        ? { ...t, debtId: updated.debtId, categoryId: updated.categoryId, categoryRef: updated.categoryRef }
        : t,
    ));
    setUpdatingId(null);
  }

  /* ── manual transaction ── */
  async function saveManualTx(e: React.FormEvent) {
    e.preventDefault();
    const amount = parseFloat(manualTx.amountStr);
    setManualTxError('');
    if (!manualTx.amountStr || isNaN(amount) || amount <= 0) { setManualTxError('Enter an amount greater than zero.'); return; }
    if (!manualTx.bankAccountId) { setManualTxError('Choose an account for this transaction.'); return; }
    setManualTxSaving(true);
    try {
      const finalAmount = amount * (manualTx.sign === '-' ? -1 : 1);
      if (editingTxId) {
        const res = await fetch(`${API}/transactions/${editingTxId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ name: manualTx.name, amount: finalAmount, date: manualTx.date, bankAccountId: manualTx.bankAccountId, note: manualTx.note || null }),
        });
        if (!res.ok) return;
        const updated: Transaction = await res.json();
        setTransactions((prev) => prev.map((t) => t.id === editingTxId ? { ...t, ...updated } : t));
        setShowManualTx(false);
        setEditingTxId(null);
        setManualTx(EMPTY_MANUAL_TX);
        return;
      }
      // A recurring transaction is a rule, not a row: the server materialises
      // occurrences as their dates arrive. Reload afterwards so any already-due
      // ones show up.
      if (recurring.enabled) {
        const res = await fetch(`${API}/transactions/recurring`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            name: manualTx.name,
            amount: finalAmount,
            categoryId: manualTx.debtId ? null : (manualTx.categoryId || null),
            bankAccountId: manualTx.bankAccountId,
            note: manualTx.note || null,
            interval: recurring.interval,
            unit: recurring.unit,
            dayOfMonth: recurring.unit === 'month' || recurring.unit === 'year' ? recurring.dayOfMonth : null,
            startDate: recurring.startDate,
            endDate: recurring.endMode === 'on' ? (recurring.endDate || null) : null,
            occurrenceCount: recurring.endMode === 'after' ? recurring.count : null,
            recordFirstNow: recurring.recordFirst,
          }),
        });
        if (!res.ok) { setManualTxError('Could not save the recurring transaction.'); return; }
        await loadTransactions();
        setShowManualTx(false);
        setManualTx(EMPTY_MANUAL_TX);
        setRecurring(emptyRecurring(today));
        return;
      }

      const res = await fetch(`${API}/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          name: manualTx.name,
          amount: finalAmount,
          date: manualTx.date,
          bankAccountId: manualTx.bankAccountId,
          categoryId: manualTx.debtId || manualTx.projectCategoryId ? null : (manualTx.categoryId || null),
          debtId: manualTx.debtId || null,
          note: manualTx.note || null,
          projectId: manualTx.projectId || null,
          projectCategoryId: manualTx.projectCategoryId || null,
        }),
      });
      if (!res.ok) return;
      const created: Transaction = await res.json();
      setTransactions((prev) => [created, ...prev]);
      setShowManualTx(false);
      setManualTx(EMPTY_MANUAL_TX);
    } finally {
      setManualTxSaving(false);
    }
  }

  /** Write the transfer note onto both legs so it reads the same from either side. */
  async function saveTransferNote(ids: (string | null)[], note: string) {
    await Promise.all(ids.filter(Boolean).map((id) =>
      fetch(`${API}/transactions/${id}/note`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        credentials: 'include', body: JSON.stringify({ note }),
      }).catch(() => undefined),
    ));
    loadTransactions();
  }

  /** Load a transaction back into the manual modal for editing. */
  function openEditModal(tx: Transaction) {
    setEditingTxId(tx.id);
    setManualTx({
      name: tx.name,
      amountStr: String(Math.abs(Number(tx.amount))),
      sign: Number(tx.amount) >= 0 ? '+' : '-',
      date: tx.date,
      bankAccountId: tx.bankAccountId ?? '',
      categoryId: tx.categoryId ?? '',
      debtId: tx.debtId ?? '',
      note: tx.note ?? '',
      projectId: tx.projectId ?? '',
      projectCategoryId: tx.projectCategoryId ?? '',
    });
    setManualTxError('');
    setShowManualTx(true);
  }

  async function deleteManualTx(id: string) {
    const tx = transactions.find((t) => t.id === id);
    const res = await fetch(`${API}/transactions/${id}`, { method: 'DELETE', credentials: 'include' });
    if (!res.ok) {
      // The row stays put rather than vanishing from a delete that never landed.
      const reason = await res.json().then((b) => b?.message).catch(() => null);
      if (ruleToastTimer.current) clearTimeout(ruleToastTimer.current);
      setRuleToast({ kind: 'error', matchLabel: tx?.name ?? '', reason: reason || "Couldn't delete this transaction." });
      ruleToastTimer.current = setTimeout(() => setRuleToast(null), 6000);
      setDeleteConfirmId(null);
      setRowMenuTxId(null);
      return;
    }
    setTransactions((prev) => prev
      .filter((t) => t.id !== id)
      .map((t) => t.id === tx?.counterpartTxId
        ? { ...t, transferAccountId: null, transferAccount: null, counterpartTxId: null }
        : t,
      ),
    );
    /* Refresh balances if there was a transfer account */
    if (tx?.transferAccountId) {
      fetch(`${API}/bank-accounts`, { credentials: 'include' })
        .then((r) => r.json()).then((accs) => { if (Array.isArray(accs)) setAccounts(accs); });
    }
    setDeleteConfirmId(null);
  }

  /* ── project link ── */
  async function linkToProject(txId: string, projectId: string, projectCategoryId: string | null) {
    setLinkingProj(true);
    try {
      const proj = projects.find((p) => p.id === projectId);
      const tradingAccountId = proj?.type === 'trading' ? openPropAccount(proj.accounts ?? []) : null;
      await fetch(`${API}/projects/${projectId}/link/${txId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ projectCategoryId, ...(tradingAccountId ? { tradingAccountId } : {}) }),
      });

      /* If assigning a project category, clear the budget category */
      if (projectCategoryId) {
        await fetch(`${API}/transactions/${txId}/category`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ categoryId: null }),
        });
        setTransactions((prev) => prev.map((t) =>
          t.id === txId ? { ...t, projectId, projectCategoryId, tradingAccountId, categoryId: null, categoryRef: null } : t,
        ));
      } else {
        setTransactions((prev) => prev.map((t) =>
          t.id === txId ? { ...t, projectId, projectCategoryId, tradingAccountId } : t,
        ));
      }

      setOpenPickerId(null); setPickerProjectDrill(null); setPickerShowPurchasePrompt(false);
    } catch {
      // network/CORS error — silently ignore
    } finally { setLinkingProj(false); }
  }

  async function markAsPurchase(txId: string, projectId: string) {
    setLinkingProj(true);
    try {
      // Link the transaction to the project if not already linked
      const tx = transactions.find((t) => t.id === txId);
      if (tx?.projectId !== projectId) {
        const linkRes = await fetch(`${API}/projects/${projectId}/link/${txId}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({ projectCategoryId: null }),
        });
        if (!linkRes.ok) return;
      }
      // Then designate it as the purchase transaction
      const res = await fetch(`${API}/projects/${projectId}/purchase-tx`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ transactionId: txId }),
      });
      if (!res.ok) return;
      const updatedProject = await res.json();
      setTransactions((prev) => prev.map((t) =>
        t.id === txId ? { ...t, projectId, projectCategoryId: null } : t,
      ));
      setProjects((prev) => prev.map((p) =>
        p.id === projectId ? { ...p, purchaseTxId: updatedProject.purchaseTxId, costBasis: updatedProject.costBasis } : p,
      ));
      setOpenPickerId(null);
      setPickerProjectDrill(null);
      setPickerShowPurchasePrompt(false);
    } catch {
      // silently ignore network errors
    } finally { setLinkingProj(false); }
  }

  async function setTransferAccount(txId: string, transferAccountId: string | null, matchTxId?: string, kind?: TransferKind) {
    try {
      const res = await fetch(`${API}/transactions/${txId}/transfer-account`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ transferAccountId, matchTxId: matchTxId ?? null, kind: kind ?? null }),
      });
      if (!res.ok) throw new Error(`link failed (${res.status})`);
      // The server categorises both sides from the transfer kind and returns the counterpart's category.
      const updated: Transaction & { counterpart?: { id: string; categoryId: string | null; categoryRef: Category | null } } = await res.json();
      setTransactions((prev) => prev.map((t) => {
        if (t.id === txId) return { ...t, categoryId: updated.categoryId, categoryRef: updated.categoryRef, transferAccountId: updated.transferAccountId, transferAccount: updated.transferAccount, counterpartTxId: matchTxId ?? null };
        if (matchTxId && t.id === matchTxId) {
          const srcAcc = prev.find((s) => s.id === txId)?.bankAccount ?? null;
          const cp = updated.counterpart;
          return { ...t, categoryId: cp ? cp.categoryId : t.categoryId, categoryRef: cp ? cp.categoryRef : t.categoryRef, transferAccountId: updated.bankAccountId, transferAccount: srcAcc, counterpartTxId: txId };
        }
        return t;
      }));
      fetch(`${API}/bank-accounts`, { credentials: 'include' })
        .then((r) => r.json()).then((accs) => { if (Array.isArray(accs)) setAccounts(accs); });
    } catch (e) {
      // Surface it: the link dialog shows a message and keeps the user's selection.
      throw e;
    } finally {
      setOpenPickerId(null);
      setPickerTransferStep(false);
      setTransferMatches([]);
    }
  }

  async function unlinkFromProject(txId: string, projectId: string) {
    setLinkingProj(true);
    try {
      await fetch(`${API}/projects/${projectId}/unlink/${txId}`, { method: 'PATCH', credentials: 'include' });
      setTransactions((prev) => prev.map((t) =>
        t.id === txId ? { ...t, projectId: null, projectCategoryId: null } : t,
      ));
      setOpenPickerId(null); setPickerProjectDrill(null);
    } finally { setLinkingProj(false); }
  }

  async function unsplitTransaction(tx: Transaction) {
    const parentId = tx.parentId!;
    const res = await fetch(`${API}/transactions/${tx.id}/unsplit`, {
      method: 'DELETE', credentials: 'include',
    });
    if (!res.ok) return;
    const restored: Transaction = await res.json();
    setTransactions((prev) => [
      restored,
      ...prev.filter((t) => t.parentId !== parentId && t.id !== parentId),
    ]);
  }

  async function markProjectAsSold(txId: string, projectId: string) {
    setMarkAsSaleSaving(true);
    try {
      const tx   = transactions.find((t) => t.id === txId);
      const proj = projects.find((p) => p.id === projectId);
      if (!tx || !proj) return;
      const saleIncomeCat = proj.categories?.find((c) => c.name === 'Sale Income');
      await fetch(`${API}/projects/${projectId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ status: 'sold', salePrice: Math.abs(Number(tx.amount)), saleDate: tx.date }),
      });
      await fetch(`${API}/projects/${projectId}/link/${txId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ projectCategoryId: saleIncomeCat?.id ?? null }),
      });
      setTransactions((prev) => prev.map((t) =>
        t.id === txId ? { ...t, projectId, projectCategoryId: saleIncomeCat?.id ?? null } : t,
      ));
      setProjects((prev) => prev.map((p) => p.id === projectId ? { ...p, status: 'sold' } : p));
      setOpenPickerId(null); setPickerProjectDrill(null); setMarkAsSaleConfirm(null);
    } finally { setMarkAsSaleSaving(false); }
  }

  /* ── sync all Plaid accounts ── */
  async function syncAll() {
    const plaid = accounts.filter((a) => a.provider === 'plaid' && a.plaidItemId);
    if (!plaid.length) return;
    setSyncing(true);
    await Promise.all(plaid.map((a) =>
      fetch(`${API}/plaid/sync/${a.plaidItemId}`, { method: 'POST', credentials: 'include' }),
    ));
    await loadTransactions();
    setSyncing(false);
  }

  /* ── add account inline ── */
  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    setAddAccError('');
    const duplicate = accounts.some(
      (a) => a.bankName.toLowerCase() === newAcc.bankName.toLowerCase() &&
             a.accountName.toLowerCase() === newAcc.accountName.toLowerCase(),
    );
    if (duplicate) { setAddAccError('An account with this name already exists.'); return; }
    setAddingAcc(true);
    try {
      const res = await fetch(`${API}/bank-accounts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ ...newAcc, balance: newAcc.openingBalance ? parseFloat(newAcc.openingBalance) : 0 }),
      });
      const created: BankAccount = await res.json();
      setAccounts((prev) => [...prev, created]);
      setImportAccount(created);
      setShowImportPicker(false);
      setShowAddAccForm(false);
      setNewAcc({ bankName: '', accountName: '', accountType: 'checking', color: '#9B6DFF', currency: 'USD', openingBalance: '' });
    } finally { setAddingAcc(false); }
  }

  /* ── derived data ── */
  // Excluded from income/expense totals: transfers between own accounts, and debt repayments
  const isTransfer = (t: Transaction) => t.categoryRef?.type === 'transfer' || !!t.debtId;
  /** Neither income nor spending: transfers plus money moved into savings. */
  const isNonSpending = (t: Transaction) => isTransfer(t) || t.categoryRef?.type === 'savings';
  const openDebts = debts.filter((d) => d.status === 'open');
  /* Still waiting for a category: not transfers, not project rows, and not the
     internal movements of a tracking account (investment, mortgage…), which are
     net-worth only and never need one. */
  const needsCategory = (t: Transaction) => !t.categoryId && !t.projectId && !isTransfer(t) && !isTrackingAccount(t.bankAccount?.accountType ?? '');
  /* Brokerage buys and sells live on their own Trades tab: they move money between
     the cash and the holdings of one investment account, so every other tab, count,
     stat and insight reads `ledger` (everything but trades). Cash activity on the
     same account — deposits, dividends, interest, fees — stays in the ledger. */
  const { ledger, trades } = useMemo(() => splitTrades(transactions), [transactions]);
  const prevLedger = useMemo(() => splitTrades(prevTransactions).ledger, [prevTransactions]);
  const tradeSummary = useMemo(() => summarizeTrades(trades), [trades]);
  /* The stat strip is cash flow, the same rule the dashboard uses: a tracking
     account's rows (investment, mortgage…) are net-worth only and never income
     or spending, however the row is signed. */
  const cashFlowRows = (rows: Transaction[]) => rows.filter((t) => !isTrackingAccount(t.bankAccount?.accountType ?? ''));
  const uncategorizedCount = ledger.filter((t) => needsCategory(t)).length;
  /* Current + previous window: gives buildRecurringMap the ≥2 months it needs
     to detect repeats even inside a one-month view. Declared before `visible`,
     which calls isRecurringTx during the same render pass. */
  const recurringMap = useMemo(
    () => buildRecurringMap([...ledger, ...prevLedger].filter((t) => Number(t.amount) < 0)),
    [ledger, prevLedger]
  );
  const statMonth = period.kind === 'month' ? period.month : from.slice(0, 7);
  const prevStatMonth = prevRange ? prevRange.from.slice(0, 7) : '';
  const recurringTotalIn = (mo: string) =>
    [...recurringMap.values()]
      .filter((r) => r.occurrences.some((o) => o.month === mo))
      .reduce((s, r) => s + r.medianAmount, 0);
  const recurringNowTotal  = recurringTotalIn(statMonth);
  const recurringPrevTotal = prevStatMonth ? recurringTotalIn(prevStatMonth) : 0;

  const isRecurringTx = (t: Transaction) => Number(t.amount) < 0 && recurringMap.has(normalize(t.name));
  const visible = (filter === 'trades' ? trades : ledger).filter((t) => {
    if (filter === 'uncategorized' && !needsCategory(t)) return false;
    if (filter === 'expense'       && (Number(t.amount) >= 0 || isNonSpending(t))) return false;
    if (filter === 'income'        && (Number(t.amount) < 0  || isNonSpending(t))) return false;
    if (filter === 'recurring'     && !isRecurringTx(t)) return false;
    if (accountFilter !== 'all'    && t.bankAccountId !== accountFilter) return false;
    if (categoryFilter !== 'all'   && t.categoryId !== categoryFilter) return false;
    if (!matchesSource(t, sourceFilter, importFilter?.id ?? null)) return false;
    if (search && !t.name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });
  /* Sorting: date modes reorder the day groups; amount modes keep the day
     grouping and reorder rows within each day. */
  if (sortMode === 'date-asc') visible.sort((a, b) => a.date.localeCompare(b.date));
  else if (sortMode === 'amount-desc') visible.sort((a, b) => b.date.localeCompare(a.date) || Math.abs(Number(b.amount)) - Math.abs(Number(a.amount)));
  else if (sortMode === 'amount-asc')  visible.sort((a, b) => b.date.localeCompare(a.date) || Math.abs(Number(a.amount)) - Math.abs(Number(b.amount)));

  /* Top-level groups (bank, income/expense or recurring), then by date within each */
  const groups = groupTransactions(visible, groupBy, { isNonSpending, isRecurring: isRecurringTx });

  const hasPlaid = accounts.some((a) => a.provider === 'plaid');

  /* Collapse state — accounts */
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  function toggleCollapse(id: string) {
    setCollapsed((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.id));

  /* Collapse state — date groups (key = accountId::date) */
  const [collapsedDates, setCollapsedDates] = useState<Set<string>>(new Set());
  function toggleCollapseDate(key: string) {
    setCollapsedDates((prev) => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
  }

  const insightsMonth = period.kind === 'month' ? period.month : from.slice(0, 7);

  function handleSubscriptionChange(next: SubscriptionStore) {
    setSubscriptions(next);
    localStorage.setItem('cofre:subscriptions', JSON.stringify(next));
  }

  function handleNoteUpdate(txId: string, note: string | null) {
    setTransactions((ts) => ts.map((t) => t.id === txId ? { ...t, note } : t));
    setSelectedTx((prev) => prev?.id === txId ? { ...prev, note } : prev);
  }

  /* The account / category selects, rendered once in the desktop filter row (`phone`
     false: compact, prefixed labels) and once in the phone sheet (`phone` true:
     full-width, labelled by a caption so the options stay short). Sort is in the
     sheet at every width (`sortSelect`). */
  const selectCls = (phone: boolean) => phone
    ? 'w-full px-3 py-2.5 text-sm font-medium rounded-xl outline-none cursor-pointer truncate'
    : 'px-3 py-2 text-xs font-semibold rounded-xl outline-none cursor-pointer truncate';
  const selectStyle = (phone: boolean) => ({ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: phone ? 'var(--color-text-primary)' : 'var(--color-text-secondary)' });
  const sortSelect = (
    <select value={sortMode} onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
      aria-label="Sort transactions" className={selectCls(true)} style={selectStyle(true)} data-testid="tx-sort">
      <option value="date-desc">Newest first</option>
      <option value="date-asc">Oldest first</option>
      <option value="amount-desc">Amount: high → low</option>
      <option value="amount-asc">Amount: low → high</option>
    </select>
  );
  const filterSelects = (phone: boolean) => {
    const cls = selectCls(phone);
    const style = selectStyle(phone);
    return (
      <>
        <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)}
          aria-label="Filter by account" className={`${cls} ${phone ? '' : 'max-w-52'}`} style={style}>
          <option value="all">{phone ? 'All accounts' : 'Account: All accounts'}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>{a.bankName} · {a.accountName}</option>
          ))}
          {closedAccounts.map((a) => (
            <option key={a.id} value={a.id}>{a.bankName} · {a.accountName} (closed)</option>
          ))}
        </select>
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category" className={`${cls} ${phone ? '' : 'max-w-48'}`} style={style}>
          <option value="all">{phone ? 'All categories' : 'Category: All'}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
          ))}
        </select>
        <select value={sourceFilter} onChange={(e) => { if (isSourceFilter(e.target.value)) setSourceFilter(e.target.value); }}
          aria-label="Filter by source" data-testid="tx-source" className={`${cls} ${phone ? '' : 'max-w-44'}`} style={style}>
          {SOURCE_FILTERS.map((o) => (
            <option key={o.id} value={o.id}>{phone ? o.short : o.label}</option>
          ))}
        </select>
      </>
    );
  };

  /* ════════════════════════════════════════════════════════════ */
  return (
    <div className="contents">

      <main className="flex-1 overflow-y-auto min-w-0 pt-14 md:pt-0">

        {/* ── Sticky header (desktop only — too tall to pin on narrow viewports) ── */}
        {/* ── Sticky header (desktop only — too tall to pin on narrow viewports). The bell
            and the avatar that used to sit here are gone: the sidebar shows the account and
            there is no notification surface yet. ── */}
        <PageHeader sticky="md" title="Transactions" subtitle="Track, review and organize your money" phoneSubtitle={false}
          period={<PeriodPicker mode="range" max={null} value={period} onChange={setPeriod} />}
          actions={<>
              {/* Financial Intelligence column — a remembered toggle, xl only */}
              {/* The wrapper hides it below xl: HeaderAction's own inline-flex would win over a hidden class */}
              <span className="hidden xl:contents">
                <HeaderAction onClick={() => setInsightsOpen(!insightsOpen)} label={insightsOpen ? 'Hide insights' : 'Insights'} icon={<SparkIcon />}
                  aria-expanded={insightsOpen} title={insightsOpen ? 'Hide the Financial Intelligence column' : 'Show the Financial Intelligence column'} />
              </span>
              {/* New manual transaction — the page's primary action (the phone top bar shows it below md) */}
              <HeaderAction primary onClick={() => { setManualTxError(''); setShowManualTx(true); }} label="New" icon={<PlusIcon />} />
              {/* Import CSV (icon-only on phones) */}
              <div className="relative" ref={importBtnRef}>
                <button onClick={() => { setShowImportPicker((v) => !v); setShowAddAccForm(false); setAddAccError(''); }}
                  aria-label="Import transactions from CSV" title="Import CSV"
                  className="flex items-center gap-2 px-2.5 sm:px-3 py-2 text-sm font-semibold rounded-xl transition-all hover:brightness-110"
                  style={{ background: 'color-mix(in srgb, var(--color-primary) 15%, transparent)', border: '1px solid color-mix(in srgb, var(--color-primary) 28%, transparent)', color: 'var(--color-primary)' }}>
                  <UploadIcon />
                  <span className="hidden sm:inline">Import CSV</span>
                </button>
                {showImportPicker && (
                  <div className="absolute right-0 top-full mt-2 z-30 rounded-2xl overflow-hidden"
                    style={{
                      background: 'var(--popover-bg)',
                      border: 'var(--glass-border)',
                      boxShadow: 'var(--glass-shadow)',
                      minWidth: '280px',
                    }}>

                    {!showAddAccForm ? (
                      /* ── Account list ── */
                      <>
                        {/* File-first entry: auto-detect account */}
                        <button
                          onClick={() => { setShowFileImport(true); setShowImportPicker(false); }}
                          className="w-full flex items-center gap-3 px-4 py-3 text-left transition-all hover:brightness-110"
                          style={{ borderBottom: '1px solid var(--color-border)', color: 'var(--color-primary)' }}
                        >
                          <UploadIcon />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold">Import files — auto-detect accounts</p>
                            <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>Drop one or many CSVs; we&apos;ll match each to the right account</p>
                          </div>
                        </button>
                        <div className="px-4 pt-3.5 pb-2 flex items-center gap-2"
                          style={{ borderBottom: '1px solid var(--color-border)' }}>
                          <span className="text-fine font-bold tracking-widest uppercase flex-1"
                            style={{ color: 'color-mix(in srgb, var(--color-primary) 80%, transparent)' }}>Select account to import into</span>
                        </div>

                        {(() => {
                          const importableAccounts = accounts.filter((a) => isImportable(a.accountType));
                          return importableAccounts.length === 0 ? (
                          <p className="px-4 py-3 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                            No bank accounts yet — create one below.
                          </p>
                        ) : (
                          <div className="py-1.5">
                            {importableAccounts.map((a) => {
                              const c = a.color || '#9B6DFF';
                              return (
                                <button key={a.id}
                                  onClick={() => { setImportAccount(a); setShowImportPicker(false); }}
                                  className="w-full flex items-center gap-3 px-3 py-2.5 text-left transition-all group"
                                  style={{ borderLeft: '3px solid transparent' }}
                                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = `${c}12`; (e.currentTarget as HTMLElement).style.borderLeftColor = `${c}80`; }}
                                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = 'transparent'; (e.currentTarget as HTMLElement).style.borderLeftColor = 'transparent'; }}>
                                  {/* Composite icon: bank logo + type badge — mirrors the account cards */}
                                  {(() => {
                                    const bankMeta = BANKS.find((b) => b.name === a.bankName);
                                    const isCash   = a.accountType === 'cash';
                                    return (
                                      <div className="relative shrink-0" style={{ width: 32, height: 32 }}>
                                        <div className="w-full h-full rounded-xl flex items-center justify-center overflow-hidden"
                                          style={{ background: isCash ? `${c}25` : 'white', border: `1px solid ${c}35` }}>
                                          {isCash ? (
                                            <span style={{ fontSize: 16 }}>💵</span>
                                          ) : bankMeta ? (
                                            <BankLogo bank={bankMeta} size={22} radius={5} />
                                          ) : (
                                            <AccountTypeIcon type={a.accountType} size={16} />
                                          )}
                                        </div>
                                        {!isCash && (
                                          <div className="absolute -bottom-1 -right-1 w-[17px] h-[17px] rounded-lg flex items-center justify-center"
                                            style={{ background: c, color: '#fff', border: '2px solid var(--popover-bg)' }}>
                                            <AccountTypeIcon type={a.accountType} size={10} />
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm font-semibold truncate" style={{ color: 'var(--color-text-primary)' }}>{a.bankName}</p>
                                    <p className="text-fine truncate" style={{ color: 'var(--color-text-muted)' }}>{a.accountName}</p>
                                  </div>
                                  {(() => { const tc = accountTypeMeta(a.accountType).accent; return (
                                  <span className="text-fine font-semibold px-1.5 py-0.5 rounded-md capitalize shrink-0"
                                    style={{ background: `color-mix(in srgb, ${tc} 16%, transparent)`, color: tc, border: `1px solid color-mix(in srgb, ${tc} 32%, transparent)` }}>
                                    {a.accountType}
                                  </span>
                                  ); })()}
                                </button>
                              );
                            })}
                          </div>
                        );
                        })()}

                        <div style={{ borderTop: '1px solid var(--color-border)' }} />
                        <button
                          onClick={() => { setShowAddAccForm(true); setAddAccError(''); }}
                          className="w-full flex items-center gap-2.5 px-4 py-3 text-xs font-semibold transition-colors hover:bg-white/5"
                          style={{ color: 'var(--color-primary)' }}>
                          <span className="w-5 h-5 rounded-lg flex items-center justify-center text-sm"
                            style={{ background: 'color-mix(in srgb, var(--color-primary) 15%, transparent)' }}>+</span>
                          Create new account
                        </button>
                      </>
                    ) : (
                      /* ── Inline add account form ── */
                      <form onSubmit={handleAddAccount} className="flex flex-col gap-3">
                        <div className="flex items-center gap-2 px-4 py-3"
                          style={{ borderBottom: '1px solid var(--color-border)' }}>
                          <button type="button" onClick={() => { setShowAddAccForm(false); setAddAccError(''); }}
                            className="w-6 h-6 rounded-lg flex items-center justify-center hover:bg-[var(--color-elevated)]"
                            style={{ color: 'var(--color-text-muted)', fontSize: '14px' }}>
                            ←
                          </button>
                          <p className="text-xs font-bold flex-1" style={{ color: 'var(--color-text-primary)' }}>New Account</p>
                        </div>

                        <div className="px-4 flex flex-col gap-2.5 pb-4">
                        <BankSelect
                          value={newAcc.bankName}
                          onChange={(v: string) => setNewAcc((f) => ({ ...f, bankName: v }))}
                          compact
                          inputStyle={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', borderRadius: '8px', color: 'var(--color-text-primary)' }}
                        />

                        <input required placeholder="Account name (e.g. Checking)" value={newAcc.accountName}
                          onChange={(e) => setNewAcc((f) => ({ ...f, accountName: e.target.value }))}
                          className="w-full px-3 py-2 text-xs rounded-lg outline-none"
                          style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }} />

                        <div className="flex gap-2">
                          {/* Custom account type dropdown */}
                          <div className="flex-1 relative">
                            <button type="button" onClick={() => setNewAccTypeOpen((o) => !o)}
                              className="w-full px-2 py-2 text-xs rounded-lg flex items-center justify-between gap-1"
                              style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }}>
                              <span>{accountTypeLabel(newAcc.accountType)}</span>
                              <svg width="8" height="8" viewBox="0 0 12 12" fill="none" style={{ opacity: 0.4, flexShrink: 0 }}>
                                <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </button>
                            {newAccTypeOpen && (
                              <div className="absolute top-full left-0 right-0 mt-1 rounded-lg overflow-y-auto z-50"
                                style={{ background: 'var(--popover-bg)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)', maxHeight: '240px' }}>
                                {ACCOUNT_GROUPS.map((grp) => (
                                  <div key={grp.group}>
                                    <p className="px-3 pt-2 pb-0.5 text-fine font-bold uppercase tracking-widest"
                                      style={{ color: 'var(--color-text-muted)' }}>{grp.label}</p>
                                    {grp.types.map((meta) => {
                                      const val = meta.value;
                                      return (
                                        <button key={val} type="button"
                                          onClick={() => { setNewAcc((f) => ({ ...f, accountType: val })); setNewAccTypeOpen(false); }}
                                          className="w-full px-3 py-2 text-xs text-left transition-colors flex items-center gap-2"
                                          style={{ background: newAcc.accountType === val ? 'color-mix(in srgb, var(--color-primary) 15%, transparent)' : 'transparent', color: newAcc.accountType === val ? 'var(--color-primary)' : 'var(--color-text-primary)' }}
                                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--color-elevated)')}
                                          onMouseLeave={(e) => (e.currentTarget.style.background = newAcc.accountType === val ? 'color-mix(in srgb, var(--color-primary) 15%, transparent)' : 'transparent')}>
                                          <AccountTypeIcon type={val} size={14} />{meta.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <select value={newAcc.currency} onChange={(e) => setNewAcc((f) => ({ ...f, currency: e.target.value }))}
                            className="px-2 py-2 text-xs rounded-lg outline-none appearance-none"
                            style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }}>
                            {['USD','EUR','GBP','MXN','BRL','CAD'].map((c) => <option key={c}>{c}</option>)}
                          </select>
                        </div>

                        {/* Color swatches */}
                        <div className="flex items-center gap-2">
                          {ACC_COLORS.map((c) => (
                            <button key={c} type="button" onClick={() => setNewAcc((f) => ({ ...f, color: c }))}
                              className="w-5 h-5 rounded-full transition-transform hover:scale-110 shrink-0"
                              style={{ background: c, outline: newAcc.color === c ? `2px solid ${c}` : 'none', outlineOffset: '2px' }} />
                          ))}
                        </div>

                        {/* Opening balance */}
                        <div className="flex flex-col gap-1">
                          <label className="text-fine font-semibold"
                            style={{ color: 'var(--color-text-muted)' }}>
                            {newAcc.accountType === 'loan' ? 'Amount currently owed to you' : 'Opening balance'}{' '}
                            <span className="opacity-50">(optional)</span>
                          </label>
                          <input
                            type="number" min="0" step="0.01" placeholder="0.00"
                            value={newAcc.openingBalance}
                            onChange={(e) => setNewAcc((f) => ({ ...f, openingBalance: e.target.value }))}
                            className="w-full px-3 py-2 text-xs rounded-lg outline-none"
                            style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }} />
                        </div>

                        {addAccError && (
                          <p className="text-fine" style={{ color: 'var(--color-rose)' }}>{addAccError}</p>
                        )}

                        <button type="submit" disabled={addingAcc}
                          className="btn-gold w-full py-2.5 text-xs font-bold rounded-xl transition-all disabled:opacity-50"
>
                          {addingAcc ? 'Creating…' : 'Create & Import'}
                        </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>

              {/* Sync (Plaid only; icon-only on phones) */}
              {hasPlaid && (
                <button onClick={syncAll} disabled={syncing} aria-label={syncing ? 'Syncing bank accounts' : 'Sync bank accounts'} title="Sync Plaid"
                  className="flex items-center gap-2 px-2.5 sm:px-3 py-2 text-sm font-semibold rounded-xl transition-all hover:brightness-110 disabled:opacity-50"
                  style={{ background: 'color-mix(in srgb, var(--color-green) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--color-green) 25%, transparent)', color: 'var(--color-green)' }}>
                  <span style={{ display: 'inline-block', animation: syncing ? 'spin 1s linear infinite' : 'none' }}>
                    <SyncIcon />
                  </span>
                  <span className="hidden sm:inline">{syncing ? 'Syncing…' : 'Sync Plaid'}</span>
                </button>
              )}
          </>}>
          {/* ── Stat strip ── */}
          <StatStrip
            transactions={cashFlowRows(ledger)}
            prev={cashFlowRows(prevLedger)}
            recurringNow={recurringNowTotal}
            recurringPrev={recurringPrevTotal}
            prevLabel={prevRange?.label ?? 'prior period'}
            loading={loading}
          />

          {/* ── Search + filters ── */}
          {/* Phones: search + a "Filters" button (opens the sheet with sort / account / category /
              group-by). From sm the account and category selects sit on the row and the same
              button, "Sort & group", opens the sheet with sort, grouping and collapse (D1,
              2026-11-14: the row used to hold sort too and a second row the group-by strip). */}
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-1 sm:min-w-44">
              <div className="relative flex-1 min-w-0">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--color-text-muted)' }}><SearchIcon /></span>
                <input value={search} onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search merchants or notes"
                  className="w-full pl-9 pr-3 py-2 text-sm outline-none rounded-xl"
                  style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }} />
              </div>
              <button type="button" onClick={() => setFiltersOpen(true)} data-testid="tx-filters-button"
                className="sm:hidden relative flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-semibold shrink-0"
                style={sheetBadge > 0
                  ? { background: 'color-mix(in srgb, var(--color-primary) 18%, transparent)', border: '1px solid color-mix(in srgb, var(--color-primary) 40%, transparent)', color: 'var(--color-primary)' }
                  : { background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                aria-label={sheetBadge > 0 ? `Filters, ${sheetBadge} active` : 'Filters'} aria-haspopup="dialog" aria-expanded={filtersOpen}>
                <SlidersIcon />
                Filters
                {sheetBadge > 0 && (
                  <span className="min-w-4 h-4 px-1 rounded-full text-fine font-bold flex items-center justify-center"
                    style={{ background: 'var(--color-primary)', color: 'white' }}>{sheetBadge}</span>
                )}
              </button>
            </div>
            <span className="hidden sm:contents">{filterSelects(false)}</span>
            <button type="button" onClick={() => setFiltersOpen(true)} data-testid="tx-sort-group-button"
              className="hidden sm:flex relative items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-semibold shrink-0 transition-colors hover:brightness-110"
              style={sheetBadge > 0
                ? { background: 'color-mix(in srgb, var(--color-primary) 18%, transparent)', border: '1px solid color-mix(in srgb, var(--color-primary) 40%, transparent)', color: 'var(--color-primary)' }
                : { background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
              aria-label={sheetBadge > 0 ? `Sort and group, ${sheetBadge} changed` : 'Sort and group'} aria-haspopup="dialog" aria-expanded={filtersOpen}>
              <SlidersIcon />
              Sort &amp; group
              {sheetBadge > 0 && (
                <span className="min-w-4 h-4 px-1 rounded-full text-fine font-bold flex items-center justify-center"
                  style={{ background: 'var(--color-primary)', color: 'white' }}>{sheetBadge}</span>
              )}
            </button>
            {filtersActive && (
              <button
                onClick={clearFilters}
                className="hidden sm:flex w-9 h-9 rounded-xl items-center justify-center transition-colors hover:bg-[var(--color-elevated)]"
                style={{ border: '1px solid var(--color-border)', color: 'var(--color-text-secondary)' }}
                title="Clear search, sort and filters" aria-label="Clear search, sort and filters">
                <SlidersIcon />
              </button>
            )}
          </div>

          {/* ── One import: the chip names the run; × goes back to the whole ledger ── */}
          {importFilter && (
            <div className="flex items-center gap-2 flex-wrap" data-testid="tx-import-chip">
              <span className="inline-flex items-center gap-1.5 max-w-full pl-2.5 pr-1 py-1 rounded-lg text-xs font-semibold"
                style={{ background: 'color-mix(in srgb, var(--color-primary) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--color-primary) 35%, transparent)', color: 'var(--color-primary)' }}>
                <span aria-hidden="true">📄</span>
                <span className="truncate">
                  {importFilter.record
                    ? importChipLabel(importFilter.record)
                    : importChipLabel({ fileName: null, fromDate: null, toDate: null, remaining: ledger.filter((t) => t.importId === importFilter.id).length })}
                </span>
                <button type="button" onClick={() => setImportFilter(null)} aria-label="Show every transaction again"
                  className="w-5 h-5 rounded-md flex items-center justify-center hover:bg-[var(--color-elevated)]">×</button>
              </span>
              <span className="text-fine" style={{ color: 'var(--color-text-muted)' }}>Showing only this import&apos;s rows</span>
            </div>
          )}

          {/* ── Status tabs ── */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap min-w-0 max-w-full">
              {/* The strip scrolls sideways on narrow phones rather than pushing the page wider. */}
              <StretchTabs ariaLabel="Show" value={filter} onChange={setFilter}
                items={[
                  { id: 'all',       label: 'All',       count: ledger.length },
                  { id: 'expense',   label: 'Expenses',  count: ledger.filter((t) => Number(t.amount) < 0).length },
                  { id: 'income',    label: 'Income',    count: ledger.filter((t) => Number(t.amount) >= 0).length },
                  { id: 'recurring', label: 'Recurring', count: ledger.filter(isRecurringTx).length },
                  /* Brokerage buys / sells, only once an investment account has some. */
                  ...(trades.length > 0 ? [{ id: 'trades' as Filter, label: 'Trades', count: trades.length }] : []),
                  /* Phones: the uncategorized pill joins this row as an amber tab (the pill
                     itself and the group-by control are desktop-only there). */
                  {
                    id: 'uncategorized', label: 'Uncategorized', count: uncategorizedCount, className: 'sm:hidden',
                    tone: uncategorizedCount > 0 ? 'amber' : 'primary',
                    icon: uncategorizedCount > 0 ? <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--color-amber)' }} /> : undefined,
                  },
                ] as StretchTabItem<Filter>[]} />
            </div>
            {/* One status line in place of the uncategorized / total / collapse chips
                (D1): the count the tabs already show stays out of it on phones. */}
            <p className="hidden sm:flex items-center gap-x-2 flex-wrap text-xs" data-testid="tx-status"
              style={{ color: 'var(--color-text-muted)' }}>
              <span>{groupBy === DEFAULT_GROUP_BY ? `${groups.length} day${groups.length === 1 ? '' : 's'}` : `${ledger.length} transaction${ledger.length === 1 ? '' : 's'}`}</span>
              <span aria-hidden="true">·</span>
              <button type="button" onClick={() => setFilter(filter === 'uncategorized' ? 'all' : 'uncategorized')}
                className="font-semibold transition-opacity hover:opacity-80"
                aria-pressed={filter === 'uncategorized'}
                style={{ color: uncategorizedCount > 0 ? 'var(--color-amber)' : 'var(--color-green)', textDecoration: filter === 'uncategorized' ? 'underline' : 'none', textUnderlineOffset: 3 }}>
                {uncategorizedCount > 0 ? `${uncategorizedCount} uncategorized` : 'All categorized'}
              </button>
              {groups.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <button type="button"
                    onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.id)))}
                    className="transition-colors hover:text-[var(--color-text-secondary)]">
                    {allCollapsed ? 'Expand all' : 'Collapse all'}
                  </button>
                </>
              )}
            </p>
          </div>
        </PageHeader>

        {/* ── Transaction list. Rises in once on mount; a filter change just re-renders
            the groups (no key here: remounting hundreds of rows on every tab was slow). ── */}
        <Stagger className="px-3 sm:px-6 py-4 sm:py-5 flex flex-col gap-4">
          {filter === 'trades' && !loading && (
            <StaggerItem className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-xs"
              style={{ ...glass, borderRadius: 'var(--radius-card)', color: 'var(--color-text-secondary)' }}
              data-testid="trades-summary">
              <span className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                {tradeSummary.count} trade{tradeSummary.count === 1 ? '' : 's'}
              </span>
              <span>Bought <strong style={{ color: 'var(--color-text-primary)' }}>${tradeSummary.bought.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></span>
              <span>Sold <strong style={{ color: 'var(--color-text-primary)' }}>${tradeSummary.sold.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong></span>
              <span>Net to cash <strong style={{ color: tradeSummary.net >= 0 ? 'var(--color-green)' : 'var(--color-text-primary)' }}>{formatAmount(tradeSummary.net)}</strong></span>
              <span className="basis-full sm:basis-auto sm:ml-auto" style={{ color: 'var(--color-text-muted)' }}>
                Buys and sells move money between cash and holdings inside the account — nothing to categorize. Deposits, dividends and interest stay in All.
              </span>
            </StaggerItem>
          )}

          {loading ? (
            <p className="py-16 text-center text-sm" style={{ color: 'var(--color-text-muted)' }}>Loading transactions…</p>
          ) : groups.length === 0 ? (
            <div className="py-16 flex flex-col items-center gap-3 text-center"
              style={{ ...glass, borderRadius: 'var(--radius-card)' }}>
              <span className="text-4xl">💸</span>
              <p className="font-semibold">No transactions found</p>
              <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
                {filter === 'uncategorized'
                  ? '✅ All transactions in this period are categorized!'
                  : filter === 'trades'
                    ? 'No buys or sells in this period.'
                    : 'Import a CSV or connect a bank account to get started.'}
              </p>
              {filter !== 'all' && (
                <button onClick={() => setFilter('all')}
                  className="mt-1 text-sm px-3 py-1.5 rounded-lg"
                  style={{ color: 'var(--color-primary)', border: '1px solid color-mix(in srgb, var(--color-primary) 25%, transparent)' }}>
                  Clear filter
                </button>
              )}
            </div>
          ) : (
            groups.map((g) => {
              const accountId  = g.id;
              const txList     = g.txs;
              const acc        = g.kind === 'bank' ? txList[0]?.bankAccount : undefined;
              const isCollapsed = collapsed.has(accountId);
              const accIncome       = txList.filter((t) => Number(t.amount) >= 0 && !isNonSpending(t)).reduce((s, t) => s + Number(t.amount), 0);
              const accExpense      = txList.filter((t) => Number(t.amount) < 0  && !isNonSpending(t)).reduce((s, t) => s + Number(t.amount), 0);
              const accUncategorized = txList.filter((t) => needsCategory(t)).length;
              const accColor        = g.kind === 'bank' ? (acc?.color || '#9B6DFF') : GROUP_COLORS[g.kind];

              const dateMap = txList.reduce<Record<string, Transaction[]>>((m, tx) => {
                (m[tx.date] ??= []).push(tx); return m;
              }, {});
              const dates = Object.keys(dateMap).sort((a, b) => b.localeCompare(a));

              return (
                <StaggerItem key={accountId} className="flex flex-col gap-2">

                  {g.kind === 'day' ? (
                  /* ── Day header (the default flat ledger): the date, its totals, its count ── */
                  <button
                    onClick={() => toggleCollapse(accountId)} data-testid="day-header"
                    className="flex items-center gap-3 px-3 py-2 rounded-xl w-full text-left transition-colors hover:bg-[var(--color-elevated)]"
                    aria-expanded={!isCollapsed}>
                    <span className="text-sm font-bold">{formatDate(g.label)}</span>
                    {accUncategorized > 0 && (
                      <span className="text-fine font-semibold px-1.5 py-0.5 rounded-md"
                        style={{ background: 'color-mix(in srgb, var(--color-amber) 12%, transparent)', color: 'var(--color-amber)' }}>
                        {accUncategorized} uncat.
                      </span>
                    )}
                    <span className="ml-auto flex items-center gap-3 shrink-0">
                      {accIncome > 0 && (
                        <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--color-green)' }}>
                          +${accIncome.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                      )}
                      {accExpense < 0 && (
                        <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--color-orange)' }}>
                          -${Math.abs(accExpense).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                      )}
                      <span className="text-fine px-1.5 py-0.5 rounded-md"
                        style={{ background: 'var(--color-elevated)', color: 'var(--color-text-muted)' }}>
                        {txList.length}
                      </span>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                        style={{ color: 'var(--color-text-muted)', transition: 'transform 0.2s', transform: isCollapsed ? 'rotate(-90deg)' : 'none' }}>
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </span>
                  </button>
                  ) : (
                  /* ── Account / flow / recurring group header ── */
                  <button
                    onClick={() => toggleCollapse(accountId)}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl w-full text-left transition-all hover:brightness-110"
                    style={{
                      background: `linear-gradient(135deg, ${accColor}14 0%, var(--color-surface) 100%)`,
                      backdropFilter: 'var(--glass-blur)', WebkitBackdropFilter: 'var(--glass-blur)',
                      border: `1px solid ${accColor}35`,
                      boxShadow: `0 4px 24px rgba(0,0,0,0.3), inset 0 0 0 1px ${accColor}10`,
                    }}>

                    {/* Composite icon: bank logo + type badge */}
                    {g.kind !== 'bank' ? (
                      <div className="shrink-0 rounded-xl flex items-center justify-center"
                        style={{ width: 38, height: 38, background: `${accColor}22`, border: `1px solid ${accColor}40`, color: accColor }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d={GROUP_ICONS[g.kind]} />
                        </svg>
                      </div>
                    ) : (() => {
                      const bankMeta = BANKS.find((b) => b.name === acc?.bankName);
                      const isCash   = acc?.accountType === 'cash';
                      return (
                        <div className="relative shrink-0" style={{ width: 38, height: 38 }}>
                          {/* Main bank logo or cash icon */}
                          <div className="w-full h-full rounded-xl flex items-center justify-center overflow-hidden"
                            style={{ background: isCash ? `${accColor}25` : 'white', border: `1px solid ${accColor}30` }}>
                            {isCash ? (
                              <span style={{ fontSize: 20 }}>💵</span>
                            ) : bankMeta ? (
                              <BankLogo bank={bankMeta} size={28} radius={6} />
                            ) : (
                              <AccountTypeIcon type={acc?.accountType ?? ''} size={20} />
                            )}
                          </div>
                          {/* Type badge overlay — bottom-right */}
                          {!isCash && acc?.accountType && (
                            <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-lg flex items-center justify-center"
                              style={{ background: accColor, border: '2px solid rgba(15,15,24,0.9)' }}>
                              <AccountTypeIcon type={acc.accountType} size={11} />
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold truncate">{g.kind === 'bank' ? (acc?.bankName ?? 'Unknown Bank') : g.label}</p>
                      <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                        <p className="text-xs truncate" style={{ color: 'var(--color-text-secondary)' }}>
                          {g.kind === 'bank' ? acc?.accountName : g.hint}
                        </p>
                        {acc?.accountType && (() => { const tc = accountTypeMeta(acc.accountType).accent; return (
                          <span className="text-fine font-semibold px-1.5 py-0.5 rounded-full shrink-0 capitalize"
                            style={{ background: `color-mix(in srgb, ${tc} 18%, transparent)`, color: tc, border: `1px solid color-mix(in srgb, ${tc} 38%, transparent)` }}>
                            {acc.accountType}
                          </span>
                          ); })()}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {accIncome > 0 && (
                        <span className="text-xs font-semibold hidden sm:block" style={{ color: 'var(--color-green)' }}>
                          +${accIncome.toFixed(2)}
                        </span>
                      )}
                      {accExpense < 0 && (
                        <span className="text-xs font-semibold hidden sm:block" style={{ color: 'var(--color-orange)' }}>
                          -${Math.abs(accExpense).toFixed(2)}
                        </span>
                      )}
                      <span className="text-xs px-2 py-0.5 rounded-full"
                        style={{ background: 'var(--color-elevated)', color: 'var(--color-text-muted)' }}>
                        {txList.length}
                      </span>
                      {accUncategorized > 0 && (
                        <span className="text-xs px-2 py-0.5 rounded-full font-semibold"
                          style={{ background: 'color-mix(in srgb, var(--color-amber) 15%, transparent)', color: 'var(--color-amber)' }}>
                          {accUncategorized} uncat.
                        </span>
                      )}
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                        strokeLinecap="round" strokeLinejoin="round"
                        style={{ color: 'var(--color-text-muted)', transition: 'transform 0.2s', transform: isCollapsed ? 'rotate(-90deg)' : 'none' }}>
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </div>
                  </button>
                  )}

                  {/* ── Date groups (shown when expanded). A day group is one date, so it
                      shows its rows directly — no trunk, branch or second header. ── */}
                  {!isCollapsed && (
                  <div className="relative flex flex-col gap-2" style={g.kind === 'day' ? undefined : { paddingLeft: '28px' }}>
                    {/* Main vertical trunk line on the far left */}
                    {g.kind !== 'day' && <div className="absolute pointer-events-none"
                      style={{
                        left: '10px',
                        top: 0,
                        bottom: '16px',
                        width: '2px',
                        background: `linear-gradient(to bottom, ${accColor}80, ${accColor}08)`,
                        borderRadius: '1px',
                      }} />}
                  {dates.map((date, dateIdx) => {
                    const dateKey       = `${accountId}::${date}`;
                    const dateCollapsed = g.kind !== 'day' && collapsedDates.has(dateKey);
                    const dayUncategorized = dateMap[date].filter((t) => needsCategory(t)).length;
                    const isLast = dateIdx === dates.length - 1;
                    return (
                    <div key={date} className="relative">
                      {g.kind !== 'day' && <>
                      {/* Curved branch connector: down from trunk then right */}
                      <div className="absolute pointer-events-none"
                        style={{
                          left: '-18px',
                          top: '0',
                          width: '16px',
                          height: '14px',
                          borderLeft: `2px solid ${accColor}${isLast ? '40' : '60'}`,
                          borderBottom: `2px solid ${accColor}60`,
                          borderBottomLeftRadius: '10px',
                        }} />
                      {/* Date header — collapsible */}
                      <button
                        onClick={() => toggleCollapseDate(dateKey)}
                        className="w-full flex items-center gap-2 px-2 py-1.5 mb-1 rounded-lg transition-colors hover:bg-white/5 text-left">
                        <span className="text-fine font-bold tracking-wider uppercase flex-1"
                          style={{ color: 'var(--color-text-muted)' }}>
                          {formatDate(date)}
                        </span>
                        {dayUncategorized > 0 && (
                          <span className="text-fine font-semibold px-1.5 py-0.5 rounded-md"
                            style={{ background: 'color-mix(in srgb, var(--color-amber) 12%, transparent)', color: 'var(--color-amber)' }}>
                            {dayUncategorized} uncat.
                          </span>
                        )}
                        <span className="text-fine px-1.5 py-0.5 rounded-md"
                          style={{ background: 'var(--color-elevated)', color: 'var(--color-text-muted)' }}>
                          {dateMap[date].length}
                        </span>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"
                          strokeLinecap="round" strokeLinejoin="round"
                          style={{ color: 'var(--color-text-muted)', transition: 'transform 0.2s', transform: dateCollapsed ? 'rotate(-90deg)' : 'none', flexShrink: 0 }}>
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </button>
                      </>}

                      {!dateCollapsed && (
                      <div className="flex flex-col overflow-hidden"
                        style={{ ...glass, borderRadius: 'var(--radius-card)' }}>
                        {dateMap[date].map((tx, i) => {
                        const amount       = Number(tx.amount);
                        const isIncome     = amount >= 0;
                        const cat          = tx.categoryRef;
                        const txIsTransfer = isTransfer(tx);
                        const isOpen       = openPickerId === tx.id;
                        const primaryType   = isIncome ? 'income' : 'expense';
                        const secondaryType = isIncome ? 'expense' : 'income';
                        const searchQ       = pickerSearch.toLowerCase();
                        const pickerCats    = categories.filter((c) => (c.type === primaryType || c.type === 'transfer' || c.type === 'savings') && (!searchQ || c.name.toLowerCase().includes(searchQ)));
                        const pickerCatsAlt = categories.filter((c) => c.type === secondaryType && (!searchQ || c.name.toLowerCase().includes(searchQ)));
                        const needsCategory = !tx.categoryId && !tx.projectId && !tx.debtId && !txIsTransfer;

                        /* What the row's action cluster is allowed to offer. A split
                           parent must be recombined before it can be deleted, and
                           editing stays manual-only: a materialised recurring
                           occurrence would silently drift from the rule behind it. */
                        const canDelete  = DELETABLE_SOURCES.has(tx.source) && !tx.isSplitParent;
                        const canEdit    = tx.source === 'manual';
                        const canSplit   = !tx.debtId && !txIsTransfer && !tx.parentId;
                        const canUnsplit = !tx.debtId && !txIsTransfer && !!tx.parentId;
                        /* Everything else moved into the cluster, so the ⋮ now has
                           content only for a rule-categorized row. Without this it
                           would open an empty popover on most rows. On phones the
                           cluster collapses into the ⋮, which then lists split / edit /
                           delete too, so there it opens whenever any action exists. */
                        const hasRowMenu = !!tx.categorizedByRuleId || (narrow && (canSplit || canUnsplit || canEdit || canDelete));

                        return (
                          <div key={tx.id} className="relative group cursor-pointer"
                            style={{
                              ...(i > 0 ? { borderTop: '1px solid var(--color-border)' } : {}),
                              ...(needsCategory ? {
                                boxShadow: 'inset 3px 0 0 0 var(--color-amber)',
                                background: 'color-mix(in srgb, var(--color-amber) 3%, transparent)',
                              } : {}),
                              ...(selectedTx?.id === tx.id ? { background: 'color-mix(in srgb, var(--color-primary) 6%, transparent)' } : {}),
                            }}
                            onClick={(e) => {
                              if ((e.target as HTMLElement).closest('button,input,textarea,select,[role="button"]')) return;
                              setSelectedTx((prev) => prev?.id === tx.id ? null : tx);
                            }}>
                            {/* Phones: a two-line ledger row — icon · name · amount, then the
                                category pill (and any one-tap suggestion) with a single ⋮ at the
                                right edge. From sm the row is a single line with the full cluster. */}
                            <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-2.5 sm:gap-x-3 gap-y-1.5 sm:gap-y-2 px-3 sm:px-4 py-2.5 sm:py-3">

                              {/* Category icon chip (direction color fallback) */}
                              {(() => {
                                const chipColor = tx.parentId ? 'var(--color-primary)'
                                  : txIsTransfer ? '#6B6B8A'
                                  : needsCategory ? 'var(--color-amber)'
                                  : cat?.color || (isIncome ? 'var(--color-green)' : 'var(--color-orange)');
                                return (
                                  <span className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-[15px] shrink-0"
                                    style={{
                                      background: `color-mix(in srgb, ${chipColor} ${needsCategory ? 8 : 14}%, transparent)`,
                                      border: `1px ${needsCategory ? 'dashed' : 'solid'} color-mix(in srgb, ${chipColor} ${needsCategory ? 45 : 30}%, transparent)`,
                                    }}>
                                    {cat?.icon
                                      ? <span aria-hidden="true">{cat.icon}</span>
                                      : <span className="font-bold text-xs" style={{ color: chipColor }}>{txIsTransfer ? '⇄' : isIncome ? '↑' : '↓'}</span>}
                                  </span>
                                );
                              })()}

                              {/* Name + source */}
                              <div className="flex-1 min-w-0 order-2 sm:order-none">
                                <p className="text-sm font-medium truncate leading-snug">{tx.name}</p>
                                {tx.note && (
                                  <p className="text-fine truncate leading-snug" style={{ color: 'var(--color-text-muted)' }}>{tx.note}</p>
                                )}
                                {/* Badges. The source (PLAID / MANUAL) and the transfer-direction badge are
                                    desktop-only: on phones the category pill already names the transfer and
                                    the source adds little, so the row stays two lines when nothing is flagged. */}
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap empty:hidden">
                                  {tx.parentId ? (
                                    <span className="text-fine font-bold px-1.5 py-0.5 rounded-md"
                                      style={{ background: 'color-mix(in srgb, var(--color-primary) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--color-primary) 28%, transparent)', color: 'var(--color-primary)' }}>
                                      ✂ Split
                                    </span>
                                  ) : (
                                    <span className="hidden sm:inline text-badge font-bold px-1.5 py-0.5 rounded-md uppercase"
                                      style={{ background: 'var(--color-elevated)', color: 'var(--color-text-muted)' }}>
                                      {tx.source}
                                    </span>
                                  )}
                                  {/* Bank context, which the group header supplies only in Bank grouping */}
                                  {groupBy !== 'bank' && tx.bankAccount && (
                                    <span className="text-fine font-semibold px-1.5 py-0.5 rounded-md truncate max-w-48"
                                      title={`${tx.bankAccount.bankName} · ${tx.bankAccount.accountName}`}
                                      style={{ background: `color-mix(in srgb, ${tx.bankAccount.color || 'var(--color-primary)'} 14%, transparent)`, color: 'var(--color-text-secondary)' }}>
                                      {tx.bankAccount.bankName} · {tx.bankAccount.accountName}
                                    </span>
                                  )}
                                  {tx.pending && (
                                    <span className="text-fine font-bold px-1.5 py-0.5 rounded-md"
                                      style={{ background: 'color-mix(in srgb, var(--color-amber) 12%, transparent)', color: 'var(--color-amber)' }}>
                                      Pending
                                    </span>
                                  )}
                                  {tx.categorizedByRuleId && (
                                    <span className="text-fine font-bold px-1.5 py-0.5 rounded-md"
                                      title={tx.categorizedByRule ? `Categorized by rule: ${tx.categorizedByRule.matchValue}` : 'Categorized by a rule'}
                                      style={{ background: 'color-mix(in srgb, var(--color-card-violet) 12%, transparent)', color: 'var(--color-card-violet)' }}>
                                      📌 Rule
                                    </span>
                                  )}
                                  {tx.projectId ? (() => {
                                    const proj = projects.find((p) => p.id === tx.projectId);
                                    if (!proj) return null;
                                    const c    = proj.color || '#9B6DFF';
                                    const pCat = tx.projectCategoryId
                                      ? proj.categories?.find((cat) => cat.id === tx.projectCategoryId)
                                      : null;
                                    return (
                                      <span className="flex items-center gap-1 text-fine font-bold px-1.5 py-0.5 rounded-md"
                                        style={{ background: `${c}18`, border: `1px solid ${c}35`, color: c }}>
                                        <span>{proj.icon}</span>
                                        <span className="max-w-20 truncate">{proj.name}</span>
                                        {pCat && <><span className="opacity-40">·</span><span>{pCat.icon}</span><span className="max-w-16 truncate" style={{ color: pCat.color }}>{pCat.name}</span></>}
                                      </span>
                                    );
                                  })() : null}
                                  {tx.categoryRef?.type === 'transfer' && (
                                    <span className="hidden sm:flex items-center gap-1 text-fine font-semibold px-1.5 py-0.5 rounded-md"
                                      style={{ background: 'rgba(107,107,138,0.15)', border: '1px solid rgba(107,107,138,0.30)', color: '#9B9BB8' }}>
                                      <span>
                                        {Number(tx.amount) >= 0
                                          ? <>{tx.transferAccount?.accountName ?? '?'} → {tx.bankAccount?.accountName ?? '?'}</>
                                          : <>{tx.bankAccount?.accountName ?? '?'} → {tx.transferAccount?.accountName ?? '?'}</>
                                        }
                                      </span>
                                    </span>
                                  )}
                                </div>
                              </div>

                          {/* Picker, suggestions and actions: a second full-width line on phones
                              (indented under the name), inline (display: contents) from sm. */}
                          <div className="order-4 sm:order-none basis-full sm:basis-auto sm:contents flex flex-nowrap sm:flex-wrap items-center gap-2 pl-10.5 sm:pl-0 min-w-0">

                          {/* ── Category suggestion ── */}
                          {(() => {
                            if (tx.categoryId || tx.projectId || tx.debtId || txIsTransfer) return null;
                            // 1. Normalize name: strip trailing unique codes like "WFCT126NB7CP"
                            const normName = tx.name.replace(/\s+(?:conf#\S+|[A-Z0-9]{6,})$/i, '').trim();
                            // 2. Past-history hints
                            const pastHint = categoryHints[tx.name] ?? categoryHints[normName]
                              ?? Object.entries(categoryHints).find(([k]) => normName && k.toLowerCase().startsWith(normName.toLowerCase()))?.[1]
                              ?? null;
                            // 3. Pattern-based hints for common transaction types
                            const patternHint = (() => {
                              const n = tx.name.toLowerCase();
                              const find = (name: string) => { const c = categories.find(x => x.name === name); return c ? { id: c.id, name: c.name, icon: c.icon, color: c.color } : null; };
                              if (/payment to .+card|loan_pmt|credit card payment/i.test(tx.name)) return find('Credit Card Payment');
                              if (/zelle payment to |transfer to /i.test(tx.name) && amount < 0) return find('Internal Transfer');
                              if (/zelle payment from |transfer from /i.test(tx.name) && amount > 0) return find('Reimbursement');
                              if (/monthly service fee|service fee|bank fee|overdraft/i.test(n)) return find('Subscriptions');
                              if (/payroll|direct deposit|salary/i.test(n) && amount > 0) return find('Salary');
                              if (/amazon|amzn/i.test(n)) return find('Shopping');
                              if (/uber|lyft|doordash|grubhub/i.test(n) && amount < 0) return find('Transport');
                              if (/netflix|spotify|apple\.com\/bill|hulu|disney/i.test(n)) return find('Subscriptions');
                              if (/wholefds|whole foods|publix|kroger|trader joe/i.test(n)) return find('Groceries');
                              if (/chevron|shell|bp |exxon|sunoco|marathon|fuel|gas station|sunpass/i.test(n)) return find('Transport');
                              if (/mcdonald|burger king|wendy|chipotle|starbucks|dunkin/i.test(n)) return find('Food & Dining');
                              return null;
                            })();
                            const hint = pastHint ?? patternHint;
                            if (!hint) return null;
                            return (
                              <button
                                onClick={() => assignCategory(tx.id, hint.id)}
                                disabled={updatingId === tx.id}
                                title={`Apply past category: ${hint.name}`}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-all hover:brightness-125 disabled:opacity-40"
                                style={{ background: `${hint.color}14`, border: `1px solid ${hint.color}38`, color: hint.color }}>
                                <span>{hint.icon}</span>
                                <span className="max-w-24 truncate">{hint.name}</span>
                                <span className="text-fine opacity-55 font-normal shrink-0">✓ apply</span>
                              </button>
                            );
                          })()}

                          {/* ── Project category suggestion ── */}
                          {(() => {
                            const ph = pickProjectSuggestion(tx, projectHints, txIsTransfer);
                            if (!ph) return null;
                            /* openProjects, not projects: a closed project must not be
                               offered as a one-click suggestion either. */
                            const proj = openProjects.find((p) => p.id === ph.projectId);
                            if (!proj || followedAccountFor(proj, tx)) return null;
                            return (
                              <button
                                onClick={() => linkToProject(tx.id, ph.projectId, ph.projectCategoryId)}
                                disabled={updatingId === tx.id || linkingProj}
                                title={`Link to ${proj.name} → ${ph.catName}`}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition-all hover:brightness-125 disabled:opacity-40"
                                style={{ background: `${ph.catColor}14`, border: `1px solid ${ph.catColor}38`, color: ph.catColor }}>
                                <span>{proj.icon}</span>
                                <span className="max-w-20 truncate">{proj.name}</span>
                                <span className="opacity-50">·</span>
                                <span className="max-w-16 truncate">{ph.catName}</span>
                                <span className="text-fine opacity-55 font-normal shrink-0">✓ apply</span>
                              </button>
                            );
                          })()}

                          {/* Category picker (on phones it may shrink and truncate so the ⋮ stays on the line) */}
                          <div className="relative shrink sm:shrink-0 min-w-0">
                            <button
                              onMouseDown={(e) => { if (isOpen) e.stopPropagation(); }}
                              onClick={(e) => {
                                if (isOpen) { setOpenPickerId(null); setPickerProjectDrill(null); setPickerTransferStep(false); setPickerShowPurchasePrompt(false); return; }
                                setPickerPos(placePicker((e.currentTarget as HTMLButtonElement).getBoundingClientRect()));
                                setOpenPickerId(tx.id);
                                setPickerProjectDrill(null);
                                setPickerTransferStep(false);
                                setPickerSearch('');
                              }}
                              disabled={updatingId === tx.id}
                              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all hover:brightness-110 disabled:opacity-40 max-w-full [&>span]:truncate [&>span:first-child]:shrink-0"
                              style={(() => {
                                if (tx.debtId) return { background: 'color-mix(in srgb, var(--color-card-violet) 18%, transparent)', border: '1px solid color-mix(in srgb, var(--color-card-violet) 35%, transparent)', color: 'var(--color-card-violet)' };
                                if (tx.projectId) {
                                  const _proj = projects.find((p) => p.id === tx.projectId);
                                  const _pCat = tx.projectCategoryId ? _proj?.categories?.find((c) => c.id === tx.projectCategoryId) : null;
                                  const _c = _pCat?.color || _proj?.color || '#9B6DFF';
                                  return { background: `${_c}18`, border: `1px solid ${_c}35`, color: _c };
                                }
                                if (cat) return { background: `${cat.color}18`, border: `1px solid ${cat.color}35`, color: cat.color };
                                if (isTrackingAccount(tx.bankAccount?.accountType ?? '')) return { background: 'transparent', border: '1px solid var(--color-border)', color: 'var(--color-text-muted)' };
                                return { background: 'color-mix(in srgb, var(--color-amber) 10%, transparent)', border: '1px dashed color-mix(in srgb, var(--color-amber) 45%, transparent)', color: 'var(--color-amber)' };
                              })()}>
                              {updatingId === tx.id ? (
                                <span>…</span>
                              ) : tx.debtId ? (
                                (() => {
                                  const linkedDebt = debts.find((d) => d.id === tx.debtId);
                                  return (
                                    <><span>🤝</span><span>
                                      {linkedDebt?.direction === 'owed' ? 'Debt payment · ' : 'Debt repayment · '}
                                      {linkedDebt?.borrowerName ?? 'debt'}
                                    </span></>
                                  );
                                })()
                              ) : tx.projectId ? (() => {
                                const _proj = projects.find((p) => p.id === tx.projectId);
                                const _pCat = tx.projectCategoryId ? _proj?.categories?.find((c) => c.id === tx.projectCategoryId) : null;
                                return _pCat
                                  ? <><span>{_pCat.icon}</span><span>{_pCat.name}</span><ChevronIcon /></>
                                  : <><span>{_proj?.icon}</span><span>{_proj?.name}</span><ChevronIcon /></>;
                              })() : cat ? (
                                <>
                                  <span>{cat.icon}</span>
                                  <span>{cat.name}</span>
                                  {cat.type === 'transfer' && (
                                    <span className="opacity-70 hidden md:inline">
                                      {Number(tx.amount) >= 0
                                        ? <>{tx.transferAccount?.accountName ?? '?'} → {tx.bankAccount?.accountName ?? '?'}</>
                                        : <>{tx.bankAccount?.accountName ?? '?'} → {tx.transferAccount?.accountName ?? '?'}</>
                                      }
                                    </span>
                                  )}
                                  <ChevronIcon />
                                </>
                              ) : isTrackingAccount(tx.bankAccount?.accountType ?? '') ? (
                                <><span>{accountTypeMeta(tx.bankAccount?.accountType ?? '').icon}</span><span>{accountTypeLabel(tx.bankAccount?.accountType ?? '')} · not in budgets</span><ChevronIcon /></>
                              ) : (
                                <><TagIcon /><span>Categorize</span><ChevronIcon /></>
                              )}
                            </button>

                            {isOpen && pickerPos && createPortal(
                              <div ref={pickerRef} className="py-1 rounded-xl overflow-y-auto cat-picker"
                                style={{ ...glass, position: 'fixed', top: pickerPos.top, left: pickerPos.left, width: pickerPos.width, maxHeight: pickerPos.maxHeight, zIndex: 9999, transformOrigin: pickerPos.origin }}>
                                {cat && (
                                  <>
                                    <button onClick={() => assignCategory(tx.id, null)}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                      style={{ color: 'var(--color-rose)' }}>
                                      <span>✕</span><span>Remove category</span>
                                    </button>
                                    <div style={{ borderTop: '1px solid var(--color-border)' }} />
                                  </>
                                )}
                                {!pickerTransferStep && !pickerProjectDrill && (
                                  <div className="px-2 pt-1.5 pb-1">
                                    <input
                                      autoFocus
                                      placeholder="Search…"
                                      value={pickerSearch}
                                      onChange={(e) => setPickerSearch(e.target.value)}
                                      onClick={(e) => e.stopPropagation()}
                                      className="w-full px-2.5 py-1.5 text-xs outline-none rounded-lg"
                                      style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }}
                                    />
                                  </div>
                                )}
                                {/* Remove debt link */}
                                {tx.debtId && !pickerTransferStep && !pickerProjectDrill && (
                                  <>
                                    <button
                                      onClick={() => assignDebt(tx.id, null)}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                      style={{ color: 'var(--color-rose)' }}>
                                      <span>✕</span><span>Remove debt link</span>
                                    </button>
                                    <div style={{ borderTop: '1px solid var(--color-border)' }} />
                                  </>
                                )}

                                {/* Debt payment section */}
                                {!pickerTransferStep && !pickerProjectDrill && (() => {
                                  const filteredDebts = openDebts.filter((d) =>
                                    !pickerSearch || d.borrowerName.toLowerCase().includes(pickerSearch.toLowerCase()),
                                  );
                                  if (!filteredDebts.length) return null;
                                  return (
                                    <>
                                      <p className="px-3 pt-2 pb-0.5 text-fine font-bold tracking-widest uppercase"
                                        style={{ color: 'var(--color-card-violet)' }}>Debt payment</p>
                                      {filteredDebts.map((d) => (
                                        <button key={d.id}
                                          onClick={() => assignDebt(tx.id, d.id)}
                                          className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs transition-colors"
                                          style={{
                                            background: tx.debtId === d.id
                                              ? 'color-mix(in srgb, var(--color-card-violet) 18%, transparent)'
                                              : 'transparent',
                                            color: tx.debtId === d.id ? 'var(--color-card-violet)' : 'var(--color-text-primary)',
                                          }}
                                          onMouseEnter={(e) => (e.currentTarget.style.background = 'color-mix(in srgb, var(--color-card-violet) 12%, transparent)')}
                                          onMouseLeave={(e) => (e.currentTarget.style.background = tx.debtId === d.id
                                            ? 'color-mix(in srgb, var(--color-card-violet) 18%, transparent)'
                                            : 'transparent')}>
                                          <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                            style={{ background: 'color-mix(in srgb, var(--color-card-violet) 20%, transparent)' }}>🤝</span>
                                          <span className="font-medium flex-1 text-left">{d.borrowerName}</span>
                                          <span className="text-fine" style={{ color: 'var(--color-text-muted)' }}>
                                            ${Number(d.remaining).toLocaleString('en-US', { minimumFractionDigits: 2 })} left
                                          </span>
                                        </button>
                                      ))}
                                      <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                                    </>
                                  );
                                })()}
                                {pickerTransferStep && openPickerId === tx.id ? (
                                  /* ── Transfer account picker ── */
                                  <>
                                    <div className="flex items-center gap-2 px-3 py-2"
                                      style={{ borderBottom: '1px solid var(--color-border)' }}>
                                      <button onClick={() => setPickerTransferStep(false)}
                                        className="text-sm hover:opacity-70 shrink-0"
                                        style={{ color: 'var(--color-text-muted)' }}>←</button>
                                      <span className="text-xs font-bold flex-1" style={{ color: '#6B6B8A' }}>
                                        {Number(tx.amount) >= 0 ? 'Money coming from…' : 'Money going to…'}
                                      </span>
                                    </div>
                                    {/* Suggested matching transactions */}
                                    {transferMatchesLoading && (
                                      <p className="px-3 py-2 text-fine" style={{ color: 'var(--color-text-muted)' }}>Finding matches…</p>
                                    )}
                                    {/* No matches — show credit card accounts as quick suggestions */}
                                    {!transferMatchesLoading && transferMatches.length === 0 && (() => {
                                      const creditAccs = accounts.filter((a) => isLiability(a.accountType) && a.id !== tx.bankAccountId);
                                      if (!creditAccs.length) return null;
                                      return (
                                        <>
                                          <p className="px-3 pt-2 pb-0.5 text-fine font-bold tracking-widest uppercase flex items-center gap-1"
                                            style={{ color: 'var(--color-primary)' }}>
                                            <span>💳</span> Credit Cards
                                          </p>
                                          {creditAccs.map((a) => {
                                            const c = a.color || '#9B6DFF';
                                            const selected = tx.transferAccountId === a.id;
                                            return (
                                              <button key={a.id}
                                                onClick={() => setTransferAccount(tx.id, a.id)}
                                                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                                style={{ background: selected ? `${c}15` : `${c}06`, borderLeft: `2px solid ${c}50` }}>
                                                <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                                  style={{ background: `${c}20` }}>
                                                  <AccountTypeIcon type={a.accountType} size={16} />
                                                </span>
                                                <div className="flex-1 text-left min-w-0">
                                                  <p className="font-semibold truncate" style={{ color: selected ? c : 'var(--color-text-primary)' }}>{a.accountName}</p>
                                                  <p className="truncate" style={{ color: 'var(--color-text-muted)' }}>{a.bankName}</p>
                                                </div>
                                                {selected && <span style={{ color: c }}>✓</span>}
                                              </button>
                                            );
                                          })}
                                          <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                                          <p className="px-3 pb-0.5 text-fine font-bold tracking-widest uppercase"
                                            style={{ color: 'var(--color-text-muted)' }}>All accounts</p>
                                        </>
                                      );
                                    })()}
                                    {!transferMatchesLoading && transferMatches.length > 0 && (
                                      <>
                                        <p className="px-3 pt-2 pb-0.5 text-fine font-bold tracking-widest uppercase flex items-center gap-1"
                                          style={{ color: 'var(--color-amber)' }}>
                                          <span>✦</span> Suggested Matches
                                        </p>
                                        {transferMatches.map((m) => {
                                          const acc  = m.bankAccount;
                                          const c    = acc?.color || '#9B6DFF';
                                          const selected = tx.transferAccountId === acc?.id;
                                          return (
                                            <button key={m.id}
                                              onClick={() => setTransferAccount(tx.id, acc?.id ?? null, m.id)}
                                              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                              style={{ background: selected ? `${c}12` : 'color-mix(in srgb, var(--color-amber) 4%, transparent)', borderLeft: `2px solid ${c}60` }}>
                                              <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                                style={{ background: `${c}20` }}>
                                                <AccountTypeIcon type={acc?.accountType ?? ''} size={18} />
                                              </span>
                                              <div className="flex-1 text-left min-w-0">
                                                <p className="font-semibold truncate" style={{ color: selected ? c : 'var(--color-text-primary)' }}>
                                                  {m.name}
                                                </p>
                                                <p className="truncate" style={{ color: 'var(--color-text-muted)' }}>
                                                  {acc?.bankName} · {acc?.accountName} · {m.date}
                                                </p>
                                              </div>
                                              <div className="text-right shrink-0">
                                                <p className="font-bold tabular-nums" style={{ color: Number(m.amount) >= 0 ? 'var(--color-green)' : 'var(--color-orange)' }}>
                                                  {Number(m.amount) >= 0 ? '+' : ''}{Number(m.amount).toFixed(2)}
                                                </p>
                                                <p className="text-fine" style={{ color: 'var(--color-amber)' }}>auto-link both</p>
                                              </div>
                                            </button>
                                          );
                                        })}
                                        <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                                        <p className="px-3 pb-0.5 text-fine font-bold tracking-widest uppercase"
                                          style={{ color: 'var(--color-text-muted)' }}>Or pick account manually</p>
                                      </>
                                    )}

                                    <button
                                      onClick={() => setTransferAccount(tx.id, null)}
                                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                      style={!tx.transferAccountId ? { background: 'rgba(107,107,138,0.12)' } : {}}>
                                      <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                        style={{ background: 'var(--color-elevated)' }}>🏷️</span>
                                      <span className="flex-1 text-left" style={{ color: 'var(--color-text-secondary)' }}>
                                        External / Unknown
                                      </span>
                                      {!tx.transferAccountId && <span style={{ color: '#6B6B8A' }}>✓</span>}
                                    </button>
                                    {accounts.filter((a) => a.id !== tx.bankAccountId).map((acc) => {
                                      const c = acc.color || '#9B6DFF';
                                      const selected = tx.transferAccountId === acc.id;
                                      return (
                                        <button key={acc.id}
                                          onClick={() => setTransferAccount(tx.id, acc.id)}
                                          className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                          style={selected ? { background: `${c}12` } : {}}>
                                          <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                            style={{ background: `${c}20` }}>
                                            <AccountTypeIcon type={acc.accountType} size={16} />
                                          </span>
                                          <div className="flex-1 text-left min-w-0">
                                            <p className="font-medium truncate" style={{ color: selected ? c : 'var(--color-text-primary)' }}>
                                              {acc.accountName}
                                            </p>
                                            <p className="truncate" style={{ color: 'var(--color-text-muted)' }}>{acc.bankName}</p>
                                          </div>
                                          {selected && <span style={{ color: c }}>✓</span>}
                                        </button>
                                      );
                                    })}
                                  </>
                                ) : !pickerProjectDrill ? (
                                  /* ── Normal categories ── */
                                  <>
                                    {pickerCats.map((c) => (
                                      <button key={c.id} onClick={() => {
                                        const isTransfer = c.type === 'transfer';
                                        setPickerProjectDrill(null);
                                        if (isTransfer) {
                                          setOpenPickerId(null);
                                          setTransferModal({ tx, categoryId: c.id });
                                          setTransferModalMatches([]);
                                          setTransferModalLoading(true);
                                          fetch(`${API}/transactions/matches?amount=${tx.amount}&date=${tx.date}&excludeAccountId=${tx.bankAccountId}`, { credentials: 'include' })
                                            .then((r) => r.json())
                                            .then((m) => { if (Array.isArray(m)) setTransferModalMatches(m); })
                                            .catch(() => undefined)
                                            .finally(() => setTransferModalLoading(false));
                                        } else {
                                          assignCategory(tx.id, c.id);
                                        }
                                      }}
                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                        style={tx.categoryId === c.id ? { background: `${c.color}15` } : {}}>
                                        <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                          style={{ background: `${c.color}20` }}>{c.icon}</span>
                                        <span className="font-medium flex-1 text-left"
                                          style={{ color: tx.categoryId === c.id ? c.color : 'var(--color-text-primary)' }}>
                                          {c.name}
                                        </span>
                                        {c.type === 'transfer' && (
                                          <span className="text-fine px-1 py-0.5 rounded shrink-0"
                                            style={{ background: 'rgba(107,107,138,0.2)', color: '#6B6B8A' }}>→ acct</span>
                                        )}
                                        {tx.categoryId === c.id && <span style={{ color: c.color }}>✓</span>}
                                      </button>
                                    ))}

                                    {/* Secondary type (e.g. expense categories for a positive/refund transaction) */}
                                    {pickerCatsAlt.length > 0 && (
                                      <>
                                        <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                                        <p className="px-3 pt-1 pb-0.5 text-fine font-bold tracking-widest uppercase"
                                          style={{ color: 'var(--color-text-muted)' }}>
                                          {isIncome ? 'Refund / Expense' : 'Income'}
                                        </p>
                                        {pickerCatsAlt.map((c) => (
                                          <button key={c.id} onClick={() => assignCategory(tx.id, c.id)}
                                            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                            style={tx.categoryId === c.id ? { background: `${c.color}15` } : {}}>
                                            <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                              style={{ background: `${c.color}20` }}>{c.icon}</span>
                                            <span className="font-medium flex-1 text-left"
                                              style={{ color: tx.categoryId === c.id ? c.color : 'var(--color-text-primary)' }}>
                                              {c.name}
                                            </span>
                                            {tx.categoryId === c.id && <span style={{ color: c.color }}>✓</span>}
                                          </button>
                                        ))}
                                      </>
                                    )}

                                    {/* Projects section */}
                                    {openProjects.length > 0 && (
                                      <>
                                        <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                                        <p className="px-3 pt-1 pb-0.5 text-fine font-bold tracking-widest uppercase"
                                          style={{ color: 'var(--color-text-muted)' }}>Projects</p>
                                        {openProjects.map((proj) => {
                                          const c = proj.color || '#9B6DFF';
                                          const linked = tx.projectId === proj.id;
                                          const follows = followedAccountFor(proj, tx);
                                          return (
                                            <button key={proj.id}
                                              onClick={() => setPickerProjectDrill(proj.id)}
                                              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-[var(--color-elevated)]"
                                              style={linked ? { background: `${c}12` } : {}}>
                                              <ProjectAvatar project={proj} size={24} />
                                              <span className="flex-1 font-medium text-left truncate"
                                                style={{ color: linked ? c : 'var(--color-text-primary)' }}>
                                                {proj.name}
                                              </span>
                                              {follows && <span className="text-fine font-semibold px-1.5 py-0.5 rounded shrink-0" title={`Follows ${follows.bankName} · ${follows.accountName}`}
                                                style={{ background: 'color-mix(in srgb, var(--color-text-muted) 14%, transparent)', color: 'var(--color-text-muted)' }}>already tracked</span>}
                                              {linked && <span className="text-fine shrink-0" style={{ color: c }}>✓</span>}
                                              <span className="text-fine shrink-0" style={{ color: 'var(--color-text-muted)' }}>▶</span>
                                            </button>
                                          );
                                        })}
                                      </>
                                    )}

                                    <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                                    <button
                                      onClick={() => { setOpenPickerId(null); setPickerProjectDrill(null); setNewCatForTxId(tx.id); setShowNewCatModal(true); }}
                                      className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-semibold transition-colors hover:bg-[var(--color-elevated)]"
                                      style={{ color: 'var(--color-primary)' }}>
                                      <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                        style={{ background: 'color-mix(in srgb, var(--color-primary) 15%, transparent)' }}>+</span>
                                      New category
                                    </button>
                                  </>
                                ) : pickerProjectDrill ? (
                                  /* ── Project category drill-down ── */
                                  (() => {
                                    const proj = projects.find((p) => p.id === pickerProjectDrill)!;
                                    const c = proj?.color || '#9B6DFF';
                                    return (
                                      <>
                                        {/* Header */}
                                        <div className="flex items-center gap-2 px-3 py-2"
                                          style={{ borderBottom: '1px solid var(--color-border)' }}>
                                          <button onClick={() => { setPickerProjectDrill(null); setMarkAsSaleConfirm(null); setPickerShowPurchasePrompt(false); }}
                                            className="text-sm hover:opacity-70 shrink-0"
                                            style={{ color: 'var(--color-text-muted)' }}>←</button>
                                          {proj && <ProjectAvatar project={proj} size={28} />}
                                          <span className="text-xs font-bold flex-1 truncate" style={{ color: c }}>{proj?.name}</span>
                                          {tx.projectId === pickerProjectDrill && (
                                            <button
                                              onClick={() => unlinkFromProject(tx.id, pickerProjectDrill!)}
                                              disabled={linkingProj}
                                              className="text-fine font-semibold px-1.5 py-0.5 rounded hover:brightness-110 disabled:opacity-50 shrink-0"
                                              style={{ background: 'color-mix(in srgb, var(--color-rose) 15%, transparent)', color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 25%, transparent)' }}>
                                              Unlink
                                            </button>
                                          )}
                                        </div>
                                        {/* Money the project already tracks through a followed account */}
                                        {(() => { const f = proj ? followedAccountFor(proj, tx) : null; return f ? (
                                          <div className="px-3 py-3 flex flex-col gap-1.5" data-testid="project-follows-account">
                                            <p className="text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>Already in this project</p>
                                            <p className="text-fine leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                                              {proj.name} follows <strong>{f.bankName} · {f.accountName}</strong>, so this {tx.transferAccountId && tx.bankAccountId !== f.id ? 'transfer' : 'activity'} already shows in its Performance — deposits, cash-outs and trades. Filing it under a project category would count it twice.
                                            </p>
                                            <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>
                                              {tx.transferAccountId ? 'Pick what the transfer means from the ⇄ link instead: moving money into savings, taking it out, or gains from investing.' : 'Link it as a transfer from the ⇄ icon to tell the budget what it means.'}
                                            </p>
                                          </div>
                                        ) : null; })()}
                                        {/* Purchase prompt — shown when user clicked the initial purchase flow */}
                                        {proj && followedAccountFor(proj, tx) ? null : pickerShowPurchasePrompt ? (
                                          <div className="px-3 py-3 flex flex-col gap-3">
                                            <p className="text-xs font-semibold" style={{ color: 'var(--color-text-primary)' }}>
                                              How should we record this?
                                            </p>
                                            <button
                                              onClick={() => { setPickerShowPurchasePrompt(false); linkToProject(tx.id, pickerProjectDrill!, null); }}
                                              disabled={linkingProj}
                                              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs text-left transition-colors hover:bg-(--color-elevated) disabled:opacity-50"
                                              style={{ border: '1px solid var(--color-border)' }}>
                                              <span className="text-base">📂</span>
                                              <div>
                                                <p className="font-semibold" style={{ color: 'var(--color-text-primary)' }}>Project expense</p>
                                                <p style={{ color: 'var(--color-text-muted)' }}>Added to ongoing costs</p>
                                              </div>
                                            </button>
                                            <button
                                              onClick={() => markAsPurchase(tx.id, pickerProjectDrill!)}
                                              disabled={linkingProj}
                                              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs text-left transition-colors disabled:opacity-50"
                                              style={{ border: '1px solid color-mix(in srgb, var(--color-card-violet) 35%, transparent)', background: 'color-mix(in srgb, var(--color-card-violet) 10%, transparent)' }}>
                                              <span className="text-base">🏷️</span>
                                              <div>
                                                <p className="font-semibold" style={{ color: 'var(--color-card-violet)' }}>
                                                  {proj?.type === 'trading' ? 'Initial deposit' : 'Initial purchase'}
                                                </p>
                                                <p style={{ color: 'var(--color-text-muted)' }}>Replaces the ${Number(proj?.purchasePrice ?? 0).toFixed(0)} estimate — no double-counting</p>
                                              </div>
                                            </button>
                                          </div>
                                        ) : (
                                          <>
                                            {/* No category option */}
                                            <button
                                              onClick={() => {
                                                const proj = projects.find((p) => p.id === pickerProjectDrill);
                                                if (Number(tx.amount) < 0 && proj && !proj.purchaseTxId) {
                                                  setPickerShowPurchasePrompt(true);
                                                } else {
                                                  linkToProject(tx.id, pickerProjectDrill!, null);
                                                }
                                              }}
                                              disabled={linkingProj}
                                              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-(--color-elevated) disabled:opacity-50"
                                              style={tx.projectId === pickerProjectDrill && !tx.projectCategoryId ? { background: `${proj?.color || '#9B6DFF'}12` } : {}}>
                                              <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                                style={{ background: 'var(--color-elevated)' }}>🏷️</span>
                                              <span className="flex-1 text-left" style={{ color: 'var(--color-text-secondary)' }}>
                                                {linkingProj ? 'Linking…' : 'No specific category'}
                                              </span>
                                              {tx.projectId === pickerProjectDrill && !tx.projectCategoryId && (
                                                <span className="text-xs" style={{ color: proj?.color || '#9B6DFF' }}>✓</span>
                                              )}
                                            </button>
                                            {/* Project categories */}
                                            {(proj?.categories ?? []).map((cat) => (
                                              <button key={cat.id}
                                                onClick={() => linkToProject(tx.id, pickerProjectDrill!, cat.id)}
                                                disabled={linkingProj}
                                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition-colors hover:bg-(--color-elevated) disabled:opacity-50"
                                                style={tx.projectId === pickerProjectDrill && tx.projectCategoryId === cat.id ? { background: `${cat.color}15` } : {}}>
                                                <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                                  style={{ background: `${cat.color}20` }}>{cat.icon}</span>
                                                <span className="flex-1 font-medium text-left"
                                                  style={{ color: tx.projectId === pickerProjectDrill && tx.projectCategoryId === cat.id ? cat.color : 'var(--color-text-primary)' }}>
                                                  {cat.name}
                                                </span>
                                                {tx.projectId === pickerProjectDrill && tx.projectCategoryId === cat.id && (
                                                  <span className="text-xs" style={{ color: cat.color }}>✓</span>
                                                )}
                                              </button>
                                            ))}
                                            {(!proj?.categories || proj.categories.length === 0) && (
                                              <p className="text-xs px-3 py-2 text-center" style={{ color: 'var(--color-text-muted)' }}>
                                                No categories — add them in Projects page.
                                              </p>
                                            )}
                                          </>
                                        )}

                                        {/* Mark as SOLD — income txs on active projects, and only
                                            for types that are actually sold. A service or trading
                                            project ends by being terminated from the Projects page;
                                            offering "sold" here would just earn a 400 from the API. */}
                                        {Number(tx.amount) > 0 && proj && !isClosed(proj.status)
                                          && closureKind(proj.type ?? '') === 'sale' && (
                                          <>
                                            <div style={{ borderTop: '1px solid var(--color-border)', margin: '4px 0' }} />
                                            {markAsSaleConfirm === proj?.id ? (
                                              <div className="px-3 py-2.5 flex flex-col gap-2">
                                                <p className="text-xs font-semibold text-white">Mark {proj.name} as sold?</p>
                                                <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>
                                                  Sale price: +${Math.abs(Number(tx.amount)).toFixed(2)} · {tx.date}
                                                </p>
                                                <div className="flex gap-1.5">
                                                  <button type="button" onClick={() => setMarkAsSaleConfirm(null)}
                                                    className="flex-1 py-1.5 text-xs rounded-lg hover:bg-[var(--color-elevated)]"
                                                    style={{ color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>
                                                    Cancel
                                                  </button>
                                                  <button type="button"
                                                    onClick={() => markProjectAsSold(tx.id, proj.id)}
                                                    disabled={markAsSaleSaving}
                                                    className="flex-1 py-1.5 text-xs font-semibold rounded-lg hover:brightness-110 disabled:opacity-50"
                                                    style={{ background: 'color-mix(in srgb, var(--color-green) 20%, transparent)', color: 'var(--color-green)', border: '1px solid color-mix(in srgb, var(--color-green) 35%, transparent)' }}>
                                                    {markAsSaleSaving ? '…' : '✓ Confirm'}
                                                  </button>
                                                </div>
                                              </div>
                                            ) : (
                                              <button type="button"
                                                onClick={() => setMarkAsSaleConfirm(proj.id)}
                                                className="w-full flex items-center gap-2.5 px-3 py-2 text-xs hover:bg-[var(--color-elevated)] transition-colors"
                                                style={{ color: 'var(--color-green)' }}>
                                                <span className="w-6 h-6 rounded-lg flex items-center justify-center text-sm shrink-0"
                                                  style={{ background: 'color-mix(in srgb, var(--color-green) 15%, transparent)' }}>🏷️</span>
                                                Mark {proj.name} as SOLD
                                              </button>
                                            )}
                                          </>
                                        )}
                                      </>
                                    );
                                  })()
                                ) : null}
                              </div>,
                              document.body
                            )}
                          </div>

                          {/* Row actions — a delimited cluster of the things you reach
                              for most, with the ⋮ keeping the long tail. Hidden until
                              the row is hovered or something inside it takes focus, so
                              a dense ledger stays quiet; `row-actions` makes it
                              permanently visible on touch, where nothing hovers.
                              It always occupies its space, so rows never reflow. */}
                          {/* Phones: only the ⋮ shows (pushed to the right edge) and the menu
                              carries split / edit / delete; from sm the full icon cluster. */}
                          <div className={`relative shrink-0 items-center gap-0.5 p-0.5 rounded-lg row-actions opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ml-auto sm:ml-0 ${
                              canSplit || canUnsplit || canEdit || canDelete || hasRowMenu ? 'flex' : 'hidden'
                            }`}
                            style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)' }}>

                            {canSplit && (
                              <button onClick={() => { setSplitTx(tx); setRowMenuTxId(null); }}
                                className="hidden sm:flex w-6 h-6 rounded-md items-center justify-center transition-colors hover:bg-[var(--color-surface)]"
                                style={{ color: 'var(--color-text-muted)' }}
                                title="Split into multiple categories" aria-label="Split into multiple categories">
                                <ScissorsIcon />
                              </button>
                            )}

                            {canUnsplit && (
                              <button onClick={() => { unsplitTransaction(tx); setRowMenuTxId(null); }}
                                className="hidden sm:flex w-6 h-6 rounded-md items-center justify-center transition-colors hover:bg-[var(--color-surface)]"
                                style={{ color: 'var(--color-text-muted)' }}
                                title="Unsplit — recombine into one transaction" aria-label="Unsplit — recombine into one transaction">
                                <UnsplitIcon />
                              </button>
                            )}

                            {canEdit && (
                              <button onClick={() => { openEditModal(tx); setRowMenuTxId(null); }}
                                className="hidden sm:flex w-6 h-6 rounded-md items-center justify-center transition-colors hover:bg-[var(--color-surface)]"
                                style={{ color: 'var(--color-text-muted)' }}
                                title="Edit transaction" aria-label="Edit transaction">
                                <PencilIcon />
                              </button>
                            )}

                            {canDelete && (
                              <button
                                onClick={(e) => {
                                  if (deleteConfirmId === tx.id) { setRowMenuTxId(null); setDeleteConfirmId(null); return; }
                                  openRowMenuAt(e.currentTarget as HTMLButtonElement);
                                  setRowMenuTxId(tx.id);
                                  setDeleteConfirmId(tx.id);
                                }}
                                className="hidden sm:flex w-6 h-6 rounded-md items-center justify-center transition-colors hover:bg-[color-mix(in_srgb,var(--color-rose)_18%,transparent)]"
                                style={{ color: 'var(--color-rose)' }}
                                title="Delete transaction" aria-label="Delete transaction">
                                <TrashIcon />
                              </button>
                            )}

                            {hasRowMenu && (
                              <button
                                onClick={(e) => {
                                  if (rowMenuTxId === tx.id) { setRowMenuTxId(null); setDeleteConfirmId(null); return; }
                                  openRowMenuAt(e.currentTarget as HTMLButtonElement);
                                  setRowMenuTxId(tx.id);
                                  setDeleteConfirmId(null);
                                }}
                                className="w-6 h-6 rounded-md flex items-center justify-center transition-colors hover:bg-[var(--color-surface)]"
                                style={{ color: 'var(--color-text-muted)' }}
                                title="More actions" aria-label="More actions">
                                <KebabIcon />
                              </button>
                            )}

                            {rowMenuTxId === tx.id && rowMenuPos && createPortal(
                              <div ref={rowMenuRef} className="py-1 rounded-xl overflow-hidden"
                                style={{ ...glass, position: 'fixed', top: rowMenuPos.top, left: rowMenuPos.left, width: ROW_MENU_WIDTH, zIndex: 9999 }}>
                                {deleteConfirmId === tx.id ? (
                                  <div className="px-3 py-2.5">
                                    <p className="text-xs font-semibold mb-1.5">
                                      {tx.source === 'recurring' ? 'Delete this occurrence?' : 'Delete this transaction?'}
                                    </p>
                                    {tx.source === 'recurring' && (
                                      <p className="text-fine mb-2" style={{ color: 'var(--color-text-muted)' }}>
                                        Removes this month only — the schedule keeps running. Stop the
                                        whole series from Settings → Recurring.
                                      </p>
                                    )}
                                    {tx.transferAccountId && (
                                      <p className="text-fine mb-2" style={{ color: 'var(--color-rose)' }}>⚠ linked transfer will be unlinked</p>
                                    )}
                                    <div className="flex items-center gap-2">
                                      <button onClick={() => deleteManualTx(tx.id)}
                                        className="flex-1 text-xs font-semibold px-2 py-1.5 rounded-lg"
                                        style={{ background: 'color-mix(in srgb, var(--color-rose) 20%, transparent)', color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 35%, transparent)' }}>
                                        Delete
                                      </button>
                                      <button onClick={() => setDeleteConfirmId(null)}
                                        className="flex-1 text-xs px-2 py-1.5 rounded-lg hover:bg-[var(--color-elevated)]"
                                        style={{ color: 'var(--color-text-muted)', border: '1px solid var(--color-border)' }}>
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    {/* Split, unsplit, edit and delete live in the row's
                                        icon cluster from sm; on phones the cluster is just
                                        this ⋮, so they are listed here instead. */}
                                    {narrow && canSplit && (
                                      <button onClick={() => { setSplitTx(tx); setRowMenuTxId(null); }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors hover:bg-[var(--color-elevated)]"
                                        style={{ color: 'var(--color-text-secondary)' }}>
                                        <ScissorsIcon /> Split into categories
                                      </button>
                                    )}
                                    {narrow && canUnsplit && (
                                      <button onClick={() => { unsplitTransaction(tx); setRowMenuTxId(null); }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors hover:bg-[var(--color-elevated)]"
                                        style={{ color: 'var(--color-text-secondary)' }}>
                                        <UnsplitIcon /> Unsplit
                                      </button>
                                    )}
                                    {narrow && canEdit && (
                                      <button onClick={() => { openEditModal(tx); setRowMenuTxId(null); }}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors hover:bg-[var(--color-elevated)]"
                                        style={{ color: 'var(--color-text-secondary)' }}>
                                        <PencilIcon /> Edit
                                      </button>
                                    )}
                                    {narrow && canDelete && (
                                      <button onClick={() => setDeleteConfirmId(tx.id)}
                                        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors hover:bg-red-500/20"
                                        style={{ color: 'var(--color-rose)' }}>
                                        <TrashIcon /> Delete
                                      </button>
                                    )}
                                    {narrow && (canSplit || canUnsplit || canEdit || canDelete) && tx.categorizedByRuleId && (
                                      <div style={{ borderTop: '1px solid var(--color-border)' }} />
                                    )}
                                    {tx.categorizedByRuleId && (
                                      <>
                                        <button onClick={() => uncategorizeOne(tx)}
                                          className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors hover:bg-[var(--color-elevated)]"
                                          style={{ color: 'var(--color-text-secondary)' }}>
                                          📌 Uncategorize this one
                                        </button>
                                        <button onClick={() => deleteRuleFromRow(tx)} disabled={deletingRuleId === tx.categorizedByRuleId}
                                          className="w-full flex items-center gap-2 px-3 py-2 text-xs text-left transition-colors hover:bg-red-500/20 disabled:opacity-40"
                                          style={{ color: 'var(--color-rose)' }}>
                                          {deletingRuleId === tx.categorizedByRuleId ? 'Deleting rule…' : 'Delete the rule'}
                                        </button>
                                      </>
                                    )}
                                  </>
                                )}
                              </div>,
                              document.body
                            )}
                          </div>
                          </div>

                          {/* Amount */}
                          <p className="text-sm font-bold tabular-nums w-auto sm:w-24 text-right shrink-0 order-3 sm:order-last"
                            style={{ color: txIsTransfer ? 'var(--color-text-muted)' : isIncome ? 'var(--color-green)' : 'var(--color-text-primary)' }}>
                            {formatAmount(amount)}
                          </p>
                        </div>

                        {/* ── Transfer pair connector ── */}
                        {tx.counterpartTxId && (() => {
                          const cp = transactions.find((t) => t.id === tx.counterpartTxId);
                          if (!cp) return null;
                          const cpAcc    = cp.bankAccount;
                          const cpAmount = Number(cp.amount);
                          const cpColor  = cpAcc?.color || '#6B6B8A';
                          const fromAcc  = Number(tx.amount) < 0 ? tx.bankAccount : cpAcc;
                          const toAcc    = Number(tx.amount) < 0 ? cpAcc : tx.bankAccount;
                          return (
                            <div className="mx-3 sm:mx-4 mb-2.5 sm:mb-3 flex items-stretch gap-0 rounded-xl overflow-hidden"
                              style={{ background: 'rgba(107,107,138,0.07)', border: '1px solid rgba(107,107,138,0.18)' }}>
                              {/* Left accent */}
                              <div className="w-0.5 shrink-0" style={{ background: 'linear-gradient(to bottom, #6B6B8A55, #6B6B8A22)' }} />
                              <div className="flex items-center gap-2.5 sm:gap-3 px-3 py-2 sm:py-2.5 flex-1 min-w-0">
                                {/* Link icon */}
                                <div className="w-6 h-6 rounded-lg shrink-0 flex items-center justify-center"
                                  style={{ background: 'rgba(107,107,138,0.20)' }}>
                                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" style={{ color: '#9B9BB8' }}>
                                    <path d="M6 8a2 2 0 1 0 4 0M2 4l3 3M14 4l-3 3M2 12l3-3M14 12l-3-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                                  </svg>
                                </div>
                                {/* Transfer direction */}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 mb-0.5">
                                    <span className="text-fine font-bold uppercase tracking-wider" style={{ color: 'rgba(155,155,184,0.5)' }}>Transfer</span>
                                    <span className="text-fine" style={{ color: 'rgba(155,155,184,0.4)' }}>
                                      {fromAcc?.accountName ?? '?'} → {toAcc?.accountName ?? '?'}
                                    </span>
                                  </div>
                                  <p className="text-xs truncate" style={{ color: 'var(--color-text-secondary)' }}>{cp.name}</p>
                                </div>
                                {/* Counterpart amount */}
                                <span className="text-xs font-bold tabular-nums shrink-0"
                                  style={{ color: cpAmount >= 0 ? 'color-mix(in srgb, var(--color-green) 53%, transparent)' : 'var(--color-text-muted)' }}>
                                  {formatAmount(cpAmount)}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                      </div>
                    );
                        })}
                      </div>
                      )}
                    </div>
                    );
                  })}
                  </div>
                  )}
                </StaggerItem>
              );
            })
          )}
        </Stagger>

        {/* Split transaction modal (manual — no receipt involved) */}
        {splitTx && (
          <SplitTransactionModal
            tx={splitTx}
            categories={categories}
            projects={projects}
            onSave={() => {
              loadTransactions();
              setSplitTx(null);
            }}
            onClose={() => setSplitTx(null)}
          />
        )}

        {/* Manual transaction modal */}
        {showManualTx && createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(6px)' }}
            onMouseDown={(e) => { if (e.target === e.currentTarget) { setShowManualTx(false); setManualAccOpen(false); setEditingTxId(null); } }}>
            {(() => {
              const isExpense  = manualTx.sign === '-';
              const accent     = isExpense ? 'var(--color-orange)' : 'var(--color-green)';
              const selAcc     = accounts.find((a) => a.id === manualTx.bankAccountId);
              const selCat     = categories.find((c) => c.id === manualTx.categoryId);
              const selDebt    = debts.find((d) => d.id === manualTx.debtId);
              const expenseCats = categories.filter((c) => c.type === 'expense' || c.type === 'both' || c.type === 'savings');
              const incomePrimary = categories.filter((c) => c.type === 'income' || c.type === 'both');
              const incomeSecondary = categories.filter((c) => c.type === 'expense' || c.type === 'savings');
              // Closed projects aren't offered — unless this row already uses one.
              const chooserProjects = projects.filter((p) => openProjects.includes(p) || p.id === manualTx.projectId);
              const selProjCat = manualTx.projectCategoryId
                ? projects.flatMap((p) => (p.categories ?? []).map((pc) => ({ project: p, cat: pc })))
                    .find((x) => x.cat.id === manualTx.projectCategoryId)
                : null;
              const amt        = parseFloat(manualTx.amountStr) || 0;
              return (
                <form onSubmit={saveManualTx}
                  className="w-full max-w-lg md:max-w-4xl md:h-[min(780px,92dvh)] flex flex-col rounded-2xl"
                  style={{ background: 'var(--color-elevated)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)', maxHeight: '92dvh', overflow: 'hidden' }}>

                  {/* Hero header */}
                  <div className="flex flex-col items-center gap-3 px-6 pt-5 pb-5 rounded-t-2xl shrink-0"
                    style={{ background: `linear-gradient(160deg, ${accent}14 0%, transparent 60%)`, borderBottom: '1px solid var(--color-border)' }}>
                    <div className="flex items-start gap-3 w-full">
                      <span className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                        style={{ background: `color-mix(in srgb, ${accent} 16%, transparent)`, color: accent }}>
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M3 7a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                          <path d="M16 12h3" /><path d="M3 9h18" />
                        </svg>
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-lg font-bold leading-tight">{editingTxId ? 'Edit transaction' : 'Add transaction'}</p>
                        <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                          {isExpense
                            ? 'Record a cash payment or a transaction missing from your accounts.'
                            : 'Record money you received that is missing from your accounts.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between w-full">
                      {/* Type toggle */}
                      <div className="flex gap-1 p-1 rounded-xl" style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)' }}>
                        <button type="button" onClick={() => setManualTx((f) => ({ ...f, sign: '-', categoryId: '', debtId: '' }))}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold transition-all"
                          style={{ background: isExpense ? 'color-mix(in srgb, var(--color-orange) 13%, transparent)' : 'transparent', color: isExpense ? 'var(--color-orange)' : 'var(--color-text-muted)', border: isExpense ? '1px solid color-mix(in srgb, var(--color-orange) 27%, transparent)' : '1px solid transparent' }}>
                          − Expense
                        </button>
                        <button type="button" onClick={() => setManualTx((f) => ({ ...f, sign: '+', categoryId: '', debtId: '' }))}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold transition-all"
                          style={{ background: !isExpense ? 'color-mix(in srgb, var(--color-green) 13%, transparent)' : 'transparent', color: !isExpense ? 'var(--color-green)' : 'var(--color-text-muted)', border: !isExpense ? '1px solid color-mix(in srgb, var(--color-green) 27%, transparent)' : '1px solid transparent' }}>
                          + Income
                        </button>
                      </div>
                      <button type="button" onClick={() => setShowManualTx(false)}
                        className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[var(--color-elevated)]"
                        style={{ color: 'var(--color-text-muted)' }}>
                        <CloseIcon />
                      </button>
                    </div>
                    {/* Big amount */}
                    <div className="flex items-center gap-1">
                      <span className="text-2xl font-black" style={{ color: accent }}>{isExpense ? '−' : '+'}</span>
                      <span className="text-3xl font-black" style={{ color: accent }}>$</span>
                      <input required type="number" min="0.01" step="0.01" placeholder="0.00" autoFocus
                        value={manualTx.amountStr}
                        onChange={(e) => setManualTx((f) => ({ ...f, amountStr: e.target.value }))}
                        className="text-3xl font-black outline-none bg-transparent w-40 text-center"
                        style={{ color: amt > 0 ? accent : 'var(--color-text-muted)', caretColor: accent }} />
                    </div>
                    {/* Description inline */}
                    <input placeholder="What was this for?" value={manualTx.name}
                      onChange={(e) => setManualTx((f) => ({ ...f, name: e.target.value }))}
                      className="text-sm text-center outline-none bg-transparent w-full"
                      style={{ color: manualTx.name ? 'var(--color-text-secondary)' : 'var(--color-text-muted)' }} />
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto md:overflow-hidden grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
                  <div className="flex flex-col gap-3 px-5 py-4 md:overflow-y-auto md:min-h-0">

                    {/* Date + Account */}
                    <div className="flex gap-3">
                      <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                        <span className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>Transaction date</span>
                        <DatePicker value={manualTx.date} ariaLabel="Transaction date"
                          onChange={(date) => {
                            setManualTx((f) => ({ ...f, date }));
                            // The series starts on the transaction being recorded. Without
                            // this the start stayed at today, so picking Aug 1 silently
                            // produced a series starting today and no August entry at all.
                            if (date) {
                              setRecurring((r) => (r.startDateTouched
                                ? r
                                : { ...r, startDate: date, dayOfMonth: Number(date.slice(8, 10)) || r.dayOfMonth }));
                            }
                          }} />
                      </div>
                      <div className="flex flex-col gap-1.5 flex-1 min-w-0" style={{ position: 'relative' }}>
                        {/* Money leaves an account on an expense and arrives on income —
                            one fixed label would be wrong half the time. */}
                        <span className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                          {isExpense ? 'Paid from' : 'Deposited to'}
                        </span>
                        <button type="button" onClick={() => { setManualAccOpen((o) => !o); }}
                          className="px-3 py-2.5 text-sm flex items-center gap-2 rounded-xl outline-none text-left w-full"
                          style={{ background: 'var(--color-elevated)', border: `1px solid ${selAcc ? (selAcc.color || accent) + '55' : 'var(--color-elevated)'}`, color: selAcc ? 'var(--color-text-primary)' : 'var(--color-text-muted)' }}>
                          {selAcc ? (
                            <>
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: selAcc.color || accent }} />
                              <span className="flex-1 truncate text-xs">{selAcc.accountName}</span>
                            </>
                          ) : <span className="flex-1 text-xs">Select…</span>}
                          <svg width="8" height="8" viewBox="0 0 12 12" fill="none" style={{ opacity: 0.4, flexShrink: 0 }}>
                            <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        </button>
                        {manualAccOpen && (
                          <div className="absolute top-full left-0 right-0 mt-1 rounded-xl overflow-hidden overflow-y-auto"
                            style={{ background: 'var(--popover-bg)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)', zIndex: 60, maxHeight: 200 }}>
                            {accounts.map((a) => (
                              <button key={a.id} type="button"
                                onClick={() => { setManualTx((f) => ({ ...f, bankAccountId: a.id })); setManualAccOpen(false); }}
                                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-sm transition-colors text-left"
                                style={{ background: manualTx.bankAccountId === a.id ? `${a.color || accent}18` : 'transparent', color: 'var(--color-text-primary)' }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = `${a.color || accent}12`)}
                                onMouseLeave={(e) => (e.currentTarget.style.background = manualTx.bankAccountId === a.id ? `${a.color || accent}18` : 'transparent')}>
                                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: a.color || '#9B6DFF' }} />
                                <div className="min-w-0">
                                  <p className="text-xs font-medium truncate">{a.accountName}</p>
                                  <p className="text-fine truncate" style={{ color: 'var(--color-text-muted)' }}>{a.bankName}</p>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                  {/* Note */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                      Note <span style={{ opacity: 0.5, textTransform: 'none', letterSpacing: 0 }}>(optional)</span>
                    </span>
                    <input
                      type="text"
                      placeholder="Add a note…"
                      maxLength={500}
                      value={manualTx.note}
                      onChange={(e) => setManualTx((f) => ({ ...f, note: e.target.value }))}
                      className="px-3 py-2.5 text-sm outline-none rounded-xl w-full"
                      style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)', color: 'var(--color-text-primary)' }}
                    />
                  </div>

                  {/* Recurring — editing an existing row is not a series */}
                  {!editingTxId && (
                    <RecurringPanel
                      value={recurring}
                      onChange={setRecurring}
                      amount={parseFloat(manualTx.amountStr) || 0}
                      accent={accent} isExpense={isExpense} />
                  )}

                  </div>

                  {/* Category — inline picker, always visible */}
                  <div className="flex flex-col gap-2.5 px-5 py-4 min-h-0 md:border-l" style={{ borderColor: 'var(--color-border)' }}>
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-fine font-semibold uppercase tracking-wider shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                        Category <span style={{ opacity: 0.5, textTransform: 'none', letterSpacing: 0 }}>(optional)</span>
                      </span>
                      {(selDebt || selProjCat || selCat) && (
                        <span className="flex items-center gap-1.5 min-w-0 text-xs font-semibold px-2 py-1 rounded-lg"
                          style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
                          <span className="truncate">
                            {selDebt
                              ? `🤝 ${selDebt.direction === 'owed' ? 'Debt payment' : 'Debt repayment'} · ${selDebt.borrowerName}`
                              : selProjCat
                                ? `${selProjCat.cat.icon} ${selProjCat.cat.name} · ${selProjCat.project.name}`
                                : `${selCat!.icon} ${selCat!.name}`}
                          </span>
                          <button type="button" aria-label="Clear category" className="shrink-0 cursor-pointer" style={{ color: 'var(--color-text-muted)' }}
                            onClick={() => setManualTx((f) => ({ ...f, categoryId: '', projectId: '', projectCategoryId: '', debtId: '' }))}>✕</button>
                        </span>
                      )}
                    </div>
                    <div className="h-[22rem] md:h-auto md:flex-1 min-h-0 flex flex-col">
                      <CategoryChooser
                        key={manualTx.sign}
                        accent={accent}
                        categories={isExpense ? expenseCats : incomePrimary}
                        secondary={isExpense ? undefined : { label: 'Expense categories', items: incomeSecondary }}
                        projects={chooserProjects}
                        debts={openDebts}
                        value={{ categoryId: manualTx.categoryId, projectId: manualTx.projectId, projectCategoryId: manualTx.projectCategoryId, debtId: manualTx.debtId }}
                        onPickCategory={(id) => setManualTx((f) => ({ ...f, categoryId: id, projectId: '', projectCategoryId: '', debtId: '' }))}
                        // Project- and budget-categorised are mutually exclusive.
                        onPickProjectCategory={(project, id) => setManualTx((f) => ({ ...f, projectId: project.id, projectCategoryId: id, categoryId: '', debtId: '' }))}
                        onPickDebt={(d) => setManualTx((f) => ({ ...f, debtId: d.id, categoryId: '', projectId: '', projectCategoryId: '', sign: d.direction === 'owed' ? '-' : '+' }))} />
                    </div>
                  </div>
                  </div>

                  {/* Footer */}
                  <div className="flex gap-2 items-center px-5 py-4 rounded-b-2xl"
                    style={{ borderTop: '1px solid var(--color-border)' }}>
                    {manualTxError && <p className="flex-1 text-xs" style={{ color: 'var(--color-rose)' }}>{manualTxError}</p>}
                    {!manualTxError && <span className="flex-1" />}
                    <button type="button" onClick={() => { setShowManualTx(false); setManualTxError(''); }}
                      className="px-4 py-2 text-sm font-medium rounded-xl hover:bg-[var(--color-elevated)] transition-colors"
                      style={{ color: 'var(--color-text-secondary)' }}>Cancel</button>
                    <div className="flex flex-col items-end gap-1">
                      <button type="submit" disabled={manualTxSaving}
                        className="px-5 py-2 text-sm font-semibold text-white rounded-xl hover:brightness-110 disabled:opacity-60 transition-all"
                        style={{ background: accent }}>
                        {manualTxSaving ? 'Saving…' : editingTxId ? 'Save Changes' : recurring.enabled ? 'Save & schedule' : 'Add Transaction'}
                      </button>
                      {!editingTxId && recurring.enabled && (() => {
                        const all = occurrenceDates(recurring);
                        const todayIso = new Date().toISOString().slice(0, 10);
                        const recorded = all.filter((d) => d <= todayIso || recurring.recordFirst).length
                          ? Math.max(all.filter((d) => d <= todayIso).length, recurring.recordFirst ? 1 : 0)
                          : 0;
                        const scheduled = Math.max(all.length - recorded, 0);
                        return (
                          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>
                            {recorded} recorded transaction{recorded === 1 ? '' : 's'} · {recurring.endMode === 'never' ? 'rest' : scheduled} scheduled
                          </p>
                        );
                      })()}
                    </div>
                  </div>
                </form>
              );
            })()}
          </div>,
          document.body
        )}

        {/* ── Link Transfer modal ── */}
        {transferModal && (
          <LinkTransferModal
            tx={transferModal.tx}
            matches={transferModalMatches}
            matchesLoading={transferModalLoading}
            accounts={accounts}
            onClose={() => { setTransferModal(null); setTransferModalMatches([]); }}
            onLink={async (accountId, matchTxId, note, kind) => {
              const srcTx = transferModal.tx;
              // With a counterpart the server sets both categories from the kind; a bare
              // account link (cash) keeps the transfer category picked in the row.
              if (!matchTxId) await assignCategory(srcTx.id, transferModal.categoryId, true);
              await setTransferAccount(srcTx.id, accountId, matchTxId ?? undefined, kind);
              // The link is what was asked for, so a failed note must not undo it.
              if (note) await saveTransferNote([srcTx.id, matchTxId], note);
              setTransferModal(null);
              setTransferModalMatches([]);
            }}
          />
        )}

        {/* New category from picker */}
        {showNewCatModal && (
          <CategoryFormModal
            onClose={() => { setShowNewCatModal(false); setNewCatForTxId(null); }}
            onSaved={(cat) => {
              setCategories((prev) => [...prev, cat]);
              if (newCatForTxId) assignCategory(newCatForTxId, cat.id);
              setShowNewCatModal(false);
              setNewCatForTxId(null);
            }}
          />
        )}

        {/* ── Import toast notification ── */}
        {importToast && createPortal(
          <div
            className="fixed bottom-6 right-6 z-50 flex items-start gap-3 px-4 py-3.5 rounded-2xl"
            style={{
              background: 'var(--color-surface)',
              border: 'var(--glass-border)',
              boxShadow: 'var(--glass-shadow)',
              backdropFilter: 'var(--glass-blur)',
              minWidth: '260px',
              maxWidth: '340px',
              animation: 'slideUp 0.25s ease-out',
            }}>
            {/* Account icon — one account shows its own icon; a batch shows a generic one */}
            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
              style={{ background: `${importToast.accounts[0]?.color || '#9B6DFF'}22` }}>
              {importToast.accounts.length === 1
                ? <AccountTypeIcon type={importToast.accounts[0].accountType} size={18} />
                : <UploadIcon />}
            </div>
            {/* Content */}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold" style={{ color: 'var(--color-text-muted)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                Import complete{importToast.files > 1 && <> · {importToast.files} files</>}
              </p>
              <p className="text-sm font-semibold mt-0.5 truncate">
                {importToast.accounts.length === 1
                  ? <>{importToast.accounts[0].bankName} · {importToast.accounts[0].accountName}</>
                  : <>{importToast.accounts.length} accounts</>}
              </p>
              <div className="flex items-center gap-3 mt-1.5">
                <span className="flex items-center gap-1 text-xs font-semibold"
                  style={{ color: 'var(--color-green)' }}>
                  <span>✓</span>
                  <span>{importToast.imported} new</span>
                </span>
                {importToast.skipped > 0 && (
                  <span className="flex items-center gap-1 text-xs"
                    style={{ color: 'var(--color-text-muted)' }}>
                    <span>⟳</span>
                    <span>{importToast.skipped} skipped</span>
                  </span>
                )}
                {importToast.imported === 0 && importToast.skipped === 0 && (
                  <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>No transactions found</span>
                )}
              </div>
            </div>
            {/* Dismiss */}
            <button onClick={() => { setImportToast(null); if (importToastTimer.current) clearTimeout(importToastTimer.current); }}
              className="w-6 h-6 rounded-lg flex items-center justify-center hover:bg-[var(--color-elevated)] shrink-0 mt-0.5"
              style={{ color: 'var(--color-text-muted)' }}>
              <CloseIcon />
            </button>
          </div>,
          document.body
        )}

        {/* ── Categorization rule toast ── */}
        {ruleToast && createPortal(
          <div
            className="fixed bottom-6 right-6 z-50 flex items-start gap-3 px-4 py-3.5 rounded-2xl"
            style={{
              background: 'var(--color-surface)',
              border: 'var(--glass-border)',
              boxShadow: 'var(--glass-shadow)',
              backdropFilter: 'var(--glass-blur)',
              minWidth: '260px',
              maxWidth: '360px',
              animation: 'slideUp 0.25s ease-out',
            }}>
            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
              style={{
                background: ruleToast.kind === 'error'
                  ? 'color-mix(in srgb, var(--color-card-orange) 20%, transparent)'
                  : ruleToast.kind === 'categorized'
                  ? 'color-mix(in srgb, var(--color-card-green) 20%, transparent)'
                  : 'color-mix(in srgb, var(--color-card-violet) 20%, transparent)',
              }}>
              {ruleToast.kind === 'error' ? '⚠️' : ruleToast.kind === 'categorized' ? (ruleToast.categoryIcon || '✓') : '📌'}
            </div>
            <div className="flex-1 min-w-0">
              {ruleToast.kind === 'categorized' ? (
                <>
                  <p className="text-sm font-semibold">Categorized as {ruleToast.categoryLabel}</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                    {filter === 'uncategorized' ? "It's left the Uncategorized list. " : ''}
                    Pin it to auto-categorize transactions like this from now on.
                  </p>
                  <button
                    onClick={() => createRule(ruleToast.tx, ruleToast.categoryId)}
                    className="mt-2 text-xs font-semibold px-2.5 py-1 rounded-lg transition-colors hover:brightness-110"
                    style={{
                      background: 'color-mix(in srgb, var(--color-card-violet) 18%, transparent)',
                      border: '1px solid color-mix(in srgb, var(--color-card-violet) 35%, transparent)',
                      color: 'var(--color-card-violet)',
                    }}>
                    📌 Pin as rule
                  </button>
                </>
              ) : ruleToast.kind === 'created' ? (
                <>
                  <p className="text-sm font-semibold">Rule created</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                    {ruleToast.matchStrategy === 'prefix'
                      ? `Any transaction starting with "${ruleToast.matchLabel}" will auto-categorize from now on.`
                      : `"${ruleToast.matchLabel}" will auto-categorize from now on.`}
                  </p>
                </>
              ) : ruleToast.kind === 'duplicate' ? (
                <>
                  <p className="text-sm font-semibold">Rule already exists</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                    A rule for "{ruleToast.matchLabel}" already exists.{' '}
                    <a href="/settings?tab=rules" className="underline" style={{ color: 'var(--color-sky)' }}>Edit it in Settings</a>
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold">Something went wrong</p>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                    {ruleToast.reason || `Something went wrong creating a rule for "${ruleToast.matchLabel}".`}
                  </p>
                </>
              )}
            </div>
            <button onClick={() => { setRuleToast(null); if (ruleToastTimer.current) clearTimeout(ruleToastTimer.current); }}
              className="w-6 h-6 rounded-lg flex items-center justify-center hover:bg-[var(--color-elevated)] shrink-0 mt-0.5"
              style={{ color: 'var(--color-text-muted)' }}>
              <CloseIcon />
            </button>
          </div>,
          document.body
        )}

        {/* CSV Import modal */}
        {importAccount && (
          <CsvImportModal
            account={importAccount}
            onClose={() => setImportAccount(null)}
            onImported={(result) => handleImported([{ fileName: '', ...result }])}
            onUndone={() => { setImportFilter(null); loadTransactions(); }}
            onViewImport={viewImport}
          />
        )}

        {/* File-first import modal — auto-detects account from CSV */}
        {showFileImport && (
          <ImportReconcileModal
            accounts={accounts}
            onClose={() => setShowFileImport(false)}
            onAccountCreated={(a) => setAccounts((prev) => prev.some((x) => x.id === a.id) ? prev : [...prev, a as BankAccount])}
            onImported={handleImported}
          />
        )}
      </main>

      {/* ── Drag handle (desktop only, with the insights column) ── */}
      {insightsOpen && <div
        onMouseDown={startBudgetResize}
        className="hidden xl:block w-1.5 shrink-0 cursor-col-resize group relative hover:bg-violet-500/30 transition-colors duration-150"
        style={{ background: 'var(--color-elevated)' }}
      >
        <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-0.5 opacity-0 group-hover:opacity-100 rounded-full transition-opacity duration-150"
          style={{ background: 'color-mix(in srgb, var(--color-primary) 70%, transparent)' }} />
      </div>}

      {/* ── Insights column (xl+ only: below that it would squeeze the list to ~250px) ── */}
      {insightsOpen && <div className="hidden xl:flex shrink-0 flex-col overflow-hidden border-l" data-testid="tx-insights-column"
        style={{ width: budgetWidth, minWidth: 180, maxWidth: 480, borderColor: 'var(--color-border)', background: 'var(--color-surface)' }}>
        <InsightsPanel
          selectedTx={selectedTx}
          onClose={() => setSelectedTx(null)}
          transactions={ledger}
          recurringMap={recurringMap}
          prevTransactions={prevLedger}
          projects={projects}
          subscriptions={subscriptions}
          onSubscriptionChange={handleSubscriptionChange}
          onNoteUpdate={handleNoteUpdate}
          currentMonth={insightsMonth}
        />
      </div>}

      {/* ── Sort & group sheet (the app Sheet: bottom sheet on phones, side panel from md).
          Phones: sort / account / category / group-by / collapse. From sm the row holds
          account and category, so the sheet keeps sort, grouping and collapse. ── */}
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen} title={narrow ? 'Filters' : 'Sort & group'}
        description="Sort order, grouping and filters for the transaction list">
        <div className="flex flex-col gap-5 pt-1" data-testid="tx-filters-sheet">
          <label className="flex flex-col gap-1.5">
            <span className="text-fine font-semibold" style={{ color: 'var(--color-text-muted)' }}>Sort</span>
            {sortSelect}
          </label>
          <div className="sm:hidden flex flex-col gap-3 [&>select]:w-full">
            {filterSelects(true)}
          </div>
          <div>
            <p className="text-fine font-semibold mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Group by</p>
            <div role="radiogroup" aria-label="Group transactions by" className="grid grid-cols-2 gap-1 p-1 rounded-xl"
              style={{ background: 'var(--color-elevated)', border: '1px solid var(--color-border)' }}>
              {GROUP_BY_OPTIONS.map((o) => {
                const on = groupBy === o.value;
                return (
                  <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => setGroupBy(o.value)}
                    className="px-2 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer truncate"
                    style={on
                      ? { background: 'color-mix(in srgb, var(--color-primary) 18%, transparent)', color: 'var(--color-primary)', border: '1px solid color-mix(in srgb, var(--color-primary) 40%, transparent)' }
                      : { color: 'var(--color-text-muted)', border: '1px solid transparent' }}>
                    {o.label}
                  </button>
                );
              })}
            </div>
            <p className="text-fine mt-1.5" style={{ color: 'var(--color-text-muted)' }}>
              {groupBy === 'day' ? 'A flat list, one block per day with its totals.' : 'Groups you can fold, each listed day by day.'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {groups.length > 1 && (
              <button type="button"
                onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.id)))}
                className="text-xs font-semibold px-3 py-2 rounded-xl"
                style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                {allCollapsed ? 'Expand all' : 'Collapse all'}
              </button>
            )}
            {(filtersActive || groupBy !== DEFAULT_GROUP_BY) && (
              <button type="button" onClick={() => { clearFilters(); setGroupBy(DEFAULT_GROUP_BY); }}
                className="text-xs font-semibold px-3 py-2 rounded-xl"
                style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                Reset to defaults
              </button>
            )}
          </div>
        </div>
      </Sheet>

      {/* ── Bottom sheet for a picked row: below xl, and at xl while the insights column is closed ── */}
      {selectedTx && createPortal(
        <div
          className={`${insightsOpen ? 'xl:hidden' : ''} fixed inset-0 z-50 flex items-end`}
          style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) setSelectedTx(null); }}>
          <div className="w-full rounded-t-2xl flex flex-col overflow-hidden"
            style={{ maxHeight: '80dvh', background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
            <InsightsPanel
              selectedTx={selectedTx}
              onClose={() => setSelectedTx(null)}
              transactions={ledger}
              recurringMap={recurringMap}
              prevTransactions={prevLedger}
              projects={projects}
              subscriptions={subscriptions}
              onSubscriptionChange={handleSubscriptionChange}
              onNoteUpdate={handleNoteUpdate}
              currentMonth={insightsMonth}
            />
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

/**
 * A project's photo, falling back to its emoji on a wash of its own color.
 *
 * A car or a house is far quicker to recognise by its picture than by a generic
 * 🚗, which is the whole point of showing it in the picker. `alt` is empty on
 * purpose: the project's name always sits directly beside this, so labelling
 * the image would just make a screen reader announce it twice.
 */
function ProjectAvatar({ project, size }: { project: Project; size: number }) {
  const color = project.color || '#9B6DFF';
  return (
    <span className="rounded-lg flex items-center justify-center shrink-0 overflow-hidden"
      style={{ width: size, height: size, background: `${color}20`, fontSize: size * 0.58 }}>
      {project.imageUrl
        ? <img src={project.imageUrl} alt="" className="w-full h-full object-cover" />
        : project.icon}
    </span>
  );
}

/* ── icons ── */
function SearchIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>;
}
function TagIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>;
}
function ChevronIcon() {
  return <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>;
}
function UploadIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>;
}
function SyncIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>;
}
function PlusIcon() {
  return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>;
}
function CloseIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
}
function TrashIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>;
}
function ScissorsIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>;
}
function UnsplitIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>;
}
function PencilIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>;
}
function KebabIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>;
}
function SparkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 17l.7 2.3L22 20l-2.3.7L19 23l-.7-2.3L16 20l2.3-.7z" />
    </svg>
  );
}
function SlidersIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>;
}
