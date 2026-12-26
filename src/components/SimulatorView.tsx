import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  CalendarCheck,
  Camera,
  CheckCheck,
  CornerUpLeft,
  Mic,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  formatAttendantDisplayName,
  getAttendantForConversation,
} from '../data/attendantPersonas.ts';
import {
  addKnowledgeItem,
  appendChatMessage,
  createAppointmentRecord,
  createClientMessageId,
  createConversation,
  subscribeMessages,
  updateConversation,
} from '../services/firestoreData.ts';
import { processAvatarImageFile } from '../services/avatarStorage.ts';
import { AuthExpiredError, callBotRespond, callBotTranscribe, callBotTts } from '../services/api.ts';
import { WhatsAppAudioPlayer } from './WhatsAppAudioPlayer.tsx';
import type {
  BookingProposal,
  ChatMessage,
  Conversation,
  CustomerChannelPreference,
  KnowledgeItem,
  WorkspaceConfig,
} from '../types.ts';

type VoiceDeliveryMode = 'ask_customer' | 'always_audio' | 'text_only';

interface Props {
  ownerId: string;
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  conversations: Conversation[];
  profileAvatarUrl: string | null;
  onChangeProfileAvatar: (url: string | null) => void;
  onAuthExpired: () => void;
  onConfirmProposalToCalendar: (params: {
    conversation: Conversation;
    proposal: BookingProposal;
    appointmentId: string;
  }) => void;
  onOpenInInbox: (conversationId: string) => void;
}

interface GeneratedAudioClip {
  audioBase64: string;
  mimeType: string;
  autoPlay: boolean;
}

const SCENARIO_GROUPS = [
  {
    title: 'Gírias, abreviações e escolha Áudio / Mensagem',
    tone: 'violet',
    items: [
      { label: '"s" (Sim)', text: 's' },
      { label: '"blz, qto custa?"', text: 'blz, qto custa?' },
      { label: 'Pode mandar áudio', text: 'Não tem problema nenhum, pode mandar áudio sim!' },
      { label: 'Prefiro mensagem', text: 'Prefiro que seja por mensagem mesmo.' },
      { label: '"n sei, pq vale a pena?"', text: 'n sei bem, pq vale a pena contratar vc?' },
      { label: '"bora agendar hj"', text: 'bora! tem horario livre hj ou amanha?' },
    ],
  },
  {
    title: 'Objeções e Gatilhos de Vendas',
    tone: 'indigo',
    items: [
      { label: 'Tá caro!', text: 'Achei meio caro, consegue fazer um desconto?' },
      { label: 'Vou pensar / sócio', text: 'Vou pensar direitinho e falar com meu sócio primeiro.' },
      { label: 'Já uso concorrente', text: 'Já uso outro sistema hoje, pq trocaria pra vocês?' },
      { label: 'Não entendo de tech', text: 'Eu não entendo nada de tecnologia, tenho medo de não saber usar.' },
    ],
  },
  {
    title: 'Planos, Pagamento e Garantia',
    tone: 'emerald',
    items: [
      { label: 'Planos e preços', text: 'Quais planos e serviços vocês oferecem e quanto custa?' },
      { label: 'Pix, 12x e NF', text: 'Vocês aceitam Pix ou parcelado no cartão? Emitem nota fiscal?' },
      { label: 'Posso no CPF?', text: 'Posso contratar no CPF ou só CNPJ?' },
      { label: 'Garantia / cancelar', text: 'Tem fidelidade ou garantia se eu não gostar?' },
    ],
  },
  {
    title: 'Qualificação, Agenda Real e Transbordo',
    tone: 'amber',
    items: [
      {
        label: 'Qualificar lead',
        text: 'Sou a Marina da Clínica Vida (marina@clinicavida.com.br). Preciso do Plano Profissional para começar este mês.',
      },
      {
        label: 'Ver horários livres',
        text: 'Quais horários livres vocês têm disponíveis na agenda para uma reunião de diagnóstico?',
      },
      { label: 'Pedir humano', text: 'Quero falar com um atendente humano agora, por favor.' },
      {
        label: 'Licitação 120 dias',
        text: 'Preciso de um contrato especial de licitação pública com pagamento em 120 dias.',
      },
    ],
  },
] as const;

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AT';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Falha ao ler gravação de áudio.'));
    reader.readAsDataURL(blob);
  });
}

