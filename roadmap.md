# MapLead Cloud — Product & Engineering Roadmap

This roadmap outlines the planned evolution of **MapLead Cloud** as a focused, Chrome Web Store–compliant local business lead organizer, official website enricher, and B2B mini-CRM platform.

---

## Current Baseline (Completed)

- [x] Single-purpose, Chrome Web Store–compliant side-panel extension (**MapLead — Local Business Organizer & CRM Sync**) with trademark-safe branding, least-privilege permissions, and automatic website-based account pairing (zero embedded user credentials)
- [x] Tactile 3D extension UI with persistent Light & Dark mode and live Cloud Plan & Monthly Quota meter
- [x] Thin-client local business batch collection requiring an authenticated MapLead Cloud account (all scoring, deduplication, and plan-gated CSV exports enforced server-side)
- [x] Built-in **Official Website Enrichment** (per-domain permission prompt, homepage + same-origin `/contact` & `/about` deep scan for public emails, social profiles, and metadata)
- [x] Multi-user web workspace with persistent `HttpOnly` cookie sessions and automatic token refresh
- [x] Campaigns & Leads management (search, status pipeline, lead detail drawer, notes, server-gated CSV export)
- [x] Production Docker / Coolify deployment support with optional official Chrome Web Store Extension ID origin pinning

---

## Phase 1 — Data Quality & High-Intent Lead Intelligence (Completed)

**Goal:** Turn raw business listings into immediately actionable sales prospects with minimal manual sorting.

### 1.1 Automated Opportunity Signals & Lead Scoring
- [x] Compute a transparent **Lead Score (0–100)** and structured opportunity signals on lead ingest and enrichment:
  - `No Website` (high-value prospect for web design / agency outreach)
  - `Low Rating / Few Reviews` (reputation management & local SEO opportunity)
  - `Has Website, Missing Socials` (social media management opportunity)
  - `Verified Public Email` / `Multi-Channel Contactable`
- [x] Add quick opportunity filter tabs and sortable score column in the Leads table.

### 1.2 Bulk Actions & Smart Saved Segments
- [x] Add multi-row checkbox selection in the Leads table with a contextual bulk toolbar:
  - Bulk update CRM stage (`New` → `Qualified` → `Contacted`, etc.)
  - Bulk add/remove tags
  - Bulk export selected leads to CSV
  - Bulk delete with confirmation
- [x] Add combined multi-criteria filtering (has email, has website, rating range, city, opportunity signal, status) with **Saved Views / Smart Segments** per user.

### 1.3 Cross-Campaign Smart Deduplication & Merging
- [x] Detect duplicates across campaigns by normalized phone, website domain, or listing URL key.
- [x] Merge new enrichment data into existing leads without overwriting user-authored CRM status, tags, or notes.

---

## Phase 2 — Mini-CRM & Outreach Automation

**Goal:** Keep users inside MapLead Cloud after collection by closing the gap between "found a business" and "booked a meeting".

### 2.1 Personalized Outreach Generator
- [ ] Inside the Lead Detail Drawer, add a one-click **Draft Outreach** action supporting:
  - Cold Email (subject + concise personalized body)
  - WhatsApp / Direct Message pitch
- [ ] Personalize drafts using real business attributes (category, city, rating/review count, website description, and detected gaps such as missing website or social links).
- [ ] Support customizable user offer templates (e.g., Web Design, Local SEO, Paid Ads, Reputation Management).

### 2.2 Activity Timeline, Follow-Up Reminders & Quick Launchers
- [ ] Add one-click **WhatsApp Chat** (`wa.me` with normalized phone) and **Compose Email** (`mailto:`) launchers in the Lead Drawer.
- [ ] Add a lightweight **Activity Log** per lead (status changes, notes, outreach sent).
- [ ] Add an optional **Next Follow-Up Date** field with a "Due Today / Overdue" filter in the Leads workspace.

