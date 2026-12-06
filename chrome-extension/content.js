/**
 * Google Maps Lead Extractor - Robust In-Tab Content Script
 * Cross-platform (macOS + Windows) hardened with canonical Place ID deduplication,
 * stale-panel guards, occlusion-aware scrolling, clean 4-stage clicking,
 * defer-and-retry recovery, and narrow-viewport Back-to-Results recovery.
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
   * - URLs with encoded %3A or literal % characters in Persian/non-ASCII names
   * all resolve reliably to the same strong place key.
   */
  function extractPlaceKey(rawUrl) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    const trimmed = rawUrl.trim();
    const decoded = safeDecode(trimmed);
    const sources = decoded === trimmed ? [trimmed] : [decoded, trimmed];

    for (const src of sources) {
      const hexFeatureMatch = src.match(/!1s(0x[0-9a-f]+(?::|%3a)0x[0-9a-f]+)/i);
      if (hexFeatureMatch) {
        return `fid:${hexFeatureMatch[1].replace(/%3a/i, ":").toLowerCase()}`;
      }

      const chijMatch = src.match(/!(?:1|19)s(ChIJ[A-Za-z0-9_-]+)/);
      if (chijMatch) {
        return `pid:${chijMatch[1]}`;
      }

      const ftidMatch = src.match(/[?&]ftid=(0x[0-9a-f]+(?::|%3a)0x[0-9a-f]+)/i);
      if (ftidMatch) {
        return `fid:${ftidMatch[1].replace(/%3a/i, ":").toLowerCase()}`;
      }

      const cidMatch = src.match(/[?&]cid=(\d+)/i);
      if (cidMatch) {
        return `cid:${cidMatch[1]}`;
      }
    }

    const coordMatch =
      decoded.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
      decoded.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    const canonicalUrl = normalizeCanonicalMapsUrl(trimmed);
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
    const feeds = Array.from(document.querySelectorAll('div[role="feed"]'));
    if (feeds.length > 0) {
      // Prefer the search results feed (has aria-label or contains place card links)
      const preferred = feeds.find((f) => {
        const label = (f.getAttribute("aria-label") || "").toLowerCase();
        return (
          label.includes("results") ||
          label.includes("نتایج") ||
          Boolean(f.querySelector("a.hfpxzc, div.Nv2PK"))
        );
      });
      return preferred || feeds[0];
    }

    return (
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

  function getScrollableFeedContainer(feed) {
    if (!feed) return null;
    if (isScrollableElement(feed)) return feed;

    let cur = feed.parentElement;
    for (let i = 0; i < 4 && cur; i++) {
      if (isScrollableElement(cur)) return cur;
      cur = cur.parentElement;
    }

    const inner = feed.querySelector("div.m6QErb.DxyBCb, div.m6QErb");
    if (isScrollableElement(inner)) return inner;

    return feed;
  }

  function extractCardName(cardEl) {
    if (!cardEl) return "";
    const container = cardEl.closest("div.Nv2PK, div[role='article']") || cardEl.parentElement;
    if (container) {
      const nameNode = container.querySelector(
        ".qBF1Pd, .fontHeadlineSmall, span.OSrXXb, div.NrDZNb"
      );
      if (nameNode) {
        const txt = (nameNode.innerText || nameNode.textContent || "").trim();
        if (txt) return txt;
      }
    }

    const aria = (cardEl.getAttribute("aria-label") || "").trim();
    return aria.replace(/\s*[·•]\s*(Visited link|Sponsored|تبلیغ).*$/i, "").trim();
  }

  /**
   * Returns a normalized list of ALL business cards in the results feed,
   * including organic cards, Sponsored/Ad cards, and special/hotel cards
   * even when Google omits "/maps/place/" from the card anchor's href.
   */
  function getFeedCards(feed) {
    if (!feed) return [];

    const cards = [];
    const seenContainers = new Set();
    const seenKeys = new Set();

    const addCandidate = (clickable, container) => {
      if (!clickable) return;

      // Only treat `container` as per-card if it does not wrap multiple separate cards
      const validContainer =
        container && container.querySelectorAll("a.hfpxzc").length <= 1 ? container : null;

      if (validContainer && seenContainers.has(validContainer)) return;

      const rawHref = (clickable.getAttribute("href") || "").trim();
      const cardName = extractCardName(clickable);
      let key = "";

      if (rawHref && rawHref.includes("/maps/place/")) {
        key = extractPlaceKey(rawHref);
      } else if (rawHref) {
        const placeKey = extractPlaceKey(rawHref);
        key = isStrongPlaceKey(placeKey) ? placeKey : `ad:${normalizeBusinessName(cardName) || rawHref.slice(0, 120)}`;
      } else if (cardName) {
        key = `card:${normalizeBusinessName(cardName)}`;
      }

      if (!key) return;
      if (seenKeys.has(key)) return;

      if (validContainer) seenContainers.add(validContainer);
      seenKeys.add(key);

      cards.push({
        element: clickable,
        container: validContainer || clickable.closest("div.Nv2PK") || clickable.parentElement,
        href: rawHref ? rawHref.split("?")[0] : "",
        key,
        name: cardName
      });
    };

    // Pass 1: Standard card containers (catches ALL cards in exact visual top-to-bottom order)
    const cardContainers = Array.from(feed.querySelectorAll('div.Nv2PK, div[role="article"]'));
    for (const container of cardContainers) {
      const anchor =
        container.querySelector("a.hfpxzc") ||
        container.querySelector('a[href*="/maps/place/"]');
      if (anchor) {
        addCandidate(anchor, container);
      } else {
        // Fallback for rare cards without an <a> anchor (click title or container)
        const titleNode = container.querySelector(".qBF1Pd, .fontHeadlineSmall, div.NrDZNb");
        if (titleNode) {
          addCandidate(titleNode, container);
        }
      }
    }

    // Pass 2: Any stray place links in the feed outside div.Nv2PK (guards against Google class renames)
    const extraLinks = Array.from(feed.querySelectorAll('a.hfpxzc, a[href*="/maps/place/"]'));
    for (const link of extraLinks) {
      const container = link.closest('div.Nv2PK, div[role="article"]');
      addCandidate(link, container);
    }

    return cards;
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

  /**
   * Finds the currently visible business heading in the detail panel.
   * Prioritizes Google Maps' primary detail heading selectors before general fallbacks,
   * and NEVER falsely ignores detail panels that contain nested Directory/Reviews feeds.
   */
  function getActiveDetailHeadingElement() {
    const resultsFeed = getFeedElement();

    const pickFromSelector = (selector) => {
      const nodes = Array.from(document.querySelectorAll(selector));
      let hiddenFallback = null;

      for (let i = nodes.length - 1; i >= 0; i--) {
        const el = nodes[i];
        const text = (el.innerText || el.textContent || "").trim();
        if (!text || isSystemHeading(text)) continue;

        // Ignore headings that live inside the search results feed itself
        if (resultsFeed && resultsFeed.contains(el)) continue;

        const main = el.closest('div[role="main"]');
        if (main && resultsFeed && main.contains(resultsFeed)) {
          // This heading belongs to the search results sidebar (e.g. "Results"), not the detail panel
          continue;
        }

        if (isElementVisible(el)) {
          return el;
        }
        if (!hiddenFallback) hiddenFallback = el;
      }

      return hiddenFallback;
    };

    return (
      pickFromSelector("h1.DUwDvf, h1.lfPIob, div.TIHn2 h1, div.lMbq3e h1") ||
      pickFromSelector('div[role="main"] h1')
    );
  }

  function getDetailBusinessTitle() {
    const detailH1 = getActiveDetailHeadingElement();
    if (!detailH1) return "";
    return (detailH1.innerText || detailH1.textContent || "").trim();
  }

  function getDetailPanelRoot() {
    const resultsFeed = getFeedElement();
    const detailH1 = getActiveDetailHeadingElement();
    if (detailH1) {
      const main = detailH1.closest('div[role="main"]');
      if (main && (!resultsFeed || !main.contains(resultsFeed))) {
        return main;
      }
      const pane = detailH1.closest("div.bJzME, div.m6QErb");
      if (pane && (!resultsFeed || !pane.contains(resultsFeed))) {
        return pane;
      }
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
        if (feed && isElementVisible(feed) && getFeedCards(feed).length > 0) {
          return feed;
        }
      }
    }

    return getFeedElement();
  }

  /**
   * Safely closes ONLY the business detail panel (never the search box) when
   * Google Maps' SPA router stalls transitioning directly between two places.
   */
  async function closeActiveDetailPanelSafely() {
    const panelRoot = getDetailPanelRoot();
    if (!panelRoot || panelRoot === document) return false;
    if (panelRoot.querySelector("input#searchboxinput")) return false;

    const closeBtn = panelRoot.querySelector(
      [
        'button[aria-label="Close"]',
        'button[aria-label="بستن"]',
        'button[jsaction*="close"]'
      ].join(", ")
    );
    if (closeBtn && isElementVisible(closeBtn)) {
      closeBtn.click();
      await sleep(500);
      return true;
    }
    return false;
  }

  /* ==========================================================================
     Occlusion-Aware Scrolling & Clean 4-Strategy Clicking
     ========================================================================== */

  function isCardPointUncovered(clickable, container) {
    try {
      const rect = clickable.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const cx = Math.round(rect.left + Math.min(40, rect.width / 2));
      const cy = Math.round(rect.top + rect.height / 2);
      if (cx < 0 || cy < 0 || cx >= window.innerWidth || cy >= window.innerHeight) {
        return false;
      }
      const hit = document.elementFromPoint(cx, cy);
      if (!hit) return false;
      return (
        hit === clickable ||
        clickable.contains(hit) ||
        (container && container.contains(hit))
      );
    } catch {
      return true;
    }
  }

  function scrollCardIntoFeedView(feed, clickable, container, offsetNudge = 0) {
    const scrollEl = getScrollableFeedContainer(feed);
    try {
      if (scrollEl && scrollEl.contains(clickable)) {
        const containerRect = scrollEl.getBoundingClientRect();
        const cardRect = clickable.getBoundingClientRect();
        const idealOffset = Math.max(120, (containerRect.height - cardRect.height) / 2);
        const targetTop =
          scrollEl.scrollTop + (cardRect.top - containerRect.top) - idealOffset + offsetNudge;
        scrollEl.scrollTop = Math.max(0, targetTop);

        // If a sticky search/filter header still covers the card on compact Windows viewports, nudge it clear
        if (!isCardPointUncovered(clickable, container)) {
          scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop - 130);
        }
        if (!isCardPointUncovered(clickable, container)) {
          scrollEl.scrollTop = scrollEl.scrollTop + 220;
        }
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

  function dispatchSingleFullClick(target) {
    const rect = target.getBoundingClientRect();
    const clientX = Math.round(rect.left + Math.max(8, Math.min(40, rect.width / 2)));
    const clientY = Math.round(rect.top + Math.max(8, Math.min(rect.height / 2, rect.height - 8)));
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

  /**
   * Fires ONE clean click per attempt (never firing conflicting double clicks
   * in the same tick, which can cancel Google Maps' SPA router transitions).
   */
  function clickCardReliably(clickable, container, attempt) {
    const cardBox = container || clickable.closest("div.Nv2PK, div[role='article']") || clickable.parentElement;
    const titleNode = cardBox
      ? cardBox.querySelector(".qBF1Pd, .fontHeadlineSmall, div.NrDZNb")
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
      dispatchSingleFullClick(clickable);
      return;
    }

    if (attempt === 2) {
      const target = titleNode && isElementVisible(titleNode) ? titleNode : cardBox || clickable;
      dispatchSingleFullClick(target);
      return;
    }

    // Attempt 3 (after detail panel was cleanly closed): direct anchor click
    clickable.click();
  }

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
      return getFeedCards(liveFeed).some((c) => !processedKeys.has(c.key));
    };

    // Step 1: Advance incrementally (~75% of viewport) before jumping to the bottom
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

    while (attempts < 40) {
      if (await checkPausedOrStopped(runId, flowId)) return { mode: "STOPPED", feed: null };

      feed = getFeedElement();
      if (feed && getFeedCards(feed).length > 0) {
        break;
      }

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

    if (!feed || getFeedCards(feed).length === 0) {
      if (window.location.href.includes("/maps/place/") && getDetailBusinessTitle()) {
        return { mode: "SINGLE_PLACE", feed: null };
      }
      return { mode: "EMPTY", feed: null };
    }

    let prevCount = getFeedCards(feed).length;
    let stableTicks = 0;
    for (let i = 0; i < 8; i++) {
      if (await checkPausedOrStopped(runId, flowId)) return { mode: "STOPPED", feed: null };
      await sleep(450);
      feed = getFeedElement();
      if (!feed) return { mode: "EMPTY", feed: null };
      const currentCount = getFeedCards(feed).length;
      if (currentCount === prevCount && currentCount > 0) {
        stableTicks++;
        if (stableTicks >= 2) break;
      } else {
        prevCount = currentCount;
        stableTicks = 0;
      }
    }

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
     Main Scraping Loop (With Defer-and-Retry Pass so No Card Gets Skipped)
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
      const roundRetryCount = new Map();
      // Temporarily cooldown a stuck card for 1 step so the next card can reset Maps' SPA router,
      // then immediately retry the deferred card!
      const cooldownUntilStep = new Map();
      const discoveredKeys = new Set();
      let loopStep = 0;
      let lastReportedDiscovered = 0;
      let consecutiveFails = 0;

      while (consecutiveFails < 6) {
        if (await checkPausedOrStopped(runId, flowId)) return;
        loopStep++;

        feed = await recoverFeedIfHidden(runId, flowId);
        if (!feed) break;

        const feedCards = getFeedCards(feed);
        for (const card of feedCards) {
          discoveredKeys.add(card.key);
        }

        if (discoveredKeys.size > lastReportedDiscovered) {
          lastReportedDiscovered = discoveredKeys.size;
          await updateDiscoveredCount(discoveredKeys.size);
        }

        // Prefer the topmost unprocessed card whose cooldown has elapsed;
        // if ONLY cooled-down cards remain, pick the first one right away
        let targetCardObj = null;
        let cooledFallback = null;
        for (const card of feedCards) {
          if (processedKeys.has(card.key)) continue;
          const waitUntil = cooldownUntilStep.get(card.key) || 0;
          if (loopStep >= waitUntil) {
            targetCardObj = card;
            break;
          }
          if (!cooledFallback) cooledFallback = card;
        }
        if (!targetCardObj && cooledFallback) {
          targetCardObj = cooledFallback;
        }

        if (!targetCardObj) {
          const scrollResult = await scrollFeedForMore(feed, processedKeys, runId, flowId);
          if (scrollResult.stopped) return;
          if (scrollResult.loadedMore) {
            consecutiveFails = 0;
          } else if (scrollResult.endReached) {
            const checkFeed = getFeedElement();
            const remaining = getFeedCards(checkFeed).some((c) => !processedKeys.has(c.key));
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
        const { href: targetHref, key: targetKey, name: cardName } = targetCardObj;

        // Pre-click duplicate check using canonical Place Key (never skips distinct strong Place IDs!)
        const isDup = await isLeadDuplicate(targetHref, cardName, targetKey);
        if (isDup) {
          processedKeys.add(targetKey);
          console.log("[Extractor] رد کردن بیزینس تکراری (از قبل ذخیره شده):", cardName || targetKey);
          continue;
        }

        // Snapshot current detail panel BEFORE clicking so we never read stale data
        let prevH1Node = getActiveDetailHeadingElement();
        let prevTitle = getDetailBusinessTitle();
        let prevUrl = window.location.href;
        let prevPlaceKey = extractPlaceKey(prevUrl);
        let prevSig = prevTitle ? getDetailSignature() : { addr: "", phone: "", site: "" };
        let expectTitleChange =
          Boolean(prevTitle) &&
          (!cardName || normalizeBusinessName(prevTitle) !== normalizeBusinessName(cardName));

        let loaded = false;
        const MAX_CLICK_ATTEMPTS = 4;

        for (let clickAttempt = 0; clickAttempt < MAX_CLICK_ATTEMPTS && !loaded; clickAttempt++) {
          if (await checkPausedOrStopped(runId, flowId)) return;

          // Attempt 3: Close the stuck detail panel cleanly so Maps transitions from a fresh state
          if (clickAttempt === 3) {
            const closed = await closeActiveDetailPanelSafely();
            if (closed) {
              prevH1Node = null;
              prevTitle = "";
              prevUrl = window.location.href;
              prevPlaceKey = extractPlaceKey(prevUrl);
              prevSig = { addr: "", phone: "", site: "" };
              expectTitleChange = false;
            }
          }

          const freshFeed = await recoverFeedIfHidden(runId, flowId);
          let clickable = targetCardObj.element;
          let cardContainer = targetCardObj.container;

          if (clickAttempt > 0 || !document.contains(clickable)) {
            const freshMatch = getFeedCards(freshFeed).find((c) => c.key === targetKey);
            if (freshMatch) {
              clickable = freshMatch.element;
              cardContainer = freshMatch.container;
            }
          }

          if (!clickable || !document.contains(clickable)) break;

          const offsetNudge =
            clickAttempt === 0 ? 0 : clickAttempt === 1 ? -60 : clickAttempt === 2 ? 60 : 0;
          scrollCardIntoFeedView(freshFeed, clickable, cardContainer, offsetNudge);
          await sleep(clickAttempt === 0 ? 280 : 450);

          if (await checkPausedOrStopped(runId, flowId)) return;
          clickCardReliably(clickable, cardContainer, clickAttempt);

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

          const extractedStalePrevious =
            expectTitleChange &&
            leadData &&
            normalizeBusinessName(leadData.name) === normalizeBusinessName(prevTitle);

          if (extractedStalePrevious) {
            const round = (roundRetryCount.get(targetKey) || 0) + 1;
            roundRetryCount.set(targetKey, round);
            if (round >= 2) {
              processedKeys.add(targetKey);
              console.warn(
                "[Extractor] پنل پس از ۲ دور تلاش تغییر نکرد، رد شد:",
                cardName || targetKey
              );
            } else {
              // Defer for 2 loop steps so the next card resets Maps' panel, then retry this card!
              cooldownUntilStep.set(targetKey, loopStep + 2);
              console.warn("[Extractor] پنل قبلی ماندگار بود، موقتا به تعویق افتاد:", cardName || targetKey);
            }
          } else {
            processedKeys.add(targetKey);
            if (leadData?.placeKey) {
              processedKeys.add(leadData.placeKey);
            }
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
          const round = (roundRetryCount.get(targetKey) || 0) + 1;
          roundRetryCount.set(targetKey, round);
          if (round >= 2) {
            processedKeys.add(targetKey);
            console.warn(
              "[Extractor] پنل جزئیات پس از ۲ دور تلاش باز نشد، رد شد:",
              cardName || targetKey
            );
          } else {
            // Defer for 2 steps so the next card can clear any stuck SPA state, then come right back!
            cooldownUntilStep.set(targetKey, loopStep + 2);
            console.warn(
              "[Extractor] باز نشدن موقت، بعد از کارت بعدی دوباره تلاش می‌شود:",
              cardName || targetKey
            );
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
    // Generous ceiling for VPN / Windows latency; 5.25s dead-click threshold so slow
    // network responses aren't interrupted by premature re-clicking.
    const MAX_RETRIES = isFinalAttempt ? 42 : 30;
    const DEAD_CLICK_TICKS = 15; // ~5.25s with zero URL/title change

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
        isStrongPlaceKey(expectedPlaceKey) && currentPlaceKey === expectedPlaceKey;
      const urlSlugMatches = Boolean(expectedSlug) && currentUrl.includes(expectedSlug);
      const urlChanged =
        Boolean(prevUrl) && currentUrl !== prevUrl && currentUrl.includes("/place/");
      const titleChanged = Boolean(currentTitleNorm) && currentTitleNorm !== prevTitleNorm;
      const titleMatchesExpected =
        Boolean(expectedName) && titlesRoughlyMatch(currentTitle, expectedName);

      const anyNavigationSignal =
        urlChanged ||
        placeKeyMatchesExpected ||
        titleChanged ||
        (!prevTitleNorm && Boolean(currentTitleNorm));

      if (!isFinalAttempt && retries >= DEAD_CLICK_TICKS && !anyNavigationSignal) {
        return false;
      }

      const isStaleTitle = expectTitleChange && currentTitleNorm === prevTitleNorm;

      let switched = false;
      if (!prevTitleNorm) {
        switched =
          Boolean(currentTitleNorm) &&
          (titleMatchesExpected || placeKeyMatchesExpected || urlSlugMatches || retries >= 4);
      } else if (expectTitleChange) {
        switched =
          Boolean(currentTitleNorm) &&
          !isStaleTitle &&
          (titleMatchesExpected ||
            (titleChanged && (placeKeyMatchesExpected || urlChanged || retries >= 3)));
      } else {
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
        (!isStrongPlaceKey(expectedPlaceKey) ||
          extractPlaceKey(window.location.href) === expectedPlaceKey) &&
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

    // Prefer window.location.href when it is a /place/ URL matching expectedPlaceKey,
    // OR when the card only had a non-strong key (e.g. Sponsored ad link)
    const useCurrentUrl =
      currentUrl.includes("/place/") &&
      (!isStrongPlaceKey(expectedPlaceKey) ||
        !currentUrlKey ||
        currentUrlKey === expectedPlaceKey);

    const resolvedMapsUrl = useCurrentUrl ? currentUrl : url || currentUrl;
    const placeKey = isStrongPlaceKey(currentUrlKey) && useCurrentUrl
      ? currentUrlKey
      : isStrongPlaceKey(expectedPlaceKey)
        ? expectedPlaceKey
        : extractPlaceKey(resolvedMapsUrl) || expectedPlaceKey;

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