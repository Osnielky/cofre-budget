'use client';

import PageHeader from '@/components/PageHeader';
import StatTile from '@/components/StatTile';
import { useState, useEffect, useCallback, useMemo, useRef, FormEvent, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import PlaidLauncher from '@/components/PlaidLauncher';
import { addAccountsNotice } from '@/lib/plaid/addAccounts';
import { Stagger, StaggerItem } from '@/components/motion/stagger';
import { StretchTabs } from '@/components/ui/StretchTabs';
import { SectionIcon, SettingsList, SettingsSubNav } from '@/components/settings/SettingsNav';
import { DEFAULT_SETTINGS_TAB, firstTabOf, sectionForTab, tabFromSearch, type SettingsTab } from '@/lib/settings/sections';
import BankSelect, { BANKS } from '@/components/BankSelect';
import BankLogo from '@/components/BankLogo';
import AccountTypeIcon from '@/components/AccountTypeIcon';
import type { PreviewExchangeResult } from '@/components/PlaidMergeReviewModal';
import { ACCOUNT_TYPES, ACCOUNT_GROUPS, isLiability } from '@/lib/accountTypes';
import { groupAccountsByBank, settingsTotals } from '@/lib/settings/bankGroups';
import { closedLabel, closurePrompt } from '@/lib/accounts/closure';
import CloseAccountSheet from '@/components/accounts/CloseAccountSheet';
import { connectBankError, InstitutionLimitError } from '@/lib/connect-bank-error';

/* One panel shows at a time, so each panel body and modal is its own chunk and
   only downloads when opened. The Bank Accounts panel stays inline. */
const CategoryManager = dynamic(() => import('@/components/CategoryManager'));
const RulesManager = dynamic(() => import('@/components/RulesManager'));
const RecurringManager = dynamic(() => import('@/components/RecurringManager'));
const ProjectCategoryManager = dynamic(() => import('@/components/ProjectCategoryManager'));
const AccountSettings = dynamic(() => import('@/components/AccountSettings'));
const IntegrationsTab = dynamic(() => import('@/components/IntegrationsTab'));
const BillingTab = dynamic(() => import('@/components/BillingTab'));
const AppearanceTab = dynamic(() => import('@/components/AppearanceTab'));
const MyTicketsList = dynamic(() => import('@/components/support/MyTicketsList'));
const DataPanel = dynamic(() => import('@/components/settings/DataPanel'));
const CsvImportModal = dynamic(() => import('@/components/CsvImportModal'), { ssr: false });
const DataResetModal = dynamic(() => import('@/components/DataResetModal'), { ssr: false });
const PlaidMergeReviewModal = dynamic(() => import('@/components/PlaidMergeReviewModal'), { ssr: false });

const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3333/api';

type AccountType = string;

interface BankAccount {
  id: string;
  bankName: string;
  accountName: string;
  accountType: AccountType;
  balance: number;
  currency: string;
  color: string;
  provider: string;
  plaidItemId: string | null;
  plaidStatus?: string | null;
  /** Investment accounts only: null (never tried) | 'synced' | 'not_consented' | 'pending' | 'unsupported'. */
  investmentsStatus?: string | null;
  /** Plaid reported an account at this bank that the connection does not carry yet. */
  plaidNewAccounts?: boolean;
  /* Closure (lib/accounts/closure.ts): set when the owner closed it; the bank-missing stamp drives the prompt. */
  closedOn?: string | null;
  closedSource?: 'manual' | 'bank' | null;
  missingFromBankSince?: string | null;
  last4?: string | null;
  txCount?: number;
}

const TYPE_META: Record<string, { label: string; accent: string; icon: string }> = Object.fromEntries(
  ACCOUNT_TYPES.map((t) => [t.value, { label: t.label, accent: t.accent, icon: t.icon }]),
);

const PRESET_COLORS = ['#9B6DFF', '#4FBF7F', '#F07A3E', '#F5C842', '#4BA8D8', '#E879A0'];

interface CardDesign { id: string; name: string; gradient: string; color: string; brand: 'VISA' | 'MC' | 'AMEX' | '' }

const CARD_DESIGNS: Record<string, CardDesign[]> = {
  'Bank of America': [
    /* Customized Cash Rewards — deep faceted red, diagonal geometric planes, VISA Signature */
    { id: 'boa-cash',    name: 'Cash Rewards',    gradient: 'linear-gradient(145deg,#D91A2A 0%,#9B0F1A 22%,#C81828 40%,#7D0A15 62%,#B51522 80%,#D41A2E 100%)', color: '#C81828', brand: 'VISA' },
    /* Travel Rewards — navy blue with lighter blue diagonal planes */
    { id: 'boa-travel',  name: 'Travel Rewards',  gradient: 'linear-gradient(145deg,#003580 0%,#002060 22%,#1B4FA0 42%,#001540 62%,#1B5FB0 82%,#003087 100%)', color: '#003087', brand: 'VISA' },
    /* Premium Rewards — dark charcoal with subtle geometric planes */
    { id: 'boa-premium', name: 'Premium Rewards', gradient: 'linear-gradient(145deg,#2C2C2C 0%,#141414 25%,#383838 48%,#0A0A0A 68%,#282828 85%,#1A1A1A 100%)', color: '#1A1A1A', brand: 'VISA' },
    /* BankAmericard — silver/gray geometric planes */
    { id: 'boa-bank',    name: 'BankAmericard',   gradient: 'linear-gradient(145deg,#A0A0A0 0%,#6E6E6E 25%,#BABABA 48%,#585858 68%,#969696 85%,#7B7B7B 100%)', color: '#7B7B7B', brand: 'VISA' },
    /* Checking debit — standard BofA red, no brand mark */
    { id: 'boa-check',   name: 'Checking',        gradient: 'linear-gradient(145deg,#D91A2A 0%,#9B0F1A 22%,#C81828 40%,#7D0A15 62%,#B51522 80%,#D41A2E 100%)', color: '#C81828', brand: '' },
  ],
  'Chase': [
    { id: 'ch-sap-p',  name: 'Sapphire Preferred', gradient: 'linear-gradient(135deg,#1C3F6E 0%,#2471A3 100%)', color: '#1C3F6E', brand: 'VISA' },
    { id: 'ch-sap-r',  name: 'Sapphire Reserve',   gradient: 'linear-gradient(135deg,#212121 0%,#424242 100%)', color: '#212121', brand: 'VISA' },
    { id: 'ch-freedom',name: 'Freedom',             gradient: 'linear-gradient(135deg,#0070BA 0%,#00A8E0 100%)', color: '#0070BA', brand: 'VISA' },
    { id: 'ch-ink',    name: 'Ink Business',        gradient: 'linear-gradient(135deg,#1A1A1A 0%,#333 100%)',    color: '#1A1A1A', brand: 'VISA' },
    { id: 'ch-check',  name: 'Checking',            gradient: 'linear-gradient(135deg,#117ACA 0%,#0A5E9E 100%)', color: '#117ACA', brand: '' },
  ],
  'Wells Fargo': [
    { id: 'wf-active',    name: 'Active Cash',  gradient: 'linear-gradient(135deg,#CC0000 0%,#990000 100%)', color: '#CC0000', brand: 'VISA' },
    { id: 'wf-autograph', name: 'Autograph',    gradient: 'linear-gradient(135deg,#8B0000 0%,#CC3333 100%)', color: '#8B0000', brand: 'VISA' },
    { id: 'wf-check',     name: 'Checking',     gradient: 'linear-gradient(135deg,#CC0000 0%,#B8860B 60%)',  color: '#CC0000', brand: '' },
  ],
  'Citibank': [
    { id: 'citi-double', name: 'Double Cash',  gradient: 'linear-gradient(135deg,#003B70 0%,#1A5276 100%)', color: '#003B70', brand: 'MC' },
    { id: 'citi-custom', name: 'Custom Cash',  gradient: 'linear-gradient(135deg,#1A3A6B 0%,#E67E22 100%)', color: '#1A3A6B', brand: 'MC' },
    { id: 'citi-check',  name: 'Checking',     gradient: 'linear-gradient(135deg,#003B70 0%,#0055A0 100%)', color: '#003B70', brand: '' },
  ],
  'Capital One': [
    { id: 'c1-venture',  name: 'Venture X',     gradient: 'linear-gradient(135deg,#1A1A1A 0%,#3D3D3D 100%)', color: '#2D2D2D', brand: 'VISA' },
    { id: 'c1-quick',    name: 'Quicksilver',   gradient: 'linear-gradient(135deg,#8A8A8A 0%,#C0C0C0 100%)', color: '#8A8A8A', brand: 'MC' },
    { id: 'c1-savor',    name: 'Savor',         gradient: 'linear-gradient(135deg,#D03027 0%,#AA1010 100%)', color: '#D03027', brand: 'MC' },
    { id: 'c1-check',    name: 'Checking',      gradient: 'linear-gradient(135deg,#D03027 0%,#B01020 100%)', color: '#D03027', brand: '' },
  ],
  'U.S. Bank': [
    { id: 'usb-altitude', name: 'Altitude Go', gradient: 'linear-gradient(135deg,#0C2074 0%,#1A3899 100%)', color: '#0C2074', brand: 'VISA' },
    { id: 'usb-cash',     name: 'Cash+',       gradient: 'linear-gradient(135deg,#0C2074 0%,#3D5AF1 100%)', color: '#1A3899', brand: 'VISA' },
    { id: 'usb-check',    name: 'Checking',    gradient: 'linear-gradient(135deg,#0C2074 0%,#1A3899 100%)', color: '#0C2074', brand: '' },
  ],
  'Truist': [
    { id: 'tr-check', name: 'Checking',   gradient: 'linear-gradient(135deg,#6B2C91 0%,#4A1E6B 100%)', color: '#6B2C91', brand: '' },
    { id: 'tr-cash',  name: 'Enjoy Cash', gradient: 'linear-gradient(135deg,#4A1E6B 0%,#7B35A5 100%)', color: '#4A1E6B', brand: 'VISA' },
  ],
  'PNC Bank': [
    { id: 'pnc-check', name: 'Checking',     gradient: 'linear-gradient(135deg,#FF6600 0%,#CC5200 100%)', color: '#FF6600', brand: '' },
    { id: 'pnc-cash',  name: 'Cash Rewards', gradient: 'linear-gradient(135deg,#FF6600 0%,#003087 100%)', color: '#FF6600', brand: 'VISA' },
  ],
  'TD Bank': [
    { id: 'td-check',  name: 'Checking',   gradient: 'linear-gradient(135deg,#34B233 0%,#27892B 100%)', color: '#34B233', brand: '' },
    { id: 'td-cash',   name: 'Cash Back',  gradient: 'linear-gradient(135deg,#27892B 0%,#34B233 100%)', color: '#34B233', brand: 'VISA' },
  ],
  'Goldman Sachs': [
    { id: 'gs-marcus', name: 'Marcus',     gradient: 'linear-gradient(135deg,#2E4D3A 0%,#4A7B5E 100%)', color: '#2E4D3A', brand: '' },
    { id: 'gs-apple',  name: 'Apple Card', gradient: 'linear-gradient(135deg,#1C1C1C 0%,#3D3D3D 100%)', color: '#1C1C1C', brand: 'MC' },
  ],
};

const glass: React.CSSProperties = {
  background: 'var(--color-surface)',
  backdropFilter: 'var(--glass-blur)',
  WebkitBackdropFilter: 'var(--glass-blur)',
  border: 'var(--glass-border)',
  boxShadow: 'var(--glass-shadow)',
};

const inputStyle: React.CSSProperties = {
  background: 'var(--color-elevated)',
  border: '1px solid var(--color-border)',
  borderRadius: 'var(--radius-input)',
  color: 'var(--color-text-primary)',
};

function SettingsPageInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  /* The open panel, from the URL (lib/settings/sections.ts). null = the URL names
     none: phones show the list of sections, wider screens the first section. */
  const [activeTab, setActiveTab] = useState<SettingsTab | null>(() => tabFromSearch(searchParams));
  const shownTab: SettingsTab = activeTab ?? DEFAULT_SETTINGS_TAB;
  const section = sectionForTab(shownTab);
  /* Every section / panel change goes through the URL so links, reloads and the
     phone's back button agree on what is open. The state is set at once so the
     panel does not wait for the navigation. */
  const go = useCallback((tab: SettingsTab | null) => {
    setActiveTab(tab);
    router.push(tab ? `/settings?tab=${tab}` : '/settings', { scroll: false });
  }, [router]);
  const [gmailStatus, setGmailStatus] = useState<{ connected: boolean; email?: string; connectedAt?: string } | null>(null);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [showManualForm, setShowManualForm] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<BankAccount | null>(null);
  const [deleteTxToo, setDeleteTxToo] = useState(false);
  const [deleteTxCount, setDeleteTxCount] = useState<number | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [resyncNotice, setResyncNotice] = useState('');
  const [importAccount, setImportAccount] = useState<BankAccount | null>(null);
  /* Phones: the account whose action chips are open (the row is a toggle). */
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [linkMode, setLinkMode] = useState<'connect' | 'reconnect' | 'investments' | 'add-accounts'>('connect');
  const [reconnectItemId, setReconnectItemId] = useState<string | null>(null);
  /* The bank "Add accounts" was opened for — named in the notice once Link returns. */
  const addAccountsBank = useRef('');
  const [mergeReview, setMergeReview] = useState<PreviewExchangeResult | null>(null);
  const [error, setError] = useState('');
  const [upgradeNotice, setUpgradeNotice] = useState('');
  const [typeOpen, setTypeOpen] = useState(false);
  const typeDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (typeDropdownRef.current && !typeDropdownRef.current.contains(e.target as Node)) {
        setTypeOpen(false);
      }
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // Re-run whenever the query string changes (e.g. clicking "Upgrade" while already
  // on /settings only changes the URL — the App Router does not remount this client
  // component for a query-only navigation). Stripe Checkout's success_url lands on
  // Billing whatever else the URL says (tabFromSearch).
  useEffect(() => { setActiveTab(tabFromSearch(searchParams)); }, [searchParams]);

  /* Pick up state handed off by /settings/plaid-oauth-redirect — that page is a
     lightweight Link landing page for banks requiring Plaid's OAuth redirect
     (e.g. Charles Schwab) and doesn't carry the manual-account list this page
     needs to render PlaidMergeReviewModal, so it stashes the preview (or a
     failure message) in sessionStorage instead of showing it directly. */
  useEffect(() => {
    const pendingError = sessionStorage.getItem('plaidPendingError');
    if (pendingError) {
      setError(pendingError);
      sessionStorage.removeItem('plaidPendingError');
    }
    const pendingNotice = sessionStorage.getItem('plaidPendingNotice');
    if (pendingNotice) {
      setResyncNotice(pendingNotice);
      sessionStorage.removeItem('plaidPendingNotice');
    }
    const pendingMerge = sessionStorage.getItem('plaidPendingMergeReview');
    if (pendingMerge) {
      try { setMergeReview(JSON.parse(pendingMerge)); } catch { /* malformed — ignore */ }
      sessionStorage.removeItem('plaidPendingMergeReview');
    }
  }, []);

  useEffect(() => {
    if (shownTab !== 'integrations') return;
    setGmailLoading(true);
    fetch(`${API}/gmail/status`, { credentials: 'include' })
      .then((r) => r.json())
      .then(setGmailStatus)
      .catch(() => setGmailStatus({ connected: false }))
      .finally(() => setGmailLoading(false));
  }, [shownTab]);

  const [form, setForm] = useState({
    bankName: '', accountName: '', accountType: 'checking' as AccountType,
    balance: '', currency: 'USD', color: PRESET_COLORS[0], last4: '',
  });

  const [showResetModal, setShowResetModal] = useState(false);

  useEffect(() => {
    fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' })
      .then((r) => r.json()).then(setAccounts)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const openPlaidLink = async () => {
    setConnecting(true);
    setLinkMode('connect');
    setUpgradeNotice('');
    try {
      const res = await fetch(`${API}/plaid/link-token`, { method: 'POST', credentials: 'include' });
      if (!res.ok) {
        const failure = connectBankError(res.status, await res.json().catch(() => null));
        if (failure.upgrade) setUpgradeNotice(failure.message);
        else setError(failure.message);
        setConnecting(false);
        return;
      }
      const { link_token } = await res.json();
      sessionStorage.setItem('plaidLinkToken', link_token);
      sessionStorage.setItem('plaidLinkMode', 'connect');
      setLinkToken(link_token);
    } catch {
      setError(connectBankError(0, null).message);
      setConnecting(false);
    }
  };

  const openReconnect = async (account: BankAccount) => {
    if (!account.plaidItemId) return;
    setConnecting(true);
    setLinkMode('reconnect');
    setReconnectItemId(account.plaidItemId);
    try {
      const res = await fetch(`${API}/plaid/reconnect-token/${account.plaidItemId}`, { method: 'POST', credentials: 'include' });
      if (!res.ok) throw new Error();
      const { link_token } = await res.json();
      sessionStorage.setItem('plaidLinkToken', link_token);
      sessionStorage.setItem('plaidLinkMode', 'reconnect');
      sessionStorage.setItem('plaidReconnectItemId', account.plaidItemId);
      setLinkToken(link_token);
    } catch {
      setError('Could not open bank reconnection.');
      setConnecting(false);
    }
  };

  /* Plaid update mode that adds Investments consent to a bank linked before Cofre
     asked for it; the completion call runs the first activity pull. */
  const openInvestments = async (account: BankAccount) => {
    if (!account.plaidItemId) return;
    setConnecting(true);
    setLinkMode('investments');
    setReconnectItemId(account.plaidItemId);
    setError('');
    try {
      const res = await fetch(`${API}/plaid/investments-token/${account.plaidItemId}`, { method: 'POST', credentials: 'include' });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.message === 'string' ? body.message : '');
      }
      const { link_token } = await res.json();
      sessionStorage.setItem('plaidLinkToken', link_token);
      sessionStorage.setItem('plaidLinkMode', 'investments');
      sessionStorage.setItem('plaidReconnectItemId', account.plaidItemId);
      setLinkToken(link_token);
    } catch (err) {
      setError((err instanceof Error && err.message) || 'Could not open your bank for investment activity.');
      setConnecting(false);
    }
  };

  /* Plaid update mode with account selection: the bank's account list opens again so
     the user can tick an account opened after the bank was connected (a new card).
     Plaid does not add later-opened accounts to a connection by itself. */
  const openAddAccounts = async (account: BankAccount) => {
    if (!account.plaidItemId) return;
    setConnecting(true);
    setLinkMode('add-accounts');
    setReconnectItemId(account.plaidItemId);
    addAccountsBank.current = account.bankName;
    setError('');
    try {
      const res = await fetch(`${API}/plaid/add-accounts-token/${account.plaidItemId}`, { method: 'POST', credentials: 'include' });
      if (!res.ok) throw new Error();
      const { link_token } = await res.json();
      sessionStorage.setItem('plaidLinkToken', link_token);
      sessionStorage.setItem('plaidLinkMode', 'add-accounts');
      sessionStorage.setItem('plaidReconnectItemId', account.plaidItemId);
      sessionStorage.setItem('plaidReconnectBank', account.bankName);
      setLinkToken(link_token);
    } catch {
      setError('Could not open your bank to add accounts.');
      setConnecting(false);
    }
  };

  const onPlaidSuccess = useCallback(async (publicToken: string, metadata: any) => {
    setConnecting(true);
    try {
      if (linkMode === 'add-accounts' && reconnectItemId) {
        const completeRes = await fetch(`${API}/plaid/add-accounts/${reconnectItemId}/complete`, { method: 'POST', credentials: 'include' });
        if (!completeRes.ok) throw new Error();
        const body = await completeRes.json().catch(() => ({ added: [] }));
        const res = await fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' });
        const data = await res.json();
        setAccounts(Array.isArray(data) ? data : []);
        setResyncNotice(addAccountsNotice(Array.isArray(body?.added) ? body.added : [], addAccountsBank.current || 'the bank'));
      } else if (linkMode === 'investments' && reconnectItemId) {
        const completeRes = await fetch(`${API}/plaid/investments/${reconnectItemId}/complete`, { method: 'POST', credentials: 'include' });
        const body = completeRes.ok ? await completeRes.json().catch(() => null) : null;
        const res = await fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' });
        const data = await res.json();
        setAccounts(Array.isArray(data) ? data : []);
        setResyncNotice(
          body?.status === 'synced' ? 'Investment activity is on. Trades, dividends and transfers now sync with the rest of the bank.'
          : body?.status === 'pending' ? 'Investment activity is on. Plaid is still preparing the history; it arrives with the next sync.'
          : 'Investment activity was not enabled. Try again, or check that you ticked the investment account in your bank\'s consent screen.',
        );
      } else if (linkMode === 'reconnect' && reconnectItemId) {
        const completeRes = await fetch(`${API}/plaid/reconnect/${reconnectItemId}/complete`, { method: 'POST', credentials: 'include' });
        if (!completeRes.ok) throw new Error();
        const { status } = await completeRes.json();
        if (status !== 'active') throw new Error();
        const res = await fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' });
        const data = await res.json();
        setAccounts(Array.isArray(data) ? data : []);
      } else {
        const res = await fetch(`${API}/plaid/exchange/preview`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
          body: JSON.stringify({
            public_token: publicToken,
            institution_id: metadata.institution?.institution_id ?? '',
            institution_name: metadata.institution?.name ?? 'Unknown Bank',
          }),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          if (body?.code === 'INSTITUTION_LIMIT_REACHED') {
            throw new InstitutionLimitError(body.message);
          }
          throw new Error();
        }
        const preview: PreviewExchangeResult = await res.json();

        if (preview.hasManualAccounts) {
          /* Let the user match to an existing manual account before creating anything —
             handled by the modal itself, which calls /plaid/exchange/confirm on submit. */
          setMergeReview(preview);
        } else {
          const confirmRes = await fetch(`${API}/plaid/exchange/confirm`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
            body: JSON.stringify({
              plaid_item_id: preview.plaidItemId,
              decisions: preview.accounts.map((a) => ({ plaidAccountId: a.plaidAccountId, action: 'new' })),
            }),
          });
          if (!confirmRes.ok) throw new Error();
          const newAccounts: BankAccount[] = await confirmRes.json();
          setAccounts((prev) => {
            const ids = new Set(newAccounts.map((a) => a.id));
            return [...prev.filter((a) => !ids.has(a.id)), ...newAccounts];
          });
        }
      }
    } catch (err) {
      if (err instanceof InstitutionLimitError) {
        setError(err.message);
      } else {
        setError(
          linkMode === 'reconnect' ? 'Reconnected, but refresh failed. Try syncing manually.'
          : linkMode === 'add-accounts' ? 'The bank was updated, but the new account could not be added. Sync the bank to try again.'
          : 'Bank connected but account import failed. Try syncing manually.',
        );
      }
    } finally {
      setLinkToken(null); setConnecting(false); setReconnectItemId(null);
      sessionStorage.removeItem('plaidLinkToken');
      sessionStorage.removeItem('plaidLinkMode');
      sessionStorage.removeItem('plaidReconnectItemId');
      sessionStorage.removeItem('plaidReconnectBank');
    }
  }, [linkMode, reconnectItemId]);

  const onPlaidExit = useCallback(() => {
    setLinkToken(null); setConnecting(false); setReconnectItemId(null);
    sessionStorage.removeItem('plaidLinkToken');
    sessionStorage.removeItem('plaidLinkMode');
    sessionStorage.removeItem('plaidReconnectItemId');
    sessionStorage.removeItem('plaidReconnectBank');
  }, []);

  async function handleGmailDisconnect() {
    if (!confirm('Disconnect Gmail? Cached receipts will remain.')) return;
    await fetch(`${API}/gmail/disconnect`, { method: 'DELETE', credentials: 'include' });
    setGmailStatus({ connected: false });
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault(); setSubmitting(true); setError('');
    try {
      const res = await fetch(`${API}/bank-accounts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ ...form, balance: parseFloat(form.balance) || 0, last4: form.last4.trim() || null }),
      });
      if (!res.ok) throw new Error();
      const created = await res.json();
      setAccounts((prev) => [...prev, created]);
      setShowManualForm(false);
      setForm({ bankName: '', accountName: '', accountType: 'checking', balance: '', currency: 'USD', color: PRESET_COLORS[0], last4: '' });
    } catch { setError('Could not add account. Please try again.'); }
    finally { setSubmitting(false); }
  }

  function openEdit(account: BankAccount) {
    setForm({
      bankName: account.bankName,
      accountName: account.accountName,
      accountType: account.accountType as AccountType,
      balance: String(account.balance),
      currency: account.currency,
      color: account.color || PRESET_COLORS[0],
      last4: account.last4 ?? '',
    });
    setEditingAccount(account);
    setShowManualForm(true);
    setError('');
  }

  async function handleUpdate(e: FormEvent) {
    e.preventDefault();
    if (!editingAccount) return;
    setSubmitting(true); setError('');
    try {
      const res = await fetch(`${API}/bank-accounts/${editingAccount.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ ...form, balance: parseFloat(form.balance) || 0, last4: form.last4.trim() || null }),
      });
      if (!res.ok) throw new Error();
      const updated = await res.json();
      setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      setShowManualForm(false);
      setEditingAccount(null);
      setForm({ bankName: '', accountName: '', accountType: 'checking', balance: '', currency: 'USD', color: PRESET_COLORS[0], last4: '' });
    } catch { setError('Could not update account. Please try again.'); }
    finally { setSubmitting(false); }
  }

  function openDeleteConfirm(account: BankAccount) {
    setConfirmDelete(account);
    setDeleteTxToo(false);
    // Seed from the count that came with the accounts list (reliable, already loaded).
    setDeleteTxCount(typeof account.txCount === 'number' ? account.txCount : null);
    // Refresh from the dedicated endpoint, but only overwrite on success — never
    // fall back to a misleading 0 if the request fails.
    fetch(`${API}/bank-accounts/${account.id}/transaction-count`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d && typeof d.count === 'number') setDeleteTxCount(d.count); })
      .catch(() => {});
  }

  async function confirmDeleteAccount() {
    if (!confirmDelete) return;
    const id = confirmDelete.id;
    setDeletingId(id);
    try {
      const qs = deleteTxToo ? '?deleteTransactions=true' : '';
      await fetch(`${API}/bank-accounts/${id}${qs}`, { method: 'DELETE', credentials: 'include' });
      setAccounts((prev) => prev.filter((a) => a.id !== id));
      setConfirmDelete(null);
    } finally { setDeletingId(null); }
  }

  async function handleSync(account: BankAccount) {
    if (!account.plaidItemId) return;
    setSyncingId(account.id);
    try {
      await fetch(`${API}/plaid/sync/${account.plaidItemId}`, { method: 'POST', credentials: 'include' });
      const res = await fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' });
      const data = await res.json();
      setAccounts(Array.isArray(data) ? data : []);
    } finally { setSyncingId(null); }
  }

  /* Full re-download of one bank's history from Plaid (cursor reset). Rows already
     present are updated in place, so the only visible effect is what was missing. */
  async function handleResync(account: BankAccount, bankName: string) {
    if (!account.plaidItemId) return;
    setSyncingId(account.id);
    setResyncNotice('');
    try {
      const res = await fetch(`${API}/plaid/resync/${account.plaidItemId}`, { method: 'POST', credentials: 'include' });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setError(typeof body?.message === 'string' ? body.message : `Could not re-download ${bankName}. Try again in a moment.`);
        return;
      }
      const counts = await res.json() as { added: number; modified: number; removed: number };
      setResyncNotice(
        counts.added > 0
          ? `${bankName}: ${counts.added} missing transaction${counts.added === 1 ? '' : 's'} brought back (${counts.modified} already here).`
          : `${bankName}: Plaid has nothing this account is missing. ${counts.modified} transaction${counts.modified === 1 ? '' : 's'} checked.`,
      );
      const list = await fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' });
      const data = await list.json();
      setAccounts(Array.isArray(data) ? data : []);
    } finally { setSyncingId(null); }
  }

  /* One group per bank, shared by the phone list and the desktop grid. */
  /* One card per bank; closed accounts sit in each group's `closed` list (lib/settings/bankGroups.ts). */
  const bankGroups = useMemo(
    () => groupAccountsByBank(accounts, (a) => (TYPE_META[a.accountType] ?? TYPE_META.checking).accent),
    [accounts],
  );

  /* Summary strip. USD only, open accounts only — a non-USD account is listed but not summed. */
  const totals = useMemo(() => settingsTotals(accounts, isLiability), [accounts]);

  /* Mark as closed / Reopen / the "did you close it?" answers. The list is re-read after each. */
  const todayLocal = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const [closingAccount, setClosingAccount] = useState<{ account: BankAccount; source: 'manual' | 'bank' } | null>(null);
  const [closingBusy, setClosingBusy] = useState(false);
  const [closingError, setClosingError] = useState<string | null>(null);
  const reloadAccounts = useCallback(async () => {
    const res = await fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (Array.isArray(data)) setAccounts(data);
  }, []);
  async function patchClosure(id: string, body: { closedOn: string | null; source?: 'manual' | 'bank' }): Promise<string | null> {
    const res = await fetch(`${API}/bank-accounts/${id}/closure`, {
      method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }).catch(() => null);
    if (res?.ok) return null;
    const msg = await res?.json().then((j: { message?: string | string[] }) => (Array.isArray(j.message) ? j.message[0] : j.message)).catch(() => undefined);
    return msg || 'Could not save. Try again in a moment.';
  }
  async function confirmClose(closedOn: string) {
    if (!closingAccount) return;
    setClosingBusy(true); setClosingError(null);
    const err = await patchClosure(closingAccount.account.id, { closedOn, source: closingAccount.source });
    setClosingBusy(false);
    if (err) { setClosingError(err); return; }
    setClosingAccount(null);
    setExpandedId(null);
    await reloadAccounts();
  }
  async function reopenAccount(account: BankAccount) {
    setError('');
    const err = await patchClosure(account.id, { closedOn: null });
    if (err) { setError(err); return; }
    await reloadAccounts();
  }
  async function stillOpenAccount(account: BankAccount) {
    setError('');
    const res = await fetch(`${API}/bank-accounts/${account.id}/still-open`, { method: 'POST', credentials: 'include' }).catch(() => null);
    if (!res?.ok) { setError('Could not save. Try again in a moment.'); return; }
    await reloadAccounts();
  }
  const closedRowLine = (a: BankAccount) => (a.closedOn ? closedLabel(a.closedOn, a.closedSource ?? null) : 'Closed');
  const flagged = (a: BankAccount) => closurePrompt({ provider: a.provider, closedOn: a.closedOn ?? null, missingFromBankSince: a.missingFromBankSince ?? null }, todayLocal);

  /* The strip inside a section with several panels; short labels below sm. */
  const panelItems = section.panels.map((p) => ({
    id: p.id,
    label: p.short ? <><span className="sm:hidden">{p.short}</span><span className="hidden sm:inline">{p.label}</span></> : p.label,
  }));

  return (
    <div className="contents">
      {/* Plaid's script is only fetched once a link is about to open. */}
      {linkToken && <PlaidLauncher token={linkToken} onSuccess={onPlaidSuccess} onExit={onPlaidExit} />}

      <main className="flex-1 overflow-y-auto pt-14 md:pt-0">
        <PageHeader title="Settings" />

        {/* From md: the six sections in a left column that stays put (icon-only on
            the tablet rail, labels from lg) and the open section beside it. Below
            md: the list of sections, or the open section under a back row. */}
        <div className="p-4 sm:p-6 md:grid md:grid-cols-[3.5rem_1fr] lg:grid-cols-[15rem_1fr] md:gap-6 lg:gap-8 md:items-start">
          <div className="hidden md:block md:sticky md:top-0">
            <SettingsSubNav active={section.id} onPick={(id) => go(firstTabOf(id))} />
          </div>

          {activeTab === null && (
            <div className="md:hidden"><SettingsList onPick={(id) => go(firstTabOf(id))} /></div>
          )}

          <div className={`${activeTab === null ? 'hidden md:block' : ''} min-w-0`} data-testid="settings-section">
            <div className="flex flex-col gap-3 mb-4 sm:mb-5">
              <button type="button" onClick={() => go(null)} data-testid="settings-back"
                className="md:hidden self-start inline-flex items-center gap-1 -ml-1 px-1 py-0.5 rounded-lg text-sm font-semibold cursor-pointer"
                style={{ color: 'var(--color-primary)' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg>
                All settings
              </button>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
                <div className="flex items-center gap-2.5 min-w-0 mr-auto">
                  <span className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center" aria-hidden="true"
                    style={{ background: 'color-mix(in srgb, var(--color-primary) 14%, transparent)', color: 'var(--color-primary)' }}>
                    <SectionIcon icon={section.icon} />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold leading-tight" style={{ color: 'var(--color-text-primary)' }}>{section.label}</h2>
                    <p className="text-fine leading-tight mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{section.description}</p>
                  </div>
                </div>
                {section.panels.length > 1 && (
                  <div data-testid="settings-panels" className="max-w-full">
                    <StretchTabs items={panelItems} value={shownTab} onChange={(id) => go(id)} ariaLabel={`${section.label} panels`} size="sm" />
                  </div>
                )}
              </div>
            </div>

            {/* Keyed by the panel so each one rises in when picked. */}
            <Stagger key={shownTab}><StaggerItem>

          {/* ── BANK ACCOUNTS TAB ── */}
          {shownTab === 'banks' && (
            <div className="flex flex-col gap-5"><>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-sm max-w-2xl" style={{ color: 'var(--color-text-muted)' }}>
                  Connect a US bank for automatic updates, or add accounts manually and import CSV exports from any bank.
                </p>
                <div className="flex gap-2 shrink-0">
                  <button onClick={openPlaidLink} disabled={connecting}
                    className="btn-gold px-4 py-2 text-sm font-semibold text-white rounded-xl transition-all disabled:opacity-60 flex items-center gap-2"
>
                    <LinkIcon />
                    {connecting ? 'Connecting…' : 'Connect Bank'}
                  </button>
                  <button onClick={() => setShowManualForm(true)}
                    className="px-4 py-2 text-sm font-semibold rounded-xl transition-all hover:text-[var(--color-text-primary)]"
                    style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                    + Manual
                  </button>
                </div>
              </div>

              {/* Connect/reconnect error — shown here so it's visible regardless of which
                  flow set it (popup Link, OAuth-redirect hand-off, or reconnect) */}
              {error && !showManualForm && (
                <div className="px-4 py-3 rounded-xl flex items-start gap-3 text-sm"
                  style={{ background: 'color-mix(in srgb, var(--color-rose) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--color-rose) 25%, transparent)' }}>
                  <span className="mt-0.5">⚠️</span>
                  <p className="flex-1" style={{ color: 'var(--color-rose)' }}>{error}</p>
                  <button onClick={() => setError('')}
                    className="text-xs font-semibold shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                    ✕
                  </button>
                </div>
              )}

              {/* Plan gate (free plan, or Pro's institution limit): point at Billing, not at Plaid */}
              {upgradeNotice && (
                <div className="px-4 py-3 rounded-xl flex flex-wrap items-center gap-3 text-sm"
                  style={{ background: 'color-mix(in srgb, var(--color-primary) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--color-primary) 30%, transparent)' }}>
                  <span>✨</span>
                  <p className="flex-1 min-w-[200px]" style={{ color: 'var(--color-text-primary)' }}>{upgradeNotice}</p>
                  <button onClick={() => { setUpgradeNotice(''); go('billing'); }}
                    className="btn-gold py-2 px-4 text-xs font-semibold shrink-0 cursor-pointer" style={{ borderRadius: 12 }}>
                    See plans
                  </button>
                  <button onClick={() => setUpgradeNotice('')} aria-label="Dismiss"
                    className="text-xs font-semibold shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                    ✕
                  </button>
                </div>
              )}

              {resyncNotice && (
                <div className="px-4 py-3 rounded-xl flex items-center gap-3 text-sm" role="status"
                  style={{ background: 'color-mix(in srgb, var(--color-green) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--color-green) 25%, transparent)' }}>
                  <span aria-hidden="true">✓</span>
                  <p className="flex-1" style={{ color: 'var(--color-text-primary)' }}>{resyncNotice}</p>
                  <button onClick={() => setResyncNotice('')} aria-label="Dismiss" className="text-xs font-semibold shrink-0" style={{ color: 'var(--color-text-muted)' }}>✕</button>
                </div>
              )}

              {/* Summary strip — only once there is something to sum. */}
              {!loading && accounts.length > 0 && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  {[
                    { label: 'Assets', value: money(totals.assets), color: 'var(--color-green)', sub: 'cash, checking, savings, investments' },
                    { label: 'Owed', value: money(totals.owed), color: 'var(--color-rose)', sub: 'cards, loans, mortgages' },
                    { label: 'Net', value: money(totals.net), color: totals.net < 0 ? 'var(--color-rose)' : 'var(--color-primary)', sub: 'assets minus what you owe' },
                    {
                      label: 'Connections',
                      value: `${bankGroups.length} bank${bankGroups.length === 1 ? '' : 's'}`,
                      color: totals.broken ? 'var(--color-rose)' : undefined,
                      sub: totals.broken
                        ? `${totals.broken} account${totals.broken === 1 ? '' : 's'} need${totals.broken === 1 ? 's' : ''} reconnect`
                        : `${totals.synced} synced · ${totals.open - totals.synced} manual`,
                    },
                  ].map((t) => <StatTile key={t.label} size="sm" label={t.label} value={t.value} valueTone={t.color} sub={t.sub} />)}
                </div>
              )}

              {/* Plaid note */}
              <p className="text-xs flex items-center gap-2" style={{ color: 'var(--color-text-muted)' }}>
                <span aria-hidden="true">🔒</span>
                <span>
                  Bank connections use <span className="font-semibold" style={{ color: 'var(--color-text-secondary)' }}>Plaid</span>, a read-only, bank-grade secure link. Cofre never stores your bank credentials.
                </span>
              </p>

              {/* Add account modal */}
              {showManualForm && createPortal(
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
                  style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }}
                  onMouseDown={(e) => { if (e.target === e.currentTarget) { setShowManualForm(false); setEditingAccount(null); setError(''); } }}>

                  <form onSubmit={editingAccount ? handleUpdate : handleAdd}
                    className="w-full max-w-md flex flex-col rounded-2xl overflow-hidden"
                    style={{ background: 'var(--color-elevated)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)' }}>

                    {/* Header */}
                    <div className="flex items-center justify-between px-6 py-5"
                      style={{ borderBottom: '1px solid var(--color-border)' }}>
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
                          style={{ background: `${TYPE_META[form.accountType]?.accent ?? 'var(--color-primary)'}22`, color: TYPE_META[form.accountType]?.accent ?? 'var(--color-primary)' }}>
                          {TYPE_META[form.accountType]?.icon}
                        </div>
                        <div>
                          <p className="font-bold text-sm" style={{ color: 'var(--color-text-primary)' }}>
                            {editingAccount ? 'Edit Account' : 'New Account'}
                          </p>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>
                            {TYPE_META[form.accountType]?.label} · {form.currency}
                          </p>
                        </div>
                      </div>
                      <button type="button" onClick={() => { setShowManualForm(false); setEditingAccount(null); setError(''); }}
                        className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-[var(--color-elevated)]"
                        style={{ color: 'var(--color-text-muted)' }}>
                        <CloseIcon />
                      </button>
                    </div>

                    <div className="flex flex-col gap-4 px-6 py-5">

                      {/* Row 1: Account Type + Currency */}
                      <div className="flex gap-3">
                        <div className="flex flex-col gap-1.5 flex-1 min-w-0" ref={typeDropdownRef} style={{ position: 'relative' }}>
                          <label className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>Type</label>
                          <button type="button" onClick={() => setTypeOpen((o) => !o)}
                            className="px-3 py-2.5 text-sm outline-none w-full flex items-center justify-between gap-2 rounded-xl"
                            style={inputStyle}>
                            <span className="flex items-center gap-2">
                              <span>{TYPE_META[form.accountType]?.icon}</span>
                              <span style={{ color: 'var(--color-text-primary)' }}>{TYPE_META[form.accountType]?.label}</span>
                            </span>
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" style={{ opacity: 0.4, flexShrink: 0, transition: 'transform .15s', transform: typeOpen ? 'rotate(180deg)' : undefined }}>
                              <path d="M2 4l4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          </button>
                          {typeOpen && (
                            <div style={{
                              position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 100,
                              background: 'var(--popover-bg)',
                              border: 'var(--glass-border)',
                              borderRadius: '0.75rem', overflowY: 'auto', maxHeight: '280px',
                              boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                            }}>
                              {ACCOUNT_GROUPS.map((grp) => (
                                <div key={grp.group}>
                                  <p className="px-3 pt-2.5 pb-1 text-fine font-bold uppercase tracking-widest"
                                    style={{ color: 'var(--color-text-muted)' }}>{grp.label}</p>
                                  {grp.types.map((meta) => {
                                    const val = meta.value;
                                    return (
                                      <button key={val} type="button"
                                        onClick={() => { setForm((f) => ({ ...f, accountType: val, bankName: val === 'cash' ? 'Personal' : f.bankName, accountName: val === 'cash' && !f.accountName ? 'My Cash' : f.accountName })); setTypeOpen(false); }}
                                        className="w-full px-3 py-2.5 text-sm text-left flex items-center gap-2.5 transition-colors"
                                        style={{ color: form.accountType === val ? meta.accent : 'var(--color-text-primary)', background: form.accountType === val ? `${meta.accent}18` : 'transparent' }}
                                        onMouseEnter={(e) => (e.currentTarget.style.background = `${meta.accent}15`)}
                                        onMouseLeave={(e) => (e.currentTarget.style.background = form.accountType === val ? `${meta.accent}18` : 'transparent')}>
                                        <AccountTypeIcon type={val} size={16} /><span>{meta.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col gap-1.5 shrink-0" style={{ width: 90 }}>
                          <label className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>Currency</label>
                          <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                            className="px-3 py-2.5 text-sm outline-none appearance-none w-full rounded-xl" style={inputStyle}>
                            {['USD', 'EUR', 'GBP', 'BRL', 'CUP', 'MXN', 'CAD'].map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Bank — hidden for cash */}
                      {form.accountType !== 'cash' && (
                      <div className="flex flex-col gap-1.5">
                        <label className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                          {form.accountType === 'loan' ? 'Institution or Person' : 'Bank'}
                        </label>
                        {form.accountType === 'loan' ? (
                          <input required placeholder="e.g. John Smith" value={form.bankName}
                            onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))}
                            className="px-3 py-2.5 text-sm outline-none rounded-xl w-full" style={inputStyle} />
                        ) : (
                          <BankSelect value={form.bankName} onChange={(v: string) => {
                            const firstCard = CARD_DESIGNS[v]?.[0];
                            setForm((f) => ({ ...f, bankName: v, color: firstCard ? firstCard.color : PRESET_COLORS[0] }));
                          }} inputStyle={{ ...inputStyle, borderRadius: '0.75rem' }} />
                        )}
                      </div>
                      )}

                      {/* Account Name + Last 4 */}
                      <div className="flex gap-3">
                        <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                          <label className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                            {form.accountType === 'loan' ? 'Description' : 'Account Name'}
                          </label>
                          <input required
                            placeholder={form.accountType === 'loan' ? 'e.g. Personal Loan' : 'e.g. Main Checking'}
                            value={form.accountName}
                            onChange={(e) => setForm((f) => ({ ...f, accountName: e.target.value }))}
                            className="px-3 py-2.5 text-sm outline-none rounded-xl" style={inputStyle} />
                        </div>
                        {form.accountType !== 'cash' && (
                        <div className="flex flex-col gap-1.5 shrink-0" style={{ width: 84 }}>
                          <label className="text-fine font-semibold uppercase tracking-wider flex items-center gap-1" style={{ color: 'var(--color-text-muted)' }}>
                            Last 4
                            <span className="relative group" style={{ lineHeight: 0 }}>
                              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" style={{ cursor: 'pointer', color: 'var(--color-text-muted)', opacity: 0.6 }}>
                                <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5"/>
                                <path d="M8 7v5M8 5.5v.01" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                              </svg>
                              <span className="absolute bottom-full right-0 mb-2 w-48 text-fine leading-relaxed font-normal normal-case tracking-normal rounded-lg px-3 py-2.5 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-50"
                                style={{ background: 'var(--color-elevated)', border: 'var(--glass-border)', color: 'var(--color-text-secondary)', boxShadow: 'var(--glass-shadow)', whiteSpace: 'normal' }}>
                                Last 4 digits of your card or account number. Used to detect if a CSV file belongs to this account on import.
                                <span className="absolute top-full right-2 -mt-px" style={{ width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '5px solid var(--color-border)' }} />
                              </span>
                            </span>
                          </label>
                          <input placeholder="···· " maxLength={4} value={form.last4}
                            onChange={(e) => setForm((f) => ({ ...f, last4: e.target.value.replace(/\D/g, '').slice(0, 4) }))}
                            className="px-3 py-2.5 text-sm outline-none text-center tracking-[0.3em] rounded-xl" style={inputStyle} />
                        </div>
                        )}
                      </div>

                      {/* Balance */}
                      <div className="flex flex-col gap-1.5">
                        <label className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                          {form.accountType === 'loan' ? 'Amount Owed' : isLiability(form.accountType) ? 'Current Debt' : 'Balance'}
                        </label>
                        <div className="flex rounded-xl overflow-hidden" style={{ border: '1px solid var(--color-border)' }}>
                          <span className="flex items-center px-3 text-xs font-semibold shrink-0"
                            style={{ background: 'var(--color-surface)', color: 'var(--color-text-muted)', borderRight: '1px solid var(--color-border)' }}>
                            {form.currency}
                          </span>
                          <input type="number" step="0.01" placeholder="0.00" value={form.balance}
                            onChange={(e) => setForm((f) => ({ ...f, balance: e.target.value }))}
                            className="flex-1 px-3 py-2.5 text-sm outline-none min-w-0"
                            style={{ background: 'var(--color-elevated)', color: 'var(--color-text-primary)' }} />
                        </div>
                      </div>

                      {/* Card Design / Color picker */}
                      {(() => {
                        const bankCards = CARD_DESIGNS[form.bankName] ?? [];
                        if (bankCards.length > 0) {
                          return (
                            <div className="flex flex-col gap-2">
                              <label className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
                                Card Design
                              </label>
                              <div className="grid grid-cols-5 gap-2.5 p-3 rounded-xl" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-border)' }}>
                                {bankCards.map((design) => {
                                  const sel = form.color === design.color;
                                  return (
                                    <button key={design.id} type="button"
                                      onClick={() => setForm((f) => ({ ...f, color: design.color }))}
                                      className="flex flex-col gap-1 items-center group outline-none"
                                      title={design.name}>
                                      {/* Card thumbnail */}
                                      <div className="relative transition-transform hover:scale-105 duration-150"
                                        style={{
                                          width: 72, height: 45, borderRadius: 6,
                                          background: design.gradient,
                                          border: sel ? '2px solid var(--color-text-primary)' : '2px solid transparent',
                                          boxShadow: sel
                                            ? `0 0 0 2px ${design.color}, 0 6px 20px rgba(0,0,0,0.4)`
                                            : '0 2px 8px rgba(0,0,0,0.25)',
                                          overflow: 'hidden',
                                          flexShrink: 0,
                                        }}>
                                        {/* EMV chip */}
                                        <div className="absolute" style={{ top: 7, left: 8, width: 20, height: 14, borderRadius: 3, background: 'linear-gradient(135deg,#D4AF37 0%,#F5E06B 50%,#D4AF37 100%)' }} />
                                        {/* Brand mark */}
                                        {design.brand === 'VISA' && (
                                          <span aria-hidden="true" className="absolute font-black italic" style={{ bottom: 4, right: 5, fontSize: 8, color: 'var(--color-text-primary)', letterSpacing: 0.5 }}>VISA</span>
                                        )}
                                        {design.brand === 'MC' && (
                                          <div className="absolute flex" style={{ bottom: 4, right: 5 }}>
                                            <div className="w-3.5 h-3.5 rounded-full opacity-85" style={{ background: '#EB001B' }} />
                                            <div className="w-3.5 h-3.5 rounded-full -ml-1.5 opacity-85" style={{ background: '#F79E1B' }} />
                                          </div>
                                        )}
                                        {design.brand === 'AMEX' && (
                                          <span aria-hidden="true" className="absolute font-black" style={{ bottom: 4, right: 5, fontSize: 7, color: 'var(--color-text-primary)' }}>AMEX</span>
                                        )}
                                        {/* Shimmer */}
                                        <div className="absolute inset-0" style={{ background: 'linear-gradient(135deg,rgba(255,255,255,0.25) 0%,transparent 50%)', pointerEvents: 'none' }} />
                                      </div>
                                      {/* Card name */}
                                      <p className="text-center leading-tight text-fine" style={{ width: 72, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: sel ? 'var(--color-text-primary)' : 'var(--color-text-muted)' }}>
                                        {design.name}
                                      </p>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        }
                        return (
                          <div className="flex flex-col gap-1.5">
                            <label className="text-fine font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>Color</label>
                            <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl" style={{ ...inputStyle }}>
                              {PRESET_COLORS.map((c) => (
                                <button key={c} type="button" onClick={() => setForm((f) => ({ ...f, color: c }))}
                                  className="w-5 h-5 rounded-full transition-all hover:scale-110 shrink-0"
                                  style={{ background: c, boxShadow: form.color === c ? `0 0 0 2px rgba(0,0,0,0.6), 0 0 0 4px ${c}` : 'none' }} />
                              ))}
                            </div>
                          </div>
                        );
                      })()}

                    </div>

                    {/* Footer */}
                    <div className="flex items-center justify-between px-6 py-4"
                      style={{ borderTop: '1px solid var(--color-border)' }}>
                      {error
                        ? <p className="text-xs" style={{ color: 'var(--color-card-orange)' }}>{error}</p>
                        : <span />}
                      <div className="flex gap-2">
                        <button type="button" onClick={() => { setShowManualForm(false); setEditingAccount(null); setError(''); }}
                          className="px-4 py-2 text-sm font-medium rounded-xl transition-colors hover:bg-[var(--color-elevated)]"
                          style={{ color: 'var(--color-text-secondary)' }}>
                          Cancel
                        </button>
                        <button type="submit" disabled={submitting}
                          className="px-5 py-2 text-sm font-semibold text-white rounded-xl hover:brightness-110 disabled:opacity-60 transition-all"
                          style={{ background: TYPE_META[form.accountType]?.accent ?? 'var(--color-card-violet)' }}>
                          {submitting ? 'Saving…' : editingAccount ? 'Save Changes' : 'Add Account'}
                        </button>
                      </div>
                    </div>
                  </form>
                </div>,
                document.body
              )}

              {/* Account list */}
              {loading ? (
                <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Loading accounts…</p>
              ) : accounts.length === 0 && !showManualForm ? (
                <div className="p-10 flex flex-col items-center gap-3 text-center" style={{ ...glass, borderRadius: 'var(--radius-card)' }}>
                  <span className="text-4xl">🏦</span>
                  <p className="font-medium">No accounts yet</p>
                  <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
                    Connect a US bank for automatic updates, or add an account manually and import a CSV from any bank.
                  </p>
                </div>
              ) : (
                <>
                {/* ── Phones: one card per bank — header (logo, name, status, sync), then a slim
                    row per account that expands on tap to show its actions. ── */}
                <div className="sm:hidden flex flex-col gap-3">
                  {bankGroups.map(({ bankName, list, closed, countLabel, first, color, connected, broken, syncable, newAccounts }) => {
                    const syncingGroup = list.some((a) => a.id === syncingId);
                    const statusColor = broken ? 'var(--color-rose)' : newAccounts ? 'var(--color-amber)' : connected.length ? 'var(--color-green)' : 'var(--color-text-muted)';
                    return (
                      <div key={bankName} className="rounded-2xl overflow-hidden"
                        style={{ background: 'var(--color-elevated)', border: `1px solid ${color}28`, borderLeft: `3px solid ${color}` }}>
                        <div className="flex items-center gap-3 px-3 py-2.5" style={{ borderBottom: '1px solid var(--color-border)' }}>
                          <AccountVisual account={first} color={color} compact />
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-sm truncate" style={{ color: 'var(--color-text-primary)' }}>{bankName}</p>
                            <p className="text-fine font-semibold flex items-center gap-1.5" style={{ color: statusColor }}>
                              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'currentColor' }} />
                              {countLabel} · {broken ? 'Needs reconnect' : newAccounts ? 'New account at this bank' : connected.length ? 'Synced' : 'Manual'}
                            </p>
                          </div>
                          {broken ? (
                            <button onClick={() => openReconnect(broken)} disabled={connecting}
                              className="px-2.5 h-8 rounded-lg text-fine font-semibold disabled:opacity-40"
                              style={{ color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 35%, transparent)' }}>
                              Reconnect
                            </button>
                          ) : syncable.length > 0 && (
                            <button disabled={syncingGroup} aria-label={`Sync ${bankName} now`} title="Sync now"
                              onClick={async () => {
                                const seen = new Set<string>();
                                for (const a of syncable) { if (seen.has(a.plaidItemId!)) continue; seen.add(a.plaidItemId!); await handleSync(a); }
                              }}
                              className="w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40"
                              style={{ color: syncingGroup ? 'var(--color-text-muted)' : 'var(--color-green)', border: '1px solid var(--color-border)' }}>
                              <SyncIcon spinning={syncingGroup} />
                            </button>
                          )}
                          {!broken && syncable.length > 0 && (
                            <button disabled={syncingGroup} aria-label={`Re-download ${bankName} history`} title="Re-download full history from Plaid"
                              onClick={() => handleResync(syncable[0], bankName)}
                              className="w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40"
                              style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                              <HistoryIcon />
                            </button>
                          )}
                          {!broken && syncable.length > 0 && (
                            <button disabled={connecting} aria-label={`Add accounts from ${bankName}`} data-testid="bank-add-accounts"
                              title={newAccounts ? 'Your bank has a new account — add it to Cofre' : 'Add an account opened after this bank was connected'}
                              onClick={() => openAddAccounts(syncable[0])}
                              className="w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40 transition-colors hover:bg-[var(--color-elevated)]"
                              style={newAccounts
                                ? { color: 'var(--color-amber)', border: '1px solid color-mix(in srgb, var(--color-amber) 45%, transparent)', background: 'color-mix(in srgb, var(--color-amber) 12%, transparent)' }
                                : { color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                              <PlusIcon />
                            </button>
                          )}
                        </div>
                        {list.map((account, i) => {
                          const meta = TYPE_META[account.accountType as AccountType] ?? TYPE_META.checking;
                          const balance = Number(account.balance);
                          const owed = isLiability(account.accountType) && balance > 0;
                          const open = expandedId === account.id;
                          const isConnected = account.provider === 'plaid';
                          const isCash = account.accountType === 'cash';
                          const unsetCash = isCash && balance === 0 && (account.txCount ?? 0) === 0;
                          const chip = 'flex items-center gap-1.5 px-3 h-9 rounded-xl text-xs font-semibold disabled:opacity-40';
                          return (
                            <div key={account.id} style={i > 0 ? { borderTop: '1px solid var(--color-border)' } : undefined}>
                              <button type="button" onClick={() => setExpandedId(open ? null : account.id)} aria-expanded={open}
                                className="w-full flex items-center gap-3 px-3 py-2.5 text-left">
                                <span className="w-1 h-8 rounded-full shrink-0" style={{ background: meta.accent }} />
                                <div className="flex-1 min-w-0">
                                  <p className="font-semibold text-[13px] truncate" style={{ color: 'var(--color-text-primary)' }}>{account.accountName}</p>
                                  <p className="text-fine truncate" style={{ color: 'var(--color-text-muted)' }}>
                                    {meta.label}{account.last4 ? ` ···${account.last4}` : ''}{account.currency !== 'USD' ? ` · ${account.currency}` : ''}
                                    {isConnected && account.plaidStatus === 'error' && <span style={{ color: 'var(--color-rose)' }}> · Needs reconnect</span>}
                                    {!isConnected && !isCash && connected.length > 0 && ' · Manual'}
                                  </p>
                                  {unsetCash && (
                                    <p className="text-fine font-semibold mt-0.5" style={{ color: 'var(--color-amber)' }}>Set how much cash you have → tap, then Edit</p>
                                  )}
                                  <InvestmentsHint account={account} connecting={connecting} onEnable={() => openInvestments(account)} compact />
                                  {flagged(account) && (
                                    <p className="text-fine font-semibold mt-0.5" style={{ color: 'var(--color-amber)' }} data-testid="maybe-closed-line">Your bank stopped listing this account. Did you close it? → tap to answer</p>
                                  )}
                                </div>
                                <div className="text-right shrink-0">
                                  <p className="font-black text-sm tabular-nums" style={{ color: owed ? 'var(--color-rose)' : 'var(--color-text-primary)' }}>
                                    {owed ? '−' : ''}{account.currency === 'USD' ? '$' : `${account.currency} `}{Math.abs(balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                  </p>
                                  {owed && <p className="text-fine font-semibold" style={{ color: 'color-mix(in srgb, var(--color-rose) 60%, transparent)' }}>owed</p>}
                                </div>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
                                  className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: 'var(--color-text-muted)' }}>
                                  <path d="M6 9l6 6 6-6" />
                                </svg>
                              </button>
                              {open && (
                                <div className="flex flex-wrap gap-2 px-3 pb-3">
                                  <button onClick={() => openEdit(account)} className={chip}
                                    style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}><EditIcon /> Edit</button>
                                  <button onClick={() => setImportAccount(account)} className={chip}
                                    style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}><UploadIcon /> Import CSV</button>
                                  {flagged(account) && (
                                    <>
                                      <button onClick={() => setClosingAccount({ account, source: 'bank' })} className={chip} data-testid="confirm-closed"
                                        style={{ color: 'var(--color-amber)', border: '1px solid color-mix(in srgb, var(--color-amber) 45%, transparent)' }}>Yes, closed</button>
                                      <button onClick={() => stillOpenAccount(account)} className={chip} data-testid="still-open"
                                        style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>Still open</button>
                                    </>
                                  )}
                                  {!flagged(account) && (
                                    <button onClick={() => setClosingAccount({ account, source: 'manual' })} className={chip} data-testid="mark-closed"
                                      style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}><ClosedIcon /> Mark as closed</button>
                                  )}
                                  {isConnected && (account.plaidStatus === 'error' ? (
                                    <button onClick={() => openReconnect(account)} disabled={connecting} className={chip}
                                      style={{ color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 35%, transparent)' }}>Reconnect</button>
                                  ) : (
                                    <button onClick={() => handleSync(account)} disabled={syncingId === account.id} className={chip}
                                      style={{ color: 'var(--color-green)', border: '1px solid color-mix(in srgb, var(--color-green) 35%, transparent)' }}>
                                      <SyncIcon spinning={syncingId === account.id} /> Sync now
                                    </button>
                                  ))}
                                  <button onClick={() => openDeleteConfirm(account)} disabled={deletingId === account.id} className={`${chip} ml-auto`}
                                    style={{ color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 35%, transparent)' }}>
                                    {deletingId === account.id ? '…' : <><TrashIcon /> Remove</>}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {closed.length > 0 && (
                          <div data-testid="closed-accounts" style={{ borderTop: '1px solid var(--color-border)' }}>
                            <p className="text-fine font-bold uppercase tracking-[0.14em] px-3 pt-2.5" style={{ color: 'var(--color-text-muted)' }}>Closed</p>
                            {closed.map((account) => {
                              const meta = TYPE_META[account.accountType as AccountType] ?? TYPE_META.checking;
                              const balance = Number(account.balance);
                              return (
                                <div key={account.id} className="flex items-center gap-3 px-3 py-2.5 opacity-60" data-testid="closed-account-row">
                                  <span className="w-1 h-8 rounded-full shrink-0" style={{ background: meta.accent }} />
                                  <div className="flex-1 min-w-0">
                                    <p className="font-semibold text-[13px] truncate" style={{ color: 'var(--color-text-primary)' }}>{account.accountName}</p>
                                    <p className="text-fine truncate" style={{ color: 'var(--color-text-muted)' }}>{closedRowLine(account)}</p>
                                  </div>
                                  <p className="font-black text-sm tabular-nums shrink-0" style={{ color: 'var(--color-text-muted)' }}>
                                    {account.currency === 'USD' ? '$' : `${account.currency} `}{Math.abs(balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                                  </p>
                                  <button onClick={() => reopenAccount(account)} className="px-2.5 h-8 rounded-lg text-fine font-semibold shrink-0" data-testid="reopen-account"
                                    style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>Reopen</button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* ── Desktop: one card per bank in a grid that fills the width —
                    header (logo, name, status, net, bank-level sync / reconnect), then
                    a ledger row per account with its actions. ── */}
                <div className="hidden sm:grid gap-4 grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3 items-start">
                  {bankGroups.map(({ bankName, list, closed, countLabel, first, color, connected, broken, syncable, newAccounts }) => {
                    const syncingGroup = list.some((a) => a.id === syncingId);
                    const allUsd = list.every((a) => a.currency === 'USD');
                    const groupNet = list.reduce((sum, a) => sum + (isLiability(a.accountType) ? -Number(a.balance) : Number(a.balance)), 0);
                    const status = broken
                      ? { label: 'Needs reconnect', color: 'var(--color-rose)' }
                      : newAccounts ? { label: 'New account at this bank', color: 'var(--color-amber)' }
                      : connected.length ? { label: 'Synced', color: 'var(--color-green)' } : { label: 'Manual', color: 'var(--color-text-muted)' };
                    return (
                      <section key={bankName} aria-label={bankName} className="flex flex-col overflow-hidden"
                        style={{ ...glass, borderRadius: 'var(--radius-card)' }}>
                        <div className="flex items-center gap-3 px-4 py-3"
                          style={{ borderBottom: '1px solid var(--color-border)', background: `linear-gradient(90deg, ${color}24, transparent 65%)` }}>
                          <AccountVisual account={first} color={color} compact />
                          <div className="flex-1 min-w-0">
                            <p className="font-bold text-sm truncate" style={{ color: 'var(--color-text-primary)' }}>{bankName}</p>
                            <p className="text-fine font-semibold flex items-center gap-1.5" style={{ color: status.color }}>
                              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'currentColor' }} />
                              {countLabel} · {status.label}
                            </p>
                          </div>
                          {allUsd && list.length > 1 && (
                            <div className="text-right shrink-0 pr-1">
                              <p className="text-fine font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--color-text-muted)' }}>Net</p>
                              <p className="font-black text-sm tabular-nums" style={{ color: groupNet < 0 ? 'var(--color-rose)' : 'var(--color-text-primary)' }}>{money(groupNet)}</p>
                            </div>
                          )}
                          {broken ? (
                            <button onClick={() => openReconnect(broken)} disabled={connecting}
                              className="px-3 h-8 rounded-lg text-fine font-semibold disabled:opacity-40 transition-colors hover:brightness-110"
                              style={{ color: 'var(--color-rose)', border: '1px solid color-mix(in srgb, var(--color-rose) 35%, transparent)', background: 'color-mix(in srgb, var(--color-rose) 10%, transparent)' }}>
                              Reconnect
                            </button>
                          ) : syncable.length > 0 && (
                            <button disabled={syncingGroup} aria-label={`Sync ${bankName} now`} title="Sync now"
                              onClick={async () => {
                                const seen = new Set<string>();
                                for (const a of syncable) { if (seen.has(a.plaidItemId!)) continue; seen.add(a.plaidItemId!); await handleSync(a); }
                              }}
                              className="w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40 transition-colors hover:bg-[color-mix(in_srgb,var(--color-green)_12%,transparent)]"
                              style={{ color: syncingGroup ? 'var(--color-text-muted)' : 'var(--color-green)', border: '1px solid var(--color-border)' }}>
                              <SyncIcon spinning={syncingGroup} />
                            </button>
                          )}
                          {!broken && syncable.length > 0 && (
                            <button disabled={syncingGroup} aria-label={`Re-download ${bankName} history`} title="Re-download full history from Plaid"
                              onClick={() => handleResync(syncable[0], bankName)}
                              className="w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40 transition-colors hover:bg-[var(--color-elevated)]"
                              style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                              <HistoryIcon />
                            </button>
                          )}
                          {!broken && syncable.length > 0 && (
                            <button disabled={connecting} aria-label={`Add accounts from ${bankName}`} data-testid="bank-add-accounts"
                              title={newAccounts ? 'Your bank has a new account — add it to Cofre' : 'Add an account opened after this bank was connected'}
                              onClick={() => openAddAccounts(syncable[0])}
                              className="w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40 transition-colors hover:bg-[var(--color-elevated)]"
                              style={newAccounts
                                ? { color: 'var(--color-amber)', border: '1px solid color-mix(in srgb, var(--color-amber) 45%, transparent)', background: 'color-mix(in srgb, var(--color-amber) 12%, transparent)' }
                                : { color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>
                              <PlusIcon />
                            </button>
                          )}
                        </div>

                        <ul className="flex flex-col">
                          {list.map((account, i) => {
                            const meta = TYPE_META[account.accountType as AccountType] ?? TYPE_META.checking;
                            const balance = Number(account.balance);
                            const owed = isLiability(account.accountType) && balance > 0;
                            const isConnected = account.provider === 'plaid';
                            const isCash = account.accountType === 'cash';
                            const unsetCash = isCash && balance === 0 && (account.txCount ?? 0) === 0;
                            const iconBtn = 'w-7 h-7 rounded-lg flex items-center justify-center transition-colors disabled:opacity-40';
                            return (
                              <li key={account.id} className="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-[color-mix(in_srgb,var(--color-text-primary)_3%,transparent)]"
                                style={i > 0 ? { borderTop: '1px solid var(--color-border)' } : undefined}>
                                <span className="w-1 h-9 rounded-full shrink-0" style={{ background: meta.accent }} />
                                <div className="flex-1 min-w-0">
                                  <p className="font-semibold text-[13px] truncate" style={{ color: 'var(--color-text-primary)' }}>{account.accountName}</p>
                                  <p className="text-fine truncate flex items-center gap-1.5" style={{ color: 'var(--color-text-muted)' }}>
                                    <span className="font-bold" style={{ color: meta.accent }}>{meta.label}</span>
                                    {account.last4 && <span className="tabular-nums">···{account.last4}</span>}
                                    {account.currency !== 'USD' && <span>· {account.currency}</span>}
                                    {isConnected && account.plaidStatus === 'error' && <span style={{ color: 'var(--color-rose)' }}>· Needs reconnect</span>}
                                    {!isConnected && !isCash && connected.length > 0 && <span>· Manual</span>}
                                  </p>
                                  {unsetCash && (
                                    <button type="button" onClick={() => openEdit(account)}
                                      className="mt-1 text-fine font-semibold px-2 py-0.5 rounded-full cursor-pointer"
                                      style={{ background: 'color-mix(in srgb, var(--color-amber) 14%, transparent)', color: 'var(--color-amber)', border: '1px solid color-mix(in srgb, var(--color-amber) 35%, transparent)' }}>
                                      Set how much cash you have →
                                    </button>
                                  )}
                                  <InvestmentsHint account={account} connecting={connecting} onEnable={() => openInvestments(account)} />
                                  {flagged(account) && (
                                    <p className="text-fine mt-1 flex flex-wrap items-center gap-x-2" data-testid="maybe-closed-line" style={{ color: 'var(--color-text-secondary)' }}>
                                      <span style={{ color: 'var(--color-amber)' }}>Your bank stopped listing this account on {account.missingFromBankSince}. Did you close it?</span>
                                      <button type="button" onClick={() => setClosingAccount({ account, source: 'bank' })} className="font-semibold underline" data-testid="confirm-closed" style={{ color: 'var(--color-primary)' }}>Yes, closed</button>
                                      <button type="button" onClick={() => stillOpenAccount(account)} className="font-semibold underline" data-testid="still-open">Still open</button>
                                    </p>
                                  )}
                                </div>
                                <div className="text-right shrink-0">
                                  <p className="font-black text-[15px] tabular-nums" style={{ color: owed ? 'var(--color-rose)' : 'var(--color-text-primary)' }}>
                                    {owed ? '−' : ''}{money(Math.abs(balance), account.currency)}
                                  </p>
                                  {owed && <p className="text-fine font-semibold leading-none" style={{ color: 'color-mix(in srgb, var(--color-rose) 60%, transparent)' }}>owed</p>}
                                </div>
                                <div className="flex items-center gap-0.5 shrink-0 opacity-55 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <button onClick={() => openEdit(account)} className={`${iconBtn} hover:bg-[var(--color-elevated)]`}
                                    title="Edit account" aria-label={`Edit ${account.accountName}`} style={{ color: 'var(--color-text-secondary)' }}>
                                    <EditIcon />
                                  </button>
                                  <button onClick={() => setImportAccount(account)} className={`${iconBtn} hover:bg-[var(--color-elevated)]`}
                                    title="Import CSV" aria-label={`Import CSV into ${account.accountName}`} style={{ color: 'var(--color-text-secondary)' }}>
                                    <UploadIcon />
                                  </button>
                                  <button onClick={() => setClosingAccount({ account, source: 'manual' })} className={`${iconBtn} hover:bg-[var(--color-elevated)]`} data-testid="mark-closed"
                                    title="Mark as closed" aria-label={`Mark ${account.accountName} as closed`} style={{ color: 'var(--color-text-secondary)' }}>
                                    <ClosedIcon />
                                  </button>
                                  {isConnected && (account.plaidStatus === 'error' ? (
                                    <button onClick={() => openReconnect(account)} disabled={connecting}
                                      className="px-2 h-7 rounded-lg text-fine font-semibold disabled:opacity-40" style={{ color: 'var(--color-rose)' }} title="Reconnect bank">
                                      Reconnect
                                    </button>
                                  ) : (
                                    <button onClick={() => handleSync(account)} disabled={syncingId === account.id} className={`${iconBtn} hover:bg-[var(--color-elevated)]`}
                                      title="Sync now" aria-label={`Sync ${account.accountName} now`}
                                      style={{ color: syncingId === account.id ? 'var(--color-text-muted)' : 'var(--color-green)' }}>
                                      <SyncIcon spinning={syncingId === account.id} />
                                    </button>
                                  ))}
                                  <button onClick={() => openDeleteConfirm(account)} disabled={deletingId === account.id} className={`${iconBtn} hover:bg-red-500/20`}
                                    title="Remove account" aria-label={`Remove ${account.accountName}`}>
                                    {deletingId === account.id ? <span className="text-xs">…</span> : <TrashIcon />}
                                  </button>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                        {closed.length > 0 && (
                          <div data-testid="closed-accounts" style={{ borderTop: '1px solid var(--color-border)' }}>
                            <p className="text-fine font-bold uppercase tracking-[0.14em] px-4 pt-2.5" style={{ color: 'var(--color-text-muted)' }}>Closed</p>
                            <ul className="flex flex-col">
                              {closed.map((account) => {
                                const meta = TYPE_META[account.accountType as AccountType] ?? TYPE_META.checking;
                                return (
                                  <li key={account.id} className="flex items-center gap-3 px-4 py-2.5 opacity-60 hover:opacity-100 transition-opacity" data-testid="closed-account-row">
                                    <span className="w-1 h-9 rounded-full shrink-0" style={{ background: meta.accent }} />
                                    <div className="flex-1 min-w-0">
                                      <p className="font-semibold text-[13px] truncate" style={{ color: 'var(--color-text-primary)' }}>{account.accountName}</p>
                                      <p className="text-fine truncate" style={{ color: 'var(--color-text-muted)' }}>
                                        {meta.label}{account.last4 ? ` ···${account.last4}` : ''} · {closedRowLine(account)}
                                      </p>
                                    </div>
                                    <p className="font-black text-[15px] tabular-nums shrink-0" style={{ color: 'var(--color-text-muted)' }}>{money(Math.abs(Number(account.balance)), account.currency)}</p>
                                    <button onClick={() => reopenAccount(account)} className="px-2.5 h-7 rounded-lg text-fine font-semibold shrink-0 hover:bg-[var(--color-elevated)]" data-testid="reopen-account"
                                      style={{ color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)' }}>Reopen</button>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
                </>
              )}
            </></div>
          )}

          {/* ── ACCOUNT TAB ── */}
          {shownTab === 'account' && <AccountSettings />}

          {/* ── CATEGORIES TAB ── */}
          {shownTab === 'categories' && <CategoryManager />}
          {shownTab === 'recurring' && <RecurringManager />}
          {shownTab === 'rules' && <RulesManager />}

          {/* ── PROJECT CATEGORIES TAB ── */}
          {shownTab === 'projects' && <ProjectCategoryManager />}

          {/* ── INTEGRATIONS TAB ── */}
          {shownTab === 'integrations' && (
            <IntegrationsTab
              status={gmailStatus}
              loading={gmailLoading}
              onDisconnect={handleGmailDisconnect}
              onManageData={() => go('data')}
            />
          )}

          {/* ── DATA & PRIVACY PANEL ── */}
          {shownTab === 'data' && <DataPanel onReset={() => setShowResetModal(true)} />}

          {/* ── BILLING TAB ── */}
          {shownTab === 'billing' && <BillingTab />}

          {/* ── HELP / APPEARANCE PANELS ── */}
          {shownTab === 'help' && (
            <div className="max-w-2xl"><MyTicketsList /></div>
          )}
          {shownTab === 'appearance' && <AppearanceTab />}

            </StaggerItem></Stagger>
          </div>
        </div>
      </main>

      <CloseAccountSheet open={closingAccount !== null} accountName={closingAccount?.account.accountName ?? ''}
        balance={closingAccount && isLiability(closingAccount.account.accountType) ? Number(closingAccount.account.balance) : 0}
        defaultDate={closingAccount?.source === 'bank' && closingAccount.account.missingFromBankSince ? closingAccount.account.missingFromBankSince : todayLocal}
        today={todayLocal} busy={closingBusy} error={closingError}
        onCancel={() => { setClosingAccount(null); setClosingError(null); }} onConfirm={confirmClose} />

      {importAccount && (
        <CsvImportModal
          account={importAccount}
          onClose={() => setImportAccount(null)}
          onImported={() => setImportAccount(null)}
          onUndone={() => {
            // Undoing an import changes a card's owed balance — re-read the accounts.
            fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' }).then((r) => r.json()).then(setAccounts).catch(() => {});
          }}
        />
      )}

      {confirmDelete && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }}
          onMouseDown={(e) => { if (e.target === e.currentTarget && deletingId !== confirmDelete.id) setConfirmDelete(null); }}>
          <div className="w-full max-w-md flex flex-col rounded-2xl overflow-hidden"
            style={{ background: 'var(--color-elevated)', border: 'var(--glass-border)', boxShadow: 'var(--glass-shadow)' }}>
            <div className="px-6 py-5" style={{ borderBottom: '1px solid var(--color-border)' }}>
              <p className="font-bold text-sm" style={{ color: 'var(--color-text-primary)' }}>Delete account</p>
              <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
                Remove <strong style={{ color: 'var(--color-text-secondary)' }}>{confirmDelete.bankName} — {confirmDelete.accountName}</strong>? This can’t be undone.
              </p>
            </div>

            <div className="px-6 py-5 flex flex-col gap-3">
              <label className="flex items-start gap-3 p-3 rounded-xl cursor-pointer transition-colors"
                style={{
                  background: deleteTxToo ? 'color-mix(in srgb, var(--color-card-orange) 10%, transparent)' : 'var(--color-surface)',
                  border: `1px solid ${deleteTxToo ? 'color-mix(in srgb, var(--color-card-orange) 35%, transparent)' : 'var(--color-border)'}`,
                }}>
                <input type="checkbox" checked={deleteTxToo} onChange={(e) => setDeleteTxToo(e.target.checked)}
                  className="mt-0.5 accent-[var(--color-card-orange)]" style={{ width: 16, height: 16 }} />
                <span className="text-xs leading-relaxed" style={{ color: 'var(--color-text-secondary)' }}>
                  Also delete{' '}
                  <strong style={{ color: 'var(--color-text-primary)' }}>
                    {deleteTxCount === null ? 'the' : deleteTxCount} transaction{deleteTxCount === 1 ? '' : 's'}
                  </strong>{' '}in this account.
                  <span className="block mt-1" style={{ color: 'var(--color-text-muted)' }}>
                    If left unchecked, transactions are kept and shown under “Unknown Bank”.
                  </span>
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 px-6 py-4" style={{ borderTop: '1px solid var(--color-border)' }}>
              <button type="button" onClick={() => setConfirmDelete(null)} disabled={deletingId === confirmDelete.id}
                className="px-4 py-2 text-sm font-medium rounded-xl transition-colors hover:bg-[var(--color-surface)] disabled:opacity-50"
                style={{ color: 'var(--color-text-secondary)' }}>
                Cancel
              </button>
              <button type="button" onClick={confirmDeleteAccount} disabled={deletingId === confirmDelete.id}
                className="px-5 py-2 text-sm font-semibold text-white rounded-xl hover:brightness-110 disabled:opacity-50 transition-all"
                style={{ background: 'var(--color-card-orange)' }}>
                {deletingId === confirmDelete.id
                  ? 'Deleting…'
                  : deleteTxToo ? 'Delete account & transactions' : 'Delete account'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Wait for the accounts list: a preview restored from sessionStorage (OAuth banks)
          arrives on mount, before the manual accounts it offers to merge into exist. */}
      {mergeReview && !loading && (
        <PlaidMergeReviewModal
          plaidItemId={mergeReview.plaidItemId}
          institutionName={mergeReview.institutionName}
          plaidAccounts={mergeReview.accounts}
          manualAccounts={accounts.filter((a) => a.provider === 'manual')}
          lastEntryDates={mergeReview.lastEntryDates}
          onClose={() => setMergeReview(null)}
          onDone={(newAccounts: BankAccount[]) => {
            setMergeReview(null);
            const ids = new Set(newAccounts.map((a) => a.id));
            setAccounts((prev) => [...prev.filter((a) => !ids.has(a.id)), ...newAccounts]);
          }}
        />
      )}

      {showResetModal && (
        <DataResetModal
          accounts={accounts}
          onClose={() => setShowResetModal(false)}
          onDone={() => {
            setShowResetModal(false);
            /* Reload accounts in case they were deleted */
            fetch(`${API}/bank-accounts?includeClosed=1`, { credentials: 'include' })
              .then((r) => r.json()).then(setAccounts);
          }}
        />
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsPageInner />
    </Suspense>
  );
}

/** The bank logo (or cash / type icon) tile; `compact` is the smaller phone-header size without the last-4. */
function AccountVisual({ account, color, compact = false }: { account: BankAccount; color: string; compact?: boolean }) {
  const bankMeta = BANKS.find((b) => b.name === account.bankName);
  const isCash = account.accountType === 'cash';
  return (
    <div className={`shrink-0 ${compact ? 'w-10 h-9' : 'w-14 h-10'} rounded-xl flex flex-col items-center justify-center relative overflow-hidden`}
      style={{ background: `linear-gradient(135deg, ${color}55 0%, ${color}22 100%)`, border: `1px solid ${color}44` }}>
      {isCash ? (
        <span className={compact ? 'text-base' : 'text-xl'}>💵</span>
      ) : bankMeta ? (
        <BankLogo bank={bankMeta} size={compact ? 22 : 28} radius={5} />
      ) : (
        <AccountTypeIcon type={account.accountType} size={compact ? 18 : 22} />
      )}
      {!compact && account.last4 && (
        <span className="text-badge font-bold tracking-widest leading-none mt-0.5" style={{ color: 'var(--color-text-secondary)' }}>
          ···{account.last4}
        </span>
      )}
    </div>
  );
}

/* Mark as closed: a card with a slash — the account stays, it just stops counting. */
function ClosedIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /><path d="M4 4l16 16" />
    </svg>
  );
}

function EditIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>;
}
function UploadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
      <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
    </svg>
  );
}

function LinkIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
    </svg>
  );
}

function SyncIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
      style={{ animation: spinning ? 'spin 1s linear infinite' : 'none' }}>
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/>
      <path d="M21 3v5h-5"/>
    </svg>
  );
}

/** What an investment account's activity feed is doing, with the one-tap consent
 *  when the bank was linked before Cofre asked for Investments. Nothing is shown
 *  while the account is syncing fine or has never been tried. */
function InvestmentsHint({ account, connecting, onEnable, compact = false }: { account: BankAccount; connecting: boolean; onEnable: () => void; compact?: boolean }) {
  if (account.accountType !== 'investment' || account.provider !== 'plaid') return null;
  const status = account.investmentsStatus ?? null;
  const size = compact ? 'text-fine' : 'text-fine';
  if (status === 'not_consented') {
    return (
      <button type="button" onClick={(e) => { e.stopPropagation(); onEnable(); }} disabled={connecting}
        className={`mt-1 ${size} font-semibold px-2 py-0.5 rounded-full cursor-pointer disabled:opacity-50`}
        style={{ background: 'color-mix(in srgb, var(--color-amber) 14%, transparent)', color: 'var(--color-amber)', border: '1px solid color-mix(in srgb, var(--color-amber) 35%, transparent)' }}>
        Enable investment activity →
      </button>
    );
  }
  if (status === 'pending') return <p className={`${size} mt-0.5`} style={{ color: 'var(--color-text-muted)' }}>Plaid is preparing trades and dividends; they arrive with the next sync.</p>;
  if (status === 'unsupported') return <p className={`${size} mt-0.5`} style={{ color: 'var(--color-text-muted)' }}>This bank does not share investment activity; the balance still syncs.</p>;
  return null;
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function HistoryIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 8v4l3 2" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={{ color: 'var(--color-text-muted)' }}>
      <polyline points="3 6 5 6 21 6"/>
      <path d="M19 6l-1 14H6L5 6"/>
      <path d="M10 11v6M14 11v6"/>
      <path d="M9 6V4h6v2"/>
    </svg>
  );
}

function CloseIcon() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>;
}

/** "$1,234.56" / "EUR 1,234.56"; a negative amount gets a true minus sign. */
function money(amount: number, currency = 'USD'): string {
  const abs = Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${amount < 0 ? '−' : ''}${currency === 'USD' ? '$' : `${currency} `}${abs}`;
}

function hexToRgb(hex: string) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}
