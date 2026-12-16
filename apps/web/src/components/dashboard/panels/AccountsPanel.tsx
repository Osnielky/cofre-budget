'use client';

/* Every account the user has, in one card: a net-worth split bar, then three compact
   sections (Cash & spending · Investments & assets · Credit & loans) with a subtotal
   each. A row is the bank logo, the name with what the account is (type ··last 4 · bank),
   the balance (owed in rose) and this month's movement on that account. Nothing is cut
   off behind a "+N more" link — a short row per account keeps seven of them in the
   same height five used to take. Pure helpers + tests: lib/dashboard/accountsPanel.ts. */

import Link from 'next/link';
import { useMemo } from 'react';
import { BANKS } from '@/components/BankSelect';
import SharedBankLogo from '@/components/BankLogo';
import { isLiability } from '@/lib/accountTypes';
import {
  accountMeta, balanceText, compactMoney, flowText, groupAccounts, monthFlowByAccount,
  type AccountFlow, type BalanceTone, type FlowTone,
} from '@/lib/dashboard/accountsPanel';
import Panel, { PanelEmpty } from '../Panel';
import { fmt } from '../chartTheme';
import type { BankAccount, Transaction } from '@/lib/dashboard/types';

function BankLogo({ bankName, size = 22 }: { bankName: string; size?: number }) {
  const bank = BANKS.find(b => b.name === bankName);
  if (!bank) return <span style={{ fontSize: size * 0.6 }} aria-hidden="true">🏦</span>;
  return <SharedBankLogo bank={bank} size={size} radius={5} />;
}

const BALANCE_COLOR: Record<BalanceTone, string> = {
  asset: 'var(--color-text-primary)',
  debt: 'var(--color-rose)',
  zero: 'var(--color-text-muted)',
};
const FLOW_COLOR: Record<FlowTone, string> = {
  up: 'var(--color-green)',
  down: 'var(--color-rose)',
  flat: 'var(--color-text-muted)',
};

function AccountRow({ account, flow }: { account: BankAccount; flow: AccountFlow | undefined }) {
  const balance = balanceText(account);
  const movement = flowText(flow);
  return (
    <li className="flex items-center gap-2.5 py-1.5" data-testid="account-row">
      <div className="w-6 h-6 rounded-md overflow-hidden flex items-center justify-center shrink-0"
        style={{ background: 'white', border: `1px solid ${account.color || '#9B6DFF'}30` }}>
        <BankLogo bankName={account.bankName} size={18} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold truncate leading-tight">{account.accountName}</p>
        <p className="text-fine truncate leading-tight" style={{ color: 'var(--color-text-muted)' }}>{accountMeta(account)}</p>
      </div>
      <div className="text-right shrink-0">
        <p className="text-xs font-bold tabular-nums leading-tight" style={{ color: BALANCE_COLOR[balance.tone] }}>{balance.text}</p>
        <p className="text-fine tabular-nums leading-tight" style={{ color: FLOW_COLOR[movement.tone] }}>
          <span className="sm:hidden">{movement.short}</span>
          <span className="hidden sm:inline">{movement.text}</span>
        </p>
      </div>
    </li>
  );
}

export default function AccountsPanel({ accounts, transactions = [], netWorth, loading }: {
  accounts: BankAccount[];
  /** The focused month's rows — each account's "this month" movement comes from these. */
  transactions?: Transaction[];
  netWorth: number;
  loading: boolean;
}) {
  const totalDebt = accounts.filter(a => isLiability(a.accountType)).reduce((s, a) => s + Math.abs(Number(a.balance || 0)), 0);
  /* netWorth already includes open-debt receivables (assets − debt), so back out
     assets from it instead of summing accounts alone — keeps the split bar in
     sync with the receivables-inclusive net worth shown in the header. */
  const totalAssets = netWorth + totalDebt;
  const groups = useMemo(() => groupAccounts(accounts), [accounts]);
  const flows = useMemo(() => monthFlowByAccount(transactions), [transactions]);

  return (
    <Panel title="Accounts" loading={loading} skeleton="list"
      subtitle={accounts.length > 0 ? `${accounts.length} account${accounts.length === 1 ? '' : 's'}` : undefined}
      legend={
        <div className="text-right">
          <p className="text-xs font-black tabular-nums" style={{ color: 'var(--color-primary)' }}>${fmt(netWorth)}</p>
          <p className="text-fine" style={{ color: 'var(--color-text-muted)' }}>net worth</p>
        </div>
      }>
      {accounts.length === 0 ? (
        <PanelEmpty message="Connect or add a bank account to see balances here." />
      ) : (
        <>
          {/* Assets vs Debt bar */}
          {(totalAssets > 0 || totalDebt > 0) && (
            <div>
              <div className="flex h-1.5 rounded-full overflow-hidden gap-px">
                <div style={{ width: `${totalAssets / (totalAssets + totalDebt) * 100}%`, background: 'var(--color-green)' }} />
                <div style={{ width: `${totalDebt / (totalAssets + totalDebt) * 100}%`, background: 'var(--color-rose)' }} />
              </div>
              <div className="flex justify-between text-fine mt-1" data-testid="accounts-split">
                <span style={{ color: 'var(--color-green)' }}>Assets {compactMoney(totalAssets)}</span>
                <span style={{ color: 'var(--color-rose)' }}>Debt {compactMoney(totalDebt)}</span>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            {groups.map((g) => (
              <section key={g.id} aria-label={g.label} data-testid={`accounts-group-${g.id}`}>
                <div className="flex items-baseline justify-between text-fine font-semibold pb-0.5"
                  style={{ color: 'var(--color-text-secondary)', borderBottom: '1px solid var(--color-border)' }}>
                  <span>{g.label} <span className="font-normal" style={{ color: 'var(--color-text-muted)' }}>· {g.accounts.length}</span></span>
                  <span className="tabular-nums" style={{ color: g.id === 'credit' ? 'var(--color-rose)' : 'var(--color-text-secondary)' }}>
                    {g.id === 'credit' ? '−' : ''}{compactMoney(g.total)}
                  </span>
                </div>
                <ul className="divide-y" style={{ borderColor: 'color-mix(in srgb, var(--color-border) 50%, transparent)' }}>
                  {g.accounts.map((a) => <AccountRow key={a.id} account={a} flow={flows.get(a.id)} />)}
                </ul>
              </section>
            ))}
          </div>

          <Link href="/settings?tab=banks" className="text-fine text-center hover:opacity-80" style={{ color: 'var(--color-text-muted)' }}>
            Manage accounts →
          </Link>
        </>
      )}
    </Panel>
  );
}
