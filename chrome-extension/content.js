/**
 * Google Maps Lead Extractor - Robust In-Tab Content Script
 */

(function () {
  if (window.__GMAPS_LEAD_EXTRACTOR_LOADED) return;
  window.__GMAPS_LEAD_EXTRACTOR_LOADED = true;

  let state = "IDLE";
  let activeKeyword = "";
  let activeRunId = null;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "START_SCRAPING_KEYWORD") {
      chrome.storage.local.get(["scraperState", "extractionRunId"]).then((data) => {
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
        startScraperFlow(message.runId).catch((error) => {
          console.error("[Extractor] Scraper flow failed:", error);
        });
        sendResponse({ status: "STARTED" });
      }).catch((error) => {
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
      if (message.runId === activeRunId) state = "STOPPED";
      sendResponse({ status: "STOPPED" });
    }
    return true;
  });

  async function checkPausedOrStopped(runId) {
    while (true) {
      if (runId !== activeRunId || state === "STOPPED") return true;

      const data = await chrome.storage.local.get(["scraperState", "extractionRunId"]);
      if (data.extractionRunId !== runId) return true;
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

  function getFeedElement() {
    return (
      document.querySelector('div[role="feed"]') ||
      document.querySelector('div[aria-label^="Results for"]') ||
      document.querySelector('div[aria-label*="نتایج برای"]') ||
      document.querySelector('div.m6QErb[aria-label]')
    );
  }

  function getCardLinks(feed) {
    if (!feed) return [];
    return Array.from(
      feed.querySelectorAll('a.hfpxzc, div.Nv2PK a[href*="/maps/place/"]')
    );
  }

  function getDetailBusinessTitle() {
    const detailH1 = document.querySelector("h1.DUwDvf, div.TIHn2 h1, div.lMbq3e h1");
    if (!detailH1 || !detailH1.innerText) return "";
    const text = detailH1.innerText.trim();
    const isSystem =
      /^(results\b|نتایج\b)/i.test(text) ||
      text.toLowerCase().includes("results for") ||
      text.includes("نتایج برای");
    return isSystem ? "" : text;
  }

  async function waitForInitialFeedReady(runId) {
    let feed = null;
    let attempts = 0;

    // 1. Wait until the results feed mounts AND at least one place card exists
    while (attempts < 35) {
      if (await checkPausedOrStopped(runId)) return null;
      feed = getFeedElement();
      if (feed && getCardLinks(feed).length > 0) {
        break;
      }
      await sleep(700);
      attempts++;
    }

    if (!feed || getCardLinks(feed).length === 0) {
      return feed;
    }

    // 2. Wait for the initial batch of cards to settle & hydrate click handlers
    let prevCount = getCardLinks(feed).length;
    let stableTicks = 0;
    for (let i = 0; i < 8; i++) {
      if (await checkPausedOrStopped(runId)) return null;
      await sleep(500);
      feed = getFeedElement();
      if (!feed) return null;
      const currentCount = getCardLinks(feed).length;
      if (currentCount >= prevCount && currentCount === prevCount && currentCount > 0) {
        stableTicks++;
        if (stableTicks >= 2) break;
      } else {
        prevCount = currentCount;
        stableTicks = 0;
      }
    }

    // 3. Final hydration pause + ensure feed starts cleanly at the very top (card #1)
    if (await checkPausedOrStopped(runId)) return null;
    feed = getFeedElement();
    if (feed) {
      feed.scrollTop = 0;
    }
    await sleep(1800);
    return getFeedElement();
  }

  async function startScraperFlow(runId) {
    console.log("[Extractor] شروع پردازش برای:", activeKeyword);

    let feed = await waitForInitialFeedReady(runId);

    if (!feed) {
      console.warn("[Extractor] فید نتایج پیدا نشد.");
      if (await checkPausedOrStopped(runId)) return;
      chrome.runtime.sendMessage({ action: "KEYWORD_COMPLETED", runId })
        .catch((error) => console.error("[Extractor] Could not report keyword completion:", error));
      return;
    }

    const processedUrls = new Set();
    const clickRetryCount = new Map();
    const discoveredUrls = new Set();
    let consecutiveFails = 0;

    while (consecutiveFails < 6) {
      if (await checkPausedOrStopped(runId)) return;

      feed = getFeedElement();
      if (!feed) break;

      const cardLinks = getCardLinks(feed);
      for (const link of cardLinks) {
        const clean = (link.getAttribute("href") || "").split("?")[0];
        if (clean) discoveredUrls.add(clean);
      }

      if (discoveredUrls.size > 0) {
        chrome.storage.local.get("stats").then(({ stats = { totalFound: 0, totalProcessed: 0 } }) => {
          if (discoveredUrls.size > (stats.totalFound || 0)) {
            chrome.storage.local.set({
              stats: { ...stats, totalFound: discoveredUrls.size }
            }).catch(() => {});
          }
        }).catch(() => {});
      }

      let targetCard = null;
      let targetHref = "";

      for (const link of cardLinks) {
        const rawHref = link.getAttribute("href") || "";
        const cleanHref = rawHref.split("?")[0];
        if (cleanHref && !processedUrls.has(cleanHref)) {
          targetCard = link;
          targetHref = cleanHref;
          break;
        }
      }

      if (!targetCard) {
        const prevHeight = feed.scrollHeight;
        feed.scrollTop = feed.scrollHeight;
        await sleep(2000);

        const endIndicator = feed.querySelector("span.HlvSq, div.PbZDve");
        if ((endIndicator && endIndicator.offsetParent !== null) || feed.scrollHeight === prevHeight) {
          consecutiveFails++;
        } else {
          consecutiveFails = 0;
        }
        continue;
      }

      consecutiveFails = 0;

      // گرفتن مستقیم نام بیزینس از روی کارت
      let cardName = targetCard.getAttribute("aria-label") || "";
      if (!cardName) {
        const container = targetCard.closest("div.Nv2PK") || targetCard.parentElement;
        const nameNode = container ? container.querySelector(".qBF1Pd, .fontHeadlineSmall, span.OSrXXb") : null;
        if (nameNode) cardName = nameNode.innerText.trim();
      }

      // رد کردن موارد تکراری بر اساس URL یا نام
      const isDup = await isLeadDuplicate(targetHref, cardName);
      if (isDup) {
        processedUrls.add(targetHref);
        console.log("[Extractor] رد کردن بیزینس تکراری:", cardName || targetHref);
        continue;
      }

      const prevTitle = getDetailBusinessTitle();
      const prevUrl = window.location.href;

      let loaded = false;
      for (let clickAttempt = 0; clickAttempt < 2 && !loaded; clickAttempt++) {
        if (await checkPausedOrStopped(runId)) return;

        // Re-locate card on retry in case Maps re-rendered the feed DOM
        let clickable = targetCard;
        if (clickAttempt > 0 || !document.contains(clickable)) {
          const freshFeed = getFeedElement();
          const freshLinks = getCardLinks(freshFeed);
          const match = freshLinks.find(
            (l) => (l.getAttribute("href") || "").split("?")[0] === targetHref
          );
          if (match) clickable = match;
        }

        if (!clickable) break;

        clickable.scrollIntoView({ behavior: "smooth", block: "center" });
        await sleep(clickAttempt === 0 ? 600 : 900);

        if (await checkPausedOrStopped(runId)) return;
        clickable.click();

        loaded = await waitForDetailPanel(runId, cardName, targetHref, prevTitle, prevUrl);
      }

      if (loaded) {
        processedUrls.add(targetHref);
        await sleep(1100);
        if (await checkPausedOrStopped(runId)) return;
        const leadData = extractBusinessDetails(targetHref, cardName);
        if (leadData && leadData.name) {
          await saveLead(leadData);
          console.log("[Extractor] ذخیره شد:", leadData.name);
        }
      } else {
        const tries = (clickRetryCount.get(targetHref) || 0) + 1;
        clickRetryCount.set(targetHref, tries);
        if (tries >= 2) {
          processedUrls.add(targetHref);
          console.warn("[Extractor] پنل جزئیات باز نشد، رد شد:", cardName || targetHref);
        } else {
          // Give the page a moment before retrying this card
          await sleep(1500);
        }
      }

      await sleep(900 + Math.random() * 500);
    }

    if (await checkPausedOrStopped(runId)) return;
    console.log("[Extractor] کلمه کلیدی به پایان رسید:", activeKeyword);
    chrome.runtime.sendMessage({ action: "KEYWORD_COMPLETED", runId })
      .catch((error) => console.error("[Extractor] Could not report keyword completion:", error));
  }

  async function waitForDetailPanel(runId, expectedName = "", expectedHref = "", prevTitle = "", prevUrl = "") {
    const normalizedExpected = expectedName.trim().toLowerCase();
    const expectedSlug = expectedHref ? expectedHref.split("/maps/place/")[1]?.split("/")[0] || "" : "";
    let retries = 0;

    while (retries < 20) {
      if (await checkPausedOrStopped(runId)) return false;

      const currentTitle = getDetailBusinessTitle();
      const currentUrl = window.location.href;
      const actionBtn = document.querySelector(
        'button[data-value="Directions"], button[aria-label*="Directions"], button[aria-label*="مسیریابی"], button[data-item-id="address"], button[data-item-id^="phone:"]'
      );

      const urlChanged = prevUrl && currentUrl !== prevUrl && currentUrl.includes("/place/");
      const titleChanged = Boolean(currentTitle) && currentTitle !== prevTitle;
      const titleMatchesExpected =
        Boolean(normalizedExpected) &&
        Boolean(currentTitle) &&
        (currentTitle.toLowerCase().includes(normalizedExpected.slice(0, 12)) ||
          normalizedExpected.includes(currentTitle.toLowerCase().slice(0, 12)));
      const urlMatchesExpected =
        Boolean(expectedSlug) && currentUrl.includes(expectedSlug);

      const panelReady = Boolean(currentTitle) && Boolean(actionBtn);
      const transitioned =
        !prevTitle || urlChanged || titleChanged || titleMatchesExpected || urlMatchesExpected;

      if (panelReady && transitioned) {
        return true;
      }

      // If there's no action button yet after several checks, accept a clearly matched new H1
      if (retries >= 10 && currentTitle && (titleChanged || titleMatchesExpected || urlMatchesExpected)) {
        return true;
      }

      await sleep(350);
      retries++;
    }
    return false;
  }

  function extractBusinessDetails(url, cardNameFallback) {
    const data = {
      name: "",
      category: "",
      phone: "",
      website: "",
      address: "",
      city: "",
      country: "",
      mapsUrl: window.location.href.includes("/place/") ? window.location.href : url,
      rating: "",
      reviewsCount: "",
      openingHours: "",
      description: "",
      keyword: activeKeyword,
      scrapedAt: new Date().toISOString()
    };

    let businessName = "";
    const detailH1 = document.querySelector("h1.DUwDvf, div.TIHn2 h1, div.lMbq3e h1");
    if (detailH1 && detailH1.innerText) {
      const h1Text = detailH1.innerText.trim();
      const isSystem = /^(results\b|نتایج\b)/i.test(h1Text) ||
                       h1Text.toLowerCase().includes("results for") ||
                       h1Text.includes("نتایج برای");
      if (!isSystem) {
        businessName = h1Text;
      }
    }

    if (!businessName && cardNameFallback) {
      businessName = cardNameFallback.trim();
    }
    data.name = businessName;

    const catBtn = document.querySelector('button[jsaction*="pane.rating.category"], button.DkEaL');
    if (catBtn) data.category = catBtn.innerText.trim();

    const ratingEl = document.querySelector('div.F7nice span[aria-hidden="true"]');
    if (ratingEl) data.rating = ratingEl.innerText.trim();

    const reviewsEl = document.querySelector(
      'div.F7nice span[aria-label*="reviews"], div.F7nice span[aria-label*="review"], div.F7nice span[aria-label*="نظر"]'
    );
    if (reviewsEl) {
      const match = (reviewsEl.getAttribute("aria-label") || "").match(/([\d,.]+)/);
      data.reviewsCount = match ? match[1].replace(/,/g, "") : "";
    }

    data.phone = extractCleanPhoneNumber();

    const siteEl = document.querySelector(
      'a[data-item-id="authority"], a[aria-label*="Website:"], a[aria-label*="وب‌سایت:"]'
    );
    if (siteEl) data.website = siteEl.href || siteEl.innerText.trim();

    const addrEl = document.querySelector(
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

    const hoursEl = document.querySelector('div[aria-label*="hours"], div[aria-label*="ساعت"], div.t39EBf');
    if (hoursEl) data.openingHours = hoursEl.getAttribute("aria-label") || hoursEl.innerText.trim();

    const descEl = document.querySelector('div.PYvSYb, div[class*="editorialSummary"]');
    if (descEl) data.description = descEl.innerText.trim();

    return data;
  }

  function extractCleanPhoneNumber() {
    const invalidLabels = [
      "send to phone", "send to your phone", "call", "phone", "copy phone number",
      "ارسال به تلفن", "ارسال به گوشی", "تماس", "شماره تلفن", "کپی شماره"
    ];

    const telLink = document.querySelector('a[href^="tel:"]');
    if (telLink) {
      const num = telLink.getAttribute("href").replace(/^tel:/i, "").trim();
      if (isValidPhone(num)) return num;
    }

    const candidates = document.querySelectorAll(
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
    if (!str) return false;
    const digits = str.replace(/\D/g, "");
    return digits.length >= 7 && digits.length <= 16;
  }

  async function isLeadDuplicate(rawUrl, name = "") {
    if (!rawUrl && !name) return false;
    const cleanUrl = rawUrl ? rawUrl.split("?")[0] : "";
    const cleanName = (name || "").trim().toLowerCase();

    const { leads = [] } = await chrome.storage.local.get("leads");
    return leads.some((lead) => {
      const existingUrl = (lead.mapsUrl || "").split("?")[0];
      const urlMatch = cleanUrl && existingUrl && cleanUrl === existingUrl;
      const nameMatch = cleanName && lead.name && cleanName === lead.name.trim().toLowerCase();
      return urlMatch || nameMatch;
    });
  }

  async function saveLead(lead) {
    const { leads = [] } = await chrome.storage.local.get("leads");
    leads.push(lead);
    await chrome.storage.local.set({ leads });

    const { stats = { totalFound: 0, totalProcessed: 0 } } = await chrome.storage.local.get("stats");
    stats.totalProcessed = leads.length;
    await chrome.storage.local.set({ stats });
  }
})();