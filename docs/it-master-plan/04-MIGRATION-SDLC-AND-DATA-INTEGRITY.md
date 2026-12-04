# Volume 04 — Cloud Infrastructure Migration Plan, SDLC Governance & Database/Inventory Integrity

> **Covers:** Master Plan **Section 11 (Cloud Infrastructure Migration Playbooks & Vendor Lock-In)**, **Section 12 (Development, Staging & Production Management)**, and **Section 13 (Database & Inventory Integrity Deep Dive)**.  
> **Parent Index:** [00-MASTER-OVERVIEW.md](./00-MASTER-OVERVIEW.md)

---

## 11. Cloud Infrastructure Migration Plan

### 11.1 Vendor Lock-In Assessment

| Provider | Current Lock-In Level | Verified Provider-Specific Coupling in Codebase | Practical De-Coupling Actions |
|---|---|---|---|
| **Vercel** | **LOW–MEDIUM** | `vercel.json` (1 cron), `@vercel/analytics`, `@vercel/speed-insights`, `process.env.VERCEL` check in `backupService.js:183`, `maxDuration` route exports, `unstable_cache` / ISR. **Core Next.js 14 App Router is 100% portable via `output: 'standalone'`!** | Add a tested `Dockerfile` + `output: 'standalone'` build option; move dead-stock cron to GitHub Actions/external scheduler if migrating; guard Vercel analytics imports. |
| **MongoDB Atlas** | **LOW** | Standard `mongoose@^8.3.0` + `mongodb@^6.20.0` wire protocol (`lib/db/connect.js`, `backupCore.mjs`). Zero Atlas-specific App Services, Triggers, or `$search` operators used today `[VERIFIED]`. | Keep using standard MongoDB APIs; avoid Atlas-only Triggers so any MongoDB 8.x replica set (AWS EC2, DigitalOcean Managed MongoDB, Percona, self-hosted) is a drop-in swap. |
| **Cloudflare R2** | **LOW** | Accessed via standard **AWS S3 SDK** (`@aws-sdk/client-s3`) in `lib/utils/r2Upload.js`. **Only lock-in risk:** raw `pub-*.r2.dev` URLs stored directly inside `products.heroImage`/`gallery` & `floorlayouts`! | **CRITICAL IMPROVEMENT:** Attach a company-owned custom domain (`https://media.regalhoreca.com`) to R2 (and migrate stored URLs once) — then migrating R2 → AWS S3/CloudFront/B2 requires **zero database URL rewrites**, only a single DNS CNAME flip! |
| **GitHub** | **VERY LOW** | Standard Git repo + 1 portable YAML workflow (`.github/workflows/mongo-backup.yml`) calling standard `node scripts/backupToMongo.mjs`. | Maintain nightly Git mirror to GitLab/Bitbucket; keep CI logic inside `scripts/` rather than GitHub-specific actions. |
| **Google Gemini AI** | **LOW** | Isolated to 1 file (`app/api/ai/generate-description/route.js`). | Behind a thin adapter, swappable to OpenAI/Anthropic/local LLM in < 1 hour. |

---

### 11.2 Step-by-Step Independent Migration Playbooks

#### Playbook M-1: Vercel → Alternative Hosting (AWS ECS / Google Cloud Run / Railway / DigitalOcean App Platform / VPS Docker)
- **Prerequisites:** Add `output: 'standalone'` in `next.config.js` (or keep standard `next start` container); create multi-stage Node 20 `Dockerfile` with `sharp` native deps; verify all env vars in Password Vault.
- **Dependencies:** MongoDB Atlas IP Allowlist (add new host egress IP / VPC peering), Cloudflare R2 credentials, external cron runner for `/api/admin/inventory/jobs/dead-stock-automation`.
- **Est. Migration Cost:** $0–$200 engineering/overlap; target hosting $20–$80/mo (Railway/Cloud Run/ECS).
- **Compatibility:** Next.js 14 runs natively on Node 20. Note: process-local caches (`categoryCache.js`, `brandReportService.js`, `stockFilterService.js`) work better on long-lived containers than serverless; replace Vercel Cron with GitHub Actions / Cloud Scheduler hitting `GET /api/admin/inventory/jobs/dead-stock-automation` with `Authorization: Bearer $CRON_SECRET`.
- **Data Export / Transfer:** Stateless — zero DB/media movement required!
- **Staging Testing:** Deploy to `staging-new.regalhoreca.com` pointed at Staging DB; run full auth, SSR, product detail, upload, export, and backup UI checks.
- **Cutover & Expected Downtime:** Lower DNS TTL for `www.regalhoreca.com` to `60s` 24h prior → provision TLS cert on new host → flip DNS A/CNAME → **Expected downtime: 0 minutes** (both hosts serve same Atlas DB during DNS propagation).
- **Rollback:** Flip DNS A/CNAME back to Vercel (`cname.vercel-dns.com`) — effective in < 60s.
- **Post-Migration Tests:** Verify HTTPS, CSP/HSTS headers, `/products/[slug]` SEO URLs, `/admin/login`, `/api/upload`, dead-stock cron execution.

