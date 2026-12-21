import { db } from "@/db/client";
import {
  pmReportLineItems, pmReports, normalizedCategories, properties, loans,
  entities, entityOwnerships, owners, underwritingModels,
} from "@/db/schema";
import { eq } from "drizzle-orm";

// ---------- Current rent, derived from PM statement "Rent Income" lines ----------
//
// Why not pm_report_line_items.date: the PM statement PDFs format rent lines
// like "Rent - RENT (01-2026) $620.00" — a month/year tag only, no day — so
// the parser's date regex (which only matches full MM-DD-YYYY) leaves .date
// null for nearly every rent row. Utility lines do carry real dates because
// their source lines use date ranges. So "most recent" has to come from the
// parent statement's period_end instead, which is always populated.
//
// Why not just take each (propertyId, propertyLabel) group's own latest
// row and sum those across labels: a property's label text can change over
// time (e.g. an early lump-sum annual label later superseded by per-unit
// monthly labels), and that superseded label still has its own "latest"
// occurrence somewhere in the past — summing every label's own latest row
// would wrongly add that stale figure back in every time. The correct
// notion of "current" is per-property, not per-label: find the single most
// recent period_end among all of a property's Rent Income rows, then sum
// only the rows at exactly that period. A label that stopped appearing
// (superseded, or a vacant unit skipped from that statement) simply isn't
// part of the most recent period and drops out on its own. This also
// naturally handles 1139 Division St, where two physically distinct units
// share the exact same label string within one statement — both rows share
// the same periodEnd and both get summed.
export type CurrentRent = { amount: number; asOf: string; byLabel: { label: string; amount: number }[] };

export async function getCurrentRentDetailByProperty(): Promise<Record<string, CurrentRent>> {
  const rows = await db
    .select({
      propertyId: pmReportLineItems.propertyId,
      propertyLabel: pmReportLineItems.propertyLabel,
      periodEnd: pmReports.periodEnd,
      amount: pmReportLineItems.amount,
    })
    .from(pmReportLineItems)
    .innerJoin(normalizedCategories, eq(pmReportLineItems.normalizedCategoryId, normalizedCategories.id))
    .innerJoin(pmReports, eq(pmReportLineItems.reportId, pmReports.id))
    .where(eq(normalizedCategories.name, "Rent Income"));

  type Row = { propertyId: string | null; propertyLabel: string | null; periodEnd: string; amount: number };
  const byProperty: Record<string, Row[]> = {};
  for (const r of rows as Row[]) {
    if (!r.propertyId) continue;
    (byProperty[r.propertyId] ??= []).push(r);
  }

  const result: Record<string, CurrentRent> = {};
  for (const [propertyId, group] of Object.entries(byProperty)) {
    const latestPeriod = group.reduce((max, r) => (r.periodEnd > max ? r.periodEnd : max), group[0].periodEnd);
    const current = group.filter((r) => r.periodEnd === latestPeriod);
    const amount = current.reduce((sum, r) => sum + r.amount, 0);
    const byLabel: Record<string, number> = {};
    for (const r of current) {
      const label = r.propertyLabel ?? "(unlabeled)";
      byLabel[label] = (byLabel[label] ?? 0) + r.amount;
    }
    result[propertyId] = {
      amount,
      asOf: latestPeriod,
      byLabel: Object.entries(byLabel).map(([label, amount]) => ({ label, amount })),
    };
  }
  return result;
}

export async function getCurrentRentByProperty(): Promise<Record<string, { amount: number; asOf: string }>> {
  const detail = await getCurrentRentDetailByProperty();
  const result: Record<string, { amount: number; asOf: string }> = {};
  for (const [propertyId, r] of Object.entries(detail)) {
    result[propertyId] = { amount: r.amount, asOf: r.asOf };
  }
  return result;
}

