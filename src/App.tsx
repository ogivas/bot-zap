import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Calendar,
  CreditCard,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import {
  clearAccessToken,
  googleSignIn,
  initAuth,
  logout,
  reconnectGoogleCalendar,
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
  computeEffectiveTenantStatus,
  fetchPlatformBillingConfig,
  isSuperAdminEmail,
  registerCompanyTenant,
  resolveUserTenantAccess,
  subscribeTenantDoc,
} from './services/tenantData.ts';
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
import { useTheme } from './hooks/useTheme.ts';
import {
  ConfirmCalendarModal,
  type CalendarConfirmationRequest,
} from './components/ConfirmCalendarModal.tsx';
import { SignedOutLanding } from './components/SignedOutLanding.tsx';
import { AccessLockoutModal } from './components/AccessLockoutModal.tsx';
import { PlansBillingModal } from './components/PlansBillingModal.tsx';
import { SuperAdminView } from './components/SuperAdminView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { ConversationsView } from './components/ConversationsView.tsx';
import { SimulatorView } from './components/SimulatorView.tsx';
import { TrainingView } from './components/TrainingView.tsx';
import { CalendarView } from './components/CalendarView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import {
  DEFAULT_PLATFORM_BILLING_CONFIG,
  type Appointment,
  type BillingMethod,
  type BookingProposal,
  type CompanyRegistrationInput,
  type Conversation,
  type GoogleCalendarEvent,
  type KnowledgeItem,
  type PlatformBillingConfig,
  type TenantRecord,
  type WhatsAppCloudStatus,
  type WorkspaceConfig,
} from './types.ts';

type NavTab =
  | 'overview'
  | 'conversations'
  | 'simulator'
  | 'training'
  | 'calendar'
  | 'settings'
  | 'admin';

const BASE_NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard },
  { id: 'conversations', label: 'Conversas', icon: MessageSquare },
  { id: 'simulator', label: 'Simulador WhatsApp', icon: Smartphone },
  { id: 'training', label: 'Treinar IA', icon: GraduationCap },
  { id: 'calendar', label: 'Google Agenda', icon: Calendar },
  { id: 'settings', label: 'Empresa e API', icon: Settings },
];

