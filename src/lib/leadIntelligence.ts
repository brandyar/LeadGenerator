import type { LeadRecord, LeadStatus, OpportunitySignalId, SavedSegmentFilters } from '../types.ts';

export interface OpportunitySignalMeta {
  id: OpportunitySignalId;
  label: string;
  shortLabel: string;
  description: string;
  toneClass: string;
}

export const OPPORTUNITY_SIGNALS: Record<OpportunitySignalId, OpportunitySignalMeta> = {
  no_website: {
    id: 'no_website',
    label: 'No Website',
    shortLabel: 'No Website',
    description: 'High-intent prospect for web design & digital presence outreach.',
    toneClass: 'text-amber-700',
  },
  low_reputation: {
    id: 'low_reputation',
    label: 'Low Rating / Few Reviews',
    shortLabel: 'Review Gap',
    description: 'Below 4.2 stars or under 25 reviews — strong reputation & local SEO opportunity.',
    toneClass: 'text-rose-700',
  },
  missing_socials: {
    id: 'missing_socials',
    label: 'Website, No Socials',
    shortLabel: 'No Socials',
    description: 'Has an official website but no detected social media profiles.',
    toneClass: 'text-indigo-700',
  },
  verified_email: {
    id: 'verified_email',
    label: 'Public Email',
    shortLabel: 'Email Ready',
    description: 'Public business email address extracted from official website.',
    toneClass: 'text-emerald-700',
  },
  multi_channel: {
    id: 'multi_channel',
    label: 'Multi-Channel',
    shortLabel: 'Multi-Channel',
    description: 'Contactable across 2 or more direct channels (phone, email, socials).',
    toneClass: 'text-blue-700',
  },
};

export interface ScoreBreakdownItem {
  label: string;
  points: number;
}

export interface LeadIntelligence {
  score: number;
  tier: 'high' | 'medium' | 'low';
  signals: OpportunitySignalId[];
  breakdown: ScoreBreakdownItem[];
}

const GENERIC_WEBSITE_HOSTS = new Set([
  'facebook.com',
  'www.facebook.com',
  'm.facebook.com',
  'instagram.com',
  'www.instagram.com',
  'linkedin.com',
  'www.linkedin.com',
  'linktr.ee',
  'beacons.ai',
  'wa.me',
  't.me',
  'twitter.com',
  'x.com',
  'youtube.com',
  'www.youtube.com',
  'tiktok.com',
  'www.tiktok.com',
  'google.com',
  'www.google.com',
  'business.site',
]);

export function countLeadSocials(lead: Pick<
  LeadRecord,
  | 'social_links'
  | 'instagram_url'
  | 'linkedin_url'
  | 'facebook_url'
  | 'youtube_url'
  | 'tiktok_url'
  | 'twitter_url'
>): number {
  const unique = new Set<string>();
  const add = (val?: string) => {
    if (typeof val === 'string' && val.trim()) unique.add(val.trim().toLowerCase());
  };
  if (Array.isArray(lead.social_links)) {
    for (const s of lead.social_links) add(s);
  }
  add(lead.instagram_url);
  add(lead.linkedin_url);
  add(lead.facebook_url);
  add(lead.youtube_url);
  add(lead.tiktok_url);
  add(lead.twitter_url);
  return unique.size;
}

