# Volume 05 — Daily/Periodic Operations, Access Control, Incident Response, Dashboard, Scaling, Legal Compliance & Implementation Roadmap

> **Covers:** Master Plan **Sections 14–21** (Daily Checklist, Periodic Maintenance, Access Control Register, P0–P3 Incident Matrix & Templates, IT Control Dashboard, Cost & Scaling to 22k SKUs / 25 Warehouses, India Legal & DPDP/CERT-In Compliance, and P0–P4 Implementation Roadmap).  
> **Parent Index:** [00-MASTER-OVERVIEW.md](./00-MASTER-OVERVIEW.md)

---

## 14. Daily IT Health Monitoring Checklist (10–15 Min Every Morning at 09:30 IST)

| # | Checkpoint | Normal Condition | Warning Condition | Critical Condition | Corrective Action |
|---|---|---|---|---|---|
| 1 | **Website Availability** | `regalhoreca.com` HTTP 200, TTFB < 800ms | TTFB 800ms–2s or intermittent 5xx | HTTP 5xx / Timeout > 2 min | Execute DR-01 / DR-02; check Vercel & DNS. |
| 2 | **API Availability** | `/api/categories`, `/api/auth/me`, `/api/admin/inventory` 200, p95 < 600ms | p95 600ms–1.5s | Error rate > 1% or 5xx spike | Check Sentry + Vercel Runtime Logs + Atlas status. |
| 3 | **Database Connectivity** | Atlas primary healthy, ping < 50ms (`23ms` baseline) | Ping 50–150ms or brief reconnects | Connection failures / election loop | Check Atlas Console, IP list, `connect.js` pool. |
| 4 | **Database Performance** | Full product query < 500ms; 0 queued ops | Queries 500ms–2s (currently slow at 3.9s/100 docs!) | Queries > 2s or timeouts | Upgrade Atlas tier (M10+); review Performance Advisor & 44 product indexes. |
| 5 | **CPU & Memory Usage** | Atlas CPU < 60%, RAM cache hit > 95% | CPU 60–80% | CPU > 80% sustained > 10m | Identify slow `$regex`/COLLSCAN; kill runaway op; scale tier. |
| 6 | **Storage Consumption** | Atlas < 60% disk limit (`60.56 MB` now); R2 normal growth | Atlas 60–75% or R2 +15% WoW | Atlas > 80% disk | Prune old `refreshtokens`/archives; upgrade storage. |
| 7 | **Database Connections** | < 50% of Atlas max connections | 50–75% max connections | > 80% max connections | Audit serverless cold-start fan-out; tune `maxPoolSize`. |
| 8 | **Slow Database Queries** | 0 queries > 1,000ms | 1–10 queries > 1,000ms/day | > 10/hr or `COLLSCAN` on `products`/`stockledgers` | Add compound index; cap search tokens/regex. |
| 9 | **Backup Completion** | `/admin/backups` shows **Healthy** (last run < 24h, `02:00 IST`) | Last backup 24–30h old | Last backup > 30h or **Last run failed** | Inspect GitHub Actions run log; trigger manual backup. |
| 10 | **Backup Integrity** | `_backup_meta.complete: true`; weekly Verify passes 100% | Unfinished DB present | Integrity mismatch on Verify | Delete unfinished copy; run fresh backup & re-verify. |
| 11 | **Scheduled Job Execution** | Dead-stock Vercel Cron (`15:30 IST`) + Backup Cron (`02:00 IST`) green | Delayed > 30 min | Failed or missed run | Check Vercel Cron logs & GitHub Actions tab; re-run manually. |
| 12 | **Failed Background Tasks** | 0 failed jobs/imports/webhooks | 1 transient retry | Repeated failures | Inspect stack trace in Sentry / GitHub logs; fix & retry. |
| 13 | **Application Error Logs** | 0 new unresolved P1/P2 Sentry issues | < 5 non-blocking errors/day | > 20 errors/5m or auth/inventory error | Triage in Sentry; rollback if post-deploy (DR-13). |
| 14 | **Security Alerts** | 0 critical/high alerts in `#sec-alerts` | 1–3 failed-login blocks | Any `super_admin` creation, role change, or off-hours export | Execute Section 5 response / DR-10 immediately. |
| 15 | **Traffic Patterns** | Normal daily B2B traffic curve | > 2× baseline RPM | > 5× spike or bot flood on `/api/enquiries` / `/api/products` | Enable Cloudflare WAF rate limit / Challenge. |
| 16 | **Failed Authentication** | < 5 failed logins/day across 38 staff | 5–15 failures/day | > 15/hr or credential-stuffing pattern | Block source IP in Cloudflare; contact targeted staff. |
| 17 | **Image Availability** | Sample storefront & floor-plan images HTTP 200 | Slow CDN (> 1.5s) | 404/5xx from R2 | Check Cloudflare R2 status & custom domain (DR-07/08). |
| 18 | **SSL Status** | Valid TLS cert, > 30 days to expiry | 15–30 days to expiry | < 14 days or invalid cert | Check Vercel / Cloudflare auto-renewal & CAA DNS records. |
| 19 | **Domain Validity** | Auto-renew ON, > 90 days to expiry, Registrar Lock ON | 30–90 days to expiry | < 30 days or Lock OFF | Renew immediately for 5 years; verify lock. |
| 20 | **Deployment Status** | Production matches latest approved `main` commit | Pending PR > 5 days | Unauthorized or failed deploy | Rollback in Vercel (DR-13); audit GitHub log. |
| 21 | **Inventory Discrepancies** | 0 negative ledger sums; `sum(StockLedger) == sum(Stock)` | 1–2 minor rounding/unassigned rack notices | Any ledger-vs-stock mismatch or bulk unapproved adjustment | Run reconciliation script & contact Inventory Head (DR-06). |
| 22 | **Cloud Expenditure** | Within pro-rated monthly budget (< 70%) | 70–90% of budget | > 90% or sudden Gemini/Vercel spike | Check usage dashboard; enforce spend caps; investigate abuse. |

