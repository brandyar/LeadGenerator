/**
 * Google Maps Lead Extractor - Robust In-Tab Content Script
 * Cross-platform (macOS + Windows) hardened with canonical Place ID deduplication,
 * stale-panel guards, multi-strategy card clicking, incremental scrolling,
 * and narrow-viewport Back-to-Results recovery.
 */

(function () {
  if (window.__GMAPS_LEAD_EXTRACTOR_LOADED) return;
  window.__GMAPS_LEAD_EXTRACTOR_LOADED = true;

  let state = "IDLE";
  let activeKeyword = "";
  let activeRunId = null;
  let activeFlowId = 0;
  let storageWriteQueue = Promise.resolve();

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.action === "START_SCRAPING_KEYWORD") {
      chrome.storage.local
        .get(["scraperState", "extractionRunId"])
        .then((data) => {
          if (
            data.extractionRunId !== message.runId ||
            (data.scraperState !== "RUNNING" && data.scraperState !== "PAUSED")
          ) {
            sendResponse({ status: "IGNORED" });
            return;
          }

          activeKeyword = message.keyword;
          activeRunId = message.runId;
          state = data.scraperState;
          const flowId = ++activeFlowId;

          startScraperFlow(message.runId, flowId).catch((error) => {
            console.error("[Extractor] Scraper flow failed:", error);
          });
          sendResponse({ status: "STARTED" });
        })
        .catch((error) => {
          console.error("[Extractor] Could not verify scraper state:", error);
          sendResponse({ status: "ERROR" });
        });
      return true;
    } else if (message.action === "COMMAND_PAUSE") {
      if (message.runId === activeRunId) state = "PAUSED";
      sendResponse({ status: "PAUSED" });
    } else if (message.action === "COMMAND_RESUME") {
      if (message.runId === activeRunId) state = "RUNNING";
      sendResponse({ status: "RESUMED" });
    } else if (message.action === "COMMAND_STOP") {
      if (message.runId === activeRunId) {
        state = "STOPPED";
        activeFlowId++;
      }
      sendResponse({ status: "STOPPED" });
    }
    return true;
  });

  /* ==========================================================================
     Canonical Identity & Normalization Helpers
     ========================================================================== */

  function safeDecode(value) {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  function isStrongPlaceKey(key) {
    return (
      typeof key === "string" &&
      (key.startsWith("fid:") || key.startsWith("pid:") || key.startsWith("cid:"))
    );
  }

  /**
   * Extracts a stable canonical key for any Google Maps place URL so that:
   * - Feed card hrefs (without /@lat,lng,zoom/)
   * - Address bar URLs (with /@lat,lng,zoom/)
   * - Sponsored/Ad cards vs organic cards for the same business
   * all resolve to the EXACT same strong place key, while distinct branches
   * with the same name always keep distinct keys.
   */
  function extractPlaceKey(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    const decoded = safeDecode(rawUrl.trim());

    const hexFeatureMatch = decoded.match(/!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (hexFeatureMatch) {
      return `fid:${hexFeatureMatch[1].toLowerCase()}`;
    }

    const chijMatch = decoded.match(/!1s(ChIJ[A-Za-z0-9_-]+)/);
    if (chijMatch) {
      return `pid:${chijMatch[1]}`;
    }

    const ftidMatch = decoded.match(/[?&]ftid=(0x[0-9a-f]+:0x[0-9a-f]+)/i);
    if (ftidMatch) {
      return `fid:${ftidMatch[1].toLowerCase()}`;
    }

    const cidMatch = decoded.match(/[?&]cid=(\d+)/i);
    if (cidMatch) {
      return `cid:${cidMatch[1]}`;
    }

    // Fallback: include rounded coordinates when present so two same-name branches don't collide
    const coordMatch = decoded.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
      decoded.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const canonicalUrl = normalizeCanonicalMapsUrl(rawUrl);
    if (canonicalUrl && coordMatch) {
      const lat = Number(coordMatch[1]).toFixed(4);
      const lng = Number(coordMatch[2]).toFixed(4);
      return `url:${canonicalUrl}@${lat},${lng}`;
    }
    return canonicalUrl ? `url:${canonicalUrl}` : "";
  }

  function normalizeCanonicalMapsUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    return rawUrl
      .split("?")[0]
      .replace(/\/@[^/]+\//, "/")
      .replace(/\/data=.*$/, "")
      .replace(/\/+$/, "")
      .trim()
      .toLowerCase();
  }

  function normalizeBusinessName(name) {
    if (!name || typeof name !== "string") return "";
    return name
      .normalize("NFKC")
      .replace(/[\u200B-\u200F\uFEFF]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function titlesRoughlyMatch(a, b) {
    const na = normalizeBusinessName(a);
    const nb = normalizeBusinessName(b);
    if (!na || !nb) return false;
    if (na === nb) return true;

    // Only match partial containment when the shorter string is substantial
    // (prevents false matches like "Dr. Smith" matching "Dr. Jones" or "Cafe A" matching "Cafe B")
    const shorter = na.length <= nb.length ? na : nb;
    const longer = na.length <= nb.length ? nb : na;
    if (shorter.length >= 6 && longer.includes(shorter)) {
      return true;
    }
    return false;
  }

  function normalizePhoneDigits(str) {
    if (!str || typeof str !== "string") return "";
    const digits = str.replace(/\D/g, "");
    return digits.length >= 7 && digits.length <= 16 ? digits : "";
  }

  /* ==========================================================================
     Lifecycle & Keep-Alive Helpers
     ========================================================================== */

  async function checkPausedOrStopped(runId, flowId) {
    while (true) {
      if (runId !== activeRunId || flowId !== activeFlowId || state === "STOPPED") {
        return true;
      }

      const data = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
      if (data.extractionRunId !== runId || flowId !== activeFlowId) return true;
      if (data.scraperState === "PAUSED") {
        state = "PAUSED";
        await sleep(300);
        continue;
      }
      if (data.scraperState !== "RUNNING") {
        state = data.scraperState || "IDLE";
        return true;
      }

      state = "RUNNING";
      return false;
    }
  }

  function openKeepAlivePort() {
    try {
      const port = chrome.runtime.connect({ name: "megalead-keepalive" });
      const interval = setInterval(() => {
        try {
          port.postMessage({ type: "PING" });
        } catch {
          clearInterval(interval);
        }
      }, 20000);
      return () => {
        clearInterval(interval);
        try {
          port.disconnect();
        } catch {
          // Ignore already disconnected port
        }
      };
    } catch {
      return () => {};
    }
  }

  /* ==========================================================================
     DOM Query, Scroll Container & Visibility Helpers
     ========================================================================== */

  function isElementVisible(el) {
    if (!el || !document.contains(el)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getFeedElement() {
    return (
      document.querySelector('div[role="feed"]') ||
      document.querySelector('div[aria-label^="Results for"]') ||
      document.querySelector('div[aria-label*="نتایج برای"]') ||
      document.querySelector('div.m6QErb.DxyBCb[aria-label]') ||
      document.querySelector('div.m6QErb[aria-label]')
    );
  }

  function isScrollableElement(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    const overflowY = style ? style.overflowY : "";
    const allowsScroll = overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay";
    return allowsScroll && el.scrollHeight > el.clientHeight + 4;
  }

  /**
   * Finds the ACTUAL scrollable container for the results feed (important when
   * Google Maps wraps div[role="feed"] inside or around a scrollable .m6QErb.DxyBCb).
   */
  function getScrollableFeedContainer(feed) {
    if (!feed) return null;
    if (isScrollableElement(feed)) return feed;

    // Check scrollable ancestors (up to 4 levels)
    let cur = feed.parentElement;
    for (let i = 0; i < 4 && cur; i++) {
      if (isScrollableElement(cur)) return cur;
      cur = cur.parentElement;
    }

    // Check scrollable descendants
    const inner = feed.querySelector("div.m6QErb.DxyBCb, div.m6QErb");
    if (isScrollableElement(inner)) return inner;

    return feed;
  }

  function getCardLinks(feed) {
    if (!feed) return [];
    const rawLinks = Array.from(
      feed.querySelectorAll('a.hfpxzc, div.Nv2PK a[href*="/maps/place/"], a[href*="/maps/place/"]')
    );

    const seenCards = new Set();
    const seenKeys = new Set();
    const result = [];

    for (const link of rawLinks) {
      const href = link.getAttribute("href") || "";
      if (!href || !href.includes("/maps/place/")) continue;

      // Ignore auxiliary photo/review sub-links if we already captured the main card link
      const cardContainer = link.closest("div.Nv2PK") || link.closest('div[jsaction*="mouseover:pane"]');
      if (cardContainer && seenCards.has(cardContainer)) continue;

      const key = extractPlaceKey(href);
      if (!key) continue;
      if (seenKeys.has(key) && !link.classList.contains("hfpxzc")) continue;

      if (cardContainer) seenCards.add(cardContainer);
      seenKeys.add(key);
      result.push(link);
    }

    return result;
  }

  function extractCardName(cardLink) {
    if (!cardLink) return "";
    const container = cardLink.closest("div.Nv2PK") || cardLink.parentElement;
    if (container) {
      const nameNode = container.querySelector(
        ".qBF1Pd, .fontHeadlineSmall, span.OSrXXb, div.NrDZNb"
      );
      if (nameNode) {
        const txt = (nameNode.innerText || nameNode.textContent || "").trim();
        if (txt) return txt;
      }
    }

    const aria = (cardLink.getAttribute("aria-label") || "").trim();
    return aria.replace(/\s*[·•]\s*(Visited link|Sponsored|تبلیغ).*$/i, "").trim();
  }

  function isSystemHeading(text) {
    if (!text) return true;
    const trimmed = text.trim();
    const lower = trimmed.toLowerCase();
    return (
      /^(results|نتایج|sponsored|google maps)$/i.test(trimmed) ||
      lower.startsWith("results for") ||
      trimmed.startsWith("نتایج برای")
    );
  }

  function getActiveDetailHeadingElement() {
    const candidates = Array.from(
      document.querySelectorAll('h1.DUwDvf, h1.lfPIob, div.TIHn2 h1, div.lMbq3e h1, div[role="main"] h1')
    );
    const seen = new Set();
    let fallback = null;

    for (let i = candidates.length - 1; i >= 0; i--) {
      const el = candidates[i];
      if (seen.has(el)) continue;
      seen.add(el);

      const text = (el.innerText || el.textContent || "").trim();
      if (!text || isSystemHeading(text)) continue;

      const main = el.closest('div[role="main"]');
      const insideFeedOnly = main && main.querySelector('div[role="feed"]');
      if (insideFeedOnly) continue;

      if (isElementVisible(el)) {
        return el;
      }
      if (!fallback) fallback = el;
    }

    return fallback;
  }

  function getDetailBusinessTitle() {
    const detailH1 = getActiveDetailHeadingElement();
    if (!detailH1) return "";
    return (detailH1.innerText || detailH1.textContent || "").trim();
  }

  function getDetailPanelRoot() {
    const detailH1 = getActiveDetailHeadingElement();
    if (detailH1) {
      const main = detailH1.closest('div[role="main"]');
      if (main && !main.querySelector('div[role="feed"]')) {
        return main;
      }
      const pane = detailH1.closest("div.bJzME, div.m6QErb");
      if (pane) return pane;
    }
    return document;
  }

  function getDetailSignature(panelRoot) {
    const root = panelRoot || getDetailPanelRoot();
    const addrEl = root.querySelector(
      'button[data-item-id="address"], button[aria-label*="Address:"], button[aria-label*="نشانی:"]'
    );
    const phone = extractCleanPhoneNumber(root);
    const addr = addrEl ? (addrEl.getAttribute("aria-label") || addrEl.innerText || "").trim() : "";
    const siteEl = root.querySelector(
      'a[data-item-id="authority"], a[aria-label*="Website:"], a[aria-label*="وب‌سایت:"]'
    );
    const site = siteEl ? siteEl.href || "" : "";
    return { addr, phone, site };
  }

  function hasDetailActionOrMetadata(panelRoot) {
    const root = panelRoot || getDetailPanelRoot();
    return Boolean(
      root.querySelector(
        [
          'button[data-value="Directions"]',
          'button[data-value="Save"]',
          'button[aria-label*="Directions"]',
          'button[aria-label*="مسیریابی"]',
          'button[aria-label*="Share"]',
          'button[aria-label*="اشتراک"]',
          'button[data-item-id="address"]',
          'button[data-item-id^="phone:"]',
          'button[data-item-id="oloc"]',
          'a[data-item-id="authority"]',
          'button[jsaction*="pane.rating.category"]',
          "button.DkEaL",
          'div[role="tablist"]',
          "div.F7nice"
        ].join(", ")
      )
    );
  }

  function isEndOfFeedVisible(feed) {
    if (!feed) return false;
    const endEl = feed.querySelector("span.HlvSq");
    if (endEl && isElementVisible(endEl)) return true;

    const pbEl = feed.querySelector("div.PbZDve");
    if (pbEl && isElementVisible(pbEl)) {
      const text = (pbEl.innerText || "").toLowerCase();
      if (
        text.includes("end of the list") ||
        text.includes("پایان فهرست") ||
        text.includes("you've reached the end")
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * On narrow viewports (e.g., Windows laptops with Chrome Side Panel open),
   * clicking a card can temporarily replace the results feed with the detail panel.
   * This restores the feed via Google Maps' Back button so we never stop early.
   */
  async function recoverFeedIfHidden(runId, flowId) {
    let feed = getFeedElement();
    if (feed && isElementVisible(feed)) return feed;

    const backBtn = document.querySelector(
      [
        'button[aria-label="Back"]',
        'button[aria-label*="Back to results"]',
        'button[aria-label*="بازگشت"]',
        'button[jsaction*="pane.back"]',
        "button.hYBOP"
      ].join(", ")
    );

    if (backBtn && isElementVisible(backBtn)) {
      backBtn.click();
      for (let i = 0; i < 12; i++) {
        await sleep(300);
        if (await checkPausedOrStopped(runId, flowId)) return null;
        feed = getFeedElement();
        if (feed && isElementVisible(feed) && getCardLinks(feed).length > 0) {
          return feed;
        }
      }
    }

    return getFeedElement();
  }

  /* ==========================================================================
     Deterministic Scrolling & Multi-Strategy Clicking (Windows + macOS Safe)
     ========================================================================== */

  function scrollCardIntoFeedView(feed, clickable, offsetNudge = 0) {
    const scrollEl = getScrollableFeedContainer(feed);
    try {
      if (scrollEl && scrollEl.contains(clickable)) {
        const containerRect = scrollEl.getBoundingClientRect();
        const cardRect = clickable.getBoundingClientRect();
        // Keep card comfortably below sticky search/filter bars (~96px safety margin)
        const idealOffset = Math.max(96, (containerRect.height - cardRect.height) / 2);
        const targetTop = scrollEl.scrollTop + (cardRect.top - containerRect.top) - idealOffset + offsetNudge;
        scrollEl.scrollTop = Math.max(0, targetTop);
        return;
      }
    } catch {
      // Fallback below
    }

    try {
      clickable.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
    } catch {
      clickable.scrollIntoView(true);
    }
  }

  function dispatchFullClickSequence(target) {
    const rect = target.getBoundingClientRect();
    const clientX = Math.round(rect.left + Math.max(4, Math.min(rect.width / 2, rect.width - 4)));
    const clientY = Math.round(rect.top + Math.max(4, Math.min(rect.height / 2, rect.height - 4)));
    const opts = { bubbles: true, cancelable: true, view: window, clientX, clientY, button: 0 };

    try {
      target.dispatchEvent(new PointerEvent("pointerdown", opts));
      target.dispatchEvent(new MouseEvent("mousedown", opts));
      target.dispatchEvent(new PointerEvent("pointerup", opts));
      target.dispatchEvent(new MouseEvent("mouseup", opts));
      target.dispatchEvent(new MouseEvent("click", opts));
    } catch {
      target.click();
    }
  }

  function clickCardReliably(clickable, attempt) {
    const container = clickable.closest("div.Nv2PK") || clickable.parentElement;
    const titleNode = container
      ? container.querySelector(".qBF1Pd, .fontHeadlineSmall, div.NrDZNb")
      : null;

    try {
      clickable.focus({ preventScroll: true });
    } catch {
      // Ignore focus failures
    }

    if (attempt === 0) {
      clickable.click();
      return;
    }

    if (attempt === 1) {
      // Strategy 2: full pointer + mouse click on the link, and if title node is visible, click it too
      dispatchFullClickSequence(clickable);
      if (titleNode && isElementVisible(titleNode) && titleNode !== clickable) {
        try {
          titleNode.click();
        } catch {
          // Ignore
        }
      }
      return;
    }

    // Strategy 3: click the visible card container / title + Enter keypress fallback on the anchor
    const fallbackTarget = (titleNode && isElementVisible(titleNode)) ? titleNode : (container || clickable);
    dispatchFullClickSequence(fallbackTarget);
    try {
      clickable.focus({ preventScroll: true });
      clickable.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true })
      );
      clickable.click();
    } catch {
      // Ignore
    }
  }

  /**
   * Scrolls the feed incrementally (~75% of viewport per step) so Google Maps
   * never skips intermediate lazy-loaded batches or virtualizes past unprocessed cards.
   */
  async function scrollFeedForMore(feed, processedKeys, runId, flowId) {
    const scrollEl = getScrollableFeedContainer(feed);
    if (!scrollEl) return { stopped: false, loadedMore: false, endReached: true };

    const prevHeight = scrollEl.scrollHeight;
    const triggerScrollEvents = (targetEl) => {
      try {
        targetEl.dispatchEvent(new Event("scroll", { bubbles: true }));
        targetEl.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 650, bubbles: true, cancelable: true })
        );
      } catch {
        // Ignore synthetic event errors
      }
    };

    const hasUnprocessedNow = (liveFeed) => {
      const links = getCardLinks(liveFeed);
      return links.some((l) => {
        const key = extractPlaceKey(l.getAttribute("href") || "");
        return key && !processedKeys.has(key);
      });
    };

    // Step 1: If we are not yet near the bottom, advance incrementally instead of jumping straight to the end
    const maxScrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    if (scrollEl.scrollTop < maxScrollTop - 80) {
      const step = Math.max(360, Math.round(scrollEl.clientHeight * 0.75));
      scrollEl.scrollTop = Math.min(maxScrollTop, scrollEl.scrollTop + step);
      triggerScrollEvents(scrollEl);
      await sleep(550);
      if (await checkPausedOrStopped(runId, flowId)) return { stopped: true, loadedMore: false };

      const liveFeed = getFeedElement();
      if (liveFeed && hasUnprocessedNow(liveFeed)) {
        return { stopped: false, loadedMore: true, endReached: false };
      }
    }

    // Step 2: Advance to the bottom to trigger Google Maps' next batch fetch
    scrollEl.scrollTop = scrollEl.scrollHeight;
    triggerScrollEvents(scrollEl);

    // Poll up to ~4.2s (returns immediately once new cards arrive)
    for (let tick = 0; tick < 12; tick++) {
      await sleep(350);
      if (await checkPausedOrStopped(runId, flowId)) return { stopped: true, loadedMore: false };

      const liveFeed = getFeedElement();
      if (!liveFeed) return { stopped: false, loadedMore: false, endReached: false };

      const liveScrollEl = getScrollableFeedContainer(liveFeed) || scrollEl;

      if (hasUnprocessedNow(liveFeed) || liveScrollEl.scrollHeight > prevHeight + 20) {
        return { stopped: false, loadedMore: true, endReached: false };
      }

      if (isEndOfFeedVisible(liveFeed)) {
        return { stopped: false, loadedMore: false, endReached: true };
      }

      // Mid-wait nudge: scroll up slightly then back to bottom to wake up IntersectionObserver on Windows
      if (tick === 4 || tick === 8) {
        liveScrollEl.scrollTop = Math.max(0, liveScrollEl.scrollHeight - 280);
        triggerScrollEvents(liveScrollEl);
        await sleep(160);
        liveScrollEl.scrollTop = liveScrollEl.scrollHeight;
        triggerScrollEvents(liveScrollEl);
      }
    }

    const finalFeed = getFeedElement();
    const finalScrollEl = getScrollableFeedContainer(finalFeed) || scrollEl;
    const endReached = isEndOfFeedVisible(finalFeed);
    const loadedMore = Boolean(
      (finalFeed && hasUnprocessedNow(finalFeed)) || finalScrollEl.scrollHeight > prevHeight + 20
    );
    return { stopped: false, loadedMore, endReached };
  }

  /* ==========================================================================
     Initial Feed Readiness (Supports Multi-Result Feed AND Single-Place Redirect)
     ========================================================================== */

  async function waitForInitialFeedReady(runId, flowId) {
    let feed = null;
    let attempts = 0;

    // 1. Wait until the results feed mounts with cards, OR Google Maps redirects directly to a single place
    while (attempts < 40) {
      if (await checkPausedOrStopped(runId, flowId)) return { mode: "STOPPED", feed: null };

      feed = getFeedElement();
      if (feed && getCardLinks(feed).length > 0) {
        break;
      }

      // Single-result direct place page (no feed container)
      if (
        attempts >= 5 &&
        !feed &&
        window.location.href.includes("/maps/place/") &&
        getDetailBusinessTitle() &&
        hasDetailActionOrMetadata()
      ) {
        return { mode: "SINGLE_PLACE", feed: null };
      }

      await sleep(700);
      attempts++;
    }

    if (!feed || getCardLinks(feed).length === 0) {
      if (window.location.href.includes("/maps/place/") && getDetailBusinessTitle()) {
        return { mode: "SINGLE_PLACE", feed: null };
      }
      return { mode: "EMPTY", feed: null };
    }

    // 2. Wait for the initial batch of cards to settle & hydrate click handlers
    let prevCount = getCardLinks(feed).length;
    let stableTicks = 0;
    for (let i = 0; i < 8; i++) {
      if (await checkPausedOrStopped(runId, flowId)) return { mode: "STOPPED", feed: null };
      await sleep(450);
      feed = getFeedElement();
      if (!feed) return { mode: "EMPTY", feed: null };
      const currentCount = getCardLinks(feed).length;
      if (currentCount === prevCount && currentCount > 0) {
        stableTicks++;
        if (stableTicks >= 2) break;
      } else {
        prevCount = currentCount;
        stableTicks = 0;
      }
    }

    // 3. Ensure feed starts cleanly at card #1
    if (await checkPausedOrStopped(runId, flowId)) return { mode: "STOPPED", feed: null };
    feed = getFeedElement();
    const scrollEl = getScrollableFeedContainer(feed);
    if (scrollEl) {
      scrollEl.scrollTop = 0;
    }
    await sleep(1100);
    return { mode: "FEED", feed: getFeedElement() };
  }

  /* ==========================================================================
     Main Scraping Loop
     ========================================================================== */

  async function startScraperFlow(runId, flowId) {
    console.log("[Extractor] شروع پردازش برای:", activeKeyword);
    const stopKeepAlive = openKeepAlivePort();

    try {
      const init = await waitForInitialFeedReady(runId, flowId);
      if (init.mode === "STOPPED") return;

      if (init.mode === "SINGLE_PLACE") {
        await sleep(600);
        if (await checkPausedOrStopped(runId, flowId)) return;
        const singleLead = extractBusinessDetails(
          window.location.href,
          "",
          extractPlaceKey(window.location.href)
        );
        if (singleLead && singleLead.name) {
          await saveLead(singleLead, 1);
        }
        if (await checkPausedOrStopped(runId, flowId)) return;
        chrome.runtime
          .sendMessage({ action: "KEYWORD_COMPLETED", runId })
          .catch((error) => console.error("[Extractor] Could not report keyword completion:", error));
        return;
      }

      let feed = init.feed;
      if (!feed) {
        console.warn("[Extractor] فید نتایج پیدا نشد.");
        if (await checkPausedOrStopped(runId, flowId)) return;
        chrome.runtime
          .sendMessage({ action: "KEYWORD_COMPLETED", runId })
          .catch((error) => console.error("[Extractor] Could not report keyword completion:", error));
        return;
      }

      const processedKeys = new Set();
      const clickRetryCount = new Map();
      const discoveredKeys = new Set();
      let lastReportedDiscovered = 0;
      let consecutiveFails = 0;

      while (consecutiveFails < 6) {
        if (await checkPausedOrStopped(runId, flowId)) return;

        feed = await recoverFeedIfHidden(runId, flowId);
        if (!feed) break;

        const cardLinks = getCardLinks(feed);
        for (const link of cardLinks) {
          const key = extractPlaceKey(link.getAttribute("href") || "");
          if (key) discoveredKeys.add(key);
        }

        if (discoveredKeys.size > lastReportedDiscovered) {
          lastReportedDiscovered = discoveredKeys.size;
          await updateDiscoveredCount(discoveredKeys.size);
        }

        let targetCard = null;
        let targetHref = "";
        let targetKey = "";

        for (const link of cardLinks) {
          const rawHref = link.getAttribute("href") || "";
          const placeKey = extractPlaceKey(rawHref);
          if (placeKey && !processedKeys.has(placeKey)) {
            targetCard = link;
            targetHref = rawHref.split("?")[0];
            targetKey = placeKey;
            break;
          }
        }

        if (!targetCard) {
          const scrollResult = await scrollFeedForMore(feed, processedKeys, runId, flowId);
          if (scrollResult.stopped) return;
          if (scrollResult.loadedMore) {
            consecutiveFails = 0;
          } else if (scrollResult.endReached) {
            // Double-check one last time that no unprocessed cards remain in the DOM before exiting
            const checkFeed = getFeedElement();
            const remaining = getCardLinks(checkFeed).some((l) => {
              const k = extractPlaceKey(l.getAttribute("href") || "");
              return k && !processedKeys.has(k);
            });
            if (remaining) {
              consecutiveFails = 0;
            } else {
              consecutiveFails += 3;
            }
          } else {
            consecutiveFails++;
          }
          continue;
        }

        consecutiveFails = 0;

        // Extract clean business name directly from card
        const cardName = extractCardName(targetCard);

        // Pre-click duplicate check using canonical Place Key (never skips distinct Place IDs!)
        const isDup = await isLeadDuplicate(targetHref, cardName, targetKey);
        if (isDup) {
          processedKeys.add(targetKey);
          console.log("[Extractor] رد کردن بیزینس تکراری:", cardName || targetKey);
          continue;
        }

        // Snapshot current detail panel BEFORE clicking so we never read stale data
        const prevH1Node = getActiveDetailHeadingElement();
        const prevTitle = getDetailBusinessTitle();
        const prevUrl = window.location.href;
        const prevPlaceKey = extractPlaceKey(prevUrl);
        const prevSig = prevTitle ? getDetailSignature() : { addr: "", phone: "", site: "" };

        // Exact normalized check so similarly named businesses (e.g., "Dr. A" vs "Dr. B")
        // ALWAYS require the detail panel heading to change
        const expectTitleChange =
          Boolean(prevTitle) &&
          (!cardName || normalizeBusinessName(prevTitle) !== normalizeBusinessName(cardName));

        let loaded = false;
        const MAX_CLICK_ATTEMPTS = 3;
        for (let clickAttempt = 0; clickAttempt < MAX_CLICK_ATTEMPTS && !loaded; clickAttempt++) {
          if (await checkPausedOrStopped(runId, flowId)) return;

          // Re-locate card in case Google Maps re-rendered/virtualized the feed DOM
          const freshFeed = await recoverFeedIfHidden(runId, flowId);
          let clickable = targetCard;
          if (clickAttempt > 0 || !document.contains(clickable)) {
            const freshLinks = getCardLinks(freshFeed);
            const match = freshLinks.find(
              (l) => extractPlaceKey(l.getAttribute("href") || "") === targetKey
            );
            if (match) clickable = match;
          }

          if (!clickable || !document.contains(clickable)) break;

          // Slightly vary scroll offset on retries in case a sticky chip/header overlapped the card
          const offsetNudge = clickAttempt === 0 ? 0 : clickAttempt === 1 ? -45 : 45;
          scrollCardIntoFeedView(freshFeed, clickable, offsetNudge);
          await sleep(clickAttempt === 0 ? 260 : 420);

          if (await checkPausedOrStopped(runId, flowId)) return;
          clickCardReliably(clickable, clickAttempt);

          loaded = await waitForDetailPanel(runId, flowId, {
            expectedName: cardName,
            expectedHref: targetHref,
            expectedPlaceKey: targetKey,
            prevTitle,
            prevUrl,
            prevPlaceKey,
            prevH1Node,
            prevSig,
            expectTitleChange,
            isFinalAttempt: clickAttempt === MAX_CLICK_ATTEMPTS - 1
          });
        }

        if (loaded) {
          if (await checkPausedOrStopped(runId, flowId)) return;

          const leadData = extractBusinessDetails(targetHref, cardName, targetKey);

          // Final anti-stale guard: if we expected a different business name than the previous panel
          // and still extracted the previous business's exact title, DO NOT save a duplicate!
          const extractedStalePrevious =
            expectTitleChange &&
            leadData &&
            normalizeBusinessName(leadData.name) === normalizeBusinessName(prevTitle);

          if (extractedStalePrevious) {
            console.warn(
              "[Extractor] پنل قبلی هنوز تغییر نکرده بود، تلاش مجدد:",
              cardName || targetKey
            );
            const tries = (clickRetryCount.get(targetKey) || 0) + 1;
            clickRetryCount.set(targetKey, tries);
            if (tries >= 3) {
              processedKeys.add(targetKey);
            } else {
              await sleep(1000);
            }
          } else {
            processedKeys.add(targetKey);
            if (leadData && leadData.name) {
              const saveRes = await saveLead(leadData, discoveredKeys.size);
              if (saveRes.saved) {
                console.log("[Extractor] ذخیره شد:", leadData.name);
              } else {
                console.log("[Extractor] تکراری در مرحله ذخیره رد شد:", leadData.name);
              }
            }
          }
        } else {
          const tries = (clickRetryCount.get(targetKey) || 0) + 1;
          clickRetryCount.set(targetKey, tries);
          if (tries >= 3) {
            processedKeys.add(targetKey);
            console.warn("[Extractor] پنل جزئیات باز نشد، رد شد:", cardName || targetKey);
          } else {
            await sleep(1000);
          }
        }

        await sleep(450 + Math.random() * 400);
      }

      if (await checkPausedOrStopped(runId, flowId)) return;
      console.log("[Extractor] کلمه کلیدی به پایان رسید:", activeKeyword);
      chrome.runtime
        .sendMessage({ action: "KEYWORD_COMPLETED", runId })
        .catch((error) => console.error("[Extractor] Could not report keyword completion:", error));
    } finally {
      stopKeepAlive();
    }
  }

  /* ==========================================================================
     Stale-Proof Detail Panel Waiter & Settler
     ========================================================================== */

  async function waitForDetailPanel(runId, flowId, ctx) {
    const {
      expectedName = "",
      expectedHref = "",
      expectedPlaceKey = "",
      prevTitle = "",
      prevUrl = "",
      prevPlaceKey = "",
      prevH1Node = null,
      prevSig = { addr: "", phone: "", site: "" },
      expectTitleChange = false,
      isFinalAttempt = false
    } = ctx;

    const prevTitleNorm = normalizeBusinessName(prevTitle);
    const expectedSlug = expectedHref
      ? expectedHref.split("/maps/place/")[1]?.split("/")[0] || ""
      : "";

    let retries = 0;
    // Allow generous timeout (~14s) once navigation starts or on final attempt;
    // bail out quickly (~3.2s) on early attempts if click clearly did not register at all.
    const MAX_RETRIES = isFinalAttempt ? 40 : 28;
    const DEAD_CLICK_TICKS = 9; // ~3.15s with zero URL/title change

    while (retries < MAX_RETRIES) {
      if (await checkPausedOrStopped(runId, flowId)) return false;

      const currentH1Node = getActiveDetailHeadingElement();
      const currentTitle = currentH1Node
        ? (currentH1Node.innerText || currentH1Node.textContent || "").trim()
        : "";
      const currentTitleNorm = normalizeBusinessName(currentTitle);
      const currentUrl = window.location.href;
      const currentPlaceKey = extractPlaceKey(currentUrl);
      const panelRoot = getDetailPanelRoot();

      const placeKeyMatchesExpected =
        Boolean(expectedPlaceKey) && currentPlaceKey === expectedPlaceKey;
      const urlSlugMatches = Boolean(expectedSlug) && currentUrl.includes(expectedSlug);
      const urlChanged =
        Boolean(prevUrl) && currentUrl !== prevUrl && currentUrl.includes("/place/");
      const titleChanged = Boolean(currentTitleNorm) && currentTitleNorm !== prevTitleNorm;
      const titleMatchesExpected =
        Boolean(expectedName) && titlesRoughlyMatch(currentTitle, expectedName);

      // Early dead-click detection on non-final attempts: if nothing started changing after ~3.15s,
      // return false quickly so the caller tries the next click strategy right away!
      const anyNavigationSignal =
        urlChanged ||
        placeKeyMatchesExpected ||
        titleChanged ||
        (!prevTitleNorm && Boolean(currentTitleNorm));

      if (!isFinalAttempt && retries >= DEAD_CLICK_TICKS && !anyNavigationSignal) {
        return false;
      }

      // CRITICAL: Never accept a panel that STILL displays the previous business's H1
      // when we clicked a card with a DIFFERENT name — even if window.location.href already updated!
      const isStaleTitle = expectTitleChange && currentTitleNorm === prevTitleNorm;

      let switched = false;
      if (!prevTitleNorm) {
        // First business opened in this session
        switched =
          Boolean(currentTitleNorm) &&
          (titleMatchesExpected || placeKeyMatchesExpected || urlSlugMatches || retries >= 5);
      } else if (expectTitleChange) {
        // Switching to a differently named business
        switched =
          Boolean(currentTitleNorm) &&
          !isStaleTitle &&
          (titleMatchesExpected ||
            (titleChanged && (placeKeyMatchesExpected || urlChanged || retries >= 3)));
      } else {
        // Rare case: switching between two branches with the EXACT same chain name
        const sig = getDetailSignature(panelRoot);
        const contentChanged =
          (prevH1Node && currentH1Node && currentH1Node !== prevH1Node) ||
          (Boolean(sig.addr) && sig.addr !== prevSig.addr) ||
          (Boolean(sig.phone) && sig.phone !== prevSig.phone) ||
          (Boolean(sig.site) && sig.site !== prevSig.site);

        const placeSwitched =
          placeKeyMatchesExpected ||
          (Boolean(currentPlaceKey) && currentPlaceKey !== prevPlaceKey) ||
          urlChanged;

        switched = Boolean(currentTitleNorm) && placeSwitched && (contentChanged || retries >= 6);
      }

      const panelReady = hasDetailActionOrMetadata(panelRoot);

      if (switched && (panelReady || retries >= 14)) {
        await waitForPanelMetadataSettle(
          runId,
          flowId,
          expectedPlaceKey,
          expectedName,
          expectTitleChange,
          prevTitleNorm
        );
        return true;
      }

      await sleep(350);
      retries++;
    }

    return false;
  }

  async function waitForPanelMetadataSettle(
    runId,
    flowId,
    expectedPlaceKey,
    expectedName,
    expectTitleChange,
    prevTitleNorm
  ) {
    let lastSig = "";
    let stableCount = 0;

    // Up to 5 short checks (~1.4s max; exits in ~560ms once metadata stabilizes)
    for (let i = 0; i < 5; i++) {
      await sleep(280);
      if (await checkPausedOrStopped(runId, flowId)) return;

      const root = getDetailPanelRoot();
      const title = getDetailBusinessTitle();
      if (expectTitleChange && normalizeBusinessName(title) === prevTitleNorm) {
        stableCount = 0;
        continue;
      }

      const sig = getDetailSignature(root);
      const key = `${title}|${sig.addr}|${sig.phone}|${sig.site}`;
      const hasCoreField = Boolean(sig.addr || sig.phone || sig.site);

      if (key === lastSig && (hasCoreField || i >= 2)) {
        stableCount++;
        if (stableCount >= 2) break;
      } else {
        lastSig = key;
        stableCount = 0;
      }

      if (
        i >= 2 &&
        hasCoreField &&
        (!expectedPlaceKey || extractPlaceKey(window.location.href) === expectedPlaceKey) &&
        (!expectedName || titlesRoughlyMatch(title, expectedName))
      ) {
        break;
      }
    }
  }

  /* ==========================================================================
     Detail Extraction (Scoped to Active Visible Detail Panel)
     ========================================================================== */

  function extractBusinessDetails(url, cardNameFallback, expectedPlaceKey = "") {
    const panelRoot = getDetailPanelRoot();
    const currentUrl = window.location.href;
    const currentUrlKey = extractPlaceKey(currentUrl);
    const useCurrentUrl =
      currentUrl.includes("/place/") &&
      (!expectedPlaceKey || !currentUrlKey || currentUrlKey === expectedPlaceKey);

    const resolvedMapsUrl = useCurrentUrl ? currentUrl : url;
    const placeKey = expectedPlaceKey || extractPlaceKey(resolvedMapsUrl);

    const data = {
      name: "",
      category: "",
      phone: "",
      website: "",
      address: "",
      city: "",
      country: "",
      mapsUrl: resolvedMapsUrl,
      placeKey,
      rating: "",
      reviewsCount: "",
      openingHours: "",
      description: "",
      keyword: activeKeyword,
      scrapedAt: new Date().toISOString()
    };

    let businessName = getDetailBusinessTitle();
    if (!businessName && cardNameFallback) {
      businessName = cardNameFallback.trim();
    }
    data.name = businessName;

    const catBtn = panelRoot.querySelector('button[jsaction*="pane.rating.category"], button.DkEaL');
    if (catBtn) data.category = (catBtn.innerText || "").trim();

    const ratingEl = panelRoot.querySelector('div.F7nice span[aria-hidden="true"]');
    if (ratingEl) data.rating = (ratingEl.innerText || "").trim();

    const reviewsEl = panelRoot.querySelector(
      'div.F7nice span[aria-label*="reviews"], div.F7nice span[aria-label*="review"], div.F7nice span[aria-label*="نظر"]'
    );
    if (reviewsEl) {
      const match = (reviewsEl.getAttribute("aria-label") || "").match(/([\d,.]+)/);
      data.reviewsCount = match ? match[1].replace(/,/g, "") : "";
    }

    data.phone = extractCleanPhoneNumber(panelRoot);

    const siteEl = panelRoot.querySelector(
      'a[data-item-id="authority"], a[aria-label*="Website:"], a[aria-label*="وب‌سایت:"]'
    );
    if (siteEl) data.website = siteEl.href || (siteEl.innerText || "").trim();

    const addrEl = panelRoot.querySelector(
      'button[data-item-id="address"], button[aria-label*="Address:"], button[aria-label*="نشانی:"]'
    );
    if (addrEl) {
      const full = addrEl.getAttribute("aria-label") || addrEl.innerText || "";
      data.address = full.replace(/^(Address|نشانی|آدرس):\s*/i, "").trim();
      const parts = data.address.split(",").map((p) => p.trim());
      if (parts.length >= 2) {
        data.country = parts[parts.length - 1];
        data.city = parts[parts.length - 2].replace(/\d+/g, "").trim();
      }
    }

    const hoursEl = panelRoot.querySelector(
      'div[aria-label*="hours"], div[aria-label*="ساعت"], div.t39EBf'
    );
    if (hoursEl) {
      data.openingHours = hoursEl.getAttribute("aria-label") || (hoursEl.innerText || "").trim();
    }

    const descEl = panelRoot.querySelector('div.PYvSYb, div[class*="editorialSummary"]');
    if (descEl) data.description = (descEl.innerText || "").trim();

    return data;
  }

  function extractCleanPhoneNumber(scope = document) {
    const invalidLabels = [
      "send to phone",
      "send to your phone",
      "call",
      "phone",
      "copy phone number",
      "ارسال به تلفن",
      "ارسال به گوشی",
      "تماس",
      "شماره تلفن",
      "کپی شماره"
    ];

    const telLink = scope.querySelector('a[href^="tel:"]');
    if (telLink) {
      const num = (telLink.getAttribute("href") || "").replace(/^tel:/i, "").trim();
      if (isValidPhone(num)) return num;
    }

    const candidates = scope.querySelectorAll(
      'button[data-item-id^="phone:"], button[aria-label*="Phone:"], button[aria-label*="phone:"], button[aria-label*="تلفن:"]'
    );

    for (const el of candidates) {
      const aria = el.getAttribute("aria-label") || "";
      const itemId = el.getAttribute("data-item-id") || "";
      const text = el.innerText || "";

      let val = "";
      if (itemId.startsWith("phone:tel:")) {
        val = itemId.replace("phone:tel:", "").trim();
      } else if (/phone:/i.test(aria)) {
        val = aria.split(/phone:/i)[1].trim();
      } else if (/تلفن:/i.test(aria)) {
        val = aria.split(/تلفن:/i)[1].trim();
      } else {
        val = aria || text;
      }

      if (invalidLabels.some((lbl) => val.toLowerCase().includes(lbl))) continue;
      if (isValidPhone(val)) return val.replace(/[^\d+()\s.-]/g, "").trim();
    }

    return "";
  }

  function isValidPhone(str) {
    return Boolean(normalizePhoneDigits(str));
  }

  /* ==========================================================================
     Atomic, Serialized Deduplication & Storage Writes
     ========================================================================== */

  function isSameLeadRecord(existing, candidate) {
    const existingPlaceKey = existing.placeKey || extractPlaceKey(existing.mapsUrl || "");
    const candidatePlaceKey = candidate.placeKey || extractPlaceKey(candidate.mapsUrl || "");

    // 1. Exact canonical place key match -> definitely the same place
    if (existingPlaceKey && candidatePlaceKey && existingPlaceKey === candidatePlaceKey) {
      return true;
    }

    // 2. If BOTH records have strong Google Maps Place IDs (fid/pid/cid) and they DIFFER,
    // Google Maps guarantees these are two distinct businesses/branches -> NEVER skip!
    if (
      isStrongPlaceKey(existingPlaceKey) &&
      isStrongPlaceKey(candidatePlaceKey) &&
      existingPlaceKey !== candidatePlaceKey
    ) {
      return false;
    }

    // 3. Fallback matching ONLY when strong Place IDs are unavailable on at least one record
    const existingCanonUrl = normalizeCanonicalMapsUrl(existing.mapsUrl || "");
    const candidateCanonUrl = normalizeCanonicalMapsUrl(candidate.mapsUrl || "");
    if (existingCanonUrl && candidateCanonUrl && existingCanonUrl === candidateCanonUrl) {
      return true;
    }

    const existingName = normalizeBusinessName(existing.name || "");
    const candidateName = normalizeBusinessName(candidate.name || "");
    if (existingName && candidateName && existingName === candidateName) {
      const existingAddr = normalizeBusinessName(existing.address || "");
      const candidateAddr = normalizeBusinessName(candidate.address || "");
      if (existingAddr && candidateAddr && existingAddr !== candidateAddr) {
        return false;
      }
      return true;
    }

    return false;
  }

  async function isLeadDuplicate(rawUrl, name = "", placeKey = "") {
    if (!rawUrl && !name && !placeKey) return false;
    const candidate = {
      mapsUrl: rawUrl || "",
      placeKey: placeKey || extractPlaceKey(rawUrl || ""),
      name: name || "",
      address: ""
    };

    const { leads = [] } = await chrome.storage.local.get("leads");
    return leads.some((existing) => isSameLeadRecord(existing, candidate));
  }

  function enqueueStorageWrite(task) {
    const next = storageWriteQueue.then(task, task);
    storageWriteQueue = next.catch(() => {});
    return next;
  }

  function updateDiscoveredCount(discoveredCount) {
    return enqueueStorageWrite(async () => {
      const { stats = { totalFound: 0, totalProcessed: 0 } } =
        await chrome.storage.local.get("stats");
      if (discoveredCount > (stats.totalFound || 0)) {
        await chrome.storage.local.set({
          stats: { ...stats, totalFound: discoveredCount }
        });
      }
    });
  }

  function saveLead(lead, discoveredCount = 0) {
    return enqueueStorageWrite(async () => {
      const { leads = [], stats = { totalFound: 0, totalProcessed: 0 } } =
        await chrome.storage.local.get(["leads", "stats"]);

      if (leads.some((existing) => isSameLeadRecord(existing, lead))) {
        return { saved: false, duplicate: true };
      }

      leads.push(lead);
      const nextStats = {
        totalFound: Math.max(stats.totalFound || 0, discoveredCount, leads.length),
        totalProcessed: leads.length
      };

      await chrome.storage.local.set({ leads, stats: nextStats });
      return { saved: true, duplicate: false };
    });
  }
})();