# Volume 02 — Cybersecurity, Vulnerability Assessment & Security Monitoring

> **Covers:** Master Plan **Section 4 (Defensive OWASP / CIS / NIST Cybersecurity Assessment & Risk Register)** and **Section 5 (Daily Attack Detection & Security Monitoring Matrix)**.  
> **Parent Index:** [00-MASTER-OVERVIEW.md](./00-MASTER-OVERVIEW.md)

---

## 4. Cybersecurity & Vulnerability Assessment

> **Methodology & Ethics:** Assessment performed strictly via authorized, non-destructive static code review of all 120 API routes, 26 Mongoose models, middleware, Next.js configuration, authentication/storage libraries, git history metadata, and read-only `npm audit`. Zero intrusive attacks were sent to production. Zero secrets are disclosed.  
> **Standards Mapped:** OWASP Top 10 (2021/2025), OWASP API Security Top 10 (2023), CIS Critical Security Controls v8.1, NIST SP 800-53 / CSF 2.0.

### 4.1 Security Posture Visual Summary

```mermaid
flowchart TB
  subgraph CRIT["CRITICAL — Fix Immediately (24–48h)"]
    V1["V-01: Unauthenticated Fail-Open SSRF +<br/>Same-Origin Inline XSS Proxy"]
    V2["V-02: Unguarded SKIP_ADMIN_AUTH<br/>Super-Admin Auth Bypass"]
    V3["V-03: Hardcoded REVALIDATE_SECRET<br/>Fallback String"]
    V4["V-04: Public API Leaks Cost/Margin<br/>Pricing & Soft-Deleted SKUs"]
    V5["V-05: 3 Critical npm CVEs<br/>next · mongoose · fast-xml-parser"]
  end

  subgraph HIGH["HIGH — Fix Within 7 Days"]
    V6["V-06: SSR Unsanitized HTML XSS<br/>+ CSP unsafe-inline/unsafe-eval"]
    V7["V-07: SVG Barcode XSS &<br/>SVG Upload MIME Bypass"]
    V8["V-08: Broken Refresh-Token Reuse<br/>Detection & TOCTOU Race"]
    V9["V-09: Unescaped $regex ReDoS<br/>in Enquiries Search"]
    V10["V-10: Sales IDOR on Enquiry<br/>Excel Export + 2nd-Order SSRF"]
    V11["V-11: Zero Rate Limiting Across<br/>Login, Public Forms & AI"]
    V12["V-12: CSV Formula Injection &<br/>Plaintext Secrets in OneDrive/Git"]
  end

  subgraph MED["MEDIUM — Fix Within 30 Days"]
    V13["V-13: Mass Assignment on Product<br/>& Taxonomy Writes"]
    V14["V-14: Weak assertAdmin Checks &<br/>Missing Cache-Control: no-store"]
    V15["V-15: Login Open Redirect &<br/>Timing Account Enumeration"]
    V16["V-16: Missing HSTS, CSRF Origin<br/>Checks & Inventory TOCTOU Races"]
  end
```

---

### 4.2 Complete 33-Vector Threat Coverage Matrix

Every threat vector requested in Section 4 is explicitly accounted for below:

