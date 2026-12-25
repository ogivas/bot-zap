import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  FIELD_LIMITS,
  type Appointment,
  type AppointmentStatus,
  type ChatMessage,
  type Conversation,
  type ConversationChannel,
  type ConversationStatus,
  type KnowledgeItem,
  type KnowledgeKind,
  type MessageMetadataType,
  type MessageSender,
  type QualificationStage,
  type WorkspaceConfig,
} from '../types.ts';

import {
  COMPLETE_BOT_PLAYBOOK,
  DEFAULT_QUALIFICATION_QUESTIONS,
} from '../data/defaultPlaybook.ts';

function sanitizeId(): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampString(value: string | undefined | null, maxLen: number, fallback = ''): string {
  const cleaned = (value ?? fallback).trim();
  return cleaned.slice(0, maxLen);
}

export function createClientMessageId(): string {
  return `msg_${sanitizeId()}`;
}

function parseIdMillis(id?: string): number {
  if (!id) return Date.now();
  const parts = id.split('_');
  if (parts.length >= 2) {
    const parsed = Number.parseInt(parts[1], 36);
    if (Number.isFinite(parsed) && parsed > 1_600_000_000_000) {
      return parsed;
    }
  }
  return Date.now();
}

function toMillis(ts: unknown, fallbackId?: string): number {
  if (!ts) return fallbackId ? parseIdMillis(fallbackId) : 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    return (ts as Timestamp).toMillis();
  }
  return fallbackId ? parseIdMillis(fallbackId) : 0;
}

export function createDefaultWorkspaceDraft(ownerId: string, displayName?: string | null): WorkspaceConfig {
  const fallbackCompany = displayName ? `Empresa de ${displayName.split(' ')[0]}` : 'Minha Empresa';
  return {
    ownerId,
    companyName: clampString(fallbackCompany, FIELD_LIMITS.companyName, 'Minha Empresa'),
    segment: 'Serviços e Consultoria Digital',
    description:
      'Atendimento consultivo completo para empresas de todo o Brasil, com suporte humanizado, soluções sob medida e reuniões online.',
    businessHours: 'Segunda a Sexta, 09:00 às 18:00',
    workStartHour: 9,
    workEndHour: 18,
    slotDurationMinutes: 30,
    welcomeMessage:
      'Olá! Seja muito bem-vindo(a)! Posso tirar dúvidas sobre planos, valores, prazos, formas de pagamento ou já agendar uma reunião com nossa equipe. Como posso ajudar hoje?',
    handoffMessage:
      'Perfeito! Já estou transferindo sua conversa para um de nossos atendentes humanos agora mesmo. Em instantes alguém da equipe assume por aqui.',
    qualificationQuestions: [...DEFAULT_QUALIFICATION_QUESTIONS],
  };
}

