# Volume 01 — Data Governance (6 Ws), Data Classification Register & Infrastructure Architecture

> **Covers:** Master Plan **Section 2 (The 6 Ws of Data Management & Complete Data Register)** and **Section 3 (Complete Infrastructure Architecture, Diagrams, Data Flows & Outage Impact Analysis)**.  
> **Parent Index:** [00-MASTER-OVERVIEW.md](./00-MASTER-OVERVIEW.md)

---

## 2. The 6 Ws of Data Management

### 2.1 Visual Overview — The 6 Ws Framework

```mermaid
flowchart TB
  CENTER["REGAL HORECA<br/>DATA GOVERNANCE CORE"]

  W1["WHAT<br/>22 Data Categories<br/>41 MongoDB Collections (57,117 docs)<br/>R2 Media · Git Code · Secrets · DNS"]
  W2["WHERE<br/>MongoDB Atlas (Primary + Backup)<br/>Cloudflare R2 (Media)<br/>Vercel (Runtime/Env) · GitHub (Code)"]
  W3["WHO<br/>5 App RBAC Roles (38 Staff)<br/>Cloud Account Admins (Manual Verify)<br/>Public Storefront Visitors"]
  W4["WHEN<br/>Real-time Writes · 15:30 IST Dead-Stock Cron<br/>02:00 IST Nightly Backup (Pending Push)<br/>30d Token TTL · Soft/Hard Deletes"]
  W5["WHY<br/>B2B Catalogue · Live Stock Control<br/>Sales Fulfilment · Statutory Audit<br/>Pricing Protection · Legal Compliance"]
  W6["WHICH<br/>Next.js 14 · Mongoose 8 · AWS S3 SDK<br/>Jose JWT · Gemini AI · Google Forms<br/>GitHub Actions · Vercel Analytics"]

  CENTER --- W1
  CENTER --- W2
  CENTER --- W3
  CENTER --- W4
  CENTER --- W5
  CENTER --- W6
```

### 2.2 Detailed Answers to the 6 Ws

