import { FormEvent, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Thermometer,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ATTREZZATURE_CONFIG,
  AttrezzaturaItem,
  DEFAULT_ATTREZZATURE,
  TemperatureRecord,
  TipoSogliaTemperatura,
  ZONE_TEMPERATURA,
  ZonaTemperatura,
  calcolaConformitaTemperatura,
  getDefaultValore,
  getSogliaLabel,
} from '../types/haccp';
import {
  AUTO_COMPILATION_ENABLED,
  AUTO_FULL_23_DATE_KEY,
  AUTO_GASTRONOMIA_DATE_KEY,
  formatTimeIT,
  getSavedOperator,
  getTodayDateKey,
  isAfterPulizieAutoDeadline,
  isBancoGastronomiaItem,
  isInBancoGastronomiaWindow,
  loadAttrezzatureList,
  saveAttrezzatureList,
  saveOperator,
  supabase,
} from '../lib/supabase';
import { ConfirmActionModal } from './ConfirmActionModal';

interface TemperatureSectionProps {
  records: TemperatureRecord[];
  loading: boolean;
  onRecordSaved: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
}

const AZIONI_RAPIDE = [
  'Verifica chiusura guarnizione e porta',
  'Regolazione termostato / ciclo sbrinamento',
  'Trasferimento prodotti in attrezzatura di riserva',
  'Richiesto intervento tecnico frigorista',
];

