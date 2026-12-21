import { db } from "@/db/client";
import {
  properties, propertyOwnerships, entities, loans, propertyPmAssignments,
  propertyManagers, underwritingModels, units, leases,
} from "@/db/schema";
import { isNull } from "drizzle-orm";
import Link from "next/link";
import { PageHeader } from "@/components/PageNav";
import {
  getCurrentRentByProperty, getNoiByProperty, getTrailingNoiByProperty, computePropertyMetrics, computeNetCashFlow,
  monthlyPrincipalAndInterest, getHouseholdPctByEntity, resolveCurrentRent, computeMetricWarnings,
  METRIC_TOOLTIPS, MIN_NCF_MONTHS, type PropertyMetrics, type NetCashFlow,
} from "@/lib/metrics";

export const dynamic = "force-dynamic";

type PortfolioRowBase = { entity?: { id: string }; netCashFlow: NetCashFlow };

async function getPortfolio() {
  const allProperties = await db.select().from(properties);
  const currentOwnerships = await db
    .select()
    .from(propertyOwnerships)
    .where(isNull(propertyOwnerships.endDate));
  const allEntities = await db.select().from(entities);
  const allLoans = await db.select().from(loans);
  const currentPmAssignments = await db
    .select()
    .from(propertyPmAssignments)
    .where(isNull(propertyPmAssignments.endDate));
  const allPms = await db.select().from(propertyManagers);
  const allUnderwriting = await db.select().from(underwritingModels);
  const allUnits = await db.select().from(units);
  const allLeases = await db.select().from(leases);
  const pmRentByProperty = await getCurrentRentByProperty();
  const noiByProperty = await getNoiByProperty();
  const trailingNoiByProperty = await getTrailingNoiByProperty(12);

  const entityById = Object.fromEntries(allEntities.map((e) => [e.id, e]));
  const pmById = Object.fromEntries(allPms.map((p) => [p.id, p]));

  // Current monthly rent per property = sum, across its units, of the most
  // recent non-ended lease's rent + pet rent. A unit with no lease on file
  // contributes nothing (not treated as $0 rent — it's a data gap, not a
  // vacancy fact), which is why "current rent" can understate a property
  // that has units without lease documents loaded yet (see HANDOFF.md).
  const leasesByUnit: Record<string, typeof allLeases> = {};
  for (const l of allLeases) {
    (leasesByUnit[l.unitId] ??= []).push(l);
  }
  const currentLeaseForUnit = (unitId: string) => {
    const unitLeases = (leasesByUnit[unitId] ?? []).filter((l) => l.status !== "ended");
    if (unitLeases.length === 0) return undefined;
    // Most recently started lease still on file as current.
    return unitLeases.sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""))[0];
  };

  const rows = allProperties.map((p) => {
    const ownership = currentOwnerships.find((o) => o.propertyId === p.id);
    const entity = ownership ? entityById[ownership.entityId] : undefined;
    const loan = allLoans.find((l) => l.propertyId === p.id);
    const pmAssignment = currentPmAssignments.find((a) => a.propertyId === p.id);
    const pm = pmAssignment ? pmById[pmAssignment.pmId] : undefined;
    const underwriting = allUnderwriting.find((u) => u.propertyId === p.id);
    const debt = loan?.currentBalance ?? 0;
    const value = p.currentEstValue ?? 0;
    const equity = p.status === "personal_residence" || p.status === "under_contract" ? null : value - debt;

    const propertyUnits = allUnits.filter((u) => u.propertyId === p.id);
    const doorCount = Math.max(propertyUnits.length, 1); // at least 1 door even if unit records aren't entered yet
    const currentLeases = propertyUnits.map((u) => currentLeaseForUnit(u.id)).filter((l): l is typeof allLeases[number] => !!l);
    const leaseRent = currentLeases.length > 0
      ? currentLeases.reduce((sum, l) => sum + (l.rentAmount ?? 0) + (l.petRent ?? 0), 0)
      : null;
    const mostRecentLeaseStart = currentLeases.length > 0
      ? currentLeases.reduce((max, l) => ((l.startDate ?? "") > max ? (l.startDate ?? "") : max), currentLeases[0].startDate ?? "") || null
      : null;
    // Rent source priority, most-authoritative first: (1) most recent
    // "Rent Income" line item(s) from actual PM statements, unless that
    // statement's period is the same calendar month a current lease
    // started — a move-in rarely lands on the 1st, so that PM figure is
    // almost always a prorated partial-month amount rather than the real
    // monthly rent, and the lease's full rent is used instead in that case
    // (see resolveCurrentRent in src/lib/metrics.ts); (2) the active
    // lease's rent + pet rent; (3) the VARE underwriting projection.
    const pmRent = pmRentByProperty[p.id];
    const { amount: currentRent, source: rentSource } = resolveCurrentRent({
      pmRent, leaseRent, mostRecentLeaseStart, estimateRent: underwriting?.projectedMonthlyRent ?? null,
    });
    const rentIsEstimate = rentSource === "estimate";

    const pAndI = monthlyPrincipalAndInterest(loan);
    const hasAnyPitiInput = (pAndI.known && pAndI.value > 0) || loan?.monthlyTaxEscrow != null || loan?.monthlyInsuranceEscrow != null;
    const monthlyPiti = hasAnyPitiInput
      ? pAndI.value + (loan?.monthlyTaxEscrow ?? 0) + (loan?.monthlyInsuranceEscrow ?? 0)
      : null;
    // "Complete" = P&I is a known number (whether that's a real payment or a
    // genuine $0 for a cash purchase) AND both escrow figures are entered —
    // so the dashboard can be honest about when a PITI figure is partial.
    const pitiComplete = pAndI.known && loan?.monthlyTaxEscrow != null && loan?.monthlyInsuranceEscrow != null;

    const metrics: PropertyMetrics = computePropertyMetrics({ property: p, loan, noi: noiByProperty[p.id], underwriting });
    const warnings = computeMetricWarnings({ property: p, loan, metrics });
    const netCashFlow: NetCashFlow = computeNetCashFlow({
      trailingNoi: trailingNoiByProperty[p.id], monthlyPiti, pitiComplete, hasLoan: !!loan?.currentBalance,
      inService: p.status !== "rehab" && p.status !== "under_contract",
    });

    return { property: p, entity, loan, pm, underwriting, equity, currentRent, rentIsEstimate, rentSource, monthlyPiti, pitiComplete, metrics, warnings, doorCount, netCashFlow };
  });

  // "under_contract" properties are pending acquisitions, not real estate
  // holdings yet — kept out of the portfolio entirely, shown in their own
  // section. Personal residence is excluded from the seed entirely, but
  // this filter stays as a defensive backstop.
  const rentalRows = rows.filter((r) => r.property.status !== "personal_residence" && r.property.status !== "under_contract");
  const pendingRows = rows.filter((r) => r.property.status === "under_contract");

  const totalDoors = rentalRows.reduce((sum, r) => sum + r.doorCount, 0);
  const totalValue = rentalRows.reduce((sum, r) => sum + (r.property.currentEstValue ?? 0), 0);
  const totalDebt = rentalRows.reduce((sum, r) => sum + (r.loan?.currentBalance ?? 0), 0);
  const totalEquity = totalValue - totalDebt;

  // Portfolio totals above are 100% of every property regardless of who
  // owns what — accurate for "how big is the whole portfolio" but not the
  // same as what Patrick & Gina actually own, since B2 Partners LLC is
  // split 50/50 with Mike Bogan. This weights each property's value/debt by
  // the household's actual ownership % of its entity (from
  // entity_ownerships, not hardcoded — 100% everywhere except B2 Partners).
  const householdPctByEntity = await getHouseholdPctByEntity();
  const householdValue = rentalRows.reduce((sum, r) => {
    const pct = r.entity ? (householdPctByEntity[r.entity.id] ?? 100) : 100;
    return sum + (r.property.currentEstValue ?? 0) * (pct / 100);
  }, 0);
  const householdDebt = rentalRows.reduce((sum, r) => {
    const pct = r.entity ? (householdPctByEntity[r.entity.id] ?? 100) : 100;
    return sum + (r.loan?.currentBalance ?? 0) * (pct / 100);
  }, 0);
  const householdEquity = householdValue - householdDebt;

  // Net cash flow rollup — only properties with enough PM statement history
  // (see computeNetCashFlow). Everything else is counted and named so the
  // total never silently implies it covers the whole portfolio.
  const ncfRows = rentalRows.filter((r) => r.netCashFlow.status === "ok");
  const ncfMonthly = (r: PortfolioRowBase) => (r.netCashFlow.status === "ok" ? r.netCashFlow.monthly : 0);
  const totalNcfMonthly = ncfRows.reduce((sum, r) => sum + ncfMonthly(r), 0);
  const householdNcfMonthly = ncfRows.reduce((sum, r) => {
    const pct = r.entity ? (householdPctByEntity[r.entity.id] ?? 100) : 100;
    return sum + ncfMonthly(r) * (pct / 100);
  }, 0);
  const ncfExcluded = rentalRows.filter((r) => r.netCashFlow.status !== "ok");
  const ncfAnyPartial = ncfRows.some((r) => r.netCashFlow.status === "ok" && r.netCashFlow.pitiPartial);
  const ncfAnyAnnualized = ncfRows.some((r) => r.netCashFlow.status === "ok" && r.netCashFlow.months < 12);

  return {
    rows, rentalRows, pendingRows, totalDoors, totalValue, totalDebt, totalEquity, householdValue, householdDebt, householdEquity,
    totalNcfMonthly, householdNcfMonthly, ncfIncludedCount: ncfRows.length, ncfExcluded, ncfAnyPartial, ncfAnyAnnualized,
  };
}

