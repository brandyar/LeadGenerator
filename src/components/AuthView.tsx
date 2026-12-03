import React, { useState } from 'react';
import { Cloud, Eye, EyeOff } from 'lucide-react';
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
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

  function switchMode(next: 'login' | 'register') {
    setMode(next);
    setError(null);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <div className="w-full px-6 py-4 flex items-center justify-end">
        <LanguageToggle />
      </div>

      <main className="flex-1 flex items-center justify-center px-4 pb-12">
        <div className="w-full max-w-[420px] space-y-6">
          <div className="flex flex-col items-center text-center gap-3">
            <img
              src="/icon-megalead.png"
              alt={t('app.brand')}
              className="w-12 h-12 rounded-xl object-contain shadow-xs"
            />
            <span
              dir="ltr"
              className="text-xl font-bold tracking-tight text-slate-900"
            >
              {t('app.brand')}
            </span>
          </div>

          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs">
            {connectingExtension && (
              <div className="mb-5 p-3 rounded-lg bg-blue-50 border border-blue-200 flex items-start gap-2.5 text-xs text-blue-900 leading-relaxed">
                <Cloud className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>
                  <strong>{t('auth.connectBannerTitle')}</strong>{' '}
                  {t('auth.connectBannerBody')}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => switchMode('login')}
                className={`h-9 text-xs font-medium rounded-md transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('auth.signIn')}
              </button>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={`h-9 text-xs font-medium rounded-md transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('auth.createAccount')}
              </button>
            </div>

            <div className="mb-5">
              <h1 className="text-lg font-bold text-slate-900">
                {mode === 'login' ? t('auth.loginHeading') : t('auth.registerHeading')}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                {mode === 'login' ? t('auth.loginSubtitle') : t('auth.registerSubtitle')}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                      autoComplete="given-name"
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
                      autoComplete="family-name"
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
                  autoComplete="email"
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
                <div dir="ltr" className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder')}
                    className="w-full h-10 pl-3 pr-10 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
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
                className="w-full h-10 px-4 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors"
              >
                {submitting
                  ? t('auth.pleaseWait')
                  : mode === 'login'
                  ? t('auth.signIn')
                  : t('auth.createAndContinue')}
              </button>
            </form>

            <div className="mt-5 pt-5 border-t border-slate-100 text-center text-xs text-slate-500">
              <span>{mode === 'login' ? t('auth.noAccount') : t('auth.hasAccount')}</span>{' '}
              <button
                type="button"
                onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
                className="font-semibold text-slate-900 hover:underline"
              >
                {mode === 'login' ? t('auth.createAccount') : t('auth.signIn')}
              </button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
