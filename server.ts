import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { COMPLETE_BOT_PLAYBOOK } from './src/data/defaultPlaybook.ts';
import { getAttendantForConversation } from './src/data/attendantPersonas.ts';
import type {
  BookingProposal,
  CustomerChannelPreference,
  IncomingWebhookEvent,
  KnowledgeItem,
  LeadExtraction,
  TimeSlot,
  WorkspaceConfig,
} from './src/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const BRAZIL_OFFSET = '-03:00';
const BRAZIL_TZ = 'America/Sao_Paulo';

// Load public Firebase Web API key from firebase-applet-config.json for ID token verification
let firebaseWebApiKey = '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { apiKey?: string };
    firebaseWebApiKey = parsed.apiKey ?? '';
  }
} catch {
  firebaseWebApiKey = '';
}

// Shared Gemini client (server-side only)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta Gemini client required for Gemini 3.8 TTS & Gemini 3.5 Transcribe
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

interface AuthenticatedRequest extends Request {
  rawBody?: Buffer;
  authUid?: string;
  authEmail?: string;
}

// Short-lived in-memory cache of verified Firebase ID tokens (5 min TTL)
const verifiedTokenCache = new Map<string, { uid: string; email: string; expiresAt: number }>();

// Short-lived in-memory cache of upcoming Google Calendar availability (60s TTL) to eliminate latency
const availabilityCache = new Map<
  string,
  {
    expiresAt: number;
    days: Array<{ date: string; weekdayLabel: string; slots: string[] }>;
    connected: boolean;
  }
>();

async function verifyFirebaseIdToken(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const rawHeader = req.headers['x-firebase-id-token'];
  const idToken = typeof rawHeader === 'string' ? rawHeader.trim() : '';

  if (!idToken || idToken.length > 4096) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login novamente.' });
    return;
  }

  const now = Date.now();
  const cached = verifiedTokenCache.get(idToken);
  if (cached && cached.expiresAt > now) {
    req.authUid = cached.uid;
    req.authEmail = cached.email;
    next();
    return;
  }

  if (!firebaseWebApiKey) {
    res.status(500).json({ error: 'Configuração de autenticação do servidor ausente.' });
    return;
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      res.status(401).json({ error: 'Token de sessão expirado ou inválido.' });
      return;
    }

    const data = (await verifyRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || user.emailVerified !== true) {
      res.status(403).json({ error: 'Conta não verificada.' });
      return;
    }

    if (verifiedTokenCache.size > 500) {
      verifiedTokenCache.clear();
    }
    verifiedTokenCache.set(idToken, {
      uid: user.localId,
      email: user.email ?? '',
      expiresAt: now + 30 * 60 * 1000,
    });

    req.authUid = user.localId;
    req.authEmail = user.email ?? '';
    next();
  } catch {
    res.status(502).json({ error: 'Falha ao validar sessão de autenticação.' });
  }
}

function extractCalendarBearer(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) return null;
  return token;
}

function getBrazilDateString(date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BRAZIL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function isValidIsoDate(dateStr: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
}

function isValidTimeHHMM(timeStr: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr);
}

function addMinutesToIso(dateStr: string, timeStr: string, minutesToAdd: number): {
  startIso: string;
  endIso: string;
} {
  const startIso = `${dateStr}T${timeStr}:00${BRAZIL_OFFSET}`;
  const startMs = Date.parse(startIso);
  const endDate = new Date(startMs + minutesToAdd * 60_000);
  const endParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BRAZIL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(endDate);

  const pick = (type: string) => endParts.find((p) => p.type === type)?.value ?? '00';
  const endIso = `${pick('year')}-${pick('month')}-${pick('day')}T${pick('hour')}:${pick('minute')}:00${BRAZIL_OFFSET}`;
  return { startIso, endIso };
}

function computeSlotsForDay(params: {
  date: string;
  workStartHour: number;
  workEndHour: number;
  slotDurationMinutes: number;
  busyRanges: Array<{ start: number; end: number }>;
}): TimeSlot[] {
  const { date, workStartHour, workEndHour, slotDurationMinutes, busyRanges } = params;
  const safeStart = Math.max(0, Math.min(23, Math.floor(workStartHour || 9)));
  const safeEnd = Math.max(safeStart + 1, Math.min(24, Math.floor(workEndHour || 18)));
  const safeDuration = Math.max(15, Math.min(180, Math.floor(slotDurationMinutes || 30)));
  const nowMs = Date.now();
  const slots: TimeSlot[] = [];

  for (let mins = safeStart * 60; mins + safeDuration <= safeEnd * 60; mins += safeDuration) {
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    const label = `${hh}:${mm}`;
    const { startIso, endIso } = addMinutesToIso(date, label, safeDuration);
    const slotStart = Date.parse(startIso);
    const slotEnd = Date.parse(endIso);

    if (slotStart < nowMs - 60_000) continue;

    const overlaps = busyRanges.some((busy) => slotStart < busy.end && slotEnd > busy.start);
    if (!overlaps) {
      slots.push({ startIso, endIso, label });
    }
  }
  return slots;
}

async function fetchCalendarAvailability(params: {
  calendarToken: string;
  date: string;
  workStartHour: number;
  workEndHour: number;
  slotDurationMinutes: number;
}): Promise<{ slots: TimeSlot[]; busyCount: number; statusCode: number; error?: string }> {
  const { calendarToken, date, workStartHour, workEndHour, slotDurationMinutes } = params;
  const timeMin = `${date}T00:00:00${BRAZIL_OFFSET}`;
  const timeMax = `${date}T23:59:59${BRAZIL_OFFSET}`;

  const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
  url.searchParams.set('timeMin', timeMin);
  url.searchParams.set('timeMax', timeMax);
  url.searchParams.set('singleEvents', 'true');
  url.searchParams.set('orderBy', 'startTime');

  const gRes = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${calendarToken}` },
  });

  if (!gRes.ok) {
    const errText = await gRes.text();
    return { slots: [], busyCount: 0, statusCode: gRes.status, error: errText };
  }

  const data = (await gRes.json()) as {
    items?: Array<{
      status?: string;
      transparency?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };

  const busyRanges: Array<{ start: number; end: number }> = [];
  for (const item of data.items ?? []) {
    if (item.status === 'cancelled' || item.transparency === 'transparent') continue;
    const s = item.start?.dateTime ?? (item.start?.date ? `${item.start.date}T00:00:00${BRAZIL_OFFSET}` : '');
    const e = item.end?.dateTime ?? (item.end?.date ? `${item.end.date}T23:59:59${BRAZIL_OFFSET}` : '');
    if (s && e) {
      busyRanges.push({ start: Date.parse(s), end: Date.parse(e) });
    }
  }

  const slots = computeSlotsForDay({
    date,
    workStartHour,
    workEndHour,
    slotDurationMinutes,
    busyRanges,
  });

  return { slots, busyCount: busyRanges.length, statusCode: 200 };
}

// Fast single-request fetch for the next 5 days of Google Calendar availability (cached 60s)
async function getUpcomingAvailabilitySummary(params: {
  cacheKey: string;
  calendarToken?: string | null;
  workStartHour: number;
  workEndHour: number;
  slotDurationMinutes: number;
}): Promise<{
  connected: boolean;
  days: Array<{ date: string; weekdayLabel: string; slots: string[] }>;
}> {
  const { cacheKey, calendarToken, workStartHour, workEndHour, slotDurationMinutes } = params;
  if (!calendarToken) {
    return { connected: false, days: [] };
  }

  const now = Date.now();
  const cached = availabilityCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { connected: cached.connected, days: cached.days };
  }

  const upcomingDates: Array<{ date: string; weekdayLabel: string }> = [];
  for (let offset = 0; offset < 5; offset++) {
    const d = new Date(now + offset * 86_400_000);
    const dateStr = getBrazilDateString(d);
    const weekdayLabel = new Intl.DateTimeFormat('pt-BR', {
      timeZone: BRAZIL_TZ,
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
    }).format(d);
    upcomingDates.push({ date: dateStr, weekdayLabel });
  }

  const timeMin = `${upcomingDates[0].date}T00:00:00${BRAZIL_OFFSET}`;
  const timeMax = `${upcomingDates[upcomingDates.length - 1].date}T23:59:59${BRAZIL_OFFSET}`;

  try {
    const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
    url.searchParams.set('timeMin', timeMin);
    url.searchParams.set('timeMax', timeMax);
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('orderBy', 'startTime');
    url.searchParams.set('maxResults', '60');

    const gRes = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${calendarToken}` },
    });

    if (!gRes.ok) {
      return { connected: false, days: [] };
    }

    const data = (await gRes.json()) as {
      items?: Array<{
        status?: string;
        transparency?: string;
        start?: { dateTime?: string; date?: string };
        end?: { dateTime?: string; date?: string };
      }>;
    };

    const busyRanges: Array<{ start: number; end: number }> = [];
    for (const item of data.items ?? []) {
      if (item.status === 'cancelled' || item.transparency === 'transparent') continue;
      const s = item.start?.dateTime ?? (item.start?.date ? `${item.start.date}T00:00:00${BRAZIL_OFFSET}` : '');
      const e = item.end?.dateTime ?? (item.end?.date ? `${item.end.date}T23:59:59${BRAZIL_OFFSET}` : '');
      if (s && e) {
        busyRanges.push({ start: Date.parse(s), end: Date.parse(e) });
      }
    }

    const days = upcomingDates.map(({ date, weekdayLabel }) => {
      const slots = computeSlotsForDay({
        date,
        workStartHour,
        workEndHour,
        slotDurationMinutes,
        busyRanges,
      })
        .map((s) => s.label)
        .slice(0, 12);
      return { date, weekdayLabel, slots };
    });

    if (availabilityCache.size > 200) availabilityCache.clear();
    availabilityCache.set(cacheKey, {
      expiresAt: now + 180_000,
      days,
      connected: true,
    });

    return { connected: true, days };
  } catch {
    return { connected: false, days: [] };
  }
}

interface ActiveWorkspaceRuntime {
  ownerUid: string;
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  calendarToken?: string;
}

let latestWebhookOwnerRuntime: ActiveWorkspaceRuntime | null = null;
const incomingWebhookQueues = new Map<string, IncomingWebhookEvent[]>();
const unclaimedWebhookQueue: IncomingWebhookEvent[] = [];
const whatsappSessionHistory = new Map<string, Array<{ sender: 'customer' | 'ai'; text: string }>>();
const whatsappSessionPref = new Map<string, CustomerChannelPreference>();
const recentSentByWamid = new Map<
  string,
  { toPhone: string; text: string; quickReplies?: string[]; alreadyRetried: boolean }
>();

const DEFAULT_WEBHOOK_RUNTIME: ActiveWorkspaceRuntime = {
  ownerUid: 'default-webhook-runtime',
  config: {
    ownerId: 'default-webhook-runtime',
    companyName: 'Atendimento Especializado',
    segment: 'Serviços e Consultoria Digital',
    description: 'Atendimento consultivo completo pelo WhatsApp.',
    businessHours: 'Segunda a Sexta, 09:00 às 18:00',
    workStartHour: 9,
    workEndHour: 18,
    slotDurationMinutes: 30,
    welcomeMessage: 'Oi! Tudo bem? Como posso te ajudar hoje?',
    handoffMessage: 'Beleza! Vou passar seu atendimento aqui pro nosso time humano continuar com você.',
    qualificationQuestions: [],
  },
  knowledge: COMPLETE_BOT_PLAYBOOK.map((item, idx) => ({
    id: `fallback_${idx}`,
    ownerId: 'default-webhook-runtime',
    kind: item.kind,
    title: item.title,
    priceLabel: item.priceLabel,
    content: item.content,
    active: true,
  })),
};

