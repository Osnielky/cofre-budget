export interface Category {
  id: string; name: string; icon: string; color: string; type: string;
  isFixed?: boolean;
  /** Set by the user on expense categories; null until classified. */
  wantNeed?: 'want' | 'need' | null;
}
export interface BankAccount {
  id: string; bankName: string; accountName: string; accountType: string;
  color: string; balance: number; last4?: string;
  /** Set when the owner closed the account (GET /bank-accounts?includeClosed=1 returns these). */
  closedOn?: string | null;
  provider?: string;
}
/** A per-project category ("Tires", "Trade Profits"). Has no `type`. */
export interface ProjectCategory { id: string; name: string; icon: string; color: string }

export interface Transaction {
  id: string; name: string; amount: number; date: string; source: string;
  categoryRef: Category | null; bankAccount: BankAccount | null;
  projectId: string | null; debtId?: string | null;
  /** Set instead of categoryRef when the row belongs to a project. */
  projectCategoryRef?: ProjectCategory | null;
  projectCategoryId?: string | null;
}
export interface Budget {
  id: string; amount: number; spent: number; category: Category | null;
  projectCategoryId?: string | null;
}
export interface Project {
  id: string; name: string; icon: string; color: string; type: string; status: string;
  expenses: number; income: number; costBasis: number; netGain: number | null;
  roi: number | null; purchasePrice: number;
}
export interface Debt { remaining: number; status: 'open' | 'paid'; direction: 'lent' | 'owed' }
