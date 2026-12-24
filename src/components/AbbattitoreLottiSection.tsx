import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ExternalLink,
  ImageOff,
  Package,
  Printer,
  Search,
  Snowflake,
  ThermometerSnowflake,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AbbattitoreLottoRecord,
  IngredienteLottoAbbinato,
  LottoMateriaPrimaRecord,
  LottoProdottoFinitoRecord,
  RicettaProduzioneRecord,
  TipoAbbattitoreLotto,
} from '../types/haccp';
import {
  formatDateStringIT,
  formatDateTimeIT,
  formatTimeIT,
  generateNextCodiceLotto,
  getSavedOperator,
  getTodayDateKey,
  saveOperator,
  supabase,
} from '../lib/supabase';
import {
  buildEtichettaCabJscript,
  buildEtichettaEscPos,
  buildEtichettaTspl,
} from '../lib/bluetoothPrint';
import { downloadEtichettaProdottoPdf } from '../lib/pdfExport';
import { ConfirmActionModal } from './ConfirmActionModal';
import { PrintPreviewModal } from './PrintPreviewModal';

type DestinazioneConservazione = 'frigo' | 'congelatore';

interface ConservationLabelPreview {
  nomeProdotto: string;
  ingredienti: string[];
  allergeni: string[];
  dataScadenza: string | null;
  codiceLotto: string;
  destinazione: DestinazioneConservazione;
}

interface AbbattitoreLottiSectionProps {
  records: AbbattitoreLottoRecord[];
  ricette?: RicettaProduzioneRecord[];
  lottiMateriePrime?: LottoMateriaPrimaRecord[];
  lottiProdottiFiniti?: LottoProdottoFinitoRecord[];
  loading: boolean;
  onRecordSaved: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
}

function normalizeIngredientKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(0, Math.round(days)));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isProdottoCaldoAbbattimento(nomeProdotto: string): boolean {
  const q = nomeProdotto
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!q) return false;
  return (
    q.includes('sugo') ||
    q.includes('sughi') ||
    q.includes('ragu') ||
    q.includes('focaccia') ||
    q.includes('focacce') ||
    (q.includes('ripieno') && q.includes('cipolla'))
  );
}

function buildDettagliCicloAuto(
  nomeProdotto: string,
  destinazione: DestinazioneConservazione,
  endTime: Date = new Date()
): string {
  const isCaldo = isProdottoCaldoAbbattimento(nomeProdotto);
  const isNegativo = destinazione === 'congelatore';

  // Durate conformi ai limiti di legge HACCP (positivo ≤ 90 min, negativo ≤ 240 min)
  const durationMin = isNegativo ? (isCaldo ? 180 : 120) : isCaldo ? 75 : 40;
  const maxLegalMin = isNegativo ? 240 : 90;

  const startTime = new Date(endTime.getTime() - durationMin * 60_000);
  const startLabel = formatTimeIT(startTime.toISOString());
  const endLabel = formatTimeIT(endTime.toISOString());

  const startTemp = isCaldo ? '+75°C' : '+20°C (temp. ambiente)';
  const endTemp = isNegativo ? '-18°C al cuore' : '+3°C al cuore';
  const cicloLabel = isNegativo
    ? 'Abbattimento negativo (Congelatore -18°C)'
    : 'Abbattimento positivo (Frigo 0/+4°C)';

  return `${cicloLabel}: inizio ore ${startLabel} a ${startTemp} → fine ore ${endLabel} a ${endTemp} (${durationMin} min, conforme ≤ ${maxLegalMin} min)`;
}