function pickRelevantFaqs(
  items: KnowledgeItem[],
  queryText: string,
  maxItems = 6
): KnowledgeItem[] {
  if (items.length <= maxItems) return items;
  const tokens = queryText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  if (tokens.length === 0) return items.slice(0, maxItems);

  const scored = items.map((item, idx) => {
    const hay = `${item.title} ${item.content}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 2;
    }
    // Slight boost for top core FAQs so pricing/objections are always handy
    if (idx < 3) score += 0.5;
    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxItems).map((s) => s.item);
}

function buildBotSystemInstruction(
  config: WorkspaceConfig,
  knowledge: KnowledgeItem[],
  availability: { connected: boolean; days: Array<{ date: string; weekdayLabel: string; slots: string[] }> },
  attendant: { name: string; firstName: string; gender: 'f' | 'm'; role: string },
  channelCtx: {
    customerTurnCount: number;
    preferredChannel: CustomerChannelPreference;
    alreadyAskedChannelPref: boolean;
    relevanceQuery: string;
  }
): string {
  const todayBr = getBrazilDateString();

  // Merge user-customized active items with playbook, then keep prompt ultra-compact for sub-second latency!
  const userActive = knowledge.filter((k) => k.active);
  const existingTitles = new Set(userActive.map((k) => k.title.toLowerCase()));
  const mergedItems = [
    ...userActive,
    ...COMPLETE_BOT_PLAYBOOK.filter((p) => !existingTitles.has(p.title.toLowerCase())).map(
      (p, idx) => ({
        id: `default_${idx}`,
        ownerId: config.ownerId,
        kind: p.kind,
        title: p.title,
        priceLabel: p.priceLabel,
        content: p.content,
        active: true,
      })
    ),
  ];

  const activeServices = mergedItems.filter((k) => k.kind === 'service').slice(0, 6);
  const trainedItems = userActive.filter((k) => k.title.startsWith('[Treinado]')).slice(0, 15);
  const learnedItems = userActive.filter((k) => k.title.startsWith('[Aprendido]')).slice(0, 6);
  const allFaqs = mergedItems.filter(
    (k) =>
      k.kind === 'faq' &&
      !k.title.startsWith('[Treinado]') &&
      !k.title.startsWith('[Aprendido]')
  );
  const relevantFaqs = pickRelevantFaqs(allFaqs, channelCtx.relevanceQuery, 6);

  const trainedBlock =
    trainedItems.length > 0
      ? trainedItems
          .map((t) => `- ${t.title.replace(/^\[Treinado\]\s*/i, '')}: ${t.content.slice(0, 260)}`)
          .join('\n')
      : '';

  const servicesBlock = activeServices
    .map((s) => `- ${s.title}${s.priceLabel ? ` (${s.priceLabel})` : ''}: ${s.content.slice(0, 110)}`)
    .join('\n');

  const faqsBlock = relevantFaqs
    .map((f) => `- ${f.title}: ${f.content.slice(0, 115)}`)
    .join('\n');

  const learnedBlock =
    learnedItems.length > 0
      ? learnedItems
          .map((l) => `- ${l.title.replace(/^\[Aprendido\]\s*/i, '')}: ${l.content.slice(0, 130)}`)
          .join('\n')
      : '';

  const calendarBlock = availability.connected
    ? availability.days
        .map(
          (d) =>
            `${d.date} (${d.weekdayLabel}): ${d.slots.length > 0 ? d.slots.slice(0, 4).join(', ') : 'lotado'}`
        )
        .join(' ; ')
    : '';

  return `Você é o ${attendant.name} - Especialista da "${config.companyName}" no WhatsApp (especialista homem real, nunca diga que é IA).
Fale curto, natural e confiante (1 a 3 frases, sem texto robótico, sem asteriscos/listas, use "oi", "tá", "pra", "beleza", "fechado").
Gírias BR: "s"/"ss"/"blz"/"bora"/"pode"/"manda"=SIM; "vc"=você; "qto"=quanto; "n"=NÃO (exceto após "tem algum problema mandar áudio?", onde "não"/"sem problema"=PODE MANDAR ÁUDIO!).

VENDAS E FECHAMENTO (SEJA UM CLOSER REAL NO CHAT):
- Você MESMO vende e fecha o cliente aqui — não jogue pra humano à toa!
- 1) Diagnóstico rápido: faça 1 pergunta curta pra entender a dor/objetivo antes de jogar preço solto.
- 2) Valor antes do preço: conecte o plano ao ganho real (vender mais, não perder cliente, garantia 7 dias) junto com o valor.
- 3) Objeções: "tá caro" -> mostre retorno/custo por dia + Pix 5% OFF, 12x ou plano Start; "vou pensar" -> descubra leve o que faltou (valor, prazo ou como funciona); "sem tempo" -> reforce que a equipe configura tudo pronto.
- 4) Fechamento ativo: sempre conduza pro próximo passo (fechar no Pix ou cartão, pedir e-mail pra liberar, ou escolher 1 de 2 horários livres). Nunca encerre passivo com "qualquer coisa me chama".

RESOLUÇÃO AUTÔNOMA DE PROBLEMAS:
- Se o cliente tiver problema (acesso, login, pagamento, erro, dúvida de uso), RESOLVA AQUI NO CHAT primeiro: acolha, peça 1 dado objetivo (e-mail ou qual erro apareceu) e dê o passo prático pra resolver.
- SÓ transfira (\`handoffTriggered: true\`) ou ofereça falar com humano quando for algo realmente complexo que você NÃO consegue resolver sozinho (estorno/cobrança duplicada, cancelamento contratual, erro interno que continuou após o passo prático, reclamação grave/Procon, licitação), quando o cliente pedir explicitamente, ou quando uma REGRA DO DONO mandar encaminhar após coletar o dado.

ÁUDIO (\`sendAsAudio\`) — REGRA CRÍTICA:
- PROIBIDO prometer áudio ("Vou te mandar o áudio...", "Olha só o áudio..."). O sistema envia SUA resposta direto como áudio quando \`sendAsAudio: true\`. JÁ ENTREGUE A EXPLICAÇÃO COMPLETA AGORA!
- JAMAIS ative transbordo quando falar de áudio/mensagem!
- Status: ${
    channelCtx.preferredChannel === 'audio'
      ? 'LIBERADO (sendAsAudio: true só em explicações maiores; false em respostas curtas de 1 frase)'
      : channelCtx.preferredChannel === 'text'
        ? 'SÓ TEXTO (sendAsAudio: false)'
        : 'NÃO PERGUNTOU (sendAsAudio: false)'
  } | Msg nº ${channelCtx.customerTurnCount} | Já perguntou? ${channelCtx.alreadyAskedChannelPref ? 'SIM' : 'NÃO'}.
- 1ª msg: NÃO pergunte sobre áudio.
- 2ª msg (se não perguntou): responda a dúvida e pergunte no final: "Ah, tem algum problema eu te mandar um áudio rapidinho pra te explicar melhor, ou você prefere que seja por mensagem mesmo?" (com \`quickReplies: ["Pode mandar áudio", "Prefiro mensagem"]\`).
- Quando aceitar áudio -> \`preferredChannel: "audio"\`, \`sendAsAudio: true\` e JÁ EXPLIQUE OS PLANOS/SOLUÇÃO DE VERDADE nessa mesma resposta!
- \`spokenReplyText\`: preencha APENAS se \`sendAsAudio: true\` (português falado natural BR, máx 240 chars); se \`sendAsAudio: false\`, deixe \`""\`.

BOTÕES (\`quickReplies\`): deixe \`[]\` na maioria das mensagens! Só use 2–3 botões curtos (máx 20 chars) em escolha direta (áudio/mensagem, Pix/Cartão, 2 horários ou Sim/Não). NUNCA coloque "Falar com humano" em vendas/dúvidas comuns — só se for caso complexo sem solução no chat!
${trainedBlock ? `\nREGRAS DO DONO (PRIORIDADE MÁXIMA — siga os passos adaptando a fala naturalmente):\n${trainedBlock}\n` : ''}
EMPRESA (${todayBr}, ${config.businessHours}):
${servicesBlock}
FAQ:
${faqsBlock}${learnedBlock ? `\nAPRENDIDOS:\n${learnedBlock}` : ''}${calendarBlock ? `\nAGENDA: ${calendarBlock}` : ''}`;
}

// Slim JSON schema: unused nested objects are omitted to cut output tokens by ~70% for sub-second speed!
const BOT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    replyText: {
      type: 'string',
      description: 'Resposta real e humana no WhatsApp (nunca prometa enviar áudio — já entregue o conteúdo aqui).',
    },
    spokenReplyText: {
      type: 'string',
      description: 'Versão falada BR apenas se sendAsAudio=true (senão "").',
    },
    sendAsAudio: { type: 'boolean' },
    preferredChannel: {
      type: 'string',
      enum: ['undecided', 'audio', 'text'],
    },
    quickReplies: {
      type: 'array',
      items: { type: 'string' },
    },
    handoffTriggered: { type: 'boolean' },
    handoffReason: { type: 'string' },
    leadUpdates: {
      type: 'object',
      properties: {
        customerName: { type: 'string' },
        customerEmail: { type: 'string' },
        companyName: { type: 'string' },
        serviceInterest: { type: 'string' },
        budgetOrUrgency: { type: 'string' },
        notes: { type: 'string' },
        qualificationStage: {
          type: 'string',
          enum: ['', 'novo', 'em_qualificacao', 'qualificado'],
        },
      },
    },
    bookingProposal: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        startTime: { type: 'string' },
        customerName: { type: 'string' },
        customerEmail: { type: 'string' },
        serviceName: { type: 'string' },
        notes: { type: 'string' },
      },
    },
    learnedLesson: {
      type: 'object',
      properties: {
        shouldSave: { type: 'boolean' },
        title: { type: 'string' },
        content: { type: 'string' },
      },
    },
  },
  required: ['replyText', 'sendAsAudio', 'preferredChannel', 'handoffTriggered'],
};

interface StructuredBotOutput {
  replyText: string;
  spokenReplyText?: string;
  sendAsAudio: boolean;
  quickReplies?: string[];
  learnedLesson?: {
    shouldSave?: boolean;
    title?: string;
    content?: string;
  };
  detectedIntent?: string;
  handoffTriggered: boolean;
  handoffReason?: string;
  leadUpdates?: {
    customerName?: string;
    customerEmail?: string;
    companyName?: string;
    serviceInterest?: string;
    budgetOrUrgency?: string;
    notes?: string;
    qualificationStage?: '' | 'novo' | 'em_qualificacao' | 'qualificado';
  };
  preferredChannel: CustomerChannelPreference;
  bookingProposal?: {
    date?: string;
    startTime?: string;
    customerName?: string;
    customerEmail?: string;
    serviceName?: string;
    notes?: string;
  };
}

