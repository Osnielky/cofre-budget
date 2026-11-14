/* The Settings page map: six sections, each holding one or more panels. A panel
   keeps the `?tab=` id the rest of the app links to (billing, banks, help, …),
   so a section is the thing the left sub-nav (desktop) or the list (phones)
   picks, and a panel is what renders inside it. Sections with several panels
   show a strip to switch between them. Pure: the page reads it, the test pins
   it. */

export type SettingsTab =
  | 'account' | 'banks' | 'integrations' | 'data'
  | 'categories' | 'rules' | 'recurring' | 'projects'
  | 'billing' | 'appearance' | 'help';

export type SettingsSectionId = 'profile' | 'accounts' | 'categories' | 'billing' | 'appearance' | 'help';

export type SettingsIcon = 'user' | 'bank' | 'tags' | 'card' | 'sun' | 'lifebuoy';

export interface SettingsPanel {
  id: SettingsTab;
  label: string;
  /** The label on phones and the icon rail, where the strip is narrower. */
  short?: string;
}

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  /** One line under the label in the sub-nav and the phone list. */
  description: string;
  icon: SettingsIcon;
  panels: readonly SettingsPanel[];
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    id: 'profile', label: 'Profile & security', description: 'Your name, email and password', icon: 'user',
    panels: [{ id: 'account', label: 'Profile' }],
  },
  {
    id: 'accounts', label: 'Accounts & data', description: 'Banks, imports and your data', icon: 'bank',
    panels: [
      { id: 'banks', label: 'Bank accounts', short: 'Banks' },
      { id: 'integrations', label: 'Integrations' },
      { id: 'data', label: 'Data & privacy', short: 'Data' },
    ],
  },
  {
    id: 'categories', label: 'Categories & rules', description: 'How transactions are sorted', icon: 'tags',
    panels: [
      { id: 'categories', label: 'Categories' },
      { id: 'rules', label: 'Rules' },
      { id: 'recurring', label: 'Recurring' },
      { id: 'projects', label: 'Project categories', short: 'Projects' },
    ],
  },
  {
    id: 'billing', label: 'Billing', description: 'Plan, payment and invoices', icon: 'card',
    panels: [{ id: 'billing', label: 'Billing' }],
  },
  {
    id: 'appearance', label: 'Appearance', description: 'Theme', icon: 'sun',
    panels: [{ id: 'appearance', label: 'Appearance' }],
  },
  {
    id: 'help', label: 'Help', description: 'Problem reports and replies', icon: 'lifebuoy',
    panels: [{ id: 'help', label: 'Help' }],
  },
];

export const SETTINGS_TABS: readonly SettingsTab[] = SETTINGS_SECTIONS.flatMap((s) => s.panels.map((p) => p.id));

/** The section the page opens on when no `?tab=` says otherwise: the first one. */
export const DEFAULT_SETTINGS_TAB: SettingsTab = SETTINGS_SECTIONS[0].panels[0].id;

export function isSettingsTab(value: string | null | undefined): value is SettingsTab {
  return !!value && (SETTINGS_TABS as readonly string[]).includes(value);
}

/** The section that holds a panel. */
export function sectionForTab(tab: SettingsTab): SettingsSection {
  const found = SETTINGS_SECTIONS.find((s) => s.panels.some((p) => p.id === tab));
  if (!found) throw new Error(`No Settings section holds "${tab}"`);
  return found;
}

/** The panel a section opens on: its first. */
export function firstTabOf(section: SettingsSectionId): SettingsTab {
  const found = SETTINGS_SECTIONS.find((s) => s.id === section);
  if (!found) throw new Error(`No Settings section "${section}"`);
  return found.panels[0].id;
}

/** The panel the page should show for a URL: `?checkout=success` (Stripe's return)
    always lands on Billing; a known `?tab=` wins over the default; anything else
    is the default. `null` means the URL names no panel (the phone shows its list). */
export function tabFromSearch(params: { get(name: string): string | null }): SettingsTab | null {
  if (params.get('checkout') === 'success') return 'billing';
  const tab = params.get('tab');
  return isSettingsTab(tab) ? tab : null;
}
