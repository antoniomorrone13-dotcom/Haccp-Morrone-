import { ChangeEvent, FormEvent, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  ImageOff,
  Package,
  Snowflake,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AbbattitoreLottoRecord,
  TipoAbbattitoreLotto,
} from '../types/haccp';
import {
  formatDateTimeIT,
  formatTimeIT,
  getSavedOperator,
  getTodayDateKey,
  saveOperator,
  supabase,
} from '../lib/supabase';
import { ConfirmActionModal } from './ConfirmActionModal';

interface AbbattitoreLottiSectionProps {
  records: AbbattitoreLottoRecord[];
  loading: boolean;
  onRecordSaved: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
}

export function AbbattitoreLottiSection({
  records,
  loading,
  onRecordSaved,
  onSupabaseError,
}: AbbattitoreLottiSectionProps) {
  const [tipo, setTipo] = useState<TipoAbbattitoreLotto>('Ciclo Abbattimento');
  const [prodotto, setProdotto] = useState('');
  const [dettagli, setDettagli] = useState('');
  const [operatore, setOperatore] = useState(() => getSavedOperator());
  const [fotoFile, setFotoFile] = useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [duplicateConfirm, setDuplicateConfirm] = useState<{
    prodotto: string;
    dettagli: string;
    operatore: string;
    tipo: TipoAbbattitoreLotto;
    existingTime: string;
  } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { mode: 'single'; record: AbbattitoreLottoRecord }
    | { mode: 'clear' }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFotoFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFotoPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const clearFoto = () => {
    setFotoFile(null);
    setFotoPreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const executeSaveRecord = async (
    prodTrim: string,
    dettTrim: string,
    opTrim: string,
    targetTipo: TipoAbbattitoreLotto
  ) => {
    setSubmitting(true);
    let uploadedUrl: string | null = null;

    try {
      saveOperator(opTrim);

      if (fotoFile) {
        const ext = fotoFile.name.split('.').pop()?.toLowerCase() || 'jpg';
        const safePrefix =
          targetTipo === 'Ciclo Abbattimento' ? 'abbattimento' : 'lotto';
        const fileName = `${safePrefix}_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 8)}.${ext}`;

        const { error: uploadError } = await supabase.storage
          .from('etichette')
          .upload(fileName, fotoFile, {
            cacheControl: '3600',
            upsert: false,
          });

        if (uploadError) {
          onSupabaseError(uploadError);
          setFeedback({
            type: 'error',
            text: `Caricamento foto nel bucket "etichette" non riuscito: ${uploadError.message}`,
          });
          setSubmitting(false);
          return;
        }

        const { data: publicData } = supabase.storage
          .from('etichette')
          .getPublicUrl(fileName);
        uploadedUrl = publicData.publicUrl;
      }

      const { error } = await supabase.from('abbattitore_lotti').insert([
        {
          tipo: targetTipo,
          prodotto: prodTrim,
          dettagli: dettTrim,
          operatore: opTrim,
          foto_url: uploadedUrl,
        },
      ]);

      if (error) {
        onSupabaseError(error);
        setFeedback({
          type: 'error',
          text: `Salvataggio su tabella abbattitore_lotti fallito: ${error.message}`,
        });
        return;
      }

      setProdotto('');
      setDettagli('');
      clearFoto();
      setFeedback({
        type: 'success',
        text: `${targetTipo} "${prodTrim}" salvato correttamente${
          uploadedUrl ? ' con foto etichetta' : ''
        }.`,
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

    const prodTrim = prodotto.trim();
    const dettTrim = dettagli.trim();
    const opTrim = operatore.trim();

    if (!prodTrim || !dettTrim || !opTrim) {
      setFeedback({
        type: 'error',
        text: 'Compila Prodotto, Dettagli e Nome Operatore prima di salvare.',
      });
      return;
    }

    const todayKey = getTodayDateKey();
    const existingToday = records.find(
      (r) =>
        r.tipo === tipo &&
        r.prodotto.trim().toLowerCase() === prodTrim.toLowerCase() &&
        getTodayDateKey(new Date(r.created_at)) === todayKey
    );

    if (existingToday) {
      setDuplicateConfirm({
        prodotto: prodTrim,
        dettagli: dettTrim,
        operatore: opTrim,
        tipo,
        existingTime: formatTimeIT(existingToday.created_at),
      });
      return;
    }

    await executeSaveRecord(prodTrim, dettTrim, opTrim, tipo);
  };

  const filteredRecords = records.filter((r) => r.tipo === tipo);

  const handleDeleteConfirm = async () => {
    if (!deleteConfirm) return;
    setDeleting(true);
    setFeedback(null);

    try {
      if (deleteConfirm.mode === 'single') {
        const { error } = await supabase
          .from('abbattitore_lotti')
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
        setFeedback({
          type: 'success',
          text: `Registrazione "${deleteConfirm.record.prodotto}" eliminata dal registro.`,
        });
      } else {
        const ids = filteredRecords.map((r) => r.id);
        if (ids.length > 0) {
          const { error } = await supabase
            .from('abbattitore_lotti')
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
        setFeedback({
          type: 'success',
          text: `Registro "${tipo}" cancellato (${ids.length} schede eliminate).`,
        });
      }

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
          Abbattitore & Tracciabilità Lotti
        </h2>
        <p className="text-sm text-slate-500 mt-1">
          Registra i cicli di abbattimento termico o archivia i lotti delle materie prime con foto etichetta.
        </p>
      </div>

      {/* Two Tabs */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-1.5">
        {(
          ['Ciclo Abbattimento', 'Lotto Materia Prima'] as TipoAbbattitoreLotto[]
        ).map((tab) => {
          const active = tipo === tab;
          const Icon = tab === 'Ciclo Abbattimento' ? Snowflake : Package;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setTipo(tab);
                setFeedback(null);
              }}
              className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm sm:text-base font-bold transition-all cursor-pointer ${
                active
                  ? 'bg-[#0F294A] text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="truncate">{tab}</span>
            </button>
          );
        })}
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label
              htmlFor="al-prodotto"
              className="block text-sm font-bold text-slate-800"
            >
              Prodotto *
            </label>
            <input
              id="al-prodotto"
              type="text"
              required
              value={prodotto}
              onChange={(e) => setProdotto(e.target.value)}
              placeholder={
                tipo === 'Ciclo Abbattimento'
                  ? 'Es. Ragù alla bolognese / Crema pasticcera'
                  : 'Es. Farina Tipo 00 / Mozzarella Fiordilatte'
              }
              className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="al-operatore"
              className="block text-sm font-bold text-slate-800"
            >
              Nome Operatore *
            </label>
            <div className="relative">
              <UserCheck className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
              <input
                id="al-operatore"
                type="text"
                required
                value={operatore}
                onChange={(e) => setOperatore(e.target.value)}
                placeholder="Es. Luca Bianchi"
                className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white pl-12 pr-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="al-dettagli"
              className="block text-sm font-bold text-slate-800"
            >
              {tipo === 'Ciclo Abbattimento'
                ? 'Dettagli Ciclo (T° Inizio / Fine e Durata) *'
                : 'Dettagli Lotto (Numero Lotto, Scadenza, Fornitore) *'}
            </label>
            <button
              type="button"
              onClick={() =>
                setDettagli(
                  tipo === 'Ciclo Abbattimento'
                    ? 'T° iniziale +75°C → T° al cuore +3°C in 75 minuti (Abbattimento positivo)'
                    : 'Lotto: L26-0412 · Scadenza: 30/12/2026 · Fornitore: Molino'
                )
              }
              className="text-xs font-semibold text-[#0F294A] hover:underline cursor-pointer"
            >
              Inserisci modello rapido
            </button>
          </div>
          <textarea
            id="al-dettagli"
            rows={3}
            required
            value={dettagli}
            onChange={(e) => setDettagli(e.target.value)}
            placeholder={
              tipo === 'Ciclo Abbattimento'
                ? 'Es. Inizio ore 11:00 a +74°C → Fine ore 12:15 a +3°C al cuore'
                : 'Es. Lotto #A409 · Scad. 15/12/2026 · Fornitore Caseificio'
            }
            className="w-full rounded-xl border border-slate-300 bg-white p-3.5 text-sm sm:text-base text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
          />
        </div>

        {/* Foto Upload */}
        <div className="space-y-2.5">
          <label className="block text-sm font-bold text-slate-800">
            Foto Etichetta / Scontrino Abbattitore (opzionale)
          </label>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
            id="al-foto-input"
          />

          {!fotoPreview ? (
            <label
              htmlFor="al-foto-input"
              className="min-h-[88px] flex flex-col sm:flex-row items-center justify-center gap-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 text-slate-700 hover:border-[#0F294A] hover:bg-blue-50/30 transition-colors cursor-pointer"
            >
              <Camera className="h-6 w-6 text-[#0F294A]" />
              <div className="text-center sm:text-left">
                <p className="text-sm font-bold text-slate-900">
                  Scatta Foto o Carica Immagine Etichetta
                </p>
                <p className="text-xs text-slate-500">
                  Verrà salvata nel bucket "etichette" su Supabase
                </p>
              </div>
            </label>
          ) : (
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <img
                src={fotoPreview}
                alt="Anteprima etichetta"
                referrerPolicy="no-referrer"
                className="h-24 w-24 rounded-lg object-cover border border-slate-200 bg-white shrink-0"
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {fotoFile?.name || 'Foto pronta per il caricamento'}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {fotoFile
                    ? `${Math.round(fotoFile.size / 1024)} KB`
                    : 'Immagine selezionata'}
                </p>
              </div>
              <button
                type="button"
                onClick={clearFoto}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <Trash2 className="h-4 w-4 text-red-600" />
                <span>Rimuovi</span>
              </button>
            </div>
          )}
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

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[56px] rounded-xl bg-[#0F294A] px-6 py-3.5 text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
        >
          {tipo === 'Ciclo Abbattimento' ? (
            <Snowflake className="h-5 w-5" />
          ) : (
            <Package className="h-5 w-5" />
          )}
          <span>
            {submitting
              ? 'Caricamento e salvataggio...'
              : `Salva ${tipo}`}
          </span>
        </button>
      </form>

      {/* Storico */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Archivio: {tipo}
          </h3>
          <div className="flex items-center gap-2.5">
            <span className="font-mono-tabular text-xs font-semibold text-slate-500">
              {filteredRecords.length} schede
            </span>
            {filteredRecords.length > 0 && (
              <button
                type="button"
                onClick={() => setDeleteConfirm({ mode: 'clear' })}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Cancella Registro</span>
              </button>
            )}
          </div>
        </div>

        {loading && filteredRecords.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Caricamento archivio...
          </p>
        ) : filteredRecords.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Nessuna registrazione trovata per "{tipo}".
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredRecords.map((rec) => {
              const imgBroken = Boolean(brokenImages[String(rec.id)]);
              return (
                <div
                  key={rec.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    {rec.foto_url ? (
                      !imgBroken ? (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(rec.foto_url)}
                          className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 hover:opacity-90 transition-opacity cursor-pointer"
                          title="Ingrandisci etichetta"
                        >
                          <img
                            src={rec.foto_url}
                            alt={`Etichetta ${rec.prodotto}`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => ({
                                ...prev,
                                [String(rec.id)]: true,
                              }))
                            }
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ) : (
                        <div className="h-16 w-16 shrink-0 rounded-xl border border-slate-200 bg-slate-100 flex flex-col items-center justify-center text-slate-400">
                          <ImageOff className="h-5 w-5" />
                        </div>
                      )
                    ) : null}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900">
                          {rec.prodotto}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono-tabular text-xs text-slate-500">
                          {formatDateTimeIT(rec.created_at)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {rec.dettagli}
                      </p>
                      <p className="text-xs font-medium text-slate-500">
                        Operatore: {rec.operatore}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                    {rec.foto_url && (
                      <button
                        type="button"
                        onClick={() => setLightboxUrl(rec.foto_url)}
                        className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Vedi Foto</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setDeleteConfirm({ mode: 'single', record: rec })
                      }
                      aria-label={`Elimina ${rec.prodotto}`}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span className="hidden sm:inline">Elimina</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Lightbox Foto */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-2xl w-full rounded-2xl bg-white p-3 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              aria-label="Chiudi immagine"
              className="absolute right-4 top-4 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-900/80 text-white hover:bg-slate-900 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={lightboxUrl}
              alt="Foto etichetta archiviata"
              referrerPolicy="no-referrer"
              className="max-h-[75vh] w-full rounded-xl object-contain bg-slate-100"
            />
          </div>
        </div>
      )}
      {/* Conferma controllo già inserito */}
      <ConfirmActionModal
        open={Boolean(duplicateConfirm)}
        tone="warning"
        title="Controllo già inserito"
        message={
          duplicateConfirm
            ? `"${duplicateConfirm.tipo} — ${duplicateConfirm.prodotto}" è già stato inserito oggi alle ${duplicateConfirm.existingTime}. Già inserito: continuare?`
            : ''
        }
        confirmLabel="Sì, continua e registra"
        loading={submitting}
        onCancel={() => setDuplicateConfirm(null)}
        onConfirm={() => {
          if (!duplicateConfirm) return;
          const pending = duplicateConfirm;
          setDuplicateConfirm(null);
          void executeSaveRecord(
            pending.prodotto,
            pending.dettagli,
            pending.operatore,
            pending.tipo
          );
        }}
      />

      {/* Conferma eliminazione dal registro */}
      <ConfirmActionModal
        open={Boolean(deleteConfirm)}
        tone="danger"
        title={
          deleteConfirm?.mode === 'clear'
            ? `Cancella Registro ${tipo}`
            : 'Elimina Registrazione'
        }
        message={
          deleteConfirm?.mode === 'clear'
            ? `Vuoi eliminare tutte le ${filteredRecords.length} schede presenti nell'archivio "${tipo}"? L'operazione non è reversibile.`
            : deleteConfirm?.mode === 'single'
            ? `Vuoi eliminare la scheda "${deleteConfirm.record.prodotto}" (${formatDateTimeIT(
                deleteConfirm.record.created_at
              )}) dal registro?`
            : ''
        }
        confirmLabel={
          deleteConfirm?.mode === 'clear'
            ? 'Sì, cancella registro'
            : 'Sì, elimina'
        }
        loading={deleting}
        onCancel={() => setDeleteConfirm(null)}
        onConfirm={() => void handleDeleteConfirm()}
      />
    </div>
  );
}
