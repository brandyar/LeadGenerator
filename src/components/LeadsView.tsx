import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  Mail,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import type {
  ExtensionSyncLeadInput,
  LeadRecord,
  LeadStatus,
  ScrapeCampaign,
} from '../types';
import {
  exportLeadsToCsv,
  LEAD_STATUS_META,
  safeHref,
} from '../lib/api';

interface LeadsViewProps {
  leads: LeadRecord[];
  campaigns: ScrapeCampaign[];
  selectedCampaignId: string;
  onSelectCampaign: (campaignId: string) => void;
  loading: boolean;
  onSelectLead: (lead: LeadRecord) => void;
  onUpdateStatus: (leadId: string, status: LeadStatus) => Promise<void>;
  onCreateLead: (
    payload: ExtensionSyncLeadInput & { campaign_id?: string | null; notes?: string }
  ) => Promise<void>;
  onGoToExtension: () => void;
}

type QuickFilter = 'all' | 'has_email' | 'has_social' | 'new' | 'contacted';

function extractSocialBadges(lead: LeadRecord): Array<{ label: string; url: string }> {
  const candidates: Array<{ label: string; raw: string }> = [
    { label: 'IG', raw: lead.instagram_url },
    { label: 'LI', raw: lead.linkedin_url },
    { label: 'FB', raw: lead.facebook_url },
    { label: 'YT', raw: lead.youtube_url },
    { label: 'TT', raw: lead.tiktok_url },
    { label: 'X', raw: lead.twitter_url },
  ];
  const valid: Array<{ label: string; url: string }> = [];
  for (const item of candidates) {
    const clean = safeHref(item.raw);
    if (clean) valid.push({ label: item.label, url: clean });
  }
  return valid;
}

