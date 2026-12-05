# Volume 03 — Backup Strategy (3-2-1-1-0), Retention Policy, Disaster Recovery Runbooks & Business Continuity

> **Covers:** Master Plan **Section 6 (3-2-1-1-0 Backup Strategy)**, **Section 7 (Frequency & Retention Policy)**, **Section 8 (All 22 DR Runbooks)**, **Section 9 (RTO & RPO Objectives)**, and **Section 10 (Business Continuity & Offline Reconciliation)**.  
> **Parent Index:** [00-MASTER-OVERVIEW.md](./00-MASTER-OVERVIEW.md)

---

## 6. Complete Backup Strategy (3-2-1-1-0 Architecture)

### 6.1 Visual 3-2-1-1-0 Backup Architecture

```mermaid
flowchart TB
  subgraph C1["COPY 1 — Primary Live Production"]
    P_DB[("MongoDB Atlas Primary<br/>cluster0.9zt7j27 (db: test)")]
    P_R2[("Cloudflare R2 Bucket<br/>Product & Floor-Plan Media")]
    P_GH["GitHub Repo<br/>faraaz777/regal-horeca"]
    P_CFG["Vercel + DNS + Vault"]
  end

  subgraph C2["COPY 2 — Independent Secondary Cloud (Different Account/Provider)"]
    S_DB[("MongoDB Atlas Backup Cluster<br/>odoonew.ktrxtze<br/>regal-backup-YYYY-MM-DD (Keep 3 / 30d)<br/>[SCRIPT READY · PUSH PENDING]")]
    S_R2[("AWS S3 / Backblaze B2 Mirror<br/>Daily rclone sync of R2<br/>[MISSING — P1]")]
    S_GH["Independent Git Mirror<br/>GitLab / Codeberg / S3 Bundle<br/>[MISSING — P2]"]
  end

  subgraph C3["COPY 3 — Off-Site Immutable / WORM Archive (Different Provider & Region)"]
    I_WORM[("AWS S3 Object Lock (Compliance Mode)<br/>ap-south-1 / ap-southeast-1<br/>Encrypted mongodump.gz + R2 Snapshot +<br/>Git Bundle + DNS Zone + Configs<br/>[MISSING — P1]")]
  end

  subgraph C4["OFFLINE BREAK-GLASS COPY"]
    OFF["Encrypted Offline SSD / Hardware Vault<br/>Monthly Archive + MFA Recovery Codes<br/>Stored in MD's Physical Safe<br/>[MISSING — P1]"]
  end

  subgraph VER["0 — ZERO UNVERIFIED ERRORS"]
    V_AUTO["Automated Verify API (/admin/backups)<br/>+ Monthly Isolated Restore Drill<br/>+ Instant Failure Alerts (Slack/Email)"]
  end

  P_DB -->|"Nightly 02:00 IST<br/>GitHub Actions"| S_DB
  P_DB -->|"Atlas M10+ Continuous PITR<br/>[MANUAL VERIFY / UPGRADE]"| P_DB
  P_DB -->|"Weekly Encrypted mongodump"| I_WORM
  P_R2 -->|"Daily rclone sync"| S_R2
  S_R2 -->|"Monthly Snapshot (Object Lock)"| I_WORM
  P_GH -->|"Nightly Git Mirror"| S_GH
  P_GH -->|"Monthly git bundle"| I_WORM
  P_CFG -->|"Quarterly Export (AES-256)"| I_WORM
  I_WORM -->|"Monthly Offline Copy"| OFF
  S_DB --> V_AUTO
  I_WORM --> V_AUTO
```

### 6.2 3-2-1-1-0 Compliance Gap Check (Current vs Target)

| Principle | Current Status | Target Implementation |
|---|---|---|
| **3 Copies** of critical data | **`[MISSING]`** — Only 1 live DB copy + 1 unfinished backup DB (`30 MB`); 1 R2 copy; 1 GitHub copy | Live + Independent Secondary Cluster/Bucket + Immutable WORM Archive |
| **2 Different Storage Types / Providers** | **PARTIAL** — MongoDB → MongoDB (same provider Atlas!) | MongoDB Atlas + AWS S3 / Backblaze B2 Object Storage + Offline Encrypted SSD |
| **1 Off-Site Copy** | **PARTIAL** — Cross-cluster script ready (`backupToMongo.mjs`), not yet pushed to GitHub | Different cloud provider & AWS/cloud account under company ownership |
| **1 Offline or Immutable Copy** | **`[MISSING]`** — Ransomware or compromised admin can drop both live & backup Atlas clusters | AWS S3 Object Lock (Compliance/Governance WORM) + Monthly encrypted offline SSD in company safe |
| **0 Unverified Errors** | **`[MISSING]`** — `/admin/backups` Verify tool exists `[VERIFIED]`, but no scheduled restore test or failure alert | Automated CI failure notifications + Monthly isolated restore drill + Weekly count-integrity check |

---

### 6.3 System-by-System Backup Procedures

#### A. MongoDB Atlas
- **Current Verified State:**
  - `lib/server/backup/backupCore.mjs` + `scripts/backupToMongo.mjs` copies all non-system collections + secondary indexes to `BACKUP_MONGODB_URI` (`odoonew.ktrxtze.mongodb.net`), writes `_backup_meta` last (atomic completion marker), and prunes unfinished copies + copies > 30 days + excess > 3 copies `[VERIFIED]`.
  - `.github/workflows/mongo-backup.yml` schedules daily `20:30 UTC` (`02:00 IST`) run (`[VERIFIED]` locally — **not yet pushed/live**).
  - `/admin/backups` UI provides live health, restore-point inspection, Verify (integrity + drift), Run Now, and Delete `[VERIFIED]`.
  - Local EJSON export (`scripts/backup.mjs`) and restore (`scripts/restoreMongoDump.mjs`) exist `[VERIFIED]`.
- **Target Complete Procedures:**
  1. **Atlas Automated Snapshots & Point-in-Time Recovery (PITR):** Upgrade primary cluster to **Atlas M10+ Dedicated** (`[MANUAL VERIFY]` current tier). Enable **Continuous Cloud Backup (oplog PITR)** with 7-day rolling PITR window + daily/weekly/monthly snapshots.
  2. **Independent Database Export (`mongodump`):** Weekly GitHub Action runs `mongodump --uri="$MONGODB_URI" --gzip --archive=regal-YYYY-MM-DD.archive.gz`, encrypts with `age` / KMS (AES-256), and uploads to **AWS S3 Object Lock** (different cloud account, Compliance Mode 90d/1yr).
  3. **Collection-Level & Full Backups:** Supported natively via `scripts/backup.mjs --collections=products,stocks,stockledgers` (local EJSON) and `mongodump --collection=<name>` for surgical single-collection rollback.
  4. **Indexes, Schema & Validation Rules:** `mongodump` preserves collection metadata, indexes, and MongoDB `$jsonSchema` validators automatically; `backupCore.mjs:159-174` recreates secondary indexes (`unique`, `sparse`, `expireAfterSeconds`, `partialFilterExpression`). Mongoose schemas are version-controlled in Git (`lib/models/**`).
  5. **Database Users & Permissions:** Export Atlas DB users, custom roles, and IP Access List quarterly via Atlas CLI (`atlas dbusers list --output json`, `atlas accessLists list --output json`) into encrypted Vault (never store passwords in Git).
  6. **Isolated Restoration Procedure:** Restore weekly archive or `regal-backup-YYYY-MM-DD` into a separate **Staging DB** (never production `test`) using `mongorestore --nsFrom="test.*" --nsTo="restore_drill_YYYYMM.*"` and run automated count/sum checks (`products`, `stockledgers` sum == `stocks` sum, `auditlogs`).