| # | Threat Vector (OWASP / CIS / NIST) | Status | Verified Finding / Evidence | Linked Vuln ID |
|---|---|---|---|---|
| 1 | **SQL / NoSQL Injection** | `[VULNERABILITY]` | Unescaped `$regex` in `app/api/enquiries/route.js:194,213-221`; Mongoose `8.20` has Critical `$nor` / `__proto__` CVEs (`npm audit`). Product `filters` JSON safely string-cast (`queryProducts.js:183-199`). | `V-05`, `V-09` |
| 2 | **Cross-Site Scripting (XSS)** | `[VULNERABILITY]` | 1) Unsanitized SSR HTML in `ProductDetailClient.jsx:1164-1318`; 2) Unescaped `aria-label` SVG injection in `code128Svg.js:65` → `slip/page.js:89`; 3) Unescaped JSON-LD `</script>` in `products/[slug]/layout.js:105,111`; 4) CSP allows `'unsafe-inline' 'unsafe-eval'` (`next.config.js:117`). | `V-06`, `V-07` |
| 3 | **Cross-Site Request Forgery (CSRF)** | `[VULNERABILITY]` | Relies solely on `sameSite: 'lax'` cookies; no CSRF token and no `Origin`/`Referer` verification on mutating routes (`app/api/**`). `request.json()` parses `text/plain` simple requests without CORS preflight. | `V-16` |
| 4 | **Server-Side Request Forgery (SSRF)** | `[VULNERABILITY]` | 1) **Critical** fail-open unauthenticated proxy `app/api/attachment/proxy/route.js:3-44`; 2) **Medium** `admin/enquiries/[id]/export/route.js:205-208` fetches arbitrary `product.heroImage`; 3) **Medium** `brand-report/image/route.js:36-59` permits any `*.r2.dev` + redirects. | `V-01`, `V-10` |
| 5 | **Broken Authentication** | `[VULNERABILITY]` | `SKIP_ADMIN_AUTH === 'true'` lacks `NODE_ENV !== 'production'` guard (`requireAuth.js:19-30`); login timing enumeration (`login/route.js:32-35`); logout fails if access token expired (`logout/route.js:7`); login open redirect (`admin/login/page.js:20-29`). | `V-02`, `V-15` |
| 6 | **Broken Access Control** | `[VULNERABILITY]` | Public `GET /api/products/[id]` exposes soft-deleted products & `costPrice`/`marginPrice` (`route.js:96-158`); `GET /api/admin/products` & `.../children` use `assertAdmin` (any logged-in role incl. `viewer`/`sales`). | `V-04`, `V-14` |
| 7 | **IDOR (Insecure Direct Object Ref)** | `[VULNERABILITY]` | `GET /api/admin/enquiries/[id]/export` omits `canAccessEnquiry` (`route.js:50-68`), allowing any `sales` user to export other reps' customer enquiries & PII. *(Sales buckets/collections/requests properly verify ownership `[VERIFIED]`.)* | `V-10` |
| 8 | **Privilege Escalation** | `[VULNERABILITY]` | `SKIP_ADMIN_AUTH` synthetic `super_admin` (`requireAuth.js:21`); `GET /api/admin/products/[parentId]/children` leaks `marginPrice` to `sales`/`viewer`; mass assignment on `products` write allows modifying restricted fields (`products/route.js:214`). | `V-02`, `V-13`, `V-14` |
| 9 | **JWT Vulnerabilities** | `[VULNERABILITY]` | `jwtVerify` (`lib/server/auth/jwt.js:34`) does not explicitly pin `{ algorithms: ['HS256'] }`; 8h access TTL survives logout (`tokenVersion` not bumped on logout); edge `middleware.js` skips DB `isActive`/`tokenVersion` check. | `V-08` |
| 10 | **Session Hijacking** | `[VULNERABILITY]` | Broken refresh-token reuse detection (`refreshToken.js:52-66` dead code) + non-atomic TOCTOU refresh race + `connectToDatabase()` called after `rotateRefreshToken` (`refresh/route.js:21-32`). Missing `__Host-` cookie prefix & HSTS. | `V-08`, `V-16` |
| 11 | **Brute-Force Attacks** | `[VULNERABILITY]` | Zero rate limiting, account lockout, or exponential backoff on `/api/auth/login` and `/api/auth/change-password`. | `V-11` |
| 12 | **Credential Stuffing** | `[VULNERABILITY]` | No MFA for admin accounts `[MISSING]`, no breached-password check (`password.js:18-26`), no IP velocity alerting. | `V-11` |
| 13 | **DDoS Attacks** | `[MISSING]` | No Cloudflare Proxy/WAF verification `[MANUAL VERIFY]`, no API rate limits, unbounded `GET /api/enquiries?limit=...`, un-capped public `/api/products?search=...` multi-token regex fan-out (`catalogSearch.js:38-44`), unauthenticated `/api/attachment/proxy`. | `V-01`, `V-11` |
| 14 | **API Abuse** | `[VULNERABILITY]` | Unauthenticated `POST /api/enquiries` (unbounded `cartItems`/`categories` arrays), unauthenticated `POST /api/chef-podcast` (triggers 2 outbound fetches per call), un-throttled `/api/ai/generate-description` (Gemini quota drain). | `V-11` |
| 15 | **Unauthorized API Access** | `[VULNERABILITY]` | `/api/attachment/proxy` has **no auth**; `/api/revalidate` has hardcoded secret `'your-revalidate-secret-change-in-production'` (`revalidate/route.js:20`); `dead-stock-automation` accepts `?secret=` in URL query string (`route.js:24`). | `V-01`, `V-03` |
| 16 | **Malicious File Uploads** | `[VULNERABILITY]` | `/api/upload` checks only client `file.type` (no magic bytes); `r2Upload.js:146` maps `.svg` → `image/svg+xml`; `sharp` skipped `<1.5MB` and fails open (`imageOptimizer.js:107-111`); unsanitized `folder` query param (`upload/route.js:39`). | `V-07` |
| 17 | **Database Exposure** | `[MANUAL VERIFY]` | Atlas IP Access List (`0.0.0.0/0` likely enabled for Vercel serverless — must verify!), DB user privilege scope, and Atlas TLS enforcement require manual Atlas console verification. Plaintext Atlas URIs exist in OneDrive-synced `.env.local`. | `V-12` |
| 18 | **Data Leakage** | `[VULNERABILITY]` | 1) `costPrice`/`marginPrice`/`vendorId` leaked on public `/api/products/[id]` & RSC `products/[slug]/page.js`; 2) 9 historical DB dumps (`scripts/_backup-*.json`, 7,469 lines) remain in Git history (`3892cbf`, `cb92257`); 3) Raw `error.message` returned in `/api/upload` & `/api/ai/generate-description`. | `V-04`, `V-12` |
| 19 | **Environment Variable Exposure** | `[VULNERABILITY]` | `.env.local` contains active `NEXT_PUBLIC_ADMIN_PASSWORD` (client-bundle prefix!), 4 malformed keyless lines (including a raw MongoDB URI on line 7!), and lives inside OneDrive-synced Desktop folder. | `V-12` |
| 20 | **Hardcoded Secrets** | `[VULNERABILITY]` | Hardcoded fallback secret in `app/api/revalidate/route.js:20`. Tracked gitlink `.claude/worktrees/vibrant-mendeleev-574816` holds legacy client password code. | `V-03`, `V-12` |
| 21 | **Supply-Chain Attacks** | `[MISSING]` | No Dependabot / Renovate config, no CI `npm audit` gate, no lockfile integrity enforcement workflow, no SBOM. | `V-05` |
| 22 | **Vulnerable npm Dependencies** | `[VULNERABILITY]` | Verified via `npm audit`: **81 total** (**3 Critical**, **38 High**, **40 Moderate**). Key runtime packages: `next` (Critical), `mongoose` (Critical), `fast-xml-parser` (Critical via AWS SDK), `sharp` (High), `pdfjs-dist` (High — arbitrary JS in PDF), `zod` (High), `@aws-sdk/client-s3` (High), `dompurify` (Moderate). | `V-05` |
| 23 | **GitHub Repository Compromise** | `[MANUAL VERIFY]` | Repo is under personal account `faraaz777/regal-horeca` (`.git/config:9`). Branch protection, 2FA enforcement, deploy keys, and commit signing are unverified. | `V-17` |
| 24 | **DNS Hijacking** | `[MANUAL VERIFY]` | Registrar lock, DNSSEC, CAA records, and MFA on registrar/DNS console not verifiable from code. | `V-17` |
| 25 | **Domain Takeover** | `[MANUAL VERIFY]` | Domain expiry date, auto-renew status, and dangling CNAMEs (`R2` / `Vercel` subdomains) must be audited quarterly. | `V-17` |
| 26 | **Cloud Storage Misconfiguration** | `[VULNERABILITY]` | Single public R2 bucket mixes public catalog media with internal floor plans and company profiles; `deleteFromR2` lacks URL origin check (`r2Upload.js:111-131`); no R2 backup or versioning `[MISSING]`. | `V-07`, `V-17` |
| 27 | **Insider Threats** | `[VULNERABILITY]` | Single `super_admin` has unrestricted delete + no dual approval; no real-time alerting on bulk deletes/price changes/role changes; `AuditLog` lives in same DB as operational data (compromised DB admin could erase logs). | `V-18` |
| 28 | **Employee Credential Theft** | `[VULNERABILITY]` | No MFA on admin app `[MISSING]`; 30-day refresh tokens with broken reuse detection; 8h access tokens not revoked on logout; shared/personal accounts risk. | `V-08`, `V-11` |
| 29 | **Ransomware** | `[MISSING]` | No immutable/offline WORM backup exists yet (only 1 unfinished DB on `odoonew`; R2 has 0 backups); local OneDrive-synced dumps & `.env.local` are exposed to Windows endpoint ransomware. | `V-18` |
| 30 | **Unauthorized Inventory Adjustments** | `[VULNERABILITY]` | Inventory `adjust`/`transfer`/`movement` lack Zod schemas (accept `Infinity`/floats at `inventoryService.js:552,932`) and have no threshold approval or alert for large adjustments. | `V-16`, `V-18` |
| 31 | **Unauthorized Pricing Changes** | `[VULNERABILITY]` | `PATCH /api/admin/inventory/prices` and `PUT /api/products/[id]` allow `data_entry` to modify `costPrice`/`marginPrice`/`sellingPrice` without approval workflow or alert; mass assignment allows editing `marginPrice`. | `V-13`, `V-18` |
| 32 | **Business Logic Vulnerabilities** | `[VULNERABILITY]` | `StockLedger.updateOne` mutates opening remark in-place (`inventoryService.js:432`); `recomputeStockProjection` clamps negative ledger sums to `0` masking oversells (`stockLedgerService.js:49`); duplicate SKUs permitted; barcode uniqueness skipped on `POST /api/products`. | `V-16` |
| 33 | **Race Conditions & Duplicate Transactions** | `[VULNERABILITY]` | 1) Pre-transaction stock checks in `adjustStock`/`recordStockMovement`/`transferStock` (`inventoryService.js:209,605,729,938`); 2) Non-atomic `InventoryRequest` status transitions (`requestService.js:454-734`); 3) Zero `Idempotency-Key` support on any mutating route. | `V-16` |

