import type {
  LeadRecord,
  LeadSortKey,
  LeadStatus,
  LeadsPaginationMeta,
  LeadsQueryParams,
  LeadsSummaryMeta,
  OpportunitySignalId,
  PaginatedLeadsResponse,
  RatingRangeFilter,
  SavedSegmentFilters,
} from '../src/types.ts';
import {
  evaluateLeadIntelligence,
  findDuplicateLeadClusters,
  type LeadIntelligence,
  matchesSegmentFilters,
} from '../src/lib/leadIntelligence.ts';
import { ALLOWED_LEAD_STATUSES, normalizeValidId, sanitizeString } from './validation.ts';

export const DEFAULT_LEADS_PAGE_SIZE = 50;
export const MIN_LEADS_PAGE_SIZE = 10;
export const MAX_LEADS_PAGE_SIZE = 100;

const ALLOWED_SIGNALS = new Set<OpportunitySignalId | 'all'>([
  'all',
  'no_website',
  'low_reputation',
  'missing_socials',
  'verified_email',
  'multi_channel',
]);

const ALLOWED_RATING_FILTERS = new Set<RatingRangeFilter>([
  'all',
  '4.5_plus',
  '4.0_plus',
  'under_4.2',
]);

const ALLOWED_SORT_KEYS = new Set<LeadSortKey>([
  'newest',
  'score_desc',
  'score_asc',
  'rating_desc',
  'reviews_desc',
  'name_asc',
]);

export interface NormalizedLeadsQuery {
  page: number;
  pageSize: number;
  campaignId?: string;
  search: string;
  status: LeadStatus | 'all';
  signal: OpportunitySignalId | 'all';
  city: string;
  tag: string;
  ratingFilter: RatingRangeFilter;
  hasEmail: boolean;
  hasWebsite: boolean;
  hasPhone: boolean;
  sortBy: LeadSortKey;
  includeSummary: boolean;
  refresh: boolean;
}

function parseBoolParam(raw: unknown): boolean {
  if (raw === true || raw === '1' || raw === 'true') return true;
  return false;
}

function parsePositiveInt(raw: unknown, fallback: number, min: number, max: number): number {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(num)) return fallback;
  const floored = Math.floor(num);
  if (floored < min) return min;
  if (floored > max) return max;
  return floored;
}

export function parseLeadsQueryParams(
  query: Record<string, unknown>
): NormalizedLeadsQuery {
  const page = parsePositiveInt(query.page, 1, 1, 100_000);
  const pageSize = parsePositiveInt(
    query.page_size ?? query.pageSize ?? query.limit,
    DEFAULT_LEADS_PAGE_SIZE,
    MIN_LEADS_PAGE_SIZE,
    MAX_LEADS_PAGE_SIZE
  );

  const rawCampaign = query.campaign_id ?? query.campaignId;
  const campaignId =
    rawCampaign !== undefined && rawCampaign !== null && rawCampaign !== 'all'
      ? normalizeValidId(rawCampaign) ?? undefined
      : undefined;

  const search = sanitizeString(query.search, 120);

  const rawStatus = typeof query.status === 'string' ? query.status : 'all';
  const status: LeadStatus | 'all' =
    rawStatus !== 'all' && ALLOWED_LEAD_STATUSES.includes(rawStatus as LeadStatus)
      ? (rawStatus as LeadStatus)
      : 'all';

  const rawSignal = typeof query.signal === 'string' ? query.signal : 'all';
  const signal: OpportunitySignalId | 'all' = ALLOWED_SIGNALS.has(
    rawSignal as OpportunitySignalId | 'all'
  )
    ? (rawSignal as OpportunitySignalId | 'all')
    : 'all';

  const rawCity = sanitizeString(query.city, 120);
  const city = rawCity && rawCity !== 'all' ? rawCity : 'all';

  const rawTag = sanitizeString(query.tag, 40);
  const tag = rawTag && rawTag !== 'all' ? rawTag : 'all';

  const rawRating =
    typeof query.rating === 'string'
      ? query.rating
      : typeof query.ratingFilter === 'string'
        ? query.ratingFilter
        : 'all';
  const ratingFilter: RatingRangeFilter = ALLOWED_RATING_FILTERS.has(
    rawRating as RatingRangeFilter
  )
    ? (rawRating as RatingRangeFilter)
    : 'all';

  const rawSort =
    typeof query.sort === 'string'
      ? query.sort
      : typeof query.sortBy === 'string'
        ? query.sortBy
        : 'score_desc';
  const sortBy: LeadSortKey = ALLOWED_SORT_KEYS.has(rawSort as LeadSortKey)
    ? (rawSort as LeadSortKey)
    : 'score_desc';

  const includeSummaryParam = query.include_summary ?? query.includeSummary;
  const includeSummary =
    includeSummaryParam === undefined
      ? true
      : includeSummaryParam !== '0' && includeSummaryParam !== 'false' && includeSummaryParam !== false;

  const refresh = parseBoolParam(query.refresh);

  return {
    page,
    pageSize,
    campaignId,
    search,
    status,
    signal,
    city,
    tag,
    ratingFilter,
    hasEmail: parseBoolParam(query.has_email ?? query.hasEmail),
    hasWebsite: parseBoolParam(query.has_website ?? query.hasWebsite),
    hasPhone: parseBoolParam(query.has_phone ?? query.hasPhone),
    sortBy,
    includeSummary,
    refresh,
  };
}