#### B. Cloudflare R2 (Product Images, Floor Plans, Company Profile PDFs)
- **Current Verified State:** **`[MISSING]` ZERO backup exists.** All 10,763 products' `heroImage`/`gallery`, 13 floor-plan backgrounds, sales collection scenes, and company profile PDFs live solely in one R2 bucket.
- **Target Complete Procedures:**
  1. **Independent Storage Mirror (`rclone`):** Daily GitHub Actions job (or dedicated small runner) executes:
     `rclone sync r2:<bucket> s3-backup:regal-horeca-media-mirror --backup-dir s3-backup:regal-horeca-media-deleted/YYYY-MM-DD --checksum --fast-list`
     Note: `--backup-dir` ensures **accidental deletion in R2 never deletes the mirror copy** — deleted/overwritten files move to a dated folder retained for 90 days!
  2. **Object Metadata & Image-to-Product Mapping:** Weekly script exports `products` (`_id`, `sku`, `slug`, `heroImage`, `gallery`, `detailPhotos`), `floorlayouts` (`backgroundImage`), `salescollections` (`thumbnailUrl`, `presentationSet`), `companyprofiles` (`fileKey`, `fileUrl`) as a manifest JSON alongside an `rclone lsjson --hash` object inventory to S3 Object Lock.
  3. **Object Integrity Verification:** Monthly `rclone check r2:<bucket> s3-backup:regal-horeca-media-mirror` + orphan/broken-URL report comparing MongoDB image URLs against R2 object listing.
  4. **Accidental Deletion Protection & Recovery:** Enable S3 Versioning + 90-day Object Lock on the AWS S3/Backblaze B2 mirror. Restore via `rclone copy s3-backup:regal-horeca-media-mirror r2:<new-bucket>` and update `R2_PUBLIC_URL` (or switch custom CDN CNAME `media.regalhoreca.com` to S3+CloudFront/Cloudflare).

#### C. GitHub & Source Code
- **Current Verified State:** Single repo `github.com/faraaz777/regal-horeca.git` `[VERIFIED]`. No mirror `[MISSING]`.
- **Target Complete Procedures:**
  1. Transfer to a company-owned GitHub Organization (`github.com/regal-horeca`) with ≥ 2 Org Owners.
  2. **Automated Nightly Mirror:** GitHub Action pushes `--mirror` (all branches, tags, commit history, workflows, configs, migration scripts) to a private **GitLab** or **Bitbucket** repository using a dedicated mirror token.
  3. **Monthly Immutable Git Bundle:** `git bundle create regal-horeca-YYYY-MM.bundle --all` encrypted & uploaded to AWS S3 Object Lock + monthly offline SSD.
  4. **Deployment History:** Export Vercel deployment metadata (`vercel ls --json`) quarterly into archive.

#### D. Vercel
- **Current Verified State:** `vercel.json` is in Git `[VERIFIED]`. Project settings, env vars, domain mappings, redirects, and build overrides live only in Vercel UI `[MANUAL VERIFY]`.
- **Target Complete Procedures:**
  1. Export project settings & env var key/value manifest into company Password Vault (`Bitwarden`/`1Password`) whenever any variable changes.
  2. Keep `vercel.json`, `next.config.js`, and all crons/headers strictly in Git (Infrastructure-as-Code).
  3. Document rollback: Vercel Dashboard → Deployments → select last known good deployment → **Instant Rollback** (< 60 seconds).

#### E. Domain & DNS (`regalhoreca.com`)
- **Current Verified State:** **`[MANUAL VERIFY]`** — no exported DNS zone file in repo or vault `[MISSING]`.
- **Target Complete Procedures:**
  1. Export complete DNS BIND zone file (A, AAAA, CNAME, MX, TXT/SPF/DKIM/DMARC, CAA, NS) quarterly and store in encrypted Vault + S3 archive.
  2. Record Registrar name, Account ID, WHOIS/Registrant email (must be company email e.g. `it-admin@regalhoreca.com`), Auth/EPP transfer status, Registrar Lock (`clientTransferProhibited`), and renewal date.
  3. Set calendar + automated uptime/domain expiry alerts at **90, 60, 30, and 7 days** prior to renewal; enable multi-year auto-renew (5-year registration).

#### F. Credentials, Encryption Keys & Break-Glass Access
- **Current Verified State:** **`[MISSING]`** — Credentials currently sit in developer `.env.local` (OneDrive-synced!) and uninventoried portals.
- **Target Complete Procedures:**
  1. Deploy an organization-owned **Password Vault** (Bitwarden Organizations / 1Password Business) with separate collections: `Production-Secrets` (Primary + Secondary Admin only), `Staging-Secrets`, `Break-Glass-Recovery` (MD + Primary Admin).
  2. Maintain an **API Key Inventory** (key name, scope, creation date, owner, rotation interval, last rotated date).
  3. Print & seal **MFA Recovery Codes** and Vault Emergency Kit / Age Decryption Key into a tamper-evident envelope inside the Managing Director's physical fireproof safe (accessible even if every cloud account and employee is unavailable).
  4. **Rotation Cadence:** Immediately on any leak/offboarding; every 90 days for high-privilege API/R2/DB keys; every 180 days for `JWT_ACCESS_SECRET` & `CRON_SECRET`.

---

## 7. Backup Frequency & Retention Policy

| Backup Type | Scope | Frequency | Retention Period | Storage Destination | Encryption | Est. Size (Now / 22k SKUs) | Est. Monthly Cost | Responsible | Verification Method | Failure Notification |
|---|---|---|---|---|---|---|---|---|---|---|
| **Continuous (PITR)** | MongoDB Primary Oplog | Continuous (sec-level) | **7 days** rolling | MongoDB Atlas Cloud Backup (`ap-south-1`) | AES-256 at rest + TLS 1.2+ | ~85 MB / ~2 GB | Included w/ Atlas M10+ (~$20–$35/mo add-on) | `DBA` | Quarterly PITR restore to staging | Atlas Email + Slack webhook |
| **Hourly Snapshot** *(Future / High-Vol)* | MongoDB Primary (`stockledgers`, `sales`, `purchase`) | Every 6h (Now M10+) → Hourly at 25 warehouses | **48 hours** | MongoDB Atlas Snapshots | AES-256 + TLS | ~60 MB / ~1.5 GB | Included in Atlas Cloud Backup | `DBA` | Automated snapshot completion check | Atlas Email + Slack |
| **Daily DB Cross-Cluster** | All 41 MongoDB collections | Daily `02:00 IST` (`20:30 UTC`) | **Keep 3 newest, max 30 days** (`backupCore.mjs`) | Atlas Secondary (`odoonew`) `[VERIFIED]` | TLS + Atlas AES-256 | ~61 MB × 3 = ~183 MB / ~4 GB | $0 (Free/Shared) → ~$9/mo (Flex) | `ENG` / `DBA` | `/admin/backups` Verify + `_backup_meta` | GitHub Actions failure email + Slack webhook |
| **Daily R2 Media Sync** | Cloudflare R2 bucket | Daily `03:00 IST` | Mirror + **90d deleted-object retention** | AWS S3 Standard-IA / Backblaze B2 | SSE-S3 / SSE-KMS + TLS | ~2–10 GB / ~25–60 GB `[MANUAL VERIFY]` | ~$1–$5/mo | `OPS` | Monthly `rclone check` | GitHub Actions failure email + Slack |
| **Weekly Immutable Archive** | `mongodump.gz` + Git bundle + R2 manifest | Every Sunday `03:30 IST` | **12 weeks** (WORM Object Lock) | AWS S3 Object Lock (`ap-south-1` separate acct) | `age`/KMS AES-256 + TLS | ~30 MB/wk / ~600 MB/wk | ~$1–$3/mo | `DBA` / `SEC` | Monthly isolated restore drill | GitHub Actions + AWS SNS |
| **Monthly Archive** | Full DB dump + R2 snapshot + Vault export | 1st of month `04:00 IST` | **12 months** (S3 Glacier Instant + Offline SSD) | AWS S3 Glacier + Physical Safe SSD | AES-256 + BitLocker/VeraCrypt | ~30 MB DB + media delta | ~$2–$5/mo + one-time SSD | `OPS` + MD | Quarterly offline read check | Monthly IT sign-off checklist |
| **Annual Statutory Archive** | Financial, Stock Ledger, Sales, Purchase, Audit Logs | 1 April (Indian FY close) | **8 years** (GST Sec. 36 / Income Tax 44AA / Companies Act 128) | AWS S3 Glacier Deep Archive (Object Lock) + Offline Media | AES-256 + SHA-256 manifest | ~50 MB–2 GB/yr | < $1/mo | Finance + `DBA` | Annual checksum & sample restore | Annual Compliance Audit |
| **Pre-Deployment** | Tagged Git commit + Vercel Deployment | Every production deploy | Last 20 deploys (Vercel) + permanent Git tags | GitHub + Vercel | TLS | Minimal | $0 | `ENG` | CI build + smoke check | GitHub / Vercel alert |
| **Pre-Migration / Pre-DB-Update** | Full `mongodump` archive | Immediately before any schema/migration script | **30 days** | S3 `pre-change/` bucket | AES-256 + TLS | ~30 MB / ~600 MB | < $1/mo | `DBA` / `ENG` | Checksum + collection count check | Manual gate — block migration if missing |
| **Pre-Bulk-Import** | Snapshot of `products`, `stocks`, `stockledgers` | Before bulk Excel import (> 20 SKUs) | **14 days** | S3 `pre-import/` or `backupToMongo.mjs` | AES-256 + TLS | ~25 MB / ~500 MB | < $1/mo | `OPS` / `ENG` | Verify `_backup_meta` before import | Manual gate |

