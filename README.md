# RecallGuard Quickstart

Zero-install command line quickstart for the free [RecallGuard API](https://recallguard-api.vercel.app/api/v1/health) by Nano Empire AI.

RecallGuard screens product names, brands, and UPC/GTIN barcodes against a normalized corpus of official US and Canadian recall records from CPSC, FDA (food, drug, device), Health Canada, Transport Canada, and CFIA. It is useful for resellers, marketplace sellers, procurement checks, and AI agents that want a quick recall signal before listing, buying, or shipping.

**Live dataset (verified Tuesday, Dec 22, 2026):** 54,722 recall records, dataset built 2026-12-17, covering recall dates from 1991-07-17 to 2026-12-17 across 13 source feeds.

- Python script: standard library only (`urllib.request`, `json`, `csv`, `argparse`). No pip installs.
- Node.js script: Node.js 18 or newer with built-in `fetch`. No npm installs.

## Quickstart

```bash
git clone https://github.com/roblambert9/recallguard-quickstart.git
cd recallguard-quickstart

# 1. Check API health, dataset size, build date, and source coverage
python3 recallguard_check.py
node recallguard_check.mjs

# 2. Save the health summary as JSON and the per-source counts as CSV
python3 recallguard_check.py --json examples/health_sample.json --csv examples/health_sources_sample.csv

# 3. Screen a few items (format: "name|brand|upc", brand and upc optional)
python3 recallguard_check.py --item "Snuga Swing|Fisher-Price" --item "Duracell batteries||041333415017"

# 4. Screen a CSV catalog with name, brand, and upc columns and save the results
python3 recallguard_check.py --items-csv catalog.csv --json results.json --csv results.csv
node recallguard_check.mjs --items-csv catalog.csv --json results.json --csv results.csv
```

Items are sent to the free guard endpoint in batches of up to 10. Each item needs at least a name or a UPC.

## Sample output (live run, Dec 22, 2026)

```text
RecallGuard API: https://recallguard-api.vercel.app
  status:            ok
  records:           54722
  dataset built at:  2026-12-17T18:29:49Z
  coverage dates:    1991-07-17 to 2026-12-17
  sources:           13
    - fda-device                                            11687
    - health-canada-medical-devices                          8676
    - health-canada-tc                                       7202
    - fda-food                                               6406
    - health-canada-cfia                                     5328
    - health-canada-consumer-product-safety                  5215
    - fda-drug                                               3509
    - health-canada-drugs-and-health-products                1938
    - health-canada-communications-and-public-affairs-branch   1814
    - cpsc                                                   1625
    - health-canada-marketed-health-products                 1161
    - health-canada-controlled-substances-and-cannabis         99
    - health-canada-hc                                         62

Screening: checked 2 item(s), flagged 1
  - Snuga Swing: FLAGGED (matches=2, severity=serious, ids=ca-hc-76309, cpsc-25009)
  - Duracell batteries: no match
Informational only: confirm any flagged item against the official agency notice.
```

Saved samples from the live health check:

- [`examples/health_sample.json`](examples/health_sample.json)
- [`examples/health_sources_sample.csv`](examples/health_sources_sample.csv)

## Options

| Option | Description |
|---|---|
| `--item "NAME\|BRAND\|UPC"` | Item to screen. Repeat for more items. |
| `--items-csv FILE` | CSV with `name`, `brand`, `upc` columns to screen. |
| `--json FILE` | Write the JSON summary (health plus screening results). |
| `--csv FILE` | Write a CSV summary: per-source counts, or screening results if items were given. |
| `--base URL` | API base URL (default `https://recallguard-api.vercel.app`). |
| `--timeout SECONDS` | HTTP timeout (default 20). |

Exit code is 0 on success and 2 on input or network errors.

## Free API endpoints used

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/health` | Service status, record count, dataset build time, source breakdown |
| POST | `/api/v1/guard` | Screen 1 to 10 items and return a boolean recall signal per item |

The guard response also carries metadata that these scripts intentionally drop, so the JSON and CSV output only contain the documented screening fields: input, `has_recall`, `match_count`, `highest_severity`, `sources`, and `matched_record_ids`.

## Honest limits

- Matching is text and barcode based. Generic product names can produce loose matches, so review flagged items before acting.
- Recall coverage depends on what the source agencies publish and when the dataset was last built. Check `dataset_built_at` on the health endpoint.
- Results are informational and are not legal, regulatory, or safety certification advice. A "no match" result is not a safety certification.

## Catalog checks and MCP audit (Stripe checkout)

For a full catalog rather than a few items, the RecallGuard storefront page lists one-time Stripe checkouts with instant-download delivery pages:

| Product | Price | Link |
|---|---|---|
| RecallGuard MCP API overview and delivery details | | https://nanoempire-bidshield-store.vercel.app/recallguard-mcp-api |
| Catalog Check Starter (up to 500 SKUs) | $29 USD one-time | https://buy.stripe.com/8x23cw3zKdTxbCz2RGfAc0g |
| Catalog Check Plus (up to 5,000 SKUs) | $79 USD one-time | https://buy.stripe.com/bJe7sM1rC7v94a7dwkfAc0h |
| MCP Tool Metering Readiness Audit | $99 USD one-time | https://buy.stripe.com/28EcN61rC9Dh6if1NCfAc01 |

Storefront: https://nanoempire-bidshield-store.vercel.app/

Questions: rob@nanoempireai.com

Nano Empire AI, Ontario sole proprietorship (BIN 1001588531)

## License

MIT License. See [LICENSE](LICENSE).