export interface CachedOwnerLeads {
  leads: LeadRecord[];
  intelligenceById: Map<string, LeadIntelligence>;
  cachedAt: number;
}

const CACHE_TTL_MS = 60_000;
const MAX_CACHED_OWNERS = 40;
const MAX_CACHED_CAMPAIGN_BUCKETS = 80;
const MAX_CACHED_LEADS_PER_OWNER = 50_000;

const ownerLeadsCache = new Map<string, CachedOwnerLeads>();
const inFlightLoads = new Map<string, Promise<CachedOwnerLeads>>();
const ownerCampaignLeadsCache = new Map<string, CachedOwnerLeads>();
const inFlightCampaignLoads = new Map<string, Promise<CachedOwnerLeads>>();

function buildCachedSnapshot(leads: LeadRecord[]): CachedOwnerLeads {
  const capped =
    leads.length > MAX_CACHED_LEADS_PER_OWNER
      ? leads.slice(0, MAX_CACHED_LEADS_PER_OWNER)
      : leads;
  const intelligenceById = new Map<string, LeadIntelligence>();
  for (const lead of capped) {
    intelligenceById.set(lead.id, evaluateLeadIntelligence(lead));
  }
  return {
    leads: capped,
    intelligenceById,
    cachedAt: Date.now(),
  };
}

function storeOwnerCache(ownerId: string, snapshot: CachedOwnerLeads) {
  if (ownerLeadsCache.has(ownerId)) {
    ownerLeadsCache.delete(ownerId);
  }
  ownerLeadsCache.set(ownerId, snapshot);
  while (ownerLeadsCache.size > MAX_CACHED_OWNERS) {
    const oldestKey = ownerLeadsCache.keys().next().value;
    if (oldestKey === undefined) break;
    ownerLeadsCache.delete(oldestKey);
  }
}

export async function getCachedOwnerLeads(
  ownerId: string,
  loader: () => Promise<LeadRecord[]>,
  options: { forceRefresh?: boolean } = {}
): Promise<CachedOwnerLeads> {
  const now = Date.now();
  if (!options.forceRefresh) {
    const existing = ownerLeadsCache.get(ownerId);
    if (existing && now - existing.cachedAt < CACHE_TTL_MS) {
      // Refresh LRU ordering
      ownerLeadsCache.delete(ownerId);
      ownerLeadsCache.set(ownerId, existing);
      return existing;
    }

    const pending = inFlightLoads.get(ownerId);
    if (pending) {
      return pending;
    }
  }

  const loadPromise = loader()
    .then((rows) => {
      const snapshot = buildCachedSnapshot(rows);
      storeOwnerCache(ownerId, snapshot);
      return snapshot;
    })
    .finally(() => {
      if (inFlightLoads.get(ownerId) === loadPromise) {
        inFlightLoads.delete(ownerId);
      }
    });

  inFlightLoads.set(ownerId, loadPromise);
  return loadPromise;
}

function clearOwnerCampaignCaches(ownerId: string) {
  const prefix = `${ownerId}::`;
  for (const key of Array.from(ownerCampaignLeadsCache.keys())) {
    if (key.startsWith(prefix)) {
      ownerCampaignLeadsCache.delete(key);
    }
  }
}

function storeOwnerCampaignCache(cacheKey: string, snapshot: CachedOwnerLeads) {
  if (ownerCampaignLeadsCache.has(cacheKey)) {
    ownerCampaignLeadsCache.delete(cacheKey);
  }
  ownerCampaignLeadsCache.set(cacheKey, snapshot);
  while (ownerCampaignLeadsCache.size > MAX_CACHED_CAMPAIGN_BUCKETS) {
    const oldestKey = ownerCampaignLeadsCache.keys().next().value;
    if (oldestKey === undefined) break;
    ownerCampaignLeadsCache.delete(oldestKey);
  }
}

