import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Calendar,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Smartphone,
  X,
} from 'lucide-react';
import {
  clearAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/firebase.ts';
import {
  appendChatMessage,
  createAppointmentRecord,
  createConversation,
  createDefaultWorkspaceDraft,
  ensureWorkspaceExists,
  subscribeAppointments,
  subscribeConversations,
  subscribeKnowledge,
  updateAppointmentRecord,
  updateConversation,
} from './services/firestoreData.ts';
import {
  AuthExpiredError,
  createCalendarEvent,
  deleteCalendarEvent,
  fetchCalendarEvents,
  fetchWhatsAppStatus,
  pullIncomingWhatsAppEvents,
  syncWhatsAppConfig,
} from './services/api.ts';
import { loadProfileAvatar, saveProfileAvatar } from './services/avatarStorage.ts';
import {
  ConfirmCalendarModal,
  type CalendarConfirmationRequest,
} from './components/ConfirmCalendarModal.tsx';
import { SignedOutLanding } from './components/SignedOutLanding.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { ConversationsView } from './components/ConversationsView.tsx';
import { SimulatorView } from './components/SimulatorView.tsx';
import { TrainingView } from './components/TrainingView.tsx';
import { CalendarView } from './components/CalendarView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import type {
  Appointment,
  BookingProposal,
  Conversation,
  GoogleCalendarEvent,
  KnowledgeItem,
  WhatsAppCloudStatus,
  WorkspaceConfig,
} from './types.ts';