export function TemperatureSection({
  records,
  loading,
  onRecordSaved,
  onSupabaseError,
}: TemperatureSectionProps) {
  const [attrezzature, setAttrezzature] = useState<AttrezzaturaItem[]>(() =>
    loadAttrezzatureList()
  );
  const [zona, setZona] = useState<ZonaTemperatura>(
    () => loadAttrezzatureList()[0]?.zonaConsigliata || 'Laboratorio'
  );
  const [selectedId, setSelectedId] = useState<string>(
    () => loadAttrezzatureList()[0]?.id || 'lab-frigo-materie-prime'
  );

  const attrezzatureDellaZona = useMemo(
    () => attrezzature.filter((a) => a.zonaConsigliata === zona),
    [attrezzature, zona]
  );

  const selectedItem = useMemo(
    () =>
      attrezzatureDellaZona.find((a) => a.id === selectedId) ||
      attrezzatureDellaZona[0] ||
      attrezzature[0],
    [attrezzatureDellaZona, attrezzature, selectedId]
  );

  const [valoreStr, setValoreStr] = useState<string>(() =>
    String(
      getDefaultValore(
        loadAttrezzatureList()[0]?.tipoSoglia || 'Frigo (0°C / +4°C)'
      )
    )
  );
  const [operatore, setOperatore] = useState<string>(() => getSavedOperator());
  const [azioneCorrettiva, setAzioneCorrettiva] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Stato modale Rinomina / Gestisci Attrezzature
  const [isManageOpen, setIsManageOpen] = useState(false);
  const [draftList, setDraftList] = useState<AttrezzaturaItem[]>([]);
  const [newNome, setNewNome] = useState('');
  const [newTipoSoglia, setNewTipoSoglia] = useState<TipoSogliaTemperatura>(
    'Frigo (0°C / +4°C)'
  );
  const [newZona, setNewZona] = useState<ZonaTemperatura>('Laboratorio');

  // Conferma controllo già inserito oggi + eliminazione dal registro
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    item: AttrezzaturaItem;
    existingTime: string;
    existingValore: number;
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { mode: 'single'; record: TemperatureRecord }
    | { mode: 'clear' }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const valoreNum = useMemo(() => {
    const normalized = valoreStr.replace(',', '.').trim();
    if (normalized === '' || normalized === '-') return Number.NaN;
    return Number.parseFloat(normalized);
  }, [valoreStr]);

  const isValoreValido = !Number.isNaN(valoreNum);
  const conforme =
    isValoreValido && selectedItem
      ? calcolaConformitaTemperatura(selectedItem.tipoSoglia, valoreNum)
      : false;

  const handleSelectZona = (nextZona: ZonaTemperatura) => {
    setZona(nextZona);
    const itemsInZona = attrezzature.filter(
      (a) => a.zonaConsigliata === nextZona
    );
    if (itemsInZona.length > 0) {
      setSelectedId(itemsInZona[0].id);
      setValoreStr(String(getDefaultValore(itemsInZona[0].tipoSoglia)));
    }
    setAzioneCorrettiva('');
    setFeedback(null);
  };

  const handleSelectAttrezzatura = (item: AttrezzaturaItem) => {
    setSelectedId(item.id);
    setZona(item.zonaConsigliata);
    setValoreStr(String(getDefaultValore(item.tipoSoglia)));
    setAzioneCorrettiva('');
    setFeedback(null);
  };

  const adjustValore = (delta: number) => {
    const base = isValoreValido ? valoreNum : 0;
    const next = Math.round((base + delta) * 10) / 10;
    setValoreStr(String(next));
  };

  const openManageModal = () => {
    setDraftList(attrezzature.map((item) => ({ ...item })));
    setNewNome('');
    setNewTipoSoglia('Frigo (0°C / +4°C)');
    setNewZona(zona);
    setIsManageOpen(true);
  };

  const updateDraftItem = (id: string, patch: Partial<AttrezzaturaItem>) => {
    setDraftList((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const removeDraftItem = (id: string) => {
    setDraftList((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleAddDraftItem = () => {
    const trimmed = newNome.trim();
    if (!trimmed) return;
    const created: AttrezzaturaItem = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      nome: trimmed,
      tipoSoglia: newTipoSoglia,
      zonaConsigliata: newZona,
    };
    setDraftList((prev) => [...prev, created]);
    setNewNome('');
  };

  const handleResetDefaults = () => {
    setDraftList(DEFAULT_ATTREZZATURE.map((item) => ({ ...item })));
  };

  const handleSaveManage = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draftList
      .map((item) => ({
        ...item,
        nome: item.nome.trim() || item.tipoSoglia,
      }))
      .filter((item) => item.nome.length > 0);

    if (cleaned.length === 0) return;

    saveAttrezzatureList(cleaned);
    setAttrezzature(cleaned);

    const stillExists = cleaned.find((i) => i.id === selectedId);
    const nextActive = stillExists || cleaned[0];
    setZona(nextActive.zonaConsigliata);
    setSelectedId(nextActive.id);
    setValoreStr(String(getDefaultValore(nextActive.tipoSoglia)));
    setIsManageOpen(false);
    setFeedback({
      type: 'success',
      text: 'Nomi e lista attrezzature aggiornati correttamente.',
    });
  };

  const getLatestRecordForEquipment = (
    z: ZonaTemperatura,
    nomeAttrezzatura: string
  ) => records.find((r) => r.zona === z && r.attrezzatura === nomeAttrezzatura);

  const executeSaveTemperature = async () => {
    if (!selectedItem || !isValoreValido) return;
    const opTrimmed = operatore.trim();
    if (!opTrimmed) return;

    setSubmitting(true);
    try {
      saveOperator(opTrimmed);
      const { error } = await supabase.from('temperature').insert([
        {
          zona,
          attrezzatura: selectedItem.nome,
          valore: valoreNum,
          operatore: opTrimmed,
          conforme,
          azione_correttiva: conforme ? null : azioneCorrettiva.trim(),
        },
      ]);

      if (error) {
        onSupabaseError(error);
        setFeedback({
          type: 'error',
          text: `Salvataggio non riuscito: ${error.message}`,
        });
        return;
      }

      setAzioneCorrettiva('');
      setFeedback({
        type: 'success',
        text: `Temperatura ${selectedItem.nome} (${zona}: ${valoreNum > 0 ? `+${valoreNum}` : valoreNum} °C) salvata correttamente.`,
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

    if (!selectedItem) return;

    if (!isValoreValido) {
      setFeedback({
        type: 'error',
        text: 'Inserisci un valore numerico valido per la temperatura.',
      });
      return;
    }

    const opTrimmed = operatore.trim();
    if (!opTrimmed) {
      setFeedback({
        type: 'error',
        text: 'Inserisci il nome dell’operatore che effettua il controllo.',
      });
      return;
    }

    if (!conforme && !azioneCorrettiva.trim()) {
      setFeedback({
        type: 'error',
        text: 'Temperatura fuori soglia: è obbligatorio indicare l’azione correttiva prima di salvare.',
      });
      return;
    }

    const existingToday = getLatestRecordForEquipment(zona, selectedItem.nome);
    if (existingToday) {
      setDuplicateConfirm({
        item: selectedItem,
        existingTime: formatTimeIT(existingToday.created_at),
        existingValore: existingToday.valore,
      });
      return;
    }

    await executeSaveTemperature();
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm) return;
    setDeleting(true);
    setFeedback(null);
    try {
      if (deleteConfirm.mode === 'single') {
        const { error } = await supabase
          .from('temperature')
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
            .from('temperature')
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

      const todayKey = getTodayDateKey();
      try {
        if (isInBancoGastronomiaWindow()) {
          localStorage.setItem(AUTO_GASTRONOMIA_DATE_KEY, todayKey);
        }
        if (isAfterPulizieAutoDeadline()) {
          localStorage.setItem(AUTO_FULL_23_DATE_KEY, todayKey);
        }
      } catch {
        // Ignore storage restrictions
      }

      setFeedback({
        type: 'success',
        text:
          deleteConfirm.mode === 'single'
            ? `Registrazione "${deleteConfirm.record.attrezzatura}" eliminata.`
            : 'Registro temperature di oggi cancellato.',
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
          Controllo Temperature
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Seleziona la zona e l&apos;attrezzatura tra le {attrezzature.length}{' '}
          postazioni monitorate. La conformità HACCP viene calcolata automaticamente.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6"
      >
        {/* 1. Zona (3 Aree) */}
        <div className="space-y-2.5">
          <label className="block text-sm font-bold text-slate-800">
            1. Zona
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {ZONE_TEMPERATURA.map((z) => {
              const active = zona === z;
              const itemsInZone = attrezzature.filter(
                (a) => a.zonaConsigliata === z
              );
              const doneInZone = itemsInZone.filter((a) =>
                Boolean(getLatestRecordForEquipment(z, a.nome))
              ).length;

              return (
                <button
                  key={z}
                  type="button"
                  onClick={() => handleSelectZona(z)}
                  className={`min-h-[60px] rounded-xl px-4 py-3 text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-[#0F294A] text-white shadow-sm'
                      : 'border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <span className="text-sm sm:text-base font-bold leading-tight">
                    {z}
                  </span>
                  <span
                    className={`font-mono-tabular text-xs font-bold px-2 py-1 rounded-lg shrink-0 ${
                      active
                        ? 'bg-white/15 text-white'
                        : 'bg-white border border-slate-200 text-slate-600'
                    }`}
                  >
                    {doneInZone}/{itemsInZone.length}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Attrezzatura della Zona Selezionata */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-sm font-bold text-slate-800">
              2. Attrezzatura — {zona} ({attrezzatureDellaZona.length})
            </label>
            <button
              type="button"
              onClick={openManageModal}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-[#0F294A] hover:bg-blue-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Rinomina / Gestisci Frigo</span>
            </button>
          </div>

          {attrezzatureDellaZona.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
              Nessuna attrezzatura configurata in questa zona. Usa &ldquo;Rinomina / Gestisci Frigo&rdquo; per aggiungerne una.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {attrezzatureDellaZona.map((item) => {
                const active = selectedItem?.id === item.id;
                const latestToday = getLatestRecordForEquipment(
                  zona,
                  item.nome
                );
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectAttrezzatura(item)}
                    className={`min-h-[72px] rounded-xl p-4 text-left transition-all cursor-pointer flex flex-col justify-between ${
                      active
                        ? 'bg-[#0F294A] text-white ring-2 ring-[#0F294A] ring-offset-2'
                        : 'border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 w-full">
                      <span className="text-sm sm:text-base font-bold leading-snug">
                        {item.nome}
                      </span>
                      {latestToday && (
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono-tabular text-[11px] font-bold shrink-0 ${
                            active
                              ? 'bg-white/20 text-white'
                              : latestToday.conforme
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {latestToday.valore > 0
                            ? `+${latestToday.valore}`
                            : latestToday.valore}
                          °C
                        </span>
                      )}
                    </div>
                    <span
                      className={`mt-1.5 font-mono-tabular text-xs ${
                        active ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      Soglia: {getSogliaLabel(item.tipoSoglia)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Valore Numerico + Operatore */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="temp-valore"
                className="block text-sm font-bold text-slate-800"
              >
                3. Temperatura Rilevata (°C)
              </label>
              <span className="font-mono-tabular text-xs font-semibold text-slate-500">
                Target:{' '}
                {selectedItem ? getSogliaLabel(selectedItem.tipoSoglia) : ''}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adjustValore(-1)}
                aria-label="Diminuisci di 1 grado"
                className="min-h-[56px] min-w-[56px] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer font-bold"
              >
                <Minus className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => adjustValore(-0.5)}
                className="min-h-[56px] px-3 rounded-xl border border-slate-200 bg-slate-50 font-mono-tabular text-sm font-bold text-slate-700 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
              >
                -0.5
              </button>

              <div className="relative flex-1">
                <input
                  id="temp-valore"
                  type="number"
                  step="0.1"
                  inputMode="decimal"
                  value={valoreStr}
                  onChange={(e) => setValoreStr(e.target.value)}
                  className="w-full min-h-[56px] rounded-xl border border-slate-300 bg-white px-4 pr-11 text-center font-mono-tabular text-2xl font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  placeholder="0.0"
                  required
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono-tabular text-base font-bold text-slate-400">
                  °C
                </span>
              </div>

              <button
                type="button"
                onClick={() => adjustValore(0.5)}
                className="min-h-[56px] px-3 rounded-xl border border-slate-200 bg-slate-50 font-mono-tabular text-sm font-bold text-slate-700 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
              >
                +0.5
              </button>
              <button
                type="button"
                onClick={() => adjustValore(1)}
                aria-label="Aumenta di 1 grado"
                className="min-h-[56px] min-w-[56px] flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer font-bold"
              >
                <Plus className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <label
              htmlFor="temp-operatore"
              className="block text-sm font-bold text-slate-800"
            >
              4. Nome Operatore
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                id="temp-operatore"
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

        {/* Live Conformity Status */}
        {isValoreValido && selectedItem && (
          <div
            className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              conforme
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : 'border-red-300 bg-red-50 text-red-950'
            }`}
          >
            <div className="flex items-center gap-3">
              {conforme ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="h-6 w-6 text-red-600 shrink-0" />
              )}
              <div>
                <p className="text-sm sm:text-base font-bold">
                  {conforme
                    ? 'Valore Conforme ai limiti HACCP'
                    : 'ATTENZIONE: Temperatura Fuori Soglia'}
                </p>
                <p className="text-xs sm:text-sm opacity-85">
                  {selectedItem.nome} ({zona}) richiede{' '}
                  {getSogliaLabel(selectedItem.tipoSoglia)}
                </p>
              </div>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 ${
                conforme
                  ? 'bg-emerald-700 text-white'
                  : 'bg-red-600 text-white'
              }`}
            >
              {conforme ? 'Conforme' : 'Non Conforme'}
            </span>
          </div>
        )}

        {selectedItem && isBancoGastronomiaItem(selectedItem) && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs sm:text-sm font-medium text-[#0F294A]">
            <strong>Fascia operativa Banco Gastronomia (11:00 – 19:00):</strong>{' '}
            {AUTO_COMPILATION_ENABLED
              ? isInBancoGastronomiaWindow()
                ? 'La registrazione automatica di giornata è attiva in questa fascia oraria.'
                : 'La registrazione automatica avviene dopo le 11:00 e prima delle 19:00.'
              : 'Compilazione automatica sospesa fino a nuovo ordine: registra manualmente la temperatura.'}
          </div>
        )}

        {/* Mandatory Azione Correttiva when conforme === false */}
        {isValoreValido && !conforme && (
          <div className="rounded-xl border border-red-300 bg-red-50/70 p-4 sm:p-5 space-y-3">
            <label
              htmlFor="azione-correttiva"
              className="block text-sm font-bold text-red-950"
            >
              Azione Correttiva Obbligatoria *
            </label>
            <div className="flex flex-wrap gap-2">
              {AZIONI_RAPIDE.map((azione) => (
                <button
                  key={azione}
                  type="button"
                  onClick={() => setAzioneCorrettiva(azione)}
                  className="min-h-[40px] rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-900 hover:bg-red-100 transition-colors cursor-pointer"
                >
                  {azione}
                </button>
              ))}
            </div>
            <textarea
              id="azione-correttiva"
              rows={3}
              value={azioneCorrettiva}
              onChange={(e) => setAzioneCorrettiva(e.target.value)}
              placeholder="Descrivi l'intervento immediato eseguito (obbligatorio per salvare)..."
              className="w-full rounded-xl border border-red-300 bg-white p-3.5 text-sm text-slate-900 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/20"
              required
            />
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
          disabled={
            submitting ||
            !selectedItem ||
            !isValoreValido ||
            (!conforme && !azioneCorrettiva.trim())
          }
          className="w-full min-h-[56px] rounded-xl bg-[#0F294A] px-6 py-3.5 text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
        >
          <Thermometer className="h-5 w-5" />
          <span>
            {submitting
              ? 'Salvataggio su Supabase...'
              : 'Registra Temperatura'}
          </span>
        </button>
      </form>

      {/* Storico di Oggi */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Storico Temperature di Oggi
            </h3>
            <span className="font-mono-tabular text-xs font-semibold text-slate-500">
              {records.length} rilevazioni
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
            Caricamento storico giornaliero...
          </p>
        ) : records.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Nessuna temperatura registrata oggi. Compila il modulo qui sopra per iniziare.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular text-xs font-bold text-slate-500">
                      {formatTimeIT(rec.created_at)}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-bold text-slate-900">
                      {rec.attrezzatura}
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-sm text-slate-600">{rec.zona}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-xs font-medium text-slate-500">
                      Op. {rec.operatore}
                    </span>
                  </div>
                  {!rec.conforme && rec.azione_correttiva && (
                    <p className="text-xs sm:text-sm text-red-800 bg-red-50 rounded-lg px-3 py-1.5 inline-block">
                      <span className="font-bold">Azione correttiva:</span>{' '}
                      {rec.azione_correttiva}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono-tabular text-lg font-bold text-slate-900">
                    {rec.valore > 0 ? `+${rec.valore}` : rec.valore} °C
                  </span>
                  {rec.conforme ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 whitespace-nowrap">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Conforme</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-100 px-3 py-1.5 text-xs font-bold text-red-800 whitespace-nowrap">
                      <AlertTriangle className="h-4 w-4" />
                      <span>Fuori Soglia</span>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteConfirm({ mode: 'single', record: rec })
                    }
                    aria-label={`Elimina registrazione ${rec.attrezzatura}`}
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Modale Rinomina / Aggiungi Attrezzature */}
      {isManageOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
        >
          <form
            onSubmit={handleSaveManage}
            className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Rinomina o Aggiungi Attrezzature
                </h3>
                <p className="text-xs sm:text-sm text-slate-500">
                  Personalizza i nomi nelle 3 zone mantenendo le soglie HACCP.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsManageOpen(false)}
                aria-label="Chiudi"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
              <div className="space-y-3">
                {draftList.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                  >
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        Nome personalizzato
                      </label>
                      <input
                        type="text"
                        required
                        value={item.nome}
                        onChange={(e) =>
                          updateDraftItem(item.id, { nome: e.target.value })
                        }
                        placeholder="Es. Frigo Materie Prime"
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        Soglia HACCP
                      </label>
                      <select
                        value={item.tipoSoglia}
                        onChange={(e) =>
                          updateDraftItem(item.id, {
                            tipoSoglia: e.target.value as TipoSogliaTemperatura,
                          })
                        }
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-[#0F294A] focus:outline-none"
                      >
                        {ATTREZZATURE_CONFIG.map((cfg) => (
                          <option key={cfg.nome} value={cfg.nome}>
                            {cfg.nome}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        Zona
                      </label>
                      <select
                        value={item.zonaConsigliata}
                        onChange={(e) =>
                          updateDraftItem(item.id, {
                            zonaConsigliata: e.target.value as ZonaTemperatura,
                          })
                        }
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-[#0F294A] focus:outline-none"
                      >
                        {ZONE_TEMPERATURA.map((z) => (
                          <option key={z} value={z}>
                            {z}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-1 flex justify-end pt-4 sm:pt-5">
                      <button
                        type="button"
                        disabled={draftList.length <= 1}
                        onClick={() => removeDraftItem(item.id)}
                        aria-label={`Rimuovi ${item.nome}`}
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-slate-200 bg-white text-red-600 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Aggiungi nuova attrezzatura */}
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 space-y-3">
                <p className="text-xs font-bold text-slate-700">
                  Aggiungi un nuovo frigo, congelatore o vetrina
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={newNome}
                      onChange={(e) => setNewNome(e.target.value)}
                      placeholder="Es. Frigo Extra"
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={newTipoSoglia}
                      onChange={(e) =>
                        setNewTipoSoglia(e.target.value as TipoSogliaTemperatura)
                      }
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-[#0F294A] focus:outline-none"
                    >
                      {ATTREZZATURE_CONFIG.map((cfg) => (
                        <option key={cfg.nome} value={cfg.nome}>
                          {cfg.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={newZona}
                      onChange={(e) =>
                        setNewZona(e.target.value as ZonaTemperatura)
                      }
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-[#0F294A] focus:outline-none"
                    >
                      {ZONE_TEMPERATURA.map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="button"
                      onClick={handleAddDraftItem}
                      disabled={!newNome.trim()}
                      className="w-full min-h-[44px] inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Aggiungi</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleResetDefaults}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Ripristina 14 Predefiniti</span>
              </button>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsManageOpen(false)}
                  className="flex-1 sm:flex-none min-h-[48px] rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none min-h-[48px] rounded-xl bg-[#0F294A] px-6 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
                >
                  Salva Nomi
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ConfirmActionModal
        open={Boolean(duplicateConfirm)}
        title="Controllo già inserito"
        message={
          duplicateConfirm
            ? `Il controllo per "${duplicateConfirm.item.nome}" risulta già inserito oggi alle ${duplicateConfirm.existingTime} (${
                duplicateConfirm.existingValore > 0
                  ? `+${duplicateConfirm.existingValore}`
                  : duplicateConfirm.existingValore
              } °C). Continuare?`
            : ''
        }
        confirmLabel="Continua"
        tone="warning"
        loading={submitting}
        onCancel={() => setDuplicateConfirm(null)}
        onConfirm={() => {
          setDuplicateConfirm(null);
          void executeSaveTemperature();
        }}
      />

      <ConfirmActionModal
        open={Boolean(deleteConfirm)}
        title={
          deleteConfirm?.mode === 'single'
            ? 'Elimina Registrazione'
            : 'Cancella Registro Temperature'
        }
        message={
          deleteConfirm?.mode === 'single'
            ? `Vuoi eliminare la rilevazione di "${deleteConfirm.record.attrezzatura}" delle ${formatTimeIT(
                deleteConfirm.record.created_at
              )}?`
            : `Vuoi cancellare tutte le ${records.length} registrazioni presenti nello storico temperature di oggi?`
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