export function AbbattitoreLottiSection({
  records,
  ricette = [],
  lottiMateriePrime = [],
  lottiProdottiFiniti = [],
  loading,
  onRecordSaved,
  onSupabaseError,
}: AbbattitoreLottiSectionProps) {
  const [tipo, setTipo] = useState<TipoAbbattitoreLotto>('Ciclo Abbattimento');
  const [prodotto, setProdotto] = useState('');
  const [selectedRicetta, setSelectedRicetta] =
    useState<RicettaProduzioneRecord | null>(null);
  const [recipeDropdownOpen, setRecipeDropdownOpen] = useState(false);
  const [destinazione, setDestinazione] =
    useState<DestinazioneConservazione>('frigo');
  const [creaLottoConservazione, setCreaLottoConservazione] = useState(true);
  const [codiceLottoInput, setCodiceLottoInput] = useState('');
  const [dataScadenzaInput, setDataScadenzaInput] = useState(() =>
    addDaysIso(3)
  );
  const [lotOverrides, setLotOverrides] = useState<Record<string, string>>({});
  const [manualLotInputs, setManualLotInputs] = useState<Record<string, string>>({});
  const [manualLotFornitore, setManualLotFornitore] = useState<Record<string, string>>({});
  const [saveManualToStock, setSaveManualToStock] = useState<Record<string, boolean>>({});
  const [dettagli, setDettagli] = useState(() =>
    buildDettagliCicloAuto('', 'frigo', new Date())
  );
  const [dettagliManual, setDettagliManual] = useState(false);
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
  const [lastLabelPreview, setLastLabelPreview] =
    useState<ConservationLabelPreview | null>(null);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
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
  const recipeBoxRef = useRef<HTMLDivElement | null>(null);

  const suggestedLotCode = useMemo(
    () =>
      generateNextCodiceLotto(
        lottiProdottiFiniti.map((p) => p.codice_lotto),
        new Date()
      ),
    [lottiProdottiFiniti]
  );

  // Keep auto-suggested lot code refreshed when not manually edited
  useEffect(() => {
    if (!codiceLottoInput.trim()) {
      setCodiceLottoInput(suggestedLotCode);
    }
  }, [suggestedLotCode, codiceLottoInput]);

  // Close recipe dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        recipeBoxRef.current &&
        !recipeBoxRef.current.contains(e.target as Node)
      ) {
        setRecipeDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const filteredRicette = useMemo(() => {
    const q = prodotto.trim().toLowerCase();
    const sorted = [...ricette].sort((a, b) =>
      a.nome_ricetta.localeCompare(b.nome_ricetta, 'it')
    );
    if (!q) return sorted.slice(0, 12);
    return sorted.filter(
      (r) =>
        r.nome_ricetta.toLowerCase().includes(q) ||
        (r.ingredienti || []).some((ing) => ing.toLowerCase().includes(q))
    );
  }, [ricette, prodotto]);

  // Auto-update Dettagli Ciclo for Ciclo Abbattimento unless manually edited
  useEffect(() => {
    if (tipo === 'Ciclo Abbattimento' && !dettagliManual) {
      setDettagli(buildDettagliCicloAuto(prodotto, destinazione, new Date()));
    }
  }, [tipo, prodotto, destinazione, dettagliManual]);

  const findMatchingRicetta = (
    nome: string
  ): RicettaProduzioneRecord | null => {
    const q = nome.trim().toLowerCase();
    if (!q) return null;
    return (
      ricette.find((r) => r.nome_ricetta.trim().toLowerCase() === q) || null
    );
  };

  const resolveDefaultExpiryForDest = (
    dest: DestinazioneConservazione,
    ricetta: RicettaProduzioneRecord | null
  ): string => {
    if (ricetta?.giorni_scadenza && ricetta.giorni_scadenza > 0) {
      return addDaysIso(ricetta.giorni_scadenza);
    }
    return addDaysIso(dest === 'congelatore' ? 30 : 3);
  };

  const applyDestinazioneDefaults = (
    nextDest: DestinazioneConservazione,
    ricetta: RicettaProduzioneRecord | null
  ) => {
    setDestinazione(nextDest);
    const activeRicetta = ricetta || findMatchingRicetta(prodotto);
    setDataScadenzaInput(resolveDefaultExpiryForDest(nextDest, activeRicetta));
    setDettagliManual(false);
    setDettagli(buildDettagliCicloAuto(prodotto, nextDest, new Date()));
  };

  const lottiAttivi = useMemo(
    () =>
      lottiMateriePrime
        .filter((l) => l.attivo)
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        ),
    [lottiMateriePrime]
  );

  const findMatchingLots = (ingredienteNome: string): LottoMateriaPrimaRecord[] => {
    const target = normalizeIngredientKey(ingredienteNome);
    if (!target) return [];
    const exactMatches = lottiAttivi.filter(
      (l) => normalizeIngredientKey(l.ingrediente) === target
    );
    if (exactMatches.length > 0) return exactMatches;
    return lottiAttivi.filter((l) => {
      const normLotto = normalizeIngredientKey(l.ingrediente);
      return normLotto.includes(target) || target.includes(normLotto);
    });
  };

  const activeRicettaForForm = useMemo(() => {
    if (selectedRicetta) return selectedRicetta;
    const q = prodotto.trim().toLowerCase();
    if (!q) return null;
    return (
      ricette.find((r) => r.nome_ricetta.trim().toLowerCase() === q) || null
    );
  }, [selectedRicetta, prodotto, ricette]);

  const resolvedIngredientLots = useMemo(() => {
    if (!activeRicettaForForm?.ingredienti?.length) return [];
    return activeRicettaForForm.ingredienti.map((ing) => {
      const matchingLots = findMatchingLots(ing);
      const overrideId = lotOverrides[ing];
      const forceManual = overrideId === '__manual__';
      const chosenLot = forceManual
        ? null
        : (overrideId
            ? lottiAttivi.find((l) => String(l.id) === overrideId)
            : undefined) ||
          matchingLots[0] ||
          null;
      const manualCode = (manualLotInputs[ing] || '').trim();
      const manualForn = (manualLotFornitore[ing] || '').trim();
      const saveToStock = saveManualToStock[ing] ?? true;

      return {
        ingrediente: ing,
        matchingLots,
        chosenLot,
        forceManual,
        manualCode,
        manualForn,
        saveToStock,
      };
    });
  }, [
    activeRicettaForForm,
    lottiAttivi,
    lotOverrides,
    manualLotInputs,
    manualLotFornitore,
    saveManualToStock,
  ]);

  const handleSelectRicetta = (ricetta: RicettaProduzioneRecord) => {
    setSelectedRicetta(ricetta);
    setProdotto(ricetta.nome_ricetta);
    setRecipeDropdownOpen(false);
    setLotOverrides({});
    setManualLotInputs({});
    setManualLotFornitore({});
    setSaveManualToStock({});
    setDataScadenzaInput(resolveDefaultExpiryForDest(destinazione, ricetta));
    setDettagliManual(false);
    setDettagli(
      buildDettagliCicloAuto(ricetta.nome_ricetta, destinazione, new Date())
    );
  };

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

      const activeRicetta = selectedRicetta || findMatchingRicetta(prodTrim);
      const shouldCreateLot =
        targetTipo === 'Ciclo Abbattimento' && creaLottoConservazione;
      const lottoTrim = codiceLottoInput.trim() || suggestedLotCode;
      const scadenzaVal =
        dataScadenzaInput.trim() ||
        (activeRicetta?.giorni_scadenza && activeRicetta.giorni_scadenza > 0
          ? addDaysIso(activeRicetta.giorni_scadenza)
          : null);
      const destLabel =
        destinazione === 'congelatore'
          ? 'Congelatore (-18°C)'
          : 'Frigo (0/+4°C)';

      let finalDettagli = dettTrim;
      if (targetTipo === 'Ciclo Abbattimento') {
        if (!dettagliManual) {
          // Ensure end time matches exact submission timestamp
          finalDettagli = buildDettagliCicloAuto(
            prodTrim,
            destinazione,
            new Date()
          );
        }
        const lowerDett = finalDettagli.toLowerCase();
        const extraParts: string[] = [];
        if (
          !lowerDett.includes('frigo') &&
          !lowerDett.includes('congelatore') &&
          !lowerDett.includes('freezer')
        ) {
          extraParts.push(`Conservazione: ${destLabel}`);
        }
        if (shouldCreateLot && !lowerDett.includes(lottoTrim.toLowerCase())) {
          extraParts.push(`Lotto: ${lottoTrim}`);
        }
        if (
          shouldCreateLot &&
          scadenzaVal &&
          !lowerDett.includes('scad')
        ) {
          extraParts.push(`Scad.: ${formatDateStringIT(scadenzaVal)}`);
        }
        if (extraParts.length > 0) {
          finalDettagli = `${finalDettagli} · ${extraParts.join(' · ')}`;
        }
      }

      const { error } = await supabase.from('abbattitore_lotti').insert([
        {
          tipo: targetTipo,
          prodotto: prodTrim,
          dettagli: finalDettagli,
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

      let lotCreatedOk = false;
      if (shouldCreateLot) {
        const insertedLotIds = new Map<string, string | number>();
        const newStockLots = resolvedIngredientLots.filter(
          ({ chosenLot, manualCode, saveToStock, ingrediente }) =>
            !chosenLot &&
            manualCode.length > 0 &&
            saveToStock &&
            !lottiAttivi.some(
              (l) =>
                normalizeIngredientKey(l.ingrediente) ===
                  normalizeIngredientKey(ingrediente) &&
                l.lotto_fornitore.trim().toLowerCase() ===
                  manualCode.toLowerCase()
            )
        );

        if (newStockLots.length > 0) {
          const { data: insertedRows, error: stockErr } = await supabase
            .from('lotti_materie_prime')
            .insert(
              newStockLots.map(({ ingrediente, manualCode, manualForn }) => ({
                ingrediente,
                fornitore: manualForn || null,
                lotto_fornitore: manualCode,
                scadenza: null,
                foto_fattura_url: null,
                attivo: true,
              }))
            )
            .select('id, ingrediente, lotto_fornitore');

          if (stockErr) {
            onSupabaseError(stockErr);
          } else if (Array.isArray(insertedRows)) {
            insertedRows.forEach((row) => {
              insertedLotIds.set(
                `${normalizeIngredientKey(row.ingrediente)}::${String(row.lotto_fornitore).trim().toLowerCase()}`,
                row.id
              );
            });
          }
        }

        const ingredientiLottiPayload: IngredienteLottoAbbinato[] =
          resolvedIngredientLots.map(
            ({ ingrediente, chosenLot, manualCode, manualForn }) => {
              if (!chosenLot && manualCode) {
                const key = `${normalizeIngredientKey(ingrediente)}::${manualCode.toLowerCase()}`;
                return {
                  ingrediente,
                  lotto_fornitore: manualCode,
                  fornitore: manualForn || null,
                  scadenza: null,
                  lotto_id: insertedLotIds.get(key) ?? null,
                };
              }
              return {
                ingrediente,
                lotto_fornitore: chosenLot?.lotto_fornitore || 'NON ASSEGNATO',
                fornitore: chosenLot?.fornitore || null,
                scadenza: chosenLot?.scadenza || null,
                lotto_id: chosenLot?.id ?? null,
              };
            }
          );

        const { error: lotError } = await supabase
          .from('lotti_prodotti_finiti')
          .insert([
            {
              codice_lotto: lottoTrim,
              nome_prodotto: prodTrim,
              ricetta_id: activeRicetta?.id ?? null,
              ingredienti_lotti: ingredientiLottiPayload,
              allergeni: activeRicetta?.allergeni ?? [],
              data_scadenza: scadenzaVal,
              operatore: opTrim,
            },
          ]);

        if (lotError) {
          onSupabaseError(lotError);
          setFeedback({
            type: 'error',
            text: `Ciclo salvato, ma creazione lotto conservazione fallita: ${lotError.message}`,
          });
          await onRecordSaved();
          return;
        }
        lotCreatedOk = true;
        setLastLabelPreview({
          nomeProdotto: prodTrim,
          ingredienti: activeRicetta?.ingredienti ?? [
            `Conservazione in ${destLabel}`,
          ],
          allergeni: activeRicetta?.allergeni ?? [],
          dataScadenza: scadenzaVal,
          codiceLotto: lottoTrim,
          destinazione,
        });
      } else {
        setLastLabelPreview(null);
      }

      setProdotto('');
      setSelectedRicetta(null);
      setLotOverrides({});
      setManualLotInputs({});
      setManualLotFornitore({});
      setSaveManualToStock({});
      setDettagliManual(false);
      setDettagli(
        targetTipo === 'Ciclo Abbattimento'
          ? buildDettagliCicloAuto('', destinazione, new Date())
          : ''
      );
      setCodiceLottoInput('');
      clearFoto();
      setFeedback({
        type: 'success',
        text: lotCreatedOk
          ? `${targetTipo} "${prodTrim}" e lotto ${lottoTrim} (${destLabel}) salvati correttamente.`
          : `${targetTipo} "${prodTrim}" salvato correttamente${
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

  const buildLabelPayloadParams = (preview: ConservationLabelPreview) => ({
    nomeProdotto: preview.nomeProdotto,
    ingredienti:
      preview.ingredienti.length > 0
        ? preview.ingredienti
        : [
            preview.destinazione === 'congelatore'
              ? 'Conservazione in Congelatore (-18°C)'
              : 'Conservazione in Frigo (0/+4°C)',
          ],
    allergeni: preview.allergeni,
    dataScadenza: preview.dataScadenza,
    codiceLotto: preview.codiceLotto,
  });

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
                setRecipeDropdownOpen(false);
                if (tab === 'Ciclo Abbattimento') {
                  setDettagliManual(false);
                  setDettagli(
                    buildDettagliCicloAuto(prodotto, destinazione, new Date())
                  );
                } else {
                  setDettagliManual(false);
                  setDettagli('');
                }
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
          {/* Prodotto with Recipe Search for Ciclo Abbattimento */}
          <div className="space-y-2 relative" ref={recipeBoxRef}>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="al-prodotto"
                className="block text-sm font-bold text-slate-800"
              >
                Prodotto *
              </label>
              {tipo === 'Ciclo Abbattimento' && ricette.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRecipeDropdownOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F294A] hover:underline cursor-pointer"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>Cerca nelle ricette ({ricette.length})</span>
                </button>
              )}
            </div>

            <div className="relative">
              <input
                id="al-prodotto"
                type="text"
                required
                value={prodotto}
                onFocus={() => {
                  if (tipo === 'Ciclo Abbattimento' && ricette.length > 0) {
                    setRecipeDropdownOpen(true);
                  }
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setProdotto(val);
                  const matched = findMatchingRicetta(val);
                  if (matched) {
                    setSelectedRicetta(matched);
                    if (
                      tipo === 'Ciclo Abbattimento' &&
                      matched.giorni_scadenza &&
                      matched.giorni_scadenza > 0
                    ) {
                      setDataScadenzaInput(
                        addDaysIso(matched.giorni_scadenza)
                      );
                    }
                  } else if (
                    selectedRicetta &&
                    val.trim().toLowerCase() !==
                      selectedRicetta.nome_ricetta.trim().toLowerCase()
                  ) {
                    setSelectedRicetta(null);
                  }
                  if (tipo === 'Ciclo Abbattimento' && ricette.length > 0) {
                    setRecipeDropdownOpen(true);
                  }
                }}
                placeholder={
                  tipo === 'Ciclo Abbattimento'
                    ? 'Cerca ricetta o scrivi il prodotto...'
                    : 'Es. Farina Tipo 00 / Mozzarella Fiordilatte'
                }
                autoComplete="off"
                className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 pr-10 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
              />
              {prodotto && (
                <button
                  type="button"
                  aria-label="Svuota prodotto"
                  onClick={() => {
                    setProdotto('');
                    setSelectedRicetta(null);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {tipo === 'Ciclo Abbattimento' && selectedRicetta && (
              <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Ricetta collegata: {selectedRicetta.nome_ricetta}
                  {selectedRicetta.allergeni?.length
                    ? ` · Allergeni: ${selectedRicetta.allergeni.join(', ')}`
                    : ''}
                </span>
              </p>
            )}

            {tipo === 'Ciclo Abbattimento' &&
              recipeDropdownOpen &&
              ricette.length > 0 && (
                <div className="absolute left-0 right-0 z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100">
                  {filteredRicette.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-slate-500">
                      Nessuna ricetta trovata per &ldquo;{prodotto}&rdquo;. Puoi comunque salvare il nome inserito.
                    </p>
                  ) : (
                    filteredRicette.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleSelectRicetta(r)}
                        className="w-full px-4 py-2.5 text-left hover:bg-blue-50/70 transition-colors cursor-pointer flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {r.nome_ricetta}
                          </p>
                          {r.ingredienti?.length > 0 && (
                            <p className="text-[11px] text-slate-500 truncate">
                              {r.ingredienti.join(', ')}
                            </p>
                          )}
                        </div>
                        {r.giorni_scadenza ? (
                          <span className="shrink-0 rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                            {r.giorni_scadenza} gg
                          </span>
                        ) : null}
                      </button>
                    ))
                  )}
                </div>
              )}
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

        {/* Conservazione e Lotto (Frigo / Congelatore) per Ciclo Abbattimento */}
        {tipo === 'Ciclo Abbattimento' && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
            <div className="space-y-2">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                Conservazione post-abbattimento
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    applyDestinazioneDefaults('frigo', selectedRicetta)
                  }
                  className={`min-h-[50px] flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    destinazione === 'frigo'
                      ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <ThermometerSnowflake className="h-4 w-4 shrink-0" />
                  <span>Frigo (0/+4 °C)</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyDestinazioneDefaults('congelatore', selectedRicetta)
                  }
                  className={`min-h-[50px] flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    destinazione === 'congelatore'
                      ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <Snowflake className="h-4 w-4 shrink-0" />
                  <span>Congelatore (-18 °C)</span>
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={creaLottoConservazione}
                onChange={(e) => setCreaLottoConservazione(e.target.checked)}
                className="h-5 w-5 rounded border-slate-300 text-[#0F294A] focus:ring-[#0F294A]"
              />
              <span className="text-sm font-bold text-slate-800">
                Crea lotto per la conservazione in{' '}
                {destinazione === 'congelatore' ? 'congelatore' : 'frigo'}
              </span>
            </label>

            {creaLottoConservazione && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <label
                    htmlFor="al-codice-lotto"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Codice Lotto Conservazione
                  </label>
                  <input
                    id="al-codice-lotto"
                    type="text"
                    value={codiceLottoInput}
                    onChange={(e) => setCodiceLottoInput(e.target.value)}
                    placeholder={suggestedLotCode}
                    className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold font-mono-tabular text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="al-scadenza"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Scadenza{' '}
                    {destinazione === 'congelatore'
                      ? '(Congelatore)'
                      : '(Frigo)'}
                  </label>
                  <input
                    id="al-scadenza"
                    type="date"
                    value={dataScadenzaInput}
                    onChange={(e) => setDataScadenzaInput(e.target.value)}
                    className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  />
                  <p className="text-[11px] font-medium text-slate-500">
                    {activeRicettaForForm?.giorni_scadenza &&
                    activeRicettaForForm.giorni_scadenza > 0
                      ? `Valore dalla ricetta (+${activeRicettaForForm.giorni_scadenza} gg) — modificabile a mano`
                      : destinazione === 'congelatore'
                      ? 'Ricetta senza durata — predefinito +30 gg (congelatore)'
                      : 'Ricetta senza durata — predefinito +3 gg (frigo)'}
                  </p>
                </div>
              </div>
            )}

            {creaLottoConservazione && resolvedIngredientLots.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                  Lotti Ingredienti (automatico o manuale)
                </span>
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
                  {resolvedIngredientLots.map(
                    ({
                      ingrediente,
                      matchingLots,
                      chosenLot,
                      forceManual,
                      manualCode,
                      manualForn,
                      saveToStock,
                    }) => (
                      <div key={ingrediente} className="p-3 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900">
                              {ingrediente}
                            </p>
                            {chosenLot ? (
                              <p className="text-[11px] font-semibold text-emerald-700">
                                Auto: <span className="font-mono-tabular">{chosenLot.lotto_fornitore}</span>
                                {chosenLot.fornitore ? ` · ${chosenLot.fornitore}` : ''}
                              </p>
                            ) : manualCode ? (
                              <p className="text-[11px] font-semibold text-[#0F294A]">
                                Manuale: <span className="font-mono-tabular">{manualCode}</span>
                                {manualForn ? ` · ${manualForn}` : ''}
                              </p>
                            ) : (
                              <p className="text-[11px] font-semibold text-amber-700">
                                Non presente: inserisci il codice lotto
                              </p>
                            )}
                          </div>

                          {lottiAttivi.length > 0 && (
                            <select
                              aria-label={`Lotto per ${ingrediente}`}
                              value={
                                forceManual
                                  ? '__manual__'
                                  : chosenLot
                                  ? String(chosenLot.id)
                                  : '__manual__'
                              }
                              onChange={(e) =>
                                setLotOverrides((prev) => ({
                                  ...prev,
                                  [ingrediente]: e.target.value,
                                }))
                              }
                              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-[#0F294A] focus:outline-none"
                            >
                              <option value="__manual__">
                                + Inserisci lotto manualmente
                              </option>
                              {matchingLots.length > 0 && (
                                <optgroup label="Corrispondenti">
                                  {matchingLots.map((l) => (
                                    <option key={l.id} value={String(l.id)}>
                                      {l.ingrediente} · {l.lotto_fornitore}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label="Tutti i lotti attivi">
                                {lottiAttivi.map((l) => (
                                  <option key={l.id} value={String(l.id)}>
                                    {l.ingrediente} · {l.lotto_fornitore}
                                  </option>
                                ))}
                              </optgroup>
                            </select>
                          )}
                        </div>

                        {!chosenLot && (
                          <div className="space-y-1.5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={manualLotInputs[ingrediente] || ''}
                                onChange={(e) =>
                                  setManualLotInputs((prev) => ({
                                    ...prev,
                                    [ingrediente]: e.target.value,
                                  }))
                                }
                                placeholder={`Lotto per ${ingrediente}`}
                                className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-slate-50 px-3 font-mono-tabular text-xs font-semibold text-slate-900 focus:bg-white focus:border-[#0F294A] focus:outline-none"
                              />
                              <input
                                type="text"
                                value={manualLotFornitore[ingrediente] || ''}
                                onChange={(e) =>
                                  setManualLotFornitore((prev) => ({
                                    ...prev,
                                    [ingrediente]: e.target.value,
                                  }))
                                }
                                placeholder="Fornitore (opzionale)"
                                className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs text-slate-900 focus:bg-white focus:border-[#0F294A] focus:outline-none"
                              />
                            </div>
                            <label className="inline-flex items-center gap-2 text-[11px] font-medium text-slate-600 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={saveToStock}
                                onChange={(e) =>
                                  setSaveManualToStock((prev) => ({
                                    ...prev,
                                    [ingrediente]: e.target.checked,
                                  }))
                                }
                                className="h-3.5 w-3.5 rounded border-slate-300 text-[#0F294A] focus:ring-[#0F294A]"
                              />
                              <span>Salva anche nei lotti attivi</span>
                            </label>
                          </div>
                        )}
                      </div>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        )}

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
              onClick={() => {
                setDettagliManual(false);
                setDettagli(
                  tipo === 'Ciclo Abbattimento'
                    ? buildDettagliCicloAuto(prodotto, destinazione, new Date())
                    : 'Lotto: L26-0412 · Scadenza: 30/12/2026 · Fornitore: Molino'
                );
              }}
              className="text-xs font-semibold text-[#0F294A] hover:underline cursor-pointer"
            >
              {tipo === 'Ciclo Abbattimento'
                ? 'Ricalcola con orario attuale'
                : 'Inserisci modello rapido'}
            </button>
          </div>
          <textarea
            id="al-dettagli"
            rows={3}
            required
            value={dettagli}
            onChange={(e) => {
              setDettagli(e.target.value);
              if (tipo === 'Ciclo Abbattimento') {
                setDettagliManual(true);
              }
            }}
            placeholder={
              tipo === 'Ciclo Abbattimento'
                ? destinazione === 'congelatore'
                  ? 'Abbattimento negativo compilato automaticamente con fine ciclo ad ora'
                  : 'Abbattimento positivo compilato automaticamente con fine ciclo ad ora'
                : 'Es. Lotto #A409 · Scad. 15/12/2026 · Fornitore Caseificio'
            }
            className="w-full rounded-xl border border-slate-300 bg-white p-3.5 text-sm sm:text-base text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
          />
          {tipo === 'Ciclo Abbattimento' && (
            <p className="text-[11px] text-slate-500">
              {isProdottoCaldoAbbattimento(prodotto)
                ? 'Prodotto caldo rilevato (sughi / focacce / ripieno cipolla): avvio ciclo da +75°C.'
                : 'Avvio ciclo da temperatura ambiente (+20°C). Da +75°C solo per sughi, focacce e ripieno per focaccia alla cipolla.'}
            </p>
          )}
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
            className={`rounded-xl border px-4 py-3 text-sm font-semibold flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            {feedback.type === 'success' && lastLabelPreview && (
              <button
                type="button"
                onClick={() => setLabelModalOpen(true)}
                className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Stampa Etichetta</span>
              </button>
            )}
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
              : tipo === 'Ciclo Abbattimento' && creaLottoConservazione
              ? `Salva Ciclo e Lotto (${destinazione === 'congelatore' ? 'Congelatore' : 'Frigo'})`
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

      {/* Anteprima & Stampa Etichetta Lotto Conservazione */}
      <PrintPreviewModal
        open={labelModalOpen && Boolean(lastLabelPreview)}
        subtitle={
          lastLabelPreview
            ? `Etichetta Conservazione — ${lastLabelPreview.codiceLotto}`
            : undefined
        }
        defaultBluetoothProtocol="tspl"
        onClose={() => setLabelModalOpen(false)}
        onDownloadPdf={() => {
          if (lastLabelPreview) {
            downloadEtichettaProdottoPdf(
              buildLabelPayloadParams(lastLabelPreview)
            );
          }
        }}
        onDownloadThermalLabelPdf={(labelSize) => {
          if (lastLabelPreview) {
            downloadEtichettaProdottoPdf({
              ...buildLabelPayloadParams(lastLabelPreview),
              labelSize: {
                widthMm: labelSize.widthMm,
                heightMm: labelSize.heightMm,
                includeHeader: Boolean(labelSize.includeHeader),
              },
            });
          }
        }}
        onBuildBluetoothData={(paperWidth) =>
          lastLabelPreview
            ? buildEtichettaEscPos(
                buildLabelPayloadParams(lastLabelPreview),
                paperWidth
              )
            : new Uint8Array()
        }
        onBuildTsplData={(labelSize) =>
          lastLabelPreview
            ? buildEtichettaTspl(
                buildLabelPayloadParams(lastLabelPreview),
                labelSize
              )
            : new Uint8Array()
        }
        labelPreviewData={
          lastLabelPreview
            ? buildLabelPayloadParams(lastLabelPreview)
            : undefined
        }
        onBuildCabJscriptData={(labelSize, extras) =>
          lastLabelPreview
            ? buildEtichettaCabJscript(
                buildLabelPayloadParams(lastLabelPreview),
                labelSize,
                extras
              )
            : new Uint8Array()
        }
      >
        {lastLabelPreview && (
          <div className="mx-auto max-w-lg rounded-2xl border-2 border-[#0F294A] bg-white p-6 sm:p-8 text-slate-900 space-y-5">
            <header className="border-b border-slate-300 pb-4 text-center space-y-0.5">
              <p className="text-sm sm:text-base font-extrabold tracking-wide text-[#0F294A] uppercase">
                Panificio Morrone Cosimo
              </p>
              <p className="text-xs font-semibold text-slate-700">
                Via delle Sirene sn · 74020 Torricella (TA)
              </p>
              <p className="text-[11px] font-mono-tabular font-medium text-slate-600">
                P.I. 03071610731 · C.F. MRRCSM77S02E882Q
              </p>
            </header>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Conservazione in{' '}
                {lastLabelPreview.destinazione === 'congelatore'
                  ? 'Congelatore (-18 °C)'
                  : 'Frigo (0 / +4 °C)'}
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F294A] mt-0.5">
                {lastLabelPreview.nomeProdotto}
              </h2>
            </div>

            {lastLabelPreview.ingredienti.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Ingredienti:
                </p>
                <p className="text-sm leading-relaxed text-slate-900">
                  {lastLabelPreview.ingredienti.join(', ')}
                </p>
              </div>
            )}

            {lastLabelPreview.allergeni.length > 0 && (
              <p className="text-sm font-bold text-red-700">
                ALLERGENI:{' '}
                {lastLabelPreview.allergeni.map((a) => a.toUpperCase()).join(', ')}
              </p>
            )}

            <div className="border-t border-slate-300 pt-4 flex items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-bold uppercase text-slate-500">
                  Scadenza
                </p>
                <p className="text-xl font-extrabold text-red-700">
                  {lastLabelPreview.dataScadenza
                    ? formatDateStringIT(lastLabelPreview.dataScadenza)
                    : '—'}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-bold uppercase text-slate-500">
                  Codice Lotto
                </p>
                <p className="text-xl font-extrabold font-mono-tabular text-[#0F294A]">
                  {lastLabelPreview.codiceLotto}
                </p>
              </div>
            </div>
          </div>
        )}
      </PrintPreviewModal>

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
