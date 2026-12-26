import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  GraduationCap,
  Mic,
  PauseCircle,
  PlayCircle,
  Search,
  Send,
  Smartphone,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  addKnowledgeItem,
  removeKnowledgeItem,
  updateKnowledgeItem,
} from '../services/firestoreData.ts';
import { AuthExpiredError, callBotTrain, callBotTranscribe } from '../services/api.ts';
import type { KnowledgeItem, TrainedRuleDraft, WorkspaceConfig } from '../types.ts';

interface Props {
  ownerId: string;
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  onAuthExpired: () => void;
  onGoToSimulator: () => void;
}

interface TrainingChatMessage {
  id: string;
  role: 'owner' | 'ai';
  text: string;
  savedRules?: Array<TrainedRuleDraft & { knowledgeId?: string }>;
}

type LibraryFilter = 'trained' | 'learned' | 'all';

const QUICK_TRAINING_PROMPTS = [
  {
    label: 'Cliente não recebeu acesso',
    text: 'Quando o cliente relatar que não recebeu o acesso, pergunta qual o e-mail dele e explica que vai passar as informações para o especialista e já já ele vem atender.',
  },
  {
    label: 'Pedido de reembolso',
    text: 'Se o cliente pedir reembolso ou cancelamento, acolha com calma, pergunte o motivo e o e-mail da compra e avise que já vai encaminhar pro suporte resolver rapidinho.',
  },
  {
    label: 'Desconto à vista no Pix',
    text: 'Quando o cliente achar caro ou pedir desconto, pode oferecer 10% de desconto pagando no Pix à vista, mas só se ele demonstrar interesse real.',
  },
  {
    label: 'Cliente sumiu / só olhando',
    text: 'Se a pessoa falar que está só dando uma olhada, não force venda — seja simpático, diga que fica por ali e pergunte o que ela gostaria de melhorar hoje.',
  },
];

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

function cleanRuleTitle(raw: string): string {
  return raw.replace(/^\[(Treinado|Aprendido)\]\s*/i, '');
}