---

## 15. Weekly, Monthly, Quarterly & Annual Maintenance Schedules

| Frequency | Mandatory Maintenance Tasks | Owner | Verification Evidence |
|---|---|---|---|
| **WEEKLY** *(Every Monday)* | • Review GitHub Dependabot PRs & `npm audit` alerts; patch High/Critical CVEs<br>• Click **Verify** on newest backup in `/admin/backups` (confirm 100% intact)<br>• Review `/admin/audit` for all `user.*`, `product.hard_deleted`, `inventory.price_updated`, and large `inventory.adjust` events<br>• Verify weekly immutable S3 Object Lock archive succeeded<br>• Verify offline branch catalogue price/stock PDFs refreshed | `ENG` / `SEC` / `OPS` | Signed weekly log entry in Ops Tracker |
| **MONTHLY** *(1st Week of Month)* | • **Isolated Backup Restore Drill:** Restore latest S3/Atlas backup to `regal_staging`, verify counts, indexes & app login<br>• **R2 Mirror Integrity Check:** Run `rclone check` + broken-image & orphan-blob report<br>• **User & Inactive Account Audit:** Disable any staff inactive > 45 days or offboarded; verify `super_admin` list<br>• **Database Index & Performance Review:** Inspect Atlas `$indexStats`, slow queries, `auditlogs`/`stockledgers` growth<br>• **Cloud Cost & Billing Review:** Compare actuals vs budget across Atlas, Vercel, Cloudflare, AWS S3, Gemini, Sentry<br>• **Offline Safe Backup Update:** Refresh encrypted offline SSD in MD's physical safe | `DBA` / `OPS` / `ENG` | Monthly Restore Drill Report + Audit Sign-Off |
| **QUARTERLY** *(Jan / Apr / Jul / Oct)* | • **Risk-Based Key Rotation:** Rotate `R2_*`, Atlas backup/app DB credentials, `AI_API_KEY`, `BACKUP_GITHUB_TOKEN`<br>• **DR Tabletop / Failover Exercise:** Simulate 1–2 scenarios from Section 8 (e.g., Vercel outage, compromised admin, accidental DB delete) & measure real RTO/RPO<br>• **External Export Archival:** Export DNS BIND zone file, Atlas user/IP config, Vercel env manifest to Vault/S3<br>• **Security Vulnerability Re-Assessment:** Re-run full OWASP checklist, CSP/header scan, IDOR tests<br>• **Capacity Planning:** Project SKU count, rack count, storage & DB tier needs for next 2 quarters<br>• **Documentation Review:** Update `docs/it-master-plan/` for any new modules (e.g., PO/Parties/Invoicing) | `SEC` / `DBA` / `ENG` / MD | Quarterly DR Drill Report + Updated Master Plan version |
| **ANNUAL** *(April — Indian FY Close)* | • **Annual Statutory Archive:** Lock FY financial/inventory/sales/purchase/audit archive in AWS S3 Glacier Deep Archive (8-year retention)<br>• **Full "Primary Developer Unavailable" Drill (DR-19):** Secondary Admin performs cold staging deploy + backup restore unaided<br>• **Comprehensive Business Continuity Exercise:** Simulate 2-hour branch offline billing + reconciliation drill<br>• **External Penetration Test (VAPT):** Engage CERT-In empanelled auditor for web + API VAPT<br>• **Vendor Subscription, SLA & Legal Compliance Review:** Review Atlas/Vercel/Cloudflare contracts, DPDP Rules compliance & CERT-In PoC filing | MD + `SEC` + External Auditor | Annual VAPT Certificate + FY Archive SHA-256 Receipt + Board Sign-Off |

---

## 16. Access Control & Ownership Register

> **Non-Negotiable Governance Rule:** **ZERO** critical infrastructure accounts may depend exclusively on a single employee's personal email or phone number. Every vendor below must be owned by a company email (`it-admin@regalhoreca.com` / `accounts@regalhoreca.com`) with **Dual Super-Administrators** (Primary + Secondary) and **Mandatory MFA** (Hardware Security Key / Authenticator TOTP — never SMS-only!).

