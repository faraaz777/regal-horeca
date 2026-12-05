# REGAL HORECA — IT Infrastructure, Cybersecurity, Data Protection & Disaster Recovery Master Plan

| Document Field | Value |
|---|---|
| **Document ID** | `RH-IT-MP-2026-01` |
| **Version** | `1.0` (Initial Enterprise Baseline) |
| **Prepared Date** | 29 November 2026 |
| **Organization** | Regal HoReCa ([https://www.regalhoreca.com/](https://www.regalhoreca.com/)) |
| **Classification** | **CONFIDENTIAL — Internal Management & Technical Operations** |
| **Scope** | Production Storefront, Admin ERP/Inventory/Sales Platform, MongoDB Atlas, Cloudflare R2, Vercel, GitHub, DNS, Data Governance, Security, Backup & DR |
| **Assessment Method** | Full read-only codebase inspection (120 API routes, 26 Mongoose models, 41 live DB collections, `npm audit`, security & architecture review) + official Indian statutory references |
| **Secrets Policy** | Zero credentials, passwords, tokens, or connection strings appear in this document set. Only environment variable names are referenced. |

---

## Status Legend Used Throughout This Master Plan

Every statement in this documentation suite is explicitly classified so management and newly onboarded engineers can distinguish verified fact from assumptions:

| Tag | Meaning |
|---|---|
| **`[VERIFIED]`** | Directly confirmed in the `regal-horeca` repository, configs, or read-only database metadata (cited with exact file path and line numbers). |
| **`[MISSING]`** | Confirmed absent from the codebase or automation configs as of 29 Nov 2026. |
| **`[VULNERABILITY]`** | Confirmed security, data-exposure, or inventory-integrity defect with supporting evidence. |
| **`[RECOMMENDED]`** | Actionable engineering or operational control to implement. |
| **`[MANUAL VERIFY]`** | Cloud console, billing tier, account ownership, or registrar setting that cannot be verified from source code alone — must be checked by Management / IT Admin. |
| **`[FUTURE]`** | Target-state capability needed as Regal HoReCa scales to ~22,000 SKUs, 25 warehouses, and multi-department ERP modules. |

---

## Master Table of Contents (Documentation Suite)

This Master Plan is structured into six linked volumes in `docs/it-master-plan/` so both executives and developers can navigate directly to operational runbooks, registers, and checklists:

| Volume | File | Sections Covered | Primary Audience |
|---|---|---|---|
| **00** | **[00-MASTER-OVERVIEW.md](./00-MASTER-OVERVIEW.md)** *(this file)* | Cover Page, Executive Summary, Section 1 (Tech Stack Verification), Document Control, Management Sign-Off | Directors, CTO/PM, Auditors |
| **01** | **[01-DATA-GOVERNANCE-AND-ARCHITECTURE.md](./01-DATA-GOVERNANCE-AND-ARCHITECTURE.md)** | Section 2 (The 6 Ws of Data Management + 22-Category Data Register), Section 3 (Complete Infrastructure Architecture, Mermaid Diagrams, Data Flows, SPOF & Outage Impact Matrix) | Architects, PM, Developers, DBA |
| **02** | **[02-CYBERSECURITY-AND-MONITORING.md](./02-CYBERSECURITY-AND-MONITORING.md)** | Section 4 (OWASP/CIS/NIST Assessment across 33 Threat Vectors, 13-Field Vulnerability Register, `npm audit` Summary, Risk Register), Section 5 (Daily Attack Detection & Security Monitoring Matrix) | Security Lead, DevSecOps, Engineers |
| **03** | **[03-BACKUP-DR-AND-CONTINUITY.md](./03-BACKUP-DR-AND-CONTINUITY.md)** | Section 6 (3-2-1-1-0 Backup Strategy for Atlas, R2, GitHub, Vercel, DNS, Secrets), Section 7 (Backup Frequency & Retention Policy), Section 8 (All 22 Disaster Recovery Runbooks), Section 9 (RTO & RPO Targets vs Verified Capability), Section 10 (Business Continuity & Offline Reconciliation) | SRE, DBA, Warehouse Ops, Management |
| **04** | **[04-MIGRATION-SDLC-AND-DATA-INTEGRITY.md](./04-MIGRATION-SDLC-AND-DATA-INTEGRITY.md)** | Section 11 (Cloud Migration Playbooks & Vendor Lock-In Matrix), Section 12 (Dev/Staging/Prod SDLC & Release Governance), Section 13 (Database & Inventory Transaction Integrity Deep Dive) | Senior Engineers, DBA, DevOps |
| **05** | **[05-OPERATIONS-ACCESS-COMPLIANCE-ROADMAP.md](./05-OPERATIONS-ACCESS-COMPLIANCE-ROADMAP.md)** | Section 14 (Daily IT Health Checklist), Section 15 (Weekly/Monthly/Quarterly/Annual Maintenance), Section 16 (Access Control & Ownership Register), Section 17 (P0–P3 Incident Response Matrix & Templates), Section 18 (IT Control Dashboard Design), Section 19 (Cost & Scalability to 22k SKUs / 25 Warehouses), Section 20 (India DPDP Act/Rules 2025 & CERT-In Compliance), Section 21 (P0–P4 Implementation Roadmap) | Management, IT Ops, Compliance, Engineers |

---

## Executive Summary

### Platform Health at a Glance (Baseline: 29 November 2026)

```mermaid
flowchart LR
  subgraph LIVE["Live Platform Footprint (Verified)"]
    A["120 API Routes<br/>Next.js 14.2 App Router"]
    B["26 Active Models<br/>41 DB Collections · 57,117 Docs"]
    C["85.46 MB Data<br/>60.56 MB Storage+Index"]
    D["10,763 Products<br/>14,227 Ledger Rows · 18,102 Audit Rows"]
  end
  subgraph RISK["Top Immediate Risks (P0)"]
    R1["Unauthenticated SSRF &<br/>Inline XSS Proxy"]
    R2["Public API Leaks Cost &<br/>Margin Pricing + Deleted SKUs"]
    R3["No Rate Limiting / No Sentry /<br/>No Verified Off-Site Backup Yet"]
    R4["81 npm Vulns (3 Critical)<br/>+ Inventory TOCTOU Races"]
  end
  LIVE --> RISK
```

### Key Executive Findings

1. **Strong Operational Core, But Critical Security Exposures Exist Today:**
   - The application has a well-structured Next.js 14 App Router architecture, MongoDB ledger-backed inventory projection (`StockLedger` → `Stock` inside transactions), cookie-based JWT + refresh token auth, 5-role RBAC, and an append-only `AuditLog` (18,102 records).
   - However, **8 critical/high security defects** require immediate P0/P1 remediation before scaling:
     - **Unauthenticated fail-open SSRF + same-origin inline XSS proxy** at `app/api/attachment/proxy/route.js:3-44`.
     - **Public exposure of internal `costPrice`, `marginPrice`, `maxDiscountPercent`, and soft-deleted products** via `GET /api/products/[id]` (`app/api/products/[id]/route.js:96-158`) and RSC payloads (`lib/server/getProductBySlug.js:83-130`).
     - **Unguarded `SKIP_ADMIN_AUTH === 'true'` super-admin bypass** (`lib/server/auth/requireAuth.js:19-30`) with no `NODE_ENV !== 'production'` lock.
     - **Hardcoded `REVALIDATE_SECRET` fallback** (`app/api/revalidate/route.js:20`).
     - **SSR Stored XSS** (`ProductDetailClient.jsx:1164-1318`), **SVG barcode XSS** (`code128Svg.js:65`), and **SVG upload bypass** (`app/api/upload/route.js:56-78`, `lib/utils/r2Upload.js:146`).
     - **Broken refresh-token reuse detection**, **un-escaped `$regex` ReDoS** on `/api/enquiries`, **sales IDOR** on `/api/admin/enquiries/[id]/export`, **CSV formula injection** in exports, and **81 npm advisories** (3 Critical: `next`, `mongoose`, `fast-xml-parser`).
     - **Zero rate limiting** on login, public enquiry, podcast form, AI generation, and proxy endpoints; **no Sentry / external error monitoring**.
2. **Backup & Disaster Recovery Is Newly Scaffolded — Not Yet Battle-Tested:**
   - A cross-cluster backup script (`scripts/backupToMongo.mjs`), shared engine (`lib/server/backup/backupCore.mjs`), GitHub Actions nightly cron (`.github/workflows/mongo-backup.yml`), and admin UI (`/admin/backups`) now exist `[VERIFIED]`.
   - However, **the GitHub workflow is not yet pushed/active with secrets**, the backup cluster (`odoonew.ktrxtze.mongodb.net`) currently holds only one **unfinished** 30 MB copy (`regal-backup-2026-11-29`), **Cloudflare R2 images have zero automated backups** `[MISSING]`, and **no restore drill has ever been executed** `[MISSING]`.
   - Live cluster (`cluster0.9zt7j27.mongodb.net`) reads full product documents at ~0.35 MB/s (likely shared/low Atlas tier `[MANUAL VERIFY]`), which causes local cross-cluster backups to exceed 10 minutes and will bottleneck scaling to 22,000 SKUs and 25 warehouses.
3. **Database vs. Codebase Scope Drift:**
   - Live MongoDB database `test` has **41 collections** (including `purchaseorders`, `purchaseorderlines`, `purchasedemands`, `localpurchases`, `parties`, `partyproducts`, `aimessages`, `aithreads`, `aiuploads`, `counters`), whereas the active codebase defines **26 Mongoose models**. Purchase Orders, Parties, and Financial/Invoicing modules are **`[MISSING]`** in the current branch (Vendors is a minimal 3-field stub).
   - **9 historical MongoDB backup JSON files (`scripts/_backup-*.json`) remain in Git history** (`3892cbf`, `cb92257`), and local `.env.local` contains malformed lines and plain-text credentials that must be cleaned and rotated immediately.
4. **Compliance Clock Is Ticking (India DPDP Rules 2025 & CERT-In 2022):**
   - India's **DPDP Rules, 2025 (G.S.R. 846(E), notified 14 Nov 2025)** enforce mandatory security safeguards (Rule 6), 72-hour breach reporting to the Data Protection Board + immediate user notice (Rule 7), and 1-year minimum log retention (Rule 8(3)) starting **14 May 2027**.
   - **CERT-In Directions (28 April 2022)** already require **6-hour cyber incident reporting** and **180-day rolling ICT log retention within Indian jurisdiction** — currently **`[MISSING]`** log aggregation and NTP verification.

---

## 1. Company & Technology Stack Verification

### 1.1 Business Profile & Target Scale

| Dimension | Current Verified Baseline (Nov 2026) | Target Expansion Baseline | Growth Multiplier |
|---|---|---|---|
| **Company / Site** | Regal HoReCa — [https://www.regalhoreca.com/](https://www.regalhoreca.com/) | Multi-branch B2B HoReCa ERP & Catalogue | — |
| **Products / SKUs** | **10,763** documents in `products` (`20 MB` storage, `44` indexes) `[VERIFIED]` | **~22,000 SKUs** | ~2.0× |
| **Warehouses / Locations** | **1,894** location nodes (`branch` → `floor` → `rack`), `13` floor layouts `[VERIFIED]` | **25 warehouses** (~8,000–15,000 rack nodes) | ~5×–8× |
| **Active Staff Users** | **38** users across 5 RBAC roles (`users` collection) `[VERIFIED]` | Multi-department (100–250+ concurrent staff) | ~3×–6× |
| **Stock & Ledger Volume** | **4,920** `stocks`, **14,227** `stockledgers`, **18,102** `auditlogs` `[VERIFIED]` | 250k–1M+ ledger & audit rows/year | ~20×–50× |
| **Database Footprint** | **85.46 MB** logical data; **25.38 MB** compressed storage; **35.18 MB** indexes (`60.56 MB` total) `[VERIFIED]` | 1–5 GB operational data + multi-GB indexes | ~20×–80× |

### 1.2 Technology Stack Verification Matrix

| Claimed / Expected Component | Verification Status | Actual Verified Implementation & Evidence | Notes / Gaps |
|---|---|---|---|
| **Next.js** | `[VERIFIED]` | `next@^14.2.0` (installed `14.2.35`), App Router (`app/`), 120 route handlers (`package.json:69`) | **Critical CVEs** in `next <= 16.3.0-preview.10` (`npm audit`). Upgrade path needed. |
| **React** | `[VERIFIED]` | `react@^18.3.0`, `react-dom@^18.3.0`, SWR `^2.3.6`, Tailwind CSS `^3.4.4` (`package.json:71-80`) | Client state uses SWR + React hooks. |
| **Node.js & Express** | **PARTIAL — Express `[MISSING]`** | Node.js runtime (`@types/node@^20.14.0`). **Express is NOT used** (`package.json` has zero `express` dependency). All backend APIs are Next.js App Router Route Handlers. | Remove Express assumptions from onboarding/runbooks; serverless cold starts and function timeouts apply instead. |
| **MongoDB Atlas** | `[VERIFIED]` | `mongoose@^8.3.0` (installed `8.20.0`), `mongodb@^6.20.0` (`package.json:67-68`). Live DB `test` on `cluster0.9zt7j27.mongodb.net` (MongoDB `8.0.39`). Backup target `odoonew.ktrxtze.mongodb.net`. | Atlas cluster tier (M0/M2/M10?), region (ap-south-1?), and Atlas native snapshot settings require `[MANUAL VERIFY]`. `mongoose` has Critical CVEs (`<=8.24.6`). |
| **Vercel** | `[VERIFIED]` | `vercel.json` (1 cron), `@vercel/analytics@^1.6.1`, `@vercel/speed-insights@^2.0.0` (`package.json:54-55`) | Hosting plan (Hobby vs Pro), log drain, and custom domain TLS require `[MANUAL VERIFY]`. |
| **Cloudflare R2** | `[VERIFIED]` | `@aws-sdk/client-s3@^3.540.0` in `lib/utils/r2Upload.js`; public URLs configured in `next.config.js:15-40` | Public bucket, zero automated R2 backup `[MISSING]`, zero versioning/WORM lock verified `[MANUAL VERIFY]`. |
| **GitHub Repository** | `[VERIFIED]` | Origin remote `github.com/faraaz777/regal-horeca.git` (`.git/config:9`). GitHub Actions workflow `.github/workflows/mongo-backup.yml` created locally. | Personal owner namespace (`faraaz777` — bus-factor risk!). Visibility (public/private), branch protection, and pushed workflow status require `[MANUAL VERIFY]`. |
| **Sentry** | **`[MISSING]`** | **Not installed or configured** (`package.json`, `next.config.js`). Mentioned only as a future suggestion in `DEPLOYMENT.md:184`. | Zero automated production error tracking or crash alerting today. |
| **JWT Authentication** | `[VERIFIED]` | `jose@^6.2.3` (`HS256`, 8h access TTL) + SHA-256 hashed 30-day `RefreshToken` cookies (`lib/server/auth/jwt.js`, `refreshToken.js`) | Unused `jsonwebtoken@^9.0.2` left in `package.json`. Reuse detection is broken `[VULNERABILITY]`. |
| **RBAC** | `[VERIFIED]` | 5 canonical roles (`super_admin`, `data_entry`, `sales`, `inventory_manager`, `viewer`) in `lib/shared/roles.js` & `lib/shared/permissions.js` | Several routes use weak `assertAdmin` (any logged-in role) `[VULNERABILITY]`. |
| **API Integrations** | `[VERIFIED]` | Google Gemini (`@google/generative-ai@^0.24.1`), Google Forms proxy (`app/api/chef-podcast/route.js`), GitHub Actions REST API (`backupService.js`), client-side WhatsApp `wa.me` links (`lib/utils/whatsapp.js`). **No Email/SMTP/Payment/Accounting APIs.** | Email/WhatsApp Cloud API notifications are `[MISSING]`. |
| **SSR & Caching** | `[VERIFIED]` | ISR (`revalidate = 300` home, `60` catalog), `unstable_cache` (facets, categories), HTTP `s-maxage`, process-local caches (`categoryCache.js`, `brandReportService.js`, `stockFilterService.js`) | Several authenticated APIs & exports lack `Cache-Control: private, no-store` `[VULNERABILITY]`. |
| **Inventory & Ledgers** | `[VERIFIED]` | `StockLedger` + transactional `recomputeStockProjection` → `Stock` (`lib/server/inventory/stockLedgerService.js`), `InventoryRequest` reservation/fulfilment workflow, `Location` + `FloorLayout` | Pre-transaction TOCTOU stock races, non-atomic request transitions, 1 in-place ledger update, no idempotency keys `[VULNERABILITY]`. |
| **Purchasing / Parties / Billing** | **`[MISSING]`** | Only minimal `Vendor` stub (`lib/models/Vendor.js`) and barcode charge slip (`app/admin/sales/requests/[id]/slip/page.js`). Collections `purchaseorders`, `localpurchases`, `parties` exist in DB from another branch/work, not active codebase. | Must be formally designed with ACID ledgers before ERP rollout `[FUTURE]`. |

---

## Document Version History

| Version | Date | Author / Role | Summary of Changes |
|---|---|---|---|
| **1.0** | 29 Nov 2026 | Cloud Architecture, Cybersecurity, DBA & SRE Assessment | Initial comprehensive evidence-based master documentation suite covering all 22 required sections, live DB telemetry, 120-route API audit, 26-model review, `npm audit`, 22 DR runbooks, migration playbooks, and India DPDP/CERT-In legal baseline. |

---

## Management Approval & Sign-Off

This Master Plan becomes active policy upon review and sign-off. All P0 remediation items (Volume 05, Section 21) require immediate authorization.

| Role | Name | Responsibility | Approval Status | Signature / Date |
|---|---|---|---|---|
| **Managing Director / Owner** | _[Assign]_ | Budget, vendor account ownership transfer, legal compliance | Pending | `__________________` |
| **Product / Operations Lead** | Ahmed | Business continuity, warehouse SOPs, roadmap prioritization | Pending | `__________________` |
| **Lead Software Engineer / DevSecOps** | _[Assign]_ | P0–P4 security fixes, CI/CD, database & backup automation | Pending | `__________________` |
| **Secondary IT Administrator** | _[Assign]_ | Dual-control access, MFA recovery custodian, monthly restore drills | Pending | `__________________` |
| **Finance / Compliance Officer** | _[Assign]_ | GST/Income Tax retention, DPDP/CERT-In legal review | Pending | `__________________` |

---

> **Next Volume:** Proceed to **[01 — Data Governance (6 Ws), Data Register & Infrastructure Architecture](./01-DATA-GOVERNANCE-AND-ARCHITECTURE.md)**.
