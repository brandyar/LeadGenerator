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

  async function startScraperFlow(runId) {
    console.log("[Extractor] شروع پردازش برای:", activeKeyword);

    let feed = null;
    let attempts = 0;
    while (!feed && attempts < 30) {
      if (await checkPausedOrStopped(runId)) return;
      feed = getFeedElement();
      if (!feed) {
        await sleep(1000);
        attempts++;
      }
    }

    if (!feed) {
      console.warn("[Extractor] فید نتایج پیدا نشد.");
      if (await checkPausedOrStopped(runId)) return;
      chrome.runtime.sendMessage({ action: "KEYWORD_COMPLETED", runId })
        .catch((error) => console.error("[Extractor] Could not report keyword completion:", error));
      return;
    }

    const processedUrls = new Set();
    let consecutiveFails = 0;

    while (consecutiveFails < 6) {
      if (await checkPausedOrStopped(runId)) return;

      feed = getFeedElement();
      if (!feed) break;

      const cardLinks = Array.from(
        feed.querySelectorAll('a.hfpxzc, div.Nv2PK a[href*="/maps/place/"]')
      );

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
      processedUrls.add(targetHref);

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
        console.log("[Extractor] رد کردن بیزینس تکراری:", cardName || targetHref);
        continue;
      }

      if (await checkPausedOrStopped(runId)) return;
      targetCard.scrollIntoView({ behavior: "smooth", block: "center" });
      await sleep(500);

      if (await checkPausedOrStopped(runId)) return;
      targetCard.click();

      const loaded = await waitForDetailPanel(runId);
      if (loaded) {
        await sleep(1200);
        if (await checkPausedOrStopped(runId)) return;
        const leadData = extractBusinessDetails(targetHref, cardName);
        if (leadData && leadData.name) {
          await saveLead(leadData);
          console.log("[Extractor] ذخیره شد:", leadData.name);
        }
      }

      await sleep(1000 + Math.random() * 600);
    }

    if (await checkPausedOrStopped(runId)) return;
    console.log("[Extractor] کلمه کلیدی به پایان رسید:", activeKeyword);
    chrome.runtime.sendMessage({ action: "KEYWORD_COMPLETED", runId })
      .catch((error) => console.error("[Extractor] Could not report keyword completion:", error));
  }

  async function waitForDetailPanel(runId) {
    let retries = 0;
    while (retries < 15) {
      if (await checkPausedOrStopped(runId)) return false;
      const h1 = document.querySelector("h1.DUwDvf, div.TIHn2 h1, div.lMbq3e h1");
      const actionBtn = document.querySelector(
        'button[data-value="Directions"], button[aria-label*="Directions"], button[data-item-id="address"]'
      );
      if ((h1 && h1.innerText.trim()) || actionBtn) {
        return true;
      }
      await sleep(400);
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