| # | Platform / System | Current Ownership `[VERIFIED]` / `[MANUAL VERIFY]` | Target Company Ownership | Primary Admin | Secondary Admin | Developer Access | Read-Only / Ops | MFA Required | Emergency Break-Glass |
|---|---|---|---|---|---|---|---|---|---|
| 1 | **MongoDB Atlas (Primary + Backup)** | `[MANUAL VERIFY]` (Personal DB user `ahmedfast611_db_user` observed) | Regal HoReCa Atlas Org (`it-admin@regalhoreca.com`) | Lead Dev / `DBA` | Managing Director / Ops | Staging Cluster Admin; Prod **No direct write** | Atlas Read-Only (Monitoring) | **Mandatory (TOTP/WebAuthn)** | Sealed MFA recovery codes in MD Safe |
| 2 | **Cloudflare (DNS + R2)** | `[MANUAL VERIFY]` | Regal HoReCa Enterprise/Team Account | `OPS` / `SEC` | Managing Director | R2 Staging Bucket only | Analytics Read-Only | **Mandatory (WebAuthn/TOTP)** | Super-Admin backup codes in MD Safe |
| 3 | **Vercel** | `[MANUAL VERIFY]` | Regal HoReCa Vercel Team | Lead Dev (`ENG`) | `OPS` / MD | Preview Deploys; Prod via PR only | Viewer | **Mandatory (SSO/TOTP)** | Team Owner #2 + Vault |
| 4 | **GitHub** | `[VERIFIED]` **Personal account `faraaz777`** *(RISK!)* | **GitHub Org `github.com/regal-horeca`** | Lead Dev (`ENG`) | Managing Director / `OPS` | Write to feature branches (no direct `main` push) | Triage/Read | **Mandatory Org-wide 2FA** | 2 Org Owners + Recovery codes |
| 5 | **Domain Registrar (`regalhoreca.com`)** | `[MANUAL VERIFY]` | Company Registrant + Corporate Billing | Managing Director | `OPS` | **NONE** | **NONE** | **Mandatory + Registrar Lock** | Physical Safe notarized ownership kit |
| 6 | **Sentry** *(To Deploy)* | `[MISSING]` | Regal HoReCa Sentry Org | Lead Dev (`ENG`) | `SEC` / `OPS` | Member (triage/resolve) | Read-Only | **Mandatory** | Org Owner #2 |
| 7 | **Email & Domain Workspace** | `[MANUAL VERIFY]` | Company Google Workspace / M365 | Managing Director | `OPS` | Individual employee mailbox only | — | **Mandatory** | Break-glass global admin in Safe |
| 8 | **API Providers (Google Gemini, AWS S3 Backup, Upstash)** | `[MANUAL VERIFY]` | Separate Company Cloud Accounts (**S3 Backup in isolated AWS account!**) | `SEC` / `OPS` | Managing Director | Scoped dev keys only | Billing Reader | **Mandatory (Root locked w/ Hardware Key)** | Isolated Root Recovery in Safe |
| 9 | **Internal App (`/admin`)** | `[VERIFIED]` 38 users, 5 RBAC roles (`super_admin`, `inventory_manager`, `data_entry`, `sales`, `viewer`) | Company-managed via `/admin/users` | Managing Director (`super_admin`) | Ops Lead (`super_admin`) | Separate dev/staging test account | `viewer` | **Add TOTP MFA for `super_admin` & `inventory_manager` `[RECOMMENDED]`** | `seed-super-admin.mjs` + Vault |

### Onboarding, Approval & Offboarding Procedures
- **Access Approval:** Written ticket/email approved by Department Head + Managing Director (for `super_admin` or cloud production access). Least-privilege role assigned; no shared personal logins.
- **Onboarding (Day 1):** Create individual company account → enable MFA → assign minimum required role → log in Access Register → issue staging-only credentials for developers.
- **Offboarding (MANDATORY WITHIN 2 HOURS OF DEPARTURE — 15 MIN IF INVOLUNTARY):**
  1. Deactivate `/admin/users` account (`isActive: false`, bumps `tokenVersion`, revokes `RefreshToken`s; transfer live enquiries/requests).
  2. Revoke GitHub Org membership, Vercel Team seat, Atlas user, Cloudflare seat, Sentry seat, Password Vault access, and company email.
  3. **Rotate every shared secret** the employee had access to (DB URIs, R2 keys, `JWT_ACCESS_SECRET`, `AI_API_KEY`).
  4. Collect company laptop / wipe corporate profiles; sign Offboarding Revocation Checklist.

---

## 17. Incident Response & Escalation Matrix

| Severity | Definition & Examples | Initial Response | Escalation Time | Responsible Lead | Communication & Management Notice | Recovery Priority | Closure Requirements |
|---|---|---|---|---|---|---|---|
| **P0 — Critical** | Total site/DB outage, active compromise, ransomware, credential leak exploited, unauthorized `super_admin`, domain hijack, mass data loss | **≤ 15 min** | Immediate to MD & `SEC` (0–15 min) | `SEC` / `ENG` Lead (Incident Commander) | Every 30 min to MD & Ops; customer notice if > 30m; **CERT-In within 6 hours**; **DPDP Board initial notice without delay + 72h detail** if PII breached | **#1 — Drop all other work** | Service verified + Forensic evidence archived + All secrets rotated + Written RCA within 48h + MD sign-off |
| **P1 — High** | Major operational impact: inventory write broken, sales approval failing, R2 outage > 2h, failed backup > 48h, high-severity CVE exploited | **≤ 30 min** | 1 hour to MD if unresolved | `ENG` / `DBA` | Every 1 hour to Ops & Dept Heads; MD briefed within 1 hour | **#2 — Same-day resolution** | Root cause fixed + Data reconciled + Regression test added + RCA within 5 business days |
| **P2 — Medium** | Partial degradation: slow search, single report export failing, Gemini AI down, single backup run failure (prior copies intact), R2 blip < 1h | **≤ 4 hours** | 24 hours to Ops Lead | `ENG` / `OPS` | Daily Ops channel summary | **#3 — Next business day** | Fix deployed + Monitoring alert cleared + Ticket closed |
| **P3 — Low** | Minor UI bug, non-critical cosmetic/typo issue, third-party deprecation notice, single non-blocking Sentry warning | **≤ 2 business days** | Weekly sprint review | Assigned Developer | Weekly engineering status | **#4 — Normal sprint backlog** | PR merged + verified in Staging & Production |

### Standard Incident Report & Root Cause Analysis (RCA) Template

```markdown
# INCIDENT REPORT & RCA — INC-YYYY-NNN
- **Severity:** [P0 / P1 / P2 / P3] | **Status:** [Investigating / Contained / Resolved / Closed]
- **Detected At (IST):** YYYY-MM-DD HH:MM | **Resolved At (IST):** YYYY-MM-DD HH:MM | **Total Duration:** Xh Ym
- **Incident Commander:** [Name] | **Affected Systems:** [Storefront / Inventory / Atlas / R2 / Auth]
- **Regulatory Clock:** CERT-In 6h Required? [Yes/No — Filed At] | DPDP Rule 7 Breach? [Yes/No — Notified At]

## 1. Executive Summary (2–3 sentences, plain language)
## 2. Customer & Business Impact (Downtime, orders/SKUs affected, data loss RPO achieved)
## 3. Chronological Timeline (Detection → Containment → Evidence Preserved → Recovery → Verification)
## 4. Root Cause (5 Whys — technical & process cause)
## 5. Data Reconciliation & Integrity Verification Proof
## 6. Corrective & Preventive Action Items (Owner, Due Date, Ticket ID — tracked to completion)
## 7. Sign-Off (Incident Commander + Managing Director)
```

