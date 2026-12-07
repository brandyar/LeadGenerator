import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  ExternalLink,
  FileText,
  GitMerge,
  Loader2,
  Mail,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AccountUsageSummary,
  ExtensionSyncLeadInput,
  LeadRecord,
  LeadSortKey,
  LeadStatus,
  LeadsPaginationMeta,
  LeadsQueryParams,
  LeadsSummaryMeta,
  OpportunitySignalId,
  RatingRangeFilter,
  SavedSegmentFilters,
  SavedSegmentRecord,
  ScrapeCampaign,
} from '../types';
import { LEAD_STATUS_META, safeHref } from '../lib/api';
import {
  evaluateLeadIntelligence,
  type LeadIntelligence,
} from '../lib/leadIntelligence';
import { useI18n } from '../lib/i18n';

interface LeadsViewProps {
  leads: LeadRecord[];
  pagination: LeadsPaginationMeta;
  summary: LeadsSummaryMeta | null;
  query: LeadsQueryParams;
  onQueryChange: (
    patch: Partial<LeadsQueryParams>,
    options?: { includeSummary?: boolean; replace?: boolean }
  ) => void;
  campaigns: ScrapeCampaign[];
  segments: SavedSegmentRecord[];
  accountUsage: AccountUsageSummary | null;
  loading: boolean;
  loadingLeads: boolean;
  onSelectLead: (lead: LeadRecord) => void;
  onUpdateStatus: (leadId: string, status: LeadStatus) => Promise<void>;
  onBulkUpdateLeads: (payload: {
    lead_ids: string[];
    lead_status?: LeadStatus;
    add_tag?: string;
    remove_tag?: string;
  }) => Promise<void>;
  onBulkDeleteLeads: (leadIds: string[]) => Promise<void>;
  onDeduplicateLeads: () => Promise<void>;
  onSaveSegment: (name: string, filters: SavedSegmentFilters) => Promise<void>;
  onDeleteSegment: (segmentId: string) => Promise<void>;
  onExportLeads: (options: {
    leadIds?: string[];
    filters?: SavedSegmentFilters;
    filenamePrefix?: string;
  }) => Promise<void>;
  onCreateLead: (
    payload: ExtensionSyncLeadInput & { campaign_id?: string | null; notes?: string }
  ) => Promise<void>;
  onGoToExtension: () => void;
}

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function buildPaginationSlots(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const slots: Array<number | 'ellipsis'> = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) {
    slots.push('ellipsis');
  } else {
    for (let p = 2; p < windowStart; p++) slots.push(p);
  }

  for (let p = windowStart; p <= windowEnd; p++) {
    slots.push(p);
  }

  if (windowEnd < totalPages - 1) {
    slots.push('ellipsis');
  } else {
    for (let p = windowEnd + 1; p < totalPages; p++) slots.push(p);
  }

  slots.push(totalPages);
  return slots;
}

