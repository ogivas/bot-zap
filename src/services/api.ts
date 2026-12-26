import { getServerAuthHeaders } from './firebase.ts';
import type {
  BotRespondResult,
  BotTrainResult,
  CustomerChannelPreference,
  GoogleCalendarEvent,
  IncomingWebhookEvent,
  KnowledgeItem,
  LeadExtraction,
  TimeSlot,
  WhatsAppCloudStatus,
  WorkspaceConfig,
} from '../types.ts';

export class AuthExpiredError extends Error {
  constructor(message = 'Sessão expirada. Faça login novamente.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = await getServerAuthHeaders();
  const res = await fetch(url, {
    ...options,
    headers: {
      ...headers,
      ...(options.headers || {}),
    },
  });

  if (res.status === 401) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new AuthExpiredError(body.error || 'Permissão expirada. Reconecte sua conta Google.');
  }

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status}).`);
  }
  return data;
}

export async function callBotRespond(params: {
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  history: Array<{ sender: 'customer' | 'ai' | 'human' | 'system'; text: string }>;
  customerMessage: string;
  currentLead: LeadExtraction;
  attendant?: { name: string; firstName: string; gender: 'f' | 'm'; role: string };
  preferredChannel?: CustomerChannelPreference;
}): Promise<BotRespondResult> {
  return apiFetch<BotRespondResult>('/api/bot/respond', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function callBotTrain(params: {
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  history: Array<{ role: 'owner' | 'ai'; text: string }>;
  trainerMessage: string;
}): Promise<BotTrainResult> {
  return apiFetch<BotTrainResult>('/api/bot/train', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function callBotTts(params: {
  text: string;
  attendant?: { name: string; firstName: string; gender: 'f' | 'm'; role: string };
}): Promise<{ audioBase64: string; mimeType: string; voiceUsed: string }> {
  return apiFetch<{ audioBase64: string; mimeType: string; voiceUsed: string }>('/api/bot/tts', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function callBotTranscribe(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<{ transcript: string }> {
  return apiFetch<{ transcript: string }>('/api/bot/transcribe', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function fetchCalendarEvents(): Promise<GoogleCalendarEvent[]> {
  const data = await apiFetch<{ events: GoogleCalendarEvent[] }>('/api/calendar/events');
  return data.events;
}

export async function fetchCalendarAvailability(params: {
  date: string;
  workStartHour: number;
  workEndHour: number;
  slotDurationMinutes: number;
}): Promise<{ date: string; slots: TimeSlot[]; busyCount: number }> {
  return apiFetch<{ date: string; slots: TimeSlot[]; busyCount: number }>(
    '/api/calendar/availability',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export async function createCalendarEvent(params: {
  summary: string;
  description?: string;
  startIso: string;
  endIso: string;
  attendeeEmail?: string;
}): Promise<GoogleCalendarEvent> {
  const data = await apiFetch<{ event: GoogleCalendarEvent }>('/api/calendar/events', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return data.event;
}

export async function deleteCalendarEvent(eventId: string): Promise<void> {
  await apiFetch<{ deleted: boolean }>(`/api/calendar/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
  });
}

export async function fetchWhatsAppStatus(): Promise<WhatsAppCloudStatus> {
  return apiFetch<WhatsAppCloudStatus>('/api/whatsapp/status');
}

export async function syncWhatsAppConfig(
  config: WorkspaceConfig,
  knowledge: KnowledgeItem[]
): Promise<void> {
  await apiFetch<{ synced: boolean }>('/api/whatsapp/sync-config', {
    method: 'POST',
    body: JSON.stringify({ config, knowledge }),
  });
}

export async function pullIncomingWhatsAppEvents(): Promise<IncomingWebhookEvent[]> {
  const data = await apiFetch<{ events: IncomingWebhookEvent[] }>('/api/whatsapp/incoming');
  return data.events;
}

export async function sendWhatsAppHumanReply(toPhone: string, text: string): Promise<void> {
  await apiFetch<{ sent: boolean }>('/api/whatsapp/send', {
    method: 'POST',
    body: JSON.stringify({ toPhone, text }),
  });
}

export async function fetchBillingConfigStatus(): Promise<{ configured: boolean }> {
  return apiFetch<{ configured: boolean }>('/api/billing/config-status');
}

export async function createBillingCheckout(params: {
  tenantId: string;
  periodDays: 15 | 30 | 90 | 365;
  method: 'pix' | 'card_recurring' | 'card_once';
  amount: number;
  planTitle: string;
  payerEmail: string;
  payerName: string;
}): Promise<import('../types.ts').BillingCheckoutResponse> {
  return apiFetch<import('../types.ts').BillingCheckoutResponse>('/api/billing/checkout', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function checkBillingStatus(params: {
  method: 'pix' | 'card_recurring' | 'card_once';
  tenantId: string;
  paymentId?: string;
  preapprovalId?: string;
  externalReference?: string;
}): Promise<import('../types.ts').BillingStatusResponse> {
  const qs = new URLSearchParams();
  qs.set('method', params.method);
  qs.set('tenantId', params.tenantId);
  if (params.paymentId) qs.set('paymentId', params.paymentId);
  if (params.preapprovalId) qs.set('preapprovalId', params.preapprovalId);
  if (params.externalReference) qs.set('externalReference', params.externalReference);
  return apiFetch<import('../types.ts').BillingStatusResponse>(`/api/billing/status?${qs.toString()}`);
}

export async function cancelBillingSubscription(params: {
  preapprovalId: string;
  tenantId: string;
}): Promise<{ cancelled: boolean }> {
  return apiFetch<{ cancelled: boolean }>('/api/billing/cancel-subscription', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