---

## 18. Internal IT Control Dashboard Specification

Extend the newly built `/admin/backups` foundation into a unified **`/admin/it-control`** (`super_admin`-only) cockpit aggregating all 17 management metrics:

```mermaid
flowchart TB
  subgraph SOURCES["Telemetry Data Sources"]
    S1["Better Stack / UptimeRobot API<br/>(Website & API Uptime + SSL + Domain)"]
    S2["MongoDB Atlas Admin API<br/>(Cluster CPU/Disk/Conns + Slow Queries)"]
    S3["/api/admin/backups + GitHub API<br/>(Backup Status, Verify, Restore Drills)"]
    S4["Sentry REST API<br/>(Open Errors, 5xx Rate, Releases)"]
    S5["Vercel REST API + AuditLog<br/>(Deploys, Cron Runs, Security Alerts)"]
    S6["Cloudflare R2 + Billing APIs<br/>(Storage GB, Monthly Spend)"]
  end

  subgraph DASH["/admin/it-control — Unified Super-Admin Dashboard"]
    TOP["Overall Health Traffic Light (Green / Amber / Red) · RTO & RPO Compliance %"]
    ROW1["Uptime (30d %) | API p95 Latency | Atlas Health | Last Backup & Last Restore Test"]
    ROW2["Security Incidents & Failed Logins | Open npm/Code Vulns | Failed Crons"]
    ROW3["Storage (Atlas MB + R2 GB) | Monthly Cloud Spend vs Budget | Domain/SSL Expiry"]
    ROW4["Recent Deploys | Pending Daily/Weekly/Monthly Maintenance Tasks"]
  end

  SOURCES --> DASH
```

| Dashboard Widget | Data Source | Warning Threshold | Critical Threshold | Alerting Mechanism |
|---|---|---|---|---|
| **Overall System Health** | Composite of all critical widgets | Any 1 Amber widget | Any 1 Red widget | Header badge + Slack `#ops-alerts` |
| **Website & API Uptime** | Better Stack / UptimeRobot API | < 99.9% (30d) | Currently DOWN (> 1 min) | Instant SMS/Phone + Slack (P0) |
| **Database Health & Consumption** | MongoDB Atlas Admin API | CPU > 65% or Disk > 65% or Conns > 60% | CPU > 80% or Disk > 80% or Unreachable | Atlas Webhook → Slack + Email |
| **Backup Status & Last Success** | `/api/admin/backups` `[VERIFIED]` | Age > 24h | Age > 30h or Last Run Failed | GitHub Actions failure → Slack + Email |
| **Last Successful Restore Test** | New `MaintenanceLog` collection | > 30 days ago | > 45 days ago (or never!) | Monthly reminder Email to `DBA` & MD |
| **Failed Scheduled Jobs** | Vercel Cron logs + GitHub Actions | 1 skipped/delayed run | Any failed run | Instant Slack `#eng-alerts` |
| **Security Incidents & Open Vulns** | `AuditLog` alerts + GitHub Dependabot API | Any High CVE > 7d old | Any Critical CVE or active P0/P1 alert | Slack `#sec-alerts` + Email to MD |
| **Deployment History** | Vercel API | Failed preview/prod build | Prod deploy failed or rolled back | Slack `#deployments` |
| **R2 Storage Consumption** | Cloudflare API | > +20% MoM growth | > 80% budget cap | Email + Slack |
| **Monthly Cloud Expenditure** | Billing APIs / Manual monthly entry | > 70% monthly budget | > 90% monthly budget | Email to Finance & MD |
| **Domain & Subscription Expiry** | WHOIS/SSL check + `Subscriptions` registry | < 60 days | < 30 days | Escalating weekly Email to MD |
| **Pending IT Maintenance Tasks** | `MaintenanceLog` checklist tracker | 1 overdue weekly task | Any overdue monthly restore/audit | Weekly Monday digest to MD |
| **RTO / RPO Compliance** | Computed from latest drill + live RPO age | RPO > business target | RTO/RPO unverified > 90 days | Quarterly Management scorecard |

---

## 19. Cost Management & Future Scalability (22,000 SKUs · 25 Warehouses)

### 19.1 Capacity Projections (Verified Baseline → Target Expansion)

| Metric | Verified Today (Nov 2026) | Projected Target (22k SKUs · 25 Warehouses) | Scaling Bottleneck & Engineering Action |
|---|---|---|---|
| **Products (`products`)** | 10,763 docs (`20 MB` storage, `44` indexes) | ~22,000 docs (~45–60 MB storage) | **Prune 44 indexes → ~12–15**; enforce pagination & projection on every query. |
| **Locations (`locations`)** | 1,894 nodes (13 floor plans) | ~12,000–15,000 nodes (~50–75 floor plans) | Keep cascade tree queries indexed by `{ parentLocationId, level }` + lazy-load racks per floor. |
| **Stock & Ledgers (`stocks`, `stockledgers`)** | 4,920 stocks · 14,227 ledgers | ~80,000 stocks · 500,000–1.5M ledgers/yr | **CRITICAL:** `recomputeStockProjection` currently replays *all historical ledger rows* for a product (`stockLedgerService.js:24`). At 50k movements/product, add **incremental atomic updates** or periodic ledger checkpointing! |
| **Audit Logs (`auditlogs`)** | 18,102 docs | ~300,000–1M docs/yr | Archive logs > 180–365 days to AWS S3 Parquet/JSON (keep hot DB lean while satisfying CERT-In/DPDP). |
| **Image Storage (Cloudflare R2)** | ~5–15 GB est. `[MANUAL VERIFY]` | ~30–80 GB (WebP optimized) | Enforce WebP conversion for ALL uploads > 150 KB (not just > 1.5 MB!) + serve via custom cached CDN domain. |
| **Concurrent Staff & API Load** | 38 staff (~5–15 concurrent) | 150–250 staff across 25 warehouses (~40–80 concurrent) | `lib/db/connect.js` `maxPoolSize: 3` **will fail** under 50 concurrent warehouse scanners — upgrade Atlas to M10+ (500–1,500 connections) and tune pool/read-preference + Redis cache. |

