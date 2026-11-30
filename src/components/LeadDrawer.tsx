import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MapPin,
  Trash2,
  X,
} from 'lucide-react';
import type { LeadRecord, LeadStatus } from '../types';
import { formatShortDate, LEAD_STATUS_META, safeHref } from '../lib/api';

interface LeadDrawerProps {
  lead: LeadRecord | null;
  onClose: () => void;
  onSave: (
    leadId: string,
    patch: { lead_status?: LeadStatus; notes?: string }
  ) => Promise<void>;
  onDelete: (leadId: string) => Promise<void>;
}

export function LeadDrawer({ lead, onClose, onSave, onDelete }: LeadDrawerProps) {
  const [status, setStatus] = useState<LeadStatus>('new');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (lead) {
      setStatus(lead.lead_status);
      setNotes(lead.notes || '');
      setConfirmDelete(false);
    }
  }, [lead]);

  if (!lead) return null;

  const mapsHref = safeHref(lead.google_maps_url);
  const websiteHref = safeHref(lead.website);

  const socialLinks = [
    { name: 'Instagram', url: safeHref(lead.instagram_url) },
    { name: 'LinkedIn', url: safeHref(lead.linkedin_url) },
    { name: 'Facebook', url: safeHref(lead.facebook_url) },
    { name: 'YouTube', url: safeHref(lead.youtube_url) },
    { name: 'TikTok', url: safeHref(lead.tiktok_url) },
    { name: 'X / Twitter', url: safeHref(lead.twitter_url) },
  ].filter((item): item is { name: string; url: string } => Boolean(item.url));

  async function copyValue(val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedText(val);
      setTimeout(() => setCopiedText(null), 1600);
    } catch {
      // Clipboard blocked in restricted context
    }
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(lead!.id, { lead_status: status, notes });
    } finally {
      setSaving(false);
    }
  }

  const locationLabel = [lead.city, lead.country].filter(Boolean).join(', ');

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/30"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-lg bg-white border-l border-slate-200 h-full flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {lead.business_name}
            </h2>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
              <span>{lead.category || 'Uncategorized'}</span>
              {locationLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{locationLabel}</span>
                </>
              )}
              {lead.rating !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {lead.rating.toFixed(1)}★
                    {lead.reviews_count !== null ? ` (${lead.reviews_count})` : ''}
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lead details"
            className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Google Maps Details */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-900">
              Google Maps Listing Details
            </h3>
            <dl className="divide-y divide-slate-100 border-y border-slate-100 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 shrink-0">Phone</dt>
                <dd className="font-mono text-slate-900 flex items-center gap-2">
                  <span>{lead.phone || '—'}</span>
                  {lead.phone && (
                    <button
                      type="button"
                      onClick={() => copyValue(lead.phone)}
                      className="text-slate-400 hover:text-slate-700"
                      title="Copy phone number"
                    >
                      {copiedText === lead.phone ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </dd>
              </div>

              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 shrink-0">Website</dt>
                <dd className="min-w-0">
                  {websiteHref ? (
                    <a
                      href={websiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-blue-600 hover:underline inline-flex items-center gap-1 truncate max-w-[270px]"
                    >
                      <span className="truncate">{websiteHref}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-slate-400">Not listed</span>
                  )}
                </dd>
              </div>

              <div className="py-2.5 flex items-start justify-between gap-4">
                <dt className="text-slate-500 shrink-0">Address</dt>
                <dd className="text-slate-700 text-right leading-5">
                  {lead.address || '—'}
                </dd>
              </div>

              {lead.opening_hours && (
                <div className="py-2.5 flex items-start justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">Opening Hours</dt>
                  <dd className="text-slate-700 text-right leading-5">
                    {lead.opening_hours}
                  </dd>
                </div>
              )}

              {lead.description && (
                <div className="py-2.5 flex items-start justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">Maps Summary</dt>
                  <dd className="text-slate-700 text-right leading-5">
                    {lead.description}
                  </dd>
                </div>
              )}

              {lead.keyword && (
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">Search Keyword</dt>
                  <dd className="text-slate-700 font-mono text-[11px]">
                    {lead.keyword}
                  </dd>
                </div>
              )}

              {mapsHref && (
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">Google Maps</dt>
                  <dd>
                    <a
                      href={mapsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline inline-flex items-center gap-1"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Open listing</span>
                    </a>
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {/* Website Homepage Enrichment */}
          {(lead.website_page_title || lead.website_description || lead.website_error) && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900">
                  Homepage Metadata
                </h3>
                {lead.website_checked_at && (
                  <span className="text-[11px] text-slate-400">
                    Scanned {formatShortDate(lead.website_checked_at)}
                  </span>
                )}
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                {lead.website_page_title && (
                  <div className="font-medium text-slate-900">
                    {lead.website_page_title}
                  </div>
                )}
                {lead.website_description && (
                  <p className="text-slate-600 leading-5">
                    {lead.website_description}
                  </p>
                )}
                {lead.website_error && (
                  <p className="text-red-600">{lead.website_error}</p>
                )}
              </div>
            </div>
          )}

          {/* Extracted Emails */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Extracted Homepage Emails
            </h3>
            {lead.emails.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {lead.emails.map((email) => (
                  <div
                    key={email}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="font-mono text-slate-800 truncate">
                      {email}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyValue(email)}
                      className="text-slate-400 hover:text-slate-900 flex items-center gap-1 text-[11px] shrink-0"
                    >
                      {copiedText === email ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-600">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                No public email addresses extracted from the homepage yet.
              </p>
            )}
          </div>

          {/* Social Links */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">
              Extracted Social Profiles
            </h3>
            {socialLinks.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {socialLinks.map((social) => (
                  <div
                    key={social.name}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-slate-600 shrink-0">{social.name}</span>
                    <a
                      href={social.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[11px] text-blue-600 hover:underline truncate flex items-center gap-1"
                    >
                      <span className="truncate">{social.url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                No social media profiles found on the homepage.
              </p>
            )}
          </div>

          {/* CRM Status & Notes */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-900">
              CRM Pipeline & Notes
            </h3>

            <div>
              <label className="block text-xs text-slate-600 mb-1.5">
                Current Stage
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LeadStatus)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              >
                {(Object.keys(LEAD_STATUS_META) as LeadStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {LEAD_STATUS_META[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1.5">
                Notes
              </label>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Outreach summary, follow-up date, or deal details..."
                className="w-full p-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 leading-5"
              />
            </div>

            <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
              <span>Scraped {formatShortDate(lead.scraped_at)}</span>
              {lead.website_host && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{lead.website_host}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70">
          {confirmDelete ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onDelete(lead.id)}
                className="h-9 px-3 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="h-9 px-3 text-xs text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="h-9 px-3 text-xs text-red-600 hover:bg-red-50 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Lead</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-9 px-5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </aside>
    </div>
  );
}
