import React from 'react';
import {
  Download,
  FolderKanban,
  LogOut,
  Puzzle,
  Table2,
  X,
} from 'lucide-react';
import type { AccountUsageSummary, CloudUser } from '../types';
import { type TranslationKey, useI18n } from '../lib/i18n';

export type NavSection = 'leads' | 'campaigns' | 'extension';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  user: CloudUser;
  accountUsage: AccountUsageSummary | null;
  leadsCount: number;
  campaignsCount: number;
  downloadingExtension: boolean;
  onDownloadExtension: () => void;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  labelKey: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'leads', labelKey: 'nav.leads', icon: Table2 },
  { id: 'campaigns', labelKey: 'nav.campaigns', icon: FolderKanban },
  { id: 'extension', labelKey: 'nav.extension', icon: Puzzle },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  user,
  accountUsage,
  leadsCount,
  campaignsCount,
  downloadingExtension,
  onDownloadExtension,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { t, getPlanLabel } = useI18n();

  const monthlyPct = accountUsage
    ? Math.min(
        100,
        Math.round(
          (accountUsage.leads_this_month / Math.max(1, accountUsage.limits.monthlyLeads)) * 100
        )
      )
    : 0;
  const meterColor =
    monthlyPct >= 100
      ? 'bg-red-600'
      : monthlyPct >= 80
        ? 'bg-amber-500'
        : 'bg-blue-600';

  const content = (
    <aside className="w-[260px] bg-white border-e border-slate-200 flex flex-col h-full shrink-0">
      <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/icon-megalead.png"
            alt={t('app.brand')}
            className="w-7 h-7 rounded-lg object-contain shrink-0"
          />
          <span
            dir="ltr"
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate"
          >
            {t('app.brand')}
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label={t('app.closeNav')}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          const count =
            item.id === 'leads'
              ? leadsCount
              : item.id === 'campaigns'
              ? campaignsCount
              : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-slate-900 text-white font-medium'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? 'text-white' : 'text-slate-400'
                  }`}
                />
                <span className="truncate">{t(item.labelKey)}</span>
              </span>
              {count !== null && (
                <span
                  dir="ltr"
                  className={`text-xs font-mono tabular-nums ${
                    isActive ? 'text-slate-300' : 'text-slate-400'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-4 py-4 border-t border-slate-200 space-y-4">
        {accountUsage && (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                {t('sidebar.plan', { plan: getPlanLabel(accountUsage.plan_label) })}
              </span>
              <span dir="ltr" className="font-mono tabular-nums text-[11px] text-slate-600">
                {accountUsage.leads_this_month.toLocaleString()} /{' '}
                {accountUsage.limits.monthlyLeads.toLocaleString()}
              </span>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${meterColor}`}
                style={{ width: `${monthlyPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>{t('sidebar.monthlyLeads')}</span>
              <span className="font-mono tabular-nums">
                {t(
                  accountUsage.limits.maxActiveTokens === 1
                    ? 'sidebar.browserSingular'
                    : 'sidebar.browsers',
                  {
                    active: accountUsage.active_tokens,
                    max: accountUsage.limits.maxActiveTokens,
                  }
                )}
              </span>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onDownloadExtension}
          disabled={downloadingExtension}
          className="w-full h-9 px-3 text-xs font-medium text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg disabled:opacity-60 transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span>
            {downloadingExtension ? t('sidebar.preparingZip') : t('sidebar.downloadExt')}
          </span>
        </button>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {[user.first_name, user.last_name].filter(Boolean).join(' ') || user.email}
            </div>
            <div dir="ltr" className="text-[11px] font-mono text-slate-400 truncate text-start">
              {user.email}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title={t('sidebar.signOut')}
            aria-label={t('sidebar.signOut')}
            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4 rtl:rotate-180" />
          </button>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-screen sticky top-0">{content}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