export async function getCachedOwnerCampaignLeads(
  ownerId: string,
  campaignId: string,
  loader: () => Promise<LeadRecord[]>,
  options: { forceRefresh?: boolean } = {}
): Promise<CachedOwnerLeads> {
  const cacheKey = `${ownerId}::${campaignId.toLowerCase()}`;
  const now = Date.now();

  if (!options.forceRefresh) {
    const existing = ownerCampaignLeadsCache.get(cacheKey);
    if (existing && now - existing.cachedAt < CACHE_TTL_MS) {
      ownerCampaignLeadsCache.delete(cacheKey);
      ownerCampaignLeadsCache.set(cacheKey, existing);
      return existing;
    }

    const pending = inFlightCampaignLoads.get(cacheKey);
    if (pending) {
      return pending;
    }
  }

  const loadPromise = loader()
    .then((rows) => {
      const snapshot = buildCachedSnapshot(rows);
      storeOwnerCampaignCache(cacheKey, snapshot);
      return snapshot;
    })
    .finally(() => {
      if (inFlightCampaignLoads.get(cacheKey) === loadPromise) {
        inFlightCampaignLoads.delete(cacheKey);
      }
    });

  inFlightCampaignLoads.set(cacheKey, loadPromise);
  return loadPromise;
}

export function invalidateOwnerLeadsCache(ownerId: string) {
  ownerLeadsCache.delete(ownerId);
  clearOwnerCampaignCaches(ownerId);
}

export function upsertLeadsInOwnerCache(ownerId: string, updatedRows: LeadRecord[]) {
  clearOwnerCampaignCaches(ownerId);
  if (updatedRows.length === 0) return;
  const existing = ownerLeadsCache.get(ownerId);
  if (!existing) return;

  const byId = new Map(updatedRows.map((row) => [row.id, row]));
  const nextLeads: LeadRecord[] = [];
  const seen = new Set<string>();

  for (const row of existing.leads) {
    const replacement = byId.get(row.id);
    if (replacement) {
      nextLeads.push(replacement);
      existing.intelligenceById.set(replacement.id, evaluateLeadIntelligence(replacement));
      seen.add(replacement.id);
    } else {
      nextLeads.push(row);
    }
  }

  // Prepend newly created rows not previously in cache
  const newlyCreated: LeadRecord[] = [];
  for (const row of updatedRows) {
    if (!seen.has(row.id)) {
      newlyCreated.push(row);
      existing.intelligenceById.set(row.id, evaluateLeadIntelligence(row));
    }
  }

  existing.leads = newlyCreated.length > 0 ? [...newlyCreated, ...nextLeads] : nextLeads;
  existing.cachedAt = Date.now();
}

export function removeLeadsFromOwnerCache(ownerId: string, leadIds: string[]) {
  clearOwnerCampaignCaches(ownerId);
  if (leadIds.length === 0) return;
  const existing = ownerLeadsCache.get(ownerId);
  if (!existing) return;

  const removeSet = new Set(leadIds);
  existing.leads = existing.leads.filter((lead) => !removeSet.has(lead.id));
  for (const id of removeSet) {
    existing.intelligenceById.delete(id);
  }
  existing.cachedAt = Date.now();
}

export function computeLeadsSummary(
  scopedLeads: LeadRecord[],
  intelligenceById: Map<string, LeadIntelligence>
): LeadsSummaryMeta {
  const total = scopedLeads.length;
  let withEmail = 0;
  let highScore = 0;
  let scoreSum = 0;
  const signalCounts: Record<OpportunitySignalId, number> = {
    no_website: 0,
    low_reputation: 0,
    missing_socials: 0,
    verified_email: 0,
    multi_channel: 0,
  };
  const citySet = new Set<string>();
  const tagSet = new Set<string>();

  for (const lead of scopedLeads) {
    const intel = intelligenceById.get(lead.id) ?? evaluateLeadIntelligence(lead);
    scoreSum += intel.score;
    if (intel.score >= 70) highScore += 1;
    if (lead.primary_email) withEmail += 1;
    for (const sig of intel.signals) {
      signalCounts[sig] += 1;
    }
    if (lead.city && lead.city.trim()) {
      citySet.add(lead.city.trim());
    }
    if (Array.isArray(lead.tags)) {
      for (const tg of lead.tags) {
        if (tg && tg.trim()) tagSet.add(tg.trim());
      }
    }
  }

  const clusters = findDuplicateLeadClusters(scopedLeads);
  const duplicateExtraCount = clusters.reduce((sum, cluster) => sum + (cluster.length - 1), 0);

  return {
    total,
    withEmail,
    emailRate: total > 0 ? Math.round((withEmail / total) * 100) : 0,
    highScore,
    avgScore: total > 0 ? Math.round(scoreSum / total) : 0,
    signalCounts,
    duplicateClusterCount: clusters.length,
    duplicateExtraCount,
    cities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
    tags: Array.from(tagSet).sort((a, b) => a.localeCompare(b)),
  };
}

