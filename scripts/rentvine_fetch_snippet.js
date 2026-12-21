// Rentvine owner-portal statement fetcher.
//
// Paste/run this IN THE BROWSER, on a signed-in Rentvine owner portal page
// (https://crmproperties.rentvine.com/portals/owner/ or
//  https://threaltyinc.rentvine.com/portals/owner/), e.g. via Claude's
// browser javascript tool. It never clicks "Download Files" (those trigger a
// save dialog on Patrick's PC) — it reads the same JSON API the portal uses.
//
// Set MIN_START to the first month NOT yet in REPP (check pm_reports).
// Output: a JSON array in exactly the shape src/db/import-pm-reports.ts
// expects (one object per monthly statement, every portfolio/LLC the login
// can see). Save it to a file and run:
//   python3 scripts/split_rentvine_json.py <file> data/processed
//   npx tsx src/db/import-pm-reports.ts data/processed
// Each statement carries _check.recon = beginning + sum(line items) - ending;
// it must be 0 for every statement before importing.
await (async () => {
  const MIN_START = "2026-12-01";
  const PM_NAME = location.host.startsWith("threalty") ? "T&H Realty Services" : "CRM Properties";
  const PM_TAG = PM_NAME.startsWith("T&H") ? "TH" : "CRM";

  const init = await fetch("/api/owner/init").then((r) => r.json());
  const out = [];
  for (const portal of init.portals) {
    const portalId = portal.owner.contactID;
    for (const pf of portal.portfolios) {
      // The API rejects requests without these two headers ("Invalid Portal Request").
      const rv = (u) => fetch(u, { headers: { "RV-Portfolio": pf.portfolioID, "RV-Portal": portalId, Accept: "application/json" } }).then((r) => r.json());
      const statements = (await rv("/api/owner/statements?statementStatusID=2"))
        .map((x) => x.statement)
        .filter((s) => s.statementPeriodTypeID === "1" && s.startDate >= MIN_START); // 1 = monthly
      for (const s of statements) {
        const ledger = await rv(`/api/owner/ledger?datePostedMin=${s.startDate}&datePostedMax=${s.endDate}&page=1&pageSize=1000`);
        const lineItems = ledger.results.map((t) => ({
          property_label: t.propertyAddress
            ? `${t.unitAddress || t.propertyAddress}${t.unitAddress2 ? " " + t.unitAddress2 : ""}, ${t.propertyCity}, ${t.propertyState} ${t.propertyPostalCode}`
            : null,
          raw_category: t.accountName,
          description: t.description,
          date: t.datePosted,
          amount: Math.round(((+t.increase || 0) - (+t.decrease || 0)) * 100) / 100,
        })).reverse();
        const sum = lineItems.reduce((a, b) => a + b.amount, 0);
        out.push({
          source_file: `Rentvine_${PM_TAG}_${pf.name.replace(/[^A-Za-z0-9]/g, "")}_stmt${s.statementID}_${s.startDate}_${s.endDate}`,
          pm_name: PM_NAME,
          entity_label: pf.name,
          period_start: s.startDate,
          period_end: s.endDate,
          statement_date: s.dateTimeCreated.slice(0, 10),
          summary: {
            beginning_balance: +s.beginningBalance, ending_balance: +s.endingBalance,
            total_income: +s.totalIncomeAmount, total_expenses: +s.totalExpenseAmount,
            total_distribution: +s.totalDistributionAmount, total_adjustments: +s.totalAdjustmentAmount,
          },
          category_totals: [],
          line_items: lineItems,
          _check: { recon: Math.round((+s.beginningBalance + sum - +s.endingBalance) * 100) / 100 },
        });
      }
    }
  }
  return JSON.stringify(out);
})();
