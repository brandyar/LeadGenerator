import crypto from 'crypto';
import type {
  AccountUsageSummary,
  CloudUser,
  ExtensionEntitlements,
  ExtensionTokenRecord,
  LeadRecord,
  LeadStatus,
  PlanTier,
  SavedSegmentFilters,
  SavedSegmentRecord,
  ScrapeCampaign,
  SyncLogRecord,
} from '../src/types.ts';
import {
  findDuplicateLeadClusters,
  getLeadDedupeKeys,
  mergeLeadDataNonDestructive,
  normalizeHostKey,
} from '../src/lib/leadIntelligence.ts';
import {
  buildAccountUsageSummary,
  createQuotaError,
  getMonthWindow,
  normalizePlanTier,
} from './plans.ts';
import { isValidId, normalizeValidId, validateDirectusBaseUrl } from './validation.ts';

function toSafeString(val: unknown, fallback = ''): string {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return fallback;
}

function toSafeNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '') {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function toSafeIsoOrNull(val: unknown): string | null {
  if (typeof val === 'string' && val.trim() !== '') return val;
  return null;
}

function normalizeTokenRecord(
  raw: unknown,
  fallback?: Partial<ExtensionTokenRecord>
): ExtensionTokenRecord {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const ownerVal = obj.owner_id;
  const ownerId =
    typeof ownerVal === 'string'
      ? ownerVal
      : ownerVal && typeof ownerVal === 'object' && 'id' in ownerVal
        ? toSafeString((ownerVal as { id?: unknown }).id, fallback?.owner_id || '')
        : fallback?.owner_id || '';

  return {
    id: toSafeString(obj.id, fallback?.id || crypto.randomUUID()),
    owner_id: ownerId,
    label: toSafeString(obj.label, fallback?.label || 'Chrome Extension'),
    token_prefix: toSafeString(obj.token_prefix, fallback?.token_prefix || 'mlk_••••'),
    is_active:
      typeof obj.is_active === 'boolean'
        ? obj.is_active
        : fallback?.is_active ?? true,
    last_used_at: toSafeIsoOrNull(obj.last_used_at) ?? fallback?.last_used_at ?? null,
    total_synced: toSafeNumber(obj.total_synced, fallback?.total_synced ?? 0),
    date_created:
      toSafeIsoOrNull(obj.date_created) ??
      fallback?.date_created ??
      new Date().toISOString(),
  };
}

function normalizeSyncLogRecord(raw: unknown): SyncLogRecord {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    id: toSafeString(obj.id, crypto.randomUUID()),
    owner_id: toSafeString(obj.owner_id, ''),
    campaign_id: toSafeIsoOrNull(obj.campaign_id),
    token_id: toSafeIsoOrNull(obj.token_id),
    received_count: toSafeNumber(obj.received_count, 0),
    inserted_count: toSafeNumber(obj.inserted_count, 0),
    updated_count: toSafeNumber(obj.updated_count, 0),
    extension_version: toSafeString(obj.extension_version, '1.0.0'),
    date_created: toSafeIsoOrNull(obj.date_created) ?? new Date().toISOString(),
  };
}

function getConfig() {
  const baseUrl = validateDirectusBaseUrl(process.env.DIRECTUS_URL);
  const adminToken = (process.env.DIRECTUS_ADMIN_TOKEN || '').trim();
  const defaultRoleId = (process.env.DIRECTUS_DEFAULT_ROLE_ID || '').trim();
  return { baseUrl, adminToken, defaultRoleId };
}

export function isDirectusConfigured(): boolean {
  return Boolean(getConfig().baseUrl);
}

interface DirectusMeta {
  filter_count?: number;
  total_count?: number;
}

async function directusRequestWithMeta<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    useAdmin?: boolean;
  } = {}
): Promise<{ data: T; meta?: DirectusMeta }> {
  const { baseUrl, adminToken } = getConfig();
  if (!baseUrl) {
    throw new Error('Cloud storage service is not configured.');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const authToken = options.useAdmin ? adminToken : options.token;
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 204) {
    return { data: undefined as T };
  }

  const payload = (await res.json().catch(() => ({}))) as {
    data?: T;
    meta?: DirectusMeta;
    errors?: Array<{ message?: string }>;
  };

  if (!res.ok) {
    let errMsg =
      payload?.errors?.[0]?.message || `Cloud request failed (HTTP ${res.status})`;

    // Postgres 22001 errors omit the column name, so Directus sometimes blames the first
    // alphabetical column (e.g. "address"). Identify the actual fields > 255 chars in the payload.
    if (
      /is too long/i.test(errMsg) &&
      options.body &&
      typeof options.body === 'object' &&
      !Array.isArray(options.body)
    ) {
      const longFields = Object.entries(options.body as Record<string, unknown>)
        .filter(([, v]) => typeof v === 'string' && v.length > 255)
        .map(([k, v]) => `${k} (${(v as string).length} chars)`);
      if (longFields.length > 0) {
        errMsg = `${errMsg} — Actual fields over 255 chars: ${longFields.join(', ')}`;
      }
    }

    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return { data: payload.data as T, meta: payload.meta };
}

async function directusRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    useAdmin?: boolean;
  } = {}
): Promise<T> {
  const { data } = await directusRequestWithMeta<T>(path, options);
  return data;
}

export async function checkDirectusHealth(): Promise<{
  configured: boolean;
  reachable: boolean;
}> {
  const { baseUrl } = getConfig();
  if (!baseUrl) {
    return { configured: false, reachable: false };
  }
  try {
    const res = await fetch(`${baseUrl}/server/ping`, { method: 'GET' });
    return { configured: true, reachable: res.ok };
  } catch {
    return { configured: true, reachable: false };
  }
}

export async function directusLogin(
  email: string,
  password: string
): Promise<{ accessToken: string; refreshToken?: string; user: CloudUser }> {
  const auth = await directusRequest<{
    access_token: string;
    refresh_token?: string;
  }>('/auth/login', {
    method: 'POST',
    body: { email, password, mode: 'json' },
  });

  const user = await directusGetMe(auth.access_token);
  return {
    accessToken: auth.access_token,
    refreshToken:
      typeof auth.refresh_token === 'string' && auth.refresh_token.trim()
        ? auth.refresh_token
        : undefined,
    user,
  };
}

export async function directusRefresh(
  refreshToken: string
): Promise<{ accessToken: string; refreshToken?: string }> {
  const auth = await directusRequest<{
    access_token: string;
    refresh_token?: string;
  }>('/auth/refresh', {
    method: 'POST',
    body: { refresh_token: refreshToken, mode: 'json' },
  });

  if (!auth?.access_token) {
    const err = new Error('Session expired. Please sign in again.') as Error & {
      status?: number;
    };
    err.status = 401;
    throw err;
  }

  return {
    accessToken: auth.access_token,
    refreshToken:
      typeof auth.refresh_token === 'string' && auth.refresh_token.trim()
        ? auth.refresh_token
        : undefined,
  };
}

export async function directusLogout(refreshToken: string): Promise<void> {
  if (!refreshToken) return;
  try {
    await directusRequest('/auth/logout', {
      method: 'POST',
      body: { refresh_token: refreshToken, mode: 'json' },
    });
  } catch {
    // Best-effort revoke
  }
}

