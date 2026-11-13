'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Avatar from './Avatar';
import { useUser } from './UserProvider';
import { useLogout } from '@/hooks/useLogout';
import { LifeBuoyIcon, SignOutIcon } from './NavIcons';

/* Loaded on first click only: the modal pulls in html-to-image, which no other page needs. */
const ReportProblemModal = dynamic(() => import('./support/ReportProblemModal'), { ssr: false });

/* The sidebar's user block, from md up, and the menu it opens. The block shows
   the avatar (and, from lg, the name, plan and email); pressing it opens a menu
   with what belongs to the person rather than to a page: the upgrade link,
   Report a problem and Sign out. The sidebar nav above it lists pages only.

   On the rail (md–lg) the menu opens to the right of the avatar; from lg it
   opens above the block. Menu semantics: the trigger is aria-haspopup="menu",
   the list is role="menu" with menuitems, focus lands on the first item, arrow
   keys move, Escape and an outside click close and return focus. */
export default function UserMenu() {
  const pathname = usePathname();
  const { user } = useUser();
  const { logout, loggingOut } = useLogout();
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const displayName = user?.name || user?.email?.split('@')[0] || '…';
  const planLabel = user?.plan === 'elite' ? 'Elite' : user?.plan === 'pro' ? 'Pro' : 'Basic';
  const upgrade = !user || user.isDemo ? null
    : user.plan === 'free' ? { href: '/settings?tab=billing', label: 'Upgrade to Pro' }
    : user.plan === 'pro' ? { href: '/settings?tab=billing', label: 'Upgrade to Elite' }
    : null;

  /* Close on navigation, on an outside press and on Escape; focus the first item on open. */
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
    first?.focus();
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown); };
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
    else if (e.key === 'Tab') { close(false); }
  };

  const itemCls = 'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-left no-underline cursor-pointer outline-none transition-colors hover:bg-[var(--color-elevated)] focus-visible:bg-[var(--color-elevated)]';

  return (
    <div ref={rootRef} className="relative mx-2 lg:mx-3 mb-3 shrink-0">
      <button ref={triggerRef} type="button" onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        aria-label={`${displayName} · account menu`} title={user?.email ?? undefined} data-testid="user-menu-trigger"
        className="w-full p-2 lg:p-3 rounded-2xl flex flex-col lg:flex-row items-center gap-2 lg:gap-2.5 text-left cursor-pointer transition-colors hover:brightness-110"
        style={{ background: 'var(--color-elevated)', border: 'var(--glass-border)' }}>
        <Avatar name={user?.name} email={user?.email} src={user?.avatarUrl} size={32} rounded={12} />
        <div className="flex-1 min-w-0 hidden lg:block">
          <div className="flex items-center gap-1.5">
            <p className="text-xs font-semibold truncate leading-tight" style={{ color: 'var(--color-text-primary)' }}>{displayName}</p>
            {user && <PlanPill plan={user.plan ?? 'free'} label={planLabel} />}
          </div>
          <p className="text-fine truncate leading-tight" style={{ color: 'var(--color-text-muted)' }}>
            {user?.isDemo ? 'Demo sandbox' : user?.email}
          </p>
        </div>
        <svg className="hidden lg:block shrink-0" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          style={{ color: 'var(--color-text-muted)', transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }}>
          <path d="M6 15l6-6 6 6" />
        </svg>
      </button>

      {open && (
        <div ref={menuRef} id={menuId} role="menu" aria-label="Account" onKeyDown={onMenuKey} data-testid="user-menu"
          className="absolute z-50 bottom-0 left-full ml-2 w-60 lg:w-auto lg:ml-0 lg:left-0 lg:right-0 lg:bottom-full lg:mb-2 p-1.5 rounded-2xl"
          style={{ background: 'var(--popover-bg)', border: '1px solid var(--color-border)', boxShadow: 'var(--glass-shadow)' }}>
          {/* The rail hides the block's text, so the menu names the person there. */}
          <div className="lg:hidden px-3 pt-2 pb-2.5 mb-1" style={{ borderBottom: '1px solid var(--color-border)' }}>
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-semibold truncate" style={{ color: 'var(--color-text-primary)' }}>{displayName}</p>
              {user && <PlanPill plan={user.plan ?? 'free'} label={planLabel} />}
            </div>
            <p className="text-fine truncate" style={{ color: 'var(--color-text-muted)' }}>{user?.isDemo ? 'Demo sandbox' : user?.email}</p>
          </div>
          {upgrade && (
            <MenuLink href={upgrade.href} className={itemCls} style={{ color: 'var(--color-primary)' }} icon={<SparkIcon />}>
              {upgrade.label}
            </MenuLink>
          )}
          {user?.isDemo && (
            <MenuLink href="/signup" className={itemCls} style={{ color: 'var(--color-primary)' }} icon={<SparkIcon />}>
              Create your own account
            </MenuLink>
          )}
          <button type="button" role="menuitem" onClick={() => { close(false); setReporting(true); }} className={itemCls} style={{ color: 'var(--color-text-primary)' }}>
            <span style={{ color: 'var(--color-text-muted)' }}><LifeBuoyIcon size={17} /></span>
            Report a problem
          </button>
          <button type="button" role="menuitem" onClick={logout} disabled={loggingOut} className={`${itemCls} disabled:opacity-40`} style={{ color: 'var(--color-rose)' }}>
            <span><SignOutIcon size={15} /></span>
            {loggingOut ? 'Signing out…' : user?.isDemo ? 'Leave demo' : 'Sign out'}
          </button>
        </div>
      )}

      {reporting && <ReportProblemModal onClose={() => setReporting(false)} />}
    </div>
  );
}

function PlanPill({ plan, label }: { plan: string; label: string }) {
  return (
    <span className="text-fine font-bold px-1.5 py-0.5 rounded-md shrink-0"
      style={plan !== 'free'
        ? { background: 'color-mix(in srgb, var(--color-primary) 16%, transparent)', color: 'var(--color-primary)' }
        : { background: 'color-mix(in srgb, var(--color-text-muted) 16%, transparent)', color: 'var(--color-text-muted)' }}>
      {label}
    </span>
  );
}

function MenuLink({ href, className, style, icon, children }: { href: string; className: string; style?: React.CSSProperties; icon: ReactNode; children: ReactNode }) {
  return (
    <Link href={href} role="menuitem" className={className} style={style}>
      <span>{icon}</span>{children}
    </Link>
  );
}

function SparkIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /><path d="M19 17l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />
    </svg>
  );
}
