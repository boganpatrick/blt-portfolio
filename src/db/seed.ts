// Seed the DB with the real BLT portfolio structure, as known as of
// 2026-08-30 from Patrick's documents + his summer-2026 restructuring notes.
//
// This is a foundation seed, not a full historical import: it captures
// current entity/property/loan/PM-assignment state accurately, but does NOT
// yet import full PM statement history, QBO transactions, or lease detail —
// those come next once Patrick confirms this structure is right.

import { db } from "./client";
import {
  owners, entities, entityOwnerships, properties, propertyOwnerships,
  propertyOwnerStakes, loans, propertyManagers, propertyPmAssignments,
  normalizedCategories, categoryMappings, underwritingModels, units, leases,
  maintenanceEvents,
} from "./schema";

async function main() {
  console.log("Seeding REPP (Real Estate Portfolio Performance)...");

  // ---------- Owners ----------
  const [household] = await db.insert(owners).values({
    name: "Bogan-Rhineberger Household",
    isHousehold: true,
    notes: "Patrick Bogan + Gina Rhineberger, tracked as one combined owner everywhere except B2 Partners LLC.",
  }).returning();

  const [mike] = await db.insert(owners).values({
    name: "Mike Bogan",
    isHousehold: false,
    notes: "Patrick's brother. Capital Partner in B2 Partners LLC (50%).",
  }).returning();

  // ---------- Entities ----------
  const [personal] = await db.insert(entities).values({
    name: "Personal",
    entityType: "Personal",
    notes: "Properties held personally, not in an LLC.",
  }).returning();

  const [bltPartners] = await db.insert(entities).values({
    name: "BLT Partners LLC",
    entityType: "LLC",
    taxStatus: "S-corp",
    formedDate: "2023-01-06",
    managingMember: "Patrick Bogan",
    quickbooksSetUp: true,
    quickbooksAccountName: "BLTPartnersLLC",
  }).returning();

  const [bltBuckeye] = await db.insert(entities).values({
    name: "BLT Buckeye LLC",
    entityType: "LLC",
    taxStatus: "S-corp",
    formedDate: "2024-07-07",
    dissolvedDate: "2026-04-17", // property quitclaimed out to Patrick & Gina personally this date, per recorded deed
    managingMember: "Patrick Bogan",
    quickbooksSetUp: true,
    quickbooksAccountName: "BLTBuckeyeLLC",
    notes: "Property (110-112 S. Buckeye St) quitclaimed to Patrick & Gina personally on 4/17/2026, then quitclaimed same-day into BLT Flats LLC. Both deeds recorded 4/29/2026, Howard County.",
  }).returning();

  const [bltFlats] = await db.insert(entities).values({
    name: "BLT Flats LLC",
    entityType: "LLC",
    taxStatus: "Partnership",
    formedDate: "2026-03-16", // per Operating Agreement effective date
    managingMember: "Patrick Bogan",
    quickbooksSetUp: false,
    notes: "Operating Agreement effective 3/16/2026, 50% Patrick Bogan / 50% Gina Rhineberger (Voting Rights §4.9, Units §7.1). Received 110-112 S. Buckeye St via quitclaim 4/17/2026 (recorded 4/29/2026), routed through Patrick & Gina personally on the way out of BLT Buckeye LLC. Not yet set up in QuickBooks.",
  }).returning();

  const [bltWashington] = await db.insert(entities).values({
    name: "BLT Washington LLC",
    entityType: "LLC",
    taxStatus: "S-corp",
    formedDate: "2024-11-12",
    managingMember: "Patrick Bogan",
    quickbooksSetUp: true,
    quickbooksAccountName: "BLTWashingtonLLC",
  }).returning();

  const [bltMohawk] = await db.insert(entities).values({
    name: "BLT Mohawk LLC",
    entityType: "LLC",
    taxStatus: "S-corp",
    formedDate: "2024-11-12",
    managingMember: "Patrick Bogan",
    quickbooksSetUp: true,
    quickbooksAccountName: "BLTMohawkLLC",
  }).returning();

  const [bltWildcat] = await db.insert(entities).values({
    name: "BLT Wildcat LLC",
    entityType: "LLC",
    taxStatus: "Partnership",
    formedDate: "2026-03-16", // per Operating Agreement effective date, same as BLT Flats
    managingMember: "Patrick Bogan",
    quickbooksSetUp: false,
    notes: "Received 808 Maumee via quitclaim 4/17/2026 (recorded 4/29/2026), routed through Patrick & Gina personally on the way out of BLT Mohawk LLC. Also holds 615 Cherry St, closed 9/17/2026. Not yet set up in QuickBooks.",
  }).returning();

  const [b2Partners] = await db.insert(entities).values({
    name: "B2 Partners LLC",
    entityType: "LLC",
    formedDate: "2025-07-03",
    managingMember: "Patrick Bogan",
    quickbooksSetUp: true,
    quickbooksAccountName: "B2PartnersLLC",
    notes: "Mike Bogan (Capital Partner, 50%, funds Acquisition Cash) + Patrick & Gina (Operating Partners, 25%/25% combined 50%, fund Rehab Cash). Stack-based economics (Acquisition Stack / Rehab Stack) apply per-property until that property's first Refinance, after which distributions are a flat 50/25/25 split. Self-management fee 8% of gross rents if self-managed.",
  }).returning();

  // ---------- Entity ownership ----------
  await db.insert(entityOwnerships).values([
    { entityId: bltPartners.id, ownerId: household.id, percent: 100, role: "Members" },
    { entityId: bltBuckeye.id, ownerId: household.id, percent: 100, role: "Members" },
    { entityId: bltFlats.id, ownerId: household.id, percent: 100, role: "Members" },
    { entityId: bltWashington.id, ownerId: household.id, percent: 100, role: "Members" },
    { entityId: bltMohawk.id, ownerId: household.id, percent: 100, role: "Members" },
    { entityId: bltWildcat.id, ownerId: household.id, percent: 100, role: "Members" },
    { entityId: b2Partners.id, ownerId: mike.id, percent: 50, role: "Capital Partner" },
    { entityId: b2Partners.id, ownerId: household.id, percent: 50, role: "Operating Partners" },
  ]);

  // ---------- Property managers ----------
  const [crm] = await db.insert(propertyManagers).values({
    name: "CRM Properties",
    contactName: "Audra Cannon",
    phone: "(765) 459-8034",
    website: "https://www.crmproperties.net/",
  }).returning();

  const [th] = await db.insert(propertyManagers).values({
    name: "T&H Realty Services",
    phone: "(317) 255-7767",
    website: "https://www.threaltyinc.com/",
  }).returning();

  // ---------- Normalized chart of accounts (seeded from CRM + T&H category comparison) ----------
  const catDefs: { name: string; group: string }[] = [
    { name: "Rent Income", group: "Income" },
    { name: "Other Income", group: "Income" },
    { name: "Management Fee", group: "Operating Expense" },
    { name: "Leasing / Lease Renewal Fee", group: "Operating Expense" },
    { name: "Repairs & Maintenance", group: "Operating Expense" },
    { name: "Turnover / Make-Ready", group: "Operating Expense" },
    { name: "Landscaping / Lawn Care", group: "Operating Expense" },
    { name: "Pest Control", group: "Operating Expense" },
    { name: "Tree Maintenance", group: "Operating Expense" },
    { name: "Utilities", group: "Operating Expense" },
    { name: "Supplies", group: "Operating Expense" },
    { name: "Equipment Rental", group: "Operating Expense" },
    { name: "Tenant Incentive / Gift", group: "Operating Expense" },
    { name: "Insurance", group: "Operating Expense" },
    { name: "Property Tax", group: "Operating Expense" },
    { name: "Mortgage / Debt Service", group: "Operating Expense" },
    { name: "Legal / Professional Fees", group: "Operating Expense" },
    { name: "Software Subscriptions", group: "Operating Expense" },
    { name: "Bank Fees", group: "Operating Expense" },
    { name: "Improvements / Capex", group: "Capex" },
    { name: "Owner Contribution", group: "Adjustment" },
    { name: "Owner Draw / Distribution", group: "Adjustment" },
  ];
  const insertedCats = await db.insert(normalizedCategories).values(catDefs).returning();
  const catId = (name: string) => insertedCats.find((c) => c.name === name)!.id;

  // Mapping observed CRM and T&H raw categories -> normalized categories.
  // This is seeded from the sample statements Patrick shared; expect to
  // extend this table as more statements are imported and new raw category
  // strings show up.
  const mappings: { pmId: string; rawCategory: string; normalizedCategoryId: string }[] = [
    // CRM Properties
    { pmId: crm.id, rawCategory: "Rent", normalizedCategoryId: catId("Rent Income") },
    { pmId: crm.id, rawCategory: "Management Fees", normalizedCategoryId: catId("Management Fee") },
    { pmId: crm.id, rawCategory: "Renewal Lease Fee", normalizedCategoryId: catId("Leasing / Lease Renewal Fee") },
    { pmId: crm.id, rawCategory: "Cleaning and Maintenance", normalizedCategoryId: catId("Repairs & Maintenance") },
    { pmId: crm.id, rawCategory: "Repairs", normalizedCategoryId: catId("Repairs & Maintenance") },
    { pmId: crm.id, rawCategory: "HVAC Service Contract", normalizedCategoryId: catId("Repairs & Maintenance") },
    { pmId: crm.id, rawCategory: "Lawn Care", normalizedCategoryId: catId("Landscaping / Lawn Care") },
    { pmId: crm.id, rawCategory: "Pest Control", normalizedCategoryId: catId("Pest Control") },
    { pmId: crm.id, rawCategory: "Tree Maintenance", normalizedCategoryId: catId("Tree Maintenance") },
    { pmId: crm.id, rawCategory: "Utility Expenses", normalizedCategoryId: catId("Utilities") },
    { pmId: crm.id, rawCategory: "Tenant Incentive", normalizedCategoryId: catId("Tenant Incentive / Gift") },
    { pmId: crm.id, rawCategory: "Eviction Fee", normalizedCategoryId: catId("Legal / Professional Fees") },
    { pmId: crm.id, rawCategory: "Owner Contribution", normalizedCategoryId: catId("Owner Contribution") },
    { pmId: crm.id, rawCategory: "Owner Draw", normalizedCategoryId: catId("Owner Draw / Distribution") },
    // T&H Realty Services
    { pmId: th.id, rawCategory: "Rent", normalizedCategoryId: catId("Rent Income") },
    { pmId: th.id, rawCategory: "Rent - First Month", normalizedCategoryId: catId("Rent Income") },
    { pmId: th.id, rawCategory: "Management Fee Expense", normalizedCategoryId: catId("Management Fee") },
    { pmId: th.id, rawCategory: "Leasing Fee", normalizedCategoryId: catId("Leasing / Lease Renewal Fee") },
    { pmId: th.id, rawCategory: "Lease Renewal Fee", normalizedCategoryId: catId("Leasing / Lease Renewal Fee") },
    { pmId: th.id, rawCategory: "Repairs Maintenance", normalizedCategoryId: catId("Repairs & Maintenance") },
    { pmId: th.id, rawCategory: "Repairs Turnover", normalizedCategoryId: catId("Turnover / Make-Ready") },
    { pmId: th.id, rawCategory: "Landscaping", normalizedCategoryId: catId("Landscaping / Lawn Care") },
    { pmId: th.id, rawCategory: "Utility Expenses", normalizedCategoryId: catId("Utilities") },
    { pmId: th.id, rawCategory: "Stock Supplies", normalizedCategoryId: catId("Supplies") },
    { pmId: th.id, rawCategory: "Supplies Maintenance", normalizedCategoryId: catId("Supplies") },
    { pmId: th.id, rawCategory: "Equipment Rental", normalizedCategoryId: catId("Equipment Rental") },
    { pmId: th.id, rawCategory: "Owner Contribution", normalizedCategoryId: catId("Owner Contribution") },
    { pmId: th.id, rawCategory: "Owner Draw", normalizedCategoryId: catId("Owner Draw / Distribution") },
  ];
  await db.insert(categoryMappings).values(mappings);

  // ---------- Properties ----------
  // Helper to reduce repetition
  const addProperty = async (p: typeof properties.$inferInsert) =>
    (await db.insert(properties).values(p).returning())[0];

  // Note: 17120 Moon Lake Ct (the primary residence) is intentionally NOT
  // seeded here — Patrick asked for it to be excluded from the app entirely,
  // not just filtered from rollups.

  const wayneSt = await addProperty({
    address: "1137 Wayne St", city: "Noblesville", state: "IN", zip: "46060",
    propertyType: "SFH 2/2", status: "leased",
    purchasePrice: 198745, purchaseDate: "2021-06-28",
    rehabBudget: 60000, rehabCompleteDate: "2021-10-01",
    putIntoServiceDate: "2021-10-01",
    currentEstValue: 273800, currentValueSource: "zillow", currentValueAsOf: "2026-09-08", // per Patrick, Zillow value as of today
    notes: "Held personally. Rented under market to Gina's mother. No property manager — self-managed family arrangement.",
  });

  const division1139 = await addProperty({
    address: "1139 Division St", city: "Noblesville", state: "IN", zip: "46060",
    propertyType: "Duplex 2/1 each side", status: "leased",
    purchasePrice: 255000, purchaseDate: "2023-04-28",
    rehabBudget: 80000, rehabCompleteDate: "2024-04-01",
    putIntoServiceDate: "2024-05-01",
    currentEstValue: 345000, currentValueSource: "Aug24 appraisal", currentValueAsOf: "2024-08", // month only — exact day not on file, just "Aug24" in the source label
    notes: "Cash-out refi Oct 2024 for $150k.",
  });

  const buckeyeBldg = await addProperty({
    address: "110-112 S. Buckeye St", city: "Kokomo", state: "IN", zip: "46901",
    propertyType: "Mixed-use: 2/2 apt + 3 office suites", status: "rehab",
    purchasePrice: 206000, purchaseDate: "2024-07-01",
    rehabBudget: 130000, rehabSpentToDate: 100000,
    currentEstValue: 300000, currentValueSource: "PB estimate",
    notes: "Moved from BLT Buckeye LLC to BLT Flats LLC via quitclaim 4/17/2026 (through Patrick & Gina personally). No property manager yet — still under rehab.",
  });

  const wash1611 = await addProperty({
    address: "1611 S. Washington", city: "Kokomo", state: "IN", zip: "46902",
    propertyType: "SFH 2/2", status: "leased",
    purchasePrice: 90000, purchaseDate: "2024-12-18",
    rehabBudget: 35000, rehabCompleteDate: "2025-07-01",
    putIntoServiceDate: "2025-08-01",
    currentEstValue: 152000, currentValueSource: "Aug25 appraisal", currentValueAsOf: "2025-08", // month only — exact day not on file
    // Full Metro Title closing package (1611_S._Washington_Kokomo_Metro_Title_full_closing_package_20241218.pdf)
    // read in full 2026-09-08, confirming/expanding the summary already on file.
    notes: "Cash-out refi Aug 2025 for $105k. Original 12/18/2024 acquisition ($90,000 purchase price confirmed) was financed with a short-term construction/bridge loan from Commercial Lender LLC ($97,590 principal — includes a $25,750 construction holdback disbursed per a draw schedule — 11.49% interest-only, matured 1/1/2026, no prepayment penalty but a 1%-of-principal loan termination fee if any principal was paid after 10/1/2025) — paid off by the Aug-2025 DSCR refi already on file. Buyer of record was BLT Washington LLC; Patrick Bogan and Gina Rhineberger guaranteed the loan (Commercial Guaranty, joint and several) and are also the LLC's members. Seller was the Secretary of Veterans Affairs (a VA-foreclosure/REO property), conveyed via Special Warranty Deed. Title/closing company: Metropolitan Title of Indiana, LLC; loan-closing servicer Elite Commercial Closings, LLC. Cash to close was $23,566.57; no tax or insurance escrow was established at this closing (that came later with the DSCR refi). No known liens or title issues disclosed.",
  });

  const wash738 = await addProperty({
    address: "738 S. Washington", city: "Kokomo", state: "IN", zip: "46901",
    propertyType: "Duplex 2/1 & 1/1", status: "leased",
    purchasePrice: 100000, purchaseDate: "2025-06-16",
    rehabBudget: 5000, putIntoServiceDate: "2025-06-01",
    currentEstValue: 118100, currentValueSource: "zillow", currentValueAsOf: "2026-09-08", // per Patrick, Zillow value as of today
  });

  const mohawk5109 = await addProperty({
    address: "5109 Mohawk", city: "Kokomo", state: "IN", zip: "46902",
    propertyType: "SFH 3/2", status: "leased",
    purchasePrice: 95000, purchaseDate: "2024-12-13",
    rehabBudget: 35000, rehabCompleteDate: "2025-07-01",
    putIntoServiceDate: "2025-07-01",
    currentEstValue: 148000, currentValueSource: "Aug25 appraisal", currentValueAsOf: "2025-08", // month only — exact day not on file
    notes: "Cash-out refi Aug 2025 for $105k.",
  });

  const maumee808 = await addProperty({
    address: "808 Maumee", city: "Kokomo", state: "IN", zip: "46902",
    propertyType: "SFH 4/2", status: "leased",
    purchasePrice: 75000, purchaseDate: "2025-06-13",
    // Corrected 2026-09-22 from $45,000/$35,000 (stale) to $53,228.32 per
    // the latest VARE file (VARE_808_Maumee_Kokomo_20260627.xlsx Renovation
    // tab total) — matches the 6 itemized capex line items already on file
    // exactly. Rehab is complete, so budget == spend, both confirmed (not
    // a draft estimate — contrast with 615 Cherry St below, whose rehab
    // line items haven't happened yet and are flagged isPlanned instead).
    rehabBudget: 53228.32, rehabSpentToDate: 53228.32,
    putIntoServiceDate: "2026-03-24", // lease start date on file (808_Maumee_Kokomo_lease_20260324.pdf) — rehab was complete by then, exact rehabCompleteDate not on file
    currentEstValue: 141000, currentValueSource: "appraisal", currentValueAsOf: "2026-06-26", // refi appraisal, per Patrick 2026-09-04
    notes: "Moved from BLT Mohawk LLC to BLT Wildcat LLC via quitclaim 4/17/2026 (through Patrick & Gina personally). Rehab complete, leased since 3/24/2026 — status corrected from 'rehab' 2026-09-04 per Patrick. Value corrected 2026-09-04 to $141,000 per the refi appraisal (was $120,000 zillow estimate). Rehab budget/spend corrected 2026-09-22 to $53,228.32 per the latest VARE file (VARE_808_Maumee_Kokomo_20260627.xlsx Renovation tab total) — the prior $45,000 budget / $35,000 spent figures were stale. This total exactly matches the 6 itemized capex line items already on file (maintenance_events), and rehab is complete, so budget and spend are treated as equal and confirmed, not a draft estimate.",
  });

  const buckeye2000 = await addProperty({
    address: "2000 S Buckeye", city: "Kokomo", state: "IN", zip: "46902",
    propertyType: "SFH 4/1", status: "leased",
    purchasePrice: 95000, purchaseDate: "2025-08-27",
    // Value updated 2026-09-08 per Patrick's Zillow check (was $112,000, Aug25 appraisal).
    currentEstValue: 147900, currentValueSource: "zillow", currentValueAsOf: "2026-09-08",
  });

  const hemlock = await addProperty({
    address: "4076 S 450 E", city: "Hemlock", state: "IN", zip: "46937",
    propertyType: "SFH 3/1", status: "leased",
    purchasePrice: 60000, purchaseDate: "2025-08-27",
    // Value updated 2026-09-08 per Patrick's Zillow check (was $85,000, Aug25 appraisal).
    currentEstValue: 97600, currentValueSource: "zillow", currentValueAsOf: "2026-09-08",
  });

  const kingston = await addProperty({
    address: "225 S Kingston", city: "Kokomo", state: "IN", zip: "46901",
    propertyType: "Triplex 2/1, 1/1, 1/1", status: "leased",
    purchasePrice: 115000, purchaseDate: "2025-10-03",
    // Value updated 2026-09-08 per Patrick's Zillow check (was $120,000, Sep25 appraisal).
    currentEstValue: 142800, currentValueSource: "zillow", currentValueAsOf: "2026-09-08",
  });

  const division1339 = await addProperty({
    address: "1339 Division St", city: "Noblesville", state: "IN", zip: "46060",
    propertyType: "SFH 2/2", status: "leased",
    purchasePrice: 140000, purchaseDate: "2025-10-01",
    rehabCompleteDate: "2026-07-01", putIntoServiceDate: "2026-07-22",
    // Value from the refi appraisal on the 10/13/2026 Closing Disclosure
    // (was $202,000 Zillow).
    currentEstValue: 233000, currentValueSource: "appraisal (Oct 2026 refi)", currentValueAsOf: "2026-10-13",
    notes: "Was mid-rehab as of Dec 2025 portfolio snapshot; rehab completed and leased starting 7/22/2026 per lease on file.",
  });

  // 615 Cherry: closed 9/17/2026. Owned by BLT Wildcat LLC. Purchase-side
  // figures confirmed 2026-12-20 against the FINAL signed ALTA settlement
  // statement (615_Cherry_Noblesville_ALTA_statement_20260917.pdf, file#
  // 202600500, signed by BLT Wildcat LLC 9/17/2026), replacing the earlier
  // DRAFT. Loan terms per the signed National Loan Funding LLC term sheet
  // (8/27/2026) — see loans.notes.
  const cherry615 = await addProperty({
    address: "615 Cherry", city: "Noblesville", state: "IN",
    // Rehab is under way: the 2026-12-20 rehab plan has $30,974.52 of
    // actual spend logged against a $40,460 budget, so this is "rehab",
    // no longer "vacant".
    propertyType: "2/1", status: "rehab",
    purchasePrice: 169900, purchaseDate: "2026-09-17",
    // From Patrick's rehab plan (VARE_615_Cherry_Noblesville_20261220.xlsx,
    // Renovation tab): Grand Total budget $40,460 (incl. $3,000
    // contingency) and Actuals $30,974.52 as of 2026-12-20. Replaces the
    // earlier unconfirmed ~$30k working estimate. Itemized below in
    // maintenance_events (confirmed actuals + remaining budget as planned).
    rehabBudget: 40460, rehabSpentToDate: 30974.52,
    currentEstValue: 190000, currentValueSource: "zillow", currentValueAsOf: "2026-09-20",
    notes: "Closed 9/17/2026 (BLT Wildcat LLC; seller Shake and Bake LLC). Per the FINAL signed ALTA settlement statement (file# 202600500, Regional First Title Group): purchase price $169,900; loan $180,646 of which $36,231 was held back for construction, so $144,415 funded; buyer closing costs $13,497.51 (lender/broker charges $9,223.51 incl. $765.74 prepaid interest, title/recording/commission $4,274.00); cash in $38,982.51 ($5,000 earnest deposit + $33,982.51 due at closing). Rehab under way per Patrick's rehab plan (VARE_615_Cherry_Noblesville_20261220.xlsx): budget $40,460 incl. $3,000 contingency, $30,974.52 actually spent as of 2026-12-20. Plan is to refinance out of the hard money loan before its 9-month balloon (~June 2027, 9 months from the 9/17/2026 closing); refi terms not yet known.",
  });

  // ---------- Property <-> Entity ownership (current + historical, dated) ----------
  // BLT Buckeye -> BLT Flats and BLT Mohawk -> BLT Wildcat both routed
  // through Patrick & Gina personally on 4/17/2026 (same day, per the two
  // recorded quitclaim deeds), so that intermediate step is modeled explicitly
  // rather than collapsed into a direct LLC-to-LLC move.
  await db.insert(propertyOwnerships).values([
    { propertyId: wayneSt.id, entityId: personal.id, startDate: "2021-06-28" },
    { propertyId: division1139.id, entityId: bltPartners.id, startDate: "2023-04-28" },

    { propertyId: buckeyeBldg.id, entityId: bltBuckeye.id, startDate: "2024-07-01", endDate: "2026-04-17" },
    { propertyId: buckeyeBldg.id, entityId: personal.id, startDate: "2026-04-17", endDate: "2026-04-17", notes: "Momentary pass-through per quitclaim deeds recorded 4/29/2026 (both executed 4/17/2026)." },
    { propertyId: buckeyeBldg.id, entityId: bltFlats.id, startDate: "2026-04-17" },

    { propertyId: wash1611.id, entityId: bltWashington.id, startDate: "2024-12-18" },
    { propertyId: wash738.id, entityId: bltWashington.id, startDate: "2025-06-16" },

    { propertyId: mohawk5109.id, entityId: bltMohawk.id, startDate: "2024-12-13" },

    { propertyId: maumee808.id, entityId: bltMohawk.id, startDate: "2025-06-13", endDate: "2026-04-17" },
    { propertyId: maumee808.id, entityId: personal.id, startDate: "2026-04-17", endDate: "2026-04-17", notes: "Momentary pass-through per quitclaim deeds recorded 4/29/2026 (both executed 4/17/2026)." },
    { propertyId: maumee808.id, entityId: bltWildcat.id, startDate: "2026-04-17" },

    { propertyId: buckeye2000.id, entityId: b2Partners.id, startDate: "2025-08-27" },
    { propertyId: hemlock.id, entityId: b2Partners.id, startDate: "2025-08-27" },
    { propertyId: kingston.id, entityId: b2Partners.id, startDate: "2025-10-03" },
    { propertyId: division1339.id, entityId: b2Partners.id, startDate: "2025-10-01" },

    { propertyId: cherry615.id, entityId: bltWildcat.id, startDate: "2026-09-17" },
  ]);

  // ---------- Property manager assignments ----------
  await db.insert(propertyPmAssignments).values([
    { propertyId: division1139.id, pmId: th.id, startDate: "2023-04-28" },
    { propertyId: wash1611.id, pmId: crm.id, startDate: "2024-12-18" },
    { propertyId: wash738.id, pmId: crm.id, startDate: "2025-06-16" },
    { propertyId: mohawk5109.id, pmId: crm.id, startDate: "2024-12-13" },
    { propertyId: maumee808.id, pmId: crm.id, startDate: "2025-06-13" },
    { propertyId: buckeye2000.id, pmId: crm.id, startDate: "2025-08-27" },
    { propertyId: hemlock.id, pmId: crm.id, startDate: "2025-08-27" },
    { propertyId: kingston.id, pmId: crm.id, startDate: "2025-10-03" },
    { propertyId: division1339.id, pmId: crm.id, startDate: "2025-10-01" },
    // Confirmed by Patrick 2026-12-21. Start date = first CRM (BLT Flats) statement period on Rentvine.
    { propertyId: buckeyeBldg.id, pmId: crm.id, startDate: "2026-10-01", notes: "CRM manages for BLT Flats LLC; start date approximated from first CRM statement (Oct 2026)." },
    // Confirmed by Patrick 2026-12-21. Start = first CRM-paid utility period (Electric 9/21/26) on the Wildcat statement.
    { propertyId: cherry615.id, pmId: crm.id, startDate: "2026-09-21", notes: "CRM manages for BLT Wildcat LLC (still mid-rehab); start date approximated from first CRM-paid utility bill." },
    // wayneSt: no PM (family arrangement).
  ]);

  // ---------- Units + Leases (from actual lease documents on file) ----------
  const [unitMohawk] = await db.insert(units).values({
    propertyId: mohawk5109.id, label: "Main House", bedrooms: 3, bathrooms: 2,
  }).returning();
  const [unitWash1611] = await db.insert(units).values({
    propertyId: wash1611.id, label: "Main House", bedrooms: 2, bathrooms: 2,
  }).returning();
  const [unitDivision1339] = await db.insert(units).values({
    propertyId: division1339.id, label: "Main House", bedrooms: 2, bathrooms: 2,
  }).returning();
  const [unitMaumee808] = await db.insert(units).values({
    propertyId: maumee808.id, label: "Main House", bedrooms: 4, bathrooms: 2,
  }).returning();
  const [unitWayneSt] = await db.insert(units).values({
    propertyId: wayneSt.id, label: "Main House", bedrooms: 2, bathrooms: 2,
  }).returning();
  const [unitDivision1139A, unitDivision1139B] = await db.insert(units).values([
    { propertyId: division1139.id, label: "Side A (renewed lease)", bedrooms: 2, bathrooms: 1 },
    { propertyId: division1139.id, label: "Side B (month-to-month)", bedrooms: 2, bathrooms: 1 },
  ]).returning();
  // Multi-unit properties with no lease documents on file yet (so no lease
  // rows below) still need real unit records so the dashboard's door count
  // is correct — bed/bath split straight from each property's propertyType
  // string. Patrick confirmed the counts: 738 S. Washington and 1139
  // Division St are both duplexes (2 doors), 225 S Kingston is a triplex (3
  // doors), and 110-112 S. Buckeye St is a 4-unit mixed-use building (1
  // apartment + 3 office suites).
  const [unitWash738_1, unitWash738_2] = await db.insert(units).values([
    { propertyId: wash738.id, label: "Unit 1", bedrooms: 2, bathrooms: 1 },
    { propertyId: wash738.id, label: "Unit 2", bedrooms: 1, bathrooms: 1 },
  ]).returning();
  // Corrected 2026-09-08 per Patrick: Kingston is a 3-unit building — Unit 1,
  // Unit 2 East, and Unit 2 West. There is no "Unit 3"; that was a mistaken
  // label from an earlier pass before Patrick clarified the real layout.
  const [unitKingston1, unitKingston2East, unitKingston2West] = await db.insert(units).values([
    { propertyId: kingston.id, label: "Unit 1", bedrooms: 2, bathrooms: 1 },
    { propertyId: kingston.id, label: "Unit 2 East", bedrooms: 1, bathrooms: 1 },
    { propertyId: kingston.id, label: "Unit 2 West", bedrooms: 1, bathrooms: 1 },
  ]).returning();
  await db.insert(units).values([
    { propertyId: buckeyeBldg.id, label: "Apartment", bedrooms: 2, bathrooms: 2 },
    { propertyId: buckeyeBldg.id, label: "Office Suite 1" },
    { propertyId: buckeyeBldg.id, label: "Office Suite 2" },
    { propertyId: buckeyeBldg.id, label: "Office Suite 3" },
  ]);
  const [unitBuckeye2000] = await db.insert(units).values([
    { propertyId: buckeye2000.id, label: "Main House", bedrooms: 4, bathrooms: 1 },
  ]).returning();
  const [unitHemlock] = await db.insert(units).values([
    { propertyId: hemlock.id, label: "Main House", bedrooms: 3, bathrooms: 1 },
  ]).returning();

  await db.insert(leases).values([
    {
      unitId: unitMohawk.id,
      tenantName: "Brian Christopher Bystrom & Amy Jolene Bystrom",
      rentAmount: 1400, startDate: "2025-07-25", endDate: "2026-07-31",
      status: "active",
      notes: "CRM Properties lease. $2,800 security deposit. Appliances provided: refrigerator, stove, dishwasher, washer, dryer. Converts to month-to-month at $75/mo fee if not renewed by 8/1/2026.",
    },
    {
      unitId: unitWash1611.id,
      tenantName: "Timothy Allen Robertson & Bethany Joyce Robertson",
      rentAmount: 1300, startDate: "2025-08-08", endDate: "2026-08-31",
      status: "active",
      notes: "CRM Properties lease. $2,400 security deposit. Appliances provided: refrigerator, stove. Converts to month-to-month at $75/mo fee if not renewed by 9/1/2026.",
    },
    {
      unitId: unitDivision1339.id,
      tenantName: "Carson Lynn Janes, Aidan Janes & Caleb Mills",
      rentAmount: 1800, startDate: "2026-07-22", endDate: "2027-07-31",
      status: "active",
      notes: "CRM Properties lease, landlord of record B2 Partners LLC. $1,800 security deposit. Appliances provided: stove, refrigerator, dishwasher, microwave, washer, dryer. Converts to month-to-month at $75/mo fee if not renewed by 8/1/2027.",
    },
    {
      unitId: unitMaumee808.id,
      tenantName: "Lucas Kyle Rozumalski & Carly Fields",
      rentAmount: 1500, startDate: "2026-03-24", endDate: "2027-03-31",
      status: "active",
      notes: "CRM Properties lease (808_Maumee_Kokomo_lease_20260324.pdf), landlord of record listed as BLT Mohawk, LLC on the lease itself even though the property is now titled to BLT Wildcat LLC per the 4/17/2026 quitclaim — likely just an unupdated template, not an actual ownership discrepancy. $1,500 security deposit. Appliances provided: stove, refrigerator, microwave, dishwasher, stacked washer/dryer. Converts to month-to-month at $75/mo fee if not renewed by 4/1/2027. Matches the VARE underwriting's projected rent exactly.",
    },
    {
      // Lease document arrived 2026-09-08 (Wayne_St_Lease_Judy_KlineStratton_20211201_signed.pdf):
      // month-to-month from inception, $600/mo, no deposit, 45-day notice.
      // Rent amount below is Patrick's own updated figure (2026-09-04, was
      // $600 before that) — there's no signed amendment for the increase,
      // just his word, which is standard for this family arrangement.
      unitId: unitWayneSt.id,
      tenantName: "Judith A. Kline-Stratton",
      rentAmount: 700, startDate: "2021-12-01", endDate: undefined,
      status: "active",
      notes: "Lease on file (Wayne_St_Lease_Judy_KlineStratton_20211201_signed.pdf): month-to-month from inception, $600/mo, no security deposit (waived), 45-day notice to terminate. Rent updated to $700/mo per Patrick 2026-09-04 — the lease document's $600 predates that increase and there's no signed amendment on file for it, just Patrick's word (this is a family arrangement — tenant is Gina's mother).",
    },
    {
      // Not from a lease document either — pulled from the T&H Realty PM
      // statement's July 2026 line items, which is the best current-rent
      // source available for this duplex (no lease docs on file for either
      // side). The two rows distinguish by lease status text in the PM
      // report, not by a formal unit label, so "Side A/B" here is just a
      // bookkeeping label, not necessarily which physical half they are.
      unitId: unitDivision1139A.id,
      tenantName: undefined,
      rentAmount: 1410, startDate: undefined, endDate: "2027-07-31",
      status: "active",
      notes: "From BLT Partners LLC's T&H Realty PM statement, July 2026: \"Rent + Pet Rent (Renewal 26-27) (07-2026)\" = $1,410 (10% PM fee -$141 matches the 10% rate seen elsewhere). Renewed lease, presumably running through 7/31/2027 per the \"26-27\" label — exact start date not stated in the PM report. No tenant name available from this source.",
    },
    {
      unitId: unitDivision1139B.id,
      tenantName: undefined,
      rentAmount: 1496, startDate: undefined, endDate: undefined,
      status: "active",
      notes: "From BLT Partners LLC's T&H Realty PM statement, July 2026: \"Rent (Month-to-Month) (07-2026)\" = $1,496 (10% PM fee -$149.60). Combined with Side A's $1,410, this is the $2,906 total income shown on that statement. No tenant name or lease document available from this source — month-to-month, no end date.",
    },
    {
      unitId: unitWash738_1.id,
      tenantName: "Michael Isaacs",
      rentAmount: 620, startDate: "2025-06-01", endDate: "2026-05-31",
      status: "active",
      notes: "Lease on file (738_S_Washington_Kokomo_Unit_1_lease_20250601.pdf) — a renewal; tenant has resided there since 2/16/2016. $520 security deposit. PM statements show $640/mo as of Jul 2026, a small increase not reflected in this lease document — that PM figure is what the dashboard shows as current rent. Landlord signature line was blank on the copy provided.",
    },
    {
      // Original term ended 2024-03-31, but Patrick confirmed this tenant
      // renewed with no signed renewal document on file — end_date left
      // null since it's ongoing.
      unitId: unitWash738_2.id,
      tenantName: "Kaela Abernathy",
      rentAmount: 500, startDate: "2023-02-09", endDate: undefined,
      status: "active",
      notes: "Original lease on file (738_S_Washington_Kokomo_Unit_2_lease_20230207.pdf) predates Patrick's 6/16/2025 purchase — tenant conveyed with the property. Patrick confirmed this tenant renewed, but no signed renewal document is on file; the original lease's own month-to-month conversion clause sets $575/mo, though PM statements actually show $500/mo collected most months and $425/mo in Jul 2026 (possibly a one-off credit) — used the $500 steady figure here since it's what's actually being billed. Rhino bond used in place of a cash security deposit.",
    },
    {
      // Very short one-month term on the document itself; Patrick confirmed
      // this tenant renewed, so end_date is left null since it's ongoing.
      unitId: unitKingston1.id,
      tenantName: "Edward Burns & Andrew Burns",
      rentAmount: 675, startDate: "2025-08-01", endDate: undefined,
      status: "active",
      notes: "Lease on file (225_S_Kingston_Unit_1_lease_20250728.pdf) — matches \"Apt 1\" on PM statements exactly ($675/mo). Very short one-month term and no security deposit; utilities section states tenant has resided there since 8/1/2017, so this looks like a re-signed formality rather than a real new tenancy, and likely converts to month-to-month after 8/31/2025 same as it evidently has been. The signature page on the copy provided appears unsigned by both parties — worth a signed copy if this ever needs to hold up as a real lease.",
    },
    {
      // Corrected 2026-09-08: Kingston is Unit 1 / Unit 2 East / Unit 2 West
      // (no "Unit 3") — Patrick confirmed both this lease and the Unit 2
      // West one below are current, active tenants, which resolves what
      // looked like an overlapping-dates puzzle last pass: they were never
      // the same unit, just two different real units that happen to share
      // the "Unit 2" prefix. end_date left null since it's ongoing.
      unitId: unitKingston2East.id,
      tenantName: "Zoie Schori & Mathew Martinez",
      rentAmount: 580, startDate: "2025-03-01", endDate: undefined,
      status: "active",
      notes: "Lease on file (255_Kingston_Rd_Apt_2_East.pdf) for \"Apt 2 East\" — original term ran through 7/31/2025, renewed per Patrick 2026-09-08, now ongoing/month-to-month. Rhino bond in place of cash deposit.",
    },
    {
      unitId: unitKingston2West.id,
      tenantName: "Caeley Alexandria Lenn",
      rentAmount: 600, startDate: "2025-02-21", endDate: "2026-02-28",
      status: "active",
      notes: "Lease on file (225_S_Kingston_Unit_2W_lease_20250220.pdf) — \"Unit 2W\" in the filename really does mean Unit 2 West, a distinct unit from Unit 2 East (confirmed by Patrick 2026-09-08). $1,200 security deposit.",
    },
    {
      unitId: unitBuckeye2000.id,
      tenantName: "Devon Wooldridge & Nicole Birkes",
      rentAmount: 1235, startDate: "2025-04-01", endDate: "2026-03-31",
      status: "active",
      notes: "Renewal lease on file (2000_S_Buckeye_St_Lease_Renewal.pdf). $2,400 security deposit. 3 minor occupants listed. PM statements show $1,275/mo as of Jul 2026, an increase not reflected in this renewal document — that PM figure is what the dashboard shows as current rent.",
    },
    {
      unitId: unitHemlock.id,
      tenantName: "Brittany Sands & Burley Sands",
      rentAmount: 815, startDate: "2025-05-01", endDate: "2026-04-30",
      status: "active",
      notes: "Renewal lease on file (4076_S_450_E_Lease.pdf; prior lease expired 4/30/2025). $2,300 security deposit, plus a separate $90/mo sanitation charge not included in the $815 base rent figure here. Property is on well water. PM statements show $840/mo as of Jul 2026, a small increase not reflected in this lease document — that PM figure is what the dashboard shows as current rent.",
    },
  ]);

  // ---------- Loans (from portfolio workbook "mortgage balance") ----------
  await db.insert(loans).values([
    {
      // Confirmed 2026-09-20 against the signed National Loan Funding LLC
      // term sheet (615_Cherry_Street-TermSheet-352758, dated 8/27/2026) —
      // supersedes the earlier 6.125%/30yr DSCR-style guess entirely. This
      // is a hard money purchase/rehab bridge loan, not a DSCR loan: 9-month
      // term, interest-only, balloon due at maturity. Patrick plans to
      // rehab and refinance out before then. Lender is "National Loan
      // Funding LLC", confirmed by Patrick 2026-12-21 (matches the final
      // ALTA); the term sheet's "Nation" spelling was the typo.
      propertyId: cherry615.id, lender: "National Loan Funding LLC", loanType: "hard money",
      originalAmount: 180646, originationDate: "2026-09-17",
      rate: 0.109, termMonths: 9, interestOnly: true,
      // interestOnly is essential here — without it, monthlyPrincipalAndInterest()
      // amortizes the loan to fully pay off over termMonths (9), which
      // produces a ~$21k/mo "payment" instead of the real ~$1,641/mo
      // interest-only payment. Caught by Patrick 2026-09-21.
      prepayPenaltyTerms: "None (per term sheet)",
      // currentBalance = actual funded principal at closing: $144,415
      // initial funding, NOT the $180,646 originalAmount, since that total
      // includes the $36,231 rehab/construction holdback Patrick hasn't
      // drawn (per the ALTA settlement statement and the term sheet).
      // Previously left null, which made the dashboard's equity calc (which
      // reads currentBalance, not originalAmount) treat this as a $0-debt,
      // full-equity property — wrong, caught by Patrick 2026-09-21.
      currentBalance: 144415, balanceAsOf: "2026-09-17",
      // No escrow on this hard money loan — BLT Wildcat pays these directly.
      // Stored in the escrow fields so PITI/net cash flow include them.
      // Insurance: American Modern vacant-dwelling policy, 9/17/2026-9/17/2027,
      // $2,020.00/yr. Tax: Patrick's ~$2,500/yr estimate (2026-12-21), not a bill.
      monthlyTaxEscrow: 208.33,
      monthlyInsuranceEscrow: 168.33,
      notes: "Taxes and insurance are paid directly, not escrowed. Insurance $168.33/mo = $2,020.00/yr American Modern vacant 1-family dwelling policy, 9/17/2026-9/17/2027 (615_Cherry_Noblesville_American_Modern_declarations_20260929.pdf). Property tax $208.33/mo = Patrick's ~$2,500/yr ESTIMATE (2026-12-21), replace with the real Hamilton County bill when available. Lender charges interest on the full $180,646 incl. the undrawn holdback (confirmed by Patrick 2026-12-21). Hard money purchase/rehab loan, per the signed National Loan Funding LLC term sheet (615_Cherry_Street-TermSheet-352758, 8/27/2026): 10.90% interest-only, 9-month term with a balloon payment at maturity — Patrick plans to rehab and refinance out before then (refi terms not yet known). No prepayment penalty. Confirmed against the FINAL signed ALTA settlement statement (file# 202600500, 9/17/2026): $180,646 loan = $144,415 funded at closing (= current_balance) + $36,231 construction holdback not yet drawn. If/when the holdback is drawn, current_balance should rise accordingly. Actual loan costs at closing (ALTA): doc prep $1,995 (term sheet quoted $2,495), valuation $995, NLF origination $1,354.85, Coast2Coast Mortgage broker origination $3,612.92 + processing $500, prepaid interest 9/17-10/1/2026 $765.74 — $9,223.51 total. Lender name is National Loan Funding LLC (per the ALTA, confirmed by Patrick 2026-12-21). Rehab budget is now $40,460 per Patrick's rehab plan (term sheet's own rehab-budget figure was $42,625) — see properties.rehabBudget.",
    },
    // Terms below are the ones we actually have on file so far — pulled from
    // the per-property tabs in BLT_Portfolio.xlsx (2026-08-31 pass). Only
    // filled in where the source was a real document, not guessed; where a
    // number is inferred rather than stated outright, that's called out in
    // notes so it can be corrected once Patrick confirms it.
    {
      propertyId: wayneSt.id, lender: "Union Savings Bank", loanType: "conventional",
      currentBalance: 93100, prepayPenaltyTerms: undefined,
      rate: 0.025, termMonths: 180, originationDate: "2021-06-28",
      // originalAmount confirmed 2026-09-08 against
      // 1137_Wayne_St_Bogan_ALTA_Settlement_20210628.pdf — was a $158,996
      // estimate (80% of the $198,745 purchase price, per the portfolio
      // notes' "20% down") before the real closing doc arrived.
      originalAmount: 135000,
      notes: "Rate/term from BLT_Portfolio.xlsx '1137 Wayne St' tab (15yr fixed 2.5%). Original loan amount confirmed at $135,000 from the 1137_Wayne_St_Bogan_ALTA_Settlement_20210628.pdf closing statement (was a $158,996 \"20% down\" estimate before). Insurance carrier on file (State Farm) but no premium amount yet.",
    },
    {
      propertyId: division1139.id, currentBalance: 148400, prepayPenaltyTerms: "3-2-1 year/% penalty",
      lender: "Commercial Lender LLC",
      rate: 0.071759, termMonths: 360, originationDate: "2024-10-01",
      // originalAmount ties to the Oct 2024 cash-out refi ("$150k" per the
      // portfolio notes) and matches this tab's stated Aug-2024 balance
      // ($150,000) almost exactly — current_balance above ($148,400) being
      // slightly lower is consistent with ~2 years of paydown since.
      originalAmount: 150000,
      // The tab states a combined "monthly PTI" of $1,577 rather than
      // separate tax/insurance figures. Amortizing $150,000 @ 7.1759%/30yr
      // gives P&I ≈ $1,015.74, so $561.26 is the real combined escrow.
      // Insurance is now known from the Steadily renewal declarations
      // (2026-02-21 to 2027-02-21, $1,288.00/yr = $107.33/mo, first
      // mortgagee Fay Servicing LLC, paid from escrow per Patrick
      // 2026-12-21), so taxes are the remainder: $561.26 − $107.33 =
      // $453.93. The PITI total is unchanged; it's now fully broken out.
      monthlyTaxEscrow: 453.93,
      monthlyInsuranceEscrow: 107.33,
      notes: "Rate/term/balance from BLT_Portfolio.xlsx '1139 Division St' tab, which states a combined monthly PTI of $1,577 (P&I ≈ $1,015.74 + $561.26 escrow). Insurance escrow $107.33/mo = $1,288.00/yr Steadily (Obsidian Insurance) dwelling policy OB3-IN-20630592-01, 2/21/2026-2/21/2027, per 1139_Division_Noblesville_Steadily_declarations_20260221.pdf; first mortgagee/servicer Fay Servicing LLC, loan #0050077279. Tax escrow $453.93/mo is the remainder of the $561.26 (derived, not from a tax bill).",
    },
    {
      propertyId: wash1611.id, currentBalance: 104800, prepayPenaltyTerms: "3-2-1 year/% penalty",
      // VARE_1611_S_Washington_Kokomo_20250826.xlsx "Inputs" sheet: this is
      // the underwriting for the Aug-2025 DSCR refi itself (Loan Amount
      // $106,400 vs. the $104,800 current balance above — consistent with
      // ~a year of paydown), not the earlier hard-money terms rejected
      // last pass. Property Tax $2,660/yr -> $221.67/mo; Insurance/mo
      // $74.42 stated directly.
      rate: 0.0675, termMonths: 360, originalAmount: 106400,
      monthlyTaxEscrow: 2660 / 12, monthlyInsuranceEscrow: 74.42,
      notes: "Rate/term/loan amount/tax/insurance from VARE_1611_S_Washington_Kokomo_20250826.xlsx (the underwriting for the Aug-2025 DSCR refi) — these are underwriting-file figures, not yet confirmed against the actual closing docs/mortgage statement Patrick will send.",
    },
    { propertyId: wash738.id, currentBalance: 74700, prepayPenaltyTerms: "3-2-1 year/% penalty",
      // Real UWM closing package (738_S_Washington_UWM_closing_package_20250616.pdf)
      // confirmed 2026-09-08 — purchase-money loan, not a refi. $75,000 @
      // 7.125%/30yr. Escrow collected at closing: 5mo tax ($605.85 -> $121.17/mo)
      // and 3mo insurance ($403.26 -> $134.42/mo). Total closing costs
      // $8,682.59; cash to close $32,281.17. Buyer BLT Washington LLC;
      // seller Flippin Rentals LLC.
      lender: "United Wholesale Mortgage, LLC", loanType: "conventional",
      rate: 0.07125, termMonths: 360, originalAmount: 75000,
      monthlyTaxEscrow: 121.17, monthlyInsuranceEscrow: 134.42,
      notes: "Rate/term/loan amount/tax/insurance confirmed against the 738_S_Washington_UWM_closing_package_20250616.pdf (purchase-money loan, not a refi) — 7.125%/30yr, $75,000. Escrow collected at closing: 5mo tax ($605.85), 3mo insurance ($403.26). Total closing costs $8,682.59; cash to close $32,281.17. Buyer BLT Washington LLC; seller Flippin Rentals LLC.",
    },
    {
      // Real cash-out refi closing package (Elite Commercial Servicing payoff
      // $74,807.59 -> United Wholesale Mortgage, LLC new loan), closed
      // 8/28/2025 — supersedes the VARE DRAFT file's guessed terms entirely.
      // Loan Amount $105,000 @ 6.75%/30yr, P&I $681.03/mo. Property Taxes
      // $155.67/mo + Homeowner's Insurance $75.17/mo stated directly on the
      // Closing Disclosure/settlement statement (= the $230.84/mo estimated
      // escrow line). Prepayment penalty: as high as $3,150 if paid off in
      // the first 3 years. current_balance is the amortization schedule's
      // balance after the payment nearest today (2026-08-31), not the
      // original $105,000.
      propertyId: mohawk5109.id, currentBalance: 103977.10, prepayPenaltyTerms: "As high as $3,150 if paid off in first 3 years",
      lender: "United Wholesale Mortgage, LLC",
      rate: 0.0675, termMonths: 360, originalAmount: 105000, originationDate: "2025-08-28",
      monthlyTaxEscrow: 155.67, monthlyInsuranceEscrow: 75.17,
      notes: "Rate/term/loan amount/tax/insurance/prepay terms from the actual closing package (5109_Mohawk_Kokomo_closing_package_20250828.pdf — Closing Disclosure + amortization schedule + ALTA settlement statement), not the earlier VARE DRAFT file. Confirmed, not an estimate.",
    },
    {
      // Real ALTA settlement statement (individual VARE_2000_S_Buckeye file,
      // not the withdrawn combined 3-property one). Loan Amount $71,250
      // (UWM) matches VARE's Inputs sheet and is close to the current
      // balance below (minor paydown since 8/27/2025 close). County Taxes
      // $2,338/yr -> $194.83/mo and Homeowner's Insurance $115.00/mo (both
      // straight off the settlement statement's impound lines, not VARE
      // estimates). Rate/term from VARE Inputs (7%/30yr).
      propertyId: buckeye2000.id, currentBalance: 71100, prepayPenaltyTerms: "3-2-1 year/% penalty",
      lender: "United Wholesale Mortgage, LLC",
      rate: 0.07, termMonths: 360, originalAmount: 71250, originationDate: "2025-08-27",
      monthlyTaxEscrow: 194.83, monthlyInsuranceEscrow: 115.00,
      notes: "Rate/term from VARE_2000_S_Buckeye_Kokomo_20250731.xlsx; loan amount/tax/insurance confirmed against 2000_S_Buckeye_Kokomo_ALTA_settlement_20250827.pdf.",
    },
    {
      // Real ALTA settlement statement. Loan Amount $45,000 (UWM) matches
      // VARE. County Taxes $1,370/yr -> $114.17/mo and Homeowner's
      // Insurance $87.58/mo straight off the settlement statement.
      propertyId: hemlock.id, currentBalance: 44900, prepayPenaltyTerms: "3-2-1 year/% penalty",
      lender: "United Wholesale Mortgage, LLC",
      rate: 0.06875, termMonths: 360, originalAmount: 45000, originationDate: "2025-08-27",
      monthlyTaxEscrow: 114.17, monthlyInsuranceEscrow: 87.58,
      notes: "Rate/term from VARE_4076_S_450E_Hemlock_20250731.xlsx; loan amount/tax/insurance confirmed against 4076_S_450_E_Hemlock_ALTA_settlement_20250827.pdf.",
    },
    {
      // Real ALTA settlement statement. Loan Amount $86,250 (Commercial
      // Lender LLC) matches VARE. County Taxes $2,784/yr -> $232.00/mo and
      // Homeowner's Insurance Premium $1,631/yr -> $135.92/mo, both straight
      // off the settlement statement's impound lines.
      propertyId: kingston.id, currentBalance: 86000, prepayPenaltyTerms: "3-2-1 year/% penalty",
      lender: "Commercial Lender LLC",
      rate: 0.07466, termMonths: 360, originalAmount: 86250, originationDate: "2025-10-03",
      monthlyTaxEscrow: 232.00, monthlyInsuranceEscrow: 135.92,
      notes: "Rate/term from VARE_225_S_Kingston_Kokomo_20250924.xlsx; loan amount/tax/insurance confirmed against 225_S_Kingston_Kokomo_ALTA_settlement_20251003.pdf.",
    },
    // 110-112 S. Buckeye St (BLT Flats) — cash purchase, no mortgage
    // ("Mortgage1: n/a" on its portfolio tab), so no principal/rate/term.
    // It does have a stated annual insurance premium ($2,233, Berkshire
    // Hathaway) though, which is real PITI-relevant data on its own.
    { propertyId: buckeyeBldg.id,
      monthlyInsuranceEscrow: 2233 / 12,
      notes: "Cash purchase (BLT_Portfolio.xlsx '110 112 S. Buckeye St' tab: 'Mortgage1: n/a') — no loan, so no P&I ever applies here. Annual insurance premium ($2,233/yr, Berkshire Hathaway, from the same tab) converted to a monthly escrow figure. No property tax figure on file yet." },
    {
      // Real cash-out refi closing package (Bello/Cake Mortgage Corp. via
      // Meridian Title), closed 6/26/2026 — this loan actually exists now,
      // no longer a VARE-projected plan. Loan Amount $105,750 @ 6.75%/30yr,
      // P&I $685.89/mo. Escrow: Property Taxes $159.83/mo + Homeowner's
      // Insurance $84.33/mo (both stated directly on the Closing Disclosure,
      // matching the VARE projection almost exactly). Prepayment penalty:
      // as high as $2,855 if paid off in the first 5 years. Closed just
      // before this pass, so current_balance is still ~the original amount.
      propertyId: maumee808.id, currentBalance: 105750, prepayPenaltyTerms: "As high as $2,855 if paid off in first 5 years",
      lender: "Cake Mortgage Corp.",
      rate: 0.0675, termMonths: 360, originalAmount: 105750, originationDate: "2026-06-26",
      monthlyTaxEscrow: 159.83, monthlyInsuranceEscrow: 84.33,
      notes: "Rate/term/loan amount/tax/insurance/prepay terms from the actual closing package (808_Maumee_Kokomo_Bello_Cake_Mortgage_Meridian_closing_package_20260626.pdf). Confirmed, not an estimate — the cash-out refi VARE_808_Maumee_Kokomo_20260627.xlsx projected has now actually closed.",
    },
    {
      // Cash-out refi closed 10/13/2026 (AmWest Funding Corp, via broker
      // Coast2Coast Mortgage; Meridian Title file 26-20819), disbursed
      // 10/14/2026. Terms from the full closing package's Closing
      // Disclosure and Note: $139,800, 6.125% fixed, 30 years, P&I
      // $849.44/mo; escrows $89.91/mo taxes + $90.75/mo insurance ($180.66
      // total). Prepayment penalty addendum: 5/4/3/2/1% of the amount
      // prepaid in years 1-5 (CD: as high as $6,990).
      propertyId: division1339.id,
      lender: "AmWest Funding Corp", loanType: "conventional (cash-out refi)", prepayPenaltyTerms: "5/4/3/2/1% of amount prepaid in years 1-5 (as high as $6,990)",
      originalAmount: 139800, originationDate: "2026-10-13",
      rate: 0.06125, termMonths: 360,
      currentBalance: 139800, balanceAsOf: "2026-10-13",
      monthlyTaxEscrow: 89.91, monthlyInsuranceEscrow: 90.75,
      notes: "Cash-out refi closed 10/13/2026 with AmWest Funding Corp. Rate (6.125% fixed), 30-year term, P&I ($849.44/mo), escrows (taxes $89.91/mo, insurance $90.75/mo) and the 5/4/3/2/1 prepayment penalty are confirmed from the Closing Disclosure and Note in 1339_Division_Noblesville_full_closing_package_20261013.pdf. Net proceeds to B2 Partners: $130,721.42 (received 10/16), to be distributed per the B2 capital stack method (agreed Dec 2026, payout timing pending CPA advice); see src/lib/b2-refi-distributions.ts." },
  ]);

  // ---------- Underwriting model (from VARE files) ----------
  await db.insert(underwritingModels).values([
    {
      // Updated 2026-12-20 to Patrick's current rehab plan file
      // (VARE_615_Cherry_Noblesville_20261220.xlsx), replacing the
      // 20260815 pre-purchase draft ($169,000 price / $51,010 rehab).
      propertyId: cherry615.id,
      sourceFile: "VARE_615_Cherry_Noblesville_20261220.xlsx",
      purchasePrice: 169900,
      rehabCostBudget: 40460,
      arv: 260000,
      projectedMonthlyRent: 1800,
      vacancyPct: 0.05,
      repairPct: 0.05,
      capexPct: 0.05,
      pmFeePct: 0.09,
      projectedYear1CashFlow: -741.35,
      projectedYear1TotalReturn: 39427.45,
      notes: "Year 1 total return figure is equity growth + cash flow per the underwriting model, not cash flow alone. rehabCostBudget ($40,460, incl. $3,000 contingency) is the Grand Total of the Renovation tab in Patrick's 2026-12-20 rehab plan; that tab also logs $30,974.52 of actual spend (Actuals column), which is in properties.rehabSpentToDate and itemized in maintenance_events. Projected refi in this file: 60% loan-to-ARV ($156,000) at 7%/30yr, $4,000 closing costs — a planning assumption, not real refi terms. Property tax $2,500/yr and insurance $85.42/mo are also this file's assumptions. Supersedes VARE_615_Cherry_Noblesville_20260815.xlsx (pre-purchase draft: $51,010 rehab).",
    },
    {
      propertyId: maumee808.id,
      sourceFile: "VARE_808_Maumee_Kokomo_20260627.xlsx",
      purchasePrice: 75000,
      rehabCostBudget: 53228.32,
      arv: 141000,
      projectedMonthlyRent: 1500,
      vacancyPct: 0.02,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.09,
      projectedYear1CashFlow: 120.05,
      projectedYear1TotalReturn: 5768.97,
      // The DSCR refi this file projected (Loan Amount $105,750 @
      // 6.75%/30yr) has since actually closed (6/26/2026) — see the loans
      // table entry, now populated with the real closing package terms
      // rather than a plan.
      notes: "Projected a future DSCR refi at $105,750 / 6.75% / 30yr — that refi has now closed; see the loans table for the confirmed terms. Real lease also now on file: $1,500/mo, tenants Lucas Rozumalski & Carly Fields, 3/24/2026-3/31/2027, matches this projection exactly.",
    },
    {
      propertyId: wash1611.id,
      sourceFile: "VARE_1611_S_Washington_Kokomo_20250826.xlsx",
      purchasePrice: 90000,
      rehabCostBudget: 29973,
      arv: 152000,
      projectedMonthlyRent: 1300,
      vacancyPct: 0.04,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.09,
      projectedYear1CashFlow: -1972.71,
      projectedYear1TotalReturn: 17175.07,
      notes: "This is the underwriting for the actual Aug-2025 DSCR refi (see the loans table entry for the resulting rate/term/loan amount/escrow), not a pre-purchase pro forma.",
    },
    {
      propertyId: wash738.id,
      sourceFile: "VARE_738_S_Washington_Kokomo_20250728.xlsx",
      purchasePrice: 100000,
      // Corrected 2026-08-31: last pass I read $43,489 of itemized work off
      // this file's "Renovation" tab and preferred it over the Inputs tab's
      // $0 Rehab Cost, assuming the Inputs cell was stale. Patrick clarified
      // that was backwards — the Renovation tab's link was pointing at a
      // different property's data left over from when this VARE file was
      // first created, and $0 rehab (turnkey acquisition) was correct all
      // along. He's sent a corrected master copy with that link fixed (now
      // genuinely empty/all-"No" on the Renovation tab), and re-running the
      // capex extraction against it correctly produces zero line items for
      // this property.
      rehabCostBudget: 0,
      arv: 100000,
      projectedMonthlyRent: 1150,
      vacancyPct: 0.02,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.09,
      projectedYear1CashFlow: 1288.59,
      projectedYear1TotalReturn: 1648.82,
      notes: "Turnkey acquisition (no rehab budgeted) — see the loans table entry for the resulting loan's rate/term/amount/escrow.",
    },
    {
      propertyId: mohawk5109.id,
      sourceFile: "VARE_5109_Mohawk_Kokomo_DRAFT_20250821.xlsx",
      purchasePrice: 95000,
      rehabCostBudget: 38619,
      arv: 148000,
      projectedMonthlyRent: 1400,
      vacancyPct: 0.04,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.09,
      projectedYear1CashFlow: -750.90,
      projectedYear1TotalReturn: 572.71,
      notes: "Filename says DRAFT, and this refi's projected terms ($103,600 loan) turned out a bit off from the actual closing (real loan was $105,000) — see the loans table entry, now populated with the confirmed closing package terms instead of this draft's guess.",
    },
    {
      propertyId: division1339.id,
      sourceFile: "VARE_1339_Division_Noblesville_20260730.xlsx",
      purchasePrice: 140000,
      rehabCostBudget: 66438.1,
      arv: 260000,
      projectedMonthlyRent: 1800,
      vacancyPct: 0.04,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.09,
      projectedYear1CashFlow: -1345.23,
      projectedYear1TotalReturn: 50522.18,
      // This file's projected refi ($156,000 @ 7%/30yr) was the plan; the
      // real refi closed 10/13/2026 at $139,800 (see the loans table).
      notes: "Projected a refi at $156,000 / 7% / 30yr. The actual cash-out refi closed 10/13/2026 at $139,800 with AmWest Funding Corp (see the loans table); proceeds go to Mike and the Household per the B2 Partners stack method (agreed Dec 2026, payout timing pending; src/lib/b2-refi-distributions.ts).",
    },
    {
      propertyId: kingston.id,
      sourceFile: "VARE_225_S_Kingston_Kokomo_20250924.xlsx",
      purchasePrice: 115000,
      rehabCostBudget: 7300,
      arv: 165900,
      projectedMonthlyRent: 1855,
      vacancyPct: 0.04,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.08,
      projectedYear1CashFlow: 563.61,
      projectedYear1TotalReturn: 43132.25,
      notes: "This is the actual acquisition underwriting (not the withdrawn combined 3-property file) — see the loans table entry for the resulting rate/term/loan amount/escrow, confirmed against 225_S_Kingston_Kokomo_ALTA_settlement_20251003.pdf.",
    },
    {
      propertyId: buckeye2000.id,
      sourceFile: "VARE_2000_S_Buckeye_Kokomo_20250731.xlsx",
      purchasePrice: 95000,
      rehabCostBudget: 6800,
      arv: 133300,
      projectedMonthlyRent: 1235,
      vacancyPct: 0.04,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.08,
      projectedYear1CashFlow: 2526.03,
      projectedYear1TotalReturn: 32511.79,
      notes: "This is the actual acquisition underwriting (not the withdrawn combined 3-property file) — see the loans table entry for the resulting rate/term/loan amount/escrow, confirmed against 2000_S_Buckeye_Kokomo_ALTA_settlement_20250827.pdf.",
    },
    {
      propertyId: hemlock.id,
      sourceFile: "VARE_4076_S_450E_Hemlock_20250731.xlsx",
      purchasePrice: 60000,
      rehabCostBudget: 4000,
      arv: 85900,
      projectedMonthlyRent: 815,
      vacancyPct: 0.04,
      repairPct: 0.04,
      capexPct: 0.04,
      pmFeePct: 0.08,
      projectedYear1CashFlow: 1441.54,
      projectedYear1TotalReturn: 20198.81,
      notes: "This is the actual acquisition underwriting (not the withdrawn combined 3-property file) — see the loans table entry for the resulting rate/term/loan amount/escrow, confirmed against 4076_S_450_E_Hemlock_ALTA_settlement_20250827.pdf.",
    },
    {
      propertyId: buckeyeBldg.id,
      sourceFile: "VARE_110_112_S._Buckeye_Kokomo.xlsx",
      purchasePrice: 206000,
      rehabCostBudget: 140000,
      arv: 450000,
      projectedMonthlyRent: 3200,
      vacancyPct: 0.05,
      repairPct: 0.05,
      capexPct: 0.05,
      pmFeePct: 0.10,
      projectedYear1CashFlow: -718.93,
      projectedYear1TotalReturn: 101598.46,
      notes: "Still mid-rehab as of this pass, so this underwriting is the only source for a projected NOI/cap rate until real PM statement activity starts. $3,200 projected monthly rent is the combined total across all 4 units (1 apartment + 3 office suites), not per-unit. ARV $450,000 vs. the $300,000 'PB estimate' currently in current_est_value — the PB estimate is Patrick's own mid-rehab ballpark, not a post-rehab appraisal, so the two aren't expected to match yet. Renovation tab's 21-item checklist ($83,620) imported into maintenance_events separately (see scripts/extract_vare_renovation.py) — noticeably below the $140,000 lump-sum rehab budget above, so there's likely non-itemized spend (e.g. the commercial office-suite build-out, which this residential-style checklist doesn't have line items for) not captured in that $83,620.",
    },
  ]);

  // ---------- Maintenance events (one-off, hand-entered — not from the VARE
  // Renovation-tab pipeline; see import-maintenance-events.ts for that) ----------
  await db.insert(maintenanceEvents).values([
    {
      // From BLT_Partners_LLC_Transaction_List_by_Date.csv (BLT Partners
      // LLC's shared checking account, which is NOT currently imported into
      // capital_contributions the way B2 Partners' is — this is the one
      // transaction pulled out of it by hand, per Patrick 2026-09-01.
      // Corrected same day: first attributed to 1611 S. Washington (going
      // on the similar-looking $4,000/$700 Cesario Lopez roofing checks in
      // the separate B2 Partners account), Patrick then clarified this
      // particular $3,600 one is actually 1139 Division St's new roof —
      // and that a third, ~$3,000 Cesario Lopez transaction for 1611 S.
      // Washington is real but hasn't shown up in any file provided yet.
      propertyId: division1139.id,
      category: "Roofing",
      description: "Roofing labor and materials — new roof",
      eventDate: "2026-04-01",
      cost: 3600,
      isCapex: true,
      notes: "Check 8003 to Cesario Lopez Ramirez, from BLT_Partners_LLC_Transaction_List_by_Date.csv (BLT Partners LLC checking, account 5200 Repairs & maintenance:5230 Roofing/Exterior repairs) — confirmed by Patrick as 1139 Division St, not to be confused with the similarly-named Cesario Lopez roofing checks in the B2 Partners LLC checking account (Checks 8005/8006, both 1339 Division) or the still-missing ~$3,000 1611 S. Washington one. The rest of that BLT Partners LLC file hasn't been mined for other property-specific capex yet — worth doing if there's more like this in there.",
    },
  ]);

  // ---------- 615 Cherry St rehab line items (2026-12-20 rehab plan) ----------
  // From VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab, which
  // has both a budget (Cost) and an Actuals column. Each line with actual
  // spend is a confirmed row (isPlanned: false); whatever budget remains on
  // a line (or the whole line, if nothing's been spent yet) is a planned
  // row (isPlanned: true), so confirmed + planned == the $40,460 budget
  // exactly ($30,974.52 spent + $9,485.48 remaining). GC actuals are a
  // single lump sum in the file, not split per GC line, so the 15 GC lines
  // are rolled into one row each way. These replace the 35 draft rows from
  // the 20260815 pre-purchase file that were loaded straight to production.
  await db.insert(maintenanceEvents).values([
    { propertyId: cherry615.id, category: "LVP", description: "bsmt", cost: 239, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "other flooring", description: "hall bath floor, and misc tile", cost: 332.02, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "lights", description: "bath light, hall, LR", cost: 75, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "fans", description: null, cost: 140, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "appliances", description: "frig, stove, w/d", cost: 2600, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "toilets", description: null, cost: 80, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "tree trimming", description: "trim large tree in back, small tree in front", cost: 1800, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "General contractor (all GC: line items)", description: "Lump-sum GC actuals: demo/dumpster, electrical, plumbing, drywall, tile, HW floors, carpentry, paint, deck, foundation, shed, exterior, clean, basement", cost: 25708.5, isCapex: true, isPlanned: false, notes: "Actual spend per the Actuals column of VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Exact spend date not on file." },
    { propertyId: cherry615.id, category: "LVP", description: "Remaining budget ($400 budgeted, $239.00 spent so far)", cost: 161, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "other flooring", description: "Remaining budget ($2,300 budgeted, $332.02 spent so far)", cost: 1967.98, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "lights", description: "Remaining budget ($150 budgeted, $75.00 spent so far)", cost: 75, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "fans", description: "Remaining budget ($150 budgeted, $140.00 spent so far)", cost: 10, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "appliances", description: "Remaining budget ($3,400 budgeted, $2,600.00 spent so far)", cost: 800, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "bathroom vanities", description: null, cost: 400, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "vanity faucets", description: null, cost: 80, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "toilets", description: "Remaining budget ($175 budgeted, $80.00 spent so far)", cost: 95, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "faucets/shower head", description: null, cost: 200, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "shower door", description: null, cost: 400, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "mirrors", description: null, cost: 160, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "towel racks/tp holder", description: null, cost: 25, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "bath fans", description: null, cost: 160, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "hvac vents", description: null, cost: 60, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "blinds", description: null, cost: 120, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "mailbox/numbers", description: null, cost: 100, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "contingency", description: null, cost: 3000, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
    { propertyId: cherry615.id, category: "General contractor (all GC: line items)", description: "Remaining GC budget ($27,380 budgeted, $25,708.50 spent so far)", cost: 1671.5, isCapex: true, isPlanned: true, notes: "Budgeted but not yet spent per VARE_615_Cherry_Noblesville_20261220.xlsx's Renovation tab (as of 2026-12-20). Planned, not actual spend." },
  ]);

  console.log("Seed complete.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