// ---------- Properties table sorting (server-rendered via ?sort=&dir=,
// no client JS needed — clicking a header just navigates with new query
// params). Defaults to acquisition date, most recent first.
type PortfolioRow = Awaited<ReturnType<typeof getPortfolio>>["rentalRows"][number];
const SORT_KEYS = ["address", "entity", "status", "pm", "purchased", "value", "debt", "equity", "rent", "piti", "ncf"] as const;
type SortKey = typeof SORT_KEYS[number];
type SortDir = "asc" | "desc";
const DEFAULT_SORT: SortKey = "purchased";
const DEFAULT_DIR: SortDir = "asc";

function sortValue(row: PortfolioRow, key: SortKey): string | number {
  switch (key) {
    case "address": return row.property.address;
    case "entity": return row.entity?.name ?? "";
    case "status": return row.property.status;
    case "pm": return row.pm?.name ?? "";
    case "purchased": return row.property.purchaseDate ?? "";
    case "value": return row.property.currentEstValue ?? -Infinity;
    case "debt": return row.loan?.currentBalance ?? -Infinity;
    case "equity": return row.equity ?? -Infinity;
    case "rent": return row.currentRent ?? -Infinity;
    case "piti": return row.monthlyPiti ?? -Infinity;
    case "ncf": return row.netCashFlow.status === "ok" ? row.netCashFlow.monthly : -Infinity;
  }
}