export function TrainingView({
  ownerId,
  config,
  knowledge,
  onAuthExpired,
  onGoToSimulator,
}: Props) {
  const [chat, setChat] = useState<TrainingChatMessage[]>([
    {
      id: 'welcome_train',
      role: 'ai',
      text: `Oi! Aqui você me treina conversando normal, como se estivesse orientando alguém da sua equipe da ${config.companyName}. Me conta uma situação e o que você quer que eu fale pro cliente — eu já gravo a regra e adapto o jeito de falar pra ficar bem humano.`,
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voice dictation for training instructions
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const cancelRecordingRef = useRef(false);

  // Right-side library filter, search & inline edit
  const [filter, setFilter] = useState<LibraryFilter>('trained');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);

  const trainedItems = useMemo(
    () => knowledge.filter((k) => k.title.startsWith('[Treinado]')),
    [knowledge]
  );
  const learnedItems = useMemo(
    () => knowledge.filter((k) => k.title.startsWith('[Aprendido]')),
    [knowledge]
  );

  const visibleLibrary = useMemo(() => {
    const base =
      filter === 'trained'
        ? trainedItems
        : filter === 'learned'
          ? learnedItems
          : [...trainedItems, ...learnedItems];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (item) =>
        item.title.toLowerCase().includes(q) || item.content.toLowerCase().includes(q)
    );
  }, [filter, trainedItems, learnedItems, searchQuery]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.length, sending]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const sendTrainingInstruction = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    setErrorMsg(null);
    setInput('');
    const ownerMsgId = `own_${Date.now()}`;
    const nextHistory = [
      ...chat.map((m) => ({ role: m.role, text: m.text })),
    ];

    setChat((prev) => [...prev, { id: ownerMsgId, role: 'owner', text }]);
    setSending(true);

    try {
      const result = await callBotTrain({
        config,
        knowledge,
        history: nextHistory,
        trainerMessage: text,
      });

      const savedRules: Array<TrainedRuleDraft & { knowledgeId?: string }> = [];
      for (const rule of result.extractedRules) {
        const prefixedTitle = `[Treinado] ${rule.title}`.slice(0, 155);
        const fullContent = rule.sampleReply
          ? `${rule.content}\nExemplo de fala natural: "${rule.sampleReply}"`
          : rule.content;

        // If a trained rule with the same title already exists, update it instead of duplicating
        const existing = knowledge.find(
          (k) => k.title.toLowerCase() === prefixedTitle.toLowerCase()
        );
        if (existing) {
          await updateKnowledgeItem(ownerId, existing.id, {
            content: fullContent,
            active: true,
          });
          savedRules.push({ ...rule, knowledgeId: existing.id });
        } else {
          const newId = await addKnowledgeItem(ownerId, {
            kind: 'faq',
            title: prefixedTitle,
            content: fullContent,
          });
          savedRules.push({ ...rule, knowledgeId: newId });
        }
      }

      setChat((prev) => [
        ...prev,
        {
          id: `ai_${Date.now()}`,
          role: 'ai',
          text: result.coachReply,
          savedRules: savedRules.length > 0 ? savedRules : undefined,
        },
      ]);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Não foi possível processar seu treinamento.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleStartRecording = async () => {
    if (isRecording || sending || isTranscribing) return;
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

        if (cancelRecordingRef.current || recordedChunksRef.current.length === 0) return;

        const mimeType = recorder.mimeType || 'audio/webm';
        const audioBlob = new Blob(recordedChunksRef.current, { type: mimeType });
        if (audioBlob.size < 400) {
          setErrorMsg('Áudio muito curto. Fale sua instrução por pelo menos 1 segundo.');
          return;
        }

        setIsTranscribing(true);
        try {
          const base64 = await blobToBase64(audioBlob);
          const { transcript } = await callBotTranscribe({ audioBase64: base64, mimeType });
          setIsTranscribing(false);
          if (transcript.trim()) {
            await sendTrainingInstruction(transcript.trim());
          }
        } catch (err) {
          setIsTranscribing(false);
          if (err instanceof AuthExpiredError) {
            onAuthExpired();
          } else {
            setErrorMsg(err instanceof Error ? err.message : 'Erro ao transcrever seu áudio.');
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
      setErrorMsg('Permissão de microfone negada. Autorize o microfone para ditar o treinamento.');
    }
  };

  const handleStopRecording = (cancel: boolean) => {
    cancelRecordingRef.current = cancel;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const startInlineEdit = (item: KnowledgeItem) => {
    setEditingId(item.id);
    setEditTitle(cleanRuleTitle(item.title));
    setEditContent(item.content);
  };

  const saveInlineEdit = async (item: KnowledgeItem) => {
    if (!editTitle.trim() || !editContent.trim()) return;
    setSavingEdit(true);
    try {
      const prefix = item.title.startsWith('[Aprendido]') ? '[Aprendido]' : '[Treinado]';
      await updateKnowledgeItem(ownerId, item.id, {
        title: `${prefix} ${editTitle.trim()}`.slice(0, 155),
        content: editContent.trim(),
      });
      setEditingId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar regra.');
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left 7 cols: Conversational Training Chat */}
      <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col h-[760px]">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
                Conversar para treinar sua IA
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Explique cenários do seu jeito · ela aprende na hora e adapta a fala naturalmente
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onGoToSimulator}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <Smartphone className="w-3.5 h-3.5" />
            Testar no Simulador
          </button>
        </div>

        {/* Chat Stream */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/40 dark:bg-slate-950/50">
          {chat.map((msg) => {
            const isOwner = msg.role === 'owner';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isOwner ? 'items-end' : 'items-start'} space-y-2`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                    isOwner
                      ? 'bg-emerald-700 text-white rounded-tr-sm'
                      : 'bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-tl-sm'
                  }`}
                >
                  <p
                    className={`text-xs font-semibold mb-1 ${
                      isOwner ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {isOwner ? 'Você (Dono)' : 'IA em treinamento'}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                </div>

                {/* Confirmation block for newly saved rules */}
                {msg.savedRules && msg.savedRules.length > 0 && (
                  <div className="max-w-[85%] w-full space-y-2">
                    {msg.savedRules.map((rule, idx) => (
                      <div
                        key={`${msg.id}_rule_${idx}`}
                        className="bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 rounded-xl p-4 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            Regra salva: {rule.title}
                          </span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                            Ativa agora
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{rule.content}</p>
                        {rule.sampleReply && (
                          <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-800/60">
                            <p className="text-slate-500 dark:text-slate-400 font-medium mb-0.5">
                              Exemplo de como vou responder pra cliente:
                            </p>
                            <p className="text-slate-900 dark:text-white italic">&quot;{rule.sampleReply}&quot;</p>
                          </div>
                        )}
                        <div className="pt-1 flex items-center gap-4">
                          <button
                            type="button"
                            onClick={onGoToSimulator}
                            className="text-emerald-800 dark:text-emerald-300 hover:text-emerald-950 dark:hover:text-emerald-200 font-semibold underline"
                          >
                            Testar agora no Simulador
                          </button>
                          {rule.knowledgeId && (
                            <button
                              type="button"
                              onClick={() => void removeKnowledgeItem(ownerId, rule.knowledgeId!)}
                              className="text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 font-medium"
                            >
                              Desfazer regra
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="flex justify-start">
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl rounded-tl-sm px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                Entendendo e salvando seu treinamento...
              </div>
            </div>
          )}

          {/* Quick-teach starter examples */}
          {chat.length <= 2 && (
            <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2.5">
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Exemplos prontos para testar o treinamento com 1 clique:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {QUICK_TRAINING_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={sending || isTranscribing}
                    onClick={() => void sendTrainingInstruction(item.text)}
                    className="text-left p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-400 dark:hover:border-emerald-600 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors space-y-1 disabled:opacity-50"
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white">{item.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{item.text}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {errorMsg && (
          <div className="px-4 py-2.5 bg-red-50 dark:bg-red-950/40 border-t border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* Composer with Mic Dictation */}
        {isRecording ? (
          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-emerald-50 dark:bg-emerald-950/40 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-emerald-950 dark:text-emerald-100">
              <Mic className="w-4 h-4 text-red-600" />
              <span>Gravando instrução...</span>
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
                Enviar voz
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendTrainingInstruction(input);
            }}
            className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending || isTranscribing}
              placeholder={
                isTranscribing
                  ? 'Transcrevendo sua instrução...'
                  : 'Ex: Quando o cliente disser que não recebeu o acesso, pergunte o e-mail...'
              }
              className="flex-1 px-4 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white dark:focus:bg-slate-800"
            />
            <button
              type="button"
              onClick={() => void handleStartRecording()}
              disabled={sending || isTranscribing}
              title="Falar instrução pelo microfone"
              aria-label="Falar instrução pelo microfone"
              className="inline-flex items-center justify-center w-10 h-10 text-emerald-800 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 rounded-xl transition-colors shrink-0 disabled:opacity-50"
            >
              <Mic className="w-4 h-4" />
            </button>
            <button
              type="submit"
              disabled={sending || isTranscribing || !input.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              Ensinar
            </button>
          </form>
        )}
      </section>

      {/* Right 5 cols: Active Trained & Auto-Learned Rules Library */}
      <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-5 flex flex-col h-[760px]">
        <div className="space-y-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Memória treinada da IA</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                  {trainedItems.filter((i) => i.active).length}
                </span>{' '}
                regras suas ·{' '}
                <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                  {learnedItems.filter((i) => i.active).length}
                </span>{' '}
                aprendidas nos atendimentos
              </p>
            </div>
          </div>

          {/* Interactive segmented filter */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setFilter('trained')}
              className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                filter === 'trained'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Ensinadas ({trainedItems.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('learned')}
              className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                filter === 'learned'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Aprendidas ({learnedItems.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                filter === 'all'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Todas ({trainedItems.length + learnedItems.length})
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar cenário treinado..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:bg-white dark:focus:bg-slate-800"
            />
          </div>
        </div>

        {/* Rules list */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 mt-2">
          {visibleLibrary.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 space-y-2">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {searchQuery
                  ? 'Nenhuma regra encontrada para essa busca'
                  : filter === 'learned'
                    ? 'Nenhum aprendizado automático salvo ainda'
                    : 'Você ainda não treinou nenhuma regra personalizada'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs leading-relaxed">
                {filter === 'learned'
                  ? 'Conforme o bot conversa com clientes no Simulador ou WhatsApp, novos cenários úteis aparecem aqui.'
                  : 'Mande uma mensagem no chat ao lado explicando o que o bot deve responder em qualquer situação.'}
              </p>
            </div>
          ) : (
            visibleLibrary.map((item) => {
              const isTrained = item.title.startsWith('[Treinado]');
              const isEditing = editingId === item.id;

              return (
                <div key={item.id} className="py-3.5 space-y-2">
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-1.5 text-xs font-semibold bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <textarea
                        rows={4}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                        >
                          <X className="w-3.5 h-3.5" />
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => void saveInlineEdit(item)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {savingEdit ? 'Salvando...' : 'Salvar'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4
                            className={`text-xs font-bold ${
                              item.active
                                ? 'text-slate-900 dark:text-white'
                                : 'text-slate-400 dark:text-slate-500 line-through'
                            }`}
                          >
                            {cleanRuleTitle(item.title)}
                          </h4>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span
                              className={
                                isTrained
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : 'text-indigo-700 dark:text-indigo-400 font-medium'
                              }
                            >
                              {isTrained ? 'Ensinado por você' : 'Aprendido em atendimento'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.active ? 'Ativo' : 'Pausado'}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void updateKnowledgeItem(ownerId, item.id, { active: !item.active })
                            }
                            title={item.active ? 'Pausar regra' : 'Reativar regra'}
                            aria-label={item.active ? 'Pausar regra' : 'Reativar regra'}
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            {item.active ? (
                              <PauseCircle className="w-4 h-4" />
                            ) : (
                              <PlayCircle className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => startInlineEdit(item)}
                            title="Editar regra"
                            aria-label="Editar regra"
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void removeKnowledgeItem(ownerId, item.id)}
                            title="Excluir regra"
                            aria-label="Excluir regra"
                            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p
                        className={`text-xs leading-relaxed whitespace-pre-wrap ${
                          item.active
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {item.content}
                      </p>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
