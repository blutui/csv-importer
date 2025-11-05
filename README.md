### CSV → Blutui import scripts

Two utilities to bulk-import data into Blutui from CSV files:
- import-collection-from-csv.mjs: creates entries in a specific collection
- import-posts-from-csv.mjs: creates blog posts

Both scripts read configuration from CLI flags or environment variables (via .env) and support a dry-run mode.

### Prerequisites
- Node.js 18+ recommended
- Install deps in this folder:
```bash
npm install
```

### Environment variables
Create a .env file in this folder (values can also be passed as CLI flags):
```bash
# Common
HANDLE=your-site-handle          # e.g. mysite
TOKEN=your-admin-api-token
CSV=./path/to/file.csv           # optional if you pass --csv
DRY_RUN=1                        # set to 1 for dry run (no API writes)
RATE_LIMIT_MS=200                # delay between requests (ms)
AUTO_JSON=1                      # auto-parse values that look like JSON
WRAP_KEY=                        # optional: wrap payload, e.g. data → {"data": row}
BASE_PATH=admin/api              # override only if needed

# Posts script only
POSTS_PATH=posts                 # override only if needed
BLOG_ID=                         # default blog id if your CSV lacks a `blog` column

# Collection script only
ENTRIES_PATH=collections/:collection/entries  # override only if needed
```

### 1) Import a collection from CSV
- CSV headers become the request payload keys. See `collection_example.csv`.
- Example (CLI flags):
```bash
node import-collection-from-csv.mjs \
  --handle=mysite \
  --token=YOUR_TOKEN \
  --collection=products \
  --csv=./collection_example.csv \
  --dry-run
```
- Example (with npm script, from this folder):
```bash
npm run import-collection-from-csv -- \
  --handle=mysite \
  --token=YOUR_TOKEN \
  --collection=products \
  --csv=./collection_example.csv \
  --dry-run
```
- Useful flags:
  - `--rate=250` throttle requests (ms)
  - `--auto-json` parse fields like `{...}` or `[...]` into JSON
  - `--wrap-key=data` send `{ "data": row }` instead of raw row
  - `--base-path=...` and `--entries-path=...` to override API paths

### 2) Import posts from CSV
- CSV headers should match posts API fields. Common: `title, slug, content, author, blog, publish_date, feature_image`. See `posts_example.csv`.
- Each row must include a `blog` id, or you must provide a default via `BLOG_ID`/`--blog-id`.
- Example (CLI flags):
```bash
node import-posts-from-csv.mjs \
  --handle=mysite \
  --token=YOUR_TOKEN \
  --csv=./posts_example.csv \
  --blog-id=YOUR_BLOG_ID \
  --dry-run
```
- Example (with npm script, from this folder):
```bash
npm run import-posts-from-csv -- \
  --handle=mysite \
  --token=YOUR_TOKEN \
  --csv=./posts_example.csv \
  --blog-id=YOUR_BLOG_ID \
  --dry-run
```
- Useful flags:
  - `--rate=250` throttle requests (ms)
  - `--auto-json` parse fields like `{...}` or `[...]` into JSON
  - `--wrap-key=data` send `{ "data": row }`
  - `--base-path=...` and `--posts-path=...` to override API paths

### CSV tips
- Ensure the first row contains headers; each subsequent row is an item.
- Quotes and commas inside values are supported (RFC4180-ish parsing).
- Turn on `AUTO_JSON` or `--auto-json` to automatically parse JSON-like fields.

### Recommended flow
1) Start with `--dry-run` to verify parsing and payload shape.
2) Remove `--dry-run` to perform the import.
3) Adjust `--rate` if you need more/less throttling.

### Troubleshooting
- Missing configuration: the scripts will exit if required values are absent. For collections: `HANDLE, TOKEN, COLLECTION, CSV`. For posts: `HANDLE, TOKEN, CSV` and either `blog` per-row or `BLOG_ID/--blog-id`.
- API errors: the scripts print HTTP status and message per failed row to help you pinpoint issues.

