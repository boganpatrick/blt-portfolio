import { PageHeader } from "@/components/PageNav";
import { PrintButton } from "@/components/PrintButton";
import { getPortfolio, type PortfolioRow } from "@/lib/portfolio";
import { getCurrentOwnershipsByEntity, MIN_NCF_MONTHS } from "@/lib/metrics";
import { B2_REFI_DISTRIBUTIONS, householdPayout } from "@/lib/b2-refi-distributions";

export const dynamic = "force-dynamic";

// Advisor report: the dashboard's numbers, seen only through Patrick &
// Gina's ownership (combined as one owner), laid out as a clean, printable
// summary for their annual financial-advisor check-in. Every figure comes
// from getPortfolio() — the same calculation the main dashboard uses — so
// the two can never disagree. B2 Partners LLC properties count at the
// household's 50%, and the split is spelled out wherever it matters.

function fmt(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

function pct(n: number | null | undefined, digits = 0) {
  if (n === null || n === undefined || !isFinite(n)) return "—";
  return `${(n * 100).toFixed(digits)}%`;
}

function longDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function shortDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d ?? 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

function monthLabel(ym: string | null | undefined) {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

// Loan maturity = origination + term. Only shown when both are on file.
function maturity(origination: string | null | undefined, termMonths: number | null | undefined) {
  if (!origination || !termMonths) return null;
  const [y, m] = origination.split("-").map(Number);
  const total = (m - 1) + termMonths;
  return `${y + Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}

function cashClass(n: number) {
  return n < 0 ? "text-red-700" : "text-emerald-700";
}

function Stat({ label, value, sub, valueClass }: { label: string; value: string; sub?: string; valueClass?: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4 break-inside-avoid print:p-3">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-1 text-2xl font-semibold ${valueClass ?? ""}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

function SectionTitle({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="mb-3 break-after-avoid">
      <h2 className="text-base font-semibold text-zinc-900">{children}</h2>
      {note && <p className="mt-0.5 text-xs text-zinc-500">{note}</p>}
    </div>
  );
}

const statusLabel: Record<string, string> = {
  rehab: "Being renovated",
  leased: "Rented",
  vacant: "Vacant",
};

export default async function AdvisorReport() {
  const portfolio = await getPortfolio();
  const { rentalRows, pendingRows, householdPctByEntity } = portfolio;
  const ownershipsByEntity = await getCurrentOwnershipsByEntity();
  const today = new Date().toISOString().slice(0, 10);

  const ourPct = (r: PortfolioRow) => (r.entity ? (householdPctByEntity[r.entity.id] ?? 100) : 100) / 100;
  const ourNcfMonthly = (r: PortfolioRow) => (r.netCashFlow.status === "ok" ? r.netCashFlow.monthly * ourPct(r) : null);

  const rows = [...rentalRows].sort((a, b) => (a.property.purchaseDate ?? "").localeCompare(b.property.purchaseDate ?? ""));
  const sharedRows = rows.filter((r) => ourPct(r) < 1);
  const ourDoors = rows.reduce((s, r) => s + r.doorCount * ourPct(r), 0);
  const ourValue = portfolio.householdValue;
  const ourDebt = portfolio.householdDebt;
  const ourEquity = portfolio.householdEquity;
  const ourNcf = portfolio.householdNcfMonthly;
  const ourCost = rows.reduce((s, r) => s + ((r.property.purchasePrice ?? 0) + (r.property.rehabSpentToDate ?? 0)) * ourPct(r), 0);
  const ourRent = rows.reduce((s, r) => s + (r.property.status === "leased" ? (r.currentRent ?? 0) * ourPct(r) : 0), 0);
  const ourPiti = rows.reduce((s, r) => s + (r.loan?.currentBalance ? (r.monthlyPiti ?? 0) * ourPct(r) : 0), 0);

  // ---- By LLC, at our share ----
  type EntityRow = {
    id: string; name: string; ourPct: number; partners: string; properties: number; doors: number;
    value: number; debt: number; equity: number; ncfMonthly: number; ncfCounted: number;
  };
  const byEntity = new Map<string, EntityRow>();
  for (const r of rows) {
    const id = r.entity?.id ?? "none";
    const p = ourPct(r);
    if (!byEntity.has(id)) {
      const others = (ownershipsByEntity[id] ?? []).filter((o) => !o.isHousehold);
      byEntity.set(id, {
        id,
        name: r.entity?.name === "Personal" ? "Owned personally" : (r.entity?.name ?? "—"),
        ourPct: p,
        partners: others.map((o) => `${o.ownerName} ${o.percent}%`).join(", "),
        properties: 0, doors: 0, value: 0, debt: 0, equity: 0, ncfMonthly: 0, ncfCounted: 0,
      });
    }
    const e = byEntity.get(id)!;
    e.properties += 1;
    e.doors += r.doorCount;
    e.value += (r.property.currentEstValue ?? 0) * p;
    e.debt += (r.loan?.currentBalance ?? 0) * p;
    e.equity += ((r.property.currentEstValue ?? 0) - (r.loan?.currentBalance ?? 0)) * p;
    const n = ourNcfMonthly(r);
    if (n !== null) { e.ncfMonthly += n; e.ncfCounted += 1; }
  }
  const entityRows = [...byEntity.values()].sort((a, b) => b.equity - a.equity);

  // ---- Loans ----
  const loanRows = rows.filter((r) => r.loan?.currentBalance);

  // ---- Notes ----
  const ncfLatestMonth = rows.reduce<string | null>(
    (max, r) => (r.netCashFlow.status === "ok" && r.netCashFlow.lastMonth && (!max || r.netCashFlow.lastMonth > max) ? r.netCashFlow.lastMonth : max),
    null,
  );
  const rehabRows = rows.filter((r) => r.property.status === "rehab");
  const tooNewRows = rows.filter((r) => r.netCashFlow.status === "insufficient_history");
  const noStatementRows = rows.filter((r) => r.netCashFlow.status === "no_data");
  const pendingDistributions = B2_REFI_DISTRIBUTIONS.filter((d) => d.status !== "paid");
  const shortTermLoans = loanRows.filter((r) => r.loan?.interestOnly || (r.loan?.termMonths ?? 360) <= 60);

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 print:bg-white">
      {/* Landscape so the property and mortgage tables print without wrapping. */}
      <style>{"@page { size: letter landscape; margin: 0.45in; }"}</style>
      <PageHeader title="Advisor Report" subtitle="Patrick & Gina's real estate holdings" />

      <main className="mx-auto max-w-5xl space-y-8 px-6 py-8 print:max-w-none print:space-y-6 print:px-0 print:py-0 print:text-[11px]">
        {/* Title block */}
        <section className="flex items-start justify-between gap-6 border-b border-zinc-300 pb-5">
          <div>
            <div className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Investment Real Estate Summary</div>
            <h1 className="mt-1 text-2xl font-semibold">Patrick Bogan &amp; Gina Rhineberger</h1>
            <p className="mt-1 text-sm text-zinc-600">
              Rental properties we own through our LLCs and personally, as of {longDate(today)}. All figures are our share:
              100% for every LLC except B2 Partners LLC, which we own 50/50 with Mike Bogan.
            </p>
          </div>
          <PrintButton />
        </section>

        {/* At a glance */}
        <section className="break-inside-avoid">
          <SectionTitle>At a glance (our share)</SectionTitle>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-6">
            <Stat label="Net equity" value={fmt(ourEquity)} valueClass="text-emerald-700" sub="estimated value minus loan balances" />
            <Stat label="Estimated value" value={fmt(ourValue)} sub={`${rows.length} properties, ${ourDoors % 1 === 0 ? ourDoors : ourDoors.toFixed(1)} rental units (our share)`} />
            <Stat label="Mortgage debt" value={fmt(ourDebt)} sub={`${pct(ourValue ? ourDebt / ourValue : null)} loan-to-value`} />
            <Stat
              label="Net cash flow (last 12 mo)"
              value={fmt(ourNcf * 12)}
              valueClass={cashClass(ourNcf)}
              sub={`about ${fmt(ourNcf)} a month after all expenses and mortgages`}
            />
            <Stat label="Monthly rent" value={fmt(ourRent)} sub="current rent on rented properties" />
            <Stat label="Total invested" value={fmt(ourCost)} sub="purchase prices plus renovation spending" />
          </div>
        </section>

        {/* By LLC */}
        <section>
          <SectionTitle note="Value, debt and equity are our share of each LLC.">Holdings by LLC</SectionTitle>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-sm print:text-[11px]">
              <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-3 py-2 print:py-1">LLC</th>
                  <th className="px-3 py-2 print:py-1">We own</th>
                  <th className="px-3 py-2 print:py-1 text-right">Properties</th>
                  <th className="px-3 py-2 print:py-1 text-right">Value</th>
                  <th className="px-3 py-2 print:py-1 text-right">Debt</th>
                  <th className="px-3 py-2 print:py-1 text-right">Equity</th>
                  <th className="px-3 py-2 print:py-1 text-right">Net cash flow / yr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {entityRows.map((e) => (
                  <tr key={e.id}>
                    <td className="px-3 py-2 print:py-1 font-medium">{e.name}</td>
                    <td className="px-3 py-2 print:py-1">
                      {Math.round(e.ourPct * 100)}%
                      {e.partners && <div className="text-xs text-zinc-500">{e.partners}</div>}
                    </td>
                    <td className="px-3 py-2 print:py-1 text-right">{e.properties}</td>
                    <td className="px-3 py-2 print:py-1 text-right">{fmt(e.value)}</td>
                    <td className="px-3 py-2 print:py-1 text-right">{fmt(e.debt)}</td>
                    <td className="px-3 py-2 print:py-1 text-right font-medium text-emerald-700">{fmt(e.equity)}</td>
                    <td className="px-3 py-2 print:py-1 text-right">
                      {e.ncfCounted > 0 ? <span className={cashClass(e.ncfMonthly)}>{fmt(e.ncfMonthly * 12)}</span> : <span className="text-zinc-400">not yet</span>}
                      {e.ncfCounted > 0 && e.ncfCounted < e.properties && (
                        <div className="text-xs text-zinc-500">{e.ncfCounted} of {e.properties} counted</div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-zinc-300 font-semibold">
                <tr>
                  <td className="px-3 py-2 print:py-1" colSpan={2}>Total</td>
                  <td className="px-3 py-2 print:py-1 text-right">{rows.length}</td>
                  <td className="px-3 py-2 print:py-1 text-right">{fmt(ourValue)}</td>
                  <td className="px-3 py-2 print:py-1 text-right">{fmt(ourDebt)}</td>
                  <td className="px-3 py-2 print:py-1 text-right text-emerald-700">{fmt(ourEquity)}</td>
                  <td className={`px-3 py-2 print:py-1 text-right ${cashClass(ourNcf)}`}>{fmt(ourNcf * 12)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Property by property */}
        <section className="print:break-before-page">
          <SectionTitle
            note={
              <>
                Value, loan and equity are for the whole property. &ldquo;Our equity&rdquo; and &ldquo;Our net cash flow&rdquo; are our share
                {sharedRows.length > 0 ? `: 50% for the ${sharedRows.length} B2 Partners properties (marked ½), 100% for the rest.` : "."}
              </>
            }
          >
            Property by property
          </SectionTitle>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-sm print:text-[10.5px]">
              <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-3 py-2 print:py-1">Property</th>
                  <th className="px-3 py-2 print:py-1">Bought</th>
                  <th className="px-3 py-2 print:py-1 text-right">Value</th>
                  <th className="px-3 py-2 print:py-1 text-right">Loan</th>
                  <th className="px-3 py-2 print:py-1 text-right">Equity</th>
                  <th className="px-3 py-2 print:py-1 text-right">Our equity</th>
                  <th className="px-3 py-2 print:py-1 text-right">Rent / mo</th>
                  <th className="px-3 py-2 print:py-1 text-right">Mortgage / mo</th>
                  <th className="px-3 py-2 print:py-1 text-right">Our net cash flow / mo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map((r) => {
                  const p = ourPct(r);
                  const equity = (r.property.currentEstValue ?? 0) - (r.loan?.currentBalance ?? 0);
                  const n = ourNcfMonthly(r);
                  return (
                    <tr key={r.property.id} className="break-inside-avoid">
                      <td className="px-3 py-2 print:py-1">
                        <div className="font-medium">
                          {r.property.address}
                          {p < 1 && <span className="ml-1 rounded bg-amber-100 px-1 text-xs font-medium text-amber-800" title="Owned 50% through B2 Partners LLC">½</span>}
                        </div>
                        <div className="text-xs text-zinc-500">
                          {[r.property.city, r.property.propertyType].filter(Boolean).join(" · ")}
                          {r.property.status !== "leased" && ` · ${statusLabel[r.property.status] ?? r.property.status}`}
                          <span className="hidden print:inline"> · {r.entity?.name === "Personal" ? "Owned personally" : r.entity?.name}</span>
                        </div>
                        <div className="text-xs text-zinc-400 print:hidden">{r.entity?.name === "Personal" ? "Owned personally" : r.entity?.name}</div>
                      </td>
                      <td className="px-3 py-2 print:py-1 text-zinc-600">
                        {fmt(r.property.purchasePrice)}
                        <div className="text-xs text-zinc-400">{shortDate(r.property.purchaseDate)}</div>
                      </td>
                      <td className="px-3 py-2 print:py-1 text-right">{fmt(r.property.currentEstValue)}</td>
                      <td className="px-3 py-2 print:py-1 text-right">{r.loan?.currentBalance ? fmt(r.loan.currentBalance) : <span className="text-zinc-400">none</span>}</td>
                      <td className="px-3 py-2 print:py-1 text-right">{fmt(equity)}</td>
                      <td className="px-3 py-2 print:py-1 text-right font-medium text-emerald-700">{fmt(equity * p)}</td>
                      <td className="px-3 py-2 print:py-1 text-right">
                        {r.property.status === "rehab" ? (
                          <span className="text-xs text-zinc-400">{fmt(r.currentRent)} planned</span>
                        ) : (
                          fmt(r.currentRent)
                        )}
                      </td>
                      <td className="px-3 py-2 print:py-1 text-right">{r.loan?.currentBalance ? fmt(r.monthlyPiti) : <span className="text-zinc-400">—</span>}</td>
                      <td className="px-3 py-2 print:py-1 text-right">
                        {n !== null ? (
                          <>
                            <span className={`font-medium ${cashClass(n)}`}>{fmt(n)}</span>
                            {r.netCashFlow.status === "ok" && r.netCashFlow.months < 12 && (
                              <div className="text-xs text-zinc-400">{r.netCashFlow.months} mo of data</div>
                            )}
                          </>
                        ) : r.netCashFlow.status === "not_in_service" ? (
                          <span className="text-xs text-zinc-400">in renovation</span>
                        ) : r.netCashFlow.status === "insufficient_history" ? (
                          <span className="text-xs text-zinc-400">too new ({r.netCashFlow.months} mo)</span>
                        ) : (
                          <span className="text-xs text-zinc-400">self-managed, not tracked</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Loans */}
        <section className="print:break-before-page">
          <SectionTitle note="Mortgage payment includes principal, interest, property tax and insurance (PITI).">Mortgages</SectionTitle>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-sm print:text-[10.5px]">
              <thead className="bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-3 py-2 print:py-1">Property</th>
                  <th className="px-3 py-2 print:py-1">Lender</th>
                  <th className="px-3 py-2 print:py-1 text-right">Rate</th>
                  <th className="px-3 py-2 print:py-1">Type</th>
                  <th className="px-3 py-2 print:py-1">Matures</th>
                  <th className="px-3 py-2 print:py-1 text-right">Balance</th>
                  <th className="px-3 py-2 print:py-1 text-right">Our share</th>
                  <th className="px-3 py-2 print:py-1 text-right">Payment / mo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {loanRows.map((r) => {
                  const l = r.loan!;
                  const mat = maturity(l.originationDate, l.termMonths);
                  const type = l.interestOnly
                    ? "Interest-only bridge"
                    : `${l.termMonths ? `${Math.round(l.termMonths / 12)}-yr` : ""} fixed`.trim();
                  return (
                    <tr key={l.id}>
                      <td className="px-3 py-2 print:py-1 font-medium">
                        {r.property.address}
                        {ourPct(r) < 1 && <span className="ml-1 rounded bg-amber-100 px-1 text-xs font-medium text-amber-800">½</span>}
                      </td>
                      <td className="px-3 py-2 print:py-1 text-zinc-600">{l.lender ?? "—"}</td>
                      <td className="px-3 py-2 print:py-1 text-right">{l.rate != null ? `${(l.rate * 100).toFixed(2)}%` : "—"}</td>
                      <td className="px-3 py-2 print:py-1 text-zinc-600">{type}</td>
                      <td className={`px-3 py-2 print:py-1 ${l.interestOnly ? "font-medium text-amber-700" : "text-zinc-600"}`}>{shortDate(mat)}</td>
                      <td className="px-3 py-2 print:py-1 text-right">{fmt(l.currentBalance)}</td>
                      <td className="px-3 py-2 print:py-1 text-right">{fmt((l.currentBalance ?? 0) * ourPct(r))}</td>
                      <td className="px-3 py-2 print:py-1 text-right">{fmt(r.monthlyPiti)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-zinc-300 font-semibold">
                <tr>
                  <td className="px-3 py-2 print:py-1" colSpan={5}>Total</td>
                  <td className="px-3 py-2 print:py-1 text-right">{fmt(portfolio.totalDebt)}</td>
                  <td className="px-3 py-2 print:py-1 text-right">{fmt(ourDebt)}</td>
                  <td className="px-3 py-2 print:py-1 text-right" title="Our share of the monthly payments">{fmt(ourPiti)} <span className="text-xs font-normal text-zinc-500">our share</span></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Things to know */}
        <section className="break-inside-avoid">
          <SectionTitle>Things to know</SectionTitle>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-700 print:text-[11px]">
            {rehabRows.map((r) => (
              <li key={r.property.id}>
                <span className="font-medium">{r.property.address}</span> is being renovated
                {r.property.rehabSpentToDate ? ` (${fmt(r.property.rehabSpentToDate)} spent so far${r.property.rehabBudget ? ` of a ${fmt(r.property.rehabBudget)} budget` : ""})` : ""}.
                It is not yet earning rent, so it isn&apos;t in the cash flow figures; its value is an estimate.
              </li>
            ))}
            {shortTermLoans.map((r) => (
              <li key={r.loan!.id}>
                <span className="font-medium">{r.property.address}</span> has a short-term {r.loan!.interestOnly ? "interest-only " : ""}renovation loan
                due {shortDate(maturity(r.loan!.originationDate, r.loan!.termMonths))}; the plan is to refinance it into a long-term mortgage once the work is finished.
              </li>
            ))}
            {pendingDistributions.map((d) => (
              <li key={d.propertyAddress}>
                <span className="font-medium">Cash coming to us:</span> {fmt(householdPayout(d))} from the {shortDate(d.refiCloseDate)} cash-out
                refinance of {d.propertyAddress} (B2 Partners). The split is agreed; timing (before or after January 1) is waiting on our CPA&apos;s advice.
              </li>
            ))}
            {tooNewRows.map((r) => (
              <li key={r.property.id}>
                <span className="font-medium">{r.property.address}</span> has only {r.netCashFlow.status === "insufficient_history" ? r.netCashFlow.months : 0} full months of rental history, so it isn&apos;t
                in the cash flow figures yet (we wait for {MIN_NCF_MONTHS}).
              </li>
            ))}
            {noStatementRows.map((r) => (
              <li key={r.property.id}>
                <span className="font-medium">{r.property.address}</span> is managed by us directly, without a property manager, so it has no monthly
                statements and isn&apos;t in the cash flow figures.
              </li>
            ))}
            {pendingRows.length > 0 && (
              <li>
                Under contract, not yet owned: {pendingRows.map((r) => `${r.property.address} (${fmt(r.property.purchasePrice)})`).join(", ")}. Not included in any figures above.
              </li>
            )}
          </ul>
        </section>

        {/* How the numbers work */}
        <section className="border-t border-zinc-300 pt-4 text-xs leading-relaxed text-zinc-500 print:text-[9.5px]">
          <p className="font-semibold text-zinc-600">How these numbers are calculated</p>
          <p className="mt-1">
            <span className="font-medium text-zinc-600">Value</span> is the most recent appraisal or market estimate on file for each property.{" "}
            <span className="font-medium text-zinc-600">Debt</span> is the loan balance from the latest mortgage statement.{" "}
            <span className="font-medium text-zinc-600">Net cash flow</span> is rent collected minus routine operating costs (property management,
            repairs, utilities) minus the full mortgage payment including tax and insurance, averaged over the last 12 months of property-manager
            statements{ncfLatestMonth ? ` (through ${monthLabel(ncfLatestMonth)})` : ""}. Single repairs of $1,000 or more are treated as one-time
            improvements and left out. <span className="font-medium text-zinc-600">Total invested</span> is purchase price plus renovation spending,
            not counting closing costs.
          </p>
          <p className="mt-1">Prepared with REPP (Real Estate Portfolio Performance) on {longDate(today)}.</p>
        </section>
      </main>
    </div>
  );
}
