/**
 * Google Maps Lead Extractor - Background Service Worker
 */

async function readBundledCloudConfig() {
  try {
    const res = await fetch(chrome.runtime.getURL("cloud-config.json"));
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || typeof json !== "object") return null;
    return json;
  } catch {
    return null;
  }
}

async function bootstrapDefaultCloudUrl() {
  const bundled = await readBundledCloudConfig();
  const bundledUrl =
    typeof bundled?.apiBaseUrl === "string"
      ? bundled.apiBaseUrl.trim().replace(/\/+$/, "")
      : "";

  if (bundledUrl) {
    await chrome.storage.local.set({ defaultCloudApiUrl: bundledUrl });
    return bundledUrl;
  }

  const { defaultCloudApiUrl = "" } = await chrome.storage.local.get("defaultCloudApiUrl");
  return defaultCloudApiUrl;
}

async function getExpectedCloudOrigin() {
  const { cloudConfig, defaultCloudApiUrl, pendingCloudAuth } = await chrome.storage.local.get([
    "cloudConfig",
    "defaultCloudApiUrl",
    "pendingCloudAuth"
  ]);
  const bundled = await readBundledCloudConfig();
  const candidate =
    pendingCloudAuth?.apiBaseUrl ||
    defaultCloudApiUrl ||
    bundled?.apiBaseUrl ||
    cloudConfig?.apiBaseUrl ||
    "";
  if (!candidate) return null;
  try {
    return new URL(candidate).origin;
  } catch {
    return null;
  }
}

async function isTrustedBridgeSender(sender) {
  const tabUrl = sender?.tab?.url || sender?.url || "";
  if (!tabUrl) return false;
  try {
    const senderOrigin = new URL(tabUrl).origin;
    const expectedOrigin = await getExpectedCloudOrigin();
    return Boolean(expectedOrigin && senderOrigin === expectedOrigin);
  } catch {
    return false;
  }
}

function generateRandomState() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function handleStartCloudConnect(rawApiBaseUrl) {
  let candidate = typeof rawApiBaseUrl === "string" ? rawApiBaseUrl.trim().replace(/\/+$/, "") : "";
  if (!candidate) {
    candidate = await bootstrapDefaultCloudUrl();
  }
  if (!candidate) {
    return { ok: false, error: "Cloud website URL is not configured yet." };
  }

  let parsedOrigin;
  try {
    const parsed = new URL(candidate);
    const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
      return { ok: false, error: "Cloud website URL must use HTTPS." };
    }
    parsedOrigin = parsed.origin;
  } catch {
    return { ok: false, error: "Invalid Cloud website URL." };
  }

  const state = generateRandomState();
  await chrome.storage.local.set({
    defaultCloudApiUrl: parsedOrigin,
    pendingCloudAuth: {
      state,
      apiBaseUrl: parsedOrigin,
      createdAt: Date.now()
    }
  });

  // Check if the user already has the MapLead Cloud website open in a tab
  const existingTabs = await chrome.tabs.query({ url: `${parsedOrigin}/*` });
  if (existingTabs.length > 0) {
    const tab = existingTabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }

    // Ensure bridge.js is active on the tab (covers source-unpacked installs too)
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ["bridge.js"]
      });
    } catch {
      // Ignore if already injected via manifest content_scripts
    }

    try {
      await chrome.tabs.sendMessage(tab.id, { action: "TRIGGER_WEB_CONNECT", state });
      return { ok: true, reusedTab: true };
    } catch {
      // Fall through to navigating the tab directly with query params
      await chrome.tabs.update(tab.id, {
        url: `${parsedOrigin}/?connect_extension=1&state=${encodeURIComponent(state)}`,
        active: true
      });
      return { ok: true, reusedTab: true };
    }
  }

  // Open a new tab to the website's sign-in & connect flow
  const connectUrl = `${parsedOrigin}/?connect_extension=1&state=${encodeURIComponent(state)}`;
  const createdTab = await chrome.tabs.create({ url: connectUrl, active: true });

  // Inject bridge.js on load complete in case this install didn't have the domain in manifest.json
  const onUpdated = (tabId, changeInfo) => {
    if (tabId === createdTab.id && changeInfo.status === "complete") {
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.scripting
        .executeScript({ target: { tabId: createdTab.id }, files: ["bridge.js"] })
        .catch(() => {});
    }
  };
  chrome.tabs.onUpdated.addListener(onUpdated);

  return { ok: true, reusedTab: false };
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

  const existing = await chrome.storage.local.get([
    "leads",
    "keywords",
    "currentKeywordIndex",
    "scraperState",
    "activeTabId"
  ]);

  if (!existing.leads) {
    await chrome.storage.local.set({
      leads: [],
      keywords: [],
      currentKeywordIndex: 0,
      scraperState: "IDLE",
      activeTabId: null,
      stats: { totalFound: 0, totalProcessed: 0 }
    });
  }

  await bootstrapDefaultCloudUrl();
});

