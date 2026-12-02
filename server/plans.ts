import type {
  AccountUsageSummary,
  LeadRecord,
  PlanLimits,
  PlanTier,
} from '../src/types.ts';
import {
  evaluateLeadIntelligence,
  OPPORTUNITY_SIGNALS,
} from '../src/lib/leadIntelligence.ts';

export const PLAN_CATALOG: Record<PlanTier, PlanLimits> = {
  free: {
    plan: 'free',
    label: 'Free',
    monthlyLeads: 100,
    maxCampaigns: 5,
    maxActiveTokens: 1,
    maxSavedSegments: 3,
    maxExportRows: 300,
  },
  pro: {
    plan: 'pro',
    label: 'Pro',
    monthlyLeads: 2500,
    maxCampaigns: 50,
    maxActiveTokens: 3,
    maxSavedSegments: 25,
    maxExportRows: null,
  },
  agency: {
    plan: 'agency',
    label: 'Agency',
    monthlyLeads: 25000,
    maxCampaigns: 500,
    maxActiveTokens: 10,
    maxSavedSegments: 100,
    maxExportRows: null,
  },
};

export function normalizePlanTier(raw: unknown): PlanTier {
  if (typeof raw !== 'string') return 'free';
  const lowered = raw.trim().toLowerCase();
  if (
    lowered === 'pro' ||
    lowered === 'paid' ||
    lowered === 'starter' ||
    lowered === 'plus' ||
    lowered === 'premium' ||
    lowered === 'business' ||
    lowered === 'vip'
  ) {
    return 'pro';
  }
  if (
    lowered === 'agency' ||
    lowered === 'enterprise' ||
    lowered === 'team' ||
    lowered === 'unlimited'
  ) {
    return 'agency';
  }
  return 'free';
}

export function getPlanLimits(
  rawPlan: unknown,
  monthlyLeadLimitOverride?: number | null
): PlanLimits {
  const tier = normalizePlanTier(rawPlan);
  const base = PLAN_CATALOG[tier];
  if (
    typeof monthlyLeadLimitOverride === 'number' &&
    Number.isFinite(monthlyLeadLimitOverride) &&
    monthlyLeadLimitOverride > 0
  ) {
    return {
      ...base,
      monthlyLeads: Math.floor(monthlyLeadLimitOverride),
    };
  }
  return { ...base };
}

export function getMonthWindow(): { startIso: string; nextResetIso: string; startMs: number } {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0));
  return {
    startIso: start.toISOString(),
    nextResetIso: next.toISOString(),
    startMs: start.getTime(),
  };
}

export function isExtensionOriginPinned(): boolean {
  return false;
}

export function buildAccountUsageSummary(params: {
  plan: unknown;
  monthlyLeadLimitOverride?: number | null;
  leadsThisMonth: number;
  totalLeads: number;
  campaignsCount: number;
  activeTokens: number;
  savedViewsCount: number;
}): AccountUsageSummary {
  const limits = getPlanLimits(params.plan, params.monthlyLeadLimitOverride);
  const { nextResetIso } = getMonthWindow();
  const leadsThisMonth = Math.max(0, Math.floor(params.leadsThisMonth));
  const remaining = Math.max(0, limits.monthlyLeads - leadsThisMonth);

  return {
    plan: limits.plan,
    plan_label: limits.label,
    limits,
    leads_this_month: leadsThisMonth,
    remaining_leads_this_month: remaining,
    total_leads: Math.max(0, Math.floor(params.totalLeads)),
    campaigns_count: Math.max(0, Math.floor(params.campaignsCount)),
    active_tokens: Math.max(0, Math.floor(params.activeTokens)),
    saved_views_count: Math.max(0, Math.floor(params.savedViewsCount)),
    month_resets_at: nextResetIso,
    extension_origin_pinned: isExtensionOriginPinned(),
  };
}

export function createQuotaError(message: string, status = 402): Error & { status: number } {
  const err = new Error(message) as Error & { status: number };
  err.status = status;
  return err;
}

// Lightweight in-memory sliding-window rate limiter with bounded map cleanup
const rateBuckets = new Map<string, number[]>();
let lastCleanupAt = Date.now();

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (now - lastCleanupAt > 60_000 || rateBuckets.size > 5000) {
    lastCleanupAt = now;
    for (const [key, timestamps] of rateBuckets.entries()) {
      const fresh = timestamps.filter((t) => t > now - 15 * 60_000);
      if (fresh.length === 0) rateBuckets.delete(key);
      else rateBuckets.set(key, fresh);
    }
  }

  const existing = rateBuckets.get(bucketKey) || [];
  const active = existing.filter((t) => t > cutoff);

  if (active.length >= maxRequests) {
    const oldest = active[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(bucketKey, active);
    return { allowed: false, retryAfterSeconds };
  }

  active.push(now);
  rateBuckets.set(bucketKey, active);
  return { allowed: true, retryAfterSeconds: 0 };
}

const LEAD_STATUS_LABELS: Record<string, string> = {
  new: 'New',
  qualified: 'Qualified',
  contacted: 'Contacted',
  replied: 'Replied',
  won: 'Won',
  archived: 'Archived',
};

function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  // Guard against spreadsheet CSV formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildServerLeadsCsv(leads: LeadRecord[]): string {
  const headers = [
    'Business Name',
    'Lead Score',
    'Opportunity Signals',
    'Category',
    'Phone Number',
    'Website',
    'Contact Page URL',
    'Has Contact Form',
    'Address',
    'City',
    'Country',
    'Rating',
    'Reviews Count',
    'Opening Hours',
    'Google Maps Description',
    'Website Page Title',
    'Website Description',
    'Primary Email',
    'Public Emails',
    'Social Profiles',
    'Instagram',
    'LinkedIn',
    'Facebook',
    'YouTube',
    'TikTok',
    'X / Twitter',
    'Website Checked At',
    'Google Maps URL',
    'Keyword',
    'CRM Status',
    'Tags',
    'Notes',
    'Scraped At',
  ];

  const rows = leads.map((lead) => {
    const intel = evaluateLeadIntelligence(lead);
    const signalLabels = intel.signals
      .map((sig) => OPPORTUNITY_SIGNALS[sig]?.label || sig)
      .join('; ');
    return [
      lead.business_name,
      intel.score,
      signalLabels,
      lead.category,
      lead.phone,
      lead.website,
      lead.contact_page_url || '',
      lead.has_contact_form ? 'Yes' : 'No',
      lead.address,
      lead.city,
      lead.country,
      lead.rating ?? '',
      lead.reviews_count ?? '',
      lead.opening_hours,
      lead.description,
      lead.website_page_title,
      lead.website_description,
      lead.primary_email,
      (lead.emails || []).join('; '),
      (lead.social_links || []).join('; '),
      lead.instagram_url,
      lead.linkedin_url,
      lead.facebook_url,
      lead.youtube_url,
      lead.tiktok_url,
      lead.twitter_url,
      lead.website_checked_at ?? '',
      lead.google_maps_url,
      lead.keyword,
      LEAD_STATUS_LABELS[lead.lead_status] || lead.lead_status,
      (lead.tags || []).join('; '),
      lead.notes,
      lead.scraped_at,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}