// Decides which of the three rent sources (PM statement, lease, VARE
// estimate) to trust as "current monthly rent," and — this is the part
// that isn't just priority order — guards against a specific PM-statement
// failure mode: a tenant who moves in mid-month gets a prorated first
// rent payment (e.g. 1339 Division St's tenant moved in 2026-07-22, so
// that month's PM-reported "rent" was $591.78 against an actual $1,800
// lease). If the most recent PM statement period is the same calendar
// month a current lease started, that PM figure is almost certainly a
// proration, not the steady-state rent, so the lease's full rent wins
// instead. Falls back through lease -> PM (even if possibly prorated,
// better than nothing) -> VARE estimate -> null.
export function resolveCurrentRent(opts: {
  pmRent: { amount: number; asOf: string } | undefined;
  leaseRent: number | null;
  mostRecentLeaseStart: string | null;
  estimateRent: number | null;
}): { amount: number | null; source: "pm" | "lease" | "estimate" | null } {
  const { pmRent, leaseRent, mostRecentLeaseStart, estimateRent } = opts;
  const pmLooksProrated = !!(pmRent && mostRecentLeaseStart && pmRent.asOf.slice(0, 7) === mostRecentLeaseStart.slice(0, 7));

  if (pmRent && !pmLooksProrated) return { amount: pmRent.amount, source: "pm" };
  if (leaseRent !== null) return { amount: leaseRent, source: "lease" };
  if (pmRent) return { amount: pmRent.amount, source: "pm" };
  if (estimateRent !== null) return { amount: estimateRent, source: "estimate" };
  return { amount: null, source: null };
}

// ---------- NOI, per property, from actual PM statement activity ----------
//
// Income and Operating Expense groups come straight from
// normalized_categories.group; Capex and Adjustment (owner contributions/
// draws) are deliberately excluded from NOI. Because most entities only
// have a handful of months of statements on file so far, this returns the
// actual monthly average over however many real calendar months of
// statement activity exist per property, plus that month count, so callers
// can annualize and label the result honestly ("annualized from N months of
// actual data") instead of implying a full trailing-twelve-month figure.
//
// The divisor is the count of distinct real calendar months (YYYY-MM) any
// statement's period actually touches, not "one per statement on file" —
// some PMs send one combined report covering several months at once (e.g.
// a Sep-Dec catch-up statement), and counting that as a single "month"
// alongside every real single-month statement understates how much time
// the total actually covers, which inflates the monthly average.
// monthsInRange() expands a (periodStart, periodEnd) pair into every
// "YYYY-MM" it touches (a combined 9/4-12/31 statement expands to 4:
// Sep/Oct/Nov/Dec) and those get added to a per-property Set, so overlap
// collapses for free — e.g. 738 S. Washington has two full-year-2025
// statements from two different entities/PMs (a real property manager
// switch mid-history, not a duplicate import), and without deduping by
// actual month the two spans would sum to 24 months for what's really one
// calendar year of history; the Set keeps it at the true 12.
//
// Statement periods before a property's putIntoServiceDate are excluded
// from the average entirely — those are pre-rental rehab months that only
// ever carry expenses (no rent yet), and folding them in drags the average
// NOI down in a way that doesn't reflect ongoing performance. A property
// with no putIntoServiceDate on file yet keeps all its periods, same as
// before.
export type NoiResult = {
  monthlyAvg: number; months: number; opexMonthlyAvg: number | null; firstMonth?: string | null; lastMonth?: string | null;
  // Only set when oneTimeRepairThreshold is used: the big repair items
  // pulled out of monthlyAvg (positive = dollars spent), and how many.
  oneTimeRepairs?: number; oneTimeRepairCount?: number;
};

function monthsInRange(periodStart: string, periodEnd: string): string[] {
  let [y, m] = periodStart.split("-").map(Number);
  const [ey, em] = periodEnd.split("-").map(Number);
  const months: string[] = [];
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return months;
}

type NoiSourceRow = { propertyId: string | null; group: string; category?: string | null; amount: number; periodStart: string; periodEnd: string };

// Repair categories whose single large items are treated as one-time /
// capital work rather than routine upkeep when oneTimeRepairThreshold is set.
const ONE_TIME_REPAIR_CATEGORIES = new Set(["Repairs & Maintenance", "Tree Maintenance"]);

// "YYYY-MM-DD" -> the first full calendar month on or after it, as "YYYY-MM-01".
function firstFullMonthFrom(date: string): string {
  let [y, m] = date.split("-").map(Number);
  const d = Number(date.slice(8, 10));
  if (d > 1) { m += 1; if (m > 12) { m = 1; y += 1; } }
  return `${y}-${String(m).padStart(2, "0")}-01`;
}