---

### 4.3 Detailed Vulnerability Register (All 13 Required Fields Per Vulnerability)

> **Owner Key:** `ENG` = Lead Software Engineer | `SEC` = Security / DevSecOps Lead | `DBA` = Database Administrator | `OPS` = IT Operations / PM

#### V-01 — Unauthenticated Fail-Open SSRF & Same-Origin Inline XSS Proxy
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Unauthenticated Fail-Open SSRF, Header Injection & Same-Origin Inline XSS Proxy |
| **2. Affected Component** | `app/api/attachment/proxy/route.js:3-45` |
| **3. Supporting Evidence** | No `requireAuth()` call (`lines 19-52`); `if (!publicBase) return true;` (`line 10`) permits ANY `http/https` URL if `R2_PUBLIC_URL` is unset; follows redirects by default (`line 29`); proxies upstream `Content-Type` inline with unsanitized `filename` in `Content-Disposition` (`lines 34-44`). |
| **4. Business Impact** | Cloud metadata / internal network probing (SSRF), bandwidth abuse, and full **Stored XSS** on `www.regalhoreca.com` origin (stealing admin sessions or defacing UI). |
| **5. Likelihood / 6. Severity** | **High** / **CRITICAL (CVSS ~9.1)** |
| **7. Detection Method** | Vercel access logs showing unexpected `GET /api/attachment/proxy?src=...` requests or non-R2 upstream errors. |
| **8. Prevention Mechanism** | Fail closed when `R2_PUBLIC_URL` unset; enforce exact origin allowlist; `redirect: 'error'`; strict `Content-Type` allowlist (`application/pdf`, raster images only — never SVG/HTML); `Content-Disposition: attachment`; require auth or HMAC-signed URLs. |
| **9. Immediate Mitigation** | Gate route with `requireAuth`, return `500` if `R2_PUBLIC_URL` unset, and force `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`. |
| **10. Permanent Solution** | Serve public files directly from a dedicated custom R2 domain (`media.regalhoreca.com`) or R2 presigned URLs with `ResponseContentDisposition=attachment` — retire server proxy entirely. |
| **11. Responsible Person** | `ENG` + `SEC` |
| **12. Verification Procedure** | Test `GET /api/attachment/proxy?src=http://169.254.169.254/` (expect `401`/`403`); test with SVG URL (expect `415`/`403`); verify `Content-Disposition: attachment`. |
| **13. Implementation Status** | **OPEN — P0 (24h)** |

#### V-02 — Unguarded `SKIP_ADMIN_AUTH` Super-Admin Authentication Bypass
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Production-Reachable Super-Admin Auth Bypass Flag |
| **2. Affected Component** | `lib/server/auth/requireAuth.js:19-30` |
| **3. Supporting Evidence** | `if (process.env.SKIP_ADMIN_AUTH === 'true') return { session: { role: 'super_admin', ... } }` without checking `process.env.NODE_ENV !== 'production'`. Flag also appears commented in `.env.local`. |
| **4. Business Impact** | A single accidental Vercel env var toggle grants every unauthenticated internet user full `super_admin` control over all data, users, and backups. |
| **5. Likelihood / 6. Severity** | **Low–Medium** / **CRITICAL** |
| **7. Detection Method** | CI check grepping for `SKIP_ADMIN_AUTH`; Vercel env var audit log alert. |
| **8. Prevention Mechanism** | Remove `SKIP_ADMIN_AUTH` completely (or hard-gate `process.env.NODE_ENV === 'development' && !process.env.VERCEL && process.env.SKIP_ADMIN_AUTH === 'true'`). |
| **9. Immediate Mitigation** | Verify `SKIP_ADMIN_AUTH` is absent in Vercel Production & Preview envs; add `NODE_ENV === 'development' && !process.env.VERCEL` guard in code. |
| **10. Permanent Solution** | Delete `SKIP_ADMIN_AUTH` branch entirely; use seeded local dev super-admin account (`npm run seed:super-admin`). |
| **11. Responsible Person** | `ENG` |
| **12. Verification Procedure** | Build with `NODE_ENV=production SKIP_ADMIN_AUTH=true` and confirm `GET /api/users` returns `401`. |
| **13. Implementation Status** | **OPEN — P0 (24h)** |

#### V-03 — Hardcoded `REVALIDATE_SECRET` Fallback & Query-Param `CRON_SECRET`
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Hardcoded Fallback Secret & URL-Exposed Cron Token |
| **2. Affected Component** | `app/api/revalidate/route.js:20-26`; `app/api/admin/inventory/jobs/dead-stock-automation/route.js:19-26` |
| **3. Supporting Evidence** | `const expectedSecret = process.env.REVALIDATE_SECRET || 'your-revalidate-secret-change-in-production';` (`revalidate/route.js:20`); `dead-stock-automation` accepts `?secret=` in query string (logged in URLs/proxies) and uses non-constant-time `===`. |
| **4. Business Impact** | Unauthenticated cache invalidation storms (DoS against MongoDB Atlas) if `REVALIDATE_SECRET` is unset; cron secret leakage via logs. |
| **5. Likelihood / 6. Severity** | **High** (if unset) / **CRITICAL** |
| **7. Detection Method** | Secret scanner (Gitleaks/TruffleHog) in CI; audit Vercel env vars. |
| **8. Prevention Mechanism** | Fail closed (`503`/`401`) when env var is missing; use `crypto.timingSafeEqual`; accept bearer header only (remove `?secret=`). |
| **9. Immediate Mitigation** | Set a 32-byte random `REVALIDATE_SECRET` in Vercel immediately and patch fallback removal. |
| **10. Permanent Solution** | Centralize constant-time secret verification helper in `lib/server/auth/secretCompare.js` with zero fallback strings. |
| **11. Responsible Person** | `ENG` |
| **12. Verification Procedure** | Unset `REVALIDATE_SECRET` locally, POST `/api/revalidate` with old fallback string → confirm `401`/`500`. |
| **13. Implementation Status** | **OPEN — P0 (24h)** |