### 2.3 Outbound Webhooks & Native Integrations
- [ ] Allow users to configure outbound webhooks (e.g., Zapier, Make, n8n, custom CRM) triggered when:
  - New listings are synced from the extension
  - A lead moves to `Qualified` or `Won`
- [ ] Add direct **Push to Google Sheets** integration so agencies can share live lead sheets with clients without manual CSV exports.

---

## Phase 3 — Deep Business Website Intelligence & Extension Polish

**Goal:** Strengthen the single-purpose local B2B workflow without adding unrelated general-purpose scrapers (any general webpage/table extractor should ship as a separate, standalone extension to protect Chrome Web Store compliance).

### 3.1 Extension Workflow Enhancements
- [ ] **Background Auto-Sync Batching:** Optional toggle to sync listings in batches of 20 automatically during long collection sessions.
- [ ] **Live Cloud Duplicate Indicator:** Highlight businesses that already exist in the user's cloud workspace.
- [ ] **Chrome Web Store Readiness Pack:** Public Privacy Policy page, permission justification notes, and store screenshots.

### 3.2 Website Tech Stack & Marketing Maturity Signals
- [ ] Extend business website enrichment to detect common platforms and marketing signals:
  - CMS / E-commerce: WordPress, Shopify, Wix, Squarespace, Webflow
  - Active Ad Spend Indicators: Google Ads tag, Meta/Facebook Pixel, TikTok Pixel, Google Analytics
  - Technical Hygiene: HTTPS status and mobile viewport meta presence

### 3.3 Email Deliverability Verification
- [ ] Add server-side email verification checks (syntax, disposable domain filter, DNS MX record lookup, role-based classification like `info@` vs personal inbox).
- [ ] Mark email quality (`Verified`, `Role-Based`, `Unreachable`) to protect users' sender reputation before outreach.

---

## Phase 4 — SaaS Growth, Analytics & Team Scale

**Goal:** Enable recurring revenue, retention visibility, and multi-seat agency adoption.

### 4.1 Conversion Funnel & Keyword ROI Analytics
- [ ] Add an **Analytics** section showing:
  - Collection-to-Enrichment rate (% of businesses with public email/socials)
  - Pipeline funnel conversion (`New` → `Qualified` → `Contacted` → `Replied` → `Won`)
  - Best-performing queries, cities, and business categories by reply/win rate.

### 4.2 Usage Quotas, Plans & Billing
- [x] Introduce monthly usage meters (synced leads, connected browsers, plan limits) visible in both the web workspace and the Chrome extension side panel.
- [x] Enforce server-side plan limits (`Free`, `Pro`, `Agency`), connected browser token caps, sliding-window rate limiting, server-gated CSV exports, and production Chrome Web Store Origin pinning.
- [ ] Integrate subscription checkout & automated payment webhooks for self-serve plan upgrades.

### 4.3 Multi-User Team Workspaces
- [ ] Support shared team workspaces with role-based access (`Owner`, `Manager`, `Sales Rep`).
- [ ] Add lead assignment (`Assignee`) and team-level activity visibility so sales reps never contact the same business twice.

---

## Architectural & Security Guardrails (Non-Negotiable Across All Phases)

- **Chrome Web Store Single-Purpose Discipline:** Keep MapLead strictly focused on local business listing organization, official business website enrichment, and MapLead Cloud CRM sync.
- **Universal Extension Distribution:** Extension packages must remain 100% user-agnostic (no personal tokens or account details embedded in downloads).
- **Least-Privilege Permissions:** Keep website access strictly scoped via `host_permissions` (Maps only) and per-domain `optional_host_permissions` requested only on explicit user action.
- **Session Security:** Keep web authentication strictly in `HttpOnly` cookies with automatic token refresh and origin/header verification on state-changing requests.
- **Clean White-Label UX:** Keep all internal infrastructure details invisible in user-facing copy and error messages.
