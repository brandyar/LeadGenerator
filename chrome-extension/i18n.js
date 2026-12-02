/**
 * MapLead Side-Panel Internationalization (EN / FA)
 * Standard bilingual dictionary and RTL/LTR document synchronization.
 */
(function () {
  const MESSAGES = {
    en: {
      docTitle: "MegaLead — Local Business Organizer",
      langToggleTitle: "Switch language (EN / فارسی)",
      themeToLight: "Switch to light mode",
      themeToDark: "Switch to dark mode",
      cloudSettingsTitle: "Configure MegaLead Cloud connection",
      cloudShort: "Cloud",
      cloudOn: "Cloud On",

      "state.IDLE": "IDLE",
      "state.RUNNING": "RUNNING",
      "state.PAUSED": "PAUSED",
      "state.STOPPED": "STOPPED",

      "plan.free": "Free",
      "plan.pro": "Pro",
      "plan.agency": "Agency",

      quotaFreeMode: "Free Mode",
      quotaFreeModeHint: "{remaining} / {limit} free CSV left",
      quotaFreeModeExhausted: "0 / {limit} free CSV left",
      quotaSignIn: "Sign In",
      quotaVerificationNeeded: "Verification Needed",
      quotaReconnect: "Reconnect",
      quotaCheckingPlan: "Checking plan…",
      quotaConnected: "Connected",
      quotaOpen: "Open",
      quotaPlanLabel: "{plan} Plan",
      quotaUsage: "{used} / {limit} mo",
      quotaUpgrade: "Upgrade",
      quotaWorkspace: "Workspace",

      errNotConnected: "Not connected to MegaLead Cloud.",
      errPermRequiredShort: "Permission required",
      errPermRequiredCloud: "Permission required to reach MegaLead Cloud.",
      errTokenExpired: "Token expired — reconnect",
      errAccessDenied: "Access denied",
      errCloudUnreachable: "Cloud unreachable",
      errCouldNotReachCloud: "Could not reach MegaLead Cloud server.",

      cloudAccountHeading: "Cloud Account",
      cloudConnectedFallback: "Connected to Cloud",
      cloudCampaignLabel: "Campaign name (optional)",
      cloudCampaignPlaceholder: "Defaults to first search query",
      cloudSwitchAccount: "Switch Account",
      cloudDone: "Done",
      cloudSignInHint:
        "Sign in on the MegaLead Cloud website to automatically connect this browser extension to your workspace.",
      cloudSignInWebsite: "Sign In on Website",
      cloudOpeningWebsite: "Opening website…",
      cloudClose: "Close",
      cloudAdvancedSummary: "Server URL & Manual Token",
      cloudWebsiteUrlLabel: "Cloud website URL",
      cloudManualTokenLabel: "Manual sync token (optional)",
      cloudConnectWithToken: "Connect with Token",
      cloudConnectedAs: "Connected as {email}.",
      cloudYourAccount: "your account",
      cloudEnterUrlFirst: "Enter your MegaLead Cloud URL first.",
      cloudEnterUrlBelow:
        "Enter your Cloud Website URL below, then click Sign In on Website.",
      cloudDomainPermDenied:
        "Permission was not granted for your Cloud Website domain.",
      cloudFinishSignIn:
        "Finish signing in on the website tab to connect automatically.",
      cloudBgUnreachable: "Could not reach extension background.",
      cloudOpenFailed: "Could not open website for sign-in.",
      cloudSwitchedTab:
        "Switched to your MegaLead Cloud tab — connecting automatically…",
      cloudWebsiteOpened:
        "Website opened. Sign in there to connect automatically.",
      cloudDisconnected:
        "Disconnected. Click Sign In on Website to connect another account.",
      cloudInvalidUrl:
        "Enter a valid HTTPS Cloud Website URL (or http://localhost for local dev).",
      cloudInvalidToken: "Sync Token must start with mlk_.",
      cloudHostPermDenied:
        "Host permission was not granted for your Cloud Website URL.",
      cloudConnectedReady:
        "Connected! You can now sync saved listings to your cloud workspace.",

      searchQueriesLabel: "Search queries",
      onePerLine: "One per line",
      keywordPlaceholder:
        "Dentists in Milan\nHair salons in Rome\nRestaurants in Bologna",
      startCollection: "Start Collection",
      pause: "Pause",
      resume: "Resume",
      stop: "Stop",
      errEnterQuery: "Enter at least one search query above first.",
      errSignInToStart:
        "Sign in to MegaLead Cloud to start collecting business listings.",
      errVerifyAccount:
        "Could not verify your MegaLead Cloud account. Please reconnect.",
      errMonthlyLimit:
        "Monthly lead limit reached. Open MegaLead Cloud to upgrade your plan.",

      activeQuery: "Active query",
      discovered: "Discovered",
      processed: "Processed",
      saved: "Saved",

      savedListings: "Saved listings",
      leadCountSingle: "1 lead",
      leadCountPlural: "{count} leads",
      enrichSites: "Enrich Sites",
      enrichSitesTitle:
        "Check the official websites of listed businesses (homepage + Contact/About pages) for public emails and social profiles. Permission is requested only for listed domains.",
      enriched: "Enriched",
      enrichAllDone: "All enriched",
      enrichWorking: "Working…",
      enrichConnectRequired:
        "Connect MegaLead Cloud to enrich official business websites.",
      enrichPreparing: "Preparing websites",
      enrichWaitingStart: "Waiting to start",
      enrichNoSitesYet: "No sites checked yet",
      enrichWaitingPerm: "Waiting for permission",
      enrichDomainCountSingle: "1 business domain",
      enrichDomainCountPlural: "{count} business domains",
      enrichPermNote:
        "Chrome will request access to these listed domains only.",
      enrichNotGrantedShort: "Not granted",
      enrichPermNotGranted: "Permission not granted",
      enrichNoSitesChecked: "No websites were checked",
      enrichPermAllowHint:
        "Allow access to the listed business domains to enrich.",
      enrichCheckingSite: "Checking business website",
      enrichScanningPages: "Scanning homepage & Contact/About pages…",
      enrichSiteDone: "Website enriched",
      enrichSiteUnavailable: "Website unavailable",
      enrichFoundSummary: "{emails} email(s) · {socials} social(s)",
      enrichContactFormFound: "Contact form page detected",
      enrichContactPageFound: "Contact page detected",
      enrichNoPublicContacts: "No public contact details found",
      enrichCouldNotRead: "Could not read this website. Try again later.",
      enrichLoadFailed: "Load failed",
      enrichSummaryMixed: "{ok} done · {failed} failed",
      enrichSummaryDone: "{count} enriched",
      enrichFinishedErrors: "Enrichment finished with errors",
      enrichComplete: "Enrichment complete",
      enrichAllChecked: "All listed business websites checked",
      enrichResultTotals: "{ok} succeeded · {failed} failed",

      colBusiness: "Business",
      colPhone: "Phone",
      colWebsite: "Website",
      colCategory: "Category",
      emptyTitle: "No business listings yet",
      emptyDesc:
        "Enter one or more search queries above and click Start Collection.",
      socialCountSingle: "1 social",
      socialCountPlural: "{count} socials",
      contactFormTag: "Contact form",
      contactPageTag: "Contact page",

      syncToCloud: "Sync to Cloud",
      syncToCloudTitle:
        "Sync saved listings and website contact details to your MegaLead Cloud workspace",
      syncCountToCloud: "Sync {count} to Cloud",
      connectAndSync: "Connect & Sync to Cloud",
      syncing: "Syncing…",
      syncingBatch: "Syncing {batch}/{total}…",
      syncNoListings: "No saved listings yet to sync.",
      syncPermRequired:
        "Permission required to send listings to your Cloud workspace.",
      syncUploadingSingle: "Uploading 1 listing to MegaLead Cloud…",
      syncUploadingPlural: "Uploading {count} listings to MegaLead Cloud…",
      syncFailedHttp: "Cloud sync failed (HTTP {status})",
      syncResultQuota:
        "Synced {inserted} new · {updated} updated · {skipped} skipped (monthly plan limit reached).",
      syncResultSuccess:
        "Synced {received} listings · {inserted} new · {updated} updated. Open Cloud to score & export.",
      syncCouldNotReach: "Could not reach MegaLead Cloud.",

      exportCsvFree: "Export CSV",
      exportCsvTitle:
        "Download collected listings as a free CSV file (up to 300 free rows total)",
      exportNoListings: "No saved listings yet to export.",
      exportDoneSingle: "Exported 1 listing to CSV · {remaining} free left.",
      exportDonePlural: "Exported {count} listings to CSV · {remaining} free left.",
      exportDoneUnlimitedSingle: "Exported 1 listing to CSV.",
      exportDoneUnlimitedPlural: "Exported {count} listings to CSV.",
      exportTruncatedFree:
        "Exported {exported} of {total} listings (300 free CSV limit reached). Upgrade in MegaLead Cloud for unlimited exports.",
      exportFreeLimitReached:
        "Free CSV export limit reached (300/300). Sign in & upgrade in MegaLead Cloud to export more.",

      openCloud: "Open Cloud",
      openCloudTitle:
        "Open MegaLead Cloud workspace to filter, score, and export leads",
      dedupe: "Dedupe",
      dedupeTitle: "Remove duplicate listings based on Phone, URL, or Name",
      dedupeEmpty: "No listings available to deduplicate.",
      dedupeRemovedSingle: "Removed 1 duplicate · {kept} unique listings kept.",
      dedupeRemovedPlural:
        "Removed {removed} duplicates · {kept} unique listings kept.",
      dedupeAlreadyUnique: "All {count} listings are already unique.",
      clear: "Clear",
      clearTitle: "Clear all saved listings",
      clearConfirm: "Confirm?",
      clearConfirmHint:
        "Click Confirm? again within 4 seconds to clear all saved listings.",
      clearDone: "All saved listings cleared."
    },
    fa: {
      docTitle: "MegaLead — دستیار جمع‌آوری کسب‌وکارهای محلی",
      langToggleTitle: "تغییر زبان (فارسی / EN)",
      themeToLight: "تغییر به حالت روشن",
      themeToDark: "تغییر به حالت تاریک",
      cloudSettingsTitle: "تنظیمات اتصال به فضای ابری MegaLead",
      cloudShort: "ابر",
      cloudOn: "متصل",

      "state.IDLE": "آماده",
      "state.RUNNING": "در حال اجرا",
      "state.PAUSED": "متوقف موقت",
      "state.STOPPED": "متوقف",

      "plan.free": "رایگان",
      "plan.pro": "حرفه‌ای",
      "plan.agency": "آژانس",

      quotaFreeMode: "حالت رایگان",
      quotaFreeModeHint: "{remaining} از {limit} خروجی CSV رایگان",
      quotaFreeModeExhausted: "0 از {limit} خروجی CSV رایگان",
      quotaSignIn: "ورود",
      quotaVerificationNeeded: "نیاز به احراز هویت",
      quotaReconnect: "اتصال مجدد",
      quotaCheckingPlan: "بررسی پلن…",
      quotaConnected: "متصل",
      quotaOpen: "باز کردن",
      quotaPlanLabel: "پلن {plan}",
      quotaUsage: "{used} / {limit} ماهانه",
      quotaUpgrade: "ارتقا",
      quotaWorkspace: "پنل",

      errNotConnected: "به حساب ابری MegaLead متصل نیستید.",
      errPermRequiredShort: "نیاز به دسترسی",
      errPermRequiredCloud: "برای ارتباط با سرور MegaLead Cloud مجوز لازم است.",
      errTokenExpired: "توکن منقضی شده — دوباره وصل شوید",
      errAccessDenied: "دسترسی مجاز نیست",
      errCloudUnreachable: "سرور در دسترس نیست",
      errCouldNotReachCloud: "امکان ارتباط با سرور MegaLead Cloud وجود نداشت.",

      cloudAccountHeading: "حساب ابری",
      cloudConnectedFallback: "متصل به فضای ابری",
      cloudCampaignLabel: "نام کمپین (اختیاری)",
      cloudCampaignPlaceholder: "پیش‌فرض: اولین عبارت جستجو",
      cloudSwitchAccount: "تغییر حساب",
      cloudDone: "بستن",
      cloudSignInHint:
        "در وب‌سایت MegaLead Cloud وارد شوید تا این افزونه به‌صورت خودکار به پنل شما متصل شود.",
      cloudSignInWebsite: "ورود در وب‌سایت",
      cloudOpeningWebsite: "در حال باز کردن وب‌سایت…",
      cloudClose: "بستن",
      cloudAdvancedSummary: "نشانی سرور و توکن دستی",
      cloudWebsiteUrlLabel: "نشانی وب‌سایت پنل",
      cloudManualTokenLabel: "توکن همگام‌سازی دستی (اختیاری)",
      cloudConnectWithToken: "اتصال با توکن",
      cloudConnectedAs: "با حساب {email} متصل شدید.",
      cloudYourAccount: "حساب شما",
      cloudEnterUrlFirst: "ابتدا نشانی وب‌سایت MegaLead Cloud را وارد کنید.",
      cloudEnterUrlBelow:
        "ابتدا نشانی وب‌سایت پنل را پایین وارد کرده و سپس روی «ورود در وب‌سایت» کلیک کنید.",
      cloudDomainPermDenied: "مجوز دسترسی به دامنه وب‌سایت پنل تایید نشد.",
      cloudFinishSignIn:
        "ورود را در تب وب‌سایت کامل کنید تا اتصال به‌صورت خودکار انجام شود.",
      cloudBgUnreachable: "ارتباط با سرویس پس‌زمینه افزونه برقرار نشد.",
      cloudOpenFailed: "امکان باز کردن وب‌سایت برای ورود وجود نداشت.",
      cloudSwitchedTab:
        "به تب MegaLead Cloud منتقل شدید — در حال اتصال خودکار…",
      cloudWebsiteOpened: "وب‌سایت باز شد. برای اتصال خودکار در آنجا وارد شوید.",
      cloudDisconnected:
        "اتصال قطع شد. برای اتصال حساب دیگر روی «ورود در وب‌سایت» کلیک کنید.",
      cloudInvalidUrl:
        "یک نشانی HTTPS معتبر برای پنل وارد کنید (یا http://localhost در محیط لوکال).",
      cloudInvalidToken: "توکن همگام‌سازی باید با mlk_ شروع شود.",
      cloudHostPermDenied: "مجوز دسترسی به نشانی پنل تایید نشد.",
      cloudConnectedReady:
        "متصل شد! اکنون می‌توانید کسب‌وکارهای ذخیره‌شده را به پنل ابری همگام‌سازی کنید.",

      searchQueriesLabel: "عبارات جستجو",
      onePerLine: "هر خط یک عبارت",
      keywordPlaceholder:
        "دندانپزشکی در تهران\nکافه در شیراز\nرستوران در اصفهان",
      startCollection: "شروع جمع‌آوری",
      pause: "توقف موقت",
      resume: "ادامه",
      stop: "توقف",
      errEnterQuery: "ابتدا حداقل یک عبارت جستجو در کادر بالا وارد کنید.",
      errSignInToStart:
        "برای شروع جمع‌آوری کسب‌وکارها وارد حساب MegaLead Cloud شوید.",
      errVerifyAccount:
        "احراز هویت حساب MegaLead Cloud انجام نشد. لطفاً دوباره متصل شوید.",
      errMonthlyLimit:
        "سقف ماهانه لیدهای پلن شما پر شده است. برای ارتقا وارد پنل MegaLead Cloud شوید.",

      activeQuery: "جستجوی فعال",
      discovered: "یافت‌شده",
      processed: "بررسی‌شده",
      saved: "ذخیره‌شده",

      savedListings: "کسب‌وکارهای ذخیره‌شده",
      leadCountSingle: "1 لید",
      leadCountPlural: "{count} لید",
      enrichSites: "تکمیل از سایت",
      enrichSitesTitle:
        "بررسی وب‌سایت رسمی کسب‌وکارهای لیست (صفحه اصلی و صفحات تماس/درباره ما) برای یافتن ایمیل و شبکه‌های اجتماعی عمومی. مجوز فقط برای دامنه‌های همین لیست درخواست می‌شود.",
      enriched: "تکمیل‌شده",
      enrichAllDone: "همه تکمیل شدند",
      enrichWorking: "در حال بررسی…",
      enrichConnectRequired:
        "برای تکمیل اطلاعات از وب‌سایت رسمی کسب‌وکارها ابتدا به MegaLead Cloud متصل شوید.",
      enrichPreparing: "آماده‌سازی وب‌سایت‌ها",
      enrichWaitingStart: "در انتظار شروع",
      enrichNoSitesYet: "هنوز سایتی بررسی نشده است",
      enrichWaitingPerm: "در انتظار تایید مجوز",
      enrichDomainCountSingle: "1 دامنه کسب‌وکار",
      enrichDomainCountPlural: "{count} دامنه کسب‌وکار",
      enrichPermNote:
        "مرورگر کروم فقط برای دامنه‌های همین لیست درخواست مجوز می‌دهد.",
      enrichNotGrantedShort: "تایید نشد",
      enrichPermNotGranted: "مجوز دسترسی تایید نشد",
      enrichNoSitesChecked: "هیچ وب‌سایتی بررسی نشد",
      enrichPermAllowHint:
        "برای تکمیل اطلاعات، دسترسی به دامنه‌های لیست را تایید کنید.",
      enrichCheckingSite: "بررسی وب‌سایت کسب‌وکار",
      enrichScanningPages: "اسکن صفحه اصلی و صفحات تماس/درباره ما…",
      enrichSiteDone: "اطلاعات سایت تکمیل شد",
      enrichSiteUnavailable: "وب‌سایت در دسترس نیست",
      enrichFoundSummary: "{emails} ایمیل · {socials} شبکه اجتماعی",
      enrichContactFormFound: "صفحه فرم تماس شناسایی شد",
      enrichContactPageFound: "صفحه تماس شناسایی شد",
      enrichNoPublicContacts: "اطلاعات تماس عمومی یافت نشد",
      enrichCouldNotRead:
        "امکان خواندن این وب‌سایت نبود. بعداً دوباره تلاش کنید.",
      enrichLoadFailed: "خطا در بارگذاری",
      enrichSummaryMixed: "{ok} موفق · {failed} ناموفق",
      enrichSummaryDone: "{count} سایت تکمیل شد",
      enrichFinishedErrors: "تکمیل اطلاعات با چند خطا پایان یافت",
      enrichComplete: "تکمیل اطلاعات با موفقیت انجام شد",
      enrichAllChecked: "تمامی وب‌سایت‌های لیست بررسی شدند",
      enrichResultTotals: "{ok} موفق · {failed} ناموفق",

      colBusiness: "کسب‌وکار",
      colPhone: "تلفن",
      colWebsite: "وب‌سایت",
      colCategory: "دسته‌بندی",
      emptyTitle: "هنوز کسب‌وکاری ذخیره نشده است",
      emptyDesc:
        "یک یا چند عبارت جستجو در کادر بالا وارد کنید و روی «شروع جمع‌آوری» کلیک کنید.",
      socialCountSingle: "1 شبکه",
      socialCountPlural: "{count} شبکه",
      contactFormTag: "فرم تماس",
      contactPageTag: "صفحه تماس",

      syncToCloud: "همگام‌سازی با ابر",
      syncToCloudTitle:
        "همگام‌سازی کسب‌وکارهای ذخیره‌شده و اطلاعات وب‌سایت‌ها با پنل MegaLead Cloud",
      syncCountToCloud: "ارسال {count} مورد به پنل",
      connectAndSync: "اتصال و همگام‌سازی با ابر",
      syncing: "در حال همگام‌سازی…",
      syncingBatch: "ارسال دسته {batch} از {total}…",
      syncNoListings: "هنوز کسب‌وکاری برای همگام‌سازی وجود ندارد.",
      syncPermRequired:
        "برای ارسال اطلاعات به پنل ابری مجوز دسترسی لازم است.",
      syncUploadingSingle: "در حال ارسال 1 کسب‌وکار به MegaLead Cloud…",
      syncUploadingPlural: "در حال ارسال {count} کسب‌وکار به MegaLead Cloud…",
      syncFailedHttp: "همگام‌سازی با خطا مواجه شد (کد {status})",
      syncResultQuota:
        "{inserted} مورد جدید · {updated} به‌روزرسانی · {skipped} مورد به‌دلیل سقف ماهانه پلن رد شد.",
      syncResultSuccess:
        "{received} کسب‌وکار همگام‌سازی شد ({inserted} جدید، {updated} به‌روزرسانی). برای امتیازدهی و خروجی، پنل ابری را باز کنید.",
      syncCouldNotReach: "امکان ارتباط با MegaLead Cloud وجود نداشت.",

      exportCsvFree: "خروجی CSV رایگان",
      exportCsvTitle:
        "دانلود رایگان کسب‌وکارها با فرمت CSV (در مجموع تا 300 ردیف رایگان)",
      exportNoListings: "هنوز کسب‌وکاری برای خروجی گرفتن وجود ندارد.",
      exportDoneSingle: "1 کسب‌وکار خروجی CSV گرفته شد · {remaining} خروجی رایگان باقی ماند.",
      exportDonePlural: "{count} کسب‌وکار خروجی CSV گرفته شد · {remaining} خروجی رایگان باقی ماند.",
      exportDoneUnlimitedSingle: "1 کسب‌وکار با فرمت CSV خروجی گرفته شد.",
      exportDoneUnlimitedPlural: "{count} کسب‌وکار با فرمت CSV خروجی گرفته شد.",
      exportTruncatedFree:
        "{exported} از {total} کسب‌وکار خروجی گرفته شد (سقف 300 خروجی رایگان CSV پر شد). برای خروجی بیشتر پلن خود را در پنل ابری ارتقا دهید.",
      exportFreeLimitReached:
        "سقف کل خروجی رایگان CSV پر شده است (300 از 300). برای خروجی بیشتر وارد پنل MegaLead Cloud شوید و اشتراک تهیه کنید.",

      openCloud: "باز کردن پنل",
      openCloudTitle:
        "باز کردن پنل MegaLead Cloud برای فیلتر، امتیازدهی و خروجی گرفتن از لیدها",
      dedupe: "حذف تکراری",
      dedupeTitle: "حذف کسب‌وکارهای تکراری بر اساس تلفن، لینک یا نام",
      dedupeEmpty: "موردی برای حذف تکراری وجود ندارد.",
      dedupeRemovedSingle:
        "1 مورد تکراری حذف شد · {kept} کسب‌وکار یکتا باقی ماند.",
      dedupeRemovedPlural:
        "{removed} مورد تکراری حذف شد · {kept} کسب‌وکار یکتا باقی ماند.",
      dedupeAlreadyUnique: "هر {count} کسب‌وکار از قبل یکتا هستند.",
      clear: "پاک کردن",
      clearTitle: "پاک کردن همه کسب‌وکارهای ذخیره‌شده",
      clearConfirm: "تایید حذف؟",
      clearConfirmHint:
        "برای پاک کردن همه کسب‌وکارهای ذخیره‌شده، ظرف ۴ ثانیه دوباره روی «تایید حذف؟» کلیک کنید.",
      clearDone: "همه کسب‌وکارهای ذخیره‌شده پاک شدند."
    }
  };

  function resolveLang(lang) {
    return lang === "fa" ? "fa" : "en";
  }

  function t(lang, key, vars) {
    const safeLang = resolveLang(lang);
    const dict = MESSAGES[safeLang] || MESSAGES.en;
    let template = dict[key] !== undefined ? dict[key] : MESSAGES.en[key] ?? key;
    if (vars && typeof vars === "object") {
      Object.keys(vars).forEach((name) => {
        template = template.replaceAll(`{${name}}`, String(vars[name]));
      });
    }
    return template;
  }

  function getStateLabel(lang, state) {
    const normalized = String(state || "IDLE").toUpperCase();
    return t(lang, `state.${normalized}`);
  }

  function getPlanLabel(lang, planRaw) {
    const key = String(planRaw || "free").trim().toLowerCase();
    const mappedKey = `plan.${key}`;
    const safeLang = resolveLang(lang);
    if (MESSAGES[safeLang]?.[mappedKey]) {
      return MESSAGES[safeLang][mappedKey];
    }
    return planRaw || t(safeLang, "plan.free");
  }

  function applyStaticTranslations(lang) {
    const safeLang = resolveLang(lang);
    const isRtl = safeLang === "fa";

    document.documentElement.lang = safeLang;
    document.documentElement.dir = isRtl ? "rtl" : "ltr";
    document.title = t(safeLang, "docTitle");

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = t(safeLang, key);
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.setAttribute("placeholder", t(safeLang, key));
    });

    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = el.getAttribute("data-i18n-title");
      if (key) el.setAttribute("title", t(safeLang, key));
    });
  }

  window.MapLeadI18n = {
    t,
    getStateLabel,
    getPlanLabel,
    applyStaticTranslations
  };
})();
