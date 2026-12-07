import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  PULIZIE_MACRO_ZONE,
  PULIZIE_MENSILI_HACCP,
  PULIZIE_SETTIMANALI_HACCP,
  PuliziaPeriodicaItem,
  PuliziaRecord,
  ZonaPulizia,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  AUTO_FULL_23_DATE_KEY,
  AUTO_MONTHLY_PULIZIE_KEY,
  AUTO_WEEKLY_PULIZIE_KEY,
  formatDateIT,
  formatTimeIT,
  getMonthKey,
  getSavedOperator,
  getTodayDateKey,
  getWeekBoundsISO,
  isAfterMonthlyPulizieDeadline,
  isAfterPulizieAutoDeadline,
  isAfterWeeklyPulizieDeadline,
  isDailyZonaPuliziaRecord,
  isPeriodicPuliziaRecord,
  matchesPeriodicPulizia,
  saveOperator,
  supabase,
} from '../lib/supabase';
import { ConfirmActionModal } from './ConfirmActionModal';

interface PulizieSectionProps {
  records: PuliziaRecord[];
  weekRecords?: PuliziaRecord[];
  monthRecords?: PuliziaRecord[];
  loading: boolean;
  onRecordSaved: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
}

const ELEMENTO_MACRO_ZONA = 'Pulizia completa area';

type PuliziaFilter = 'tutte' | 'giornaliere' | 'settimanali' | 'mensili';

type PendingAction =
  | { kind: 'daily'; zona: ZonaPulizia }
  | { kind: 'periodic'; item: PuliziaPeriodicaItem };

const MESI_IT = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
];