| Question | Verified Current State `[VERIFIED]` | Gaps & Governance Controls Required `[MISSING]` / `[RECOMMENDED]` |
|---|---|---|
| **WHAT** data is collected, generated, processed, and stored? | • **Catalog & Commercial:** 10,763 `products` (with SKUs, barcodes, HSN, GST%, MRP, sellingPrice, **confidential `costPrice` & `marginPrice`**), 821 `categories`, 961 `brands`, 15 `businesstypes`, 41 `productlinks`.<br>• **Inventory & Warehouse:** 1,894 `locations`, 13 `floorlayouts`, 4,920 `stocks` (derived projection), 14,227 `stockledgers` (movement journal), 3,677 `inventoryrules`.<br>• **Sales & CRM:** 116 `customers` (PII: name, phone, email, company), 180 `enquiries`, 242 `enquiryitems`, 2 `enquirymessages`, 18 `salessessions`, 20 `salesbuckets`, 8 `inventoryrequests`, 20 `inventoryrequestactivities`, 6 `salescollections`.<br>• **Security & Audit:** 38 `users` (email, bcrypt hash, role), 941 `refreshtokens` (SHA-256 hashes), 18,102 `auditlogs` (IP, user-agent, before/after snapshots).<br>• **Media & Config:** R2 product/floor-plan/company-profile files, Git code, Vercel env vars, DNS records.<br>• **Unmapped DB Collections (15):** `aimessages` (60), `aithreads` (1), `aiuploads` (14), `counters` (3), `localpurchases` (3), `parties` (2), `partyproducts` (3), `purchasedemands` (1), `purchaseorderlines` (1), `purchaseorders` (1), `goodsreceipts` (0), `inventorystocks` (0), `inventorytransactions` (0), `notifications` (0), `purchasereturns` (0). | • Formalize data dictionary for the 15 unmapped collections in DB `test` (legacy/other-branch collections still live in production DB!).<br>• Remove PII from `AuditLog` snapshots where unnecessary or encrypt/restrict access.<br>• Establish dedicated schemas for Purchase Orders, GRNs, Invoices, and Parties `[FUTURE]`. |
| **WHERE** is every type of data physically & logically stored? | • **Primary DB:** MongoDB Atlas `cluster0.9zt7j27.mongodb.net`, database `test` (`85.46 MB` data, `60.56 MB` storage+index). Physical cloud region: `[MANUAL VERIFY]` (must confirm Mumbai `ap-south-1` for CERT-In/latency).<br>• **Backup DB:** MongoDB Atlas `odoonew.ktrxtze.mongodb.net` (`regal-backup-YYYY-MM-DD`). Currently holds 1 unfinished 30 MB DB.<br>• **Object Storage:** Cloudflare R2 bucket (`R2_BUCKET_NAME`), public CDN URL (`R2_PUBLIC_URL`).<br>• **Runtime & Env:** Vercel deployment runtime + Vercel Project Environment Variables + developer local `.env.local` (on OneDrive-synced Windows PC!).<br>• **Source Code:** GitHub `faraaz777/regal-horeca.git` + local Windows clone.<br>• **External Forms:** Chef Podcast leads stored in Google Forms (`docs.google.com/forms`). | • **CRITICAL RISK:** Local `.env.local` and `scripts/mongo-dumps/` live inside `C:\Users\kp\OneDrive\Desktop\...` — **OneDrive cloud-syncs production credentials and local DB dumps to a personal Microsoft account!** Move workspace out of OneDrive immediately.<br>• Verify Atlas & R2 physical region for India data residency. |
| **WHO** owns, accesses, modifies, approves, and deletes the data? | • **App RBAC (`lib/shared/permissions.js`):**<br>  1. `super_admin`: Wildcard `*` (all modules, user CRUD, audit log, backups, permanent product/taxonomy/enquiry delete).<br>  2. `inventory_manager`: Inventory read/write, locations, stock requests approval/fulfilment, ledger read, product/mapping read.<br>  3. `data_entry`: Products/categories/brands/business-types read/write, AI description, upload, enquiries read/write.<br>  4. `sales`: Sales catalog, buckets, collections, own requests, own/unassigned enquiries, sales thumbnail upload.<br>  5. `viewer`: Read-only products and enquiries.<br>• **Public Users:** Unauthenticated storefront reads, enquiry submission (`POST /api/enquiries`), podcast form (`POST /api/chef-podcast`). | • Cloud infrastructure ownership (Atlas, Vercel, Cloudflare, GitHub, Registrar) is **unverified** and appears tied to individual accounts (e.g., `faraaz777`, `ahmedfast611_db_user`) `[MANUAL VERIFY]`.<br>• Move all vendor accounts to company-owned org accounts with dual super-admins. |
| **WHEN** is data created, updated, backed up, archived, and deleted? | • **Creation/Updates:** Real-time via HTTP APIs (`timestamps: true` on 22 models; `createdAt`-only on 4 append-only models).<br>• **Scheduled Jobs:** Dead-stock automation daily at `10:00 UTC` (`15:30 IST`) via Vercel Cron (`vercel.json`). Nightly DB backup scheduled `20:30 UTC` (`02:00 IST`) via GitHub Actions (`.github/workflows/mongo-backup.yml` — **not yet pushed**).<br>• **Automatic Deletion:** `RefreshToken` auto-expires at 30 days via MongoDB TTL index (`RefreshToken.js:40`). Backup DBs drop after 30 days or >3 copies.<br>• **Soft vs Hard Delete:** Products soft-delete (`deletedAt`) with super-admin permanent purge; Enquiries, Taxonomy, Locations, Draft Buckets, Collections hard-delete. | • **Zero archive policy** for `auditlogs` (18k rows) or `stockledgers` (14k rows) — unbounded growth will slow Atlas queries `[MISSING]`.<br>• **Zero DPDP data-erasure workflow** for inactive customer PII `[MISSING]`. |
| **WHY** is each type of data collected and retained? | • Storefront discovery, B2B quote generation, multi-branch rack-level inventory tracking, dead-stock identification, staff accountability (`AuditLog`), and future tax/GST compliance. | • Publish formal Privacy Notice & Purpose Limitation mapping before 14 May 2027 (India DPDP Rules 2025). |
| **WHICH** systems & dependencies handle the data? | • Next.js 14.2.35 (Vercel), Mongoose 8.20 / MongoDB driver 6.20, AWS S3 SDK (`@aws-sdk/client-s3`) → Cloudflare R2, Sharp (`0.34.5`), ExcelJS (`4.4.0`), jsPDF (`4.2.1`), Jose (`6.2.3`), bcryptjs (`2.4.3`), Zod (`4.4.3`), Google Generative AI (`0.24.1`), GitHub Actions. | • 81 `npm audit` vulnerabilities (3 Critical: `next`, `mongoose`, `fast-xml-parser`) `[VULNERABILITY]`.<br>• No WAF, no Redis/Upstash rate limiter, no Sentry, no centralized SIEM `[MISSING]`. |

### 2.3 HOW Data Moves, Is Secured, Validated, Recovered, and Migrated