#### Playbook M-2: MongoDB Atlas → Another MongoDB 8.x Deployment (New Atlas Org, DigitalOcean Managed MongoDB, or Self-Hosted Replica Set on AWS/GCP India)
- **Prerequisites:** Target must be **MongoDB 7.0+ or 8.0+ Replica Set** (mandatory for `session.withTransaction()` in `stockLedgerService.js` and `hardDeleteProduct` — standalone MongoDB without replica set will break all inventory transactions!).
- **Dependencies:** Vercel/app `MONGODB_URI`, GitHub Actions `MONGODB_URI` secret, backup script `BACKUP_MONGODB_URI`.
- **Est. Migration Cost:** $50–$150 overlap month + 4–8 engineer hours.
- **Export / Transfer / Sync Strategy:**
  - *Option A (Low Downtime — `mongodump`/`mongorestore`, suitable at current 60 MB size):* Maintenance window of ~15 min → freeze writes → `mongodump --uri="$OLD_URI" --gzip --archive=cutover.gz` → `mongorestore --uri="$NEW_URI" --nsFrom="test.*" --nsTo="regal_prod.*" --gzip --archive=cutover.gz`.
  - *Option B (Near-Zero Downtime — at 22k SKUs / multi-GB):* Use MongoDB Live Migration / `mongosync` continuous oplog sync until lag < 2s → brief 2-minute write pause → cutover.
- **Integrity Checks:** Compare `countDocuments()` across all 41 collections, compare `listIndexes()` (preserve partial unique `slug_unique_active`, `RefreshToken` TTL, `SalesSession` partial unique), verify `sum(stockledgers.qty)` == `sum(stocks.qty)` for 100% of SKUs.
- **Cutover & Expected Downtime:** **10–20 minutes** (Option A) or **< 2 minutes** (Option B).
- **Rollback:** Old cluster remains read-only untouched for 14 days; revert `MONGODB_URI` in Vercel if critical defect emerges within first hour (replaying any delta writes).
- **Post-Migration Tests:** Run login, product search, stock add/minus/transfer, sales request approve→fulfil, audit log write, backup dry-run.

#### Playbook M-3: Cloudflare R2 → AWS S3 (+ CloudFront) or Backblaze B2
- **Prerequisites:** Create target S3 bucket in `ap-south-1` (Mumbai), configure CloudFront distribution with TLS cert for `media.regalhoreca.com`, enable S3 Versioning + lifecycle rules.
- **Dependencies:** `lib/utils/r2Upload.js` (already uses `@aws-sdk/client-s3`! Only env vars `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL` + `next.config.js` `remotePatterns` change).
- **Est. Migration Cost:** S3 storage ~$0.023/GB/mo + CloudFront egress (R2 has $0 egress, so S3+CloudFront costs ~$5–$30/mo depending on traffic).
- **Data Transfer & Sync:** `rclone sync r2:<old-bucket> s3:<new-bucket> --checksum --transfers=16` (preserving exact object keys!), followed by `rclone check` verifying 100% hash match.
- **URL Preservation (Critical):**
  - If already using custom domain `media.regalhoreca.com`: flip CNAME to CloudFront → **0 DB changes, 0 downtime**.
  - If still on `pub-*.r2.dev`: run tested DB URL-prefix replacement script (with pre-migration backup!) across `products` (`heroImage`, `gallery`, `detailPhotos`, `colorVariants`, `variants`), `categories.image`, `brands.image`, `businesstypes.image`, `floorlayouts.backgroundImage.url`, `salescollections` (`thumbnailUrl`, `presentationSet`), `companyprofiles.fileUrl` — keep old R2 bucket live read-only for 30 days during transition!