export function evaluateLeadIntelligence(lead: LeadRecord): LeadIntelligence {
  const breakdown: ScoreBreakdownItem[] = [];
  const signals: OpportunitySignalId[] = [];

  const hasWebsite = Boolean(lead.website && lead.website.trim() && lead.website_status !== 'no_website');
  const hasPhone = Boolean(lead.phone && lead.phone.trim());
  const hasEmail = Boolean(lead.primary_email && lead.primary_email.trim());
  const socialCount = countLeadSocials(lead);
  const channels = (hasPhone ? 1 : 0) + (hasEmail ? 1 : 0) + (socialCount > 0 ? 1 : 0);

  // Reachability & Contact Depth (up to 55 pts)
  if (hasEmail) {
    breakdown.push({ label: 'Public email extracted', points: 25 });
    signals.push('verified_email');
  }
  if (hasPhone) {
    breakdown.push({ label: 'Direct phone number', points: 15 });
  }
  if (socialCount >= 2) {
    breakdown.push({ label: `${socialCount} active social profiles`, points: 15 });
  } else if (socialCount === 1) {
    breakdown.push({ label: '1 active social profile', points: 10 });
  }
  if (channels >= 2) {
    signals.push('multi_channel');
  }

  // Digital Presence & Opportunity Gaps (up to 20 pts)
  if (hasWebsite) {
    breakdown.push({ label: 'Official website listed', points: 10 });
    if (socialCount === 0) {
      signals.push('missing_socials');
      breakdown.push({ label: 'Social growth opportunity', points: 5 });
    }
  } else {
    signals.push('no_website');
    if (hasPhone) {
      breakdown.push({ label: 'Web design opportunity (no website)', points: 15 });
    }
  }

  // Market Traction & Reputation (up to 25 pts)
  const rating = typeof lead.rating === 'number' && Number.isFinite(lead.rating) ? lead.rating : null;
  const reviews =
    typeof lead.reviews_count === 'number' && Number.isFinite(lead.reviews_count)
      ? lead.reviews_count
      : null;

  if (reviews !== null) {
    if (reviews >= 50) {
      breakdown.push({ label: 'Established volume (50+ reviews)', points: 15 });
    } else if (reviews >= 15) {
      breakdown.push({ label: 'Active customer base (15–49 reviews)', points: 10 });
    } else if (reviews >= 1) {
      breakdown.push({ label: 'Growing listing (<15 reviews)', points: 5 });
    }
  }

  if (rating !== null) {
    if (rating >= 4.5) {
      breakdown.push({ label: 'Strong rating (4.5+)', points: 10 });
    } else if (rating >= 4.0) {
      breakdown.push({ label: 'Solid rating (4.0–4.4)', points: 5 });
    }
  }

  if ((rating !== null && rating < 4.2) || (reviews !== null && reviews < 25)) {
    signals.push('low_reputation');
  }

  const rawScore = breakdown.reduce((sum, item) => sum + item.points, 0);
  const score = Math.max(0, Math.min(100, rawScore));
  const tier: LeadIntelligence['tier'] =
    score >= 70 ? 'high' : score >= 40 ? 'medium' : 'low';

  return { score, tier, signals, breakdown };
}

export function normalizePhoneKey(phone: string | null | undefined): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 7) return '';
  // Compare last 9 digits when international prefix varies (+39 02... vs 02...)
  return digits.length > 9 ? digits.slice(-9) : digits;
}

export function normalizeHostKey(host: string | null | undefined): string {
  if (!host) return '';
  const clean = host.trim().toLowerCase().replace(/^www\./, '');
  if (!clean || !clean.includes('.')) return '';
  if (GENERIC_WEBSITE_HOSTS.has(clean) || GENERIC_WEBSITE_HOSTS.has(`www.${clean}`)) {
    return '';
  }
  return clean;
}

export function getLeadDedupeKeys(lead: Pick<LeadRecord, 'maps_url_key' | 'phone' | 'website_host'>): string[] {
  const keys: string[] = [];
  if (lead.maps_url_key && lead.maps_url_key.trim()) {
    keys.push(`maps:${lead.maps_url_key.trim().toLowerCase()}`);
  }
  const phoneKey = normalizePhoneKey(lead.phone);
  if (phoneKey) {
    keys.push(`phone:${phoneKey}`);
  }
  const hostKey = normalizeHostKey(lead.website_host);
  if (hostKey) {
    keys.push(`host:${hostKey}`);
  }
  return keys;
}

const STATUS_PRIORITY: Record<LeadStatus, number> = {
  archived: 0,
  new: 1,
  qualified: 2,
  contacted: 3,
  replied: 4,
  won: 5,
};

/**
 * Non-destructive smart merge of incoming scrape/enrichment fields into an existing lead.
 * Preserves user-authored CRM status, tags, and notes, and avoids wiping existing
 * emails/socials/metadata with blank fields from an unenriched re-sync.
 */
