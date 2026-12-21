// Regression tests for src/lib/metrics.ts's pure calculation functions.
//
// These exist because of two real production bugs, both caught by Patrick
// after they'd already shipped:
//   1. 615 Cherry St's loan had `originalAmount` set but `currentBalance`
//      left null, which the dashboard's equity calc silently read as a
//      $0-debt cash purchase (full equity shown, no loan). (2026-09-21)
//   2. 615 Cherry St's interest-only 9-month hard money loan was run
//      through the standard amortization formula, producing a ~$21k/mo
//      "PITI" instead of the real ~$1,641/mo interest-only payment.
//      (2026-09-21)
//
// Every test below that reproduces one of these bugs is written to FAIL if
// the underlying fix is ever reverted — that's the point of a regression
// test. Run with `npm test`.

import { describe, it, expect } from "vitest";
import {
  monthlyPrincipalAndInterest,
  computePropertyMetrics,
  computeMetricWarnings,
  resolveCurrentRent,
  computeNoiFromRows,
  computeNetCashFlow,
  MIN_NCF_MONTHS,
} from "../metrics";
import type { loans, properties } from "@/db/schema";

// ---------- Fixtures ----------
// Minimal fake rows — only the fields the functions under test actually
// read. Cast through `unknown` since these are intentionally partial.
function makeLoan(overrides: Partial<typeof loans.$inferSelect> = {}): typeof loans.$inferSelect {
  return {
    id: "loan-1",
    propertyId: "prop-1",
    lender: "Test Lender",
    loanType: "conventional",
    originalAmount: null,
    originationDate: null,
    rate: null,
    termMonths: null,
    interestOnly: false,
    prepayPenaltyTerms: null,
    currentBalance: null,
    balanceAsOf: null,
    monthlyTaxEscrow: null,
    monthlyInsuranceEscrow: null,
    notes: null,
    ...overrides,
  } as unknown as typeof loans.$inferSelect;
}

function makeProperty(overrides: Partial<typeof properties.$inferSelect> = {}): typeof properties.$inferSelect {
  return {
    id: "prop-1",
    address: "123 Test St",
    city: "Testville",
    state: "IN",
    zip: null,
    propertyType: "SFH",
    status: "leased",
    purchasePrice: 100000,
    purchaseDate: "2025-01-01",
    targetCloseDate: null,
    rehabBudget: null,
    rehabSpentToDate: null,
    rehabCompleteDate: null,
    putIntoServiceDate: null,
    currentEstValue: 150000,
    currentValueSource: null,
    currentValueAsOf: null,
    notes: null,
    ...overrides,
  } as unknown as typeof properties.$inferSelect;
}

