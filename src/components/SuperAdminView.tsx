import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  CalendarPlus,
  CheckCircle2,
  Infinity as InfinityIcon,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import {
  computeEffectiveTenantStatus,
  formatCurrencyBRL,
  formatExpirationDate,
  savePlatformBillingConfig,
  subscribeAllTenants,
  superAdminApprovePending,
  superAdminBlockTenant,
  superAdminGrantAccess,
  superAdminUnblockTenant,
} from '../services/tenantData.ts';
import type {
  PlatformBillingConfig,
  TenantRecord,
  TenantStatus,
} from '../types.ts';

interface Props {
  platformConfig: PlatformBillingConfig;
  onPlatformConfigSaved: (next: PlatformBillingConfig) => void;
  onToast: (msg: string) => void;
}

type StatusFilter = 'all' | TenantStatus;

const STATUS_FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'trial', label: 'Teste ativo' },
  { id: 'active', label: 'Ativas' },
  { id: 'pending', label: 'Pendentes' },
  { id: 'expired', label: 'Vencidas' },
  { id: 'blocked', label: 'Bloqueadas' },
];

export function SuperAdminView({
  platformConfig,
  onPlatformConfigSaved,
  onToast,
}: Props) {
  const [tenants, setTenants] = useState<TenantRecord[]>([]);
  const [loadingTenants, setLoadingTenants] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Inline grant/block panel state per tenant
  const [grantTargetId, setGrantTargetId] = useState<string | null>(null);
  const [grantAmount, setGrantAmount] = useState(30);
  const [grantUnit, setGrantUnit] = useState<'days' | 'months'>('days');
  const [blockTargetId, setBlockTargetId] = useState<string | null>(null);
  const [blockReason, setBlockReason] = useState('');
  const [busyTenantId, setBusyTenantId] = useState<string | null>(null);

  // Platform billing config form
  const [billingForm, setBillingForm] = useState<PlatformBillingConfig>(platformConfig);
  const [savingBilling, setSavingBilling] = useState(false);

  useEffect(() => {
    setBillingForm(platformConfig);
  }, [platformConfig]);

  useEffect(() => {
    const unsub = subscribeAllTenants((list) => {
      setTenants(list);
      setLoadingTenants(false);
    });
    return unsub;
  }, []);

  const enrichedTenants = useMemo(
    () =>
      tenants.map((t) => ({
        tenant: t,
        computed: computeEffectiveTenantStatus(t),
      })),
    [tenants]
  );

  const filteredTenants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedTenants.filter(({ tenant, computed }) => {
      if (statusFilter !== 'all' && computed.effectiveStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        tenant.companyName.toLowerCase().includes(q) ||
        tenant.responsibleName.toLowerCase().includes(q) ||
        tenant.ownerEmail.toLowerCase().includes(q) ||
        tenant.whatsappPhone.toLowerCase().includes(q) ||
        tenant.cnpj.toLowerCase().includes(q)
      );
    });
  }, [enrichedTenants, statusFilter, search]);

  const counts = useMemo(() => {
    let activeOrTrial = 0;
    let pending = 0;
    let expiredOrBlocked = 0;
    for (const { computed } of enrichedTenants) {
      if (computed.effectiveStatus === 'active' || computed.effectiveStatus === 'trial') {
        activeOrTrial += 1;
      } else if (computed.effectiveStatus === 'pending') {
        pending += 1;
      } else {
        expiredOrBlocked += 1;
      }
    }
    return {
      total: enrichedTenants.length,
      activeOrTrial,
      pending,
      expiredOrBlocked,
    };
  }, [enrichedTenants]);

  const handleSaveBillingConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBilling(true);
    try {
      await savePlatformBillingConfig(billingForm);
      onPlatformConfigSaved(billingForm);
      onToast('Planos, valores, dias de teste e WhatsApp de suporte salvos!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Erro ao salvar configurações de planos.');
    } finally {
      setSavingBilling(false);
    }
  };

  const handleApprove = async (tenant: TenantRecord) => {
    setBusyTenantId(tenant.tenantId);
    try {
      await superAdminApprovePending(tenant, billingForm.trialDays || 7);
      onToast(`Empresa ${tenant.companyName} aprovada com sucesso!`);
    } finally {
      setBusyTenantId(null);
    }
  };

  const handleGrantPeriod = async (tenant: TenantRecord, unlimited: boolean) => {
    setBusyTenantId(tenant.tenantId);
    try {
      const days = grantUnit === 'months' ? grantAmount * 30 : grantAmount;
      await superAdminGrantAccess({
        tenant,
        daysToAdd: days,
        unlimited,
        planLabel: unlimited
          ? 'Acesso ilimitado'
          : `Liberado +${grantAmount} ${grantUnit === 'months' ? 'mês(es)' : 'dias'}`,
      });
      setGrantTargetId(null);
      onToast(
        unlimited
          ? `Acesso sem limite liberado para ${tenant.companyName}.`
          : `+${days} dias liberados para ${tenant.companyName}.`
      );
    } finally {
      setBusyTenantId(null);
    }
  };

  const handleConfirmBlock = async (tenant: TenantRecord) => {
    setBusyTenantId(tenant.tenantId);
    try {
      await superAdminBlockTenant(
        tenant.tenantId,
        blockReason.trim() || 'Cadastro rejeitado ou acesso bloqueado pelo administrador.'
      );
      setBlockTargetId(null);
      setBlockReason('');
      onToast(`Empresa ${tenant.companyName} bloqueada.`);
    } finally {
      setBusyTenantId(null);
    }
  };

  const handleUnblock = async (tenant: TenantRecord) => {
    setBusyTenantId(tenant.tenantId);
    try {
      await superAdminUnblockTenant(tenant);
      onToast(`Empresa ${tenant.companyName} desbloqueada.`);
    } finally {
      setBusyTenantId(null);
    }
  };

  function statusTextClass(st: TenantStatus): string {
    switch (st) {
      case 'active':
        return 'text-emerald-700 dark:text-emerald-400 font-semibold';
      case 'trial':
        return 'text-sky-700 dark:text-sky-400 font-semibold';
      case 'pending':
        return 'text-indigo-700 dark:text-indigo-400 font-semibold';
      case 'expired':
        return 'text-amber-700 dark:text-amber-400 font-semibold';
      case 'blocked':
        return 'text-red-700 dark:text-red-400 font-semibold';
    }
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Total de empresas
          </p>
          <p className="mt-2 text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {counts.total}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Ambientes isolados ativos</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Ativas / Teste grátis
          </p>
          <p className="mt-2 text-3xl font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
            {counts.activeOrTrial}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Com acesso liberado agora</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Cadastros pendentes
          </p>
          <p className="mt-2 text-3xl font-bold text-indigo-700 dark:text-indigo-400 font-mono tabular-nums">
            {counts.pending}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Aguardando sua aprovação</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Vencidas / Bloqueadas
          </p>
          <p className="mt-2 text-3xl font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
            {counts.expiredOrBlocked}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Acesso suspenso até renovar</p>
        </div>
      </section>

      {/* Section 1: Companies Management */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
        <div className="px-6 py-5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Empresas cadastradas
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aprove cadastros, libere dias/meses ou acesso ilimitado e bloqueie empresas com motivo personalizado.
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar empresa, e-mail, CNPJ..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="px-6 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                statusFilter === opt.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {loadingTenants ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-16 bg-slate-100 dark:bg-slate-800 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filteredTenants.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhuma empresa encontrada neste filtro.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTenants.map(({ tenant, computed }) => {
              const isBusy = busyTenantId === tenant.tenantId;
              const isGrantOpen = grantTargetId === tenant.tenantId;
              const isBlockOpen = blockTargetId === tenant.tenantId;

              return (
                <div key={tenant.tenantId} className="p-5 space-y-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {tenant.companyName}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className={`text-xs ${statusTextClass(computed.effectiveStatus)}`}>
                          {computed.label}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="text-xs text-slate-600 dark:text-slate-300">
                          {tenant.planLabel || 'Sem plano'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>Admin: {tenant.responsibleName}</span>
                        <span className="font-mono">{tenant.ownerEmail}</span>
                        <span className="font-mono tabular-nums">{tenant.whatsappPhone}</span>
                        {tenant.cityState && <span>{tenant.cityState}</span>}
                        {tenant.cnpj && <span className="font-mono tabular-nums">CNPJ: {tenant.cnpj}</span>}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          Expiração:{' '}
                          <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {tenant.unlimitedAccess
                              ? 'Sem limite'
                              : tenant.accessExpiresAtMs > 0
                                ? formatExpirationDate(tenant.accessExpiresAtMs)
                                : 'Não definida'}
                          </strong>
                        </span>
                        {tenant.blockedReason && computed.effectiveStatus === 'blocked' && (
                          <span className="text-red-600 dark:text-red-400 font-medium">
                            Motivo: {tenant.blockedReason}
                          </span>
                        )}
                      </div>

                      {tenant.notes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                          Obs.: {tenant.notes}
                        </p>
                      )}
                    </div>

                    {/* Action Controls */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {computed.effectiveStatus === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApprove(tenant)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Aprovar ({billingForm.trialDays || 7}d)
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setGrantTargetId(isGrantOpen ? null : tenant.tenantId);
                          setBlockTargetId(null);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg whitespace-nowrap"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        Liberar acesso
                      </button>

                      {computed.effectiveStatus === 'blocked' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleUnblock(tenant)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 rounded-lg whitespace-nowrap"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          Desbloquear
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setBlockTargetId(isBlockOpen ? null : tenant.tenantId);
                            setBlockReason(tenant.blockedReason || '');
                            setGrantTargetId(null);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg whitespace-nowrap"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          {computed.effectiveStatus === 'pending' ? 'Rejeitar' : 'Bloquear'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Grant Access Panel */}
                  {isGrantOpen && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-end gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Quantidade
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={grantAmount}
                          onChange={(e) => setGrantAmount(Math.max(1, Number(e.target.value) || 1))}
                          className="w-24 px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          Período
                        </label>
                        <select
                          value={grantUnit}
                          onChange={(e) => setGrantUnit(e.target.value as 'days' | 'months')}
                          className="px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg"
                        >
                          <option value="days">Dias</option>
                          <option value="months">Meses (30d)</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleGrantPeriod(tenant, false)}
                        className="px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap"
                      >
                        Aplicar período
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleGrantPeriod(tenant, true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-indigo-800 dark:text-indigo-200 bg-indigo-100 dark:bg-indigo-900/60 hover:bg-indigo-200 dark:hover:bg-indigo-900 rounded-lg whitespace-nowrap"
                      >
                        <InfinityIcon className="w-3.5 h-3.5" />
                        Liberar sem limite
                      </button>
                    </div>
                  )}

                  {/* Inline Block / Reject with Custom Reason Panel */}
                  {isBlockOpen && (
                    <div className="p-4 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex flex-wrap items-end gap-3">
                      <div className="flex-1 min-w-[220px]">
                        <label className="block text-xs font-medium text-red-900 dark:text-red-300 mb-1">
                          Motivo personalizado do bloqueio / rejeição
                        </label>
                        <input
                          type="text"
                          maxLength={300}
                          value={blockReason}
                          onChange={(e) => setBlockReason(e.target.value)}
                          placeholder="Ex.: Pendência financeira ou cadastro não aprovado"
                          className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-lg text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmBlock(tenant)}
                        className="px-4 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg whitespace-nowrap"
                      >
                        Confirmar bloqueio
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Planos, Valores e Período de Teste */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-5">
        <div className="flex items-center gap-3">
          <span className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
            <Settings2 className="w-4 h-4" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Planos, Valores e Período de Teste
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Todas as alterações refletem automaticamente na tela de login, modal de planos (Mercado Pago) e botões de suporte.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveBillingConfig} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Teste grátis para novas empresas (dias)
              </label>
              <input
                type="number"
                min={0}
                max={90}
                value={billingForm.trialDays}
                onChange={(e) =>
                  setBillingForm((f) => ({ ...f, trialDays: Math.max(0, Number(e.target.value) || 0) }))
                }
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Coloque <strong>0</strong> para colocar novos cadastros em &quot;Cadastro em análise&quot;.
              </p>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Telefone de suporte no WhatsApp (com DDI + DDD)
              </label>
              <input
                type="text"
                maxLength={40}
                value={billingForm.supportWhatsapp}
                onChange={(e) => setBillingForm((f) => ({ ...f, supportWhatsapp: e.target.value }))}
                placeholder="5561998492363"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Usado nos botões de suporte da tela de login, tela de bloqueio e modal de planos.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { key: 'price15d' as const, label: 'Plano 15 dias (R$)' },
              { key: 'price30d' as const, label: 'Plano 30 dias · Mensal (R$)' },
              { key: 'price90d' as const, label: 'Plano 90 dias · Trimestral (R$)' },
              { key: 'price365d' as const, label: 'Plano 365 dias · Anual (R$)' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {field.label}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={1}
                  max={100000}
                  value={billingForm[field.key]}
                  onChange={(e) =>
                    setBillingForm((f) => ({
                      ...f,
                      [field.key]: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
                <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                  Exibição: {formatCurrencyBRL(billingForm[field.key])}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Título da tela de planos
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={billingForm.plansTitle}
                onChange={(e) => setBillingForm((f) => ({ ...f, plansTitle: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Subtítulo da tela de planos
              </label>
              <input
                type="text"
                maxLength={400}
                value={billingForm.plansSubtitle}
                onChange={(e) => setBillingForm((f) => ({ ...f, plansSubtitle: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 pt-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Visível e editável exclusivamente pelo Super Admin
            </span>
            <button
              type="submit"
              disabled={savingBilling}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingBilling ? 'Salvando...' : 'Salvar configurações de planos'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
