import crypto from 'crypto';
import type {
  ExtensionSyncLeadInput,
  LeadStatus,
  WebsiteEnrichmentEntry,
  WebsiteScrapeStatus,
} from '../src/types.ts';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_.:-]{1,128}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const ALLOWED_LEAD_STATUSES: LeadStatus[] = [
  'new',
  'qualified',
  'contacted',
  'replied',
  'won',
  'archived',
];

export const ALLOWED_WEBSITE_STATUSES: WebsiteScrapeStatus[] = [
  'pending',
  'complete',
  'no_website',
  'failed',
];

export function normalizeValidId(id: unknown): string | null {
  if (typeof id === 'number') {
    if (!Number.isSafeInteger(id) || id < 0) return null;
    return String(id);
  }
  if (typeof id === 'string') {
    const trimmed = id.trim();
    if (!trimmed || trimmed.includes('..') || !SAFE_ID_REGEX.test(trimmed)) {
      return null;
    }
    return trimmed;
  }
  return null;
}

export function isValidId(id: unknown): id is string {
  return typeof id === 'string' && normalizeValidId(id) !== null;
}

export function sanitizeString(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function sanitizeSafeUrl(value: unknown, maxLen = 1000): string {
  const raw = sanitizeString(value, maxLen);
  if (!raw) return '';
  try {
    const withProtocol =
      raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

export function extractWebsiteHost(websiteUrl: string): string {
  if (!websiteUrl) return '';
  try {
    const parsed = new URL(websiteUrl);
    return parsed.hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function normalizeMapsUrlKey(mapsUrl: string): string {
  if (!mapsUrl) return '';
  const clean = mapsUrl.split('?')[0].trim();
  if (clean.length <= 240) return clean;
  const digest = crypto.createHash('sha256').update(clean).digest('hex').slice(0, 48);
  return `maps_${digest}`;
}

export function sanitizeEmails(
  emailsInput: unknown,
  publicEmailsInput?: unknown,
  primaryInput?: unknown
): {
  emails: string[];
  primary_email: string;
} {
  const seen = new Set<string>();
  const addIfValid = (val: unknown) => {
    if (typeof val !== 'string') return;
    const clean = val.trim().toLowerCase().slice(0, 254);
    if (EMAIL_REGEX.test(clean)) {
      seen.add(clean);
    }
  };

  const ingestAny = (source: unknown) => {
    if (Array.isArray(source)) {
      for (const item of source.slice(0, 20)) addIfValid(item);
    } else if (typeof source === 'string') {
      for (const part of source.split(/[,;\s]+/).slice(0, 20)) addIfValid(part);
    }
  };

  ingestAny(emailsInput);
  ingestAny(publicEmailsInput);
  addIfValid(primaryInput);

  const emails = Array.from(seen).slice(0, 10);
  return {
    emails,
    primary_email: emails[0] || '',
  };
}

export function sanitizeSocialLinks(input: {
  socialLinksInput?: unknown;
  instagram_url?: unknown;
  linkedin_url?: unknown;
  facebook_url?: unknown;
  youtube_url?: unknown;
  tiktok_url?: unknown;
  twitter_url?: unknown;
}) {
  const collected = new Set<string>();

  const addUrl = (val: unknown) => {
    const safe = sanitizeSafeUrl(val, 500);
    if (safe) collected.add(safe);
  };

  if (Array.isArray(input.socialLinksInput)) {
    for (const item of input.socialLinksInput.slice(0, 20)) addUrl(item);
  } else if (typeof input.socialLinksInput === 'string') {
    for (const part of input.socialLinksInput.split(/[;\s,]+/).slice(0, 20)) {
      addUrl(part);
    }
  }

  let instagram_url = sanitizeSafeUrl(input.instagram_url, 500);
  let linkedin_url = sanitizeSafeUrl(input.linkedin_url, 500);
  let facebook_url = sanitizeSafeUrl(input.facebook_url, 500);
  let youtube_url = sanitizeSafeUrl(input.youtube_url, 500);
  let tiktok_url = sanitizeSafeUrl(input.tiktok_url, 500);
  let twitter_url = sanitizeSafeUrl(input.twitter_url, 500);

  for (const explicit of [
    instagram_url,
    linkedin_url,
    facebook_url,
    youtube_url,
    tiktok_url,
    twitter_url,
  ]) {
    if (explicit) collected.add(explicit);
  }

  for (const link of collected) {
    try {
      const host = new URL(link).hostname.toLowerCase();
      if (!instagram_url && (host === 'instagram.com' || host.endsWith('.instagram.com'))) {
        instagram_url = link;
      } else if (!linkedin_url && (host === 'linkedin.com' || host.endsWith('.linkedin.com'))) {
        linkedin_url = link;
      } else if (!facebook_url && (host === 'facebook.com' || host.endsWith('.facebook.com'))) {
        facebook_url = link;
      } else if (!youtube_url && (host === 'youtube.com' || host.endsWith('.youtube.com'))) {
        youtube_url = link;
      } else if (!tiktok_url && (host === 'tiktok.com' || host.endsWith('.tiktok.com'))) {
        tiktok_url = link;
      } else if (
        !twitter_url &&
        (host === 'x.com' ||
          host.endsWith('.x.com') ||
          host === 'twitter.com' ||
          host.endsWith('.twitter.com'))
      ) {
        twitter_url = link;
      }
    } catch {
      // ignore malformed URL
    }
  }

  return {
    social_links: Array.from(collected).slice(0, 10),
    instagram_url,
    linkedin_url,
    facebook_url,
    youtube_url,
    tiktok_url,
    twitter_url,
  };
}

export function sanitizeNumber(value: unknown, min: number, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const cleaned = typeof value === 'string' ? value.replace(/,/g, '').trim() : value;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  if (num < min || num > max) return null;
  return num;
}

export function sanitizeLeadInput(
  input: ExtensionSyncLeadInput,
  enrichmentCache?: Record<string, WebsiteEnrichmentEntry>
) {
  const business_name = sanitizeString(input.business_name ?? input.name, 200);
  if (!business_name) {
    return null;
  }

  const website = sanitizeSafeUrl(input.website);
  const website_host = extractWebsiteHost(website);
  const cachedEnrichment =
    website_host && enrichmentCache ? enrichmentCache[website_host] : undefined;

  const google_maps_url = sanitizeSafeUrl(input.google_maps_url ?? input.mapsUrl, 1500);
  const maps_url_key = normalizeMapsUrlKey(google_maps_url);

  const { emails, primary_email } = sanitizeEmails(
    input.emails ?? cachedEnrichment?.emails,
    input.publicEmails,
    input.primary_email
  );

  const socials = sanitizeSocialLinks({
    socialLinksInput:
      input.social_links ??
      input.socialLinks ??
      input.socialProfiles ??
      cachedEnrichment?.socialLinks,
    instagram_url: input.instagram_url,
    linkedin_url: input.linkedin_url,
    facebook_url: input.facebook_url,
    youtube_url: input.youtube_url,
    tiktok_url: input.tiktok_url,
    twitter_url: input.twitter_url,
  });

  const website_page_title = sanitizeString(
    input.website_page_title ?? input.websitePageTitle ?? cachedEnrichment?.pageTitle,
    250
  );
  const website_description = sanitizeString(
    input.website_description ??
      input.websiteDescription ??
      cachedEnrichment?.metaDescription,
    1000
  );
  const contact_page_url = sanitizeSafeUrl(
    input.contact_page_url ?? input.contactPageUrl ?? cachedEnrichment?.contactPageUrl,
    1000
  );
  const has_contact_form = Boolean(
    input.has_contact_form ?? input.hasContactForm ?? cachedEnrichment?.hasContactForm
  );
  const website_error = sanitizeString(
    input.website_error ?? cachedEnrichment?.error,
    240
  );

  const rawCheckedAt =
    input.website_checked_at ?? input.websiteCheckedAt ?? cachedEnrichment?.fetchedAt;
  const website_checked_at =
    typeof rawCheckedAt === 'string' && !Number.isNaN(Date.parse(rawCheckedAt))
      ? new Date(rawCheckedAt).toISOString()
      : null;

  const hasEnrichment = Boolean(
    primary_email ||
      socials.social_links.length > 0 ||
      website_page_title ||
      website_description ||
      contact_page_url
  );

  let website_status: WebsiteScrapeStatus = 'pending';
  if (
    typeof input.website_status === 'string' &&
    ALLOWED_WEBSITE_STATUSES.includes(input.website_status)
  ) {
    website_status = input.website_status;
  } else if (cachedEnrichment?.status === 'complete' || hasEnrichment) {
    website_status = 'complete';
  } else if (cachedEnrichment?.status === 'failed' || website_error) {
    website_status = 'failed';
  } else if (!website) {
    website_status = 'no_website';
  }

  const rawScrapedAt = input.scraped_at ?? input.scrapedAt;
  const scraped_at =
    typeof rawScrapedAt === 'string' && !Number.isNaN(Date.parse(rawScrapedAt))
      ? new Date(rawScrapedAt).toISOString()
      : new Date().toISOString();

  return {
    business_name,
    category: sanitizeString(input.category, 140),
    phone: sanitizeString(input.phone, 60),
    website,
    website_host,
    address: sanitizeString(input.address, 400),
    city: sanitizeString(input.city, 120),
    country: sanitizeString(input.country, 120),
    google_maps_url,
    maps_url_key,
    rating: sanitizeNumber(input.rating, 0, 5),
    reviews_count: sanitizeNumber(
      input.reviews_count ?? input.reviewsCount,
      0,
      10_000_000
    ),
    opening_hours: sanitizeString(input.opening_hours ?? input.openingHours, 600),
    description: sanitizeString(input.description, 1500),
    keyword: sanitizeString(input.keyword, 200),
    website_page_title,
    website_description,
    contact_page_url,
    has_contact_form,
    emails,
    primary_email,
    ...socials,
    website_status,
    website_error,
    website_checked_at,
    raw_metadata:
      input.raw_metadata &&
      typeof input.raw_metadata === 'object' &&
      !Array.isArray(input.raw_metadata)
        ? input.raw_metadata
        : null,
    scraped_at,
  };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateExtensionToken(): {
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
} {
  const secretPart = crypto.randomBytes(24).toString('base64url');
  const rawToken = `mlk_${secretPart}`;
  const tokenPrefix = `${rawToken.slice(0, 10)}...`;
  const tokenHash = hashToken(rawToken);
  return { rawToken, tokenPrefix, tokenHash };
}

export function validateDirectusBaseUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function sanitizeLeadIds(raw: unknown, maxCount = 500): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    const normalized = normalizeValidId(item);
    if (normalized) {
      seen.add(normalized);
      if (seen.size >= maxCount) break;
    }
  }
  return Array.from(seen);
}

const ALLOWED_SIGNALS = new Set([
  'all',
  'no_website',
  'low_reputation',
  'missing_socials',
  'verified_email',
  'multi_channel',
]);

const ALLOWED_RATING_FILTERS = new Set(['all', '4.5_plus', '4.0_plus', 'under_4.2']);

const ALLOWED_SORT_KEYS = new Set([
  'newest',
  'score_desc',
  'score_asc',
  'rating_desc',
  'reviews_desc',
  'name_asc',
]);

export function sanitizeSegmentFilters(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  if (typeof obj.search === 'string' && obj.search.trim()) {
    out.search = sanitizeString(obj.search, 120);
  }
  if (obj.campaignId === 'all') {
    out.campaignId = 'all';
  } else {
    const validCampId = normalizeValidId(obj.campaignId);
    if (validCampId) {
      out.campaignId = validCampId;
    }
  }
  if (
    typeof obj.status === 'string' &&
    (obj.status === 'all' || ALLOWED_LEAD_STATUSES.includes(obj.status as LeadStatus))
  ) {
    out.status = obj.status;
  }
  if (typeof obj.signal === 'string' && ALLOWED_SIGNALS.has(obj.signal)) {
    out.signal = obj.signal;
  }
  if (typeof obj.hasEmail === 'boolean' && obj.hasEmail) out.hasEmail = true;
  if (typeof obj.hasWebsite === 'boolean' && obj.hasWebsite) out.hasWebsite = true;
  if (typeof obj.hasPhone === 'boolean' && obj.hasPhone) out.hasPhone = true;
  if (typeof obj.city === 'string' && obj.city.trim()) {
    out.city = sanitizeString(obj.city, 120);
  }
  if (typeof obj.tag === 'string' && obj.tag.trim()) {
    out.tag = sanitizeString(obj.tag, 40);
  }
  if (typeof obj.ratingFilter === 'string' && ALLOWED_RATING_FILTERS.has(obj.ratingFilter)) {
    out.ratingFilter = obj.ratingFilter;
  }
  if (typeof obj.sortBy === 'string' && ALLOWED_SORT_KEYS.has(obj.sortBy)) {
    out.sortBy = obj.sortBy;
  }

  return out;
}

