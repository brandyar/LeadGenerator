import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, RefreshCw } from 'lucide-react';
import { LanguageToggle, useI18n } from '../lib/i18n';

interface PublicDownloadViewProps {
  onGoToLogin: () => void;
}

export function PublicDownloadView({ onGoToLogin }: PublicDownloadViewProps) {
  const { lang, t } = useI18n();
  const isFa = lang === 'fa';
  const [status, setStatus] = useState<'downloading' | 'done' | 'error'>('downloading');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const startedRef = useRef(false);

  const triggerDownload = useCallback(async () => {
    setStatus('downloading');
    setErrorMsg(null);
    const endpoints = ['/api/extension/download', '/megalead-chrome-extension.zip'];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, { method: 'GET' });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!res.ok || contentType.includes('text/html')) {
          continue;
        }
        const blob = await res.blob();
        if (blob.size < 1000) continue;

        const objectUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = 'megalead-chrome-extension.zip';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
        setStatus('done');
        return;
      } catch {
        // try next fallback endpoint
      }
    }

    setStatus('error');
    setErrorMsg(
      isFa
        ? 'دانلود خودکار انجام نشد. لطفاً روی دکمه دانلود مستقیم زیر کلیک کنید.'
        : 'Automatic download could not start. Please click the direct download button below.'
    );
  }, [isFa]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void triggerDownload();
  }, [triggerDownload]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white px-6 lg:px-10 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 shrink-0">
          <img
            src="/icon-megalead.png"
            alt={t('app.brand')}
            className="w-8 h-8 rounded-lg object-contain shrink-0"
          />
          <span
            dir="ltr"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            {t('app.brand')}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <LanguageToggle />
          <button
            type="button"
            onClick={onGoToLogin}
            className="h-9 px-4 text-xs font-medium text-slate-900 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            {isFa ? 'ورود به پنل' : 'Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-8 shadow-xs space-y-6">
          <div className="flex items-center gap-3.5">
            <img
              src="/icon-megalead.png"
              alt="MegaLead"
              className="w-12 h-12 rounded-xl object-contain shrink-0"
            />
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                {isFa ? 'دانلود افزونه کروم مگالید' : 'Download MegaLead Chrome Extension'}
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {isFa
                  ? 'بسته رسمی افزونه مرورگر — بدون نیاز به ورود به حساب'
                  : 'Official browser extension package — no sign-in required'}
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3 text-xs">
            {status === 'downloading' && (
              <>
                <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                <span className="text-slate-700 font-medium">
                  {isFa
                    ? 'دانلود فایل megalead-chrome-extension.zip به‌صورت خودکار آغاز شد...'
                    : 'Your download of megalead-chrome-extension.zip is starting automatically...'}
                </span>
              </>
            )}
            {status === 'done' && (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="text-emerald-800 font-medium">
                  {isFa
                    ? 'فایل افزونه با موفقیت دانلود شد. مراحل نصب زیر را دنبال کنید.'
                    : 'Extension ZIP downloaded. Follow the quick install steps below.'}
                </span>
              </>
            )}
            {status === 'error' && (
              <span className="text-amber-800 font-medium">{errorMsg}</span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => void triggerDownload()}
              disabled={status === 'downloading'}
              className="flex-1 h-11 px-5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>
                {isFa ? 'دانلود مستقیم فایل ZIP' : 'Download Extension (.zip)'}
              </span>
            </button>
            <a
              href="/api/extension/download"
              download="megalead-chrome-extension.zip"
              className="h-11 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <span>{isFa ? 'لینک مستقیم' : 'Direct link'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="pt-5 border-t border-slate-100 space-y-2.5 text-xs text-slate-600">
            <div className="font-semibold text-slate-900">
              {isFa ? 'راهنمای نصب سریع در کروم:' : 'Quick Chrome Install:'}
            </div>
            <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
              <li>
                {isFa
                  ? 'فایل زیپ دانلودشده را از حالت فشرده خارج کنید.'
                  : 'Unzip the downloaded megalead-chrome-extension.zip file.'}
              </li>
              <li>
                {isFa ? (
                  <>
                    در مرورگر کروم آدرس{' '}
                    <code dir="ltr" className="px-1.5 py-0.5 bg-slate-100 rounded font-mono text-[11px]">
                      chrome://extensions
                    </code>{' '}
                    را باز کرده و Developer mode را فعال کنید.
                  </>
                ) : (
                  <>
                    Open{' '}
                    <code dir="ltr" className="px-1.5 py-0.5 bg-slate-100 rounded font-mono text-[11px]">
                      chrome://extensions
                    </code>{' '}
                    in Chrome and turn on Developer mode.
                  </>
                )}
              </li>
              <li>
                {isFa
                  ? 'دکمه Load unpacked را بزنید و پوشه استخراج‌شده را انتخاب کنید.'
                  : 'Click Load unpacked and select the extracted folder.'}
              </li>
            </ol>
          </div>
        </div>
      </main>
    </div>
  );
}
