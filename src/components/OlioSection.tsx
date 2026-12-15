import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Droplet,
  Minus,
  Plus,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {
  ControlloOlioRecord,
  FriggitriceNome,
  OPERAZIONI_OLIO,
  TipoOperazioneOlio,
} from '../types/haccp';
import {
  AUTO_COMPILATION_ENABLED,
  AUTO_FULL_23_DATE_KEY,
  calculateTpmForFryer,
  formatDateStringIT,
  formatDateTimeIT,
  formatTimeIT,
  getSavedOperator,
  getTodayDateKey,
  isAfterPulizieAutoDeadline,
  saveOperator,
  supabase,
} from '../lib/supabase';
import { ConfirmActionModal } from './ConfirmActionModal';

interface OlioSectionProps {
  records: ControlloOlioRecord[];
  loading: boolean;
  onRecordSaved: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
}

export function OlioSection({
  records,
  loading,
  onRecordSaved,
  onSupabaseError,
}: OlioSectionProps) {
  const [friggitrice, setFriggitrice] = useState<FriggitriceNome>(
    'Friggitrice Gastronomia'
  );
  const [tipoOperazione, setTipoOperazione] = useState<TipoOperazioneOlio>(
    'Test TPM (% Composti Polari)'
  );
  const expectedTpmInfo = useMemo(
    () => calculateTpmForFryer(friggitrice, records),
    [friggitrice, records]
  );
  const [tpmStr, setTpmStr] = useState<string>(() =>
    String(calculateTpmForFryer('Friggitrice Gastronomia', records).tpm)
  );
  useEffect(() => {
    setTpmStr(String(expectedTpmInfo.tpm));
  }, [friggitrice, expectedTpmInfo.tpm]);
  const [operatore, setOperatore] = useState<string>(() => getSavedOperator());
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    existingTime: string;
    existingTpm: number | null;
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { mode: 'single'; record: ControlloOlioRecord }
    | { mode: 'clear' }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const isTestTpm = tipoOperazione === 'Test TPM (% Composti Polari)';

  const tpmNum = useMemo(() => {
    const normalized = tpmStr.replace(',', '.').trim();
    if (normalized === '' || normalized === '-') return Number.NaN;
    return Number.parseFloat(normalized);
  }, [tpmStr]);

  const isTpmValido = !Number.isNaN(tpmNum) && tpmNum >= 0;
  const olioEsausto = isTestTpm && isTpmValido && tpmNum > 25;
  const conforme = isTestTpm ? (isTpmValido ? tpmNum <= 25 : false) : true;

  const adjustTpm = (delta: number) => {
    const base = isTpmValido ? tpmNum : 0;
    const next = Math.max(0, Math.round((base + delta) * 100) / 100);
    setTpmStr(String(next));
  };

  const executeSaveOlio = async () => {
    const opTrimmed = operatore.trim();
    if (!opTrimmed) return;
    if (isTestTpm && !isTpmValido) return;

    setSubmitting(true);
    try {
      saveOperator(opTrimmed);

      const { error } = await supabase.from('controllo_olio').insert([
        {
          friggitrice,
          tipo_operazione: tipoOperazione,
          valore_tpm: isTestTpm ? tpmNum : null,
          conforme,
          operatore: opTrimmed,
        },
      ]);

      if (error) {
        onSupabaseError(error);
        setFeedback({
          type: 'error',
          text: `Salvataggio su Supabase non riuscito: ${error.message}`,
        });
        return;
      }

      setFeedback({
        type: conforme ? 'success' : 'error',
        text: isTestTpm
          ? `${friggitrice}: Test TPM ${tpmNum}% registrato (${
              conforme ? 'Conforme' : 'OLIO ESAUSTO > 25%'
            }).`
          : `${friggitrice}: ${tipoOperazione} registrato correttamente.`,
      });
      await onRecordSaved();
    } catch (err) {
      onSupabaseError(err);
      setFeedback({
        type: 'error',
        text: 'Errore imprevisto durante il salvataggio.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (isTestTpm && !isTpmValido) {
      setFeedback({
        type: 'error',
        text: 'Inserisci un valore numerico valido per il Test TPM (%).',
      });
      return;
    }

    const opTrimmed = operatore.trim();
    if (!opTrimmed) {
      setFeedback({
        type: 'error',
        text: 'Inserisci il nome dell’operatore che esegue il controllo.',
      });
      return;
    }

    const todayKey = getTodayDateKey();
    const existingToday = records.find(
      (r) =>
        getTodayDateKey(new Date(r.created_at)) === todayKey &&
        r.friggitrice === friggitrice &&
        r.tipo_operazione === tipoOperazione
    );

    if (existingToday) {
      setDuplicateConfirm({
        existingTime: formatTimeIT(existingToday.created_at),
        existingTpm: existingToday.valore_tpm,
      });
      return;
    }

    await executeSaveOlio();
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setDeleting(true);
    setFeedback(null);
    try {
      if (deleteConfirm.mode === 'single') {
        const { error } = await supabase
          .from('controllo_olio')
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
        const ids = records.map((r) => r.id);
        if (ids.length > 0) {
          const { error } = await supabase
            .from('controllo_olio')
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

      if (isAfterPulizieAutoDeadline()) {
        try {
          localStorage.setItem(AUTO_FULL_23_DATE_KEY, getTodayDateKey());
        } catch {
          // Ignore storage restrictions
        }
      }

      setFeedback({
        type: 'success',
        text:
          deleteConfirm.mode === 'single'
            ? `Controllo "${deleteConfirm.record.friggitrice}" eliminato.`
            : 'Registro controlli olio cancellato.',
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
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
          Controllo Olio di Frittura
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Registra rapidamente i test TPM (% Composti Polari), la filtrazione o il cambio completo dell&apos;olio.
        </p>
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs sm:text-sm font-medium text-[#0F294A] flex items-start gap-2.5">
        <Clock className="h-4 w-4 shrink-0 mt-0.5" />
        <p>
          {AUTO_COMPILATION_ENABLED ? (
            <>
              <strong>Controllo automatico Test TPM (ore 23:00):</strong>{' '}
              {isAfterPulizieAutoDeadline()
                ? 'Ore 23:00 raggiunte: eventuale Test TPM mancante per Gastronomia e Pizzeria (Vasca SX / Vasca DX) viene completato in automatico.'
                : 'Se il Test TPM di una friggitrice o vasca (Gastronomia, Pizzeria SX, Pizzeria DX) non viene registrato manualmente entro le 23:00, verrà registrato automaticamente.'}
            </>
          ) : (
            <>
              <strong>Compilazione automatica sospesa fino a nuovo ordine:</strong>{' '}
              registra manualmente i Test TPM e i cambi olio per Gastronomia e Pizzeria (Vasca SX / Vasca DX).
            </>
          )}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6"
      >
        {/* 1. Friggitrice */}
        <div className="space-y-2.5">
          <label className="block text-sm font-bold text-slate-800">
            1. Friggitrice / Vasca
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
            <button
              type="button"
              onClick={() => {
                setFriggitrice('Friggitrice Gastronomia');
                setFeedback(null);
              }}
              className={`min-h-[60px] rounded-xl px-4 py-3 text-sm sm:text-base font-bold transition-all cursor-pointer ${
                friggitrice === 'Friggitrice Gastronomia'
                  ? 'bg-[#0F294A] text-white shadow-sm'
                  : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
              }`}
            >
              Friggitrice Gastronomia
            </button>

            <div className="space-y-1.5">
              <div className="text-xs font-bold text-slate-500">
                Friggitrice Pizzeria (Doppia Vasca)
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      value: 'Friggitrice Pizzeria (Vasca SX)',
                      shortLabel: 'Vasca SX',
                    },
                    {
                      value: 'Friggitrice Pizzeria (Vasca DX)',
                      shortLabel: 'Vasca DX',
                    },
                  ] as const
                ).map((tank) => {
                  const active = friggitrice === tank.value;
                  return (
                    <button
                      key={tank.value}
                      type="button"
                      onClick={() => {
                        setFriggitrice(tank.value);
                        setFeedback(null);
                      }}
                      className={`min-h-[60px] rounded-xl px-3 py-3 text-sm sm:text-base font-bold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0F294A] text-white shadow-sm'
                          : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {tank.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* 2. Tipo Operazione */}
        <div className="space-y-2.5">
          <label className="block text-sm font-bold text-slate-800">
            2. Tipo Operazione
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {OPERAZIONI_OLIO.map((op) => {
              const active = tipoOperazione === op;
              return (
                <button
                  key={op}
                  type="button"
                  onClick={() => {
                    setTipoOperazione(op);
                    setFeedback(null);
                  }}
                  className={`min-h-[58px] rounded-xl px-4 py-3 text-sm font-bold transition-all cursor-pointer text-center ${
                    active
                      ? 'bg-[#0F294A] text-white ring-2 ring-[#0F294A] ring-offset-2'
                      : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  {op}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Valore TPM % (solo per Test TPM) + 4. Operatore */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {isTestTpm && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="olio-tpm"
                  className="block text-sm font-bold text-slate-800"
                >
                  3. Valore TPM (%)
                </label>
                <span className="font-mono-tabular text-xs font-semibold text-slate-500">
                  Limite massimo HACCP: ≤ 25%
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => adjustTpm(-1)}
                  aria-label="Diminuisci TPM di 1"
                  className="min-h-[56px] min-w-[56px] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer font-bold"
                >
                  <Minus className="h-5 w-5" />
                </button>

                <div className="relative flex-1">
                  <input
                    id="olio-tpm"
                    type="number"
                    step="0.1"
                    min="0"
                    inputMode="decimal"
                    value={tpmStr}
                    onChange={(e) => setTpmStr(e.target.value)}
                    className={`w-full min-h-[56px] rounded-xl border bg-white px-4 pr-11 text-center font-mono-tabular text-2xl font-bold focus:outline-none focus:ring-2 ${
                      olioEsausto
                        ? 'border-red-500 text-red-700 focus:border-red-600 focus:ring-red-600/20'
                        : 'border-slate-300 text-slate-900 focus:border-[#0F294A] focus:ring-[#0F294A]/20'
                    }`}
                    placeholder="0"
                    required
                  />
                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono-tabular text-base font-bold text-slate-400">
                    %
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => adjustTpm(1)}
                  aria-label="Aumenta TPM di 1"
                  className="min-h-[56px] min-w-[56px] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer font-bold"
                >
                  <Plus className="h-5 w-5" />
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Ciclo olio giorno{' '}
                <strong className="font-mono-tabular text-slate-800">
                  {expectedTpmInfo.daysElapsed + 1}
                </strong>{' '}
                · Previsto oggi:{' '}
                <strong className="font-mono-tabular text-[#0F294A]">
                  {expectedTpmInfo.tpm}%
                </strong>{' '}
                (+1%–5% variabile al giorno{' '}
                {expectedTpmInfo.fromCambioOlio
                  ? `da cambio del ${formatDateStringIT(
                      expectedTpmInfo.cycleStartDateKey
                    )}`
                  : `dal ${formatDateStringIT(expectedTpmInfo.cycleStartDateKey)}`}
                )
              </p>
            </div>
          )}

          <div className={`space-y-2.5 ${!isTestTpm ? 'lg:col-span-2' : ''}`}>
            <label
              htmlFor="olio-operatore"
              className="block text-sm font-bold text-slate-800"
            >
              {isTestTpm ? '4. Nome Operatore' : '3. Nome Operatore'}
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                id="olio-operatore"
                type="text"
                value={operatore}
                onChange={(e) => setOperatore(e.target.value)}
                placeholder="Es. Marco Rossi"
                className="w-full min-h-[56px] rounded-xl border border-slate-300 bg-white pl-12 pr-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                required
              />
            </div>
          </div>
        </div>

        {/* Avviso live TPM > 25% */}
        {isTestTpm && isTpmValido && (
          <div
            className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              olioEsausto
                ? 'border-red-300 bg-red-50 text-red-950'
                : 'border-emerald-200 bg-emerald-50 text-emerald-950'
            }`}
          >
            <div className="flex items-center gap-3">
              {olioEsausto ? (
                <AlertTriangle className="h-6 w-6 text-red-600 shrink-0" />
              ) : (
                <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0" />
              )}
              <div>
                <p className="text-sm sm:text-base font-extrabold">
                  {olioEsausto
                    ? 'OLIO ESAUSTO: Sostituire immediatamente'
                    : 'Valore TPM Conforme ai limiti di legge'}
                </p>
                <p className="text-xs sm:text-sm opacity-85">
                  {olioEsausto
                    ? `Valore rilevato ${tpmNum}% superiore alla soglia massima del 25%. Verrà salvato come non conforme.`
                    : `Valore rilevato ${tpmNum}% (soglia consentita ≤ 25%).`}
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${
                olioEsausto
                  ? 'bg-red-600 text-white'
                  : 'bg-emerald-700 text-white'
              }`}
            >
              {olioEsausto ? 'TPM > 25%' : 'Conforme'}
            </span>
          </div>
        )}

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

        <button
          type="submit"
          disabled={submitting || (isTestTpm && !isTpmValido)}
          className={`w-full min-h-[56px] rounded-xl px-6 py-3.5 text-base font-bold text-white active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer ${
            olioEsausto
              ? 'bg-red-700 hover:bg-red-800'
              : 'bg-[#0F294A] hover:bg-[#173B68]'
          }`}
        >
          <Droplet className="h-5 w-5" />
          <span>
            {submitting ? 'Salvataggio su Supabase...' : 'Registra Controllo Olio'}
          </span>
        </button>
      </form>

      {/* Storico Recente Olio */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Storico Recente Controlli Olio
            </h3>
            <span className="font-mono-tabular text-xs font-semibold text-slate-500">
              {records.length} registrazioni
            </span>
          </div>
          {records.length > 0 && (
            <button
              type="button"
              onClick={() => setDeleteConfirm({ mode: 'clear' })}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Cancella Registro</span>
            </button>
          )}
        </div>

        {loading && records.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Caricamento storico controlli olio...
          </p>
        ) : records.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Nessun controllo olio registrato. Compila il modulo qui sopra per iniziare.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {records.map((rec) => {
              const isCambio = rec.tipo_operazione
                .toLowerCase()
                .includes('cambio');
              return (
                <div
                  key={rec.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-xs font-bold text-slate-500">
                        {formatDateTimeIT(rec.created_at)}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-bold text-slate-900">
                        {rec.friggitrice}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-sm text-slate-600">
                        {rec.tipo_operazione}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-500">
                      Operatore: {rec.operatore}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {rec.valore_tpm !== null && rec.valore_tpm !== undefined && (
                      <span className="font-mono-tabular text-base font-bold text-slate-900">
                        {rec.valore_tpm}% TPM
                      </span>
                    )}
                    {rec.conforme ? (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 whitespace-nowrap">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>{isCambio ? 'Olio Cambiato' : 'Conforme'}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-100 px-3 py-1.5 text-xs font-bold text-red-800 whitespace-nowrap">
                        <AlertTriangle className="h-4 w-4" />
                        <span>TPM &gt; 25%</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteConfirm({ mode: 'single', record: rec })
                      }
                      aria-label={`Elimina controllo ${rec.friggitrice}`}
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

      <ConfirmActionModal
        open={Boolean(duplicateConfirm)}
        title="Controllo già inserito"
        message={
          duplicateConfirm
            ? `Il controllo "${tipoOperazione}" per "${friggitrice}" risulta già inserito oggi alle ${duplicateConfirm.existingTime}${
                duplicateConfirm.existingTpm !== null &&
                duplicateConfirm.existingTpm !== undefined
                  ? ` (${duplicateConfirm.existingTpm}% TPM)`
                  : ''
              }. Continuare?`
            : ''
        }
        confirmLabel="Continua"
        tone="warning"
        loading={submitting}
        onCancel={() => setDuplicateConfirm(null)}
        onConfirm={() => {
          setDuplicateConfirm(null);
          void executeSaveOlio();
        }}
      />

      <ConfirmActionModal
        open={Boolean(deleteConfirm)}
        title={
          deleteConfirm?.mode === 'single'
            ? 'Elimina Controllo Olio'
            : 'Cancella Registro Olio'
        }
        message={
          deleteConfirm?.mode === 'single'
            ? `Vuoi eliminare "${deleteConfirm.record.friggitrice} · ${deleteConfirm.record.tipo_operazione}" dal registro?`
            : `Vuoi cancellare tutte le ${records.length} registrazioni presenti nello storico controlli olio?`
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
