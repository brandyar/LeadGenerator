import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, RefreshCw } from 'lucide-react';
import type {
  AccountUsageSummary,
  CloudUser,
  ExtensionSyncLeadInput,
  ExtensionTokenRecord,
  LeadRecord,
  LeadStatus,
  LeadsPaginationMeta,
  LeadsQueryParams,
  LeadsSummaryMeta,
  SavedSegmentFilters,
  SavedSegmentRecord,
  ScrapeCampaign,
  SyncLogRecord,
} from './types';
import {
  bulkDeleteLeads,
  bulkUpdateLeads,
  createCampaign,
  createExtensionToken,
  createLead,
  createSavedSegment,
  deduplicateLeads,
  deleteCampaign,
  deleteLead,
  deleteSavedSegment,
  downloadChromeExtension,
  downloadServerLeadsCsv,
  fetchAccountUsage,
  fetchCampaigns,
  fetchCurrentSession,
  fetchExtensionTokens,
  fetchLeads,
  fetchSavedSegments,
  fetchSyncLogs,
  logoutAccount,
  revokeExtensionToken,
  setAuthToken,
  updateLead,
} from './lib/api';
import { AuthView } from './components/AuthView';
import { PublicDownloadView } from './components/PublicDownloadView';
import { type NavSection, Sidebar } from './components/Sidebar';
import { LeadsView } from './components/LeadsView';
import { LeadDrawer } from './components/LeadDrawer';
import { CampaignsView } from './components/CampaignsView';
import { ExtensionSyncView } from './components/ExtensionSyncView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LanguageToggle, useI18n } from './lib/i18n';

const DEFAULT_LEADS_QUERY: LeadsQueryParams = {
  page: 1,
  pageSize: 50,
  campaignId: 'all',
  search: '',
  status: 'all',
  signal: 'all',
  city: 'all',
  tag: 'all',
  ratingFilter: 'all',
  hasEmail: false,
  hasWebsite: false,
  hasPhone: false,
  sortBy: 'score_desc',
};

const DEFAULT_LEADS_PAGINATION: LeadsPaginationMeta = {
  page: 1,
  pageSize: 50,
  totalItems: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPrevPage: false,
};