- **Cutover & Expected Downtime:** **0 minutes** (dual-read during DNS/URL transition).
- **Rollback:** Revert `R2_*` env vars & CNAME to R2 (keep R2 active 30 days post-cutover).
- **Post-Migration Tests:** Upload new product image, upload floor plan, verify 100 random product pages load HTTP 200 images, test brand-report image export.

#### Playbook M-4: GitHub → Alternative Git Provider (GitLab / Bitbucket / Self-Hosted Gitea)
- **Prerequisites:** Create company org on target Git host; enforce 2FA and branch protection on `main`.
- **Transfer:** `git clone --mirror https://github.com/faraaz777/regal-horeca.git` → `git push --mirror <new-remote-url>` (preserves 100% commits, branches, tags).
- **CI Migration:** Translate `.github/workflows/mongo-backup.yml` (26 lines) to `.gitlab-ci.yml` scheduled pipeline (or Bitbucket Pipelines) with identical `node scripts/backupToMongo.mjs` command and secrets; update Vercel Git Integration and `backupService.js` API adapter if desired.
- **Expected Downtime / Rollback:** **0 minutes** / re-point Vercel to GitHub.

#### Playbook M-5 & M-6: Domain Registrar & DNS Provider Migration (`regalhoreca.com`)
- **DNS Provider Migration (e.g., Registrar DNS → Cloudflare DNS):**
  1. Export complete BIND zone file from current DNS.
  2. Import every record (A, AAAA, CNAME, MX, TXT/SPF/DKIM/DMARC, CAA) into new DNS provider and verify 100% match with `dig @new-ns regalhoreca.com`.
  3. Disable DNSSEC temporarily (if enabled) 48h prior.
  4. Update Nameservers at Registrar → wait 24–48h propagation (keep old DNS active for 7 days) → re-enable DNSSEC. **Downtime: 0 minutes.**
- **Domain Registrar Migration:**
  1. Ensure domain is > 60 days old and not within 15 days of expiry.
  2. Unlock domain (`clientTransferProhibited` off), obtain EPP/Auth Code, confirm DNS is hosted **outside** the losing registrar (e.g. Cloudflare) so NS records stay untouched during transfer.
  3. Initiate transfer at new corporate-owned registrar → approve transfer emails → re-enable Registrar Lock + auto-renew + MFA. **Downtime: 0 minutes.**

#### Playbook M-7: Complete Full-Stack Migration Order
Execute strictly in phases (never migrate all layers on the same day!):
1. **Phase 1 (Week 1):** DNS to Cloudflare + Custom Media Domain (`media.regalhoreca.com`) → decouples domain & media URLs.
2. **Phase 2 (Week 2):** Media Storage (R2 → S3/B2) + Git Provider migration (0 downtime).
3. **Phase 3 (Week 3):** Database Migration (Atlas → Target MongoDB 8.x Replica Set, rename `test` → `regal_prod`, 15 min window).
4. **Phase 4 (Week 4):** Compute Migration (Vercel → Cloud Run / ECS / Railway, 0 downtime).

---

## 12. Development, Staging & Production Management (SDLC)

### 12.1 Target 3-Environment Architecture (`[MISSING]` Staging Today)

```mermaid
flowchart LR
  DEV["1. DEVELOPMENT (Local)<br/>Non-OneDrive C:\\dev\\regal-horeca<br/>Synthetic Seed DB Only<br/>Never Live Prod URI!"] -->|"Feature Branch + PR"| CI["CI Quality & Security Gate<br/>npm ci · lint · unit tests<br/>npm audit · gitleaks"]
  CI -->|"Merge to develop / PR Preview"| STG["2. STAGING (Vercel Preview)<br/>staging.regalhoreca.com<br/>Separate Atlas DB: regal_staging<br/>Separate R2: regal-staging-media"]
  STG -->|"QA + Migration Rehearsal +<br/>Code Review Approval"| PROD["3. PRODUCTION (main branch)<br/>www.regalhoreca.com<br/>Atlas DB: regal_prod (M10+)<br/>R2: regal-prod-media"]
```