// Pure core of getNoiByProperty / getTrailingNoiByProperty, split out so it
// can be unit-tested without a database. With trailingMonths set, each
// property only counts the statement activity in the N calendar months
// ending at its own most recent statement month (after the in-service
// filter). A statement entirely before the window is dropped; a combined
// multi-month statement that straddles the window edge (e.g. 1139 Division's
// single Jan-Dec 2025 statement against a Dec 2025-Nov 2026 window) counts
// only the share of its amounts that falls inside the window, prorated by
// month (1 of its 12 months there), and only its in-window months count
// toward the divisor. Without that, a whole year of income would be
// divided by one month.
//
// skipMoveInMonth: start at the first FULL month after the in-service date,
// dropping the partial move-in month (prorated rent plus vacant-period
// utilities, yard care and the one-time lease-up fee — e.g. 1339 Division's
// July 2026: $592 rent against $2,138 of costs).
// oneTimeRepairThreshold: a single repair line at or above this amount is
// treated as one-time/capital work (new ground rod, re-piped sewer line, a
// bathroom floor) and left out of monthlyAvg, but totaled in oneTimeRepairs
// so callers can still show it. Routine repairs below it stay in.
export function computeNoiFromRows(
  rows: NoiSourceRow[],
  serviceDateById: Record<string, string | null | undefined>,
  opts: { trailingMonths?: number; skipMoveInMonth?: boolean; oneTimeRepairThreshold?: number } = {},
): Record<string, NoiResult> {
  const eligible = rows.filter((r) => {
    if (!r.propertyId) return false;
    if (r.group !== "Income" && r.group !== "Operating Expense") return false;
    const serviceDate = serviceDateById[r.propertyId];
    return !(serviceDate && r.periodEnd < serviceDate);
  });

  // Earliest "YYYY-MM" kept per property, when a trailing window applies.
  const windowStartById: Record<string, string> = {};
  if (opts.trailingMonths) {
    const latestById: Record<string, string> = {};
    for (const r of eligible) {
      const ym = r.periodEnd.slice(0, 7);
      if (!latestById[r.propertyId!] || ym > latestById[r.propertyId!]) latestById[r.propertyId!] = ym;
    }
    for (const [id, ym] of Object.entries(latestById)) {
      let [y, m] = ym.split("-").map(Number);
      m -= opts.trailingMonths - 1;
      while (m < 1) { m += 12; y -= 1; }
      windowStartById[id] = `${y}-${String(m).padStart(2, "0")}`;
    }
  }

  // monthsCovered is the union of every "YYYY-MM" any statement period
  // touches for that property — overlapping or duplicate-spanning periods
  // (different entities/PMs reporting the same real months) collapse
  // automatically since it's a Set.
  const byProperty: Record<string, { net: number; opex: number; oneTime: number; oneTimeCount: number; monthsCovered: Set<string> }> = {};
  for (const r of eligible) {
    const id = r.propertyId!;
    const windowStart = windowStartById[id];
    const serviceDate = serviceDateById[id];
    // With skipMoveInMonth, months before the first full in-service month
    // are cut the same way as months before the window: a statement that
    // straddles that line keeps only its prorated share.
    const floor = opts.skipMoveInMonth && serviceDate ? firstFullMonthFrom(serviceDate).slice(0, 7) : null;
    const allMonths = monthsInRange(r.periodStart, r.periodEnd);
    const months = allMonths.filter((ym) => (!windowStart || ym >= windowStart) && (!floor || ym >= floor));
    if (months.length === 0) continue;
    const amount = r.amount * (months.length / allMonths.length);
    if (!byProperty[id]) byProperty[id] = { net: 0, opex: 0, oneTime: 0, oneTimeCount: 0, monthsCovered: new Set() };
    for (const ym of months) byProperty[id].monthsCovered.add(ym);
    if (
      opts.oneTimeRepairThreshold !== undefined && r.category && ONE_TIME_REPAIR_CATEGORIES.has(r.category)
      && -r.amount >= opts.oneTimeRepairThreshold
    ) {
      byProperty[id].oneTime += -amount;
      byProperty[id].oneTimeCount += 1;
      continue;
    }
    byProperty[id].net += amount; // income positive, opex negative — already NOI-signed
    if (r.group === "Operating Expense") byProperty[id].opex += amount;
  }

  const result: Record<string, NoiResult> = {};
  for (const [propertyId, { net, opex, oneTime, oneTimeCount, monthsCovered }] of Object.entries(byProperty)) {
    const months = Math.max(monthsCovered.size, 1);
    const sorted = [...monthsCovered].sort();
    result[propertyId] = {
      monthlyAvg: net / months,
      months,
      opexMonthlyAvg: -(opex / months),
      firstMonth: sorted[0] ?? null,
      lastMonth: sorted[sorted.length - 1] ?? null,
      ...(opts.oneTimeRepairThreshold !== undefined ? { oneTimeRepairs: oneTime, oneTimeRepairCount: oneTimeCount } : {}),
    };
  }
  return result;
}

