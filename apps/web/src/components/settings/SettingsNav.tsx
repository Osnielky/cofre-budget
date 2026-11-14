'use client';

import type { ReactNode } from 'react';
import { SETTINGS_SECTIONS, type SettingsIcon, type SettingsSectionId } from '@/lib/settings/sections';
import { LifeBuoyIcon } from '@/components/NavIcons';

/* The Settings page map drawn two ways (lib/settings/sections.ts is the list):

   - `SettingsSubNav`: the left column from md. Icon only on the tablet rail
     (md–lg, titles name the section), icon + label + one-line description from
     lg. aria-current marks the open section.
   - `SettingsList`: the phone view when no section is open — one row per
     section (icon chip, label, description, chevron) that opens it. */

export function SettingsSubNav({ active, onPick }: { active: SettingsSectionId; onPick: (id: SettingsSectionId) => void }) {
  return (
    <nav aria-label="Settings sections" data-testid="settings-nav" className="flex flex-col gap-1">
      {SETTINGS_SECTIONS.map((s) => {
        const on = s.id === active;
        return (
          <button key={s.id} type="button" onClick={() => onPick(s.id)} title={s.label}
            aria-current={on ? 'page' : undefined} data-settings-section={s.id}
            className="flex items-center gap-3 w-full rounded-xl px-2.5 py-2 lg:py-2.5 text-left cursor-pointer transition-colors hover:bg-[color-mix(in_srgb,var(--color-text-primary)_5%,transparent)]"
            style={on ? { background: 'var(--nav-active-bg)', color: 'var(--nav-active-fg)' } : { color: 'var(--color-text-secondary)' }}>
            <span className="shrink-0 w-6 flex items-center justify-center" style={{ opacity: on ? 1 : 0.8 }}><SectionIcon icon={s.icon} /></span>
            <span className="hidden lg:block min-w-0">
              <span className="block text-sm font-semibold leading-tight truncate" style={on ? undefined : { color: 'var(--color-text-primary)' }}>{s.label}</span>
              <span className="block text-fine leading-tight truncate mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{s.description}</span>
            </span>
          </button>
        );
      })}
    </nav>
  );
}

export function SettingsList({ onPick }: { onPick: (id: SettingsSectionId) => void }) {
  return (
    <nav aria-label="Settings sections" data-testid="settings-list" className="flex flex-col gap-2">
      {SETTINGS_SECTIONS.map((s) => (
        <button key={s.id} type="button" onClick={() => onPick(s.id)} data-settings-section={s.id}
          className="flex items-center gap-3 w-full rounded-2xl px-3.5 py-3 text-left cursor-pointer transition-colors card-lift"
          style={{ background: 'var(--color-surface)', border: 'var(--glass-border)', color: 'var(--color-text-primary)' }}>
          <span className="shrink-0 w-10 h-10 rounded-xl flex items-center justify-center"
            style={{ background: 'color-mix(in srgb, var(--color-primary) 14%, transparent)', color: 'var(--color-primary)' }}>
            <SectionIcon icon={s.icon} size={20} />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold leading-tight">{s.label}</span>
            <span className="block text-fine leading-tight mt-0.5 truncate" style={{ color: 'var(--color-text-muted)' }}>{s.description}</span>
          </span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'var(--color-text-muted)' }}>
            <path d="M9 6l6 6-6 6" />
          </svg>
        </button>
      ))}
    </nav>
  );
}

export function SectionIcon({ icon, size = 18 }: { icon: SettingsIcon; size?: number }): ReactNode {
  const p = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (icon) {
    case 'user': return <svg {...p}><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></svg>;
    case 'bank': return <svg {...p}><path d="M3 10l9-6 9 6" /><path d="M5 10v8M10 10v8M14 10v8M19 10v8" /><path d="M3 18h18M3 21h18" /></svg>;
    case 'tags': return <svg {...p}><path d="M3 12V5a2 2 0 0 1 2-2h7l9 9-9 9-9-9z" /><circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" /></svg>;
    case 'card': return <svg {...p}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /><path d="M6 15h4" /></svg>;
    case 'sun': return <svg {...p}><circle cx="12" cy="12" r="3.5" /><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></svg>;
    case 'lifebuoy': return <LifeBuoyIcon size={size} />;
  }
}