export async function directusRegister(params: {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
}): Promise<{ accessToken: string; refreshToken?: string; user: CloudUser }> {
  const { adminToken, defaultRoleId } = getConfig();

  if (adminToken) {
    await directusRequest('/users', {
      method: 'POST',
      useAdmin: true,
      body: {
        email: params.email,
        password: params.password,
        first_name: params.first_name,
        last_name: params.last_name,
        status: 'active',
        ...(defaultRoleId ? { role: defaultRoleId } : {}),
      },
    });
  } else {
    await directusRequest('/users/register', {
      method: 'POST',
      body: {
        email: params.email,
        password: params.password,
        first_name: params.first_name,
        last_name: params.last_name,
      },
    });
  }

  return directusLogin(params.email, params.password);
}

export async function directusGetMe(accessToken: string): Promise<CloudUser> {
  type RawMe = {
    id: string;
    email: string;
    first_name?: string;
    last_name?: string;
    plan?: string;
  };
  let me: RawMe;
  try {
    me = await directusRequest<RawMe>('/users/me?fields=id,email,first_name,last_name,plan', {
      token: accessToken,
    });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 || status === 403) {
      me = await directusRequest<RawMe>('/users/me?fields=id,email,first_name,last_name', {
        token: accessToken,
      });
    } else {
      throw err;
    }
  }

  return {
    id: toSafeString(me?.id, ''),
    email: toSafeString(me?.email, ''),
    first_name: toSafeString(me?.first_name, ''),
    last_name: toSafeString(me?.last_name, ''),
    plan: normalizePlanTier(me?.plan),
  };
}

export async function directusGetUserPlanInfo(
  ownerId: string,
  userToken?: string
): Promise<{ plan: PlanTier; monthlyLeadLimitOverride: number | null }> {
  const { adminToken } = getConfig();
  const auth = adminToken ? { useAdmin: true as const } : userToken ? { token: userToken } : null;
  if (!auth) {
    return { plan: 'free', monthlyLeadLimitOverride: null };
  }

  const paths = adminToken
    ? [
        `/users/${encodeURIComponent(ownerId)}?fields=id,plan,monthly_lead_limit_override`,
        `/users/${encodeURIComponent(ownerId)}?fields=id,plan`,
      ]
    : [
        '/users/me?fields=id,plan,monthly_lead_limit_override',
        '/users/me?fields=id,plan',
      ];

  for (const reqPath of paths) {
    try {
      const row = await directusRequest<{
        plan?: unknown;
        monthly_lead_limit_override?: unknown;
      }>(reqPath, auth);
      const overrideNum = toSafeNumber(row?.monthly_lead_limit_override, 0);
      return {
        plan: normalizePlanTier(row?.plan),
        monthlyLeadLimitOverride: overrideNum > 0 ? overrideNum : null,
      };
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status !== 400 && status !== 403 && status !== 404) {
        break;
      }
    }
  }

  return { plan: 'free', monthlyLeadLimitOverride: null };
}

async function directusCountLeadsAggregate(
  ownerId: string,
  auth: { useAdmin: true } | { token: string },
  monthStartIso: string
): Promise<{ totalLeads: number; leadsThisMonth: number } | null> {
  try {
    const [totalRows, monthRows] = await Promise.all([
      directusRequest<Array<{ count?: { id?: unknown } | unknown }>>(
        `/items/leads?${new URLSearchParams({
          'filter[owner_id][_eq]': ownerId,
          'aggregate[count]': 'id',
        }).toString()}`,
        auth
      ),
      directusRequest<Array<{ count?: { id?: unknown } | unknown }>>(
        `/items/leads?${new URLSearchParams({
          'filter[owner_id][_eq]': ownerId,
          'filter[date_created][_gte]': monthStartIso,
          'aggregate[count]': 'id',
        }).toString()}`,
        auth
      ).catch(() =>
        directusRequest<Array<{ count?: { id?: unknown } | unknown }>>(
          `/items/leads?${new URLSearchParams({
            'filter[owner_id][_eq]': ownerId,
            'filter[scraped_at][_gte]': monthStartIso,
            'aggregate[count]': 'id',
          }).toString()}`,
          auth
        )
      ),
    ]);

    const extractCount = (rows: unknown): number | null => {
      if (!Array.isArray(rows) || rows.length === 0) return null;
      const first = rows[0] as Record<string, unknown> | undefined;
      if (!first) return null;
      const rawCount =
        first.count && typeof first.count === 'object'
          ? (first.count as Record<string, unknown>).id
          : first.count;
      const parsed = Number(rawCount);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
    };

    const totalLeads = extractCount(totalRows);
    const leadsThisMonth = extractCount(monthRows);
    if (totalLeads !== null && leadsThisMonth !== null) {
      return { totalLeads, leadsThisMonth };
    }
    return null;
  } catch {
    return null;
  }
}

export async function directusGetAccountUsage(
  ownerId: string,
  userToken?: string,
  knownPlan?: string
): Promise<AccountUsageSummary> {
  const { adminToken } = getConfig();
  const auth = adminToken
    ? { useAdmin: true as const }
    : userToken
      ? { token: userToken }
      : { useAdmin: true as const };

  const { startIso, startMs } = getMonthWindow();

  const [planInfo, aggregateCounts, allCampaigns, allTokens, segmentsResult] = await Promise.all([
    directusGetUserPlanInfo(ownerId, userToken).catch(() => ({
      plan: normalizePlanTier(knownPlan),
      monthlyLeadLimitOverride: null,
    })),
    directusCountLeadsAggregate(ownerId, auth, startIso),
    directusRequest<Array<{ id?: string }>>(
      `/items/scrape_campaigns?${new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        fields: 'id',
        limit: '-1',
      }).toString()}`,
      auth
    ).catch(() => []),
    directusRequest<Array<{ id?: string; is_active?: boolean }>>(
      `/items/extension_tokens?${new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        fields: 'id,is_active',
        limit: '100',
      }).toString()}`,
      auth
    ).catch(() => []),
    directusRequest<Array<{ id?: string }>>(
      `/items/saved_segments?${new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        fields: 'id',
        limit: '100',
      }).toString()}`,
      auth
    ).catch(() => []),
  ]);

  let totalLeads = aggregateCounts?.totalLeads ?? 0;
  let leadsThisMonth = aggregateCounts?.leadsThisMonth ?? 0;

  if (!aggregateCounts) {
    const allLeads = await directusRequest<
      Array<{ id?: string; date_created?: string; scraped_at?: string }>
    >(
      `/items/leads?${new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        fields: 'id,date_created,scraped_at',
        limit: '-1',
      }).toString()}`,
      auth
    ).catch(async () => {
      const fallbackRows = await directusRequest<
        Array<{ id?: string; date_created?: string; scraped_at?: string }>
      >(
        `/items/leads?${new URLSearchParams({
          'filter[owner_id][_eq]': ownerId,
          fields: 'id,scraped_at',
          limit: '1000',
        }).toString()}`,
        auth
      ).catch(() => []);
      return Array.isArray(fallbackRows) ? fallbackRows : [];
    });

    const safeLeads = Array.isArray(allLeads) ? allLeads : [];
    totalLeads = safeLeads.length;
    leadsThisMonth = 0;
    for (const row of safeLeads) {
      const ts = Date.parse(row?.date_created || row?.scraped_at || '');
      if (!Number.isNaN(ts) && ts >= startMs) {
        leadsThisMonth += 1;
      }
    }
  }

  const activeTokens = Array.isArray(allTokens)
    ? allTokens.filter((t) => t && t.is_active !== false).length
    : 0;

  return buildAccountUsageSummary({
    plan: planInfo.plan || knownPlan,
    monthlyLeadLimitOverride: planInfo.monthlyLeadLimitOverride,
    leadsThisMonth,
    totalLeads,
    campaignsCount: Array.isArray(allCampaigns) ? allCampaigns.length : 0,
    activeTokens,
    savedViewsCount: Array.isArray(segmentsResult) ? segmentsResult.length : 0,
  });
}

