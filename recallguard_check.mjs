#!/usr/bin/env node
// RecallGuard quickstart CLI (Node.js 18+ with built-in fetch, zero dependencies).
//
// Checks the free RecallGuard API health endpoint and screens product names,
// brands, or UPC/GTIN barcodes against official US and Canadian recall records
// using the free guard endpoint (1 to 10 items per call).
//
// Usage:
//   node recallguard_check.mjs
//   node recallguard_check.mjs --json health.json --csv sources.csv
//   node recallguard_check.mjs --item "Snuga Swing|Fisher-Price" --item "Duracell batteries||041333415017"
//   node recallguard_check.mjs --items-csv catalog.csv --json results.json --csv results.csv
//
// Informational only. A "no match" result is not a safety certification.

import fs from "node:fs";

const DEFAULT_BASE = "https://recallguard-api.vercel.app";
const USER_AGENT = "recallguard-quickstart/1.0 (+https://github.com/roblambert9/recallguard-quickstart)";
const MAX_ITEMS_PER_CALL = 10;

const HELP = `Usage: node recallguard_check.mjs [options]

Options:
  --base URL              API base URL (default: ${DEFAULT_BASE})
  --item NAME|BRAND|UPC   item to screen; repeat for more items
  --items-csv FILE        CSV with name, brand, upc columns to screen
  --json FILE             write the JSON summary to FILE
  --csv FILE              write a CSV summary to FILE (sources, or results if screening)
  --timeout SECONDS       HTTP timeout in seconds (default: 20)
  -h, --help              show this help
`;

function parseArgs(argv) {
  const args = { base: DEFAULT_BASE, item: [], itemsCsv: null, json: null, csv: null, timeout: 20, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error("missing value for " + a);
      return argv[++i];
    };
    if (a === "-h" || a === "--help") args.help = true;
    else if (a === "--base") args.base = next();
    else if (a === "--item") args.item.push(next());
    else if (a === "--items-csv") args.itemsCsv = next();
    else if (a === "--json") args.json = next();
    else if (a === "--csv") args.csv = next();
    else if (a === "--timeout") args.timeout = Number(next());
    else throw new Error("unknown option: " + a);
  }
  return args;
}

async function getJson(url, timeout) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(timeout * 1000),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + " from " + url);
  return res.json();
}

async function postJson(url, payload, timeout) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "User-Agent": USER_AGENT, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeout * 1000),
  });
  if (!res.ok) throw new Error("HTTP " + res.status + " from " + url);
  return res.json();
}

function parseItem(spec) {
  const parts = spec.split("|").map((p) => p.trim());
  while (parts.length < 3) parts.push("");
  const item = {};
  if (parts[0]) item.name = parts[0];
  if (parts[1]) item.brand = parts[1];
  if (parts[2]) item.upc = parts[2];
  if (!item.name && !item.upc) throw new Error("each --item needs at least a name or a upc: " + spec);
  return item;
}

// Minimal RFC 4180 style CSV parser (handles quoted fields and commas inside quotes).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

function readItemsCsv(path) {
  const rows = parseCsv(fs.readFileSync(path, "utf8"));
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const idx = { name: header.indexOf("name"), brand: header.indexOf("brand"), upc: header.indexOf("upc") };
  if (idx.name < 0 && idx.upc < 0) throw new Error("CSV needs a 'name' or 'upc' column (optional 'brand')");
  const items = [];
  for (const r of rows.slice(1)) {
    const item = {};
    for (const key of ["name", "brand", "upc"]) {
      if (idx[key] >= 0) {
        const val = (r[idx[key]] || "").trim();
        if (val) item[key] = val;
      }
    }
    if (item.name || item.upc) items.push(item);
  }
  return items;
}

function cleanResult(row) {
  const inp = row.input || {};
  return {
    name: inp.name ?? null,
    brand: inp.brand ?? null,
    upc: inp.upc ?? null,
    has_recall: Boolean(row.has_recall),
    match_count: row.match_count ?? 0,
    highest_severity: row.highest_severity ?? null,
    sources: row.sources || [],
    matched_record_ids: row.matched_record_ids || [],
  };
}

