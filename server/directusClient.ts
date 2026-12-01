import crypto from 'crypto';
import type {
  CloudUser,
  ExtensionTokenRecord,
  LeadRecord,
  LeadStatus,
  ScrapeCampaign,
  SyncLogRecord,
} from '../src/types.ts';
import { isValidId, validateDirectusBaseUrl } from './validation.ts';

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

async function directusRequest<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
    useAdmin?: boolean;
  } = {}
): Promise<T> {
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
    return undefined as T;
  }

  const payload = (await res.json().catch(() => ({}))) as {
    data?: T;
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

  return payload.data as T;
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
  const me = await directusRequest<{
    id: string;
    email: string;
    first_name?: string;
    last_name?: string;
    plan?: string;
  }>('/users/me?fields=id,email,first_name,last_name,plan', {
    token: accessToken,
  });

  return {
    id: toSafeString(me?.id, ''),
    email: toSafeString(me?.email, ''),
    first_name: toSafeString(me?.first_name, ''),
    last_name: toSafeString(me?.last_name, ''),
    plan: toSafeString(me?.plan, 'free'),
  };
}

function getServiceAuth(userToken: string) {
  const { adminToken } = getConfig();
  return adminToken ? { useAdmin: true as const } : { token: userToken };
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
    .map((row) => ({
      ...row,
      keywords: Array.isArray(row.keywords) ? row.keywords : [],
    }));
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
  return directusRequest<ScrapeCampaign>('/items/scrape_campaigns', {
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
}

export async function directusDeleteCampaign(
  ownerId: string,
  userToken: string,
  campaignId: string
): Promise<void> {
  if (!isValidId(campaignId)) throw new Error('Invalid campaign ID.');
  const query = new URLSearchParams({
    'filter[id][_eq]': campaignId,
    'filter[owner_id][_eq]': ownerId,
    limit: '1',
  });
  const rows = await directusRequest<ScrapeCampaign[]>(
    `/items/scrape_campaigns?${query.toString()}`,
    { ...getServiceAuth(userToken) }
  );
  if (!rows.length) {
    const err = new Error('Campaign not found.') as Error & { status?: number };
    err.status = 404;
    throw err;
  }
  await directusRequest(`/items/scrape_campaigns/${encodeURIComponent(campaignId)}`, {
    method: 'DELETE',
    ...getServiceAuth(userToken),
  });
}

export async function directusListLeads(
  ownerId: string,
  userToken: string,
  campaignId?: string
): Promise<LeadRecord[]> {
  const query = new URLSearchParams({
    'filter[owner_id][_eq]': ownerId,
    sort: '-date_created',
    limit: '250',
  });
  if (campaignId && isValidId(campaignId)) {
    query.set('filter[campaign_id][_eq]', campaignId);
  }
  let items: LeadRecord[] | undefined;
  try {
    items = await directusRequest<LeadRecord[]>(`/items/leads?${query.toString()}`, {
      ...getServiceAuth(userToken),
    });
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 400 || status === 403) {
      query.delete('sort');
      items = await directusRequest<LeadRecord[]>(`/items/leads?${query.toString()}`, {
        ...getServiceAuth(userToken),
      });
    } else {
      throw err;
    }
  }
  if (!Array.isArray(items)) return [];
  return items
    .filter((item): item is LeadRecord => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      ...item,
      emails: Array.isArray(item.emails) ? item.emails : [],
      social_links: Array.isArray(item.social_links) ? item.social_links : [],
      tags: Array.isArray(item.tags) ? item.tags : [],
    }));
}

export async function directusCreateLead(
  ownerId: string,
  userToken: string,
  leadData: Omit<LeadRecord, 'id' | 'owner_id' | 'date_created' | 'date_updated'>
): Promise<LeadRecord> {
  return directusRequest<LeadRecord>('/items/leads', {
    method: 'POST',
    ...getServiceAuth(userToken),
    body: {
      ...leadData,
      owner_id: ownerId,
    },
  });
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

  return directusRequest<LeadRecord>(`/items/leads/${encodeURIComponent(leadId)}`, {
    method: 'PATCH',
    ...getServiceAuth(userToken),
    body: patch,
  });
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
  campaignId: string;
  receivedCount: number;
  insertedCount: number;
  updatedCount: number;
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
  if (!campaign) {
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
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let newEnriched = 0;

  for (const lead of params.leads) {
    const hasEnrichment = Boolean(
      lead.primary_email || lead.social_links.length > 0
    );

    let existingLead: LeadRecord | undefined;
    if (lead.maps_url_key) {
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

    if (!existingLead && !lead.maps_url_key && lead.category === 'Web Contact' && lead.website_host) {
      const hostQuery = new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        'filter[website_host][_eq]': lead.website_host,
        'filter[category][_eq]': 'Web Contact',
        limit: '1',
      });
      const dups = await directusRequest<LeadRecord[]>(
        `/items/leads?${hostQuery.toString()}`,
        { useAdmin: true }
      );
      existingLead = dups[0];
    }

    if (!existingLead && !lead.maps_url_key && lead.primary_email) {
      const emailQuery = new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        'filter[primary_email][_eq]': lead.primary_email,
        limit: '1',
      });
      if (lead.category !== 'Web Contact' && lead.business_name) {
        emailQuery.set('filter[business_name][_eq]', lead.business_name);
      }
      const dups = await directusRequest<LeadRecord[]>(
        `/items/leads?${emailQuery.toString()}`,
        { useAdmin: true }
      );
      existingLead = dups[0];
    }

    if (!existingLead && !lead.maps_url_key && lead.business_name && lead.website) {
      const listRowQuery = new URLSearchParams({
        'filter[owner_id][_eq]': ownerId,
        'filter[business_name][_eq]': lead.business_name,
        'filter[website][_eq]': lead.website,
        limit: '1',
      });
      const dups = await directusRequest<LeadRecord[]>(
        `/items/leads?${listRowQuery.toString()}`,
        { useAdmin: true }
      );
      existingLead = dups[0];
    }

    if (existingLead) {
      await directusRequest(`/items/leads/${encodeURIComponent(existingLead.id)}`, {
        method: 'PATCH',
        useAdmin: true,
        body: {
          ...lead,
          campaign_id: campaign.id,
        },
      });
      updatedCount += 1;
    } else {
      await directusRequest('/items/leads', {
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
      insertedCount += 1;
      if (hasEnrichment) newEnriched += 1;
    }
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
        total_synced: (tokenRecord.total_synced || 0) + params.leads.length,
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

  return {
    campaignId: campaign.id,
    receivedCount: params.leads.length,
    insertedCount,
    updatedCount,
  };
}