#### V-04 — Public Leakage of Internal Cost/Margin Pricing & Soft-Deleted Products
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Commercial Pricing Disclosure & Soft-Deleted Product Access on Public Endpoints |
| **2. Affected Component** | `app/api/products/[id]/route.js:96-158`; `lib/server/products/resolveProduct.js:76,83,199`; `lib/server/getProductBySlug.js:83-130` |
| **3. Supporting Evidence** | Public `GET /api/products/[id]` and storefront RSC `getFullProductBySlug` return full Mongoose documents without field projection, leaking `costPrice`, `marginPrice` (marked "owner-only" in model!), `discountPercent`, `maxDiscountPercent`, and `vendorId`. ObjectId lookup (`route.js:96-113`) also omits `deletedAt: null` and storefront visibility checks. |
| **4. Business Impact** | Competitors and B2B buyers can scrape Regal HoReCa's exact purchase costs, minimum floor prices, and maximum allowed discounts across all 10,763 SKUs — severe commercial margin loss. |
| **5. Likelihood / 6. Severity** | **Very High** (actively exposed today) / **CRITICAL** |
| **7. Detection Method** | Automated API response schema test asserting sensitive keys are absent from public JSON & RSC HTML. |
| **8. Prevention Mechanism** | Define explicit `PUBLIC_PRODUCT_PROJECTION` allowlist (never denylist) for every public API and RSC loader; enforce `deletedAt: null`, `productStatus: 'active'`, `showInCatalog: true`. |
| **9. Immediate Mitigation** | Strip `costPrice`, `marginPrice`, `discountPercent`, `maxDiscountPercent`, `vendorId`, `productStatus` in `GET /api/products/[id]`, `resolveProduct.js`, and `getFullProductBySlug.js`; add `deletedAt: null` check on ObjectId lookup. |
| **10. Permanent Solution** | Introduce a `serializePublicProduct(doc)` DTO boundary tested in CI on every PR. |
| **11. Responsible Person** | `ENG` |
| **12. Verification Procedure** | `curl https://www.regalhoreca.com/api/products/<slug>` and view-source on `/products/<slug>` → confirm zero matches for `costPrice` or `marginPrice`; request a soft-deleted product's ObjectId → expect `404`. |
| **13. Implementation Status** | **OPEN — P0 (24h)** |

#### V-05 — Critical & High Vulnerable npm Dependencies (81 Total Advisories)
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Outdated Direct & Transitive npm Dependencies with Critical/High CVEs |
| **2. Affected Component** | `package.json` / `package-lock.json` (`next@14.2.35`, `mongoose@8.20.0`, `fast-xml-parser`, `sharp@0.34.5`, `pdfjs-dist@5.6.205`, `zod@4.4.3`, `dompurify@3.3.1`, `@aws-sdk/client-s3`) |
| **3. Supporting Evidence** | Read-only `npm audit --json` (29 Nov 2026): **81 vulnerabilities — 3 Critical** (`next`, `mongoose`, `fast-xml-parser`), **38 High** (`@aws-sdk/*`, `sharp`, `pdfjs-dist`, `zod`, `postcss`, `prosemirror-view`, `glob`, `minimatch`, etc.), **40 Moderate** (`dompurify`, `@tiptap/*`, `exceljs`, `uuid`). |
| **4. Business Impact** | Potential SSRF/RCE/DoS in Next.js, prototype pollution & NoSQL filter bypass in Mongoose, arbitrary JS execution in PDF.js, image parser crashes in Sharp/libvips. |
| **5. Likelihood / 6. Severity** | **Medium–High** / **CRITICAL** |
| **7. Detection Method** | GitHub Dependabot alerts + CI `npm audit --audit-level=high` workflow. |
| **8. Prevention Mechanism** | Weekly Dependabot PRs + monthly patch window + automated staging smoke test. |
| **9. Immediate Mitigation** | Patch non-breaking critical/high deps (`mongoose >= 8.24.7`, `dompurify`, `zod`, `@aws-sdk/client-s3`, `sharp`, `fast-xml-parser`) immediately; plan Next.js upgrade (`14.2.x` → supported patched `15.x`/`16.x` LTS). |
| **10. Permanent Solution** | Enable GitHub Dependabot security updates + mandatory CI audit gate blocking new Critical/High runtime CVEs. |
| **11. Responsible Person** | `ENG` + `SEC` |
| **12. Verification Procedure** | Run `npm audit --omit=dev` → verify 0 Critical runtime vulnerabilities and full regression test pass. |
| **13. Implementation Status** | **OPEN — P0/P1 (7 days)** |

#### V-06 — SSR Stored XSS & Permissive Content-Security-Policy
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Unsanitized Server-Side HTML Rendering, JSON-LD Breakout & Weak CSP |
| **2. Affected Component** | `components/product-detail/ProductDetailClient.jsx:1164-1318`; `app/(main)/products/[slug]/layout.js:105,111`; `next.config.js:113-128` |
| **3. Supporting Evidence** | `ProductDetailClient` renders `mounted ? DOMPurify.sanitize(raw, ...) : raw`, emitting raw unsanitized HTML during SSR; JSON-LD embeds `JSON.stringify(productSchema)` without escaping `<`; CSP permits `'unsafe-inline' 'unsafe-eval'` in `script-src`. |
| **4. Business Impact** | Malicious HTML pasted into a product description (or injected via compromised `data_entry` account) executes JavaScript in visitors' and logged-in admins' browsers. |
| **5. Likelihood / 6. Severity** | **Medium** / **HIGH** |
| **7. Detection Method** | Static ESLint security rule (`react/no-danger`) + DAST XSS checks on staging. |
| **8. Prevention Mechanism** | Sanitize HTML server-side on write AND render (`isomorphic-dompurify` or `sanitize-html` with strict tag + attribute allowlist); escape `<` as `\u003c` in all JSON-LD scripts; move CSP to nonce-based `script-src` and add `frame-ancestors 'self'`. |
| **9. Immediate Mitigation** | Install `isomorphic-dompurify` so SSR output is sanitized identically to client; escape `</script>` in `layout.js:105,111`. |
| **10. Permanent Solution** | Sanitize rich-text fields inside product write API + migrate CSP to per-request nonces in `middleware.js`. |
| **11. Responsible Person** | `ENG` |
| **12. Verification Procedure** | Save `<img src=x onerror=alert(1)>` in staging product description; `curl` SSR HTML and confirm `onerror` is stripped before hydration. |
| **13. Implementation Status** | **OPEN — P1 (7 days)** |

