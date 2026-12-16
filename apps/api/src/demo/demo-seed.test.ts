import { describe, it, expect } from 'vitest';
import { generateDemoData, type DemoData } from './demo-seed';

const opts = { year: 2026, today: '2026-10-20' };

function inYear(date: string) { return date >= '2026-01-01' && date <= '2026-12-31'; }

describe('generateDemoData', () => {
  const data: DemoData = generateDemoData(opts);

  it('is deterministic for the same inputs', () => {
    expect(generateDemoData(opts)).toEqual(data);
  });

  it('covers the whole year with a realistic volume', () => {
    expect(data.transactions.length).toBeGreaterThanOrEqual(900);
    const ledger = data.transactions.filter((t) => t.accountKey !== 'cashback'); // the closed card reaches into the previous year
    expect(ledger.every((t) => inYear(t.date))).toBe(true);
    const months = new Set(ledger.map((t) => t.date.slice(0, 7)));
    expect(months.size).toBe(12);
  });

  it('only references accounts and categories it defines', () => {
    const accounts = new Set(data.accounts.map((a) => a.key));
    const categories = new Set(data.categories.map((c) => c.name));
    for (const t of data.transactions) {
      expect(accounts.has(t.accountKey)).toBe(true);
      if (t.category != null) expect(categories.has(t.category)).toBe(true);
    }
  });

  it('pairs every transfer so the two sides cancel out', () => {
    const byPair = new Map<string, number[]>();
    for (const t of data.transactions) {
      if (!t.transferPairKey) continue;
      byPair.set(t.transferPairKey, [...(byPair.get(t.transferPairKey) ?? []), t.amount]);
    }
    expect(byPair.size).toBeGreaterThan(20);
    for (const [, amounts] of byPair) {
      expect(amounts).toHaveLength(2);
      expect(Math.abs(amounts[0] + amounts[1])).toBeLessThan(0.005);
    }
  });

  it('reports each account balance as of today, consistent with its transactions', () => {
    for (const a of data.accounts) {
      const effect = data.transactions
        .filter((t) => t.accountKey === a.key && t.date <= opts.today)
        .reduce((s, t) => s + t.amount, 0);
      const expected = a.liability ? a.openingBalance - effect : a.openingBalance + effect;
      expect(a.balance).toBeCloseTo(expected, 2);
    }
  });

  it('budgets every month of the year', () => {
    const perMonth = new Map<string, number>();
    for (const b of data.budgets) perMonth.set(b.month, (perMonth.get(b.month) ?? 0) + 1);
    expect(perMonth.size).toBe(12);
    for (const [, n] of perMonth) expect(n).toBeGreaterThanOrEqual(9);
  });

  it('marks recurring rules as already materialised for the year', () => {
    expect(data.recurringRules).toHaveLength(5);
    for (const r of data.recurringRules) {
      expect(r.lastRunDate).toBeTruthy();
      expect(r.lastRunDate! <= '2026-12-31').toBe(true);
      expect(r.runCount).toBe(12);
    }
  });

  it('snapshots net worth on the 1st of each month up to today, rising over the year', () => {
    const dates = data.netWorthSnapshots.map((s) => s.date);
    expect(dates[0]).toBe('2026-01-01');
    expect(dates.at(-1)).toBe('2026-10-01');
    expect(dates.every((d) => d.endsWith('-01'))).toBe(true);
    const first = data.netWorthSnapshots[0].value;
    const last = data.netWorthSnapshots.at(-1)!.value;
    expect(last).toBeGreaterThan(first);
  });

  it('links project transactions to a project category of that project', () => {
    for (const t of data.transactions.filter((t) => t.projectKey)) {
      const p = data.projects.find((p) => p.key === t.projectKey)!;
      expect(p).toBeTruthy();
      if (t.projectCategoryName) expect(p.categories.some((c) => c.name === t.projectCategoryName)).toBe(true);
    }
    expect(data.projects.some((p) => p.status === 'sold' && p.salePrice != null)).toBe(true);
  });

  it('leaves a few transactions uncategorized each month for the review flow', () => {
    const uncat = data.transactions.filter((t) => t.category == null && !t.transferPairKey && !t.projectKey);
    expect(uncat.length).toBeGreaterThanOrEqual(12);
  });

  it('seeds terms for both demo cards with one promo ending within 60 days', () => {
    expect(data.cardTerms.map((t) => t.accountKey).sort()).toEqual(['amex', 'sapphire']);
    const amex = data.cardTerms.find((t) => t.accountKey === 'amex')!;
    const sapphire = data.cardTerms.find((t) => t.accountKey === 'sapphire')!;
    expect(amex.terms.productName).toBe('Blue Cash Everyday® Card');
    expect(amex.terms.rewards?.unit).toBe('cashback');
    expect(amex.terms.rewards?.tiers[0]).toMatchObject({ rate: 3, categories: ['groceries'], cap: { amount: 6000, period: 'year' } });
    const promo = amex.terms.rates.find((r) => r.kind === 'purchase')?.intro?.endsOn;
    expect(promo).toBe('2026-12-04'); // today + 45 days
    expect(amex.terms.termsAsOf).toBe('2025-09-15'); // today − 400 days
    expect(amex.terms.fees.map((f) => f.kind).sort()).toEqual(['cash_advance', 'foreign_transaction', 'late_payment']);
    expect(sapphire.terms.rewards).toMatchObject({ unit: 'points', pointValueCents: 1.25 });
    expect(sapphire.terms.fees.find((f) => f.kind === 'annual')?.flat).toBe(95);
    expect(sapphire.terms.rates[0].intro).toBeNull();
    expect(amex.choiceCategory).toBeNull();
  });

  it('includes one closed credit card, paid off at its close date, with no card details or terms', () => {
    const card = data.accounts.find((a) => a.key === 'cashback')!;
    // closed eight months before the seed date (2026-10-20 → February 15), ten months of spending before that
    expect(card).toMatchObject({ accountType: 'credit', closedOn: '2026-02-15', closedSource: 'manual', liability: true });
    const rows = data.transactions.filter((t) => t.accountKey === 'cashback');
    expect(rows.length).toBeGreaterThanOrEqual(60);
    expect(rows.length).toBeLessThanOrEqual(75);
    expect(rows.every((t) => t.date <= '2026-02-15' && t.date >= '2025-05-01')).toBe(true);
    expect(new Set(rows.map((t) => t.date.slice(0, 7))).size).toBe(10);
    expect(rows.reduce((s, t) => s + t.amount, 0)).toBeCloseTo(0, 2);
    expect(card.balance).toBeCloseTo(0, 2);
    expect(data.cardDetails.some((d) => d.accountKey === 'cashback')).toBe(false);
    expect(data.cardTerms.some((d) => d.accountKey === 'cashback')).toBe(false);
  });

  it('never closes the demo card in the future, whatever day the sandbox starts', () => {
    const early = generateDemoData({ year: 2026, today: '2026-01-10' });
    const card = early.accounts.find((a) => a.key === 'cashback')!;
    expect(card.closedOn).toBe('2025-05-15');
    expect(early.transactions.filter((t) => t.accountKey === 'cashback').every((t) => t.date <= '2025-05-15')).toBe(true);
  });

  it('keeps the ledger sorted by date with the closed card in it', () => {
    const dates = data.transactions.map((t) => t.date);
    expect([...dates].sort()).toEqual(dates);
  });
});