describe("monthlyPrincipalAndInterest", () => {
  it("returns $0/known when there's no loan (cash purchase)", () => {
    expect(monthlyPrincipalAndInterest(undefined)).toEqual({ value: 0, known: true });
  });

  it("returns $0/known when currentBalance is null (cash purchase, or a data gap for a closed loan)", () => {
    const loan = makeLoan({ originalAmount: 180646, rate: 0.109, termMonths: 9 });
    expect(monthlyPrincipalAndInterest(loan)).toEqual({ value: 0, known: true });
  });

  it("returns known:false when there's a balance but no rate", () => {
    const loan = makeLoan({ currentBalance: 100000, originalAmount: 100000, termMonths: 360 });
    expect(monthlyPrincipalAndInterest(loan).known).toBe(false);
  });

  it("computes standard amortizing P&I correctly for a normal 30yr loan (regression: 5109 Mohawk's real numbers)", () => {
    // Real production data: $105,000 @ 6.75%/30yr should be ~$681/mo P&I.
    const loan = makeLoan({ currentBalance: 103977, originalAmount: 105000, rate: 0.0675, termMonths: 360 });
    const { value, known } = monthlyPrincipalAndInterest(loan);
    expect(known).toBe(true);
    expect(value).toBeGreaterThan(670);
    expect(value).toBeLessThan(690);
  });

  it("REGRESSION: does NOT amortize an interest-only loan over its short term (the 615 Cherry St $20k/mo bug)", () => {
    // Real production data: Nation Loan Funding LLC hard money loan,
    // $180,646 @ 10.90%, 9-month term, interest-only. The known-correct
    // monthly interest payment (per the signed term sheet) is $1,640.87.
    // Before the interestOnly flag existed, this loan was run through the
    // standard amortization formula with n=9 months, producing ~$21,000/mo
    // — an amount that would pay off the entire loan in under a year.
    const loan = makeLoan({
      currentBalance: 144415,
      originalAmount: 180646,
      rate: 0.109,
      termMonths: 9,
      interestOnly: true,
    });
    const { value, known } = monthlyPrincipalAndInterest(loan);
    expect(known).toBe(true);
    expect(value).toBeCloseTo(1640.87, 0);
    // The specific failure mode: a "payment" this large would retire the
    // loan in under a year. Assert directly against that, so this test
    // fails loudly if interestOnly handling is ever removed/broken again.
    expect(value * 12).toBeLessThan(loan.originalAmount!);
  });

  it("an interest-only loan with no term_months still computes correctly (term is irrelevant for interest-only)", () => {
    const loan = makeLoan({ currentBalance: 50000, originalAmount: 50000, rate: 0.12, termMonths: null, interestOnly: true });
    const { value, known } = monthlyPrincipalAndInterest(loan);
    expect(known).toBe(true);
    expect(value).toBeCloseTo(500, 0); // 50000 * 0.12 / 12
  });
});

describe("computeMetricWarnings", () => {
  it("REGRESSION: flags a closed loan (has originalAmount) with no currentBalance (the 615 Cherry St full-equity bug)", () => {
    const property = makeProperty();
    const loan = makeLoan({ originalAmount: 180646, currentBalance: null });
    const metrics = computePropertyMetrics({ property, loan, noi: undefined });
    const warnings = computeMetricWarnings({ property, loan, metrics });
    expect(warnings.some((w) => w.field === "debt")).toBe(true);
  });

  it("does not flag a genuine cash purchase (no loan at all)", () => {
    const property = makeProperty();
    const metrics = computePropertyMetrics({ property, loan: undefined, noi: undefined });
    const warnings = computeMetricWarnings({ property, loan: undefined, metrics });
    expect(warnings.some((w) => w.field === "debt")).toBe(false);
  });

  it("REGRESSION: flags a monthly P&I that would retire the loan in under a year (catches the amortization-of-a-short-term bug even without knowing about interestOnly)", () => {
    const property = makeProperty();
    // Same numbers as the real bug, but with interestOnly forgotten again —
    // this is the safety net for the exact class of mistake that caused it.
    const loan = makeLoan({ currentBalance: 144415, originalAmount: 180646, rate: 0.109, termMonths: 9, interestOnly: false });
    const metrics = computePropertyMetrics({ property, loan, noi: undefined });
    const warnings = computeMetricWarnings({ property, loan, metrics });
    expect(warnings.some((w) => w.field === "piti")).toBe(true);
  });

  it("does not flag a normal, healthy 30yr loan", () => {
    const property = makeProperty({ currentEstValue: 150000, purchasePrice: 100000 });
    const loan = makeLoan({ currentBalance: 103977, originalAmount: 105000, rate: 0.0675, termMonths: 360 });
    const metrics = computePropertyMetrics({
      property,
      loan,
      noi: { monthlyAvg: 800, months: 6, opexMonthlyAvg: 400 },
    });
    const warnings = computeMetricWarnings({ property, loan, metrics });
    expect(warnings).toEqual([]);
  });

  it("flags a current value more than 5x purchase price as a likely typo", () => {
    const property = makeProperty({ purchasePrice: 100000, currentEstValue: 600000 });
    const metrics = computePropertyMetrics({ property, loan: undefined, noi: undefined });
    const warnings = computeMetricWarnings({ property, loan: undefined, metrics });
    expect(warnings.some((w) => w.field === "value")).toBe(true);
  });

  it("flags an implausibly high DSCR", () => {
    const property = makeProperty();
    const loan = makeLoan({ currentBalance: 10000, originalAmount: 10000, rate: 0.05, termMonths: 360 });
    const metrics = computePropertyMetrics({
      property,
      loan,
      noi: { monthlyAvg: 50000, months: 3, opexMonthlyAvg: 0 }, // absurdly high NOI relative to a tiny loan
    });
    const warnings = computeMetricWarnings({ property, loan, metrics });
    expect(warnings.some((w) => w.field === "dscr")).toBe(true);
  });
});

