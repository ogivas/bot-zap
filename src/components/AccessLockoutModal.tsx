import {
  Clock,
  CreditCard,
  Lock,
  LogOut,
  MessageCircle,
  Moon,
  RefreshCw,
  ShieldAlert,
  Sun,
} from 'lucide-react';
import type { AppTheme } from '../hooks/useTheme.ts';
import {
  buildSupportWhatsAppUrl,
  computeEffectiveTenantStatus,
  formatExpirationDate,
} from '../services/tenantData.ts';
import type { PlatformBillingConfig, TenantRecord } from '../types.ts';

interface Props {
  tenant: TenantRecord;
  platformConfig: PlatformBillingConfig;
  checkingAccess: boolean;
  onOpenPlans: () => void;
  onCheckAccess: () => void;
  onSwitchAccount: () => void;
  theme: AppTheme;
  onToggleTheme: () => void;
}

export function AccessLockoutModal({
  tenant,
  platformConfig,
  checkingAccess,
  onOpenPlans,
  onCheckAccess,
  onSwitchAccount,
  theme,
  onToggleTheme,
}: Props) {
  const statusInfo = computeEffectiveTenantStatus(tenant);

  const isPending = statusInfo.effectiveStatus === 'pending';
  const isBlocked = statusInfo.effectiveStatus === 'blocked';
  const wasTrial = tenant.status === 'trial';

  const title = isPending
    ? 'Cadastro em análise'
    : isBlocked
      ? 'Acesso bloqueado'
      : wasTrial
        ? 'Período de teste encerrado'
        : 'Plano vencido';

  const description = isPending
    ? 'Recebemos o cadastro da sua empresa! Aguarde a liberação do administrador ou ative um plano agora mesmo via Pix ou Cartão para começar imediatamente.'
    : isBlocked
      ? tenant.blockedReason || 'O acesso desta empresa foi temporariamente bloqueado pelo administrador.'
      : wasTrial
        ? 'Seu período de teste grátis chegou ao fim. Escolha um plano abaixo para liberar seu bot imediatamente — todos os seus dados e treinamentos continuam salvos.'
        : 'Sua assinatura venceu. Renove agora com Pix ou Cartão para reativar seu bot instantaneamente sem perder nenhuma conversa ou configuração.';

  const supportUrl = buildSupportWhatsAppUrl(
    platformConfig.supportWhatsapp,
    `Olá! Preciso de suporte para liberar o acesso da empresa ${tenant.companyName} (${tenant.ownerEmail}). Status: ${title}.`
  );

  return (
    <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                isBlocked
                  ? 'bg-red-100 dark:bg-red-950 text-red-600 dark:text-red-400'
                  : isPending
                    ? 'bg-sky-100 dark:bg-sky-950 text-sky-600 dark:text-sky-400'
                    : 'bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400'
              }`}
            >
              {isBlocked ? (
                <ShieldAlert className="w-5 h-5" />
              ) : isPending ? (
                <Clock className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </span>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">{title}</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tenant.companyName} · <span className="font-mono">{tenant.ownerEmail}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Alternar tema"
            className="p-2 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{description}</p>

        {/* Status Details */}
        <div className="border-t border-b border-slate-200 dark:border-slate-800 py-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400">Situação atual</span>
            <span
              className={`font-semibold ${
                isBlocked
                  ? 'text-red-600 dark:text-red-400'
                  : isPending
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {statusInfo.label}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400">Plano</span>
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {tenant.planLabel || '-'}
            </span>
          </div>
          {tenant.accessExpiresAtMs > 0 && (
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Data de vencimento</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {formatExpirationDate(tenant.accessExpiresAtMs)}
              </span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="space-y-2.5">
          {!isBlocked && (
            <button
              type="button"
              onClick={onOpenPlans}
              className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors"
            >
              <CreditCard className="w-4 h-4" />
              Ver planos e liberar acesso
            </button>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onCheckAccess}
              disabled={checkingAccess}
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingAccess ? 'animate-spin' : ''}`} />
              Verificar acesso
            </button>

            <a
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-xl transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Chamar no WhatsApp
            </a>
          </div>

          <button
            type="button"
            onClick={onSwitchAccount}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Trocar conta Google
          </button>
        </div>
      </div>
    </div>
  );
}