export function SimulatorView({
  ownerId,
  config,
  knowledge,
  conversations,
  profileAvatarUrl,
  onChangeProfileAvatar,
  onAuthExpired,
  onConfirmProposalToCalendar,
  onOpenInInbox,
}: Props) {
  const simulatorConvs = conversations.filter(
    (c) => c.channel === 'simulador' && c.status !== 'encerrado'
  );
  const [activeConvId, setActiveConvId] = useState<string | null>(simulatorConvs[0]?.id ?? null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [customerInput, setCustomerInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [voiceMode, setVoiceMode] = useState<VoiceDeliveryMode>('ask_customer');
  const [customerPrefByConvId, setCustomerPrefByConvId] = useState<
    Record<string, CustomerChannelPreference>
  >({});
  const [audioByMessageId, setAudioByMessageId] = useState<Record<string, GeneratedAudioClip>>({});
  const [spokenByMessageId, setSpokenByMessageId] = useState<Record<string, string>>({});
  const [quickRepliesByMessageId, setQuickRepliesByMessageId] = useState<Record<string, string[]>>({});
  const [lastLearnedTitle, setLastLearnedTitle] = useState<string | null>(null);
  const [loadingAudioIds, setLoadingAudioIds] = useState<Record<string, boolean>>({});
  const [audioErrorIds, setAudioErrorIds] = useState<Record<string, boolean>>({});
  const [audioOnlyIds, setAudioOnlyIds] = useState<Record<string, boolean>>({});
  const [isRecordingVoiceReply, setIsRecordingVoiceReply] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // Customer Microphone Voice Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const cancelRecordingRef = useRef(false);

  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastToolsUsed, setLastToolsUsed] = useState<string[]>([]);
  const [pendingProposal, setPendingProposal] = useState<{
    proposal: BookingProposal;
    appointmentId: string;
  } | null>(null);

  const [newName, setNewName] = useState('Marina Silva');
  const [newPhone, setNewPhone] = useState('+55 11 98765-4321');
  const [creating, setCreating] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const activeConv = conversations.find((c) => c.id === activeConvId) ?? null;
  const attendant = getAttendantForConversation(activeConv?.id ?? 'default-preview');
  const attendantDisplayName = formatAttendantDisplayName(attendant);
  const attendantInitials = getInitials(attendant.name);
  const isGeneratingAnyAudio = Object.values(loadingAudioIds).some(Boolean);

  useEffect(() => {
    if (!activeConvId && simulatorConvs.length > 0) {
      setActiveConvId(simulatorConvs[0].id);
    }
  }, [activeConvId, simulatorConvs.length]);

  useEffect(() => {
    setErrorMsg(null);
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    const unsub = subscribeMessages(ownerId, activeConvId, setMessages);
    return unsub;
  }, [ownerId, activeConvId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isThinking, isRecordingVoiceReply, isGeneratingAnyAudio]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const dataUrl = await processAvatarImageFile(file);
      onChangeProfileAvatar(dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar foto de perfil.');
    }
  };

  const generateAudioForMessage = async (
    messageId: string,
    text: string,
    persona: { name: string; firstName: string; gender: 'f' | 'm'; role: string },
    autoPlay: boolean
  ) => {
    if (loadingAudioIds[messageId]) return;
    setLoadingAudioIds((prev) => ({ ...prev, [messageId]: true }));
    setAudioErrorIds((prev) => ({ ...prev, [messageId]: false }));
    try {
      const tts = await callBotTts({ text, attendant: persona });
      setAudioByMessageId((prev) => ({
        ...prev,
        [messageId]: {
          audioBase64: tts.audioBase64,
          mimeType: tts.mimeType,
          autoPlay,
        },
      }));
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setAudioErrorIds((prev) => ({ ...prev, [messageId]: true }));
      }
    } finally {
      setLoadingAudioIds((prev) => {
        const next = { ...prev };
        delete next[messageId];
        return next;
      });
    }
  };

  const handleStartNewSimulation = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setCreating(true);
    setErrorMsg(null);
    setPendingProposal(null);
    setLastToolsUsed([]);
    try {
      const id = await createConversation(ownerId, {
        customerName: newName.trim() || 'Cliente Teste',
        customerPhone: newPhone.trim() || '+55 11 98765-4321',
        channel: 'simulador',
        initialPreview: config.welcomeMessage,
      });
      const assigned = getAttendantForConversation(id);
      const article = assigned.gender === 'f' ? 'a' : 'o';
      const personalizedWelcome = `Oii, tudo bem? Aqui é ${article} ${assigned.firstName}, da ${config.companyName}. Me conta como posso te ajudar hoje`;

      const welcomeMsgId = await appendChatMessage(ownerId, id, {
        sender: 'ai',
        text: personalizedWelcome,
        metadataType: 'text',
      });
      await updateConversation(ownerId, id, {
        lastMessagePreview: personalizedWelcome,
        messageCount: 1,
      });
      setActiveConvId(id);
      setCustomerPrefByConvId((prev) => ({ ...prev, [id]: 'undecided' }));

      if (voiceMode === 'always_audio' && welcomeMsgId) {
        void generateAudioForMessage(welcomeMsgId, personalizedWelcome, assigned, true);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar simulação.');
    } finally {
      setCreating(false);
    }
  };

  const sendSimulatedCustomerMessage = async (rawText: string, fromVoice = false) => {
    const text = rawText.trim();
    if (!text || isThinking) return;

    setErrorMsg(null);
    setIsThinking(true);
    const startedAt = performance.now();

    try {
      let targetConv = activeConv;
      let targetId = activeConvId;

      if (!targetConv || targetConv.status === 'encerrado') {
        targetId = await createConversation(ownerId, {
          customerName: newName.trim() || 'Cliente Teste',
          customerPhone: newPhone.trim() || '+55 11 98765-4321',
          channel: 'simulador',
          initialPreview: text,
        });
        setActiveConvId(targetId);
        targetConv = {
          id: targetId,
          ownerId,
          customerName: newName.trim() || 'Cliente Teste',
          customerPhone: newPhone.trim() || '+55 11 98765-4321',
          customerEmail: '',
          companyName: '',
          serviceInterest: '',
          budgetOrUrgency: '',
          notes: '',
          channel: 'simulador',
          status: 'ia_ativa',
          qualificationStage: 'novo',
          handoffReason: '',
          lastMessagePreview: text,
          messageCount: 0,
          scheduledEventId: '',
          scheduledStartIso: '',
          scheduledSummary: '',
        };
      }

      const activeAttendant = getAttendantForConversation(targetId!);
      let currentCount = targetConv.messageCount + 1;

      if (targetConv.status === 'transbordo') {
        await appendChatMessage(ownerId, targetId!, {
          sender: 'customer',
          text,
          metadataType: 'text',
        });
        await updateConversation(ownerId, targetId!, {
          lastMessagePreview: text,
          messageCount: currentCount,
        });
        setCustomerInput('');
        setIsThinking(false);
        return;
      }

      const currentPref: CustomerChannelPreference = fromVoice
        ? 'audio'
        : (customerPrefByConvId[targetId!] ?? 'undecided');

      // Fire customer Firestore write in background (renders in <5ms via local cache) and await ONLY the AI call!
      setCustomerInput('');
      void appendChatMessage(ownerId, targetId!, {
        id: createClientMessageId(),
        sender: 'customer',
        text,
        metadataType: 'text',
      }).catch((err) => {
        console.error('Erro ao salvar mensagem do cliente:', err);
      });

      const botRes = await callBotRespond({
        config,
        knowledge,
        history: messages.map((m) => ({ sender: m.sender, text: m.text })),
        customerMessage: text,
        currentLead: {
          customerName: targetConv.customerName,
          customerEmail: targetConv.customerEmail,
          companyName: targetConv.companyName,
          serviceInterest: targetConv.serviceInterest,
          budgetOrUrgency: targetConv.budgetOrUrgency,
          notes: targetConv.notes,
          qualificationStage: targetConv.qualificationStage,
        },
        attendant: activeAttendant,
        preferredChannel: currentPref,
      });

      const nextPref: CustomerChannelPreference = fromVoice
        ? 'audio'
        : botRes.preferredChannel ?? currentPref;
      setCustomerPrefByConvId((prev) => ({ ...prev, [targetId!]: nextPref }));

      setLastLatencyMs(Math.round(performance.now() - startedAt));
      setLastToolsUsed(botRes.toolsUsed);

      // Allocate message ID synchronously so the AI bubble, buttons, and TTS stay perfectly aligned
      const aiMsgId = createClientMessageId();
      const spokenScript = botRes.spokenReplyText?.trim() || botRes.replyText;

      setSpokenByMessageId((prev) => ({ ...prev, [aiMsgId]: spokenScript }));
      if (botRes.quickReplies && botRes.quickReplies.length > 0) {
        setQuickRepliesByMessageId((prev) => ({ ...prev, [aiMsgId]: botRes.quickReplies }));
      }

      const aiMetadataType = botRes.handoffTriggered
        ? 'handoff'
        : botRes.bookingProposal
          ? 'booking_proposal'
          : 'text';

      // Smart audio delivery: obey server's explicit sendAsAudio (audio for explanations, text for short replies)
      const shouldSpeakReply =
        voiceMode === 'always_audio' ||
        (voiceMode === 'ask_customer' &&
          (botRes.sendAsAudio || (nextPref === 'audio' && botRes.replyText.trim().length >= 135)));

      if (shouldSpeakReply) {
        // Show WhatsApp "gravando áudio..." indicator while TTS generates — NEVER flash written text first!
        setIsThinking(false);
        setIsRecordingVoiceReply(true);
        try {
          const tts = await callBotTts({ text: spokenScript, attendant: activeAttendant });
          setAudioOnlyIds((prev) => ({ ...prev, [aiMsgId]: true }));
          setAudioByMessageId((prev) => ({
            ...prev,
            [aiMsgId]: {
              audioBase64: tts.audioBase64,
              mimeType: tts.mimeType,
              autoPlay: true,
            },
          }));
        } catch (ttsErr) {
          if (ttsErr instanceof AuthExpiredError) {
            onAuthExpired();
            return;
          }
          setAudioErrorIds((prev) => ({ ...prev, [aiMsgId]: true }));
        } finally {
          setIsRecordingVoiceReply(false);
        }

        void appendChatMessage(ownerId, targetId!, {
          id: aiMsgId,
          sender: 'ai',
          text: botRes.replyText,
          metadataType: aiMetadataType,
        }).catch((err) => {
          console.error('Erro ao salvar resposta da IA:', err);
        });
        currentCount += 1;
      } else {
        void appendChatMessage(ownerId, targetId!, {
          id: aiMsgId,
          sender: 'ai',
          text: botRes.replyText,
          metadataType: aiMetadataType,
        }).catch((err) => {
          console.error('Erro ao salvar resposta da IA:', err);
        });
        currentCount += 1;
        setIsThinking(false);
      }

      // Continuous self-learning: automatically save useful new scenarios/examples to Firestore in background
      if (botRes.learnedLesson) {
        const learnedTitle = `[Aprendido] ${botRes.learnedLesson.title}`.slice(0, 155);
        const alreadySaved = knowledge.some(
          (k) => k.title.toLowerCase() === learnedTitle.toLowerCase()
        );
        if (!alreadySaved && knowledge.length < 95) {
          setLastLearnedTitle(botRes.learnedLesson.title);
          void addKnowledgeItem(ownerId, {
            kind: 'faq',
            title: learnedTitle,
            content: botRes.learnedLesson.content,
          }).catch(() => {
            // Non-blocking background learning save
          });
        }
      }

      if (botRes.bookingProposal) {
        const proposal = botRes.bookingProposal;
        void createAppointmentRecord(ownerId, {
          conversationId: targetId!,
          customerName: proposal.customerName || targetConv.customerName,
          customerPhone: targetConv.customerPhone,
          customerEmail: proposal.customerEmail || targetConv.customerEmail,
          serviceName: proposal.serviceName,
          startIso: proposal.startIso,
          endIso: proposal.endIso,
          status: 'pendente_confirmacao',
          notes: proposal.notes,
        })
          .then((createdAptId) => {
            setPendingProposal({
              proposal,
              appointmentId: createdAptId,
            });
          })
          .catch((err) => {
            console.error('Erro ao registrar proposta de agendamento:', err);
          });
      }

      void updateConversation(ownerId, targetId!, {
        ...(botRes.leadUpdates.customerName ? { customerName: botRes.leadUpdates.customerName } : {}),
        ...(botRes.leadUpdates.customerEmail ? { customerEmail: botRes.leadUpdates.customerEmail } : {}),
        ...(botRes.leadUpdates.companyName ? { companyName: botRes.leadUpdates.companyName } : {}),
        ...(botRes.leadUpdates.serviceInterest
          ? { serviceInterest: botRes.leadUpdates.serviceInterest }
          : {}),
        ...(botRes.leadUpdates.budgetOrUrgency
          ? { budgetOrUrgency: botRes.leadUpdates.budgetOrUrgency }
          : {}),
        ...(botRes.leadUpdates.notes ? { notes: botRes.leadUpdates.notes } : {}),
        ...(botRes.leadUpdates.qualificationStage
          ? { qualificationStage: botRes.leadUpdates.qualificationStage }
          : {}),
        ...(botRes.handoffTriggered
          ? { status: 'transbordo', handoffReason: botRes.handoffReason }
          : {}),
        lastMessagePreview: botRes.replyText,
        messageCount: currentCount,
      }).catch((err) => {
        console.error('Erro ao atualizar metadados da conversa:', err);
      });
      return;
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar resposta do atendimento.');
      }
    } finally {
      setIsThinking(false);
      setIsRecordingVoiceReply(false);
    }
  };

  const handleStartRecording = async () => {
    if (isRecording || isThinking || isTranscribing) return;
    setErrorMsg(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Seu navegador não permite gravar áudio pelo microfone.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recordedChunksRef.current = [];
      cancelRecordingRef.current = false;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setIsRecording(false);
        setRecordSeconds(0);

        if (cancelRecordingRef.current || recordedChunksRef.current.length === 0) {
          return;
        }

        const mimeType = recorder.mimeType || 'audio/webm';
        const audioBlob = new Blob(recordedChunksRef.current, { type: mimeType });
        if (audioBlob.size < 400) {
          setErrorMsg('Áudio muito curto. Segure ou grave por pelo menos 1 segundo.');
          return;
        }

        setIsTranscribing(true);
        try {
          const base64 = await blobToBase64(audioBlob);
          const { transcript } = await callBotTranscribe({
            audioBase64: base64,
            mimeType,
          });
          setIsTranscribing(false);
          if (transcript.trim()) {
            await sendSimulatedCustomerMessage(transcript.trim(), true);
          }
        } catch (err) {
          setIsTranscribing(false);
          if (err instanceof AuthExpiredError) {
            onAuthExpired();
          } else {
            setErrorMsg(
              err instanceof Error ? err.message : 'Não foi possível transcrever o áudio gravado.'
            );
          }
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setErrorMsg('Permissão de microfone negada. Autorize o microfone no navegador para enviar áudios.');
    }
  };

  const handleStopRecording = (cancel: boolean) => {
    cancelRecordingRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 7 cols: Authentic Humanized WhatsApp-Style Chat Simulator with Voice Notes */}
      <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col h-[780px] shadow-sm">
        <div className="px-5 py-4 bg-[#075E54] text-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleAvatarFileSelected(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              title="Clique para trocar a foto de perfil"
              aria-label="Trocar foto de perfil"
              className="relative group w-11 h-11 rounded-full shrink-0 overflow-hidden ring-2 ring-emerald-300/60 hover:ring-white transition-all"
            >
              {profileAvatarUrl ? (
                <img
                  src={profileAvatarUrl}
                  alt={attendantDisplayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="w-full h-full bg-emerald-400 text-emerald-950 font-bold text-sm flex items-center justify-center">
                  {attendantInitials}
                </span>
              )}
              <span className="absolute inset-0 bg-slate-900/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                <Camera className="w-4 h-4" />
              </span>
            </button>
            <div className="min-w-0">
              <h2 className="text-base font-bold truncate">{attendantDisplayName}</h2>
              <p className="text-xs text-emerald-100 truncate">
                {isGeneratingAnyAudio
                  ? 'gravando áudio...'
                  : isThinking
                    ? 'digitando...'
                    : `Online agora · ${config.companyName}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setVoiceMode((prev) =>
                  prev === 'ask_customer'
                    ? 'always_audio'
                    : prev === 'always_audio'
                      ? 'text_only'
                      : 'ask_customer'
                )
              }
              title="Clique para alternar: Áudio só em explicações maiores / Sempre áudio / Só texto"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                voiceMode === 'text_only'
                  ? 'bg-white/15 text-emerald-50 hover:bg-white/25'
                  : 'bg-emerald-400 text-emerald-950 hover:bg-emerald-300'
              }`}
            >
              {voiceMode === 'ask_customer' ? (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  Áudio p/ explicações
                </>
              ) : voiceMode === 'always_audio' ? (
                <>
                  <Volume2 className="w-3.5 h-3.5" />
                  Sempre áudio
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5" />
                  Só texto
                </>
              )}
            </button>
            {activeConv && (
              <button
                type="button"
                onClick={() => onOpenInInbox(activeConv.id)}
                className="px-3 py-1.5 text-xs font-semibold text-emerald-950 bg-emerald-100 hover:bg-white rounded-lg transition-colors whitespace-nowrap"
              >
                Abrir na Inbox
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#EFEAE2] dark:bg-[#0B141A]">
          {!activeConv ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs flex items-center justify-center">
                <Sparkles className="w-7 h-7" />
              </div>
              <p className="text-base font-bold text-slate-900 dark:text-white">
                Envie um texto, grave um áudio ou clique em um cenário ao lado
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm leading-relaxed">
                <strong>{attendantDisplayName}</strong> responde rápido em texto nas mensagens curtas e envia{' '}
                <strong>áudio natural</strong> nas explicações maiores.
              </p>
            </div>
          ) : (
            messages.map((msg, msgIndex) => {
              if (msg.sender === 'system') {
                return (
                  <div key={msg.id} className="text-center py-1">
                    <span className="inline-block px-3 py-1 rounded-lg bg-white/85 text-xs text-slate-600 shadow-xs">
                      {msg.text}
                    </span>
                  </div>
                );
              }
              const isClient = msg.sender === 'customer';
              const clip = audioByMessageId[msg.id];
              const isLoadingThisAudio = Boolean(loadingAudioIds[msg.id]);
              const hasAudioError = Boolean(audioErrorIds[msg.id]);
              const isAudioOnly = Boolean(audioOnlyIds[msg.id]);
              const showTextBody = !clip && !isLoadingThisAudio && !isAudioOnly;
              const isLatestMessage = msgIndex === messages.length - 1;
              const msgQuickReplies =
                !isClient && msg.sender === 'ai' && isLatestMessage && activeConv.status !== 'transbordo'
                  ? (quickRepliesByMessageId[msg.id] ?? [])
                  : [];

              return (
                <div key={msg.id} className={`flex flex-col ${isClient ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[84%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-xs ${
                      isClient
                        ? 'bg-[#D9FDD3] text-slate-900 rounded-tr-sm'
                        : msg.sender === 'human'
                          ? 'bg-indigo-600 text-white rounded-tl-sm'
                          : 'bg-white text-slate-900 rounded-tl-sm'
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between gap-3 text-xs mb-1 ${
                        msg.sender === 'human' ? 'text-indigo-100' : 'text-slate-500'
                      }`}
                    >
                      {isClient ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-900">
                          <User className="w-3 h-3" />
                          {activeConv.customerName}
                        </span>
                      ) : msg.sender === 'human' ? (
                        <strong className="font-bold text-white">{attendantDisplayName}</strong>
                      ) : (
                        <strong className="font-bold text-emerald-900">{attendantDisplayName}</strong>
                      )}
                      <div className="flex items-center gap-1.5">
                        {msg.sender === 'ai' && !clip && !isLoadingThisAudio && (
                          <button
                            type="button"
                            onClick={() =>
                              void generateAudioForMessage(
                                msg.id,
                                spokenByMessageId[msg.id] || msg.text,
                                attendant,
                                true
                              )
                            }
                            title={`Ouvir voz de ${attendant.firstName}`}
                            aria-label={`Ouvir voz de ${attendant.firstName}`}
                            className="p-1 text-emerald-700 hover:bg-emerald-50 rounded-md transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isClient && <CheckCheck className="w-3.5 h-3.5 text-sky-600" />}
                      </div>
                    </div>

                    {/* Pure WhatsApp Voice Note Player (no duplicate written text) */}
                    {msg.sender === 'ai' && clip && (
                      <div>
                        <WhatsAppAudioPlayer
                          audioBase64={clip.audioBase64}
                          mimeType={clip.mimeType}
                          initials={attendantInitials}
                          avatarUrl={profileAvatarUrl}
                          autoPlay={clip.autoPlay}
                          seedKey={msg.id}
                        />
                      </div>
                    )}

                    {msg.sender === 'ai' && isLoadingThisAudio && !clip && (
                      <div className="flex items-center gap-2 py-1.5 text-xs font-medium text-emerald-700">
                        <Mic className="w-3.5 h-3.5 animate-pulse" />
                        <span>Gravando áudio...</span>
                      </div>
                    )}

                    {msg.sender === 'ai' && hasAudioError && !clip && !isLoadingThisAudio && (
                      <button
                        type="button"
                        onClick={() =>
                          void generateAudioForMessage(
                            msg.id,
                            spokenByMessageId[msg.id] || msg.text,
                            attendant,
                            true
                          )
                        }
                        className="mb-1 text-[11px] font-semibold text-amber-700 hover:underline"
                      >
                        Áudio indisponível agora · Tentar novamente
                      </button>
                    )}

                    {showTextBody && (
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    )}
                  </div>

                  {/* Authentic WhatsApp Interactive Clickable Buttons right below the message bubble */}
                  {msgQuickReplies.length > 0 && (
                    <div className="mt-1.5 w-[260px] max-w-[84%] rounded-xl overflow-hidden bg-white shadow-xs border border-slate-200/70 divide-y divide-slate-100">
                      {msgQuickReplies.map((optionLabel) => (
                        <button
                          key={optionLabel}
                          type="button"
                          disabled={isThinking || isRecordingVoiceReply || isTranscribing}
                          onClick={() => void sendSimulatedCustomerMessage(optionLabel)}
                          className="w-full px-3.5 py-2.5 text-xs font-semibold text-[#00A884] hover:bg-emerald-50/70 transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
                        >
                          <CornerUpLeft className="w-3.5 h-3.5 shrink-0" />
                          <span>{optionLabel}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isThinking && (
            <div className="flex justify-start">
              <div className="bg-white rounded-2xl rounded-tl-sm px-4 py-2.5 text-xs font-medium text-emerald-700 shadow-xs">
                <strong className="font-bold">{attendantDisplayName}</strong> está digitando...
              </div>
            </div>
          )}

          {!isThinking && (isRecordingVoiceReply || isGeneratingAnyAudio) && (
            <div className="flex justify-start">
              <div className="bg-white rounded-2xl rounded-tl-sm px-4 py-2.5 text-xs font-medium text-emerald-700 shadow-xs inline-flex items-center gap-2">
                <Mic className="w-3.5 h-3.5 text-emerald-600 animate-pulse" />
                <span>
                  <strong className="font-bold">{attendantDisplayName}</strong> está gravando áudio...
                </span>
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {activeConv?.status === 'transbordo' && (
          <div className="px-4 py-3 bg-amber-100 border-t border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <span className="flex items-center gap-2 font-medium">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              Encaminhado para especialista humano.
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  void updateConversation(ownerId, activeConv.id, {
                    status: 'ia_ativa',
                    handoffReason: '',
                  })
                }
                className="inline-flex items-center gap-1 font-bold text-emerald-900 hover:underline whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retomar atendimento
              </button>
              <button
                type="button"
                onClick={() => onOpenInInbox(activeConv.id)}
                className="font-bold text-amber-900 underline whitespace-nowrap"
              >
                Abrir na Inbox
              </button>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="px-4 py-2.5 bg-red-50 border-t border-red-200 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {/* Chat Input Bar with Real Microphone Voice Recording */}
        {isRecording ? (
          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-950 dark:text-emerald-100">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              <span>Gravando áudio...</span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                0:{String(recordSeconds).padStart(2, '0')}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStopRecording(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => handleStopRecording(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Enviar áudio
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendSimulatedCustomerMessage(customerInput);
            }}
            className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-[#F0F2F5] dark:bg-slate-900 flex items-center gap-2"
          >
            <input
              type="text"
              value={customerInput}
              onChange={(e) => setCustomerInput(e.target.value)}
              placeholder={
                isTranscribing
                  ? 'Transcrevendo seu áudio...'
                  : 'Digite ou clique no microfone para mandar um áudio...'
              }
              disabled={isThinking || isTranscribing}
              className="flex-1 px-4 py-2.5 text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="button"
              onClick={() => void handleStartRecording()}
              disabled={isThinking || isTranscribing}
              title="Gravar áudio como cliente"
              aria-label="Gravar áudio como cliente"
              className="inline-flex items-center justify-center w-10 h-10 text-emerald-800 dark:text-emerald-200 bg-emerald-100 dark:bg-emerald-950/70 hover:bg-emerald-200 dark:hover:bg-emerald-900/80 rounded-xl transition-colors shrink-0 disabled:opacity-50"
            >
              <Mic className="w-4 h-4" />
            </button>
            <button
              type="submit"
              disabled={isThinking || isTranscribing || !customerInput.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Enviar
            </button>
          </form>
        )}
      </div>

      {/* Right 5 cols: 16 Interactive Test Scenarios + Booking Confirmation + Live Lead Card */}
      <div className="lg:col-span-5 space-y-5">
        {pendingProposal && activeConv && (
          <section className="bg-emerald-50 border border-emerald-300 rounded-2xl p-5 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 text-emerald-900">
              <CalendarCheck className="w-5 h-5 text-emerald-700 shrink-0" />
              <h3 className="text-sm font-bold">Reunião pronta para confirmar na agenda</h3>
            </div>
            <div className="text-xs space-y-1.5 py-2.5 border-t border-b border-emerald-200/80">
              <div className="flex justify-between">
                <span className="text-emerald-800">Assunto</span>
                <span className="font-semibold text-emerald-950">{pendingProposal.proposal.serviceName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-800">Cliente</span>
                <span className="font-semibold text-emerald-950">{pendingProposal.proposal.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-emerald-800">Data e hora</span>
                <span className="font-mono tabular-nums font-semibold text-emerald-950">
                  {pendingProposal.proposal.date} · {pendingProposal.proposal.startTime}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                onConfirmProposalToCalendar({
                  conversation: activeConv,
                  proposal: pendingProposal.proposal,
                  appointmentId: pendingProposal.appointmentId,
                })
              }
              className="w-full py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors"
            >
              Confirmar no Google Agenda
            </button>
          </section>
        )}

        {/* Interactive Color-Coded 16-Scenario Test Deck */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Testar cenários reais com 1 clique</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                25 cenários ativos · resposta com voz humana natural ligada.
              </p>
            </div>
            {lastLatencyMs !== null && (
              <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                <Zap className="w-3.5 h-3.5" />
                {(lastLatencyMs / 1000).toFixed(1)}s
              </span>
            )}
          </div>

          <div className="space-y-3.5">
            {SCENARIO_GROUPS.map((group) => {
              const btnClass =
                group.tone === 'violet'
                  ? 'bg-violet-50 dark:bg-violet-950/40 text-violet-900 dark:text-violet-200 hover:bg-violet-100 dark:hover:bg-violet-900/60 border-violet-200/80 dark:border-violet-800/60'
                  : group.tone === 'indigo'
                    ? 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border-indigo-200/80 dark:border-indigo-800/60'
                    : group.tone === 'emerald'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border-emerald-200/80 dark:border-emerald-800/60'
                      : 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 border-amber-200/80 dark:border-amber-800/60';

              return (
                <div key={group.title} className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">{group.title}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {group.items.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        disabled={isThinking || isTranscribing}
                        onClick={() => void sendSimulatedCustomerMessage(item.text)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap disabled:opacity-50 ${btnClass}`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Live Lead Extraction + New Simulation */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Lead e consultor sorteado</h3>
            {lastToolsUsed.length > 0 && (
              <span className="text-[11px] font-mono text-indigo-700 dark:text-indigo-400 font-medium">
                {lastToolsUsed.join(' · ')}
              </span>
            )}
          </div>

          {activeConv ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/40">
                <p className="text-slate-500 dark:text-slate-400">Especialista e voz</p>
                <p className="font-bold text-emerald-900 dark:text-emerald-200 mt-0.5 truncate">
                  {attendantDisplayName}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70">
                <p className="text-slate-500 dark:text-slate-400">Preferência da cliente</p>
                <p className="font-semibold text-indigo-700 dark:text-indigo-300 mt-0.5">
                  {(customerPrefByConvId[activeConv.id] ?? 'undecided') === 'audio'
                    ? 'Áudio nas explicações'
                    : (customerPrefByConvId[activeConv.id] ?? 'undecided') === 'text'
                      ? 'Só mensagem'
                      : 'Pergunta na 2ª msg'}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 col-span-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-slate-600 dark:text-slate-300 flex items-center gap-1.5 font-medium">
                    <Brain className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    Treinamento e aprendizado ativos
                  </p>
                  <p className="text-[11px] text-indigo-900 dark:text-indigo-200 mt-0.5 truncate">
                    {lastLearnedTitle
                      ? `Último exemplo aprendido: ${lastLearnedTitle}`
                      : `${knowledge.filter((k) => k.active && k.title.startsWith('[Treinado]')).length} treinada(s) por você · ${knowledge.filter((k) => k.active && k.title.startsWith('[Aprendido]')).length} aprendida(s) sozinha`}
                  </p>
                </div>
                <span className="font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300 shrink-0">
                  {knowledge.filter((k) => k.active && (k.title.startsWith('[Treinado]') || k.title.startsWith('[Aprendido]'))).length}
                </span>
              </div>
            </div>
          ) : null}

          <form onSubmit={handleStartNewSimulation} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Nova conversa (sorteia outro nome e outra voz humana)
            </p>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nome"
                className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg"
              />
              <input
                type="text"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="WhatsApp"
                className="px-3 py-1.5 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={creating}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              {creating ? 'Criando...' : 'Reiniciar teste com novo consultor'}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}


