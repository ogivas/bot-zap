import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  ExternalLink,
  Link2,
  MessageSquare,
  RefreshCw,
  Smartphone,
  UserCheck,
  Users,
} from 'lucide-react';
import { COMPLETE_BOT_PLAYBOOK } from '../data/defaultPlaybook.ts';
import type {
  Appointment,
  Conversation,
  GoogleCalendarEvent,
  KnowledgeItem,
  WhatsAppCloudStatus,
} from '../types.ts';

interface Props {
  conversations: Conversation[];
  appointments: Appointment[];
  knowledge: KnowledgeItem[];
  calendarEvents: GoogleCalendarEvent[];
  calendarLoading: boolean;
  calendarError: string | null;
  calendarNeedsReconnect?: boolean;
  reconnectingCalendar?: boolean;
  whatsappStatus: WhatsAppCloudStatus | null;
  onRefreshCalendar: () => void;
  onReconnectCalendar?: () => void;
  onOpenConversation: (conversationId: string) => void;
  onNavigate: (tab: 'overview' | 'conversations' | 'simulator' | 'training' | 'calendar' | 'settings') => void;
}

function formatEventTime(ev: GoogleCalendarEvent): string {
  const raw = ev.start?.dateTime ?? ev.start?.date;
  if (!raw) return '-';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return raw;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: ev.start?.dateTime ? '2-digit' : undefined,
    minute: ev.start?.dateTime ? '2-digit' : undefined,
  }).format(dt);
}

function statusLabel(status: Conversation['status']): { text: string; className: string } {
  switch (status) {
    case 'transbordo':
      return { text: 'Aguardando humano', className: 'text-amber-700 dark:text-amber-400 font-semibold' };
    case 'agendado':
      return { text: 'Reunião agendada', className: 'text-emerald-700 dark:text-emerald-400 font-semibold' };
    case 'encerrado':
      return { text: 'Encerrado', className: 'text-slate-500 dark:text-slate-400' };
    default:
      return { text: 'IA atendendo', className: 'text-teal-700 dark:text-teal-400 font-semibold' };
  }
}

