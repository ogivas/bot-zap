import { useState } from 'react';
import {
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { AuthExpiredError, fetchCalendarAvailability } from '../services/api.ts';
import type {
  Appointment,
  GoogleCalendarEvent,
  TimeSlot,
  WorkspaceConfig,
} from '../types.ts';

interface Props {
  config: WorkspaceConfig;
  appointments: Appointment[];
  calendarEvents: GoogleCalendarEvent[];
  calendarLoading: boolean;
  calendarError: string | null;
  onRefreshCalendar: () => void;
  onAuthExpired: () => void;
  onConfirmPendingAppointment: (apt: Appointment) => void;
  onRequestManualBooking: (params: {
    customerName: string;
    customerEmail: string;
    serviceName: string;
    startIso: string;
    endIso: string;
    notes: string;
  }) => void;
  onRequestCancelEvent: (params: {
    googleEventId: string;
    summary: string;
    startIso?: string;
    appointmentId?: string;
  }) => void;
}

function todayLocalDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function CalendarView({
  config,
  appointments,
  calendarEvents,
  calendarLoading,
  calendarError,
  onRefreshCalendar,
  onAuthExpired,
  onConfirmPendingAppointment,
  onRequestManualBooking,
  onRequestCancelEvent,
}: Props) {
  const [selectedDate, setSelectedDate] = useState(todayLocalDate());
  const [slots, setSlots] = useState<TimeSlot[] | null>(null);
  const [checkingSlots, setCheckingSlots] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [pickedSlot, setPickedSlot] = useState<TimeSlot | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [serviceName, setServiceName] = useState('Reunião de apresentação');
  const [notes, setNotes] = useState('');

  const handleCheckAvailability = async () => {
    setCheckingSlots(true);
    setSlotError(null);
    setPickedSlot(null);
    try {
      const res = await fetchCalendarAvailability({
        date: selectedDate,
        workStartHour: config.workStartHour,
        workEndHour: config.workEndHour,
        slotDurationMinutes: config.slotDurationMinutes,
      });
      setSlots(res.slots);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setSlotError(err instanceof Error ? err.message : 'Erro ao consultar horários.');
      }
    } finally {
      setCheckingSlots(false);
    }
  };

  const handleSubmitManualBooking = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pickedSlot || !customerName.trim() || !serviceName.trim()) return;
    onRequestManualBooking({
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      serviceName: serviceName.trim(),
      startIso: pickedSlot.startIso,
      endIso: pickedSlot.endIso,
      notes: notes.trim(),
    });
  };

  const pendingBotAppointments = appointments.filter((a) => a.status === 'pendente_confirmacao');

  return (
    <div className="space-y-6">
      {/* Pending bot proposals awaiting explicit Calendar confirmation */}
      {pendingBotAppointments.length > 0 && (
        <section className="bg-white border border-amber-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 bg-amber-50/70 border-b border-amber-200">
            <h2 className="text-sm font-semibold text-amber-950">
              Agendamentos propostos pelo bot aguardando confirmação no Google Agenda (
              <span className="font-mono tabular-nums">{pendingBotAppointments.length}</span>)
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {pendingBotAppointments.map((apt) => (
              <div
                key={apt.id}
                className="px-6 py-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900">
                    {apt.serviceName} · {apt.customerName}
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {new Date(apt.startIso).toLocaleString('pt-BR')}
                    {apt.customerEmail ? ` · ${apt.customerEmail}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onConfirmPendingAppointment(apt)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Confirmar no Google Agenda
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 7 cols: Real Google Calendar Events */}
        <section className="lg:col-span-7 bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 bg-sky-50/70 border-b border-sky-100 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-sky-950">Eventos no Google Agenda</h2>
              <p className="text-xs text-sky-800/80 mt-0.5">
                Agenda principal conectada · fuso America/Sao_Paulo
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshCalendar}
              disabled={calendarLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-900 bg-white border border-sky-200 hover:bg-sky-100 rounded-xl transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${calendarLoading ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
          </div>

          {calendarError ? (
            <div className="p-6 text-sm text-amber-800 bg-amber-50">{calendarError}</div>
          ) : calendarLoading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : calendarEvents.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">Agenda livre nos próximos dias</p>
              <p className="text-xs text-slate-500">
                Nenhum evento futuro encontrado no seu Google Calendar principal.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {calendarEvents.map((ev) => {
                const startRaw = ev.start?.dateTime ?? ev.start?.date ?? '';
                const matchedApt = appointments.find((a) => a.googleEventId === ev.id);
                return (
                  <div
                    key={ev.id}
                    className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {ev.summary || '(Sem título)'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                        <span className="font-mono tabular-nums">
                          {startRaw ? new Date(startRaw).toLocaleString('pt-BR') : '-'}
                        </span>
                        {matchedApt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-teal-700 font-medium">Agendado via AtendeZap</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {ev.htmlLink && ev.htmlLink.startsWith('https://') && (
                        <a
                          href={ev.htmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 text-slate-500 hover:text-teal-700 rounded-lg transition-colors"
                          title="Abrir no Google Calendar"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onRequestCancelEvent({
                            googleEventId: ev.id,
                            summary: ev.summary || '(Sem título)',
                            startIso: ev.start?.dateTime,
                            appointmentId: matchedApt?.id,
                          })
                        }
                        className="p-2 text-slate-400 hover:text-red-600 rounded-lg transition-colors"
                        title="Cancelar evento no Google Calendar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right 5 cols: Real Availability Checker & Manual Booking */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Consultar disponibilidade e agendar
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Horários livres calculados entre{' '}
              <span className="font-mono tabular-nums">
                {String(config.workStartHour).padStart(2, '0')}:00
              </span>{' '}
              e{' '}
              <span className="font-mono tabular-nums">
                {String(config.workEndHour).padStart(2, '0')}:00
              </span>{' '}
              ({config.slotDurationMinutes} min).
            </p>
          </div>

          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">Data</label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={handleCheckAvailability}
              disabled={checkingSlots}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
            >
              <Clock className="w-4 h-4" />
              {checkingSlots ? 'Consultando...' : 'Ver horários'}
            </button>
          </div>

          {slotError && <p className="text-xs text-red-700">{slotError}</p>}

          {slots !== null && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600">
                {slots.length > 0
                  ? `${slots.length} horários livres encontrados:`
                  : 'Nenhum horário livre disponível nesta data.'}
              </p>
              <div className="grid grid-cols-4 gap-2 max-h-44 overflow-y-auto">
                {slots.map((slot) => (
                  <button
                    key={slot.startIso}
                    type="button"
                    onClick={() => setPickedSlot(slot)}
                    className={`py-1.5 px-2 text-xs font-mono tabular-nums rounded-lg border transition-colors ${
                      pickedSlot?.startIso === slot.startIso
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white text-slate-800 border-slate-200 hover:border-teal-600'
                    }`}
                  >
                    {slot.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {pickedSlot && (
            <form onSubmit={handleSubmitManualBooking} className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs font-semibold text-teal-800">
                Horário selecionado:{' '}
                <span className="font-mono tabular-nums">
                  {selectedDate} às {pickedSlot.label}
                </span>
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Nome do cliente *</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">E-mail do convidado</label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="cliente@empresa.com.br"
                  className="w-full px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Assunto / Serviço *</label>
                <input
                  type="text"
                  required
                  value={serviceName}
                  onChange={(e) => setServiceName(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Observações</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
              >
                <CalendarPlus className="w-4 h-4" />
                Revisar e agendar no Google Calendar
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
