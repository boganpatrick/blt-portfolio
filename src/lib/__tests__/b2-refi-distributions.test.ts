// The agreed B2 refi distribution figures must tie out internally: stack
// lines sum to stack totals, payouts sum to the cash available, and each
// side's payout matches its share of the combined stack.
import { describe, it, expect } from "vitest";
import { B2_REFI_DISTRIBUTIONS, cashToDistribute, stackShares, householdPayout } from "@/lib/b2-refi-distributions";

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

describe.each(B2_REFI_DISTRIBUTIONS)("$propertyAddress refi distribution", (d) => {
  it("stack lines sum to stack totals", () => {
    expect(sum(d.acquisitionStack.lines.map((l) => l.amount))).toBeCloseTo(d.acquisitionStack.total, 2);
    expect(sum(d.rehabStack.lines.map((l) => l.amount))).toBeCloseTo(d.rehabStack.total, 2);
  });

  it("payouts sum to net proceeds less deductions", () => {
    expect(sum(d.payouts.map((p) => p.amount))).toBeCloseTo(cashToDistribute(d), 2);
  });

  it("each side's payout matches its share of the combined stack (within a cent)", () => {
    const cash = cashToDistribute(d);
    const { acquisitionPct, rehabPct } = stackShares(d);
    expect(Math.abs(householdPayout(d) - cash * rehabPct)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(cash - householdPayout(d) - cash * acquisitionPct)).toBeLessThanOrEqual(0.01);
  });
});

describe("1339 Division St", () => {
  const d = B2_REFI_DISTRIBUTIONS.find((x) => x.propertyAddress === "1339 Division St")!;
  it("matches the agreed figures", () => {
    expect(cashToDistribute(d)).toBe(130046.42);
    expect(stackShares(d).acquisitionPct).toBeCloseTo(0.6589, 4);
    expect(householdPayout(d)).toBe(44356.19);
  });
});
