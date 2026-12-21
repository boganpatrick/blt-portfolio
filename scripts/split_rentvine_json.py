"""Split the JSON array printed by scripts/rentvine_fetch_snippet.js into one
file per statement (the layout import-pm-reports.ts reads), refusing any
statement whose line items don't reconcile to its own balances."""
import json, os, sys

src, out_dir = sys.argv[1], sys.argv[2]
os.makedirs(out_dir, exist_ok=True)
for stmt in json.load(open(src)):
    b, e = stmt["summary"]["beginning_balance"], stmt["summary"]["ending_balance"]
    recon = round(b + sum(li["amount"] for li in stmt["line_items"]) - e, 2)
    if recon != 0:
        sys.exit(f"{stmt['source_file']}: line items off by {recon} — not writing anything for it")
    stmt.pop("_check", None)
    path = os.path.join(out_dir, stmt["source_file"] + ".json")
    json.dump(stmt, open(path, "w"), indent=1)
    print(f"{stmt['entity_label']:22} {stmt['period_start']}  {len(stmt['line_items']):3} items  -> {path}")
