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
  const btnOpenCloud = document.getElementById("btnOpenCloud");
  const btnEnrichWebsites = document.getElementById("btnEnrichWebsites");
  const btnEnrichLabel = document.getElementById("btnEnrichLabel");
  const btnDeduplicate = document.getElementById("btnDeduplicate");
  const btnClear = document.getElementById("btnClear");
  const btnExportCsv = document.getElementById("btnExportCsv");

  const cloudQuotaStrip = document.getElementById("cloudQuotaStrip");
  const quotaPlanLabel = document.getElementById("quotaPlanLabel");
  const quotaCountLabel = document.getElementById("quotaCountLabel");
  const btnQuotaAction = document.getElementById("btnQuotaAction");
  const quotaTrack = document.getElementById("quotaTrack");
  const quotaBarFill = document.getElementById("quotaBarFill");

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

  // Cloud Sync & Header elements
  const btnCloudSettings = document.getElementById("btnCloudSettings");
  const btnThemeToggle = document.getElementById("btnThemeToggle");
  const btnLangToggle = document.getElementById("btnLangToggle");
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

  const i18n = window.MapLeadI18n;
  const FREE_CSV_TOTAL_LIMIT = 300;
  let currentLang = "en";
  let latestStore = {};
  let cloudEntitlements = null;
  let entitlementsError = "";
  let isCheckingEntitlements = false;
  let isEnrichingWebsites = false;
  let isSyncingCloud = false;
  let isConnectingCloud = false;
  let clearConfirmArmed = false;
  let clearConfirmTimer;
  let enrichmentProgressTimer;
  let enrichmentMessageTimer;

  function t(key, vars) {
    return i18n ? i18n.t(currentLang, key, vars) : key;
  }

  function applyTheme(theme) {
    const resolved = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = resolved;
    if (btnThemeToggle) {
      const isDark = resolved === "dark";
      const label = isDark ? t("themeToLight") : t("themeToDark");
      btnThemeToggle.setAttribute("aria-pressed", String(isDark));
      btnThemeToggle.title = label;
      btnThemeToggle.setAttribute("aria-label", label);
    }
  }

  function applyLanguage(lang, { rerender = true } = {}) {
    currentLang = lang === "fa" ? "fa" : "en";
    if (i18n) {
      i18n.applyStaticTranslations(currentLang);
    }
    if (btnLangToggle) {
      btnLangToggle.textContent = currentLang === "fa" ? "EN" : "فا";
      btnLangToggle.setAttribute("aria-label", t("langToggleTitle"));
      btnLangToggle.title = t("langToggleTitle");
    }
    applyTheme(document.documentElement.dataset.theme || "light");
    if (!clearConfirmArmed && btnClear) {
      btnClear.textContent = t("clear");
    } else if (clearConfirmArmed && btnClear) {
      btnClear.textContent = t("clearConfirm");
    }
    if (rerender && latestStore) {
      updateUI(latestStore);
    }
  }

  // Apply stored or browser-preferred language & theme immediately
  const systemPrefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches;
  const browserPrefersFa = (navigator.language || "").toLowerCase().startsWith("fa");
  const { uiTheme: savedTheme, uiLang: savedLang } = await chrome.storage.local.get([
    "uiTheme",
    "uiLang"
  ]);
  applyTheme(savedTheme || (systemPrefersDark ? "dark" : "light"));
  applyLanguage(savedLang || (browserPrefersFa ? "fa" : "en"), { rerender: false });

  if (btnThemeToggle) {
    btnThemeToggle.addEventListener("click", async () => {
      const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(nextTheme);
      await chrome.storage.local.set({ uiTheme: nextTheme });
    });
  }

  if (btnLangToggle) {
    btnLangToggle.addEventListener("click", async () => {
      const nextLang = currentLang === "fa" ? "en" : "fa";
      applyLanguage(nextLang, { rerender: true });
      await chrome.storage.local.set({ uiLang: nextLang });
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
    "defaultCloudApiUrl",
    "freeCsvExportedTotal"
  ]);
  latestStore = data;

  if (data.keywords && data.keywords.length > 0) {
    keywordInput.value = data.keywords.join("\n");
  }

  hydrateCloudConfigInputs(data.cloudConfig, data.defaultCloudApiUrl);
  updateUI(data);
  if (data.cloudConfig?.apiBaseUrl && data.cloudConfig?.syncToken) {
    void refreshCloudEntitlements({ interactive: false });
  }

  let storageRefreshTimer = null;
  chrome.storage.onChanged.addListener((_changes, areaName) => {
    if (areaName !== "local") return;
    clearTimeout(storageRefreshTimer);
    storageRefreshTimer = setTimeout(() => {
      chrome.storage.local.get(
        [
          "leads",
          "keywords",
          "currentKeywordIndex",
          "scraperState",
          "stats",
          "websiteEnrichment",
          "cloudConfig",
          "defaultCloudApiUrl",
          "freeCsvExportedTotal"
        ],
        (updatedData) => {
          const wasConnected = Boolean(
            latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken
          );
          const isNowConnected = Boolean(
            updatedData.cloudConfig?.apiBaseUrl && updatedData.cloudConfig?.syncToken
          );
          latestStore = updatedData;
          if (!isNowConnected) {
            cloudEntitlements = null;
            entitlementsError = "";
          }
          updateUI(updatedData);
          if (!wasConnected && isNowConnected) {
            setCloudConfigFeedback(
              t("cloudConnectedAs", {
                email: updatedData.cloudConfig.userEmail || t("cloudYourAccount")
              })
            );
            void refreshCloudEntitlements({ interactive: false });
          }
        }
      );
    }, 90);
  });

  btnStart.addEventListener("click", async () => {
    const rawText = keywordInput.value.trim();
    if (!rawText) {
      setCloudSyncFeedback(t("errEnterQuery"), true);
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
  if (btnExportCsv) {
    btnExportCsv.addEventListener("click", exportLeadsToCsv);
  }

  function resetClearConfirm() {
    clearConfirmArmed = false;
    clearTimeout(clearConfirmTimer);
    btnClear.textContent = t("clear");
  }

  btnClear.addEventListener("click", async () => {
    const currentLeads = latestStore.leads || [];
    if (currentLeads.length === 0) return;

    if (!clearConfirmArmed) {
      clearConfirmArmed = true;
      btnClear.textContent = t("clearConfirm");
      setCloudSyncFeedback(t("clearConfirmHint"));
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
    setCloudSyncFeedback(t("clearDone"));
    updateUI(latestStore);
  });

  function extractLeadPlaceKey(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    const decoded = safeDecodeURIComponent(rawUrl.trim());
    const hexMatch = decoded.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (hexMatch) return `fid:${hexMatch[1].toLowerCase()}`;
    const pidMatch = decoded.match(/!1s(ChIJ[A-Za-z0-9_-]+)/);
    if (pidMatch) return `pid:${pidMatch[1]}`;
    const ftidMatch = decoded.match(/[?&]ftid=(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (ftidMatch) return `fid:${ftidMatch[1].toLowerCase()}`;
    const cidMatch = decoded.match(/[?&]cid=(\d+)/i);
    if (cidMatch) return `cid:${cidMatch[1]}`;
    const canon = rawUrl
      .split("?")[0]
      .replace(/\/@[^/]+\//, "/")
      .replace(/\/data=.*$/, "")
      .replace(/\/+$/, "")
      .trim()
      .toLowerCase();
    return canon ? `url:${canon}` : "";
  }

  // Remove duplicate listings using canonical Place ID, normalized phone, Maps URL, or business name
  btnDeduplicate.addEventListener("click", async () => {
    const { leads = [] } = await chrome.storage.local.get("leads");
    if (leads.length === 0) {
      setCloudSyncFeedback(t("dedupeEmpty"), true);
      return;
    }

    const seenIdentifiers = new Set();
    const uniqueLeads = [];

    for (const lead of leads) {
      const phoneDigits = lead.phone ? lead.phone.replace(/\D/g, "") : null;
      const placeKey = lead.placeKey || extractLeadPlaceKey(lead.mapsUrl || "");
      const nameKey = lead.name
        ? lead.name
            .normalize("NFKC")
            .replace(/[\u200B-\u200F\uFEFF]/g, "")
            .replace(/\s+/g, " ")
            .trim()
            .toLowerCase()
        : null;

      const phoneIdentifier = phoneDigits && phoneDigits.length >= 7 ? `phone:${phoneDigits}` : null;
      const placeIdentifier = placeKey ? `place:${placeKey}` : null;
      const nameIdentifier = nameKey ? `name:${nameKey}` : null;

      const isSeen =
        (placeIdentifier && seenIdentifiers.has(placeIdentifier)) ||
        (phoneIdentifier && seenIdentifiers.has(phoneIdentifier)) ||
        (nameIdentifier && seenIdentifiers.has(nameIdentifier));

      if (!isSeen) {
        if (placeIdentifier) seenIdentifiers.add(placeIdentifier);
        if (phoneIdentifier) seenIdentifiers.add(phoneIdentifier);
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
        ? removedCount === 1
          ? t("dedupeRemovedSingle", { kept: uniqueLeads.length })
          : t("dedupeRemovedPlural", { removed: removedCount, kept: uniqueLeads.length })
        : t("dedupeAlreadyUnique", { count: uniqueLeads.length })
    );
  });

  btnOpenCloud.addEventListener("click", openCloudWorkspace);
  btnQuotaAction.addEventListener("click", () => {
    const hasCloud = Boolean(
      latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken
    );
    if (!hasCloud || entitlementsError) {
      cloudSettingsPanel.hidden = false;
      updateCloudPanelState(latestStore.cloudConfig, latestStore.defaultCloudApiUrl);
      void handleCloudWebConnect();
      return;
    }
    openCloudWorkspace();
  });

  function openCloudWorkspace() {
    const rawUrl =
      latestStore.cloudConfig?.apiBaseUrl ||
      latestStore.defaultCloudApiUrl ||
      cloudApiUrlInput.value.trim();
    const parsed = normalizeCloudUrl(rawUrl);
    if (!parsed) {
      cloudSettingsPanel.hidden = false;
      cloudAdvancedDetails.open = true;
      setCloudConfigFeedback(t("cloudEnterUrlFirst"), true);
      return;
    }
    chrome.runtime.sendMessage({ action: "OPEN_CLOUD_DASHBOARD", apiBaseUrl: parsed.baseUrl });
  }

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
      showEnrichmentMessage(t("enrichAllDone"));
      return;
    }

    isEnrichingWebsites = true;
    btnEnrichWebsites.disabled = true;
    setEnrichButtonText(t("enrichWorking"));
    updateEnrichmentProgress({
      stage: t("enrichWaitingPerm"),
      current:
        websites.length === 1
          ? t("enrichDomainCountSingle")
          : t("enrichDomainCountPlural", { count: websites.length }),
      details: t("enrichPermNote"),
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
      showEnrichmentMessage(t("enrichNotGrantedShort"));
      updateEnrichmentProgress({
        stage: t("enrichPermNotGranted"),
        current: t("enrichNoSitesChecked"),
        details: t("enrichPermAllowHint"),
        completed: 0,
        total: websites.length
      });
      hideEnrichmentProgressAfterDelay();
      return;
    }

    let completed = 0;
    let failed = 0;
    for (const [host, url] of websites) {
      setEnrichButtonText(t("enrichWorking"));
      updateEnrichmentProgress({
        stage: t("enrichCheckingSite"),
        current: host,
        details: t("enrichScanningPages"),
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
      const hasContactPage = Boolean(enrichment.contactPageUrl);
      updateEnrichmentProgress({
        stage: fetchedSuccessfully ? t("enrichSiteDone") : t("enrichSiteUnavailable"),
        current: host,
        details: fetchedSuccessfully
          ? emailsFound || socialLinksFound
            ? t("enrichFoundSummary", { emails: emailsFound, socials: socialLinksFound })
            : hasContactPage
              ? enrichment.hasContactForm
                ? t("enrichContactFormFound")
                : t("enrichContactPageFound")
              : t("enrichNoPublicContacts")
          : t("enrichCouldNotRead"),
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
      showEnrichmentMessage(t("enrichLoadFailed"));
      hideEnrichmentProgressAfterDelay();
      return;
    }

    updateUI(latestStore);
    showEnrichmentMessage(
      failed
        ? t("enrichSummaryMixed", { ok: completed - failed, failed })
        : t("enrichSummaryDone", { count: completed })
    );
    updateEnrichmentProgress({
      stage: failed ? t("enrichFinishedErrors") : t("enrichComplete"),
      current: t("enrichAllChecked"),
      details: t("enrichResultTotals", { ok: completed - failed, failed }),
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

  const CONTACT_KEYWORD_REGEX =
    /contact|contatti|contatto|kontakt|impressum|contacto|contactar|nous-contacter|contactez|get-in-touch|get in touch|reach-us|inquiry|enquiry|message|quote|callback|support|appointment|wpcf7|wpforms|elementor-form|gform|ninja-forms|formidable|تماس|ارتباط|پیام|مشاوره|فرم تماس|پشتیبانی/i;

  const NON_CONTACT_FORM_REGEX =
    /search|filter|login|log-in|signin|sign-in|register|signup|sign-up|forgot|reset-password|cart|checkout|woocommerce-cart|add-to-cart|newsletter|mailchimp|subscribe|mc4wp/i;

  const EMBEDDED_FORM_HOST_REGEX =
    /(typeform\.com|tally\.so|jotform\.com|docs\.google\.com\/forms|forms\.gle|hsforms\.net|hubspot\.com\/|cognitoforms\.com|paperform\.co|porsline\.ir|formaloo\.(com|net))/i;

  function detectContactFormInfo(doc) {
    // 1. Embedded third-party form iframes
    const iframes = doc.querySelectorAll("iframe[src]");
    for (const iframe of iframes) {
      const src = iframe.getAttribute("src") || "";
      if (EMBEDDED_FORM_HOST_REGEX.test(src)) {
        return { hasForm: true, anchorId: findContactSectionAnchor(iframe) };
      }
    }

    // 2. Native HTML <form> elements
    const forms = doc.querySelectorAll("form");
    for (const form of forms) {
      const role = (form.getAttribute("role") || "").toLowerCase();
      if (role === "search") continue;

      const meta = [
        form.id || "",
        form.className || "",
        form.getAttribute("name") || "",
        form.getAttribute("action") || "",
        form.getAttribute("aria-label") || ""
      ].join(" ");

      const hasPassword = Boolean(form.querySelector('input[type="password"]'));
      if (hasPassword) continue;

      const hasSearchInput = Boolean(form.querySelector('input[type="search"]'));
      const textareas = form.querySelectorAll("textarea");
      const visibleInputs = [...form.querySelectorAll("input")].filter((el) => {
        const type = (el.getAttribute("type") || "text").toLowerCase();
        return ![
          "hidden",
          "submit",
          "button",
          "reset",
          "image",
          "checkbox",
          "radio",
          "file",
          "search",
          "password"
        ].includes(type);
      });

      if (hasSearchInput && textareas.length === 0) continue;

      const hasEmailOrTel = visibleInputs.some((el) => {
        const type = (el.getAttribute("type") || "").toLowerCase();
        const hint = `${el.name || ""} ${el.id || ""} ${el.placeholder || ""}`;
        return (
          type === "email" ||
          type === "tel" ||
          /email|e-mail|mail|phone|tel|mobile|ایمیل|تلفن|موبایل|شماره/i.test(hint)
        );
      });

      const submitText = [...form.querySelectorAll('button, input[type="submit"]')]
        .map((el) => (el.textContent || el.getAttribute("value") || "").trim())
        .join(" ");

      const looksLikeNonContact =
        NON_CONTACT_FORM_REGEX.test(meta) && !CONTACT_KEYWORD_REGEX.test(meta);
      if (looksLikeNonContact && textareas.length === 0) continue;

      const looksLikeCommentOnly =
        /commentform|comment-form|wp-comment/i.test(meta) && !CONTACT_KEYWORD_REGEX.test(meta);
      if (looksLikeCommentOnly) continue;

      // Strong signal 1: form has a textarea (message box)
      if (textareas.length > 0) {
        return { hasForm: true, anchorId: findContactSectionAnchor(form) };
      }

      // Strong signal 2: >=2 visible fields + email/tel or contact keyword in form/button
      if (
        visibleInputs.length >= 2 &&
        (hasEmailOrTel ||
          CONTACT_KEYWORD_REGEX.test(meta) ||
          CONTACT_KEYWORD_REGEX.test(submitText) ||
          /send|submit|ارسال|ثبت درخواست/i.test(submitText))
      ) {
        return { hasForm: true, anchorId: findContactSectionAnchor(form) };
      }
    }

    return { hasForm: false, anchorId: "" };
  }

  function findContactSectionAnchor(element) {
    let cur = element;
    while (cur && cur.nodeType === 1) {
      const id = (cur.id || "").trim();
      if (id && /contact|contatti|kontakt|contacto|inquiry|message|form|تماس|ارتباط|فرم/i.test(id)) {
        return id;
      }
      cur = cur.parentElement;
    }
    return "";
  }

  function findSameOriginContactPages(doc, baseUrl, expectedHost) {
    const dedicatedContactPathPattern =
      /(\/(contact|contact-us|contactus|contacts|get-in-touch|reach-us|inquiry|enquiry|contatti|contatto|kontakt|impressum|contacto|contactar|nous-contacter|contactez-nous|تماس|تماس-با-ما|ارتباط-با-ما|ارتباط|فرم-تماس)([/?#]|$))/i;
    const dedicatedContactTextPattern =
      /\b(contact|contact us|get in touch|reach us|send a message|contatti|contatto|kontakt|impressum|contacto|nous contacter|contactez-nous)\b|تماس با ما|تماس|ارتباط با ما|فرم تماس/i;
    const aboutPattern =
      /(\/(about|about-us|chi-siamo|a-propos|درباره|درباره-ما)([/?#]|$))|\b(about us|chi siamo)\b|درباره ما/i;

    const candidates = new Map();

    doc.querySelectorAll("a[href]").forEach((link) => {
      try {
        const href = (link.getAttribute("href") || "").trim();
        if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("javascript:")) {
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

        const decodedPath = safeDecodeURIComponent(resolved.pathname);
        const linkText = (link.textContent || "").trim();
        const isContact =
          dedicatedContactPathPattern.test(decodedPath) ||
          dedicatedContactTextPattern.test(linkText);
        const isAbout =
          !isContact && (aboutPattern.test(decodedPath) || aboutPattern.test(linkText));

        if (!isContact && !isAbout) return;

        resolved.hash = "";
        const normalizedHref = resolved.href;
        const existing = candidates.get(normalizedHref);
        if (!existing || (isContact && !existing.isContact)) {
          candidates.set(normalizedHref, { url: normalizedHref, isContact });
        }
      } catch {
        // Ignore invalid URLs
      }
    });

    // Prioritize dedicated Contact pages before About pages, capped at 2 follow-up fetches
    return [...candidates.values()]
      .sort((a, b) => Number(b.isContact) - Number(a.isContact))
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

    const homeFormInfo = detectContactFormInfo(doc);
    const subPages = findSameOriginContactPages(doc, finalUrl, expectedHost);
    const firstContactCandidate = subPages.find((p) => p.isContact);

    let contactPageUrl = "";
    let hasContactForm = false;

    for (const candidate of subPages) {
      const needMoreContacts = emails.size === 0 || socialLinks.size === 0;
      const shouldInspectForContactPage = candidate.isContact && !hasContactForm;
      if (!needMoreContacts && !shouldInspectForContactPage) {
        break;
      }

      try {
        const subRes = await fetchHtmlDocument(candidate.url, expectedHost);
        extractContactsFromDocument(subRes.doc, subRes.finalUrl, emails, socialLinks);

        const subFormInfo = detectContactFormInfo(subRes.doc);
        if (subFormInfo.hasForm && !hasContactForm) {
          hasContactForm = true;
          contactPageUrl = subRes.finalUrl.href;
        } else if (candidate.isContact && !contactPageUrl) {
          contactPageUrl = subRes.finalUrl.href;
        }
      } catch {
        // Best-effort sub-page scan; keep homepage results intact
      }
    }

    // If no sub-page had an actual contact form, check whether the homepage itself has one
    if (!hasContactForm && homeFormInfo.hasForm) {
      hasContactForm = true;
      if (homeFormInfo.anchorId) {
        const anchorUrl = new URL(finalUrl.href);
        anchorUrl.hash = homeFormInfo.anchorId;
        contactPageUrl = anchorUrl.href;
      } else {
        contactPageUrl = finalUrl.href;
      }
    } else if (!contactPageUrl && firstContactCandidate) {
      contactPageUrl = firstContactCandidate.url;
    }

    return {
      pageTitle: (doc.title || "").trim().slice(0, 250),
      metaDescription: description.trim().slice(0, 1000),
      contactPageUrl: contactPageUrl.slice(0, 1000),
      hasContactForm,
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

  function getFreeCsvRemaining(store = latestStore) {
    const used = Math.max(0, Number(store?.freeCsvExportedTotal || 0));
    return Math.max(0, FREE_CSV_TOTAL_LIMIT - used);
  }

  function hasPaidCloudPlan() {
    if (!cloudEntitlements) return false;
    if (cloudEntitlements.limits?.maxExportRows === null) return true;
    const plan = String(cloudEntitlements.plan || "").trim().toLowerCase();
    return Boolean(plan && plan !== "free");
  }

  function renderQuotaStrip(hasCloudConfig) {
    if (!cloudQuotaStrip) return;
    if (!hasCloudConfig) {
      const remaining = getFreeCsvRemaining(latestStore);
      const used = FREE_CSV_TOTAL_LIMIT - remaining;
      const pct = Math.min(100, Math.round((used / FREE_CSV_TOTAL_LIMIT) * 100));
      cloudQuotaStrip.dataset.state = remaining === 0 ? "limit" : "free";
      quotaPlanLabel.textContent = t("quotaFreeMode");
      quotaCountLabel.textContent =
        remaining === 0
          ? t("quotaFreeModeExhausted", { limit: FREE_CSV_TOTAL_LIMIT })
          : t("quotaFreeModeHint", { remaining, limit: FREE_CSV_TOTAL_LIMIT });
      btnQuotaAction.textContent = remaining === 0 ? t("quotaUpgrade") : t("quotaSignIn");
      btnQuotaAction.hidden = false;
      quotaTrack.hidden = false;
      quotaBarFill.style.width = `${pct}%`;
      quotaBarFill.dataset.level = pct >= 100 ? "limit" : pct >= 80 ? "warn" : "ok";
      return;
    }

    if (entitlementsError) {
      cloudQuotaStrip.dataset.state = "limit";
      quotaPlanLabel.textContent = t("quotaVerificationNeeded");
      quotaCountLabel.textContent = entitlementsError;
      btnQuotaAction.textContent = t("quotaReconnect");
      btnQuotaAction.hidden = false;
      quotaTrack.hidden = true;
      return;
    }

    if (!cloudEntitlements) {
      cloudQuotaStrip.dataset.state = "loading";
      quotaPlanLabel.textContent = "MegaLead Cloud";
      quotaCountLabel.textContent = isCheckingEntitlements
        ? t("quotaCheckingPlan")
        : t("quotaConnected");
      btnQuotaAction.textContent = t("quotaOpen");
      btnQuotaAction.hidden = false;
      quotaTrack.hidden = true;
      return;
    }

    const used = Number(cloudEntitlements.leads_this_month || 0);
    const limit = Math.max(1, Number(cloudEntitlements.limits?.monthlyLeads || 100));
    const pct = Math.min(100, Math.round((used / limit) * 100));
    const exhausted = !cloudEntitlements.can_collect;
    const planLabel = i18n
      ? i18n.getPlanLabel(currentLang, cloudEntitlements.plan_label || cloudEntitlements.plan || "free")
      : cloudEntitlements.plan_label || "Free";

    cloudQuotaStrip.dataset.state = exhausted ? "limit" : "active";
    quotaPlanLabel.textContent = t("quotaPlanLabel", { plan: planLabel });
    quotaCountLabel.textContent = t("quotaUsage", {
      used: used.toLocaleString("en-US"),
      limit: limit.toLocaleString("en-US")
    });
    btnQuotaAction.textContent = exhausted ? t("quotaUpgrade") : t("quotaWorkspace");
    btnQuotaAction.hidden = false;
    quotaTrack.hidden = false;
    quotaBarFill.style.width = `${pct}%`;
    quotaBarFill.dataset.level = pct >= 100 ? "limit" : pct >= 80 ? "warn" : "ok";
  }

  async function refreshCloudEntitlements({ interactive = false } = {}) {
    const config = latestStore.cloudConfig || {};
    const parsed = normalizeCloudUrl(config.apiBaseUrl);
    if (!parsed || !config.syncToken) {
      cloudEntitlements = null;
      entitlementsError = "";
      renderQuotaStrip(false);
      return { ok: false, error: t("errNotConnected") };
    }

    if (interactive) {
      const granted = await ensureCloudPermission(parsed.originPattern);
      if (!granted) {
        entitlementsError = t("errPermRequiredShort");
        renderQuotaStrip(true);
        return { ok: false, error: t("errPermRequiredCloud") };
      }
    }

    isCheckingEntitlements = true;
    renderQuotaStrip(true);
    try {
      const response = await fetch(`${parsed.baseUrl}/api/extension/entitlements`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.syncToken}`
        }
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        cloudEntitlements = null;
        entitlementsError =
          response.status === 401
            ? t("errTokenExpired")
            : response.status === 403
              ? payload.error || t("errAccessDenied")
              : payload.error || `HTTP ${response.status}`;
        renderQuotaStrip(true);
        return { ok: false, error: payload.error || entitlementsError };
      }

      cloudEntitlements = payload;
      entitlementsError = "";
      renderQuotaStrip(true);
      return { ok: true, entitlements: payload };
    } catch {
      if (interactive) {
        entitlementsError = t("errCloudUnreachable");
        renderQuotaStrip(true);
        return { ok: false, error: t("errCouldNotReachCloud") };
      }
      renderQuotaStrip(true);
      return { ok: false, error: t("errCouldNotReachCloud") };
    } finally {
      isCheckingEntitlements = false;
      renderQuotaStrip(Boolean(latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken));
    }
  }

  function updateUI(store) {
    latestStore = store;
    const state = store.scraperState || "IDLE";
    const leads = store.leads || [];
    const websiteEnrichment = store.websiteEnrichment || {};
    const stats = store.stats || { totalFound: 0, totalProcessed: 0 };
    const keywords = store.keywords || [];
    const idx = store.currentKeywordIndex || 0;

    statusBadge.textContent = i18n ? i18n.getStateLabel(currentLang, state) : state;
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
    liveCounter.textContent =
      leads.length === 1
        ? t("leadCountSingle")
        : t("leadCountPlural", { count: leads.length });

    btnDeduplicate.disabled = leads.length === 0;
    btnClear.disabled = leads.length === 0;
    if (btnExportCsv) btnExportCsv.disabled = leads.length === 0;
    if (leads.length === 0) resetClearConfirm();
    btnSyncCloud.disabled = isSyncingCloud || leads.length === 0;

    const hasCloudConfig = Boolean(store.cloudConfig?.apiBaseUrl && store.cloudConfig?.syncToken);
    btnCloudSettings.dataset.connected = String(hasCloudConfig);
    cloudToggleLabel.textContent = hasCloudConfig ? t("cloudOn") : t("cloudShort");
    if (!isSyncingCloud) {
      btnSyncCloudLabel.textContent = hasCloudConfig
        ? leads.length
          ? t("syncCountToCloud", { count: leads.length })
          : t("syncToCloud")
        : t("connectAndSync");
    }
    updateCloudPanelState(store.cloudConfig, store.defaultCloudApiUrl);
    renderQuotaStrip(hasCloudConfig);

    const pendingWebsiteCount = new Set(
      leads
        .map((lead) => getPublicWebsite(lead.website))
        .filter((website) => website && websiteEnrichment[website.host]?.status !== "complete")
        .map((website) => website.host)
    ).size;
    btnEnrichWebsites.disabled = isEnrichingWebsites || pendingWebsiteCount === 0;
    if (!isEnrichingWebsites) {
      setEnrichButtonText(
        pendingWebsiteCount === 0 && leads.length ? t("enriched") : t("enrichSites")
      );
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
      cloudConnectedEmail.textContent = config.userEmail || config.userName || t("cloudConnectedFallback");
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
      setCloudConfigFeedback(t("cloudEnterUrlBelow"), true);
      return;
    }

    const granted = await ensureCloudPermission(parsed.originPattern);
    if (!granted) {
      setCloudConfigFeedback(t("cloudDomainPermDenied"), true);
      return;
    }

    isConnectingCloud = true;
    btnCloudWebConnect.disabled = true;
    btnCloudWebConnect.textContent = t("cloudOpeningWebsite");
    setCloudConfigFeedback(t("cloudFinishSignIn"));

    try {
      const response = await new Promise((resolve) => {
        chrome.runtime.sendMessage(
          { action: "START_CLOUD_CONNECT", apiBaseUrl: parsed.baseUrl },
          (res) => resolve(res || { ok: false, error: t("cloudBgUnreachable") })
        );
      });

      if (!response.ok) {
        setCloudConfigFeedback(response.error || t("cloudOpenFailed"), true);
      } else if (response.reusedTab) {
        setCloudConfigFeedback(t("cloudSwitchedTab"));
      } else {
        setCloudConfigFeedback(t("cloudWebsiteOpened"));
      }
    } finally {
      isConnectingCloud = false;
      btnCloudWebConnect.disabled = false;
      btnCloudWebConnect.textContent = t("cloudSignInWebsite");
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
    setCloudConfigFeedback(t("cloudDisconnected"));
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
      setCloudConfigFeedback(t("cloudInvalidUrl"), true);
      return;
    }
    if (!token.startsWith("mlk_")) {
      setCloudConfigFeedback(t("cloudInvalidToken"), true);
      return;
    }

    const granted = await ensureCloudPermission(parsed.originPattern);
    if (!granted) {
      setCloudConfigFeedback(t("cloudHostPermDenied"), true);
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
    setCloudConfigFeedback(t("cloudConnectedReady"));
  }

  async function syncLeadsToCloud() {
    if (isSyncingCloud) return;

    const { leads = [], keywords = [], websiteEnrichment = {}, cloudConfig = {} } =
      await chrome.storage.local.get(["leads", "keywords", "websiteEnrichment", "cloudConfig"]);

    if (leads.length === 0) {
      setCloudSyncFeedback(t("syncNoListings"), true);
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
      setCloudSyncFeedback(t("syncPermRequired"), true);
      return;
    }

    isSyncingCloud = true;
    btnSyncCloud.disabled = true;
    btnSyncCloudLabel.textContent = t("syncing");
    setCloudSyncFeedback(
      leads.length === 1
        ? t("syncUploadingSingle")
        : t("syncUploadingPlural", { count: leads.length })
    );

    const endpoint = `${parsed.baseUrl}/api/extension/sync`;
    const manifestVersion = chrome.runtime?.getManifest?.()?.version || "1.4.8";
    const campaignName =
      (cloudConfig.campaignName || "").trim() ||
      (keywords[0] || "").trim() ||
      "Local Business Collection";

    const BATCH_SIZE = 150;
    let totalInserted = 0;
    let totalUpdated = 0;
    let totalReceived = 0;
    let totalQuotaSkipped = 0;

    try {
      for (let i = 0; i < leads.length; i += BATCH_SIZE) {
        const chunk = leads.slice(i, i + BATCH_SIZE);
        const batchNum = Math.floor(i / BATCH_SIZE) + 1;
        const totalBatches = Math.ceil(leads.length / BATCH_SIZE);
        if (totalBatches > 1) {
          btnSyncCloudLabel.textContent = t("syncingBatch", {
            batch: batchNum,
            total: totalBatches
          });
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
          throw new Error(
            payload.error || t("syncFailedHttp", { status: response.status })
          );
        }

        totalReceived += payload.receivedCount || chunk.length;
        totalInserted += payload.insertedCount || 0;
        totalUpdated += payload.updatedCount || 0;
        totalQuotaSkipped += payload.quotaSkippedCount || 0;
      }

      if (totalQuotaSkipped > 0) {
        setCloudSyncFeedback(
          t("syncResultQuota", {
            inserted: totalInserted,
            updated: totalUpdated,
            skipped: totalQuotaSkipped
          }),
          true
        );
      } else {
        setCloudSyncFeedback(
          t("syncResultSuccess", {
            received: totalReceived,
            inserted: totalInserted,
            updated: totalUpdated
          })
        );
      }
      await refreshCloudEntitlements({ interactive: false });
    } catch (error) {
      console.error("[MapLead] Cloud sync failed:", error);
      setCloudSyncFeedback(error.message || t("syncCouldNotReach"), true);
      void refreshCloudEntitlements({ interactive: false });
    } finally {
      isSyncingCloud = false;
      updateUI(latestStore);
    }
  }

  /* ==========================================================================
     Free Local CSV Export (No Subscription Required)
     ========================================================================== */

  function escapeCsvCell(value) {
    let str = String(value ?? "");
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  async function exportLeadsToCsv() {
    const {
      leads = [],
      websiteEnrichment = {},
      freeCsvExportedTotal = 0
    } = await chrome.storage.local.get([
      "leads",
      "websiteEnrichment",
      "freeCsvExportedTotal"
    ]);
    if (!leads.length) {
      setCloudSyncFeedback(t("exportNoListings"), true);
      return;
    }

    const hasCloudConfig = Boolean(
      latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken
    );
    if (hasCloudConfig && !cloudEntitlements) {
      await refreshCloudEntitlements({ interactive: false });
    }

    const isPaid = hasPaidCloudPlan();
    const usedBefore = Math.max(0, Number(freeCsvExportedTotal || 0));
    const remainingBefore = Math.max(0, FREE_CSV_TOTAL_LIMIT - usedBefore);

    if (!isPaid && remainingBefore <= 0) {
      setCloudSyncFeedback(t("exportFreeLimitReached"), true);
      renderQuotaStrip(
        Boolean(latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken)
      );
      return;
    }

    const truncated = !isPaid && leads.length > remainingBefore;
    const targetLeads = truncated ? leads.slice(0, remainingBefore) : leads;

    const headers = [
      "Business Name",
      "Category",
      "Phone",
      "Website",
      "Contact Page URL",
      "Has Contact Form",
      "Primary Email",
      "All Emails",
      "Social Profiles",
      "Address",
      "City",
      "Country",
      "Rating",
      "Reviews",
      "Opening Hours",
      "Website Title",
      "Website Description",
      "Google Maps URL",
      "Keyword",
      "Scraped At"
    ];

    const rows = targetLeads.map((lead) => {
      const enriched = getEnrichmentForLead(lead, websiteEnrichment);
      const emails = Array.isArray(enriched.emails) ? enriched.emails : [];
      const socials = Array.isArray(enriched.socialLinks) ? enriched.socialLinks : [];
      return [
        lead.name || "",
        lead.category || "",
        lead.phone || "",
        lead.website || "",
        enriched.contactPageUrl || "",
        enriched.hasContactForm ? "Yes" : "No",
        emails[0] || "",
        emails.join("; "),
        socials.join("; "),
        lead.address || "",
        lead.city || "",
        lead.country || "",
        lead.rating ?? "",
        lead.reviews ?? lead.reviewsCount ?? "",
        lead.hours || lead.openingHours || "",
        enriched.pageTitle || "",
        enriched.metaDescription || "",
        lead.mapsUrl || "",
        lead.keyword || "",
        lead.scrapedAt || ""
      ]
        .map(escapeCsvCell)
        .join(",");
    });

    const csvContent = "\uFEFF" + [headers.map(escapeCsvCell).join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const dateSlug = new Date().toISOString().slice(0, 10);
    const link = document.createElement("a");
    link.href = url;
    link.download = `megalead-leads-${dateSlug}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (isPaid) {
      setCloudSyncFeedback(
        targetLeads.length === 1
          ? t("exportDoneUnlimitedSingle")
          : t("exportDoneUnlimitedPlural", { count: targetLeads.length })
      );
      return;
    }

    const nextUsed = Math.min(FREE_CSV_TOTAL_LIMIT, usedBefore + targetLeads.length);
    const nextRemaining = Math.max(0, FREE_CSV_TOTAL_LIMIT - nextUsed);
    await chrome.storage.local.set({ freeCsvExportedTotal: nextUsed });
    latestStore.freeCsvExportedTotal = nextUsed;
    renderQuotaStrip(
      Boolean(latestStore.cloudConfig?.apiBaseUrl && latestStore.cloudConfig?.syncToken)
    );

    if (truncated) {
      setCloudSyncFeedback(
        t("exportTruncatedFree", { exported: targetLeads.length, total: leads.length }),
        true
      );
    } else {
      setCloudSyncFeedback(
        targetLeads.length === 1
          ? t("exportDoneSingle", { remaining: nextRemaining })
          : t("exportDonePlural", { count: targetLeads.length, remaining: nextRemaining })
      );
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
    strong.textContent = t("emptyTitle");
    const span = document.createElement("span");
    span.textContent = t("emptyDesc");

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
      const safeContactPage = getPublicWebsite(enriched.contactPageUrl);
      if (emails.length > 0 || socials.length > 0 || safeContactPage) {
        const metaRow = document.createElement("div");
        metaRow.className = "lead-contact-meta";
        let hasPreviousItem = false;

        if (emails.length > 0) {
          const emailLabel = document.createElement("span");
          emailLabel.className = "lead-email";
          emailLabel.dir = "ltr";
          emailLabel.textContent = emails[0];
          emailLabel.title = emails.join("; ");
          metaRow.appendChild(emailLabel);
          hasPreviousItem = true;
        }
        if (socials.length > 0) {
          if (hasPreviousItem) {
            const sep = document.createElement("span");
            sep.textContent = "·";
            sep.setAttribute("aria-hidden", "true");
            metaRow.appendChild(sep);
          }
          const socialLabel = document.createElement("span");
          socialLabel.className = "lead-socials-count";
          socialLabel.textContent =
            socials.length === 1
              ? t("socialCountSingle")
              : t("socialCountPlural", { count: socials.length });
          socialLabel.title = socials.join("\n");
          metaRow.appendChild(socialLabel);
          hasPreviousItem = true;
        }
        if (safeContactPage) {
          if (hasPreviousItem) {
            const sep = document.createElement("span");
            sep.textContent = "·";
            sep.setAttribute("aria-hidden", "true");
            metaRow.appendChild(sep);
          }
          const contactLink = document.createElement("a");
          contactLink.href = enriched.contactPageUrl;
          contactLink.target = "_blank";
          contactLink.rel = "noopener noreferrer";
          contactLink.className = "lead-socials-count";
          contactLink.textContent = enriched.hasContactForm
            ? t("contactFormTag")
            : t("contactPageTag");
          contactLink.title = enriched.contactPageUrl;
          metaRow.appendChild(contactLink);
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
});