```mermaid
flowchart LR
  U["Browser / Staff / Public"] -->|"HTTPS TLS 1.2+"| V["Vercel Edge + Next.js 14"]
  V -->|"Edge JWT check<br/>/admin/* only"| MW["middleware.js"]
  V -->|"Cookie JWT + DB check<br/>requireAuth()"| API["120 API Route Handlers"]
  API -->|"Mongoose TLS<br/>maxPoolSize: 3"| MDB[("MongoDB Atlas Primary<br/>db: test")]
  API -->|"S3 PutObject / DeleteObject<br/>IAM R2 Keys"| R2[("Cloudflare R2<br/>Public Bucket")]
  API -->|"HTTPS API Key"| GEM["Google Gemini AI"]
  API -->|"HTTPS Form POST"| GFORM["Google Forms"]
  GHA["GitHub Actions<br/>02:00 IST Cron"] -->|"MongoClient zlib TLS<br/>backupCore.mjs"| MDB
  GHA -->|"Copy 41 collections<br/>Keep 3 / 30d"| BDB[("MongoDB Atlas Backup<br/>odoonew")]
  API -->|"GitHub REST API<br/>(Optional)"| GHA
```

- **Movement:** All browser ↔ Vercel traffic uses HTTPS; Vercel ↔ Atlas uses `mongodb+srv://` TLS; Vercel ↔ R2 uses AWS SigV4 over HTTPS.
- **Security:** `httpOnly`, `sameSite=lax`, `secure` (prod) cookies; `HS256` JWTs + SHA-256 refresh tokens; bcrypt (10 rounds) passwords; RBAC in `requireAuth()`. *(Critical gaps detailed in Volume 02.)*
- **Validation:** Partial — Zod schemas protect Users, Sales, Inventory Rules/Requests/Locations, and Import validation; **raw unvalidated JSON** is still accepted on Product, Category, Brand, BusinessType, and Enquiry writes `[VULNERABILITY]`.
- **Recovery:** Transactional `StockLedger` → `Stock` projection; cross-cluster backup via `backupToMongo.mjs` (not yet live in CI); manual JSON dump/restore scripts (`scripts/backup.mjs`, `scripts/restoreMongoDump.mjs`). Full DR procedures in Volume 03.
- **Migration:** Portable standard MongoDB documents, S3-compatible R2 keys, Next.js standard Node build. Full migration playbooks in Volume 04.

---

### 2.4 Complete Data Classification Register (All 22 Required Categories)

> **Sensitivity Scale:** `L1 Public` | `L2 Internal` | `L3 Confidential (Commercial/PII)` | `L4 Restricted (Credentials/Financial/Security)`

