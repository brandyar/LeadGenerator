import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { LeadStatus, OpportunitySignalId, ScrapeCampaign } from '../types';
import { OPPORTUNITY_SIGNALS, type OpportunitySignalMeta } from './leadIntelligence';

export type Language = 'en' | 'fa';
export type Direction = 'ltr' | 'rtl';

const STORAGE_KEY = 'maplead_lang';

const MESSAGES = {
  en: {
    // App & Navigation
    'app.brand': 'MegaLead Cloud',
    'app.workspace': 'Workspace',
    'app.refresh': 'Refresh',
    'app.restoring': 'Restoring workspace...',
    'app.openNav': 'Open navigation',
    'app.closeNav': 'Close navigation',
    'nav.leads': 'Leads',
    'nav.campaigns': 'Campaigns',
    'nav.extension': 'Extension Sync',
    'section.leads': 'Extracted Leads',
    'section.campaigns': 'Scrape Campaigns',
    'section.extension': 'Chrome Extension Sync',

    // Sidebar
    'sidebar.plan': '{plan} Plan',
    'sidebar.monthlyLeads': 'Monthly leads',
    'sidebar.browsers': '{active}/{max} browsers',
    'sidebar.browserSingular': '{active}/{max} browser',
    'sidebar.downloadExt': 'Download Extension',
    'sidebar.preparingZip': 'Preparing ZIP...',
    'sidebar.signOut': 'Sign out',

    // Toasts & App actions
    'toast.extConnected': 'Chrome extension connected to {email}!',
    'toast.extNoResponse': 'Extension did not respond. Make sure it is enabled in Chrome.',
    'toast.extAutoConnectFail': 'Could not auto-connect Chrome extension.',
    'toast.extConnectFail': 'Failed to connect Chrome extension.',
    'toast.zipDownloaded': 'Chrome extension ZIP downloaded.',
    'toast.zipFail': 'Failed to download Chrome extension.',
    'toast.filterCampaignFail': 'Failed to filter campaign.',
    'toast.leadStageUpdated': 'Lead stage updated.',
    'toast.leadStageFail': 'Failed to update lead stage.',
    'toast.leadDetailsSaved': 'Lead details saved.',
    'toast.saveChangesFail': 'Failed to save changes.',
    'toast.leadDeleted': 'Lead deleted.',
    'toast.leadDeleteFail': 'Failed to delete lead.',
    'toast.bulkUpdated': 'Updated {count} lead(s).',
    'toast.bulkUpdateFail': 'Failed to update selected leads.',
    'toast.bulkDeleted': 'Deleted {count} lead(s).',
    'toast.bulkDeleteFail': 'Failed to delete selected leads.',
    'toast.dedupeMerged': 'Merged {groups} duplicate group(s) ({removed} removed).',
    'toast.dedupeNone': 'No duplicate leads found.',
    'toast.dedupeFail': 'Failed to merge duplicates.',
    'toast.viewSaved': 'Saved view "{name}".',
    'toast.viewSaveFail': 'Failed to save view.',
    'toast.viewRemoved': 'Saved view removed.',
    'toast.viewRemoveFail': 'Failed to remove saved view.',
    'toast.exportTruncated':
      'Exported {exported} of {total} leads ({plan} plan limit: {limit} rows per export).',
    'toast.exportSuccess': 'Exported {count} lead(s) to CSV.',
    'toast.exportFail': 'Failed to export CSV.',
    'toast.leadAdded': 'Lead added.',
    'toast.campaignCreated': 'Campaign created.',
    'toast.campaignDeleted': 'Campaign deleted.',
    'toast.campaignDeletedKeepLeads': 'Campaign deleted and its leads were kept.',
    'toast.campaignDeletedWithLeads': 'Campaign and {count} lead(s) deleted.',
    'toast.campaignDeleteFail': 'Failed to delete campaign.',
    'toast.tokenGenerated': 'Extension sync token generated.',
    'toast.tokenRevoked': 'Sync token revoked.',
    'toast.tokenRevokeFail': 'Failed to revoke token.',
    'toast.testBatchSynced': 'Extension test batch synced successfully.',
    'toast.loadCampaignsFail': 'Failed to load campaigns.',
    'toast.loadLeadsFail': 'Failed to load leads.',

    // Auth View
    'auth.tag1': 'Google Maps Chrome Extension',
    'auth.tag2': 'Website Email & Social Enrichment',
    'auth.tag3': 'Cloud Lead CRM',
    'auth.signIn': 'Sign In',
    'auth.createAccount': 'Create Account',
    'auth.createCloudAccount': 'Create Cloud Account',
    'auth.heroEyebrow': 'Google Maps Lead Intelligence',
    'auth.heroTitle':
      'Sync Google Maps leads and website contacts straight into your cloud workspace',
    'auth.heroDesc':
      'Install the Chrome extension side panel, extract verified business listings and homepage contacts, and organize every campaign inside your cloud CRM.',
    'auth.feat1Title': 'Automatic Batch Deduplication',
    'auth.feat1Desc':
      'Cleanly deduplicates repeated businesses across keyword batches and groups every search session into organized campaigns.',
    'auth.feat2Title': 'Homepage Email & Social Extraction',
    'auth.feat2Desc':
      'Captures page titles, meta descriptions, public emails, and Instagram, LinkedIn, Facebook, YouTube, TikTok, and X profiles per lead.',
    'auth.feat3Title': 'One-Click Chrome Extension Sync',
    'auth.feat3Desc':
      'Install the extension from Chrome Web Store or your dashboard, sign in here, and sync extracted leads to your workspace in one click.',
    'auth.connectBannerTitle': 'Connect Chrome Extension:',
    'auth.connectBannerBody':
      'Sign in or create an account below — your browser extension will connect automatically right after.',
    'auth.registerHeading': 'Create your cloud account',
    'auth.loginHeading': 'Sign in to your workspace',
    'auth.registerSubtitle':
      'Sign up to connect your Chrome extension and manage all extracted leads in one cloud workspace.',
    'auth.loginSubtitle': 'Enter the email and password for your cloud account.',
    'auth.firstName': 'First name',
    'auth.firstNamePlaceholder': 'Alex',
    'auth.lastName': 'Last name',
    'auth.lastNamePlaceholder': 'Morgan',
    'auth.workEmail': 'Work email',
    'auth.password': 'Password',
    'auth.passwordPlaceholder': 'Minimum 8 characters',
    'auth.pleaseWait': 'Please wait...',
    'auth.createAndContinue': 'Create Account',
    'auth.noAccount': "Don't have an account?",
    'auth.hasAccount': 'Already have an account?',
    'auth.showPassword': 'Show password',
    'auth.hidePassword': 'Hide password',
    'auth.failed': 'Authentication failed.',
    'auth.securityNote':
      'Your leads, campaigns, and extension sync tokens are private to your account and secured with encrypted token authentication.',

    // Leads View
    'leads.limitReached':
      'Monthly lead limit reached ({used}/{limit} on {plan} plan). Existing leads can still be enriched and updated; upgrade your plan to collect new leads.',
    'leads.kpiTotal': 'Total Leads',
    'leads.kpiDupes': '{count} duplicate(s) detected',
    'leads.kpiDeduped': 'Deduplicated across campaigns',
    'leads.kpiHighScore': 'High-Score Leads (70+)',
    'leads.kpiAvg': 'Workspace avg:',
    'leads.kpiEmails': 'Public Emails',
    'leads.kpiCoverage': 'Coverage rate:',
    'leads.kpiNoWebsite': 'No-Website Prospects',
    'leads.kpiFilteredReset': 'Filtered · Click to reset',
    'leads.kpiFilterWeb': 'Click to filter web prospects',
    'leads.searchPlaceholder': 'Search business, email, phone, city, tag...',
    'leads.filterByCampaign': 'Filter by campaign',
    'leads.allCampaigns': 'All Campaigns ({count})',
    'leads.sortLabel': 'Sort leads',
    'leads.sortScoreDesc': 'Sort: Highest Score',
    'leads.sortScoreAsc': 'Sort: Lowest Score',
    'leads.sortNewest': 'Sort: Newest',
    'leads.sortRatingDesc': 'Sort: Highest Rating',
    'leads.sortReviewsDesc': 'Sort: Most Reviews',
    'leads.sortNameAsc': 'Sort: Business Name',
    'leads.filters': 'Filters',
    'leads.merging': 'Merging...',
    'leads.mergeDupes': 'Merge Duplicates ({count})',
    'leads.exporting': 'Exporting...',
    'leads.exportCsv': 'Export CSV',
    'leads.addLead': 'Add Lead',
    'leads.signalAll': 'All',
    'leads.viewsLabel': 'Views:',
    'leads.deleteViewAria': 'Delete view {name}',
    'leads.viewNamePlaceholder': 'View name...',
    'leads.saving': 'Saving...',
    'leads.save': 'Save',
    'leads.cancel': 'Cancel',
    'leads.saveCurrentView': '+ Save Current View',
    'leads.allStages': 'All CRM Stages',
    'leads.allCities': 'All Cities ({count})',
    'leads.allTags': 'All Tags ({count})',
    'leads.anyRating': 'Any Rating',
    'leads.rating45Plus': '4.5★ & above',
    'leads.rating40Plus': '4.0★ & above',
    'leads.ratingUnder42': 'Under 4.2★',
    'leads.hasEmail': 'Has Email',
    'leads.hasWebsite': 'Has Website',
    'leads.hasPhone': 'Has Phone',
    'leads.resetAll': 'Reset all',
    'leads.selectedCount': '{count} selected',
    'leads.clear': 'Clear',
    'leads.setStagePlaceholder': 'Set CRM stage...',
    'leads.tagPlaceholder': 'Tag...',
    'leads.addTagBtn': '+ Tag',
    'leads.removeTagBtn': '- Tag',
    'leads.deleting': 'Deleting...',
    'leads.confirmDeleteCount': 'Confirm Delete ({count})',
    'leads.delete': 'Delete',
    'leads.emptyNoneTitle': 'No leads synced yet',
    'leads.emptyFilterTitle': 'No leads match your current filter',
    'leads.emptyNoneDesc':
      'Generate a personal sync token in Extension Sync to push leads directly from your Google Maps Chrome extension.',
    'leads.emptyFilterDesc':
      'Try adjusting your search query, opportunity signal, or clearing active filters.',
    'leads.configureExtBtn': 'Configure Extension Sync',
    'leads.resetAllFilters': 'Reset All Filters',
    'leads.selectAllAria': 'Select all visible leads',
    'leads.colBusiness': 'Business & Signals',
    'leads.colScore': 'Score',
    'leads.colEmail': 'Email',
    'leads.colSocials': 'Socials',
    'leads.colPhoneWeb': 'Phone & Website',
    'leads.colRating': 'Rating',
    'leads.colStage': 'CRM Stage',
    'leads.uncategorized': 'Uncategorized',
    'leads.noWebsite': 'No website',
    'leads.scanFailed': 'Scan failed',
    'leads.noneFound': 'None found',
    'leads.contactForm': 'Contact form',
    'leads.contactPage': 'Contact page',
    'leads.modalAddTitle': 'Add Business Lead',
    'leads.fieldBusinessName': 'Business name *',
    'leads.fieldCategory': 'Category',
    'leads.fieldPhone': 'Phone',
    'leads.fieldEmail': 'Email',
    'leads.fieldWebsite': 'Website',
    'leads.fieldInstagram': 'Instagram URL',
    'leads.fieldCity': 'City',
    'leads.fieldCountry': 'Country',
    'leads.fieldKeyword': 'Keyword',
    'leads.fieldCampaign': 'Campaign',
    'leads.noCampaign': 'No campaign',
    'leads.saveLead': 'Save Lead',
    'leads.createLeadFail': 'Failed to create lead.',
    'leads.closeModal': 'Close modal',
    'leads.paginationShowing': 'Showing {from}–{to} of {total} leads',
    'leads.paginationPerPage': 'Per page',
    'leads.paginationPageOf': 'Page {page} of {totalPages}',
    'leads.paginationFirst': 'First page',
    'leads.paginationPrev': 'Previous page',
    'leads.paginationNext': 'Next page',
    'leads.paginationLast': 'Last page',
    'leads.paginationLoading': 'Loading...',

    // Lead Drawer
    'drawer.closeAria': 'Close lead details',
    'drawer.scoreTitle': 'Lead Intelligence Score',
    'drawer.tierHigh': 'High Priority',
    'drawer.tierMedium': 'Medium Priority',
    'drawer.tierLow': 'Low Priority',
    'drawer.detectedSignals': 'Detected Opportunity Signals',
    'drawer.scoreBreakdown': 'Score Breakdown',
    'drawer.mapsDetails': 'Google Maps Listing Details',
    'drawer.phone': 'Phone',
    'drawer.copyPhone': 'Copy phone number',
    'drawer.website': 'Website',
    'drawer.notListed': 'Not listed',
    'drawer.address': 'Address',
    'drawer.openingHours': 'Opening Hours',
    'drawer.mapsSummary': 'Maps Summary',
    'drawer.searchKeyword': 'Search Keyword',
    'drawer.googleMaps': 'Google Maps',
    'drawer.openListing': 'Open listing',
    'drawer.websiteMeta': 'Website Metadata',
    'drawer.scannedAt': 'Scanned {date}',
    'drawer.contactPage': 'Contact Page & Form',
    'drawer.contactFormDetected': 'Contact Form Detected',
    'drawer.contactPageFound': 'Contact Page',
    'drawer.copyContactPage': 'Copy contact page URL',
    'drawer.noContactPage': 'No contact page or form detected on this website yet.',
    'drawer.extractedEmails': 'Extracted Public Emails',
    'drawer.copied': 'Copied',
    'drawer.copy': 'Copy',
    'drawer.noEmails': 'No public email addresses extracted from this business website yet.',
    'drawer.extractedSocials': 'Extracted Social Profiles',
    'drawer.noSocials': 'No social media profiles found on the website.',
    'drawer.crmSection': 'CRM Pipeline, Tags & Notes',
    'drawer.currentStage': 'Current Stage',
    'drawer.tags': 'Tags',
    'drawer.tagInputPlaceholder': 'Add a tag (e.g. hot-lead, web-design)...',
    'drawer.add': 'Add',
    'drawer.removeTagTitle': 'Remove tag "{tag}"',
    'drawer.notes': 'Notes',
    'drawer.notesPlaceholder': 'Outreach summary, follow-up date, or deal details...',
    'drawer.scrapedAt': 'Scraped {date}',
    'drawer.confirmDelete': 'Confirm Delete',
    'drawer.deleteLead': 'Delete Lead',
    'drawer.saveChanges': 'Save Changes',

    // Campaigns View
    'campaigns.title': 'Scrape Campaigns',
    'campaigns.subtitle':
      'Each batch keyword sync from your Chrome extension is automatically grouped into a campaign list.',
    'campaigns.newCampaign': 'New Campaign',
    'campaigns.emptyTitle': 'No campaigns yet',
    'campaigns.emptyDesc':
      'Sync a batch from your Chrome extension or create a campaign manually to organize your leads.',
    'campaigns.colName': 'Campaign Name',
    'campaigns.colKeywords': 'Batch Keywords',
    'campaigns.colSource': 'Source',
    'campaigns.colLeads': 'Leads',
    'campaigns.colEnriched': 'Enriched',
    'campaigns.colCreated': 'Created',
    'campaigns.colActions': 'Actions',
    'campaigns.viewLeads': 'View Leads',
    'campaigns.deleteTitle': 'Delete campaign',
    'campaigns.fieldName': 'Campaign name *',
    'campaigns.fieldNamePlaceholder': 'Restaurants in Bologna',
    'campaigns.fieldKeywords': 'Search keywords (one per line)',
    'campaigns.fieldKeywordsPlaceholder': 'Restaurants in Bologna\nTrattoria Bologna',
    'campaigns.creating': 'Creating...',
    'campaigns.createBtn': 'Create Campaign',
    'campaigns.createFail': 'Failed to create campaign.',
    'campaigns.deleteModalTitle': 'Delete Campaign',
    'campaigns.deleteModalDesc': 'Choose what should happen to the leads inside "{name}".',
    'campaigns.deleteModalLeadsBadge': '{count} leads in this campaign',
    'campaigns.deleteOnlyTitle': 'Delete campaign only (keep leads)',
    'campaigns.deleteOnlyDesc':
      'Removes this campaign list, while all its leads remain safely in your Leads workspace.',
    'campaigns.deleteWithLeadsTitle': 'Delete campaign and all its leads',
    'campaigns.deleteWithLeadsDesc':
      'Permanently deletes this campaign along with every lead belonging to it. This cannot be undone.',
    'campaigns.deleting': 'Deleting...',
    'campaigns.confirmDeleteOnlyBtn': 'Delete Campaign Only',
    'campaigns.confirmDeleteAllBtn': 'Delete Campaign & Leads',

    // Extension Sync View
    'ext.title': 'Install & Connect Chrome Extension',
    'ext.subtitle':
      'The extension package is universal and contains no personal credentials — ready for Chrome Web Store or local installation. Once installed, simply click Cloud in the side panel to sign in on this website and connect your account automatically.',
    'ext.connecting': 'Connecting...',
    'ext.reconnect': 'Reconnect Extension',
    'ext.connectAccount': 'Connect to This Account',
    'ext.preparingPkg': 'Preparing Package...',
    'ext.downloadZip': 'Download Extension (.zip)',
    'ext.statusConnected': 'Chrome Extension v{version} is connected to {email}.',
    'ext.statusOther':
      'Chrome Extension v{version} is currently connected to {email}. Click "Connect to This Account" to switch.',
    'ext.statusDetected':
      'Chrome Extension v{version} detected in this browser. Click "Connect to This Account" to link automatically.',
    'ext.pairTimeout': 'Extension did not respond. Make sure it is enabled and refresh this page.',
    'ext.pairFail': 'Could not pair with Chrome extension.',
    'ext.pairSuccess': 'Extension connected automatically as {email}.',
    'ext.step1Title': '1. Install Extension',
    'ext.step1Desc':
      'Install from the Chrome Web Store, or unzip the downloaded package and load it in',
    'ext.step2Title': '2. Click Cloud in Side Panel',
    'ext.step2Desc':
      'Click Cloud in the extension — it opens this website (or switches to your open tab) and connects right after sign-in.',
    'ext.step3Title': '3. Sync Leads Anytime',
    'ext.step3Desc':
      'Extract businesses on Google Maps, run website enrichment, and push leads straight into your account in one click.',
    'ext.tokensTitle': 'Connected Browsers & Sync Tokens',
    'ext.tokensSubtitle':
      'Every connected browser extension and manual sync token is listed below. Revoke any connection immediately at any time.',
    'ext.browsersCount': '{used} / {max} browsers',
    'ext.planLimitLabel': '{plan} plan limit',
    'ext.colDevice': 'Connection / Device',
    'ext.colPrefix': 'Token Prefix',
    'ext.colTotalSynced': 'Total Synced',
    'ext.colLastUsed': 'Last Used',
    'ext.colAction': 'Action',
    'ext.revoke': 'Revoke',
    'ext.noTokens':
      'No active browser connections yet. Download the extension above or sign in from the extension side panel.',
    'ext.manualTitle': 'Generate a Manual Token (Optional)',
    'ext.limitPlaceholder': 'Browser token limit reached — revoke an existing token first',
    'ext.labelPlaceholder': 'Device or browser label (e.g. Office Chrome)',
    'ext.generating': 'Generating...',
    'ext.generateToken': 'Generate Token',
    'ext.copyOnceWarning': 'Copy this token now — it will only be displayed once:',
    'ext.copyToken': 'Copy Token',
    'ext.domainTitle': 'Workspace Domain',
    'ext.domainDesc':
      'This domain is embedded automatically when you download the extension. If you install the extension manually from source, you can sign in using this server URL under Server URL & Manual Token.',
    'ext.cloudAppUrl': 'Cloud App URL',
    'ext.copyUrl': 'Copy URL',
    'ext.testTitle': 'Test Cloud Sync',
    'ext.testDesc':
      'Verify end-to-end ingestion by sending a sample batch of 2 enriched leads into your account.',
    'ext.syncTokenLabel': 'Sync Token (mlk_...)',
    'ext.targetCampaignLabel': 'Target Campaign Name',
    'ext.sendingTest': 'Sending test batch...',
    'ext.sendSampleBtn': 'Send Sample Sync Batch',
    'ext.testNeedToken': 'Create a sync token below or paste an existing mlk_ token first.',
    'ext.testSuccess':
      'Sync succeeded: {received} received ({inserted} inserted, {updated} updated).',
    'ext.testFail': 'Sync test failed.',
    'ext.logsTitle': 'Recent Sync Activity',
    'ext.colTimestamp': 'Timestamp',
    'ext.colReceived': 'Received',
    'ext.colInserted': 'Inserted',
    'ext.colUpdated': 'Updated',
    'ext.colVersion': 'Extension Version',

    // Error Boundary
    'error.title': 'Something went wrong displaying this section',
    'error.fallback': 'An unexpected rendering error occurred.',
    'error.tryAgain': 'Try Again',
    'error.reload': 'Reload Page',
  },
  fa: {
    // App & Navigation
    'app.brand': 'MegaLead Cloud',
    'app.workspace': 'فضای کاری',
    'app.refresh': 'بروزرسانی',
    'app.restoring': 'در حال بازیابی فضای کاری...',
    'app.openNav': 'باز کردن منو',
    'app.closeNav': 'بستن منو',
    'nav.leads': 'لیدها',
    'nav.campaigns': 'کمپین‌ها',
    'nav.extension': 'اتصال افزونه',
    'section.leads': 'لیدهای استخراج‌شده',
    'section.campaigns': 'کمپین‌های استخراج',
    'section.extension': 'همگام‌سازی افزونه کروم',

    // Sidebar
    'sidebar.plan': 'پلن {plan}',
    'sidebar.monthlyLeads': 'سهمیه ماهانه لید',
    'sidebar.browsers': '{active} از {max} مرورگر',
    'sidebar.browserSingular': '{active} از {max} مرورگر',
    'sidebar.downloadExt': 'دانلود افزونه کروم',
    'sidebar.preparingZip': 'آماده‌سازی فایل ZIP...',
    'sidebar.signOut': 'خروج از حساب',

    // Toasts & App actions
    'toast.extConnected': 'افزونه کروم با موفقیت به حساب {email} متصل شد.',
    'toast.extNoResponse': 'افزونه پاسخ نداد. مطمئن شوید افزونه در کروم فعال است.',
    'toast.extAutoConnectFail': 'اتصال خودکار افزونه کروم انجام نشد.',
    'toast.extConnectFail': 'خطا در اتصال افزونه کروم.',
    'toast.zipDownloaded': 'فایل ZIP افزونه کروم دانلود شد.',
    'toast.zipFail': 'دانلود افزونه کروم با خطا مواجه شد.',
    'toast.filterCampaignFail': 'فیلتر کمپین با خطا مواجه شد.',
    'toast.leadStageUpdated': 'مرحله لید بروزرسانی شد.',
    'toast.leadStageFail': 'بروزرسانی مرحله لید ناموفق بود.',
    'toast.leadDetailsSaved': 'اطلاعات لید ذخیره شد.',
    'toast.saveChangesFail': 'ذخیره تغییرات با خطا مواجه شد.',
    'toast.leadDeleted': 'لید حذف شد.',
    'toast.leadDeleteFail': 'حذف لید ناموفق بود.',
    'toast.bulkUpdated': '{count} لید با موفقیت بروزرسانی شد.',
    'toast.bulkUpdateFail': 'بروزرسانی گروهی لیدها ناموفق بود.',
    'toast.bulkDeleted': '{count} لید حذف شد.',
    'toast.bulkDeleteFail': 'حذف گروهی لیدها ناموفق بود.',
    'toast.dedupeMerged': '{groups} گروه تکراری ادغام شد ({removed} مورد حذف گردید).',
    'toast.dedupeNone': 'لید تکراری پیدا نشد.',
    'toast.dedupeFail': 'ادغام لیدهای تکراری با خطا مواجه شد.',
    'toast.viewSaved': 'نمای «{name}» ذخیره شد.',
    'toast.viewSaveFail': 'ذخیره نما با خطا مواجه شد.',
    'toast.viewRemoved': 'نمای ذخیره‌شده حذف شد.',
    'toast.viewRemoveFail': 'حذف نمای ذخیره‌شده ناموفق بود.',
    'toast.exportTruncated':
      '{exported} از {total} لید خروجی گرفته شد (سقف پلن {plan}: {limit} ردیف در هر خروجی).',
    'toast.exportSuccess': '{count} لید با فرمت CSV خروجی گرفته شد.',
    'toast.exportFail': 'خروجی CSV با خطا مواجه شد.',
    'toast.leadAdded': 'لید جدید اضافه شد.',
    'toast.campaignCreated': 'کمپین جدید ساخته شد.',
    'toast.campaignDeleted': 'کمپین حذف شد.',
    'toast.campaignDeletedKeepLeads': 'کمپین حذف شد و لیدهای آن حفظ گردیدند.',
    'toast.campaignDeletedWithLeads': 'کمپین و {count} لید آن حذف شدند.',
    'toast.campaignDeleteFail': 'حذف کمپین ناموفق بود.',
    'toast.tokenGenerated': 'توکن همگام‌سازی افزونه ساخته شد.',
    'toast.tokenRevoked': 'توکن همگام‌سازی لغو شد.',
    'toast.tokenRevokeFail': 'لغو توکن با خطا مواجه شد.',
    'toast.testBatchSynced': 'بسته آزمایشی افزونه با موفقیت همگام‌سازی شد.',
    'toast.loadCampaignsFail': 'بارگذاری کمپین‌ها ناموفق بود.',
    'toast.loadLeadsFail': 'بارگذاری لیدها ناموفق بود.',

    // Auth View
    'auth.tag1': 'افزونه کروم گوگل مپس',
    'auth.tag2': 'استخراج ایمیل و شبکه‌های اجتماعی',
    'auth.tag3': 'مدیریت ابری لیدها (CRM)',
    'auth.signIn': 'ورود',
    'auth.createAccount': 'ساخت حساب',
    'auth.createCloudAccount': 'ساخت حساب ابری',
    'auth.heroEyebrow': 'هوشمندی لیدهای گوگل مپس',
    'auth.heroTitle':
      'لیدهای گوگل مپس و اطلاعات تماس وب‌سایت‌ها را مستقیم به فضای ابری خود منتقل کنید',
    'auth.heroDesc':
      'پنل کناری افزونه کروم را نصب کنید، کسب‌وکارها و اطلاعات تماس وب‌سایت آن‌ها را استخراج کنید و تمام کمپین‌ها را در CRM ابری خود مدیریت نمایید.',
    'auth.feat1Title': 'حذف هوشمند و خودکار موارد تکراری',
    'auth.feat1Desc':
      'کسب‌وکارهای تکراری میان جستجوهای مختلف را به صورت هوشمند تشخیص داده و هر جستجو را در کمپین منظم دسته‌بندی می‌کند.',
    'auth.feat2Title': 'استخراج ایمیل و شبکه‌های اجتماعی وب‌سایت',
    'auth.feat2Desc':
      'عنوان صفحه، توضیحات، ایمیل‌های عمومی و لینک اینستاگرام، لینکدین، فیسبوک، یوتیوب، تیک‌تاک و X را برای هر لید ثبت می‌کند.',
    'auth.feat3Title': 'اتصال یک‌کلیکی به افزونه کروم',
    'auth.feat3Desc':
      'افزونه را نصب کنید، در همین صفحه وارد شوید و لیدهای استخراج‌شده را با یک کلیک به فضای کاری خود همگام‌سازی کنید.',
    'auth.connectBannerTitle': 'اتصال افزونه کروم:',
    'auth.connectBannerBody':
      'در فرم زیر وارد شوید یا حساب بسازید؛ افزونه مرورگر شما بلافاصله به صورت خودکار متصل خواهد شد.',
    'auth.registerHeading': 'ایجاد حساب کاربری',
    'auth.loginHeading': 'ورود به حساب کاربری',
    'auth.registerSubtitle': 'مشخصات خود را برای ساخت حساب وارد کنید.',
    'auth.loginSubtitle': 'ایمیل و رمز عبور خود را وارد کنید.',
    'auth.firstName': 'نام',
    'auth.firstNamePlaceholder': 'علی',
    'auth.lastName': 'نام خانوادگی',
    'auth.lastNamePlaceholder': 'رضایی',
    'auth.workEmail': 'ایمیل',
    'auth.password': 'رمز عبور',
    'auth.passwordPlaceholder': 'حداقل ۸ کاراکتر',
    'auth.pleaseWait': 'لطفاً صبر کنید...',
    'auth.createAndContinue': 'ثبت‌نام',
    'auth.noAccount': 'حساب کاربری ندارید؟',
    'auth.hasAccount': 'قبلاً ثبت‌نام کرده‌اید؟',
    'auth.showPassword': 'نمایش رمز عبور',
    'auth.hidePassword': 'مخفی کردن رمز عبور',
    'auth.failed': 'احراز هویت ناموفق بود.',
    'auth.securityNote':
      'تمامی لیدها، کمپین‌ها و توکن‌های افزونه شما کاملاً اختصاصی بوده و با احراز هویت رمزنگاری‌شده محافظت می‌شوند.',

    // Leads View
    'leads.limitReached':
      'سهمیه ماهانه لید شما تکمیل شده است ({used} از {limit} در پلن {plan}). همچنان می‌توانید لیدهای فعلی را تکمیل یا ویرایش کنید؛ برای ثبت لیدهای جدید پلن خود را ارتقا دهید.',
    'leads.kpiTotal': 'کل لیدها',
    'leads.kpiDupes': '{count} مورد تکراری شناسایی شد',
    'leads.kpiDeduped': 'یکتا در تمام کمپین‌ها',
    'leads.kpiHighScore': 'لیدهای امتیاز بالا (+۷۰)',
    'leads.kpiAvg': 'میانگین کل:',
    'leads.kpiEmails': 'ایمیل‌های عمومی',
    'leads.kpiCoverage': 'نرخ پوشش ایمیل:',
    'leads.kpiNoWebsite': 'کسب‌وکارهای بدون سایت',
    'leads.kpiFilteredReset': 'فیلتر فعال · کلیک برای لغو',
    'leads.kpiFilterWeb': 'کلیک برای فیلتر مشتریان طراحی سایت',
    'leads.searchPlaceholder': 'جستجوی نام کسب‌وکار، ایمیل، تلفن، شهر، برچسب...',
    'leads.filterByCampaign': 'فیلتر بر اساس کمپین',
    'leads.allCampaigns': 'همه کمپین‌ها ({count})',
    'leads.sortLabel': 'مرتب‌سازی لیدها',
    'leads.sortScoreDesc': 'مرتب‌سازی: بیشترین امتیاز',
    'leads.sortScoreAsc': 'مرتب‌سازی: کمترین امتیاز',
    'leads.sortNewest': 'مرتب‌سازی: جدیدترین',
    'leads.sortRatingDesc': 'مرتب‌سازی: بالاترین امتیاز مپس',
    'leads.sortReviewsDesc': 'مرتب‌سازی: بیشترین دیدگاه',
    'leads.sortNameAsc': 'مرتب‌سازی: نام کسب‌وکار',
    'leads.filters': 'فیلترها',
    'leads.merging': 'در حال ادغام...',
    'leads.mergeDupes': 'ادغام تکراری‌ها ({count})',
    'leads.exporting': 'در حال خروجی...',
    'leads.exportCsv': 'خروجی CSV',
    'leads.addLead': 'افزودن لید',
    'leads.signalAll': 'همه',
    'leads.viewsLabel': 'نماها:',
    'leads.deleteViewAria': 'حذف نمای {name}',
    'leads.viewNamePlaceholder': 'نام نما...',
    'leads.saving': 'در حال ذخیره...',
    'leads.save': 'ذخیره',
    'leads.cancel': 'انصراف',
    'leads.saveCurrentView': '+ ذخیره نمای فعلی',
    'leads.allStages': 'همه مراحل CRM',
    'leads.allCities': 'همه شهرها ({count})',
    'leads.allTags': 'همه برچسب‌ها ({count})',
    'leads.anyRating': 'همه امتیازها',
    'leads.rating45Plus': '۴.۵★ و بالاتر',
    'leads.rating40Plus': '۴.۰★ و بالاتر',
    'leads.ratingUnder42': 'زیر ۴.۲★',
    'leads.hasEmail': 'دارای ایمیل',
    'leads.hasWebsite': 'دارای وب‌سایت',
    'leads.hasPhone': 'دارای تلفن',
    'leads.resetAll': 'پاک کردن همه',
    'leads.selectedCount': '{count} مورد انتخاب شده',
    'leads.clear': 'لغو انتخاب',
    'leads.setStagePlaceholder': 'تغییر مرحله CRM...',
    'leads.tagPlaceholder': 'برچسب...',
    'leads.addTagBtn': '+ برچسب',
    'leads.removeTagBtn': '- برچسب',
    'leads.deleting': 'در حال حذف...',
    'leads.confirmDeleteCount': 'تایید حذف ({count})',
    'leads.delete': 'حذف',
    'leads.emptyNoneTitle': 'هنوز لیدی همگام‌سازی نشده است',
    'leads.emptyFilterTitle': 'هیچ لیدی با فیلترهای فعلی مطابقت ندارد',
    'leads.emptyNoneDesc':
      'از بخش اتصال افزونه، افزونه کروم را به حساب خود متصل کنید تا لیدهای گوگل مپس مستقیم در اینجا ثبت شوند.',
    'leads.emptyFilterDesc':
      'عبارت جستجو، سیگنال فرصت یا فیلترهای فعال را تغییر دهید.',
    'leads.configureExtBtn': 'تنظیم اتصال افزونه',
    'leads.resetAllFilters': 'بازنشانی همه فیلترها',
    'leads.selectAllAria': 'انتخاب همه لیدهای قابل مشاهده',
    'leads.colBusiness': 'کسب‌وکار و سیگنال‌ها',
    'leads.colScore': 'امتیاز',
    'leads.colEmail': 'ایمیل',
    'leads.colSocials': 'شبکه‌های اجتماعی',
    'leads.colPhoneWeb': 'تلفن و وب‌سایت',
    'leads.colRating': 'امتیاز مپس',
    'leads.colStage': 'مرحله CRM',
    'leads.uncategorized': 'بدون دسته‌بندی',
    'leads.noWebsite': 'بدون وب‌سایت',
    'leads.scanFailed': 'بررسی ناموفق',
    'leads.noneFound': 'یافت نشد',
    'leads.contactForm': 'فرم تماس',
    'leads.contactPage': 'صفحه تماس',
    'leads.modalAddTitle': 'افزودن دستی لید',
    'leads.fieldBusinessName': 'نام کسب‌وکار *',
    'leads.fieldCategory': 'دسته‌بندی',
    'leads.fieldPhone': 'تلفن',
    'leads.fieldEmail': 'ایمیل',
    'leads.fieldWebsite': 'وب‌سایت',
    'leads.fieldInstagram': 'لینک اینستاگرام',
    'leads.fieldCity': 'شهر',
    'leads.fieldCountry': 'کشور',
    'leads.fieldKeyword': 'کلیدواژه',
    'leads.fieldCampaign': 'کمپین',
    'leads.noCampaign': 'بدون کمپین',
    'leads.saveLead': 'ذخیره لید',
    'leads.createLeadFail': 'ثبت لید جدید با خطا مواجه شد.',
    'leads.closeModal': 'بستن پنجره',
    'leads.paginationShowing': 'نمایش {from} تا {to} از {total} لید',
    'leads.paginationPerPage': 'تعداد در صفحه',
    'leads.paginationPageOf': 'صفحه {page} از {totalPages}',
    'leads.paginationFirst': 'صفحه اول',
    'leads.paginationPrev': 'صفحه قبلی',
    'leads.paginationNext': 'صفحه بعدی',
    'leads.paginationLast': 'صفحه آخر',
    'leads.paginationLoading': 'در حال بارگذاری...',

    // Lead Drawer
    'drawer.closeAria': 'بستن جزئیات لید',
    'drawer.scoreTitle': 'امتیاز هوشمندی لید',
    'drawer.tierHigh': 'اولویت بالا',
    'drawer.tierMedium': 'اولویت متوسط',
    'drawer.tierLow': 'اولویت پایین',
    'drawer.detectedSignals': 'سیگنال‌های فرصت شناسایی‌شده',
    'drawer.scoreBreakdown': 'جزئیات محاسبه امتیاز',
    'drawer.mapsDetails': 'جزئیات پروفایل گوگل مپس',
    'drawer.phone': 'تلفن',
    'drawer.copyPhone': 'کپی شماره تلفن',
    'drawer.website': 'وب‌سایت',
    'drawer.notListed': 'ثبت نشده',
    'drawer.address': 'آدرس',
    'drawer.openingHours': 'ساعات کاری',
    'drawer.mapsSummary': 'توضیحات گوگل مپس',
    'drawer.searchKeyword': 'کلیدواژه جستجو',
    'drawer.googleMaps': 'گوگل مپس',
    'drawer.openListing': 'مشاهده در نقشه',
    'drawer.websiteMeta': 'اطلاعات صفحه وب‌سایت',
    'drawer.scannedAt': 'بررسی‌شده در {date}',
    'drawer.contactPage': 'صفحه و فرم تماس',
    'drawer.contactFormDetected': 'فرم تماس شناسایی شد',
    'drawer.contactPageFound': 'صفحه تماس',
    'drawer.copyContactPage': 'کپی آدرس صفحه تماس',
    'drawer.noContactPage': 'هنوز صفحه یا فرم تماسی در این وب‌سایت شناسایی نشده است.',
    'drawer.extractedEmails': 'ایمیل‌های عمومی استخراج‌شده',
    'drawer.copied': 'کپی شد',
    'drawer.copy': 'کپی',
    'drawer.noEmails': 'هنوز ایمیل عمومی از وب‌سایت این کسب‌وکار استخراج نشده است.',
    'drawer.extractedSocials': 'پروفایل‌های شبکه‌های اجتماعی',
    'drawer.noSocials': 'پروفایل شبکه اجتماعی در وب‌سایت یافت نشد.',
    'drawer.crmSection': 'وضعیت CRM، برچسب‌ها و یادداشت‌ها',
    'drawer.currentStage': 'مرحله فعلی',
    'drawer.tags': 'برچسب‌ها',
    'drawer.tagInputPlaceholder': 'افزودن برچسب (مثلاً مشتری-ویژه، طراحی-سایت)...',
    'drawer.add': 'افزودن',
    'drawer.removeTagTitle': 'حذف برچسب «{tag}»',
    'drawer.notes': 'یادداشت‌ها',
    'drawer.notesPlaceholder': 'خلاصه تماس، زمان پیگیری بعدی یا جزئیات مذاکره...',
    'drawer.scrapedAt': 'استخراج‌شده در {date}',
    'drawer.confirmDelete': 'تایید حذف',
    'drawer.deleteLead': 'حذف لید',
    'drawer.saveChanges': 'ذخیره تغییرات',

    // Campaigns View
    'campaigns.title': 'کمپین‌های استخراج',
    'campaigns.subtitle':
      'هر بسته جستجو که از افزونه کروم همگام‌سازی می‌شود به صورت خودکار در یک کمپین مجزا دسته‌بندی می‌گردد.',
    'campaigns.newCampaign': 'کمپین جدید',
    'campaigns.emptyTitle': 'هنوز کمپینی وجود ندارد',
    'campaigns.emptyDesc':
      'یک بسته از افزونه کروم همگام‌سازی کنید یا به صورت دستی کمپین جدیدی بسازید.',
    'campaigns.colName': 'نام کمپین',
    'campaigns.colKeywords': 'کلیدواژه‌های جستجو',
    'campaigns.colSource': 'منبع',
    'campaigns.colLeads': 'لیدها',
    'campaigns.colEnriched': 'تکمیل‌شده',
    'campaigns.colCreated': 'تاریخ ایجاد',
    'campaigns.colActions': 'عملیات',
    'campaigns.viewLeads': 'مشاهده لیدها',
    'campaigns.deleteTitle': 'حذف کمپین',
    'campaigns.fieldName': 'نام کمپین *',
    'campaigns.fieldNamePlaceholder': 'مثلاً: رستوران‌های تهران',
    'campaigns.fieldKeywords': 'کلیدواژه‌های جستجو (هر خط یک مورد)',
    'campaigns.fieldKeywordsPlaceholder': 'رستوران در تهران\nکافه در سعادت‌آباد',
    'campaigns.creating': 'در حال ساخت...',
    'campaigns.createBtn': 'ایجاد کمپین',
    'campaigns.createFail': 'ایجاد کمپین با خطا مواجه شد.',
    'campaigns.deleteModalTitle': 'حذف کمپین',
    'campaigns.deleteModalDesc': 'مشخص کنید با لیدهای داخل کمپین «{name}» چه کاری انجام شود.',
    'campaigns.deleteModalLeadsBadge': '{count} لید در این کمپین',
    'campaigns.deleteOnlyTitle': 'فقط حذف کمپین (نگهداری لیدها)',
    'campaigns.deleteOnlyDesc':
      'تنها عنوان کمپین حذف می‌شود و تمام لیدهای آن در بخش لیدها باقی می‌مانند.',
    'campaigns.deleteWithLeadsTitle': 'حذف کمپین به همراه تمام لیدهای آن',
    'campaigns.deleteWithLeadsDesc':
      'کمپین و تمام لیدهای متعلق به آن برای همیشه حذف می‌شوند. این عملیات قابل بازگشت نیست.',
    'campaigns.deleting': 'در حال حذف...',
    'campaigns.confirmDeleteOnlyBtn': 'حذف فقط کمپین',
    'campaigns.confirmDeleteAllBtn': 'حذف کمپین و لیدها',

    // Extension Sync View
    'ext.title': 'نصب و اتصال افزونه کروم',
    'ext.subtitle':
      'بسته افزونه عمومی است و هیچ اطلاعات شخصی داخل آن ذخیره نشده است. پس از نصب، کافی است در پنل کناری افزونه روی دکمه Cloud کلیک کنید تا پس از ورود به سایت، حساب شما به صورت خودکار متصل شود.',
    'ext.connecting': 'در حال اتصال...',
    'ext.reconnect': 'اتصال مجدد افزونه',
    'ext.connectAccount': 'اتصال به این حساب',
    'ext.preparingPkg': 'آماده‌سازی بسته...',
    'ext.downloadZip': 'دانلود افزونه (.zip)',
    'ext.statusConnected': 'افزونه کروم نسخه {version} به حساب {email} متصل است.',
    'ext.statusOther':
      'افزونه کروم نسخه {version} در حال حاضر به {email} متصل است. برای جابجایی روی «اتصال به این حساب» کلیک کنید.',
    'ext.statusDetected':
      'افزونه کروم نسخه {version} در این مرورگر شناسایی شد. برای اتصال خودکار روی «اتصال به این حساب» کلیک کنید.',
    'ext.pairTimeout': 'افزونه پاسخ نداد. از فعال بودن افزونه مطمئن شوید و صفحه را بروزرسانی کنید.',
    'ext.pairFail': 'اتصال به افزونه کروم انجام نشد.',
    'ext.pairSuccess': 'افزونه با موفقیت به حساب {email} متصل شد.',
    'ext.step1Title': '۱. نصب افزونه',
    'ext.step1Desc':
      'افزونه را از کروم استور نصب کنید یا فایل دانلودشده را از حالت فشرده خارج کرده و در صفحه زیر بارگذاری کنید:',
    'ext.step2Title': '۲. کلیک روی Cloud در پنل کناری',
    'ext.step2Desc':
      'در افزونه روی Cloud کلیک کنید تا همین وب‌سایت باز شود و بلافاصله پس از ورود، اتصال برقرار گردد.',
    'ext.step3Title': '۳. همگام‌سازی در هر زمان',
    'ext.step3Desc':
      'کسب‌وکارها را از گوگل مپس استخراج کنید، اطلاعات وب‌سایت آن‌ها را تکمیل نمایید و با یک کلیک به پنل منتقل کنید.',
    'ext.tokensTitle': 'مرورگرهای متصل و توکن‌های همگام‌سازی',
    'ext.tokensSubtitle':
      'لیست تمام مرورگرهای متصل و توکن‌های دستی در زیر نمایش داده می‌شود. هر زمان می‌توانید دسترسی هر دستگاه را فوراً لغو کنید.',
    'ext.browsersCount': '{used} از {max} مرورگر',
    'ext.planLimitLabel': 'سقف پلن {plan}',
    'ext.colDevice': 'دستگاه / اتصال',
    'ext.colPrefix': 'پیشوند توکن',
    'ext.colTotalSynced': 'کل همگام‌سازی',
    'ext.colLastUsed': 'آخرین استفاده',
    'ext.colAction': 'عملیات',
    'ext.revoke': 'لغو دسترسی',
    'ext.noTokens':
      'هنوز مرورگری متصل نشده است. افزونه را دانلود کنید یا از پنل کناری افزونه وارد شوید.',
    'ext.manualTitle': 'ساخت توکن دستی (اختیاری)',
    'ext.limitPlaceholder': 'سقف تعداد مرورگرها تکمیل است — ابتدا یک توکن قبلی را لغو کنید',
    'ext.labelPlaceholder': 'نام دستگاه یا مرورگر (مثلاً کروم دفتر)',
    'ext.generating': 'در حال ساخت...',
    'ext.generateToken': 'ساخت توکن',
    'ext.copyOnceWarning': 'این توکن را همین الان کپی کنید — فقط یک بار نمایش داده می‌شود:',
    'ext.copyToken': 'کپی توکن',
    'ext.domainTitle': 'دامنه فضای کاری',
    'ext.domainDesc':
      'این دامنه هنگام دانلود افزونه به صورت خودکار داخل بسته قرار می‌گیرد. اگر افزونه را دستی نصب کرده‌اید، می‌توانید این آدرس را در بخش Server URL & Manual Token وارد کنید.',
    'ext.cloudAppUrl': 'آدرس وب‌اپلیکیشن ابری',
    'ext.copyUrl': 'کپی آدرس',
    'ext.testTitle': 'تست همگام‌سازی ابری',
    'ext.testDesc':
      'با ارسال یک بسته آزمایشی شامل ۲ لید تکمیل‌شده، صحت ارتباط افزونه با سرور را بررسی کنید.',
    'ext.syncTokenLabel': 'توکن همگام‌سازی (mlk_...)',
    'ext.targetCampaignLabel': 'نام کمپین مقصد',
    'ext.sendingTest': 'در حال ارسال بسته آزمایشی...',
    'ext.sendSampleBtn': 'ارسال بسته آزمایشی',
    'ext.testNeedToken': 'ابتدا یک توکن بسازید یا توکن mlk_ موجود را وارد کنید.',
    'ext.testSuccess':
      'همگام‌سازی موفق بود: {received} مورد دریافت شد ({inserted} جدید، {updated} بروزرسانی).',
    'ext.testFail': 'تست همگام‌سازی ناموفق بود.',
    'ext.logsTitle': 'گزارش همگام‌سازی‌های اخیر',
    'ext.colTimestamp': 'زمان',
    'ext.colReceived': 'دریافتی',
    'ext.colInserted': 'جدید',
    'ext.colUpdated': 'بروزرسانی',
    'ext.colVersion': 'نسخه افزونه',

    // Error Boundary
    'error.title': 'در نمایش این بخش مشکلی پیش آمد',
    'error.fallback': 'خطای غیرمنتظره‌ای در رندر صفحه رخ داد.',
    'error.tryAgain': 'تلاش مجدد',
    'error.reload': 'بارگذاری مجدد صفحه',
  },
} as const;