export async function directusGetExtensionEntitlements(
  tokenHash: string
): Promise<ExtensionEntitlements> {
  const { adminToken } = getConfig();
  if (!adminToken) {
    throw new Error('Cloud sync service is not fully configured on the server.');
  }

  const tokenQuery = new URLSearchParams({
    'filter[token_hash][_eq]': tokenHash,
    'filter[is_active][_eq]': 'true',
    limit: '1',
  });
  const matchedTokens = await directusRequest<
    Array<ExtensionTokenRecord & { owner_id: unknown }>
  >(`/items/extension_tokens?${tokenQuery.toString()}`, { useAdmin: true });

  const rawTokenRecord = Array.isArray(matchedTokens) ? matchedTokens[0] : undefined;
  if (!rawTokenRecord) {
    const err = new Error('Invalid or revoked extension sync token.') as Error & {
      status?: number;
    };
    err.status = 401;
    throw err;
  }

  const tokenRecord = normalizeTokenRecord(rawTokenRecord);
  const usage = await directusGetAccountUsage(tokenRecord.owner_id);
  const canCollect = usage.remaining_leads_this_month > 0;

  return {
    ok: true,
    plan: usage.plan,
    plan_label: usage.plan_label,
    limits: usage.limits,
    leads_this_month: usage.leads_this_month,
    remaining_leads_this_month: usage.remaining_leads_this_month,
    active_tokens: usage.active_tokens,
    can_collect: canCollect,
    month_resets_at: usage.month_resets_at,
    message: canCollect
      ? undefined
      : `Monthly limit reached (${usage.leads_this_month}/${usage.limits.monthlyLeads} leads on ${usage.plan_label} plan).`,
  };
}

function getServiceAuth(userToken: string) {
  const { adminToken } = getConfig();
  return adminToken ? { useAdmin: true as const } : { token: userToken };
}

function normalizeRelationId(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed || null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? normalizeRelationId(value[0]) : null;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['id', 'key', 'value', 'uuid', 'campaign_id']) {
      if (key in obj && obj[key] !== undefined && obj[key] !== null) {
        const extracted = normalizeRelationId(obj[key]);
        if (extracted) return extracted;
      }
    }
  }
  return null;
}

function normalizeCampaignRecord(row: ScrapeCampaign): ScrapeCampaign {
  const normalizedId = normalizeRelationId(row.id) ?? String(row.id ?? '');
  const normalizedOwnerId = normalizeRelationId(row.owner_id) ?? row.owner_id;
  return {
    ...row,
    id: normalizedId,
    owner_id: normalizedOwnerId,
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
  };
}

export async function directusListCampaigns(
  ownerId: string,
  userToken: string
): Promise<ScrapeCampaign[]> {
  const query = new URLSearchParams({
    'filter[owner_id][_eq]': ownerId,
    sort: '-date_created',
    limit: '100',
  });
  let rows: ScrapeCampaign[] | undefined;
  try {
    rows = await directusRequest<ScrapeCampaign[]>(
      `/items/scrape_campaigns?${query.toString()}`,
      { ...getServiceAuth(userToken) }
    );
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 || status === 403) {
      query.delete('sort');
      rows = await directusRequest<ScrapeCampaign[]>(
        `/items/scrape_campaigns?${query.toString()}`,
        { ...getServiceAuth(userToken) }
      );
    } else {
      throw err;
    }
  }
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row): row is ScrapeCampaign => Boolean(row && typeof row === 'object'))
    .map(normalizeCampaignRecord);
}

export async function directusCreateCampaign(
  ownerId: string,
  userToken: string,
  input: {
    name: string;
    keywords: string[];
    source?: 'chrome_extension' | 'manual' | 'csv_import';
  }
): Promise<ScrapeCampaign> {
  const created = await directusRequest<ScrapeCampaign>('/items/scrape_campaigns', {
    method: 'POST',
    ...getServiceAuth(userToken),
    body: {
      owner_id: ownerId,
      name: input.name,
      keywords: input.keywords,
      source: input.source || 'manual',
      total_leads: 0,
      enriched_count: 0,
      status: 'active',
    },
  });
  return normalizeCampaignRecord(created);
}