| # | Data Category | Status & Live Record Count | Storage Location (Logical / Physical) | Business Owner | Sensitivity | Access Permissions (Verified) | Current Backup vs Recommended | Recommended Retention | Business Impact if Lost |
|---|---|---|---|---|---|---|---|---|---|
| 1 | **Product Master Data** | `[VERIFIED]` `products`: **10,763** docs | MongoDB Atlas `test.products` | Catalog / Product Mgr | **L2 Internal** (Public fields) / **L3 Confidential** (cost/margin) | Read: Public (bug: leaks cost/margin!). Write: `super_admin`, `data_entry`. Hard delete: `super_admin` | Cur: Unverified local/script. Rec: Atlas PITR + Daily off-site + Weekly immutable | Active + 7 yrs archived | **CRITICAL** — Storefront, search, sales & inventory halt |
| 2 | **Product Images & Floor Plans** | `[VERIFIED]` URLs in `products`, `floorlayouts`, `salescollections`, `companyprofiles` | Cloudflare R2 (`R2_BUCKET_NAME`) via `R2_PUBLIC_URL` | Catalog / Ops | **L1 Public** (catalog) / **L2 Internal** (floor plans) | Public read via R2 CDN. Write: `products:write`, `locations:write`, `sales:collections:write` | Cur: **`[MISSING]` ZERO backup!** Rec: Daily `rclone` sync to AWS S3/Backblaze B2 w/ Object Lock | Active + 90d soft-delete versions | **HIGH** — Broken storefront & warehouse visual locator; expensive re-photography |
| 3 | **Categories & Brands** | `[VERIFIED]` `categories`: **821**, `brands`: **961**, `businesstypes`: **15** | MongoDB Atlas `test.categories`, `brands`, `businesstypes` | Catalog Mgr | **L1 Public** | Read: Public. Write: `super_admin`, `data_entry`. Delete: `super_admin` | Cur: Included in DB dump. Rec: Atlas PITR + Daily off-site | Indefinite (active) | **HIGH** — Navigation, filters, and brand reports break |
| 4 | **Product Variants & Links** | `[VERIFIED]` Child `products` + embedded `variants[]`; `productlinks`: **41** | MongoDB Atlas `test.products`, `productlinks` | Catalog Mgr | **L2 Internal** | Read: Public (`products`), `products:read` (`productlinks`). Write: `products:write` / `inventory:write` | Cur: Included in DB dump. Rec: Atlas PITR + Daily off-site | Active + 7 yrs archived | **HIGH** — Variant matrix & substitute mappings lost |
| 5 | **SKU & Barcode Information** | `[VERIFIED]` Indexed fields on `products` (non-unique!) | MongoDB Atlas `test.products` (`sku`, `barcode`, `hsnCode`) | Inventory & Catalog Mgr | **L2 Internal** | Read: Public/Staff. Write: `products:write` | Cur: Included in DB dump. Rec: Atlas PITR + Daily off-site | Permanent (never reuse SKU) | **CRITICAL** — Warehouse scanning & billing counter lookup fail |
| 6 | **Pricing & Purchase Rates** | `[VERIFIED]` `products` (`mrp`, `sellingPrice`, `costPrice`, `marginPrice`, `gstPercent`), `stockledgers.ratePaise` | MongoDB Atlas `test.products`, `stockledgers`, `salesbuckets`, `inventoryrequests` | Managing Director / Finance | **L3–L4 Confidential** | **BUG:** `costPrice`/`marginPrice` leaked publicly on `/api/products/[id]`! Write: `products:write` | Cur: Included in DB dump. Rec: Encrypted PITR + Daily off-site | **8 years** (India Tax/GST audit) | **CRITICAL** — Margin exposure to competitors; pricing errors |
| 7 | **Inventory Balances** | `[VERIFIED]` `stocks`: **4,920**, `inventoryrules`: **3,677** | MongoDB Atlas `test.stocks`, `inventoryrules`, `inventorystockrules` | Inventory Mgr | **L3 Confidential** | Read: `inventory:read`, `sales:catalog:read`. Recomputed from ledger; Rules: `super_admin`, `inventory_manager` | Cur: Recomputable from `stockledgers`. Rec: Atlas PITR + Daily off-site | Current + 8 yrs snapshots | **CRITICAL** — Overselling, stockouts, warehouse chaos |
| 8 | **Inventory Movement Ledgers** | `[VERIFIED]` `stockledgers`: **14,227** docs | MongoDB Atlas `test.stockledgers` | Inventory Mgr / Finance | **L3 Confidential** (Audit-critical) | Read: `super_admin`, `inventory_manager`. Append: `inventory:write` / sales fulfilment | Cur: Unverified backup. Rec: **Continuous PITR** + Daily off-site + Monthly WORM archive | **8 years** (Companies Act / GST) | **CRITICAL** — Loss of stock truth, inability to audit shrinkage |
| 9 | **Warehouse & Rack Info** | `[VERIFIED]` `locations`: **1,894**, `floorlayouts`: **13** | MongoDB Atlas `test.locations`, `floorlayouts` | Warehouse / Ops Mgr | **L2 Internal** | Read: `inventory:read`, `locations:read`. Write: `inventory:write`/`locations:write` | Cur: Included in DB dump. Rec: Atlas PITR + Daily off-site | Active + 3 yrs archived | **HIGH** — Staff cannot physically locate stock across floors/racks |
| 10 | **Purchase Orders & Receipts** | **`[MISSING]`** in code! *(DB has `purchaseorders`: 1, `localpurchases`: 3, `purchasedemands`: 1, `goodsreceipts`: 0)* | MongoDB Atlas `test.*` (unmanaged by active codebase) | Procurement / Finance | **L3 Confidential** | No active API routes in codebase `[MISSING]` | Rec: Continuous PITR + Daily off-site once implemented | **8 years** (GST Sec. 36 / Income Tax) | **CRITICAL** (once live) — Vendor dispute & ITC loss |
| 11 | **Sales Records & Requests** | `[VERIFIED]` `salessessions`: **18**, `salesbuckets`: **20**, `inventoryrequests`: **8**, `inventoryrequestactivities`: **20**, `salescollections`: **6** | MongoDB Atlas `test.sales*`, `inventoryrequests*` | Sales Head / Ops | **L3 Confidential** | `sales` (own records), `inventory_manager` (approve/fulfil), `super_admin` (all) | Cur: Unverified backup. Rec: Continuous PITR + Daily off-site | **8 years** | **CRITICAL** — Lost customer orders, commission attribution & fulfilment trail |
| 12 | **Supplier / Vendor Info** | **PARTIAL `[VERIFIED]`** `vendors`: **0** docs (`Vendor.js` stub); DB has `parties`: **2**, `partyproducts`: **3** | MongoDB Atlas `test.vendors`, `parties`, `partyproducts` | Procurement | **L3 Confidential** | Read-only vendor list on `/api/admin/inventory/locations?vendors=true`. No CRUD API. | Rec: Daily off-site + PITR | Active + 8 yrs post-last txn | **HIGH** — Procurement disruption |
| 13 | **Customer & Enquiry Info** | `[VERIFIED]` `customers`: **116**, `enquiries`: **180**, `enquiryitems`: **242**, `enquirymessages`: **2** | MongoDB Atlas `test.customers`, `enquiries*` + Google Forms (Chef Podcast) | Sales / CRM Lead | **L3 Confidential (PII — DPDP Scope)** | Public: `POST /api/enquiries`. Staff: `enquiries:read/write`. **BUG:** Export IDOR! | Cur: Unverified backup. Rec: Encrypted PITR + Daily off-site | Active + 3 yrs inactivity (DPDP Rule 8 review) | **HIGH** — Lost pipeline + **DPDP breach penalty up to ₹250 Cr** |
| 14 | **Financial / Tax Info** | **`[MISSING]`** (No invoicing/AR/AP/payment models; external billing software used per `slip/page.js:118`) | External billing software `[MANUAL VERIFY]` + rate/GST metadata in MongoDB | Finance / CA | **L4 Restricted** | External system `[MANUAL VERIFY]` | `[MANUAL VERIFY]` external billing backup | **8 years** (Income Tax Sec. 44AA / Companies Act Sec. 128) | **CRITICAL** — Statutory non-compliance & revenue loss |
| 15 | **User Accounts** | `[VERIFIED]` `users`: **38**, `refreshtokens`: **941** | MongoDB Atlas `test.users`, `refreshtokens` | IT Admin / `super_admin` | **L4 Restricted (PII + Auth)** | `super_admin` only (`/api/users/**`); self via `/api/auth/*` | Cur: Included in DB dump. Rec: Atlas PITR + Daily off-site (`refreshtokens` ephemeral) | Active + 1 yr post-offboarding (DPDP/CERT-In) | **CRITICAL** — Admin lockout or account takeover |
| 16 | **Permissions & Roles** | `[VERIFIED]` Code-defined in `lib/shared/roles.js` & `lib/shared/permissions.js` | GitHub repository (`regal-horeca`) | Lead Engineer / `super_admin` | **L2 Internal** | Read: All devs. Modify: PR + `super_admin` approval (currently unprotected `[MANUAL VERIFY]`) | Git repository + off-site Git mirror | Permanent (Git history) | **HIGH** — Privilege misconfiguration |
| 17 | **Audit Logs** | `[VERIFIED]` `auditlogs`: **18,102** docs | MongoDB Atlas `test.auditlogs` | Security / `super_admin` | **L3–L4 Confidential** | Read/Export: `super_admin` only. Append: Server services (`logAudit.js`) | Cur: In primary DB only (no off-site SIEM!). Rec: **Immutable WORM archive ≥ 1 yr** (CERT-In 180d + DPDP Rule 6/8 1 yr) | **1–3 years** (min 180d in India for CERT-In; 1 yr for DPDP) | **HIGH** — Blind to insider fraud & non-compliant with CERT-In/DPDP |
| 18 | **Environment Variables** | `[VERIFIED]` 14 active keys + 4 malformed lines in `.env.local` (on OneDrive!) | Local `.env.local` + Vercel Env Vars `[MANUAL VERIFY]` + GitHub Secrets `[MANUAL VERIFY]` | IT Admin / Lead Dev | **L4 Restricted** | Dev machine + Vercel/GitHub admins | Cur: **`[MISSING]`** no vault! Rec: Bitwarden/1Password encrypted vault + offline break-glass | Current + rotate every 90–180d | **CRITICAL** — Total outage or full breach if leaked |
| 19 | **Application Configs** | `[VERIFIED]` `next.config.js`, `vercel.json`, `middleware.js`, `.github/workflows/mongo-backup.yml` | GitHub repository | Lead Engineer | **L2 Internal** | Git repo contributors | GitHub + independent Git mirror | Permanent (Git history) | **MEDIUM** — Deployment/header regressions |
| 20 | **API Credentials & Keys** | `[VERIFIED]` Atlas DB users, R2 keys, `AI_API_KEY`, `JWT_ACCESS_SECRET`, `CRON_SECRET`, `REVALIDATE_SECRET`, optional `BACKUP_GITHUB_TOKEN` | Vercel Env, GitHub Secrets, local `.env.local` | IT Admin | **L4 Restricted** | Admins only | Cur: **`[MISSING]`** no key inventory/vault. Rec: Enterprise Password Vault + rotation calendar | Active only; revoke immediately on rotation | **CRITICAL** — Full cloud takeover / financial abuse |
| 21 | **Deployment Configs** | `[VERIFIED]` `vercel.json`, `package.json`, `package-lock.json` + Vercel Project Settings `[MANUAL VERIFY]` | GitHub + Vercel Control Plane | DevOps / Lead Dev | **L2–L3 Internal** | Vercel Team admins `[MANUAL VERIFY]` | GitHub + exported Vercel config JSON in vault | Permanent | **HIGH** — Slow rebuild after Vercel outage |
| 22 | **Domain & DNS Configs** | `[MANUAL VERIFY]` Domain `regalhoreca.com`, Registrar, Nameservers, DNS zone, SSL certs | Domain Registrar + DNS Provider (Cloudflare/Vercel DNS `[MANUAL VERIFY]`) | Managing Director / IT Admin | **L4 Restricted** | Registrar & DNS account owners `[MANUAL VERIFY]` | Cur: **`[MISSING]`** no exported zone file! Rec: Quarterly DNS BIND zone export in Git/Vault | Permanent (versioned) | **CRITICAL** — Site offline, email hijacked, brand phishing |