describe("computePropertyMetrics", () => {
  it("equity/leverage-relevant debt service is null (not $0) when a loan has a balance but unknown rate", () => {
    const property = makeProperty();
    const loan = makeLoan({ currentBalance: 100000 }); // no rate at all
    const metrics = computePropertyMetrics({ property, loan, noi: undefined });
    expect(metrics.annualDebtService).toBeNull();
    expect(metrics.dscr).toBeNull();
  });

  it("cap rate falls back to VARE ARV only when NOI itself is projected", () => {
    const property = makeProperty({ currentEstValue: null });
    const metrics = computePropertyMetrics({
      property,
      loan: undefined,
      noi: undefined,
      underwriting: {
        id: "uw-1", propertyId: "prop-1", sourceFile: null, purchasePrice: null,
        rehabCostBudget: null, arv: 260000, projectedMonthlyRent: 1800,
        vacancyPct: 0.04, repairPct: 0.04, capexPct: 0.04, pmFeePct: 0.09,
        projectedYear1CashFlow: null, projectedYear1TotalReturn: null, notes: null,
      } as never,
    });
    expect(metrics.noiIsProjected).toBe(true);
    expect(metrics.capRateValueIsArv).toBe(true);
    expect(metrics.capRate).not.toBeNull();
  });

  it("leverage is null when there's no current value on file (can't compute LTV against nothing)", () => {
    const property = makeProperty({ currentEstValue: null });
    const loan = makeLoan({ currentBalance: 50000 });
    const metrics = computePropertyMetrics({ property, loan, noi: undefined });
    expect(metrics.leveragePct).toBeNull();
  });
});

describe("resolveCurrentRent", () => {
  it("prefers the PM statement rent when it doesn't look prorated", () => {
    const result = resolveCurrentRent({
      pmRent: { amount: 1500, asOf: "2026-06-30" },
      leaseRent: 1400,
      mostRecentLeaseStart: "2025-01-01",
      estimateRent: 1600,
    });
    expect(result).toEqual({ amount: 1500, source: "pm" });
  });

  it("REGRESSION: falls back to the lease rent when the PM statement period matches the lease's start month (prorated first month)", () => {
    // Real production case: 1339 Division St's tenant moved in 2026-07-22,
    // so July's PM-reported rent was $591.78 (prorated) against the real
    // $1,800/mo lease.
    const result = resolveCurrentRent({
      pmRent: { amount: 591.78, asOf: "2026-07-31" },
      leaseRent: 1800,
      mostRecentLeaseStart: "2026-07-22",
      estimateRent: null,
    });
    expect(result).toEqual({ amount: 1800, source: "lease" });
  });

  it("falls back to VARE estimate when there's no PM or lease rent at all", () => {
    const result = resolveCurrentRent({ pmRent: undefined, leaseRent: null, mostRecentLeaseStart: null, estimateRent: 1800 });
    expect(result).toEqual({ amount: 1800, source: "estimate" });
  });

  it("returns null/null when there's no rent source of any kind", () => {
    const result = resolveCurrentRent({ pmRent: undefined, leaseRent: null, mostRecentLeaseStart: null, estimateRent: null });
    expect(result).toEqual({ amount: null, source: null });
  });
});

// ---------- Trailing NOI + net cash flow (added 2026-12-21) ----------

