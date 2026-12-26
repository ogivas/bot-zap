import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CalendarPlus,
  CheckCircle2,
  MessageSquare,
  Search,
  Send,
  User,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { getAttendantForConversation } from '../data/attendantPersonas.ts';
import {
  appendChatMessage,
  subscribeMessages,
  updateConversation,
} from '../services/firestoreData.ts';
import { sendWhatsAppHumanReply } from '../services/api.ts';
import type {
  Appointment,
  ChatMessage,
  Conversation,
  ConversationStatus,
  QualificationStage,
  WhatsAppCloudStatus,
} from '../types.ts';

interface Props {
  ownerId: string;
  conversations: Conversation[];
  appointments: Appointment[];
  selectedConversationId: string | null;
  whatsappStatus: WhatsAppCloudStatus | null;
  onSelectConversation: (id: string) => void;
  onScheduleForConversation: (conv: Conversation) => void;
  onConfirmPendingAppointment: (apt: Appointment) => void;
  onNavigateToSimulator: () => void;
}

const FILTER_OPTIONS: Array<{ id: 'all' | ConversationStatus; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'ia_ativa', label: 'IA Ativa' },
  { id: 'transbordo', label: 'Transbordo' },
  { id: 'agendado', label: 'Agendadas' },
  { id: 'encerrado', label: 'Encerradas' },
];