function sortRows(rows: PortfolioRow[], key: SortKey, dir: SortDir): PortfolioRow[] {
  const sorted = [...rows].sort((a, b) => {
    const av = sortValue(a, key);
    const bv = sortValue(b, key);
    const cmp = typeof av === "string" && typeof bv === "string" ? av.localeCompare(bv) : (av as number) - (bv as number);
    return cmp;
  });
  return dir === "desc" ? sorted.reverse() : sorted;
}

function SortableHeader({
  label, sortKey: key, currentSort, currentDir, align, title,
}: {
  label: string;
  sortKey: SortKey;
  currentSort: SortKey;
  currentDir: SortDir;
  align?: "right";
  title?: string;
}) {
  const active = currentSort === key;
  const nextDir: SortDir = active && currentDir === "asc" ? "desc" : "asc";
  return (
    <th className={`px-4 py-2 ${align === "right" ? "text-right" : ""}`} title={title}>
      <Link
        href={`/?sort=${key}&dir=${nextDir}`}
        className={`inline-flex items-center gap-1 hover:text-zinc-900 ${active ? "text-zinc-900" : ""}`}
      >
        {label}
        {active && <span className="text-[10px]">{currentDir === "asc" ? "▲" : "▼"}</span>}
      </Link>
    </th>
  );
}

