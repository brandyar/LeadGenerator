import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Link2,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  AccountUsageSummary,
  CloudUser,
  ExtensionTokenRecord,
  SyncLogRecord,
} from '../types';
import { sendExtensionSyncTest } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface ExtensionBridgeStatus {
  installed: boolean;
  connected: boolean;
  userEmail: string | null;
  version: string;
}

interface ExtensionSyncViewProps {
  user: CloudUser;
  accountUsage: AccountUsageSummary | null;
  tokens: ExtensionTokenRecord[];
  syncLogs: SyncLogRecord[];
  downloadingExtension: boolean;
  onDownloadExtension: () => void;
  onCreateToken: (label: string) => Promise<{ plain_token: string }>;
  onRevokeToken: (id: string) => Promise<void>;
  onAfterSyncTest: () => Promise<void>;
}

function safeDisplay(value: unknown, fallback = '—'): string {
  if (typeof value === 'string') return value || fallback;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return String(value);
  return fallback;
}

export function ExtensionSyncView({
  user,
  accountUsage,
  tokens,
  syncLogs,
  downloadingExtension,
  onDownloadExtension,
  onCreateToken,
  onRevokeToken,
  onAfterSyncTest,
}: ExtensionSyncViewProps) {
  const { t, formatDate, getPlanLabel } = useI18n();
  const safeTokens = Array.isArray(tokens)
    ? tokens.filter(
        (t): t is ExtensionTokenRecord => Boolean(t && typeof t === 'object')
      )
    : [];
  const safeSyncLogs = Array.isArray(syncLogs)
    ? syncLogs.filter(
        (l): l is SyncLogRecord => Boolean(l && typeof l === 'object')
      )
    : [];
  const userEmail = typeof user?.email === 'string' ? user.email : '';

  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Extension auto-detection & 1-click pairing state
  const [extStatus, setExtStatus] = useState<ExtensionBridgeStatus | null>(null);
  const [pairing, setPairing] = useState(false);
  const [pairFeedback, setPairFeedback] = useState<string | null>(null);
  const pendingPairResolveRef = useRef<
    ((res: { ok: boolean; userEmail?: string; error?: string }) => void) | null
  >(null);
  const pendingPairIdRef = useRef<string | null>(null);

  // Live Sync Tester state
  const [testToken, setTestToken] = useState('');
  const [testCampaign, setTestCampaign] = useState('Restaurants in Bologna (Sync Test)');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  const cloudAppUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.com';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const expectedOrigin = window.location.origin;

    function handleMessage(event: MessageEvent) {
      if (event.source !== window || event.origin !== expectedOrigin) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'MAPLEAD_EXT_PONG') {
        setExtStatus({
          installed: true,
          connected: Boolean(data.connected),
          userEmail: typeof data.userEmail === 'string' ? data.userEmail : null,
          version: typeof data.version === 'string' ? data.version : '1.0.0',
        });
        return;
      }

      if (
        data.type === 'MAPLEAD_EXT_PAIRED' &&
        pendingPairResolveRef.current &&
        data.requestId === pendingPairIdRef.current
      ) {
        const resolve = pendingPairResolveRef.current;
        pendingPairResolveRef.current = null;
        pendingPairIdRef.current = null;
        resolve({
          ok: Boolean(data.ok),
          userEmail: typeof data.userEmail === 'string' ? data.userEmail : undefined,
          error: typeof data.error === 'string' ? data.error : undefined,
        });
      }
    }

    window.addEventListener('message', handleMessage);
    window.postMessage({ type: 'MAPLEAD_EXT_PING' }, expectedOrigin);
    const retryTimer = window.setTimeout(() => {
      window.postMessage({ type: 'MAPLEAD_EXT_PING' }, expectedOrigin);
    }, 600);

    return () => {
      window.removeEventListener('message', handleMessage);
      window.clearTimeout(retryTimer);
    };
  }, []);

  async function handleAutoPairExtension() {
    if (pairing || typeof window === 'undefined') return;
    setPairing(true);
    setPairFeedback(null);
    setError(null);

    try {
      const dateStamp = new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());
      const res = await onCreateToken(`Chrome Auto-Connect (${dateStamp})`);
      const requestId = `pair_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      const fullName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();

      const pairResult = await new Promise<{
        ok: boolean;
        userEmail?: string;
        error?: string;
      }>((resolve) => {
        pendingPairResolveRef.current = resolve;
        pendingPairIdRef.current = requestId;

        const timeout = window.setTimeout(() => {
          if (pendingPairIdRef.current === requestId) {
            pendingPairResolveRef.current = null;
            pendingPairIdRef.current = null;
            resolve({
              ok: false,
              error: t('ext.pairTimeout'),
            });
          }
        }, 4000);

        const origResolve = pendingPairResolveRef.current;
        pendingPairResolveRef.current = (result) => {
          window.clearTimeout(timeout);
          origResolve(result);
        };

        window.postMessage(
          {
            type: 'MAPLEAD_EXT_PAIR',
            requestId,
            syncToken: res.plain_token,
            userEmail: user.email,
            userName: fullName,
          },
          window.location.origin
        );
      });

      if (!pairResult.ok) {
        setPairFeedback(pairResult.error || t('ext.pairFail'));
      } else {
        setExtStatus((prev) => ({
          installed: true,
          connected: true,
          userEmail: pairResult.userEmail || user.email,
          version: prev?.version || '1.0.0',
        }));
        setPairFeedback(t('ext.pairSuccess', { email: user.email }));
      }
    } catch (err) {
      setPairFeedback(
        err instanceof Error ? err.message : t('toast.extConnectFail')
      );
    } finally {
      setPairing(false);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  }

  async function handleGenerateToken(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    setError(null);
    setCreating(true);
    try {
      const res = await onCreateToken(label.trim());
      setFreshToken(res.plain_token);
      setTestToken(res.plain_token);
      setLabel('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('toast.extConnectFail'));
    } finally {
      setCreating(false);
    }
  }

  async function handleRunLiveSyncTest() {
    if (!testToken.trim()) {
      setTestResult(t('ext.testNeedToken'));
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const now = new Date().toISOString();
      const suffix = Date.now().toString(36);
      const result = await sendExtensionSyncTest(testToken.trim(), {
        campaign_name: testCampaign.trim() || 'Restaurants in Bologna',
        keywords: ['Restaurants in Bologna'],
        extension_version: '1.0.0',
        leads: [
          {
            name: 'Osteria del Sole Centro',
            category: 'Italian restaurant',
            phone: '+39 051 224 9180',
            website: 'https://osteriadelsolebologna.it',
            address: 'Vicolo Ranocchi 1, 40124 Bologna BO, Italy',
            city: 'Bologna',
            country: 'Italy',
            mapsUrl: `https://www.google.com/maps/place/Osteria+del+Sole+${suffix}?hl=en`,
            rating: '4.8',
            reviewsCount: '412',
            openingHours: 'Tue-Sun 12:00-23:00',
            description: 'Historic Bolognese kitchen serving handmade tortellini and local wines.',
            keyword: 'Restaurants in Bologna',
            scrapedAt: now,
          },
          {
            name: 'Trattoria Via Emilia',
            category: 'Trattoria',
            phone: '+39 051 649 1122',
            website: 'https://trattoriaviaemilia.com',
            address: 'Via Clavature 16, 40124 Bologna BO, Italy',
            city: 'Bologna',
            country: 'Italy',
            mapsUrl: `https://www.google.com/maps/place/Trattoria+Via+Emilia+${suffix}?hl=en`,
            rating: '4.6',
            reviewsCount: '195',
            openingHours: 'Mon-Sat 12:30-22:30',
            description: 'Traditional Emilian pasta house near Piazza Maggiore.',
            keyword: 'Restaurants in Bologna',
            scrapedAt: now,
          },
        ],
        websiteEnrichment: {
          'osteriadelsolebologna.it': {
            status: 'complete',
            fetchedAt: now,
            pageTitle: 'Osteria del Sole — Traditional Cuisine in Bologna',
            metaDescription: 'Book a table in central Bologna for authentic handmade pasta.',
            contactPageUrl: 'https://osteriadelsolebologna.it/contatti',
            hasContactForm: true,
            emails: ['reservations@osteriadelsolebologna.it'],
            socialLinks: [
              'https://instagram.com/osteriadelsolebologna',
              'https://facebook.com/osteriadelsolebologna',
            ],
          },
          'trattoriaviaemilia.com': {
            status: 'complete',
            fetchedAt: now,
            pageTitle: 'Trattoria Via Emilia Bologna',
            metaDescription: 'Family-owned trattoria in the Quadrilatero district.',
            contactPageUrl: 'https://trattoriaviaemilia.com/contact',
            hasContactForm: false,
            emails: ['info@trattoriaviaemilia.com', 'events@trattoriaviaemilia.com'],
            socialLinks: [
              'https://instagram.com/trattoriaviaemilia',
              'https://tiktok.com/@trattoriaviaemilia',
            ],
          },
        },
      });

      setTestResult(
        t('ext.testSuccess', {
          received: result.receivedCount,
          inserted: result.insertedCount,
          updated: result.updatedCount,
        })
      );
      await onAfterSyncTest();
    } catch (err) {
      setTestResult(err instanceof Error ? err.message : t('ext.testFail'));
    } finally {
      setTesting(false);
    }
  }

  const isConnectedToCurrentAccount = Boolean(
    extStatus?.connected &&
      userEmail &&
      extStatus.userEmail?.toLowerCase() === userEmail.toLowerCase()
  );

  return (
    <div className="space-y-6">
      {/* Section 1: Universal Chrome Extension Download & One-Click Pairing */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-base font-bold text-slate-900">
              {t('ext.title')}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {t('ext.subtitle')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {extStatus?.installed && (
              <button
                type="button"
                onClick={handleAutoPairExtension}
                disabled={pairing}
                className="h-10 px-4 text-xs font-medium text-slate-900 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200/70 disabled:opacity-60 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Link2 className="w-4 h-4" />
                <span>
                  {pairing
                    ? t('ext.connecting')
                    : isConnectedToCurrentAccount
                      ? t('ext.reconnect')
                      : t('ext.connectAccount')}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onDownloadExtension}
              disabled={downloadingExtension}
              className="h-10 px-5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              <span>
                {downloadingExtension ? t('ext.preparingPkg') : t('ext.downloadZip')}
              </span>
            </button>
          </div>
        </div>

        {extStatus?.installed && (
          <div className="p-3.5 rounded-lg bg-emerald-50/70 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {isConnectedToCurrentAccount
                  ? t('ext.statusConnected', {
                      version: extStatus.version,
                      email: user.email,
                    })
                  : extStatus.connected && extStatus.userEmail
                    ? t('ext.statusOther', {
                        version: extStatus.version,
                        email: extStatus.userEmail,
                      })
                    : t('ext.statusDetected', { version: extStatus.version })}
              </span>
            </div>
          </div>
        )}

        {pairFeedback && (
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
            {pairFeedback}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100 text-xs">
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">{t('ext.step1Title')}</div>
            <p className="text-slate-500 leading-relaxed">
              {t('ext.step1Desc')}{' '}
              <span dir="ltr" className="font-mono text-slate-700 inline-block">
                chrome://extensions
              </span>
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">{t('ext.step2Title')}</div>
            <p className="text-slate-500 leading-relaxed">{t('ext.step2Desc')}</p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-slate-900">{t('ext.step3Title')}</div>
            <p className="text-slate-500 leading-relaxed">{t('ext.step3Desc')}</p>
          </div>
        </div>
      </div>

      {/* Section 2: Connected Devices & Sync Tokens */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">{t('ext.tokensTitle')}</h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {t('ext.tokensSubtitle')}
            </p>
          </div>
          {accountUsage && (
            <div className="text-end shrink-0">
              <div className="text-xs font-semibold font-mono tabular-nums text-slate-900">
                {t('ext.browsersCount', {
                  used: safeTokens.length,
                  max: accountUsage.limits.maxActiveTokens,
                })}
              </div>
              <div className="text-[11px] text-slate-400">
                {t('ext.planLimitLabel', { plan: getPlanLabel(accountUsage.plan_label) })}
              </div>
            </div>
          )}
        </div>

        {safeTokens.length > 0 ? (
          <div className="border border-slate-200 rounded-lg overflow-x-auto">
            <table className="w-full text-start border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
                  <th className="py-2.5 px-4 font-medium text-start">{t('ext.colDevice')}</th>
                  <th className="py-2.5 px-4 font-medium text-start">{t('ext.colPrefix')}</th>
                  <th className="py-2.5 px-4 font-medium text-end">{t('ext.colTotalSynced')}</th>
                  <th className="py-2.5 px-4 font-medium text-start">{t('ext.colLastUsed')}</th>
                  <th className="py-2.5 px-4 font-medium text-end">{t('ext.colAction')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {safeTokens.map((tok, idx) => (
                  <tr key={safeDisplay(tok.id, `tok-${idx}`)}>
                    <td className="py-3 px-4 font-medium text-slate-900 flex items-center gap-2">
                      <KeyRound className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{safeDisplay(tok.label, 'Chrome Extension')}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600">
                      <span dir="ltr">{safeDisplay(tok.token_prefix)}</span>
                    </td>
                    <td className="py-3 px-4 text-end font-mono tabular-nums text-slate-800">
                      {safeDisplay(tok.total_synced, '0')}
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {formatDate(tok.last_used_at)}
                    </td>
                    <td className="py-3 px-4 text-end">
                      {typeof tok.id === 'string' && tok.id ? (
                        <button
                          type="button"
                          onClick={() => onRevokeToken(tok.id)}
                          className="text-red-600 hover:text-red-800 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{t('ext.revoke')}</span>
                        </button>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-400">{t('ext.noTokens')}</p>
        )}

        {/* Optional Manual Token Generator */}
        <div className="pt-4 border-t border-slate-100 space-y-3">
          <div className="text-xs font-semibold text-slate-800">
            {t('ext.manualTitle')}
          </div>
          <form onSubmit={handleGenerateToken} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              disabled={
                Boolean(
                  accountUsage &&
                    safeTokens.length >= accountUsage.limits.maxActiveTokens
                )
              }
              placeholder={
                accountUsage && safeTokens.length >= accountUsage.limits.maxActiveTokens
                  ? t('ext.limitPlaceholder')
                  : t('ext.labelPlaceholder')
              }
              className="flex-1 h-10 px-3 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-400"
            />
            <button
              type="submit"
              disabled={
                creating ||
                Boolean(
                  accountUsage &&
                    safeTokens.length >= accountUsage.limits.maxActiveTokens
                )
              }
              className="h-10 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{creating ? t('ext.generating') : t('ext.generateToken')}</span>
            </button>
          </form>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {freshToken && (
            <div className="p-4 rounded-lg bg-slate-900 text-slate-100 space-y-2.5">
              <div className="flex items-center justify-between gap-4">
                <span className="text-xs font-medium text-amber-300">
                  {t('ext.copyOnceWarning')}
                </span>
                <button
                  type="button"
                  onClick={() => copyText('fresh-token', freshToken)}
                  className="px-2.5 py-1 text-xs bg-slate-800 hover:bg-slate-700 rounded text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {copiedKey === 'fresh-token' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{t('drawer.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t('ext.copyToken')}</span>
                    </>
                  )}
                </button>
              </div>
              <div
                dir="ltr"
                className="font-mono text-xs text-slate-200 bg-slate-950/70 px-3 py-2 rounded break-all select-all text-start"
              >
                {freshToken}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section 3: Server URL + Live Sync Test */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">{t('ext.domainTitle')}</h3>
          <p className="text-xs text-slate-500 leading-relaxed">{t('ext.domainDesc')}</p>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{t('ext.cloudAppUrl')}</span>
              <button
                type="button"
                onClick={() => copyText('app-url', cloudAppUrl)}
                className="text-blue-600 hover:underline"
              >
                {copiedKey === 'app-url' ? t('drawer.copied') : t('ext.copyUrl')}
              </button>
            </div>
            <div
              dir="ltr"
              className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-800 break-all text-start"
            >
              {cloudAppUrl}
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">{t('ext.testTitle')}</h3>
          <p className="text-xs text-slate-500 leading-relaxed">{t('ext.testDesc')}</p>

          <div className="space-y-3">
            <div>
              <label className="block text-xs text-slate-600 mb-1">
                {t('ext.syncTokenLabel')}
              </label>
              <input
                type="password"
                dir="ltr"
                value={testToken}
                onChange={(e) => setTestToken(e.target.value)}
                placeholder="mlk_..."
                className="w-full h-9 px-3 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">
                {t('ext.targetCampaignLabel')}
              </label>
              <input
                type="text"
                value={testCampaign}
                onChange={(e) => setTestCampaign(e.target.value)}
                className="w-full h-9 px-3 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            <button
              type="button"
              onClick={handleRunLiveSyncTest}
              disabled={testing}
              className="h-9 px-4 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 rtl:rotate-180" />
              <span>{testing ? t('ext.sendingTest') : t('ext.sendSampleBtn')}</span>
            </button>

            {testResult && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                {testResult}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Section 4: Recent Sync Logs */}
      {safeSyncLogs.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-xs font-bold text-slate-900">{t('ext.logsTitle')}</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] text-slate-500">
                  <th className="py-2.5 px-5 font-medium text-start">{t('ext.colTimestamp')}</th>
                  <th className="py-2.5 px-4 font-medium text-end">{t('ext.colReceived')}</th>
                  <th className="py-2.5 px-4 font-medium text-end">{t('ext.colInserted')}</th>
                  <th className="py-2.5 px-4 font-medium text-end">{t('ext.colUpdated')}</th>
                  <th className="py-2.5 px-5 font-medium text-end">{t('ext.colVersion')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {safeSyncLogs.map((log, idx) => (
                  <tr key={safeDisplay(log.id, `log-${idx}`)}>
                    <td className="py-2.5 px-5 text-slate-600">
                      {formatDate(log.date_created)}
                    </td>
                    <td className="py-2.5 px-4 text-end font-mono tabular-nums text-slate-900">
                      {safeDisplay(log.received_count, '0')}
                    </td>
                    <td className="py-2.5 px-4 text-end font-mono tabular-nums text-emerald-700">
                      {safeDisplay(log.inserted_count, '0')}
                    </td>
                    <td className="py-2.5 px-4 text-end font-mono tabular-nums text-slate-500">
                      {safeDisplay(log.updated_count, '0')}
                    </td>
                    <td className="py-2.5 px-5 text-end font-mono text-slate-500">
                      <span dir="ltr">{safeDisplay(log.extension_version, '1.0.0')}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