async function loadNoiInputs() {
  const rows = await db
    .select({
      propertyId: pmReportLineItems.propertyId,
      group: normalizedCategories.group,
      category: normalizedCategories.name,
      amount: pmReportLineItems.amount,
      periodStart: pmReports.periodStart,
      periodEnd: pmReports.periodEnd,
    })
    .from(pmReportLineItems)
    .innerJoin(normalizedCategories, eq(pmReportLineItems.normalizedCategoryId, normalizedCategories.id))
    .innerJoin(pmReports, eq(pmReportLineItems.reportId, pmReports.id));

  const propRows = await db.select({ id: properties.id, putIntoServiceDate: properties.putIntoServiceDate }).from(properties);
  const serviceDateById: Record<string, string | null> = Object.fromEntries(propRows.map((p) => [p.id, p.putIntoServiceDate]));
  return { rows: rows as NoiSourceRow[], serviceDateById };
}

export async function getNoiByProperty(): Promise<Record<string, NoiResult>> {
  const { rows, serviceDateById } = await loadNoiInputs();
  return computeNoiFromRows(rows, serviceDateById);
}

// Single repair items this size or larger count as one-time/capital work
// in net cash flow, not routine operating cost.
export const ONE_TIME_REPAIR_THRESHOLD = 1000;

// Operating NOI over each property's most recent 12 months of statements
// (or fewer, if it hasn't been in service that long) — the basis for net
// cash flow. Skips the partial move-in month and pulls big one-time
// repairs out (reported separately in oneTimeRepairs).
export async function getTrailingNoiByProperty(trailingMonths = 12): Promise<Record<string, NoiResult>> {
  const { rows, serviceDateById } = await loadNoiInputs();
  return computeNoiFromRows(rows, serviceDateById, {
    trailingMonths, skipMoveInMonth: true, oneTimeRepairThreshold: ONE_TIME_REPAIR_THRESHOLD,
  });
}

// ---------- Net cash flow ----------
//
// Net cash flow = NOI − the full monthly mortgage payment (P&I plus the
// tax and insurance escrows). NOI from the PM statements leaves out
// financing, and it also leaves out property tax and insurance: those are
// paid through the lender's escrow, not by the PM, so they never show up
// as PM statement expenses. Subtracting full PITI (not just P&I) is what
// charges them once and only once.
//
// Only computed from ACTUAL PM statement NOI (never the VARE projection),
// and only once a property has at least MIN_NCF_MONTHS full months of
// in-service statements. Revised 2026-12-21 after Patrick flagged 1339
// Division (−$1,449/mo) and Kingston (−$960/mo) as implausible: the first
// cut counted the partial move-in month, treated a $2,640 sewer re-pipe as
// routine upkeep, and annualized 1339 from 4-5 months. Now: the move-in
// month is skipped, single repair items ≥ ONE_TIME_REPAIR_THRESHOLD are
// pulled out as one-time/capital work (reported alongside, not hidden),
// and 6 months are required.
// The 12-month figure is the trailing-12 total when a full year is on file,
// otherwise the monthly average × 12 (labeled "annualized" by callers).
// Debt service uses today's loan payment for every month, so a recent refi
// is reflected going forward rather than blended with the old loan.
export const MIN_NCF_MONTHS = 6;

