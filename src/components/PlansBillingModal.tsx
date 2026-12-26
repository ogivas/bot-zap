import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Repeat,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  cancelBillingSubscription,
  checkBillingStatus,
  createBillingCheckout,
  fetchBillingConfigStatus,
} from '../services/api.ts';
import {
  applyVerifiedBillingPayment,
  buildSupportWhatsAppUrl,
  formatCurrencyBRL,
  formatExpirationDate,
  markSubscriptionCancelled,
} from '../services/tenantData.ts';
import type {
  BillingCheckoutResponse,
  BillingMethod,
  BillingPeriodDays,
  PlatformBillingConfig,
  TenantRecord,
} from '../types.ts';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  tenant: TenantRecord;
  platformConfig: PlatformBillingConfig;
  userEmail: string;
  userName: string;
  onTenantUpdated: (next: TenantRecord) => void;
  initialReturnRef?: { method: BillingMethod; externalReference: string } | null;
  onClearReturnRef?: () => void;
}

const INCLUDED_BENEFITS = [
  'Atendimento automático no WhatsApp 24h com IA rápida e voz natural masculina',
  'Ambiente 100% isolado para sua empresa (conversas, leads e treinamentos privados)',
  'Treinamento conversacional em linguagem natural + 25 cenários prontos de vendas',
  'Integração direta com Google Agenda para horários reais e agendamento de reuniões',
  'CRM de qualificação de leads e transbordo humano com 1 clique',
  'Suporte prioritário no WhatsApp e atualizações incluídas durante todo o plano',
];

