export type KnowledgeKind = 'service' | 'faq';

export type ConversationChannel = 'whatsapp_cloud' | 'simulador';

export type ConversationStatus = 'ia_ativa' | 'transbordo' | 'agendado' | 'encerrado';

export type QualificationStage = 'novo' | 'em_qualificacao' | 'qualificado';

export type MessageSender = 'customer' | 'ai' | 'human' | 'system';

export type MessageMetadataType =
  | 'text'
  | 'lead_update'
  | 'handoff'
  | 'booking_proposal'
  | 'booking_confirmed';

export type AppointmentStatus = 'pendente_confirmacao' | 'confirmado' | 'cancelado';

export interface WorkspaceConfig {
  ownerId: string;
  companyName: string;
  segment: string;
  description: string;
  businessHours: string;
  workStartHour: number;
  workEndHour: number;
  slotDurationMinutes: number;
  welcomeMessage: string;
  handoffMessage: string;
  qualificationQuestions: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KnowledgeItem {
  id: string;
  ownerId: string;
  kind: KnowledgeKind;
  title: string;
  content: string;
  priceLabel: string;
  active: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Conversation {
  id: string;
  ownerId: string;
  customerPhone: string;
  customerName: string;
  customerEmail: string;
  companyName: string;
  serviceInterest: string;
  budgetOrUrgency: string;
  notes: string;
  channel: ConversationChannel;
  status: ConversationStatus;
  qualificationStage: QualificationStage;
  handoffReason: string;
  lastMessagePreview: string;
  messageCount: number;
  scheduledEventId: string;
  scheduledStartIso: string;
  scheduledSummary: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  conversationId: string;
  sender: MessageSender;
  text: string;
  metadataType: MessageMetadataType;
  createdAt?: unknown;
}

export interface Appointment {
  id: string;
  ownerId: string;
  conversationId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  serviceName: string;
  startIso: string;
  endIso: string;
  googleEventId: string;
  googleHtmlLink: string;
  status: AppointmentStatus;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  description?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  htmlLink?: string;
  status?: string;
  attendees?: Array<{ email?: string; displayName?: string; responseStatus?: string }>;
}

export interface BookingProposal {
  date: string;
  startTime: string;
  startIso: string;
  endIso: string;
  customerName: string;
  customerEmail: string;
  serviceName: string;
  notes: string;
}

export interface LeadExtraction {
  customerName?: string;
  customerEmail?: string;
  companyName?: string;
  serviceInterest?: string;
  budgetOrUrgency?: string;
  notes?: string;
  qualificationStage?: QualificationStage;
}

export type CustomerChannelPreference = 'undecided' | 'audio' | 'text';

export interface LearnedLesson {
  title: string;
  content: string;
}

export interface BotRespondResult {
  replyText: string;
  spokenReplyText?: string;
  sendAsAudio: boolean;
  quickReplies: string[];
  learnedLesson: LearnedLesson | null;
  leadUpdates: LeadExtraction;
  handoffTriggered: boolean;
  handoffReason: string;
  bookingProposal: BookingProposal | null;
  preferredChannel: CustomerChannelPreference;
  toolsUsed: string[];
}

export interface TrainedRuleDraft {
  title: string;
  content: string;
  sampleReply: string;
}

export interface BotTrainResult {
  coachReply: string;
  extractedRules: TrainedRuleDraft[];
}

export interface WhatsAppCloudStatus {
  webhookUrl: string;
  configured: {
    accessToken: boolean;
    phoneNumberId: boolean;
    verifyToken: boolean;
    appSecret: boolean;
  };
  readyForLive: boolean;
}

export interface IncomingWebhookEvent {
  id: string;
  fromPhone: string;
  customerName: string;
  customerText: string;
  aiReplyText: string;
  handoffTriggered: boolean;
  handoffReason: string;
  leadUpdates: LeadExtraction;
  bookingProposal: BookingProposal | null;
  receivedAtIso: string;
}

export interface TimeSlot {
  startIso: string;
  endIso: string;
  label: string;
}

export const FIELD_LIMITS = {
  companyName: 120,
  segment: 120,
  description: 2000,
  businessHours: 160,
  welcomeMessage: 1000,
  handoffMessage: 1000,
  maxQuestions: 8,
  questionMax: 200,
  knowledgeTitle: 160,
  knowledgeContent: 2000,
  priceLabel: 80,
  customerPhone: 40,
  customerName: 120,
  customerEmail: 160,
  serviceInterest: 200,
  budgetOrUrgency: 160,
  notes: 1000,
  handoffReason: 300,
  lastMessagePreview: 300,
  messageText: 4000,
  serviceName: 160,
} as const;
