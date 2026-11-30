import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Menu, RefreshCw } from 'lucide-react';
import type {
  CloudUser,
  ExtensionSyncLeadInput,
  ExtensionTokenRecord,
  LeadRecord,
  LeadStatus,
  ScrapeCampaign,
  SyncLogRecord,
} from './types';
import {
  createCampaign,
  createExtensionToken,
  createLead,
  deleteCampaign,
  deleteLead,
  downloadChromeExtension,
  fetchCampaigns,
  fetchCurrentSession,
  fetchExtensionTokens,
  fetchLeads,
  fetchSyncLogs,
  logoutAccount,
  revokeExtensionToken,
  setAuthToken,
  updateLead,
} from './lib/api';
import { AuthView } from './components/AuthView';
import { type NavSection, Sidebar } from './components/Sidebar';
import { LeadsView } from './components/LeadsView';
import { LeadDrawer } from './components/LeadDrawer';
import { CampaignsView } from './components/CampaignsView';
import { ExtensionSyncView } from './components/ExtensionSyncView';
import { ErrorBoundary } from './components/ErrorBoundary';

const SECTION_TITLES: Record<NavSection, string> = {
  leads: 'Extracted Leads',
  campaigns: 'Scrape Campaigns',
  extension: 'Chrome Extension Sync',
};