---

## 3. Complete Infrastructure Architecture

### 3.1 System Context & Deployment Architecture Diagram

```mermaid
flowchart TB
  subgraph USERS["End Users & Operators"]
    PUB["Public B2B Buyers<br/>regalhoreca.com"]
    STAFF["38 Staff Users<br/>Admin / Sales / Inventory / Data Entry"]
    DEV["Engineering / CI"]
  end

  subgraph EDGE["Edge, DNS & CDN Layer"]
    DNS["Domain Registrar & DNS<br/>regalhoreca.com<br/>[MANUAL VERIFY]"]
    VCDN["Vercel Edge Network & SSL<br/>ISR Cache + Static Assets"]
    R2CDN["Cloudflare R2 Public CDN<br/>pub-*.r2.dev"]
  end

  subgraph APP["Application Layer (Vercel Serverless — Next.js 14.2.35)"]
    MW["Edge Middleware<br/>/admin/* JWT check"]
    SSR["App Router SSR / RSC<br/>Storefront + Admin UI"]
    API["120 API Route Handlers<br/>Auth · Inventory · Sales · Catalog · Backups"]
    VCRON["Vercel Cron (10:00 UTC)<br/>Dead-Stock Automation<br/>maxDuration: 60s"]
  end

  subgraph DATA["Data & Storage Layer"]
    ATLAS[("MongoDB Atlas Primary<br/>cluster0.9zt7j27.mongodb.net<br/>db: test · 41 colls · 60.56 MB")]
    BACKUP[("MongoDB Atlas Backup<br/>odoonew.ktrxtze.mongodb.net<br/>regal-backup-YYYY-MM-DD")]
    R2[("Cloudflare R2 Bucket<br/>Product Images · PDFs · Floor Plans")]
  end

  subgraph EXT["External Services & CI/CD"]
    GH["GitHub Repository<br/>faraaz777/regal-horeca"]
    GHA["GitHub Actions (20:30 UTC)<br/>Nightly Backup Job<br/>[NOT YET PUSHED]"]
    GEM["Google Gemini API<br/>AI Descriptions"]
    GF["Google Forms<br/>Chef Podcast Leads"]
    VA["Vercel Analytics &<br/>Speed Insights"]
    SEN["Sentry Error Monitoring<br/>[MISSING]"]
  end

  PUB --> DNS --> VCDN --> SSR
  PUB --> R2CDN
  STAFF --> VCDN --> MW --> SSR
  STAFF --> API
  SSR --> API
  VCRON --> API
  API -->|"Mongoose maxPoolSize:3"| ATLAS
  API -->|"AWS S3 SDK"| R2
  R2 --> R2CDN
  API --> GEM
  API --> GF
  SSR -.-> VA
  DEV --> GH -->|"Auto Deploy [MANUAL VERIFY]"| VCDN
  GH --> GHA
  GHA -->|"Copy + Prune (Keep 3 / 30d)"| ATLAS
  GHA --> BACKUP
  API -->|"Manual Backup Dispatch & Status"| BACKUP
  API -.->|"Optional REST API"| GHA
  API -.-x|"Not Installed"| SEN
```