function stmt(ym: string, rent: number, opex: number, endYm = ym) {
  const [ey, em] = endYm.split("-").map(Number);
  const lastDay = new Date(Date.UTC(ey, em, 0)).getUTCDate();
  const periodStart = `${ym}-01`;
  const periodEnd = `${endYm}-${String(lastDay).padStart(2, "0")}`;
  return [
    { propertyId: "p1", group: "Income", amount: rent, periodStart, periodEnd },
    { propertyId: "p1", group: "Operating Expense", amount: -opex, periodStart, periodEnd },
  ];
}

describe("computeNoiFromRows trailing window", () => {
  // 15 months of $1,000 rent / $200 opex, except the 3 oldest months had
  // a $5,000 repair each — those should fall outside a 12-month window.
  const rows = [
    ...stmt("2025-05", 1000, 5200),
    ...stmt("2025-06", 1000, 5200),
    ...stmt("2025-07", 1000, 5200),
  ];
  for (let m = 8; m <= 19; m++) {
    const y = m > 12 ? 2026 : 2025;
    const mm = m > 12 ? m - 12 : m;
    rows.push(...stmt(`${y}-${String(mm).padStart(2, "0")}`, 1000, 200));
  }

  it("averages only the most recent 12 months when trailingMonths=12", () => {
    const r = computeNoiFromRows(rows, {}, { trailingMonths: 12 }).p1;
    expect(r.months).toBe(12);
    expect(r.monthlyAvg).toBeCloseTo(800);
    expect(r.firstMonth).toBe("2025-08");
    expect(r.lastMonth).toBe("2026-07");
  });

  it("still averages all history without a window (existing behavior)", () => {
    const r = computeNoiFromRows(rows, {}).p1;
    expect(r.months).toBe(15);
    expect(r.monthlyAvg).toBeCloseTo((12 * 800 + 3 * -4200) / 15);
  });

  it("respects the in-service date before applying the window", () => {
    const r = computeNoiFromRows(rows, { p1: "2026-05-01" }, { trailingMonths: 12 }).p1;
    expect(r.months).toBe(3); // May, Jun, Jul 2026
  });

  it("keeps a combined multi-month statement that sits fully inside the window", () => {
    const combined = [...stmt("2025-06", 4000, 800, "2025-09"), ...stmt("2026-05", 1000, 200)];
    const r = computeNoiFromRows(combined, {}, { trailingMonths: 12 }).p1;
    // window is 2025-06..2026-05: all 4 combined months + May 2026 = 5
    expect(r.months).toBe(5);
    expect(r.monthlyAvg).toBeCloseTo((3200 + 800) / 5);
  });

  it("prorates a full-year statement that straddles the window edge (1139 Division bug)", () => {
    // One Jan-Dec 2025 annual statement ($24k rent, $6k opex) + Jan-Nov 2026 monthly.
    const rows2 = [...stmt("2025-01", 24000, 6000, "2025-12")];
    for (let m = 1; m <= 11; m++) rows2.push(...stmt(`2026-${String(m).padStart(2, "0")}`, 2000, 500));
    const r = computeNoiFromRows(rows2, {}, { trailingMonths: 12 }).p1;
    expect(r.months).toBe(12); // Dec 2025 + Jan-Nov 2026
    // Only 1/12 of the annual statement (Dec 2025) counts: 1500 NOI, same as every other month.
    expect(r.monthlyAvg).toBeCloseTo(1500);
  });
});

