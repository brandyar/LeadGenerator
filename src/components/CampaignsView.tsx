import React, { useState } from 'react';
import { ArrowUpRight, Plus, Trash2, X } from 'lucide-react';
import type { ScrapeCampaign } from '../types';
import { formatShortDate } from '../lib/api';

interface CampaignsViewProps {
  campaigns: ScrapeCampaign[];
  loading: boolean;
  onCreateCampaign: (payload: { name: string; keywords: string[] }) => Promise<void>;
  onDeleteCampaign: (id: string) => Promise<void>;
  onOpenCampaignLeads: (campaignId: string) => void;
}

const SOURCE_LABELS: Record<ScrapeCampaign['source'], string> = {
  chrome_extension: 'Chrome Extension',
  manual: 'Manual',
  csv_import: 'CSV Import',
};

export function CampaignsView({
  campaigns,
  loading,
  onCreateCampaign,
  onDeleteCampaign,
  onOpenCampaignLeads,
}: CampaignsViewProps) {
  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setError(err instanceof Error ? err.message : 'Failed to create campaign.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Scrape Campaigns</h2>
            <p className="text-xs text-slate-500 mt-1">
              Each batch keyword sync from your Chrome extension is automatically grouped into a
              campaign list.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="h-9 px-3.5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Campaign</span>
          </button>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="p-5 animate-pulse flex items-center gap-4">
                <div className="h-4 bg-slate-200 rounded w-56" />
                <div className="h-4 bg-slate-100 rounded w-32 ml-auto" />
              </div>
            ))}
          </div>
        ) : campaigns.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <p className="text-sm font-medium text-slate-900">No campaigns yet</p>
            <p className="text-xs text-slate-500 mt-1.5">
              Sync a batch from your Chrome extension or create a campaign manually to organize your
              leads.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  <th className="py-2.5 px-5 font-medium">Campaign Name</th>
                  <th className="py-2.5 px-4 font-medium">Batch Keywords</th>
                  <th className="py-2.5 px-4 font-medium">Source</th>
                  <th className="py-2.5 px-4 font-medium text-right">Leads</th>
                  <th className="py-2.5 px-4 font-medium text-right">Enriched</th>
                  <th className="py-2.5 px-4 font-medium">Created</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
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
                        {SOURCE_LABELS[camp.source] || camp.source}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900">
                        {camp.total_leads}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {camp.enriched_count}{' '}
                        <span className="text-slate-400">({enrichPercent}%)</span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 whitespace-nowrap">
                        {formatShortDate(camp.date_created)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onOpenCampaignLeads(camp.id)}
                            className="text-blue-600 hover:text-blue-800 font-medium inline-flex items-center gap-1"
                          >
                            <span>View Leads</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCampaign(camp.id)}
                            title="Delete campaign"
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

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">New Campaign</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                aria-label="Close modal"
                className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Campaign name *
                </label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Restaurants in Bologna"
                  className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Search keywords (one per line)
                </label>
                <textarea
                  rows={3}
                  value={keywordsInput}
                  onChange={(e) => setKeywordsInput(e.target.value)}
                  placeholder={'Restaurants in Bologna\nTrattoria Bologna'}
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
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60"
                >
                  {saving ? 'Creating...' : 'Create Campaign'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
