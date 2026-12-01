/**
 * MapLead — Local Business Organizer & Official Website Enricher
 * Side-Panel Controller
 */

document.addEventListener("DOMContentLoaded", async () => {
  const keywordInput = document.getElementById("keywordInput");
  const btnStart = document.getElementById("btnStart");
  const btnPause = document.getElementById("btnPause");
  const btnResume = document.getElementById("btnResume");
  const btnStop = document.getElementById("btnStop");
  const btnExportCsv = document.getElementById("btnExportCsv");
  const btnExportXlsx = document.getElementById("btnExportXlsx");
  const btnEnrichWebsites = document.getElementById("btnEnrichWebsites");
  const btnEnrichLabel = document.getElementById("btnEnrichLabel");
  const btnDeduplicate = document.getElementById("btnDeduplicate");
  const btnClear = document.getElementById("btnClear");

  const statusBadge = document.getElementById("statusBadge");
  const displayActiveKeyword = document.getElementById("displayActiveKeyword");
  const metricDiscovered = document.getElementById("metricDiscovered");
  const metricProcessed = document.getElementById("metricProcessed");
  const metricSaved = document.getElementById("metricSaved");
  const liveCounter = document.getElementById("liveCounter");
  const leadsTableBody = document.getElementById("leadsTableBody");
  const enrichmentProgress = document.getElementById("enrichmentProgress");
  const enrichmentStage = document.getElementById("enrichmentStage");
  const enrichmentCount = document.getElementById("enrichmentCount");
  const enrichmentProgressBar = document.getElementById("enrichmentProgressBar");
  const enrichmentProgressFill = document.getElementById("enrichmentProgressFill");
  const enrichmentCurrentSite = document.getElementById("enrichmentCurrentSite");
  const enrichmentResult = document.getElementById("enrichmentResult");

  // Cloud Sync elements
  const btnCloudSettings = document.getElementById("btnCloudSettings");
  const btnThemeToggle = document.getElementById("btnThemeToggle");
  const cloudToggleLabel = document.getElementById("cloudToggleLabel");
  const cloudSettingsPanel = document.getElementById("cloudSettingsPanel");
  const cloudConnectedView = document.getElementById("cloudConnectedView");
  const cloudSignInView = document.getElementById("cloudSignInView");
  const cloudConnectedEmail = document.getElementById("cloudConnectedEmail");
  const cloudConnectedHost = document.getElementById("cloudConnectedHost");
  const btnCloudWebConnect = document.getElementById("btnCloudWebConnect");
  const btnDisconnectCloud = document.getElementById("btnDisconnectCloud");
  const btnCloseCloudConnected = document.getElementById("btnCloseCloudConnected");
  const cloudAdvancedDetails = document.getElementById("cloudAdvancedDetails");
  const cloudApiUrlInput = document.getElementById("cloudApiUrl");
  const cloudSyncTokenInput = document.getElementById("cloudSyncToken");
  const cloudCampaignNameInput = document.getElementById("cloudCampaignName");
  const btnSaveCloudConfig = document.getElementById("btnSaveCloudConfig");
  const btnCloseCloudConfig = document.getElementById("btnCloseCloudConfig");
  const cloudConfigStatus = document.getElementById("cloudConfigStatus");
  const btnSyncCloud = document.getElementById("btnSyncCloud");
  const btnSyncCloudLabel = document.getElementById("btnSyncCloudLabel");
  const cloudSyncStatus = document.getElementById("cloudSyncStatus");

  let latestStore = {};
  let isEnrichingWebsites = false;
  let isSyncingCloud = false;
  let isConnectingCloud = false;
  let clearConfirmArmed = false;
  let clearConfirmTimer;
  let enrichmentProgressTimer;
  let enrichmentMessageTimer;

  function applyTheme(theme) {
    const resolved = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = resolved;
    if (btnThemeToggle) {
      const isDark = resolved === "dark";
      btnThemeToggle.setAttribute("aria-pressed", String(isDark));
      btnThemeToggle.title = isDark ? "Switch to light mode" : "Switch to dark mode";
      btnThemeToggle.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    }
  }

  // Apply stored or system-preferred theme immediately
  const systemPrefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
  const { uiTheme: savedTheme } = await chrome.storage.local.get("uiTheme");
  applyTheme(savedTheme || (systemPrefersDark ? "dark" : "light"));

  if (btnThemeToggle) {
    btnThemeToggle.addEventListener("click", async () => {
      const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(nextTheme);
      await chrome.storage.local.set({ uiTheme: nextTheme });
    });
  }

  // Load default public Cloud App URL from cloud-config.json if bundled
  try {
    await new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "CLOUD_BOOTSTRAP" }, () => resolve());
    });
  } catch {
    // Ignore if background service worker is waking up
  }

  const data = await chrome.storage.local.get([
    "leads",
    "keywords",
    "currentKeywordIndex",
    "scraperState",
    "stats",
    "websiteEnrichment",
    "cloudConfig",
    "defaultCloudApiUrl"
  ]);
  latestStore = data;

  if (data.keywords && data.keywords.length > 0) {
    keywordInput.value = data.keywords.join("\n");
  }

  hydrateCloudConfigInputs(data.cloudConfig, data.defaultCloudApiUrl);
  updateUI(data);

  chrome.storage.onChanged.addListener((_changes, areaName) => {
    if (areaName === "local") {
      chrome.storage.local.get(
        [
          "leads",
          "keywords",
          "currentKeywordIndex",
          "scraperState",
          "stats",
          "websiteEnrichment",
          "cloudConfig",
          "defaultCloudApiUrl"
        ],
        (updatedData) => {
          const wasConnected = Boolean(
            latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken
          );
          const isNowConnected = Boolean(
            updatedData.cloudConfig?.apiBaseUrl && updatedData.cloudConfig?.syncToken
          );
          latestStore = updatedData;
          updateUI(updatedData);
          if (!wasConnected && isNowConnected) {
            setCloudConfigFeedback(
              `Connected as ${updatedData.cloudConfig.userEmail || "your account"}.`
            );
          }
        }
      );
    }
  });

  btnStart.addEventListener("click", () => {
    const rawText = keywordInput.value.trim();
    if (!rawText) {
      setCloudSyncFeedback("Enter at least one search query above first.", true);
      keywordInput.focus();
      return;
    }
    cloudSyncStatus.hidden = true;
    const keywords = rawText.split("\n").map((k) => k.trim()).filter((k) => k.length > 0);
    chrome.runtime.sendMessage({ action: "START_EXTRACTION", keywords });
  });

  btnPause.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "PAUSE_EXTRACTION" });
  });

  btnResume.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "RESUME_EXTRACTION" });
  });

  btnStop.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "STOP_EXTRACTION" });
  });

  btnEnrichWebsites.addEventListener("click", enrichWebsites);

  btnCloudSettings.addEventListener("click", () => {
    const isConnected = Boolean(
      latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken
    );
    const knownUrl =
      latestStore.cloudConfig?.apiBaseUrl ||
      latestStore.defaultCloudApiUrl ||
      cloudApiUrlInput.value.trim();

    if (!isConnected && knownUrl && cloudSettingsPanel.hidden) {
      cloudSettingsPanel.hidden = false;
      hydrateCloudConfigInputs(latestStore.cloudConfig, latestStore.defaultCloudApiUrl);
      updateCloudPanelState(latestStore.cloudConfig, latestStore.defaultCloudApiUrl);
      handleCloudWebConnect();
      return;
    }

    cloudSettingsPanel.hidden = !cloudSettingsPanel.hidden;
    if (!cloudSettingsPanel.hidden) {
      cloudConfigStatus.hidden = true;
      hydrateCloudConfigInputs(latestStore.cloudConfig, latestStore.defaultCloudApiUrl);
      updateCloudPanelState(latestStore.cloudConfig, latestStore.defaultCloudApiUrl);
    }
  });

  btnCloseCloudConfig.addEventListener("click", () => {
    cloudSettingsPanel.hidden = true;
  });
  btnCloseCloudConnected.addEventListener("click", () => {
    cloudSettingsPanel.hidden = true;
  });
  btnCloudWebConnect.addEventListener("click", handleCloudWebConnect);
  btnDisconnectCloud.addEventListener("click", handleDisconnectCloud);
  cloudCampaignNameInput.addEventListener("change", handleCampaignNameChange);
  btnSaveCloudConfig.addEventListener("click", handleSaveCloudConfig);
  btnSyncCloud.addEventListener("click", syncLeadsToCloud);

  function resetClearConfirm() {
    clearConfirmArmed = false;
    clearTimeout(clearConfirmTimer);
    btnClear.textContent = "Clear";
  }

  btnClear.addEventListener("click", async () => {
    const currentLeads = latestStore.leads || [];
    if (currentLeads.length === 0) return;

    if (!clearConfirmArmed) {
      clearConfirmArmed = true;
      btnClear.textContent = "Confirm?";
      setCloudSyncFeedback("Click Confirm? again within 4 seconds to clear all saved listings.");
      clearTimeout(clearConfirmTimer);
      clearConfirmTimer = setTimeout(resetClearConfirm, 4000);
      return;
    }

    resetClearConfirm();
    const resetData = {
      leads: [],
      websiteEnrichment: {},
      stats: { totalFound: 0, totalProcessed: 0 },
      currentKeywordIndex: 0
    };
    await chrome.storage.local.set(resetData);
    latestStore = { ...latestStore, ...resetData };
    setCloudSyncFeedback("All saved listings cleared.");
    updateUI(latestStore);
  });

  // Remove duplicate listings using normalized phone, Maps URL, or business name
  btnDeduplicate.addEventListener("click", async () => {
    const { leads = [] } = await chrome.storage.local.get("leads");
    if (leads.length === 0) {
      setCloudSyncFeedback("No listings available to deduplicate.", true);
      return;
    }

    const seenIdentifiers = new Set();
    const uniqueLeads = [];

    for (const lead of leads) {
      const phoneDigits = lead.phone ? lead.phone.replace(/\D/g, "") : null;
      const cleanUrl = lead.mapsUrl ? lead.mapsUrl.split("?")[0] : null;
      const nameKey = lead.name ? lead.name.trim().toLowerCase() : null;

      const phoneIdentifier = phoneDigits && phoneDigits.length >= 7 ? `phone:${phoneDigits}` : null;
      const urlIdentifier = cleanUrl ? `url:${cleanUrl}` : null;
      const nameIdentifier = nameKey ? `name:${nameKey}` : null;

      const isSeen =
        (phoneIdentifier && seenIdentifiers.has(phoneIdentifier)) ||
        (urlIdentifier && seenIdentifiers.has(urlIdentifier)) ||
        (nameIdentifier && seenIdentifiers.has(nameIdentifier));

      if (!isSeen) {
        if (phoneIdentifier) seenIdentifiers.add(phoneIdentifier);
        if (urlIdentifier) seenIdentifiers.add(urlIdentifier);
        if (nameIdentifier) seenIdentifiers.add(nameIdentifier);
        uniqueLeads.push(lead);
      }
    }

    const removedCount = leads.length - uniqueLeads.length;

    await chrome.storage.local.set({
      leads: uniqueLeads,
      stats: { totalFound: uniqueLeads.length, totalProcessed: uniqueLeads.length }
    });

    setCloudSyncFeedback(
      removedCount > 0
        ? `Removed ${removedCount} duplicate${removedCount === 1 ? "" : "s"} · ${uniqueLeads.length} unique listings kept.`
        : `All ${uniqueLeads.length} listings are already unique.`
    );
  });

  btnExportCsv.addEventListener("click", async () => {
    const { leads = [], websiteEnrichment = {} } = await chrome.storage.local.get([
      "leads",
      "websiteEnrichment"
    ]);
    if (leads.length === 0) {
      setCloudSyncFeedback("No saved listings available to export.", true);
      return;
    }
    exportToCsv(prepareExportData(leads, websiteEnrichment));
  });

  btnExportXlsx.addEventListener("click", async () => {
    const { leads = [], websiteEnrichment = {} } = await chrome.storage.local.get([
      "leads",
      "websiteEnrichment"
    ]);
    if (leads.length === 0) {
      setCloudSyncFeedback("No saved listings available to export.", true);
      return;
    }
    exportToExcel(prepareExportData(leads, websiteEnrichment));
  });

  /* ==========================================================================
     Official Business Website Enrichment (Homepage + Same-Origin Contact/About)
     ========================================================================== */

  async function enrichWebsites() {
    if (isEnrichingWebsites) return;

    const leads = latestStore.leads || [];
    const enrichmentCache = latestStore.websiteEnrichment || {};
    const websitesByHost = new Map();

    for (const lead of leads) {
      const website = getPublicWebsite(lead.website);
      if (website && enrichmentCache[website.host]?.status !== "complete") {
        websitesByHost.set(website.host, website.url);
      }
    }

    const websites = [...websitesByHost.entries()];
    if (websites.length === 0) {
      showEnrichmentMessage("All enriched");
      return;
    }

    isEnrichingWebsites = true;
    btnEnrichWebsites.disabled = true;
    setEnrichButtonText("Working…");
    updateEnrichmentProgress({
      stage: "Waiting for permission",
      current: `${websites.length} business domain${websites.length === 1 ? "" : "s"}`,
      details: "Chrome will request access to these listed domains only.",
      completed: 0,
      total: websites.length
    });

    let granted = false;
    try {
      granted = await chrome.permissions.request({
        origins: websites.flatMap(([host]) => [`http://${host}/*`, `https://${host}/*`])
      });
    } catch (error) {
      console.error("[MapLead] Website permission request failed:", error);
    }

    if (!granted) {
      isEnrichingWebsites = false;
      updateUI(latestStore);
      showEnrichmentMessage("Not granted");
      updateEnrichmentProgress({
        stage: "Permission not granted",
        current: "No websites were checked",
        details: "Allow access to the listed business domains to enrich.",
        completed: 0,
        total: websites.length
      });
      hideEnrichmentProgressAfterDelay();
      return;
    }

    let completed = 0;
    let failed = 0;
    for (const [host, url] of websites) {
      setEnrichButtonText("Working…");
      updateEnrichmentProgress({
        stage: "Checking business website",
        current: host,
        details: "Scanning homepage & Contact/About pages…",
        completed,
        total: websites.length,
        failed,
        active: true
      });

      let enrichment;
      let fetchedSuccessfully = false;
      try {
        const result = await fetchWebsiteDetails(url, host);
        enrichment = {
          ...result,
          status: "complete",
          fetchedAt: new Date().toISOString()
        };
        fetchedSuccessfully = true;
      } catch (error) {
        failed++;
        console.warn(`[MapLead] Could not enrich ${host}:`, error);
        enrichment = {
          status: "failed",
          error: error.message,
          fetchedAt: new Date().toISOString()
        };
      }

      try {
        await saveWebsiteEnrichment(host, enrichment);
      } catch (error) {
        if (fetchedSuccessfully) failed++;
        console.error(`[MapLead] Could not save enrichment for ${host}:`, error);
      }

      completed++;
      const emailsFound = enrichment.emails?.length || 0;
      const socialLinksFound = enrichment.socialLinks?.length || 0;
      updateEnrichmentProgress({
        stage: fetchedSuccessfully ? "Website enriched" : "Website unavailable",
        current: host,
        details: fetchedSuccessfully
          ? emailsFound || socialLinksFound
            ? `${emailsFound} email${emailsFound === 1 ? "" : "s"} · ${socialLinksFound} social${socialLinksFound === 1 ? "" : "s"}`
            : "No public contact details found"
          : "Could not read this website. Try again later.",
        completed,
        total: websites.length,
        failed
      });

      if (completed < websites.length) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }

    isEnrichingWebsites = false;
    try {
      const { websiteEnrichment = {} } = await chrome.storage.local.get("websiteEnrichment");
      latestStore.websiteEnrichment = websiteEnrichment;
    } catch (error) {
      console.error("[MapLead] Could not reload enrichment data:", error);
      updateUI(latestStore);
      showEnrichmentMessage("Load failed");
      hideEnrichmentProgressAfterDelay();
      return;
    }

    updateUI(latestStore);
    showEnrichmentMessage(failed ? `${completed - failed} done · ${failed} failed` : `${completed} enriched`);
    updateEnrichmentProgress({
      stage: failed ? "Enrichment finished with errors" : "Enrichment complete",
      current: "All listed business websites checked",
      details: `${completed - failed} succeeded · ${failed} failed`,
      completed,
      total: websites.length,
      failed
    });
    hideEnrichmentProgressAfterDelay();
  }

  async function saveWebsiteEnrichment(origin, enrichment) {
    const { websiteEnrichment = {} } = await chrome.storage.local.get("websiteEnrichment");
    websiteEnrichment[origin] = enrichment;
    await chrome.storage.local.set({ websiteEnrichment });
  }

  async function fetchHtmlDocument(url, expectedHost) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        credentials: "omit",
        redirect: "follow"
      });
      if (!response.ok) throw new Error(`Website returned HTTP ${response.status}`);

      const requestedUrl = new URL(url);
      const finalUrl = new URL(response.url);
      if (
        finalUrl.hostname.toLowerCase() !== expectedHost ||
        !["http:", "https:"].includes(finalUrl.protocol) ||
        (requestedUrl.protocol === "https:" && finalUrl.protocol !== "https:")
      ) {
        throw new Error("Website redirected to a different domain");
      }

      const contentType = response.headers.get("content-type") || "";
      if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
        throw new Error("Website did not return an HTML page");
      }

      const html = await readHtmlResponse(response, 512 * 1024);
      const doc = new DOMParser().parseFromString(html, "text/html");
      return { doc, finalUrl };
    } catch (error) {
      if (error.name === "AbortError") throw new Error("Website request timed out");
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function extractContactsFromDocument(doc, baseUrl, emailsSet, socialsSet) {
    // 1. Explicit mailto links
    doc.querySelectorAll('a[href^="mailto:"]').forEach((link) => {
      const raw = (link.getAttribute("href") || "").slice(7).split("?")[0];
      const decoded = safeDecodeURIComponent(raw).trim().toLowerCase();
      if (isValidEmail(decoded)) emailsSet.add(decoded);
    });

    // 2. Visible text emails (excluding scripts/styles/svgs)
    const visibleContent = doc.body?.cloneNode(true);
    visibleContent?.querySelectorAll("script, style, noscript, svg").forEach((node) => node.remove());
    const emailMatches = (visibleContent?.textContent || "").match(
      /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}(?![a-z0-9.-])/gi
    ) || [];
    emailMatches.forEach((email) => {
      const normalized = email.toLowerCase();
      if (isValidEmail(normalized)) emailsSet.add(normalized);
    });

    // 3. Public social profiles (excluding generic share buttons)
    const socialHosts = [
      "facebook.com",
      "instagram.com",
      "linkedin.com",
      "youtube.com",
      "tiktok.com",
      "x.com",
      "twitter.com",
      "wa.me",
      "t.me"
    ];
    const sharePathPattern = /\/(sharer|share|intent\/|shareArticle|dialog\/share|pin\/create)/i;

    doc.querySelectorAll("a[href]").forEach((link) => {
      try {
        const href = link.getAttribute("href") || "";
        const socialUrl = new URL(href, baseUrl);
        const hostname = socialUrl.hostname.toLowerCase();
        if (
          ["http:", "https:"].includes(socialUrl.protocol) &&
          socialHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`)) &&
          !sharePathPattern.test(socialUrl.pathname) &&
          socialUrl.pathname.length > 1
        ) {
          socialUrl.hash = "";
          socialsSet.add(socialUrl.href);
        }
      } catch {
        // Ignore malformed links
      }
    });
  }

  function findSameOriginContactPages(doc, baseUrl, expectedHost) {
    const contactPattern =
      /(\/(contact|contact-us|contacts|about|about-us|contatti|chi-siamo|kontakt|impressum|contacto|a-propos|nous-contacter|تماس|درباره)([/?#]|$))|\b(contact us|get in touch|about us|contatti|impressum|kontakt)\b/i;
    const candidates = new Set();

    doc.querySelectorAll("a[href]").forEach((link) => {
      try {
        const href = link.getAttribute("href") || "";
        if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) {
          return;
        }
        const resolved = new URL(href, baseUrl);
        if (
          resolved.hostname.toLowerCase() !== expectedHost ||
          !["http:", "https:"].includes(resolved.protocol) ||
          resolved.pathname === baseUrl.pathname
        ) {
          return;
        }
        if (/\.(pdf|jpg|jpeg|png|gif|svg|webp|zip|mp4|css|js)$/i.test(resolved.pathname)) {
          return;
        }
        const linkText = (link.textContent || "").trim();
        if (contactPattern.test(resolved.pathname) || contactPattern.test(linkText)) {
          resolved.hash = "";
          candidates.add(resolved.href);
        }
      } catch {
        // Ignore invalid URLs
      }
    });

    // Prioritize Contact pages before About pages, capped at 2 follow-up fetches
    return [...candidates]
      .sort((a, b) => {
        const aIsContact = /contact|contatti|kontakt|impressum|تماس/i.test(a) ? 0 : 1;
        const bIsContact = /contact|contatti|kontakt|impressum|تماس/i.test(b) ? 0 : 1;
        return aIsContact - bIsContact;
      })
      .slice(0, 2);
  }

  async function fetchWebsiteDetails(url, expectedHost) {
    const { doc, finalUrl } = await fetchHtmlDocument(url, expectedHost);

    const description =
      doc.querySelector('meta[name="description" i]')?.content ||
      doc.querySelector('meta[property="og:description" i]')?.content ||
      "";

    const emails = new Set();
    const socialLinks = new Set();
    extractContactsFromDocument(doc, finalUrl, emails, socialLinks);

    // Follow up to 2 same-origin Contact/About pages if no email was found on the homepage
    if (emails.size === 0 || socialLinks.size === 0) {
      const subPages = findSameOriginContactPages(doc, finalUrl, expectedHost);
      for (const subUrl of subPages) {
        try {
          const subRes = await fetchHtmlDocument(subUrl, expectedHost);
          extractContactsFromDocument(subRes.doc, subRes.finalUrl, emails, socialLinks);
          if (emails.size > 0 && socialLinks.size > 0) break;
        } catch {
          // Best-effort sub-page scan; keep homepage results intact
        }
      }
    }

    return {
      pageTitle: (doc.title || "").trim().slice(0, 250),
      metaDescription: description.trim().slice(0, 1000),
      emails: [...emails].slice(0, 10),
      socialLinks: [...socialLinks].slice(0, 10)
    };
  }

  async function readHtmlResponse(response, maxBytes) {
    if (!response.body) throw new Error("Website response was empty");

    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;

    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = value.subarray(0, maxBytes - totalBytes);
      chunks.push(chunk);
      totalBytes += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) {
        await reader.cancel();
        break;
      }
    }
    if (totalBytes >= maxBytes) await reader.cancel();

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    chunks.forEach((chunk) => {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    });
    return new TextDecoder().decode(bytes);
  }

  function safeDecodeURIComponent(value) {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  function getPublicWebsite(value) {
    try {
      const url = new URL(value);
      const hostname = url.hostname.toLowerCase();
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        !hostname.includes(".") ||
        hostname.includes(":") ||
        /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) ||
        /(^|\.)((localhost|local|internal|test|invalid|example))$/.test(hostname) ||
        (url.port && !((url.protocol === "http:" && url.port === "80") ||
          (url.protocol === "https:" && url.port === "443")))
      ) {
        return null;
      }

      url.hash = "";
      return { host: hostname, url: url.href };
    } catch {
      return null;
    }
  }

  function isValidEmail(email) {
    if (!email || email.length > 254) return false;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return false;
    if (/\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?)$/i.test(email)) return false;
    const domain = email.split("@")[1] || "";
    if (/(^|\.)(example\.com|example\.org|sentry\.io|wixpress\.com|yourdomain\.com|domain\.com)$/i.test(domain)) {
      return false;
    }
    return true;
  }

  function setEnrichButtonText(label) {
    if (btnEnrichLabel) {
      btnEnrichLabel.textContent = label;
    } else {
      btnEnrichWebsites.textContent = label;
    }
  }

  function showEnrichmentMessage(message) {
    setEnrichButtonText(message);
    clearTimeout(enrichmentMessageTimer);
    enrichmentMessageTimer = setTimeout(() => updateUI(latestStore), 3500);
  }

  function updateEnrichmentProgress({ stage, current, details, completed, total, failed = 0, active = false }) {
    clearTimeout(enrichmentProgressTimer);
    enrichmentProgress.hidden = false;
    enrichmentStage.textContent = stage;
    enrichmentCount.textContent = `${active ? completed + 1 : completed}/${total}`;
    enrichmentCurrentSite.textContent = current;
    enrichmentCurrentSite.title = current;
    enrichmentResult.textContent = details;

    const percent = total ? Math.round(((completed + (active ? 0.35 : 0)) / total) * 100) : 0;
    enrichmentProgressBar.setAttribute("aria-valuenow", String(percent));
    enrichmentProgressFill.style.width = `${percent}%`;
    enrichmentProgress.dataset.failed = String(failed > 0);
  }

  function hideEnrichmentProgressAfterDelay() {
    clearTimeout(enrichmentProgressTimer);
    enrichmentProgressTimer = setTimeout(() => {
      enrichmentProgress.hidden = true;
    }, 7000);
  }

  function getEnrichmentForLead(lead, enrichmentCache) {
    const website = getPublicWebsite(lead.website);
    return website ? enrichmentCache[website.host] || {} : {};
  }

  function prepareExportData(leads, enrichmentCache) {
    return leads.map((lead) => {
      const enrichment = getEnrichmentForLead(lead, enrichmentCache);
      return {
        ...lead,
        websitePageTitle: enrichment.pageTitle || "",
        websiteDescription: enrichment.metaDescription || "",
        publicEmails: (enrichment.emails || []).join("; "),
        socialProfiles: (enrichment.socialLinks || []).join("; "),
        websiteCheckedAt: enrichment.fetchedAt || ""
      };
    });
  }

  function updateUI(store) {
    latestStore = store;
    const state = store.scraperState || "IDLE";
    const leads = store.leads || [];
    const websiteEnrichment = store.websiteEnrichment || {};
    const stats = store.stats || { totalFound: 0, totalProcessed: 0 };
    const keywords = store.keywords || [];
    const idx = store.currentKeywordIndex || 0;

    statusBadge.textContent = state;
    statusBadge.className = `badge badge-${state.toLowerCase()}`;

    if (state === "RUNNING") {
      btnStart.disabled = true;
      btnStart.style.display = "none";
      btnPause.disabled = false;
      btnPause.style.display = "inline-flex";
      btnResume.style.display = "none";
      btnStop.disabled = false;
      btnStop.style.display = "inline-flex";
    } else if (state === "PAUSED") {
      btnStart.disabled = true;
      btnStart.style.display = "none";
      btnPause.style.display = "none";
      btnResume.style.display = "inline-flex";
      btnResume.disabled = false;
      btnStop.disabled = false;
      btnStop.style.display = "inline-flex";
    } else {
      btnStart.disabled = false;
      btnStart.style.display = "inline-flex";
      btnPause.disabled = true;
      btnPause.style.display = "none";
      btnResume.style.display = "none";
      btnStop.disabled = true;
      btnStop.style.display = "none";
    }

    displayActiveKeyword.textContent = state !== "IDLE" && keywords[idx] ? keywords[idx] : "—";
    metricDiscovered.textContent = stats.totalFound || 0;
    metricProcessed.textContent = stats.totalProcessed || 0;
    metricSaved.textContent = leads.length;
    liveCounter.textContent = `${leads.length} lead${leads.length === 1 ? "" : "s"}`;

    btnExportCsv.disabled = leads.length === 0;
    btnExportXlsx.disabled = leads.length === 0;
    btnDeduplicate.disabled = leads.length === 0;
    btnClear.disabled = leads.length === 0;
    if (leads.length === 0) resetClearConfirm();
    btnSyncCloud.disabled = isSyncingCloud || leads.length === 0;

    const hasCloudConfig = Boolean(store.cloudConfig?.apiBaseUrl && store.cloudConfig?.syncToken);
    btnCloudSettings.dataset.connected = String(hasCloudConfig);
    cloudToggleLabel.textContent = hasCloudConfig ? "Cloud On" : "Cloud";
    if (!isSyncingCloud) {
      btnSyncCloudLabel.textContent = hasCloudConfig
        ? `Sync ${leads.length || ""} to Cloud`.replace(/\s+/g, " ").trim()
        : "Connect & Sync to Cloud";
    }
    updateCloudPanelState(store.cloudConfig, store.defaultCloudApiUrl);

    const pendingWebsiteCount = new Set(
      leads
        .map((lead) => getPublicWebsite(lead.website))
        .filter((website) => website && websiteEnrichment[website.host]?.status !== "complete")
        .map((website) => website.host)
    ).size;
    btnEnrichWebsites.disabled = isEnrichingWebsites || pendingWebsiteCount === 0;
    if (!isEnrichingWebsites) {
      setEnrichButtonText(pendingWebsiteCount === 0 && leads.length ? "Enriched" : "Enrich Sites");
    }

    renderTable(leads, websiteEnrichment);
  }

  /* ==========================================================================
     Cloud Account & Batch Sync
     ========================================================================== */

  function hydrateCloudConfigInputs(config = {}, defaultCloudApiUrl = "") {
    const resolvedUrl = config?.apiBaseUrl || defaultCloudApiUrl || "";
    if (resolvedUrl) cloudApiUrlInput.value = resolvedUrl;
    if (config?.syncToken) cloudSyncTokenInput.value = config.syncToken;
    if (config?.campaignName !== undefined) cloudCampaignNameInput.value = config.campaignName || "";
    cloudAdvancedDetails.open = !resolvedUrl;
  }

  function updateCloudPanelState(config = {}, defaultCloudApiUrl = "") {
    const isConnected = Boolean(config?.apiBaseUrl && config?.syncToken);
    cloudConnectedView.hidden = !isConnected;
    cloudSignInView.hidden = isConnected;

    if (isConnected) {
      cloudConnectedEmail.textContent = config.userEmail || config.userName || "Connected to Cloud";
      try {
        cloudConnectedHost.textContent = new URL(config.apiBaseUrl).host;
      } catch {
        cloudConnectedHost.textContent = config.apiBaseUrl;
      }
      if (document.activeElement !== cloudCampaignNameInput) {
        cloudCampaignNameInput.value = config.campaignName || "";
      }
    } else if (!cloudApiUrlInput.value && (config?.apiBaseUrl || defaultCloudApiUrl)) {
      cloudApiUrlInput.value = config?.apiBaseUrl || defaultCloudApiUrl;
    }
  }

  function normalizeCloudUrl(raw) {
    const trimmed = String(raw || "").trim().replace(/\/+$/, "");
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
      if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
        return null;
      }
      return {
        baseUrl: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, ""),
        originPattern: `${parsed.origin}/*`
      };
    } catch {
      return null;
    }
  }

  function setCloudConfigFeedback(message, isError = false) {
    cloudConfigStatus.hidden = false;
    cloudConfigStatus.dataset.error = String(isError);
    cloudConfigStatus.textContent = message;
  }

  function setCloudSyncFeedback(message, isError = false) {
    cloudSyncStatus.hidden = false;
    cloudSyncStatus.dataset.error = String(isError);
    cloudSyncStatus.textContent = message;
  }

  async function ensureCloudPermission(originPattern) {
    try {
      return await chrome.permissions.request({ origins: [originPattern] });
    } catch (error) {
      console.error("[MapLead] Cloud host permission failed:", error);
      return false;
    }
  }

  async function handleCloudWebConnect() {
    if (isConnectingCloud) return;

    const rawUrl =
      cloudApiUrlInput.value.trim() ||
      latestStore.defaultCloudApiUrl ||
      latestStore.cloudConfig?.apiBaseUrl ||
      "";
    const parsed = normalizeCloudUrl(rawUrl);

    if (!parsed) {
      cloudSettingsPanel.hidden = false;
      cloudAdvancedDetails.open = true;
      setCloudConfigFeedback("Enter your Cloud Website URL below, then click Sign In on Website.", true);
      return;
    }

    const granted = await ensureCloudPermission(parsed.originPattern);
    if (!granted) {
      setCloudConfigFeedback("Permission was not granted for your Cloud Website domain.", true);
      return;
    }

    isConnectingCloud = true;
    btnCloudWebConnect.disabled = true;
    btnCloudWebConnect.textContent = "Opening website…";
    setCloudConfigFeedback("Finish signing in on the website tab to connect automatically.");

    try {
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { action: "START_CLOUD_CONNECT", apiBaseUrl: parsed.baseUrl },
          (res) => resolve(res || { ok: false, error: "Could not reach extension background." })
        );
      });

      if (!response.ok) {
        setCloudConfigFeedback(response.error || "Could not open website for sign-in.", true);
      } else if (response.reusedTab) {
        setCloudConfigFeedback("Switched to your MapLead Cloud tab — connecting automatically…");
      } else {
        setCloudConfigFeedback("Website opened. Sign in there to connect automatically.");
      }
    } finally {
      isConnectingCloud = false;
      btnCloudWebConnect.disabled = false;
      btnCloudWebConnect.textContent = "Sign In on Website";
    }
  }

  async function handleDisconnectCloud() {
    const keepUrl = latestStore.cloudConfig?.apiBaseUrl || latestStore.defaultCloudApiUrl || "";
    const cleared = {
      apiBaseUrl: keepUrl,
      syncToken: "",
      userEmail: "",
      userName: "",
      campaignName: latestStore.cloudConfig?.campaignName || ""
    };
    await chrome.storage.local.set({
      cloudConfig: cleared,
      defaultCloudApiUrl: keepUrl
    });
    latestStore.cloudConfig = cleared;
    cloudSyncTokenInput.value = "";
    updateUI(latestStore);
    setCloudConfigFeedback("Disconnected. Click Sign In on Website to connect another account.");
  }

  async function handleCampaignNameChange() {
    if (!latestStore.cloudConfig) return;
    const next = {
      ...latestStore.cloudConfig,
      campaignName: cloudCampaignNameInput.value.trim()
    };
    await chrome.storage.local.set({ cloudConfig: next });
    latestStore.cloudConfig = next;
  }

  async function handleSaveCloudConfig() {
    const parsed = normalizeCloudUrl(cloudApiUrlInput.value || latestStore.defaultCloudApiUrl);
    const token = cloudSyncTokenInput.value.trim();
    const campaignName = cloudCampaignNameInput.value.trim();

    if (!parsed) {
      setCloudConfigFeedback("Enter a valid HTTPS Cloud Website URL (or http://localhost for local dev).", true);
      return;
    }
    if (!token.startsWith("mlk_")) {
      setCloudConfigFeedback("Sync Token must start with mlk_.", true);
      return;
    }

    const granted = await ensureCloudPermission(parsed.originPattern);
    if (!granted) {
      setCloudConfigFeedback("Host permission was not granted for your Cloud Website URL.", true);
      return;
    }

    const cloudConfig = {
      apiBaseUrl: parsed.baseUrl,
      syncToken: token,
      userEmail: latestStore.cloudConfig?.userEmail || "",
      userName: latestStore.cloudConfig?.userName || "",
      campaignName
    };
    await chrome.storage.local.set({
      cloudConfig,
      defaultCloudApiUrl: parsed.baseUrl
    });
    latestStore.cloudConfig = cloudConfig;
    latestStore.defaultCloudApiUrl = parsed.baseUrl;
    updateUI(latestStore);
    setCloudConfigFeedback("Connected! You can now sync saved listings to your cloud workspace.");
  }

  async function syncLeadsToCloud() {
    if (isSyncingCloud) return;

    const { leads = [], keywords = [], websiteEnrichment = {}, cloudConfig = {} } =
      await chrome.storage.local.get(["leads", "keywords", "websiteEnrichment", "cloudConfig"]);

    if (leads.length === 0) {
      setCloudSyncFeedback("No saved listings yet to sync.", true);
      return;
    }

    const parsed = normalizeCloudUrl(cloudConfig.apiBaseUrl);
    if (!parsed || !cloudConfig.syncToken) {
      cloudSettingsPanel.hidden = false;
      updateCloudPanelState(cloudConfig, latestStore.defaultCloudApiUrl);
      await handleCloudWebConnect();
      return;
    }

    const granted = await ensureCloudPermission(parsed.originPattern);
    if (!granted) {
      setCloudSyncFeedback("Permission required to send listings to your Cloud workspace.", true);
      return;
    }

    isSyncingCloud = true;
    btnSyncCloud.disabled = true;
    btnSyncCloudLabel.textContent = "Syncing…";
    setCloudSyncFeedback(`Uploading ${leads.length} listing${leads.length === 1 ? "" : "s"} to MapLead Cloud…`);

    const endpoint = `${parsed.baseUrl}/api/extension/sync`;
    const manifestVersion = chrome.runtime?.getManifest?.()?.version || "1.3.0";
    const campaignName =
      (cloudConfig.campaignName || "").trim() ||
      (keywords[0] || "").trim() ||
      "Local Business Collection";

    const BATCH_SIZE = 150;
    let totalInserted = 0;
    let totalUpdated = 0;
    let totalReceived = 0;

    try {
      for (let i = 0; i < leads.length; i += BATCH_SIZE) {
        const chunk = leads.slice(i, i + BATCH_SIZE);
        const batchNum = Math.floor(i / BATCH_SIZE) + 1;
        const totalBatches = Math.ceil(leads.length / BATCH_SIZE);
        if (totalBatches > 1) {
          btnSyncCloudLabel.textContent = `Syncing ${batchNum}/${totalBatches}…`;
        }

        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cloudConfig.syncToken}`
          },
          body: JSON.stringify({
            campaign_name: campaignName,
            keywords,
            extension_version: manifestVersion,
            leads: chunk,
            websiteEnrichment
          })
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload.error || `Cloud sync failed (HTTP ${response.status})`);
        }

        totalReceived += payload.receivedCount || chunk.length;
        totalInserted += payload.insertedCount || 0;
        totalUpdated += payload.updatedCount || 0;
      }

      setCloudSyncFeedback(
        `Synced ${totalReceived} listings · ${totalInserted} new · ${totalUpdated} updated`
      );
    } catch (error) {
      console.error("[MapLead] Cloud sync failed:", error);
      setCloudSyncFeedback(error.message || "Could not reach MapLead Cloud.", true);
    } finally {
      isSyncingCloud = false;
      updateUI(latestStore);
    }
  }

  /* ==========================================================================
     Safe Live Table Rendering & Export Helpers
     ========================================================================== */

  function createEmptyTableRow() {
    const tr = document.createElement("tr");
    tr.className = "empty-row";
    const td = document.createElement("td");
    td.colSpan = 4;

    const wrap = document.createElement("div");
    wrap.className = "empty-state";

    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("aria-hidden", "true");

    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z");
    const circle = document.createElementNS(svgNS, "circle");
    circle.setAttribute("cx", "12");
    circle.setAttribute("cy", "10");
    circle.setAttribute("r", "2.5");
    svg.appendChild(path);
    svg.appendChild(circle);

    const strong = document.createElement("strong");
    strong.textContent = "No business listings yet";
    const span = document.createElement("span");
    span.textContent = "Enter one or more search queries above and click Start Collection.";

    wrap.appendChild(svg);
    wrap.appendChild(strong);
    wrap.appendChild(span);
    td.appendChild(wrap);
    tr.appendChild(td);
    return tr;
  }

  function renderTable(leads, websiteEnrichment = {}) {
    leadsTableBody.textContent = "";
    if (!leads || leads.length === 0) {
      leadsTableBody.appendChild(createEmptyTableRow());
      return;
    }

    const recent = [...leads].reverse().slice(0, 60);
    recent.forEach((lead) => {
      const row = document.createElement("tr");

      const nameTd = document.createElement("td");
      const nameLabel = document.createElement("div");
      nameLabel.className = "lead-name";
      nameLabel.textContent = lead.name || "—";
      nameTd.appendChild(nameLabel);
      nameTd.title = lead.name || "";

      const enriched = getEnrichmentForLead(lead, websiteEnrichment);
      const emails = enriched.emails || [];
      const socials = enriched.socialLinks || [];
      if (emails.length > 0 || socials.length > 0) {
        const metaRow = document.createElement("div");
        metaRow.className = "lead-contact-meta";
        if (emails.length > 0) {
          const emailLabel = document.createElement("span");
          emailLabel.className = "lead-email";
          emailLabel.textContent = emails[0];
          emailLabel.title = emails.join("; ");
          metaRow.appendChild(emailLabel);
        }
        if (socials.length > 0) {
          if (emails.length > 0) {
            const sep = document.createElement("span");
            sep.textContent = "·";
            sep.setAttribute("aria-hidden", "true");
            metaRow.appendChild(sep);
          }
          const socialLabel = document.createElement("span");
          socialLabel.className = "lead-socials-count";
          socialLabel.textContent = `${socials.length} social${socials.length === 1 ? "" : "s"}`;
          socialLabel.title = socials.join("\n");
          metaRow.appendChild(socialLabel);
        }
        nameTd.appendChild(metaRow);
      }

      const phoneTd = document.createElement("td");
      phoneTd.textContent = lead.phone || "—";

      const webTd = document.createElement("td");
      const safeSite = getPublicWebsite(lead.website);
      if (safeSite) {
        const a = document.createElement("a");
        a.href = safeSite.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = safeSite.host.replace(/^www\./, "");
        a.title = safeSite.url;
        webTd.appendChild(a);
      } else {
        webTd.textContent = "—";
      }

      const catTd = document.createElement("td");
      catTd.textContent = lead.category || "—";

      row.appendChild(nameTd);
      row.appendChild(phoneTd);
      row.appendChild(webTd);
      row.appendChild(catTd);

      leadsTableBody.appendChild(row);
    });
  }

  function exportToCsv(data) {
    const headers = [
      "Business Name", "Category", "Phone Number", "Website", "Address",
      "City", "Country", "Rating", "Reviews Count", "Opening Hours",
      "Description", "Website Page Title", "Website Description", "Public Emails",
      "Social Profiles", "Website Checked At", "Maps Listing URL", "Search Query", "Collected At"
    ];

    const rows = data.map((d) => [
      escapeCsvField(d.name),
      escapeCsvField(d.category),
      escapeCsvField(d.phone),
      escapeCsvField(d.website),
      escapeCsvField(d.address),
      escapeCsvField(d.city),
      escapeCsvField(d.country),
      escapeCsvField(d.rating),
      escapeCsvField(d.reviewsCount),
      escapeCsvField(d.openingHours),
      escapeCsvField(d.description),
      escapeCsvField(d.websitePageTitle),
      escapeCsvField(d.websiteDescription),
      escapeCsvField(d.publicEmails),
      escapeCsvField(d.socialProfiles),
      escapeCsvField(d.websiteCheckedAt),
      escapeCsvField(d.mapsUrl),
      escapeCsvField(d.keyword),
      escapeCsvField(d.scrapedAt)
    ]);

    const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
    downloadBlob(csvContent, "maplead_business_listings.csv", "text/csv;charset=utf-8;");
  }

  function escapeCsvField(val) {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  }

  function exportToExcel(data) {
    if (typeof XLSX === "undefined") {
      setCloudSyncFeedback("Excel export library could not be loaded.", true);
      return;
    }

    const formattedData = data.map((d) => ({
      "Business Name": d.name,
      "Category": d.category,
      "Phone Number": d.phone,
      "Website": d.website,
      "Address": d.address,
      "City": d.city,
      "Country": d.country,
      "Rating": d.rating,
      "Reviews Count": d.reviewsCount,
      "Opening Hours": d.openingHours,
      "Description": d.description,
      "Website Page Title": d.websitePageTitle,
      "Website Description": d.websiteDescription,
      "Public Emails": d.publicEmails,
      "Social Profiles": d.socialProfiles,
      "Website Checked At": d.websiteCheckedAt,
      "Maps Listing URL": d.mapsUrl,
      "Search Query": d.keyword,
      "Collected At": d.scrapedAt
    }));

    const worksheet = XLSX.utils.json_to_sheet(formattedData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Listings");
    XLSX.writeFile(workbook, "maplead_business_listings.xlsx");
  }

  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
});