const SIGNAL_TAB_IDS: Array<OpportunitySignalId | 'all'> = [
  'all',
  'no_website',
  'low_reputation',
  'missing_socials',
  'verified_email',
  'multi_channel',
];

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
  pagination,
  summary,
  query,
  onQueryChange,
  campaigns,
  segments,
  accountUsage,
  loading,
  loadingLeads,
  onSelectLead,
  onUpdateStatus,
  onBulkUpdateLeads,
  onBulkDeleteLeads,
  onDeduplicateLeads,
  onSaveSegment,
  onDeleteSegment,
  onExportLeads,
  onCreateLead,
  onGoToExtension,
}: LeadsViewProps) {
  const { t, getLeadStatusLabel, getSignalMeta, getPlanLabel } = useI18n();
  const tableCardRef = useRef<HTMLDivElement | null>(null);
  const searchTimerRef = useRef<number | null>(null);

  // Active filter values derived from server-paginated query state
  const selectedCampaignId = query.campaignId || 'all';
  const signalFilter: OpportunitySignalId | 'all' = query.signal || 'all';
  const statusFilter: LeadStatus | 'all' = query.status || 'all';
  const cityFilter = query.city || 'all';
  const tagFilter = query.tag || 'all';
  const ratingFilter: RatingRangeFilter = query.ratingFilter || 'all';
  const hasEmailOnly = Boolean(query.hasEmail);
  const hasWebsiteOnly = Boolean(query.hasWebsite);
  const hasPhoneOnly = Boolean(query.hasPhone);
  const sortBy: LeadSortKey = query.sortBy || 'score_desc';

  // Local input buffer for debounced search
  const [searchInput, setSearchInput] = useState(query.search || '');
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  // Saved segments UI state
  const [activeSegmentId, setActiveSegmentId] = useState<string | null>(null);
  const [showSaveViewInput, setShowSaveViewInput] = useState(false);
  const [newSegmentName, setNewSegmentName] = useState('');
  const [savingSegment, setSavingSegment] = useState(false);

  // Multi-row bulk selection & actions state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkStageValue, setBulkStageValue] = useState<LeadStatus | ''>('');
  const [bulkTagInput, setBulkTagInput] = useState('');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Deduplication & export UI state
  const [deduping, setDeduping] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  // Add lead modal state
  const [showAddModal, setShowAddModal] = useState(false);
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

  // Sync local search input if query.search changes externally (e.g. reset or saved view)
  useEffect(() => {
    setSearchInput(query.search || '');
  }, [query.search]);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current !== null) {
        window.clearTimeout(searchTimerRef.current);
      }
    };
  }, []);

  // Clear selection when campaign changes
  useEffect(() => {
    setSelectedIds(new Set());
    setConfirmBulkDelete(false);
  }, [selectedCampaignId]);

  // Precompute intelligence for current page's rows
  const intelligenceById = useMemo(() => {
    const map = new Map<string, LeadIntelligence>();
    for (const lead of leads) {
      const key = String(lead.id ?? '').trim();
      if (key) {
        map.set(key, evaluateLeadIntelligence(lead));
      }
    }
    return map;
  }, [leads]);

  const metrics: LeadsSummaryMeta = useMemo(() => {
    if (summary) return summary;
    return {
      total: pagination.totalItems,
      withEmail: 0,
      emailRate: 0,
      highScore: 0,
      avgScore: 0,
      signalCounts: {
        no_website: 0,
        low_reputation: 0,
        missing_socials: 0,
        verified_email: 0,
        multi_channel: 0,
      },
      duplicateClusterCount: 0,
      duplicateExtraCount: 0,
      cities: [],
      tags: [],
    };
  }, [summary, pagination.totalItems]);

  const duplicateInfo = {
    clusterCount: metrics.duplicateClusterCount,
    extraCount: metrics.duplicateExtraCount,
  };

  const availableCities = metrics.cities;
  const availableTags = metrics.tags;

  const currentFilters: SavedSegmentFilters = useMemo(
    () => ({
      search: (query.search || '').trim() || undefined,
      campaignId: selectedCampaignId !== 'all' ? selectedCampaignId : undefined,
      status: statusFilter !== 'all' ? statusFilter : undefined,
      signal: signalFilter !== 'all' ? signalFilter : undefined,
      hasEmail: hasEmailOnly || undefined,
      hasWebsite: hasWebsiteOnly || undefined,
      hasPhone: hasPhoneOnly || undefined,
      city: cityFilter !== 'all' ? cityFilter : undefined,
      tag: tagFilter !== 'all' ? tagFilter : undefined,
      ratingFilter: ratingFilter !== 'all' ? ratingFilter : undefined,
      sortBy,
    }),
    [
      query.search,
      selectedCampaignId,
      statusFilter,
      signalFilter,
      hasEmailOnly,
      hasWebsiteOnly,
      hasPhoneOnly,
      cityFilter,
      tagFilter,
      ratingFilter,
      sortBy,
    ]
  );

  const activeAdvancedCount = useMemo(() => {
    let count = 0;
    if (statusFilter !== 'all') count += 1;
    if (cityFilter !== 'all') count += 1;
    if (tagFilter !== 'all') count += 1;
    if (ratingFilter !== 'all') count += 1;
    if (hasEmailOnly) count += 1;
    if (hasWebsiteOnly) count += 1;
    if (hasPhoneOnly) count += 1;
    return count;
  }, [
    statusFilter,
    cityFilter,
    tagFilter,
    ratingFilter,
    hasEmailOnly,
    hasWebsiteOnly,
    hasPhoneOnly,
  ]);

  const hasAnyFilter =
    activeAdvancedCount > 0 ||
    signalFilter !== 'all' ||
    Boolean((query.search || '').trim()) ||
    selectedCampaignId !== 'all';

  const allPageSelected =
    leads.length > 0 &&
    leads.every((l) => {
      const id = String(l.id ?? '').trim();
      return Boolean(id) && selectedIds.has(id);
    });

  const paginationSlots = useMemo(
    () => buildPaginationSlots(pagination.page, pagination.totalPages),
    [pagination.page, pagination.totalPages]
  );

  const rangeFrom =
    pagination.totalItems === 0
      ? 0
      : (pagination.page - 1) * pagination.pageSize + 1;
  const rangeTo = Math.min(
    pagination.page * pagination.pageSize,
    pagination.totalItems
  );

  function handleSearchInputChange(nextVal: string) {
    setActiveSegmentId(null);
    setSearchInput(nextVal);
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
    }
    searchTimerRef.current = window.setTimeout(() => {
      searchTimerRef.current = null;
      onQueryChange({ search: nextVal.trim(), page: 1 });
    }, 300);
  }

  function handlePageChange(nextPage: number) {
    const clamped = Math.min(Math.max(1, nextPage), pagination.totalPages);
    if (clamped === pagination.page || loadingLeads) return;
    onQueryChange({ page: clamped }, { includeSummary: false });
    if (tableCardRef.current) {
      const rect = tableCardRef.current.getBoundingClientRect();
      if (rect.top < 72) {
        tableCardRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  function handlePageSizeChange(nextSize: number) {
    if (nextSize === pagination.pageSize) return;
    onQueryChange({ pageSize: nextSize, page: 1 }, { includeSummary: false });
  }

  function clearAllFilters() {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    setActiveSegmentId(null);
    setSearchInput('');
    onQueryChange(
      {
        pageSize: pagination.pageSize,
        sortBy,
      },
      { replace: true, includeSummary: selectedCampaignId !== 'all' }
    );
  }

  function applySegment(segment: SavedSegmentRecord) {
    if (searchTimerRef.current !== null) {
      window.clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    const f = segment.filters || {};
    setActiveSegmentId(segment.id);
    setSearchInput(f.search || '');
    const nextCampaign = f.campaignId || 'all';
    onQueryChange(
      {
        search: f.search || '',
        campaignId: nextCampaign,
        signal: f.signal || 'all',
        status: f.status || 'all',
        city: f.city || 'all',
        tag: f.tag || 'all',
        ratingFilter: f.ratingFilter || 'all',
        hasEmail: Boolean(f.hasEmail),
        hasWebsite: Boolean(f.hasWebsite),
        hasPhone: Boolean(f.hasPhone),
        sortBy: f.sortBy || sortBy,
        pageSize: pagination.pageSize,
        page: 1,
      },
      { replace: true, includeSummary: nextCampaign !== selectedCampaignId }
    );
    if (
      f.status ||
      f.city ||
      f.tag ||
      f.ratingFilter ||
      f.hasEmail ||
      f.hasWebsite ||
      f.hasPhone
    ) {
      setShowAdvancedFilters(true);
    }
  }

  function toggleSelectAllPage() {
    setConfirmBulkDelete(false);
    if (allPageSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const l of leads) {
          const id = String(l.id ?? '').trim();
          if (id) next.delete(id);
        }
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const l of leads) {
          const id = String(l.id ?? '').trim();
          if (id) next.add(id);
        }
        return next;
      });
    }
  }

  function toggleRowSelection(leadId: string) {
    const cleanId = String(leadId ?? '').trim();
    if (!cleanId) return;
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cleanId)) next.delete(cleanId);
      else next.add(cleanId);
      return next;
    });
  }

  async function handleSaveSegmentSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = newSegmentName.trim();
    if (!cleanName) return;
    setSavingSegment(true);
    try {
      await onSaveSegment(cleanName, currentFilters);
      setNewSegmentName('');
      setShowSaveViewInput(false);
    } finally {
      setSavingSegment(false);
    }
  }

  async function handleBulkStageApply(nextStatus: LeadStatus) {
    const ids = Array.from(selectedIds)
      .map((id) => String(id ?? '').trim())
      .filter(Boolean);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkUpdateLeads({
        lead_ids: ids,
        lead_status: nextStatus,
      });
      setBulkStageValue('');
    } catch {
      // Toast error is handled by parent
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkTagAction(mode: 'add' | 'remove') {
    const tag = bulkTagInput.trim();
    const ids = Array.from(selectedIds)
      .map((id) => String(id ?? '').trim())
      .filter(Boolean);
    if (!tag || ids.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkUpdateLeads({
        lead_ids: ids,
        ...(mode === 'add' ? { add_tag: tag } : { remove_tag: tag }),
      });
      setBulkTagInput('');
    } catch {
      // Toast error is handled by parent
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDeleteConfirm() {
    const ids = Array.from(selectedIds)
      .map((id) => String(id ?? '').trim())
      .filter(Boolean);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkDeleteLeads(ids);
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
    } catch {
      // Toast error is handled by parent
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleExportFiltered() {
    if (pagination.totalItems === 0 || exportingCsv) return;
    setExportingCsv(true);
    try {
      await onExportLeads({
        filters: currentFilters,
        filenamePrefix: 'megalead-cloud-export',
      });
    } finally {
      setExportingCsv(false);
    }
  }

  async function handleExportSelected() {
    const chosenIds = Array.from(selectedIds)
      .map((id) => String(id ?? '').trim())
      .filter(Boolean);
    if (chosenIds.length === 0 || exportingCsv) return;
    setExportingCsv(true);
    try {
      await onExportLeads({
        leadIds: chosenIds,
        filenamePrefix: 'megalead-selected',
      });
    } finally {
      setExportingCsv(false);
    }
  }

  async function handleRunDeduplicate() {
    setDeduping(true);
    try {
      await onDeduplicateLeads();
    } finally {
      setDeduping(false);
    }
  }

  function toggleScoreSort() {
    setActiveSegmentId(null);
    onQueryChange({
      sortBy: sortBy === 'score_desc' ? 'score_asc' : 'score_desc',
      page: 1,
    });
  }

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
      setFormError(err instanceof Error ? err.message : t('leads.createLeadFail'));
    } finally {
      setSavingLead(false);
    }
  }

  return (
    <div className="space-y-6">
      {accountUsage && accountUsage.remaining_leads_this_month === 0 && (
        <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
          <span>
            {t('leads.limitReached', {
              used: accountUsage.leads_this_month.toLocaleString(),
              limit: accountUsage.limits.monthlyLeads.toLocaleString(),
              plan: getPlanLabel(accountUsage.plan_label),
            })}
          </span>
        </div>
      )}

      {/* 4-column flat KPI summary strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x rtl:lg:divide-x-reverse divide-slate-200">
        <div className="p-5">
          <div className="text-xs text-slate-500">{t('leads.kpiTotal')}</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.total.toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {duplicateInfo.extraCount > 0 ? (
              <span className="text-amber-700 font-medium">
                {t('leads.kpiDupes', { count: duplicateInfo.extraCount.toLocaleString() })}
              </span>
            ) : (
              t('leads.kpiDeduped')
            )}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">{t('leads.kpiHighScore')}</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.highScore.toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {t('leads.kpiAvg')}{' '}
            <span dir="ltr" className="font-mono tabular-nums inline-block">
              {metrics.avgScore}/100
            </span>
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">{t('leads.kpiEmails')}</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.withEmail.toLocaleString()}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {t('leads.kpiCoverage')}{' '}
            <span dir="ltr" className="font-mono tabular-nums inline-block">
              {metrics.emailRate}%
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setActiveSegmentId(null);
            onQueryChange({
              signal: signalFilter === 'no_website' ? 'all' : 'no_website',
              page: 1,
            });
          }}
          className="p-5 text-start hover:bg-slate-50/80 transition-colors"
        >
          <div className="text-xs text-slate-500">{t('leads.kpiNoWebsite')}</div>
          <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
            {metrics.signalCounts.no_website.toLocaleString()}
          </div>
          <div className="text-xs text-amber-700 mt-1">
            {signalFilter === 'no_website'
              ? t('leads.kpiFilteredReset')
              : t('leads.kpiFilterWeb')}
          </div>
        </button>
      </div>

      {/* Main Leads Workspace Card */}
      <div
        ref={tableCardRef}
        className="bg-white border border-slate-200 rounded-xl overflow-hidden scroll-mt-20"
      >
        {/* Top Controls Row: Search, Campaign, Sort, Filter Toggle, Dedupe, Export, Add */}
        <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => handleSearchInputChange(e.target.value)}
                placeholder={t('leads.searchPlaceholder')}
                className="w-full h-9 ps-9 pe-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-blue-600"
              />
            </div>

            <select
              value={String(selectedCampaignId)}
              onChange={(e) => {
                setActiveSegmentId(null);
                onQueryChange(
                  { campaignId: String(e.target.value), city: 'all', tag: 'all', page: 1 },
                  { includeSummary: true }
                );
              }}
              aria-label={t('leads.filterByCampaign')}
              className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="all">{t('leads.allCampaigns', { count: campaigns.length })}</option>
              {campaigns.map((camp) => (
                <option key={String(camp.id)} value={String(camp.id)}>
                  {camp.name}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => {
                setActiveSegmentId(null);
                onQueryChange({ sortBy: e.target.value as LeadSortKey, page: 1 });
              }}
              aria-label={t('leads.sortLabel')}
              className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="score_desc">{t('leads.sortScoreDesc')}</option>
              <option value="score_asc">{t('leads.sortScoreAsc')}</option>
              <option value="newest">{t('leads.sortNewest')}</option>
              <option value="rating_desc">{t('leads.sortRatingDesc')}</option>
              <option value="reviews_desc">{t('leads.sortReviewsDesc')}</option>
              <option value="name_asc">{t('leads.sortNameAsc')}</option>
            </select>

            <button
              type="button"
              onClick={() => setShowAdvancedFilters((prev) => !prev)}
              className={`h-9 px-3 text-xs font-medium border rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 ${
                showAdvancedFilters || activeAdvancedCount > 0
                  ? 'border-blue-600 text-blue-700 bg-blue-50/50'
                  : 'border-slate-200 text-slate-700 bg-white hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t('leads.filters')}</span>
              {activeAdvancedCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-semibold">
                  ({activeAdvancedCount})
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {duplicateInfo.clusterCount > 0 && (
              <button
                type="button"
                onClick={handleRunDeduplicate}
                disabled={deduping}
                className="h-9 px-3 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100/80 disabled:opacity-60 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>
                  {deduping
                    ? t('leads.merging')
                    : t('leads.mergeDupes', { count: duplicateInfo.extraCount })}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleExportFiltered()}
              disabled={pagination.totalItems === 0 || exportingCsv}
              className="h-9 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exportingCsv ? t('leads.exporting') : t('leads.exportCsv')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="h-9 px-3.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('leads.addLead')}</span>
            </button>
          </div>
        </div>

        {/* Opportunity Signal Quick Filter Tabs + Saved Segments Strip */}
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {SIGNAL_TAB_IDS.map((tabId) => {
              const count =
                tabId === 'all' ? metrics.total : metrics.signalCounts[tabId];
              const label =
                tabId === 'all' ? t('leads.signalAll') : getSignalMeta(tabId).shortLabel;
              const isActive = signalFilter === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => {
                    setActiveSegmentId(null);
                    onQueryChange({ signal: tabId, page: 1 });
                  }}
                  className={`px-2.5 py-1 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-white text-slate-900 font-medium shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{label}</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400">
                    {count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Saved Smart Segments */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-slate-400 flex items-center gap-1 me-1">
              <Bookmark className="w-3 h-3" />
              <span>{t('leads.viewsLabel')}</span>
            </span>

            {segments.map((seg) => {
              const isSelected = activeSegmentId === seg.id;
              return (
                <div
                  key={seg.id}
                  className={`inline-flex items-center border rounded-md transition-colors ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/70 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => applySegment(seg)}
                    className="px-2.5 py-1 text-[11px] font-medium whitespace-nowrap"
                  >
                    {seg.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeSegmentId === seg.id) setActiveSegmentId(null);
                      void onDeleteSegment(seg.id);
                    }}
                    aria-label={t('leads.deleteViewAria', { name: seg.name })}
                    className="pe-1.5 ps-0.5 py-1 text-slate-400 hover:text-red-600"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            {showSaveViewInput ? (
              <form
                onSubmit={handleSaveSegmentSubmit}
                className="inline-flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={newSegmentName}
                  onChange={(e) => setNewSegmentName(e.target.value)}
                  maxLength={100}
                  autoFocus
                  placeholder={t('leads.viewNamePlaceholder')}
                  className="h-7 w-36 px-2 text-[11px] bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={savingSegment || !newSegmentName.trim()}
                  className="h-7 px-2.5 text-[11px] font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingSegment ? t('leads.saving') : t('leads.save')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSaveViewInput(false);
                    setNewSegmentName('');
                  }}
                  className="h-7 px-1.5 text-[11px] text-slate-500 hover:text-slate-900"
                >
                  {t('leads.cancel')}
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setShowSaveViewInput(true)}
                className="px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 border border-dashed border-slate-300 rounded-md hover:border-slate-400 bg-white transition-colors whitespace-nowrap"
              >
                {t('leads.saveCurrentView')}
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Multi-Criteria Filter Panel */}
        {showAdvancedFilters && (
          <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50/40 flex flex-wrap items-center gap-3">
            <select
              value={statusFilter}
              onChange={(e) => {
                setActiveSegmentId(null);
                onQueryChange({ status: e.target.value as LeadStatus | 'all', page: 1 });
              }}
              aria-label={t('leads.allStages')}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="all">{t('leads.allStages')}</option>
              {(Object.keys(LEAD_STATUS_META) as LeadStatus[]).map((key) => (
                <option key={key} value={key}>
                  {getLeadStatusLabel(key)}
                </option>
              ))}
            </select>

            <select
              value={cityFilter}
              onChange={(e) => {
                setActiveSegmentId(null);
                onQueryChange({ city: e.target.value, page: 1 });
              }}
              aria-label={t('leads.allCities', { count: availableCities.length })}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="all">{t('leads.allCities', { count: availableCities.length })}</option>
              {availableCities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={tagFilter}
              onChange={(e) => {
                setActiveSegmentId(null);
                onQueryChange({ tag: e.target.value, page: 1 });
              }}
              aria-label={t('leads.allTags', { count: availableTags.length })}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="all">{t('leads.allTags', { count: availableTags.length })}</option>
              {availableTags.map((tg) => (
                <option key={tg} value={tg}>
                  #{tg}
                </option>
              ))}
            </select>

            <select
              value={ratingFilter}
              onChange={(e) => {
                setActiveSegmentId(null);
                onQueryChange({ ratingFilter: e.target.value as RatingRangeFilter, page: 1 });
              }}
              aria-label={t('leads.anyRating')}
              className="h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600"
            >
              <option value="all">{t('leads.anyRating')}</option>
              <option value="4.5_plus">{t('leads.rating45Plus')}</option>
              <option value="4.0_plus">{t('leads.rating40Plus')}</option>
              <option value="under_4.2">{t('leads.ratingUnder42')}</option>
            </select>

            <div className="flex items-center gap-3 text-xs text-slate-700 ps-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hasEmailOnly}
                  onChange={(e) => {
                    setActiveSegmentId(null);
                    onQueryChange({ hasEmail: e.target.checked, page: 1 });
                  }}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>{t('leads.hasEmail')}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hasWebsiteOnly}
                  onChange={(e) => {
                    setActiveSegmentId(null);
                    onQueryChange({ hasWebsite: e.target.checked, page: 1 });
                  }}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>{t('leads.hasWebsite')}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hasPhoneOnly}
                  onChange={(e) => {
                    setActiveSegmentId(null);
                    onQueryChange({ hasPhone: e.target.checked, page: 1 });
                  }}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>{t('leads.hasPhone')}</span>
              </label>
            </div>

            {hasAnyFilter && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="ms-auto text-xs font-medium text-slate-500 hover:text-slate-900"
              >
                {t('leads.resetAll')}
              </button>
            )}
          </div>
        )}

        {/* Contextual Bulk Action Bar */}
        {selectedIds.size > 0 && (
          <div className="px-4 py-2.5 border-b border-slate-800 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs">
              <span className="font-semibold font-mono tabular-nums">
                {t('leads.selectedCount', { count: selectedIds.size })}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  setConfirmBulkDelete(false);
                }}
                className="text-slate-300 hover:text-white underline"
              >
                {t('leads.clear')}
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                aria-label={t('leads.setStagePlaceholder')}
                value={bulkStageValue}
                disabled={bulkBusy}
                onChange={(e) => {
                  const val = e.target.value as LeadStatus | '';
                  setBulkStageValue(val);
                  if (val) void handleBulkStageApply(val);
                }}
                className="h-8 px-2.5 text-xs bg-slate-800 text-white border border-slate-700 rounded-md focus:outline-none focus:border-blue-400"
              >
                <option value="">{t('leads.setStagePlaceholder')}</option>
                {(Object.keys(LEAD_STATUS_META) as LeadStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {getLeadStatusLabel(key)}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1">
                <div className="relative">
                  <Tag className="w-3 h-3 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={bulkTagInput}
                    onChange={(e) => setBulkTagInput(e.target.value)}
                    maxLength={40}
                    placeholder={t('leads.tagPlaceholder')}
                    className="h-8 w-28 ps-7 pe-2 text-xs bg-slate-800 text-white placeholder-slate-400 border border-slate-700 rounded-md focus:outline-none focus:border-blue-400"
                  />
                </div>
                <button
                  type="button"
                  disabled={bulkBusy || !bulkTagInput.trim()}
                  onClick={() => void handleBulkTagAction('add')}
                  className="h-8 px-2.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md disabled:opacity-40"
                >
                  {t('leads.addTagBtn')}
                </button>
                <button
                  type="button"
                  disabled={bulkBusy || !bulkTagInput.trim()}
                  onClick={() => void handleBulkTagAction('remove')}
                  className="h-8 px-2.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md disabled:opacity-40"
                >
                  {t('leads.removeTagBtn')}
                </button>
              </div>

              <button
                type="button"
                disabled={bulkBusy || exportingCsv}
                onClick={() => void handleExportSelected()}
                className="h-8 px-3 text-xs font-medium bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingCsv ? t('leads.exporting') : t('leads.exportCsv')}</span>
              </button>

              {confirmBulkDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkDeleteConfirm()}
                    className="h-8 px-3 text-xs font-medium bg-red-600 hover:bg-red-700 text-white rounded-md disabled:opacity-50"
                  >
                    {bulkBusy
                      ? t('leads.deleting')
                      : t('leads.confirmDeleteCount', { count: selectedIds.size })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="h-8 px-2 text-xs text-slate-300 hover:text-white"
                  >
                    {t('leads.cancel')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="h-8 px-3 text-xs font-medium text-red-300 hover:text-white hover:bg-red-600/80 border border-red-500/40 rounded-md flex items-center gap-1.5 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('leads.delete')}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {loading || (loadingLeads && leads.length === 0) ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="px-4 h-12 flex items-center gap-4 animate-pulse">
                <div className="h-3.5 bg-slate-200 rounded w-48" />
                <div className="h-3.5 bg-slate-100 rounded w-16" />
                <div className="h-3.5 bg-slate-100 rounded w-36" />
                <div className="h-3.5 bg-slate-100 rounded w-28" />
                <div className="h-3.5 bg-slate-100 rounded w-20 ms-auto" />
              </div>
            ))}
          </div>
        ) : leads.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">
              {metrics.total === 0 && !hasAnyFilter
                ? t('leads.emptyNoneTitle')
                : t('leads.emptyFilterTitle')}
            </p>
            <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">
              {metrics.total === 0 && !hasAnyFilter
                ? t('leads.emptyNoneDesc')
                : t('leads.emptyFilterDesc')}
            </p>
            {metrics.total === 0 && !hasAnyFilter ? (
              <button
                type="button"
                onClick={onGoToExtension}
                className="mt-4 h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
              >
                {t('leads.configureExtBtn')}
              </button>
            ) : (
              <button
                type="button"
                onClick={clearAllFilters}
                className="mt-4 h-9 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                {t('leads.resetAllFilters')}
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 ps-4 pe-2 w-9 text-start">
                      <input
                        type="checkbox"
                        aria-label={t('leads.selectAllAria')}
                        checked={allPageSelected}
                        onChange={toggleSelectAllPage}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3 font-medium text-start">{t('leads.colBusiness')}</th>
                    <th className="py-2.5 px-3 font-medium text-start">
                      <button
                        type="button"
                        onClick={toggleScoreSort}
                        className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors"
                      >
                        <span>{t('leads.colScore')}</span>
                        {sortBy === 'score_desc' ? (
                          <ArrowDown className="w-3 h-3 text-slate-900" />
                        ) : sortBy === 'score_asc' ? (
                          <ArrowUp className="w-3 h-3 text-slate-900" />
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-slate-400" />
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 font-medium text-start">{t('leads.colEmail')}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{t('leads.colSocials')}</th>
                    <th className="py-2.5 px-3 font-medium text-start">{t('leads.colPhoneWeb')}</th>
                    <th className="py-2.5 px-3 font-medium text-end">{t('leads.colRating')}</th>
                    <th className="py-2.5 ps-3 pe-4 font-medium text-start">{t('leads.colStage')}</th>
                  </tr>
                </thead>
                <tbody
                  className={`divide-y divide-slate-100 text-xs transition-opacity ${
                    loadingLeads ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  {leads.map((lead, rowIndex) => {
                  const leadId = String(lead.id ?? '').trim();
                  const intel =
                    (leadId ? intelligenceById.get(leadId) : undefined) ??
                    evaluateLeadIntelligence(lead);
                  const socials = extractSocialBadges(lead);
                  const websiteHref = safeHref(lead.website);
                  const contactPageHref = safeHref(lead.contact_page_url);
                  const locationText = [lead.city, lead.country].filter(Boolean).join(', ');
                  const isChecked = Boolean(leadId) && selectedIds.has(leadId);

                  const scoreTone =
                    intel.tier === 'high'
                      ? 'text-emerald-700 font-semibold'
                      : intel.tier === 'medium'
                        ? 'text-blue-700 font-medium'
                        : 'text-slate-500';
                  const scoreBar =
                    intel.tier === 'high'
                      ? 'bg-emerald-500'
                      : intel.tier === 'medium'
                        ? 'bg-blue-500'
                        : 'bg-slate-300';

                  const topSignals = intel.signals
                    .slice(0, 2)
                    .map((id) => getSignalMeta(id))
                    .filter(Boolean);
                  const leadTags = Array.isArray(lead.tags) ? lead.tags.slice(0, 3) : [];

                  return (
                    <tr
                      key={leadId || `row-${rowIndex}`}
                      onClick={() => onSelectLead(lead)}
                      className={`transition-colors cursor-pointer ${
                        isChecked ? 'bg-blue-50/40 hover:bg-blue-50/60' : 'hover:bg-slate-50/90'
                      }`}
                    >
                      <td
                        className="py-3 ps-4 pe-2 align-top"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={lead.business_name}
                          checked={isChecked}
                          onChange={() => toggleRowSelection(leadId)}
                          className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
                        />
                      </td>

                      <td className="py-3 px-3 max-w-[290px]">
                        <div className="font-semibold text-slate-900 truncate">
                          {lead.business_name}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 truncate">
                          <span>{lead.category || t('leads.uncategorized')}</span>
                          {locationText && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{locationText}</span>
                            </>
                          )}
                        </div>
                        {(topSignals.length > 0 || leadTags.length > 0) && (
                          <div className="text-[11px] flex items-center gap-1.5 mt-1 flex-wrap">
                            {topSignals.map((sig, idx) => (
                              <React.Fragment key={sig.id}>
                                {idx > 0 && (
                                  <span className="text-slate-300" aria-hidden="true">
                                    ·
                                  </span>
                                )}
                                <span className={`font-medium ${sig.toneClass}`}>
                                  {sig.shortLabel}
                                </span>
                              </React.Fragment>
                            ))}
                            {leadTags.map((tag) => (
                              <React.Fragment key={tag}>
                                <span className="text-slate-300" aria-hidden="true">
                                  ·
                                </span>
                                <span dir="ltr" className="font-mono text-slate-500">
                                  #{tag}
                                </span>
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div dir="ltr" className="flex items-baseline gap-0.5 font-mono tabular-nums w-fit">
                          <span className={scoreTone}>{intel.score}</span>
                          <span className="text-[10px] text-slate-400">/100</span>
                        </div>
                        <div className="w-14 h-1 bg-slate-100 rounded-full overflow-hidden mt-1.5">
                          <div
                            className={`h-full rounded-full ${scoreBar}`}
                            style={{ width: `${intel.score}%` }}
                          />
                        </div>
                      </td>

                      <td className="py-3 px-3 max-w-[210px]">
                        {lead.primary_email ? (
                          <div className="flex items-center gap-1.5 text-slate-700 font-mono text-[11px] truncate">
                            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span dir="ltr" className="truncate">
                              {lead.primary_email}
                            </span>
                            {lead.emails.length > 1 && (
                              <span dir="ltr" className="text-slate-400 shrink-0">
                                +{lead.emails.length - 1}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">
                            {lead.website_status === 'no_website'
                              ? t('leads.noWebsite')
                              : lead.website_status === 'failed'
                              ? t('leads.scanFailed')
                              : t('leads.noneFound')}
                          </span>
                        )}
                      </td>

                      <td
                        className="py-3 px-3 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {socials.length > 0 ? (
                          <div dir="ltr" className="flex items-center gap-2 font-mono text-[11px] w-fit">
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
                        className="py-3 px-3 max-w-[195px]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="text-start">
                          <span
                            dir="ltr"
                            className="inline-block font-mono text-[11px] text-slate-700 tabular-nums max-w-full truncate align-top"
                          >
                            {lead.phone || '—'}
                          </span>
                        </div>
                        {websiteHref && (
                          <div className="mt-0.5 text-start">
                            <a
                              href={websiteHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              dir="ltr"
                              className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 hover:text-blue-600 max-w-[175px] truncate"
                            >
                              <span className="truncate">
                                {websiteHref.replace(/^https?:\/\/(www\.)?/, '')}
                              </span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          </div>
                        )}
                        {contactPageHref && (
                          <div className="mt-0.5">
                            <a
                              href={contactPageHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={contactPageHref}
                              className={`inline-flex items-center gap-1 text-[11px] font-medium hover:underline ${
                                lead.has_contact_form ? 'text-emerald-700' : 'text-blue-600'
                              }`}
                            >
                              <FileText className="w-3 h-3 shrink-0" />
                              <span>
                                {lead.has_contact_form
                                  ? t('leads.contactForm')
                                  : t('leads.contactPage')}
                              </span>
                            </a>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 text-end whitespace-nowrap">
                        {lead.rating !== null ? (
                          <div dir="ltr" className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-800">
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
                        className="py-3 ps-3 pe-4 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          aria-label={lead.business_name}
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
                              {getLeadStatusLabel(statusKey)}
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

            {/* Standard Server-Side Pagination Footer */}
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3 text-slate-600">
                <span className="font-mono tabular-nums">
                  {t('leads.paginationShowing', {
                    from: rangeFrom.toLocaleString(),
                    to: rangeTo.toLocaleString(),
                    total: pagination.totalItems.toLocaleString(),
                  })}
                </span>
                <label className="inline-flex items-center gap-1.5 text-slate-500">
                  <span>{t('leads.paginationPerPage')}</span>
                  <select
                    aria-label={t('leads.paginationPerPage')}
                    value={pagination.pageSize}
                    disabled={loadingLeads}
                    onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                    className="h-8 px-2 text-xs font-mono tabular-nums bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none focus:border-blue-600 disabled:opacity-50"
                  >
                    {PAGE_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
                {loadingLeads && (
                  <span className="inline-flex items-center gap-1.5 text-blue-600">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('leads.paginationLoading')}</span>
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-1.5">
                <span className="sm:hidden text-[11px] font-mono tabular-nums text-slate-500">
                  {t('leads.paginationPageOf', {
                    page: pagination.page.toLocaleString(),
                    totalPages: pagination.totalPages.toLocaleString(),
                  })}
                </span>

                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handlePageChange(1)}
                    disabled={!pagination.hasPrevPage || loadingLeads}
                    aria-label={t('leads.paginationFirst')}
                    title={t('leads.paginationFirst')}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  >
                    <ChevronsLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePageChange(pagination.page - 1)}
                    disabled={!pagination.hasPrevPage || loadingLeads}
                    aria-label={t('leads.paginationPrev')}
                    title={t('leads.paginationPrev')}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                  </button>

                  <div className="hidden sm:inline-flex items-center gap-1">
                    {paginationSlots.map((slot, idx) =>
                      slot === 'ellipsis' ? (
                        <span
                          key={`ellipsis-${idx}`}
                          className="h-8 min-w-7 px-1 inline-flex items-center justify-center text-slate-400 select-none"
                          aria-hidden="true"
                        >
                          …
                        </span>
                      ) : (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => handlePageChange(slot)}
                          disabled={loadingLeads}
                          aria-current={slot === pagination.page ? 'page' : undefined}
                          className={`h-8 min-w-8 px-2 inline-flex items-center justify-center rounded-md border font-mono tabular-nums transition-colors ${
                            slot === pagination.page
                              ? 'border-slate-900 bg-slate-900 text-white font-semibold'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          {slot}
                        </button>
                      )
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handlePageChange(pagination.page + 1)}
                    disabled={!pagination.hasNextPage || loadingLeads}
                    aria-label={t('leads.paginationNext')}
                    title={t('leads.paginationNext')}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePageChange(pagination.totalPages)}
                    disabled={!pagination.hasNextPage || loadingLeads}
                    aria-label={t('leads.paginationLast')}
                    title={t('leads.paginationLast')}
                    className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  >
                    <ChevronsRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">{t('leads.modalAddTitle')}</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label={t('leads.closeModal')}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddLead} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('leads.fieldBusinessName')}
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
                    {t('leads.fieldCategory')}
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
                    {t('leads.fieldPhone')}
                  </label>
                  <input
                    dir="ltr"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+39 02 ..."
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('leads.fieldEmail')}
                  </label>
                  <input
                    type="email"
                    dir="ltr"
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
                    {t('leads.fieldWebsite')}
                  </label>
                  <input
                    dir="ltr"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://example.com"
                    className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('leads.fieldInstagram')}
                  </label>
                  <input
                    dir="ltr"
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
                    {t('leads.fieldCity')}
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
                    {t('leads.fieldCountry')}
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
                    {t('leads.fieldKeyword')}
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
                  {t('leads.fieldCampaign')}
                </label>
                <select
                  value={campaignId}
                  onChange={(e) => setCampaignId(e.target.value)}
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="">{t('leads.noCampaign')}</option>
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
                  {t('leads.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingLead}
                  className="h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingLead ? t('leads.saving') : t('leads.saveLead')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