### 3.2 Core Data-Flow Diagrams

#### A. Authentication & Session Lifecycle Flow (`[VERIFIED]`)

```mermaid
sequenceDiagram
  autonumber
  actor Staff
  participant MW as middleware.js (Edge)
  participant Auth as /api/auth/*
  participant DB as MongoDB (users, refreshtokens)

  Staff->>Auth: POST /api/auth/login (email, password)
  Auth->>DB: findOne({ email, isActive: true })
  Auth->>Auth: bcrypt.compare (10 rounds) [No rate limit!]
  Auth->>DB: Insert SHA-256(refreshToken) (30d TTL)
  Auth-->>Staff: Set-Cookie: access_token (8h HS256), refresh_token (30d)

  Staff->>MW: GET /admin/inventory
  MW->>MW: jwtVerify(access_token) [No DB isActive/tokenVersion check]
  MW-->>Staff: Render Admin Shell

  Staff->>Auth: API Request (adminFetch.js)
  Auth->>DB: requireAuth(): verify JWT + User.isActive + tokenVersion
  alt 401 Access Token Expired
    Staff->>Auth: POST /api/auth/refresh (refresh_token cookie)
    Auth->>DB: rotateRefreshToken() [BUG: reuse check unreachable + connect order]
    Auth-->>Staff: New access_token + refresh_token cookies
  end
```