> **Subscription Verification Required `[MANUAL VERIFY]`:** Atlas Cloud Backup / Continuous PITR requires **MongoDB Atlas M10 or higher** (not available on M0 Free / M2 / M5 shared clusters). Confirm current cluster tier immediately; if currently M0/M2, rely on GitHub Actions cross-cluster + weekly encrypted `mongodump` to AWS S3 Object Lock until upgraded to M10.

---

## 8. Disaster Recovery Plan — All 22 Scenario Runbooks

> **Golden Forensic Rule (Applies to ALL Security/Corruption/Insider Scenarios):** **NEVER** overwrite primary logs, drop compromised DBs, or purge compromised user accounts before exporting forensic evidence (`AuditLog`, `StockLedger`, `RefreshToken`, Vercel logs, Atlas logs) to an isolated evidence bucket with SHA-256 hashes!

### Incident Decision & Escalation Flow

```mermaid
flowchart TD
  DETECT["Incident Detected<br/>(Uptime / Sentry / Staff / Alert)"] --> CLASS{"Classify Severity<br/>& Type"}
  CLASS -->|"Security / Compromise /<br/>Ransomware / Insider"| FORENSIC["PRESERVE EVIDENCE FIRST<br/>Snapshot logs & DB read-only<br/>Start 6-Hour CERT-In Clock!"]
  CLASS -->|"Outage / Hardware /<br/>Bad Deploy / Accidental"| CONTAIN["CONTAIN BLAST RADIUS<br/>Stop writes / Freeze cron /<br/>Enable maintenance banner"]
  FORENSIC --> CONTAIN
  CONTAIN --> APPROVE{"Destructive Restore or<br/>Failover Needed?"}
  APPROVE -->|"Yes"| SIGN["Get Written Approval<br/>(MD + Lead Eng)"]
  APPROVE -->|"No (Rollback/Switch)"| RECOVER["Execute Scenario Runbook<br/>(DR-01 through DR-22)"]
  SIGN --> RECOVER
  RECOVER --> RECON["Reconcile Data & Stock<br/>(Ledger sum == Stock sum)"]
  RECON --> VERIFY["Post-Recovery Verification<br/>(Login, Storefront, R2, Stock, Audit)"]
  VERIFY --> RCA["Mandatory RCA Within 48h<br/>+ Update Runbook"]
```

---

### Compact Master Reference & Detailed Step-by-Step Runbooks (DR-01 to DR-22)

#### DR-01: Website Completely Unavailable
- **Detection:** External uptime monitor (Better Stack/UptimeRobot) fails 2 consecutive checks on `https://www.regalhoreca.com/`; staff/customer reports.
- **First 5 Min:** Check `vercel-status.com`, `status.mongodb.com`, `cloudflarestatus.com`; test `dig www.regalhoreca.com` & `curl -I https://www.regalhoreca.com/`; check Vercel Deployment status.
- **First 30 Min:** Isolate layer (DNS vs Vercel vs Atlas vs bad deploy). If bad deploy → **Instant Rollback** in Vercel. If Atlas unreachable → check IP access list & Atlas cluster health. Post status update to internal staff WhatsApp/Slack.
- **First Hour:** If platform outage persists > 30m, activate Business Continuity offline billing/inventory SOP (Section 10) and prepare alternate hosting cutover (DR-02 / Volume 04).
- **Containment:** Pause scheduled jobs/imports so partial writes don't accumulate.
- **Required Backups:** Last good Vercel deployment / Git `main` + Atlas primary or backup DB.
- **Recovery Steps:** 1) Restore failing layer (DNS/Vercel/Atlas); 2) Verify `/api/categories` (200) and `/admin/login` (200); 3) Run smoke tests.
- **Reconciliation:** If offline SOP was triggered, reconcile manual stock/sales sheets (Section 10.2).
- **Target RTO / Potential RPO:** **15 min** (rollback) – **2 hrs** (host failover) / **0** (stateless).
- **Approvals / Team / Escalation:** `ENG` for rollback; MD approval for alternate hosting cutover. Escalate to P0 after 15 min.
- **Verification & RCA:** Verify storefront, search, login, R2 images, inventory read/write; publish RCA within 48h.

#### DR-02: Vercel Outage
- **Detection:** `vercel-status.com` reports major incident; `regalhoreca.com` returns 502/503/504 across regions while Atlas and R2 are healthy.
- **First 5 Min:** Confirm outage on Vercel Status page; test direct MongoDB connectivity from local/CI (`node scripts/backupToMongo.mjs --dry-run`) to confirm DB is intact.
- **First 30 Min:** Notify management & sales/warehouse leads; activate Section 10 Offline Continuity SOP if outage ETA > 30 min.
- **First Hour:** If Vercel ETA > 2 hours or unknown, deploy standby Docker container (`Dockerfile` — see Volume 04) to **Google Cloud Run / Railway / Render / AWS App Runner** using secrets from Password Vault.
- **Containment:** Disable Vercel dead-stock cron once failover host runs; ensure no split-brain writes.
- **Required Backups:** Git repo (`main`), Vault env vars (`MONGODB_URI`, `R2_*`, `JWT_ACCESS_SECRET`, etc.), DNS zone access.
- **Recovery Steps:** 1) Build & deploy Next.js standalone image on standby host; 2) Verify health on standby URL; 3) Update `www` CNAME in DNS (TTL 60s) to standby host; 4) When Vercel recovers, switch DNS back during low-traffic window.
- **Reconciliation:** Zero DB split if both hosts point to same Atlas primary; reconcile any offline paper slips taken before cutover.
- **Target RTO / Potential RPO:** **2 hours** (with pre-tested Docker recipe) / **0 data loss**.
- **Approvals / Team / Escalation:** MD approval for DNS cutover; `ENG` + `OPS`. Escalate to P1 immediately, P0 at 30 min.
- **Verification & RCA:** Confirm TLS, login, `/admin/inventory`, `/admin/sales`, R2 uploads; log vendor outage RCA.

#### DR-03: MongoDB Atlas Outage
- **Detection:** All APIs return HTTP 500 (`MongoServerSelectionError`); Atlas console/status page shows regional or cluster outage.
- **First 5 Min:** Check `status.mongodb.com` and Atlas Console (check if replica-set election is in progress — usually resolves in 15–60s).
- **First 30 Min:** Confirm whether outage is transient election, account/billing suspension (see DR-20), or regional Atlas failure. Activate Section 10 Offline Continuity SOP for warehouse & sales.
- **First Hour:** If Atlas regional outage ETA > 2 hours, provision standby MongoDB cluster (Atlas secondary region or `odoonew` backup cluster / MongoDB Community on AWS EC2) and restore latest clean backup (`regal-backup-YYYY-MM-DD` or S3 archive).
- **Containment:** Set read-only maintenance page on Vercel so staff don't assume failed saves succeeded.
- **Required Backups:** Latest Atlas PITR / `odoonew` `regal-backup-YYYY-MM-DD` / S3 `mongodump.gz`.
- **Recovery Steps:** 1) Restore DB to standby; 2) Verify counts (`products`, `stocks`, `stockledgers`, `users`); 3) Update `MONGODB_URI` in Vercel & redeploy; 4) Remove maintenance banner.
- **Reconciliation:** Compare transactions between last backup timestamp and outage start using offline slips & external billing software; enter delta movements with ref `DR-RECON-YYYYMMDD`.
- **Target RTO / Potential RPO:** **2–4 hours** / **≤ 5 min** (with Atlas PITR) or **up to 24h** (with current daily backup only!).
- **Approvals / Team / Escalation:** MD + `DBA` approval before pointing production to standby cluster. P0 immediately.
- **Verification & RCA:** Verify login, stock totals == ledger totals, audit log writes; document gap and validate PITR upgrade.