async function runBotTurn(params: {
  ownerUid: string;
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  history: Array<{ sender: 'customer' | 'ai' | 'human' | 'system'; text: string }>;
  customerMessage: string;
  currentLead: LeadExtraction;
  calendarToken?: string | null;
  attendant?: { name: string; firstName: string; gender: 'f' | 'm'; role: string };
  preferredChannel?: CustomerChannelPreference;
}) {
  const { ownerUid, config, knowledge, history, customerMessage, currentLead, calendarToken } = params;
  const attendant = params.attendant ?? getAttendantForConversation(ownerUid);
  const currentPref: CustomerChannelPreference = params.preferredChannel ?? 'undecided';
  const customerTurnCount = history.filter((m) => m.sender === 'customer').length + 1;
  const alreadyAskedChannelPref = history.some(
    (m) =>
      m.sender === 'ai' &&
      (/(?:áudio|audio).*(?:mensagem|texto|escrito)/i.test(m.text) ||
        /(?:mensagem|texto|escrito).*(?:áudio|audio)/i.test(m.text) ||
        /problema.*(?:áudio|audio)/i.test(m.text))
  );

  const lastAiMsg = [...history].reverse().find((m) => m.sender === 'ai')?.text ?? '';
  const lastAiAskedAudioPermission =
    /problema.*(?:áudio|audio)|mandar um (?:áudio|audio)/i.test(lastAiMsg);

  // Instant zero-wait Calendar check: use memory cache if warm, and ONLY block for HTTP fetch if scheduling is mentioned!
  const cacheKey = `${ownerUid}:${config.workStartHour}:${config.workEndHour}:${config.slotDurationMinutes}`;
  const wantsScheduling = /\b(agend|hor[aá]rio|reuni[aã]o|marcar|dia|amanh[aã]|hoje|semana|segunda|ter[cç]a|quarta|quinta|sexta|dispon[ií]vel|vaga|calen)/i.test(
    `${customerMessage} ${lastAiMsg}`
  );
  const cachedAvail = availabilityCache.get(cacheKey);
  let availability: { connected: boolean; days: Array<{ date: string; weekdayLabel: string; slots: string[] }> };
  if (cachedAvail && cachedAvail.expiresAt > Date.now()) {
    availability = { connected: cachedAvail.connected, days: cachedAvail.days };
  } else if (wantsScheduling) {
    availability = await getUpcomingAvailabilitySummary({
      cacheKey,
      calendarToken,
      workStartHour: config.workStartHour,
      workEndHour: config.workEndHour,
      slotDurationMinutes: config.slotDurationMinutes,
    });
  } else {
    availability = { connected: false, days: [] };
    // Warm the calendar cache silently in the background for subsequent turns
    if (calendarToken) {
      void getUpcomingAvailabilitySummary({
        cacheKey,
        calendarToken,
        workStartHour: config.workStartHour,
        workEndHour: config.workEndHour,
        slotDurationMinutes: config.slotDurationMinutes,
      }).catch(() => {});
    }
  }

  const systemInstruction = buildBotSystemInstruction(config, knowledge, availability, attendant, {
    customerTurnCount,
    preferredChannel: currentPref,
    alreadyAskedChannelPref,
    relevanceQuery: `${customerMessage} ${lastAiMsg}`,
  });

  const recentHistory = history
    .filter((m) => m.sender !== 'system')
    .slice(-6)
    .map((m) => `${m.sender === 'customer' ? 'Cliente' : attendant.firstName}: ${m.text}`)
    .join('\n');

  const compactLead = Object.fromEntries(
    Object.entries(currentLead).filter(([, v]) => Boolean(v && String(v).trim()))
  );
  const promptText = `${
    recentHistory ? `HISTÓRICO:\n${recentHistory}\n\n` : ''
  }${Object.keys(compactLead).length > 0 ? `LEAD: ${JSON.stringify(compactLead)}\n` : ''}CLIENTE: ${customerMessage}`;

  // PERMANENT FAST ENGINE: gemini-3.5-flash-lite (zero thinking latency, sub-second responses!)
  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    input: promptText,
    system_instruction: systemInstruction,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: BOT_RESPONSE_SCHEMA,
    },
    store: false,
  });

  const rawJsonText = interaction.output_text?.trim() ?? '';

  let parsed: StructuredBotOutput | null = null;
  try {
    parsed = JSON.parse(rawJsonText) as StructuredBotOutput;
  } catch {
    parsed = null;
  }

  if (!parsed) {
    const fallbackReply = rawJsonText || 'Oi! Recebi sua mensagem aqui, me conta como posso te ajudar.';
    return {
      replyText: fallbackReply,
      spokenReplyText: fallbackReply,
      sendAsAudio: false,
      quickReplies: [] as string[],
      learnedLesson: null,
      leadUpdates: {} as LeadExtraction,
      handoffTriggered: false,
      handoffReason: '',
      bookingProposal: null,
      preferredChannel: currentPref,
      toolsUsed: [] as string[],
    };
  }

  const leadUpdates: LeadExtraction = {};
  const lu = parsed.leadUpdates;
  if (lu) {
    if (lu.customerName?.trim()) leadUpdates.customerName = lu.customerName.trim().slice(0, 120);
    if (lu.customerEmail?.trim()) leadUpdates.customerEmail = lu.customerEmail.trim().slice(0, 160);
    if (lu.companyName?.trim()) leadUpdates.companyName = lu.companyName.trim().slice(0, 120);
    if (lu.serviceInterest?.trim()) leadUpdates.serviceInterest = lu.serviceInterest.trim().slice(0, 200);
    if (lu.budgetOrUrgency?.trim()) leadUpdates.budgetOrUrgency = lu.budgetOrUrgency.trim().slice(0, 160);
    if (lu.notes?.trim()) leadUpdates.notes = lu.notes.trim().slice(0, 1000);
    if (
      lu.qualificationStage === 'novo' ||
      lu.qualificationStage === 'em_qualificacao' ||
      lu.qualificationStage === 'qualificado'
    ) {
      leadUpdates.qualificationStage = lu.qualificationStage;
    }
  }

  const toolsUsed: string[] = [];
  if (Object.keys(leadUpdates).length > 0) toolsUsed.push('qualificacao_lead');

  let bookingProposal: BookingProposal | null = null;
  if (
    parsed.bookingProposal &&
    isValidIsoDate(parsed.bookingProposal.date?.trim() || '') &&
    isValidTimeHHMM(parsed.bookingProposal.startTime?.trim() || '')
  ) {
    const bp = parsed.bookingProposal;
    const date = bp.date!.trim();
    const startTime = bp.startTime!.trim();
    const { startIso, endIso } = addMinutesToIso(date, startTime, config.slotDurationMinutes || 30);
    bookingProposal = {
      date,
      startTime,
      startIso,
      endIso,
      customerName:
        bp.customerName?.trim().slice(0, 120) ||
        leadUpdates.customerName ||
        currentLead.customerName ||
        'Cliente WhatsApp',
      customerEmail:
        bp.customerEmail?.trim().slice(0, 160) ||
        leadUpdates.customerEmail ||
        currentLead.customerEmail ||
        '',
      serviceName:
        bp.serviceName?.trim().slice(0, 160) ||
        leadUpdates.serviceInterest ||
        currentLead.serviceInterest ||
        'Diagnóstico Gratuito',
      notes: bp.notes?.trim().slice(0, 500) || '',
    };
    toolsUsed.push('proposta_agendamento');
  }

  // Hard safety guard: NEVER allow false human handoff on normal sales, objections, or audio/text questions!
  // Allow handoff ONLY for explicit human requests, genuine complex unresolved cases (refund/duplicate charge/bug), or trained owner rules after collecting info.
  const explicitHandoffRequested =
    /\b(humano|atendente|falar com algu[eé]m|gerente|pessoa real|reclama[cç][aã]o|procon|processar|licita[cç][aã]o|120 dias|cancelar contrato|ouvidoria|estorno|cobran[cç]a duplicada|cobr[oô]u duas vezes|j[aá] tentei e n[aã]o|continua com erro|ainda n[aã]o funcionou)\b/i.test(
      customerMessage
    );
  const askedAudioOrChannel = /\b([aá]udio|voz|mensagem|texto|escrito)\b/i.test(customerMessage);
  const hasTrainedSpecialistRule = knowledge.some(
    (k) => k.active && k.title.startsWith('[Treinado]') && /especialista|humano|encaminh|transfer/i.test(k.content)
  );
  const customerProvidedEmailOrInfo = /[^\s@]+@[^\s@]+\.[^\s@]+/.test(customerMessage);
  const handoffAllowed =
    explicitHandoffRequested ||
    (hasTrainedSpecialistRule && customerProvidedEmailOrInfo && !askedAudioOrChannel);
  const handoffTriggered =
    Boolean(parsed.handoffTriggered) && handoffAllowed && !(askedAudioOrChannel && !explicitHandoffRequested);
  const handoffReason = handoffTriggered
    ? (parsed.handoffReason?.trim() || 'Caso complexo encaminhado para atendimento humano.').slice(0, 300)
    : '';
  if (handoffTriggered) toolsUsed.push('transbordo');

  // Auto-detect audio/text choice deterministically (including "não tem problema" / "nenhum" after permission question)
  let resolvedPreferredChannel: CustomerChannelPreference =
    parsed.preferredChannel === 'audio' || parsed.preferredChannel === 'text'
      ? parsed.preferredChannel
      : currentPref;
  if (!explicitHandoffRequested) {
    const wantsText =
      /\b(por\s+mensagem|prefiro\s+(mensagem|texto|ler)|s[oó]\s+(mensagem|texto)|melhor\s+(mensagem|texto)|n[aã]o\s+posso\s+ouvir|^mensagem$|^texto$)\b/i.test(
        customerMessage
      );
    const acceptsAudio =
      /\b(pode\s+mandar|por\s+[aá]udio|quero\s+.*([aá]udio|voz)|manda\s+[aá]udio|prefiro\s+([aá]udio|voz)|sem\s+problema|n[aã]o\s+tem\s+problema|nenhum\s+problema|^[aá]udio$)\b/i.test(
        customerMessage
      ) ||
      (lastAiAskedAudioPermission &&
        /^(n|nn|n[aã]o|nenhum|tranquilo|suave|pode|pode sim|claro|manda|s|ss|sim|blz|beleza)[\s!.,]*$/i.test(
          customerMessage.trim()
        ));

    if (wantsText) {
      resolvedPreferredChannel = 'text';
    } else if (acceptsAudio) {
      resolvedPreferredChannel = 'audio';
    }
  }
  if (resolvedPreferredChannel === 'audio') toolsUsed.push('modo_audio');
  else if (resolvedPreferredChannel === 'text') toolsUsed.push('modo_mensagem');

  // Contextual-only quick replies: NEVER force buttons when the model left quickReplies empty!
  const rawQuickReplies = Array.isArray(parsed.quickReplies)
    ? parsed.quickReplies
        .map((q) => String(q || '').trim().slice(0, 20))
        .filter(Boolean)
        .slice(0, 3)
    : [];
  const quickReplies = handoffTriggered ? [] : rawQuickReplies.length >= 2 ? rawQuickReplies : [];

  const learnedLesson =
    parsed.learnedLesson?.shouldSave &&
    (parsed.learnedLesson.title?.trim().length ?? 0) >= 4 &&
    (parsed.learnedLesson.content?.trim().length ?? 0) >= 12
      ? {
          title: parsed.learnedLesson.title!.trim().slice(0, 120),
          content: parsed.learnedLesson.content!.trim().slice(0, 400),
        }
      : null;
  if (learnedLesson) toolsUsed.push('aprendido');

  let finalReplyText = parsed.replyText?.trim() || config.welcomeMessage;

  // Hard anti-loop guard: NEVER allow an empty "vou te mandar o áudio" teaser without real content!
  const isEmptyAudioPromise =
    finalReplyText.length < 130 &&
    /(vou te mandar.*([aá]udio|voz)|olha s[oó] o [aá]udio|j[aá] t[oô] mandando.*([aá]udio|voz)|vou gravar.*([aá]udio|voz))/i.test(
      finalReplyText
    );
  if (isEmptyAudioPromise) {
    const topServices = knowledge
      .filter((k) => k.active && k.kind === 'service')
      .slice(0, 2);
    const serviceSummary =
      topServices.length > 0
        ? topServices.map((s) => `${s.title}${s.priceLabel ? ` (${s.priceLabel})` : ''}`).join(' e ')
        : 'Plano Start (R$ 597/mês) e Plano Profissional (R$ 1.297/mês)';
    finalReplyText = `Olha só, funciona bem simples: hoje a gente trabalha com ${serviceSummary}, tudo já configurado pra atender seus clientes no WhatsApp sem você perder nenhuma venda. Qual deles faz mais sentido pro seu momento agora?`;
  }

  const finalSpokenText = parsed.spokenReplyText?.trim() || finalReplyText;

  const customerDemandedAudio = /\b(cad[eê]|manda\s+logo|manda\s+o\s+[aá]udio|n[aã]o\s+chegou)\b/i.test(
    customerMessage
  );
  const justApprovedAudio = currentPref !== 'audio' && resolvedPreferredChannel === 'audio';
  const sendAsAudio =
    resolvedPreferredChannel === 'audio' &&
    !handoffTriggered &&
    (Boolean(parsed.sendAsAudio) ||
      justApprovedAudio ||
      customerDemandedAudio ||
      isEmptyAudioPromise ||
      finalReplyText.length >= 135);

  return {
    replyText: finalReplyText,
    spokenReplyText: finalSpokenText,
    sendAsAudio,
    quickReplies,
    learnedLesson,
    leadUpdates,
    handoffTriggered,
    handoffReason,
    bookingProposal,
    preferredChannel: resolvedPreferredChannel,
    toolsUsed,
  };
}