export function OverviewView({
  conversations,
  appointments,
  knowledge,
  calendarEvents,
  calendarLoading,
  calendarError,
  calendarNeedsReconnect = false,
  reconnectingCalendar = false,
  whatsappStatus,
  onRefreshCalendar,
  onReconnectCalendar,
  onOpenConversation,
  onNavigate,
}: Props) {
  const totalConversations = conversations.length;
  const handoffList = conversations.filter((c) => c.status === 'transbordo');
  const qualifiedCount = conversations.filter((c) => c.qualificationStage === 'qualificado').length;
  const confirmedAppointments = appointments.filter((a) => a.status === 'confirmado').length;
  const activeKnowledgeCount = knowledge.filter((k) => k.active).length;

  return (
    <div className="space-y-6">
      {/* Intuitive 4-step visual guide strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Como usar o seu bot em 4 passos simples
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clique em qualquer etapa abaixo para ir direto à tela correspondente.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('simulator')}
            className="text-left p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/70 border border-transparent dark:border-emerald-900/50 transition-colors flex items-start gap-3"
          >
            <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
              1
            </span>
            <div>
              <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">Testar no Simulador</p>
              <p className="text-xs text-emerald-800/80 dark:text-emerald-200/80 mt-0.5">
                Teste 16 atalhos (gírias, objeções, planos e agenda) com nome humano.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="text-left p-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/70 border border-transparent dark:border-indigo-900/50 transition-colors flex items-start gap-3"
          >
            <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
              2
            </span>
            <div>
              <p className="text-sm font-semibold text-indigo-950 dark:text-indigo-100">Personalizar empresa</p>
              <p className="text-xs text-indigo-800/80 dark:text-indigo-200/80 mt-0.5">
                Edite preços, planos, FAQs e copie o webhook oficial do WhatsApp.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('conversations')}
            className="text-left p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100/80 dark:hover:bg-amber-950/70 border border-transparent dark:border-amber-900/50 transition-colors flex items-start gap-3"
          >
            <span className="w-8 h-8 rounded-lg bg-amber-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
              3
            </span>
            <div>
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-100">Conversas e Transbordo</p>
              <p className="text-xs text-amber-800/80 dark:text-amber-200/80 mt-0.5">
                Acompanhe leads qualificados e assuma o chat humano com 1 clique.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('calendar')}
            className="text-left p-4 rounded-xl bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100/80 dark:hover:bg-sky-950/70 border border-transparent dark:border-sky-900/50 transition-colors flex items-start gap-3"
          >
            <span className="w-8 h-8 rounded-lg bg-sky-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
              4
            </span>
            <div>
              <p className="text-sm font-semibold text-sky-950 dark:text-sky-100">Google Agenda</p>
              <p className="text-xs text-sky-800/80 dark:text-sky-200/80 mt-0.5">
                Confira horários livres reais e confirme reuniões agendadas pelo bot.
              </p>
            </div>
          </button>
        </div>
      </section>

      {/* Colorful 4-column KPI strip */}
      <section aria-label="Métricas principais" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Atendimentos</p>
            <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {totalConversations}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {activeKnowledgeCount > COMPLETE_BOT_PLAYBOOK.length
              ? `${activeKnowledgeCount} cenários ativos`
              : `${COMPLETE_BOT_PLAYBOOK.length} cenários de vendas ativos`}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Transbordo humano</p>
            <span className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </span>
          </div>
          <p
            className={`mt-3 text-3xl font-bold font-mono tabular-nums ${
              handoffList.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'
            }`}
          >
            {handoffList.length}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {handoffList.length > 0 ? 'Aguardando resposta da equipe' : 'Fila de transbordo zerada'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Leads qualificados</p>
            <span className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-400 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-indigo-700 dark:text-indigo-400 font-mono tabular-nums">
            {qualifiedCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            {totalConversations > 0
              ? `${Math.round((qualifiedCount / totalConversations) * 100)}% dos atendimentos`
              : 'Coleta automática na conversa'}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Reuniões confirmadas</p>
            <span className="w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold text-sky-700 dark:text-sky-400 font-mono tabular-nums">
            {confirmedAppointments}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Sincronizadas no Google Agenda</p>
        </div>
      </section>

      {/* Main 2-column operational grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Priority Handoff Queue & Recent Conversations */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Conversas recentes e fila de transbordo
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Atendimentos que precisam de resposta humana ficam no topo.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('conversations')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 whitespace-nowrap shrink-0"
            >
              Abrir inbox
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {conversations.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <Smartphone className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Tudo pronto para o primeiro teste!
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                O atendimento já está treinado com {COMPLETE_BOT_PLAYBOOK.length} cenários completos (gírias,
                objeções de preço, planos, pagamento, agenda real e transbordo). Clique abaixo para simular um cliente agora.
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('simulator')}
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap"
                >
                  Testar no Simulador WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-950/80 rounded-xl transition-colors whitespace-nowrap"
                >
                  <BookOpen className="w-4 h-4" />
                  Ver respostas da empresa
                </button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {[...handoffList, ...conversations.filter((c) => c.status !== 'transbordo')]
                .slice(0, 7)
                .map((conv) => {
                  const st = statusLabel(conv.status);
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => onOpenConversation(conv.id)}
                      className="w-full text-left px-6 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {conv.customerName}
                          </span>
                          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {conv.customerPhone}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 truncate mt-1">
                          {conv.handoffReason && conv.status === 'transbordo'
                            ? `Transbordo: ${conv.handoffReason}`
                            : conv.lastMessagePreview || 'Sem mensagens registradas'}
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        <div className={`text-xs ${st.className}`}>{st.text}</div>
                        <div className="text-xs text-slate-400 dark:text-slate-500">
                          {conv.channel === 'whatsapp_cloud' ? 'WhatsApp Cloud' : 'Simulador'}
                        </div>
                      </div>
                    </button>
                  );
                })}
            </div>
          )}
        </section>

        {/* Right 5 cols: Real Google Calendar Upcoming Events + Cloud API Readiness */}
        <div className="lg:col-span-5 space-y-5">
          <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
            <div className="px-6 py-4 bg-sky-50/70 dark:bg-sky-950/30 border-b border-sky-100 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-sky-950 dark:text-sky-100">Google Agenda</h2>
                <p className="text-xs text-sky-800/80 dark:text-sky-300/80 mt-0.5">
                  Próximos compromissos reais da sua agenda.
                </p>
              </div>
              <button
                type="button"
                onClick={onRefreshCalendar}
                disabled={calendarLoading}
                aria-label="Atualizar agenda"
                className="p-2 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 rounded-lg transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${calendarLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {calendarNeedsReconnect ? (
              <div className="p-6 text-center space-y-3">
                <Calendar className="w-7 h-7 text-sky-500 mx-auto" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Conecte o Google Agenda para sincronizar horários
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sua conta permanece logada normalmente; reconecte a agenda quando quiser consultar ou agendar eventos.
                </p>
                {onReconnectCalendar && (
                  <button
                    type="button"
                    disabled={reconnectingCalendar}
                    onClick={onReconnectCalendar}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-xl transition-colors disabled:opacity-60"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {reconnectingCalendar ? 'Conectando...' : 'Conectar Google Agenda'}
                  </button>
                )}
              </div>
            ) : calendarError ? (
              <div className="p-5 flex items-start gap-3 text-sm text-amber-800 dark:text-amber-200 bg-amber-50/70 dark:bg-amber-950/30">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <p>{calendarError}</p>
                  <button
                    type="button"
                    onClick={onRefreshCalendar}
                    className="text-xs font-semibold text-amber-900 dark:text-amber-300 underline"
                  >
                    Tentar novamente
                  </button>
                </div>
              </div>
            ) : calendarLoading ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((row) => (
                  <div key={row} className="h-10 bg-slate-100 dark:bg-slate-800 rounded-lg animate-pulse" />
                ))}
              </div>
            ) : calendarEvents.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Calendar className="w-7 h-7 text-sky-300 dark:text-sky-700 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Nenhum evento próximo</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Os horários livres da sua agenda já estão disponíveis para o bot oferecer aos clientes.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {calendarEvents.slice(0, 5).map((ev) => (
                  <div key={ev.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {ev.summary || '(Sem título)'}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        {formatEventTime(ev)}
                      </p>
                    </div>
                    {ev.htmlLink && ev.htmlLink.startsWith('https://') && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-sky-700 dark:text-sky-400 hover:text-sky-800 dark:hover:text-sky-300 inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                      >
                        Abrir
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">WhatsApp Business Cloud API</h2>
              <span
                className={`text-xs font-semibold ${
                  whatsappStatus?.readyForLive
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {whatsappStatus?.readyForLive ? 'Conectado' : 'Modo Simulador ativo'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {whatsappStatus?.readyForLive
                ? 'As credenciais oficiais da Meta Cloud API estão ativas no servidor e respondendo automaticamente.'
                : 'Você já pode testar tudo no Simulador agora mesmo. Quando quiser ligar no seu número oficial, configure as variáveis da Meta na aba Empresa e API.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300"
            >
              <UserCheck className="w-3.5 h-3.5" />
              Abrir configurações da API oficial
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