export default function App() {
  const [user, setUser] = useState<CloudUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeSection, setActiveSection] = useState<NavSection>('leads');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [campaigns, setCampaigns] = useState<ScrapeCampaign[]>([]);
  const [leads, setLeads] = useState<LeadRecord[]>([]);
  const [tokens, setTokens] = useState<ExtensionTokenRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogRecord[]>([]);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('all');
  const [selectedLead, setSelectedLead] = useState<LeadRecord | null>(null);
  const [loadingData, setLoadingData] = useState(false);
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
              error: 'Extension did not respond. Make sure it is enabled in Chrome.',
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
          notify(`Chrome extension connected to ${targetUser.email}!`);
        } else {
          notify(pairResult.error || 'Could not auto-connect Chrome extension.');
        }
      } catch (err) {
        setPendingExtState(null);
        clearConnectQueryParams();
        notify(err instanceof Error ? err.message : 'Failed to connect Chrome extension.');
      }
    },
    [clearConnectQueryParams, notify]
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

  const loadWorkspaceData = useCallback(
    async (campaignFilter = selectedCampaignId) => {
      setLoadingData(true);
      try {
        const [campRes, leadRes, tokenRes, logRes] = await Promise.allSettled([
          fetchCampaigns(),
          fetchLeads(campaignFilter),
          fetchExtensionTokens(),
          fetchSyncLogs(),
        ]);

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
            campRes.reason instanceof Error ? campRes.reason.message : 'Failed to load campaigns.'
          );
        }

        if (leadRes.status === 'fulfilled') {
          const rows = Array.isArray(leadRes.value?.data)
            ? leadRes.value.data.filter((item): item is LeadRecord =>
                Boolean(item && typeof item === 'object')
              )
            : [];
          setLeads(rows);
        } else {
          errors.push(
            leadRes.reason instanceof Error ? leadRes.reason.message : 'Failed to load leads.'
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

        if (errors.length > 0) {
          notify(errors[0]);
        }
      } finally {
        setLoadingData(false);
      }
    },
    [selectedCampaignId, notify]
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
          void loadWorkspaceData('all');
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
    loadWorkspaceData('all');
    if (pendingExtState) {
      void pairExtensionWithState(pendingExtState, authedUser);
    }
  }

  async function handleLogout() {
    await logoutAccount().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setLeads([]);
    setCampaigns([]);
    setTokens([]);
    setSyncLogs([]);
    setSelectedLead(null);
  }

  async function handleDownloadExtension() {
    setDownloadingExtension(true);
    try {
      await downloadChromeExtension();
      notify('Chrome extension ZIP downloaded.');
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Failed to download Chrome extension.'
      );
    } finally {
      setDownloadingExtension(false);
    }
  }

  async function handleSelectCampaignFilter(campaignId: string) {
    setSelectedCampaignId(campaignId);
    try {
      const leadRes = await fetchLeads(campaignId);
      setLeads(leadRes.data);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to filter campaign.');
    }
  }

  async function handleUpdateLeadStatus(leadId: string, status: LeadStatus) {
    try {
      const { data: updated } = await updateLead(leadId, { lead_status: status });
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      setSelectedLead((prev) => (prev?.id === leadId ? updated : prev));
      notify('Lead stage updated.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update lead stage.');
    }
  }

  async function handleSaveLeadDetails(
    leadId: string,
    patch: { lead_status?: LeadStatus; notes?: string }
  ) {
    try {
      const { data: updated } = await updateLead(leadId, patch);
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      setSelectedLead(updated);
      notify('Lead details saved.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save changes.');
    }
  }

  async function handleDeleteLead(leadId: string) {
    try {
      await deleteLead(leadId);
      setLeads((prev) => prev.filter((l) => l.id !== leadId));
      setSelectedLead(null);
      const campRes = await fetchCampaigns();
      setCampaigns(campRes.data);
      notify('Lead deleted.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete lead.');
    }
  }

  async function handleCreateLead(
    payload: ExtensionSyncLeadInput & { campaign_id?: string | null; notes?: string }
  ) {
    const { data: created } = await createLead(payload);
    setLeads((prev) => [created, ...prev]);
    const campRes = await fetchCampaigns();
    setCampaigns(campRes.data);
    notify('Lead added.');
  }

  async function handleCreateCampaign(payload: { name: string; keywords: string[] }) {
    const { data: created } = await createCampaign(payload);
    setCampaigns((prev) => [created, ...prev]);
    notify('Campaign created.');
  }

  async function handleDeleteCampaign(id: string) {
    try {
      await deleteCampaign(id);
      setCampaigns((prev) => prev.filter((c) => c.id !== id));
      if (selectedCampaignId === id) {
        setSelectedCampaignId('all');
        const leadRes = await fetchLeads('all');
        setLeads(leadRes.data);
      }
      notify('Campaign deleted.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete campaign.');
    }
  }

  async function handleCreateToken(label: string) {
    const res = await createExtensionToken(label);
    if (res?.data && typeof res.data === 'object') {
      setTokens((prev) => [res.data, ...prev]);
    }
    notify('Extension sync token generated.');
    return { plain_token: res.plain_token };
  }

  async function handleRevokeToken(id: string) {
    try {
      await revokeExtensionToken(id);
      setTokens((prev) => prev.filter((t) => t.id !== id));
      notify('Sync token revoked.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to revoke token.');
    }
  }

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-xs text-slate-500">
          <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
          <span>Restoring workspace...</span>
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
        leadsCount={leads.length}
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
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="text-slate-400 hidden sm:inline">Workspace</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-bold text-slate-900 truncate">
                {SECTION_TITLES[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => loadWorkspaceData(selectedCampaignId)}
              disabled={loadingData}
              className="h-9 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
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
                campaigns={campaigns}
                selectedCampaignId={selectedCampaignId}
                onSelectCampaign={handleSelectCampaignFilter}
                loading={loadingData}
                onSelectLead={setSelectedLead}
                onUpdateStatus={handleUpdateLeadStatus}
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
                tokens={tokens}
                syncLogs={syncLogs}
                downloadingExtension={downloadingExtension}
                onDownloadExtension={handleDownloadExtension}
                onCreateToken={handleCreateToken}
                onRevokeToken={handleRevokeToken}
                onAfterSyncTest={async () => {
                  await loadWorkspaceData(selectedCampaignId);
                  notify('Extension test batch synced successfully.');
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
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
