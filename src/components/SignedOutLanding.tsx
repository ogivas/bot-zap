import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  CreditCard,
  ExternalLink,
  MessageCircle,
  MessageSquare,
  Moon,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  UserCheck,
} from 'lucide-react';
import type { AppTheme } from '../hooks/useTheme.ts';
import { detectBrowserEnvironment } from '../utils/browserCheck.ts';
import {
  buildSupportWhatsAppUrl,
  formatCurrencyBRL,
} from '../services/tenantData.ts';
import type {
  CompanyRegistrationInput,
  PlatformBillingConfig,
} from '../types.ts';

interface Props {
  onSignIn: () => void;
  onSwitchAccount: () => void;
  onRegisterCompany: (input: CompanyRegistrationInput) => Promise<void>;
  isSigningIn: boolean;
  isRegistering: boolean;
  notice: string | null;
  unregisteredUser: User | null;
  platformConfig: PlatformBillingConfig;
  theme: AppTheme;
  onToggleTheme: () => void;
}

export function SignedOutLanding({
  onSignIn,
  onSwitchAccount,
  onRegisterCompany,
  isSigningIn,
  isRegistering,
  notice,
  unregisteredUser,
  platformConfig,
  theme,
  onToggleTheme,
}: Props) {
  const browserEnv = useMemo(() => detectBrowserEnvironment(), []);
  const [registerOpen, setRegisterOpen] = useState(Boolean(unregisteredUser));
  const [plansOpen, setPlansOpen] = useState(false);

  const [companyName, setCompanyName] = useState('');
  const [responsibleName, setResponsibleName] = useState(unregisteredUser?.displayName || '');
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [cityState, setCityState] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const supportUrl = buildSupportWhatsAppUrl(
    platformConfig.supportWhatsapp,
    'Olá! Preciso de ajuda para acessar ou contratar o AtendeZap.'
  );

  const handleOpenRegisterFromNotice = () => {
    setRegisterOpen(true);
    setPlansOpen(false);
    if (unregisteredUser?.displayName && !responsibleName) {
      setResponsibleName(unregisteredUser.displayName);
    }
  };

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!companyName.trim() || !responsibleName.trim() || !whatsappPhone.trim()) {
      setFormError('Preencha Nome da empresa, Nome do responsável e WhatsApp/Telefone.');
      return;
    }
    try {
      await onRegisterCompany({
        companyName: companyName.trim(),
        responsibleName: responsibleName.trim(),
        whatsappPhone: whatsappPhone.trim(),
        cityState: cityState.trim(),
        cnpj: cnpj.trim(),
        notes: notes.trim(),
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Não foi possível concluir o cadastro.');
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col transition-colors">
      {/* Clean Top Bar */}
      <header className="w-full border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white font-display">
              AtendeZap
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Claro' : 'Escuro'}</span>
            </button>

            <a
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200/80 dark:border-emerald-800/60 rounded-lg transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="hidden sm:inline">Suporte WhatsApp</span>
            </a>

            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isSigningIn ? 'Conectando...' : 'Entrar com Google'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="max-w-6xl w-full mx-auto space-y-5">
          {/* Automatic In-App Browser & Private Mode Warnings (WhatsApp/Instagram/Safari iOS) */}
          {browserEnv.isInAppBrowser && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-sm space-y-1">
                <p className="font-semibold">
                  Você abriu o link dentro do navegador do {browserEnv.inAppName}
                </p>
                <p className="text-xs leading-relaxed opacity-90">
                  O Google bloqueia login dentro de navegadores internos de aplicativos. Toque nos{' '}
                  <strong>3 pontinhos (•••)</strong> no canto da tela e escolha{' '}
                  <strong>Abrir no Safari</strong> ou <strong>Abrir no Chrome</strong> para entrar normalmente.
                </p>
              </div>
            </div>
          )}

          {browserEnv.isPrivateBrowsingSuspected && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200 flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-sm space-y-1">
                <p className="font-semibold">Navegação privada ou bloqueio de armazenamento detectado</p>
                <p className="text-xs leading-relaxed opacity-90">
                  No modo privado (especialmente no Safari do iPhone), o login com Google pode não
                  permanecer conectado. Abra uma aba normal do navegador para manter sua sessão ativa.
                </p>
              </div>
            </div>
          )}

          {browserEnv.isIosSafari && !browserEnv.isPrivateBrowsingSuspected && (
            <div className="px-4 py-3 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/70 text-sky-950 dark:text-sky-200 text-xs flex items-center justify-between gap-3">
              <span>
                Usando Safari no iPhone/iPad: se o pop-up do Google não abrir, permita pop-ups para este site nas configurações do Safari.
              </span>
            </div>
          )}

          {/* Unregistered Google Account Warning Banner */}
          {unregisteredUser && (
            <div className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 space-y-3">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <h2 className="text-sm font-bold text-amber-950 dark:text-amber-100">
                    Conta Google sem empresa cadastrada
                  </h2>
                  <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                    A conta <strong className="font-mono">{unregisteredUser.email}</strong> ainda não
                    possui permissão de acesso em nenhuma empresa. Cadastre sua empresa abaixo para
                    criar seu ambiente isolado ou troque de conta Google.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 pl-8">
                <button
                  type="button"
                  onClick={handleOpenRegisterFromNotice}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  Cadastrar minha empresa
                </button>
                <button
                  type="button"
                  onClick={onSwitchAccount}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Trocar conta
                </button>
              </div>
            </div>
          )}

          {/* Main 2-Column Hero + Expandable Registration & Plans */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            {/* Left 7 cols: Brand Login & Value Panel */}
            <div className="lg:col-span-7 bg-gradient-to-br from-emerald-900 via-emerald-800 to-teal-900 text-white rounded-2xl p-7 sm:p-10 flex flex-col justify-between shadow-sm">
              <div className="space-y-5">
                <p className="text-sm font-medium text-emerald-200">
                  Plataforma Multi-Empresa · WhatsApp Cloud API · Google Agenda
                </p>
                <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.12] text-balance">
                  Atenda clientes em segundos, qualifique leads e agende no Google Agenda.
                </h1>
                <p className="text-sm sm:text-base text-emerald-50/90 leading-relaxed max-w-xl">
                  Cada empresa conta com um ambiente 100% isolado, especialista virtual com voz
                  masculina natural, treinamento conversacional e integração direta com WhatsApp Business.
                </p>
              </div>

              <div className="pt-8 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3.5">
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={isSigningIn}
                    className="gsi-material-button"
                  >
                    <div className="gsi-material-button-content-wrapper">
                      <div className="gsi-material-button-icon">
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          style={{ display: 'block' }}
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                          <path fill="none" d="M0 0h48v48H0z" />
                        </svg>
                      </div>
                      <span className="gsi-material-button-contents">
                        {isSigningIn ? 'Conectando conta Google...' : 'Entrar com Google'}
                      </span>
                    </div>
                  </button>

                  <a
                    href={supportUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Falar no WhatsApp
                  </a>
                </div>

                <p className="text-xs text-emerald-100/80">
                  {platformConfig.trialDays > 0
                    ? `Novas empresas ganham ${platformConfig.trialDays} dias de teste grátis liberados automaticamente após o cadastro.`
                    : 'Novas empresas passam por análise rápida após o cadastro para liberação do acesso.'}
                </p>

                {notice && (
                  <div className="p-3.5 text-xs sm:text-sm text-amber-950 bg-amber-100 border border-amber-300 rounded-xl">
                    {notice}
                  </div>
                )}

                {/* Compact Highlights Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/15 text-xs text-emerald-100">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>IA com voz natural</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>CRM e transbordo</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>Google Agenda real</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
                    <span>Dados 100% isolados</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right 5 cols: Expandable Company Registration & Plans Cards */}
            <div className="lg:col-span-5 flex flex-col gap-4">
              {/* Expandable Form 1: Cadastrar minha empresa */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                <button
                  type="button"
                  onClick={() => setRegisterOpen((o) => !o)}
                  className="w-full px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Cadastrar minha empresa
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {platformConfig.trialDays > 0
                          ? `Crie sua conta e libere ${platformConfig.trialDays} dias grátis na hora`
                          : 'Envie os dados da empresa para liberação'}
                      </p>
                    </div>
                  </div>
                  {registerOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>

                {registerOpen && (
                  <form
                    onSubmit={handleSubmitRegistration}
                    className="px-6 pb-6 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3"
                  >
                    {unregisteredUser && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                        Conectado como <span className="font-mono">{unregisteredUser.email}</span> —
                        esta conta será definida como Admin da empresa.
                      </p>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nome da empresa *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="Ex.: Clínica Sorriso Prime"
                        className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Nome do responsável (Admin) *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={responsibleName}
                        onChange={(e) => setResponsibleName(e.target.value)}
                        placeholder="Ex.: Carlos Eduardo"
                        className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          WhatsApp / Telefone *
                        </label>
                        <input
                          type="tel"
                          required
                          maxLength={40}
                          value={whatsappPhone}
                          onChange={(e) => setWhatsappPhone(e.target.value)}
                          placeholder="(11) 99999-9999"
                          className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Cidade / UF
                        </label>
                        <input
                          type="text"
                          maxLength={100}
                          value={cityState}
                          onChange={(e) => setCityState(e.target.value)}
                          placeholder="Goiânia / GO"
                          className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        CNPJ (opcional)
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={cnpj}
                        onChange={(e) => setCnpj(e.target.value)}
                        placeholder="00.000.000/0001-00"
                        className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Observações (opcional)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={1000}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Segmento, volume de mensagens ou observações..."
                        className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    {formError && (
                      <p className="text-xs font-medium text-red-600 dark:text-red-400">
                        {formError}
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={isRegistering || isSigningIn}
                      className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors disabled:opacity-60"
                    >
                      {isRegistering
                        ? 'Criando ambiente isolado...'
                        : unregisteredUser
                          ? 'Concluir cadastro da empresa'
                          : 'Conectar Google e cadastrar empresa'}
                    </button>
                  </form>
                )}
              </section>

              {/* Expandable Card 2: Valores dos Planos & Suporte */}
              <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                <button
                  type="button"
                  onClick={() => setPlansOpen((o) => !o)}
                  className="w-full px-6 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                      <CreditCard className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        {platformConfig.plansTitle}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Pix imediato ou Cartão via Mercado Pago
                      </p>
                    </div>
                  </div>
                  {plansOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                </button>

                {plansOpen && (
                  <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {platformConfig.plansSubtitle}
                    </p>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      {[
                        { label: '15 dias', price: platformConfig.price15d },
                        { label: '30 dias (Mensal)', price: platformConfig.price30d },
                        { label: '90 dias (Trimestral)', price: platformConfig.price90d },
                        { label: '365 dias (Anual)', price: platformConfig.price365d },
                      ].map((tier) => (
                        <div
                          key={tier.label}
                          className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700"
                        >
                          <p className="text-slate-500 dark:text-slate-400 font-medium">{tier.label}</p>
                          <p className="mt-1 text-base font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                            {formatCurrencyBRL(tier.price)}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRegisterOpen(true);
                          setPlansOpen(false);
                        }}
                        className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                      >
                        {platformConfig.trialDays > 0
                          ? `Começar ${platformConfig.trialDays} dias grátis`
                          : 'Cadastrar minha empresa'}
                      </button>
                      <a
                        href={supportUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400"
                      >
                        Tirar dúvida no WhatsApp
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