#### B. Inventory & Sales Stock Lifecycle Flow (`[VERIFIED]`)

```mermaid
flowchart LR
  OPEN["Opening / Add Stock<br/>POST /api/admin/inventory/add-opening<br/>or /movement"]
  DRAFT["Sales Draft Bucket<br/>SalesBucket (status: draft)<br/>No Stock Reserved"]
  SUB["Submit Request<br/>InventoryRequest (submitted)<br/>SR-YYYY-NNNN · No Hold"]
  APP["Inventory Manager Approves<br/>reserveRequestLines() [TX]<br/>StockLedger: adjustment_minus (sellable)"]
  FUL["Supervisor Fulfils<br/>fulfillRequestLines() [TX]<br/>StockLedger: sale_fulfill (sold)"]
  CAN["Reject / Cancel<br/>releaseRequestReservations() [TX]<br/>StockLedger: adjustment_add (sales_return)"]
  SLIP["Charge Slip + Barcode<br/>External Billing Software<br/>(Not a Tax Invoice)"]
  PROJ[("Stock Collection<br/>Derived Projection<br/>deleteMany + insertMany")]

  OPEN -->|"TX"| PROJ
  DRAFT --> SUB --> APP
  APP -->|"TX"| PROJ
  APP --> FUL
  APP --> CAN
  FUL -->|"TX"| PROJ
  FUL --> SLIP
  CAN -->|"TX"| PROJ
```

### 3.3 Architectural Layer Breakdown

| Layer | Verified Architecture Details | Key Technical Constraints & Findings |
|---|---|---|
| **Frontend** | Next.js 14 App Router (`app/(main)/` storefront, `app/admin/` admin portal), React 18, Tailwind CSS, SWR client cache (`adminFetch.js` auto-refreshes 401), TipTap rich text, Recharts, `@dnd-kit`, jsPDF/ExcelJS/jsBarcode. | `ProductDetailClient.jsx` renders unsanitized HTML on SSR before `useEffect` hydration `[VULNERABILITY]`. |
| **Backend** | 120 serverless Route Handlers under `app/api/`. Shared server services in `lib/server/`. No Express server, no persistent background worker queue, no Redis. | Serverless functions cap at 10s–60s (`maxDuration: 60` on dead-stock & verify routes). Long jobs (DB backup, bulk image sync) **cannot** run reliably inside Vercel requests. |
| **Database** | MongoDB Atlas `8.0.39` (`cluster0.9zt7j27.mongodb.net`), database `test`. Mongoose connection (`lib/db/connect.js`) uses `maxPoolSize: 3`, `socketTimeoutMS: 45000`, `retryWrites: true`. | **Bottleneck verified:** `products` has **44 indexes** (excessive write/RAM overhead!) and full-document reads measured **0.35 MB/s** (~3.9s per 100 docs). `maxPoolSize: 3` will throttle high concurrency at 25 warehouses. |
| **Image Storage** | Cloudflare R2 accessed via `@aws-sdk/client-s3` (`lib/utils/r2Upload.js`). Images >1.5 MB converted to WebP via `sharp` (`lib/server/imageOptimizer.js`). Served publicly via `R2_PUBLIC_URL` (`Cache-Control: immutable`). | **Zero backup/replication of R2 bucket `[MISSING]`**; SVG upload bypass `[VULNERABILITY]`; `products.heroImage` deletion leaves orphaned R2 blobs. |
| **DNS & SSL** | `www.regalhoreca.com` routed to Vercel `[MANUAL VERIFY]`; Vercel auto-provisions Let's Encrypt TLS certificates. | Registrar, DNS provider, CAA records, SPF/DKIM/DMARC, DNSSEC, and domain auto-renewal status are **`[MANUAL VERIFY]`**. |
| **CDN & Caching** | Vercel Edge CDN caches `/_next/static/*`, ISR home (`300s`), catalog (`60s`), `/api/products` (`s-maxage=300`), `/api/categories` (`3600s`). `unstable_cache` used for facets & categories. Process-local memory caches exist in 3 modules (stale across serverless instances!). | Authenticated endpoints & exports miss `Cache-Control: private, no-store` `[VULNERABILITY]`. |
| **Environments** | Only **Development** (local Windows PC inside OneDrive!) and **Production** (Vercel + Atlas `test` DB) are evidenced. **No dedicated Staging environment or Staging DB exists `[MISSING]`**. | Running production on a database literally named `test` creates severe accidental-drop risk! |
| **Scheduled Jobs** | 1) Vercel Cron: `/api/admin/inventory/jobs/dead-stock-automation` daily `10:00 UTC` (`vercel.json`).<br>2) GitHub Actions: `.github/workflows/mongo-backup.yml` daily `20:30 UTC` (local only — not yet pushed/live). | Dead-stock cron has no failure alerting (no Sentry/Slack/email hook). |