async function directusListCampaignLeadIds(
  ownerId: string,
  campaignId: string,
  auth: { useAdmin: true } | { token: string }
): Promise<string[]> {
  const PAGE_SIZE = 500;
  const MAX_IDS = 50_000;
  const ids: string[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let filterMode: 'direct' | 'nested' = 'direct';
  let effectiveBatchSize: number | null = null;

  const fetchBatch = async (
    batchOffset: number,
    mode: 'direct' | 'nested'
  ): Promise<Array<{ id?: unknown }>> => {
    const query = new URLSearchParams({
      'filter[owner_id][_eq]': ownerId,
      fields: 'id',
      limit: String(PAGE_SIZE),
      offset: String(batchOffset),
    });
    if (mode === 'nested') {
      query.set('filter[campaign_id][id][_eq]', campaignId);
    } else {
      query.set('filter[campaign_id][_eq]', campaignId);
    }
    const rows = await directusRequest<Array<{ id?: unknown }>>(
      `/items/leads?${query.toString()}`,
      { ...auth }
    );
    return Array.isArray(rows) ? rows : [];
  };

  while (ids.length < MAX_IDS) {
    let rows: Array<{ id?: unknown }>;
    try {
      rows = await fetchBatch(offset, filterMode);
      if (offset === 0 && filterMode === 'direct' && rows.length === 0) {
        try {
          const nestedRows = await fetchBatch(0, 'nested');
          if (nestedRows.length > 0) {
            filterMode = 'nested';
            rows = nestedRows;
          }
        } catch {
          // Nested filter unsupported; keep empty result
        }
      }
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if ((status === 400 || status === 403) && filterMode === 'direct') {
        filterMode = 'nested';
        rows = await fetchBatch(offset, 'nested');
      } else {
        throw err;
      }
    }

    if (rows.length === 0) break;
    if (effectiveBatchSize === null) {
      effectiveBatchSize = rows.length;
    }

    let addedThisBatch = 0;
    for (const row of rows) {
      const normalized = normalizeRelationId(row?.id);
      if (normalized && isValidId(normalized) && !seen.has(normalized)) {
        seen.add(normalized);
        ids.push(normalized);
        addedThisBatch += 1;
      }
    }
    if (addedThisBatch === 0) break;
    offset += rows.length;
    if (rows.length < effectiveBatchSize) break;
  }

  return ids;
}

export async function directusDeleteCampaign(
  ownerId: string,
  userToken: string,
  campaignId: string,
  options?: { deleteLeads?: boolean }
): Promise<{ deletedLeadsCount: number; detachedLeadsCount: number }> {
  if (!isValidId(campaignId)) throw new Error('Invalid campaign ID.');
  const auth = getServiceAuth(userToken);
  const query = new URLSearchParams({
    'filter[id][_eq]': campaignId,
    'filter[owner_id][_eq]': ownerId,
    limit: '1',
  });
  const rows = await directusRequest<ScrapeCampaign[]>(
    `/items/scrape_campaigns?${query.toString()}`,
    { ...auth }
  );
  if (!rows.length) {
    const err = new Error('Campaign not found.') as Error & { status?: number };
    err.status = 404;
    throw err;
  }

  const campaignLeadIds = await directusListCampaignLeadIds(ownerId, campaignId, auth);
  let deletedLeadsCount = 0;
  let detachedLeadsCount = 0;

  if (campaignLeadIds.length > 0) {
    const BATCH_SIZE = 100;
    const FALLBACK_CONCURRENCY = 5;

    if (options?.deleteLeads) {
      for (let i = 0; i < campaignLeadIds.length; i += BATCH_SIZE) {
        const batch = campaignLeadIds.slice(i, i + BATCH_SIZE);
        try {
          await directusRequest('/items/leads', {
            method: 'DELETE',
            ...auth,
            body: batch,
          });
          deletedLeadsCount += batch.length;
        } catch (err) {
          const status = (err as { status?: number })?.status;
          if (status !== 400 && status !== 403 && status !== 405) throw err;
          for (let j = 0; j < batch.length; j += FALLBACK_CONCURRENCY) {
            const slice = batch.slice(j, j + FALLBACK_CONCURRENCY);
            await Promise.all(
              slice.map((leadId) =>
                directusRequest(`/items/leads/${encodeURIComponent(leadId)}`, {
                  method: 'DELETE',
                  ...auth,
                })
              )
            );
            deletedLeadsCount += slice.length;
          }
        }
      }
    } else {
      // Detach leads from the campaign before deleting it so leads are preserved safely
      // even if the database foreign key is configured with RESTRICT or CASCADE.
      for (let i = 0; i < campaignLeadIds.length; i += BATCH_SIZE) {
        const batch = campaignLeadIds.slice(i, i + BATCH_SIZE);
        try {
          await directusRequest('/items/leads', {
            method: 'PATCH',
            ...auth,
            body: {
              keys: batch,
              data: { campaign_id: null },
            },
          });
          detachedLeadsCount += batch.length;
        } catch (err) {
          const status = (err as { status?: number })?.status;
          if (status !== 400 && status !== 403 && status !== 405) throw err;
          for (let j = 0; j < batch.length; j += FALLBACK_CONCURRENCY) {
            const slice = batch.slice(j, j + FALLBACK_CONCURRENCY);
            await Promise.all(
              slice.map((leadId) =>
                directusRequest(`/items/leads/${encodeURIComponent(leadId)}`, {
                  method: 'PATCH',
                  ...auth,
                  body: { campaign_id: null },
                })
              )
            );
            detachedLeadsCount += slice.length;
          }
        }
      }
    }
  }

  await directusRequest(`/items/scrape_campaigns/${encodeURIComponent(campaignId)}`, {
    method: 'DELETE',
    ...auth,
  });

  return { deletedLeadsCount, detachedLeadsCount };
}

function normalizeLeadRecord(item: LeadRecord): LeadRecord {
  const normalizedId = normalizeRelationId(item.id) ?? String(item.id ?? '');
  const normalizedOwnerId = normalizeRelationId(item.owner_id) ?? item.owner_id;
  const normalizedCampaignId = normalizeRelationId(item.campaign_id);
  return {
    ...item,
    id: normalizedId,
    owner_id: normalizedOwnerId,
    campaign_id: normalizedCampaignId,
    contact_page_url: typeof item.contact_page_url === 'string' ? item.contact_page_url : '',
    has_contact_form: Boolean(item.has_contact_form),
    emails: Array.isArray(item.emails) ? item.emails : [],
    social_links: Array.isArray(item.social_links) ? item.social_links : [],
    tags: Array.isArray(item.tags) ? item.tags : [],
  };
}

/**
 * Writes a lead payload to Directus and transparently retries without optional
 * schema-extension fields (contact_page_url, has_contact_form) if Directus
 * rejects them with HTTP 400/403 before those columns are added.
 */
async function directusWriteLeadWithFallback<T>(
  path: string,
  options: {
    method: 'POST' | 'PATCH';
    token?: string;
    useAdmin?: boolean;
    body: Record<string, unknown>;
  }
): Promise<T> {
  try {
    return await directusRequest<T>(path, options);
  } catch (err) {
    const status = (err as { status?: number })?.status;
    const hasOptionalContactFields =
      'contact_page_url' in options.body || 'has_contact_form' in options.body;
    if ((status === 400 || status === 403) && hasOptionalContactFields) {
      const {
        contact_page_url: _omitUrl,
        has_contact_form: _omitForm,
        ...fallbackBody
      } = options.body;
      return directusRequest<T>(path, {
        ...options,
        body: fallbackBody,
      });
    }
    throw err;
  }
}

export async function directusListLeads(
  ownerId: string,
  userToken: string,
  campaignId?: string,
  options?: { fetchAll?: boolean }
): Promise<LeadRecord[]> {
  const PAGE_SIZE = 500;
  const MAX_TOTAL_ROWS = 50_000;
  const PARALLEL_BATCH_CONCURRENCY = 3;
  const fetchAll = Boolean(options?.fetchAll);
  const auth = getServiceAuth(userToken);

  let useSort = true;
  let useMeta = true;
  let campaignFilterMode: 'direct' | 'nested' = 'direct';
  const normalizedCampaignFilter = campaignId ? normalizeValidId(campaignId) : null;

  const fetchChunk = async (
    offset: number,
    includeMeta: boolean
  ): Promise<{ items: LeadRecord[]; filterCount: number | null }> => {
    const buildQuery = (
      withSort: boolean,
      withMeta: boolean,
      campMode: 'direct' | 'nested'
    ) => {
      const query = new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });
      if (withSort) {
        query.set('sort', '-date_created,id');
      }
      if (withMeta) {
        query.set('meta', 'filter_count');
      }
      if (normalizedCampaignFilter) {
        if (campMode === 'nested') {
          query.set('filter[campaign_id][id][_eq]', normalizedCampaignFilter);
        } else {
          query.set('filter[campaign_id][_eq]', normalizedCampaignFilter);
        }
      }
      return query;
    };

    const run = async (
      withSort: boolean,
      withMeta: boolean,
      campMode: 'direct' | 'nested'
    ) => {
      const res = await directusRequestWithMeta<LeadRecord[]>(
        `/items/leads?${buildQuery(withSort, withMeta, campMode).toString()}`,
        { ...auth }
      );
      const items = Array.isArray(res.data) ? res.data : [];
      const rawCount = res.meta?.filter_count as unknown;
      const parsedCount =
        typeof rawCount === 'number'
          ? rawCount
          : typeof rawCount === 'string' && rawCount.trim() !== ''
            ? Number(rawCount)
            : NaN;
      const filterCount =
        Number.isFinite(parsedCount) && parsedCount >= 0 ? parsedCount : null;
      return { items, filterCount };
    };

    const runWithNestedFallback = async (
      withSort: boolean,
      withMeta: boolean
    ): Promise<{ items: LeadRecord[]; filterCount: number | null }> => {
      const result = await run(withSort, withMeta, campaignFilterMode);
      if (
        offset === 0 &&
        normalizedCampaignFilter &&
        campaignFilterMode === 'direct' &&
        result.items.length === 0
      ) {
        try {
          const nestedRes = await run(withSort, withMeta, 'nested');
          if (nestedRes.items.length > 0) {
            campaignFilterMode = 'nested';
            return nestedRes;
          }
        } catch {
          // Directus rejected nested relational filter; keep original empty result
        }
      }
      return result;
    };

    try {
      return await runWithNestedFallback(useSort, includeMeta && useMeta);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status !== 400 && status !== 403) throw err;

      // Retry without meta if meta permission is restricted
      if (includeMeta && useMeta) {
        useMeta = false;
        try {
          return await runWithNestedFallback(useSort, false);
        } catch (err2) {
          const status2 = (err2 as { status?: number })?.status;
          if (status2 !== 400 && status2 !== 403) throw err2;
        }
      }

      // Retry without sort if date_created sort is restricted
      if (useSort) {
        useSort = false;
        try {
          return await runWithNestedFallback(false, false);
        } catch (err3) {
          const status3 = (err3 as { status?: number })?.status;
          if (status3 !== 400 && status3 !== 403) throw err3;
        }
      }

      // Retry relational nested campaign filter if direct filter returned 400/403
      if (normalizedCampaignFilter && campaignFilterMode === 'direct') {
        campaignFilterMode = 'nested';
        return await run(false, false, 'nested');
      }

      throw err;
    }
  };

  const first = await fetchChunk(0, fetchAll);
  if (first.items.length === 0) return [];

  const allItems: LeadRecord[] = [];
  const seenIds = new Set<string>();
  const appendItems = (rows: LeadRecord[]) => {
    for (const item of rows) {
      if (!item || typeof item !== 'object') continue;
      const normalized = normalizeLeadRecord(item);
      if (normalized.id && seenIds.has(normalized.id)) continue;
      if (normalized.id) seenIds.add(normalized.id);
      allItems.push(normalized);
    }
  };

  appendItems(first.items);
  if (!fetchAll) return allItems;

  const effectiveBatchSize = first.items.length;
  const knownTotal =
    first.filterCount !== null ? Math.min(first.filterCount, MAX_TOTAL_ROWS) : null;

  if (knownTotal !== null) {
    if (allItems.length >= knownTotal || effectiveBatchSize === 0) {
      return allItems;
    }
    const remainingOffsets: number[] = [];
    for (let nextOffset = effectiveBatchSize; nextOffset < knownTotal; nextOffset += effectiveBatchSize) {
      remainingOffsets.push(nextOffset);
    }

    for (let i = 0; i < remainingOffsets.length; i += PARALLEL_BATCH_CONCURRENCY) {
      const wave = remainingOffsets.slice(i, i + PARALLEL_BATCH_CONCURRENCY);
      const waveResults = await Promise.all(wave.map((off) => fetchChunk(off, false)));
      let anyEmpty = false;
      for (const chunk of waveResults) {
        if (chunk.items.length === 0) {
          anyEmpty = true;
        } else {
          appendItems(chunk.items);
        }
      }
      if (anyEmpty || allItems.length >= knownTotal) break;
    }

    return allItems;
  }

  // Fallback when Directus does not return meta.filter_count:
  // page sequentially using the actual returned batch size (handles any custom QUERY_LIMIT_MAX cap).
  let offset = effectiveBatchSize;
  while (allItems.length < MAX_TOTAL_ROWS) {
    const next = await fetchChunk(offset, false);
    if (next.items.length === 0) break;
    const prevCount = allItems.length;
    appendItems(next.items);
    if (allItems.length === prevCount) break;
    offset += next.items.length;
    if (next.items.length < effectiveBatchSize) break;
  }

  return allItems;
}