describe("computeNetCashFlow", () => {
  const noi = { monthlyAvg: 1200, months: 12, opexMonthlyAvg: 300, lastMonth: "2026-07" };

  it("subtracts full PITI (P&I + escrows) from NOI", () => {
    const r = computeNetCashFlow({ trailingNoi: noi, monthlyPiti: 950, pitiComplete: true, hasLoan: true, inService: true });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.monthly).toBeCloseTo(250);
    expect(r.annual).toBeCloseTo(3000);
    expect(r.pitiPartial).toBe(false);
  });

  it("treats a property with no loan as NOI = cash flow", () => {
    const r = computeNetCashFlow({ trailingNoi: noi, monthlyPiti: null, pitiComplete: false, hasLoan: false, inService: true });
    expect(r.status === "ok" && r.monthly).toBeCloseTo(1200);
    expect(r.status === "ok" && r.pitiPartial).toBe(false);
  });

  it("flags a loan with missing escrow figures as partial", () => {
    const r = computeNetCashFlow({ trailingNoi: noi, monthlyPiti: 1000, pitiComplete: false, hasLoan: true, inService: true });
    expect(r.status === "ok" && r.pitiPartial).toBe(true);
  });

  it("refuses to compute from too little history (e.g. one prorated move-in month)", () => {
    const r = computeNetCashFlow({ trailingNoi: { ...noi, months: MIN_NCF_MONTHS - 1 }, monthlyPiti: 900, pitiComplete: true, hasLoan: true, inService: true });
    expect(r.status).toBe("insufficient_history");
  });

  it("leaves out a property still in rehab even if it has holding-cost statements", () => {
    expect(computeNetCashFlow({ trailingNoi: noi, monthlyPiti: 1641, pitiComplete: true, hasLoan: true, inService: false }).status).toBe("not_in_service");
  });

  it("reports no data when there are no PM statements", () => {
    expect(computeNetCashFlow({ trailingNoi: undefined, monthlyPiti: 900, pitiComplete: true, hasLoan: true, inService: true }).status).toBe("no_data");
  });
});

// Revised method (2026-12-21): Patrick flagged 1339 Division at −$1,449/mo
// as implausible. These reproduce what drove it.
describe("computeNoiFromRows: move-in month + big one-time repairs", () => {
  const row = (ps: string, pe: string, group: string, category: string, amount: number) =>
    ({ propertyId: "p1", group, category, amount, periodStart: ps, periodEnd: pe });

  it("skips the partial move-in month when skipMoveInMonth is set", () => {
    const rows = [
      row("2026-07-01", "2026-07-31", "Income", "Rent Income", 592),             // prorated move-in
      row("2026-07-01", "2026-07-31", "Operating Expense", "Leasing / Lease Renewal Fee", -1800),
      row("2026-08-01", "2026-08-31", "Income", "Rent Income", 1800),
      row("2026-08-01", "2026-08-31", "Operating Expense", "Management Fee", -153),
    ];
    const without = computeNoiFromRows(rows, { p1: "2026-07-22" }, { trailingMonths: 12 }).p1;
    expect(without.months).toBe(2);
    const withSkip = computeNoiFromRows(rows, { p1: "2026-07-22" }, { trailingMonths: 12, skipMoveInMonth: true }).p1;
    expect(withSkip.months).toBe(1);
    expect(withSkip.monthlyAvg).toBeCloseTo(1647);
  });

  it("keeps the in-service month itself when the service date is the 1st", () => {
    const rows = [row("2026-08-01", "2026-08-31", "Income", "Rent Income", 1800)];
    expect(computeNoiFromRows(rows, { p1: "2026-08-01" }, { skipMoveInMonth: true }).p1.months).toBe(1);
  });

  it("pulls single repairs at/above the threshold out of NOI and reports them", () => {
    const rows = [
      row("2026-10-01", "2026-10-31", "Income", "Rent Income", 1800),
      row("2026-10-01", "2026-10-31", "Operating Expense", "Repairs & Maintenance", -2640), // sewer re-pipe
      row("2026-10-01", "2026-10-31", "Operating Expense", "Repairs & Maintenance", -385),  // routine call
      row("2026-10-01", "2026-10-31", "Operating Expense", "Utilities", -1200),             // not a repair category
    ];
    const r = computeNoiFromRows(rows, {}, { oneTimeRepairThreshold: 1000 }).p1;
    expect(r.monthlyAvg).toBeCloseTo(1800 - 385 - 1200);
    expect(r.oneTimeRepairs).toBeCloseTo(2640);
    expect(r.oneTimeRepairCount).toBe(1);
  });
});
