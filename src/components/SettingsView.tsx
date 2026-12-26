import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  Download,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { COMPLETE_BOT_PLAYBOOK } from '../data/defaultPlaybook.ts';
import {
  addKnowledgeItem,
  removeKnowledgeItem,
  saveWorkspaceConfig,
  updateKnowledgeItem,
} from '../services/firestoreData.ts';
import { processAvatarImageFile } from '../services/avatarStorage.ts';
import type {
  KnowledgeItem,
  KnowledgeKind,
  WhatsAppCloudStatus,
  WorkspaceConfig,
} from '../types.ts';

interface Props {
  ownerId: string;
  config: WorkspaceConfig;
  knowledge: KnowledgeItem[];
  whatsappStatus: WhatsAppCloudStatus | null;
  profileAvatarUrl: string | null;
  onChangeProfileAvatar: (url: string | null) => void;
  onConfigSaved: (next: WorkspaceConfig) => void;
  onPullIncomingWebhook: () => Promise<number>;
}

export function SettingsView({
  ownerId,
  config,
  knowledge,
  whatsappStatus,
  profileAvatarUrl,
  onChangeProfileAvatar,
  onConfigSaved,
  onPullIncomingWebhook,
}: Props) {
  const avatarFileRef = useRef<HTMLInputElement | null>(null);
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null);
  const [form, setForm] = useState<WorkspaceConfig>(config);
  const [questionsText, setQuestionsText] = useState(config.qualificationQuestions.join('\n'));
  const [savingConfig, setSavingConfig] = useState(false);
  const [configNotice, setConfigNotice] = useState<string | null>(null);

  const [newKind, setNewKind] = useState<KnowledgeKind>('service');
  const [newTitle, setNewTitle] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newContent, setNewContent] = useState('');
  const [addingItem, setAddingItem] = useState(false);
  const [loadingStarter, setLoadingStarter] = useState(false);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [pullNotice, setPullNotice] = useState<string | null>(null);

  useEffect(() => {
    setForm(config);
    setQuestionsText(config.qualificationQuestions.join('\n'));
  }, [config]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigNotice(null);
    const parsedQuestions = questionsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 8);

    const next: WorkspaceConfig = {
      ...form,
      qualificationQuestions: parsedQuestions,
    };

    try {
      await saveWorkspaceConfig(ownerId, next);
      onConfigSaved(next);
      setConfigNotice('Configurações da empresa e do bot salvas com sucesso.');
    } catch (err) {
      setConfigNotice(err instanceof Error ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleAddKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;
    setAddingItem(true);
    try {
      await addKnowledgeItem(ownerId, {
        kind: newKind,
        title: newTitle.trim(),
        content: newContent.trim(),
        priceLabel: newKind === 'service' ? newPrice.trim() : '',
      });
      setNewTitle('');
      setNewPrice('');
      setNewContent('');
    } finally {
      setAddingItem(false);
    }
  };

  const handleLoadCompletePlaybook = async () => {
    setLoadingStarter(true);
    try {
      const existingTitles = new Set(knowledge.map((k) => k.title.toLowerCase()));
      const missing = COMPLETE_BOT_PLAYBOOK.filter(
        (item) => !existingTitles.has(item.title.toLowerCase())
      );
      await Promise.all(missing.map((item) => addKnowledgeItem(ownerId, item)));
    } finally {
      setLoadingStarter(false);
    }
  };

  const handleCopyWebhook = async () => {
    if (!whatsappStatus?.webhookUrl) return;
    await navigator.clipboard.writeText(whatsappStatus.webhookUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handlePullNow = async () => {
    setPulling(true);
    setPullNotice(null);
    try {
      const count = await onPullIncomingWebhook();
      setPullNotice(
        count > 0
          ? `${count} nova(s) mensagem(ns) do WhatsApp Cloud API importadas.`
          : 'Nenhuma mensagem nova aguardando na fila do webhook.'
      );
    } finally {
      setPulling(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAvatarNotice(null);
    try {
      const dataUrl = await processAvatarImageFile(file);
      onChangeProfileAvatar(dataUrl);
      setAvatarNotice('Foto de perfil atualizada com sucesso.');
    } catch (err) {
      setAvatarNotice(err instanceof Error ? err.message : 'Erro ao atualizar a foto.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Section 0: Specialist Profile Photo */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <input
              ref={avatarFileRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleAvatarUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => avatarFileRef.current?.click()}
              className="relative group w-16 h-16 rounded-full overflow-hidden bg-emerald-100 dark:bg-emerald-950/70 text-emerald-900 dark:text-emerald-200 font-bold text-lg flex items-center justify-center shrink-0 ring-2 ring-emerald-200 dark:ring-emerald-800 hover:ring-emerald-500 transition-all"
              title="Trocar foto de perfil"
            >
              {profileAvatarUrl ? (
                <img
                  src={profileAvatarUrl}
                  alt="Foto de perfil do especialista"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span>TO</span>
              )}
              <span className="absolute inset-0 bg-slate-900/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                <Camera className="w-5 h-5" />
              </span>
            </button>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Foto de perfil do especialista
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Aparece no cabeçalho do WhatsApp e nos áudios junto com <strong>Nome - Especialista</strong> (ex.: Thiago Oliveira - Especialista).
              </p>
              {avatarNotice && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mt-1">{avatarNotice}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => avatarFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              {profileAvatarUrl ? 'Trocar foto' : 'Escolher foto'}
            </button>
            {profileAvatarUrl && (
              <button
                type="button"
                onClick={() => {
                  onChangeProfileAvatar(null);
                  setAvatarNotice('Foto removida. Voltamos para as iniciais.');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remover
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Section 1: Services & FAQ Knowledge Base */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Respostas prontas da empresa (Serviços e FAQs)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Personalize valores, planos e respostas frequentes — o bot usa tudo isso instantaneamente.
            </p>
          </div>
          {knowledge.length < COMPLETE_BOT_PLAYBOOK.length && (
            <button
              type="button"
              onClick={handleLoadCompletePlaybook}
              disabled={loadingStarter}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {loadingStarter
                ? 'Carregando...'
                : `Carregar todos os ${COMPLETE_BOT_PLAYBOOK.length} cenários editáveis`}
            </button>
          )}
        </div>

        <form onSubmit={handleAddKnowledge} className="grid grid-cols-1 md:grid-cols-12 gap-3 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Tipo</label>
            <select
              value={newKind}
              onChange={(e) => setNewKind(e.target.value as KnowledgeKind)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
            >
              <option value="service">Serviço / Plano</option>
              <option value="faq">Pergunta FAQ</option>
            </select>
          </div>
          <div className={newKind === 'service' ? 'md:col-span-4' : 'md:col-span-6'}>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {newKind === 'service' ? 'Nome do serviço *' : 'Pergunta frequente *'}
            </label>
            <input
              type="text"
              required
              maxLength={160}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={
                newKind === 'service' ? 'Ex.: Gestão de Redes Sociais' : 'Ex.: Qual o prazo de entrega?'
              }
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
            />
          </div>
          {newKind === 'service' && (
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Valor (opcional)</label>
              <input
                type="text"
                maxLength={80}
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                placeholder="Ex.: R$ 990/mês"
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
          )}
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {newKind === 'service' ? 'Descrição *' : 'Resposta oficial *'}
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                maxLength={2000}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="Detalhes que o bot deve responder..."
                className="flex-1 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
              <button
                type="submit"
                disabled={addingItem}
                className="inline-flex items-center gap-1 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Salvar
              </button>
            </div>
          </div>
        </form>

        {knowledge.length === 0 ? (
          <div className="p-6 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 text-center space-y-2">
            <p className="text-sm font-semibold text-indigo-950 dark:text-indigo-200">
              O atendimento já está usando todos os {COMPLETE_BOT_PLAYBOOK.length} cenários de vendas e FAQ automaticamente!
            </p>
            <p className="text-xs text-indigo-800/80 dark:text-indigo-300/80">
              Clique em &quot;Carregar todos os {COMPLETE_BOT_PLAYBOOK.length} cenários editáveis&quot; acima se quiser personalizar preços e respostas.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {knowledge.map((item) => (
              <div key={item.id} className="py-3.5 flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900 dark:text-white">{item.title}</span>
                    <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                    <span
                      className={`text-xs font-semibold ${
                        item.kind === 'service'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-indigo-700 dark:text-indigo-400'
                      }`}
                    >
                      {item.kind === 'service' ? 'Serviço' : 'FAQ'}
                    </span>
                    {item.priceLabel && (
                      <>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="text-xs font-mono font-semibold text-sky-700 dark:text-sky-400">
                          {item.priceLabel}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{item.content}</p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void updateKnowledgeItem(ownerId, item.id, { active: !item.active })
                    }
                    className={`text-xs font-semibold whitespace-nowrap ${
                      item.active
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {item.active ? 'Ativo' : 'Pausado'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeKnowledgeItem(ownerId, item.id)}
                    aria-label="Excluir item"
                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Company Profile & Bot Behavior */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-xs">
        <div className="mb-5">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Dados da empresa e roteiro do bot</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Ajuste o nome, horário da agenda, boas-vindas e perguntas de qualificação.
          </p>
        </div>

        <form onSubmit={handleSaveConfig} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nome da empresa *</label>
              <input
                type="text"
                required
                maxLength={120}
                value={form.companyName}
                onChange={(e) => setForm((f) => ({ ...f, companyName: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Segmento / Nicho</label>
              <input
                type="text"
                maxLength={120}
                value={form.segment}
                onChange={(e) => setForm((f) => ({ ...f, segment: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Descrição da empresa</label>
            <textarea
              rows={2}
              maxLength={2000}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Horário comercial</label>
              <input
                type="text"
                required
                maxLength={160}
                value={form.businessHours}
                onChange={(e) => setForm((f) => ({ ...f, businessHours: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Início agenda (hora)</label>
              <input
                type="number"
                min={0}
                max={22}
                value={form.workStartHour}
                onChange={(e) => setForm((f) => ({ ...f, workStartHour: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Fim agenda (hora)</label>
              <input
                type="number"
                min={1}
                max={24}
                value={form.workEndHour}
                onChange={(e) => setForm((f) => ({ ...f, workEndHour: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Duração reunião</label>
              <select
                value={form.slotDurationMinutes}
                onChange={(e) => setForm((f) => ({ ...f, slotDurationMinutes: Number(e.target.value) }))}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              >
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mensagem de boas-vindas</label>
              <textarea
                rows={2}
                required
                maxLength={1000}
                value={form.welcomeMessage}
                onChange={(e) => setForm((f) => ({ ...f, welcomeMessage: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Mensagem de transbordo humano</label>
              <textarea
                rows={2}
                required
                maxLength={1000}
                value={form.handoffMessage}
                onChange={(e) => setForm((f) => ({ ...f, handoffMessage: e.target.value }))}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Perguntas de qualificação de leads (uma por linha, até 8)
            </label>
            <textarea
              rows={3}
              value={questionsText}
              onChange={(e) => setQuestionsText(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white rounded-xl"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{configNotice || ''}</span>
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {savingConfig ? 'Salvando...' : 'Salvar configurações'}
            </button>
          </div>
        </form>
      </section>

      {/* Section 3: Official Meta WhatsApp Business Cloud API Integration */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              API oficial do WhatsApp Business (Meta Cloud API)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Copie o webhook para o painel Meta for Developers e configure as chaves nas variáveis de ambiente do servidor.
            </p>
          </div>
          <button
            type="button"
            onClick={handlePullNow}
            disabled={pulling}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 rounded-xl transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${pulling ? 'animate-spin' : ''}`} />
            Sincronizar webhook
          </button>
        </div>

        {pullNotice && <p className="text-xs font-medium text-emerald-800 dark:text-emerald-400">{pullNotice}</p>}

        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
            URL do Webhook (Meta Cloud API)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={whatsappStatus?.webhookUrl || `${window.location.origin}/api/whatsapp/webhook`}
              className="flex-1 px-3.5 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200"
            />
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors whitespace-nowrap"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedUrl ? 'Copiado' : 'Copiar URL'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-4 font-semibold">Variável no servidor</th>
                <th className="py-2 pr-4 font-semibold">Função</th>
                <th className="py-2 text-right font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {[
                {
                  key: 'WHATSAPP_ACCESS_TOKEN',
                  desc: 'Token de acesso da Meta Graph API',
                  ok: Boolean(whatsappStatus?.configured.accessToken),
                },
                {
                  key: 'WHATSAPP_PHONE_NUMBER_ID',
                  desc: 'ID do número comercial no WhatsApp Manager',
                  ok: Boolean(whatsappStatus?.configured.phoneNumberId),
                },
                {
                  key: 'WHATSAPP_VERIFY_TOKEN',
                  desc: 'Token secreto da verificação inicial do webhook',
                  ok: Boolean(whatsappStatus?.configured.verifyToken),
                },
                {
                  key: 'WHATSAPP_APP_SECRET',
                  desc: 'Chave secreta para validação HMAC da Meta',
                  ok: Boolean(whatsappStatus?.configured.appSecret),
                },
              ].map((row) => (
                <tr key={row.key}>
                  <td className="py-2.5 pr-4 font-mono text-slate-900 dark:text-white">{row.key}</td>
                  <td className="py-2.5 pr-4 text-slate-600 dark:text-slate-300">{row.desc}</td>
                  <td
                    className={`py-2.5 text-right font-semibold ${
                      row.ok
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {row.ok ? 'Configurada' : 'Pendente'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