function fmt(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function monthLabel(ym: string | null | undefined) {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

function cashFlowClass(n: number) {
  return n < 0 ? "text-red-700" : "text-emerald-700";
}

const statusLabel: Record<string, string> = {
  under_contract: "Under Contract",
  rehab: "Rehab",
  leased: "Leased",
  vacant: "Vacant",
  personal_residence: "Personal Residence",
  sold: "Sold",
};

const statusColor: Record<string, string> = {
  under_contract: "bg-amber-100 text-amber-800",
  rehab: "bg-orange-100 text-orange-800",
  leased: "bg-emerald-100 text-emerald-800",
  vacant: "bg-zinc-100 text-zinc-700",
  personal_residence: "bg-sky-100 text-sky-800",
  sold: "bg-zinc-200 text-zinc-600",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ sort?: string; dir?: string }> }) {
  const sp = await searchParams;
  const sortKey: SortKey = (SORT_KEYS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as SortKey) : DEFAULT_SORT;
  const sortDir: SortDir = sp.dir === "asc" || sp.dir === "desc" ? sp.dir : DEFAULT_DIR;

  const {
    rentalRows, pendingRows, totalDoors, totalValue, totalDebt, totalEquity, householdValue, householdDebt, householdEquity,
    totalNcfMonthly, householdNcfMonthly, ncfIncludedCount, ncfExcluded, ncfAnyPartial, ncfAnyAnnualized,
  } = await getPortfolio();
  const ncfLatestMonth = rentalRows.reduce<string | null>(
    (max, r) => (r.netCashFlow.status === "ok" && r.netCashFlow.lastMonth && (!max || r.netCashFlow.lastMonth > max) ? r.netCashFlow.lastMonth : max),
    null,
  );
  const ncfFootnote = [
    `Based on ${ncfIncludedCount} of ${rentalRows.length} properties, using PM statements through ${monthLabel(ncfLatestMonth) || "—"}`,
    ncfExcluded.length > 0
      ? `; not counted yet: ${ncfExcluded.map((r) => `${r.property.address} (${
        r.netCashFlow.status === "insufficient_history"
          ? `only ${r.netCashFlow.months} full mo since placed in service, need ${MIN_NCF_MONTHS}`
          : r.netCashFlow.status === "not_in_service" ? "still in rehab" : "no PM statements"
      })`).join(", ")}`
      : "",
    ".",
    ncfAnyAnnualized ? " Properties with less than a year of statements are annualized from what's on file." : "",
    ncfAnyPartial ? " ⚠ Some loans are missing an escrow figure, so those properties' cash flow is overstated (see flagged rows)." : "",
  ].join("");
  const sortedRentalRows = sortRows(rentalRows, sortKey, sortDir);
  const hasOutsidePartner = Math.round(householdEquity) !== Math.round(totalEquity);

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <PageHeader title="REPP" subtitle="Real Estate Portfolio Performance" />

      <main className="mx-auto max-w-6xl px-6 py-8 space-y-10">
        {/* Rollup — whole-portfolio totals (100% of every property) */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">Total Portfolio (100%)</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Rental Properties</div>
              <div className="mt-1 text-2xl font-semibold">{rentalRows.length}</div>
              <div className="text-xs font-normal text-zinc-400">{totalDoors} door{totalDoors === 1 ? "" : "s"}</div>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Est. Portfolio Value</div>
              <div className="mt-1 text-2xl font-semibold">{fmt(totalValue)}</div>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Total Debt</div>
              <div className="mt-1 text-2xl font-semibold">{fmt(totalDebt)}</div>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Portfolio Equity</div>
              <div className="mt-1 text-2xl font-semibold text-emerald-700">{fmt(totalEquity)}</div>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-white p-4" title={METRIC_TOOLTIPS.netCashFlow}>
              <div className="text-xs uppercase tracking-wide text-zinc-500">Net Cash Flow (12 mo)</div>
              <div className={`mt-1 text-2xl font-semibold ${cashFlowClass(totalNcfMonthly)}`}>{fmt(totalNcfMonthly * 12)}</div>
              <div className="text-xs font-normal text-zinc-400">{fmt(totalNcfMonthly)}/mo avg</div>
            </div>
          </div>
          <p className="mt-2 text-xs text-zinc-500">Net cash flow = rent minus routine operating expenses minus the full mortgage payment (PITI). Big one-time repairs ($1,000+ each) are left out and listed per property. {ncfFootnote}</p>
        </section>

        {/* Household share — same totals, weighted by Patrick & Gina's actual
            ownership % of each entity (100% everywhere except B2 Partners
            LLC, split 50/50 with Mike Bogan). This is the number that
            answers "what do we actually own," as distinct from the
            whole-portfolio totals above. */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-emerald-700">Patrick &amp; Gina&apos;s Share</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Value</div>
              <div className="mt-1 text-2xl font-semibold">{fmt(householdValue)}</div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Debt</div>
              <div className="mt-1 text-2xl font-semibold">{fmt(householdDebt)}</div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">Equity</div>
              <div className="mt-1 text-2xl font-semibold text-emerald-700">{fmt(householdEquity)}</div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4" title={METRIC_TOOLTIPS.netCashFlow}>
              <div className="text-xs uppercase tracking-wide text-zinc-500">Net Cash Flow (12 mo)</div>
              <div className={`mt-1 text-2xl font-semibold ${cashFlowClass(householdNcfMonthly)}`}>{fmt(householdNcfMonthly * 12)}</div>
              <div className="text-xs font-normal text-zinc-400">{fmt(householdNcfMonthly)}/mo avg</div>
            </div>
          </div>
          {hasOutsidePartner && (
            <p className="mt-2 text-sm text-zinc-500">
              Differs from the portfolio totals above because B2 Partners LLC is split 50/50 with Mike Bogan — this row backs that 50% out. See <a href="/b2-partners" className="underline">B2 Partners</a> for the full breakdown.
            </p>
          )}
        </section>

        {/* Properties */}
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">
            Properties
            {rentalRows.some((r) => r.warnings.length > 0) && (
              <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium normal-case tracking-normal text-amber-800">
                ⚠ {rentalRows.filter((r) => r.warnings.length > 0).length} flagged
              </span>
            )}
          </h2>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <SortableHeader label="Address" sortKey="address" currentSort={sortKey} currentDir={sortDir} />
                  <SortableHeader label="Entity" sortKey="entity" currentSort={sortKey} currentDir={sortDir} />
                  <SortableHeader label="Status" sortKey="status" currentSort={sortKey} currentDir={sortDir} />
                  <SortableHeader label="PM" sortKey="pm" currentSort={sortKey} currentDir={sortDir} />
                  <SortableHeader label="Purchased" sortKey="purchased" currentSort={sortKey} currentDir={sortDir} title={METRIC_TOOLTIPS.purchased} />
                  <SortableHeader label="Value" sortKey="value" currentSort={sortKey} currentDir={sortDir} align="right" title={METRIC_TOOLTIPS.value} />
                  <SortableHeader label="Debt" sortKey="debt" currentSort={sortKey} currentDir={sortDir} align="right" title={METRIC_TOOLTIPS.debt} />
                  <SortableHeader label="Equity" sortKey="equity" currentSort={sortKey} currentDir={sortDir} align="right" title={METRIC_TOOLTIPS.equity} />
                  <SortableHeader label="Monthly Rent" sortKey="rent" currentSort={sortKey} currentDir={sortDir} align="right" title={METRIC_TOOLTIPS.monthlyRent} />
                  <SortableHeader label="Monthly PITI" sortKey="piti" currentSort={sortKey} currentDir={sortDir} align="right" title={METRIC_TOOLTIPS.monthlyPiti} />
                  <SortableHeader label="Net Cash Flow" sortKey="ncf" currentSort={sortKey} currentDir={sortDir} align="right" title={METRIC_TOOLTIPS.netCashFlow} />
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {sortedRentalRows.map(({ property, entity, loan, pm, equity, currentRent, rentSource, monthlyPiti, pitiComplete, netCashFlow, warnings }) => (
                  <Link key={property.id} href={`/property/${property.id}`} className="table-row hover:bg-zinc-50">
                    <td className="px-4 py-2 font-medium">
                      {warnings.length > 0 && (
                        <span title={warnings.map((w) => w.message).join(" ")} className="mr-1 text-amber-500">⚠</span>
                      )}
                      {property.address}
                      <div className="text-xs text-zinc-400">{property.propertyType}</div>
                    </td>
                    <td className="px-4 py-2 text-zinc-600">{entity?.name ?? "—"}</td>
                    <td className="px-4 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusColor[property.status] ?? "bg-zinc-100 text-zinc-700"}`}>
                        {statusLabel[property.status] ?? property.status}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-zinc-600">{pm?.name ?? "None"}</td>
                    <td className="px-4 py-2 text-zinc-600">
                      {fmt(property.purchasePrice)}
                      <div className="text-xs font-normal text-zinc-400">{property.purchaseDate ?? "—"}</div>
                    </td>
                    <td className="px-4 py-2 text-right">
                      {fmt(property.currentEstValue)}
                      {property.currentValueAsOf ? (
                        <div className="text-xs font-normal text-zinc-400">as of {property.currentValueAsOf}</div>
                      ) : property.currentValueSource ? (
                        <div className="text-xs font-normal text-zinc-400">{property.currentValueSource}</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-2 text-right">{fmt(loan?.currentBalance)}</td>
                    <td className="px-4 py-2 text-right font-medium text-emerald-700">{fmt(equity)}</td>
                    <td className="px-4 py-2 text-right">
                      {fmt(currentRent)}
                      {rentSource === "estimate" && <div className="text-xs font-normal text-amber-600">est.</div>}
                      {rentSource === "lease" && <div className="text-xs font-normal text-zinc-400">lease</div>}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {loan?.currentBalance ? fmt(monthlyPiti) : <span className="text-zinc-400">no loan</span>}
                      {loan?.currentBalance && !pitiComplete && monthlyPiti !== null && <div className="text-xs font-normal text-amber-600">partial</div>}
                    </td>
                    <td className="px-4 py-2 text-right">
                      {netCashFlow.status === "ok" ? (
                        <>
                          <span className={`font-medium ${cashFlowClass(netCashFlow.monthly)}`}>{fmt(netCashFlow.monthly)}/mo</span>
                          <div className="text-xs font-normal text-zinc-400">
                            {fmt(netCashFlow.annual)} / yr{netCashFlow.months < 12 ? ` · ${netCashFlow.months} mo data` : ""}
                          </div>
                          {netCashFlow.oneTimeRepairs >= 1 && (
                            <div className="text-xs font-normal text-zinc-400">excl. {fmt(netCashFlow.oneTimeRepairs)} big repairs</div>
                          )}
                          {netCashFlow.pitiPartial && <div className="text-xs font-normal text-amber-600">PITI partial</div>}
                        </>
                      ) : netCashFlow.status === "insufficient_history" ? (
                        <span className="text-xs text-zinc-400">{netCashFlow.months} mo data, need {MIN_NCF_MONTHS}</span>
                      ) : netCashFlow.status === "not_in_service" ? (
                        <span className="text-xs text-zinc-400">in rehab</span>
                      ) : (
                        <span className="text-xs text-zinc-400">no PM statements</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right text-zinc-300">&rsaquo;</td>
                  </Link>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Pending acquisitions — not real estate holdings yet, kept separate from the portfolio */}
        {pendingRows.length > 0 && (
          <section>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">Pending Acquisitions</h2>
            <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                  <tr>
                    <th className="px-4 py-2">Address</th>
                    <th className="px-4 py-2">Will Belong To</th>
                    <th className="px-4 py-2">Target Close</th>
                    <th className="px-4 py-2 text-right">Purchase Price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {pendingRows.map(({ property, entity }) => (
                    <tr key={property.id}>
                      <td className="px-4 py-2 font-medium">
                        {property.address}
                        <div className="text-xs text-zinc-400">{property.propertyType}</div>
                      </td>
                      <td className="px-4 py-2 text-zinc-600">{entity?.name ?? "—"}</td>
                      <td className="px-4 py-2 text-zinc-600">{property.targetCloseDate ?? "—"}</td>
                      <td className="px-4 py-2 text-right">{fmt(property.purchasePrice)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
