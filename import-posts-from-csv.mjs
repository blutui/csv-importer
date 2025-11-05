import 'dotenv/config';
import fetch from 'node-fetch';
import fs from 'fs/promises';
import path from 'path';

/**
 * Import blog posts from a CSV file.
 *
 * Each CSV row is turned into an object using the header row as keys, and
 * POSTed to the posts endpoint. Values are sent as strings by default.
 * If you want to auto-cast JSON, enable AUTO_JSON=1.
 *
 * Environment variables (CLI flags override env):
 *   HANDLE            Workspace/site handle, e.g. "mysite"
 *   TOKEN             Admin API token
 *   CSV               Absolute or relative path to the CSV file
 *   DRY_RUN=1         If set, do not perform POSTs; only log actions
 *   RATE_LIMIT_MS     Milliseconds to wait between POSTs (default 200)
 *   AUTO_JSON=1       If set, parse values that look like JSON (e.g. {..}, [..])
 *   WRAP_KEY          Optional key to wrap payload, e.g. WRAP_KEY=data -> { data: row }
 *   BASE_PATH         Optional override for the API base path (default 'admin/api')
 *   POSTS_PATH        Optional override for posts path (default 'posts')
 *   BLOG_ID           Optional default blog ID; used if CSV row lacks "blog"
 *
 * CSV columns should match the posts API fields. Common fields:
 *   title, slug, content, author, blog, publish_date, feature_image
 *
 * CLI flags (override env):
 *   --handle=...
 *   --token=...
 *   --csv=...          Path to CSV
 *   --dry-run          Same as DRY_RUN=1
 *   --rate=...         Same as RATE_LIMIT_MS
 *   --auto-json        Same as AUTO_JSON=1
 *   --wrap-key=...
 *   --base-path=...
 *   --posts-path=...
 *   --blog-id=...      Default blog ID if a row lacks "blog"
 *
 * Example:
 *   node import-posts-from-csv.mjs \
 *     --handle=mytarget \
 *     --token=ey... \
 *     --csv=./posts.csv \
 *     --dry-run
 */

/* ==================
 * Arg / Env parsing
 * ================== */

function parseArgs(argv) {
  const out = {};
  for (const arg of argv.slice(2)) {
    if (!arg.startsWith('--')) continue;
    const [rawKey, ...rest] = arg.slice(2).split('=');
    const key = rawKey.trim();
    const value = rest.length > 0 ? rest.join('=') : 'true';
    out[key] = value;
  }
  return out;
}

const ARGS = parseArgs(process.argv);

const HANDLE         = ARGS.handle        || process.env.HANDLE;
const TOKEN          = ARGS.token         || process.env.TOKEN;
const CSV_PATH       = ARGS.csv           || process.env.CSV;
const DRY_RUN        = ARGS['dry-run'] === 'true' || process.env.DRY_RUN === '1';
const RATE_LIMIT_MS  = Number(ARGS.rate || process.env.RATE_LIMIT_MS || 200);
const AUTO_JSON      = ARGS['auto-json'] === 'true' || process.env.AUTO_JSON === '1';
const WRAP_KEY       = ARGS['wrap-key'] || process.env.WRAP_KEY || '';
const BASE_PATH      = ARGS['base-path'] || process.env.BASE_PATH || 'admin/api';
const POSTS_PATH     = ARGS['posts-path'] || process.env.POSTS_PATH || 'posts';
const DEFAULT_BLOG_ID= ARGS['blog-id'] || process.env.BLOG_ID || '';

if (!HANDLE || !TOKEN || !CSV_PATH) {
  console.error('Missing required configuration. Need HANDLE, TOKEN, CSV.');
  process.exit(1);
}

/* ==================
 * HTTP helpers
 * ================== */

const jsonHeaders = (token) => ({
  'Authorization': `Bearer ${token}`,
  'Content-Type': 'application/json',
});