### 12.2 Mandatory Governance Controls

| Control Area | Current Status | Required Standard |
|---|---|---|
| **Environment Separation** | **`[MISSING]`** — Local `.env.local` points directly to Production `MONGODB_URI` (`cluster0.9zt7j27 / test`) and Production R2! | Create `regal_dev` (local Docker MongoDB or dev Atlas cluster) and `regal_staging` + separate R2 buckets. **Prohibit live Prod `MONGODB_URI` in local `.env.local`!** |
| **Production Data Masking** | **`[MISSING]`** | Never copy Production DB to Dev/Staging without MD written approval AND running a sanitization script that anonymizes `customers` (`name`, `phone`, `email`), `enquiries`, `users` (`email`, `passwordHash`), `auditlogs` (`ip`), and clears `refreshtokens`. |
| **Branch Protection (`main`)** | **`[MANUAL VERIFY]`** | Enable GitHub Branch Protection on `main`: Require PR + ≥ 1 code-owner approval, require status checks (`lint`, `test`, `build`, `security-scan`), block force pushes & branch deletion, require linear history. |
| **Automated Testing CI** | **`[MISSING]`** — 4 unit tests exist in `package.json:10-13` (`variantMatrix`, `specificationsJson`, `productFormDraft`, `productLabel`), but **no CI workflow runs them!** | Create `.github/workflows/ci.yml` running `npm ci`, `npm run lint`, `node --test`, `npm run build`, `npm audit --omit=dev --audit-level=high`, and `gitleaks`. Expand tests to auth, RBAC, public DTO projection, and inventory transaction concurrency. |
| **Database Migration Testing** | **PARTIAL** — Scripts support `--dry-run` `[VERIFIED]`, no staging gate | Every migration must: 1) be idempotent, 2) support `--dry-run`, 3) run against `regal_staging` copy of prod, 4) take a verified Pre-Migration `mongodump`, 5) receive `DBA`/`ENG` sign-off. |
| **Deployment & Rollback** | **MANUAL** | Deploy only via merged PR to `main` during low-traffic window (`22:00–08:00 IST` for DB changes). Rollback via Vercel Instant Rollback (< 60s) + `git revert`. |
| **Emergency Hotfixes** | **`[MISSING]`** | Branch `hotfix/<ticket>` from `main` → fast-track PR with 1 reviewer (or post-incident review within 12h if P0) → deploy → back-merge to `develop`. |
| **Change Management & Release Notes** | **`[MISSING]`** | Maintain `CHANGELOG.md` + GitHub Releases (`vYYYY.MM.DD`) recording: PRs included, env vars added, migrations run, rollback notes, and approving lead. |

---

## 13. Database & Inventory Transaction Integrity Deep Dive

> **Scope:** Deep codebase verification of `lib/models/StockLedger.js`, `Stock.js`, `InventoryRule.js`, `InventoryRequest.js`, `Product.js`, `Location.js`, `lib/server/inventory/*`, and `lib/server/sales/*`.

### 13.1 Integrity Assessment Matrix (All 17 Required Checkpoints)