chrome.runtime.onStartup.addListener(async () => {
  await bootstrapDefaultCloudUrl();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "START_EXTRACTION") {
    handleStart(message.keywords).catch((error) => console.error("[Extractor] Start failed:", error));
    sendResponse({ status: "ACK" });
  } else if (message.action === "PAUSE_EXTRACTION") {
    handlePause().catch((error) => console.error("[Extractor] Pause failed:", error));
    sendResponse({ status: "ACK" });
  } else if (message.action === "RESUME_EXTRACTION") {
    handleResume().catch((error) => console.error("[Extractor] Resume failed:", error));
    sendResponse({ status: "ACK" });
  } else if (message.action === "STOP_EXTRACTION") {
    handleStop().catch((error) => console.error("[Extractor] Stop failed:", error));
    sendResponse({ status: "ACK" });
  } else if (message.action === "KEYWORD_COMPLETED") {
    handleKeywordNext(message.runId).catch((error) => console.error("[Extractor] Advancing keyword failed:", error));
    sendResponse({ status: "ACK" });
  } else if (message.action === "CLOUD_BOOTSTRAP") {
    bootstrapDefaultCloudUrl()
      .then((defaultCloudApiUrl) => sendResponse({ ok: true, defaultCloudApiUrl }))
      .catch(() => sendResponse({ ok: false }));
  } else if (message.action === "START_CLOUD_CONNECT") {
    handleStartCloudConnect(message.apiBaseUrl)
      .then((result) => sendResponse(result))
      .catch(() => sendResponse({ ok: false, error: "Could not open website for sign-in." }));
  } else if (message.action === "OPEN_CLOUD_DASHBOARD") {
    handleOpenCloudDashboard(message.apiBaseUrl)
      .then((result) => sendResponse(result))
      .catch(() => sendResponse({ ok: false }));
  } else if (message.action === "CLOUD_GET_STATUS") {
    (async () => {
      if (!(await isTrustedBridgeSender(sender))) {
        sendResponse(null);
        return;
      }
      await bootstrapDefaultCloudUrl();
      const { cloudConfig } = await chrome.storage.local.get("cloudConfig");
      sendResponse({
        installed: true,
        connected: Boolean(cloudConfig?.apiBaseUrl && cloudConfig?.syncToken),
        userEmail: cloudConfig?.userEmail || null,
        version: chrome.runtime.getManifest()?.version || "1.0.0"
      });
    })().catch(() => sendResponse(null));
  } else if (message.action === "CLOUD_PAIR") {
    (async () => {
      if (!(await isTrustedBridgeSender(sender))) {
        sendResponse({ ok: false, error: "Untrusted origin." });
        return;
      }
      const expectedOrigin = await getExpectedCloudOrigin();
      const syncToken = typeof message.syncToken === "string" ? message.syncToken.trim() : "";
      if (!expectedOrigin || !/^mlk_[A-Za-z0-9_-]{16,128}$/.test(syncToken)) {
        sendResponse({ ok: false, error: "Invalid pairing payload." });
        return;
      }

      const { cloudConfig: prev, pendingCloudAuth } = await chrome.storage.local.get([
        "cloudConfig",
        "pendingCloudAuth"
      ]);

      // If pairing came from a web-redirect flow with state, validate nonce & 15-min TTL
      if (message.state) {
        const isExpired =
          !pendingCloudAuth?.createdAt || Date.now() - pendingCloudAuth.createdAt > 15 * 60 * 1000;
        if (!pendingCloudAuth || pendingCloudAuth.state !== message.state || isExpired) {
          sendResponse({ ok: false, error: "Connection session expired. Please click Connect again." });
          return;
        }
      }

      const nextConfig = {
        apiBaseUrl: expectedOrigin,
        syncToken,
        userEmail: typeof message.userEmail === "string" ? message.userEmail.trim() : "",
        userName: typeof message.userName === "string" ? message.userName.trim() : "",
        campaignName: prev?.campaignName || ""
      };
      await chrome.storage.local.set({
        cloudConfig: nextConfig,
        defaultCloudApiUrl: expectedOrigin
      });
      await chrome.storage.local.remove("pendingCloudAuth");
      sendResponse({ ok: true, userEmail: nextConfig.userEmail });
    })().catch(() => sendResponse({ ok: false, error: "Could not save cloud connection." }));
  }
  return true;
});