export function mergeLeadDataNonDestructive(
  existing: LeadRecord,
  incoming: Partial<LeadRecord>,
  options: { preserveCampaignId?: boolean; mergeCrmFields?: boolean } = {}
): Partial<LeadRecord> {
  const mergedEmails = Array.from(
    new Set([
      ...(Array.isArray(existing.emails) ? existing.emails : []),
      ...(Array.isArray(incoming.emails) ? incoming.emails : []),
      ...(existing.primary_email ? [existing.primary_email] : []),
      ...(incoming.primary_email ? [incoming.primary_email] : []),
    ].filter(Boolean))
  ).slice(0, 10);

  const mergedSocials = Array.from(
    new Set([
      ...(Array.isArray(existing.social_links) ? existing.social_links : []),
      ...(Array.isArray(incoming.social_links) ? incoming.social_links : []),
    ].filter(Boolean))
  ).slice(0, 10);

  const pickNonEmpty = (a?: string, b?: string) => (a && a.trim() ? a : b || '');

  const existingHasCompleteSite = existing.website_status === 'complete';
  const incomingHasCompleteSite = incoming.website_status === 'complete';
  const resolvedWebsiteStatus = incomingHasCompleteSite
    ? 'complete'
    : existingHasCompleteSite
      ? 'complete'
      : incoming.website_status || existing.website_status;

  const existingRating = existing.rating ?? null;
  const incomingRating = incoming.rating ?? null;
  const existingReviews = existing.reviews_count ?? null;
  const incomingReviews = incoming.reviews_count ?? null;

  const merged: Partial<LeadRecord> = {
    business_name: pickNonEmpty(incoming.business_name, existing.business_name),
    category: pickNonEmpty(incoming.category, existing.category),
    phone: pickNonEmpty(existing.phone, incoming.phone),
    website: pickNonEmpty(existing.website, incoming.website),
    website_host: pickNonEmpty(existing.website_host, incoming.website_host),
    address: pickNonEmpty(incoming.address, existing.address),
    city: pickNonEmpty(incoming.city, existing.city),
    country: pickNonEmpty(incoming.country, existing.country),
    google_maps_url: pickNonEmpty(existing.google_maps_url, incoming.google_maps_url),
    maps_url_key: pickNonEmpty(existing.maps_url_key, incoming.maps_url_key),
    rating: incomingRating !== null ? incomingRating : existingRating,
    reviews_count:
      incomingReviews !== null && existingReviews !== null
        ? Math.max(incomingReviews, existingReviews)
        : incomingReviews !== null
          ? incomingReviews
          : existingReviews,
    opening_hours: pickNonEmpty(incoming.opening_hours, existing.opening_hours),
    description: pickNonEmpty(incoming.description, existing.description),
    keyword: pickNonEmpty(existing.keyword, incoming.keyword),
    website_page_title: pickNonEmpty(incoming.website_page_title, existing.website_page_title),
    website_description: pickNonEmpty(incoming.website_description, existing.website_description),
    contact_page_url:
      incoming.has_contact_form && incoming.contact_page_url?.trim()
        ? incoming.contact_page_url
        : pickNonEmpty(existing.contact_page_url, incoming.contact_page_url),
    has_contact_form: Boolean(existing.has_contact_form || incoming.has_contact_form),
    emails: mergedEmails,
    primary_email: existing.primary_email || incoming.primary_email || mergedEmails[0] || '',
    social_links: mergedSocials,
    instagram_url: pickNonEmpty(existing.instagram_url, incoming.instagram_url),
    linkedin_url: pickNonEmpty(existing.linkedin_url, incoming.linkedin_url),
    facebook_url: pickNonEmpty(existing.facebook_url, incoming.facebook_url),
    youtube_url: pickNonEmpty(existing.youtube_url, incoming.youtube_url),
    tiktok_url: pickNonEmpty(existing.tiktok_url, incoming.tiktok_url),
    twitter_url: pickNonEmpty(existing.twitter_url, incoming.twitter_url),
    website_status: resolvedWebsiteStatus,
    website_error:
      resolvedWebsiteStatus === 'complete'
        ? ''
        : pickNonEmpty(incoming.website_error, existing.website_error),
    website_checked_at: incoming.website_checked_at || existing.website_checked_at || null,
    scraped_at: incoming.scraped_at || existing.scraped_at,
  };

  if (!options.preserveCampaignId && incoming.campaign_id) {
    merged.campaign_id = existing.campaign_id || incoming.campaign_id;
  }

  if (options.mergeCrmFields) {
    const existingStatus = existing.lead_status || 'new';
    const incomingStatus = incoming.lead_status || 'new';
    merged.lead_status =
      (STATUS_PRIORITY[incomingStatus] ?? 0) > (STATUS_PRIORITY[existingStatus] ?? 0)
        ? incomingStatus
        : existingStatus;

    merged.tags = Array.from(
      new Set([
        ...(Array.isArray(existing.tags) ? existing.tags : []),
        ...(Array.isArray(incoming.tags) ? incoming.tags : []),
      ].filter(Boolean))
    ).slice(0, 15);

    const existingNotes = (existing.notes || '').trim();
    const incomingNotes = (incoming.notes || '').trim();
    if (existingNotes && incomingNotes && existingNotes !== incomingNotes) {
      merged.notes = `${existingNotes}\n---\n${incomingNotes}`.slice(0, 2000);
    } else {
      merged.notes = existingNotes || incomingNotes;
    }
  }

  return merged;
}