#### V-07 — SVG Barcode XSS & File Upload MIME/Extension Bypass
| Field | Details |
|---|---|
| **1. Vulnerability Name** | SVG Attribute Injection XSS & Unvalidated File Upload (SVG/Folder Traversal) |
| **2. Affected Component** | `lib/client/code128Svg.js:25-29,65`; `app/admin/sales/requests/[id]/slip/page.js:89`; `app/api/upload/route.js:39,56-78`; `lib/utils/r2Upload.js:66-74,139-151`; `lib/server/imageOptimizer.js:107-111` |
| **3. Supporting Evidence** | `code128Svg` interpolates unescaped `value` into `aria-label="${value}"` rendered via `dangerouslySetInnerHTML`; `/api/upload` checks only client `file.type`, skips `sharp` `<1.5MB`, fails open on decode error, trusts filename extension, and `r2Upload.js:146` allows `svg: 'image/svg+xml'`; `?folder=` is unsanitized for `products:write`. |
| **4. Business Impact** | Stored XSS inside admin fulfilment slips or via uploaded SVG served through proxy; arbitrary folder overwrites in R2 bucket. |
| **5. Likelihood / 6. Severity** | **Medium** / **HIGH** |
| **7. Detection Method** | Audit R2 bucket for `.svg`/`.html` objects; unit test `code128Svg` with `"><script>`. |
| **8. Prevention Mechanism** | XML-escape `value` in `code128Svg.js`; validate uploaded files via magic bytes (`file-type` or `sharp(buffer).metadata()` for ALL images regardless of size — fail closed!); remove `svg` from `r2Upload.js`; enforce strict folder allowlist (`['products','categories','brands','business-types','sales/collections','sales/scenes']`); align extension/MIME after WebP transcode. |
| **9. Immediate Mitigation** | Escape XML entities in `code128Svg.js:65`; remove `svg` from `r2Upload.js:146`; validate magic bytes & folder allowlist in `app/api/upload/route.js`. |
| **10. Permanent Solution** | Dedicated upload validation service shared across `/api/upload`, `company-profile`, and `floorPlanImageService`, plus `deleteFromR2` origin check. |
| **11. Responsible Person** | `ENG` |
| **12. Verification Procedure** | Upload renamed `.svg` with `Content-Type: image/png` → expect `400`; test `?folder=../company-profile` → expect `400`; pass `"` to `code128Svg` → verify `&quot;`. |
| **13. Implementation Status** | **OPEN — P1 (7 days)** |

#### V-08 — Broken Refresh-Token Reuse Detection, TOCTOU Race & Logout Gap
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Dead Reuse-Detection Code, Concurrent Refresh Race & Incomplete Logout Revocation |
| **2. Affected Component** | `lib/server/auth/refreshToken.js:52-75`; `app/api/auth/refresh/route.js:21-36,57-70`; `app/api/auth/logout/route.js:7-30`; `lib/server/auth/jwt.js:34` |
| **3. Supporting Evidence** | `rotateRefreshToken` queries `{ tokenHash, revoked: false }` (`line 54`) then checks `if (record.usedAt)` (`line 60`), which is unreachable because `line 65` sets `revoked: true` simultaneously; non-atomic `findOne` + `updateOne` permits race; `refresh/route.js:21` calls DB before `connectToDatabase()` (`line 32`); `logout` returns 401 on expired access token and leaves `tokenVersion` unchanged. |
| **4. Business Impact** | Stolen refresh tokens cannot be detected or automatically neutralized; logged-out access tokens stay usable up to 8 hours. |
| **5. Likelihood / 6. Severity** | **Medium** / **HIGH** |
| **7. Detection Method** | Unit/integration test replaying a rotated refresh token (currently fails to revoke family!). |
| **8. Prevention Mechanism** | Query by `tokenHash` only (atomic `findOneAndUpdate` setting `usedAt` where `revoked: false, usedAt: null`); if token exists with `usedAt != null`, immediately revoke ALL user refresh tokens + increment `User.tokenVersion` + write `auth.token_reuse_detected` audit alert. Pin `{ algorithms: ['HS256'] }` in `jwtVerify`. Allow logout even with expired access token & bump `tokenVersion` (or shorten access TTL to 15–30 min). |
| **9. Immediate Mitigation** | Fix `connectToDatabase()` order and atomic reuse check in `refreshToken.js` & `refresh/route.js`. |
| **10. Permanent Solution** | Shorten access JWT TTL from `8h` to `15m`–`30m`, implement full token-family rotation + alerting, and add MFA (TOTP) for `super_admin` and `inventory_manager`. |
| **11. Responsible Person** | `ENG` + `SEC` |
| **12. Verification Procedure** | Replay an already-rotated `refresh_token` → verify `401`, all user sessions revoked, and `AuditLog` alert recorded. |
| **13. Implementation Status** | **OPEN — P1 (7 days)** |

#### V-09 — Unescaped MongoDB `$regex` (ReDoS) & Unbounded Queries
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Unescaped `$regex` Injection / ReDoS & Unbounded Pagination |
| **2. Affected Component** | `app/api/enquiries/route.js:194-221,234-235`; `lib/server/sales/catalogSearch.js:38-44` |
| **3. Supporting Evidence** | `GET /api/enquiries` injects raw `search` into `$regex` across 6 fields with no escaping or length cap, and parses `limit` with no max bound. Public `catalogSearch.js` escapes tokens but puts no limit on input length or token count. |
| **4. Business Impact** | Crafted regex (e.g., `(a+)+$`) pegs MongoDB Atlas CPU to 100%, causing full-site outage (ReDoS). |
| **5. Likelihood / 6. Severity** | **Medium** / **HIGH** |
| **7. Detection Method** | Atlas Slow Query Profiler (`> 500ms`) + CPU alerts. |
| **8. Prevention Mechanism** | Apply shared `escapeRegex()` + max query length (`100` chars) + max tokens (`6`) + clamp `limit` (`1..100`) on all search APIs. |
| **9. Immediate Mitigation** | Patch `app/api/enquiries/route.js` with `escapeRegex`, `search.slice(0, 100)`, and `Math.min(Math.max(limit, 1), 100)`. |
| **10. Permanent Solution** | Migrate heavy storefront search to MongoDB Atlas Search or indexed `$text` with Zod-enforced pagination utility. |
| **11. Responsible Person** | `ENG` |
| **12. Verification Procedure** | Send `GET /api/enquiries?search=(a+)+$` → confirm treated as literal string, response `< 200ms`. |
| **13. Implementation Status** | **OPEN — P1 (7 days)** |