#### DR-04: Database Corruption
- **Detection:** Unexpected schema errors, `BSON` decode failures, `Stock` totals wildly diverging from `StockLedger`, or Atlas wiredTiger corruption alert.
- **First 5 Min:** **STOP ALL WRITES** (enable maintenance mode in Vercel; disable cron jobs) to prevent corrupt writes cascading.
- **First 30 Min:** Export forensic snapshot of current corrupted state (`mongodump` / `scripts/backup.mjs`) to isolated folder before touching anything. Identify exact corruption scope (single collection vs whole DB) and timestamp via `AuditLog` & `StockLedger`.
- **First Hour:** Restore clean pre-corruption state into an **isolated staging DB** (Atlas PITR to 1 minute before corruption, or latest verified `regal-backup-YYYY-MM-DD`).
- **Containment:** Keep production in maintenance mode; revoke write credentials for automated jobs.
- **Required Backups:** Atlas PITR snapshot OR latest verified backup on `odoonew` / S3 WORM.
- **Recovery Steps:** 1) Validate restored staging DB (`recomputeStockProjection` check across all products); 2) Replay legitimate post-backup `StockLedger`/`AuditLog` events if surgical recovery; 3) Swap restored DB into production (`mongorestore --drop` or URI cutover).
- **Reconciliation:** Reconcile `stocks` vs `stockledgers` for 100% of SKUs; verify sales requests and enquiries against external billing software.
- **Target RTO / Potential RPO:** **2–4 hours** / **≤ 5 min** (PITR) or **≤ 24h** (daily).
- **Approvals / Team / Escalation:** Written MD + `DBA` approval before production overwrite. P0.
- **Verification & RCA:** Run integrity verification script across all 26 models; trace root cause (bad migration vs race bug vs Atlas hardware).

#### DR-05: Accidental Database Deletion
- **Detection:** Immediate HTTP 500s / empty catalog / zero users on login; Atlas Activity Feed shows `dropDatabase` or mass `dropCollection`.
- **First 5 Min:** Lock out the acting DB user / `super_admin` immediately; preserve Atlas Activity Feed & Vercel logs to confirm accidental vs malicious.
- **First 30 Min:** Enable maintenance banner; verify latest intact backup on `odoonew` (`regal-backup-YYYY-MM-DD` with `_backup_meta.complete: true`) and S3 WORM archive; confirm DB name target (`test` — plan rename to `regal_prod` post-incident!).
- **First Hour:** Restore latest verified backup into primary cluster (`mongorestore` or `scripts/restoreMongoDump.mjs` / cross-cluster copy from `odoonew`) and recreate all indexes.
- **Containment:** Remove `dropDatabase` permission from application runtime DB user (app user should only have `readWrite` on `regal_prod`, NEVER `dbAdmin`/`atlasAdmin`!).
- **Required Backups:** Atlas PITR (preferred) OR `odoonew` latest finished DB OR S3 WORM archive.
- **Recovery Steps:** 1) Restore full DB; 2) Verify `users` (38), `products` (~10,763), `stockledgers`, `stocks`, `locations`, `auditlogs`; 3) Smoke-test storefront & admin; 4) Lift maintenance banner.
- **Reconciliation:** Replay all warehouse inward/outward & sales transactions since backup timestamp via Section 10 reconciliation SOP.
- **Target RTO / Potential RPO:** **1–3 hours** / **≤ 5 min** (PITR) or **≤ 24h** (daily).
- **Approvals / Team / Escalation:** MD + `DBA` written approval. P0.
- **Verification & RCA:** Audit DB user roles; enforce separate staging DB so `test` name confusion never recurs.

#### DR-06: Accidental Inventory Deletion / Bulk Bad Stock Adjustment
- **Detection:** Staff notices missing stock, wrong quantities, or alert triggers on > 200 unit adjustment / deleted location.
- **First 5 Min:** Freeze inventory adjustments (temporarily notify warehouse supervisors to pause stock edits). Check `/admin/audit` and `/admin/inventory/movements` for offending actor & timestamp.
- **First 30 Min:** Determine whether `StockLedger` is intact (bad manual entries) or `stocks`/`stockledgers` were deleted.
  - **Case A (Bad adjustment entries):** Never delete ledger rows! Post offsetting corrective `StockLedger` entries referencing the erroneous ledger `_id` + audit remark.
  - **Case B (Collection wiped):** Restore `stockledgers`, `stocks`, `inventoryrules`, `locations` from pre-incident PITR / backup into staging, diff, and restore surgically.
- **First Hour:** Recompute `Stock` projections across affected products inside transactions; verify rack-level balances with warehouse leads.
- **Containment:** Temporarily demote/suspend acting account if bug or misuse suspected.
- **Required Backups:** Atlas PITR / `odoonew` daily backup / `AuditLog` `before` snapshots.
- **Recovery Steps:** Apply compensating ledger entries (Case A) or surgical collection restore (Case B) + full ledger-to-stock reconciliation.
- **Reconciliation:** Physical spot-check top 20 affected SKUs across branches.
- **Target RTO / Potential RPO:** **30 min – 2 hours** / **0** (Case A) – **≤ 5 min** (Case B w/ PITR).
- **Approvals / Team / Escalation:** Inventory Head + `DBA`. P1.
- **Verification & RCA:** Confirm `sum(stockledgers) === sum(stocks)` for every product; add guardrails/thresholds for bulk adjustments.

#### DR-07: Cloudflare R2 Outage
- **Detection:** Broken images across `regalhoreca.com`; `cloudflarestatus.com` reports R2 degradation; `/api/upload` returns 500/503.
- **First 5 Min:** Verify `cloudflarestatus.com`; test direct GET to one `R2_PUBLIC_URL` asset.
- **First 30 Min:** Notify sales/catalog teams that image uploads are paused (text catalog, pricing, and stock operations still work normally!).
- **First Hour:** If outage > 2 hours and **AWS S3 / Backblaze B2 mirror** is in place, switch custom media domain `media.regalhoreca.com` DNS CNAME to S3/CloudFront mirror (read-only failover) or update `R2_PUBLIC_URL`.
- **Containment:** Disable new uploads gracefully with user-friendly notice until primary or mirror write path is ready.
- **Required Backups:** Daily `rclone` S3/B2 media mirror (`[MISSING]` — must build in P1!).
- **Recovery Steps:** Serve media from mirror during outage; once R2 recovers, switch DNS back and sync any new uploads.
- **Reconciliation:** Verify zero missing product `heroImage`/`gallery` URLs post-recovery.
- **Target RTO / Potential RPO:** **1 hour** (once custom media domain + S3 mirror exist) / **≤ 24h** for brand-new images.
- **Approvals / Team / Escalation:** `OPS` + `ENG`. P2 (degraded) → P1 if > 2h.
- **Verification & RCA:** Spot-check 20 product pages, floor plans, and company profile PDF; finalize custom media domain if still on `pub-*.r2.dev`.

#### DR-08: Product Images Lost / R2 Bucket Emptied
- **Detection:** Storefront shows broken image icons (404 from R2); Cloudflare R2 dashboard shows 0 or sharply reduced object count.
- **First 5 Min:** **Revoke R2 API tokens immediately** in Cloudflare Dashboard to stop ongoing deletion; inspect Cloudflare Audit Logs.
- **First 30 Min:** Assess scope (deleted objects vs whole bucket) by comparing MongoDB image manifest against R2 listing.
- **First Hour:** Restore deleted objects from AWS S3 / Backblaze B2 mirror (`rclone copy s3-backup:regal-horeca-media-mirror r2:<bucket>`) and `deleted/` dated folder. *(Warning: Until P1 R2 mirror is built, deleted R2 objects are **PERMANENTLY UNRECOVERABLE**!)*
- **Containment:** Rotate `R2_ACCESS_KEY_ID` & `R2_SECRET_ACCESS_KEY` in Cloudflare, Vercel, and Vault.
- **Required Backups:** Daily S3/B2 `rclone` mirror + 90-day deleted-object folder + image-to-product manifest.
- **Recovery Steps:** 1) Copy objects back to R2 preserving exact keys (`products/<uuid>.webp`, etc.); 2) Purge CDN cache; 3) Run broken-image URL checker against all 10,763 `products` and 13 `floorlayouts`.
- **Reconciliation:** Re-upload any images added after last daily mirror from staff local folders/catalog sources.
- **Target RTO / Potential RPO:** **2–6 hours** (bandwidth dependent) / **≤ 24h** (once mirror built; currently **INFINITE**!).
- **Approvals / Team / Escalation:** `OPS` + MD. P1 (or P0 if malicious compromise).
- **Verification & RCA:** Automated HTTP 200 check on 100% of active product `heroImage` URLs; investigate deletion vector (stolen R2 key vs `deleteFromR2` bug).