export function PulizieSection({
  records,
  weekRecords = records,
  monthRecords = records,
  loading,
  onRecordSaved,
  onSupabaseError,
}: PulizieSectionProps) {
  const [operatore, setOperatore] = useState<string>(() => getSavedOperator());
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(
    null
  );
  const [modalOperatore, setModalOperatore] = useState<string>(() =>
    getSavedOperator()
  );
  const [filter, setFilter] = useState<PuliziaFilter>('tutte');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    action: PendingAction;
    label: string;
    existingInfo: string;
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { mode: 'single'; record: PuliziaRecord }
    | { mode: 'clear' }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const salvaSpuntaGiornaliera = async (zona: ZonaPulizia, opNome: string) => {
    setSavingKey(`daily-${zona}`);
    setFeedback(null);

    try {
      const trimmed = opNome.trim();
      saveOperator(trimmed);
      setOperatore(trimmed);

      const { error } = await supabase.from('pulizie').insert([
        {
          zona,
          elemento: ELEMENTO_MACRO_ZONA,
          frequenza: 'giornaliera',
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
        text: `Pulizia "${zona}" registrata alle ${new Date().toLocaleTimeString(
          'it-IT',
          {
            hour: '2-digit',
            minute: '2-digit',
          }
        )} da ${trimmed}.`,
      });
      await onRecordSaved();
    } catch (err) {
      onSupabaseError(err);
      setFeedback({
        type: 'error',
        text: 'Errore imprevisto durante il salvataggio.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  const salvaSpuntaPeriodica = async (
    item: PuliziaPeriodicaItem,
    opNome: string
  ) => {
    setSavingKey(item.id);
    setFeedback(null);

    try {
      const trimmed = opNome.trim();
      saveOperator(trimmed);
      setOperatore(trimmed);

      const { error } = await supabase.from('pulizie').insert([
        {
          zona: item.zonaTag,
          elemento: item.elemento,
          frequenza: item.frequenza,
          operatore: trimmed,
        },
      ]);

      if (error) {
        onSupabaseError(error);
        setFeedback({
          type: 'error',
          text: `Errore nel salvataggio pulizia ${item.frequenza}: ${error.message}`,
        });
        return;
      }

      setFeedback({
        type: 'success',
        text: `Pulizia ${item.frequenza} "${item.elemento}" registrata alle ${new Date().toLocaleTimeString(
          'it-IT',
          {
            hour: '2-digit',
            minute: '2-digit',
          }
        )} da ${trimmed}.`,
      });
      await onRecordSaved();
    } catch (err) {
      onSupabaseError(err);
      setFeedback({
        type: 'error',
        text: 'Errore imprevisto durante il salvataggio.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  const proceedWithAction = (action: PendingAction) => {
    if (!operatore.trim()) {
      setModalOperatore('');
      setPendingAction(action);
      return;
    }
    if (action.kind === 'daily') {
      void salvaSpuntaGiornaliera(action.zona, operatore);
    } else {
      void salvaSpuntaPeriodica(action.item, operatore);
    }
  };

  const handleZonaClick = (zona: ZonaPulizia) => {
    if (savingKey) return;
    const existing = getLatestForZona(zona);
    if (existing) {
      setDuplicateConfirm({
        action: { kind: 'daily', zona },
        label: zona,
        existingInfo: `già inserito oggi alle ${formatTimeIT(
          existing.created_at
        )} (Op. ${existing.operatore})`,
      });
      return;
    }
    proceedWithAction({ kind: 'daily', zona });
  };

  const handlePeriodicClick = (item: PuliziaPeriodicaItem) => {
    if (savingKey) return;
    const existing =
      item.frequenza === 'settimanale'
        ? getLatestWeekly(item)
        : getLatestMonthly(item);
    if (existing) {
      const sameDay =
        getTodayDateKey(new Date(existing.created_at)) === getTodayDateKey();
      setDuplicateConfirm({
        action: { kind: 'periodic', item },
        label: item.elemento,
        existingInfo: sameDay
          ? `già inserito oggi alle ${formatTimeIT(existing.created_at)} (Op. ${
              existing.operatore
            })`
          : `già inserito il ${formatDateIT(
              existing.created_at
            )} alle ${formatTimeIT(existing.created_at)} (Op. ${
              existing.operatore
            })`,
      });
      return;
    }
    proceedWithAction({ kind: 'periodic', item });
  };

  const handleConfirmModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingAction || !modalOperatore.trim()) return;
    const action = pendingAction;
    const nome = modalOperatore.trim();
    setPendingAction(null);
    if (action.kind === 'daily') {
      await salvaSpuntaGiornaliera(action.zona, nome);
    } else {
      await salvaSpuntaPeriodica(action.item, nome);
    }
  };

  const getLatestForZona = (zona: ZonaPulizia) =>
    records.find((r) => isDailyZonaPuliziaRecord(r, zona));

  const getLatestWeekly = (item: PuliziaPeriodicaItem) =>
    weekRecords.find((r) => matchesPeriodicPulizia(r, item));

  const getLatestMonthly = (item: PuliziaPeriodicaItem) =>
    monthRecords.find((r) => matchesPeriodicPulizia(r, item));

  const zoneCompletateCount = PULIZIE_MACRO_ZONE.filter((z) =>
    Boolean(getLatestForZona(z.zona))
  ).length;

  const settimanaliCompletateCount = PULIZIE_SETTIMANALI_HACCP.filter((item) =>
    Boolean(getLatestWeekly(item))
  ).length;

  const mensiliCompletateCount = PULIZIE_MENSILI_HACCP.filter((item) =>
    Boolean(getLatestMonthly(item))
  ).length;

  const now = new Date();
  const weekInfo = getWeekBoundsISO(now);
  const currentMonthLabel = `${MESI_IT[now.getMonth()]} ${now.getFullYear()}`;

  // Unified recent log: today's cleanings + periodic cleanings from current week/month
  const mergedHistoryMap = new Map<string, PuliziaRecord>();
  for (const r of [...records, ...weekRecords, ...monthRecords]) {
    if (isPeriodicPuliziaRecord(r) || records.some((t) => String(t.id) === String(r.id))) {
      mergedHistoryMap.set(String(r.id), r);
    }
  }
  const historyRecords = Array.from(mergedHistoryMap.values()).sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setDeleting(true);
    setFeedback(null);
    try {
      if (deleteConfirm.mode === 'single') {
        const { error } = await supabase
          .from('pulizie')
          .delete()
          .eq('id', deleteConfirm.record.id);
        if (error) {
          onSupabaseError(error);
          setFeedback({
            type: 'error',
            text: `Eliminazione non riuscita: ${error.message}`,
          });
          return;
        }
      } else {
        const ids = historyRecords.map((r) => r.id);
        if (ids.length > 0) {
          const { error } = await supabase
            .from('pulizie')
            .delete()
            .in('id', ids);
          if (error) {
            onSupabaseError(error);
            setFeedback({
              type: 'error',
              text: `Cancellazione registro non riuscita: ${error.message}`,
            });
            return;
          }
        }
      }

      const currentNow = new Date();
      try {
        if (isAfterPulizieAutoDeadline(currentNow)) {
          localStorage.setItem(
            AUTO_FULL_23_DATE_KEY,
            getTodayDateKey(currentNow)
          );
        }
        if (isAfterWeeklyPulizieDeadline(currentNow)) {
          localStorage.setItem(
            AUTO_WEEKLY_PULIZIE_KEY,
            getWeekBoundsISO(currentNow).weekKey
          );
        }
        if (isAfterMonthlyPulizieDeadline(currentNow)) {
          localStorage.setItem(
            AUTO_MONTHLY_PULIZIE_KEY,
            getMonthKey(currentNow)
          );
        }
      } catch {
        // Ignore storage restrictions
      }

      setFeedback({
        type: 'success',
        text:
          deleteConfirm.mode === 'single'
            ? `Pulizia "${deleteConfirm.record.zona}" eliminata dal registro.`
            : 'Registro pulizie cancellato.',
      });
      setDeleteConfirm(null);
      await onRecordSaved();
    } catch (err) {
      onSupabaseError(err);
      setFeedback({
        type: 'error',
        text: 'Errore imprevisto durante la cancellazione.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Checklist Pulizie &amp; Sanificazione HACCP
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Registra le pulizie giornaliere (3 macro-zone), le pulizie settimanali obbligatorie e quelle mensili HACCP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-[#0F294A] bg-white border border-slate-200 rounded-xl px-3.5 py-2">
            Oggi {zoneCompletateCount}/{PULIZIE_MACRO_ZONE.length}
          </span>
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-[#0F294A] bg-white border border-slate-200 rounded-xl px-3.5 py-2">
            Sett. {settimanaliCompletateCount}/{PULIZIE_SETTIMANALI_HACCP.length}
          </span>
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-[#0F294A] bg-white border border-slate-200 rounded-xl px-3.5 py-2">
            Mese {mensiliCompletateCount}/{PULIZIE_MENSILI_HACCP.length}
          </span>
        </div>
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

      {/* Filter Segmented Control */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-1.5">
        {(
          [
            { id: 'tutte', label: 'Tutte le Pulizie' },
            {
              id: 'giornaliere',
              label: `Giornaliere (${zoneCompletateCount}/${PULIZIE_MACRO_ZONE.length})`,
            },
            {
              id: 'settimanali',
              label: `Settimanali (${settimanaliCompletateCount}/${PULIZIE_SETTIMANALI_HACCP.length})`,
            },
            {
              id: 'mensili',
              label: `Mensili (${mensiliCompletateCount}/${PULIZIE_MENSILI_HACCP.length})`,
            },
          ] as { id: PuliziaFilter; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[46px] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer truncate ${
              filter === tab.id
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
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

      {/* 1. PULIZIE GIORNALIERE */}
      {(filter === 'tutte' || filter === 'giornaliere') && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-[#0F294A]" />
                <span>Pulizie Giornaliere (3 Macro-Zone)</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Obbligatorie a fine servizio giornaliero per tutte le aree operative.
              </p>
            </div>
            <span className="font-mono-tabular text-xs font-bold rounded-lg bg-slate-100 text-slate-800 px-3 py-1.5 self-start sm:self-auto">
              {zoneCompletateCount}/{PULIZIE_MACRO_ZONE.length} completate oggi
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {PULIZIE_MACRO_ZONE.map((item, idx) => {
              const isSaving = savingKey === `daily-${item.zona}`;
              const latest = getLatestForZona(item.zona);
              const done = Boolean(latest);

              return (
                <button
                  key={item.zona}
                  type="button"
                  disabled={Boolean(savingKey)}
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
                        <h4 className="text-lg sm:text-xl font-bold leading-tight mt-0.5">
                          {item.zona}
                        </h4>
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
                      <span className="text-[#0F294A]">
                        Salvataggio su Supabase...
                      </span>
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
        </section>
      )}

      {/* 2. PULIZIE SETTIMANALI OBBLIGATORIE HACCP */}
      {(filter === 'tutte' || filter === 'settimanali') && (
        <section className="space-y-4 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-[#0F294A]" />
                <span>Pulizie Settimanali Obbligatorie HACCP</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Settimana corrente: Lun {weekInfo.mondayLabel} – Dom{' '}
                {weekInfo.sundayLabel}
              </p>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold rounded-lg px-3 py-1.5 self-start sm:self-auto ${
                settimanaliCompletateCount === PULIZIE_SETTIMANALI_HACCP.length
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-blue-50 text-[#0F294A] border border-blue-200'
              }`}
            >
              {settimanaliCompletateCount}/{PULIZIE_SETTIMANALI_HACCP.length}{' '}
              completate questa settimana
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PULIZIE_SETTIMANALI_HACCP.map((item, idx) => {
              const isSaving = savingKey === item.id;
              const latest = getLatestWeekly(item);
              const done = Boolean(latest);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={Boolean(savingKey)}
                  onClick={() => handlePeriodicClick(item)}
                  className={`min-h-[146px] rounded-2xl p-5 text-left transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between border ${
                    done
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100/70'
                      : 'border-slate-200 bg-white text-slate-900 hover:border-[#0F294A]/50 hover:bg-blue-50/30'
                  } disabled:opacity-60`}
                >
                  <div className="space-y-2 w-full">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular text-xs font-bold text-slate-400">
                            S0{idx + 1}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-[#0F294A]">
                            {item.reparto}
                          </span>
                        </div>
                        <h4 className="text-base font-bold leading-snug mt-1">
                          {item.elemento}
                        </h4>
                      </div>
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          done
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-300 bg-slate-50 text-slate-500'
                        }`}
                      >
                        {isSaving ? (
                          <Clock className="h-5 w-5 animate-spin" />
                        ) : done ? (
                          <Check className="h-5 w-5 stroke-[2.75]" />
                        ) : (
                          <Sparkles className="h-5 w-5" />
                        )}
                      </span>
                    </div>
                    <p
                      className={`text-xs leading-relaxed ${
                        done ? 'text-emerald-900/80' : 'text-slate-500'
                      }`}
                    >
                      {item.descrizione}
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-200/70 w-full text-xs font-semibold">
                    {isSaving ? (
                      <span className="text-[#0F294A]">
                        Salvataggio su Supabase...
                      </span>
                    ) : latest ? (
                      <span className="text-emerald-800 flex items-center justify-between gap-2">
                        <span className="font-mono-tabular">
                          Fatta il {formatDateIT(latest.created_at)} ·{' '}
                          {formatTimeIT(latest.created_at)}
                        </span>
                        <span className="truncate">Op. {latest.operatore}</span>
                      </span>
                    ) : (
                      <span className="text-[#0F294A] font-bold">
                        Tocca per registrare pulizia settimanale →
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. PULIZIE MENSILI OBBLIGATORIE HACCP */}
      {(filter === 'tutte' || filter === 'mensili') && (
        <section className="space-y-4 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[#0F294A]" />
                <span>Pulizie Mensili Obbligatorie HACCP</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 capitalize">
                Periodo: {currentMonthLabel}
              </p>
            </div>
            <span
              className={`font-mono-tabular text-xs font-bold rounded-lg px-3 py-1.5 self-start sm:self-auto ${
                mensiliCompletateCount === PULIZIE_MENSILI_HACCP.length
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-blue-50 text-[#0F294A] border border-blue-200'
              }`}
            >
              {mensiliCompletateCount}/{PULIZIE_MENSILI_HACCP.length} completate
              nel mese
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {PULIZIE_MENSILI_HACCP.map((item, idx) => {
              const isSaving = savingKey === item.id;
              const latest = getLatestMonthly(item);
              const done = Boolean(latest);

              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={Boolean(savingKey)}
                  onClick={() => handlePeriodicClick(item)}
                  className={`min-h-[146px] rounded-2xl p-5 text-left transition-all cursor-pointer active:scale-[0.98] flex flex-col justify-between border ${
                    done
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100/70'
                      : 'border-slate-200 bg-white text-slate-900 hover:border-[#0F294A]/50 hover:bg-blue-50/30'
                  } disabled:opacity-60`}
                >
                  <div className="space-y-2 w-full">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular text-xs font-bold text-slate-400">
                            M0{idx + 1}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-[#0F294A]">
                            {item.reparto}
                          </span>
                        </div>
                        <h4 className="text-base font-bold leading-snug mt-1">
                          {item.elemento}
                        </h4>
                      </div>
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          done
                            ? 'bg-emerald-600 text-white'
                            : 'border border-slate-300 bg-slate-50 text-slate-500'
                        }`}
                      >
                        {isSaving ? (
                          <Clock className="h-5 w-5 animate-spin" />
                        ) : done ? (
                          <Check className="h-5 w-5 stroke-[2.75]" />
                        ) : (
                          <CalendarDays className="h-5 w-5" />
                        )}
                      </span>
                    </div>
                    <p
                      className={`text-xs leading-relaxed ${
                        done ? 'text-emerald-900/80' : 'text-slate-500'
                      }`}
                    >
                      {item.descrizione}
                    </p>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-200/70 w-full text-xs font-semibold">
                    {isSaving ? (
                      <span className="text-[#0F294A]">
                        Salvataggio su Supabase...
                      </span>
                    ) : latest ? (
                      <span className="text-emerald-800 flex items-center justify-between gap-2">
                        <span className="font-mono-tabular">
                          Fatta il {formatDateIT(latest.created_at)} ·{' '}
                          {formatTimeIT(latest.created_at)}
                        </span>
                        <span className="truncate">Op. {latest.operatore}</span>
                      </span>
                    ) : (
                      <span className="text-[#0F294A] font-bold">
                        Tocca per registrare pulizia mensile →
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Storico Pulizie (Oggi + Periodiche Settimanali/Mensili) */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Registro Pulizie (Oggi e Periodiche del Mese)
            </h3>
            <p className="text-xs text-slate-500">
              Include spunte giornaliere odierne e interventi settimanali/mensili del periodo corrente ·{' '}
              <span className="font-mono-tabular font-semibold">
                {historyRecords.length} registrazioni
              </span>
            </p>
          </div>
          {historyRecords.length > 0 && (
            <button
              type="button"
              onClick={() => setDeleteConfirm({ mode: 'clear' })}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Cancella Registro</span>
            </button>
          )}
        </div>

        {loading && historyRecords.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Caricamento registro pulizie...
          </p>
        ) : historyRecords.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Nessuna pulizia registrata. Tocca una delle aree qui sopra per registrarla.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {historyRecords.map((rec) => {
              const isWeekly =
                rec.frequenza === 'settimanale' ||
                rec.zona === ZONA_PULIZIE_SETTIMANALI;
              const isMonthly =
                rec.frequenza === 'mensile' ||
                rec.zona === ZONA_PULIZIE_MENSILI;

              return (
                <div
                  key={rec.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono-tabular text-xs font-bold text-slate-500 whitespace-nowrap">
                      {formatDateIT(rec.created_at)} · {formatTimeIT(rec.created_at)}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${
                        isMonthly
                          ? 'bg-indigo-100 text-indigo-800'
                          : isWeekly
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-slate-100 text-[#0F294A]'
                      }`}
                    >
                      {isMonthly
                        ? 'Mensile'
                        : isWeekly
                        ? 'Settimanale'
                        : 'Giornaliera'}
                    </span>
                    <span className="font-bold text-slate-900">{rec.zona}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-sm text-slate-700">
                      {rec.elemento}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      Op. {rec.operatore}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 whitespace-nowrap">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Completato</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteConfirm({ mode: 'single', record: rec })
                      }
                      aria-label={`Elimina pulizia ${rec.zona}`}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Operator Prompt Modal when no operator is set */}
      {pendingAction && (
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
                  {pendingAction.kind === 'daily'
                    ? `${pendingAction.zona} · ${ELEMENTO_MACRO_ZONA}`
                    : `${pendingAction.item.zonaTag} · ${pendingAction.item.elemento}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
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
                onClick={() => setPendingAction(null)}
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

      <ConfirmActionModal
        open={Boolean(duplicateConfirm)}
        title="Controllo già inserito"
        message={
          duplicateConfirm
            ? `Il controllo "${duplicateConfirm.label}" risulta ${duplicateConfirm.existingInfo}. Continuare?`
            : ''
        }
        confirmLabel="Continua"
        tone="warning"
        onCancel={() => setDuplicateConfirm(null)}
        onConfirm={() => {
          if (!duplicateConfirm) return;
          const action = duplicateConfirm.action;
          setDuplicateConfirm(null);
          proceedWithAction(action);
        }}
      />

      <ConfirmActionModal
        open={Boolean(deleteConfirm)}
        title={
          deleteConfirm?.mode === 'single'
            ? 'Elimina Registrazione'
            : 'Cancella Registro Pulizie'
        }
        message={
          deleteConfirm?.mode === 'single'
            ? `Vuoi eliminare la pulizia "${deleteConfirm.record.zona} · ${deleteConfirm.record.elemento}" dal registro?`
            : `Vuoi cancellare tutte le ${historyRecords.length} registrazioni presenti nel registro pulizie?`
        }
        confirmLabel={
          deleteConfirm?.mode === 'single' ? 'Elimina' : 'Cancella Registro'
        }
        tone="danger"
        loading={deleting}
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