export function LeadsView({
  leads,
  campaigns,
  selectedCampaignId,
  onSelectCampaign,
  loading,
  onSelectLead,
  onUpdateStatus,
  onCreateLead,
  onGoToExtension,
}: LeadsViewProps) {
  const [search, setSearch] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [showAddModal, setShowAddModal] = useState(false);

  // Add lead form state
  const [businessName, setBusinessName] = useState('');
  const [category, setCategory] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [keyword, setKeyword] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [savingLead, setSavingLead] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const total = leads.length;
    const withEmail = leads.filter((l) => Boolean(l.primary_email)).length;
    const withSocial = leads.filter((l) => extractSocialBadges(l).length > 0).length;
    const enriched = leads.filter((l) => l.website_status === 'complete').length;
    const enrichRate = total > 0 ? Math.round((enriched / total) * 100) : 0;
    return { total, withEmail, withSocial, enriched, enrichRate };
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (quickFilter === 'has_email' && !lead.primary_email) return false;
      if (quickFilter === 'has_social' && extractSocialBadges(lead).length === 0) return false;
      if (quickFilter === 'new' && lead.lead_status !== 'new') return false;
      if (
        quickFilter === 'contacted' &&
        !['contacted', 'replied', 'won'].includes(lead.lead_status)
      ) {
        return false;
      }

      if (!q) return true;
      return (
        lead.business_name.toLowerCase().includes(q) ||
        lead.category.toLowerCase().includes(q) ||
        lead.primary_email.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q) ||
        lead.city.toLowerCase().includes(q) ||
        lead.country.toLowerCase().includes(q) ||
        lead.keyword.toLowerCase().includes(q) ||
        lead.website.toLowerCase().includes(q)
      );
    });
  }, [leads, search, quickFilter]);

  async function handleAddLead(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    setSavingLead(true);
    try {
      await onCreateLead({
        business_name: businessName,
        category,
        phone,
        website,
        emails: emailInput ? [emailInput] : [],
        instagram_url: instagramUrl,
        city,
        country,
        keyword,
        campaign_id: campaignId || null,
      });
      setBusinessName('');
      setCategory('');
      setPhone('');
      setWebsite('');
      setEmailInput('');
      setInstagramUrl('');
      setCity('');
      setCountry('');
      setKeyword('');
      setShowAddModal(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create lead.');
    } finally {
      setSavingLead(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* 4-column flat KPI summary strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-5">
          <div className="text-xs text-slate-500">Total Leads</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.total}
          </div>
          <div className="text-xs text-slate-400 mt-1">Synced from Maps & manual entry</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Public Emails</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.withEmail}
          </div>
          <div className="text-xs text-slate-400 mt-1">Extracted from website homepages</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Social Profiles</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.withSocial}
          </div>
          <div className="text-xs text-slate-400 mt-1">IG, LinkedIn, FB, YouTube, TikTok, X</div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">Websites Enriched</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.enriched}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Coverage rate: <span className="font-mono tabular-nums">{metrics.enrichRate}%</span>
          </div>
        </div>
      </div>

      {/* Filter & Actions Bar + High-Density Table */}
      <div className="bg-white border border-slate-200 rounded-xl">
        <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search business, email, phone, city, keyword..."
                className="w-full h-9 pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
              />
            </div>

            <select
              value={selectedCampaignId}
              onChange={(e) => onSelectCampaign(e.target.value)}
              aria-label="Filter by campaign"
              className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="all">All Campaigns ({campaigns.length})</option>
              {campaigns.map((camp) => (
                <option key={camp.id} value={camp.id}>
                  {camp.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
              {(
                [
                  ['all', 'All'],
                  ['has_email', 'Has Email'],
                  ['has_social', 'Has Social'],
                  ['new', 'New'],
                  ['contacted', 'Outreach'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQuickFilter(key)}
                  className={`px-3 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    quickFilter === key
                      ? 'bg-white text-slate-900 font-medium shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => exportLeadsToCsv(filteredLeads)}
              disabled={filteredLeads.length === 0}
              className="h-9 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="h-9 px-3.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Lead</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="px-4 h-12 flex items-center gap-4 animate-pulse">
                <div className="h-3.5 bg-slate-200 rounded w-48" />
                <div className="h-3.5 bg-slate-100 rounded w-36" />
                <div className="h-3.5 bg-slate-100 rounded w-28" />
                <div className="h-3.5 bg-slate-100 rounded w-20 ml-auto" />
              </div>
            ))}
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              {leads.length === 0
                ? 'No leads synced yet'
                : 'No leads match your current filter'}
            </p>
            <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
              {leads.length === 0
                ? 'Generate a personal sync token in Extension Sync to push leads directly from your Google Maps Chrome extension.'
                : 'Try adjusting your search query or switching the status filter back to All.'}
            </p>
            {leads.length === 0 && (
              <button
                type="button"
                onClick={onGoToExtension}
                className="mt-4 h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
              >
                Configure Extension Sync
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-4 font-medium">Business</th>
                  <th className="py-2.5 px-4 font-medium">Email</th>
                  <th className="py-2.5 px-4 font-medium">Socials</th>
                  <th className="py-2.5 px-4 font-medium">Phone & Website</th>
                  <th className="py-2.5 px-4 font-medium text-right">Rating</th>
                  <th className="py-2.5 px-4 font-medium">CRM Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredLeads.map((lead) => {
                  const socials = extractSocialBadges(lead);
                  const websiteHref = safeHref(lead.website);
                  const locationText = [lead.city, lead.country].filter(Boolean).join(', ');

                  return (
                    <tr
                      key={lead.id}
                      onClick={() => onSelectLead(lead)}
                      className="hover:bg-slate-50/90 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-4 max-w-[270px]">
                        <div className="font-semibold text-slate-900 truncate">
                          {lead.business_name}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 truncate">
                          <span>{lead.category || 'Uncategorized'}</span>
                          {locationText && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{locationText}</span>
                            </>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 max-w-[220px]">
                        {lead.primary_email ? (
                          <div className="flex items-center gap-1.5 text-slate-700 font-mono text-[11px] truncate">
                            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{lead.primary_email}</span>
                            {lead.emails.length > 1 && (
                              <span className="text-slate-400 shrink-0">
                                +{lead.emails.length - 1}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            {lead.website_status === 'no_website'
                              ? 'No website'
                              : lead.website_status === 'failed'
                              ? 'Scan failed'
                              : 'None found'}
                          </span>
                        )}
                      </td>

                      <td
                        className="py-3 px-4 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {socials.length > 0 ? (
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            {socials.map((item, idx) => (
                              <React.Fragment key={item.label}>
                                {idx > 0 && (
                                  <span className="text-slate-300" aria-hidden="true">
                                    /
                                  </span>
                                )}
                                <a
                                  href={item.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-blue-600 hover:text-blue-800 hover:underline"
                                >
                                  {item.label}
                                </a>
                              </React.Fragment>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td
                        className="py-3 px-4 max-w-[200px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="font-mono text-[11px] text-slate-700 tabular-nums truncate">
                          {lead.phone || '—'}
                        </div>
                        {websiteHref && (
                          <a
                            href={websiteHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 hover:text-blue-600 mt-0.5 max-w-[180px] truncate"
                          >
                            <span className="truncate">
                              {websiteHref.replace(/^https?:\/\/(www\.)?/, '')}
                            </span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {lead.rating !== null ? (
                          <div className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-800">
                            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                            <span>{lead.rating.toFixed(1)}</span>
                            {lead.reviews_count !== null && (
                              <span className="text-slate-400">({lead.reviews_count})</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td
                        className="py-3 px-4 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          aria-label={`Change CRM stage for ${lead.business_name}`}
                          value={lead.lead_status}
                          onChange={(e) =>
                            onUpdateStatus(lead.id, e.target.value as LeadStatus)
                          }
                          className={`h-8 px-2 text-xs bg-transparent border border-slate-200 rounded-md hover:border-slate-300 focus:outline-none focus:border-blue-600 ${
                            LEAD_STATUS_META[lead.lead_status]?.textClass || 'text-slate-700'
                          }`}
                        >
                          {(Object.keys(LEAD_STATUS_META) as LeadStatus[]).map((statusKey) => (
                            <option key={statusKey} value={statusKey}>
                              {LEAD_STATUS_META[statusKey].label}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">Add Business Lead</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddLead} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Business name *
                  </label>
                  <input
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Studio Dentistico Brera"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <input
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Dental clinic"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone
                  </label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+39 02 ..."
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder="info@business.com"
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Website
                  </label>
                  <input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://example.com"
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Instagram URL
                  </label>
                  <input
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                    placeholder="https://instagram.com/..."
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    City
                  </label>
                  <input
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Milan"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Country
                  </label>
                  <input
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="Italy"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Keyword
                  </label>
                  <input
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="Dentists in Milan"
                    className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Campaign
                </label>
                <select
                  value={campaignId}
                  onChange={(e) => setCampaignId(e.target.value)}
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="">No campaign</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {formError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="h-9 px-4 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingLead}
                  className="h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingLead ? 'Saving...' : 'Save Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