#### DR-09: GitHub Account Compromised
- **Detection:** Unauthorized commit/PR/workflow edit email, unexpected Vercel deployment, or inability to log into GitHub (`faraaz777`).
- **First 5 Min:** **Disconnect GitHub integration in Vercel** immediately so attacker cannot push malicious code to production; check Vercel Deployments and roll back any unapproved build.
- **First 30 Min:** **Rotate EVERY GitHub Actions Secret** (`MONGODB_URI`, `BACKUP_MONGODB_URI`, any R2/S3 mirror keys) in MongoDB Atlas & AWS/Cloudflare immediately — assume attacker exfiltrated secrets via a malicious workflow edit! Start **6-hour CERT-In clock**.
- **First Hour:** Contact GitHub Support for account recovery; audit every commit, branch, webhook, deploy key, and collaborator added in the last 30 days; verify production DB & backups were not tampered with.
- **Containment:** Revoke all GitHub PATs (including `BACKUP_GITHUB_TOKEN` in Vercel), SSH keys, and OAuth apps.
- **Required Backups:** Off-site GitLab/Bitbucket mirror + monthly encrypted `git bundle` on S3.
- **Recovery Steps:** 1) Stand up clean company GitHub Organization repo from verified last-good commit in off-site mirror; 2) Reconnect Vercel to clean repo with new secrets; 3) Enforce hardware MFA & branch protection.
- **Reconciliation:** Diff every line between last known good commit and current `HEAD`; inspect `AuditLog` & `StockLedger` for unauthorized DB access during compromise window.
- **Target RTO / Potential RPO:** **1–4 hours** / **0** (for pushed code on mirror).
- **Approvals / Team / Escalation:** MD + `SEC`. **P0 Incident.**
- **Verification & RCA:** Full secret rotation verified; CERT-In notification filed within 6h if compromise confirmed.

#### DR-10: Administrator Account Compromised (App `super_admin` or Cloud Admin)
- **Detection:** Unexpected login location/time alert, unapproved user/role creation, bulk deletions, or staff reporting phishing click.
- **First 5 Min:**
  - **App `super_admin`:** Secondary `super_admin` deactivates compromised user (`PATCH /api/users/[id]` → `isActive: false`, bumps `tokenVersion`, revokes all `RefreshToken`s). If only 1 super_admin exists, run direct Atlas update `{ $set: { isActive: false }, $inc: { tokenVersion: 1 } }` and delete user's `refreshtokens`.
  - **Cloud Admin:** Secondary admin revokes compromised user's MFA/sessions in Atlas/Vercel/Cloudflare/GitHub.
- **First 30 Min:** Export forensic copy of `AuditLog`, `StockLedger`, `User`, and `RefreshToken` for the past 30 days. Check for **backdoor accounts** (any newly created `users`, DB users, API keys, or R2 tokens). Start **6-hour CERT-In clock** and evaluate **DPDP Rule 7** personal-data breach obligation.
- **First Hour:** Rotate `JWT_ACCESS_SECRET` (forces global logout of all 38 staff) + rotate any cloud credentials accessible to that admin. Review every action taken by the account since suspected compromise.
- **Containment:** Force password reset (`mustChangePassword: true`) for all staff if session hijacking/XSS suspected.
- **Required Backups:** Pre-compromise DB backup (if tampering occurred) + forensic log export.
- **Recovery Steps:** Reverse unauthorized data/role/pricing changes using `AuditLog.before` snapshots or PITR; issue fresh credentials with mandatory MFA.
- **Reconciliation:** Audit all inventory adjustments, price changes, and enquiry exports during compromise window.
- **Target RTO / Potential RPO:** **30 min containment / 2–4h full recovery** / **0–5 min**.
- **Approvals / Team / Escalation:** MD + `SEC`. **P0 Incident.**
- **Verification & RCA:** Confirm zero unauthorized `super_admin` users or cloud keys remain; file CERT-In (6h) & DPDP Board (72h) notices if PII/breach confirmed.

#### DR-11: Domain Hijacked (`regalhoreca.com`)
- **Detection:** Site serves foreign/phishing content, WHOIS nameservers changed without authorization, SSL warnings, or registrar transfer notice email.
- **First 5 Min:** Capture WHOIS, `dig NS/A/MX regalhoreca.com`, and screenshots as legal/forensic evidence. Check registrar portal access.
- **First 30 Min:** Contact Registrar Emergency Abuse/Fraud desk with company incorporation & ID proof; request immediate **Registrar Lock & transfer freeze**; notify customers & staff via official WhatsApp/phone not to enter credentials on `regalhoreca.com`.
- **First Hour:** Stand up temporary verified fallback domain (e.g. `regalhoreca.in` or `portal.regalhoreca.co.in` pre-registered & locked by company) pointed to Vercel for internal staff operations. Start CERT-In 6-hour notification.
- **Containment:** Invalidate staff cookies & rotate `JWT_ACCESS_SECRET` in case phishing captured credentials; alert email/DNS providers.
- **Required Backups:** Exported DNS BIND zone file + Registrar ownership documents in Vault/Safe.
- **Recovery Steps:** 1) Regain registrar control; 2) Restore authoritative NS & DNS records from backed-up zone file; 3) Re-verify Vercel SSL cert; 4) Enable Registry/Registrar Lock + Hardware MFA + DNSSEC.
- **Reconciliation:** Audit `AuditLog` for any logins using phished credentials during hijack.
- **Target RTO / Potential RPO:** **4–48 hours** (registrar-dependent; internal fallback < 1h) / **0 DB loss**.
- **Approvals / Team / Escalation:** MD + Legal + `OPS`. **P0 Incident.**
- **Verification & RCA:** Global DNS propagation check (`whatsmydns`), SSL verification, CERT-In filing, registrar migration if registrar security failed.

#### DR-12: DNS Misconfiguration
- **Detection:** Website/API unreachable (`NXDOMAIN` / `ERR_NAME_NOT_RESOLVED`) or email delivery fails immediately after a DNS edit.
- **First 5 Min:** Run `dig +trace www.regalhoreca.com`, `dig A/CNAME/MX/TXT regalhoreca.com`; inspect DNS provider audit log for recent changes.
- **First 30 Min:** Restore exact records from backed-up DNS BIND zone file; lower TTL to 60s during fix, then restore to 300–3600s once verified.
- **First Hour:** Verify Vercel custom domain status (green checkmark + active TLS cert) and confirm email MX/SPF/DKIM still pass.
- **Containment:** Restrict DNS write permissions to Primary & Secondary Admin only.
- **Required Backups:** Versioned DNS BIND zone file in Vault.
- **Recovery Steps:** Import/apply known-good DNS records → flush public resolvers (1.1.1.1 / 8.8.8.8) → verify HTTPS.
- **Reconciliation:** None required (no DB impact).
- **Target RTO / Potential RPO:** **15–45 minutes** (DNS TTL dependent) / **0**.
- **Approvals / Team / Escalation:** `OPS` / `ENG`. P1 (P0 if > 30m).
- **Verification & RCA:** Confirm A/CNAME/MX/TXT/CAA records match baseline; institute two-person review for DNS edits.

#### DR-13: Failed Production Deployment
- **Detection:** Sentry error spike, broken UI, HTTP 500s, or failed smoke test immediately after push to `main`.
- **First 5 Min:** Open Vercel Dashboard → Deployments → click **Instant Rollback** on the previous green deployment (takes < 60 seconds).
- **First 30 Min:** Verify error rate returns to 0%; confirm whether any DB schema/data mutation occurred during the bad deploy window.
- **First Hour:** Revert offending PR on GitHub (`git revert <sha>`) so subsequent deploys don't re-introduce the bug; reproduce in Staging.
- **Containment:** Freeze further production merges until root cause is fixed with a regression test.
- **Required Backups:** Previous Vercel build + pre-deployment DB snapshot (if deploy included migration).
- **Recovery Steps:** Instant Rollback → verify `/`, `/catalog`, `/admin/inventory`, `/admin/sales` → revert Git commit.
- **Reconciliation:** If bad deploy wrote malformed docs during window, run cleanup script against Staging first, then Prod.
- **Target RTO / Potential RPO:** **< 5 minutes** / **0**.
- **Approvals / Team / Escalation:** `ENG` authorized for immediate rollback (notify `OPS` & MD). P1.
- **Verification & RCA:** Confirm HTTP 200 across smoke endpoints; add automated CI check catching the failure mode.