export async function directusCreateLead(
  ownerId: string,
  userToken: string,
  leadData: Omit<LeadRecord, 'id' | 'owner_id' | 'date_created' | 'date_updated'>
): Promise<LeadRecord> {
  const created = await directusWriteLeadWithFallback<LeadRecord>('/items/leads', {
    method: 'POST',
    ...getServiceAuth(userToken),
    body: {
      ...leadData,
      owner_id: ownerId,
    },
  });
  return normalizeLeadRecord(created);
}

export async function directusUpdateLead(
  ownerId: string,
  userToken: string,
  leadId: string,
  patch: { lead_status?: LeadStatus; notes?: string; tags?: string[] }
): Promise<LeadRecord> {
  if (!isValidId(leadId)) throw new Error('Invalid lead ID.');
  const query = new URLSearchParams({
    'filter[id][_eq]': leadId,
    'filter[owner_id][_eq]': ownerId,
    limit: '1',
  });
  const rows = await directusRequest<LeadRecord[]>(`/items/leads?${query.toString()}`, {
    ...getServiceAuth(userToken),
  });
  if (!rows.length) {
    const err = new Error('Lead not found.') as Error & { status?: number };
    err.status = 404;
    throw err;
  }

  const updated = await directusRequest<LeadRecord>(
    `/items/leads/${encodeURIComponent(leadId)}`,
    {
      method: 'PATCH',
      ...getServiceAuth(userToken),
      body: patch,
    }
  );
  return normalizeLeadRecord(updated);
}

export async function directusDeleteLead(
  ownerId: string,
  userToken: string,
  leadId: string
): Promise<void> {
  if (!isValidId(leadId)) throw new Error('Invalid lead ID.');
  const query = new URLSearchParams({
    'filter[id][_eq]': leadId,
    'filter[owner_id][_eq]': ownerId,
    limit: '1',
  });
  const rows = await directusRequest<LeadRecord[]>(`/items/leads?${query.toString()}`, {
    ...getServiceAuth(userToken),
  });
  if (!rows.length) {
    const err = new Error('Lead not found.') as Error & { status?: number };
    err.status = 404;
    throw err;
  }

  await directusRequest(`/items/leads/${encodeURIComponent(leadId)}`, {
    method: 'DELETE',
    ...getServiceAuth(userToken),
  });
}

export async function directusBulkUpdateLeads(
  ownerId: string,
  userToken: string,
  leadIds: string[],
  patch: { lead_status?: LeadStatus; add_tag?: string; remove_tag?: string }
): Promise<LeadRecord[]> {
  const validIds = Array.from(
    new Set(
      leadIds
        .map((id) => normalizeValidId(id))
        .filter((id): id is string => id !== null)
    )
  );
  if (validIds.length === 0) return [];

  const auth = getServiceAuth(userToken);
  const ownedLeads: LeadRecord[] = [];
  for (let i = 0; i < validIds.length; i += 50) {
    const batch = validIds.slice(i, i + 50);
    const query = new URLSearchParams({
      'filter[owner_id][_eq]': ownerId,
      'filter[id][_in]': batch.join(','),
      limit: String(batch.length),
    });
    const rows = await directusRequest<LeadRecord[]>(`/items/leads?${query.toString()}`, {
      ...auth,
    });
    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (row && typeof row === 'object') {
          ownedLeads.push(normalizeLeadRecord(row));
        }
      }
    }
  }

  if (ownedLeads.length === 0) return [];

  // Fast path: status-only bulk update can use Directus batch PATCH in chunks of 100
  if (patch.lead_status && !patch.add_tag && !patch.remove_tag) {
    const updated: LeadRecord[] = [];
    const ownedIds = ownedLeads.map((l) => l.id).filter(Boolean);
    for (let i = 0; i < ownedIds.length; i += 100) {
      const batch = ownedIds.slice(i, i + 100);
      try {
        const res = await directusRequest<LeadRecord[]>('/items/leads', {
          method: 'PATCH',
          ...auth,
          body: {
            keys: batch,
            data: { lead_status: patch.lead_status },
          },
        });
        if (Array.isArray(res) && res.length > 0) {
          updated.push(...res.map(normalizeLeadRecord));
          continue;
        }
      } catch (err) {
        const status = (err as { status?: number })?.status;
        if (status !== 400 && status !== 403 && status !== 405) throw err;
      }

      // Fallback to bounded parallel individual PATCH calls
      for (let j = 0; j < batch.length; j += 5) {
        const slice = batch.slice(j, j + 5);
        const savedSlice = await Promise.all(
          slice.map((id) =>
            directusRequest<LeadRecord>(`/items/leads/${encodeURIComponent(id)}`, {
              method: 'PATCH',
              ...auth,
              body: { lead_status: patch.lead_status },
            })
          )
        );
        updated.push(...savedSlice.map(normalizeLeadRecord));
      }
    }
    return updated;
  }

  // Per-lead tag merge/removal in bounded parallel waves of 5
  const updated: LeadRecord[] = [];
  for (let i = 0; i < ownedLeads.length; i += 5) {
    const wave = ownedLeads.slice(i, i + 5);
    const savedWave = await Promise.all(
      wave.map(async (lead) => {
        const body: { lead_status?: LeadStatus; tags?: string[] } = {};
        if (patch.lead_status) {
          body.lead_status = patch.lead_status;
        }
        if (patch.add_tag || patch.remove_tag) {
          let nextTags = Array.isArray(lead.tags) ? [...lead.tags] : [];
          if (patch.add_tag) {
            const exists = nextTags.some(
              (t) => t.toLowerCase() === patch.add_tag!.toLowerCase()
            );
            if (!exists) nextTags.push(patch.add_tag);
          }
          if (patch.remove_tag) {
            const rm = patch.remove_tag.toLowerCase();
            nextTags = nextTags.filter((t) => t.toLowerCase() !== rm);
          }
          body.tags = nextTags.slice(0, 15);
        }

        const saved = await directusRequest<LeadRecord>(
          `/items/leads/${encodeURIComponent(lead.id)}`,
          {
            method: 'PATCH',
            ...auth,
            body,
          }
        );
        return normalizeLeadRecord(saved);
      })
    );
    updated.push(...savedWave);
  }

  return updated;
}