async function sendWhatsAppCloudMessage(
  toPhone: string,
  text: string,
  quickReplies?: string[],
  skipAltRetry = false
): Promise<{ ok: boolean; error?: string; messageId?: string; sentTo?: string }> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

  if (!token || !phoneNumberId) {
    return { ok: false, error: 'Credenciais da WhatsApp Cloud API não configuradas no servidor.' };
  }

  const sanitizedPhone = toPhone.replace(/[^\d]/g, '');
  if (sanitizedPhone.length < 10 || sanitizedPhone.length > 15) {
    return { ok: false, error: 'Número de telefone inválido para envio via WhatsApp Cloud API.' };
  }

  const validButtons = (quickReplies ?? [])
    .map((label) => label.trim().slice(0, 20))
    .filter(Boolean)
    .slice(0, 3);

  const sendToNumber = async (
    targetNumber: string
  ): Promise<{ ok: boolean; error?: string; status?: number; messageId?: string }> => {
    const payload =
      validButtons.length > 0
        ? {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: targetNumber,
            type: 'interactive',
            interactive: {
              type: 'button',
              body: { text: text.slice(0, 1024) },
              action: {
                buttons: validButtons.map((title, idx) => ({
                  type: 'reply',
                  reply: { id: `btn_${idx + 1}`, title },
                })),
              },
            },
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: targetNumber,
            type: 'text',
            text: {
              preview_url: false,
              body: text.slice(0, 4000),
            },
          };

    const res = await fetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errBody = await res.text();
      return { ok: false, status: res.status, error: `Meta Graph API (${res.status}): ${errBody.slice(0, 300)}` };
    }
    const okJson = (await res.json().catch(() => ({}))) as { messages?: Array<{ id?: string }> };
    return { ok: true, messageId: okJson.messages?.[0]?.id };
  };

  const firstTry = await sendToNumber(sanitizedPhone);
  if (firstTry.ok) {
    return { ok: true, messageId: firstTry.messageId, sentTo: sanitizedPhone };
  }

  // Auto-fix synchronous Brazil 9th digit mismatch (e.g. 55618492363 <-> 556198492363)
  if (!skipAltRetry && sanitizedPhone.startsWith('55') && (sanitizedPhone.length === 12 || sanitizedPhone.length === 13)) {
    const altPhone =
      sanitizedPhone.length === 12
        ? `${sanitizedPhone.slice(0, 4)}9${sanitizedPhone.slice(4)}`
        : sanitizedPhone[4] === '9'
          ? `${sanitizedPhone.slice(0, 4)}${sanitizedPhone.slice(5)}`
          : '';
    if (altPhone) {
      const retry = await sendToNumber(altPhone);
      if (retry.ok) return { ok: true, messageId: retry.messageId, sentTo: altPhone };
    }
  }

  return { ok: false, error: firstTry.error };
}

const TRAIN_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    coachReply: {
      type: 'string',
      description:
        'Resposta curta, natural e amigável para o dono da empresa confirmando o que você entendeu e salvou (ou tirando a dúvida dele).',
    },
    extractedRules: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: {
            type: 'string',
            description: 'Nome curto e claro do cenário ensinado (máx 80 caracteres).',
          },
          content: {
            type: 'string',
            description:
              'Instrução completa de quando aplicar e como agir (incluindo que a IA deve adaptar a fala naturalmente ao cliente).',
          },
          sampleReply: {
            type: 'string',
            description:
              'Exemplo realista de 1 a 3 frases de como a atendente responderia uma cliente no WhatsApp nesse cenário.',
          },
        },
        required: ['title', 'content', 'sampleReply'],
      },
      description:
        'Lista com 1 ou mais regras/cenários que o dono acabou de ensinar. Deixe vazio [] se ele só deu oi ou fez uma pergunta sem ensinar regra nova.',
    },
  },
  required: ['coachReply', 'extractedRules'],
};

async function runBotTrainingTurn(params: {
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  history: Array<{ role: 'owner' | 'ai'; text: string }>;
  trainerMessage: string;
}): Promise<{
  coachReply: string;
  extractedRules: Array<{ title: string; content: string; sampleReply: string }>;
}> {
  const { config, knowledge, history, trainerMessage } = params;

  const existingTrained = knowledge
    .filter((k) => k.active && k.title.startsWith('[Treinado]'))
    .slice(0, 20)
    .map((k) => `- ${k.title.replace(/^\[Treinado\]\s*/i, '')}: ${k.content.slice(0, 220)}`)
    .join('\n');

  const systemInstruction = `Você é a IA de atendimento da empresa "${config.companyName}", agora em MODO DE TREINAMENTO conversando diretamente com o DONO da empresa.

SEU PAPEL:
- O dono vai conversar com você de forma informal (mesmo com abreviações ou erros de digitação) te ensinando como atender os clientes em cenários específicos.
- Exemplo do dono: "quando o cliente relatar que não recebeu o acesso pergunta qual o email dela e explica que vai passar as informações pro especialista e já já ele vem atender".
- Sempre que o dono te ensinar uma regra, cenário, objeção, jeito de falar ou procedimento:
  1. Extraia em \`extractedRules\` uma regra super clara e bem estruturada:
     - \`title\`: nome curto do cenário (ex: "Cliente não recebeu o acesso")
     - \`content\`: explique claramente o gatilho ("Quando o cliente relatar que não recebeu o acesso...") + os passos exatos ensinados pelo dono ("perguntar qual o e-mail usado na compra, tranquilizar dizendo que vai repassar tudo pro especialista e avisar que já já ele vem atender") + nota de flexibilidade ("Adapte a fala naturalmente ao tom do cliente, sem parecer robô").
     - \`sampleReply\`: escreva 1 exemplo bem humano e natural de WhatsApp de como você responderia a uma cliente nessa situação.
  2. Em \`coachReply\`, responda de forma leve, humana e parceira confirmando que entendeu certinho, resumindo como vai agir nesse cenário (reforçando que vai adaptar a conversa naturalmente pra não parecer robô) e perguntando se ele quer ajustar algo ou ensinar outro cenário.
- Se o dono só mandar um "oi", elogio ou pergunta sem ensinar regra nova, converse normalmente e retorne \`extractedRules: []\`.

REGRAS JÁ TREINADAS ANTERIORMENTE:
${existingTrained || '(nenhuma regra personalizada treinada ainda)'}`;

  const recentHistory = history
    .slice(-10)
    .map((m) => `${m.role === 'owner' ? 'Dono' : 'IA'}: ${m.text}`)
    .join('\n');

  const promptText = `${
    recentHistory ? `CONVERSA DE TREINAMENTO:\n${recentHistory}\n\n` : ''
  }DONO: ${trainerMessage}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    input: promptText,
    system_instruction: systemInstruction,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: TRAIN_RESPONSE_SCHEMA,
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim() ?? '';
  try {
    const parsed = JSON.parse(rawText) as {
      coachReply?: string;
      extractedRules?: Array<{ title?: string; content?: string; sampleReply?: string }>;
    };

    const extractedRules = Array.isArray(parsed.extractedRules)
      ? parsed.extractedRules
          .filter((r) => r?.title?.trim() && r?.content?.trim())
          .slice(0, 3)
          .map((r) => ({
            title: r.title!.trim().slice(0, 110),
            content: r.content!.trim().slice(0, 600),
            sampleReply: (r.sampleReply || '').trim().slice(0, 400),
          }))
      : [];

    return {
      coachReply:
        parsed.coachReply?.trim() ||
        'Entendi certinho! Já anotei aqui como devo responder nesse cenário e vou adaptar o jeito de falar pra ficar bem natural.',
      extractedRules,
    };
  } catch {
    return {
      coachReply:
        rawText ||
        'Anotei sua orientação aqui! Pode me mandar mais cenários ou testar no simulador.',
      extractedRules: [],
    };
  }
}

function prepareHumanSpokenText(rawText: string): string {
  let breathCount = 0;
  const cleaned = rawText
    // Remove markdown formatting
    .replace(/[*_`~#]/g, '')
    // Convert written symbols into natural spoken Brazilian Portuguese
    .replace(/R\$\s?(\d+(?:\.\d{3})*(?:,\d{2})?)\s*\/\s*m[eê]s/gi, '$1 reais por mês')
    .replace(/R\$\s?(\d+(?:\.\d{3})*(?:,\d{2})?)/gi, '$1 reais')
    .replace(/\b(\d+)x\b/gi, '$1 vezes')
    .replace(/\b(\d{1,2})h(\d{2})\b/g, '$1 e $2')
    .replace(/\b(\d{1,2})h\b/g, '$1 horas')
    .replace(/https?:\/\/\S+/g, 'o link que eu te mandei')
    // Soften overly formal words without breaking natural Portuguese
    .replace(/\bpara\s+o\b/gi, 'pro')
    .replace(/\bpara\s+a\b/gi, 'pra')
    .replace(/\bestá\b/gi, 'tá')
    .replace(/\bestou\b/gi, 'tô')
    // Remove emojis and list bullets so speech stays 100% conversational
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\n{2,}/g, '... ')
    .replace(/\n/g, ', ')
    // Tone down excessive exclamation marks which make TTS sound overly theatrical/announcer-like
    .replace(/!{2,}/g, '!')
    // Allow at most 1 natural <breath> so it never sounds artificial
    .replace(/<breath>/gi, () => {
      breathCount += 1;
      return breathCount <= 1 ? '<breath>' : '...';
    })
    .replace(/\s{2,}/g, ' ')
    .trim();

  return cleaned.slice(0, 380);
}

