#!/usr/bin/env python3
"""RecallGuard quickstart CLI (Python 3 standard library only, zero pip installs).

Checks the free RecallGuard API health endpoint and screens product names,
brands, or UPC/GTIN barcodes against official US and Canadian recall records
using the free guard endpoint (1 to 10 items per call).

Usage:
  python3 recallguard_check.py
  python3 recallguard_check.py --json health.json --csv sources.csv
  python3 recallguard_check.py --item "Snuga Swing|Fisher-Price" --item "Duracell batteries||041333415017"
  python3 recallguard_check.py --items-csv catalog.csv --json results.json --csv results.csv

Informational only. A "no match" result is not a safety certification.
"""
import argparse
import csv
import json
import sys
import urllib.error
import urllib.request

DEFAULT_BASE = "https://recallguard-api.vercel.app"
USER_AGENT = "recallguard-quickstart/1.0 (+https://github.com/roblambert9/recallguard-quickstart)"
MAX_ITEMS_PER_CALL = 10


def get_json(url, timeout):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.load(resp)


def post_json(url, payload, timeout):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, method="POST",
        headers={"User-Agent": USER_AGENT, "Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.load(resp)


def parse_item(spec):
    """Parse 'name|brand|upc'. Missing trailing parts are allowed."""
    parts = [p.strip() for p in spec.split("|")]
    while len(parts) < 3:
        parts.append("")
    item = {}
    if parts[0]:
        item["name"] = parts[0]
    if parts[1]:
        item["brand"] = parts[1]
    if parts[2]:
        item["upc"] = parts[2]
    if "name" not in item and "upc" not in item:
        raise ValueError("each --item needs at least a name or a upc: " + spec)
    return item


def read_items_csv(path):
    items = []
    with open(path, newline="", encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        fields = {(f or "").strip().lower(): f for f in (reader.fieldnames or [])}
        if "name" not in fields and "upc" not in fields:
            raise ValueError("CSV needs a 'name' or 'upc' column (optional 'brand')")
        for row in reader:
            item = {}
            for key in ("name", "brand", "upc"):
                if key in fields:
                    val = (row.get(fields[key]) or "").strip()
                    if val:
                        item[key] = val
            if "name" in item or "upc" in item:
                items.append(item)
    return items


def clean_result(row):
    """Keep only the documented screening fields from each result row."""
    inp = row.get("input") or {}
    return {
        "name": inp.get("name"),
        "brand": inp.get("brand"),
        "upc": inp.get("upc"),
        "has_recall": bool(row.get("has_recall")),
        "match_count": row.get("match_count", 0),
        "highest_severity": row.get("highest_severity"),
        "sources": row.get("sources") or [],
        "matched_record_ids": row.get("matched_record_ids") or [],
    }


def screen_items(base, items, timeout):
    rows = []
    for start in range(0, len(items), MAX_ITEMS_PER_CALL):
        batch = items[start:start + MAX_ITEMS_PER_CALL]
        res = post_json(base + "/api/v1/guard", {"items": batch}, timeout)
        rows.extend(clean_result(r) for r in res.get("results", []))
    return rows


def write_json(path, obj):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, indent=2, sort_keys=False)
        fh.write("\n")


def write_health_csv(path, health):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["source", "records", "share_of_dataset_pct"])
        total = health.get("dataset_count") or 0
        for src, count in sorted((health.get("sources") or {}).items(), key=lambda kv: (-kv[1], kv[0])):
            share = round(100.0 * count / total, 2) if total else 0.0
            w.writerow([src, count, share])


def write_results_csv(path, rows):
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(["name", "brand", "upc", "has_recall", "match_count", "highest_severity", "sources", "matched_record_ids"])
        for r in rows:
            w.writerow([
                r["name"] or "", r["brand"] or "", r["upc"] or "", r["has_recall"], r["match_count"],
                r["highest_severity"] or "", ";".join(r["sources"]), ";".join(r["matched_record_ids"]),
            ])


def main(argv=None):
    ap = argparse.ArgumentParser(description="Check RecallGuard API health and screen items for recalls (stdlib only).")
    ap.add_argument("--base", default=DEFAULT_BASE, help="API base URL (default: %(default)s)")
    ap.add_argument("--item", action="append", default=[], metavar="NAME|BRAND|UPC",
                    help="item to screen; repeat for more items")
    ap.add_argument("--items-csv", metavar="FILE", help="CSV with name, brand, upc columns to screen")
    ap.add_argument("--json", metavar="FILE", help="write the JSON summary to FILE")
    ap.add_argument("--csv", metavar="FILE", help="write a CSV summary to FILE (sources, or results if screening)")
    ap.add_argument("--timeout", type=float, default=20.0, help="HTTP timeout in seconds (default: %(default)s)")
    args = ap.parse_args(argv)
    base = args.base.rstrip("/")

    try:
        health = get_json(base + "/api/v1/health", args.timeout)
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        print("ERROR: could not reach RecallGuard health endpoint:", exc, file=sys.stderr)
        return 2

    sources = health.get("sources") or {}
    summary = {
        "api": base,
        "status": health.get("status"),
        "dataset_count": health.get("dataset_count"),
        "dataset_built_at": health.get("dataset_built_at"),
        "date_min": health.get("date_min"),
        "date_max": health.get("date_max"),
        "source_count": len(sources),
        "sources": dict(sorted(sources.items(), key=lambda kv: (-kv[1], kv[0]))),
    }

    print("RecallGuard API:", base)
    print("  status:           ", summary["status"])
    print("  records:          ", summary["dataset_count"])
    print("  dataset built at: ", summary["dataset_built_at"])
    print("  coverage dates:   ", summary["date_min"], "to", summary["date_max"])
    print("  sources:          ", summary["source_count"])
    for src, count in summary["sources"].items():
        print("    - %-52s %6d" % (src, count))

    items = []
    try:
        for spec in args.item:
            items.append(parse_item(spec))
        if args.items_csv:
            items.extend(read_items_csv(args.items_csv))
    except (ValueError, OSError) as exc:
        print("ERROR:", exc, file=sys.stderr)
        return 2

    if items:
        try:
            rows = screen_items(base, items, args.timeout)
        except urllib.error.HTTPError as exc:
            print("ERROR: guard request failed with HTTP", exc.code, file=sys.stderr)
            return 2
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            print("ERROR: guard request failed:", exc, file=sys.stderr)
            return 2
        flagged = sum(1 for r in rows if r["has_recall"])
        summary["screening"] = {
            "checked_items": len(rows),
            "flagged_items": flagged,
            "verdict": "FLAGGED_ITEMS_FOUND" if flagged else "NO_MATCHES",
            "results": rows,
        }
        print()
        print("Screening: checked", len(rows), "item(s), flagged", flagged)
        for r in rows:
            label = r["name"] or ("UPC " + (r["upc"] or ""))
            if r["has_recall"]:
                print("  - %s: FLAGGED (matches=%s, severity=%s, ids=%s)" % (
                    label, r["match_count"], r["highest_severity"], ", ".join(r["matched_record_ids"])))
            else:
                print("  - %s: no match" % label)
        print("Informational only: confirm any flagged item against the official agency notice.")
        if args.csv:
            write_results_csv(args.csv, rows)
            print("Wrote CSV:", args.csv)
    elif args.csv:
        write_health_csv(args.csv, health)
        print("Wrote CSV:", args.csv)

    if args.json:
        write_json(args.json, summary)
        print("Wrote JSON:", args.json)
    return 0


if __name__ == "__main__":
    sys.exit(main())