export default function App() {
  const { t, getPlanLabel } = useI18n();
  const [user, setUser] = useState<CloudUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [isPublicDownloadRoute, setIsPublicDownloadRoute] = useState(() => {
    if (typeof window === 'undefined') return false;
    const pathname = window.location.pathname.replace(/\/+$/, '');
    const params = new URLSearchParams(window.location.search);
    return (
      pathname === '/download/extension' ||
      params.get('download') === 'extension'
    );
  });
  const [activeSection, setActiveSection] = useState<NavSection>('leads');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [campaigns, setCampaigns] = useState<ScrapeCampaign[]>([]);
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [leadsPagination, setLeadsPagination] = useState<LeadsPaginationMeta>(
    DEFAULT_LEADS_PAGINATION
  );
  const [leadsSummary, setLeadsSummary] = useState<LeadsSummaryMeta | null>(null);
  const [leadsQuery, setLeadsQuery] = useState<LeadsQueryParams>(DEFAULT_LEADS_QUERY);
  const [tokens, setTokens] = useState<ExtensionTokenRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogRecord[]>([]);
  const [segments, setSegments] = useState<SavedSegmentRecord[]>([]);
  const [segmentsCloudBacked, setSegmentsCloudBacked] = useState(true);
  const [accountUsage, setAccountUsage] = useState<AccountUsageSummary | null>(null);

  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const [downloadingExtension, setDownloadingExtension] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingExtState, setPendingExtState] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('connect_extension') === '1') {
      return params.get('state') || 'web_connect';
    }
    return null;
  });

  const userRef = useRef<CloudUser | null>(null);
  userRef.current = user;
  const leadsQueryRef = useRef<LeadsQueryParams>(leadsQuery);
  leadsQueryRef.current = leadsQuery;
  const leadsAbortRef = useRef<AbortController | null>(null);
  const sessionBootstrappedRef = useRef(false);
  const pendingExtStateRef = useRef<string | null>(pendingExtState);
  pendingExtStateRef.current = pendingExtState;

  const notify = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 4200);
  }, []);

  const clearConnectQueryParams = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('connect_extension') || url.searchParams.has('state')) {
      url.searchParams.delete('connect_extension');
      url.searchParams.delete('state');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  const pairExtensionWithState = useCallback(
    async (stateNonce: string, targetUser: CloudUser) => {
      if (typeof window === 'undefined') return;
      try {
        const dateStamp = new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date());
        const res = await createExtensionToken(`Chrome Extension (${dateStamp})`);
        if (res?.data && typeof res.data === 'object') {
          setTokens((prev) => [res.data, ...prev]);
        }

        const requestId = `pair_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        const fullName = [targetUser.first_name, targetUser.last_name]
          .filter(Boolean)
          .join(' ')
          .trim();

        const expectedOrigin = window.location.origin;
        const pairResult = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
          const onMessage = (event: MessageEvent) => {
            if (event.source !== window || event.origin !== expectedOrigin) return;
            const d = event.data;
            if (d?.type === 'MAPLEAD_EXT_PAIRED' && d?.requestId === requestId) {
              window.removeEventListener('message', onMessage);
              window.clearTimeout(timer);
              resolve({ ok: Boolean(d.ok), error: d.error });
            }
          };
          const timer = window.setTimeout(() => {
            window.removeEventListener('message', onMessage);
            resolve({
              ok: false,
              error: t('toast.extNoResponse'),
            });
          }, 4500);

          window.addEventListener('message', onMessage);
          window.postMessage(
            {
              type: 'MAPLEAD_EXT_PAIR',
              requestId,
              state: stateNonce === 'web_connect' ? '' : stateNonce,
              syncToken: res.plain_token,
              userEmail: targetUser.email,
              userName: fullName,
            },
            expectedOrigin
          );
        });

        setPendingExtState(null);
        clearConnectQueryParams();

        if (pairResult.ok) {
          setActiveSection('extension');
          notify(t('toast.extConnected', { email: targetUser.email }));
        } else {
          notify(pairResult.error || t('toast.extAutoConnectFail'));
        }
      } catch (err) {
        setPendingExtState(null);
        clearConnectQueryParams();
        notify(err instanceof Error ? err.message : t('toast.extConnectFail'));
      }
    },
    [clearConnectQueryParams, notify, t]
  );

  // Listen for live connect requests from the Chrome extension when this tab is already open
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const expectedOrigin = window.location.origin;

    function handleExtensionConnectRequest(event: MessageEvent) {
      if (event.source !== window || event.origin !== expectedOrigin) return;
      const data = event.data;
      if (data?.type !== 'MAPLEAD_EXT_CONNECT_REQUEST' || typeof data.state !== 'string') {
        return;
      }

      if (userRef.current) {
        void pairExtensionWithState(data.state, userRef.current);
      } else {
        setPendingExtState(data.state);
      }
    }

    window.addEventListener('message', handleExtensionConnectRequest);
    return () => window.removeEventListener('message', handleExtensionConnectRequest);
  }, [pairExtensionWithState]);

  const readLocalSegments = useCallback((ownerId: string): SavedSegmentRecord[] => {
    try {
      const raw = window.localStorage.getItem(`maplead_saved_views_${ownerId}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, []);

  const writeLocalSegments = useCallback((ownerId: string, rows: SavedSegmentRecord[]) => {
    try {
      window.localStorage.setItem(`maplead_saved_views_${ownerId}`, JSON.stringify(rows));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  const refreshAccountUsage = useCallback(async () => {
    try {
      const res = await fetchAccountUsage();
      if (res?.data) setAccountUsage(res.data);
    } catch {
      // non-fatal
    }
  }, []);

  const fetchLeadsPage = useCallback(
    async (
      query: LeadsQueryParams,
      options: { includeSummary?: boolean; refresh?: boolean; silent?: boolean } = {}
    ) => {
      leadsAbortRef.current?.abort();
      const controller = new AbortController();
      leadsAbortRef.current = controller;

      if (!options.silent) {
        setLoadingLeads(true);
      }

      try {
        const res = await fetchLeads(
          {
            ...query,
            includeSummary: options.includeSummary ?? false,
            refresh: options.refresh ?? false,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;

        const rows = Array.isArray(res?.data)
          ? res.data.filter((item): item is LeadRecord =>
              Boolean(item && typeof item === 'object')
            )
          : [];
        setLeads(rows);
        if (res?.pagination) {
          setLeadsPagination(res.pagination);
          if (res.pagination.page !== (query.page ?? 1)) {
            setLeadsQuery((prev) =>
              prev.page === res.pagination.page
                ? prev
                : { ...prev, page: res.pagination.page }
            );
          }
        }
        if (res?.summary) {
          setLeadsSummary(res.summary);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (!options.silent) {
          notify(err instanceof Error ? err.message : t('toast.loadLeadsFail'));
        }
      } finally {
        if (leadsAbortRef.current === controller) {
          leadsAbortRef.current = null;
          setLoadingLeads(false);
        }
      }
    },
    [notify, t]
  );

  const loadWorkspaceData = useCallback(
    async (options: { queryOverride?: LeadsQueryParams; refresh?: boolean } = {}) => {
      const targetQuery = options.queryOverride ?? leadsQueryRef.current;
      leadsAbortRef.current?.abort();
      const controller = new AbortController();
      leadsAbortRef.current = controller;

      setLoadingData(true);
      try {
        const [campRes, leadRes, tokenRes, logRes, segRes, usageRes] = await Promise.allSettled([
          fetchCampaigns(),
          fetchLeads(
            {
              ...targetQuery,
              includeSummary: true,
              refresh: Boolean(options.refresh),
            },
            controller.signal
          ),
          fetchExtensionTokens(),
          fetchSyncLogs(),
          fetchSavedSegments(),
          fetchAccountUsage(),
        ]);

        if (controller.signal.aborted) return;

        const errors: string[] = [];

        if (campRes.status === 'fulfilled') {
          const rows = Array.isArray(campRes.value?.data)
            ? campRes.value.data.filter((item): item is ScrapeCampaign =>
                Boolean(item && typeof item === 'object')
              )
            : [];
          setCampaigns(rows);
        } else {
          errors.push(
            campRes.reason instanceof Error ? campRes.reason.message : t('toast.loadCampaignsFail')
          );
        }

        if (leadRes.status === 'fulfilled') {
          const rows = Array.isArray(leadRes.value?.data)
            ? leadRes.value.data.filter((item): item is LeadRecord =>
                Boolean(item && typeof item === 'object')
              )
            : [];
          setLeads(rows);
          if (leadRes.value?.pagination) {
            setLeadsPagination(leadRes.value.pagination);
          }
          if (leadRes.value?.summary) {
            setLeadsSummary(leadRes.value.summary);
          }
        } else if ((leadRes.reason as { name?: string })?.name !== 'AbortError') {
          errors.push(
            leadRes.reason instanceof Error ? leadRes.reason.message : t('toast.loadLeadsFail')
          );
        }

        if (tokenRes.status === 'fulfilled') {
          const rows = Array.isArray(tokenRes.value?.data)
            ? tokenRes.value.data.filter((item): item is ExtensionTokenRecord =>
                Boolean(item && typeof item === 'object')
              )
            : [];
          setTokens(rows);
        }

        if (logRes.status === 'fulfilled') {
          const rows = Array.isArray(logRes.value?.data)
            ? logRes.value.data.filter((item): item is SyncLogRecord =>
                Boolean(item && typeof item === 'object')
              )
            : [];
          setSyncLogs(rows);
        }

        if (segRes.status === 'fulfilled') {
          if (segRes.value.cloudBacked) {
            setSegmentsCloudBacked(true);
            const rows = Array.isArray(segRes.value.data) ? segRes.value.data : [];
            setSegments(rows);
          } else {
            setSegmentsCloudBacked(false);
            const uid = userRef.current?.id;
            setSegments(uid ? readLocalSegments(uid) : []);
          }
        }

        if (usageRes.status === 'fulfilled' && usageRes.value?.data) {
          setAccountUsage(usageRes.value.data);
        }

        if (errors.length > 0) {
          notify(errors[0]);
        }
      } finally {
        if (leadsAbortRef.current === controller) {
          leadsAbortRef.current = null;
        }
        setLoadingData(false);
      }
    },
    [notify, readLocalSegments, t]
  );

  // Restore existing HttpOnly cookie session on initial load / refresh
  useEffect(() => {
    if (sessionBootstrappedRef.current) return;
    sessionBootstrappedRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        const session = await fetchCurrentSession();
        if (cancelled) return;
        if (session?.user) {
          setUser(session.user);
          void loadWorkspaceData({ queryOverride: DEFAULT_LEADS_QUERY, refresh: false });
          if (pendingExtStateRef.current) {
            void pairExtensionWithState(pendingExtStateRef.current, session.user);
          }
        }
      } finally {
        if (!cancelled) {
          setCheckingSession(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData, pairExtensionWithState]);

  function handleAuthenticated(accessToken: string, authedUser: CloudUser) {
    setAuthToken(accessToken);
    setUser(authedUser);
    setLeadsQuery(DEFAULT_LEADS_QUERY);
    leadsQueryRef.current = DEFAULT_LEADS_QUERY;
    void loadWorkspaceData({ queryOverride: DEFAULT_LEADS_QUERY, refresh: false });
    if (pendingExtState) {
      void pairExtensionWithState(pendingExtState, authedUser);
    }
  }

  async function handleLogout() {
    leadsAbortRef.current?.abort();
    await logoutAccount().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setLeads([]);
    setLeadsPagination(DEFAULT_LEADS_PAGINATION);
    setLeadsSummary(null);
    setLeadsQuery(DEFAULT_LEADS_QUERY);
    leadsQueryRef.current = DEFAULT_LEADS_QUERY;
    setCampaigns([]);
    setTokens([]);
    setSyncLogs([]);
    setSegments([]);
    setAccountUsage(null);
    setSelectedLead(null);
  }

  async function handleDownloadExtension() {
    setDownloadingExtension(true);
    try {
      await downloadChromeExtension();
      notify(t('toast.zipDownloaded'));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.zipFail'));
    } finally {
      setDownloadingExtension(false);
    }
  }

  const handleLeadsQueryChange = useCallback(
    (
      patch: Partial<LeadsQueryParams>,
      options?: { includeSummary?: boolean; replace?: boolean }
    ) => {
      const base = options?.replace ? DEFAULT_LEADS_QUERY : leadsQueryRef.current;
      const isCampaignChange =
        patch.campaignId !== undefined && patch.campaignId !== base.campaignId;
      const nextPage =
        patch.page !== undefined ? Math.max(1, Math.floor(patch.page)) : 1;

      const nextQuery: LeadsQueryParams = {
        ...base,
        ...patch,
        page: nextPage,
      };
      setLeadsQuery(nextQuery);
      leadsQueryRef.current = nextQuery;

      void fetchLeadsPage(nextQuery, {
        includeSummary: options?.includeSummary ?? isCampaignChange,
      });
    },
    [fetchLeadsPage]
  );

  function handleSelectCampaignFilter(campaignId: string) {
    handleLeadsQueryChange(
      {
        campaignId: String(campaignId),
        pageSize: leadsQueryRef.current.pageSize,
        sortBy: leadsQueryRef.current.sortBy,
        page: 1,
      },
      { replace: true, includeSummary: true }
    );
  }

  async function handleUpdateLeadStatus(leadId: string, status: LeadStatus) {
    try {
      const { data: updated } = await updateLead(leadId, { lead_status: status });
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      setSelectedLead((prev) => (prev?.id === leadId ? updated : prev));
      if (leadsQueryRef.current.status && leadsQueryRef.current.status !== 'all') {
        void fetchLeadsPage(leadsQueryRef.current, { includeSummary: false, silent: true });
      }
      notify(t('toast.leadStageUpdated'));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.leadStageFail'));
    }
  }

  async function handleSaveLeadDetails(
    leadId: string,
    patch: { lead_status?: LeadStatus; notes?: string; tags?: string[] }
  ) {
    try {
      const { data: updated } = await updateLead(leadId, patch);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      setSelectedLead(updated);
      const needsRefresh =
        patch.tags !== undefined ||
        (leadsQueryRef.current.status && leadsQueryRef.current.status !== 'all');
      if (needsRefresh) {
        void fetchLeadsPage(leadsQueryRef.current, {
          includeSummary: patch.tags !== undefined,
          silent: true,
        });
      }
      notify(t('toast.leadDetailsSaved'));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.saveChangesFail'));
    }
  }

  async function handleDeleteLead(leadId: string) {
    try {
      await deleteLead(leadId);
      setSelectedLead(null);
      await Promise.all([
        fetchLeadsPage(leadsQueryRef.current, { includeSummary: true, silent: true }),
        fetchCampaigns()
          .then((campRes) => setCampaigns(campRes.data))
          .catch(() => {}),
      ]);
      void refreshAccountUsage();
      notify(t('toast.leadDeleted'));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.leadDeleteFail'));
    }
  }

  async function handleBulkUpdateLeads(payload: {
    lead_ids: string[];
    lead_status?: LeadStatus;
    add_tag?: string;
    remove_tag?: string;
  }) {
    try {
      const res = await bulkUpdateLeads(payload);
      const updatedMap = new Map(res.data.map((item) => [item.id, item]));
      setLeads((prev) => prev.map((l) => updatedMap.get(l.id) ?? l));
      setSelectedLead((prev) => (prev ? updatedMap.get(prev.id) ?? prev : null));
      void fetchLeadsPage(leadsQueryRef.current, {
        includeSummary: Boolean(payload.add_tag || payload.remove_tag),
        silent: true,
      });
      notify(t('toast.bulkUpdated', { count: res.updatedCount }));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.bulkUpdateFail'));
      throw err;
    }
  }

  async function handleBulkDeleteLeads(leadIds: string[]) {
    try {
      const res = await bulkDeleteLeads(leadIds);
      const deletedSet = new Set(leadIds);
      setSelectedLead((prev) => (prev && deletedSet.has(prev.id) ? null : prev));
      await Promise.all([
        fetchLeadsPage(leadsQueryRef.current, { includeSummary: true, silent: true }),
        fetchCampaigns()
          .then((campRes) => {
            if (campRes?.data) setCampaigns(campRes.data);
          })
          .catch(() => {}),
      ]);
      void refreshAccountUsage();
      notify(t('toast.bulkDeleted', { count: res.deletedCount }));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.bulkDeleteFail'));
      throw err;
    }
  }

  async function handleDeduplicateLeads() {
    try {
      const res = await deduplicateLeads();
      await loadWorkspaceData({ refresh: false });
      if (res.removedCount > 0) {
        notify(
          t('toast.dedupeMerged', {
            groups: res.mergedGroups,
            removed: res.removedCount,
          })
        );
      } else {
        notify(t('toast.dedupeNone'));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.dedupeFail'));
    }
  }

  async function handleSaveSegment(name: string, filters: SavedSegmentFilters) {
    if (!user) return;
    try {
      const res = await createSavedSegment({ name, filters });
      if (res.cloudBacked && res.data) {
        setSegmentsCloudBacked(true);
        setSegments((prev) => [res.data!, ...prev]);
        notify(t('toast.viewSaved', { name }));
        return;
      }
      // Graceful browser storage fallback when optional cloud collection isn't provisioned yet
      setSegmentsCloudBacked(false);
      const localRecord: SavedSegmentRecord = {
        id: `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        owner_id: user.id,
        name,
        filters,
        date_created: new Date().toISOString(),
      };
      setSegments((prev) => {
        const next = [localRecord, ...prev];
        writeLocalSegments(user.id, next);
        return next;
      });
      notify(t('toast.viewSaved', { name }));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.viewSaveFail'));
      throw err;
    }
  }

  async function handleDeleteSegment(segmentId: string) {
    if (!user) return;
    try {
      if (segmentsCloudBacked && !segmentId.startsWith('local_')) {
        await deleteSavedSegment(segmentId);
      }
      setSegments((prev) => {
        const next = prev.filter((s) => s.id !== segmentId);
        if (!segmentsCloudBacked || segmentId.startsWith('local_')) {
          writeLocalSegments(user.id, next);
        }
        return next;
      });
      void refreshAccountUsage();
      notify(t('toast.viewRemoved'));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.viewRemoveFail'));
    }
  }

  async function handleExportLeadsCsv(options: {
    leadIds?: string[];
    filters?: SavedSegmentFilters;
    filenamePrefix?: string;
  }) {
    try {
      const result = await downloadServerLeadsCsv({
        leadIds: options.leadIds,
        campaignId: leadsQueryRef.current.campaignId || 'all',
        filters: options.filters,
        filenamePrefix: options.filenamePrefix,
      });
      if (result.truncated) {
        notify(
          t('toast.exportTruncated', {
            exported: result.exportedCount,
            total: result.totalRequested,
            plan: getPlanLabel(result.planLabel),
            limit: result.exportLimit ?? 0,
          })
        );
      } else {
        notify(t('toast.exportSuccess', { count: result.exportedCount }));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.exportFail'));
    }
  }

  async function handleCreateLead(
    payload: ExtensionSyncLeadInput & { campaign_id?: string | null; notes?: string }
  ) {
    await createLead(payload);
    await Promise.all([
      fetchLeadsPage(
        { ...leadsQueryRef.current, page: 1 },
        { includeSummary: true, silent: true }
      ),
      fetchCampaigns()
        .then((campRes) => setCampaigns(campRes.data))
        .catch(() => {}),
    ]);
    setLeadsQuery((prev) => ({ ...prev, page: 1 }));
    void refreshAccountUsage();
    notify(t('toast.leadAdded'));
  }

  async function handleCreateCampaign(payload: { name: string; keywords: string[] }) {
    const { data: created } = await createCampaign(payload);
    setCampaigns((prev) => [created, ...prev]);
    void refreshAccountUsage();
    notify(t('toast.campaignCreated'));
  }

  async function handleDeleteCampaign(
    id: string,
    options: { deleteLeads: boolean }
  ) {
    try {
      const targetId = String(id);
      const result = await deleteCampaign(targetId, options);
      setCampaigns((prev) => prev.filter((c) => String(c.id) !== targetId));
      if (options.deleteLeads) {
        setSelectedLead((prev) =>
          prev && String(prev.campaign_id ?? '') === targetId ? null : prev
        );
      }

      if (String(leadsQueryRef.current.campaignId ?? '') === targetId) {
        handleLeadsQueryChange(
          { campaignId: 'all', city: 'all', tag: 'all', page: 1 },
          { includeSummary: true }
        );
      } else {
        void fetchLeadsPage(leadsQueryRef.current, {
          includeSummary: true,
          silent: true,
        });
      }

      void refreshAccountUsage();

      if (options.deleteLeads) {
        const deletedCount = result.deletedLeadsCount ?? 0;
        notify(
          deletedCount > 0
            ? t('toast.campaignDeletedWithLeads', { count: deletedCount })
            : t('toast.campaignDeleted')
        );
      } else {
        notify(t('toast.campaignDeletedKeepLeads'));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.campaignDeleteFail'));
      throw err;
    }
  }

  async function handleCreateToken(label: string) {
    const res = await createExtensionToken(label);
    if (res?.data && typeof res.data === 'object') {
      setTokens((prev) => [res.data, ...prev]);
    }
    void refreshAccountUsage();
    notify(t('toast.tokenGenerated'));
    return { plain_token: res.plain_token };
  }

  async function handleRevokeToken(id: string) {
    try {
      await revokeExtensionToken(id);
      setTokens((prev) => prev.filter((t) => t.id !== id));
      void refreshAccountUsage();
      notify(t('toast.tokenRevoked'));
    } catch (err) {
      notify(err instanceof Error ? err.message : t('toast.tokenRevokeFail'));
    }
  }

  const sectionTitles: Record<NavSection, string> = {
    leads: t('section.leads'),
    campaigns: t('section.campaigns'),
    extension: t('section.extension'),
  };

  if (isPublicDownloadRoute) {
    return (
      <PublicDownloadView
        onGoToLogin={() => {
          setIsPublicDownloadRoute(false);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
          }
        }}
      />
    );
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-xs text-slate-500">
          <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
          <span>{t('app.restoring')}</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        connectingExtension={Boolean(pendingExtState)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        user={user}
        accountUsage={accountUsage}
        leadsCount={
          accountUsage?.total_leads ?? leadsSummary?.total ?? leadsPagination.totalItems
        }
        campaignsCount={campaigns.length}
        downloadingExtension={downloadingExtension}
        onDownloadExtension={handleDownloadExtension}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean 3-zone Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('app.openNav')}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">{t('app.workspace')}</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-bold text-slate-900 truncate">
                {sectionTitles[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <LanguageToggle />
            <button
              type="button"
              onClick={() => void loadWorkspaceData({ refresh: true })}
              disabled={loadingData}
              className="h-9 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`}
              />
              <span>{t('app.refresh')}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-[1440px] w-full mx-auto p-6 lg:p-8">
          <ErrorBoundary
            resetKey={activeSection}
            onReset={() => setActiveSection('leads')}
          >
            {activeSection === 'leads' && (
              <LeadsView
                leads={leads}
                pagination={leadsPagination}
                summary={leadsSummary}
                query={leadsQuery}
                onQueryChange={handleLeadsQueryChange}
                campaigns={campaigns}
                segments={segments}
                accountUsage={accountUsage}
                loading={loadingData}
                loadingLeads={loadingLeads}
                onSelectLead={setSelectedLead}
                onUpdateStatus={handleUpdateLeadStatus}
                onBulkUpdateLeads={handleBulkUpdateLeads}
                onBulkDeleteLeads={handleBulkDeleteLeads}
                onDeduplicateLeads={handleDeduplicateLeads}
                onSaveSegment={handleSaveSegment}
                onDeleteSegment={handleDeleteSegment}
                onExportLeads={handleExportLeadsCsv}
                onCreateLead={handleCreateLead}
                onGoToExtension={() => setActiveSection('extension')}
              />
            )}

            {activeSection === 'campaigns' && (
              <CampaignsView
                campaigns={campaigns}
                loading={loadingData}
                onCreateCampaign={handleCreateCampaign}
                onDeleteCampaign={handleDeleteCampaign}
                onOpenCampaignLeads={(campId) => {
                  setActiveSection('leads');
                  handleSelectCampaignFilter(campId);
                }}
              />
            )}

            {activeSection === 'extension' && (
              <ExtensionSyncView
                user={user}
                accountUsage={accountUsage}
                tokens={tokens}
                syncLogs={syncLogs}
                downloadingExtension={downloadingExtension}
                onDownloadExtension={handleDownloadExtension}
                onCreateToken={handleCreateToken}
                onRevokeToken={handleRevokeToken}
                onAfterSyncTest={async () => {
                  await loadWorkspaceData({ refresh: false });
                  notify(t('toast.testBatchSynced'));
                }}
              />
            )}
          </ErrorBoundary>
        </main>
      </div>

      <LeadDrawer
        lead={selectedLead}
        onClose={() => setSelectedLead(null)}
        onSave={handleSaveLeadDetails}
        onDelete={handleDeleteLead}
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 end-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