export type NetCashFlow =
  | { status: "ok"; monthly: number; annual: number; months: number; lastMonth: string | null; noiMonthly: number; pitiMonthly: number; pitiPartial: boolean; oneTimeRepairs: number }
  | { status: "insufficient_history"; months: number }
  | { status: "not_in_service" }
  | { status: "no_data" };

export function computeNetCashFlow(opts: {
  trailingNoi: NoiResult | undefined;
  monthlyPiti: number | null;
  pitiComplete: boolean;
  hasLoan: boolean;
  inService: boolean;
}): NetCashFlow {
  const { trailingNoi, monthlyPiti, pitiComplete, hasLoan, inService } = opts;
  // A property still in rehab (e.g. 615 Cherry, 110-112 S. Buckeye) can
  // have PM statements carrying only holding costs; that's investment
  // spend, not operating cash flow, so it stays out until it's rented.
  if (!inService) return { status: "not_in_service" };
  if (!trailingNoi) return { status: "no_data" };
  if (trailingNoi.months < MIN_NCF_MONTHS) return { status: "insufficient_history", months: trailingNoi.months };
  const piti = monthlyPiti ?? 0;
  const monthly = trailingNoi.monthlyAvg - piti;
  return {
    status: "ok",
    monthly,
    annual: monthly * 12,
    months: trailingNoi.months,
    lastMonth: trailingNoi.lastMonth ?? null,
    noiMonthly: trailingNoi.monthlyAvg,
    oneTimeRepairs: trailingNoi.oneTimeRepairs ?? 0,
    pitiMonthly: piti,
    // A loan missing an escrow figure (or rate) means some of tax/insurance
    // or P&I isn't being subtracted, so cash flow is overstated.
    pitiPartial: hasLoan && !pitiComplete,
  };
}