export type TranslationKey = keyof typeof MESSAGES.en;

const FA_LEAD_STATUS: Record<LeadStatus, string> = {
  new: 'جدید',
  qualified: 'واجد شرایط',
  contacted: 'تماس گرفته شد',
  replied: 'پاسخ داده',
  won: 'موفق',
  archived: 'بایگانی',
};

const EN_LEAD_STATUS: Record<LeadStatus, string> = {
  new: 'New',
  qualified: 'Qualified',
  contacted: 'Contacted',
  replied: 'Replied',
  won: 'Won',
  archived: 'Archived',
};

const FA_SIGNALS: Record<OpportunitySignalId, Omit<OpportunitySignalMeta, 'id' | 'toneClass'>> = {
  no_website: {
    label: 'بدون وب‌سایت',
    shortLabel: 'بدون سایت',
    description: 'فرصت عالی برای پیشنهاد طراحی وب‌سایت و حضور آنلاین.',
  },
  low_reputation: {
    label: 'امتیاز پایین / دیدگاه کم',
    shortLabel: 'نیازمند بهبود امتیاز',
    description: 'امتیاز زیر ۴.۲ یا کمتر از ۲۵ دیدگاه — فرصت مناسب برای سئو محلی و مدیریت اعتبار.',
  },
  missing_socials: {
    label: 'دارای سایت، بدون شبکه اجتماعی',
    shortLabel: 'بدون سوشال',
    description: 'وب‌سایت رسمی دارد اما پروفایل شبکه اجتماعی شناسایی نشده است.',
  },
  verified_email: {
    label: 'دارای ایمیل عمومی',
    shortLabel: 'دارای ایمیل',
    description: 'آدرس ایمیل عمومی از وب‌سایت رسمی کسب‌وکار استخراج شده است.',
  },
  multi_channel: {
    label: 'چندکاناله',
    shortLabel: 'چندکاناله',
    description: 'قابل ارتباط از طریق ۲ کانال مستقیم یا بیشتر (تلفن، ایمیل، شبکه‌های اجتماعی).',
  },
};