### 19.2 Three-Tier Monthly Infrastructure Cost Comparison (USD / Est. INR @ ₹85/$)

> **Assumptions:** 22,000 SKUs, 25 warehouses, ~50 GB product media, ~500 GB/mo CDN egress, ~1–3M API requests/mo, India (`ap-south-1` Mumbai) hosting where selectable. Actual pricing requires vendor console verification `[MANUAL VERIFY]`.

| Service | Tier 1: Minimum-Cost (Current / Early Growth) | Tier 2: Recommended Production *(Best Value for 22k SKUs / 25 Warehouses)* | Tier 3: Enterprise-Grade (High Availability & Strict Compliance) |
|---|---|---|---|
| **App Hosting (Compute + Edge)** | Vercel Pro ($20/mo, 1 seat) | Vercel Pro (2–3 seats: $40–$60/mo) OR Cloud Run / Railway ($40–$60/mo) | Vercel Enterprise OR AWS ECS Fargate Multi-AZ (`ap-south-1`) ($250–$500/mo) |
| **Primary Database (MongoDB)** | Atlas Flex / M10 ($57/mo — **min viable for PITR & stable read throughput!**) | **Atlas M20 Dedicated `ap-south-1`** (~$150/mo) + Continuous Cloud Backup (~$30/mo) | **Atlas M30/M40 Multi-Region** + Dedicated Analytics Node + Continuous PITR ($450–$900/mo) |
| **Secondary Backup DB + WORM Archive** | Atlas Free/Flex ($0–$9/mo) + AWS S3 Object Lock (~$3/mo) | Atlas Flex ($9/mo) + **AWS S3 Object Lock + Glacier** ($10/mo) | Dedicated Standby Cluster + Cross-Region S3 Object Lock ($80–$150/mo) |
| **Media Storage + Mirror** | Cloudflare R2 ($2/mo) + Backblaze B2 mirror ($2/mo) | Cloudflare R2 ($5/mo) + **AWS S3/B2 Daily Mirror** ($5/mo) + Cloudflare Pro WAF ($20/mo) | Cloudflare R2 + Business WAF ($200/mo) + AWS S3/CloudFront Hot Standby ($30/mo) |
| **Rate Limiting & Cache (Redis)** | Upstash Redis Free/PayG ($0–$5/mo) | **Upstash Redis Pro** ($10–$20/mo) | Dedicated Managed Redis (`ap-south-1`, $60–$120/mo) |
| **Monitoring, Logs (180d India) & Error Tracking** | Sentry Dev ($0) + Better Stack Free ($0) | **Sentry Team ($26/mo)** + **Better Stack Uptime & Logs ($25–$40/mo)** | Sentry Business ($80/mo) + Datadog / AWS CloudWatch SIEM (`ap-south-1`, $200–$400/mo) |
| **Security & Secrets (Vault + GitHub)** | Bitwarden Free/Teams ($12/mo) + GitHub Free ($0) | **Bitwarden Teams ($20/mo)** + **GitHub Team ($16/mo)** | 1Password Business + GitHub Advanced Security + Annual VAPT ($150–$300/mo amortized) |
| **AI (Gemini API)** | ~$5/mo | ~$15–$30/mo | ~$50/mo |
| **ESTIMATED TOTAL / MONTH** | **~$100–$115 / mo** *(~₹8,500–₹9,800)* | **~$350–$420 / mo** *(~₹30,000–₹35,700)* | **~$1,300–$2,500 / mo** *(~₹1.1L–₹2.1L)* |

---

## 20. Indian Legal & Data Protection Compliance Assessment

> **Disclaimer:** This section provides a technical compliance gap analysis grounded in official Government of India notifications. Regal HoReCa must engage qualified Indian legal counsel / Chartered Accountant for formal legal sign-off.

### 20.1 Applicable Statutes & Verified Enforcement Timelines

