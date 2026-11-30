import React, { useCallback, useState } from 'react';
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

const SECTION_TITLES: Record<NavSection, string> = {
  leads: 'Extracted Leads',
  campaigns: 'Scrape Campaigns',
  extension: 'Chrome Extension Sync',
};

export default function App() {
  const [user, setUser] = useState<CloudUser | null>(null);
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

  const notify = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const loadWorkspaceData = useCallback(
    async (campaignFilter = selectedCampaignId) => {
      setLoadingData(true);
      try {
        const [campRes, leadRes, tokenRes, logRes] = await Promise.all([
          fetchCampaigns(),
          fetchLeads(campaignFilter),
          fetchExtensionTokens(),
          fetchSyncLogs(),
        ]);
        setCampaigns(campRes.data);
        setLeads(leadRes.data);
        setTokens(tokenRes.data);
        setSyncLogs(logRes.data);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to load workspace data.');
      } finally {
        setLoadingData(false);
      }
    },
    [selectedCampaignId, notify]
  );

  function handleAuthenticated(accessToken: string, authedUser: CloudUser) {
    setAuthToken(accessToken);
    setUser(authedUser);
    loadWorkspaceData('all');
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
      const tokenRes = await fetchExtensionTokens().catch(() => null);
      if (tokenRes) {
        setTokens(tokenRes.data);
      }
      notify('Pre-connected Chrome extension ZIP downloaded.');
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
    setTokens((prev) => [res.data, ...prev]);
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

  if (!user) {
    return <AuthView onAuthenticated={handleAuthenticated} />;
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