function buildPostsUrl(handle) {
  const base = `https://${handle}.blutui.com/${BASE_PATH}`.replace(/\/$/, '');
  const tail = String(POSTS_PATH).replace(/^\//, '');
  return `${base}/${tail}`;
}

async function postPost({ handle, token, payload }) {
  const url = buildPostsUrl(handle);
  const res = await fetch(url, {
    method: 'POST',
    headers: jsonHeaders(token),
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = json?.message || text || `HTTP ${res.status}`;
    throw new Error(`POST ${url} failed (${res.status}): ${msg}`);
  }
  return json ?? text;
}

/* ==================
 * CSV parsing (RFC4180-ish)
 * ================== */

function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        const next = line[i + 1];
        if (next === '"') {
          current += '"';
          i++; // skip escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === ',') {
        fields.push(current);
        current = '';
      } else if (ch === '"') {
        inQuotes = true;
      } else {
        current += ch;
      }
    }
  }
  fields.push(current);
  return fields;
}

function splitCsvLines(input) {
  // Support CRLF and LF
  const rawLines = input.split(/\r?\n/);
  // Handle potential trailing newline resulting in empty last row
  return rawLines.filter((l, idx) => !(idx === rawLines.length - 1 && l === ''));
}

function parseCsvToObjects(csvText) {
  const lines = splitCsvLines(csvText);
  if (lines.length === 0) return [];
  const headerFields = parseCsvLine(lines[0]).map(h => h.trim());
  const rows = [];

  for (let r = 1; r < lines.length; r++) {
    const line = lines[r];
    if (!line.trim()) continue;
    const values = parseCsvLine(line);
    const obj = {};
    for (let c = 0; c < headerFields.length; c++) {
      const key = headerFields[c] || '';
      if (!key) continue; // skip empty header columns
      const raw = values[c] ?? '';
      obj[key] = AUTO_JSON && looksLikeJson(raw) ? safeParseJson(raw) : raw;
    }
    rows.push(obj);
  }
  return rows;
}

function looksLikeJson(s) {
  if (typeof s !== 'string') return false;
  const t = s.trim();
  if (t.length < 2) return false;
  const first = t[0];
  const last = t[t.length - 1];
  return (first === '{' && last === '}') || (first === '[' && last === ']');
}

function safeParseJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/* ==================
 * Main
 * ================== */

async function main() {
  const resolvedCsv = path.resolve(process.cwd(), CSV_PATH);
  console.log(`Reading CSV: ${resolvedCsv}`);
  const csvText = await fs.readFile(resolvedCsv, 'utf8');
  const rows = parseCsvToObjects(csvText);
  console.log(`Parsed ${rows.length} rows from CSV.`);

  if (rows.length === 0) {
    console.log('Nothing to import.');
    return;
  }

  let created = 0, failed = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];

    // Fill blog ID from env/flag if missing in the row
    const enriched = { ...row };
    if (!enriched.blog && DEFAULT_BLOG_ID) {
      enriched.blog = DEFAULT_BLOG_ID;
    }
    if (!enriched.blog) {
      failed++;
      console.error(`FAIL [${i + 1}/${rows.length}] missing required "blog" id (set BLOG_ID env or --blog-id, or include blog column).`);
      continue;
    }

    // Ensure feature_image from CSV is passed through (already present in row if provided)
    const payload = WRAP_KEY ? { [WRAP_KEY]: enriched } : enriched;

    try {
      if (DRY_RUN) {
        console.log(`[DRY RUN] Would create post:`, row);
      } else {
        const resp = await postPost({ handle: HANDLE, token: TOKEN, payload });
        created++;
        const id = resp?.id ?? resp?.data?.id ?? 'n/a';
        const slug = row?.slug ?? resp?.slug ?? resp?.data?.slug ?? 'n/a';
        console.log(`CREATED [${i + 1}/${rows.length}]: id=${id} slug=${slug}`);
      }
    } catch (err) {
      failed++;
      console.error(`FAIL [${i + 1}/${rows.length}] creating post: ${err.message}`);
    }

    if (RATE_LIMIT_MS > 0) await wait(RATE_LIMIT_MS);
  }

  console.log('---');
  console.log(`Done. Created: ${created}, Failed: ${failed}, Skipped (dry): ${DRY_RUN ? rows.length - failed : 0}`);
}

main().catch((e) => {
  console.error('Fatal error:', e);
  process.exit(1);
});