export async function directusBulkDeleteLeads(
  ownerId: string,
  userToken: string,
  leadIds: string[]
): Promise<number> {
  const validIds = Array.from(
    new Set(
      leadIds
        .map((id) => normalizeValidId(id))
        .filter((id): id is string => id !== null)
    )
  );
  if (validIds.length === 0) return 0;

  const auth = getServiceAuth(userToken);
  const ownedIds: string[] = [];
  const seenOwned = new Set<string>();
  for (let i = 0; i < validIds.length; i += 50) {
    const batch = validIds.slice(i, i + 50);
    const query = new URLSearchParams({
      'filter[owner_id][_eq]': ownerId,
      'filter[id][_in]': batch.join(','),
      fields: 'id',
      limit: String(batch.length),
    });
    const rows = await directusRequest<Array<{ id?: unknown }>>(
      `/items/leads?${query.toString()}`,
      { ...auth }
    );
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const normalized = normalizeRelationId(r?.id);
        if (normalized && !seenOwned.has(normalized)) {
          seenOwned.add(normalized);
          ownedIds.push(normalized);
        }
      }
    }
  }

  if (ownedIds.length === 0) return 0;

  let removed = 0;
  for (let i = 0; i < ownedIds.length; i += 100) {
    const batch = ownedIds.slice(i, i + 100);
    try {
      await directusRequest('/items/leads', {
        method: 'DELETE',
        ...auth,
        body: batch,
      });
      removed += batch.length;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status !== 400 && status !== 403 && status !== 405) throw err;
      for (let j = 0; j < batch.length; j += 5) {
        const slice = batch.slice(j, j + 5);
        await Promise.all(
          slice.map((id) =>
            directusRequest(`/items/leads/${encodeURIComponent(id)}`, {
              method: 'DELETE',
              ...auth,
            })
          )
        );
        removed += slice.length;
      }
    }
  }
  return removed;
}

export async function directusDeduplicateLeads(
  ownerId: string,
  userToken: string
): Promise<{
  mergedGroups: number;
  removedCount: number;
  remainingCount: number;
}> {
  const auth = getServiceAuth(userToken);
  const ownerLeads = await directusListLeads(ownerId, userToken, undefined, {
    fetchAll: true,
  });

  const clusters = findDuplicateLeadClusters(ownerLeads);
  let removedCount = 0;

  for (const cluster of clusters) {
    const primary = cluster[0];
    let working: LeadRecord = { ...primary };

    for (let i = 1; i < cluster.length; i++) {
      const dup = cluster[i];
      const merged = mergeLeadDataNonDestructive(working, dup, {
        preserveCampaignId: true,
        mergeCrmFields: true,
      });
      working = { ...working, ...merged };
    }

    await directusWriteLeadWithFallback(`/items/leads/${encodeURIComponent(primary.id)}`, {
      method: 'PATCH',
      ...auth,
      body: {
        business_name: working.business_name,
        category: working.category,
        phone: working.phone,
        website: working.website,
        website_host: working.website_host,
        address: working.address,
        city: working.city,
        country: working.country,
        google_maps_url: working.google_maps_url,
        maps_url_key: working.maps_url_key,
        rating: working.rating,
        reviews_count: working.reviews_count,
        opening_hours: working.opening_hours,
        description: working.description,
        keyword: working.keyword,
        website_page_title: working.website_page_title,
        website_description: working.website_description,
        contact_page_url: working.contact_page_url || '',
        has_contact_form: Boolean(working.has_contact_form),
        emails: working.emails,
        primary_email: working.primary_email,
        social_links: working.social_links,
        instagram_url: working.instagram_url,
        linkedin_url: working.linkedin_url,
        facebook_url: working.facebook_url,
        youtube_url: working.youtube_url,
        tiktok_url: working.tiktok_url,
        twitter_url: working.twitter_url,
        website_status: working.website_status,
        website_error: working.website_error,
        website_checked_at: working.website_checked_at,
        lead_status: working.lead_status,
        tags: working.tags,
        notes: working.notes,
      },
    });

    for (let i = 1; i < cluster.length; i++) {
      await directusRequest(`/items/leads/${encodeURIComponent(cluster[i].id)}`, {
        method: 'DELETE',
        ...auth,
      });
      removedCount += 1;
    }
  }

  return {
    mergedGroups: clusters.length,
    removedCount,
    remainingCount: Math.max(0, ownerLeads.length - removedCount),
  };
}

function normalizeSegmentRecord(raw: unknown, ownerId: string): SavedSegmentRecord {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    id: toSafeString(obj.id, crypto.randomUUID()),
    owner_id: toSafeString(obj.owner_id, ownerId),
    name: toSafeString(obj.name, 'Saved View'),
    filters:
      obj.filters && typeof obj.filters === 'object' && !Array.isArray(obj.filters)
        ? (obj.filters as SavedSegmentFilters)
        : {},
    date_created: toSafeIsoOrNull(obj.date_created) ?? new Date().toISOString(),
  };
}

export async function directusListSegments(
  ownerId: string,
  userToken: string
): Promise<{ data: SavedSegmentRecord[]; cloudBacked: boolean }> {
  const query = new URLSearchParams({
    'filter[owner_id][_eq]': ownerId,
    sort: '-date_created',
    limit: '50',
  });
  try {
    const rows = await directusRequest<unknown[]>(
      `/items/saved_segments?${query.toString()}`,
      { ...getServiceAuth(userToken) }
    );
    if (!Array.isArray(rows)) return { data: [], cloudBacked: true };
    return {
      data: rows.map((row) => normalizeSegmentRecord(row, ownerId)),
      cloudBacked: true,
    };
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 || status === 403 || status === 404) {
      return { data: [], cloudBacked: false };
    }
    throw err;
  }
}