async function screenItems(base, items, timeout) {
  const rows = [];
  for (let start = 0; start < items.length; start += MAX_ITEMS_PER_CALL) {
    const batch = items.slice(start, start + MAX_ITEMS_PER_CALL);
    const res = await postJson(base + "/api/v1/guard", { items: batch }, timeout);
    for (const r of res.results || []) rows.push(cleanResult(r));
  }
  return rows;
}

function csvCell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function writeCsv(path, header, rows) {
  const lines = [header, ...rows].map((r) => r.map(csvCell).join(","));
  fs.writeFileSync(path, lines.join("\n") + "\n", "utf8");
}

function writeJson(path, obj) {
  fs.writeFileSync(path, JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function sortedSources(sources) {
  return Object.fromEntries(
    Object.entries(sources || {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
  );
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error("ERROR:", err.message);
    return 2;
  }
  if (args.help) { process.stdout.write(HELP); return 0; }
  const base = args.base.replace(/\/+$/, "");

  let health;
  try {
    health = await getJson(base + "/api/v1/health", args.timeout);
  } catch (err) {
    console.error("ERROR: could not reach RecallGuard health endpoint:", err.message);
    return 2;
  }

  const sources = sortedSources(health.sources);
  const summary = {
    api: base,
    status: health.status,
    dataset_count: health.dataset_count,
    dataset_built_at: health.dataset_built_at,
    date_min: health.date_min,
    date_max: health.date_max,
    source_count: Object.keys(sources).length,
    sources,
  };

  console.log("RecallGuard API:", base);
  console.log("  status:           ", summary.status);
  console.log("  records:          ", summary.dataset_count);
  console.log("  dataset built at: ", summary.dataset_built_at);
  console.log("  coverage dates:   ", summary.date_min, "to", summary.date_max);
  console.log("  sources:          ", summary.source_count);
  for (const [src, count] of Object.entries(sources)) {
    console.log("    - " + src.padEnd(52) + " " + String(count).padStart(6));
  }

  const items = [];
  try {
    for (const spec of args.item) items.push(parseItem(spec));
    if (args.itemsCsv) items.push(...readItemsCsv(args.itemsCsv));
  } catch (err) {
    console.error("ERROR:", err.message);
    return 2;
  }

  if (items.length) {
    let rows;
    try {
      rows = await screenItems(base, items, args.timeout);
    } catch (err) {
      console.error("ERROR: guard request failed:", err.message);
      return 2;
    }
    const flagged = rows.filter((r) => r.has_recall).length;
    summary.screening = {
      checked_items: rows.length,
      flagged_items: flagged,
      verdict: flagged ? "FLAGGED_ITEMS_FOUND" : "NO_MATCHES",
      results: rows,
    };
    console.log();
    console.log("Screening: checked", rows.length, "item(s), flagged", flagged);
    for (const r of rows) {
      const label = r.name || "UPC " + (r.upc || "");
      if (r.has_recall) {
        console.log(`  - ${label}: FLAGGED (matches=${r.match_count}, severity=${r.highest_severity}, ids=${r.matched_record_ids.join(", ")})`);
      } else {
        console.log(`  - ${label}: no match`);
      }
    }
    console.log("Informational only: confirm any flagged item against the official agency notice.");
    if (args.csv) {
      writeCsv(args.csv, ["name", "brand", "upc", "has_recall", "match_count", "highest_severity", "sources", "matched_record_ids"],
        rows.map((r) => [r.name, r.brand, r.upc, r.has_recall ? "True" : "False", r.match_count, r.highest_severity, r.sources.join(";"), r.matched_record_ids.join(";")]));
      console.log("Wrote CSV:", args.csv);
    }
  } else if (args.csv) {
    const total = health.dataset_count || 0;
    writeCsv(args.csv, ["source", "records", "share_of_dataset_pct"],
      Object.entries(sources).map(([src, count]) => [src, count, total ? (Math.round((10000 * count) / total) / 100).toFixed(2).replace(/\.?0+$/, (m) => (m.includes(".") ? "" : m)) : "0"]));
    console.log("Wrote CSV:", args.csv);
  }

  if (args.json) {
    writeJson(args.json, summary);
    console.log("Wrote JSON:", args.json);
  }
  return 0;
}

main().then((code) => { process.exitCode = code; });
