import { db } from "@/db/client";
import {
  properties, propertyOwnerships, entities, loans, propertyPmAssignments,
  propertyManagers, underwritingModels, units, leases,
} from "@/db/schema";
import { isNull } from "drizzle-orm";
import {
  getCurrentRentByProperty, getNoiByProperty, getTrailingNoiByProperty, computePropertyMetrics, computeNetCashFlow,
  monthlyPrincipalAndInterest, getHouseholdPctByEntity, resolveCurrentRent, computeMetricWarnings,
  type PropertyMetrics, type NetCashFlow,
} from "@/lib/metrics";

// Everything the main dashboard shows, computed in one place so other
// views (e.g. the advisor report at /report) use exactly the same numbers.
// Moved here unchanged from src/app/page.tsx.

type PortfolioRowBase = { entity?: { id: string }; netCashFlow: NetCashFlow };

export async function getPortfolio() {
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
    totalNcfMonthly, householdNcfMonthly, ncfIncludedCount: ncfRows.length, ncfExcluded, ncfAnyPartial, ncfAnyAnnualized, householdPctByEntity,
  };
}

export type Portfolio = Awaited<ReturnType<typeof getPortfolio>>;
export type PortfolioRow = Portfolio["rentalRows"][number];