export function filterAndSortLeads(
  scopedLeads: LeadRecord[],
  intelligenceById: Map<string, LeadIntelligence>,
  filters: SavedSegmentFilters,
  sortBy: LeadSortKey
): LeadRecord[] {
  const matched = scopedLeads.filter((lead) => {
    const intel = intelligenceById.get(lead.id) ?? evaluateLeadIntelligence(lead);
    return matchesSegmentFilters(lead, intel, filters);
  });

  const sorted = [...matched];
  sorted.sort((a, b) => {
    const intelA = intelligenceById.get(a.id) ?? evaluateLeadIntelligence(a);
    const intelB = intelligenceById.get(b.id) ?? evaluateLeadIntelligence(b);

    if (sortBy === 'score_desc') {
      if (intelB.score !== intelA.score) return intelB.score - intelA.score;
      return (b.reviews_count ?? 0) - (a.reviews_count ?? 0);
    }
    if (sortBy === 'score_asc') {
      if (intelA.score !== intelB.score) return intelA.score - intelB.score;
      return a.business_name.localeCompare(b.business_name);
    }
    if (sortBy === 'rating_desc') {
      const ra = a.rating ?? -1;
      const rb = b.rating ?? -1;
      if (rb !== ra) return rb - ra;
      return (b.reviews_count ?? 0) - (a.reviews_count ?? 0);
    }
    if (sortBy === 'reviews_desc') {
      return (b.reviews_count ?? -1) - (a.reviews_count ?? -1);
    }
    if (sortBy === 'name_asc') {
      return a.business_name.localeCompare(b.business_name);
    }
    // newest
    const ta = Date.parse(a.date_created || a.scraped_at || '') || 0;
    const tb = Date.parse(b.date_created || b.scraped_at || '') || 0;
    return tb - ta;
  });

  return sorted;
}

export function extractComparableId(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? extractComparableId(value[0]) : null;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['id', 'key', 'value', 'uuid', 'campaign_id']) {
      if (key in obj && obj[key] !== undefined && obj[key] !== null) {
        const extracted = extractComparableId(obj[key]);
        if (extracted) return extracted;
      }
    }
  }
  return null;
}

export function matchesCampaignId(leadCampaignId: unknown, targetCampaignId: string): boolean {
  const actual = extractComparableId(leadCampaignId);
  if (!actual) return false;
  return actual.toLowerCase() === targetCampaignId.trim().toLowerCase();
}

export function executeLeadsQuery(
  snapshot: CachedOwnerLeads,
  params: NormalizedLeadsQuery,
  options: { skipCampaignFilter?: boolean } = {}
): PaginatedLeadsResponse {
  const scopedLeads =
    params.campaignId && !options.skipCampaignFilter
      ? snapshot.leads.filter((lead) => matchesCampaignId(lead.campaign_id, params.campaignId!))
      : snapshot.leads;

  const filters: SavedSegmentFilters = {
    search: params.search || undefined,
    campaignId: params.campaignId,
    status: params.status !== 'all' ? params.status : undefined,
    signal: params.signal !== 'all' ? params.signal : undefined,
    hasEmail: params.hasEmail || undefined,
    hasWebsite: params.hasWebsite || undefined,
    hasPhone: params.hasPhone || undefined,
    city: params.city !== 'all' ? params.city : undefined,
    tag: params.tag !== 'all' ? params.tag : undefined,
    ratingFilter: params.ratingFilter !== 'all' ? params.ratingFilter : undefined,
    sortBy: params.sortBy,
  };

  const sorted = filterAndSortLeads(
    scopedLeads,
    snapshot.intelligenceById,
    filters,
    params.sortBy
  );

  const totalItems = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / params.pageSize));
  const safePage = Math.min(Math.max(1, params.page), totalPages);
  const startIdx = (safePage - 1) * params.pageSize;
  const pageData = sorted.slice(startIdx, startIdx + params.pageSize);

  const pagination: LeadsPaginationMeta = {
    page: safePage,
    pageSize: params.pageSize,
    totalItems,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPrevPage: safePage > 1,
  };

  const response: PaginatedLeadsResponse = {
    data: pageData,
    pagination,
  };

  if (params.includeSummary) {
    response.summary = computeLeadsSummary(scopedLeads, snapshot.intelligenceById);
  }

  return response;
}

export type { LeadsQueryParams };