| Law / Official Direction | Applicability to Regal HoReCa | Legal Obligation vs Best Practice | Current Compliance Status & Required Actions |
|---|---|---|---|
| **Digital Personal Data Protection (DPDP) Act, 2023 & DPDP Rules, 2025** *(MeitY Gazette G.S.R. 846(E) & G.S.R. 843(E), notified 14 Nov 2025; Corrigendum 16 Dec 2025)* | **APPLICABLE** — Regal HoReCa acts as a **Data Fiduciary** processing digital personal data of individuals: B2B customer contacts (`customers`, `enquiries`, `salesbuckets`, `inventoryrequests`: name, phone, email), podcast applicants (Google Forms), and employees (`users`, `auditlogs`). | **MANDATORY LEGAL OBLIGATIONS (Effective 14 May 2027 — 18 months from 14 Nov 2025):**<br>• **Rule 3 (Notice):** Clear, plain-language itemized privacy notice & consent before collecting personal data on enquiry/podcast forms.<br>• **Rule 6 (Reasonable Security Safeguards):** Encryption/masking, access controls, access visibility/logs, data backups for continued processing, and **minimum 1-year log retention**.<br>• **Rule 7 (Breach Intimation):** Notify affected Data Principals **without delay** AND notify the Data Protection Board of India **without delay** + detailed report **within 72 hours**.<br>• **Rule 8 (Retention & Erasure):** Erase personal data once specified purpose is no longer served (with 48-hour advance notice where applicable), while retaining processing/traffic logs for **minimum 1 year** (Rule 8(3)).<br>• **Penalties:** Up to **₹250 Crore** for failure to take reasonable security safeguards; up to **₹200 Crore** for failure to notify breaches.<br>• *Best Practice:* Appoint an internal Privacy/Grievance Officer and maintain Data Processing Agreements (DPAs) with MongoDB Atlas, Vercel, Cloudflare, and Google. | **`[MISSING]` Multiple Gaps — Deadline 14 May 2027 (~5.5 months away!):**<br>1. Add standalone Privacy Notice & consent checkbox on `/enquiries` & Chef Podcast forms.<br>2. Fix V-01/V-04/V-10 (PII IDOR) & implement Rule 6 backups + 1-year log retention.<br>3. Implement customer data access/correction/erasure workflow & grievance contact email (`privacy@regalhoreca.com`).<br>4. Sign vendor DPAs with Atlas, Vercel, Cloudflare, Google. |
| **CERT-In Cyber Security Directions (28 April 2022)** *(No. 20(3)/2022-CERT-In under Sec. 70B(6), IT Act 2000)* | **APPLICABLE** — Covers all **body corporates** operating ICT systems in India. | **MANDATORY LEGAL OBLIGATIONS (IN FORCE TODAY):**<br>1. **6-Hour Incident Reporting:** Report any Annexure-I cyber incident (compromise, unauthorized access, data breach, ransomware, website defacement, DDoS, cloud/API compromise) to `incident@cert-in.org.in` / `1800-11-4949` **within 6 hours** of noticing.<br>2. **180-Day Log Retention in India:** Enable logs of all ICT systems and maintain them securely on a rolling **180-day** basis **within Indian jurisdiction**.<br>3. **NTP Clock Synchronization:** Sync system clocks with NIC/NPL NTP servers (or accurate non-deviating UTC NTP).<br>4. **Point of Contact (PoC):** Designate a CERT-In PoC (Annexure II format). | **`[MISSING]` Non-Compliant Today:**<br>1. Vercel logs are ephemeral (1–72h) and not archived for 180 days in India → deploy Log Drain to **India (`ap-south-1`)** storage with 180d+ retention.<br>2. Confirm MongoDB Atlas cluster is in **`ap-south-1` (Mumbai)** `[MANUAL VERIFY]`.<br>3. Formalize CERT-In PoC & include 6-hour clock in P0 runbooks (already embedded in Volume 03!). |
| **Indian Tax & Corporate Record Retention** *(CGST Act 2017 Sec. 36; Income Tax Act Sec. 44AA / Rule 6F; Companies Act 2013 Sec. 128)* | **APPLICABLE** — Inventory ledgers, purchase/sales rates, customer/supplier records, and future POs/invoices. | **MANDATORY LEGAL OBLIGATIONS (IN FORCE TODAY):**<br>• **Companies Act Sec. 128:** Books of account & vouchers retained for **not less than 8 financial years**.<br>• **CGST Act Sec. 36:** Retain accounts & stock registers for **72 months (6 years)** from due date of annual return (longer if appeal/litigation pending).<br>• **Practical Standard:** Retain `stockledgers`, `inventoryrequests`, `products` pricing history, and future PO/invoice archives for **8 full financial years** in immutable annual archives. | **PARTIAL:** `StockLedger` & `InventoryRequest` are not deleted today `[VERIFIED]`, but lack immutable 8-year archival storage (`[MISSING]`) and `StockLedger.updateOne` compromises strict immutability (`[VULNERABILITY]`). |
| **Employee Data Privacy** *(DPDP Act Sec. 7(i) — Certain Legitimate Uses)* | **APPLICABLE** — 38 staff records (`users`, `auditlogs`). | **Legal:** Processing personal data for employment purposes is permitted under Sec. 7(i) legitimate use, **but Rule 6 security safeguards and Rule 7 breach notification still fully apply** to employee data! | Restrict `/api/users` to `super_admin` (`[VERIFIED]`), add MFA, enforce offboarding retention (retain audit attribution 1–8 yrs; purge personal contact details post-retention). |

---

## 21. Prioritized Implementation Roadmap (P0 → P4)