#### DR-14: Failed Database Migration
- **Detection:** Migration script (`scripts/migrate*.mjs`) aborts mid-run, throws errors, or corrupts documents/indexes.
- **First 5 Min:** **Do not re-run blindly!** Stop script, capture full stdout/stderr log, enable app maintenance mode if production writes are impacted.
- **First 30 Min:** Assess partial state (which documents were mutated vs untouched). Verify the **mandatory Pre-Migration Backup** (`s3://.../pre-change/`) is intact and checksum-valid.
- **First Hour:** Restore pre-migration backup into primary DB (or roll back affected collections cleanly) and redeploy previous app version if schema changed.
- **Containment:** Block migration script from running on production until idempotency & `--dry-run` pass on a full Staging copy of production.
- **Required Backups:** Mandatory pre-migration `mongodump` archive + Atlas PITR.
- **Recovery Steps:** 1) Enable maintenance mode; 2) Restore pre-migration archive; 3) Verify document counts & indexes; 4) Resume app traffic.
- **Reconciliation:** Replay any legitimate transactions that occurred between backup and maintenance mode.
- **Target RTO / Potential RPO:** **30–90 minutes** / **0** (when executed inside maintenance window).
- **Approvals / Team / Escalation:** `DBA` + `ENG` + MD sign-off for production restore. P1.
- **Verification & RCA:** Validate schema & ledger sums; enforce mandatory Staging rehearsal rule (Volume 04, Section 12).

#### DR-15: Ransomware Incident (Developer Endpoint, OneDrive, or Cloud DB)
- **Detection:** Encrypted local files + ransom note, or MongoDB collections replaced with `READ_ME_TO_RECOVER_YOUR_DATA` collection.
- **First 5 Min:** **DISCONNECT infected machine from network/Wi-Fi immediately** (do NOT power off if forensic RAM capture needed; pause OneDrive sync!). If cloud DB hit → revoke ALL Atlas DB users & IP rules immediately.
- **First 30 Min:** **Preserve evidence** (do not wipe infected disk or delete ransom note yet). Assume **ALL secrets in `.env.local` are stolen** → from a **known-clean device**, rotate `MONGODB_URI`, `BACKUP_MONGODB_URI`, `R2_*`, `JWT_ACCESS_SECRET`, `AI_API_KEY`, `CRON_SECRET`, GitHub & Vercel tokens! Start **6-hour CERT-In clock**.
- **First Hour:** Check whether `odoonew` backup cluster was also wiped (if attacker stole `.env.local`, they have `BACKUP_MONGODB_URI` too!). Retrieve **immutable AWS S3 Object Lock** archive & offline safe SSD. Never pay ransom without legal/law-enforcement counsel.
- **Containment:** Wipe/re-image compromised Windows laptop completely after forensic image; isolate affected OneDrive account; inspect GitHub/Vercel/R2 for tampering.
- **Required Backups:** Immutable WORM S3 Object Lock archive (separate AWS account with MFA-only access) + Offline Safe SSD.
- **Recovery Steps:** 1) Provision fresh Atlas cluster with brand-new credentials & strict IP allowlist; 2) Restore verified immutable backup; 3) Verify R2 mirror integrity; 4) Redeploy clean Git build to Vercel with rotated secrets.
- **Reconciliation:** Reconcile business transactions from last immutable archive using external billing software & warehouse logs.
- **Target RTO / Potential RPO:** **4–12 hours** / **≤ 24h** (daily WORM) or **≤ 7d** (weekly WORM).
- **Approvals / Team / Escalation:** MD + Legal + `SEC` + CERT-In (`incident@cert-in.org.in` within 6h). **P0 Incident.**
- **Verification & RCA:** Malware scan all staff endpoints; remove project/secrets from OneDrive permanently; enforce hardware MFA & WORM backups.

#### DR-16: Employee Intentionally Deletes or Sabotages Data (Insider Threat)
- **Detection:** Bulk deletion alert (`product.hard_deleted`, `backup.deleted`, `enquiry.deleted`), HR dispute/sudden resignation, or anomalous `AuditLog` entries.
- **First 5 Min:** Immediately disable employee's app account (`isActive: false`, bump `tokenVersion`, revoke `RefreshToken`s) AND revoke their GitHub, Vercel, Atlas, Cloudflare, and email access.
- **First 30 Min:** **Export immutable forensic package** (`AuditLog`, `StockLedger`, `InventoryRequestActivity`, Vercel/Atlas/Cloudflare access logs) with timestamps & SHA-256 hash for HR/legal proceedings. Check for logic bombs, hidden `super_admin` accounts, or new API keys.
- **First Hour:** Inventory exact damage (deleted products, altered prices, wiped enquiries, dropped backup DBs, deleted R2 images). Rotate every shared credential the employee ever knew.
- **Containment:** Restrict `super_admin` and production write access to verified owners only; pause automated deletion/prune jobs until recovery finishes.
- **Required Backups:** Atlas PITR + Immutable S3 Object Lock + S3 R2 mirror (`deleted/` folder).
- **Recovery Steps:** Restore deleted records/collections from PITR or immutable archive; revert price/stock tampering using `AuditLog.before` snapshots; restore R2 objects from mirror.
- **Reconciliation:** Full physical + ledger audit of departments the employee could access.
- **Target RTO / Potential RPO:** **2–6 hours** / **≤ 5 min** (PITR) or **≤ 24h**.
- **Approvals / Team / Escalation:** MD + HR + Legal + `SEC`. **P0 Incident.**
- **Verification & RCA:** Confirm all backdoors removed; implement offboarding revocation checklist (Volume 05, Section 16) & dual-approval for destructive actions.

#### DR-17: API Credentials Compromised (`MONGODB_URI`, `R2_*`, `JWT_ACCESS_SECRET`, `AI_API_KEY`, etc.)
- **Detection:** Secret leaked in chat/Git/OneDrive (already occurred for `odoonew` URI!), GitHub Secret Scanning alert, unexpected Gemini/R2 billing spike, or unauthorized DB connections.
- **First 5 Min:** Identify exact compromised key(s) and blast radius; generate replacement credentials immediately in provider console (do not delete old key for 2 minutes if zero-downtime swap needed, EXCEPT during active exploitation → revoke immediately!).
- **First 30 Min:** Update rotated secret in **Vercel Production**, **GitHub Actions Secrets**, **Password Vault**, and local dev machines; trigger Vercel redeploy; revoke/delete old credential completely.
- **First Hour:** Audit provider logs (`Atlas Activity`, `Cloudflare R2/Audit`, `Google Cloud Billing`, `AuditLog`) from exposure time to revocation time for any unauthorized reads/writes.
- **Containment:** If `JWT_ACCESS_SECRET` leaked → rotation immediately invalidates all active tokens (also revoke all `RefreshToken`s). If `MONGODB_URI` leaked → assume full DB read/write exposure (assess CERT-In 6h + DPDP Rule 7 72h breach notification!).
- **Required Backups:** None for rotation; PITR/immutable archive if unauthorized writes detected.
- **Recovery Steps:** Create new key → deploy → confirm app health → delete old key → purge secret from Git/chat/OneDrive.
- **Reconciliation:** Check for unauthorized data exports, altered prices, or anomalous Gemini spend.
- **Target RTO / Potential RPO:** **15–45 minutes** / **0** (if rotated before exploitation).
- **Approvals / Team / Escalation:** `SEC` + `ENG`; escalate to MD & P0 if active unauthorized access found.
- **Verification & RCA:** Confirm old credential returns Authentication Failed; enable GitHub Push Protection & secret scanning.

