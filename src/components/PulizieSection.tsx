import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  UserCheck,
  X,
} from 'lucide-react';
import {
  PULIZIE_MACRO_ZONE,
  PuliziaRecord,
  ZonaPulizia,
} from '../types/haccp';
import {
  formatTimeIT,
  getSavedOperator,
  isAfterPulizieAutoDeadline,
  isInPulizieAfternoonWindow,
  saveOperator,
  supabase,
} from '../lib/supabase';

interface PulizieSectionProps {
  records: PuliziaRecord[];
  loading: boolean;
  onRecordSaved: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
}

const ELEMENTO_MACRO_ZONA = 'Pulizia completa area';

export function PulizieSection({
  records,
  loading,
  onRecordSaved,
  onSupabaseError,
}: PulizieSectionProps) {
  const [operatore, setOperatore] = useState<string>(() => getSavedOperator());
  const [savingZona, setSavingZona] = useState<ZonaPulizia | null>(null);
  const [pendingZona, setPendingZona] = useState<ZonaPulizia | null>(null);
  const [modalOperatore, setModalOperatore] = useState<string>(() =>
    getSavedOperator()
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const salvaSpunta = async (zona: ZonaPulizia, opNome: string) => {
    setSavingZona(zona);
    setFeedback(null);

    try {
      const trimmed = opNome.trim();
      saveOperator(trimmed);
      setOperatore(trimmed);

      const { error } = await supabase.from('pulizie').insert([
        {
          zona,
          elemento: ELEMENTO_MACRO_ZONA,
          operatore: trimmed,
        },
      ]);

      if (error) {
        onSupabaseError(error);
        setFeedback({
          type: 'error',
          text: `Errore nel salvataggio per "${zona}": ${error.message}`,
        });
        return;
      }

      setFeedback({
        type: 'success',
        text: `Pulizia "${zona}" registrata alle ${new Date().toLocaleTimeString('it-IT', {
          hour: '2-digit',
          minute: '2-digit',
        })} da ${trimmed}.`,
      });
      await onRecordSaved();
    } catch (err) {
      onSupabaseError(err);
      setFeedback({
        type: 'error',
        text: 'Errore imprevisto durante il salvataggio.',
      });
    } finally {
      setSavingZona(null);
    }
  };

  const handleZonaClick = (zona: ZonaPulizia) => {
    if (savingZona) return;
    if (!operatore.trim()) {
      setModalOperatore('');
      setPendingZona(zona);
      return;
    }
    void salvaSpunta(zona, operatore);
  };

  const handleConfirmModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingZona || !modalOperatore.trim()) return;
    const zona = pendingZona;
    const nome = modalOperatore.trim();
    setPendingZona(null);
    await salvaSpunta(zona, nome);
  };

  const getLatestForZona = (zona: ZonaPulizia) =>
    records.find((r) => r.zona === zona || r.elemento === zona);

  const zoneCompletateCount = PULIZIE_MACRO_ZONE.filter((z) =>
    Boolean(getLatestForZona(z.zona))
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Checklist Pulizie & Sanificazione
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Tocca una delle 3 macro-zone una volta completata la pulizia dell&apos;area per registrarla con data e ora.
          </p>
        </div>

        <span className="font-mono-tabular text-sm font-bold text-[#0F294A] bg-white border border-slate-200 rounded-xl px-4 py-2.5 self-start sm:self-auto shrink-0">
          {zoneCompletateCount}/{PULIZIE_MACRO_ZONE.length} zone completate oggi
        </span>
      </div>

      {/* Operatore attivo */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F294A] text-white">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-semibold text-slate-500">
              Operatore Corrente (ricordato automaticamente)
            </p>
            <p className="text-base font-bold text-slate-900">
              {operatore.trim() ? operatore : 'Nessun operatore impostato'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <input
            type="text"
            value={operatore}
            onChange={(e) => {
              setOperatore(e.target.value);
              saveOperator(e.target.value);
            }}
            placeholder="Nome operatore..."
            aria-label="Nome operatore pulizie"
            className="min-h-[48px] flex-1 sm:w-56 rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
          />
        </div>
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs sm:text-sm font-medium text-[#0F294A] flex items-start gap-2.5">
        <Clock className="h-4 w-4 shrink-0 mt-0.5" />
        <p>
          <strong>Fascia pulizie pomeridiana (13:00 – 18:00):</strong>{' '}
          {isInPulizieAfternoonWindow()
            ? 'Fascia pomeridiana attiva. Se non completate entro le 23:00, le aree mancanti vengono registrate automaticamente.'
            : isAfterPulizieAutoDeadline()
            ? 'Ore 23:00 raggiunte: le eventuali macro-zone mancanti vengono registrate automaticamente.'
            : 'La compilazione automatica delle pulizie avviene nella fascia 13:00 – 18:00; se non effettuata entro le 23:00 verrà completata in automatico.'}
        </p>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-900'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
          ) : (
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 3 Macro-Zone Checklist */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {PULIZIE_MACRO_ZONE.map((item, idx) => {
          const isSaving = savingZona === item.zona;
          const latest = getLatestForZona(item.zona);
          const done = Boolean(latest);

          return (
            <button
              key={item.zona}
              type="button"
              disabled={Boolean(savingZona)}
              onClick={() => handleZonaClick(item.zona)}
              className={`min-h-[156px] rounded-2xl p-5 sm:p-6 text-left transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between border ${
                done
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100/70'
                  : 'border-slate-200 bg-white text-slate-900 hover:border-[#0F294A]/50 hover:bg-blue-50/30'
              } disabled:opacity-60`}
            >
              <div className="space-y-2 w-full">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="font-mono-tabular text-xs font-bold text-slate-400 block">
                      0{idx + 1}.
                    </span>
                    <h3 className="text-lg sm:text-xl font-bold leading-tight mt-0.5">
                      {item.zona}
                    </h3>
                  </div>
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                      done
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-300 bg-slate-50 text-slate-500'
                    }`}
                  >
                    {isSaving ? (
                      <Clock className="h-5 w-5 animate-spin" />
                    ) : done ? (
                      <Check className="h-6 w-6 stroke-[2.75]" />
                    ) : (
                      <ClipboardCheck className="h-5 w-5" />
                    )}
                  </span>
                </div>
                <p
                  className={`text-xs sm:text-sm leading-relaxed ${
                    done ? 'text-emerald-900/80' : 'text-slate-500'
                  }`}
                >
                  {item.descrizione}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-200/70 w-full text-xs font-semibold">
                {isSaving ? (
                  <span className="text-[#0F294A]">Salvataggio su Supabase...</span>
                ) : latest ? (
                  <span className="text-emerald-800 flex items-center justify-between gap-2">
                    <span>
                      Completata alle{' '}
                      <span className="font-mono-tabular font-bold">
                        {formatTimeIT(latest.created_at)}
                      </span>
                    </span>
                    <span className="truncate">Op. {latest.operatore}</span>
                  </span>
                ) : (
                  <span className="text-[#0F294A] font-bold">
                    Tocca per confermare pulizia area →
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Storico Pulizie di Oggi */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between pb-4 border-b border-slate-100">
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Registro Pulizie di Oggi
          </h3>
          <span className="font-mono-tabular text-xs font-semibold text-slate-500">
            {records.length} registrazioni
          </span>
        </div>

        {loading && records.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Caricamento registro pulizie...
          </p>
        ) : records.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Nessuna pulizia registrata oggi. Tocca una delle 3 macro-zone qui sopra per registrarla.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="py-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-tabular text-xs font-bold text-slate-500">
                    {formatTimeIT(rec.created_at)}
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-bold text-slate-900">{rec.zona}</span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-sm text-slate-600">{rec.elemento}</span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    Op. {rec.operatore}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 whitespace-nowrap shrink-0">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Completato</span>
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Operator Prompt Modal when no operator is set */}
      {pendingZona && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
        >
          <form
            onSubmit={handleConfirmModal}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Chi sta effettuando la pulizia?
                </h3>
                <p className="text-sm text-slate-500 mt-0.5">
                  {pendingZona} · {ELEMENTO_MACRO_ZONA}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingZona(null)}
                aria-label="Chiudi"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <input
              type="text"
              autoFocus
              required
              value={modalOperatore}
              onChange={(e) => setModalOperatore(e.target.value)}
              placeholder="Inserisci il tuo nome (es. Giulia)"
              className="w-full min-h-[52px] rounded-xl border border-slate-300 px-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            />

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setPendingZona(null)}
                className="flex-1 min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Annulla
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[48px] rounded-xl bg-[#0F294A] px-4 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
              >
                Conferma Pulizia
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