type NavTab = 'overview' | 'conversations' | 'simulator' | 'training' | 'calendar' | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
  { id: 'conversations', label: 'Conversas', icon: MessageSquare },
  { id: 'simulator', label: 'Simulador WhatsApp', icon: Smartphone },
  { id: 'training', label: 'Treinar IA', icon: GraduationCap },
  { id: 'calendar', label: 'Google Agenda', icon: Calendar },
  { id: 'settings', label: 'Empresa e API', icon: Settings },
];

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);

  // Firestore workspace data
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [config, setConfig] = useState<WorkspaceConfig | null>(null);
  const [knowledge, setKnowledge] = useState<KnowledgeItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  // Live Google Calendar & WhatsApp Cloud status
  const [calendarEvents, setCalendarEvents] = useState<GoogleCalendarEvent[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [whatsappStatus, setWhatsappStatus] = useState<WhatsAppCloudStatus | null>(null);

  // Mandatory Calendar Confirmation Dialog State
  const [calendarConfirm, setCalendarConfirm] = useState<CalendarConfirmationRequest | null>(null);
  const [calendarConfirmBusy, setCalendarConfirmBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4500);
  }, []);

  const handleAuthExpired = useCallback(() => {
    clearAccessToken();
    setAuthNotice('Sua permissão do Google Calendar expirou. Conecte-se novamente para continuar.');
    setNeedsAuth(true);
  }, []);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser) => {
        setUser(signedInUser);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const loadCalendarEvents = useCallback(async () => {
    setCalendarLoading(true);
    setCalendarError(null);
    try {
      const events = await fetchCalendarEvents();
      setCalendarEvents(events);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        handleAuthExpired();
      } else {
        setCalendarError(err instanceof Error ? err.message : 'Erro ao carregar eventos da agenda.');
      }
    } finally {
      setCalendarLoading(false);
    }
  }, [handleAuthExpired]);

  // Initialize workspace & Firestore subscriptions when authenticated
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (needsAuth || !uid) {
      setWorkspaceReady(false);
      return;
    }

    let cancelled = false;
    let unsubKnowledge: (() => void) | null = null;
    let unsubConversations: (() => void) | null = null;
    let unsubAppointments: (() => void) | null = null;

    const boot = async () => {
      setProfileAvatarUrl(loadProfileAvatar(uid));
      const ws = await ensureWorkspaceExists(uid, user?.displayName);
      if (cancelled) return;
      setConfig(ws);
      setWorkspaceReady(true);

      unsubKnowledge = subscribeKnowledge(uid, setKnowledge);
      unsubConversations = subscribeConversations(uid, setConversations);
      unsubAppointments = subscribeAppointments(uid, setAppointments);

      void loadCalendarEvents();
      fetchWhatsAppStatus()
        .then(setWhatsappStatus)
        .catch(() => setWhatsappStatus(null));
    };

    void boot();

    return () => {
      cancelled = true;
      unsubKnowledge?.();
      unsubConversations?.();
      unsubAppointments?.();
    };
  }, [needsAuth, uid, user?.displayName, loadCalendarEvents]);

  // Keep server-side webhook runtime synced with active company config & FAQs
  useEffect(() => {
    if (needsAuth || !workspaceReady || !config) return;
    void syncWhatsAppConfig(config, knowledge).catch(() => {
      // non-fatal sync warning
    });
  }, [needsAuth, workspaceReady, config, knowledge]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setNeedsAuth(false);
    } catch (err) {
      console.error('Login failed:', err);
      setAuthNotice(
        'O login foi cancelado ou bloqueado pelo navegador. Permita pop-ups e tente novamente.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleChangeProfileAvatar = useCallback(
    (nextUrl: string | null) => {
      setProfileAvatarUrl(nextUrl);
      if (uid) {
        saveProfileAvatar(uid, nextUrl);
      }
      showToast(nextUrl ? 'Foto de perfil atualizada!' : 'Foto de perfil removida.');
    },
    [uid, showToast]
  );

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setConfig(null);
    setProfileAvatarUrl(null);
    setKnowledge([]);
    setConversations([]);
    setAppointments([]);
    setCalendarEvents([]);
    setNeedsAuth(true);
  };

  const handlePullIncomingWebhook = async (): Promise<number> => {
    if (!uid) return 0;
    const events = await pullIncomingWhatsAppEvents();
    for (const ev of events) {
      const existing = conversations.find(
        (c) => c.customerPhone === ev.fromPhone && c.status !== 'encerrado'
      );
      let convId = existing?.id;
      let count = existing?.messageCount ?? 0;

      if (!convId) {
        convId = await createConversation(uid, {
          customerName: ev.customerName,
          customerPhone: ev.fromPhone,
          channel: 'whatsapp_cloud',
          initialPreview: ev.customerText,
        });
      }

      await appendChatMessage(uid, convId, {
        sender: 'customer',
        text: ev.customerText,
        metadataType: 'text',
      });
      await appendChatMessage(uid, convId, {
        sender: 'ai',
        text: ev.aiReplyText,
        metadataType: ev.handoffTriggered ? 'handoff' : 'text',
      });
      count += 2;

      if (ev.bookingProposal) {
        await createAppointmentRecord(uid, {
          conversationId: convId,
          customerName: ev.bookingProposal.customerName || ev.customerName,
          customerPhone: ev.fromPhone,
          customerEmail: ev.bookingProposal.customerEmail,
          serviceName: ev.bookingProposal.serviceName,
          startIso: ev.bookingProposal.startIso,
          endIso: ev.bookingProposal.endIso,
          status: 'pendente_confirmacao',
          notes: ev.bookingProposal.notes,
        });
      }

      await updateConversation(uid, convId, {
        ...(ev.leadUpdates.customerName ? { customerName: ev.leadUpdates.customerName } : {}),
        ...(ev.leadUpdates.customerEmail ? { customerEmail: ev.leadUpdates.customerEmail } : {}),
        ...(ev.leadUpdates.serviceInterest ? { serviceInterest: ev.leadUpdates.serviceInterest } : {}),
        ...(ev.leadUpdates.qualificationStage
          ? { qualificationStage: ev.leadUpdates.qualificationStage }
          : {}),
        ...(ev.handoffTriggered
          ? { status: 'transbordo', handoffReason: ev.handoffReason }
          : {}),
        lastMessagePreview: ev.aiReplyText,
        messageCount: count,
      });
    }
    return events.length;
  };

  // Explicit confirmation gate for confirming a bot-proposed appointment to Google Calendar
  const requestConfirmPendingAppointment = (apt: Appointment) => {
    if (!uid) return;
    setCalendarConfirm({
      mode: 'create',
      title: `${apt.serviceName} — ${apt.customerName}`,
      description:
        'Esta ação criará um evento real na sua agenda principal do Google Calendar e enviará convite ao participante se o e-mail estiver preenchido.',
      startIso: apt.startIso,
      endIso: apt.endIso,
      customerName: apt.customerName,
      attendeeEmail: apt.customerEmail || undefined,
      onConfirm: async () => {
        const created = await createCalendarEvent({
          summary: `${apt.serviceName} — ${apt.customerName}`,
          description: `Agendado via AtendeZap.\nCliente: ${apt.customerName}\nTelefone: ${apt.customerPhone}\n${apt.notes}`,
          startIso: apt.startIso,
          endIso: apt.endIso,
          attendeeEmail: apt.customerEmail || undefined,
        });

        await updateAppointmentRecord(uid, apt.id, {
          status: 'confirmado',
          googleEventId: created.id,
          googleHtmlLink: created.htmlLink || '',
        });

        if (apt.conversationId) {
          const conv = conversations.find((c) => c.id === apt.conversationId);
          if (conv && conv.status !== 'encerrado') {
            const confirmMsg = `Reunião confirmada no Google Agenda para ${new Date(
              apt.startIso
            ).toLocaleString('pt-BR')} (${apt.serviceName}).`;
            await appendChatMessage(uid, conv.id, {
              sender: 'system',
              text: confirmMsg,
              metadataType: 'booking_confirmed',
            });
            await updateConversation(uid, conv.id, {
              status: 'agendado',
              scheduledEventId: created.id,
              scheduledStartIso: apt.startIso,
              scheduledSummary: apt.serviceName,
              lastMessagePreview: confirmMsg,
              messageCount: conv.messageCount + 1,
            });
          }
        }

        await loadCalendarEvents();
        showToast('Reunião confirmada e adicionada ao seu Google Agenda.');
      },
    });
  };

  const requestConfirmSimulatorProposal = (params: {
    conversation: Conversation;
    proposal: BookingProposal;
    appointmentId: string;
  }) => {
    const { conversation, proposal, appointmentId } = params;
    const pseudoApt: Appointment = {
      id: appointmentId,
      ownerId: uid || '',
      conversationId: conversation.id,
      customerName: proposal.customerName,
      customerPhone: conversation.customerPhone,
      customerEmail: proposal.customerEmail,
      serviceName: proposal.serviceName,
      startIso: proposal.startIso,
      endIso: proposal.endIso,
      googleEventId: '',
      googleHtmlLink: '',
      status: 'pendente_confirmacao',
      notes: proposal.notes,
    };
    requestConfirmPendingAppointment(pseudoApt);
  };

  const requestManualBooking = (params: {
    customerName: string;
    customerEmail: string;
    serviceName: string;
    startIso: string;
    endIso: string;
    notes: string;
  }) => {
    if (!uid) return;
    setCalendarConfirm({
      mode: 'create',
      title: `${params.serviceName} — ${params.customerName}`,
      description:
        'Esta ação criará um novo evento diretamente no seu Google Calendar principal.',
      startIso: params.startIso,
      endIso: params.endIso,
      customerName: params.customerName,
      attendeeEmail: params.customerEmail || undefined,
      onConfirm: async () => {
        const created = await createCalendarEvent({
          summary: `${params.serviceName} — ${params.customerName}`,
          description: params.notes || `Agendado via AtendeZap para ${params.customerName}.`,
          startIso: params.startIso,
          endIso: params.endIso,
          attendeeEmail: params.customerEmail || undefined,
        });
        await createAppointmentRecord(uid, {
          customerName: params.customerName,
          customerEmail: params.customerEmail,
          serviceName: params.serviceName,
          startIso: params.startIso,
          endIso: params.endIso,
          googleEventId: created.id,
          googleHtmlLink: created.htmlLink || '',
          status: 'confirmado',
          notes: params.notes,
        });
        await loadCalendarEvents();
        showToast('Evento criado com sucesso no Google Agenda.');
      },
    });
  };

  const requestCancelCalendarEvent = (params: {
    googleEventId: string;
    summary: string;
    startIso?: string;
    appointmentId?: string;
  }) => {
    if (!uid) return;
    setCalendarConfirm({
      mode: 'delete',
      title: params.summary,
      description:
        'Tem certeza que deseja excluir este evento do seu Google Calendar? Esta ação não pode ser desfeita.',
      startIso: params.startIso,
      onConfirm: async () => {
        await deleteCalendarEvent(params.googleEventId);
        if (params.appointmentId) {
          await updateAppointmentRecord(uid, params.appointmentId, { status: 'cancelado' });
        }
        await loadCalendarEvents();
        showToast('Evento removido do Google Agenda.');
      },
    });
  };

  const handleProceedCalendarConfirm = async () => {
    if (!calendarConfirm) return;
    setCalendarConfirmBusy(true);
    try {
      await calendarConfirm.onConfirm();
      setCalendarConfirm(null);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        setCalendarConfirm(null);
        handleAuthExpired();
      } else {
        showToast(err instanceof Error ? err.message : 'Erro ao atualizar Google Agenda.');
      }
    } finally {
      setCalendarConfirmBusy(false);
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Verificando sessão...</div>
      </div>
    );
  }

  if (needsAuth || !user) {
    return (
      <SignedOutLanding
        onSignIn={() => void handleLogin()}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  const effectiveConfig = config ?? createDefaultWorkspaceDraft(user.uid, user.displayName);
  const handoffCount = conversations.filter((c) => c.status === 'transbordo').length;
  const activeNavMeta = NAV_ITEMS.find((i) => i.id === activeTab)!;

  return (
    <div className="min-h-screen bg-[#F4F7FA] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-gradient-to-b from-emerald-900 via-emerald-800 to-teal-900 text-white shrink-0">
        <div className="px-6 py-5 border-b border-white/10 flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-emerald-500 text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </span>
          <span className="text-lg font-bold tracking-tight text-white font-display whitespace-nowrap">
            AtendeZap
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-emerald-950 font-semibold shadow-xs'
                    : 'text-emerald-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'conversations' && handoffCount > 0 && (
                  <span
                    className={`text-xs font-mono tabular-nums font-bold ${
                      isActive ? 'text-amber-600' : 'text-amber-300'
                    }`}
                  >
                    {handoffCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {user.displayName || 'Operador'}
            </p>
            <p className="text-xs text-emerald-200/80 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-emerald-100 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair da conta
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-gradient-to-b from-emerald-900 via-emerald-800 to-teal-900 text-white h-full flex flex-col z-50">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <span className="text-lg font-bold text-white font-display">AtendeZap</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-emerald-100"
                aria-label="Fechar menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl ${
                      isActive ? 'bg-white text-emerald-950 font-semibold' : 'text-emerald-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-emerald-100"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair da conta
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200/80 px-6 py-4 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline truncate max-w-[200px]">
                {effectiveConfig.companyName}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-bold text-slate-900 whitespace-nowrap">
                {activeNavMeta.label}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'simulator' ? 'conversations' : 'simulator')}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            {activeTab === 'simulator' ? 'Ver Conversas' : 'Testar no Simulador'}
          </button>
        </header>

        {toastMsg && (
          <div className="px-6 py-3 bg-emerald-700 text-white text-xs font-medium flex items-center justify-between">
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="text-emerald-100 hover:text-white ml-4"
            >
              Fechar
            </button>
          </div>
        )}

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {!workspaceReady ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
                ))}
              </div>
              <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : activeTab === 'overview' ? (
            <OverviewView
              conversations={conversations}
              appointments={appointments}
              knowledge={knowledge}
              calendarEvents={calendarEvents}
              calendarLoading={calendarLoading}
              calendarError={calendarError}
              whatsappStatus={whatsappStatus}
              onRefreshCalendar={() => void loadCalendarEvents()}
              onOpenConversation={(id) => {
                setSelectedConversationId(id);
                setActiveTab('conversations');
              }}
              onNavigate={setActiveTab}
            />
          ) : activeTab === 'conversations' ? (
            <ConversationsView
              ownerId={user.uid}
              conversations={conversations}
              appointments={appointments}
              selectedConversationId={selectedConversationId}
              whatsappStatus={whatsappStatus}
              onSelectConversation={setSelectedConversationId}
              onScheduleForConversation={() => setActiveTab('calendar')}
              onConfirmPendingAppointment={requestConfirmPendingAppointment}
              onNavigateToSimulator={() => setActiveTab('simulator')}
            />
          ) : activeTab === 'simulator' ? (
            <SimulatorView
              ownerId={user.uid}
              config={effectiveConfig}
              knowledge={knowledge}
              conversations={conversations}
              profileAvatarUrl={profileAvatarUrl}
              onChangeProfileAvatar={handleChangeProfileAvatar}
              onAuthExpired={handleAuthExpired}
              onConfirmProposalToCalendar={requestConfirmSimulatorProposal}
              onOpenInInbox={(id) => {
                setSelectedConversationId(id);
                setActiveTab('conversations');
              }}
            />
          ) : activeTab === 'training' ? (
            <TrainingView
              ownerId={user.uid}
              config={effectiveConfig}
              knowledge={knowledge}
              onAuthExpired={handleAuthExpired}
              onGoToSimulator={() => setActiveTab('simulator')}
            />
          ) : activeTab === 'calendar' ? (
            <CalendarView
              config={effectiveConfig}
              appointments={appointments}
              calendarEvents={calendarEvents}
              calendarLoading={calendarLoading}
              calendarError={calendarError}
              onRefreshCalendar={() => void loadCalendarEvents()}
              onAuthExpired={handleAuthExpired}
              onConfirmPendingAppointment={requestConfirmPendingAppointment}
              onRequestManualBooking={requestManualBooking}
              onRequestCancelEvent={requestCancelCalendarEvent}
            />
          ) : (
            <SettingsView
              ownerId={user.uid}
              config={effectiveConfig}
              knowledge={knowledge}
              whatsappStatus={whatsappStatus}
              profileAvatarUrl={profileAvatarUrl}
              onChangeProfileAvatar={handleChangeProfileAvatar}
              onConfigSaved={setConfig}
              onPullIncomingWebhook={handlePullIncomingWebhook}
            />
          )}
        </main>
      </div>

      <ConfirmCalendarModal
        request={calendarConfirm}
        isBusy={calendarConfirmBusy}
        onCancel={() => setCalendarConfirm(null)}
        onProceed={() => void handleProceedCalendarConfirm()}
      />
    </div>
  );
}