export function monthlyPrincipalAndInterest(loan: typeof loans.$inferSelect | undefined): { value: number; known: boolean } {
  if (!loan || !loan.currentBalance) return { value: 0, known: true };
  if (loan.rate === null || loan.rate === undefined) {
    return { value: 0, known: false };
  }
  // Interest-only loans (typically short-term hard money/bridge loans) pay
  // interest on the loan amount each month with no principal amortization
  // — running the standard amortization formula against a short term_months
  // here would compute a payment that pays off the entire principal within
  // that term (e.g. 9 months), producing a monthly figure many times too
  // high. Interest is computed off originalAmount (matching how lenders
  // typically quote it on the term sheet — including any undrawn
  // construction/rehab holdback — rather than currentBalance, which may be
  // lower while a holdback sits undrawn).
  if (loan.interestOnly) {
    const base = loan.originalAmount ?? loan.currentBalance;
    return { value: base * (loan.rate / 12), known: true };
  }
  if (!loan.originalAmount || !loan.termMonths) {
    return { value: 0, known: false };
  }
  const n = loan.termMonths;
  const r = loan.rate / 12;
  const value = r === 0 ? loan.originalAmount / n : (loan.originalAmount * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  return { value, known: true };
}

// ---------- Anomaly flags — catch "this number is obviously wrong or the
// inputs behind it are incomplete" before a person has to notice it on the
// dashboard. Two classes: (1) a key input needed for a calc is missing even
// though the calc partially ran (e.g. a loan has a balance but no rate), and
// (2) a computed value is outside any plausible real-world range for a
// residential/small-multifamily rental, which usually means a data-entry
// mistake (wrong units, wrong term, typo) rather than a truly extreme deal.
// These thresholds are deliberately generous — the goal is to catch clear
// mistakes (like a $20k/mo PITI on a $180k loan), not to flag every
// slightly-unusual property.
export type MetricWarning = { field: string; message: string };

export function computeMetricWarnings(opts: {
  property: typeof properties.$inferSelect;
  loan: typeof loans.$inferSelect | undefined;
  metrics: PropertyMetrics;
}): MetricWarning[] {
  const { property, loan, metrics } = opts;
  const warnings: MetricWarning[] = [];

  // A loan that's actually funded (has a balance) but is missing the rate
  // needed to compute a real payment — PITI/DSCR silently show partial.
  const pAndI = monthlyPrincipalAndInterest(loan);
  if (loan?.currentBalance && !pAndI.known) {
    warnings.push({ field: "piti", message: "Loan has a balance but is missing rate/term — monthly PITI is incomplete." });
  }

  // Monthly P&I that would pay off the entire loan in under ~12 months is
  // almost never a real conventional/DSCR payment — it means the loan's
  // term_months is being amortized when it shouldn't be (e.g. a short-term
  // bridge/hard-money loan missing its interestOnly flag), or the term is
  // just wrong.
  if (pAndI.known && loan?.originalAmount && pAndI.value * 12 > loan.originalAmount) {
    warnings.push({ field: "piti", message: `Monthly P&I ($${Math.round(pAndI.value).toLocaleString()}) would pay off the loan in under a year — check term_months/interestOnly on this loan.` });
  }

  // A closed loan (has an original amount, i.e. it's a real financed
  // purchase) with no current balance recorded is indistinguishable from a
  // cash purchase on every downstream calc (equity, leverage, DSCR) — this
  // is exactly the 615 Cherry St bug: it silently showed full equity.
  if (loan?.originalAmount && (loan.currentBalance === null || loan.currentBalance === undefined)) {
    warnings.push({ field: "debt", message: "Loan has an original amount but no current balance — equity/leverage will show as debt-free, which is likely wrong." });
  }

  if (metrics.dscr !== null && (metrics.dscr < -5 || metrics.dscr > 10)) {
    warnings.push({ field: "dscr", message: `DSCR (${metrics.dscr.toFixed(2)}) is outside a plausible range — check NOI and debt service inputs.` });
  }
  if (metrics.cashOnCash !== null && (metrics.cashOnCash < -1 || metrics.cashOnCash > 2)) {
    warnings.push({ field: "cashOnCash", message: `Cash-on-cash (${(metrics.cashOnCash * 100).toFixed(0)}%) is outside a plausible range — check NOI, debt service, and cash-invested inputs.` });
  }
  if (metrics.capRate !== null && (metrics.capRate < -0.5 || metrics.capRate > 0.5)) {
    warnings.push({ field: "capRate", message: `Cap rate (${(metrics.capRate * 100).toFixed(0)}%) is outside a plausible range — check NOI and value inputs.` });
  }
  if (metrics.leveragePct !== null && metrics.leveragePct > 1.5) {
    warnings.push({ field: "leverage", message: `Leverage (${(metrics.leveragePct * 100).toFixed(0)}% LTV) is far above 100% — check current_est_value and loan balance.` });
  }
  if (property.currentEstValue && property.purchasePrice && property.currentEstValue > property.purchasePrice * 5) {
    warnings.push({ field: "value", message: "Current value is more than 5x purchase price — check for a units/typo error." });
  }

  return warnings;
}

// ---------- Property-level performance metrics ----------
//
// cap rate = annualized NOI / current value
// DSCR = annualized NOI / annual debt service (P&I + escrows; null if PITI unknown)
// cash-on-cash = annualized (NOI - debt service) / equity invested to date
//   (purchase price + rehab spent, a practical stand-in for "cash in" since
//   most properties here don't have a clean all-in cash-invested figure yet)
// appreciation = current value / purchase price - 1
// Alongside the metrics themselves, this carries the intermediate figures
// each one was built from (annualized NOI, the value/debt-service/cash
// figures used as denominators) — so a caller can show "here's exactly
// what was plugged in" instead of just the final number.
export type PropertyMetrics = {
  noiMonthlyAvg: number | null;
  noiMonths: number;
  noiIsProjected: boolean;
  opexMonthlyAvg: number | null;
  annualNoi: number | null;
  capRate: number | null;
  capRateValue: number | null; // the denominator actually used (current value, or ARV when NOI is projected)
  capRateValueIsArv: boolean;
  annualDebtService: number | null;
  dscr: number | null;
  cashOnCash: number | null;
  cashInvested: number;
  appreciationPct: number | null;
  leveragePct: number | null; // debt / current value (loan-to-value)
};

export function computePropertyMetrics(opts: {
  property: typeof properties.$inferSelect;
  loan: typeof loans.$inferSelect | undefined;
  noi: NoiResult | undefined;
  underwriting?: typeof underwritingModels.$inferSelect | undefined;
}): PropertyMetrics {
  const { property, loan, noi, underwriting } = opts;

  let noiMonthlyAvg = noi?.monthlyAvg ?? null;
  let noiIsProjected = false;
  // No actual PM statement activity on file yet — usually because the
  // property hasn't closed or hasn't been rented yet (e.g. still under
  // contract, or mid-rehab like 110-112 S. Buckeye). Fall back to a
  // projected NOI from the VARE underwriting model instead of showing a
  // blank cap rate: projected rent, less vacancy, repairs, and PM fee —
  // capex is excluded here too, matching how actual NOI treats it. This
  // doesn't yet account for property tax/insurance, since those aren't
  // finalized until financing closes.
  if (noiMonthlyAvg === null && underwriting?.projectedMonthlyRent) {
    const rent = underwriting.projectedMonthlyRent;
    const drag = (underwriting.vacancyPct ?? 0) + (underwriting.repairPct ?? 0) + (underwriting.pmFeePct ?? 0);
    noiMonthlyAvg = rent * (1 - drag);
    noiIsProjected = true;
  }

  const annualNoi = noiMonthlyAvg !== null ? noiMonthlyAvg * 12 : null;
  const actualValue = property.currentEstValue ?? null;
  // Only reach for the underwriting model's ARV as a stand-in "value" when
  // the NOI itself is also projected — otherwise a real cap rate would end
  // up dividing actual NOI by a hypothetical post-rehab value.
  const value = actualValue ?? (noiIsProjected ? underwriting?.arv ?? null : null);

  const capRate = annualNoi !== null && value ? annualNoi / value : null;

  const pAndI = monthlyPrincipalAndInterest(loan);
  const annualDebtService = pAndI.known
    ? (pAndI.value + (loan?.monthlyTaxEscrow ?? 0) + (loan?.monthlyInsuranceEscrow ?? 0)) * 12
    : null;
  const dscr = annualNoi !== null && annualDebtService ? annualNoi / annualDebtService : null;

  const cashInvested = (property.purchasePrice ?? 0) + (property.rehabSpentToDate ?? 0);
  const cashOnCash = annualNoi !== null && annualDebtService !== null && cashInvested > 0
    ? (annualNoi - annualDebtService) / cashInvested
    : null;

  // Appreciation always compares against the real current-value estimate,
  // never the projected ARV fallback above — that's a hoped-for post-rehab
  // value, not evidence of appreciation that's actually happened yet.
  const appreciationPct = property.purchasePrice && actualValue
    ? actualValue / property.purchasePrice - 1
    : null;

  // Loan-to-value, using the real current value only (never the ARV
  // fallback) — same denominator convention as appreciation and the
  // property page's equity figure.
  const leveragePct = actualValue && actualValue > 0
    ? (loan?.currentBalance ?? 0) / actualValue
    : null;

  return {
    noiMonthlyAvg,
    noiMonths: noi?.months ?? 0,
    noiIsProjected,
    opexMonthlyAvg: noi?.opexMonthlyAvg ?? null,
    annualNoi,
    capRate,
    capRateValue: value,
    capRateValueIsArv: noiIsProjected && actualValue === null && value !== null,
    annualDebtService,
    dscr,
    cashOnCash,
    cashInvested,
    appreciationPct,
    leveragePct,
  };
}

// ---------- Entity ownership splits (B2 Partners 50/50, etc.) ----------

export async function getCurrentOwnershipsByEntity(): Promise<Record<string, { ownerId: string; ownerName: string; percent: number; isHousehold: boolean }[]>> {
  const rows = await db
    .select({
      entityId: entityOwnerships.entityId,
      ownerId: entityOwnerships.ownerId,
      ownerName: owners.name,
      percent: entityOwnerships.percent,
      isHousehold: owners.isHousehold,
      endDate: entityOwnerships.endDate,
    })
    .from(entityOwnerships)
    .innerJoin(owners, eq(entityOwnerships.ownerId, owners.id));

  const result: Record<string, { ownerId: string; ownerName: string; percent: number; isHousehold: boolean }[]> = {};
  for (const r of rows) {
    if (r.endDate) continue;
    (result[r.entityId] ??= []).push({ ownerId: r.ownerId, ownerName: r.ownerName, percent: r.percent, isHousehold: r.isHousehold });
  }
  return result;
}

// The household's (Patrick & Gina's) ownership % of a given entity — 100%
// for every entity except B2 Partners LLC, where Mike Bogan holds the
// other 50%. Looked up from entity_ownerships/owners.is_household rather
// than hardcoded, so it stays correct if the split ever changes. An entity
// with no ownership rows on file at all (shouldn't normally happen, but
// "Personal" has none since it's inherently 100% Patrick & Gina, not held
// through an LLC with recorded partners) defaults to 100%.
export async function getHouseholdPctByEntity(): Promise<Record<string, number>> {
  const byEntity = await getCurrentOwnershipsByEntity();
  const result: Record<string, number> = {};
  for (const [entityId, ownerships] of Object.entries(byEntity)) {
    const household = ownerships.find((o) => o.isHousehold);
    result[entityId] = household ? household.percent : 100;
  }
  return result;
}

export async function getEntityByName(name: string) {
  const [e] = await db.select().from(entities).where(eq(entities.name, name));
  return e;
}

// Shared hover-explainer text for every metric shown as a MetricTile, so
// the wording stays identical wherever a metric appears (main dashboard,
// property page, LLC Performance, etc.) instead of drifting between pages.
export const METRIC_TOOLTIPS = {
  value: "Current estimated property value, from the most recent appraisal, Zillow estimate, or other source on file.",
  debt: "Outstanding loan balance as of the most recent mortgage statement on file. Blank means the property was bought in cash.",
  equity: "Value minus debt.",
  debtEquity: "Outstanding loan balance, equity (value minus debt), and leverage (loan-to-value) — the mortgage statement and current value together in one place. Blank debt means the property was bought in cash.",
  leverage: "Loan-to-value — outstanding debt as a percentage of current value. Higher means more of the property is financed.",
  monthlyRent: "Current monthly rent. Prefers the most recent PM statement rent transaction; falls back to the active lease (\"lease\"), then a VARE underwriting projection (\"est.\") when neither exists yet.",
  monthlyPiti: "Principal, Interest, Taxes & Insurance — the full monthly mortgage payment including escrowed tax and insurance. \"Partial\" means the loan's rate, term, original amount, or escrow figures aren't fully entered yet.",
  noi: "Net Operating Income per month — actual rental income minus operating expenses, from PM statement data, averaged over the months on file since the property was placed in service (excludes capital improvements, owner draws/contributions, and any pre-rental rehab months). When there's no PM statement history yet — not closed, or not rented — this is projected instead, from the VARE underwriting's rent, vacancy, repair, and PM-fee assumptions.",
  opex: "Average monthly operating expenses from PM statement data — repairs, PM fee, utilities, etc. (excludes capital improvements and debt service), averaged over the months on file since the property was placed in service.",
  capRate: "Capitalization Rate — annualized NOI ÷ current value. The standard way to compare a property's return independent of how it's financed. Projected (using the VARE underwriting's ARV as value) when there's no actual NOI yet.",
  cashOnCash: "Annualized (NOI − annual debt service) ÷ cash invested (purchase price + rehab spent to date). Measures return on the actual cash put in, unlike cap rate. Projected when there's no actual NOI yet.",
  dscr: "Debt Service Coverage Ratio — annualized NOI ÷ annual PITI. Above 1.0 means rental income covers the mortgage payment; lenders typically want 1.2+. Projected when there's no actual NOI yet.",
  appreciation: "Change in estimated value since purchase, as a percentage of the original purchase price.",
  purchased: "Purchase price and closing date.",
  netCashFlow: "Net Cash Flow — what's left each month after operating expenses AND the mortgage: NOI (rent minus PM-statement expenses) minus the full monthly PITI payment (principal, interest, and escrowed property tax and insurance, which the PM statements don't include). Averaged over the most recent 12 months of PM statements (fewer if the property hasn't been in service a year; needs at least 6 full months, and the partial move-in month is skipped). Big one-time repairs (any single repair of $1,000+) are treated as capital work and shown separately, not counted; routine repairs are counted. Owner draws/contributions are excluded. Uses today's loan payment, so a recent refi counts going forward.",
} as const;
