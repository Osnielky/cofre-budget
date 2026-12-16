'use client';

/* The ⋯ menu on the selected card: a fixed portal placed by `placeMenu` (under the trigger,
   right-aligned, flipped above when it would run off the bottom), closed by Escape or an
   outside press. Items are plain actions — Mark as closed / Reopen today. */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { placeMenu, type MenuAnchor, type MenuPlacement } from '@/lib/ui/menuPlacement';

export type CardMenuItem = { label: string; onClick: () => void; tone?: 'rose' };

const MENU_WIDTH = 200;

export default function CardMenu({ items, label = 'More actions' }: { items: CardMenuItem[]; label?: string }) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [pos, setPos] = useState<MenuPlacement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const open = anchor !== null;

  const openAt = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const a = { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    setAnchor(a);
    setPos(placeMenu(a, { width: MENU_WIDTH, height: 0 }, { width: window.innerWidth, height: window.innerHeight }));
  };

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!anchor || !el) return;
    setPos(placeMenu(anchor, { width: MENU_WIDTH, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
  }, [anchor]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAnchor(null); triggerRef.current?.focus(); } };
    const onPress = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      setAnchor(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPress);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onPress); };
  }, [open]);

  if (items.length === 0) return null;
  return (
    <>
      <button ref={triggerRef} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} data-testid="card-menu"
        onClick={(e) => (open ? setAnchor(null) : openAt(e.currentTarget))}
        className="inline-flex items-center justify-center w-8 h-8 rounded-lg hover:bg-(--color-elevated)" style={{ border: '1px solid var(--color-border)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && pos && typeof document !== 'undefined' && createPortal(
        <div ref={menuRef} role="menu" data-testid="card-menu-items"
          className="fixed z-50 py-1 rounded-xl shadow-lg"
          style={{ top: pos.top, left: pos.left, width: MENU_WIDTH, background: 'var(--popover-bg, var(--color-elevated))', border: '1px solid var(--color-border)' }}>
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" onClick={() => { setAnchor(null); it.onClick(); }}
              className="w-full text-left px-3 py-2 text-sm hover:bg-(--color-surface)"
              style={{ color: it.tone === 'rose' ? 'var(--color-rose)' : 'var(--color-text-primary)' }}>
              {it.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