#### DR-18: Third-Party Integration Failure (Gemini AI, Google Forms, GitHub API)
- **Detection:** Error spikes on `/api/ai/generate-description`, `/api/chef-podcast`, or `/admin/backups` Run History panel ("Could not load runs").
- **First 5 Min:** Check provider status page (Google Cloud Status, GitHub Status); confirm core storefront, inventory, and sales are unaffected.
- **First 30 Min:** Inform affected teams (`data_entry` writes descriptions manually; backup script can be run from CLI or standby cron if GitHub Actions is down).
- **First Hour:** If Google Forms proxy fails, switch podcast form to save leads into MongoDB `podcastleads` collection (recommended fix) so zero leads drop.
- **Containment:** Ensure outbound `fetch()` calls have strict timeouts (`AbortSignal.timeout(8000)`) so third-party latency never stalls Vercel functions.
- **Required Backups:** N/A (non-core integrations).
- **Recovery Steps:** Wait for provider recovery or switch API key/model (`gemini-2.5-flash` fallback); replay any queued leads.
- **Reconciliation:** Re-submit any locally logged podcast leads once Google Forms recovers.
- **Target RTO / Potential RPO:** **15 min workaround** / **0 core data loss**.
- **Approvals / Team / Escalation:** `ENG` / `OPS`. P3 (P2 if GitHub backup down > 24h).
- **Verification & RCA:** Confirm integration returns HTTP 200; add timeout & graceful UI fallback where missing.

#### DR-19: Primary Developer Unavailable (Bus-Factor Emergency)
- **Detection:** Planned sudden leave, medical emergency, or unresponsive primary developer during an incident or release.
- **First 5 Min:** Secondary IT Admin & Managing Director retrieve **Break-Glass Access Kit** from Company Password Vault / Physical Safe.
- **First 30 Min:** Verify Secondary Admin can log into all 6 critical portals (GitHub Org, Vercel, MongoDB Atlas, Cloudflare, Registrar, Sentry) using company-owned secondary admin accounts + MFA.
- **First Hour:** Onboard backup/contract Next.js+MongoDB engineer using this Master Plan (`docs/it-master-plan/`), `AGENTS.md`, and Staging environment.
- **Containment:** Do not share primary developer's personal credentials; issue new named least-privilege accounts to replacement engineer.
- **Required Backups:** Complete documentation suite, Vault credentials, Git mirror, architecture diagrams.
- **Recovery Steps:** Verify live deployments, backup cron health, and pending PRs; schedule knowledge-transfer handover when developer returns or complete offboarding revocation if permanent.
- **Reconciliation:** Audit all active branches, local unpushed changes, and scheduled tasks.
- **Target RTO / Potential RPO:** **< 2 hours** (once Section 16 dual ownership is implemented; currently **CRITICAL RISK**!) / **0**.
- **Approvals / Team / Escalation:** Managing Director. P1 (organizational).
- **Verification & RCA:** Run annual "Developer-Unavailable Drill" where Secondary Admin executes a staging deploy and backup restore unaided.

#### DR-20: Cloud Service Account Suspended (Billing Failure, Abuse Flag, or KYC Hold)
- **Detection:** Sudden 402/403/503 errors across Vercel, Atlas, or Cloudflare; suspension email to account owner.
- **First 5 Min:** Check billing email & cloud console banner to identify cause (expired corporate card, exceeded free/pro quota, abuse complaint).
- **First 30 Min:** Contact vendor Billing/Support immediately with secondary corporate payment method; open priority support ticket. If account cannot be reinstated within 2 hours, initiate parallel migration runbook (Volume 04, Section 11).
- **First Hour:** Activate Section 10 Offline Continuity SOP; spin up standby environment on independent provider (e.g., Vercel suspended → Cloud Run/Railway; Atlas suspended → restore S3 WORM dump onto new Atlas org or MongoDB on AWS EC2; Cloudflare R2 suspended → serve from AWS S3/B2 mirror).
- **Containment:** Ensure backup payment cards + separate backup cloud account prevent correlated suspension!
- **Required Backups:** Cross-provider backups (S3 Object Lock in separate AWS account, GitLab mirror, exported DNS zone, Vault secrets).
- **Recovery Steps:** Either pay/resolve suspension OR execute Volume 04 Migration Playbook for the suspended provider.
- **Reconciliation:** Reconcile offline transactions taken during outage window.
- **Target RTO / Potential RPO:** **1–4 hours** (billing fix) / **4–8 hours** (cross-provider failover) / **≤ 24h** (or **≤ 5m** w/ PITR).
- **Approvals / Team / Escalation:** MD + Finance + `OPS`. P0.
- **Verification & RCA:** Add backup corporate credit card + 70%/90% spend alerts on every vendor account.

#### DR-21: Cloud Provider Discontinues a Service (EOL / Deprecation)
- **Detection:** Official vendor deprecation notice (typically 6–18 months lead time) or pricing shock.
- **First 5 Min / 30 Min / 1 Hour:** Not an emergency outage — log as P3 strategic risk within 1 hour of notice; assign `ENG` + `OPS` to evaluate migration timeline.
- **Containment:** Freeze new provider-specific features (e.g., Vercel-only Edge APIs or Atlas-only triggers) to avoid deeper lock-in.
- **Required Backups:** Full pre-migration DB, R2, Git, and config backups.
- **Recovery Steps:** Execute the applicable **Volume 04, Section 11 Migration Playbook** with a staged parallel run and zero-downtime cutover well ahead of sunset date.
- **Reconciliation:** Dual-write or final delta sync + full checksum verification prior to DNS cutover.
- **Target RTO / Potential RPO:** **Planned maintenance window < 30 min** / **0**.
- **Approvals / Team / Escalation:** MD + CTO/Lead Eng. P3 strategic project.
- **Verification & RCA:** 14-day post-migration stability monitoring before terminating legacy service.

#### DR-22: Entire Infrastructure Rebuild From Scratch (Worst-Case Catastrophe)
- **Detection:** Simultaneous compromise or total loss of GitHub, Vercel, Atlas, and Cloudflare R2 (e.g., catastrophic credential compromise + ransomware).
- **First 5 Min:** Declare **P0 Catastrophic Crisis**; activate Offline Business Continuity SOP (Section 10) across all branches; notify Managing Director & Legal; start **6-hour CERT-In clock**.
- **First 30 Min:** Retrieve **Physical Safe Break-Glass Kit** (encrypted offline SSD, S3 Object Lock root recovery, registrar recovery, age decryption keys) on a newly provisioned clean workstation.
- **First Hour:** Provision fresh company accounts (with hardware MFA) on: 1) New MongoDB host (Atlas new org or self-managed replica set); 2) New Object Storage (AWS S3 / R2); 3) New Git host (GitHub new org / GitLab); 4) New Hosting (Vercel new team / Cloud Run).
- **Containment:** Never reuse any credential, token, or laptop from the compromised estate.
- **Required Backups:** Offline encrypted SSD OR separate-account AWS S3 Object Lock (`mongodump.gz`, R2 mirror, `git bundle`, DNS BIND zone, env template).
- **Recovery Steps (Exact Order):**
  1. Restore Git repo from `git bundle` → verify commit hash & clean build (`npm ci && npm run build`).
  2. Restore MongoDB database from verified `mongodump.gz` (`mongorestore --gzip --archive=...`) → verify all 41 collections, indexes, and ledger==stock sums.
  3. Restore product/floor-plan media to new S3/R2 bucket (`rclone copy`) → point custom media domain `media.regalhoreca.com` (or run URL prefix migration if `R2_PUBLIC_URL` changed).
  4. Generate 100% fresh secrets (`JWT_ACCESS_SECRET`, `CRON_SECRET`, `REVALIDATE_SECRET`, DB users, R2 keys) and store in fresh Vault.
  5. Deploy app to fresh hosting → run full smoke suite (login, catalog, inventory, sales, audit).
  6. Update DNS A/CNAME records from backed-up zone file → verify TLS.
  7. Reset all 38 staff passwords (`mustChangePassword: true`).
- **Reconciliation:** Reconcile all offline warehouse/sales sheets captured during outage (Section 10.2).
- **Target RTO / Potential RPO:** **8–24 hours** (full cold rebuild) / **≤ 24h** (daily immutable archive).
- **Approvals / Team / Escalation:** Managing Director + Full Technical & Ops Team + Legal/CERT-In. **P0.**
- **Verification & RCA:** Full security audit before reopening public access; formal Board-level RCA & CERT-In/DPDP final reports.

---

## 9. Recovery Time (RTO) & Recovery Point (RPO) Objectives

> **Critical Distinction:** Below separates **Business Target** (what Regal HoReCa needs to operate smoothly) from **Verified Technical Capability Today** (what the actual infrastructure can achieve as of 29 Nov 2026).

