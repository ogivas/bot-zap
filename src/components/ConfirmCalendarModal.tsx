import { CalendarCheck, CalendarX, X } from 'lucide-react';

export interface CalendarConfirmationRequest {
  mode: 'create' | 'delete';
  title: string;
  description: string;
  startIso?: string;
  endIso?: string;
  attendeeEmail?: string;
  customerName?: string;
  onConfirm: () => Promise<void>;
}

interface Props {
  request: CalendarConfirmationRequest | null;
  isBusy: boolean;
  onCancel: () => void;
  onProceed: () => void;
}

function formatDateTimePt(iso?: string): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function ConfirmCalendarModal({ request, isBusy, onCancel, onProceed }: Props) {
  if (!request) return null;

  const isDelete = request.mode === 'delete';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendar-confirm-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-2.5">
            {isDelete ? (
              <CalendarX className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
            ) : (
              <CalendarCheck className="w-5 h-5 text-teal-700 dark:text-emerald-400 shrink-0" />
            )}
            <h3 id="calendar-confirm-title" className="text-lg font-semibold text-slate-900 dark:text-white">
              {isDelete ? 'Confirmar cancelamento no Google Agenda' : 'Confirmar criação no Google Agenda'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            aria-label="Fechar"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed mb-5">
          {request.description}
        </p>

        <div className="border-t border-b border-slate-200 dark:border-slate-800 py-4 space-y-2.5 text-sm mb-6">
          <div className="flex justify-between gap-4">
            <span className="text-slate-500 dark:text-slate-400">Evento</span>
            <span className="font-medium text-slate-900 dark:text-white text-right">{request.title}</span>
          </div>
          {request.customerName && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Cliente</span>
              <span className="font-medium text-slate-900 dark:text-white text-right">{request.customerName}</span>
            </div>
          )}
          {request.startIso && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Início</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white text-right">
                {formatDateTimePt(request.startIso)}
              </span>
            </div>
          )}
          {request.endIso && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Término</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-white text-right">
                {formatDateTimePt(request.endIso)}
              </span>
            </div>
          )}
          {request.attendeeEmail && (
            <div className="flex justify-between gap-4">
              <span className="text-slate-500 dark:text-slate-400">Convidado</span>
              <span className="font-mono text-slate-900 dark:text-white text-right truncate max-w-[260px]">
                {request.attendeeEmail}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onProceed}
            disabled={isBusy}
            className={`px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors whitespace-nowrap disabled:opacity-60 ${
              isDelete ? 'bg-red-600 hover:bg-red-700' : 'bg-teal-700 hover:bg-teal-800'
            }`}
          >
            {isBusy
              ? 'Processando...'
              : isDelete
                ? 'Confirmar cancelamento'
                : 'Confirmar e criar evento'}
          </button>
        </div>
      </div>
    </div>
  );
}
