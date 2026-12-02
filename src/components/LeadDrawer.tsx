import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  MapPin,
  Plus,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { LeadRecord, LeadStatus } from '../types';
import { LEAD_STATUS_META, safeHref } from '../lib/api';
import { evaluateLeadIntelligence } from '../lib/leadIntelligence';
import { useI18n } from '../lib/i18n';

interface LeadDrawerProps {
  lead: LeadRecord | null;
  onClose: () => void;
  onSave: (
    leadId: string,
    patch: { lead_status?: LeadStatus; notes?: string; tags?: string[] }
  ) => Promise<void>;
  onDelete: (leadId: string) => Promise<void>;
}

export function LeadDrawer({ lead, onClose, onSave, onDelete }: LeadDrawerProps) {
  const { t, formatDate, getLeadStatusLabel, getSignalMeta, getBreakdownLabel } = useI18n();
  const [status, setStatus] = useState<LeadStatus>('new');
  const [notes, setNotes] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (lead) {
      setStatus(lead.lead_status);
      setNotes(lead.notes || '');
      setTags(Array.isArray(lead.tags) ? lead.tags : []);
      setTagInput('');
      setConfirmDelete(false);
    }
  }, [lead]);

  const intelligence = useMemo(
    () => (lead ? evaluateLeadIntelligence(lead) : null),
    [lead]
  );

  if (!lead || !intelligence) return null;

  const mapsHref = safeHref(lead.google_maps_url);
  const websiteHref = safeHref(lead.website);
  const contactPageHref = safeHref(lead.contact_page_url);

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

  function handleAddTag() {
    const clean = tagInput.trim().slice(0, 40);
    if (!clean) return;
    if (tags.length >= 10) return;
    if (tags.some((tg) => tg.toLowerCase() === clean.toLowerCase())) {
      setTagInput('');
      return;
    }
    setTags((prev) => [...prev, clean]);
    setTagInput('');
  }

  function handleRemoveTag(target: string) {
    setTags((prev) => prev.filter((tg) => tg !== target));
  }

  async function handleSave() {
    setSaving(true);
    try {
      await onSave(lead!.id, { lead_status: status, notes, tags });
    } finally {
      setSaving(false);
    }
  }

  const locationLabel = [lead.city, lead.country].filter(Boolean).join(', ');
  const scoreToneClass =
    intelligence.tier === 'high'
      ? 'text-emerald-700'
      : intelligence.tier === 'medium'
        ? 'text-blue-700'
        : 'text-slate-600';
  const scoreBarClass =
    intelligence.tier === 'high'
      ? 'bg-emerald-600'
      : intelligence.tier === 'medium'
        ? 'bg-blue-600'
        : 'bg-slate-400';
  const tierLabel =
    intelligence.tier === 'high'
      ? t('drawer.tierHigh')
      : intelligence.tier === 'medium'
        ? t('drawer.tierMedium')
        : t('drawer.tierLow');

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-900/30"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-lg bg-white border-s border-slate-200 h-full flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 truncate">
              {lead.business_name}
            </h2>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 flex-wrap">
              <span>{lead.category || t('leads.uncategorized')}</span>
              {locationLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{locationLabel}</span>
                </>
              )}
              {lead.rating !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono tabular-nums">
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
            aria-label={t('drawer.closeAria')}
            className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Lead Score & Opportunity Signals */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  {t('drawer.scoreTitle')}
                </h3>
                <p className={`text-[11px] font-medium mt-0.5 ${scoreToneClass}`}>
                  {tierLabel}
                </p>
              </div>
              <div dir="ltr" className="flex items-baseline gap-1 font-mono tabular-nums">
                <span className={`text-2xl font-bold ${scoreToneClass}`}>
                  {intelligence.score}
                </span>
                <span className="text-xs text-slate-400">/ 100</span>
              </div>
            </div>

            <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${scoreBarClass}`}
                style={{ width: `${intelligence.score}%` }}
              />
            </div>

            {intelligence.signals.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                <div className="text-[11px] font-medium text-slate-500">
                  {t('drawer.detectedSignals')}
                </div>
                <ul className="space-y-1 text-xs">
                  {intelligence.signals.map((sigId) => {
                    const meta = getSignalMeta(sigId);
                    if (!meta) return null;
                    return (
                      <li key={sigId} className="leading-5">
                        <span className={`font-semibold ${meta.toneClass}`}>
                          {meta.label}
                        </span>
                        <span className="text-slate-400 mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-600">{meta.description}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {intelligence.breakdown.length > 0 && (
              <div className="pt-2 border-t border-slate-200/80 space-y-1">
                <div className="text-[11px] font-medium text-slate-500">
                  {t('drawer.scoreBreakdown')}
                </div>
                <div className="divide-y divide-slate-200/60">
                  {intelligence.breakdown.map((item) => (
                    <div
                      key={item.label}
                      className="py-1 flex items-center justify-between gap-3 text-[11px]"
                    >
                      <span className="text-slate-600">{getBreakdownLabel(item.label)}</span>
                      <span dir="ltr" className="font-mono tabular-nums font-medium text-slate-900">
                        +{item.points}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Google Maps Details */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-900">
              {t('drawer.mapsDetails')}
            </h3>
            <dl className="divide-y divide-slate-100 border-y border-slate-100 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-slate-500 shrink-0">{t('drawer.phone')}</dt>
                <dd className="font-mono text-slate-900 flex items-center gap-2">
                  <span dir="ltr">{lead.phone || '—'}</span>
                  {lead.phone && (
                    <button
                      type="button"
                      onClick={() => copyValue(lead.phone)}
                      className="text-slate-400 hover:text-slate-700"
                      title={t('drawer.copyPhone')}
                      aria-label={t('drawer.copyPhone')}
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
                <dt className="text-slate-500 shrink-0">{t('drawer.website')}</dt>
                <dd className="min-w-0">
                  {websiteHref ? (
                    <a
                      href={websiteHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      className="font-mono text-blue-600 hover:underline inline-flex items-center gap-1 truncate max-w-[270px]"
                    >
                      <span className="truncate">{websiteHref}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  ) : (
                    <span className="text-slate-400">{t('drawer.notListed')}</span>
                  )}
                </dd>
              </div>

              <div className="py-2.5 flex items-start justify-between gap-4">
                <dt className="text-slate-500 shrink-0">{t('drawer.address')}</dt>
                <dd className="text-slate-700 text-end leading-5">
                  {lead.address || '—'}
                </dd>
              </div>

              {lead.opening_hours && (
                <div className="py-2.5 flex items-start justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">{t('drawer.openingHours')}</dt>
                  <dd className="text-slate-700 text-end leading-5">
                    {lead.opening_hours}
                  </dd>
                </div>
              )}

              {lead.description && (
                <div className="py-2.5 flex items-start justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">{t('drawer.mapsSummary')}</dt>
                  <dd className="text-slate-700 text-end leading-5">
                    {lead.description}
                  </dd>
                </div>
              )}

              {lead.keyword && (
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">{t('drawer.searchKeyword')}</dt>
                  <dd className="text-slate-700 font-mono text-[11px]">
                    {lead.keyword}
                  </dd>
                </div>
              )}

              {mapsHref && (
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-slate-500 shrink-0">{t('drawer.googleMaps')}</dt>
                  <dd>
                    <a
                      href={mapsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline inline-flex items-center gap-1"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{t('drawer.openListing')}</span>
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
                  {t('drawer.websiteMeta')}
                </h3>
                {lead.website_checked_at && (
                  <span className="text-[11px] text-slate-400">
                    {t('drawer.scannedAt', { date: formatDate(lead.website_checked_at) })}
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

          {/* Contact Page & Contact Form */}
          {(contactPageHref || (websiteHref && lead.website_status === 'complete')) && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">
                  {t('drawer.contactPage')}
                </h3>
                {contactPageHref && (
                  <span
                    className={`text-[11px] font-medium ${
                      lead.has_contact_form ? 'text-emerald-700' : 'text-blue-600'
                    }`}
                  >
                    {lead.has_contact_form
                      ? t('drawer.contactFormDetected')
                      : t('drawer.contactPageFound')}
                  </span>
                )}
              </div>
              {contactPageHref ? (
                <div className="px-3.5 py-2.5 border border-slate-200 rounded-lg bg-white flex items-center justify-between gap-3 text-xs">
                  <a
                    href={contactPageHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    className="font-mono text-[11px] text-blue-600 hover:underline truncate inline-flex items-center gap-1.5 min-w-0"
                  >
                    <FileText
                      className={`w-3.5 h-3.5 shrink-0 ${
                        lead.has_contact_form ? 'text-emerald-600' : 'text-blue-600'
                      }`}
                    />
                    <span className="truncate">{contactPageHref}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                  <button
                    type="button"
                    onClick={() => copyValue(contactPageHref)}
                    title={t('drawer.copyContactPage')}
                    aria-label={t('drawer.copyContactPage')}
                    className="text-slate-400 hover:text-slate-900 flex items-center gap-1 text-[11px] shrink-0"
                  >
                    {copiedText === contactPageHref ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-600">{t('drawer.copied')}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{t('drawer.copy')}</span>
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-400">{t('drawer.noContactPage')}</p>
              )}
            </div>
          )}

          {/* Extracted Emails */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">
              {t('drawer.extractedEmails')}
            </h3>
            {lead.emails.length > 0 ? (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {lead.emails.map((email) => (
                  <div
                    key={email}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <span dir="ltr" className="font-mono text-slate-800 truncate">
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
                          <span className="text-emerald-600">{t('drawer.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{t('drawer.copy')}</span>
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">{t('drawer.noEmails')}</p>
            )}
          </div>

          {/* Social Links */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900">
              {t('drawer.extractedSocials')}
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
                      dir="ltr"
                      className="font-mono text-[11px] text-blue-600 hover:underline truncate flex items-center gap-1"
                    >
                      <span className="truncate">{social.url}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">{t('drawer.noSocials')}</p>
            )}
          </div>

          {/* CRM Status, Tags & Notes */}
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-900">
              {t('drawer.crmSection')}
            </h3>

            <div>
              <label className="block text-xs text-slate-600 mb-1.5">
                {t('drawer.currentStage')}
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LeadStatus)}
                className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              >
                {(Object.keys(LEAD_STATUS_META) as LeadStatus[]).map((key) => (
                  <option key={key} value={key}>
                    {getLeadStatusLabel(key)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1.5">
                {t('drawer.tags')}
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Tag className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    maxLength={40}
                    placeholder={t('drawer.tagInputPlaceholder')}
                    className="w-full h-9 ps-8 pe-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddTag}
                  disabled={!tagInput.trim() || tags.length >= 10}
                  className="h-9 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('drawer.add')}</span>
                </button>
              </div>
              {tags.length > 0 && (
                <div className="flex items-center flex-wrap gap-1.5 mt-2">
                  {tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      title={t('drawer.removeTagTitle', { tag })}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:border-red-300 hover:text-red-700 transition-colors"
                    >
                      <span dir="ltr">#{tag}</span>
                      <X className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1.5">
                {t('drawer.notes')}
              </label>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('drawer.notesPlaceholder')}
                className="w-full p-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 leading-5"
              />
            </div>

            <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap">
              <span>{t('drawer.scrapedAt', { date: formatDate(lead.scraped_at) })}</span>
              {lead.website_host && (
                <>
                  <span aria-hidden="true">·</span>
                  <span dir="ltr" className="font-mono">
                    {lead.website_host}
                  </span>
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
                {t('drawer.confirmDelete')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="h-9 px-3 text-xs text-slate-600 hover:text-slate-900"
              >
                {t('leads.cancel')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="h-9 px-3 text-xs text-red-600 hover:bg-red-50 rounded-lg flex items-center gap-1.5 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('drawer.deleteLead')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-9 px-5 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {saving ? t('leads.saving') : t('drawer.saveChanges')}
          </button>
        </div>
      </aside>
    </div>
  );
}