| Priority & Window | Task ID | Task Description | Current Status | Business Importance | Risk Level | Owner | Required Tools | Est. Effort | Est. Cost | Dependencies | Completion Criteria & Verification Evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **P0 — Immediate (24–48h)** | `RM-01` | **Rotate ALL Exposed Credentials & Clean `.env.local`:** Rotate Atlas `odoonew` & live `MONGODB_URI`, R2 keys, `JWT_ACCESS_SECRET`, `AI_API_KEY`, `CRON_SECRET`, `REVALIDATE_SECRET`; move workspace out of OneDrive (`C:\dev\regal-horeca`); delete malformed `.env.local` lines & `NEXT_PUBLIC_ADMIN_PASSWORD`. | Open | Critical | **CRITICAL** | `OPS` + `ENG` | Atlas, Cloudflare, Vercel, Bitwarden | 2–3 hrs | $0–$12/mo | Admin console access | Old credentials return Auth Error; `.env.local` outside OneDrive; secrets stored in Vault. |
| **P0 — Immediate (24–48h)** | `RM-02` | **Close Critical App Vulns (V-01, V-02, V-03, V-04):** Lock/retire `/api/attachment/proxy`; remove `SKIP_ADMIN_AUTH`; remove hardcoded `REVALIDATE_SECRET` fallback; strip `costPrice`/`marginPrice`/`vendorId` & deleted SKUs from public `/api/products/[id]` & `getFullProductBySlug.js`. | Open | Critical | **CRITICAL** | `ENG` | Next.js codebase | 4–6 hrs | $0 | None | Automated `curl` tests confirm `401/403` on proxy SSRF, `404` on deleted ID, and zero `costPrice`/`marginPrice` in public responses. |
| **P0 — Immediate (24–48h)** | `RM-03` | **Activate Nightly MongoDB Backup Cron:** Add `MONGODB_URI` & `BACKUP_MONGODB_URI` secrets in GitHub; commit & push `.github/workflows/mongo-backup.yml`, `backupCore.mjs`, `backupToMongo.mjs`, `package.json`/`package-lock.json`, `/admin/backups`; run first workflow & click **Verify**. | Ready locally | Critical | **CRITICAL** | `ENG` + `OPS` | GitHub Actions, Atlas | 1 hr | $0 | `RM-01` rotated URIs | Green GitHub Actions run + `/admin/backups` shows **Healthy** & Verify passes 100%. |
| **P1 — Within 7 Days** | `RM-04` | **Deploy Cloudflare R2 Daily Mirror + AWS S3 Object Lock (3-2-1-1-0):** Create isolated AWS account (`ap-south-1`), S3 Object Lock bucket (Compliance mode), GitHub Action running daily `rclone sync` (with `--backup-dir` 90d) + weekly encrypted `mongodump.gz`. | Missing | Critical | **CRITICAL** | `OPS` + `DBA` | AWS S3, `rclone`, `age`, GitHub Actions | 1 day | ~$5–$10/mo | Company AWS account | First mirror & encrypted archive verified via `rclone check` & test restore. |
| **P1 — Within 7 Days** | `RM-05` | **Patch High Security Vulns (V-06, V-07, V-08, V-09, V-10, V-12):** Fix SSR XSS (`isomorphic-dompurify`), SVG barcode escaping, upload magic-byte check & remove `.svg`, fix refresh-token reuse detection & DB connect order, escape enquiries `$regex`, fix enquiry export IDOR, neutralize CSV formula injection & 200-row cap, purge Git history dumps (`git filter-repo`). | Open | High | **HIGH** | `ENG` + `SEC` | Codebase, `git filter-repo`, `gitleaks` | 2–3 days | $0 | `RM-02` | Integration security test suite passes 100%; `gitleaks` reports 0 findings. |
| **P1 — Within 7 Days** | `RM-06` | **Add Rate Limiting, Sentry Error Monitoring & Uptime Alerts:** Install `@sentry/nextjs`, configure Upstash Redis / Cloudflare WAF rate limiting on login/enquiries/podcast/AI, set up Better Stack/UptimeRobot + Slack `#sec-alerts` webhook in `logAudit.js`. | Missing | High | **HIGH** | `ENG` + `SEC` | Sentry, Upstash, Better Stack, Cloudflare | 1–2 days | ~$26–$40/mo | Accounts provisioned | Trigger test error → appears in Sentry; 10 rapid login attempts → HTTP 429; test alert hits Slack. |
| **P1 — Within 7 Days** | `RM-07` | **Fix Critical npm CVEs (`V-05`) & Transfer Infrastructure Ownership (`RM-07b`):** Patch `mongoose >= 8.24.7`, `fast-xml-parser`, `@aws-sdk/client-s3`, `sharp`, `zod`, `dompurify`, `pdfjs-dist`; plan Next.js LTS upgrade; migrate `faraaz777` repo to company GitHub Org with 2 owners & MFA; verify Atlas/Vercel/Cloudflare/Registrar ownership. | Open | High | **HIGH** | `ENG` + MD | npm, GitHub Org, Cloud Portals | 2 days | ~$16–$30/mo | MD approval | `npm audit --omit=dev` shows 0 Critical (or Next.js upgrade PR open); 2 company admins confirmed on every portal. |
| **P2 — Within 30 Days** | `RM-08` | **Fix Inventory Integrity & Concurrency (Section 13):** Move stock checks inside `runInTransaction`, abort instead of clamping negative ledger sums, make `InventoryRequest` transitions & stock mutations single-TX atomic, add `Idempotency-Key` support, enforce `StockLedger` immutability hooks, enforce partial unique `sku` & `barcode` indexes, add Zod schemas on product/taxonomy/inventory writes. | Open | Critical | **HIGH** | `ENG` + `DBA` | Mongoose, MongoDB | 4–5 days | $0 | Staging DB (`RM-10`) | Concurrency stress test (20 parallel minus/approve requests) produces 0 negative stock & 0 duplicate deductions. |
| **P2 — Within 30 Days** | `RM-09` | **Upgrade Atlas to M10/M20 (`ap-south-1`) w/ Continuous PITR + Prune 44 Product Indexes:** Upgrade live cluster, verify Mumbai region, enable Continuous PITR, audit `$indexStats` to drop redundant indexes, bump `maxPoolSize: 10`, rename DB `test` → `regal_prod` during planned maintenance. | Open | High | **HIGH** | `DBA` + `ENG` | MongoDB Atlas | 1–2 days | ~$80–$180/mo | `RM-04` WORM backup | Product read speed improves from 3.9s → < 300ms/100 docs; PITR restore test passes in Staging. |
| **P2 — Within 30 Days** | `RM-10` | **Create Staging Environment, CI Pipeline & CERT-In 180-Day India Log Drain:** Provision `regal_staging` DB & R2 bucket; add `.github/workflows/ci.yml` (lint, tests, build, `npm audit`, `gitleaks`); enable `main` branch protection; deploy Vercel Log Drain to India-hosted storage (≥ 180d retention); configure custom media domain `media.regalhoreca.com` + HSTS + Origin CSRF checks + `no-store` headers. | Missing | High | **HIGH** | `ENG` + `OPS` | GitHub, Vercel, Atlas, Cloudflare, Better Stack/AWS | 3–4 days | ~$25–$40/mo | `RM-07` | PR blocked on failing test; 180d India log retention confirmed; `curl -I` shows HSTS & `no-store`. |
| **P3 — Within 90 Days** | `RM-11` | **DPDP Rules 2025 Readiness (Well Before 14 May 2027 Deadline):** Publish Privacy Notice & itemized consent on enquiry/podcast forms; implement customer data access/erasure workflow; persist Chef Podcast leads in MongoDB; sign vendor DPAs; register CERT-In PoC; add TOTP MFA for `super_admin` & `inventory_manager`. | Missing | High (Legal) | **HIGH** | `SEC` + Legal + `ENG` | Legal counsel, TOTP lib (`otplib`) | 5–7 days | Legal fee | `RM-10` | Legal sign-off checklist passed; MFA enforced on admin login. |
| **P3 — Within 90 Days** | `RM-12` | **Build `/admin/it-control` Dashboard, Nightly Stock Reconciliation & First Full DR Drill:** Aggregate Uptime, Atlas, Sentry, Backup, Spend & Maintenance metrics into `/admin/it-control`; add nightly ledger-vs-stock reconciliation & orphan report; execute first full Restore Drill + Vercel Docker standby test + offline physical safe SSD setup. | Partial (`/admin/backups` done) | Medium–High | **MEDIUM** | `ENG` + `OPS` + `DBA` | Next.js, Docker, Offline SSD | 5–6 days | ~$100 SSD | `RM-06`, `RM-10` | First documented DR drill achieves verified RTO/RPO; reconciliation reports 0 variances. |
| **P4 — Long-Term (90–180+ Days)** | `RM-13` | **22k SKUs / 25 Warehouses Scale & Full ERP Modules:** Implement incremental/checkpointed stock projections (replacing full ledger replay); build ACID-transactional Purchase Orders, GRNs, Parties, and GST Invoicing modules; archive >1yr `auditlogs` to S3; conduct annual CERT-In-empanelled external VAPT & full Secondary-Admin DR-19 drill. | Future | Strategic | **MEDIUM** | `ENG` + `DBA` + External VAPT | Atlas M20+, Redis, External Auditor | Ongoing | Tier 2 budget + VAPT | `RM-08`–`RM-12` | Load test passes 22k SKUs + 25 warehouses + 100 concurrent users (< 500ms p95); VAPT certificate issued. |