export function PlansBillingModal({
  isOpen,
  onClose,
  tenant,
  platformConfig,
  userEmail,
  userName,
  onTenantUpdated,
  initialReturnRef,
  onClearReturnRef,
}: Props) {
  const [periodDays, setPeriodDays] = useState<BillingPeriodDays>(30);
  const [method, setMethod] = useState<BillingMethod>('pix');
  const [mpConfigured, setMpConfigured] = useState<boolean | null>(null);

  const [creating, setCreating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [cancellingSub, setCancellingSub] = useState(false);
  const [checkout, setCheckout] = useState<BillingCheckoutResponse | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const periods: Array<{ days: BillingPeriodDays; label: string; tag: string; price: number }> = [
    { days: 15, label: '15 dias', tag: 'Curto prazo', price: platformConfig.price15d },
    { days: 30, label: '30 dias', tag: 'Mensal', price: platformConfig.price30d },
    { days: 90, label: '90 dias', tag: 'Trimestral', price: platformConfig.price90d },
    { days: 365, label: '365 dias', tag: 'Anual', price: platformConfig.price365d },
  ];

  const selectedPlan = periods.find((p) => p.days === periodDays) ?? periods[1];

  const supportUrl = buildSupportWhatsAppUrl(
    platformConfig.supportWhatsapp,
    `Olá! Preciso de ajuda com pagamento/plano da empresa ${tenant.companyName} (${tenant.ownerEmail}).`
  );

  useEffect(() => {
    if (!isOpen) return;
    fetchBillingConfigStatus()
      .then((res) => setMpConfigured(res.configured))
      .catch(() => setMpConfigured(null));
  }, [isOpen]);

  // Keep recurring card restricted to 30-day period
  useEffect(() => {
    if (periodDays !== 30 && method === 'card_recurring') {
      setMethod('pix');
    }
  }, [periodDays, method]);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopPolling();
    }
    return () => stopPolling();
  }, [isOpen, stopPolling]);

  const verifyPaymentNow = useCallback(
    async (params: {
      checkMethod: BillingMethod;
      paymentId?: string;
      preapprovalId?: string;
      externalReference?: string;
      silent?: boolean;
    }) => {
      if (!params.silent) {
        setChecking(true);
        setErrorMsg(null);
      }
      try {
        const st = await checkBillingStatus({
          method: params.checkMethod,
          tenantId: tenant.tenantId,
          paymentId: params.paymentId,
          preapprovalId: params.preapprovalId,
          externalReference: params.externalReference,
        });

        if (st.approved) {
          stopPolling();
          const updated = await applyVerifiedBillingPayment({
            tenant,
            periodDays: st.periodDays,
            paymentId: st.mpPaymentId,
            subscriptionId: st.mpSubscriptionId || undefined,
            isRecurring: params.checkMethod === 'card_recurring',
          });
          onTenantUpdated(updated);
          setCheckout(null);
          onClearReturnRef?.();
          setSuccessMsg(
            `Pagamento aprovado! +${st.periodDays} dias liberados. Novo vencimento: ${formatExpirationDate(
              updated.accessExpiresAtMs
            )}.`
          );
        } else if (!params.silent) {
          setErrorMsg(
            `Pagamento ainda com status "${st.status}". Assim que o Mercado Pago aprovar, o acesso libera automaticamente.`
          );
        }
      } catch (err) {
        if (!params.silent) {
          setErrorMsg(err instanceof Error ? err.message : 'Erro ao verificar pagamento.');
        }
      } finally {
        if (!params.silent) {
          setChecking(false);
        }
      }
    },
    [tenant, onTenantUpdated, stopPolling, onClearReturnRef]
  );

  // Automatically verify when returning from Mercado Pago Checkout Pro / Recurring URL
  useEffect(() => {
    if (!isOpen || !initialReturnRef) return;
    void verifyPaymentNow({
      checkMethod: initialReturnRef.method,
      externalReference: initialReturnRef.externalReference,
      silent: false,
    });
  }, [isOpen, initialReturnRef, verifyPaymentNow]);

  // Automatic 3.5s polling while Pix QR Code is open
  useEffect(() => {
    stopPolling();
    if (!isOpen || !checkout || checkout.method !== 'pix' || !checkout.mpPaymentId) {
      return;
    }

    pollRef.current = window.setInterval(() => {
      void verifyPaymentNow({
        checkMethod: 'pix',
        paymentId: checkout.mpPaymentId,
        externalReference: checkout.externalReference,
        silent: true,
      });
    }, 3500);

    return () => stopPolling();
  }, [isOpen, checkout, stopPolling, verifyPaymentNow]);

  const handleStartCheckout = async () => {
    setCreating(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    setCheckout(null);
    try {
      const res = await createBillingCheckout({
        tenantId: tenant.tenantId,
        periodDays,
        method,
        amount: selectedPlan.price,
        planTitle: `${platformConfig.plansTitle} — ${selectedPlan.label} (${selectedPlan.tag})`,
        payerEmail: userEmail || tenant.ownerEmail,
        payerName: userName || tenant.responsibleName,
      });
      setCheckout(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao iniciar pagamento no Mercado Pago.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyPix = async () => {
    if (!checkout?.qrCode) return;
    await navigator.clipboard.writeText(checkout.qrCode);
    setCopiedPix(true);
    setTimeout(() => setCopiedPix(false), 2500);
  };

  const handleCancelRecurring = async () => {
    if (!tenant.mpSubscriptionId) return;
    setCancellingSub(true);
    setErrorMsg(null);
    try {
      await cancelBillingSubscription({
        preapprovalId: tenant.mpSubscriptionId,
        tenantId: tenant.tenantId,
      });
      await markSubscriptionCancelled(tenant.tenantId);
      onTenantUpdated({
        ...tenant,
        mpSubscriptionStatus: 'cancelled',
      });
      setSuccessMsg(
        `Renovação automática cancelada. Seu acesso continua liberado normalmente até ${formatExpirationDate(
          tenant.accessExpiresAtMs
        )}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao cancelar renovação automática.');
    } finally {
      setCancellingSub(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="plans-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full max-h-[92vh] overflow-y-auto shadow-2xl">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 sticky top-0 bg-white dark:bg-slate-900 z-10">
          <div className="min-w-0">
            <h2
              id="plans-modal-title"
              className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white"
            >
              {platformConfig.plansTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
              {platformConfig.plansSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de planos"
            className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Active Recurring Subscription Banner */}
          {tenant.mpSubscriptionId && tenant.mpSubscriptionStatus === 'authorized' && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <p className="font-bold text-emerald-900 dark:text-emerald-200">
                  Assinatura Mensal Recorrente ativa no cartão
                </p>
                <p className="text-emerald-800/90 dark:text-emerald-300/80">
                  Acesso pago válido até{' '}
                  <span className="font-mono tabular-nums font-semibold">
                    {formatExpirationDate(tenant.accessExpiresAtMs)}
                  </span>
                  . Ao cancelar a renovação, você mantém o acesso até essa data.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCancelRecurring()}
                disabled={cancellingSub}
                className="px-3.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {cancellingSub ? 'Cancelando...' : 'Cancelar renovação automática'}
              </button>
            </div>
          )}

          {mpConfigured === false && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                O pagamento online automático requer a variável{' '}
                <code className="font-mono font-semibold">MERCADOPAGO_ACCESS_TOKEN</code> configurada
                no servidor. Você também pode chamar o suporte no WhatsApp abaixo para liberação imediata.
              </span>
            </div>
          )}

          {/* 4 Selectable Period Tabs */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              1. Escolha o período de acesso
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {periods.map((tier) => {
                const isSelected = periodDays === tier.days;
                const dailyPrice = tier.price / tier.days;
                return (
                  <button
                    key={tier.days}
                    type="button"
                    onClick={() => {
                      setPeriodDays(tier.days);
                      setCheckout(null);
                      setErrorMsg(null);
                    }}
                    className={`p-3.5 rounded-xl border text-left transition-all ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/80 dark:bg-emerald-950/50 ring-1 ring-emerald-600'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">{tier.label}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">{tier.tag}</span>
                    </div>
                    <p className="mt-2 text-lg font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {formatCurrencyBRL(tier.price)}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      {formatCurrencyBRL(dailyPrice)}/dia
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3 Payment Methods */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              2. Escolha a forma de pagamento (Mercado Pago)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMethod('pix');
                  setCheckout(null);
                  setErrorMsg(null);
                }}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
                  method === 'pix'
                    ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <QrCode className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Pix Instantâneo</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    QR Code + Copia e Cola · libera na hora
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPeriodDays(30);
                  setMethod('card_recurring');
                  setCheckout(null);
                  setErrorMsg(null);
                }}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
                  method === 'card_recurring'
                    ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <Repeat className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    Cartão Recorrente
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Plano 30 dias · renovação mensal automática
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMethod('card_once');
                  setCheckout(null);
                  setErrorMsg(null);
                }}
                className={`p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
                  method === 'card_once'
                    ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40 ring-1 ring-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <CreditCard className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Cartão Avulso</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Checkout seguro Mercado Pago sem recorrência
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Alerts */}
          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-sm text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p className="font-semibold">{successMsg}</p>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                >
                  Continuar para o painel
                </button>
              </div>
            </div>
          )}

          {/* Active Payment Step (Pix QR or External Card Link) */}
          {checkout ? (
            <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-4">
              {checkout.method === 'pix' ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        Escaneie o QR Code ou copie o código Pix
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Verificando pagamento automaticamente a cada 3,5 segundos...
                      </p>
                    </div>
                    <span className="text-base font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {formatCurrencyBRL(checkout.amount)}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    {checkout.qrCodeBase64 && (
                      <div className="p-3 bg-white rounded-xl border border-slate-200 shrink-0">
                        <img
                          src={`data:image/png;base64,${checkout.qrCodeBase64}`}
                          alt="QR Code Pix Mercado Pago"
                          className="w-44 h-44 object-contain"
                        />
                      </div>
                    )}

                    <div className="flex-1 w-full space-y-3 min-w-0">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          Pix Copia e Cola
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            readOnly
                            value={checkout.qrCode || ''}
                            className="flex-1 px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 truncate"
                          />
                          <button
                            type="button"
                            onClick={() => void handleCopyPix()}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap shrink-0"
                          >
                            {copiedPix ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            {copiedPix ? 'Copiado!' : 'Copiar'}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            void verifyPaymentNow({
                              checkMethod: 'pix',
                              paymentId: checkout.mpPaymentId,
                              externalReference: checkout.externalReference,
                            })
                          }
                          disabled={checking}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-900/60 hover:bg-emerald-200 dark:hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                          Já paguei · Verificar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            stopPolling();
                            setCheckout(null);
                          }}
                          className="px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          Trocar forma
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {checkout.method === 'card_recurring'
                          ? 'Checkout de Assinatura Mensal Recorrente pronto'
                          : 'Checkout Seguro no Cartão pronto'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Clique no botão abaixo para pagar no ambiente seguro do Mercado Pago. Ao voltar, a liberação é automática.
                      </p>
                    </div>
                    <span className="text-base font-bold text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                      {formatCurrencyBRL(checkout.amount)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    {checkout.checkoutUrl && checkout.checkoutUrl.startsWith('https://') && (
                      <a
                        href={checkout.checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap"
                      >
                        Pagar no Mercado Pago
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void verifyPaymentNow({
                          checkMethod: checkout.method,
                          preapprovalId: checkout.mpPreapprovalId,
                          externalReference: checkout.externalReference,
                        })
                      }
                      disabled={checking}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                      Já paguei · Verificar acesso
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Resumo selecionado · +{selectedPlan.days} dias somados ao seu acesso
                </p>
                <p className="text-xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                  {formatCurrencyBRL(selectedPlan.price)}
                  <span className="text-xs font-sans font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                    ({selectedPlan.label} ·{' '}
                    {method === 'pix'
                      ? 'Pix'
                      : method === 'card_recurring'
                        ? 'Cartão Mensal Recorrente'
                        : 'Cartão Avulso'}
                    )
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleStartCheckout()}
                disabled={creating}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {creating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Gerando cobrança...
                  </>
                ) : method === 'pix' ? (
                  'Gerar QR Code Pix'
                ) : method === 'card_recurring' ? (
                  'Assinar Mensal no Cartão'
                ) : (
                  'Ir para pagamento no Cartão'
                )}
              </button>
            </div>
          )}

          {/* Included Benefits List */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Incluído em todos os planos
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              {INCLUDED_BENEFITS.map((benefit) => (
                <li key={benefit} className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Support Footer */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pagamento processado com segurança pelo Mercado Pago.
            </p>
            <a
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Suporte no WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
