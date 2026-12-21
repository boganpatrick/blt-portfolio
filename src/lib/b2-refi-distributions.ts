// B2 Partners LLC refinance distributions, per the operating agreement's
// capital stack method (Section 8): when a property is first refinanced,
// the net cash-out proceeds go back to the members in proportion to the two
// stacks that paid for that property — the Acquisition Stack (Mike Bogan,
// Capital Partner) and the Rehab Stack (Patrick + Gina, the Household,
// Operating Partners). Contributions that went to other properties or to
// B2's own operating costs stay in the members' capital accounts. After the
// distribution, the property follows B2's standard 50/50 ownership split.
//
// These are agreed figures, not derived from QuickBooks: the stack totals
// include items the QBO-based Capital Stack table on /b2-partners doesn't
// (holding costs while vacant, mileage, the refi appraisal/credit report),
// so the two won't match exactly. Kept as code rather than a DB table since
// each one is a one-time, member-agreed event (and a constant can't be
// silently wiped by a schema push).

export type RefiDistribution = {
  propertyAddress: string;
  refiCloseDate: string;
  lender: string;
  loanAmount: number;
  netProceedsReceived: number; // "Due to Borrower" on the ALTA
  proceedsReceivedDate: string;
  deductions: { label: string; amount: number }[]; // costs B2 paid that come off the cash to distribute
  acquisitionStack: { owner: string; total: number; lines: { label: string; amount: number }[] };
  rehabStack: { owner: string; total: number; lines: { label: string; amount: number }[] };
  // Agreed payout per member. Patrick and Gina are shown together as the
  // Household elsewhere in the app; kept separate here because the payout is.
  payouts: { member: string; household: boolean; amount: number }[];
  status: "agreed_pending_payout" | "paid";
  statusNote: string;
  source: string;
};

export const B2_REFI_DISTRIBUTIONS: RefiDistribution[] = [
  {
    propertyAddress: "1339 Division St",
    refiCloseDate: "2026-10-13",
    lender: "AmWest Funding Corp",
    loanAmount: 139800,
    netProceedsReceived: 130721.42,
    proceedsReceivedDate: "2026-10-16",
    deductions: [{ label: "for the refi appraisal B2 paid before closing", amount: 675 }],
    acquisitionStack: {
      owner: "Mike Bogan",
      total: 142476.72,
      lines: [
        { label: "Purchase price and closing (earnest deposit 9/22/2025, closing wire 9/30/2025, wire fees)", amount: 141082.72 },
        { label: "Appraisal and inspection", amount: 1130 },
        { label: "Refi credit report Mike paid directly", amount: 264 },
      ],
    },
    rehabStack: {
      owner: "Household: Patrick + Gina",
      total: 73750.82,
      lines: [
        { label: "General contractor (GMB Design & Contracting, 3 payments)", amount: 42800 },
        { label: "Other contractors and labor (roofing, countertops, tree work, debris, chimney)", amount: 10129 },
        { label: "Materials, fixtures and appliances, net of returns", amount: 17972.61 },
        { label: "Holding costs while vacant (insurance, property tax, utilities, pest control)", amount: 2752.61 },
        { label: "Mileage", amount: 96.6 },
      ],
    },
    payouts: [
      { member: "Mike Bogan", household: false, amount: 85690.23 },
      { member: "Patrick Bogan", household: true, amount: 22178.10 },
      { member: "Gina Rhineberger", household: true, amount: 22178.09 },
    ],
    status: "agreed_pending_payout",
    statusNote: "Split agreed by the members (Dec 2026). Payout timing (before or after 1/1/2027) is pending tax advice from the CPA.",
    source: "Patrick's 12/17/2026 email to the CPA (B2 Partners: 1339 Division refinance distribution) and the 10/13/2026 ALTA settlement statement.",
  },
];

export function cashToDistribute(d: RefiDistribution): number {
  return round2(d.netProceedsReceived - d.deductions.reduce((s, x) => s + x.amount, 0));
}

export function stackShares(d: RefiDistribution): { acquisitionPct: number; rehabPct: number } {
  const total = d.acquisitionStack.total + d.rehabStack.total;
  return { acquisitionPct: d.acquisitionStack.total / total, rehabPct: d.rehabStack.total / total };
}

export function householdPayout(d: RefiDistribution): number {
  return round2(d.payouts.filter((p) => p.household).reduce((s, p) => s + p.amount, 0));
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}