export default function App() {
  const { theme, toggleTheme } = useTheme();

  // Auth & Multi-Tenant SaaS state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<TenantRecord | null>(null);
  const [isResolvingTenant, setIsResolvingTenant] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Platform billing config & Mercado Pago modal
  const [platformConfig, setPlatformConfig] = useState<PlatformBillingConfig>(
    DEFAULT_PLATFORM_BILLING_CONFIG
  );
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [billingReturnRef, setBillingReturnRef] = useState<{
    method: BillingMethod;
    externalReference: string;
  } | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(false);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);

  // Firestore workspace data (scoped by activeTenantId)
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [config, setConfig] = useState<WorkspaceConfig | null>(null);
  const [knowledge, setKnowledge] = useState<KnowledgeItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);

  // Live Google Calendar & WhatsApp Cloud status
  const [calendarEvents, setCalendarEvents] = useState<GoogleCalendarEvent[]>([]);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [calendarNeedsReconnect, setCalendarNeedsReconnect] = useState(false);
  const [reconnectingCalendar, setReconnectingCalendar] = useState(false);
  const [whatsappStatus, setWhatsappStatus] = useState<WhatsAppCloudStatus | null>(null);

  // Mandatory Calendar Confirmation Dialog State
  const [calendarConfirm, setCalendarConfirm] = useState<CalendarConfirmationRequest | null>(null);
  const [calendarConfirmBusy, setCalendarConfirmBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);

  const isSuperAdmin = useMemo(() => isSuperAdminEmail(user?.email), [user?.email]);
  const activeTenantId = tenant?.tenantId ?? null;

  const navItems = useMemo(() => {
    if (!isSuperAdmin) return BASE_NAV_ITEMS;
    return [
      ...BASE_NAV_ITEMS,
      { id: 'admin' as NavTab, label: 'Empresas e Planos', icon: ShieldCheck },
    ];
  }, [isSuperAdmin]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 5000);
  }, []);

  // Load global platform billing config (public read) on startup
  useEffect(() => {
    void fetchPlatformBillingConfig().then(setPlatformConfig);
  }, []);

  // Detect return from Mercado Pago Checkout Pro / Recurring Subscription
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const returnMethod = params.get('billing_return');
    const externalReference = params.get('ref');
    if ((returnMethod === 'card' || returnMethod === 'recurring') && externalReference) {
      setBillingReturnRef({
        method: returnMethod === 'recurring' ? 'card_recurring' : 'card_once',
        externalReference,
      });
      setPlansModalOpen(true);
      params.delete('billing_return');
      params.delete('ref');
      const cleanQuery = params.toString();
      const cleanUrl = `${window.location.pathname}${cleanQuery ? `?${cleanQuery}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }
  }, []);

  // Persistent Firebase Auth listener (survives F5 without requiring Calendar token in RAM)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser) => {
        setUser(signedInUser);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setTenant(null);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  // Resolve tenant membership when Firebase user signs in, then subscribe to live tenant doc
  useEffect(() => {
    if (!user) {
      setTenant(null);
      setIsResolvingTenant(false);
      return;
    }

    let cancelled = false;
    let unsubTenant: (() => void) | null = null;
    setIsResolvingTenant(true);

    const resolve = async () => {
      try {
        const result = await resolveUserTenantAccess(user);
        if (cancelled) return;
        setTenant(result.tenant);
        if (result.tenant) {
          unsubTenant = subscribeTenantDoc(result.tenant.tenantId, (updated) => {
            if (!cancelled) setTenant(updated);
          });
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Erro ao verificar empresa:', err);
          setAuthNotice('Não foi possível verificar o cadastro da sua empresa. Tente novamente.');
        }
      } finally {
        if (!cancelled) setIsResolvingTenant(false);
      }
    };

    void resolve();

    return () => {
      cancelled = true;
      unsubTenant?.();
    };
  }, [user]);

  // If user is not Super Admin and somehow had admin tab active, reset to overview
  useEffect(() => {
    if (!isSuperAdmin && activeTab === 'admin') {
      setActiveTab('overview');
    }
  }, [isSuperAdmin, activeTab]);

  // Non-blocking Google Calendar expiration handler (NEVER logs user out of the app!)
  const handleCalendarAuthExpired = useCallback(() => {
    clearAccessToken();
    setCalendarNeedsReconnect(true);
    setCalendarError(null);
  }, []);

  const loadCalendarEvents = useCallback(async () => {
    setCalendarLoading(true);
    setCalendarError(null);
    try {
      const events = await fetchCalendarEvents();
      setCalendarEvents(events);
      setCalendarNeedsReconnect(false);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        handleCalendarAuthExpired();
      } else {
        setCalendarError(err instanceof Error ? err.message : 'Erro ao carregar eventos da agenda.');
      }
    } finally {
      setCalendarLoading(false);
    }
  }, [handleCalendarAuthExpired]);

  const handleReconnectCalendar = useCallback(async () => {
    setReconnectingCalendar(true);
    setCalendarError(null);
    try {
      const token = await reconnectGoogleCalendar();
      if (token) {
        setCalendarNeedsReconnect(false);
        await loadCalendarEvents();
        showToast('Google Agenda reconectado com sucesso!');
      } else {
        setCalendarError('Autorize o acesso ao Google Agenda na janela do Google.');
      }
    } catch {
      setCalendarError('Não foi possível reconectar o Google Agenda. Permita pop-ups e tente novamente.');
    } finally {
      setReconnectingCalendar(false);
    }
  }, [loadCalendarEvents, showToast]);

  const accessState = useMemo(
    () => (tenant ? computeEffectiveTenantStatus(tenant) : null),
    [tenant]
  );
  const canAccessDashboard = Boolean(
    user && tenant && (isSuperAdmin || accessState?.hasActiveAccess)
  );

  // Initialize isolated tenant workspace & Firestore subscriptions when access is active
  useEffect(() => {
    if (!canAccessDashboard || !activeTenantId || !tenant) {
      setWorkspaceReady(false);
      return;
    }

    let cancelled = false;
    let unsubKnowledge: (() => void) | null = null;
    let unsubConversations: (() => void) | null = null;
    let unsubAppointments: (() => void) | null = null;

    const boot = async () => {
      setProfileAvatarUrl(loadProfileAvatar(activeTenantId));
      const ws = await ensureWorkspaceExists(
        activeTenantId,
        tenant.companyName || user?.displayName
      );
      if (cancelled) return;
      setConfig(ws);
      setWorkspaceReady(true);

      unsubKnowledge = subscribeKnowledge(activeTenantId, setKnowledge);
      unsubConversations = subscribeConversations(activeTenantId, setConversations);
      unsubAppointments = subscribeAppointments(activeTenantId, setAppointments);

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
  }, [canAccessDashboard, activeTenantId, tenant?.companyName, user?.displayName, loadCalendarEvents]);

  // Keep server-side webhook runtime synced with active company config & FAQs
  useEffect(() => {
    if (!canAccessDashboard || !workspaceReady || !config) return;
    void syncWhatsAppConfig(config, knowledge).catch(() => {
      // non-fatal sync warning
    });
  }, [canAccessDashboard, workspaceReady, config, knowledge]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn({ forceAccountSelect: true });
      setUser(result.user);
      if (result.accessToken) {
        setCalendarNeedsReconnect(false);
      }
    } catch (err) {
      console.error('Login failed:', err);
      setAuthNotice(
        'O login foi cancelado ou bloqueado pelo navegador. Permita pop-ups e tente novamente (no iPhone, abra no Safari).'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleSwitchAccount = async () => {
    setAuthNotice(null);
    setPlansModalOpen(false);
    await logout();
    setUser(null);
    setTenant(null);
    setConfig(null);
    setProfileAvatarUrl(null);
    setKnowledge([]);
    setConversations([]);
    setAppointments([]);
    setCalendarEvents([]);
    setCalendarNeedsReconnect(false);
    await handleLogin();
  };

  const handleRegisterCompany = async (input: CompanyRegistrationInput) => {
    setIsRegistering(true);
    setAuthNotice(null);
    try {
      let currentUser = user;
      if (!currentUser) {
        const res = await googleSignIn({ forceAccountSelect: true });
        currentUser = res.user;
        setUser(currentUser);
      }
      const freshConfig = await fetchPlatformBillingConfig();
      setPlatformConfig(freshConfig);
      const { tenant: createdTenant } = await registerCompanyTenant(
        currentUser,
        input,
        freshConfig
      );
      setTenant(createdTenant);
      if (createdTenant.status === 'trial') {
        showToast(
          `Empresa "${createdTenant.companyName}" cadastrada! Teste grátis de ${freshConfig.trialDays} dias liberado.`
        );
      } else if (createdTenant.status === 'pending') {
        showToast('Cadastro recebido e enviado para análise!');
      }
    } catch (err) {
      console.error('Erro ao cadastrar empresa:', err);
      throw err instanceof Error
        ? err
        : new Error('Não foi possível concluir o cadastro da empresa. Tente novamente.');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleCheckAccess = async () => {
    if (!user) return;
    setCheckingAccess(true);
    try {
      const [freshConfig, resolved] = await Promise.all([
        fetchPlatformBillingConfig(),
        resolveUserTenantAccess(user),
      ]);
      setPlatformConfig(freshConfig);
      setTenant(resolved.tenant);
      if (resolved.tenant && computeEffectiveTenantStatus(resolved.tenant).hasActiveAccess) {
        showToast('Acesso verificado e liberado! Bem-vindo de volta.');
      } else {
        showToast('Seu acesso ainda não foi liberado. Você pode ativar um plano via Pix agora.');
      }
    } catch {
      showToast('Não foi possível verificar o status agora. Tente novamente.');
    } finally {
      setCheckingAccess(false);
    }
  };

  const handleChangeProfileAvatar = useCallback(
    (nextUrl: string | null) => {
      setProfileAvatarUrl(nextUrl);
      if (activeTenantId) {
        saveProfileAvatar(activeTenantId, nextUrl);
      }
      showToast(nextUrl ? 'Foto de perfil atualizada!' : 'Foto de perfil removida.');
    },
    [activeTenantId, showToast]
  );

  const handleLogout = async () => {
    setPlansModalOpen(false);
    await logout();
    setUser(null);
    setTenant(null);
    setConfig(null);
    setProfileAvatarUrl(null);
    setKnowledge([]);
    setConversations([]);
    setAppointments([]);
    setCalendarEvents([]);
    setCalendarNeedsReconnect(false);
    setActiveTab('overview');
  };

  const handlePullIncomingWebhook = async (): Promise<number> => {
    if (!activeTenantId) return 0;
    const events = await pullIncomingWhatsAppEvents();
    for (const ev of events) {
      const existing = conversations.find(
        (c) => c.customerPhone === ev.fromPhone && c.status !== 'encerrado'
      );
      let convId = existing?.id;
      let count = existing?.messageCount ?? 0;

      if (!convId) {
        convId = await createConversation(activeTenantId, {
          customerName: ev.customerName,
          customerPhone: ev.fromPhone,
          channel: 'whatsapp_cloud',
          initialPreview: ev.customerText,
        });
      }

      await appendChatMessage(activeTenantId, convId, {
        sender: 'customer',
        text: ev.customerText,
        metadataType: 'text',
      });
      await appendChatMessage(activeTenantId, convId, {
        sender: 'ai',
        text: ev.aiReplyText,
        metadataType: ev.handoffTriggered ? 'handoff' : 'text',
      });
      count += 2;

      if (ev.bookingProposal) {
        await createAppointmentRecord(activeTenantId, {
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

      await updateConversation(activeTenantId, convId, {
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
    if (!activeTenantId) return;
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

        await updateAppointmentRecord(activeTenantId, apt.id, {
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
            await appendChatMessage(activeTenantId, conv.id, {
              sender: 'system',
              text: confirmMsg,
              metadataType: 'booking_confirmed',
            });
            await updateConversation(activeTenantId, conv.id, {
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
      ownerId: activeTenantId || '',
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
    if (!activeTenantId) return;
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
        await createAppointmentRecord(activeTenantId, {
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
    if (!activeTenantId) return;
    setCalendarConfirm({
      mode: 'delete',
      title: params.summary,
      description:
        'Tem certeza que deseja excluir este evento do seu Google Calendar? Esta ação não pode ser desfeita.',
      startIso: params.startIso,
      onConfirm: async () => {
        await deleteCalendarEvent(params.googleEventId);
        if (params.appointmentId) {
          await updateAppointmentRecord(activeTenantId, params.appointmentId, {
            status: 'cancelado',
          });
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
        handleCalendarAuthExpired();
        showToast('Reconecte seu Google Agenda na aba Google Agenda para criar ou remover eventos.');
      } else {
        showToast(err instanceof Error ? err.message : 'Erro ao atualizar Google Agenda.');
      }
    } finally {
      setCalendarConfirmBusy(false);
    }
  };

  // Loading state while verifying persistent Firebase session or resolving tenant membership
  if (isCheckingAuth || (user && isResolvingTenant)) {
    return (
      <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#0B1120] flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600 dark:text-slate-300">
          Verificando sessão e acesso da empresa...
        </div>
      </div>
    );
  }

  // Signed out OR signed in with a Google account that does not have a registered company yet
  if (!user || !tenant) {
    return (
      <SignedOutLanding
        onSignIn={() => void handleLogin()}
        onSwitchAccount={() => void handleSwitchAccount()}
        onRegisterCompany={handleRegisterCompany}
        isSigningIn={isLoggingIn}
        isRegistering={isRegistering}
        notice={authNotice}
        unregisteredUser={user}
        platformConfig={platformConfig}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  // Company is pending, trial ended, expired, or manually blocked (never locks out Super Admin)
  if (!isSuperAdmin && accessState && !accessState.hasActiveAccess) {
    return (
      <>
        <AccessLockoutModal
          tenant={tenant}
          platformConfig={platformConfig}
          checkingAccess={checkingAccess}
          onOpenPlans={() => setPlansModalOpen(true)}
          onCheckAccess={() => void handleCheckAccess()}
          onSwitchAccount={() => void handleSwitchAccount()}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
        <PlansBillingModal
          isOpen={plansModalOpen}
          onClose={() => setPlansModalOpen(false)}
          tenant={tenant}
          platformConfig={platformConfig}
          userEmail={user.email || tenant.ownerEmail}
          userName={user.displayName || tenant.responsibleName}
          onTenantUpdated={(next) => {
            setTenant(next);
            showToast('Acesso atualizado e liberado com sucesso!');
          }}
          initialReturnRef={billingReturnRef}
          onClearReturnRef={() => setBillingReturnRef(null)}
        />
      </>
    );
  }

  const effectiveConfig =
    config ?? createDefaultWorkspaceDraft(tenant.tenantId, tenant.companyName || user.displayName);
  const handoffCount = conversations.filter((c) => c.status === 'transbordo').length;
  const activeNavMeta = navItems.find((i) => i.id === activeTab) ?? navItems[0];

  const planBadgeText = isSuperAdmin
    ? 'Super Admin · Ilimitado'
    : tenant.unlimitedAccess
      ? 'Acesso ilimitado'
      : accessState && accessState.daysRemaining > 0
        ? `${accessState.label} · ${accessState.daysRemaining}d`
        : tenant.planLabel || 'Plano ativo';

  return (
    <div className="min-h-screen bg-[#F4F7FA] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex transition-colors">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 bg-gradient-to-b from-emerald-900 via-emerald-800 to-teal-900 dark:from-slate-950 dark:via-slate-900 dark:to-emerald-950 text-white shrink-0 border-r border-emerald-950/20 dark:border-slate-800">
        <div className="px-6 py-5 border-b border-white/10 flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg bg-emerald-500 text-white flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <span className="text-lg font-bold tracking-tight text-white font-display whitespace-nowrap block leading-tight">
              AtendeZap
            </span>
            <span className="text-[11px] text-emerald-200/80 truncate block">
              {tenant.companyName}
            </span>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1.5">
          {navItems.map((item) => {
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

        {/* Plan / Subscription Status & Account Controls */}
        <div className="p-4 border-t border-white/10 space-y-3">
          <button
            type="button"
            onClick={() => setPlansModalOpen(true)}
            className="w-full text-left p-3 rounded-xl bg-white/10 hover:bg-white/15 transition-colors space-y-1"
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white">
              <span className="inline-flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-emerald-300" />
                Meu Plano
              </span>
              <span className="text-[11px] text-emerald-200 underline">Gerenciar</span>
            </div>
            <p className="text-[11px] text-emerald-100/90 truncate">{planBadgeText}</p>
          </button>

          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {user.displayName || tenant.responsibleName || 'Operador'}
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
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-gradient-to-b from-emerald-900 via-emerald-800 to-teal-900 dark:from-slate-950 dark:via-slate-900 dark:to-emerald-950 text-white h-full flex flex-col z-50">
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
              {navItems.map((item) => {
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
            <div className="p-4 border-t border-white/10 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPlansModalOpen(true);
                }}
                className="w-full inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 rounded-lg"
              >
                <CreditCard className="w-3.5 h-3.5 text-emerald-300" />
                {planBadgeText}
              </button>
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
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline truncate max-w-[220px]">
                {effectiveConfig.companyName}
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-bold text-slate-900 dark:text-white whitespace-nowrap">
                {activeNavMeta.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              aria-label={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setPlansModalOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-xl transition-colors whitespace-nowrap"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Planos
            </button>

            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'simulator' ? 'conversations' : 'simulator')}
              className="px-3.5 sm:px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              {activeTab === 'simulator' ? 'Ver Conversas' : 'Testar no Simulador'}
            </button>
          </div>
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

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {!workspaceReady ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-28 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
                  />
                ))}
              </div>
              <div className="h-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
            </div>
          ) : activeTab === 'admin' && isSuperAdmin ? (
            <SuperAdminView
              platformConfig={platformConfig}
              onPlatformConfigSaved={setPlatformConfig}
              onToast={showToast}
            />
          ) : activeTab === 'overview' ? (
            <OverviewView
              conversations={conversations}
              appointments={appointments}
              knowledge={knowledge}
              calendarEvents={calendarEvents}
              calendarLoading={calendarLoading}
              calendarError={calendarError}
              calendarNeedsReconnect={calendarNeedsReconnect}
              reconnectingCalendar={reconnectingCalendar}
              whatsappStatus={whatsappStatus}
              onRefreshCalendar={() => void loadCalendarEvents()}
              onReconnectCalendar={() => void handleReconnectCalendar()}
              onOpenConversation={(id) => {
                setSelectedConversationId(id);
                setActiveTab('conversations');
              }}
              onNavigate={setActiveTab}
            />
          ) : activeTab === 'conversations' ? (
            <ConversationsView
              ownerId={tenant.tenantId}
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
              ownerId={tenant.tenantId}
              config={effectiveConfig}
              knowledge={knowledge}
              conversations={conversations}
              profileAvatarUrl={profileAvatarUrl}
              onChangeProfileAvatar={handleChangeProfileAvatar}
              onAuthExpired={handleCalendarAuthExpired}
              onConfirmProposalToCalendar={requestConfirmSimulatorProposal}
              onOpenInInbox={(id) => {
                setSelectedConversationId(id);
                setActiveTab('conversations');
              }}
            />
          ) : activeTab === 'training' ? (
            <TrainingView
              ownerId={tenant.tenantId}
              config={effectiveConfig}
              knowledge={knowledge}
              onAuthExpired={handleCalendarAuthExpired}
              onGoToSimulator={() => setActiveTab('simulator')}
            />
          ) : activeTab === 'calendar' ? (
            <CalendarView
              config={effectiveConfig}
              appointments={appointments}
              calendarEvents={calendarEvents}
              calendarLoading={calendarLoading}
              calendarError={calendarError}
              calendarNeedsReconnect={calendarNeedsReconnect}
              reconnectingCalendar={reconnectingCalendar}
              onRefreshCalendar={() => void loadCalendarEvents()}
              onReconnectCalendar={() => void handleReconnectCalendar()}
              onAuthExpired={handleCalendarAuthExpired}
              onConfirmPendingAppointment={requestConfirmPendingAppointment}
              onRequestManualBooking={requestManualBooking}
              onRequestCancelEvent={requestCancelCalendarEvent}
            />
          ) : (
            <SettingsView
              ownerId={tenant.tenantId}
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

      <PlansBillingModal
        isOpen={plansModalOpen}
        onClose={() => setPlansModalOpen(false)}
        tenant={tenant}
        platformConfig={platformConfig}
        userEmail={user.email || tenant.ownerEmail}
        userName={user.displayName || tenant.responsibleName}
        onTenantUpdated={(next) => {
          setTenant(next);
          showToast('Assinatura atualizada com sucesso!');
        }}
        initialReturnRef={billingReturnRef}
        onClearReturnRef={() => setBillingReturnRef(null)}
      />
    </div>
  );
}