### 3.4 Single Points of Failure (SPOF) & Service Outage Impact Matrix

| Component / Service | SPOF? | What Happens Immediately If Unavailable | User / Business Impact | Automatic Failover Today? | Target Mitigation |
|---|---|---|---|---|---|
| **Vercel (Hosting / Edge)** | **YES** | Entire storefront (`regalhoreca.com`), Admin UI, all 120 APIs, and Dead-Stock Cron go **100% offline**. | Total halt to online catalogue, stock lookup, sales requests, and admin operations. | **None `[MISSING]`** | Standby Docker/Cloud Run or Railway deployment recipe (Volume 04). |
| **MongoDB Atlas Primary (`cluster0.9zt7j27`)** | **YES** | All API routes fail with HTTP 500; login fails; ISR cached storefront pages continue serving stale HTML for ~5 min, then fail on dynamic product pages (`force-dynamic`). | Total halt to inventory, sales floor, enquiries, admin login. | Atlas replica-set election handles single-node failure (verify tier ≥ M10 `[MANUAL VERIFY]`); **no region/provider failover**. | Upgrade to Atlas M10+ multi-AZ + daily cross-cluster backup (`odoonew`) + verified restore runbook. |
| **Cloudflare R2** | **YES** | Every product image, gallery, floor-plan background, company profile PDF, and sales thumbnail returns 404/5xx; uploads fail. | Storefront unusable visually; floor-plan locator degraded; **permanent loss if bucket deleted (0 backups!)**. | **None `[MISSING]`** | Daily `rclone` mirror to AWS S3 / Backblaze B2 + immutable Object Lock + custom media domain (`media.regalhoreca.com`) so DNS can switch origins. |
| **Domain Registrar / DNS** | **YES** | `www.regalhoreca.com` stops resolving globally; SSL renewal fails; email (if on domain) fails. | 100% customer-facing outage + phishing/takeover risk if hijacked. | **None `[MISSING]`** | Registrar lock, hardware MFA, secondary DNS export, Vercel fallback URL for internal staff. |
| **GitHub (`faraaz777/regal-horeca`)** | **YES** | Deployments halt; nightly MongoDB backup workflow stops running; source code inaccessible if account suspended. | No immediate storefront outage, **but backups and hotfixes stop immediately**. | **None `[MISSING]`** | Transfer to GitHub Organization (`regal-horeca`), dual owners, automated mirror to GitLab/Bitbucket/S3. |
| **Google Gemini AI API** | No | `/api/ai/generate-description` returns 500. | Minor — `data_entry` staff write descriptions manually. | Graceful degradation `[VERIFIED]` | Add retry/timeout + clear UI fallback message. |
| **Google Forms (Chef Podcast)** | No | `/api/chef-podcast` returns 500; podcast signups lost. | Minor — marketing form only; leads not saved in MongoDB! | **None** | Persist submissions in MongoDB first, forward async. |
| **Primary Developer / Personal Accounts** | **CRITICAL SPOF** | Organization cannot rotate secrets, push hotfixes, pay/recover Atlas/Vercel/Cloudflare/GitHub, or restore data. | Existential operational paralysis. | **None `[MISSING]`** | Company-owned accounts + shared break-glass vault (Volume 05, Section 16). |

---

> **Next Volume:** Proceed to **[02 — Cybersecurity Vulnerability Assessment & Attack Detection Monitoring](./02-CYBERSECURITY-AND-MONITORING.md)**.