| # | System / Data Domain | Business Target RTO | Business Target RPO | Verified Technical Capability Today (29 Nov 2026) | Gap Status | Key Blocker to Close |
|---|---|---|---|---|---|---|
| 1 | **Inventory Transactions (`stockledgers`, `stocks`)** | **≤ 2 hours** | **≤ 5 minutes** | RTO: ~4–8h (manual restore) · RPO: **UNVERIFIED / >24h** (only unfinished copy on `odoonew`; GitHub cron not pushed) | **CRITICAL GAP** | Push GitHub cron + upgrade Atlas M10 Continuous PITR + test restore |
| 2 | **Product Catalogue (`products`, `categories`, `brands`)** | **≤ 2 hours** | **≤ 1 hour** | RTO: ~2–4h · RPO: **>24h** (unverified) | **HIGH GAP** | Push nightly backup + Atlas PITR |
| 3 | **Sales Records (`salesbuckets`, `inventoryrequests`)** | **≤ 2 hours** | **≤ 5 minutes** | RTO: ~4–8h · RPO: **>24h** (unverified) | **CRITICAL GAP** | Atlas PITR + atomic request state transitions |
| 4 | **Purchase Records (`purchaseorders`, `localpurchases`)** `[FUTURE]` | **≤ 4 hours** | **≤ 5 minutes** | N/A in code (4 test docs in DB) | **FUTURE** | Build on same PITR-protected DB |
| 5 | **Customer & Supplier Info (`customers`, `enquiries`, `vendors`)** | **≤ 4 hours** | **≤ 1 hour** | RTO: ~4h · RPO: **>24h** (unverified) | **HIGH GAP** | Push nightly backup + Atlas PITR |
| 6 | **Product Images & Floor Plans (Cloudflare R2)** | **≤ 4 hours** | **≤ 24 hours** | RTO: **∞ (UNRECOVERABLE)** · RPO: **∞ (ZERO BACKUPS)** | **CRITICAL GAP** | Deploy daily `rclone` mirror to AWS S3/B2 + Object Lock |
| 7 | **User Accounts & Roles (`users`)** | **≤ 1 hour** | **≤ 1 hour** | RTO: ~2h (`seed-super-admin.mjs` recovers root only) · RPO: **>24h** | **HIGH GAP** | Push nightly backup + Atlas PITR |
| 8 | **Application Source Code (GitHub)** | **≤ 1 hour** | **0 (every push)** | RTO: ~1h (local clone exists) · RPO: **0** (for pushed commits) | **MEDIUM GAP** | Add automated off-site GitLab/S3 mirror + Org transfer |
| 9 | **Financial Info (External Billing + DB Rates)** | **≤ 4 hours** | **≤ 5 minutes** | External billing software `[MANUAL VERIFY]` | **VERIFY** | Audit external billing backup & reconciliation SOP |
| 10 | **Audit Logs (`auditlogs`)** | **≤ 4 hours** | **≤ 15 minutes** | RTO: ~4h · RPO: **>24h** (no external log sink!) | **HIGH GAP (Legal)** | Stream to India-hosted WORM log archive (CERT-In 180d / DPDP 1 yr) |

---

## 10. Business Continuity During Downtime

### 10.1 Operational Continuity Procedures (When Website or Cloud Is Down > 15 Minutes)

```mermaid
flowchart LR
  DOWN["System Down > 15 Min<br/>Ops Lead Declares Continuity Mode"] --> COMMS["1. Communications<br/>Internal WhatsApp/SMS Alert<br/>Customer Notice Banner"]
  COMMS --> BILL["2. Offline Billing<br/>Continue Existing Counter<br/>Billing Software (Already Independent!)"]
  COMMS --> WH["3. Warehouse Continuity<br/>Pre-Printed Numbered Forms<br/>INWARD / OUTWARD / TRANSFER"]
  COMMS --> CAT["4. Read-Only Catalogue<br/>Offline Weekly Price/SKU PDF &<br/>Excel Sheet on Branch Tablets"]
  BILL --> RECON["5. Post-Recovery Reconciliation<br/>Double-Check · Sequential Batch IDs<br/>Supervisor + Inventory Head Sign-Off"]
  WH --> RECON
```

| Operational Area | Approved Offline Continuity Workflow |
|---|---|
| **Offline Billing** | Regal HoReCa already bills via **separate counter billing software** (`app/admin/sales/requests/[id]/slip/page.js:118`). Billing continues uninterrupted! Record the billing invoice number on every offline dispatch slip. |
| **Temporary Inventory Recording** | Every branch keeps pre-numbered physical **Stock Movement Sheets** (Format: `OFF-BRANCH-YYYYMMDD-001`) capturing: Date/Time, Staff Name, SKU, Barcode, Branch/Floor/Rack, Type (`INWARD` / `OUTWARD` / `TRANSFER`), Qty, Ref/Invoice #, Supervisor Signature. |
| **Manual Sales Recording** | Sales reps write **Offline Sales Request Slips** (Format: `OSR-YYYYMMDD-001`) with Customer Name, Phone, SKU, Qty, Offered Rate, Invoice #; warehouse supervisor countersigns actual dispatched rack & qty. |
| **Manual Purchase / Inward Recording** | Warehouse receiving logs vendor name, vendor invoice #, SKU, received qty, unit rate, destination rack, and attaches photo of physical vendor bill to a **Local Inward Sheet** (`OGRN-YYYYMMDD-001`). |
| **Read-Only Catalogue Access** | Automate a **weekly read-only SKU Price & Stock Sheet** (`.xlsx` + `.pdf` generated via `/admin/inventory/product-sheet` & `/admin/inventory/brand-report`) synced locally onto branch showroom tablets so sales reps can quote prices and verify SKUs even with zero internet. |
| **Customer Communication** | Pre-drafted WhatsApp Business broadcast/auto-reply: *"Our online catalogue is under brief maintenance. Please share your required items or call/WhatsApp +91-XXXXX for immediate B2B orders and quotes."* |
| **Internal Employee Communication** | Dedicated WhatsApp/Telegram Ops Group (`Regal IT Outage Channel` — independent of Vercel/Atlas); updates every 30 min by Ops Lead (`Ahmed` / `OPS`). |
| **Temporary Alternative Hosting** | For outages > 2 hours, spin up containerized Next.js standby on Google Cloud Run / Railway (Volume 04, Section 11.1) pointing to primary or standby MongoDB. |

### 10.2 Post-Outage Reconciliation & Anti-Duplication Protocol

**Normal live staff writes MUST remain paused until reconciliation completes!**

| Risk Prevented | Mandatory Control During Reconciliation |
|---|---|
| **Duplicate Stock Deductions** | Assign every offline slip a unique Reference ID (`OFF-AG-20261129-001`). Before entering, search `/admin/inventory/movements` by `ref` to confirm it was not already recorded prior to the outage (and once P1 Idempotency Keys are live, pass `ref` as the idempotency key). |
| **Duplicate Invoices** | Cross-match every `OSR-*` slip against external billing software invoice numbers; 1 billing invoice = 1 fulfilment entry max. |
| **Duplicate Purchase Entries** | Cross-match `OGRN-*` sheets against physical supplier invoice numbers + vendor name before posting inward stock. |
| **Incorrect Stock Balances** | After batch entry, run physical spot-count on all SKUs touched during downtime + verify `sum(StockLedger) === sum(Stock)` for every affected product. |
| **Missing Transactions** | Account for **every sequential slip number** (`001` through `N`); voided slips must still be logged as `VOID` so gaps are impossible. |
| **Unauthorized Manual Adjustments** | Only `inventory_manager` or `super_admin` may enter reconciliation adjustments; every entry must include `remark: "OFFLINE-RECON <slip-id>"` and be reviewed in `/admin/audit`. |

**Mandatory Sign-Off Gate Before Reopening Normal Operations:**
1. Branch Supervisor certifies all physical slips `001..N` handed over.
2. Inventory Manager completes batch entry & runs discrepancy check (0 unresolved variances).
3. Operations Lead / `super_admin` reviews `/admin/audit` summary and formally announces **"Normal Operations Resumed"** in Ops Group.

---

> **Next Volume:** Proceed to **[04 — Cloud Migration Playbooks, SDLC Governance & Database/Inventory Integrity Deep Dive](./04-MIGRATION-SDLC-AND-DATA-INTEGRITY.md)**.