async function handleOpenCloudDashboard(rawApiBaseUrl) {
  let candidate = typeof rawApiBaseUrl === "string" ? rawApiBaseUrl.trim().replace(/\/+$/, "") : "";
  if (!candidate) {
    candidate = await bootstrapDefaultCloudUrl();
  }
  if (!candidate) return { ok: false };
  let parsedOrigin;
  try {
    const parsed = new URL(candidate);
    const isLocal = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
      return { ok: false };
    }
    parsedOrigin = parsed.origin;
  } catch {
    return { ok: false };
  }

  const existingTabs = await chrome.tabs.query({ url: `${parsedOrigin}/*` });
  if (existingTabs.length > 0) {
    const tab = existingTabs[0];
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined) {
      await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
    }
    return { ok: true };
  }
  await chrome.tabs.create({ url: parsedOrigin, active: true });
  return { ok: true };
}

let activeNavigationCleanup = null;

function clearActiveNavigation() {
  if (typeof activeNavigationCleanup === "function") {
    try {
      activeNavigationCleanup();
    } catch {
      // Ignore cleanup errors
    }
    activeNavigationCleanup = null;
  }
}

// Lightweight keep-alive channel while content script is actively scraping
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "megalead-keepalive") return;
  port.onMessage.addListener(() => {
    // Receiving periodic pings keeps the MV3 service worker awake on Windows & macOS
  });
});

async function handleStart(keywords) {
  if (!keywords || keywords.length === 0) return;

  clearActiveNavigation();
  const { extractionRunId = 0 } = await chrome.storage.local.get("extractionRunId");

  const runId = extractionRunId + 1;
  await chrome.storage.local.set({
    keywords: keywords,
    currentKeywordIndex: 0,
    scraperState: "RUNNING",
    extractionRunId: runId
  });

  await runCurrentKeyword(runId);
}

async function handlePause() {
  await chrome.storage.local.set({ scraperState: "PAUSED" });
  const { extractionRunId } = await chrome.storage.local.get("extractionRunId");
  await sendActiveTabCommand("COMMAND_PAUSE", extractionRunId);
}

async function handleResume() {
  await chrome.storage.local.set({ scraperState: "RUNNING" });
  const { activeTabId, extractionRunId } = await chrome.storage.local.get([
    "activeTabId",
    "extractionRunId"
  ]);
  if (activeTabId) {
    const delivered = await sendActiveTabCommand("COMMAND_RESUME", extractionRunId);
    if (!delivered) {
      await runCurrentKeyword(extractionRunId);
    }
  } else {
    await runCurrentKeyword(extractionRunId);
  }
}

async function handleStop() {
  clearActiveNavigation();
  const { extractionRunId = 0 } = await chrome.storage.local.get("extractionRunId");
  await chrome.storage.local.set({
    scraperState: "STOPPED",
    extractionRunId: extractionRunId + 1
  });
  await sendActiveTabCommand("COMMAND_STOP", extractionRunId);
}

async function sendActiveTabCommand(action, runId) {
  const { activeTabId } = await chrome.storage.local.get("activeTabId");
  if (!activeTabId) return false;

  try {
    await chrome.tabs.sendMessage(activeTabId, { action, runId });
    return true;
  } catch (error) {
    console.warn(`[Extractor] Could not send ${action} to tab ${activeTabId}:`, error);
    return false;
  }
}

async function handleKeywordNext(runId) {
  const data = await chrome.storage.local.get([
    "keywords",
    "currentKeywordIndex",
    "scraperState",
    "extractionRunId"
  ]);
  if (data.scraperState !== "RUNNING" || data.extractionRunId !== runId) return;

  const nextIndex = (data.currentKeywordIndex || 0) + 1;
  if (nextIndex < data.keywords.length) {
    await chrome.storage.local.set({ currentKeywordIndex: nextIndex });
    await runCurrentKeyword(runId);
  } else {
    clearActiveNavigation();
    await chrome.storage.local.set({ scraperState: "IDLE" });
  }
}

async function findPreferredMapsTab() {
  // Prefer a Google Maps tab in the currently focused window (avoids Windows occluded background windows)
  const localTabs = await chrome.tabs.query({
    url: ["*://www.google.com/maps/*", "*://maps.google.com/*"],
    lastFocusedWindow: true
  });
  if (localTabs.length > 0) return localTabs[0];

  const anyTabs = await chrome.tabs.query({
    url: ["*://www.google.com/maps/*", "*://maps.google.com/*"]
  });
  return anyTabs.length > 0 ? anyTabs[0] : null;
}