/**
 * Finds cross-campaign duplicate clusters among a user's leads using union-find
 * over maps_url_key, normalized phone digits, and non-generic website_host.
 */
export function findDuplicateLeadClusters(leads: LeadRecord[]): LeadRecord[][] {
  if (leads.length < 2) return [];

  const parent = leads.map((_, idx) => idx);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const keyToFirstIndex = new Map<string, number>();
  leads.forEach((lead, idx) => {
    const keys = getLeadDedupeKeys(lead);
    for (const key of keys) {
      const first = keyToFirstIndex.get(key);
      if (first !== undefined) {
        union(first, idx);
      } else {
        keyToFirstIndex.set(key, idx);
      }
    }
  });

  const clustersMap = new Map<number, LeadRecord[]>();
  leads.forEach((lead, idx) => {
    const root = find(idx);
    const list = clustersMap.get(root);
    if (list) list.push(lead);
    else clustersMap.set(root, [lead]);
  });

  const duplicates: LeadRecord[][] = [];
  for (const cluster of clustersMap.values()) {
    if (cluster.length > 1) {
      // Pick best primary record first: furthest CRM stage, then notes/tags, then highest score
      cluster.sort((a, b) => {
        const statusDiff =
          (STATUS_PRIORITY[b.lead_status] ?? 0) - (STATUS_PRIORITY[a.lead_status] ?? 0);
        if (statusDiff !== 0) return statusDiff;
        const notesDiff = (b.notes ? 1 : 0) - (a.notes ? 1 : 0);
        if (notesDiff !== 0) return notesDiff;
        return evaluateLeadIntelligence(b).score - evaluateLeadIntelligence(a).score;
      });
      duplicates.push(cluster);
    }
  }

  return duplicates;
}

export function matchesSegmentFilters(
  lead: LeadRecord,
  intel: LeadIntelligence,
  filters: SavedSegmentFilters
): boolean {
  if (filters.status && filters.status !== 'all' && lead.lead_status !== filters.status) {
    return false;
  }
  if (filters.signal && filters.signal !== 'all' && !intel.signals.includes(filters.signal)) {
    return false;
  }
  if (filters.hasEmail && !lead.primary_email) {
    return false;
  }
  if (filters.hasWebsite && (!lead.website || lead.website_status === 'no_website')) {
    return false;
  }
  if (filters.hasPhone && !lead.phone) {
    return false;
  }
  if (filters.city && filters.city !== 'all') {
    if ((lead.city || '').trim().toLowerCase() !== filters.city.trim().toLowerCase()) {
      return false;
    }
  }
  if (filters.ratingFilter && filters.ratingFilter !== 'all') {
    const r = lead.rating;
    if (filters.ratingFilter === '4.5_plus' && (r === null || r < 4.5)) return false;
    if (filters.ratingFilter === '4.0_plus' && (r === null || r < 4.0)) return false;
    if (filters.ratingFilter === 'under_4.2' && (r === null || r >= 4.2)) return false;
  }
  if (filters.tag && filters.tag !== 'all') {
    const targetTag = filters.tag.trim().toLowerCase();
    const hasTag = (lead.tags || []).some((t) => t.trim().toLowerCase() === targetTag);
    if (!hasTag) return false;
  }
  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLowerCase();
    const hit =
      (lead.business_name || '').toLowerCase().includes(q) ||
      (lead.category || '').toLowerCase().includes(q) ||
      (lead.primary_email || '').toLowerCase().includes(q) ||
      (lead.phone || '').toLowerCase().includes(q) ||
      (lead.city || '').toLowerCase().includes(q) ||
      (lead.country || '').toLowerCase().includes(q) ||
      (lead.keyword || '').toLowerCase().includes(q) ||
      (lead.website || '').toLowerCase().includes(q) ||
      (lead.contact_page_url || '').toLowerCase().includes(q) ||
      (lead.tags || []).some((t) => (t || '').toLowerCase().includes(q));
    if (!hit) return false;
  }
  return true;
}