---

## Official Standards & Regulatory References

1. **OWASP Top 10 & OWASP API Security Top 10 (2023):** [https://owasp.org/API-Security/](https://owasp.org/API-Security/)
2. **CIS Critical Security Controls v8.1:** [https://www.cisecurity.org/controls/v8](https://www.cisecurity.org/controls/v8)
3. **NIST Cybersecurity Framework (CSF) 2.0:** [https://www.nist.gov/cyberframework](https://www.nist.gov/cyberframework)
4. **India Digital Personal Data Protection (DPDP) Act, 2023 & DPDP Rules, 2025 (MeitY G.S.R. 846(E) & G.S.R. 843(E), 14 Nov 2025):** [https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa)
5. **CERT-In Cyber Security Directions under Section 70B(6), IT Act 2000 (28 April 2022):** [https://www.cert-in.org.in/Directions70B.jsp](https://www.cert-in.org.in/Directions70B.jsp)
6. **MongoDB Atlas Backup & Security Documentation:** [https://www.mongodb.com/docs/atlas/backup-restore-cluster/](https://www.mongodb.com/docs/atlas/backup-restore-cluster/)
7. **Cloudflare R2 S3 API & Data Security Documentation:** [https://developers.cloudflare.com/r2/](https://developers.cloudflare.com/r2/)
8. **Next.js Production & Security Checklist:** [https://nextjs.org/docs/app/building-your-application/deploying](https://nextjs.org/docs/app/building-your-application/deploying)

---

## Summary of Unverified Assumptions Requiring Immediate Manual Verification

| # | Item Requiring Manual Verification | Where to Check | Responsible |
|---|---|---|---|
| 1 | Current MongoDB Atlas cluster tier (M0/M2/M10?), physical cloud region (`ap-south-1`?), IP Access List (`0.0.0.0/0`?), and Atlas Cloud Backup status | MongoDB Atlas Console (`cluster0.9zt7j27` & `odoonew.ktrxtze`) | `DBA` / `OPS` |
| 2 | Current Vercel plan (Hobby vs Pro), team ownership, Production env vars (confirm `SKIP_ADMIN_AUTH` is NOT set and `REVALIDATE_SECRET` IS set), and Log Drain capability | Vercel Project Dashboard | `OPS` / `ENG` |
| 3 | Cloudflare R2 total object count, bucket size (GB), public access settings, and Cloudflare DNS/WAF plan | Cloudflare Dashboard | `OPS` |
| 4 | GitHub repository `faraaz777/regal-horeca` visibility (public vs private), branch protection rules, Actions minutes remaining, and org transfer plan | GitHub Settings | `ENG` + MD |
| 5 | Domain Registrar for `regalhoreca.com`, WHOIS registrant owner, auto-renew date, Registrar Lock, DNSSEC, and email SPF/DKIM/DMARC | Domain Registrar & DNS Panel | MD + `OPS` |
| 6 | External counter billing software vendor, database location, and backup/reconciliation schedule | Finance / Counter IT | Finance + `OPS` |
| 7 | Status of the 15 unmapped DB collections in live database `test` (`purchaseorders`, `localpurchases`, `parties`, `aimessages`, etc.) — active from another deployment or legacy leftovers? | MongoDB Atlas / Dev Team | Ahmed + `ENG` |

---

> **Return to Hub:** **[00 — Master Overview, Executive Summary & Management Sign-Off](./00-MASTER-OVERVIEW.md)**
