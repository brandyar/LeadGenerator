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

async function bootstrapBundledCloudConfig() {
  const bundled = await readBundledCloudConfig();
  if (!bundled) return null;

  const { cloudConfig, bundledConfigId } = await chrome.storage.local.get([
    "cloudConfig",
    "bundledConfigId"
  ]);

  const nextDefaultUrl =
    typeof bundled.apiBaseUrl === "string" ? bundled.apiBaseUrl.trim().replace(/\/+$/, "") : "";

  // Always preserve the deployed domain as default server URL
  if (nextDefaultUrl) {
    await chrome.storage.local.set({ defaultCloudApiUrl: nextDefaultUrl });
  }

  // Apply bundled pre-paired token once per downloaded package (configId)
  const expectedId = bundled.configId || "seeded";
  const hasNewPackage = bundledConfigId !== expectedId;

  if (hasNewPackage && nextDefaultUrl && typeof bundled.syncToken === "string" && bundled.syncToken.startsWith("mlk_")) {
    const seeded = {
      apiBaseUrl: nextDefaultUrl,
      syncToken: bundled.syncToken.trim(),
      userEmail: typeof bundled.userEmail === "string" ? bundled.userEmail.trim() : "",
      userName: typeof bundled.userName === "string" ? bundled.userName.trim() : "",
      campaignName: cloudConfig?.campaignName || ""
    };
    await chrome.storage.local.set({
      cloudConfig: seeded,
      bundledConfigId: bundled.configId || "seeded"
    });
    return seeded;
  }

  return cloudConfig || null;
}

async function getExpectedCloudOrigin() {
  const { cloudConfig, defaultCloudApiUrl } = await chrome.storage.local.get([
    "cloudConfig",
    "defaultCloudApiUrl"
  ]);
  const bundled = await readBundledCloudConfig();
  const candidate =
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

  await bootstrapBundledCloudConfig();
});

chrome.runtime.onStartup.addListener(async () => {
  await bootstrapBundledCloudConfig();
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
    bootstrapBundledCloudConfig()
      .then((cloudConfig) => sendResponse({ ok: true, cloudConfig }))
      .catch(() => sendResponse({ ok: false }));
  } else if (message.action === "CLOUD_GET_STATUS") {
    (async () => {
      if (!(await isTrustedBridgeSender(sender))) {
        sendResponse(null);
        return;
      }
      await bootstrapBundledCloudConfig();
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
      const { cloudConfig: prev } = await chrome.storage.local.get("cloudConfig");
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
      sendResponse({ ok: true, userEmail: nextConfig.userEmail });
    })().catch(() => sendResponse({ ok: false, error: "Could not save cloud connection." }));
  }
  return true;
});

async function handleStart(keywords) {
  if (!keywords || keywords.length === 0) return;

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
  const { activeTabId, extractionRunId } = await chrome.storage.local.get(["activeTabId", "extractionRunId"]);
  if (activeTabId) {
    await sendActiveTabCommand("COMMAND_RESUME", extractionRunId);
  } else {
    await runCurrentKeyword(extractionRunId);
  }
}

async function handleStop() {
  const { extractionRunId = 0 } = await chrome.storage.local.get("extractionRunId");
  await chrome.storage.local.set({
    scraperState: "STOPPED",
    extractionRunId: extractionRunId + 1
  });
  await sendActiveTabCommand("COMMAND_STOP", extractionRunId);
}

async function sendActiveTabCommand(action, runId) {
  const { activeTabId } = await chrome.storage.local.get("activeTabId");
  if (!activeTabId) return;

  try {
    await chrome.tabs.sendMessage(activeTabId, { action, runId });
  } catch (error) {
    console.warn(`[Extractor] Could not send ${action} to tab ${activeTabId}:`, error);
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
    await chrome.storage.local.set({ scraperState: "IDLE" });
  }
}

async function runCurrentKeyword(runId) {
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

  const existingTabs = await chrome.tabs.query({ url: "*://www.google.com/maps/*" });
  const latest = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
  if (latest.scraperState !== "RUNNING" || latest.extractionRunId !== runId) return;

  let targetTab = null;

  if (existingTabs.length > 0) {
    targetTab = existingTabs[0];
    await chrome.storage.local.set({ activeTabId: targetTab.id });
    targetTab = await chrome.tabs.update(targetTab.id, { url: targetUrl, active: true });
  } else {
    targetTab = await chrome.tabs.create({ url: targetUrl, active: true });
    await chrome.storage.local.set({ activeTabId: targetTab.id });
  }

  const tabListener = (tabId, changeInfo) => {
    if (tabId === targetTab.id && changeInfo.status === "complete") {
      chrome.tabs.onUpdated.removeListener(tabListener);
      setTimeout(async () => {
        const current = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
        if (
          (current.scraperState !== "RUNNING" && current.scraperState !== "PAUSED") ||
          current.extractionRunId !== runId
        ) return;

        try {
          await chrome.scripting.executeScript({
            target: { tabId: targetTab.id },
            files: ["content.js"]
          });
        } catch (error) {
          console.error("[Extractor] Could not inject content script:", error);
          return;
        }

        const latest = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
        if (
          (latest.scraperState !== "RUNNING" && latest.scraperState !== "PAUSED") ||
          latest.extractionRunId !== runId
        ) return;

        chrome.tabs.sendMessage(targetTab.id, {
          action: "START_SCRAPING_KEYWORD",
          keyword,
          runId
        }).catch((error) => console.error("[Extractor] Could not start scraper in tab:", error));
      }, 3000);
    }
  };

  chrome.tabs.onUpdated.addListener(tabListener);
  if (targetTab.status === "complete") {
    tabListener(targetTab.id, { status: "complete" });
  }
}