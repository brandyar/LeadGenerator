import type {
  AccountUsageSummary,
  CloudUser,
  ExtensionSyncLeadInput,
  ExtensionTokenRecord,
  LeadRecord,
  LeadStatus,
  LeadsQueryParams,
  PaginatedLeadsResponse,
  SavedSegmentFilters,
  SavedSegmentRecord,
  ScrapeCampaign,
  SyncLogRecord,
  WebsiteEnrichmentEntry,
} from '../types';

// Auth token is held strictly in JS memory (never written to localStorage/sessionStorage)
let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    customToken?: string;
    signal?: AbortSignal;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MapLeadCloud',
  };

  const token = options.customToken ?? memoryAuthToken;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    credentials: 'same-origin',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchCurrentSession(): Promise<{ user: CloudUser } | null> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: {
        'X-Requested-With': 'MapLeadCloud',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as { user?: CloudUser } | null;
    if (data?.user && typeof data.user === 'object' && typeof data.user.id === 'string') {
      return { user: data.user };
    }
    return null;
  } catch {
    return null;
  }
}

export async function downloadChromeExtension(): Promise<void> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'MapLeadCloud',
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }
  const res = await fetch('/api/extension/download', {
    method: 'GET',
    credentials: 'same-origin',
    headers,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not download Chrome extension.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'megalead-chrome-extension.zip';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function registerAccount(payload: {
  email: string;
  password: string;
  first_name: string;
  last_name: string;
}): Promise<{ accessToken: string; user: CloudUser }> {
  return apiRequest('/api/auth/register', { method: 'POST', body: payload });
}

export function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<{ accessToken: string; user: CloudUser }> {
  return apiRequest('/api/auth/login', { method: 'POST', body: payload });
}

export function logoutAccount(): Promise<{ ok: boolean }> {
  return apiRequest('/api/auth/logout', { method: 'POST' });
}

export function fetchAccountUsage(): Promise<{ data: AccountUsageSummary }> {
  return apiRequest('/api/account/usage');
}

export function fetchCampaigns(): Promise<{ data: ScrapeCampaign[] }> {
  return apiRequest('/api/campaigns');
}

export function createCampaign(payload: {
  name: string;
  keywords: string[];
}): Promise<{ data: ScrapeCampaign }> {
  return apiRequest('/api/campaigns', { method: 'POST', body: payload });
}

export function deleteCampaign(
  id: string,
  options?: { deleteLeads?: boolean }
): Promise<{ ok: boolean; deletedLeadsCount?: number; detachedLeadsCount?: number }> {
  const qs = options?.deleteLeads ? '?delete_leads=1' : '?delete_leads=0';
  return apiRequest(`/api/campaigns/${encodeURIComponent(String(id))}${qs}`, {
    method: 'DELETE',
  });
}

export function fetchLeads(
  params: LeadsQueryParams = {},
  signal?: AbortSignal
): Promise<PaginatedLeadsResponse> {
  const qs = new URLSearchParams();
  qs.set('page', String(params.page && params.page > 0 ? Math.floor(params.page) : 1));
  qs.set('page_size', String(params.pageSize && params.pageSize > 0 ? Math.floor(params.pageSize) : 50));

  if (params.campaignId !== undefined && params.campaignId !== null) {
    const normalizedCamp = String(params.campaignId).trim();
    if (normalizedCamp && normalizedCamp !== 'all') {
      qs.set('campaign_id', normalizedCamp);
    }
  }
  if (params.search && params.search.trim()) {
    qs.set('search', params.search.trim());
  }
  if (params.status && params.status !== 'all') {
    qs.set('status', params.status);
  }
  if (params.signal && params.signal !== 'all') {
    qs.set('signal', params.signal);
  }
  if (params.city && params.city !== 'all') {
    qs.set('city', params.city);
  }
  if (params.tag && params.tag !== 'all') {
    qs.set('tag', params.tag);
  }
  if (params.ratingFilter && params.ratingFilter !== 'all') {
    qs.set('rating', params.ratingFilter);
  }
  if (params.hasEmail) {
    qs.set('has_email', '1');
  }
  if (params.hasWebsite) {
    qs.set('has_website', '1');
  }
  if (params.hasPhone) {
    qs.set('has_phone', '1');
  }
  if (params.sortBy) {
    qs.set('sort', params.sortBy);
  }
  if (params.includeSummary === false) {
    qs.set('include_summary', '0');
  } else if (params.includeSummary === true) {
    qs.set('include_summary', '1');
  }
  if (params.refresh) {
    qs.set('refresh', '1');
  }

  return apiRequest(`/api/leads?${qs.toString()}`, { signal });
}

export function createLead(
  payload: ExtensionSyncLeadInput & { campaign_id?: string | null; notes?: string }
): Promise<{ data: LeadRecord }> {
  return apiRequest('/api/leads', { method: 'POST', body: payload });
}

export function updateLead(
  id: string,
  patch: { lead_status?: LeadStatus; notes?: string; tags?: string[] }
): Promise<{ data: LeadRecord }> {
  return apiRequest(`/api/leads/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export function deleteLead(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/leads/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function bulkUpdateLeads(payload: {
  lead_ids: string[];
  lead_status?: LeadStatus;
  add_tag?: string;
  remove_tag?: string;
}): Promise<{ data: LeadRecord[]; updatedCount: number }> {
  return apiRequest('/api/leads/bulk-update', {
    method: 'POST',
    body: payload,
  });
}

export function bulkDeleteLeads(
  leadIds: string[]
): Promise<{ ok: boolean; deletedCount: number }> {
  return apiRequest('/api/leads/bulk-delete', {
    method: 'POST',
    body: { lead_ids: leadIds },
  });
}

export function deduplicateLeads(): Promise<{
  ok: boolean;
  mergedGroups: number;
  removedCount: number;
  remainingCount: number;
}> {
  return apiRequest('/api/leads/deduplicate', { method: 'POST' });
}

export function fetchSavedSegments(): Promise<{
  data: SavedSegmentRecord[];
  cloudBacked: boolean;
}> {
  return apiRequest('/api/segments');
}

export function createSavedSegment(payload: {
  name: string;
  filters: SavedSegmentFilters;
}): Promise<{
  data: SavedSegmentRecord | null;
  cloudBacked: boolean;
}> {
  return apiRequest('/api/segments', { method: 'POST', body: payload });
}

export function deleteSavedSegment(
  id: string
): Promise<{ ok: boolean; cloudBacked: boolean }> {
  return apiRequest(`/api/segments/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchExtensionTokens(): Promise<{ data: ExtensionTokenRecord[] }> {
  return apiRequest('/api/tokens');
}

export function createExtensionToken(label: string): Promise<{
  data: ExtensionTokenRecord;
  plain_token: string;
}> {
  return apiRequest('/api/tokens', { method: 'POST', body: { label } });
}

export function revokeExtensionToken(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchSyncLogs(): Promise<{ data: SyncLogRecord[] }> {
  return apiRequest('/api/sync-logs');
}

export function sendExtensionSyncTest(
  rawExtensionToken: string,
  payload: {
    campaign_name: string;
    keywords: string[];
    extension_version: string;
    leads: ExtensionSyncLeadInput[];
    websiteEnrichment?: Record<string, WebsiteEnrichmentEntry>;
  }
): Promise<{
  ok: boolean;
  campaignId: string;
  receivedCount: number;
  insertedCount: number;
  updatedCount: number;
  quotaSkippedCount?: number;
}> {
  return apiRequest('/api/extension/sync', {
    method: 'POST',
    body: payload,
    customToken: rawExtensionToken,
  });
}

export function safeHref(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export const LEAD_STATUS_META: Record<
  LeadStatus,
  { label: string; textClass: string }
> = {
  new: { label: 'New', textClass: 'text-slate-700' },
  qualified: { label: 'Qualified', textClass: 'text-blue-700' },
  contacted: { label: 'Contacted', textClass: 'text-amber-700' },
  replied: { label: 'Replied', textClass: 'text-emerald-700' },
  won: { label: 'Won', textClass: 'text-emerald-800 font-semibold' },
  archived: { label: 'Archived', textClass: 'text-slate-400' },
};

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso || (typeof iso !== 'string' && typeof iso !== 'number')) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export async function downloadServerLeadsCsv(params: {
  leadIds?: string[];
  campaignId?: string;
  filters?: SavedSegmentFilters;
  filenamePrefix?: string;
}): Promise<{
  exportedCount: number;
  totalRequested: number;
  exportLimit: number | null;
  truncated: boolean;
  planLabel: string;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MapLeadCloud',
  };
  if (memoryAuthToken) {
    headers.Authorization = `Bearer ${memoryAuthToken}`;
  }

  const res = await fetch('/api/leads/export', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      lead_ids: params.leadIds,
      campaign_id: params.campaignId,
      filters: params.filters,
    }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Export failed (${res.status})`);
  }

  const exportedCount = Number(res.headers.get('X-Export-Row-Count') || '0');
  const totalRequested = Number(res.headers.get('X-Export-Total-Requested') || '0');
  const rawLimit = res.headers.get('X-Export-Limit');
  const exportLimit = rawLimit && rawLimit !== 'unlimited' ? Number(rawLimit) : null;
  const truncated = res.headers.get('X-Export-Truncated') === '1';
  const planLabel = res.headers.get('X-Plan-Label') || 'Free';

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const prefix = params.filenamePrefix || 'megalead-cloud-export';
  a.href = url;
  a.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  return {
    exportedCount,
    totalRequested,
    exportLimit,
    truncated,
    planLabel,
  };
}