export async function directusCreateSegment(
  ownerId: string,
  userToken: string,
  input: { name: string; filters: SavedSegmentFilters }
): Promise<{ data: SavedSegmentRecord | null; cloudBacked: boolean }> {
  try {
    const created = await directusRequest<unknown>('/items/saved_segments', {
      method: 'POST',
      ...getServiceAuth(userToken),
      body: {
        owner_id: ownerId,
        name: input.name,
        filters: input.filters,
      },
    });
    return {
      data: normalizeSegmentRecord(created, ownerId),
      cloudBacked: true,
    };
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 || status === 403 || status === 404) {
      return { data: null, cloudBacked: false };
    }
    throw err;
  }
}

export async function directusDeleteSegment(
  ownerId: string,
  userToken: string,
  segmentId: string
): Promise<{ ok: boolean; cloudBacked: boolean }> {
  if (!isValidId(segmentId)) throw new Error('Invalid segment ID.');
  try {
    const query = new URLSearchParams({
      'filter[id][_eq]': segmentId,
      'filter[owner_id][_eq]': ownerId,
      limit: '1',
    });
    const rows = await directusRequest<unknown[]>(
      `/items/saved_segments?${query.toString()}`,
      { ...getServiceAuth(userToken) }
    );
    if (!Array.isArray(rows) || !rows.length) {
      return { ok: false, cloudBacked: true };
    }
    await directusRequest(`/items/saved_segments/${encodeURIComponent(segmentId)}`, {
      method: 'DELETE',
      ...getServiceAuth(userToken),
    });
    return { ok: true, cloudBacked: true };
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 || status === 403 || status === 404) {
      return { ok: false, cloudBacked: false };
    }
    throw err;
  }
}

export async function directusListTokens(
  ownerId: string,
  userToken: string
): Promise<ExtensionTokenRecord[]> {
  const auth = getServiceAuth(userToken);
  const attempts: URLSearchParams[] = [
    new URLSearchParams({
      'filter[owner_id][_eq]': ownerId,
      fields: 'id,owner_id,label,token_prefix,is_active,last_used_at,total_synced,date_created',
      sort: '-date_created',
      limit: '50',
    }),
    new URLSearchParams({
      'filter[owner_id][_eq]': ownerId,
      fields: 'id,owner_id,label,token_prefix,is_active,last_used_at,total_synced',
      limit: '50',
    }),
    new URLSearchParams({
      'filter[owner_id][_eq]': ownerId,
      limit: '50',
    }),
  ];

  let lastErr: unknown;
  for (const query of attempts) {
    try {
      const rows = await directusRequest<unknown[]>(
        `/items/extension_tokens?${query.toString()}`,
        { ...auth }
      );
      if (!Array.isArray(rows)) return [];
      return rows.map((row) => normalizeTokenRecord(row, { owner_id: ownerId }));
    } catch (err) {
      lastErr = err;
      const status = (err as { status?: number })?.status;
      if (status !== 400 && status !== 403) {
        throw err;
      }
    }
  }

  throw lastErr;
}

export async function directusCreateToken(
  ownerId: string,
  userToken: string,
  input: { label: string; token_prefix: string; token_hash: string }
): Promise<ExtensionTokenRecord> {
  const created = await directusRequest<unknown>('/items/extension_tokens', {
    method: 'POST',
    ...getServiceAuth(userToken),
    body: {
      owner_id: ownerId,
      label: input.label,
      token_prefix: input.token_prefix,
      token_hash: input.token_hash,
      is_active: true,
      total_synced: 0,
    },
  });

  return normalizeTokenRecord(created, {
    id: crypto.randomUUID(),
    owner_id: ownerId,
    label: input.label,
    token_prefix: input.token_prefix,
    is_active: true,
    last_used_at: null,
    total_synced: 0,
    date_created: new Date().toISOString(),
  });
}

export async function directusRevokeToken(
  ownerId: string,
  userToken: string,
  tokenId: string
): Promise<void> {
  if (!isValidId(tokenId)) throw new Error('Invalid token ID.');
  const query = new URLSearchParams({
    'filter[id][_eq]': tokenId,
    'filter[owner_id][_eq]': ownerId,
    limit: '1',
  });
  const rows = await directusRequest<ExtensionTokenRecord[]>(
    `/items/extension_tokens?${query.toString()}`,
    { ...getServiceAuth(userToken) }
  );
  if (!Array.isArray(rows) || !rows.length) {
    const err = new Error('Token not found.') as Error & { status?: number };
    err.status = 404;
    throw err;
  }
  await directusRequest(`/items/extension_tokens/${encodeURIComponent(tokenId)}`, {
    method: 'DELETE',
    ...getServiceAuth(userToken),
  });
}

export async function directusListSyncLogs(
  ownerId: string,
  userToken: string
): Promise<SyncLogRecord[]> {
  const query = new URLSearchParams({
    'filter[owner_id][_eq]': ownerId,
    sort: '-date_created',
    limit: '25',
  });
  let rows: unknown[] | undefined;
  try {
    rows = await directusRequest<unknown[]>(`/items/sync_logs?${query.toString()}`, {
      ...getServiceAuth(userToken),
    });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 || status === 403) {
      query.delete('sort');
      rows = await directusRequest<unknown[]>(`/items/sync_logs?${query.toString()}`, {
        ...getServiceAuth(userToken),
      });
    } else {
      throw err;
    }
  }
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => normalizeSyncLogRecord(row));
}