#### V-10 — Sales IDOR on Enquiry Export & Second-Order SSRF
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Broken Object-Level Authorization (IDOR) & Unvalidated Image Fetch in Enquiry Export |
| **2. Affected Component** | `app/api/admin/enquiries/[id]/export/route.js:25-37,50-68,205-208` |
| **3. Supporting Evidence** | Checks `requireAuth(request, { permission: 'enquiries:read' })` only — omits `canAccessEnquiry(auth.session, enquiry)` that protects `GET /api/enquiries/[id]`. Fetches `product.heroImage` server-side with no host allowlist, timeout, or size cap. |
| **4. Business Impact** | Any `sales` user can download Excel sheets containing customer PII (phone, email, quotes) belonging to other sales reps; crafted `heroImage` URL causes SSRF/memory exhaustion. |
| **5. Likelihood / 6. Severity** | **Medium** / **HIGH** |
| **7. Detection Method** | Audit log monitoring for `enquiry.exported` cross-rep access; automated authorization tests. |
| **8. Prevention Mechanism** | Call `canAccessEnquiry(auth.session, enquiry)` before export; enforce `R2_PUBLIC_URL` host allowlist + `AbortSignal.timeout(5000)` + `2 MB` size limit + `redirect: 'error'` on image fetch. |
| **9. Immediate Mitigation** | Add `canAccessEnquiry` guard and strict URL validation in `app/api/admin/enquiries/[id]/export/route.js`. |
| **10. Permanent Solution** | Add role-based authorization integration tests covering all `[id]` endpoints. |
| **11. Responsible Person** | `ENG` |
| **12. Verification Procedure** | Authenticate as Sales Rep A, request export for Sales Rep B's enquiry → expect `403`. |
| **13. Implementation Status** | **OPEN — P1 (7 days)** |

#### V-11 — Complete Absence of Rate Limiting & Bot Protection
| Field | Details |
|---|---|
| **1. Vulnerability Name** | Missing Rate Limiting on Auth, Public Forms, Exports & AI APIs |
| **2. Affected Component** | `app/api/auth/login`, `/change-password`, `/refresh`, `POST /api/enquiries`, `POST /api/chef-podcast`, `POST /api/ai/generate-description`, `GET /api/attachment/proxy` |
| **3. Supporting Evidence** | Zero rate-limiting libraries in `package.json`; zero throttling in `middleware.js` or route handlers. |
| **4. Business Impact** | Password brute-forcing against 38 staff accounts, CRM spam flooding (`EnquiryItem.insertMany`), Google Forms spam, Gemini API billing exhaustion, and serverless/Atlas DoS. |
| **5. Likelihood / 6. Severity** | **High** / **HIGH** |
| **7. Detection Method** | Sudden spike in 401s, `enquiries` creations, or Gemini API usage. |
| **8. Prevention Mechanism** | Upstash Redis sliding-window rate limiter (or Cloudflare WAF Rate Limiting Rules): e.g. Login `5 req / 15 min per IP+email`; Public Enquiries/Podcast `5 req / 10 min per IP` + Cloudflare Turnstile CAPTCHA; AI `20 req / hr per user`. |
| **9. Immediate Mitigation** | Configure Cloudflare WAF rate-limiting rules on `/api/auth/login`, `/api/enquiries`, `/api/chef-podcast` + add Zod array/string limits on `POST /api/enquiries`. |
| **10. Permanent Solution** | Implement shared `@upstash/ratelimit` middleware + Turnstile CAPTCHA on public POST forms + per-user AI quota tracking. |
| **11. Responsible Person** | `SEC` + `ENG` |
| **12. Verification Procedure** | Send 10 rapid failed logins from test IP → confirm `429 Too Many Requests` with `Retry-After` header. |
| **13. Implementation Status** | **OPEN — P1 (7 days)** |

#### V-12 — CSV Formula Injection, Secrets Hygiene & Git History Dump Exposure
| Field | Details |
|---|---|
| **1. Vulnerability Name** | CSV Formula Injection + Plaintext Secrets in OneDrive + Historical DB Dumps in Git |
| **2. Affected Component** | `lib/server/audit/auditListService.js:61,124-140`; `lib/server/inventory/ledgerListService.js:289-328`; local `.env.local` (inside OneDrive); Git commits `3892cbf` & `cb92257` (`scripts/_backup-*.json`); `.gitignore` |
| **3. Supporting Evidence** | CSV exporters quote strings but do not neutralize leading `=`, `+`, `-`, `@`, `\t`, `\r` (and `auditListService.js:61` clamps exports at 200 rows instead of 5000). Local `.env.local` contains `NEXT_PUBLIC_ADMIN_PASSWORD`, 4 malformed keyless lines (raw backup URI on line 7), and syncs to OneDrive. Nine JSON DB dumps (7,469 lines) remain retrievable in Git history. |
| **4. Business Impact** | Malicious spreadsheet command execution when admins open exported CSVs in Excel; full DB/R2 compromise if OneDrive or Git repo is accessed. |
| **5. Likelihood / 6. Severity** | **High** (secrets already exposed in chat/OneDrive!) / **HIGH** |
| **7. Detection Method** | `gitleaks detect` across full git history; inspect `.env.local` and OneDrive sync settings. |
| **8. Prevention Mechanism** | Prefix formula-triggering CSV cells with `'`; move repo out of OneDrive (`C:\dev\regal-horeca`); rotate ALL credentials (`MONGODB_URI`, `BACKUP_MONGODB_URI`, `R2_*`, `JWT_ACCESS_SECRET`, `AI_API_KEY`, `CRON_SECRET`, `SUPER_ADMIN_PASSWORD`); purge historical dumps with `git filter-repo`; add pre-commit secret scanning. |
| **9. Immediate Mitigation** | Rotate Atlas backup user (`ahmedfast611_db_user`) and live credentials immediately; remove malformed lines & `NEXT_PUBLIC_ADMIN_PASSWORD` from `.env.local`; move project out of OneDrive. |
| **10. Permanent Solution** | Store all secrets in enterprise password vault; enable GitHub Secret Scanning + Push Protection; patch CSV neutralizer + 5,000-row audit export limit. |
| **11. Responsible Person** | `OPS` + `ENG` + `SEC` |
| **12. Verification Procedure** | Export CSV with `=1+1` in remark → confirm `'=1+1` in cell; run `gitleaks detect` → 0 findings; verify old Atlas passwords fail login. |
| **13. Implementation Status** | **OPEN — P0 (Rotate secrets today) / P1 (CSV & Git purge)** |

#### V-13 to V-18 — Consolidated Medium/Structural Vulnerabilities

