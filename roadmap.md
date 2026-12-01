# MapLead Cloud — Product & Engineering Roadmap

This roadmap outlines the planned evolution of **MapLead Cloud** from a Google Maps lead extraction and cloud sync workspace into a full-featured, monetizable B2B local & web lead intelligence platform.

---

## Current Baseline (Completed)

- [x] Universal Chrome Web Store–ready side-panel extension with website-based automatic account pairing (zero embedded user credentials)
- [x] Tactile 3D extension UI with persistent Light & Dark mode
- [x] Multi-Tool Extension Hub architecture:
  - [x] **Google Maps Extractor** (batch keyword scraping, website enrichment, deduplication, CSV/Excel & Cloud Sync)
  - [x] **Email & Social Extractor** (active tab scan + bulk URL crawler with same-origin `/contact` & `/about` deep scan, one-click Copy Emails, CSV/Excel & Cloud Sync)
  - [x] **List & Table Extractor** (smart auto-detection of tables, directories & repeated cards with live page highlighting, list switching, Next-Page pagination append, CSV/Excel & Cloud Sync)
- [x] Multi-user web workspace with persistent `HttpOnly` cookie sessions and automatic token refresh
- [x] Campaigns & Leads management (search, status pipeline, lead detail drawer, notes, CSV export)
- [x] Production Docker / Coolify deployment support

---

## Phase 1 — Data Quality & High-Intent Lead Intelligence (High Impact / Quick Wins)

**Goal:** Turn raw extracted records into immediately actionable sales prospects with minimal manual sorting.

### 1.1 Automated Opportunity Signals & Lead Scoring
- [ ] Compute a transparent **Lead Score (0–100)** and structured opportunity signals on lead ingest and enrichment:
  - `No Website` (high-value prospect for web design / agency outreach)
  - `Low Rating / Few Reviews` (reputation management & local SEO opportunity)
  - `Has Website, Missing Socials` (social media management opportunity)
  - `Verified Public Email` / `Multi-Channel Contactable`
- [ ] Add quick opportunity filter tabs and sortable score column in the Leads table.

### 1.2 Bulk Actions & Smart Saved Segments
- [ ] Add multi-row checkbox selection in the Leads table with a contextual bulk toolbar:
  - Bulk update CRM stage (`New` → `Qualified` → `Contacted`, etc.)
  - Bulk add/remove tags
  - Bulk export selected leads to CSV
  - Bulk delete with confirmation
- [ ] Add combined multi-criteria filtering (has email, has website, rating range, city, opportunity signal, status) with **Saved Views / Smart Segments** per user.

### 1.3 Cross-Campaign Smart Deduplication & Merging
- [ ] Detect duplicates across campaigns by normalized phone, website domain, or Maps URL key.
- [ ] Merge new enrichment data into existing leads without overwriting user-authored CRM status, tags, or notes.

---

## Phase 2 — Mini-CRM & Outreach Automation

**Goal:** Keep users inside MapLead Cloud after extraction by closing the gap between "found a lead" and "booked a meeting".

### 2.1 AI-Personalized Outreach Generator
- [ ] Inside the Lead Detail Drawer, add a one-click **Draft Outreach** action supporting:
  - Cold Email (subject + concise personalized body)
  - WhatsApp / Direct Message pitch
- [ ] Personalize drafts using real lead attributes (business category, city, Google rating/review count, website description, and detected gaps such as missing website or social links).
- [ ] Support customizable user offer templates (e.g., Web Design, Local SEO, Paid Ads, Reputation Management).

### 2.2 Activity Timeline, Follow-Up Reminders & Quick Launchers
- [ ] Add one-click **WhatsApp Chat** (`wa.me` with normalized phone) and **Compose Email** (`mailto:`) launchers in the Lead Drawer.
- [ ] Add a lightweight **Activity Log** per lead (status changes, notes, outreach sent).
- [ ] Add an optional **Next Follow-Up Date** field with a "Due Today / Overdue" filter in the Leads workspace.