export async function directusIngestExtensionBatch(params: {
  tokenHash: string;
  campaignName: string;
  keywords: string[];
  extensionVersion: string;
  leads: Array<
    Omit<
      LeadRecord,
      'id' | 'owner_id' | 'campaign_id' | 'lead_status' | 'tags' | 'notes' | 'date_created' | 'date_updated'
    >
  >;
}): Promise<{
  ownerId: string;
  campaignId: string;
  receivedCount: number;
  insertedCount: number;
  updatedCount: number;
  quotaSkippedCount: number;
  usage: AccountUsageSummary;
}> {
  const { adminToken } = getConfig();
  if (!adminToken) {
    throw new Error('Cloud sync service is not fully configured on the server.');
  }

  const tokenQuery = new URLSearchParams({
    'filter[token_hash][_eq]': params.tokenHash,
    'filter[is_active][_eq]': 'true',
    limit: '1',
  });
  const matchedTokens = await directusRequest<
    Array<ExtensionTokenRecord & { owner_id: unknown }>
  >(`/items/extension_tokens?${tokenQuery.toString()}`, { useAdmin: true });

  const rawTokenRecord = Array.isArray(matchedTokens) ? matchedTokens[0] : undefined;
  if (!rawTokenRecord) {
    const err = new Error('Invalid or revoked extension sync token.') as Error & {
      status?: number;
    };
    err.status = 401;
    throw err;
  }

  const tokenRecord = normalizeTokenRecord(rawTokenRecord);
  const ownerId = tokenRecord.owner_id;
  const usageBefore = await directusGetAccountUsage(ownerId);
  const remainingMonthlyQuota = usageBefore.remaining_leads_this_month;

  // Find or create campaign by name for this owner
  const campQuery = new URLSearchParams({
    'filter[owner_id][_eq]': ownerId,
    'filter[name][_eq]': params.campaignName,
    limit: '1',
  });
  const existingCamps = await directusRequest<ScrapeCampaign[]>(
    `/items/scrape_campaigns?${campQuery.toString()}`,
    { useAdmin: true }
  );

  let campaign = existingCamps[0];
  let createdNewCampaign = false;
  if (!campaign) {
    if (usageBefore.campaigns_count >= usageBefore.limits.maxCampaigns) {
      throw createQuotaError(
        `Campaign limit reached (${usageBefore.campaigns_count}/${usageBefore.limits.maxCampaigns} on ${usageBefore.plan_label} plan). Delete an old campaign or upgrade in MegaLead Cloud.`,
        402
      );
    }
    campaign = await directusRequest<ScrapeCampaign>('/items/scrape_campaigns', {
      method: 'POST',
      useAdmin: true,
      body: {
        owner_id: ownerId,
        name: params.campaignName,
        keywords: params.keywords,
        source: 'chrome_extension',
        total_leads: 0,
        enriched_count: 0,
        status: 'active',
      },
    });
    createdNewCampaign = true;
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let quotaSkippedCount = 0;
  let newEnriched = 0;

  // Preload owner's existing leads for fast, accurate cross-campaign deduplication
  // across maps_url_key, normalized phone digits, and non-generic website_host
  const existingKeyIndex = new Map<string, LeadRecord>();
  try {
    const existingQuery = new URLSearchParams({
      'filter[owner_id][_eq]': ownerId,
      limit: '1000',
    });
    const existingRows = await directusRequest<LeadRecord[]>(
      `/items/leads?${existingQuery.toString()}`,
      { useAdmin: true }
    );
    if (Array.isArray(existingRows)) {
      for (const row of existingRows) {
        if (!row || typeof row !== 'object') continue;
        const normalizedRow = normalizeLeadRecord(row);
        for (const k of getLeadDedupeKeys(normalizedRow)) {
          if (!existingKeyIndex.has(k)) {
            existingKeyIndex.set(k, normalizedRow);
          }
        }
      }
    }
  } catch {
    // Fallback to per-record lookup below if index preload fails
  }

  for (const lead of params.leads) {
    const hasEnrichment = Boolean(
      lead.primary_email || lead.social_links.length > 0 || lead.contact_page_url
    );

    const incomingKeys = getLeadDedupeKeys(lead);
    let existingLead: LeadRecord | undefined;
    for (const k of incomingKeys) {
      const hit = existingKeyIndex.get(k);
      if (hit) {
        existingLead = hit;
        break;
      }
    }

    if (!existingLead && lead.maps_url_key) {
      const dupQuery = new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        'filter[maps_url_key][_eq]': lead.maps_url_key,
        limit: '1',
      });
      const dups = await directusRequest<LeadRecord[]>(
        `/items/leads?${dupQuery.toString()}`,
        { useAdmin: true }
      );
      existingLead = dups[0];
    }

    if (!existingLead && lead.phone) {
      const phoneQuery = new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        'filter[phone][_eq]': lead.phone,
        limit: '1',
      });
      const dups = await directusRequest<LeadRecord[]>(
        `/items/leads?${phoneQuery.toString()}`,
        { useAdmin: true }
      );
      existingLead = dups[0];
    }

    const hostKey = normalizeHostKey(lead.website_host);
    if (!existingLead && hostKey) {
      const hostQuery = new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        'filter[website_host][_eq]': lead.website_host,
        limit: '1',
      });
      const dups = await directusRequest<LeadRecord[]>(
        `/items/leads?${hostQuery.toString()}`,
        { useAdmin: true }
      );
      existingLead = dups[0];
    }

    if (existingLead) {
      // Smart non-destructive merge: enriches existing record while preserving
      // user-authored CRM status, tags, notes, and any earlier website enrichment
      const mergedPatch = mergeLeadDataNonDestructive(existingLead, lead, {
        preserveCampaignId: true,
        mergeCrmFields: false,
      });
      await directusWriteLeadWithFallback(
        `/items/leads/${encodeURIComponent(existingLead.id)}`,
        {
          method: 'PATCH',
          useAdmin: true,
          body: mergedPatch as Record<string, unknown>,
        }
      );
      const updatedInMem: LeadRecord = normalizeLeadRecord({ ...existingLead, ...mergedPatch });
      for (const k of getLeadDedupeKeys(updatedInMem)) {
        existingKeyIndex.set(k, updatedInMem);
      }
      updatedCount += 1;
    } else {
      if (insertedCount >= remainingMonthlyQuota) {
        quotaSkippedCount += 1;
        continue;
      }
      const created = await directusWriteLeadWithFallback<LeadRecord>('/items/leads', {
        method: 'POST',
        useAdmin: true,
        body: {
          ...lead,
          owner_id: ownerId,
          campaign_id: campaign.id,
          lead_status: 'new',
          tags: [],
          notes: '',
        },
      });
      if (created && created.id) {
        const createdNorm = normalizeLeadRecord(created);
        for (const k of getLeadDedupeKeys(createdNorm)) {
          existingKeyIndex.set(k, createdNorm);
        }
      }
      insertedCount += 1;
      if (hasEnrichment) newEnriched += 1;
    }
  }

  if (insertedCount === 0 && updatedCount === 0 && quotaSkippedCount > 0) {
    throw createQuotaError(
      `Monthly lead quota reached (${usageBefore.leads_this_month}/${usageBefore.limits.monthlyLeads} leads on ${usageBefore.plan_label} plan). Upgrade your plan in MegaLead Cloud to sync more leads.`,
      402
    );
  }

  const mergedKeywords = Array.from(
    new Set([...(Array.isArray(campaign.keywords) ? campaign.keywords : []), ...params.keywords])
  );

  await directusRequest(`/items/scrape_campaigns/${encodeURIComponent(campaign.id)}`, {
    method: 'PATCH',
    useAdmin: true,
    body: {
      keywords: mergedKeywords,
      total_leads: (campaign.total_leads || 0) + insertedCount,
      enriched_count: (campaign.enriched_count || 0) + newEnriched,
    },
  });

  await directusRequest(
    `/items/extension_tokens/${encodeURIComponent(tokenRecord.id)}`,
    {
      method: 'PATCH',
      useAdmin: true,
      body: {
        last_used_at: new Date().toISOString(),
        total_synced: (tokenRecord.total_synced || 0) + insertedCount + updatedCount,
      },
    }
  );

  await directusRequest('/items/sync_logs', {
    method: 'POST',
    useAdmin: true,
    body: {
      owner_id: ownerId,
      campaign_id: campaign.id,
      token_id: tokenRecord.id,
      received_count: params.leads.length,
      inserted_count: insertedCount,
      updated_count: updatedCount,
      extension_version: params.extensionVersion,
    },
  }).catch(() => {
    // sync_logs is optional if not yet created in Directus
  });

  const usageAfter = buildAccountUsageSummary({
    plan: usageBefore.plan,
    monthlyLeadLimitOverride: usageBefore.limits.monthlyLeads,
    leadsThisMonth: usageBefore.leads_this_month + insertedCount,
    totalLeads: usageBefore.total_leads + insertedCount,
    campaignsCount: usageBefore.campaigns_count + (createdNewCampaign ? 1 : 0),
    activeTokens: usageBefore.active_tokens,
    savedViewsCount: usageBefore.saved_views_count,
  });

  return {
    ownerId,
    campaignId: campaign.id,
    receivedCount: params.leads.length,
    insertedCount,
    updatedCount,
    quotaSkippedCount,
    usage: usageAfter,
  };
}