| # | Integrity Checkpoint | Status | Verified Codebase Evidence | Required Engineering Fix & Verification |
|---|---|---|---|---|
| 1 | **Duplicate Stock Movements** | `[VULNERABILITY]` | No deduplication or idempotency key on `/api/admin/inventory/adjust`, `/movement`, `/transfer`, `/add-opening`. Double-click or network retry posts duplicate `StockLedger` rows. | Add `IdempotencyKey` collection (unique `{ key, route, userId }`, 24h TTL) checked inside transaction; send client UUID `Idempotency-Key` header on every stock/sales mutation. |
| 2 | **Negative Stock** | **PARTIAL `[VULNERABILITY]`** | `Stock.qty` enforces `min: 0` (`Stock.js:47`), and `recomputeStockProjection` clamps `Math.max(0, rawQty)` (`stockLedgerService.js:49`). **Flaw:** Clamping silently hides negative ledger sums if concurrent removals race! | Throw `INSUFFICIENT_STOCK` error inside `recomputeStockProjection` if `rawQty < 0` (instead of silently clamping to `0`!), forcing transaction abort! |
| 3 | **Unauthorized Stock Adjustments** | **PARTIAL `[VULNERABILITY]`** | `inventory:write` is checked (`super_admin`, `inventory_manager`), **but** `adjust`/`transfer`/`movement` lack Zod schemas (`Infinity` & floats pass `!qty \|\| qty <= 0` at `inventoryService.js:552,932`) and lack large-adjustment alerts. | Enforce strict Zod `z.number().int().positive().max(100000)` schemas on all movement routes + real-time Slack/Email alert for adjustments > 200 units or > ₹50,000. |
| 4 | **Concurrent Updates** | `[VULNERABILITY]` | `recomputeStockProjection` deletes & re-inserts `Stock` inside `runInTransaction` (good WiredTiger conflict isolation once inside TX), **but** `SalesSession.nextDisplayNumber` increments after read (`bucketService.js:51-54`), risking unique key collisions. (`FloorLayout.version` correctly uses optimistic locking `[VERIFIED]`.) | Use atomic `findOneAndUpdate(..., { $inc: { nextDisplayNumber: 1 } }, { new: true })` BEFORE `SalesBucket.create`; add `__v` optimistic locking to `InventoryRequest` & `SalesBucket`. |
| 5 | **Race Conditions (TOCTOU)** | **`[VULNERABILITY]` (HIGH)** | 1) `adjustStock`, `recordStockMovement`, `recordBatchStockMinus`, `transferStock` check `available >= qty` **BEFORE** `runInTransaction` (`inventoryService.js:209,605,729,938`)!<br>2) `reviewRequest` checks `doc.status` in JS (`requestService.js:454-734`) without atomic transition, allowing double-reserve or double-fulfil!<br>3) `addOpeningStockToExisting` checks `hasLedger` outside TX (`addToInventoryService.js:240`).<br>4) `submitBucketAsRequest` checks `bucket.status !== 'draft'` outside TX (`requestService.js:74`). | 1) Move ALL availability checks inside `runInTransaction` using `.session(session)`;<br>2) Wrap `InventoryRequest` state transition + `reserveRequestLines`/`fulfillRequestLines` inside ONE MongoDB transaction using conditional `findOneAndUpdate({ _id, status: expectedStatus }, ...)`;<br>3) Atomically lock `SalesBucket` (`status: 'draft' → 'submitting' → 'submitted'`) inside TX. |
| 6 | **Transaction Failures / Split-TX** | **`[VULNERABILITY]` (HIGH)** | `reviewRequest` commits stock TX (`stockReservation.js`), then calls `doc.save()` on `InventoryRequest` **outside** the TX (`requestService.js:468-734`). If `doc.save()` fails, stock is deducted while request remains `submitted`! Same split on `submitBucketAsRequest` (`:119-144`). | Pass the Mongoose `session` from a single outer `runInTransaction` through both stock ledger writes AND `InventoryRequest`/`SalesBucket` updates so they commit or roll back atomically. |
| 7 | **Inventory Ledger Immutability** | **`[VULNERABILITY]`** | **NOT strictly immutable:** `updateProductInventoryRule` runs `StockLedger.updateOne({ _id }, { $set: { remark } })` (`inventoryService.js:432`), and `StockLedgerSchema` has no pre-hooks blocking `update*`/`delete*`. | Remove `StockLedger.updateOne` (store gate remark on `InventoryRule` instead); add Mongoose pre-hooks on `StockLedgerSchema` throwing `Error('StockLedger is immutable')` on `updateOne`, `updateMany`, `findOneAndUpdate`, `deleteOne`, `deleteMany`. |
| 8 | **Stock Balance Reconciliation** | **`[MISSING]`** | Recomputed per product on write, but **zero scheduled audit/reconciliation job or admin API** exists to detect cross-collection drift or negative ledger balances across all 10,763 SKUs. | Build nightly reconciliation job (`scripts/reconcileStockLedger.mjs` + `/admin/inventory/reconcile`) verifying `sum(StockLedger)` == `Stock` and zero negative rack sums, alerting `DBA` on any variance ≠ 0. |
| 9 | **Warehouse Transfer Reconciliation** | `[VERIFIED]` (with race gap) | `transferStock` appends paired `transfer_out` (`-qty`) and `transfer_in` (`+qty`) inside one `runInTransaction` (`inventoryService.js:943`), keeping global sum zero — once pre-TX check (`:938`) is moved inside TX. | Move source-rack check inside TX; add shared `transferGroupId` field to pair `transfer_out` and `transfer_in` rows for transfer audit reports. |
| 10 | **Orphaned Records** | `[VULNERABILITY]` | 1) `hardDeleteProduct` omits `ProductLink` cleanup (`productDeleteDependencies.js:215-255`);<br>2) `Location` delete (`locationCrudService.js:278-295`) skips `StockLedger`, `Stock(sold)`, and `FloorLayout` checks;<br>3) `Category` delete skips `Product.categoryIds`/`departmentId` (`categories/[id]/route.js:157`);<br>4) `BusinessType` delete has product usage check commented out (`business-types/[id]/route.js:126`);<br>5) `deadStockAutomationService` scans soft-deleted products (`:300`). | Add missing blockers/cascades in all 5 services; schedule weekly orphan-audit script (`scripts/auditDeletedProductRefs.mjs` extended to all refs). |
| 11 | **Duplicate SKUs** | **`[VULNERABILITY]` (HIGH)** | `ProductSchema` `sku` index is **non-unique** (`Product.js:631`). `lib/server/inventory/productIdentityValidation.js` exists with `findSkuConflicts` but is **dead code imported nowhere**! Neither create, update, nor import blocks duplicate SKUs. | Run duplicate-SKU audit on live DB → clean existing duplicates → add MongoDB partial unique index `{ sku: 1 }, { unique: true, partialFilterExpression: { deletedAt: null, sku: { $type: 'string', $gt: '' } } }` + wire `productIdentityValidation.js`. |
| 12 | **Duplicate Barcodes** | **PARTIAL `[VULNERABILITY]`** | App-level check (`barcodeValidation.js`) runs on `PUT /api/products/[id]`, children, and import — **MISSING on `POST /api/products`**! Also no DB unique index to block concurrent races. | Wire `findBarcodeConflicts` on `POST /api/products` + add MongoDB partial unique index on active non-empty `barcode`. |
| 13 | **Missing Product Images** | **`[MISSING]`** | No automated broken-URL check; permanent product delete leaves orphaned R2 blobs (`permanent/route.js:5`). | Add weekly broken-image & R2-orphan audit report; schedule garbage collection of R2 objects unreferenced for > 90 days (only after R2 mirror is live!). |
| 14 | **Database Index Health** | **`[VULNERABILITY]` (PERF)** | Live DB verification: `products` has **44 indexes** (`35.18 MB` total index size exceeds `25.38 MB` compressed data size!). Many redundant single-field indexes overlap compound indexes, hurting write speed & RAM at 22k SKUs. `lib/db/connect.js:61` uses `maxPoolSize: 3`. | Audit `$indexStats` on `products` to drop unused/redundant indexes (target ≤ 12–15 well-designed compound indexes); increase `maxPoolSize` to `10–20` once on Atlas M10+. |
| 15 | **Incorrect Data Relationships** | `[VULNERABILITY]` | 15 unmapped collections live in production DB `test` (`purchaseorders`, `parties`, `aimessages`, etc.); `recomputeStockProjection` sets `branchId`/`floorId`/`rackId` to `null` if a location is inactive/legacy (`stockLedgerService.js:44`). | Clean/archive legacy unmapped collections after formal audit; preserve location hierarchy lookup across inactive locations so historical stock projections don't lose branch context. |
| 16 | **Partial Transaction Failures** | `[VULNERABILITY]` | See #6 above (`reviewRequest`, `submitBucketAsRequest`, `updateProductInventoryRule`). | Consolidate each multi-collection business action into a single MongoDB transaction with retry on transient `WriteConflict` (`TransientTransactionError`). |
| 17 | **Duplicate API Submissions** | `[VULNERABILITY]` | Zero server-side idempotency (`Idempotency-Key`) across all 120 routes; relies solely on client button `disabled` state. | Implement reusable `withIdempotency(request, session, fn)` middleware for all inventory, sales, and future purchase write APIs. |

---

> **Next Volume:** Proceed to **[05 — Operations Checklists, Access Control, Incident Response, Dashboard, Cost/Scaling, India Legal Compliance & P0–P4 Roadmap](./05-OPERATIONS-ACCESS-COMPLIANCE-ROADMAP.md)**.
