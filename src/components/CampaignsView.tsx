import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowUpRight, FolderX, Plus, Trash2, X } from 'lucide-react';
import type { ScrapeCampaign } from '../types';
import { useI18n } from '../lib/i18n';

interface CampaignsViewProps {
  campaigns: ScrapeCampaign[];
  loading: boolean;
  onCreateCampaign: (payload: { name: string; keywords: string[] }) => Promise<void>;
  onDeleteCampaign: (id: string, options: { deleteLeads: boolean }) => Promise<void>;
  onOpenCampaignLeads: (campaignId: string) => void;
}

export function CampaignsView({
  campaigns,
  loading,
  onCreateCampaign,
  onDeleteCampaign,
  onOpenCampaignLeads,
}: CampaignsViewProps) {
  const { t, formatDate, getSourceLabel } = useI18n();
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [campaignToDelete, setCampaignToDelete] = useState<ScrapeCampaign | null>(null);
  const [deleteWithLeads, setDeleteWithLeads] = useState(false);
  const [deletingCampaign, setDeletingCampaign] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!campaignToDelete) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !deletingCampaign) {
        setCampaignToDelete(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [campaignToDelete, deletingCampaign]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const keywords = keywordsInput
        .split('\n')
        .map((k) => k.trim())
        .filter(Boolean);
      await onCreateCampaign({ name, keywords });
      setName('');
      setKeywordsInput('');
      setShowModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('campaigns.createFail'));
    } finally {
      setSaving(false);
    }
  }

  function openDeleteConfirm(camp: ScrapeCampaign) {
    setCampaignToDelete(camp);
    setDeleteWithLeads(false);
    setDeleteError(null);
  }

  async function handleConfirmDelete() {
    if (!campaignToDelete || deletingCampaign) return;
    setDeleteError(null);
    setDeletingCampaign(true);
    try {
      await onDeleteCampaign(String(campaignToDelete.id), {
        deleteLeads: deleteWithLeads,
      });
      setCampaignToDelete(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t('toast.campaignDeleteFail'));
    } finally {
      setDeletingCampaign(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">{t('campaigns.title')}</h2>
            <p className="text-xs text-slate-500 mt-1">{t('campaigns.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="h-9 px-3.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('campaigns.newCampaign')}</span>
          </button>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="p-5 animate-pulse flex items-center gap-4">
                <div className="h-4 bg-slate-200 rounded w-56" />
                <div className="h-4 bg-slate-100 rounded w-32 ms-auto" />
              </div>
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">{t('campaigns.emptyTitle')}</p>
            <p className="text-xs text-slate-500 mt-1.5">{t('campaigns.emptyDesc')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-5 font-medium text-start">{t('campaigns.colName')}</th>
                  <th className="py-2.5 px-4 font-medium text-start">{t('campaigns.colKeywords')}</th>
                  <th className="py-2.5 px-4 font-medium text-start">{t('campaigns.colSource')}</th>
                  <th className="py-2.5 px-4 font-medium text-end">{t('campaigns.colLeads')}</th>
                  <th className="py-2.5 px-4 font-medium text-end">{t('campaigns.colEnriched')}</th>
                  <th className="py-2.5 px-4 font-medium text-start">{t('campaigns.colCreated')}</th>
                  <th className="py-2.5 px-5 font-medium text-end">{t('campaigns.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {campaigns.map((camp) => {
                  const enrichPercent =
                    camp.total_leads > 0
                      ? Math.round((camp.enriched_count / camp.total_leads) * 100)
                      : 0;
                  return (
                    <tr key={camp.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5 font-semibold text-slate-900">
                        {camp.name}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 max-w-[260px] truncate">
                        {camp.keywords.length > 0 ? camp.keywords.join(' · ') : '—'}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                        {getSourceLabel(camp.source)}
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono tabular-nums text-slate-900">
                        {camp.total_leads}
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono tabular-nums text-slate-600">
                        {camp.enriched_count}{' '}
                        <span className="text-slate-400">({enrichPercent}%)</span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                        {formatDate(camp.date_created)}
                      </td>
                      <td className="py-3.5 px-5 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onOpenCampaignLeads(String(camp.id))}
                            className="text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-1"
                          >
                            <span>{t('campaigns.viewLeads')}</span>
                            <ArrowUpRight className="w-3.5 h-3.5 rtl:-scale-x-100" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDeleteConfirm(camp)}
                            title={t('campaigns.deleteTitle')}
                            aria-label={t('campaigns.deleteTitle')}
                            className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Campaign Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">{t('campaigns.newCampaign')}</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label={t('leads.closeModal')}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('campaigns.fieldName')}
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('campaigns.fieldNamePlaceholder')}
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('campaigns.fieldKeywords')}
                </label>
                <textarea
                  rows={3}
                  value={keywordsInput}
                  onChange={(e) => setKeywordsInput(e.target.value)}
                  placeholder={t('campaigns.fieldKeywordsPlaceholder')}
                  className="w-full p-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              {error && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="h-9 px-4 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  {t('leads.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
                >
                  {saving ? t('campaigns.creating') : t('campaigns.createBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Campaign Confirmation Modal */}
      {campaignToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45"
          onClick={() => {
            if (!deletingCampaign) setCampaignToDelete(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-campaign-dialog-title"
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200">
              <div className="min-w-0">
                <h3
                  id="delete-campaign-dialog-title"
                  className="text-base font-bold text-slate-900"
                >
                  {t('campaigns.deleteModalTitle')}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {t('campaigns.deleteModalDesc', { name: campaignToDelete.name })}
                </p>
              </div>
              <button
                type="button"
                disabled={deletingCampaign}
                onClick={() => setCampaignToDelete(null)}
                aria-label={t('leads.closeModal')}
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {campaignToDelete.total_leads > 0 && (
                <div className="text-[11px] font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  {t('campaigns.deleteModalLeadsBadge', {
                    count: campaignToDelete.total_leads.toLocaleString(),
                  })}
                </div>
              )}

              <label
                className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                  !deleteWithLeads
                    ? 'border-slate-900 bg-slate-50/80'
                    : 'border-slate-200 hover:border-slate-300 bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="campaign-delete-mode"
                  checked={!deleteWithLeads}
                  disabled={deletingCampaign}
                  onChange={() => setDeleteWithLeads(false)}
                  className="mt-0.5 accent-slate-900"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                    <FolderX className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                    <span>{t('campaigns.deleteOnlyTitle')}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    {t('campaigns.deleteOnlyDesc')}
                  </p>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-3.5 rounded-lg border cursor-pointer transition-colors ${
                  deleteWithLeads
                    ? 'border-red-600 bg-red-50/60'
                    : 'border-slate-200 hover:border-red-200 bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="campaign-delete-mode"
                  checked={deleteWithLeads}
                  disabled={deletingCampaign}
                  onChange={() => setDeleteWithLeads(true)}
                  className="mt-0.5 accent-red-600"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-red-700">
                    <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    <span>{t('campaigns.deleteWithLeadsTitle')}</span>
                  </div>
                  <p className="text-[11px] text-red-700/80 mt-1 leading-relaxed">
                    {t('campaigns.deleteWithLeadsDesc')}
                  </p>
                </div>
              </label>

              {deleteError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {deleteError}
                </div>
              )}
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingCampaign}
                onClick={() => setCampaignToDelete(null)}
                className="h-9 px-4 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                {t('leads.cancel')}
              </button>
              <button
                type="button"
                disabled={deletingCampaign}
                onClick={() => void handleConfirmDelete()}
                className={`h-9 px-4 text-xs font-medium text-white rounded-lg disabled:opacity-60 transition-colors ${
                  deleteWithLeads
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {deletingCampaign
                  ? t('campaigns.deleting')
                  : deleteWithLeads
                    ? t('campaigns.confirmDeleteAllBtn')
                    : t('campaigns.confirmDeleteOnlyBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