async function ensureWindowUnoccluded(windowId) {
  if (windowId === undefined || windowId === null) return;
  try {
    const win = await chrome.windows.get(windowId);
    const updateInfo = { focused: true };
    if (win.state === "minimized") {
      updateInfo.state = "normal";
    }
    await chrome.windows.update(windowId, updateInfo);
  } catch {
    // Ignore window focus errors
  }
}

async function sendStartMessageWithRetry(tabId, keyword, runId) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
    if (
      (current.scraperState !== "RUNNING" && current.scraperState !== "PAUSED") ||
      current.extractionRunId !== runId
    ) {
      return;
    }

    try {
      await chrome.tabs.sendMessage(tabId, {
        action: "START_SCRAPING_KEYWORD",
        keyword,
        runId
      });
      return;
    } catch (error) {
      if (attempt === 2) {
        console.error("[Extractor] Could not start scraper in tab:", error);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
    }
  }
}

async function runCurrentKeyword(runId) {
  clearActiveNavigation();

  const data = await chrome.storage.local.get([
    "keywords",
    "currentKeywordIndex",
    "scraperState",
    "extractionRunId"
  ]);
  if (data.scraperState !== "RUNNING" || data.extractionRunId !== runId) return;

  const keyword = data.keywords[data.currentKeywordIndex];
  if (!keyword) return;

  const targetUrl = `https://www.google.com/maps/search/${encodeURIComponent(keyword)}?hl=en`;

  const preferredTab = await findPreferredMapsTab();
  const latest = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
  if (latest.scraperState !== "RUNNING" || latest.extractionRunId !== runId) return;

  let targetTabId = null;
  let injected = false;
  let navigationStarted = false;
  let sawLoading = false;
  let isNewTab = false;
  let injectDelayTimer = null;
  let fallbackTimer = null;

  const cleanup = () => {
    chrome.tabs.onUpdated.removeListener(tabListener);
    if (injectDelayTimer) {
      clearTimeout(injectDelayTimer);
      injectDelayTimer = null;
    }
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };
  activeNavigationCleanup = cleanup;

  const injectAndStart = () => {
    if (injected || targetTabId === null) return;
    injected = true;
    chrome.tabs.onUpdated.removeListener(tabListener);
    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }

    // Give Google Maps SPA time to mount and hydrate the results feed
    injectDelayTimer = setTimeout(async () => {
      injectDelayTimer = null;
      const current = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
      if (
        (current.scraperState !== "RUNNING" && current.scraperState !== "PAUSED") ||
        current.extractionRunId !== runId
      ) {
        return;
      }

      try {
        await chrome.scripting.executeScript({
          target: { tabId: targetTabId },
          files: ["content.js"]
        });
      } catch (error) {
        console.error("[Extractor] Could not inject content script:", error);
        return;
      }

      await sendStartMessageWithRetry(targetTabId, keyword, runId);
    }, 2400);
  };

  const tabListener = (tabId, changeInfo) => {
    if (tabId !== targetTabId || !navigationStarted) return;
    if (changeInfo.status === "loading") {
      sawLoading = true;
      return;
    }
    if (changeInfo.status === "complete" && (sawLoading || isNewTab)) {
      injectAndStart();
    }
  };

  // Register listener BEFORE navigating so we never miss the new page's load events
  chrome.tabs.onUpdated.addListener(tabListener);

  if (preferredTab) {
    targetTabId = preferredTab.id;
    await chrome.storage.local.set({ activeTabId: targetTabId });
    await ensureWindowUnoccluded(preferredTab.windowId);
    navigationStarted = true;
    await chrome.tabs.update(targetTabId, { url: targetUrl, active: true });
  } else {
    isNewTab = true;
    navigationStarted = true;
    const createdTab = await chrome.tabs.create({ url: targetUrl, active: true });
    targetTabId = createdTab.id;
    await chrome.storage.local.set({ activeTabId: targetTabId });
    await ensureWindowUnoccluded(createdTab.windowId);
  }

  // Fallback in case the tab was already on the exact same URL and never emits a loading -> complete cycle
  fallbackTimer = setTimeout(async () => {
    fallbackTimer = null;
    if (injected || targetTabId === null) return;
    try {
      const tab = await chrome.tabs.get(targetTabId);
      if (tab && tab.status === "complete") {
        injectAndStart();
      }
    } catch {
      cleanup();
    }
  }, 6000);
}