export async function ensureWorkspaceExists(
  ownerId: string,
  displayName?: string | null
): Promise<WorkspaceConfig> {
  const path = `workspaces/${ownerId}`;
  const ref = doc(db, 'workspaces', ownerId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as WorkspaceConfig;
    }

    const draft = createDefaultWorkspaceDraft(ownerId, displayName);
    await setDoc(ref, {
      ...draft,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Seed top 10 editable playbook items once for new workspaces (all 25 scenarios stay active on server)
    await Promise.all(
      COMPLETE_BOT_PLAYBOOK.slice(0, 10).map((item) => addKnowledgeItem(ownerId, item))
    );

    return draft;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveWorkspaceConfig(ownerId: string, config: WorkspaceConfig): Promise<void> {
  const path = `workspaces/${ownerId}`;
  const ref = doc(db, 'workspaces', ownerId);

  const safeStart = Math.max(0, Math.min(23, Math.round(config.workStartHour)));
  const safeEnd = Math.max(safeStart + 1, Math.min(24, Math.round(config.workEndHour)));
  const safeDuration = Math.max(15, Math.min(180, Math.round(config.slotDurationMinutes)));
  const safeQuestions = config.qualificationQuestions
    .map((q) => clampString(q, FIELD_LIMITS.questionMax))
    .filter(Boolean)
    .slice(0, FIELD_LIMITS.maxQuestions);

  try {
    await updateDoc(ref, {
      companyName: clampString(config.companyName, FIELD_LIMITS.companyName, 'Minha Empresa') || 'Minha Empresa',
      segment: clampString(config.segment, FIELD_LIMITS.segment),
      description: clampString(config.description, FIELD_LIMITS.description),
      businessHours:
        clampString(config.businessHours, FIELD_LIMITS.businessHours, 'Segunda a Sexta, 09:00 às 18:00') ||
        'Segunda a Sexta, 09:00 às 18:00',
      workStartHour: safeStart,
      workEndHour: safeEnd,
      slotDurationMinutes: safeDuration,
      welcomeMessage:
        clampString(config.welcomeMessage, FIELD_LIMITS.welcomeMessage, 'Olá! Como posso ajudar?') ||
        'Olá! Como posso ajudar?',
      handoffMessage:
        clampString(
          config.handoffMessage,
          FIELD_LIMITS.handoffMessage,
          'Vou transferir você para um atendente humano.'
        ) || 'Vou transferir você para um atendente humano.',
      qualificationQuestions: safeQuestions,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeKnowledge(
  ownerId: string,
  onData: (items: KnowledgeItem[]) => void
): () => void {
  const path = `workspaces/${ownerId}/knowledge`;
  const q = query(collection(db, 'workspaces', ownerId, 'knowledge'), where('ownerId', '==', ownerId), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: KnowledgeItem[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<KnowledgeItem, 'id'>),
      }));
      list.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function addKnowledgeItem(
  ownerId: string,
  input: { kind: KnowledgeKind; title: string; content: string; priceLabel?: string }
): Promise<string> {
  const itemId = `kb_${sanitizeId()}`;
  const path = `workspaces/${ownerId}/knowledge/${itemId}`;
  try {
    await setDoc(doc(db, 'workspaces', ownerId, 'knowledge', itemId), {
      ownerId,
      kind: input.kind,
      title: clampString(input.title, FIELD_LIMITS.knowledgeTitle) || 'Item',
      content: clampString(input.content, FIELD_LIMITS.knowledgeContent) || '-',
      priceLabel: clampString(input.priceLabel, FIELD_LIMITS.priceLabel),
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateKnowledgeItem(
  ownerId: string,
  itemId: string,
  patch: Partial<Pick<KnowledgeItem, 'kind' | 'title' | 'content' | 'priceLabel' | 'active'>>
): Promise<void> {
  const path = `workspaces/${ownerId}/knowledge/${itemId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.kind !== undefined) payload.kind = patch.kind;
  if (patch.title !== undefined) payload.title = clampString(patch.title, FIELD_LIMITS.knowledgeTitle) || 'Item';
  if (patch.content !== undefined) payload.content = clampString(patch.content, FIELD_LIMITS.knowledgeContent) || '-';
  if (patch.priceLabel !== undefined) payload.priceLabel = clampString(patch.priceLabel, FIELD_LIMITS.priceLabel);
  if (patch.active !== undefined) payload.active = Boolean(patch.active);

  try {
    await updateDoc(doc(db, 'workspaces', ownerId, 'knowledge', itemId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeKnowledgeItem(ownerId: string, itemId: string): Promise<void> {
  const path = `workspaces/${ownerId}/knowledge/${itemId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', ownerId, 'knowledge', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeConversations(
  ownerId: string,
  onData: (conversations: Conversation[]) => void
): () => void {
  const path = `workspaces/${ownerId}/conversations`;
  const q = query(
    collection(db, 'workspaces', ownerId, 'conversations'),
    where('ownerId', '==', ownerId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: Conversation[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Conversation, 'id'>),
      }));
      list.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createConversation(
  ownerId: string,
  input: {
    customerName: string;
    customerPhone: string;
    channel: ConversationChannel;
    initialPreview?: string;
  }
): Promise<string> {
  const conversationId = `conv_${sanitizeId()}`;
  const path = `workspaces/${ownerId}/conversations/${conversationId}`;
  try {
    await setDoc(doc(db, 'workspaces', ownerId, 'conversations', conversationId), {
      ownerId,
      customerPhone: clampString(input.customerPhone, FIELD_LIMITS.customerPhone, '+55 11 99999-0000') || '+55 11 99999-0000',
      customerName: clampString(input.customerName, FIELD_LIMITS.customerName, 'Novo Contato') || 'Novo Contato',
      customerEmail: '',
      companyName: '',
      serviceInterest: '',
      budgetOrUrgency: '',
      notes: '',
      channel: input.channel,
      status: 'ia_ativa' as ConversationStatus,
      qualificationStage: 'novo' as QualificationStage,
      handoffReason: '',
      lastMessagePreview: clampString(input.initialPreview, FIELD_LIMITS.lastMessagePreview),
      messageCount: 0,
      scheduledEventId: '',
      scheduledStartIso: '',
      scheduledSummary: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return conversationId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateConversation(
  ownerId: string,
  conversationId: string,
  patch: Partial<{
    customerName: string;
    customerEmail: string;
    companyName: string;
    serviceInterest: string;
    budgetOrUrgency: string;
    notes: string;
    status: ConversationStatus;
    qualificationStage: QualificationStage;
    handoffReason: string;
    lastMessagePreview: string;
    messageCount: number;
    scheduledEventId: string;
    scheduledStartIso: string;
    scheduledSummary: string;
  }>
): Promise<void> {
  const path = `workspaces/${ownerId}/conversations/${conversationId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };

  if (patch.customerName !== undefined) {
    payload.customerName = clampString(patch.customerName, FIELD_LIMITS.customerName) || 'Contato';
  }
  if (patch.customerEmail !== undefined) {
    payload.customerEmail = clampString(patch.customerEmail, FIELD_LIMITS.customerEmail);
  }
  if (patch.companyName !== undefined) {
    payload.companyName = clampString(patch.companyName, FIELD_LIMITS.companyName);
  }
  if (patch.serviceInterest !== undefined) {
    payload.serviceInterest = clampString(patch.serviceInterest, FIELD_LIMITS.serviceInterest);
  }
  if (patch.budgetOrUrgency !== undefined) {
    payload.budgetOrUrgency = clampString(patch.budgetOrUrgency, FIELD_LIMITS.budgetOrUrgency);
  }
  if (patch.notes !== undefined) {
    payload.notes = clampString(patch.notes, FIELD_LIMITS.notes);
  }
  if (patch.status !== undefined) {
    payload.status = patch.status;
  }
  if (patch.qualificationStage !== undefined) {
    payload.qualificationStage = patch.qualificationStage;
  }
  if (patch.handoffReason !== undefined) {
    payload.handoffReason = clampString(patch.handoffReason, FIELD_LIMITS.handoffReason);
  }
  if (patch.lastMessagePreview !== undefined) {
    payload.lastMessagePreview = clampString(patch.lastMessagePreview, FIELD_LIMITS.lastMessagePreview);
  }
  if (patch.messageCount !== undefined) {
    payload.messageCount = Math.max(0, Math.min(10000, Math.floor(patch.messageCount)));
  }
  if (patch.scheduledEventId !== undefined) {
    payload.scheduledEventId = clampString(patch.scheduledEventId, 160);
  }
  if (patch.scheduledStartIso !== undefined) {
    payload.scheduledStartIso = clampString(patch.scheduledStartIso, 64);
  }
  if (patch.scheduledSummary !== undefined) {
    payload.scheduledSummary = clampString(patch.scheduledSummary, 200);
  }

  try {
    await updateDoc(doc(db, 'workspaces', ownerId, 'conversations', conversationId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeMessages(
  ownerId: string,
  conversationId: string,
  onData: (messages: ChatMessage[]) => void
): () => void {
  const path = `workspaces/${ownerId}/conversations/${conversationId}/messages`;
  const q = query(
    collection(db, 'workspaces', ownerId, 'conversations', conversationId, 'messages'),
    where('ownerId', '==', ownerId),
    limit(200)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: ChatMessage[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatMessage, 'id'>),
      }));
      list.sort((a, b) => toMillis(a.createdAt, a.id) - toMillis(b.createdAt, b.id));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function appendChatMessage(
  ownerId: string,
  conversationId: string,
  input: {
    id?: string;
    sender: MessageSender;
    text: string;
    metadataType?: MessageMetadataType;
  }
): Promise<string> {
  const messageId = input.id?.trim() || createClientMessageId();
  const path = `workspaces/${ownerId}/conversations/${conversationId}/messages/${messageId}`;
  try {
    await setDoc(doc(db, 'workspaces', ownerId, 'conversations', conversationId, 'messages', messageId), {
      ownerId,
      conversationId,
      sender: input.sender,
      text: clampString(input.text, FIELD_LIMITS.messageText) || '-',
      metadataType: input.metadataType ?? 'text',
      createdAt: serverTimestamp(),
    });
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAppointments(
  ownerId: string,
  onData: (appointments: Appointment[]) => void
): () => void {
  const path = `workspaces/${ownerId}/appointments`;
  const q = query(
    collection(db, 'workspaces', ownerId, 'appointments'),
    where('ownerId', '==', ownerId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: Appointment[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Appointment, 'id'>),
      }));
      list.sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createAppointmentRecord(
  ownerId: string,
  input: {
    conversationId?: string;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    serviceName: string;
    startIso: string;
    endIso: string;
    googleEventId?: string;
    googleHtmlLink?: string;
    status: AppointmentStatus;
    notes?: string;
  }
): Promise<string> {
  const appointmentId = `apt_${sanitizeId()}`;
  const path = `workspaces/${ownerId}/appointments/${appointmentId}`;
  try {
    await setDoc(doc(db, 'workspaces', ownerId, 'appointments', appointmentId), {
      ownerId,
      conversationId: clampString(input.conversationId, 128),
      customerName: clampString(input.customerName, FIELD_LIMITS.customerName) || 'Cliente',
      customerPhone: clampString(input.customerPhone, FIELD_LIMITS.customerPhone),
      customerEmail: clampString(input.customerEmail, FIELD_LIMITS.customerEmail),
      serviceName: clampString(input.serviceName, FIELD_LIMITS.serviceName) || 'Reunião',
      startIso: clampString(input.startIso, 64),
      endIso: clampString(input.endIso, 64),
      googleEventId: clampString(input.googleEventId, 200),
      googleHtmlLink: clampString(input.googleHtmlLink, 500),
      status: input.status,
      notes: clampString(input.notes, FIELD_LIMITS.notes),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return appointmentId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAppointmentRecord(
  ownerId: string,
  appointmentId: string,
  patch: Partial<{
    status: AppointmentStatus;
    googleEventId: string;
    googleHtmlLink: string;
    startIso: string;
    endIso: string;
    notes: string;
  }>
): Promise<void> {
  const path = `workspaces/${ownerId}/appointments/${appointmentId}`;
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.googleEventId !== undefined) payload.googleEventId = clampString(patch.googleEventId, 200);
  if (patch.googleHtmlLink !== undefined) payload.googleHtmlLink = clampString(patch.googleHtmlLink, 500);
  if (patch.startIso !== undefined) payload.startIso = clampString(patch.startIso, 64);
  if (patch.endIso !== undefined) payload.endIso = clampString(patch.endIso, 64);
  if (patch.notes !== undefined) payload.notes = clampString(patch.notes, FIELD_LIMITS.notes);

  try {
    await updateDoc(doc(db, 'workspaces', ownerId, 'appointments', appointmentId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
