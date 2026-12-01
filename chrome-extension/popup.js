/**
 * Google Maps Lead Extractor - Popup Controller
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

  // Multi-Tool Hub navigation elements
  const btnBackHome = document.getElementById("btnBackHome");
  const headerTitle = document.getElementById("headerTitle");
  const viewHome = document.getElementById("viewHome");
  const viewMaps = document.getElementById("viewMaps");
  const viewContacts = document.getElementById("viewContacts");
  const viewLists = document.getElementById("viewLists");
  const toolCardMaps = document.getElementById("toolCardMaps");
  const toolCardContacts = document.getElementById("toolCardContacts");
  const toolCardLists = document.getElementById("toolCardLists");
  const homeMapsCount = document.getElementById("homeMapsCount");

  const TOOL_VIEWS = {
    home: { el: viewHome, title: "MapLead" },
    maps: { el: viewMaps, title: "Google Maps" },
    contacts: { el: viewContacts, title: "Email & Social" },
    lists: { el: viewLists, title: "List Extractor" }
  };

  let activeToolView = "home";
  let latestStore = {};
  let isEnrichingWebsites = false;
  let isSyncingCloud = false;
  let isConnectingCloud = false;
  let enrichmentProgressTimer;
  let enrichmentMessageTimer;

  function syncStatusBadgeVisibility() {
    const state = latestStore.scraperState || "IDLE";
    const isActiveScrape = state === "RUNNING" || state === "PAUSED";
    statusBadge.hidden = activeToolView !== "maps" && !isActiveScrape;
  }

  function openToolView(viewName, persist = true) {
    const nextView = TOOL_VIEWS[viewName] ? viewName : "home";
    const prevView = activeToolView;
    activeToolView = nextView;

    Object.entries(TOOL_VIEWS).forEach(([key, meta]) => {
      if (meta.el) meta.el.hidden = key !== nextView;
    });

    if (btnBackHome) btnBackHome.hidden = nextView === "home";
    if (headerTitle) headerTitle.textContent = TOOL_VIEWS[nextView].title;
    syncStatusBadgeVisibility();

    if (persist) {
      chrome.storage.local.set({ activeToolView: nextView }).catch(() => {});
    }

    window.dispatchEvent(
      new CustomEvent("maplead:view-changed", {
        detail: { view: nextView, previousView: prevView }
      })
    );
  }

  if (btnBackHome) btnBackHome.addEventListener("click", () => openToolView("home"));
  if (toolCardMaps) toolCardMaps.addEventListener("click", () => openToolView("maps"));
  if (toolCardContacts) toolCardContacts.addEventListener("click", () => openToolView("contacts"));
  if (toolCardLists) toolCardLists.addEventListener("click", () => openToolView("lists"));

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

  // Ensure default public Cloud App URL is loaded from cloud-config.json if present
  try {
    await new Promise((resolve) => {
      chrome.runtime.sendMessage({ action: "CLOUD_BOOTSTRAP" }, () => resolve());
    });
  } catch {
    // Ignore if background worker is waking up
  }

  const data = await chrome.storage.local.get([
    "leads",
    "keywords",
    "currentKeywordIndex",
    "scraperState",
    "stats",
    "websiteEnrichment",
    "cloudConfig",
    "defaultCloudApiUrl",
    "activeToolView"
  ]);
  latestStore = data;

  if (data.keywords && data.keywords.length > 0) {
    keywordInput.value = data.keywords.join("\n");
  }

  hydrateCloudConfigInputs(data.cloudConfig, data.defaultCloudApiUrl);
  updateUI(data);

  const initialView = data.scraperState === "RUNNING" ? "maps" : data.activeToolView || "home";
  openToolView(initialView, false);

  chrome.storage.onChanged.addListener((changes, areaName) => {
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
      alert("Please enter at least one keyword.");
      return;
    }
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

  btnClear.addEventListener("click", async () => {
    if (confirm("Clear all extracted leads and reset counters?")) {
      const resetData = {
        leads: [],
        websiteEnrichment: {},
        stats: { totalFound: 0, totalProcessed: 0 },
        currentKeywordIndex: 0
      };
      await chrome.storage.local.set(resetData);
      latestStore = { ...latestStore, ...resetData };
      updateUI(latestStore);
    }
  });

  // حذف هوشمند رکوردهای تکراری
  btnDeduplicate.addEventListener("click", async () => {
    const { leads = [] } = await chrome.storage.local.get("leads");
    if (leads.length === 0) {
      alert("No leads found to deduplicate.");
      return;
    }

    const seenIdentifiers = new Set();
    const uniqueLeads = [];

    for (const lead of leads) {
      // استخراج شناسه‌های یکتا
      const phoneDigits = lead.phone ? lead.phone.replace(/\D/g, "") : null;
      const cleanUrl = lead.mapsUrl ? lead.mapsUrl.split("?")[0] : null;
      const nameKey = lead.name ? lead.name.trim().toLowerCase() : null;

      // کلیدهای متمایز برای جلوگیری از هم‌پوشانی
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

    alert(`Deduplication finished!\nRemoved ${removedCount} duplicate record(s).\nTotal unique records: ${uniqueLeads.length}`);
  });

  btnExportCsv.addEventListener("click", async () => {
    const { leads = [], websiteEnrichment = {} } = await chrome.storage.local.get([
      "leads",
      "websiteEnrichment"
    ]);
    if (leads.length === 0) {
      alert("No data available to export.");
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
      alert("No data available to export.");
      return;
    }
    exportToExcel(prepareExportData(leads, websiteEnrichment));
  });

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
      showEnrichmentMessage("No new websites");
      return;
    }

    isEnrichingWebsites = true;
    btnEnrichWebsites.disabled = true;
    btnEnrichWebsites.textContent = "Working…";
    updateEnrichmentProgress({
      stage: "Waiting for permission",
      current: `${websites.length} website domain${websites.length === 1 ? "" : "s"} selected`,
      details: "Chrome will request access to these domains only.",
      completed: 0,
      total: websites.length
    });

    let granted = false;
    try {
      granted = await chrome.permissions.request({
        origins: websites.flatMap(([host]) => [`http://${host}/*`, `https://${host}/*`])
      });
    } catch (error) {
      console.error("[Extractor] Website permission request failed:", error);
    }

    if (!granted) {
      isEnrichingWebsites = false;
      updateUI(latestStore);
      showEnrichmentMessage("Access not granted");
      updateEnrichmentProgress({
        stage: "Permission not granted",
        current: "No websites were opened",
        details: "Allow the requested domains to run enrichment.",
        completed: 0,
        total: websites.length
      });
      hideEnrichmentProgressAfterDelay();
      return;
    }

    let completed = 0;
    let failed = 0;
    for (const [host, url] of websites) {
      btnEnrichWebsites.textContent = "Working…";
      updateEnrichmentProgress({
        stage: "Scanning website",
        current: host,
        details: "Reading the homepage for public contact details.",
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
        console.warn(`[Extractor] Could not enrich ${host}:`, error);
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
        console.error(`[Extractor] Could not save enrichment for ${host}:`, error);
      }

      completed++;
      const emailsFound = enrichment.emails?.length || 0;
      const socialLinksFound = enrichment.socialLinks?.length || 0;
      updateEnrichmentProgress({
        stage: fetchedSuccessfully ? "Website scanned" : "Website unavailable",
        current: host,
        details: fetchedSuccessfully
          ? emailsFound || socialLinksFound
            ? `${emailsFound} email${emailsFound === 1 ? "" : "s"} · ${socialLinksFound} social links`
            : "No public contact details found"
          : "Could not read this website. You can try again later.",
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
      console.error("[Extractor] Could not reload website enrichment data:", error);
      updateUI(latestStore);
      showEnrichmentMessage("Could not load results");
      updateEnrichmentProgress({
        stage: "Could not load results",
        current: "Enrichment finished",
        details: "Check extension storage and try again.",
        completed,
        total: websites.length,
        failed
      });
      hideEnrichmentProgressAfterDelay();
      return;
    }

    updateUI(latestStore);
    showEnrichmentMessage(failed ? `${completed - failed} done · ${failed} failed` : `${completed} enriched`);
    updateEnrichmentProgress({
      stage: failed ? "Enrichment finished with errors" : "Enrichment complete",
      current: "All selected domains processed",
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

  async function fetchWebsiteDetails(url, expectedHost) {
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
        finalUrl.hostname !== expectedHost ||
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
      const description =
        doc.querySelector('meta[name="description" i]')?.content ||
        doc.querySelector('meta[property="og:description" i]')?.content ||
        "";

      const emails = new Set();
      doc.querySelectorAll('a[href^="mailto:"]').forEach((link) => {
        const email = link.getAttribute("href").slice(7).split("?")[0].trim().toLowerCase();
        if (isValidEmail(email)) emails.add(email);
      });

      const visibleContent = doc.body?.cloneNode(true);
      visibleContent?.querySelectorAll("script, style, noscript, svg").forEach((node) => node.remove());
      const emailMatches = (visibleContent?.textContent || "").match(
        /(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}(?![a-z0-9.-])/gi
      ) || [];
      emailMatches.forEach((email) => {
        const normalized = email.toLowerCase();
        if (isValidEmail(normalized)) emails.add(normalized);
      });

      const socialHosts = [
        "facebook.com",
        "instagram.com",
        "linkedin.com",
        "youtube.com",
        "tiktok.com",
        "x.com",
        "twitter.com"
      ];
      const socialLinks = new Set();
      doc.querySelectorAll("a[href]").forEach((link) => {
        try {
          const socialUrl = new URL(link.href);
          const hostname = socialUrl.hostname.toLowerCase();
          if (
            socialUrl.protocol.startsWith("http") &&
            socialHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))
          ) {
            socialUrl.hash = "";
            socialLinks.add(socialUrl.href);
          }
        } catch {
          // Ignore malformed page links.
        }
      });

      return {
        pageTitle: (doc.title || "").trim().slice(0, 250),
        metaDescription: description.trim().slice(0, 1000),
        emails: [...emails].slice(0, 10),
        socialLinks: [...socialLinks].slice(0, 10)
      };
    } catch (error) {
      if (error.name === "AbortError") throw new Error("Website request timed out");
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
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
    return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function showEnrichmentMessage(message) {
    btnEnrichWebsites.textContent = message;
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
    syncStatusBadgeVisibility();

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
    liveCounter.textContent = `${leads.length} Leads`;
    if (homeMapsCount) {
      homeMapsCount.textContent = `${leads.length} saved`;
    }
    btnExportCsv.disabled = leads.length === 0;
    btnExportXlsx.disabled = leads.length === 0;
    btnDeduplicate.disabled = leads.length === 0;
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
    window.dispatchEvent(
      new CustomEvent("maplead:cloud-changed", {
        detail: getCloudState()
      })
    );
    const pendingWebsiteCount = new Set(
      leads
        .map((lead) => getPublicWebsite(lead.website))
        .filter((website) => website && websiteEnrichment[website.host]?.status !== "complete")
        .map((website) => website.host)
    ).size;
    btnEnrichWebsites.disabled = isEnrichingWebsites || pendingWebsiteCount === 0;
    if (!isEnrichingWebsites) {
      btnEnrichWebsites.textContent = pendingWebsiteCount === 0 && leads.length ? "Enriched" : "Enrich";
    }

    renderTable(leads, websiteEnrichment);
  }

  function hydrateCloudConfigInputs(config = {}, defaultCloudApiUrl = "") {
    const resolvedUrl = config?.apiBaseUrl || defaultCloudApiUrl || "";
    if (resolvedUrl) cloudApiUrlInput.value = resolvedUrl;
    if (config?.syncToken) cloudSyncTokenInput.value = config.syncToken;
    if (config?.campaignName !== undefined) cloudCampaignNameInput.value = config.campaignName || "";
    // Expand Server URL details automatically only if no default URL is baked in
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
      const hasPerm = await chrome.permissions.contains({ origins: [originPattern] });
      if (hasPerm) return true;
      return await chrome.permissions.request({ origins: [originPattern] });
    } catch (error) {
      console.error("[Extractor] Cloud host permission failed:", error);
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
    setCloudConfigFeedback("Connected! You can now sync leads to your cloud account.");
  }

  async function syncLeadsToCloud() {
    if (isSyncingCloud) return;

    const { leads = [], keywords = [], websiteEnrichment = {}, cloudConfig = {} } =
      await chrome.storage.local.get(["leads", "keywords", "websiteEnrichment", "cloudConfig"]);

    if (leads.length === 0) {
      setCloudSyncFeedback("No leads extracted yet to sync.", true);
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
      setCloudSyncFeedback("Permission required to send leads to your Cloud App.", true);
      return;
    }

    isSyncingCloud = true;
    btnSyncCloud.disabled = true;
    btnSyncCloudLabel.textContent = "Syncing…";
    setCloudSyncFeedback(`Uploading ${leads.length} lead${leads.length === 1 ? "" : "s"} to MapLead Cloud…`);

    const endpoint = `${parsed.baseUrl}/api/extension/sync`;
    const manifestVersion = chrome.runtime?.getManifest?.()?.version || "1.0.0";
    const campaignName =
      (cloudConfig.campaignName || "").trim() ||
      (keywords[0] || "").trim() ||
      "Google Maps Extraction";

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
        `Synced ${totalReceived} leads · ${totalInserted} new · ${totalUpdated} updated`
      );
    } catch (error) {
      console.error("[Extractor] Cloud sync failed:", error);
      setCloudSyncFeedback(error.message || "Could not reach Cloud App.", true);
    } finally {
      isSyncingCloud = false;
      updateUI(latestStore);
    }
  }

  function renderTable(leads, websiteEnrichment = {}) {
    leadsTableBody.innerHTML = "";
    if (!leads || leads.length === 0) {
      leadsTableBody.innerHTML =
        '<tr class="empty-row"><td colspan="4"><div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"></path><circle cx="12" cy="10" r="2.5"></circle></svg><strong>Your leads will appear here</strong><span>Add search terms above and start an extraction.</span></div></td></tr>';
      return;
    }

    const recent = [...leads].reverse().slice(0, 50);
    recent.forEach((lead) => {
      const row = document.createElement("tr");

      const nameTd = document.createElement("td");
      const nameLabel = document.createElement("div");
      nameLabel.className = "lead-name";
      nameLabel.textContent = lead.name || "—";
      nameTd.appendChild(nameLabel);
      nameTd.title = lead.name || "";

      const emails = getEnrichmentForLead(lead, websiteEnrichment).emails || [];
      if (emails.length > 0) {
        const emailLabel = document.createElement("span");
        emailLabel.className = "lead-email";
        emailLabel.textContent = emails[0];
        emailLabel.title = emails.join("; ");
        nameTd.appendChild(emailLabel);
      }

      const phoneTd = document.createElement("td");
      phoneTd.textContent = lead.phone || "—";

      const webTd = document.createElement("td");
      if (lead.website) {
        const a = document.createElement("a");
        a.href = lead.website;
        a.target = "_blank";
        a.textContent = lead.website.replace(/^https?:\/\/(www\.)?/, "");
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
      "Social Profiles", "Website Checked At", "Google Maps URL", "Keyword", "Scraped At"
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
    downloadBlob(csvContent, "google_maps_leads.csv", "text/csv;charset=utf-8;");
  }

  function escapeCsvField(val) {
    if (val === null || val === undefined) return '""';
    const str = String(val).replace(/"/g, '""');
    return `"${str}"`;
  }

  function exportToExcel(data) {
    if (typeof XLSX === "undefined") {
      alert("SheetJS library not detected. Please verify lib/xlsx.full.min.js exists.");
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
      "Google Maps URL": d.mapsUrl,
      "Keyword": d.keyword,
      "Scraped At": d.scrapedAt
    }));

    const worksheet = XLSX.utils.json_to_sheet(formattedData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Leads");
    XLSX.writeFile(workbook, "google_maps_leads.xlsx");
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

  function getCloudState() {
    const config = latestStore.cloudConfig || {};
    return {
      connected: Boolean(config.apiBaseUrl && config.syncToken),
      apiBaseUrl: config.apiBaseUrl || "",
      syncToken: config.syncToken || "",
      campaignName: config.campaignName || "",
      defaultCloudApiUrl: latestStore.defaultCloudApiUrl || ""
    };
  }

  function exportMatrixToCsv(headers, rows, filename) {
    const safeHeaders = headers.map((h) => escapeCsvField(h)).join(",");
    const safeRows = rows.map((row) => row.map((cell) => escapeCsvField(cell)).join(","));
    const csvContent = "\uFEFF" + [safeHeaders, ...safeRows].join("\r\n");
    downloadBlob(csvContent, filename, "text/csv;charset=utf-8;");
  }

  function exportObjectsToExcel(objects, sheetName, filename) {
    if (typeof XLSX === "undefined") {
      alert("SheetJS library not detected. Please verify lib/xlsx.full.min.js exists.");
      return false;
    }
    const worksheet = XLSX.utils.json_to_sheet(objects);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31) || "Export");
    XLSX.writeFile(workbook, filename);
    return true;
  }

  async function syncLeadsToCloudBatch({
    leads,
    websiteEnrichment = {},
    defaultCampaignName = "Web Extraction",
    keywords = [],
    onProgress
  }) {
    const { cloudConfig = {} } = await chrome.storage.local.get("cloudConfig");
    const parsed = normalizeCloudUrl(cloudConfig.apiBaseUrl);

    if (!parsed || !cloudConfig.syncToken) {
      cloudSettingsPanel.hidden = false;
      updateCloudPanelState(cloudConfig, latestStore.defaultCloudApiUrl);
      await handleCloudWebConnect();
      return { needsAuth: true };
    }

    const granted = await ensureCloudPermission(parsed.originPattern);
    if (!granted) {
      throw new Error("Permission required to send data to your Cloud App.");
    }

    const endpoint = `${parsed.baseUrl}/api/extension/sync`;
    const manifestVersion = chrome.runtime?.getManifest?.()?.version || "1.1.0";
    const campaignName = (cloudConfig.campaignName || "").trim() || defaultCampaignName;

    const BATCH_SIZE = 150;
    let totalInserted = 0;
    let totalUpdated = 0;
    let totalReceived = 0;

    for (let i = 0; i < leads.length; i += BATCH_SIZE) {
      const chunk = leads.slice(i, i + BATCH_SIZE);
      const batchNum = Math.floor(i / BATCH_SIZE) + 1;
      const totalBatches = Math.ceil(leads.length / BATCH_SIZE);
      if (typeof onProgress === "function") {
        onProgress({ batchNum, totalBatches, chunkLength: chunk.length });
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

    return {
      needsAuth: false,
      totalReceived,
      totalInserted,
      totalUpdated
    };
  }

  window.MapLeadHost = {
    openToolView,
    getCloudState,
    openCloudConnect: async () => {
      cloudSettingsPanel.hidden = false;
      updateCloudPanelState(latestStore.cloudConfig, latestStore.defaultCloudApiUrl);
      await handleCloudWebConnect();
    },
    ensureCloudPermission,
    normalizeCloudUrl,
    getPublicWebsite,
    isValidEmail,
    readHtmlResponse,
    escapeCsvField,
    downloadBlob,
    exportMatrixToCsv,
    exportObjectsToExcel,
    syncLeadsToCloudBatch
  };

  window.dispatchEvent(new CustomEvent("maplead:host-ready"));
});