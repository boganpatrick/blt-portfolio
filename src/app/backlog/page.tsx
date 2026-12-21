import { PageHeader } from "@/components/PageNav";

export const dynamic = "force-dynamic";

type Item = { title: string; detail: string };

const nowNext: Item[] = [
  {
    title: "1339 Division St refi — confirm loan terms; pay out the agreed distribution",
    detail: "Refi closed 10/13/2026 with AmWest Funding Corp ($139,800) and is entered from the ALTA statement. The ALTA doesn't state the rate, term or prepayment terms: 6.125% is back-solved from its prepaid-interest per diem and 30 years is assumed, so confirm both (and any prepay penalty) against the note or Closing Disclosure. The Mike/Household split is worked out and agreed (Acquisition Stack 65.89% / Rehab Stack 34.11% of $130,046.42: Mike $85,690.23, Patrick $22,178.10, Gina $22,178.09; see B2 Partners > Refinance Distributions). Still open: payout timing (2026 vs. after 1/1/2027) pending CPA advice, then mark it paid and record it in QuickBooks.",
  },
  {
    title: "615 Cherry St — confirm final closing figures; rehab + refi still ahead",
    detail: "Closed 9/17/2026. Loan terms (10.90% interest-only, 9-month term, no prepay penalty) are now confirmed against the signed Nation Loan Funding LLC term sheet, but the ALTA settlement statement on file is still marked DRAFT and the full closing HUD isn't on file yet, so purchase-side figures aren't fully verified. Rehab is estimated at $30k by Patrick but not yet confirmed (the loan's own budgeted rehab figure is $42,625, per the term sheet). Plan is to rehab and refinance out before the loan's 9-month balloon — no refi terms yet.",
  },
];

const later: Item[] = [
  {
    title: "Backfill PM statement repair costs into maintenance history",
    detail: "The maintenance/rehab history dashboard view itself is done — every property's page now shows its full CapEx and Maintenance history (86 rows backfilled from the VARE Renovation tabs). What's still open: PM statement \"Repairs & Maintenance\" line items are a second real source of maintenance history and haven't been folded into that same table yet — the raw statement text often has enough detail (unit, work order #, description) to do that as a later step.",
  },
  {
    title: "BLT Partners LLC shared checking import",
    detail: "data/raw/BLT_Partners_LLC_Transaction_List_by_Date.csv (covers BLT Buckeye/BLT Washington activity) has no import pipeline yet — only one transaction has been pulled out by hand so far. Worth a proper importer mirroring import-b2-partners-capital.ts if there's more property-specific spend in there.",
  },
  {
    title: "IRR / full return metrics",
    detail: "Cap rate, cash-on-cash, and NOI are live on LLC Performance and the main dashboard, built from actual PM statement data. A formal IRR needs a complete cash-flow-plus-exit-value timeline per property, which isn't reliable yet with only a few months of statements on file — revisit once there's more history, or sooner as a rough estimate if useful.",
  },
  {
    title: "Bank balance / autopay monitoring",
    detail: "Not started.",
  },
];

const ideas: Item[] = [
  {
    title: "QuickBooks Online integration",
    detail: "Phase 2, as agreed — would replace the current manual QBO export + import scripts with a live sync.",
  },
  {
    title: "Automated property value estimation",
    detail: "Phase 2 idea — pulling Zillow/comp-based values automatically instead of manual entry.",
  },
];

function Section({ title, items }: { title: string; items: Item[] }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-zinc-500">{title}</h2>
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.title} className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="font-medium">{item.title}</div>
            <div className="mt-1 text-sm text-zinc-600">{item.detail}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function BacklogPage() {
  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <PageHeader title="Dev Backlog" subtitle="What's still open, roughly in priority order" />

      <main className="mx-auto max-w-6xl px-6 py-8 space-y-10">
        <Section title="Now / Next" items={nowNext} />
        <Section title="Later" items={later} />
        <Section title="Ideas / Phase 2" items={ideas} />
      </main>
    </div>
  );
}