### 2.3 Outbound Webhooks & Native Integrations
- [ ] Allow users to configure outbound webhooks (e.g., Zapier, Make, n8n, custom CRM) triggered when:
  - New leads are synced from the extension
  - A lead moves to `Qualified` or `Won`
- [ ] Add direct **Push to Google Sheets** integration so agencies can share live lead sheets with clients without manual CSV exports.

---

## Phase 3 — Extension Tool Suite Expansion & Deep Enrichment

**Goal:** Expand the multi-tool Chrome Extension into a complete web & lead data extraction suite while deepening buying-intent enrichment.

### 3.1 Additional Extension Extractors
- [ ] **Bulk Page Extractor:** Accept a list of similar detail-page URLs (e.g. from List Extractor) and automatically open/extract uniform fields from every page.
- [ ] **Page Text & Metadata Extractor:** Extract clean readable article/page body copy, SEO meta tags, headings, and structured schema (JSON-LD) for AI research and outreach context.
- [ ] **Shopify Store Extractor (Optional E-commerce Tool):** Extract a store's full product catalog into Shopify-import CSV format (ideal for e-commerce agencies).
- [ ] **Bulk Image Downloader (Optional Utility):** Filter by resolution/format and bulk-download images from any webpage.
- [ ] **Background Auto-Sync Batching:** Optional toggle in Google Maps Extractor to push leads in batches of 20 automatically during long scrapes.
- [ ] **Live Cloud Duplicate Indicator:** Highlight businesses on Google Maps that already exist in the user's cloud workspace.

### 3.2 Website Tech Stack & Ad Pixel Detection
- [ ] Extend website scanning to detect common platforms and marketing maturity signals:
  - CMS / E-commerce: WordPress, Shopify, Wix, Squarespace, Webflow
  - Active Ad Spend Indicators: Google Ads tag, Meta/Facebook Pixel, TikTok Pixel, Google Analytics
  - Technical Hygiene: HTTPS status and mobile viewport meta presence

### 3.3 Email Deliverability Verification
- [ ] Add server-side email verification checks (syntax, disposable domain filter, DNS MX record lookup, role-based classification like `info@` vs personal inbox).
- [ ] Mark email quality (`Verified`, `Role-Based`, `Unreachable`) to protect users' sender reputation before cold outreach.

---

## Phase 4 — SaaS Growth, Analytics & Team Scale

**Goal:** Enable recurring revenue, retention visibility, and multi-seat agency adoption.

### 4.1 Conversion Funnel & Keyword ROI Analytics
- [ ] Add an **Analytics** section showing:
  - Extraction-to-Enrichment rate (% of leads with verified email/socials)
  - Pipeline funnel conversion (`New` → `Qualified` → `Contacted` → `Replied` → `Won`)
  - Best-performing keywords, cities, and business categories by reply/win rate.

### 4.2 Usage Quotas, Plans & Billing
- [ ] Introduce monthly usage meters (synced leads, enriched websites, AI outreach drafts) visible in the account area.
- [ ] Enforce server-side plan limits (`Free`, `Pro`, `Agency`) and integrate subscription billing (Stripe / payment gateway) with automated webhook plan upgrades.

### 4.3 Multi-User Team Workspaces
- [ ] Support shared team workspaces with role-based access (`Owner`, `Manager`, `Sales Rep`).
- [ ] Add lead assignment (`Assignee`) and team-level activity visibility so sales reps never contact the same business twice.

---

## Architectural & Security Guardrails (Non-Negotiable Across All Phases)

- **Universal Extension Distribution:** Extension packages must remain 100% user-agnostic (no personal tokens or account details embedded in downloads).
- **Least-Privilege Permissions:** Keep website access strictly scoped via `activeTab` and `optional_host_permissions` for Chrome Web Store compliance.
- **Session Security:** Keep web authentication strictly in `HttpOnly` cookies with automatic token refresh and origin/header verification on state-changing requests.
- **Data Integrity:** Sanitize and bound all inbound payloads (including URL keys and long text fields) before writing to cloud storage.
- **Clean White-Label UX:** Keep all internal infrastructure details invisible in user-facing copy and error messages.