| ID | Vulnerability | Affected Component & Evidence | Impact & Severity | Permanent Solution & Verification | Owner / Target |
|---|---|---|---|---|---|
| **V-13** | **Mass Assignment on Product & Taxonomy Writes** | `app/api/products/route.js:214`, `products/[id]/route.js:326`, `brands/**`, `categories/**`, `business-types/**` — raw JSON passed to `new Model()` / `Object.assign()` | Unauthorized edits to `costPrice`, `marginPrice`, `deletedAt`, `productStatus` (**MEDIUM**) | Enforce strict Zod allowlist schemas per role (restrict `costPrice`/`marginPrice` edits to `super_admin` or approved pricing role). Verify by sending `{ deletedAt: "2020-01-01" }` → ignored/400. | `ENG` — P2 (30d) |
| **V-14** | **Weak `assertAdmin` Guards & Missing `no-store` Headers** | `app/api/admin/products/route.js:36`, `.../children/route.js:33`; cookie-authed routes & exports omit `Cache-Control: private, no-store` | `viewer`/`sales` read deleted products & internal margins; proxy/browser caching of sensitive exports (**MEDIUM**) | Replace `assertAdmin` with explicit `permission: 'products:write'` (or role-filtered projection); set `Cache-Control: private, no-store` in `middleware.js` or shared response wrapper for all `/api/admin/*`, `/api/sales/*`, `/api/auth/*`, `/api/users/*`. | `ENG` — P1/P2 |
| **V-15** | **Login Open Redirect & Timing Account Enumeration** | `app/admin/login/page.js:20,29` (`router.push(next)` unvalidated); `app/api/auth/login/route.js:32-35` (skips bcrypt when user missing) | Phishing redirects post-login; active staff email enumeration (**MEDIUM**) | Validate `next` matches `/^\/admin(\/|$)/` and not `//`; run dummy `bcrypt.compare` on missing user so response timing is constant. | `ENG` — P2 (30d) |
| **V-16** | **Inventory TOCTOU Races, Missing Idempotency, HSTS & CSRF Origin Checks** | `inventoryService.js:209,605,729,938`; `requestService.js:454-734`; `next.config.js` (no HSTS); `middleware.js` (no Origin check) | Overselling / double-fulfilment / duplicate stock adjustments; missing HTTPS downgrade protection (**HIGH** operational / **MEDIUM** security) | Move stock checks inside `runInTransaction`; use atomic `findOneAndUpdate` for request state changes; add `Idempotency-Key` collection; add `Strict-Transport-Security: max-age=63072000; includeSubDomains`; enforce `Origin === Host` on mutating APIs. *(Full details in Volume 04, Section 13.)* | `ENG` + `DBA` — P1/P2 |
| **V-17** | **Infrastructure Governance & Single-Account Ownership** | Personal GitHub (`faraaz777`), unverified Atlas/Cloudflare/Vercel/Registrar MFA & org ownership; public R2 bucket mixes internal floor plans | Account lockout, hostile takeover, or inability to recover if an employee leaves (**HIGH** governance) | Migrate to company-owned orgs, enforce hardware/TOTP MFA, split private vs public R2 buckets, enable registrar lock & DNSSEC. *(Full register in Volume 05, Section 16.)* | `OPS` + Management — P1 (7d) |
| **V-18** | **Zero Error Monitoring, Zero Off-Site SIEM & Zero Immutable Backups** | No Sentry (`package.json`); `AuditLog` only in primary DB; 0 R2 backups; GitHub backup workflow not yet live | Delayed attack detection (violating CERT-In 6h reporting), ransomware total loss (**HIGH**) | Deploy Sentry, push GitHub backup cron + add S3 Object Lock WORM archive, stream Vercel + Audit logs to external log sink in India region. | `SEC` + `OPS` — P0/P1 |

---

### 4.4 Enterprise Risk Register Summary

| Risk ID | Risk Description | Linked Vulns | Likelihood | Impact | Inherent Rating | Target Residual Rating | Risk Owner |
|---|---|---|---|---|---|---|---|
| **RSK-01** | Commercial pricing (`costPrice`, `marginPrice`) scraped by competitors from public API | `V-04` | Almost Certain | High | **CRITICAL** | Low | `ENG` |
| **RSK-02** | Full platform takeover via SSRF/XSS proxy or `SKIP_ADMIN_AUTH` / credential leak | `V-01`, `V-02`, `V-12` | High | Catastrophic | **CRITICAL** | Low | `SEC` / `ENG` |
| **RSK-03** | Irrecoverable loss of 10,763 product images or MongoDB data (ransomware / accidental drop) | `V-18` | Medium | Catastrophic | **CRITICAL** | Low | `DBA` / `OPS` |
| **RSK-04** | Inventory count corruption / double-deduction under concurrent warehouse & sales traffic | `V-16` | High | High | **HIGH** | Low | `ENG` / `DBA` |
| **RSK-05** | Statutory penalty under CERT-In (6h reporting / 180d logs) or DPDP Act/Rules 2025 | `V-10`, `V-18` | Medium | High | **HIGH** | Low | Management / `SEC` |
| **RSK-06** | Loss of cloud account access due to single-person ownership (`faraaz777` / personal emails) | `V-17` | Medium | Catastrophic | **HIGH** | Very Low | Managing Director |
| **RSK-07** | Database performance collapse scaling from 10.7k → 22k SKUs & 25 warehouses (44 product indexes, 0.35 MB/s reads, `maxPoolSize: 3`) | Infra | High | High | **HIGH** | Low | `DBA` / `ENG` |

---

## 5. Attack Detection & Security Monitoring

### 5.1 Current Monitoring Reality Check
- **`[VERIFIED]` Existing:** Append-only `AuditLog` collection in MongoDB (`18,102` docs, viewable/exportable by `super_admin` at `/admin/audit`); `@vercel/analytics` & `@vercel/speed-insights` (traffic/Web Vitals only); `/admin/backups` health banner.
- **`[MISSING]` Gaps:** No Sentry, no real-time alerting (Slack/Email/PagerDuty), no uptime monitor, no SIEM/log drain, no failed-login logging into `AuditLog`, no Cloudflare WAF analytics alerting, no cloud billing alerts.

### 5.2 Daily Security Monitoring Matrix (All 19 Required Monitoring Signals)