function selectHumanVoiceForAttendant(attendant: {
  name: string;
  firstName: string;
  gender: 'f' | 'm';
}): { voice: string; style: string } {
  let hash = 0;
  for (let i = 0; i < attendant.name.length; i++) {
    hash = (hash * 31 + attendant.name.charCodeAt(i)) >>> 0;
  }

  // Strictly male Brazilian specialist voices
  const maleVoices = ['Puck', 'Fenrir', 'Charon', 'Orus'];
  const voice = maleVoices[hash % maleVoices.length];
  return {
    voice,
    style:
      'Native Brazilian Portuguese man in his late 20s from Sao Paulo recording a casual, friendly, confident WhatsApp voice message on his smartphone. Relaxed everyday conversational delivery, warm down-to-earth tone, close microphone intimacy, natural micro-pauses while thinking, unscripted human cadence, everyday natural pace. Speak strictly with an authentic native Brazilian Portuguese accent. Never sound like an announcer, narrator, IVR, or AI.',
  };
}

async function generateHumanVoiceAudio(
  rawText: string,
  attendant: { name: string; firstName: string; gender: 'f' | 'm'; role: string }
): Promise<{ audioBase64: string; mimeType: string; voiceUsed: string }> {
  const spokenText = prepareHumanSpokenText(rawText);
  if (!spokenText) {
    throw new Error('Texto vazio para geração de áudio.');
  }

  const { voice, style } = selectHumanVoiceForAttendant(attendant);

  // Low-latency native pt-BR voice model (gemini-3.8-flash-lite-tts) FIRST so voice notes arrive in ~1s without stalling!
  const cleanLiteText = spokenText
    .replace(/<breath>/gi, '...')
    .replace(/<laugh>/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: cleanLiteText,
        annotations: [
          {
            type: 'speech_metadata',
            style,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'pt-BR',
          voice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('Não foi possível gerar o áudio da resposta.');
  }

  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
    voiceUsed: voice,
  };
}

async function transcribeHumanAudio(audioBase64: string, mimeType: string): Promise<string> {
  const safeMime = mimeType.split(';')[0].trim().toLowerCase();
  const allowed = new Set([
    'audio/webm',
    'audio/wav',
    'audio/mpeg',
    'audio/mp3',
    'audio/ogg',
    'audio/mp4',
    'audio/m4a',
    'audio/aac',
    'audio/flac',
  ]);
  const normalizedMime = allowed.has(safeMime) ? safeMime : 'audio/webm';

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: audioBase64,
        mime_type: normalizedMime,
      },
      {
        type: 'text',
        text: 'Transcreva fielmente este áudio em português do Brasil, preservando gírias, pausas naturais e a intenção real do cliente. Retorne apenas o texto transcrito sem comentários adicionais.',
      },
    ],
    store: false,
  });

  const transcript = (interaction.output_text ?? '').trim();
  if (!transcript) {
    throw new Error('Não foi possível entender o áudio gravado. Tente falar um pouco mais perto do microfone.');
  }
  return transcript;
}