const FA_SOURCES: Record<ScrapeCampaign['source'], string> = {
  chrome_extension: 'افزونه کروم',
  manual: 'دستی',
  csv_import: 'ورودی CSV',
};

const EN_SOURCES: Record<ScrapeCampaign['source'], string> = {
  chrome_extension: 'Chrome Extension',
  manual: 'Manual',
  csv_import: 'CSV Import',
};

const FA_PLAN_MAP: Record<string, string> = {
  free: 'رایگان',
  pro: 'حرفه‌ای',
  agency: 'آژانس',
};

const FA_BREAKDOWN_EXACT: Record<string, string> = {
  'Public email extracted': 'ایمیل عمومی استخراج شده',
  'Direct phone number': 'شماره تلفن مستقیم',
  '1 active social profile': '۱ پروفایل شبکه اجتماعی فعال',
  'Official website listed': 'دارای وب‌سایت رسمی',
  'Social growth opportunity': 'فرصت رشد در شبکه‌های اجتماعی',
  'Web design opportunity (no website)': 'فرصت طراحی وب‌سایت (بدون سایت)',
  'Established volume (50+ reviews)': 'سابقه بالا (+۵۰ دیدگاه)',
  'Active customer base (15–49 reviews)': 'مشتریان فعال (۱۵ تا ۴۹ دیدگاه)',
  'Growing listing (<15 reviews)': 'کسب‌وکار در حال رشد (زیر ۱۵ دیدگاه)',
  'Strong rating (4.5+)': 'امتیاز عالی (+۴.۵)',
  'Solid rating (4.0–4.4)': 'امتیاز خوب (۴.۰ تا ۴.۴)',
};

function detectInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'fa';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'fa' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }
  return 'fa';
}

interface I18nContextValue {
  lang: Language;
  dir: Direction;
  isRtl: boolean;
  setLang: (next: Language) => void;
  toggleLang: () => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  formatDate: (iso: string | null | undefined) => string;
  getLeadStatusLabel: (status: LeadStatus) => string;
  getSignalMeta: (signalId: OpportunitySignalId) => OpportunitySignalMeta;
  getSourceLabel: (source: ScrapeCampaign['source']) => string;
  getPlanLabel: (planLabel: string | undefined | null) => string;
  getBreakdownLabel: (enLabel: string) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(detectInitialLanguage);

  const dir: Direction = lang === 'fa' ? 'rtl' : 'ltr';
  const isRtl = dir === 'rtl';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.documentElement.dir = dir;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
  }, [lang, dir]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => (prev === 'fa' ? 'en' : 'fa'));
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>): string => {
      const dict = MESSAGES[lang] || MESSAGES.en;
      let text: string = dict[key] ?? MESSAGES.en[key] ?? key;
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          text = text.replaceAll(`{${k}}`, String(v));
        }
      }
      return text;
    },
    [lang]
  );

  const formatDate = useCallback(
    (iso: string | null | undefined): string => {
      if (!iso || (typeof iso !== 'string' && typeof iso !== 'number')) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '—';
      return new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(d);
    },
    [lang]
  );

  const getLeadStatusLabel = useCallback(
    (status: LeadStatus): string => {
      return lang === 'fa' ? FA_LEAD_STATUS[status] || status : EN_LEAD_STATUS[status] || status;
    },
    [lang]
  );

  const getSignalMeta = useCallback(
    (signalId: OpportunitySignalId): OpportunitySignalMeta => {
      const base = OPPORTUNITY_SIGNALS[signalId];
      if (lang !== 'fa') return base;
      const fa = FA_SIGNALS[signalId];
      return {
        ...base,
        ...fa,
      };
    },
    [lang]
  );

  const getSourceLabel = useCallback(
    (source: ScrapeCampaign['source']): string => {
      return lang === 'fa' ? FA_SOURCES[source] || source : EN_SOURCES[source] || source;
    },
    [lang]
  );

  const getPlanLabel = useCallback(
    (planLabel: string | undefined | null): string => {
      const clean = (planLabel || 'Free').trim();
      if (lang !== 'fa') return clean;
      return FA_PLAN_MAP[clean.toLowerCase()] || clean;
    },
    [lang]
  );

  const getBreakdownLabel = useCallback(
    (enLabel: string): string => {
      if (lang !== 'fa') return enLabel;
      if (FA_BREAKDOWN_EXACT[enLabel]) return FA_BREAKDOWN_EXACT[enLabel];
      const socialMatch = enLabel.match(/^(\d+)\s+active social profiles$/i);
      if (socialMatch) {
        return `${socialMatch[1]} پروفایل شبکه اجتماعی فعال`;
      }
      return enLabel;
    },
    [lang]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      dir,
      isRtl,
      setLang,
      toggleLang,
      t,
      formatDate,
      getLeadStatusLabel,
      getSignalMeta,
      getSourceLabel,
      getPlanLabel,
      getBreakdownLabel,
    }),
    [
      lang,
      dir,
      isRtl,
      setLang,
      toggleLang,
      t,
      formatDate,
      getLeadStatusLabel,
      getSignalMeta,
      getSourceLabel,
      getPlanLabel,
      getBreakdownLabel,
    ]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}

export function LanguageToggle({ className = '' }: { className?: string }) {
  const { lang, setLang } = useI18n();
  return (
    <div
      role="group"
      aria-label="Language"
      dir="ltr"
      className={`inline-flex items-center h-9 p-0.5 bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-semibold shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`h-full px-2.5 rounded-md transition-colors ${
          lang === 'en'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLang('fa')}
        aria-pressed={lang === 'fa'}
        className={`h-full px-2.5 rounded-md transition-colors font-[var(--font-fa)] ${
          lang === 'fa'
            ? 'bg-white text-slate-900 shadow-xs'
            : 'text-slate-500 hover:text-slate-900'
        }`}
      >
        فا
      </button>
    </div>
  );
}
