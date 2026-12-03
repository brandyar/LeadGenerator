import React, { useState } from 'react';
import { ArrowRight, Cloud, Globe, MapPin, ShieldCheck } from 'lucide-react';
import type { CloudUser } from '../types';
import { loginAccount, registerAccount } from '../lib/api';
import { LanguageToggle, useI18n } from '../lib/i18n';

interface AuthViewProps {
  connectingExtension?: boolean;
  onAuthenticated: (accessToken: string, user: CloudUser) => void;
}

export function AuthView({
  connectingExtension = false,
  onAuthenticated,
}: AuthViewProps) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'register' | 'login'>(
    connectingExtension ? 'login' : 'register'
  );
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result =
        mode === 'register'
          ? await registerAccount({
              first_name: firstName,
              last_name: lastName,
              email,
              password,
            })
          : await loginAccount({ email, password });

      onAuthenticated(result.accessToken, result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.failed'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white px-6 lg:px-10 h-16 flex items-center justify-between gap-6">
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
        <div className="hidden lg:flex items-center gap-5 text-xs text-slate-500">
          <span className="whitespace-nowrap">{t('auth.tag1')}</span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{t('auth.tag2')}</span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">{t('auth.tag3')}</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <LanguageToggle />
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'register' ? 'login' : 'register');
              setError(null);
            }}
            className="h-9 px-4 text-xs font-medium text-slate-900 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            {mode === 'register' ? t('auth.signIn') : t('auth.createAccount')}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 lg:px-10 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-stretch">
        <section className="lg:col-span-6 flex flex-col justify-between bg-slate-900 text-slate-100 rounded-xl p-8 lg:p-10">
          <div className="space-y-6">
            <p className="text-xs text-slate-400">{t('auth.heroEyebrow')}</p>
            <h1 className="text-3xl lg:text-4xl font-bold leading-tight text-white [text-wrap:balance]">
              {t('auth.heroTitle')}
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 max-w-lg">
              {t('auth.heroDesc')}
            </p>
          </div>

          <div className="mt-10 pt-8 border-t border-slate-800 space-y-5">
            <div className="flex items-start gap-3.5">
              <MapPin className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  {t('auth.feat1Title')}
                </h2>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  {t('auth.feat1Desc')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <Globe className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  {t('auth.feat2Title')}
                </h2>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  {t('auth.feat2Desc')}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <Cloud className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-white">
                  {t('auth.feat3Title')}
                </h2>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  {t('auth.feat3Desc')}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-8 lg:p-10 flex flex-col justify-center">
          {connectingExtension && (
            <div className="mb-6 p-3.5 rounded-lg bg-blue-50 border border-blue-200 flex items-start gap-2.5 text-xs text-blue-900 leading-relaxed">
              <Cloud className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                <strong>{t('auth.connectBannerTitle')}</strong> {t('auth.connectBannerBody')}
              </span>
            </div>
          )}

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit mb-7">
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('auth.createCloudAccount')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('auth.signIn')}
            </button>
          </div>

          <h2 className="text-xl font-bold text-slate-900">
            {mode === 'register' ? t('auth.registerHeading') : t('auth.loginHeading')}
          </h2>
          <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
            {mode === 'register' ? t('auth.registerSubtitle') : t('auth.loginSubtitle')}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="auth-first-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    {t('auth.firstName')}
                  </label>
                  <input
                    id="auth-first-name"
                    type="text"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder={t('auth.firstNamePlaceholder')}
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label
                    htmlFor="auth-last-name"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    {t('auth.lastName')}
                  </label>
                  <input
                    id="auth-last-name"
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder={t('auth.lastNamePlaceholder')}
                    className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {t('auth.workEmail')}
              </label>
              <input
                id="auth-email"
                type="email"
                dir="ltr"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                {t('auth.password')}
              </label>
              <input
                id="auth-password"
                type="password"
                dir="ltr"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('auth.passwordPlaceholder')}
                className="w-full h-10 px-3 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 px-5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
            >
              <span>
                {submitting
                  ? t('auth.pleaseWait')
                  : mode === 'register'
                  ? t('auth.createAndContinue')
                  : t('auth.signIn')}
              </span>
              <ArrowRight className="w-4 h-4 rtl:rotate-180" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-500 leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <span>{t('auth.securityNote')}</span>
          </div>
        </section>
      </main>
    </div>
  );
}