async function downloadWhatsAppMediaAsBase64(
  mediaId: string
): Promise<{ base64: string; mimeType: string } | null> {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!token || !mediaId) return null;

  const metaRes = await fetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(mediaId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!metaRes.ok) return null;

  const meta = (await metaRes.json()) as { url?: string; mime_type?: string };
  if (!meta.url || !meta.url.startsWith('https://')) return null;

  const fileRes = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!fileRes.ok) return null;

  const arrayBuf = await fileRes.arrayBuffer();
  if (arrayBuf.byteLength > 8 * 1024 * 1024) return null;
  return {
    base64: Buffer.from(arrayBuf).toString('base64'),
    mimeType: meta.mime_type || 'audio/ogg',
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    express.json({
      limit: '12mb',
      verify: (req, _res, buf) => {
        (req as AuthenticatedRequest).rawBody = buf;
      },
    })
  );

  // =========================================================================
  // 1. Official WhatsApp Business Cloud API (Meta) Webhook
  // =========================================================================

  app.get('/api/whatsapp/webhook', (req: Request, res: Response) => {
    const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
    const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
    const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';
    const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim() ?? '';

    if (!expectedToken) {
      res.status(503).send('WHATSAPP_VERIFY_TOKEN not configured');
      return;
    }

    const tokenBuf = Buffer.from(token);
    const expectedBuf = Buffer.from(expectedToken);
    const isValid =
      mode === 'subscribe' &&
      tokenBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(tokenBuf, expectedBuf);

    if (isValid) {
      res.status(200).type('text/plain').send(challenge);
      return;
    }
    res.sendStatus(403);
  });

  app.post('/api/whatsapp/webhook', async (req: AuthenticatedRequest, res: Response) => {
    const appSecret = process.env.WHATSAPP_APP_SECRET?.trim();
    if (appSecret) {
      const signature = req.headers['x-hub-signature-256'];
      if (typeof signature !== 'string' || !req.rawBody) {
        res.sendStatus(401);
        return;
      }
      const expectedSig =
        'sha256=' + crypto.createHmac('sha256', appSecret).update(req.rawBody).digest('hex');
      const sigBuf = Buffer.from(signature);
      const expBuf = Buffer.from(expectedSig);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        res.sendStatus(401);
        return;
      }
    }

    const body = req.body as {
      object?: string;
      entry?: Array<{
        changes?: Array<{
          value?: {
            contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
            statuses?: Array<{
              id?: string;
              status?: string;
              recipient_id?: string;
              errors?: Array<{ code?: number; title?: string; message?: string; error_data?: { details?: string } }>;
            }>;
            messages?: Array<{
              id?: string;
              from?: string;
              type?: string;
              text?: { body?: string };
              audio?: { id?: string; mime_type?: string };
              interactive?: {
                type?: string;
                button_reply?: { id?: string; title?: string };
                list_reply?: { id?: string; title?: string };
              };
            }>;
          };
        }>;
      }>;
    };

    if (body.object !== 'whatsapp_business_account') {
      res.sendStatus(404);
      return;
    }

    res.sendStatus(200);

    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        const contacts = value?.contacts ?? [];
        const statuses = value?.statuses ?? [];
        const messages = value?.messages ?? [];

        // Track async delivery statuses from Meta & auto-retry Brazil 9th-digit delivery failures!
        for (const st of statuses) {
          if (st.status === 'failed') {
            const errInfo = (st.errors ?? [])
              .map((e) => `#${e.code ?? '?'} ${e.title ?? ''} ${e.error_data?.details ?? e.message ?? ''}`.trim())
              .join(' | ');
            console.error(
              `[WhatsApp Delivery FAILED] para=${st.recipient_id ?? '?'} id=${st.id ?? '?'} erro=${errInfo || 'desconhecido'}`
            );

            const sentRecord = st.id ? recentSentByWamid.get(st.id) : undefined;
            if (sentRecord && !sentRecord.alreadyRetried) {
              const p = sentRecord.toPhone.replace(/[^\d]/g, '');
              if (p.startsWith('55') && (p.length === 12 || p.length === 13)) {
                const altPhone =
                  p.length === 12
                    ? `${p.slice(0, 4)}9${p.slice(4)}`
                    : p[4] === '9'
                      ? `${p.slice(0, 4)}${p.slice(5)}`
                      : '';
                if (altPhone) {
                  sentRecord.alreadyRetried = true;
                  console.log(`[WhatsApp Delivery RETRY] Reenviando com formato alternativo BR: ${altPhone}`);
                  const retryRes = await sendWhatsAppCloudMessage(
                    altPhone,
                    sentRecord.text,
                    sentRecord.quickReplies,
                    true
                  );
                  if (retryRes.ok) {
                    console.log(`[WhatsApp Delivery RETRY] Reenvio aceito pela Meta para ${altPhone}`);
                  } else {
                    console.error(`[WhatsApp Delivery RETRY] Falha no reenvio para ${altPhone}:`, retryRes.error);
                  }
                }
              }
            }
          } else if (st.status === 'delivered') {
            console.log(`[WhatsApp Delivery OK] Entregue no WhatsApp de ${st.recipient_id ?? '?'}`);
          }
        }

        for (const msg of messages) {
          if (!msg.from) continue;

          // Always respond 24/7 using the synced workspace config, or fall back cleanly after cold starts
          const runtime = latestWebhookOwnerRuntime ?? DEFAULT_WEBHOOK_RUNTIME;

          const fromPhone = msg.from.slice(0, 40);
          const contactName =
            contacts.find((c) => c.wa_id === msg.from)?.profile?.name?.slice(0, 120) ||
            `Cliente ${fromPhone.slice(-4)}`;

          let customerText = '';
          if (msg.type === 'text' && msg.text?.body) {
            customerText = msg.text.body.trim().slice(0, 4000);
          } else if (msg.type === 'interactive') {
            customerText = (
              msg.interactive?.button_reply?.title ||
              msg.interactive?.list_reply?.title ||
              ''
            )
              .trim()
              .slice(0, 4000);
          } else if (msg.type === 'audio' && msg.audio?.id) {
            try {
              const media = await downloadWhatsAppMediaAsBase64(msg.audio.id);
              if (media) {
                customerText = await transcribeHumanAudio(media.base64, media.mimeType);
              }
            } catch (audioErr) {
              console.error('[WhatsApp Webhook] Erro ao transcrever áudio recebido:', audioErr);
            }
          }

          if (!customerText) continue;

          console.log(`[WhatsApp Webhook] Mensagem recebida de ${fromPhone} (${contactName}): "${customerText.slice(0, 80)}"`);

          try {
            const attendant = getAttendantForConversation(fromPhone);
            const prevHistory = whatsappSessionHistory.get(fromPhone) ?? [];
            const prevPref = whatsappSessionPref.get(fromPhone) ?? 'undecided';

            const botRes = await runBotTurn({
              ownerUid: runtime.ownerUid,
              config: runtime.config,
              knowledge: runtime.knowledge,
              history: prevHistory,
              customerMessage: customerText,
              currentLead: { customerName: contactName },
              calendarToken: runtime.calendarToken ?? null,
              attendant,
              preferredChannel: prevPref,
            });

            const updatedHistory = [
              ...prevHistory,
              { sender: 'customer' as const, text: customerText },
              { sender: 'ai' as const, text: botRes.replyText },
            ].slice(-10);
            whatsappSessionHistory.set(fromPhone, updatedHistory);
            whatsappSessionPref.set(fromPhone, botRes.preferredChannel);

            const formattedReply = `*${attendant.name} - Especialista:*\n${botRes.replyText}`;
            const sendResult = await sendWhatsAppCloudMessage(
              fromPhone,
              formattedReply,
              botRes.quickReplies
            );

            if (sendResult.ok) {
              if (sendResult.messageId) {
                if (recentSentByWamid.size > 200) recentSentByWamid.clear();
                recentSentByWamid.set(sendResult.messageId, {
                  toPhone: sendResult.sentTo || fromPhone,
                  text: formattedReply,
                  quickReplies: botRes.quickReplies,
                  alreadyRetried: false,
                });
              }
              console.log(
                `[WhatsApp Webhook] Resposta aceita pela Meta para ${sendResult.sentTo || fromPhone} (id=${sendResult.messageId || '?'})`
              );
            } else {
              console.error(`[WhatsApp Webhook] Falha ao enviar para ${fromPhone}:`, sendResult.error);
            }

            const eventItem: IncomingWebhookEvent = {
              id: msg.id || crypto.randomUUID(),
              fromPhone,
              customerName: botRes.leadUpdates.customerName || contactName,
              customerText,
              aiReplyText: botRes.replyText,
              handoffTriggered: botRes.handoffTriggered,
              handoffReason: botRes.handoffReason,
              leadUpdates: botRes.leadUpdates,
              bookingProposal: botRes.bookingProposal,
              receivedAtIso: new Date().toISOString(),
            };

            if (latestWebhookOwnerRuntime) {
              const ownerUid = latestWebhookOwnerRuntime.ownerUid;
              const queue = incomingWebhookQueues.get(ownerUid) ?? [];
              queue.push(eventItem);
              if (queue.length > 100) queue.shift();
              incomingWebhookQueues.set(ownerUid, queue);
            } else {
              unclaimedWebhookQueue.push(eventItem);
              if (unclaimedWebhookQueue.length > 100) unclaimedWebhookQueue.shift();
            }
          } catch (err) {
            console.error('[WhatsApp Webhook] Erro ao processar mensagem:', err);
          }
        }
      }
    }
  });

  // =========================================================================
  // 2. Authenticated Bot, WhatsApp Cloud API & Calendar Proxy Routes
  // =========================================================================

  app.get('/api/whatsapp/status', verifyFirebaseIdToken, (req: AuthenticatedRequest, res: Response) => {
    const baseUrl = (
      process.env.APP_URL ||
      `${req.protocol}://${req.get('host')}`
    ).replace(/\/+$/, '');

    const configured = {
      accessToken: Boolean(process.env.WHATSAPP_ACCESS_TOKEN?.trim()),
      phoneNumberId: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()),
      verifyToken: Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim()),
      appSecret: Boolean(process.env.WHATSAPP_APP_SECRET?.trim()),
    };

    res.json({
      webhookUrl: `${baseUrl}/api/whatsapp/webhook`,
      configured,
      readyForLive: configured.accessToken && configured.phoneNumberId && configured.verifyToken,
    });
  });

  app.post(
    '/api/whatsapp/sync-config',
    verifyFirebaseIdToken,
    (req: AuthenticatedRequest, res: Response) => {
      const { config, knowledge } = req.body as {
        config?: WorkspaceConfig;
        knowledge?: KnowledgeItem[];
      };

      if (!config || typeof config.companyName !== 'string' || !Array.isArray(knowledge)) {
        res.status(400).json({ error: 'Configuração inválida.' });
        return;
      }

      latestWebhookOwnerRuntime = {
        ownerUid: req.authUid!,
        config,
        knowledge: knowledge.slice(0, 100),
        calendarToken: extractCalendarBearer(req) ?? undefined,
      };

      res.json({ synced: true });
    }
  );

  app.get(
    '/api/whatsapp/incoming',
    verifyFirebaseIdToken,
    (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUid!;
      const owned = incomingWebhookQueues.get(uid) ?? [];
      incomingWebhookQueues.set(uid, []);
      const unclaimed = unclaimedWebhookQueue.splice(0, unclaimedWebhookQueue.length);
      res.json({ events: [...unclaimed, ...owned] });
    }
  );

  app.post(
    '/api/whatsapp/send',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const { toPhone, text } = req.body as { toPhone?: string; text?: string };
      if (typeof toPhone !== 'string' || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Telefone e texto são obrigatórios.' });
        return;
      }

      const result = await sendWhatsAppCloudMessage(toPhone, text.trim());
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ sent: true });
    }
  );

  app.post(
    '/api/bot/respond',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!process.env.GEMINI_API_KEY) {
          res.status(500).json({
            error: 'Chave da API Gemini não configurada no servidor (Settings > Secrets).',
          });
          return;
        }

        const { config, knowledge, history, customerMessage, currentLead, attendant, preferredChannel } =
          req.body as {
            config?: WorkspaceConfig;
            knowledge?: KnowledgeItem[];
            history?: Array<{ sender: 'customer' | 'ai' | 'human' | 'system'; text: string }>;
            customerMessage?: string;
            currentLead?: LeadExtraction;
            attendant?: { name?: string; firstName?: string; gender?: 'f' | 'm'; role?: string };
            preferredChannel?: CustomerChannelPreference;
          };

        if (
          !config ||
          typeof customerMessage !== 'string' ||
          !customerMessage.trim() ||
          customerMessage.length > 4000
        ) {
          res.status(400).json({ error: 'Mensagem ou configuração da empresa inválida.' });
          return;
        }

        const safeAttendant =
          attendant &&
          typeof attendant.name === 'string' &&
          attendant.name.trim() &&
          typeof attendant.firstName === 'string' &&
          attendant.firstName.trim()
            ? {
                name: attendant.name.trim().slice(0, 80),
                firstName: attendant.firstName.trim().slice(0, 40),
                gender: (attendant.gender === 'm' ? 'm' : 'f') as 'f' | 'm',
                role:
                  typeof attendant.role === 'string' && attendant.role.trim()
                    ? attendant.role.trim().slice(0, 80)
                    : 'Consultor Comercial',
              }
            : getAttendantForConversation(req.authUid!);

        const safePreferredChannel: CustomerChannelPreference =
          preferredChannel === 'audio' || preferredChannel === 'text'
            ? preferredChannel
            : 'undecided';

        const calendarToken = extractCalendarBearer(req);
        const result = await runBotTurn({
          ownerUid: req.authUid!,
          config,
          knowledge: Array.isArray(knowledge) ? knowledge.slice(0, 100) : [],
          history: Array.isArray(history) ? history : [],
          customerMessage: customerMessage.trim(),
          currentLead: currentLead ?? {},
          calendarToken,
          attendant: safeAttendant,
          preferredChannel: safePreferredChannel,
        });

        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro interno ao gerar resposta com IA.';
        console.error('Erro em /api/bot/respond:', err);
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/bot/train',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!process.env.GEMINI_API_KEY) {
          res.status(500).json({
            error: 'Chave da API Gemini não configurada no servidor (Settings > Secrets).',
          });
          return;
        }

        const { config, knowledge, history, trainerMessage } = req.body as {
          config?: WorkspaceConfig;
          knowledge?: KnowledgeItem[];
          history?: Array<{ role: 'owner' | 'ai'; text: string }>;
          trainerMessage?: string;
        };

        if (
          !config ||
          typeof trainerMessage !== 'string' ||
          !trainerMessage.trim() ||
          trainerMessage.length > 4000
        ) {
          res.status(400).json({ error: 'Instrução de treinamento ou configuração inválida.' });
          return;
        }

        const result = await runBotTrainingTurn({
          config,
          knowledge: Array.isArray(knowledge) ? knowledge.slice(0, 100) : [],
          history: Array.isArray(history) ? history : [],
          trainerMessage: trainerMessage.trim(),
        });

        res.json(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao processar treinamento da IA.';
        console.error('Erro em /api/bot/train:', err);
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/bot/tts',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!process.env.GEMINI_API_KEY) {
          res.status(500).json({
            error: 'Chave da API Gemini não configurada no servidor (Settings > Secrets).',
          });
          return;
        }

        const { text, attendant } = req.body as {
          text?: string;
          attendant?: { name?: string; firstName?: string; gender?: 'f' | 'm'; role?: string };
        };

        if (typeof text !== 'string' || !text.trim() || text.length > 4000) {
          res.status(400).json({ error: 'Texto inválido para gerar áudio.' });
          return;
        }

        const safeAttendant =
          attendant &&
          typeof attendant.name === 'string' &&
          attendant.name.trim() &&
          typeof attendant.firstName === 'string' &&
          attendant.firstName.trim()
            ? {
                name: attendant.name.trim().slice(0, 80),
                firstName: attendant.firstName.trim().slice(0, 40),
                gender: (attendant.gender === 'm' ? 'm' : 'f') as 'f' | 'm',
                role:
                  typeof attendant.role === 'string' && attendant.role.trim()
                    ? attendant.role.trim().slice(0, 80)
                    : 'Consultor Comercial',
              }
            : getAttendantForConversation(req.authUid!);

        const audioResult = await generateHumanVoiceAudio(text, safeAttendant);
        res.json(audioResult);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao gerar voz humana.';
        console.error('Erro em /api/bot/tts:', err);
        res.status(500).json({ error: message });
      }
    }
  );

  app.post(
    '/api/bot/transcribe',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        if (!process.env.GEMINI_API_KEY) {
          res.status(500).json({
            error: 'Chave da API Gemini não configurada no servidor (Settings > Secrets).',
          });
          return;
        }

        const { audioBase64, mimeType } = req.body as {
          audioBase64?: string;
          mimeType?: string;
        };

        if (
          typeof audioBase64 !== 'string' ||
          !audioBase64.trim() ||
          audioBase64.length > 11_000_000
        ) {
          res.status(400).json({ error: 'Áudio inválido ou grande demais (máximo 8 MB).' });
          return;
        }

        const safeMime =
          typeof mimeType === 'string' && mimeType.toLowerCase().startsWith('audio/')
            ? mimeType
            : 'audio/webm';

        const transcript = await transcribeHumanAudio(audioBase64.trim(), safeMime);
        res.json({ transcript });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Erro ao transcrever áudio.';
        console.error('Erro em /api/bot/transcribe:', err);
        res.status(500).json({ error: message });
      }
    }
  );

  // =========================================================================
  // 3. Google Calendar API v3 Proxy Routes (Client-side OAuth Bearer token)
  // =========================================================================

  app.get(
    '/api/calendar/events',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const token = extractCalendarBearer(req);
      if (!token) {
        res.status(401).json({ error: 'Token do Google Calendar ausente. Faça login novamente.' });
        return;
      }

      try {
        const timeMin = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
        const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
        url.searchParams.set('timeMin', timeMin);
        url.searchParams.set('singleEvents', 'true');
        url.searchParams.set('orderBy', 'startTime');
        url.searchParams.set('maxResults', '30');

        const gRes = await fetch(url.toString(), {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (gRes.status === 401) {
          res.status(401).json({ error: 'Permissão do Google Calendar expirada. Reconecte sua conta.' });
          return;
        }

        if (!gRes.ok) {
          const text = await gRes.text();
          res.status(gRes.status).json({ error: `Erro ao consultar Google Calendar: ${text.slice(0, 200)}` });
          return;
        }

        const data = (await gRes.json()) as { items?: unknown[] };
        res.json({ events: data.items ?? [] });
      } catch {
        res.status(502).json({ error: 'Falha de comunicação com o Google Calendar.' });
      }
    }
  );

  app.post(
    '/api/calendar/availability',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const token = extractCalendarBearer(req);
      if (!token) {
        res.status(401).json({ error: 'Token do Google Calendar ausente.' });
        return;
      }

      const { date, workStartHour, workEndHour, slotDurationMinutes } = req.body as {
        date?: string;
        workStartHour?: number;
        workEndHour?: number;
        slotDurationMinutes?: number;
      };

      const targetDate = typeof date === 'string' && isValidIsoDate(date) ? date : getBrazilDateString();

      try {
        const result = await fetchCalendarAvailability({
          calendarToken: token,
          date: targetDate,
          workStartHour: Number(workStartHour) || 9,
          workEndHour: Number(workEndHour) || 18,
          slotDurationMinutes: Number(slotDurationMinutes) || 30,
        });

        if (result.statusCode !== 200) {
          res.status(result.statusCode).json({ error: result.error || 'Erro ao checar agenda.' });
          return;
        }

        res.json({ date: targetDate, slots: result.slots, busyCount: result.busyCount });
      } catch {
        res.status(502).json({ error: 'Erro ao consultar disponibilidade.' });
      }
    }
  );

  app.post(
    '/api/calendar/events',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const token = extractCalendarBearer(req);
      if (!token) {
        res.status(401).json({ error: 'Token do Google Calendar ausente.' });
        return;
      }

      const { summary, description, startIso, endIso, attendeeEmail } = req.body as {
        summary?: string;
        description?: string;
        startIso?: string;
        endIso?: string;
        attendeeEmail?: string;
      };

      if (
        typeof summary !== 'string' ||
        !summary.trim() ||
        typeof startIso !== 'string' ||
        typeof endIso !== 'string' ||
        Number.isNaN(Date.parse(startIso)) ||
        Number.isNaN(Date.parse(endIso))
      ) {
        res.status(400).json({ error: 'Título e datas de início/fim válidos são obrigatórios.' });
        return;
      }

      const eventPayload: Record<string, unknown> = {
        summary: summary.trim().slice(0, 200),
        description: typeof description === 'string' ? description.trim().slice(0, 1500) : '',
        start: { dateTime: startIso, timeZone: BRAZIL_TZ },
        end: { dateTime: endIso, timeZone: BRAZIL_TZ },
      };

      if (
        typeof attendeeEmail === 'string' &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(attendeeEmail.trim())
      ) {
        eventPayload.attendees = [{ email: attendeeEmail.trim() }];
      }

      try {
        const gRes = await fetch(
          'https://www.googleapis.com/calendar/v3/calendars/primary/events?sendUpdates=all',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(eventPayload),
          }
        );

        if (gRes.status === 401) {
          res.status(401).json({ error: 'Sessão do Google Calendar expirada. Faça login novamente.' });
          return;
        }

        if (!gRes.ok) {
          const text = await gRes.text();
          res.status(gRes.status).json({ error: `Erro ao criar evento: ${text.slice(0, 200)}` });
          return;
        }

        // Invalidate availability cache for this user after creating an event
        for (const key of availabilityCache.keys()) {
          if (key.startsWith(`${req.authUid}:`)) availabilityCache.delete(key);
        }

        const created = await gRes.json();
        res.status(201).json({ event: created });
      } catch {
        res.status(502).json({ error: 'Falha ao criar evento no Google Calendar.' });
      }
    }
  );

  app.delete(
    '/api/calendar/events/:eventId',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const token = extractCalendarBearer(req);
      if (!token) {
        res.status(401).json({ error: 'Token do Google Calendar ausente.' });
        return;
      }

      const eventId = String(req.params.eventId || '').trim();
      if (!/^[a-zA-Z0-9_@.-]{1,200}$/.test(eventId)) {
        res.status(400).json({ error: 'ID do evento inválido.' });
        return;
      }

      try {
        const gRes = await fetch(
          `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        if (gRes.status === 401) {
          res.status(401).json({ error: 'Sessão do Google Calendar expirada.' });
          return;
        }

        if (!gRes.ok && gRes.status !== 404 && gRes.status !== 410) {
          const text = await gRes.text();
          res.status(gRes.status).json({ error: `Erro ao cancelar evento: ${text.slice(0, 200)}` });
          return;
        }

        for (const key of availabilityCache.keys()) {
          if (key.startsWith(`${req.authUid}:`)) availabilityCache.delete(key);
        }

        res.json({ deleted: true });
      } catch {
        res.status(502).json({ error: 'Falha ao cancelar evento no Google Calendar.' });
      }
    }
  );

  // =========================================================================
  // 3.5. Mercado Pago Billing Routes (Pix, Recurring Card & One-time Checkout)
  // =========================================================================

  const ALLOWED_BILLING_PERIODS = new Set([15, 30, 90, 365]);
  const SUPER_ADMIN_SERVER_EMAIL = 'alexalvesbarbosaadd@gmail.com';

  function getBaseAppUrl(req: Request): string {
    const raw = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).trim();
    return raw.replace(/\/+$/, '');
  }

  function parseExternalRef(ref: string | undefined | null): {
    tenantId: string;
    periodDays: number;
    uid: string;
    orderId: string;
  } | null {
    if (!ref || typeof ref !== 'string') return null;
    const parts = ref.split('|');
    if (parts.length < 5 || parts[0] !== 'az') return null;
    const periodDays = Number(parts[2]);
    if (!ALLOWED_BILLING_PERIODS.has(periodDays)) return null;
    return {
      tenantId: parts[1],
      periodDays,
      uid: parts[3],
      orderId: parts[4],
    };
  }

  app.get(
    '/api/billing/config-status',
    verifyFirebaseIdToken,
    (_req: AuthenticatedRequest, res: Response) => {
      res.json({
        configured: Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN?.trim()),
      });
    }
  );

  app.post(
    '/api/billing/checkout',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
      if (!mpToken) {
        res.status(503).json({
          error:
            'Mercado Pago ainda não configurado no servidor. Adicione a variável MERCADOPAGO_ACCESS_TOKEN nas configurações do servidor.',
        });
        return;
      }

      const { tenantId, periodDays, method, amount, planTitle, payerEmail, payerName } = req.body as {
        tenantId?: string;
        periodDays?: number;
        method?: 'pix' | 'card_recurring' | 'card_once';
        amount?: number;
        planTitle?: string;
        payerEmail?: string;
        payerName?: string;
      };

      const safeTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(safeTenantId)) {
        res.status(400).json({ error: 'Identificador da empresa inválido.' });
        return;
      }

      const safePeriod = Number(periodDays);
      if (!ALLOWED_BILLING_PERIODS.has(safePeriod)) {
        res.status(400).json({ error: 'Período de plano inválido (use 15, 30, 90 ou 365 dias).' });
        return;
      }

      if (method !== 'pix' && method !== 'card_recurring' && method !== 'card_once') {
        res.status(400).json({ error: 'Forma de pagamento inválida.' });
        return;
      }

      if (method === 'card_recurring' && safePeriod !== 30) {
        res.status(400).json({ error: 'Assinatura recorrente no cartão está disponível apenas no plano de 30 dias.' });
        return;
      }

      const safeAmount = Math.round(Number(amount) * 100) / 100;
      if (!Number.isFinite(safeAmount) || safeAmount < 1 || safeAmount > 100_000) {
        res.status(400).json({ error: 'Valor do plano inválido.' });
        return;
      }

      const safeEmail =
        typeof payerEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail.trim())
          ? payerEmail.trim()
          : req.authEmail || 'cliente@atendezap.com.br';
      const safeName =
        typeof payerName === 'string' && payerName.trim() ? payerName.trim().slice(0, 80) : 'Cliente AtendeZap';
      const safeTitle =
        typeof planTitle === 'string' && planTitle.trim()
          ? planTitle.trim().slice(0, 120)
          : `AtendeZap - Plano ${safePeriod} dias`;

      const orderId = `ord_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const externalReference = `az|${safeTenantId}|${safePeriod}|${req.authUid!}|${orderId}`;
      const baseUrl = getBaseAppUrl(req);

      try {
        if (method === 'pix') {
          const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
          const mpRes = await fetch('https://api.mercadopago.com/v1/payments', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${mpToken}`,
              'Content-Type': 'application/json',
              'X-Idempotency-Key': orderId,
            },
            body: JSON.stringify({
              transaction_amount: safeAmount,
              description: safeTitle,
              payment_method_id: 'pix',
              external_reference: externalReference,
              date_of_expiration: expiresAt,
              payer: {
                email: safeEmail,
                first_name: safeName.split(' ')[0] || 'Cliente',
              },
            }),
          });

          const mpData = (await mpRes.json().catch(() => ({}))) as {
            id?: number | string;
            status?: string;
            message?: string;
            point_of_interaction?: {
              transaction_data?: {
                qr_code?: string;
                qr_code_base64?: string;
                ticket_url?: string;
              };
            };
          };

          if (!mpRes.ok || !mpData.id) {
            res.status(502).json({
              error: mpData.message || `Mercado Pago recusou a criação do Pix (${mpRes.status}).`,
            });
            return;
          }

          const txData = mpData.point_of_interaction?.transaction_data;
          res.json({
            orderId,
            method: 'pix',
            periodDays: safePeriod,
            amount: safeAmount,
            externalReference,
            status: mpData.status || 'pending',
            mpPaymentId: String(mpData.id),
            qrCode: txData?.qr_code || '',
            qrCodeBase64: txData?.qr_code_base64 || '',
            ticketUrl: txData?.ticket_url || '',
            expiresAt,
          });
          return;
        }

        if (method === 'card_recurring') {
          const mpRes = await fetch('https://api.mercadopago.com/preapproval', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${mpToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              reason: `${safeTitle} (Recorrente Mensal)`,
              external_reference: externalReference,
              payer_email: safeEmail,
              auto_recurring: {
                frequency: 1,
                frequency_type: 'months',
                transaction_amount: safeAmount,
                currency_id: 'BRL',
              },
              back_url: `${baseUrl}/?billing_return=recurring&ref=${encodeURIComponent(externalReference)}`,
              status: 'pending',
            }),
          });

          const mpData = (await mpRes.json().catch(() => ({}))) as {
            id?: string;
            init_point?: string;
            status?: string;
            message?: string;
          };

          if (!mpRes.ok || !mpData.id || !mpData.init_point) {
            res.status(502).json({
              error: mpData.message || `Erro ao iniciar assinatura recorrente (${mpRes.status}).`,
            });
            return;
          }

          res.json({
            orderId,
            method: 'card_recurring',
            periodDays: 30,
            amount: safeAmount,
            externalReference,
            status: mpData.status || 'pending',
            mpPreapprovalId: mpData.id,
            checkoutUrl: mpData.init_point,
          });
          return;
        }

        // method === 'card_once' (Mercado Pago Checkout Pro)
        const returnUrl = `${baseUrl}/?billing_return=card&ref=${encodeURIComponent(externalReference)}`;
        const mpRes = await fetch('https://api.mercadopago.com/checkout/preferences', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${mpToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            items: [
              {
                title: safeTitle,
                quantity: 1,
                unit_price: safeAmount,
                currency_id: 'BRL',
              },
            ],
            payer: {
              email: safeEmail,
              name: safeName,
            },
            external_reference: externalReference,
            payment_methods: {
              excluded_payment_types: [{ id: 'ticket' }],
            },
            back_urls: {
              success: returnUrl,
              pending: returnUrl,
              failure: returnUrl,
            },
            auto_return: 'approved',
          }),
        });

        const mpData = (await mpRes.json().catch(() => ({}))) as {
          id?: string;
          init_point?: string;
          message?: string;
        };

        if (!mpRes.ok || !mpData.init_point) {
          res.status(502).json({
            error: mpData.message || `Erro ao gerar checkout do cartão (${mpRes.status}).`,
          });
          return;
        }

        res.json({
          orderId,
          method: 'card_once',
          periodDays: safePeriod,
          amount: safeAmount,
          externalReference,
          status: 'pending',
          checkoutUrl: mpData.init_point,
        });
      } catch (err) {
        console.error('[Billing] Erro ao criar checkout Mercado Pago:', err);
        res.status(502).json({ error: 'Falha de comunicação com o Mercado Pago.' });
      }
    }
  );

  app.get(
    '/api/billing/status',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
      if (!mpToken) {
        res.status(503).json({ error: 'MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.' });
        return;
      }

      const method = typeof req.query.method === 'string' ? req.query.method.trim() : 'pix';
      const paymentId = typeof req.query.paymentId === 'string' ? req.query.paymentId.trim() : '';
      const preapprovalId =
        typeof req.query.preapprovalId === 'string' ? req.query.preapprovalId.trim() : '';
      const externalReference =
        typeof req.query.externalReference === 'string' ? req.query.externalReference.trim() : '';
      const tenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : '';

      const isSuperAdmin = req.authEmail === SUPER_ADMIN_SERVER_EMAIL;

      try {
        if (method === 'card_recurring' && preapprovalId) {
          if (!/^[a-zA-Z0-9_-]{4,128}$/.test(preapprovalId)) {
            res.status(400).json({ error: 'ID de assinatura inválido.' });
            return;
          }
          const mpRes = await fetch(
            `https://api.mercadopago.com/preapproval/${encodeURIComponent(preapprovalId)}`,
            { headers: { Authorization: `Bearer ${mpToken}` } }
          );
          if (!mpRes.ok) {
            res.status(502).json({ error: 'Não foi possível consultar a assinatura no Mercado Pago.' });
            return;
          }
          const data = (await mpRes.json()) as {
            id?: string;
            status?: string;
            external_reference?: string;
            auto_recurring?: { transaction_amount?: number };
          };
          const parsed = parseExternalRef(data.external_reference);
          if (
            !parsed ||
            (tenantId && parsed.tenantId !== tenantId) ||
            (!isSuperAdmin && parsed.uid !== req.authUid)
          ) {
            res.status(403).json({ error: 'Assinatura não pertence a esta conta.' });
            return;
          }
          res.json({
            approved: data.status === 'authorized',
            status: data.status || 'pending',
            mpPaymentId: data.id || preapprovalId,
            mpSubscriptionId: data.id || preapprovalId,
            periodDays: parsed.periodDays,
            amount: Number(data.auto_recurring?.transaction_amount || 0),
          });
          return;
        }

        if (paymentId) {
          if (!/^\d{4,32}$/.test(paymentId)) {
            res.status(400).json({ error: 'ID de pagamento inválido.' });
            return;
          }
          const mpRes = await fetch(
            `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`,
            { headers: { Authorization: `Bearer ${mpToken}` } }
          );
          if (!mpRes.ok) {
            res.status(502).json({ error: 'Não foi possível consultar o pagamento no Mercado Pago.' });
            return;
          }
          const data = (await mpRes.json()) as {
            id?: number | string;
            status?: string;
            external_reference?: string;
            transaction_amount?: number;
          };
          const parsed = parseExternalRef(data.external_reference);
          if (
            !parsed ||
            (tenantId && parsed.tenantId !== tenantId) ||
            (!isSuperAdmin && parsed.uid !== req.authUid)
          ) {
            res.status(403).json({ error: 'Pagamento não pertence a esta conta.' });
            return;
          }
          res.json({
            approved: data.status === 'approved',
            status: data.status || 'pending',
            mpPaymentId: String(data.id || paymentId),
            mpSubscriptionId: '',
            periodDays: parsed.periodDays,
            amount: Number(data.transaction_amount || 0),
          });
          return;
        }

        if (externalReference) {
          const parsedReqRef = parseExternalRef(externalReference);
          if (
            !parsedReqRef ||
            (tenantId && parsedReqRef.tenantId !== tenantId) ||
            (!isSuperAdmin && parsedReqRef.uid !== req.authUid)
          ) {
            res.status(403).json({ error: 'Referência de cobrança inválida para esta conta.' });
            return;
          }

          if (method === 'card_recurring') {
            const searchUrl = new URL('https://api.mercadopago.com/preapproval/search');
            searchUrl.searchParams.set('external_reference', externalReference);
            const mpRes = await fetch(searchUrl.toString(), {
              headers: { Authorization: `Bearer ${mpToken}` },
            });
            const data = (await mpRes.json().catch(() => ({}))) as {
              results?: Array<{
                id?: string;
                status?: string;
                auto_recurring?: { transaction_amount?: number };
              }>;
            };
            const first = data.results?.[0];
            res.json({
              approved: first?.status === 'authorized',
              status: first?.status || 'pending',
              mpPaymentId: first?.id || '',
              mpSubscriptionId: first?.id || '',
              periodDays: parsedReqRef.periodDays,
              amount: Number(first?.auto_recurring?.transaction_amount || 0),
            });
            return;
          }

          const searchUrl = new URL('https://api.mercadopago.com/v1/payments/search');
          searchUrl.searchParams.set('external_reference', externalReference);
          searchUrl.searchParams.set('sort', 'date_created');
          searchUrl.searchParams.set('criteria', 'desc');
          const mpRes = await fetch(searchUrl.toString(), {
            headers: { Authorization: `Bearer ${mpToken}` },
          });
          const data = (await mpRes.json().catch(() => ({}))) as {
            results?: Array<{
              id?: number | string;
              status?: string;
              transaction_amount?: number;
            }>;
          };
          const approvedPayment = data.results?.find((p) => p.status === 'approved');
          const latest = approvedPayment ?? data.results?.[0];
          res.json({
            approved: Boolean(approvedPayment),
            status: latest?.status || 'pending',
            mpPaymentId: latest?.id ? String(latest.id) : '',
            mpSubscriptionId: '',
            periodDays: parsedReqRef.periodDays,
            amount: Number(latest?.transaction_amount || 0),
          });
          return;
        }

        res.status(400).json({ error: 'Informe paymentId, preapprovalId ou externalReference.' });
      } catch (err) {
        console.error('[Billing] Erro ao verificar status no Mercado Pago:', err);
        res.status(502).json({ error: 'Falha ao consultar status no Mercado Pago.' });
      }
    }
  );

  app.post(
    '/api/billing/cancel-subscription',
    verifyFirebaseIdToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const mpToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
      if (!mpToken) {
        res.status(503).json({ error: 'MERCADOPAGO_ACCESS_TOKEN não configurado no servidor.' });
        return;
      }

      const { preapprovalId, tenantId } = req.body as {
        preapprovalId?: string;
        tenantId?: string;
      };

      const safePreapprovalId = typeof preapprovalId === 'string' ? preapprovalId.trim() : '';
      const safeTenantId = typeof tenantId === 'string' ? tenantId.trim() : '';
      if (!/^[a-zA-Z0-9_-]{4,128}$/.test(safePreapprovalId)) {
        res.status(400).json({ error: 'ID de assinatura inválido.' });
        return;
      }

      const isSuperAdmin = req.authEmail === SUPER_ADMIN_SERVER_EMAIL;

      try {
        const lookupRes = await fetch(
          `https://api.mercadopago.com/preapproval/${encodeURIComponent(safePreapprovalId)}`,
          { headers: { Authorization: `Bearer ${mpToken}` } }
        );
        if (!lookupRes.ok) {
          res.status(404).json({ error: 'Assinatura não encontrada no Mercado Pago.' });
          return;
        }
        const lookupData = (await lookupRes.json()) as { external_reference?: string };
        const parsed = parseExternalRef(lookupData.external_reference);
        if (
          !parsed ||
          (safeTenantId && parsed.tenantId !== safeTenantId) ||
          (!isSuperAdmin && parsed.uid !== req.authUid)
        ) {
          res.status(403).json({ error: 'Sem permissão para cancelar esta assinatura.' });
          return;
        }

        const cancelRes = await fetch(
          `https://api.mercadopago.com/preapproval/${encodeURIComponent(safePreapprovalId)}`,
          {
            method: 'PUT',
            headers: {
              Authorization: `Bearer ${mpToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ status: 'cancelled' }),
          }
        );

        if (!cancelRes.ok) {
          const text = await cancelRes.text();
          res.status(502).json({ error: `Erro ao cancelar renovação: ${text.slice(0, 180)}` });
          return;
        }

        res.json({ cancelled: true });
      } catch (err) {
        console.error('[Billing] Erro ao cancelar assinatura:', err);
        res.status(502).json({ error: 'Falha ao cancelar assinatura no Mercado Pago.' });
      }
    }
  );

  // =========================================================================
  // 4. Vite Dev Middleware / Static Production Assets
  // =========================================================================

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const ensureWhatsAppWabaSubscribed = async () => {
    const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
    if (!token) return;

    try {
      const wabaIds = new Set<string>();
      const envWaba = process.env.WHATSAPP_WABA_ID?.trim();
      if (envWaba) wabaIds.add(envWaba);

      const debugRes = await fetch(
        `https://graph.facebook.com/v22.0/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(token)}`
      );
      if (debugRes.ok) {
        const debugJson = (await debugRes.json()) as {
          data?: {
            granular_scopes?: Array<{ scope?: string; target_ids?: string[] }>;
          };
        };
        for (const gs of debugJson.data?.granular_scopes ?? []) {
          if (gs.scope?.includes('whatsapp_business') && Array.isArray(gs.target_ids)) {
            for (const id of gs.target_ids) {
              if (id && /^\d+$/.test(id)) wabaIds.add(id);
            }
          }
        }
      }

      if (wabaIds.size === 0) {
        console.log('[WhatsApp Webhook] Nenhuma WABA encontrada automaticamente no token (configure WHATSAPP_WABA_ID se necessário).');
        return;
      }

      for (const wabaId of wabaIds) {
        const subRes = await fetch(
          `https://graph.facebook.com/v22.0/${encodeURIComponent(wabaId)}/subscribed_apps`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        const subText = await subRes.text();
        if (subRes.ok) {
          console.log(`[WhatsApp Webhook] Conta WhatsApp (WABA ${wabaId}) inscrita no app com sucesso!`, subText.slice(0, 120));
        } else {
          console.error(`[WhatsApp Webhook] Falha ao inscrever WABA ${wabaId} (${subRes.status}):`, subText.slice(0, 220));
        }
      }
    } catch (err) {
      console.error('[WhatsApp Webhook] Erro ao inscrever WABA automaticamente:', err);
    }
  };

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AtendeZap server running on http://0.0.0.0:${PORT}`);
    void ensureWhatsAppWabaSubscribed();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
