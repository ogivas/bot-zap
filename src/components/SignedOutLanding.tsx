import { Calendar, MessageSquare, ShieldCheck, Sparkles, UserCheck } from 'lucide-react';

interface Props {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function SignedOutLanding({ onSignIn, isSigningIn, notice }: Props) {
  return (
    <div className="min-h-screen bg-[#F4F7FA] flex flex-col">
      <header className="w-full border-b border-slate-200/80 bg-white">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900 font-display">
              AtendeZap
            </span>
          </div>
          <span className="hidden sm:inline text-sm text-slate-500">
            WhatsApp Cloud API · Inteligência Artificial · Google Agenda
          </span>
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isSigningIn ? 'Conectando...' : 'Entrar com Google'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Vibrant Hero Panel */}
          <div className="lg:col-span-7 bg-gradient-to-br from-emerald-800 via-emerald-700 to-teal-700 text-white rounded-2xl p-8 lg:p-10 flex flex-col justify-between shadow-sm">
            <div className="space-y-5">
              <p className="text-sm font-medium text-emerald-100">
                Central inteligente de atendimento no WhatsApp
              </p>
              <h1 className="text-3xl lg:text-5xl font-bold tracking-tight leading-[1.12] text-balance">
                Atenda clientes em segundos, qualifique leads e agende no Google Agenda.
              </h1>
              <p className="text-base text-emerald-50/90 leading-relaxed max-w-xl">
                Entre com sua conta Google para testar o bot completo com respostas prontas, simular
                conversas reais, acompanhar atendimentos e conectar sua API oficial do WhatsApp Business.
              </p>
            </div>

            <div className="pt-8 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block' }}
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Conectando conta Google...' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
                <span className="text-xs text-emerald-100/90 max-w-xs">
                  Solicita acesso somente ao Google Calendar (eventos) e ao seu painel privado.
                </span>
              </div>

              {notice && (
                <div className="p-3.5 text-sm text-amber-950 bg-amber-100 border border-amber-300 rounded-lg">
                  {notice}
                </div>
              )}
            </div>
          </div>

          {/* Colorful Feature Cards Column */}
          <div className="lg:col-span-5 bg-white border border-slate-200/80 rounded-2xl p-7 shadow-sm flex flex-col justify-between space-y-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Tudo pronto para começar</h2>
              <p className="text-sm text-slate-500 mt-1">
                O bot já vem pré-configurado com 10 cenários de atendimento editáveis.
              </p>
            </div>

            <div className="space-y-4">
              <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-emerald-50/70">
                <span className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Respostas rápidas com IA</h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Responde planos, preços, formas de pagamento, prazos, garantia e LGPD em segundos.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-indigo-50/70">
                <span className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Qualificação e transbordo humano</h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Salva dados do cliente automaticamente e transfere para sua equipe quando necessário.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-sky-50/70">
                <span className="w-9 h-9 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Agendamento no Google Agenda</h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Mostra horários livres reais na conversa e confirma a reunião na sua agenda.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5 p-3.5 rounded-xl bg-amber-50/70">
                <span className="w-9 h-9 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">API oficial WhatsApp Cloud (Meta)</h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Webhook pronto para produção e simulador ao vivo para testar antes de conectar.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