| # | Suspicious Activity to Monitor | Recommended Detection Tool (Using Existing + Minimal Additions) | Alert Threshold | Notification Channel | Responsible Person | Response Procedure |
|---|---|---|---|---|---|---|
| 1 | **Unusual login attempts** (off-hours, rapid bursts) | `AuditLog` (`auth.login_success`, new `auth.login_failed`) + Sentry/Log Drain | > 5 logins outside 07:00–22:00 IST or > 10 attempts/5m | Slack `#sec-alerts` + Email | `SEC` / `OPS` | Verify with user via phone; if unauthorized, deactivate user & bump `tokenVersion`. |
| 2 | **Repeated failed authentication** | Rate-limiter (`@upstash/ratelimit`) + new `auth.login_failed` audit event | ≥ 5 failures/15m per account or ≥ 20/15m per IP | Slack `#sec-alerts` (P2) | `SEC` | Block IP in Cloudflare WAF; force password reset if targeted account valid. |
| 3 | **Logins from unexpected locations** | Vercel `x-vercel-ip-country` / `x-vercel-ip-city` logged in `AuditLog` + alert rule | Any login outside India (`IN`) or impossible travel | Slack `#sec-alerts` + SMS (P1) | `SEC` / `OPS` | Immediately revoke user sessions (`PATCH /api/users/[id]`), confirm with staff. |
| 4 | **Sudden increases in API requests** | Cloudflare Analytics / WAF + Vercel Logs | > 3× 7-day baseline RPM for 5 min | Slack `#ops-alerts` | `ENG` / `OPS` | Inspect top paths/IPs/ASN; enable Cloudflare Under-Attack / Rate Limit rule. |
| 5 | **Unexpected database queries** | MongoDB Atlas Performance Advisor & Query Profiler | Collection scans (`COLLSCAN`) > 100/min or query > 2,000ms | Atlas Email + Slack webhook | `DBA` / `ENG` | Identify offending route/regex; throttle or block caller; add missing index. |
| 6 | **Abnormally large data exports** | `AuditLog` (add logging to ALL 5 export routes: audit, ledger, enquiry, product-sheet, brand-report) | > 3 exports/hr by one user or any off-hours export | Slack `#sec-alerts` + Email to MD | `SEC` + Management | Review exported scope; confirm business need; suspend account if unauthorized. |
| 7 | **Unauthorized role changes** | `AuditLog` (`user.updated` where `before.role !== after.role`) | **Any** role elevation (threshold = 1) | Immediate Email + Slack to MD & Primary Admin | Managing Director | Verify against change ticket; revert immediately & invalidate sessions if unapproved. |
| 8 | **Unusual inventory adjustments** | `StockLedger` + `AuditLog` (`inventory.adjust`, `inventory.movement`) | Single adjustment > 200 units OR value > ₹50,000 OR > 20 adjustments/hr | Daily digest + instant Slack for > ₹50k | Inventory Head + Ops | Cross-check physical rack count & CCTV/gate pass; lock account if fraudulent. |
| 9 | **Unexpected product price changes** | `AuditLog` (`product.updated`, `inventory.price_updated`) | `sellingPrice` or `costPrice` change > ±15% OR > 50 SKUs changed in 1h | Slack `#commercial-alerts` + Email | Product Head / MD | Verify authorized price revision; restore prior values from `AuditLog.before` snapshot. |
| 10 | **Bulk record deletion** | `AuditLog` (`product.deleted`, `product.hard_deleted`, `enquiry.deleted`, `backup.deleted`) | > 10 soft deletes/hr OR **any** hard delete / backup delete (threshold = 1) | Instant Slack + Email (P1) | `SEC` + `OPS` | Freeze account immediately; verify backup integrity; prepare point-in-time recovery. |
| 11 | **Unexpected administrator creation** | `AuditLog` (`user.created` where `role === 'super_admin'`) | **Any** `super_admin` creation (threshold = 1) | Instant Email + WhatsApp/SMS to MD (P0) | Managing Director | Confirm written approval; if unauthorized, declare **P0 Incident** (see Volume 03 DR #10). |
| 12 | **Suspicious file uploads** | `app/api/upload` logs + Cloudflare R2 metrics | Any rejected MIME/magic-byte attempt ≥ 3/hr or single user > 50 uploads/hr | Slack `#sec-alerts` | `SEC` / `ENG` | Inspect uploaded keys in R2; delete suspicious objects; audit user session. |
| 13 | **Changes to environment variables** | Vercel Team Audit Log + GitHub Org/Repo Audit Log | **Any** Production env var or GitHub Secret edit (threshold = 1) | Instant Email to Primary & Secondary Admin | `OPS` / `SEC` | Verify change ticket; check `SKIP_ADMIN_AUTH` is NOT set; rotate affected secret if unapproved. |
| 14 | **Unauthorized deployments** | Vercel Deployment Webhooks + GitHub branch push alerts | Any deploy from non-`main` branch or unreviewed direct push to `main` | Slack `#deployments` + Email | `ENG` | Immediately roll back to previous verified Vercel deployment; audit GitHub access. |
| 15 | **Unusual Cloudflare traffic** | Cloudflare Dashboard + Notification Alerts | > 5× normal R2 egress OR spike in 4xx/5xx WAF blocks | Cloudflare Email + Slack | `OPS` | Check hotlinking / scraping / proxy abuse; enable hotlink protection or WAF challenge. |
| 16 | **Unexpected storage usage** | MongoDB Atlas Disk/Data Alert + Cloudflare R2 Storage Alert | Atlas storage > 75% tier limit OR R2 growth > +20% week-over-week | Email + Slack `#ops-alerts` | `DBA` / `OPS` | Identify runaway collection (`auditlogs`, `refreshtokens`, orphaned R2 blobs); clean/scale. |
| 17 | **Unusual infrastructure expenditure** | Billing budgets on Vercel, MongoDB Atlas, Cloudflare, Google Cloud (Gemini) | > 70% monthly budget (Warning) / > 90% (Critical) | Email to MD + `OPS` | Finance + `OPS` | Check runaway AI calls, R2 Class A/B ops, or Vercel bandwidth spike; enforce hard spend caps. |
| 18 | **API error spikes** | **Sentry (`@sentry/nextjs` — to install)** + Vercel Runtime Logs | HTTP 5xx > 1% of requests over 5 min OR > 20 errors/5m | Slack `#eng-alerts` + PagerDuty/Email | `ENG` | Triage stack trace in Sentry; check Atlas connectivity; rollback if correlated with deploy. |
| 19 | **Unexpected outbound network traffic** | Vercel Runtime Logs + Google Gemini Console + GitHub API usage | Outbound requests from proxy routes or Gemini calls > 2× daily norm | Slack `#sec-alerts` | `SEC` / `ENG` | Confirm V-01 SSRF proxy is locked down; revoke & rotate `AI_API_KEY` if quota abused. |

### 5.3 Recommended Monitoring Stack (Low-Cost, Fits Existing Infrastructure)

1. **Error & Performance Monitoring:** **Sentry** (`@sentry/nextjs`) — Free Developer / Team ($26/mo) tier; captures unhandled API 500s, client crashes, and slow DB queries.
2. **External Uptime & SSL Monitoring:** **Better Stack** or **UptimeRobot** (Free/Low-cost) — checks `https://www.regalhoreca.com/`, `/api/categories`, and SSL certificate expiry every 1–5 minutes from India + global nodes.
3. **Log Aggregation & CERT-In 180-Day Retention:** **Vercel Log Drain → Better Stack Logs / Axiom / AWS CloudWatch (`ap-south-1` Mumbai)** — stores structured HTTP & security logs in India for ≥ 180 days.
4. **Database Telemetry:** **MongoDB Atlas Built-in Alerts** — CPU > 80%, Connections > 80%, Disk > 75%, Slow Queries, Replication Lag (free on M10+).
5. **Security Alert Webhook Helper (Custom, ~50 lines):** Enhance `lib/server/audit/logAudit.js` so high-risk actions (`user.created` super_admin, role change, `product.hard_deleted`, `backup.deleted`, `auth.token_reuse_detected`, large `inventory.adjust`) fire a non-blocking Slack/Email webhook immediately.

---

> **Next Volume:** Proceed to **[03 — Complete Backup Strategy (3-2-1-1-0), Retention Policy, 22 DR Runbooks, RTO/RPO & Business Continuity](./03-BACKUP-DR-AND-CONTINUITY.md)**.