const AVATAR_TONES = [
  'bg-emerald-100 text-emerald-800',
  'bg-sky-100 text-sky-800',
  'bg-indigo-100 text-indigo-800',
  'bg-amber-100 text-amber-800',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getAvatarTone(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return AVATAR_TONES[sum % AVATAR_TONES.length];
}

function formatShortTime(ts: unknown): string {
  if (!ts) return '';
  let date: Date | null = null;
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts) {
    date = (ts as { toDate: () => Date }).toDate();
  }
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function statusMeta(status: ConversationStatus): { label: string; color: string } {
  switch (status) {
    case 'transbordo':
      return { label: 'Transbordo humano', color: 'text-amber-700 dark:text-amber-400' };
    case 'agendado':
      return { label: 'Agendado', color: 'text-emerald-700 dark:text-emerald-400' };
    case 'encerrado':
      return { label: 'Encerrado', color: 'text-slate-500 dark:text-slate-400' };
    default:
      return { label: 'IA ativa', color: 'text-teal-700 dark:text-teal-400' };
  }
}

export function ConversationsView({
  ownerId,
  conversations,
  appointments,
  selectedConversationId,
  whatsappStatus,
  onSelectConversation,
  onScheduleForConversation,
  onConfirmPendingAppointment,
  onNavigateToSimulator,
}: Props) {
  const [filter, setFilter] = useState<'all' | ConversationStatus>('all');
  const [search, setSearch] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const [leadForm, setLeadForm] = useState({
    customerName: '',
    customerEmail: '',
    companyName: '',
    serviceInterest: '',
    budgetOrUrgency: '',
    notes: '',
    qualificationStage: 'novo' as QualificationStage,
  });
  const [savingLead, setSavingLead] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const filtered = conversations.filter((c) => {
    if (filter !== 'all' && c.status !== filter) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.customerName.toLowerCase().includes(q) ||
      c.customerPhone.toLowerCase().includes(q) ||
      c.serviceInterest.toLowerCase().includes(q)
    );
  });

  const activeConv =
    conversations.find((c) => c.id === selectedConversationId) ?? filtered[0] ?? null;
  const activeAttendant = getAttendantForConversation(activeConv?.id);

  useEffect(() => {
    if (!activeConv) {
      setMessages([]);
      return;
    }
    setLeadForm({
      customerName: activeConv.customerName,
      customerEmail: activeConv.customerEmail,
      companyName: activeConv.companyName,
      serviceInterest: activeConv.serviceInterest,
      budgetOrUrgency: activeConv.budgetOrUrgency,
      notes: activeConv.notes,
      qualificationStage: activeConv.qualificationStage,
    });
    const unsub = subscribeMessages(ownerId, activeConv.id, setMessages);
    return unsub;
  }, [ownerId, activeConv?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const linkedAppointments = activeConv
    ? appointments.filter((a) => a.conversationId === activeConv.id)
    : [];

  const handleTakeOver = async () => {
    if (!activeConv || activeConv.status === 'encerrado') return;
    setActionFeedback(null);
    await updateConversation(ownerId, activeConv.id, {
      status: 'transbordo',
      handoffReason: activeConv.handoffReason || 'Atendente assumiu manualmente pelo painel.',
    });
    await appendChatMessage(ownerId, activeConv.id, {
      sender: 'system',
      text: 'Atendimento assumido por um atendente humano. Respostas automáticas da IA pausadas.',
      metadataType: 'handoff',
    });
  };

  const handleReturnToAI = async () => {
    if (!activeConv || activeConv.status === 'encerrado') return;
    setActionFeedback(null);
    await updateConversation(ownerId, activeConv.id, {
      status: 'ia_ativa',
      handoffReason: '',
    });
    await appendChatMessage(ownerId, activeConv.id, {
      sender: 'system',
      text: 'Atendimento devolvido para a IA.',
      metadataType: 'text',
    });
  };

  const handleCloseConversation = async () => {
    if (!activeConv || activeConv.status === 'encerrado') return;
    await updateConversation(ownerId, activeConv.id, { status: 'encerrado' });
    await appendChatMessage(ownerId, activeConv.id, {
      sender: 'system',
      text: 'Atendimento encerrado pelo operador.',
      metadataType: 'text',
    });
  };

  const handleSendHumanReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !replyText.trim() || activeConv.status === 'encerrado') return;
    const text = replyText.trim();
    setSending(true);
    setActionFeedback(null);

    try {
      if (activeConv.channel === 'whatsapp_cloud' && whatsappStatus?.readyForLive) {
        await sendWhatsAppHumanReply(activeConv.customerPhone, text);
      }

      await appendChatMessage(ownerId, activeConv.id, {
        sender: 'human',
        text,
        metadataType: 'text',
      });
      await updateConversation(ownerId, activeConv.id, {
        status: 'transbordo',
        lastMessagePreview: text,
        messageCount: activeConv.messageCount + 1,
      });
      setReplyText('');
    } catch (err) {
      setActionFeedback(
        err instanceof Error ? err.message : 'Não foi possível enviar a resposta.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || activeConv.status === 'encerrado') return;
    setSavingLead(true);
    setActionFeedback(null);
    try {
      await updateConversation(ownerId, activeConv.id, leadForm);
      setActionFeedback('Dados do lead salvos.');
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Erro ao salvar lead.');
    } finally {
      setSavingLead(false);
    }
  };

  if (conversations.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-12 text-center space-y-4 shadow-xs">
        <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
          <MessageSquare className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">Nenhuma conversa no histórico ainda</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Teste o bot no Simulador WhatsApp ou conecte a API oficial da Meta para ver todas as conversas,
          leads qualificados e controles de transbordo humano aqui.
        </p>
        <button
          type="button"
          onClick={onNavigateToSimulator}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap"
        >
          Iniciar teste no Simulador
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Column 1: Conversation List */}
      <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col max-h-[760px] shadow-xs">
        <div className="p-3.5 border-b border-slate-200/80 dark:border-slate-800 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar contato ou serviço..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  filter === opt.id
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 flex-1">
          {filtered.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">
              Nenhuma conversa corresponde a este filtro.
            </p>
          ) : (
            filtered.map((conv) => {
              const isSelected = activeConv?.id === conv.id;
              const meta = statusMeta(conv.status);
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`w-full text-left px-3.5 py-3 transition-colors flex items-start gap-3 ${
                    isSelected
                      ? 'bg-emerald-50/80 dark:bg-emerald-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <span
                    className={`w-9 h-9 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${getAvatarTone(
                      conv.customerName
                    )}`}
                  >
                    {getInitials(conv.customerName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {conv.customerName}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {conv.messageCount}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      <span className={`font-semibold ${meta.color}`}>{meta.label}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 truncate mt-1">
                      {conv.lastMessagePreview || 'Sem mensagens'}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Column 2: Active Message Thread */}
      <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col h-[760px] shadow-xs">
        {activeConv ? (
          <>
            <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-9 h-9 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${getAvatarTone(
                    activeConv.customerName
                  )}`}
                >
                  {getInitials(activeConv.customerName)}
                </span>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {activeConv.customerName}
                  </h2>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    <span className="font-mono tabular-nums">{activeConv.customerPhone}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${statusMeta(activeConv.status).color}`}>
                      {statusMeta(activeConv.status).label}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activeConv.status !== 'encerrado' && activeConv.status !== 'transbordo' && (
                  <button
                    type="button"
                    onClick={handleTakeOver}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 dark:hover:bg-amber-900/70 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Assumir humano
                  </button>
                )}
                {activeConv.status === 'transbordo' && (
                  <button
                    type="button"
                    onClick={handleReturnToAI}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-950/60 hover:bg-emerald-200 dark:hover:bg-emerald-900/70 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    Devolver para IA
                  </button>
                )}
                {activeConv.status !== 'encerrado' && (
                  <button
                    type="button"
                    onClick={handleCloseConversation}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Encerrar
                  </button>
                )}
              </div>
            </div>

            {activeConv.status === 'transbordo' && activeConv.handoffReason && (
              <div className="px-5 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/70 flex items-center gap-2 text-xs text-amber-950 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" />
                <span>
                  <strong>Motivo do transbordo:</strong> {activeConv.handoffReason}
                </span>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#EFEAE2] dark:bg-[#0B141A]">
              {messages.map((msg) => {
                if (msg.sender === 'system') {
                  return (
                    <div key={msg.id} className="text-center py-1">
                      <span className="inline-block px-3 py-1 rounded-lg bg-white/85 text-xs text-slate-600 shadow-xs">
                        {msg.text} · <span className="font-mono tabular-nums">{formatShortTime(msg.createdAt)}</span>
                      </span>
                    </div>
                  );
                }

                const isOutbound = msg.sender === 'ai' || msg.sender === 'human';
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-xs ${
                        msg.sender === 'customer'
                          ? 'bg-white text-slate-900 rounded-tl-sm'
                          : msg.sender === 'human'
                            ? 'bg-indigo-600 text-white rounded-tr-sm'
                            : 'bg-emerald-600 text-white rounded-tr-sm'
                      }`}
                    >
                      <div
                        className={`flex items-center gap-1.5 text-[11px] mb-1 ${
                          isOutbound ? 'text-white/90' : 'text-slate-500'
                        }`}
                      >
                        {msg.sender === 'customer' ? (
                          <>
                            <User className="w-3 h-3" />
                            <span className="font-semibold">{activeConv.customerName}</span>
                          </>
                        ) : msg.sender === 'human' ? (
                          <strong className="font-bold text-white">{activeAttendant.name} - Especialista</strong>
                        ) : (
                          <strong className="font-bold text-white">{activeAttendant.name} - Especialista</strong>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatShortTime(msg.createdAt)}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {activeConv.status === 'encerrado' ? (
              <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs text-slate-500 dark:text-slate-400 text-center">
                Esta conversa foi encerrada.
              </div>
            ) : (
              <form onSubmit={handleSendHumanReply} className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-[#F0F2F5] dark:bg-slate-900 space-y-2">
                {actionFeedback && <p className="text-xs text-emerald-800 dark:text-emerald-400">{actionFeedback}</p>}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Responder como atendente humano..."
                    className="flex-1 px-4 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <button
                    type="submit"
                    disabled={sending || !replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                    Enviar
                  </button>
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500 dark:text-slate-400">
            Selecione uma conversa ao lado para visualizar o histórico.
          </div>
        )}
      </div>

      {/* Column 3: Lead Qualification & Google Calendar Actions */}
      <div className="lg:col-span-3 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 space-y-6 shadow-xs">
        {activeConv ? (
          <>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Qualificação do lead</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Coletado pela IA e editável pela sua equipe.
              </p>

              <form onSubmit={handleSaveLead} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Etapa</label>
                  <select
                    value={leadForm.qualificationStage}
                    disabled={activeConv.status === 'encerrado'}
                    onChange={(e) =>
                      setLeadForm((f) => ({
                        ...f,
                        qualificationStage: e.target.value as QualificationStage,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
                  >
                    <option value="novo">Novo contato</option>
                    <option value="em_qualificacao">Em qualificação</option>
                    <option value="qualificado">Qualificado</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Nome</label>
                  <input
                    type="text"
                    value={leadForm.customerName}
                    disabled={activeConv.status === 'encerrado'}
                    onChange={(e) => setLeadForm((f) => ({ ...f, customerName: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">E-mail</label>
                  <input
                    type="email"
                    value={leadForm.customerEmail}
                    disabled={activeConv.status === 'encerrado'}
                    onChange={(e) => setLeadForm((f) => ({ ...f, customerEmail: e.target.value }))}
                    placeholder="cliente@empresa.com.br"
                    className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Empresa</label>
                  <input
                    type="text"
                    value={leadForm.companyName}
                    disabled={activeConv.status === 'encerrado'}
                    onChange={(e) => setLeadForm((f) => ({ ...f, companyName: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Interesse</label>
                  <input
                    type="text"
                    value={leadForm.serviceInterest}
                    disabled={activeConv.status === 'encerrado'}
                    onChange={(e) => setLeadForm((f) => ({ ...f, serviceInterest: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Prazo / Orçamento</label>
                  <input
                    type="text"
                    value={leadForm.budgetOrUrgency}
                    disabled={activeConv.status === 'encerrado'}
                    onChange={(e) => setLeadForm((f) => ({ ...f, budgetOrUrgency: e.target.value }))}
                    className="w-full px-3 py-1.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
                  />
                </div>

                {activeConv.status !== 'encerrado' && (
                  <button
                    type="submit"
                    disabled={savingLead}
                    className="w-full py-2 text-xs font-semibold text-indigo-800 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 rounded-xl transition-colors"
                  >
                    {savingLead ? 'Salvando...' : 'Salvar dados do lead'}
                  </button>
                )}
              </form>
            </div>

            <div className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Google Agenda</h3>

              {linkedAppointments.length > 0 ? (
                <div className="space-y-3">
                  {linkedAppointments.map((apt) => (
                    <div
                      key={apt.id}
                      className="p-3 bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/60 rounded-xl space-y-1.5 text-xs"
                    >
                      <p className="font-semibold text-slate-900 dark:text-white">{apt.serviceName}</p>
                      <p className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {new Date(apt.startIso).toLocaleString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                      <p
                        className={`font-semibold ${
                          apt.status === 'confirmado'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : apt.status === 'cancelado'
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {apt.status === 'confirmado'
                          ? 'Confirmado no Google Agenda'
                          : apt.status === 'cancelado'
                            ? 'Cancelado'
                            : 'Aguardando confirmação na agenda'}
                      </p>
                      {apt.status === 'pendente_confirmacao' && (
                        <button
                          type="button"
                          onClick={() => onConfirmPendingAppointment(apt)}
                          className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirmar na Agenda
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">Nenhuma reunião vinculada ainda.</p>
              )}

              {activeConv.status !== 'encerrado' && (
                <button
                  type="button"
                  onClick={() => onScheduleForConversation(activeConv)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-900 dark:text-sky-200 bg-sky-100 dark:bg-sky-950/60 hover:bg-sky-200 dark:hover:bg-sky-900/70 rounded-xl transition-colors"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Agendar reunião
                </button>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
