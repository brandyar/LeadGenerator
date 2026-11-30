import type {
  CloudUser,
  ExtensionSyncLeadInput,
  ExtensionTokenRecord,
  LeadRecord,
  LeadStatus,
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
  a.download = 'maplead-chrome-extension.zip';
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

export function fetchCampaigns(): Promise<{ data: ScrapeCampaign[] }> {
  return apiRequest('/api/campaigns');
}

export function createCampaign(payload: {
  name: string;
  keywords: string[];
}): Promise<{ data: ScrapeCampaign }> {
  return apiRequest('/api/campaigns', { method: 'POST', body: payload });
}

export function deleteCampaign(id: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function fetchLeads(campaignId?: string): Promise<{ data: LeadRecord[] }> {
  const qs =
    campaignId && campaignId !== 'all'
      ? `?campaign_id=${encodeURIComponent(campaignId)}`
      : '';
  return apiRequest(`/api/leads${qs}`);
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

export function exportLeadsToCsv(leads: LeadRecord[]) {
  const headers = [
    'Business Name',
    'Category',
    'Phone Number',
    'Website',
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
    'Notes',
    'Scraped At',
  ];

  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = leads.map((lead) =>
    [
      lead.business_name,
      lead.category,
      lead.phone,
      lead.website,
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
      lead.emails.join('; '),
      lead.social_links.join('; '),
      lead.instagram_url,
      lead.linkedin_url,
      lead.facebook_url,
      lead.youtube_url,
      lead.tiktok_url,
      lead.twitter_url,
      lead.website_checked_at ?? '',
      lead.google_maps_url,
      lead.keyword,
      LEAD_STATUS_META[lead.lead_status]?.label || lead.lead_status,
      lead.notes,
      lead.scraped_at,
    ]
      .map(escapeCsv)
      .join(',')
  );

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `maplead-cloud-export-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
