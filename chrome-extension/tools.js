/**
 * MapLead Multi-Tool Extractors
 * - Email & Social Extractor (Current Page + Bulk URLs with optional Contact/About deep scan)
 * - Smart List & Table Extractor (Auto-detect tables/lists, live highlight, Switch List, Next Page +)
 */

(function initMapLeadTools() {
  function boot() {
    const host = window.MapLeadHost;
    if (!host) return;

    initContactsTool(host);
    initListTool(host);
  }

  if (window.MapLeadHost) {
    boot();
  } else {
    window.addEventListener("maplead:host-ready", boot, { once: true });
  }

  /* ==========================================================================
     Shared Safe Helpers
     ========================================================================== */

  const SOCIAL_DOMAINS = [
    { key: "instagram", label: "Instagram", host: "instagram.com" },
    { key: "linkedin", label: "LinkedIn", host: "linkedin.com" },
    { key: "facebook", label: "Facebook", host: "facebook.com" },
    { key: "youtube", label: "YouTube", host: "youtube.com" },
    { key: "tiktok", label: "TikTok", host: "tiktok.com" },
    { key: "x", label: "X", host: "x.com" },
    { key: "twitter", label: "Twitter", host: "twitter.com" },
    { key: "whatsapp", label: "WhatsApp", host: "wa.me" },
    { key: "whatsapp", label: "WhatsApp", host: "whatsapp.com" },
    { key: "telegram", label: "Telegram", host: "t.me" }
  ];

  function isSafeHttpUrl(raw) {
    if (!raw || typeof raw !== "string") return false;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }

  function formatDisplayUrl(raw) {
    try {
      const u = new URL(raw);
      const path = u.pathname && u.pathname !== "/" ? u.pathname : "";
      return `${u.hostname.replace(/^www\./, "")}${path}`.slice(0, 48);
    } catch {
      return String(raw || "").replace(/^https?:\/\/(www\.)?/, "").slice(0, 48);
    }
  }

  function getSocialPlatformLabel(urlStr) {
    try {
      const hostname = new URL(urlStr).hostname.toLowerCase();
      const match = SOCIAL_DOMAINS.find(
        (item) => hostname === item.host || hostname.endsWith(`.${item.host}`)
      );
      return match ? match.label : hostname.replace(/^www\./, "");
    } catch {
      return "Social";
    }
  }

  async function getActiveHttpTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !isSafeHttpUrl(tab.url)) {
      return null;
    }
    return tab;
  }

  async function ensureTabOriginPermission(tabUrl) {
    try {
      const originPattern = `${new URL(tabUrl).origin}/*`;
      return await chrome.permissions.request({ origins: [originPattern] });
    } catch (error) {
      console.warn("[MapLead] Host permission request failed:", error);
      return false;
    }
  }

  function createEmptyRow(colspan, title, subtitle, iconKind) {
    const tr = document.createElement("tr");
    tr.className = "empty-row";
    const td = document.createElement("td");
    td.colSpan = colspan;

    const wrap = document.createElement("div");
    wrap.className = "empty-state";

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    if (iconKind === "contacts") {
      const rect = document.createElementNS(svgNS, "rect");
      rect.setAttribute("width", "20");
      rect.setAttribute("height", "16");
      rect.setAttribute("x", "2");
      rect.setAttribute("y", "4");
      rect.setAttribute("rx", "2");
      const path = document.createElementNS(svgNS, "path");
      path.setAttribute("d", "m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7");
      svg.appendChild(rect);
      svg.appendChild(path);
    } else {
      [
        ["8", "21", "6", "6"],
        ["8", "21", "12", "12"],
        ["8", "21", "18", "18"],
        ["3", "3.01", "6", "6"],
        ["3", "3.01", "12", "12"],
        ["3", "3.01", "18", "18"]
      ].forEach(([x1, x2, y1, y2]) => {
        const line = document.createElementNS(svgNS, "line");
        line.setAttribute("x1", x1);
        line.setAttribute("x2", x2);
        line.setAttribute("y1", y1);
        line.setAttribute("y2", y2);
        svg.appendChild(line);
      });
    }

    const strong = document.createElement("strong");
    strong.textContent = title;
    const span = document.createElement("span");
    span.textContent = subtitle;

    wrap.appendChild(svg);
    wrap.appendChild(strong);
    wrap.appendChild(span);
    td.appendChild(wrap);
    tr.appendChild(td);
    return tr;
  }

  /* ==========================================================================
     TOOL 1: Email & Social Extractor
     ========================================================================== */

  function initContactsTool(host) {
    const homeContactsCount = document.getElementById("homeContactsCount");
    const btnModePage = document.getElementById("btnContactsModePage");
    const btnModeBulk = document.getElementById("btnContactsModeBulk");
    const bulkPanel = document.getElementById("contactsBulkPanel");
    const urlInput = document.getElementById("contactsUrlInput");
    const deepScanCheckbox = document.getElementById("contactsDeepScan");
    const btnScan = document.getElementById("btnContactsScan");
    const btnScanLabel = document.getElementById("btnContactsScanLabel");

    const metricPages = document.getElementById("contactsMetricPages");
    const metricEmails = document.getElementById("contactsMetricEmails");
    const metricSocials = document.getElementById("contactsMetricSocials");
    const counterEl = document.getElementById("contactsCounter");
    const btnCopyEmails = document.getElementById("btnContactsCopyEmails");

    const progressBox = document.getElementById("contactsProgress");
    const progressStage = document.getElementById("contactsProgressStage");
    const progressCount = document.getElementById("contactsProgressCount");
    const progressFill = document.getElementById("contactsProgressFill");
    const progressSite = document.getElementById("contactsProgressSite");
    const progressDetail = document.getElementById("contactsProgressDetail");

    const tableBody = document.getElementById("contactsTableBody");
    const btnSyncCloud = document.getElementById("btnContactsSyncCloud");
    const btnSyncCloudLabel = document.getElementById("btnContactsSyncCloudLabel");
    const cloudStatus = document.getElementById("contactsCloudStatus");
    const btnExportCsv = document.getElementById("btnContactsExportCsv");
    const btnExportXlsx = document.getElementById("btnContactsExportXlsx");
    const btnClear = document.getElementById("btnContactsClear");

    let mode = "page";
    let isScanning = false;
    let isSyncing = false;
    let results = [];
    let progressHideTimer;
    let copyResetTimer;

    function setMode(nextMode) {
      mode = nextMode === "bulk" ? "bulk" : "page";
      const isBulk = mode === "bulk";
      btnModePage.classList.toggle("is-active", !isBulk);
      btnModeBulk.classList.toggle("is-active", isBulk);
      btnModePage.setAttribute("aria-selected", String(!isBulk));
      btnModeBulk.setAttribute("aria-selected", String(isBulk));
      bulkPanel.hidden = !isBulk;
      if (!isScanning) {
        btnScanLabel.textContent = isBulk ? "Scan Bulk URLs" : "Scan Current Page";
      }
    }

    function setCloudFeedback(message, isError = false) {
      cloudStatus.hidden = false;
      cloudStatus.dataset.error = String(isError);
      cloudStatus.textContent = message;
    }

    function updateProgress({ stage, current, detail, completed, total, failed = false, active = false }) {
      clearTimeout(progressHideTimer);
      progressBox.hidden = false;
      progressBox.dataset.failed = String(failed);
      progressStage.textContent = stage;
      progressCount.textContent = `${active ? completed + 1 : completed}/${total}`;
      progressSite.textContent = current || "—";
      progressSite.title = current || "";
      progressDetail.textContent = detail || "—";
      const pct = total ? Math.round(((completed + (active ? 0.35 : 0)) / total) * 100) : 0;
      progressFill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    }

    function hideProgressSoon() {
      clearTimeout(progressHideTimer);
      progressHideTimer = setTimeout(() => {
        progressBox.hidden = true;
      }, 6500);
    }

    function getUniqueEmails() {
      const set = new Set();
      results.forEach((item) => {
        (item.emails || []).forEach((e) => set.add(e));
      });
      return [...set];
    }

    function render() {
      const uniqueEmails = getUniqueEmails();
      const uniqueSocials = new Set();
      results.forEach((item) => {
        (item.socialLinks || []).forEach((s) => uniqueSocials.add(s));
      });

      metricPages.textContent = String(results.length);
      metricEmails.textContent = String(uniqueEmails.length);
      metricSocials.textContent = String(uniqueSocials.size);
      counterEl.textContent = `${results.length} site${results.length === 1 ? "" : "s"}`;

      if (homeContactsCount) {
        homeContactsCount.textContent =
          uniqueEmails.length > 0
            ? `${uniqueEmails.length} email${uniqueEmails.length === 1 ? "" : "s"}`
            : `${results.length} found`;
      }

      btnCopyEmails.disabled = uniqueEmails.length === 0;
      btnExportCsv.disabled = results.length === 0;
      btnExportXlsx.disabled = results.length === 0;
      btnSyncCloud.disabled = isSyncing || results.length === 0;

      const cloud = host.getCloudState();
      if (!isSyncing) {
        btnSyncCloudLabel.textContent = cloud.connected
          ? `Sync ${results.length || ""} Contacts to Cloud`.replace(/\s+/g, " ").trim()
          : "Connect & Sync to Cloud";
      }

      tableBody.textContent = "";
      if (results.length === 0) {
        tableBody.appendChild(
          createEmptyRow(
            4,
            "No contacts scanned yet",
            "Open any business website and click Scan Current Page, or switch to Bulk URLs.",
            "contacts"
          )
        );
        return;
      }

      const ordered = [...results].reverse().slice(0, 80);
      ordered.forEach((item) => {
        const tr = document.createElement("tr");

        // Column 1: Site title + safe link
        const siteTd = document.createElement("td");
        const titleEl = document.createElement("div");
        titleEl.className = "lead-name";
        titleEl.textContent = item.pageTitle || item.host || formatDisplayUrl(item.url);
        titleEl.title = item.pageTitle || item.url || "";
        siteTd.appendChild(titleEl);

        if (isSafeHttpUrl(item.url)) {
          const link = document.createElement("a");
          link.className = "cell-sub";
          link.href = item.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = item.host || formatDisplayUrl(item.url);
          siteTd.appendChild(link);
        }

        // Column 2: Emails
        const emailTd = document.createElement("td");
        if (item.emails && item.emails.length > 0) {
          const first = document.createElement("span");
          first.className = "lead-email";
          first.textContent = item.emails[0];
          first.title = item.emails.join("\n");
          emailTd.appendChild(first);
          if (item.emails.length > 1) {
            const more = document.createElement("span");
            more.className = "cell-sub";
            more.textContent = `+${item.emails.length - 1} more`;
            emailTd.appendChild(more);
          }
        } else {
          emailTd.textContent = "—";
        }

        // Column 3: Social links
        const socialTd = document.createElement("td");
        if (item.socialLinks && item.socialLinks.length > 0) {
          const labels = [...new Set(item.socialLinks.map(getSocialPlatformLabel))];
          const firstSocial = item.socialLinks[0];
          if (isSafeHttpUrl(firstSocial)) {
            const a = document.createElement("a");
            a.href = firstSocial;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.textContent = labels.slice(0, 2).join(", ");
            a.title = item.socialLinks.join("\n");
            socialTd.appendChild(a);
            if (labels.length > 2) {
              const more = document.createElement("span");
              more.className = "cell-sub";
              more.textContent = `+${labels.length - 2} more`;
              socialTd.appendChild(more);
            }
          } else {
            socialTd.textContent = labels.join(", ");
          }
        } else {
          socialTd.textContent = "—";
        }

        // Column 4: Phone
        const phoneTd = document.createElement("td");
        phoneTd.textContent = (item.phones && item.phones[0]) || "—";
        if (item.phones && item.phones.length > 0) {
          phoneTd.title = item.phones.join("\n");
        }

        tr.appendChild(siteTd);
        tr.appendChild(emailTd);
        tr.appendChild(socialTd);
        tr.appendChild(phoneTd);
        tableBody.appendChild(tr);
      });
    }

    function upsertResult(record) {
      const key = (record.host || record.url || "").toLowerCase();
      const idx = results.findIndex((r) => (r.host || r.url || "").toLowerCase() === key);
      if (idx >= 0) {
        const existing = results[idx];
        results[idx] = {
          ...existing,
          ...record,
          emails: [...new Set([...(existing.emails || []), ...(record.emails || [])])].slice(0, 25),
          phones: [...new Set([...(existing.phones || []), ...(record.phones || [])])].slice(0, 10),
          socialLinks: [...new Set([...(existing.socialLinks || []), ...(record.socialLinks || [])])].slice(0, 15)
        };
      } else {
        results.push(record);
      }
    }

    async function persistResults() {
      await chrome.storage.local.set({ webContactsResults: results });
    }

    function parseContactsFromDocument(doc, baseUrl) {
      const originHost = new URL(baseUrl).hostname.toLowerCase();
      const pageTitle = (doc.title || "").trim().slice(0, 220);
      const metaDescription = (
        doc.querySelector('meta[name="description" i]')?.getAttribute("content") ||
        doc.querySelector('meta[property="og:description" i]')?.getAttribute("content") ||
        ""
      )
        .trim()
        .slice(0, 500);

      const emails = new Set();
      doc.querySelectorAll('a[href^="mailto:" i]').forEach((a) => {
        const raw = (a.getAttribute("href") || "").slice(7).split("?")[0].trim().toLowerCase();
        if (host.isValidEmail(raw)) emails.add(raw);
      });

      const phones = new Set();
      doc.querySelectorAll('a[href^="tel:" i]').forEach((a) => {
        const cleaned = (a.getAttribute("href") || "").slice(4).split("?")[0].trim();
        const digits = cleaned.replace(/\D/g, "");
        if (digits.length >= 7 && digits.length <= 16) phones.add(cleaned);
      });

      const clone = doc.body ? doc.body.cloneNode(true) : null;
      if (clone) {
        clone.querySelectorAll("script, style, noscript, svg, template").forEach((n) => n.remove());
      }
      const visibleText = clone?.textContent || "";

      const emailMatches =
        visibleText.match(/(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}(?![a-z0-9.-])/gi) || [];
      emailMatches.forEach((raw) => {
        const normalized = raw.toLowerCase();
        if (
          host.isValidEmail(normalized) &&
          !/\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(normalized)
        ) {
          emails.add(normalized);
        }
      });

      const phoneMatches =
        visibleText.match(/(?:\+|00)\d{1,3}[\s.-]?(?:\(?\d{1,4}\)?[\s.-]?){2,4}\d{2,4}/g) || [];
      phoneMatches.forEach((raw) => {
        const cleaned = raw.trim().replace(/\s+/g, " ");
        const digits = cleaned.replace(/\D/g, "");
        if (digits.length >= 8 && digits.length <= 15) phones.add(cleaned);
      });

      const socialLinks = new Set();
      const contactSubpages = new Set();
      const contactHintRegex = /\/(contact|contacts|about|about-us|contatti|chi-siamo|impressum|imprint|support|team|connect)\b/i;
      const contactTextRegex = /\b(contact|about|contatti|chi siamo|impressum|imprint|get in touch)\b/i;

      doc.querySelectorAll("a[href]").forEach((a) => {
        const rawHref = a.getAttribute("href");
        if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("javascript:")) return;
        try {
          const resolved = new URL(rawHref, baseUrl);
          if (!["http:", "https:"].includes(resolved.protocol)) return;
          const h = resolved.hostname.toLowerCase();

          const isSocial = SOCIAL_DOMAINS.some((s) => h === s.host || h.endsWith(`.${s.host}`));
          if (isSocial) {
            resolved.hash = "";
            if (!/\/(sharer|share|intent\/tweet|dialog\/)/i.test(resolved.pathname)) {
              socialLinks.add(resolved.href);
            }
            return;
          }

          if (
            h === originHost &&
            resolved.href !== baseUrl &&
            (contactHintRegex.test(resolved.pathname) ||
              contactTextRegex.test((a.textContent || "").trim()))
          ) {
            resolved.hash = "";
            resolved.search = "";
            contactSubpages.add(resolved.href);
          }
        } catch {
          // Ignore malformed links
        }
      });

      return {
        pageTitle,
        metaDescription,
        emails: [...emails].slice(0, 20),
        phones: [...phones].slice(0, 8),
        socialLinks: [...socialLinks].slice(0, 15),
        contactSubpages: [...contactSubpages].slice(0, 2)
      };
    }

    async function fetchAndParseHtml(url, expectedHost) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          credentials: "omit",
          redirect: "follow"
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const finalUrl = new URL(response.url);
        if (!["http:", "https:"].includes(finalUrl.protocol)) {
          throw new Error("Unsupported protocol");
        }
        if (expectedHost && finalUrl.hostname.toLowerCase() !== expectedHost.toLowerCase()) {
          // Allow www. vs apex redirect on same base domain
          const stripWww = (h) => h.replace(/^www\./i, "");
          if (stripWww(finalUrl.hostname.toLowerCase()) !== stripWww(expectedHost.toLowerCase())) {
            throw new Error("Redirected to another domain");
          }
        }
        const contentType = response.headers.get("content-type") || "";
        if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
          throw new Error("Not an HTML page");
        }
        const html = await host.readHtmlResponse(response, 512 * 1024);
        const doc = new DOMParser().parseFromString(html, "text/html");
        return parseContactsFromDocument(doc, finalUrl.href);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    async function scanCurrentPage() {
      const tab = await getActiveHttpTab();
      if (!tab) {
        setCloudFeedback("Open a regular website (http/https) to scan contacts.", true);
        return;
      }

      const tabUrl = new URL(tab.url);
      const tabHost = tabUrl.hostname.toLowerCase();

      const hasAccess = await ensureTabOriginPermission(tab.url);
      if (!hasAccess) {
        setCloudFeedback(`Allow access to ${tabHost} when Chrome prompts so MapLead can scan this page.`, true);
        return;
      }

      isScanning = true;
      btnScan.disabled = true;
      btnScanLabel.textContent = "Scanning…";
      cloudStatus.hidden = true;
      updateProgress({
        stage: "Scanning active page",
        current: tabHost,
        detail: "Reading visible emails, phones & social links…",
        completed: 0,
        total: 1,
        active: true
      });

      try {
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const socialHosts = [
              "instagram.com",
              "linkedin.com",
              "facebook.com",
              "youtube.com",
              "tiktok.com",
              "x.com",
              "twitter.com",
              "wa.me",
              "whatsapp.com",
              "t.me"
            ];
            const isEmail = (v) =>
              v.length <= 254 &&
              /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) &&
              !/\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i.test(v);

            const emails = new Set();
            document.querySelectorAll('a[href^="mailto:" i]').forEach((a) => {
              const raw = (a.getAttribute("href") || "").slice(7).split("?")[0].trim().toLowerCase();
              if (isEmail(raw)) emails.add(raw);
            });

            const phones = new Set();
            document.querySelectorAll('a[href^="tel:" i]').forEach((a) => {
              const cleaned = (a.getAttribute("href") || "").slice(4).split("?")[0].trim();
              const digits = cleaned.replace(/\D/g, "");
              if (digits.length >= 7 && digits.length <= 16) phones.add(cleaned);
            });

            const bodyText = document.body?.innerText || "";
            const emailMatches =
              bodyText.match(/(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}(?![a-z0-9.-])/gi) || [];
            emailMatches.forEach((raw) => {
              const n = raw.toLowerCase();
              if (isEmail(n)) emails.add(n);
            });

            const phoneMatches =
              bodyText.match(/(?:\+|00)\d{1,3}[\s.-]?(?:\(?\d{1,4}\)?[\s.-]?){2,4}\d{2,4}/g) || [];
            phoneMatches.forEach((raw) => {
              const cleaned = raw.trim().replace(/\s+/g, " ");
              const digits = cleaned.replace(/\D/g, "");
              if (digits.length >= 8 && digits.length <= 15) phones.add(cleaned);
            });

            const socialLinks = new Set();
            const contactSubpages = new Set();
            const originHost = location.hostname.toLowerCase();
            const contactHintRegex =
              /\/(contact|contacts|about|about-us|contatti|chi-siamo|impressum|imprint|support|team|connect)\b/i;
            const contactTextRegex =
              /\b(contact|about|contatti|chi siamo|impressum|imprint|get in touch)\b/i;

            document.querySelectorAll("a[href]").forEach((a) => {
              const href = a.href;
              if (!href) return;
              try {
                const u = new URL(href);
                if (!["http:", "https:"].includes(u.protocol)) return;
                const h = u.hostname.toLowerCase();
                if (socialHosts.some((s) => h === s || h.endsWith(`.${s}`))) {
                  u.hash = "";
                  if (!/\/(sharer|share|intent\/tweet|dialog\/)/i.test(u.pathname)) {
                    socialLinks.add(u.href);
                  }
                  return;
                }
                if (
                  h === originHost &&
                  u.href !== location.href &&
                  (contactHintRegex.test(u.pathname) ||
                    contactTextRegex.test((a.textContent || "").trim()))
                ) {
                  u.hash = "";
                  u.search = "";
                  contactSubpages.add(u.href);
                }
              } catch {
                // Ignore invalid links
              }
            });

            const metaDesc =
              document.querySelector('meta[name="description" i]')?.getAttribute("content") ||
              document.querySelector('meta[property="og:description" i]')?.getAttribute("content") ||
              "";

            return {
              url: location.href,
              host: originHost,
              pageTitle: (document.title || "").trim().slice(0, 220),
              metaDescription: metaDesc.trim().slice(0, 500),
              emails: [...emails].slice(0, 20),
              phones: [...phones].slice(0, 8),
              socialLinks: [...socialLinks].slice(0, 15),
              contactSubpages: [...contactSubpages].slice(0, 2)
            };
          }
        });

        const merged = {
          url: result.url,
          host: result.host,
          pageTitle: result.pageTitle,
          metaDescription: result.metaDescription,
          emails: new Set(result.emails || []),
          phones: new Set(result.phones || []),
          socialLinks: new Set(result.socialLinks || []),
          scannedAt: new Date().toISOString()
        };

        // Optional deep scan of same-origin Contact/About pages
        if (deepScanCheckbox.checked && result.contactSubpages && result.contactSubpages.length > 0) {
          const originPattern = `${tabUrl.origin}/*`;
          const granted = await host.ensureCloudPermission(originPattern);
          if (granted) {
            for (let i = 0; i < result.contactSubpages.length; i++) {
              const subUrl = result.contactSubpages[i];
              updateProgress({
                stage: "Deep scanning subpage",
                current: formatDisplayUrl(subUrl),
                detail: `Contact/About page ${i + 1} of ${result.contactSubpages.length}`,
                completed: i + 1,
                total: result.contactSubpages.length + 1,
                active: true
              });
              try {
                const subData = await fetchAndParseHtml(subUrl, tabHost);
                subData.emails.forEach((e) => merged.emails.add(e));
                subData.phones.forEach((p) => merged.phones.add(p));
                subData.socialLinks.forEach((s) => merged.socialLinks.add(s));
              } catch {
                // Non-fatal if a subpage blocks fetch
              }
            }
          }
        }

        const finalRecord = {
          url: merged.url,
          host: merged.host,
          pageTitle: merged.pageTitle,
          metaDescription: merged.metaDescription,
          emails: [...merged.emails].slice(0, 25),
          phones: [...merged.phones].slice(0, 10),
          socialLinks: [...merged.socialLinks].slice(0, 15),
          scannedAt: merged.scannedAt
        };

        upsertResult(finalRecord);
        await persistResults();
        render();

        updateProgress({
          stage: "Page scan complete",
          current: tabHost,
          detail: `${finalRecord.emails.length} email${finalRecord.emails.length === 1 ? "" : "s"} · ${finalRecord.socialLinks.length} social link${finalRecord.socialLinks.length === 1 ? "" : "s"}`,
          completed: 1,
          total: 1
        });
        hideProgressSoon();
      } catch (error) {
        console.error("[MapLead Contacts] Active page scan failed:", error);
        updateProgress({
          stage: "Could not scan page",
          current: tabHost,
          detail: error.message || "Try reloading the page and scanning again.",
          completed: 1,
          total: 1,
          failed: true
        });
        hideProgressSoon();
      } finally {
        isScanning = false;
        btnScan.disabled = false;
        btnScanLabel.textContent = mode === "bulk" ? "Scan Bulk URLs" : "Scan Current Page";
      }
    }

    async function scanBulkUrls() {
      const lines = (urlInput.value || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      if (lines.length === 0) {
        setCloudFeedback("Paste at least one website URL (one per line).", true);
        return;
      }

      const targetsByHost = new Map();
      lines.forEach((raw) => {
        const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        const normalized = host.getPublicWebsite(candidate);
        if (normalized && !targetsByHost.has(normalized.host)) {
          targetsByHost.set(normalized.host, normalized.url);
        }
      });

      const targets = [...targetsByHost.entries()];
      if (targets.length === 0) {
        setCloudFeedback("No valid public website URLs found. Example: https://example.com", true);
        return;
      }

      isScanning = true;
      btnScan.disabled = true;
      btnScanLabel.textContent = "Scanning…";
      cloudStatus.hidden = true;

      updateProgress({
        stage: "Waiting for permission",
        current: `${targets.length} domain${targets.length === 1 ? "" : "s"}`,
        detail: "Approve access to scan the listed websites.",
        completed: 0,
        total: targets.length
      });

      let granted = false;
      try {
        granted = await chrome.permissions.request({
          origins: targets.flatMap(([h]) => [`http://${h}/*`, `https://${h}/*`])
        });
      } catch (err) {
        console.error("[MapLead Contacts] Permission request failed:", err);
      }

      if (!granted) {
        isScanning = false;
        btnScan.disabled = false;
        btnScanLabel.textContent = "Scan Bulk URLs";
        updateProgress({
          stage: "Permission not granted",
          current: "Scan cancelled",
          detail: "Allow domain access to run bulk contact scanning.",
          completed: 0,
          total: targets.length,
          failed: true
        });
        hideProgressSoon();
        return;
      }

      let completed = 0;
      let failed = 0;

      for (const [targetHost, targetUrl] of targets) {
        updateProgress({
          stage: "Scanning website",
          current: targetHost,
          detail: deepScanCheckbox.checked
            ? "Reading homepage & Contact/About links…"
            : "Reading homepage…",
          completed,
          total: targets.length,
          failed: failed > 0,
          active: true
        });

        try {
          const homeData = await fetchAndParseHtml(targetUrl, targetHost);
          const emails = new Set(homeData.emails);
          const phones = new Set(homeData.phones);
          const socials = new Set(homeData.socialLinks);

          if (deepScanCheckbox.checked && homeData.contactSubpages.length > 0) {
            for (const subUrl of homeData.contactSubpages) {
              try {
                const subData = await fetchAndParseHtml(subUrl, targetHost);
                subData.emails.forEach((e) => emails.add(e));
                subData.phones.forEach((p) => phones.add(p));
                subData.socialLinks.forEach((s) => socials.add(s));
              } catch {
                // Ignore individual subpage fetch failure
              }
            }
          }

          upsertResult({
            url: targetUrl,
            host: targetHost,
            pageTitle: homeData.pageTitle || targetHost,
            metaDescription: homeData.metaDescription || "",
            emails: [...emails].slice(0, 25),
            phones: [...phones].slice(0, 10),
            socialLinks: [...socials].slice(0, 15),
            scannedAt: new Date().toISOString()
          });
          await persistResults();
          render();
        } catch (err) {
          failed++;
          console.warn(`[MapLead Contacts] Failed scanning ${targetHost}:`, err);
        }

        completed++;
        updateProgress({
          stage: "Bulk scan in progress",
          current: targetHost,
          detail: `${completed - failed} scanned · ${failed} unavailable`,
          completed,
          total: targets.length,
          failed: failed > 0
        });

        if (completed < targets.length) {
          await new Promise((r) => setTimeout(r, 280));
        }
      }

      updateProgress({
        stage: failed ? "Scan finished with skipped sites" : "Bulk scan complete",
        current: `${targets.length} website${targets.length === 1 ? "" : "s"} checked`,
        detail: `${completed - failed} succeeded · ${failed} unavailable`,
        completed,
        total: targets.length,
        failed: failed > 0
      });
      hideProgressSoon();

      isScanning = false;
      btnScan.disabled = false;
      btnScanLabel.textContent = "Scan Bulk URLs";
    }

    btnModePage.addEventListener("click", () => setMode("page"));
    btnModeBulk.addEventListener("click", () => setMode("bulk"));
    btnScan.addEventListener("click", () => {
      if (isScanning) return;
      if (mode === "bulk") {
        scanBulkUrls();
      } else {
        scanCurrentPage();
      }
    });

    btnCopyEmails.addEventListener("click", async () => {
      const emails = getUniqueEmails();
      if (emails.length === 0) return;
      try {
        await navigator.clipboard.writeText(emails.join("\n"));
        btnCopyEmails.textContent = `Copied ${emails.length}`;
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          btnCopyEmails.textContent = "Copy Emails";
        }, 2200);
      } catch {
        setCloudFeedback("Clipboard copy failed. Use CSV or Excel export instead.", true);
      }
    });

    btnExportCsv.addEventListener("click", () => {
      if (results.length === 0) return;
      const headers = [
        "Page Title",
        "Host",
        "Website URL",
        "Emails",
        "Phones",
        "Social Profiles",
        "Description",
        "Scanned At"
      ];
      const rows = results.map((r) => [
        r.pageTitle || "",
        r.host || "",
        r.url || "",
        (r.emails || []).join("; "),
        (r.phones || []).join("; "),
        (r.socialLinks || []).join("; "),
        r.metaDescription || "",
        r.scannedAt || ""
      ]);
      host.exportMatrixToCsv(headers, rows, "maplead_contacts.csv");
    });

    btnExportXlsx.addEventListener("click", () => {
      if (results.length === 0) return;
      const objects = results.map((r) => ({
        "Page Title": r.pageTitle || "",
        Host: r.host || "",
        "Website URL": r.url || "",
        Emails: (r.emails || []).join("; "),
        Phones: (r.phones || []).join("; "),
        "Social Profiles": (r.socialLinks || []).join("; "),
        Description: r.metaDescription || "",
        "Scanned At": r.scannedAt || ""
      }));
      host.exportObjectsToExcel(objects, "Contacts", "maplead_contacts.xlsx");
    });

    btnSyncCloud.addEventListener("click", async () => {
      if (isSyncing || results.length === 0) return;
      isSyncing = true;
      btnSyncCloud.disabled = true;
      btnSyncCloudLabel.textContent = "Syncing…";
      setCloudFeedback(`Uploading ${results.length} scanned site${results.length === 1 ? "" : "s"} to MapLead Cloud…`);

      try {
        const websiteEnrichment = {};
        const leads = results.map((r) => {
          const websiteInfo = host.getPublicWebsite(r.url);
          const hostKey = websiteInfo?.host || r.host || "";
          if (hostKey) {
            websiteEnrichment[hostKey] = {
              status: "complete",
              pageTitle: r.pageTitle || "",
              metaDescription: r.metaDescription || "",
              emails: r.emails || [],
              socialLinks: r.socialLinks || [],
              fetchedAt: r.scannedAt || new Date().toISOString()
            };
          }
          return {
            name: (r.pageTitle || r.host || "Website Contact").slice(0, 180),
            category: "Web Contact",
            phone: (r.phones && r.phones[0]) || "",
            website: r.url || "",
            description: r.metaDescription || "",
            keyword: "Email & Social Extractor",
            scrapedAt: r.scannedAt || new Date().toISOString()
          };
        });

        const summary = await host.syncLeadsToCloudBatch({
          leads,
          websiteEnrichment,
          defaultCampaignName: "Email & Social Extraction",
          keywords: ["Email & Social Extractor"],
          onProgress: ({ batchNum, totalBatches }) => {
            if (totalBatches > 1) {
              btnSyncCloudLabel.textContent = `Syncing ${batchNum}/${totalBatches}…`;
            }
          }
        });

        if (summary.needsAuth) {
          cloudStatus.hidden = true;
        } else {
          setCloudFeedback(
            `Synced ${summary.totalReceived} contacts · ${summary.totalInserted} new · ${summary.totalUpdated} updated`
          );
        }
      } catch (error) {
        console.error("[MapLead Contacts] Cloud sync failed:", error);
        setCloudFeedback(error.message || "Could not reach MapLead Cloud.", true);
      } finally {
        isSyncing = false;
        render();
      }
    });

    btnClear.addEventListener("click", async () => {
      if (results.length === 0) return;
      if (!confirm("Clear all scanned contacts?")) return;
      results = [];
      cloudStatus.hidden = true;
      await persistResults();
      render();
    });

    window.addEventListener("maplead:cloud-changed", render);

    // Hydrate stored contact results
    chrome.storage.local.get("webContactsResults").then(({ webContactsResults = [] }) => {
      if (Array.isArray(webContactsResults)) {
        results = webContactsResults;
      }
      render();
    });
  }

  /* ==========================================================================
     TOOL 2: Smart List & Table Extractor
     ========================================================================== */

  function initListTool(host) {
    const homeListsCount = document.getElementById("homeListsCount");
    const btnDetect = document.getElementById("btnListDetect");
    const btnDetectLabel = document.getElementById("btnListDetectLabel");
    const btnSwitch = document.getElementById("btnListSwitch");
    const candidateIndexEl = document.getElementById("listCandidateIndex");
    const btnNextPage = document.getElementById("btnListNextPage");

    const pageSourceEl = document.getElementById("listPageSource");
    const metricFoundEl = document.getElementById("listMetricFound");
    const metricRowsEl = document.getElementById("listMetricRows");
    const metricColsEl = document.getElementById("listMetricCols");
    const counterEl = document.getElementById("listCounter");
    const paginationHintEl = document.getElementById("listPaginationHint");

    const tableHead = document.getElementById("listTableHead");
    const tableBody = document.getElementById("listTableBody");

    const btnSyncCloud = document.getElementById("btnListSyncCloud");
    const btnSyncCloudLabel = document.getElementById("btnListSyncCloudLabel");
    const cloudStatus = document.getElementById("listCloudStatus");
    const btnExportCsv = document.getElementById("btnListExportCsv");
    const btnExportXlsx = document.getElementById("btnListExportXlsx");
    const btnClear = document.getElementById("btnListClear");

    let isBusy = false;
    let isSyncing = false;
    let activeTabId = null;
    let state = {
      sourceUrl: "",
      sourceTitle: "",
      candidateCount: 0,
      candidateIndex: 0,
      candidateSignature: "",
      hasNextPage: false,
      pagesCaptured: 0,
      headers: [],
      rows: []
    };

    function setCloudFeedback(message, isError = false) {
      cloudStatus.hidden = false;
      cloudStatus.dataset.error = String(isError);
      cloudStatus.textContent = message;
    }

    async function persistState() {
      await chrome.storage.local.set({ webListResults: state });
    }

    async function clearPageHighlight(tabId) {
      const targetTabId = tabId || activeTabId;
      if (!targetTabId) return;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: targetTabId },
          func: () => {
            const box = document.getElementById("__maplead_list_highlight__");
            if (box) box.remove();
            if (window.__MAPLEAD_LIST_STATE__?.cleanup) {
              window.__MAPLEAD_LIST_STATE__.cleanup();
            }
          }
        });
      } catch {
        // Tab may have been closed or navigated to restricted page
      }
    }

    function render() {
      const rowCount = state.rows.length;
      const colCount = state.headers.length;

      pageSourceEl.textContent = state.sourceUrl
        ? formatDisplayUrl(state.sourceUrl)
        : "—";
      pageSourceEl.title = state.sourceUrl || "";
      metricFoundEl.textContent = String(state.candidateCount || 0);
      metricRowsEl.textContent = String(rowCount);
      metricColsEl.textContent = String(colCount);
      counterEl.textContent = `${rowCount} row${rowCount === 1 ? "" : "s"}`;

      candidateIndexEl.textContent =
        state.candidateCount > 0
          ? `${state.candidateIndex + 1}/${state.candidateCount}`
          : "0/0";

      paginationHintEl.textContent =
        state.pagesCaptured > 1
          ? `${state.pagesCaptured} pages`
          : state.hasNextPage
            ? "Next page ready"
            : "";

      if (homeListsCount) {
        homeListsCount.textContent = `${rowCount} row${rowCount === 1 ? "" : "s"}`;
      }

      btnSwitch.disabled = isBusy || state.candidateCount <= 1;
      btnNextPage.disabled = isBusy || !state.hasNextPage || rowCount === 0;
      btnExportCsv.disabled = rowCount === 0;
      btnExportXlsx.disabled = rowCount === 0;
      btnSyncCloud.disabled = isSyncing || rowCount === 0;

      const cloud = host.getCloudState();
      if (!isSyncing) {
        btnSyncCloudLabel.textContent = cloud.connected
          ? `Sync ${rowCount || ""} Rows to Cloud`.replace(/\s+/g, " ").trim()
          : "Connect & Sync to Cloud";
      }

      // Render headers safely
      tableHead.textContent = "";
      const headTr = document.createElement("tr");
      const displayHeaders = colCount > 0 ? state.headers : ["Column 1", "Column 2", "Link"];
      displayHeaders.forEach((h) => {
        const th = document.createElement("th");
        th.textContent = h;
        headTr.appendChild(th);
      });
      tableHead.appendChild(headTr);

      // Render rows safely (never innerHTML)
      tableBody.textContent = "";
      if (rowCount === 0) {
        tableBody.appendChild(
          createEmptyRow(
            displayHeaders.length,
            "No list detected yet",
            "Open any directory, search results page, or table and click Detect Lists on Page.",
            "lists"
          )
        );
        return;
      }

      const previewRows = state.rows.slice(0, 80);
      previewRows.forEach((row) => {
        const tr = document.createElement("tr");
        displayHeaders.forEach((_, colIdx) => {
          const td = document.createElement("td");
          const val = String(row[colIdx] ?? "").trim();
          if (isSafeHttpUrl(val)) {
            const a = document.createElement("a");
            a.href = val;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.textContent = formatDisplayUrl(val);
            a.title = val;
            td.appendChild(a);
          } else {
            td.textContent = val || "—";
            if (val) td.title = val;
          }
          tr.appendChild(td);
        });
        tableBody.appendChild(tr);
      });
    }

    // Runs inside the active webpage to detect tables & repeated card lists
    function injectedListDetector(action, requestedIndex, preferredSignature) {
      function isVisible(el) {
        if (!el || el.nodeType !== 1) return false;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width >= 30 && rect.height >= 14;
      }

      function cleanText(str) {
        return String(str || "").replace(/\s+/g, " ").trim();
      }

      function isIgnoredContainer(el) {
        if (!el) return true;
        if (el.closest("nav, header, footer, aside[role='navigation'], [role='navigation'], [role='menubar'], [role='menu']")) {
          return true;
        }
        const tag = el.tagName.toLowerCase();
        return ["script", "style", "svg", "noscript", "head", "select", "datalist"].includes(tag);
      }

      function getItemSignature(el) {
        const tag = el.tagName.toLowerCase();
        const cls = [...el.classList]
          .filter((c) => c && !/^(active|selected|hover|focus|odd|even|first|last|is-|has-)/i.test(c) && c.length < 40)
          .slice(0, 3)
          .sort()
          .join(".");
        return cls ? `${tag}.${cls}` : tag;
      }

      function findNextPageElement() {
        const relNext = document.querySelector('a[rel="next"], link[rel="next"][href]');
        if (relNext && relNext.tagName === "A" && isVisible(relNext)) return relNext;

        const candidates = [...document.querySelectorAll("a[href], button, [role='button']")];
        const nextRegex = /^(next|next page|more|load more|show more|suivant|avanti|siguiente|weiter|›|»|→|>)$/i;
        const ariaRegex = /\b(next|next page|load more|show more)\b/i;

        for (const el of candidates) {
          if (!isVisible(el)) continue;
          if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;
          const text = cleanText(el.textContent);
          const aria = cleanText(el.getAttribute("aria-label") || el.getAttribute("title") || "");
          if ((text.length <= 20 && nextRegex.test(text)) || ariaRegex.test(aria)) {
            return el;
          }
        }
        return null;
      }

      function highlightElement(el) {
        let box = document.getElementById("__maplead_list_highlight__");
        if (!box) {
          box = document.createElement("div");
          box.id = "__maplead_list_highlight__";
          Object.assign(box.style, {
            position: "fixed",
            pointerEvents: "none",
            zIndex: "2147483646",
            border: "2.5px solid #2563eb",
            background: "rgba(37, 99, 235, 0.08)",
            borderRadius: "8px",
            boxShadow: "0 0 0 3px rgba(37, 99, 235, 0.18)",
            transition: "all 150ms ease"
          });
          document.body.appendChild(box);
        }

        const positionBox = () => {
          if (!el || !document.contains(el)) {
            box.style.display = "none";
            return;
          }
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) {
            box.style.display = "none";
            return;
          }
          box.style.display = "block";
          box.style.left = `${Math.max(0, rect.left - 3)}px`;
          box.style.top = `${Math.max(0, rect.top - 3)}px`;
          box.style.width = `${Math.min(window.innerWidth, rect.width + 6)}px`;
          box.style.height = `${Math.min(window.innerHeight, rect.height + 6)}px`;
        };

        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
        setTimeout(positionBox, 120);
        positionBox();

        if (window.__MAPLEAD_LIST_STATE__?.cleanup) {
          window.__MAPLEAD_LIST_STATE__.cleanup();
        }
        const onReflow = () => positionBox();
        window.addEventListener("scroll", onReflow, true);
        window.addEventListener("resize", onReflow);
        return () => {
          window.removeEventListener("scroll", onReflow, true);
          window.removeEventListener("resize", onReflow);
        };
      }

      function extractFromTable(table) {
        const allRows = [...table.querySelectorAll("tr")].filter((tr) => isVisible(tr));
        if (allRows.length < 2) return null;

        let headers = [];
        let dataStartIdx = 0;

        const theadRow = table.querySelector("thead tr");
        if (theadRow) {
          headers = [...theadRow.children].map((c, idx) => cleanText(c.textContent) || `Column ${idx + 1}`);
          const bodyRows = [...table.querySelectorAll("tbody tr")].filter((tr) => isVisible(tr));
          if (bodyRows.length > 0) {
            const rows = bodyRows.map((tr) => {
              const cells = [...tr.children].map((td) => cleanText(td.textContent));
              const link = tr.querySelector("a[href]")?.href || "";
              return { cells, link };
            });
            const hasLinks = rows.some((r) => r.link);
            const colCount = Math.max(headers.length, ...rows.map((r) => r.cells.length));
            while (headers.length < colCount) headers.push(`Column ${headers.length + 1}`);
            if (hasLinks) headers.push("Link");
            const matrix = rows
              .filter((r) => r.cells.some((c) => c.length > 0))
              .map((r) => {
                const padded = Array.from({ length: colCount }, (_, i) => r.cells[i] || "");
                if (hasLinks) padded.push(r.link);
                return padded;
              });
            return { headers: headers.slice(0, 12), rows: matrix.map((m) => m.slice(0, 12)) };
          }
        }

        const firstCells = [...allRows[0].children];
        const firstIsHeader = firstCells.every((c) => c.tagName === "TH");
        if (firstIsHeader) {
          headers = firstCells.map((c, idx) => cleanText(c.textContent) || `Column ${idx + 1}`);
          dataStartIdx = 1;
        }

        const dataRows = allRows.slice(dataStartIdx).map((tr) => {
          const cells = [...tr.children].map((td) => cleanText(td.textContent));
          const link = tr.querySelector("a[href]")?.href || "";
          return { cells, link };
        });

        const colCount = Math.max(headers.length, ...dataRows.map((r) => r.cells.length));
        if (colCount === 0 || dataRows.length === 0) return null;
        if (headers.length === 0) {
          headers = Array.from({ length: colCount }, (_, i) => `Column ${i + 1}`);
        } else {
          while (headers.length < colCount) headers.push(`Column ${headers.length + 1}`);
        }
        const hasLinks = dataRows.some((r) => r.link);
        if (hasLinks) headers.push("Link");

        const matrix = dataRows
          .filter((r) => r.cells.some((c) => c.length > 0))
          .map((r) => {
            const padded = Array.from({ length: colCount }, (_, i) => r.cells[i] || "");
            if (hasLinks) padded.push(r.link);
            return padded;
          });

        return { headers: headers.slice(0, 12), rows: matrix.map((m) => m.slice(0, 12)) };
      }

      function extractFromRepeatedItems(items) {
        const extracted = items.map((item) => {
          const pieces = [];
          const seen = new Set();

          const walk = (node) => {
            if (!node || pieces.length >= 8) return;
            if (node.nodeType === 1) {
              const tag = node.tagName.toLowerCase();
              if (["script", "style", "svg", "noscript", "button"].includes(tag)) return;
              const hasBlockChild = [...node.children].some((ch) =>
                ["div", "p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "article", "section", "dl", "tr"].includes(
                  ch.tagName.toLowerCase()
                )
              );
              if (!hasBlockChild) {
                const txt = cleanText(node.textContent);
                if (txt && txt.length <= 240 && !seen.has(txt)) {
                  seen.add(txt);
                  pieces.push(txt);
                }
                return;
              }
              [...node.children].forEach(walk);
            }
          };

          walk(item);

          if (pieces.length === 0) {
            const fallback = cleanText(item.textContent).slice(0, 240);
            if (fallback) pieces.push(fallback);
          }

          const linkEl = item.matches("a[href]") ? item : item.querySelector("a[href]");
          const link = linkEl && /^https?:/i.test(linkEl.href) ? linkEl.href : "";
          const mailtoEl = item.querySelector('a[href^="mailto:" i]');
          const email = mailtoEl
            ? (mailtoEl.getAttribute("href") || "").slice(7).split("?")[0].trim()
            : "";
          const telEl = item.querySelector('a[href^="tel:" i]');
          const phone = telEl
            ? (telEl.getAttribute("href") || "").slice(4).split("?")[0].trim()
            : "";

          return { pieces, link, email, phone };
        });

        const valid = extracted.filter((e) => e.pieces.length > 0);
        if (valid.length < 2) return null;

        const maxCols = Math.min(6, Math.max(...valid.map((v) => v.pieces.length)));
        const hasLink = valid.some((v) => v.link);
        const hasEmail = valid.some((v) => v.email);
        const hasPhone = valid.some((v) => v.phone);

        const headers = [];
        for (let i = 0; i < maxCols; i++) {
          headers.push(i === 0 ? "Title" : `Field ${i + 1}`);
        }
        if (hasEmail) headers.push("Email");
        if (hasPhone) headers.push("Phone");
        if (hasLink) headers.push("Link");

        const rows = valid.map((v) => {
          const row = Array.from({ length: maxCols }, (_, i) => v.pieces[i] || "");
          if (hasEmail) row.push(v.email);
          if (hasPhone) row.push(v.phone);
          if (hasLink) row.push(v.link);
          return row;
        });

        return { headers, rows };
      }

      function discoverCandidates() {
        const candidates = [];

        // 1. HTML Tables
        document.querySelectorAll("table").forEach((table) => {
          if (!isVisible(table) || isIgnoredContainer(table)) return;
          const data = extractFromTable(table);
          if (!data || data.rows.length < 2) return;
          const avgText =
            data.rows.reduce((sum, r) => sum + r.join(" ").length, 0) / data.rows.length;
          if (avgText < 6) return;
          candidates.push({
            el: table,
            signature: `table:${getItemSignature(table)}`,
            score: data.rows.length * Math.min(data.headers.length, 6) * Math.min(avgText / 12, 4) * 1.25,
            headers: data.headers,
            rows: data.rows
          });
        });

        // 2. Repeated sibling cards/rows
        const containers = document.querySelectorAll("main, section, div, ul, ol, tbody");
        const seenContainers = new Set();

        containers.forEach((container) => {
          if (seenContainers.has(container) || !isVisible(container) || isIgnoredContainer(container)) {
            return;
          }
          if (container.tagName === "TABLE" || container.tagName === "TBODY") return;

          const visibleChildren = [...container.children].filter(
            (ch) => isVisible(ch) && !isIgnoredContainer(ch)
          );
          if (visibleChildren.length < 3) return;

          const groups = new Map();
          visibleChildren.forEach((ch) => {
            const sig = getItemSignature(ch);
            if (!groups.has(sig)) groups.set(sig, []);
            groups.get(sig).push(ch);
          });

          let bestGroup = null;
          let bestSig = "";
          groups.forEach((items, sig) => {
            if (items.length >= 3 && (!bestGroup || items.length > bestGroup.length)) {
              bestGroup = items;
              bestSig = sig;
            }
          });

          if (!bestGroup) return;

          const data = extractFromRepeatedItems(bestGroup);
          if (!data || data.rows.length < 3) return;

          const avgText =
            data.rows.reduce((sum, r) => sum + r.join(" ").length, 0) / data.rows.length;
          // Skip tiny tag clouds / nav pills
          if (avgText < 12) return;

          seenContainers.add(container);
          candidates.push({
            el: container,
            signature: `list:${getItemSignature(container)}>${bestSig}`,
            score: data.rows.length * Math.min(data.headers.length, 5) * Math.min(avgText / 15, 4),
            headers: data.headers,
            rows: data.rows
          });
        });

        // Sort highest score first and deduplicate nested containers with same row count
        candidates.sort((a, b) => b.score - a.score);
        const filtered = [];
        for (const cand of candidates) {
          const isDuplicate = filtered.some(
            (existing) =>
              (existing.el.contains(cand.el) || cand.el.contains(existing.el)) &&
              Math.abs(existing.rows.length - cand.rows.length) <= 1
          );
          if (!isDuplicate) {
            filtered.push(cand);
          }
          if (filtered.length >= 8) break;
        }
        return filtered;
      }

      if (action === "click_next") {
        const nextBtn = findNextPageElement();
        if (!nextBtn) return { clicked: false };
        nextBtn.scrollIntoView({ behavior: "smooth", block: "center" });
        nextBtn.click();
        return { clicked: true };
      }

      let candidateList = window.__MAPLEAD_LIST_STATE__?.candidates || [];
      if (action === "detect" || candidateList.length === 0) {
        candidateList = discoverCandidates();
      }

      if (candidateList.length === 0) {
        return {
          found: 0,
          index: 0,
          headers: [],
          rows: [],
          hasNextPage: false,
          sourceUrl: location.href,
          sourceTitle: document.title || ""
        };
      }

      let idx = 0;
      if (action === "switch" && typeof requestedIndex === "number") {
        idx = ((requestedIndex % candidateList.length) + candidateList.length) % candidateList.length;
      } else if (preferredSignature) {
        const matchedIdx = candidateList.findIndex((c) => c.signature === preferredSignature);
        idx = matchedIdx >= 0 ? matchedIdx : 0;
      }

      const chosen = candidateList[idx];
      const cleanup = highlightElement(chosen.el);
      window.__MAPLEAD_LIST_STATE__ = {
        candidates: candidateList,
        activeIndex: idx,
        cleanup
      };

      return {
        found: candidateList.length,
        index: idx,
        signature: chosen.signature,
        headers: chosen.headers,
        rows: chosen.rows,
        hasNextPage: Boolean(findNextPageElement()),
        sourceUrl: location.href,
        sourceTitle: document.title || ""
      };
    }

    async function runDetectOrSwitch(action, nextIdx = 0) {
      if (isBusy) return;
      const tab = await getActiveHttpTab();
      if (!tab) {
        setCloudFeedback("Open a regular website (http/https) to detect lists or tables.", true);
        return;
      }

      const hasAccess = await ensureTabOriginPermission(tab.url);
      if (!hasAccess) {
        const hostLabel = formatDisplayUrl(tab.url).split("/")[0];
        setCloudFeedback(`Allow access to ${hostLabel} when Chrome prompts so MapLead can detect lists on this page.`, true);
        return;
      }

      isBusy = true;
      btnDetect.disabled = true;
      btnSwitch.disabled = true;
      btnNextPage.disabled = true;
      btnDetectLabel.textContent = action === "switch" ? "Switching…" : "Detecting…";
      cloudStatus.hidden = true;

      try {
        activeTabId = tab.id;
        const [{ result }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: injectedListDetector,
          args: [action, nextIdx, ""]
        });

        if (!result || result.found === 0) {
          setCloudFeedback("No repeating list or table found on this page.", true);
          state = {
            ...state,
            sourceUrl: tab.url,
            sourceTitle: tab.title || "",
            candidateCount: 0,
            candidateIndex: 0,
            candidateSignature: "",
            hasNextPage: false,
            pagesCaptured: 0,
            headers: [],
            rows: []
          };
        } else {
          state = {
            sourceUrl: result.sourceUrl || tab.url,
            sourceTitle: result.sourceTitle || tab.title || "",
            candidateCount: result.found,
            candidateIndex: result.index,
            candidateSignature: result.signature || "",
            hasNextPage: Boolean(result.hasNextPage),
            pagesCaptured: 1,
            headers: result.headers || [],
            rows: result.rows || []
          };
        }

        await persistState();
        render();
      } catch (error) {
        console.error("[MapLead List] Detection failed:", error);
        setCloudFeedback(error.message || "Could not inspect this page.", true);
      } finally {
        isBusy = false;
        btnDetect.disabled = false;
        btnDetectLabel.textContent = "Detect Lists on Page";
        render();
      }
    }

    async function handleNextPageAppend() {
      if (isBusy || !state.hasNextPage) return;
      const tab = await getActiveHttpTab();
      if (!tab) return;

      const hasAccess = await ensureTabOriginPermission(tab.url);
      if (!hasAccess) {
        setCloudFeedback("Allow site access when Chrome prompts to load the next page.", true);
        return;
      }

      isBusy = true;
      btnDetect.disabled = true;
      btnSwitch.disabled = true;
      btnNextPage.disabled = true;
      btnNextPage.textContent = "Loading…";
      cloudStatus.hidden = true;

      try {
        activeTabId = tab.id;
        const [{ result: clickRes }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: injectedListDetector,
          args: ["click_next", 0, ""]
        });

        if (!clickRes?.clicked) {
          state.hasNextPage = false;
          setCloudFeedback("No active Next Page button found.", true);
          return;
        }

        // Wait for either full navigation or SPA DOM update
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            chrome.tabs.onUpdated.removeListener(onUpdated);
            resolve();
          };
          const onUpdated = (updatedTabId, info) => {
            if (updatedTabId === tab.id && info.status === "complete") {
              setTimeout(finish, 450);
            }
          };
          chrome.tabs.onUpdated.addListener(onUpdated);
          setTimeout(finish, 2000);
        });

        const [{ result: nextRes }] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: injectedListDetector,
          args: ["detect", 0, state.candidateSignature || ""]
        });

        if (!nextRes || !nextRes.rows || nextRes.rows.length === 0) {
          setCloudFeedback("Loaded next page, but no matching list rows were found.", true);
          return;
        }

        // Deduplicate & append new rows
        const existingKeys = new Set(state.rows.map((r) => r.join("|").toLowerCase()));
        const targetColLen = Math.max(state.headers.length, (nextRes.headers || []).length);
        while (state.headers.length < targetColLen) {
          state.headers.push(nextRes.headers[state.headers.length] || `Column ${state.headers.length + 1}`);
        }

        let addedCount = 0;
        nextRes.rows.forEach((row) => {
          const normalized = Array.from({ length: targetColLen }, (_, i) => row[i] || "");
          const key = normalized.join("|").toLowerCase();
          if (!existingKeys.has(key)) {
            existingKeys.add(key);
            state.rows.push(normalized);
            addedCount++;
          }
        });

        state.hasNextPage = Boolean(nextRes.hasNextPage);
        state.candidateCount = nextRes.found || state.candidateCount;
        state.candidateIndex = nextRes.index ?? state.candidateIndex;
        state.pagesCaptured = (state.pagesCaptured || 1) + 1;

        await persistState();
        setCloudFeedback(
          addedCount > 0
            ? `Added ${addedCount} new row${addedCount === 1 ? "" : "s"} from page ${state.pagesCaptured}.`
            : "Reached end of list — no new unique rows found."
        );
      } catch (error) {
        console.error("[MapLead List] Next page capture failed:", error);
        setCloudFeedback(error.message || "Could not load the next page.", true);
      } finally {
        isBusy = false;
        btnDetect.disabled = false;
        btnNextPage.textContent = "Next Page +";
        render();
      }
    }

    btnDetect.addEventListener("click", () => runDetectOrSwitch("detect", 0));
    btnSwitch.addEventListener("click", () =>
      runDetectOrSwitch("switch", (state.candidateIndex || 0) + 1)
    );
    btnNextPage.addEventListener("click", handleNextPageAppend);

    btnExportCsv.addEventListener("click", () => {
      if (state.rows.length === 0) return;
      host.exportMatrixToCsv(state.headers, state.rows, "maplead_list_export.csv");
    });

    btnExportXlsx.addEventListener("click", () => {
      if (state.rows.length === 0) return;
      const objects = state.rows.map((row) => {
        const obj = {};
        state.headers.forEach((h, i) => {
          const key = obj[h] !== undefined ? `${h} (${i + 1})` : h;
          obj[key] = row[i] || "";
        });
        return obj;
      });
      host.exportObjectsToExcel(objects, "Extracted List", "maplead_list_export.xlsx");
    });

    btnSyncCloud.addEventListener("click", async () => {
      if (isSyncing || state.rows.length === 0) return;
      isSyncing = true;
      btnSyncCloud.disabled = true;
      btnSyncCloudLabel.textContent = "Syncing…";
      setCloudFeedback(`Uploading ${state.rows.length} row${state.rows.length === 1 ? "" : "s"} to MapLead Cloud…`);

      try {
        const sourceHost = state.sourceUrl ? formatDisplayUrl(state.sourceUrl).split("/")[0] : "Web List";
        const websiteEnrichment = {};
        const emailRegex = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
        const phoneRegex = /(?:\+|00)?[\d][\d\s().-]{6,16}\d/;

        const leads = state.rows.map((row, idx) => {
          let name = "";
          let website = "";
          let phone = "";
          let email = "";
          const extras = [];

          row.forEach((cell, colIdx) => {
            const val = String(cell || "").trim();
            if (!val) return;
            const header = state.headers[colIdx] || `Field ${colIdx + 1}`;
            if (!website && isSafeHttpUrl(val)) {
              website = val;
              return;
            }
            if (!email && emailRegex.test(val)) {
              const m = val.match(emailRegex);
              if (m && host.isValidEmail(m[0].toLowerCase())) {
                email = m[0].toLowerCase();
              }
            }
            if (!phone && phoneRegex.test(val) && !isSafeHttpUrl(val) && val.length <= 28) {
              const digits = val.replace(/\D/g, "");
              if (digits.length >= 7 && digits.length <= 15) {
                phone = val;
                return;
              }
            }
            if (!name) {
              name = val;
            } else {
              extras.push(`${header}: ${val}`);
            }
          });

          const resolvedWebsite = website || state.sourceUrl || "";
          if (email && resolvedWebsite) {
            const webInfo = host.getPublicWebsite(resolvedWebsite);
            if (webInfo?.host) {
              websiteEnrichment[webInfo.host] = {
                status: "complete",
                emails: [email],
                socialLinks: [],
                fetchedAt: new Date().toISOString()
              };
            }
          }

          return {
            name: (name || `Row ${idx + 1}`).slice(0, 180),
            category: `Web List (${sourceHost})`.slice(0, 100),
            phone,
            website: resolvedWebsite,
            description: extras.join(" | ").slice(0, 900),
            keyword: state.sourceTitle || sourceHost,
            scrapedAt: new Date().toISOString()
          };
        });

        const summary = await host.syncLeadsToCloudBatch({
          leads,
          websiteEnrichment,
          defaultCampaignName: state.sourceTitle
            ? `List: ${state.sourceTitle.slice(0, 60)}`
            : `List: ${sourceHost}`,
          keywords: [sourceHost],
          onProgress: ({ batchNum, totalBatches }) => {
            if (totalBatches > 1) {
              btnSyncCloudLabel.textContent = `Syncing ${batchNum}/${totalBatches}…`;
            }
          }
        });

        if (summary.needsAuth) {
          cloudStatus.hidden = true;
        } else {
          setCloudFeedback(
            `Synced ${summary.totalReceived} rows · ${summary.totalInserted} new · ${summary.totalUpdated} updated`
          );
        }
      } catch (error) {
        console.error("[MapLead List] Cloud sync failed:", error);
        setCloudFeedback(error.message || "Could not reach MapLead Cloud.", true);
      } finally {
        isSyncing = false;
        render();
      }
    });

    btnClear.addEventListener("click", async () => {
      await clearPageHighlight();
      if (state.rows.length === 0 && state.candidateCount === 0) return;
      state = {
        sourceUrl: "",
        sourceTitle: "",
        candidateCount: 0,
        candidateIndex: 0,
        candidateSignature: "",
        hasNextPage: false,
        pagesCaptured: 0,
        headers: [],
        rows: []
      };
      cloudStatus.hidden = true;
      await persistState();
      render();
    });

    window.addEventListener("maplead:view-changed", (event) => {
      if (event.detail?.previousView === "lists" && event.detail?.view !== "lists") {
        clearPageHighlight();
      }
    });

    window.addEventListener("maplead:cloud-changed", render);

    // Hydrate stored list results
    chrome.storage.local.get("webListResults").then(({ webListResults }) => {
      if (webListResults && Array.isArray(webListResults.rows)) {
        state = {
          ...state,
          ...webListResults
        };
      }
      render();
    });
  }
})();
