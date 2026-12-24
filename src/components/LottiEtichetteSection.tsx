import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ALLERGENI_UE,
  AllergeneProdottoRecord,
  CATEGORIE_PRODOTTI,
  CategoriaAllergeni,
  IngredienteLottoAbbinato,
  LottoMateriaPrimaRecord,
  LottoProdottoFinitoRecord,
  RicettaProduzioneRecord,
} from '../types/haccp';
import {
  computeExpiryDateInputValue,
  formatDateIT,
  formatDateStringIT,
  formatDateTimeIT,
  formatTimeIT,
  generateNextCodiceLotto,
  getSavedOperator,
  getTodayDateKey,
  saveOperator,
  supabase,
} from '../lib/supabase';
import { downloadEtichettaProdottoPdf } from '../lib/pdfExport';
import {
  buildEtichettaCabJscript,
  buildEtichettaEscPos,
  buildEtichettaTspl,
} from '../lib/bluetoothPrint';
import { ConfirmActionModal } from './ConfirmActionModal';
import { PrintPreviewModal } from './PrintPreviewModal';

interface LottiEtichetteSectionProps {
  lottiMateriePrime: LottoMateriaPrimaRecord[];
  ricette: RicettaProduzioneRecord[];
  lottiProdottiFiniti: LottoProdottoFinitoRecord[];
  allergeni?: AllergeneProdottoRecord[];
  loading: boolean;
  onDataChanged: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
}

type LottiTab = 'fattura_ai' | 'ricette' | 'genera_etichetta';

interface EditableExtractedLotto {
  tempId: string;
  ingrediente: string;
  fornitore: string;
  lotto_fornitore: string;
  scadenza: string;
}

interface LabelPreviewData {
  nomeProdotto: string;
  ingredienti: string[];
  allergeni: string[];
  dataProduzioneISO: string;
  dataScadenza?: string | null;
  codiceLotto: string;
  ingredientiLotti: IngredienteLottoAbbinato[];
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

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  glutine: ['glutine', 'farina', 'grano', 'frumento', 'semola', 'orzo', 'segale', 'avena', 'farro', 'kamut', 'malto'],
  crostacei: ['crostacei', 'gamberi', 'scampi', 'granchio', 'aragosta'],
  uova: ['uova', 'uovo', 'albume', 'tuorlo'],
  pesce: ['pesce', 'tonno', 'acciughe', 'alici', 'salmone', 'merluzzo'],
  arachidi: ['arachidi', 'arachide'],
  soia: ['soia', 'lecitina di soia'],
  latte: ['latte', 'lattosio', 'mozzarella', 'burro', 'panna', 'formaggio', 'parmigiano', 'ricotta', 'mascarpone', 'yogurt', 'scamorza', 'provola', 'fior di latte', 'stracciatella'],
  'frutta a guscio': ['frutta a guscio', 'mandorle', 'nocciole', 'noci', 'pistacchi', 'anacardi', 'pinoli'],
  sedano: ['sedano'],
  senape: ['senape'],
  sesamo: ['sesamo', 'semi di sesamo'],
  solfiti: ['solfiti', 'anidride solforosa', 'vino'],
  lupini: ['lupini', 'lupino'],
  molluschi: ['molluschi', 'cozze', 'vongole', 'calamari', 'polpo', 'seppie'],
};

function isIngredientAllergenic(
  ingrediente: string,
  allergeni: string[]
): boolean {
  if (!allergeni.length) return false;
  const normIng = normalizeIngredientKey(ingrediente);
  return allergeni.some((alg) => {
    const normAlg = normalizeIngredientKey(alg);
    if (normIng.includes(normAlg)) return true;
    const keywords = ALLERGEN_SYNONYMS[normAlg];
    return keywords ? keywords.some((kw) => normIng.includes(kw)) : false;
  });
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const commaIdx = reader.result.indexOf(',');
        resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
      } else {
        reject(new Error('Impossibile leggere il file immagine.'));
      }
    };
    reader.onerror = () => reject(new Error('Errore lettura immagine.'));
    reader.readAsDataURL(file);
  });
}

async function prepareImageForAi(
  file: File
): Promise<{ base64: string; mimeType: string }> {
  const MAX_DIM = 1600;
  const JPEG_QUALITY = 0.82;
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') resolve(reader.result);
        else reject(new Error('Lettura immagine non riuscita.'));
      };
      reader.onerror = () => reject(new Error('Errore lettura immagine.'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Decodifica immagine non riuscita.'));
      el.src = dataUrl;
    });

    const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height, 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas non disponibile.');

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const compressedUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const commaIdx = compressedUrl.indexOf(',');
    if (commaIdx < 0) throw new Error('Conversione JPEG non riuscita.');
    return {
      base64: compressedUrl.slice(commaIdx + 1),
      mimeType: 'image/jpeg',
    };
  } catch {
    return {
      base64: await fileToBase64(file),
      mimeType: file.type || 'image/jpeg',
    };
  }
}

export function LottiEtichetteSection({
  lottiMateriePrime,
  ricette,
  lottiProdottiFiniti,
  allergeni = [],
  loading,
  onDataChanged,
  onSupabaseError,
}: LottiEtichetteSectionProps) {
  const [activeTab, setActiveTab] = useState<LottiTab>('fattura_ai');

  // --- TAB 1: CARICA FATTURA (AI) ---
  const [fotoPreview, setFotoPreview] = useState<string | null>(null);
  const [uploadedFotoUrl, setUploadedFotoUrl] = useState<string | null>(null);
  const [analyzingAi, setAnalyzingAi] = useState(false);
  const [savingLotti, setSavingLotti] = useState(false);
  const [togglingLottoId, setTogglingLottoId] = useState<string | number | null>(
    null
  );
  const [deletingLottoId, setDeletingLottoId] = useState<string | number | null>(
    null
  );
  const [deletingProdId, setDeletingProdId] = useState<string | number | null>(
    null
  );
  const [extractedRows, setExtractedRows] = useState<EditableExtractedLotto[]>(
    []
  );
  const [fatturaFeedback, setFatturaFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const filePickerRef = useRef<HTMLInputElement | null>(null);

  // --- TAB 2: LE MIE RICETTE ---
  const [editingRicettaId, setEditingRicettaId] = useState<
    string | number | null
  >(null);
  const [nomeRicetta, setNomeRicetta] = useState('');
  const [giorniScadenza, setGiorniScadenza] = useState('');
  const [ingredienteInput, setIngredienteInput] = useState('');
  const [ingredientiRicetta, setIngredientiRicetta] = useState<string[]>([]);
  const [allergeniRicetta, setAllergeniRicetta] = useState<string[]>([]);
  const [categoriaAllergeni, setCategoriaAllergeni] =
    useState<CategoriaAllergeni>('Panetteria');
  const [savingRicetta, setSavingRicetta] = useState(false);
  const [deletingRicettaId, setDeletingRicettaId] = useState<
    string | number | null
  >(null);
  const [ricettaFeedback, setRicettaFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const ricettaFormRef = useRef<HTMLFormElement | null>(null);

  // --- TAB 3: GENERA LOTTO & ETICHETTA ---
  const [selectedRicettaId, setSelectedRicettaId] = useState<string>('');
  const [dataScadenzaInput, setDataScadenzaInput] = useState<string>('');
  const [lotOverrides, setLotOverrides] = useState<Record<string, string>>({});
  const [manualLotInputs, setManualLotInputs] = useState<Record<string, string>>({});
  const [manualLotFornitore, setManualLotFornitore] = useState<Record<string, string>>({});
  const [saveManualToStock, setSaveManualToStock] = useState<Record<string, boolean>>({});
  const [operatoreProduzione, setOperatoreProduzione] = useState<string>(
    () => getSavedOperator() || 'Morrone Cosimo'
  );
  const [savingProduzione, setSavingProduzione] = useState(false);
  const [produzioneFeedback, setProduzioneFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [activeLabelPreview, setActiveLabelPreview] =
    useState<LabelPreviewData | null>(null);
  const [labelModalOpen, setLabelModalOpen] = useState(false);
  const [duplicateProduzioneConfirm, setDuplicateProduzioneConfirm] = useState<{
    nomeProdotto: string;
    existingTime: string;
    existingCodice: string;
  } | null>(null);
  const [deleteProdConfirm, setDeleteProdConfirm] = useState<
    | { mode: 'single'; record: LottoProdottoFinitoRecord }
    | { mode: 'clear' }
    | null
  >(null);

  // Active lots sorted newest first
  const lottiAttivi = useMemo(
    () =>
      [...lottiMateriePrime]
        .filter((l) => l.attivo)
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        ),
    [lottiMateriePrime]
  );

  // Unique normalized ingredient names from warehouse for quick recipe suggestions
  const knownIngredientNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of lottiMateriePrime) {
      const trimmed = l.ingrediente.trim();
      if (trimmed && !map.has(trimmed.toLowerCase())) {
        map.set(trimmed.toLowerCase(), trimmed);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'it'));
  }, [lottiMateriePrime]);

  // --- HANDLERS TAB 1 ---
  const processFatturaFile = async (file: File) => {
    setFatturaFeedback(null);
    setExtractedRows([]);
    setUploadedFotoUrl(null);

    const previewReader = new FileReader();
    previewReader.onload = () => {
      if (typeof previewReader.result === 'string') {
        setFotoPreview(previewReader.result);
      }
    };
    previewReader.readAsDataURL(file);

    setAnalyzingAi(true);
    try {
      // 1. Upload foto in bucket "etichette"
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const storagePath = `fatture_${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 8)}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('etichette')
        .upload(storagePath, file, {
          cacheControl: '3600',
          upsert: false,
        });

      let publicUrl: string | null = null;
      if (uploadError) {
        onSupabaseError(uploadError);
        setFatturaFeedback({
          type: 'error',
          text: `Caricamento immagine nel bucket "etichette" non riuscito (${uploadError.message}). L'analisi AI procederà comunque.`,
        });
      } else {
        const { data: pubData } = supabase.storage
          .from('etichette')
          .getPublicUrl(storagePath);
        publicUrl = pubData.publicUrl;
        setUploadedFotoUrl(publicUrl);
      }

      // 2. Call server-side Gemini analysis (ridimensiona immagine per restare sotto il limite di Vercel)
      const { base64, mimeType } = await prepareImageForAi(file);
      const response = await fetch('/api/analyze-fattura', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
        }),
      });

      const rawText = await response.text();
      let payload: {
        items?: Array<{
          ingrediente?: string;
          fornitore?: string;
          lotto_fornitore?: string;
          scadenza?: string;
        }>;
        error?: string;
      } = {};
      try {
        payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
      } catch {
        const isNotFound = response.status === 404;
        const isTooLarge = response.status === 413;
        setFatturaFeedback({
          type: 'error',
          text: isNotFound
            ? 'Servizio di analisi fatture non trovato sul server (errore 404). Assicurati di aver ripubblicato l’ultima versione su Vercel con la funzione /api/analyze-fattura.'
            : isTooLarge
              ? 'Foto troppo pesante per il server. Prova con una foto più ravvicinata o a risoluzione minore.'
              : `Risposta non valida dal server (HTTP ${response.status}). Verifica che GEMINI_API_KEY sia configurata e riprova.`,
        });
        return;
      }

      if (!response.ok) {
        setFatturaFeedback({
          type: 'error',
          text: payload.error || 'Errore durante l’analisi AI della foto.',
        });
        return;
      }

      const items = payload.items || [];
      if (items.length === 0) {
        setFatturaFeedback({
          type: 'error',
          text: 'Nessun ingrediente o lotto riconosciuto automaticamente. Puoi aggiungere manualmente una riga qui sotto.',
        });
        setExtractedRows([
          {
            tempId: `row-${Date.now()}`,
            ingrediente: '',
            fornitore: '',
            lotto_fornitore: '',
            scadenza: '',
          },
        ]);
        return;
      }

      setExtractedRows(
        items.map((item, idx) => ({
          tempId: `row-${Date.now()}-${idx}`,
          ingrediente: item.ingrediente || '',
          fornitore: item.fornitore || '',
          lotto_fornitore: item.lotto_fornitore || '',
          scadenza: item.scadenza || '',
        }))
      );
      setFatturaFeedback({
        type: 'success',
        text: `Estratti ${items.length} ingredienti dalla foto. Controlla o modifica i campi qui sotto e salva in magazzino.`,
      });
    } catch (err) {
      setFatturaFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Errore imprevisto durante l’elaborazione della fattura.',
      });
    } finally {
      setAnalyzingAi(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void processFatturaFile(file);
    e.target.value = '';
  };

  const updateExtractedRow = (
    tempId: string,
    field: keyof Omit<EditableExtractedLotto, 'tempId'>,
    value: string
  ) => {
    setExtractedRows((prev) =>
      prev.map((row) =>
        row.tempId === tempId ? { ...row, [field]: value } : row
      )
    );
  };

  const addEmptyExtractedRow = () => {
    setExtractedRows((prev) => [
      ...prev,
      {
        tempId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ingrediente: '',
        fornitore: prev[0]?.fornitore || '',
        lotto_fornitore: '',
        scadenza: '',
      },
    ]);
  };

  const removeExtractedRow = (tempId: string) => {
    setExtractedRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const handleSaveExtractedLotti = async (e: FormEvent) => {
    e.preventDefault();
    setFatturaFeedback(null);

    const validRows = extractedRows.filter(
      (r) => r.ingrediente.trim() && r.lotto_fornitore.trim()
    );
    if (validRows.length === 0) {
      setFatturaFeedback({
        type: 'error',
        text: 'Inserisci almeno Ingrediente e Lotto Fornitore per i lotti da salvare.',
      });
      return;
    }

    const normalizeScadenzaForDb = (raw: string): string | null => {
      const s = raw.trim();
      if (!s) return null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
      const dmy = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s);
      if (dmy) {
        return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
      }
      const my = /^(\d{1,2})[\/.-](\d{4})$/.exec(s);
      if (my) {
        const year = Number(my[2]);
        const month = Number(my[1]);
        if (month >= 1 && month <= 12) {
          const lastDay = new Date(year, month, 0).getDate();
          return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        }
      }
      return s;
    };

    setSavingLotti(true);
    try {
      const insertPayload = validRows.map((r) => ({
        ingrediente: r.ingrediente.trim(),
        fornitore: r.fornitore.trim() || null,
        lotto_fornitore: r.lotto_fornitore.trim(),
        scadenza: normalizeScadenzaForDb(r.scadenza),
        foto_fattura_url: uploadedFotoUrl,
        attivo: true,
      }));

      const { error } = await supabase
        .from('lotti_materie_prime')
        .insert(insertPayload);

      if (error) {
        onSupabaseError(error);
        setFatturaFeedback({
          type: 'error',
          text: `Salvataggio su Supabase non riuscito: ${error.message}`,
        });
        return;
      }

      setExtractedRows([]);
      setFotoPreview(null);
      setUploadedFotoUrl(null);
      setFatturaFeedback({
        type: 'success',
        text: `Salvati ${insertPayload.length} lotti attivi in lotti_materie_prime.`,
      });
      await onDataChanged();
    } catch (err) {
      onSupabaseError(err);
      setFatturaFeedback({
        type: 'error',
        text: 'Errore imprevisto durante il salvataggio dei lotti.',
      });
    } finally {
      setSavingLotti(false);
    }
  };

  const handleToggleLottoAttivo = async (lotto: LottoMateriaPrimaRecord) => {
    setTogglingLottoId(lotto.id);
    try {
      const { error } = await supabase
        .from('lotti_materie_prime')
        .update({ attivo: !lotto.attivo })
        .eq('id', lotto.id);

      if (error) {
        onSupabaseError(error);
        return;
      }
      await onDataChanged();
    } catch (err) {
      onSupabaseError(err);
    } finally {
      setTogglingLottoId(null);
    }
  };

  const handleDeleteLotto = async (id: string | number) => {
    setDeletingLottoId(id);
    try {
      const { error } = await supabase
        .from('lotti_materie_prime')
        .delete()
        .eq('id', id);

      if (error) {
        onSupabaseError(error);
        return;
      }
      await onDataChanged();
    } catch (err) {
      onSupabaseError(err);
    } finally {
      setDeletingLottoId(null);
    }
  };

  // --- HANDLERS TAB 2: RICETTE ---
  const addIngredienteToRicetta = (rawVal?: string) => {
    const val = (rawVal ?? ingredienteInput).trim();
    if (!val) return;
    if (
      !ingredientiRicetta.some(
        (existing) => existing.toLowerCase() === val.toLowerCase()
      )
    ) {
      setIngredientiRicetta((prev) => [...prev, val]);
    }
    if (!rawVal) {
      setIngredienteInput('');
    }
  };

  const removeIngredienteFromRicetta = (ing: string) => {
    setIngredientiRicetta((prev) => prev.filter((item) => item !== ing));
  };

  const toggleAllergeneRicetta = (nome: string) => {
    setAllergeniRicetta((prev) =>
      prev.includes(nome) ? prev.filter((a) => a !== nome) : [...prev, nome]
    );
  };

  const resetRicettaForm = () => {
    setEditingRicettaId(null);
    setNomeRicetta('');
    setGiorniScadenza('');
    setIngredienteInput('');
    setIngredientiRicetta([]);
    setAllergeniRicetta([]);
    setCategoriaAllergeni('Panetteria');
  };

  const handleStartEditRicetta = (ricetta: RicettaProduzioneRecord) => {
    setRicettaFeedback(null);
    setEditingRicettaId(ricetta.id);
    setNomeRicetta(ricetta.nome_ricetta || '');
    setGiorniScadenza(
      ricetta.giorni_scadenza && ricetta.giorni_scadenza > 0
        ? String(ricetta.giorni_scadenza)
        : ''
    );
    setIngredienteInput('');
    setIngredientiRicetta(
      Array.isArray(ricetta.ingredienti) ? [...ricetta.ingredienti] : []
    );
    setAllergeniRicetta(
      Array.isArray(ricetta.allergeni) ? [...ricetta.allergeni] : []
    );
    const matchingAllergene = allergeni.find(
      (a) =>
        a.prodotto.trim().toLowerCase() ===
        (ricetta.nome_ricetta || '').trim().toLowerCase()
    );
    setCategoriaAllergeni(matchingAllergene?.categoria || 'Panetteria');
    ricettaFormRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const handleSaveRicetta = async (e: FormEvent) => {
    e.preventDefault();
    setRicettaFeedback(null);

    const nomeTrim = nomeRicetta.trim();
    const pendingIng = ingredienteInput.trim();
    const finalIngredienti =
      pendingIng &&
      !ingredientiRicetta.some(
        (i) => i.toLowerCase() === pendingIng.toLowerCase()
      )
        ? [...ingredientiRicetta, pendingIng]
        : ingredientiRicetta;

    if (!nomeTrim) {
      setRicettaFeedback({
        type: 'error',
        text: 'Inserisci il nome della ricetta (es. Pane Casereccio).',
      });
      return;
    }
    if (finalIngredienti.length === 0) {
      setRicettaFeedback({
        type: 'error',
        text: 'Aggiungi almeno un ingrediente alla ricetta.',
      });
      return;
    }

    let parsedGiorniScadenza: number | null = null;
    if (giorniScadenza.trim()) {
      const parsed = Number.parseInt(giorniScadenza.trim(), 10);
      if (Number.isNaN(parsed) || parsed < 1) {
        setRicettaFeedback({
          type: 'error',
          text: 'Inserisci un numero valido di giorni per la durata/scadenza (almeno 1 giorno).',
        });
        return;
      }
      parsedGiorniScadenza = parsed;
    }

    setSavingRicetta(true);
    try {
      const isEditing = editingRicettaId !== null;
      const payload = {
        nome_ricetta: nomeTrim,
        ingredienti: finalIngredienti,
        allergeni: allergeniRicetta,
        giorni_scadenza: parsedGiorniScadenza,
      };

      const { error } = isEditing
        ? await supabase
            .from('ricette_produzione')
            .update(payload)
            .eq('id', editingRicettaId)
        : await supabase.from('ricette_produzione').insert([payload]);

      if (error) {
        onSupabaseError(error);
        setRicettaFeedback({
          type: 'error',
          text: `${isEditing ? 'Aggiornamento' : 'Salvataggio'} ricetta non riuscito: ${error.message}`,
        });
        return;
      }

      // Sync automatically into Libro Allergeni (table: allergeni)
      const previousRicetta = isEditing
        ? ricette.find((r) => String(r.id) === String(editingRicettaId))
        : undefined;
      const oldNameLower = previousRicetta?.nome_ricetta.trim().toLowerCase();
      const newNameLower = nomeTrim.toLowerCase();

      const existingAllergeneRow =
        allergeni.find(
          (a) => a.prodotto.trim().toLowerCase() === newNameLower
        ) ||
        (oldNameLower
          ? allergeni.find(
              (a) => a.prodotto.trim().toLowerCase() === oldNameLower
            )
          : undefined);

      const allergenePayload = {
        prodotto: nomeTrim,
        categoria: categoriaAllergeni,
        lista_allergeni: allergeniRicetta,
      };

      const { error: allergeneError } = existingAllergeneRow
        ? await supabase
            .from('allergeni')
            .update(allergenePayload)
            .eq('id', existingAllergeneRow.id)
        : await supabase.from('allergeni').insert([allergenePayload]);

      if (allergeneError) {
        onSupabaseError(allergeneError);
        setRicettaFeedback({
          type: 'error',
          text: `Ricetta salvata, ma sincronizzazione nel Libro Allergeni non riuscita: ${allergeneError.message}`,
        });
        await onDataChanged();
        return;
      }

      resetRicettaForm();
      setRicettaFeedback({
        type: 'success',
        text: `Ricetta "${nomeTrim}" ${isEditing ? 'aggiornata' : 'salvata'} con ${finalIngredienti.length} ingredienti${
          parsedGiorniScadenza ? ` e scadenza a ${parsedGiorniScadenza} giorni` : ''
        } e ${existingAllergeneRow ? 'aggiornata' : 'inserita'} nel Libro Allergeni (${categoriaAllergeni}).`,
      });
      await onDataChanged();
    } catch (err) {
      onSupabaseError(err);
      setRicettaFeedback({
        type: 'error',
        text: 'Errore imprevisto durante il salvataggio della ricetta.',
      });
    } finally {
      setSavingRicetta(false);
    }
  };

  const handleDeleteRicetta = async (id: string | number) => {
    setDeletingRicettaId(id);
    try {
      const { error } = await supabase
        .from('ricette_produzione')
        .delete()
        .eq('id', id);

      if (error) {
        onSupabaseError(error);
        return;
      }
      if (String(editingRicettaId) === String(id)) {
        resetRicettaForm();
      }
      if (String(selectedRicettaId) === String(id)) {
        setSelectedRicettaId('');
      }
      await onDataChanged();
    } catch (err) {
      onSupabaseError(err);
    } finally {
      setDeletingRicettaId(null);
    }
  };

  // --- HANDLERS TAB 3: GENERA LOTTO & ETICHETTA ---
  const selectedRicetta = useMemo(
    () =>
      ricette.find((r) => String(r.id) === String(selectedRicettaId)) ||
      ricette[0] ||
      null,
    [ricette, selectedRicettaId]
  );

  useEffect(() => {
    if (!selectedRicetta) {
      setDataScadenzaInput('');
      return;
    }
    setDataScadenzaInput(
      computeExpiryDateInputValue(selectedRicetta.giorni_scadenza, new Date())
    );
  }, [selectedRicetta?.id, selectedRicetta?.giorni_scadenza]);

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

  const resolvedIngredientLots = useMemo(() => {
    if (!selectedRicetta) return [];
    return selectedRicetta.ingredienti.map((ing) => {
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
    selectedRicetta,
    lottiAttivi,
    lotOverrides,
    manualLotInputs,
    manualLotFornitore,
    saveManualToStock,
  ]);

  const nextCodiceLotto = useMemo(
    () =>
      generateNextCodiceLotto(
        lottiProdottiFiniti.map((p) => p.codice_lotto),
        new Date()
      ),
    [lottiProdottiFiniti]
  );

  const executeGeneraLottoEtichetta = async () => {
    if (!selectedRicetta) return;
    setProduzioneFeedback(null);

    const opName = operatoreProduzione.trim() || 'Morrone Cosimo';
    saveOperator(opName);

    const codiceLotto = generateNextCodiceLotto(
      lottiProdottiFiniti.map((p) => p.codice_lotto),
      new Date()
    );
    const dataScadenzaFinal =
      dataScadenzaInput.trim() ||
      computeExpiryDateInputValue(selectedRicetta.giorni_scadenza, new Date()) ||
      null;

    setSavingProduzione(true);
    try {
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
      const { data, error } = await supabase
        .from('lotti_prodotti_finiti')
        .insert([
          {
            codice_lotto: codiceLotto,
            nome_prodotto: selectedRicetta.nome_ricetta,
            ricetta_id: selectedRicetta.id,
            ingredienti_lotti: ingredientiLottiPayload,
            allergeni: selectedRicetta.allergeni || [],
            data_scadenza: dataScadenzaFinal,
            operatore: opName,
          },
        ])
        .select('*')
        .single();

      if (error) {
        onSupabaseError(error);
        setProduzioneFeedback({
          type: 'error',
          text: `Salvataggio produzione non riuscito: ${error.message}`,
        });
        return;
      }

      const savedRecord = data as LottoProdottoFinitoRecord | null;
      const previewObj: LabelPreviewData = {
        nomeProdotto: selectedRicetta.nome_ricetta,
        ingredienti: selectedRicetta.ingredienti,
        allergeni: selectedRicetta.allergeni || [],
        dataProduzioneISO: savedRecord?.created_at || new Date().toISOString(),
        dataScadenza:
          savedRecord?.data_scadenza ||
          dataScadenzaFinal ||
          computeExpiryDateInputValue(
            selectedRicetta.giorni_scadenza,
            savedRecord?.created_at
              ? new Date(savedRecord.created_at)
              : new Date()
          ) ||
          null,
        codiceLotto,
        ingredientiLotti: ingredientiLottiPayload,
      };

      setActiveLabelPreview(previewObj);
      setLabelModalOpen(true);
      setManualLotInputs({});
      setManualLotFornitore({});
      setSaveManualToStock({});
      setLotOverrides({});
      setProduzioneFeedback({
        type: 'success',
        text: `Lotto ${codiceLotto} (${selectedRicetta.nome_ricetta}) salvato e pronto per l'etichetta.`,
      });
      await onDataChanged();
    } catch (err) {
      onSupabaseError(err);
      setProduzioneFeedback({
        type: 'error',
        text: 'Errore imprevisto durante la generazione del lotto.',
      });
    } finally {
      setSavingProduzione(false);
    }
  };

  const handleGeneraLottoEtichetta = async () => {
    if (!selectedRicetta) return;
    setProduzioneFeedback(null);

    const todayKey = getTodayDateKey();
    const targetName = selectedRicetta.nome_ricetta.trim().toLowerCase();
    const existingToday = lottiProdottiFiniti.find(
      (p) =>
        p.nome_prodotto.trim().toLowerCase() === targetName &&
        getTodayDateKey(new Date(p.created_at)) === todayKey
    );

    if (existingToday) {
      setDuplicateProduzioneConfirm({
        nomeProdotto: selectedRicetta.nome_ricetta,
        existingTime: formatTimeIT(existingToday.created_at),
        existingCodice: existingToday.codice_lotto,
      });
      return;
    }

    await executeGeneraLottoEtichetta();
  };

  const resolveRecordExpiry = (record: LottoProdottoFinitoRecord): string | null => {
    if (record.data_scadenza) return record.data_scadenza;
    const matchedRicetta =
      (record.ricetta_id !== null && record.ricetta_id !== undefined
        ? ricette.find((r) => String(r.id) === String(record.ricetta_id))
        : undefined) ||
      ricette.find(
        (r) =>
          r.nome_ricetta.trim().toLowerCase() ===
          record.nome_prodotto.trim().toLowerCase()
      );
    if (
      matchedRicetta?.giorni_scadenza &&
      matchedRicetta.giorni_scadenza > 0
    ) {
      return (
        computeExpiryDateInputValue(
          matchedRicetta.giorni_scadenza,
          record.created_at ? new Date(record.created_at) : new Date()
        ) || null
      );
    }
    return null;
  };

  const openSavedProductionLabel = (record: LottoProdottoFinitoRecord) => {
    const ingredients = Array.isArray(record.ingredienti_lotti)
      ? record.ingredienti_lotti.map((i) => i.ingrediente)
      : [];
    setActiveLabelPreview({
      nomeProdotto: record.nome_prodotto,
      ingredienti: ingredients,
      allergeni: record.allergeni || [],
      dataProduzioneISO: record.created_at,
      dataScadenza: resolveRecordExpiry(record),
      codiceLotto: record.codice_lotto,
      ingredientiLotti: record.ingredienti_lotti || [],
    });
    setLabelModalOpen(true);
  };

  const handleConfirmDeleteProd = async () => {
    if (!deleteProdConfirm) return;
    setProduzioneFeedback(null);
    setDeletingProdId(
      deleteProdConfirm.mode === 'single' ? deleteProdConfirm.record.id : 'ALL'
    );
    try {
      if (deleteProdConfirm.mode === 'single') {
        const { error } = await supabase
          .from('lotti_prodotti_finiti')
          .delete()
          .eq('id', deleteProdConfirm.record.id);

        if (error) {
          onSupabaseError(error);
          setProduzioneFeedback({
            type: 'error',
            text: `Eliminazione lotto non riuscita: ${error.message}`,
          });
          return;
        }
        setProduzioneFeedback({
          type: 'success',
          text: `Lotto ${deleteProdConfirm.record.codice_lotto} eliminato dal registro.`,
        });
      } else {
        const ids = lottiProdottiFiniti.map((p) => p.id);
        if (ids.length > 0) {
          const { error } = await supabase
            .from('lotti_prodotti_finiti')
            .delete()
            .in('id', ids);

          if (error) {
            onSupabaseError(error);
            setProduzioneFeedback({
              type: 'error',
              text: `Cancellazione registro lotti non riuscita: ${error.message}`,
            });
            return;
          }
        }
        setProduzioneFeedback({
          type: 'success',
          text: `Registro lotti prodotti finiti cancellato (${ids.length} lotti eliminati).`,
        });
      }

      setDeleteProdConfirm(null);
      await onDataChanged();
    } catch (err) {
      onSupabaseError(err);
    } finally {
      setDeletingProdId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Lotti &amp; Etichette
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Scansiona fatture con AI, gestisci le ricette e genera lotti di produzione ed etichette tracciate.
            </p>
          </div>
          <div className="font-mono-tabular text-xs sm:text-sm font-bold text-[#0F294A] bg-white border border-slate-200 rounded-xl px-4 py-2.5 self-start sm:self-auto shrink-0">
            {lottiAttivi.length} lotti attivi · {ricette.length} ricette
          </div>
        </div>

        {/* 3 Sub-Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('fattura_ai')}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'fattura_ai'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span className="truncate">Carica Fattura (AI)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('ricette')}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'ricette'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList className="h-4 w-4 shrink-0" />
            <span className="truncate">Le Mie Ricette</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('genera_etichetta')}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'genera_etichetta'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <QrCode className="h-4 w-4 shrink-0" />
            <span className="truncate">Genera Lotto &amp; Etichetta</span>
          </button>
        </div>

        {/* TAB 1: CARICA FATTURA (AI) */}
        {activeTab === 'fattura_ai' && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Scansione Fattura o Etichetta Fornitore (Gemini AI)
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mt-1">
                  Scatta o carica una foto della fattura/etichetta: l&apos;AI salva il file nel bucket <span className="font-mono-tabular">etichette</span> ed estrae automaticamente ingredienti, fornitore, lotto e scadenza.
                </p>
              </div>

              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileChange}
                className="hidden"
              />
              <input
                ref={filePickerRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={analyzingAi}
                  onClick={() => cameraInputRef.current?.click()}
                  className="min-h-[58px] rounded-xl bg-[#0F294A] px-5 py-3 text-sm sm:text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-60 flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Camera className="h-5 w-5 shrink-0" />
                  <span>
                    {analyzingAi
                      ? 'Analisi AI in corso...'
                      : 'Scatta Foto Fattura / Etichetta'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={analyzingAi}
                  onClick={() => filePickerRef.current?.click()}
                  className="min-h-[58px] rounded-xl border border-slate-300 bg-slate-50 px-5 py-3 text-sm sm:text-base font-bold text-slate-800 hover:bg-slate-100 active:scale-[0.99] transition-all disabled:opacity-60 flex items-center justify-center gap-2.5 cursor-pointer"
                >
                  <Upload className="h-5 w-5 shrink-0 text-[#0F294A]" />
                  <span>Carica Immagine da Galleria</span>
                </button>
              </div>

              {fotoPreview && (
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <img
                    src={fotoPreview}
                    alt="Anteprima fattura caricata"
                    className="h-24 w-24 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                  <div className="space-y-1 text-xs sm:text-sm">
                    <p className="font-bold text-slate-900">
                      {analyzingAi
                        ? 'Analisi AI Gemini 2.5 Flash in corso...'
                        : 'Foto fattura/etichetta caricata'}
                    </p>
                    <p className="text-slate-500">
                      {uploadedFotoUrl
                        ? 'Salvata correttamente nel bucket Supabase "etichette".'
                        : 'Elaborazione immagine in corso...'}
                    </p>
                  </div>
                </div>
              )}

              {fatturaFeedback && (
                <div
                  role="status"
                  className={`rounded-xl border px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
                    fatturaFeedback.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  {fatturaFeedback.type === 'success' ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
                  )}
                  <span>{fatturaFeedback.text}</span>
                </div>
              )}

              {extractedRows.length > 0 && (
                <form
                  onSubmit={handleSaveExtractedLotti}
                  className="space-y-4 pt-2 border-t border-slate-200"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="text-sm sm:text-base font-bold text-slate-900">
                      Verifica e Conferma Lotti Estratti ({extractedRows.length})
                    </h4>
                    <button
                      type="button"
                      onClick={addEmptyExtractedRow}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-[#0F294A] hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Aggiungi Riga</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {extractedRows.map((row, idx) => (
                      <div
                        key={row.tempId}
                        className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono-tabular text-xs font-bold text-[#0F294A]">
                            Articolo #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeExtractedRow(row.tempId)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:text-red-900 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Rimuovi</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="space-y-1">
                            <label className="block text-xs font-bold text-slate-700">
                              Ingrediente *
                            </label>
                            <input
                              type="text"
                              required
                              value={row.ingrediente}
                              onChange={(e) =>
                                updateExtractedRow(
                                  row.tempId,
                                  'ingrediente',
                                  e.target.value
                                )
                              }
                              placeholder="Es. Farina Tipo 0"
                              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-[#0F294A] focus:outline-none"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-bold text-slate-700">
                              Fornitore
                            </label>
                            <input
                              type="text"
                              value={row.fornitore}
                              onChange={(e) =>
                                updateExtractedRow(
                                  row.tempId,
                                  'fornitore',
                                  e.target.value
                                )
                              }
                              placeholder="Es. Molino Casillo"
                              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-bold text-slate-700">
                              Lotto Fornitore *
                            </label>
                            <input
                              type="text"
                              required
                              value={row.lotto_fornitore}
                              onChange={(e) =>
                                updateExtractedRow(
                                  row.tempId,
                                  'lotto_fornitore',
                                  e.target.value
                                )
                              }
                              placeholder="Es. L261104"
                              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-mono-tabular text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-xs font-bold text-slate-700">
                              Scadenza
                            </label>
                            <input
                              type="text"
                              value={row.scadenza}
                              onChange={(e) =>
                                updateExtractedRow(
                                  row.tempId,
                                  'scadenza',
                                  e.target.value
                                )
                              }
                              placeholder="YYYY-MM-DD"
                              className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-mono-tabular text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="submit"
                    disabled={savingLotti}
                    className="w-full min-h-[54px] rounded-xl bg-emerald-700 px-6 py-3 text-base font-bold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="h-5 w-5" />
                    <span>
                      {savingLotti
                        ? 'Salvataggio lotti...'
                        : 'Conferma e Salva Lotti Attivi'}
                    </span>
                  </button>
                </form>
              )}

              {extractedRows.length === 0 && !analyzingAi && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={addEmptyExtractedRow}
                    className="text-xs sm:text-sm font-bold text-[#0F294A] hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Oppure inserisci manualmente un lotto materia prima</span>
                  </button>
                </div>
              )}
            </section>

            {/* Magazzino Lotti Materie Prime */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Archivio Lotti Materie Prime
                </h3>
                <span className="font-mono-tabular text-xs font-semibold text-slate-500">
                  {lottiAttivi.length} attivi su {lottiMateriePrime.length}
                </span>
              </div>

              {loading && lottiMateriePrime.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Caricamento lotti materie prime...
                </p>
              ) : lottiMateriePrime.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Nessun lotto registrato. Scatta una foto a una fattura o etichetta per iniziare.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {lottiMateriePrime.map((lotto) => (
                    <div
                      key={lotto.id}
                      className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 text-base">
                            {lotto.ingrediente}
                          </span>
                          <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-[#0F294A]">
                            Lotto: {lotto.lotto_fornitore}
                          </span>
                          {lotto.attivo ? (
                            <span className="rounded-lg bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                              Attivo
                            </span>
                          ) : (
                            <span className="rounded-lg bg-slate-200 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                              Esaurito
                            </span>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm text-slate-500">
                          {lotto.fornitore ? `Fornitore: ${lotto.fornitore} · ` : ''}
                          {lotto.scadenza ? `Scad. ${lotto.scadenza} · ` : ''}
                          Registrato il {formatDateTimeIT(lotto.created_at)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={togglingLottoId === lotto.id}
                          onClick={() => handleToggleLottoAttivo(lotto)}
                          className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                        >
                          {lotto.attivo ? 'Segna Esaurito' : 'Riattiva'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingLottoId === lotto.id}
                          onClick={() => handleDeleteLotto(lotto.id)}
                          aria-label={`Elimina lotto ${lotto.ingrediente}`}
                          className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: LE MIE RICETTE */}
        {activeTab === 'ricette' && (
          <div className="space-y-6">
            <form
              ref={ricettaFormRef}
              onSubmit={handleSaveRicetta}
              className={`rounded-2xl border bg-white p-5 sm:p-6 space-y-5 transition-colors ${
                editingRicettaId !== null
                  ? 'border-[#0F294A] ring-2 ring-[#0F294A]/15'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {editingRicettaId !== null
                    ? `Modifica Ricetta${nomeRicetta.trim() ? `: ${nomeRicetta.trim()}` : ''}`
                    : 'Crea Nuova Ricetta di Produzione'}
                </h3>
                {editingRicettaId !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      resetRicettaForm();
                      setRicettaFeedback(null);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-100 self-start sm:self-auto cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                    <span>Annulla modifica</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                <div className="sm:col-span-8 space-y-2">
                  <label
                    htmlFor="ricetta-nome"
                    className="block text-sm font-bold text-slate-800"
                  >
                    Nome Ricetta / Prodotto *
                  </label>
                  <input
                    id="ricetta-nome"
                    type="text"
                    required
                    value={nomeRicetta}
                    onChange={(e) => setNomeRicetta(e.target.value)}
                    placeholder="Es. Pane Casereccio / Focaccia Barese / Biscotti"
                    className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  />
                </div>

                <div className="sm:col-span-4 space-y-2">
                  <label
                    htmlFor="ricetta-giorni-scadenza"
                    className="block text-sm font-bold text-slate-800"
                  >
                    Durata / Scadenza (in giorni)
                  </label>
                  <input
                    id="ricetta-giorni-scadenza"
                    type="number"
                    min={1}
                    max={3650}
                    step={1}
                    inputMode="numeric"
                    value={giorniScadenza}
                    onChange={(e) => setGiorniScadenza(e.target.value)}
                    placeholder="Es. 3 (freschi) o 30 (biscotti)"
                    className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 font-mono-tabular text-base font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-sm font-bold text-slate-800">
                  Categoria Libro Allergeni (inserimento automatico)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {CATEGORIE_PRODOTTI.map((cat) => {
                    const active = categoriaAllergeni === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoriaAllergeni(cat)}
                        className={`min-h-[44px] rounded-xl border px-3 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                          active
                            ? 'border-[#0F294A] bg-[#0F294A] text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <label
                  htmlFor="ricetta-ingrediente"
                  className="block text-sm font-bold text-slate-800"
                >
                  Ingredienti della Ricetta *
                </label>
                <div className="flex gap-2">
                  <input
                    id="ricetta-ingrediente"
                    type="text"
                    value={ingredienteInput}
                    onChange={(e) => setIngredienteInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addIngredienteToRicetta();
                      }
                    }}
                    placeholder="Es. Farina Tipo 0, Lievito, Sale..."
                    className="flex-1 min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 text-sm sm:text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  />
                  <button
                    type="button"
                    onClick={() => addIngredienteToRicetta()}
                    className="min-h-[50px] rounded-xl bg-[#0F294A] px-4 text-sm font-bold text-white hover:bg-[#173B68] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Aggiungi</span>
                  </button>
                </div>

                {knownIngredientNames.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-slate-500">
                      Suggerimenti dai lotti materie prime caricati:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {knownIngredientNames.map((name) => {
                        const alreadyAdded = ingredientiRicetta.some(
                          (i) => i.toLowerCase() === name.toLowerCase()
                        );
                        return (
                          <button
                            key={name}
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => addIngredienteToRicetta(name)}
                            className={`min-h-[36px] rounded-xl border px-3 text-xs font-bold transition-colors cursor-pointer ${
                              alreadyAdded
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            {alreadyAdded ? `✓ ${name}` : `+ ${name}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {ingredientiRicetta.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {ingredientiRicetta.map((ing) => (
                      <span
                        key={ing}
                        className="inline-flex items-center gap-2 rounded-xl border border-[#0F294A]/30 bg-blue-50 px-3 py-1.5 text-sm font-bold text-[#0F294A]"
                      >
                        <span>{ing}</span>
                        <button
                          type="button"
                          onClick={() => removeIngredienteFromRicetta(ing)}
                          aria-label={`Rimuovi ${ing}`}
                          className="text-slate-500 hover:text-red-700 cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <label className="block text-sm font-bold text-slate-800">
                  Allergeni presenti nella ricetta ({allergeniRicetta.length}{' '}
                  selezionati)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {ALLERGENI_UE.map((alg) => {
                    const checked = allergeniRicetta.includes(alg.nome);
                    return (
                      <button
                        key={alg.codice}
                        type="button"
                        onClick={() => toggleAllergeneRicetta(alg.nome)}
                        className={`min-h-[52px] rounded-xl border p-3 text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
                          checked
                            ? 'border-[#0F294A] bg-blue-50 text-[#0F294A]'
                            : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="font-mono-tabular text-[11px] font-bold opacity-65 block">
                            {String(alg.codice).padStart(2, '0')}
                          </span>
                          <span className="text-xs sm:text-sm font-bold block truncate">
                            {alg.nome}
                          </span>
                        </div>
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                            checked
                              ? 'bg-[#0F294A] text-white'
                              : 'border border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="h-4 w-4 stroke-[2.75]" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {ricettaFeedback && (
                <div
                  role="status"
                  className={`rounded-xl border px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
                    ricettaFeedback.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  {ricettaFeedback.type === 'success' ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                  ) : (
                    <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
                  )}
                  <span>{ricettaFeedback.text}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="submit"
                  disabled={savingRicetta}
                  className="flex-1 min-h-[54px] rounded-xl bg-[#0F294A] px-6 py-3 text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {editingRicettaId !== null ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <Plus className="h-5 w-5" />
                  )}
                  <span>
                    {savingRicetta
                      ? 'Salvataggio...'
                      : editingRicettaId !== null
                      ? 'Salva Modifiche Ricetta'
                      : 'Salva Ricetta in Archivio'}
                  </span>
                </button>
                {editingRicettaId !== null && (
                  <button
                    type="button"
                    disabled={savingRicetta}
                    onClick={() => {
                      resetRicettaForm();
                      setRicettaFeedback(null);
                    }}
                    className="min-h-[54px] rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm sm:text-base font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Annulla
                  </button>
                )}
              </div>
            </form>

            {/* Saved Recipes List */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Ricette Salvate
                </h3>
                <span className="font-mono-tabular text-xs font-semibold text-slate-500">
                  {ricette.length} ricette
                </span>
              </div>

              {loading && ricette.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Caricamento ricette...
                </p>
              ) : ricette.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Nessuna ricetta salvata. Crea la tua prima ricetta dal modulo qui sopra.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {ricette.map((ricetta) => {
                    const isBeingEdited =
                      String(editingRicettaId) === String(ricetta.id);
                    return (
                      <div
                        key={ricetta.id}
                        className={`py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isBeingEdited
                            ? '-mx-3 px-3 rounded-xl bg-blue-50/60'
                            : ''
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-bold text-slate-900 text-base">
                              {ricetta.nome_ricetta}
                            </h4>
                            {ricetta.giorni_scadenza &&
                            ricetta.giorni_scadenza > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-amber-900">
                                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  Durata: {ricetta.giorni_scadenza}{' '}
                                  {ricetta.giorni_scadenza === 1
                                    ? 'giorno'
                                    : 'giorni'}
                                </span>
                              </span>
                            ) : (
                              <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-500">
                                Durata non impostata
                              </span>
                            )}
                            {isBeingEdited && (
                              <span className="rounded-lg bg-[#0F294A] px-2 py-0.5 text-[11px] font-bold text-white">
                                In modifica
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm text-slate-600">
                            <span className="font-semibold text-slate-800">
                              Ingredienti:
                            </span>{' '}
                            {ricetta.ingredienti.join(', ')}
                          </p>
                          <p className="text-xs text-slate-500">
                            <span className="font-semibold text-slate-700">
                              Allergeni:
                            </span>{' '}
                            {ricetta.allergeni && ricetta.allergeni.length > 0
                              ? ricetta.allergeni
                                  .map((a) => a.toUpperCase())
                                  .join(', ')
                              : 'Nessuno dichiarato'}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEditRicetta(ricetta)}
                            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5 text-[#0F294A]" />
                            <span>Modifica</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRicettaId(String(ricetta.id));
                              setActiveTab('genera_etichetta');
                            }}
                            className="min-h-[42px] rounded-xl bg-[#0F294A] px-3.5 text-xs font-bold text-white hover:bg-[#173B68] cursor-pointer"
                          >
                            Usa per Lotto →
                          </button>
                          <button
                            type="button"
                            disabled={deletingRicettaId === ricetta.id}
                            onClick={() => handleDeleteRicetta(ricetta.id)}
                            aria-label={`Elimina ${ricetta.nome_ricetta}`}
                            className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer disabled:opacity-50"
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
          </div>
        )}

        {/* TAB 3: GENERA LOTTO & ETICHETTA */}
        {activeTab === 'genera_etichetta' && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900">
                    Generazione Lotto Prodotto Finito &amp; Etichetta
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500">
                    Seleziona una ricetta: l&apos;app abbina automaticamente i lotti attivi più recenti delle materie prime.
                  </p>
                </div>
                <div className="rounded-xl border border-[#0F294A]/20 bg-blue-50 px-4 py-2 text-right self-start sm:self-auto">
                  <span className="block text-[11px] font-bold uppercase text-slate-500">
                    Prossimo Codice Lotto
                  </span>
                  <span className="font-mono-tabular text-base font-extrabold text-[#0F294A]">
                    {nextCodiceLotto}
                  </span>
                </div>
              </div>

              {ricette.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-700">
                    Nessuna ricetta salvata disponibile.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('ricette')}
                    className="min-h-[46px] inline-flex items-center justify-center rounded-xl bg-[#0F294A] px-5 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
                  >
                    Vai a Le Mie Ricette
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    <div className="lg:col-span-5 space-y-2">
                      <label
                        htmlFor="select-ricetta"
                        className="block text-sm font-bold text-slate-800"
                      >
                        1. Scegli Ricetta di Produzione
                      </label>
                      <select
                        id="select-ricetta"
                        value={selectedRicetta ? String(selectedRicetta.id) : ''}
                        onChange={(e) => {
                          setSelectedRicettaId(e.target.value);
                          setLotOverrides({});
                          setManualLotInputs({});
                          setManualLotFornitore({});
                          setSaveManualToStock({});
                        }}
                        className="w-full min-h-[54px] rounded-xl border border-slate-300 bg-white px-4 text-base font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                      >
                        {ricette.map((r) => (
                          <option key={r.id} value={String(r.id)}>
                            {r.nome_ricetta}
                            {r.giorni_scadenza && r.giorni_scadenza > 0
                              ? ` (${r.giorni_scadenza} gg)`
                              : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="lg:col-span-4 space-y-2">
                      <label
                        htmlFor="produzione-data-scadenza"
                        className="block text-sm font-bold text-slate-800"
                      >
                        2. Data di Scadenza
                      </label>
                      <div className="relative">
                        <CalendarClock className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                        <input
                          id="produzione-data-scadenza"
                          type="date"
                          value={dataScadenzaInput}
                          onChange={(e) => setDataScadenzaInput(e.target.value)}
                          className="w-full min-h-[54px] rounded-xl border border-slate-300 bg-white pl-12 pr-4 font-mono-tabular text-base font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                        />
                      </div>
                      <p className="text-[11px] font-medium text-slate-500">
                        {selectedRicetta?.giorni_scadenza &&
                        selectedRicetta.giorni_scadenza > 0
                          ? `Calcolata da oggi (+${selectedRicetta.giorni_scadenza} gg) — modificabile a mano`
                          : 'Ricetta senza durata predefinita — imposta o lascia vuoto'}
                      </p>
                    </div>

                    <div className="lg:col-span-3 space-y-2">
                      <label
                        htmlFor="produzione-operatore"
                        className="block text-sm font-bold text-slate-800"
                      >
                        3. Operatore
                      </label>
                      <div className="relative">
                        <UserCheck className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                        <input
                          id="produzione-operatore"
                          type="text"
                          value={operatoreProduzione}
                          onChange={(e) => setOperatoreProduzione(e.target.value)}
                          placeholder="Morrone Cosimo"
                          className="w-full min-h-[54px] rounded-xl border border-slate-300 bg-white pl-12 pr-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                        />
                      </div>
                    </div>
                  </div>

                  {selectedRicetta && (
                    <div className="space-y-3">
                      <h4 className="text-sm font-bold text-slate-800">
                        4. Lotti Ingredienti (abbinamento automatico o inserimento manuale)
                      </h4>
                      <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50">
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
                            <div
                              key={ingrediente}
                              className="p-3.5 sm:p-4 space-y-2.5"
                            >
                              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                                <div>
                                  <div className="flex items-center gap-2">
                                    <Tag className="h-4 w-4 text-[#0F294A] shrink-0" />
                                    <span className="font-bold text-slate-900 text-sm sm:text-base">
                                      {ingrediente}
                                    </span>
                                  </div>
                                  {chosenLot ? (
                                    <p className="text-xs text-emerald-800 font-semibold mt-1">
                                      Lotto inserito automaticamente:{' '}
                                      <span className="font-mono-tabular font-bold">
                                        {chosenLot.lotto_fornitore}
                                      </span>
                                      {chosenLot.fornitore
                                        ? ` · ${chosenLot.fornitore}`
                                        : ''}
                                      {chosenLot.scadenza
                                        ? ` · Scad. ${chosenLot.scadenza}`
                                        : ''}
                                    </p>
                                  ) : manualCode ? (
                                    <p className="text-xs text-[#0F294A] font-semibold mt-1">
                                      Lotto manuale:{' '}
                                      <span className="font-mono-tabular font-bold">
                                        {manualCode}
                                      </span>
                                      {manualForn ? ` · ${manualForn}` : ''}
                                    </p>
                                  ) : (
                                    <p className="text-xs text-amber-700 font-semibold mt-1">
                                      Nessun lotto attivo trovato: inseriscilo qui sotto
                                    </p>
                                  )}
                                </div>

                                {lottiAttivi.length > 0 && (
                                  <select
                                    aria-label={`Lotto fornitore per ${ingrediente}`}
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
                                    className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs sm:text-sm font-semibold text-slate-800 focus:border-[#0F294A] focus:outline-none"
                                  >
                                    <option value="__manual__">
                                      + Inserisci lotto manualmente
                                    </option>
                                    {matchingLots.length > 0 && (
                                      <optgroup label="Corrispondenti">
                                        {matchingLots.map((l) => (
                                          <option key={l.id} value={String(l.id)}>
                                            {l.ingrediente} · {l.lotto_fornitore}
                                            {l.fornitore ? ` (${l.fornitore})` : ''}
                                          </option>
                                        ))}
                                      </optgroup>
                                    )}
                                    <optgroup label="Tutti i lotti attivi">
                                      {lottiAttivi.map((l) => (
                                        <option key={l.id} value={String(l.id)}>
                                          {l.ingrediente} · {l.lotto_fornitore}
                                          {l.fornitore ? ` (${l.fornitore})` : ''}
                                        </option>
                                      ))}
                                    </optgroup>
                                  </select>
                                )}
                              </div>

                              {!chosenLot && (
                                <div className="rounded-xl border border-amber-200 bg-white p-3 space-y-2">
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
                                      placeholder={`Codice lotto per ${ingrediente}`}
                                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 font-mono-tabular text-sm font-semibold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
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
                                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                                    />
                                  </div>
                                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={saveToStock}
                                      onChange={(e) =>
                                        setSaveManualToStock((prev) => ({
                                          ...prev,
                                          [ingrediente]: e.target.checked,
                                        }))
                                      }
                                      className="h-4 w-4 rounded border-slate-300 text-[#0F294A] focus:ring-[#0F294A]"
                                    />
                                    <span>
                                      Salva in archivio lotti attivi (verrà inserito automaticamente la prossima volta)
                                    </span>
                                  </label>
                                </div>
                              )}
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {produzioneFeedback && (
                    <div
                      role="status"
                      className={`rounded-xl border px-4 py-3 text-sm font-semibold flex items-center gap-2 ${
                        produzioneFeedback.type === 'success'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-red-200 bg-red-50 text-red-900'
                      }`}
                    >
                      {produzioneFeedback.type === 'success' ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                      ) : (
                        <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
                      )}
                      <span>{produzioneFeedback.text}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={savingProduzione || !selectedRicetta}
                    onClick={handleGeneraLottoEtichetta}
                    className="w-full min-h-[56px] rounded-xl bg-[#0F294A] px-6 py-3 text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2.5 cursor-pointer"
                  >
                    <Printer className="h-5 w-5" />
                    <span>
                      {savingProduzione
                        ? 'Salvataggio produzione...'
                        : `Salva Produzione (${nextCodiceLotto}) & Apri Etichetta`}
                    </span>
                  </button>
                </>
              )}
            </section>

            {/* Storico Lotti Prodotti Finiti */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  Storico Lotti Prodotti Finiti
                </h3>
                <div className="flex items-center gap-2.5">
                  <span className="font-mono-tabular text-xs font-semibold text-slate-500">
                    {lottiProdottiFiniti.length} lotti
                  </span>
                  {lottiProdottiFiniti.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setDeleteProdConfirm({ mode: 'clear' })}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Cancella Registro</span>
                    </button>
                  )}
                </div>
              </div>

              {loading && lottiProdottiFiniti.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Caricamento storico produzioni...
                </p>
              ) : lottiProdottiFiniti.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Nessuna produzione generata. Scegli una ricetta sopra per creare il primo lotto.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {lottiProdottiFiniti.map((prod) => (
                    <div
                      key={prod.id}
                      className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-lg bg-[#0F294A] px-2.5 py-0.5 font-mono-tabular text-xs font-bold text-white">
                            {prod.codice_lotto}
                          </span>
                          <span className="font-bold text-slate-900 text-base">
                            {prod.nome_prodotto}
                          </span>
                          <span className="font-mono-tabular text-xs text-slate-500">
                            Prod. {formatDateIT(prod.created_at)}
                          </span>
                          {(() => {
                            const effectiveExpiry = resolveRecordExpiry(prod);
                            return effectiveExpiry ? (
                              <span className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono-tabular text-xs font-bold text-amber-900">
                                Scad. {formatDateStringIT(effectiveExpiry)}
                              </span>
                            ) : null;
                          })()}
                        </div>
                        <p className="text-xs text-slate-600">
                          {Array.isArray(prod.ingredienti_lotti) &&
                          prod.ingredienti_lotti.length > 0
                            ? prod.ingredienti_lotti
                                .map(
                                  (il) =>
                                    `${il.ingrediente} (${il.lotto_fornitore})`
                                )
                                .join(' · ')
                            : 'Nessun dettaglio lotto'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openSavedProductionLabel(prod)}
                          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 text-xs sm:text-sm font-bold text-[#0F294A] hover:bg-slate-100 cursor-pointer"
                        >
                          <Printer className="h-4 w-4" />
                          <span>Etichetta PDF / Stampa</span>
                        </button>

                        <button
                          type="button"
                          disabled={deletingProdId === prod.id}
                          onClick={() =>
                            setDeleteProdConfirm({ mode: 'single', record: prod })
                          }
                          aria-label={`Elimina lotto ${prod.codice_lotto}`}
                          className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Trash2 className="h-4 w-4" />
                          <span>Elimina</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Anteprima Etichetta Prodotto pronta da scaricare / stampare */}
      <PrintPreviewModal
        open={labelModalOpen && Boolean(activeLabelPreview)}
        subtitle={
          activeLabelPreview
            ? `Etichetta Prodotto — ${activeLabelPreview.codiceLotto}`
            : undefined
        }
        defaultBluetoothProtocol="tspl"
        onClose={() => setLabelModalOpen(false)}
        onDownloadPdf={() => {
          if (activeLabelPreview) {
            downloadEtichettaProdottoPdf(activeLabelPreview);
          }
        }}
        onDownloadThermalLabelPdf={(labelSize) => {
          if (activeLabelPreview) {
            downloadEtichettaProdottoPdf({
              ...activeLabelPreview,
              labelSize: {
                widthMm: labelSize.widthMm,
                heightMm: labelSize.heightMm,
                includeHeader: Boolean(labelSize.includeHeader),
              },
            });
          }
        }}
        onBuildBluetoothData={(paperWidth) =>
          activeLabelPreview
            ? buildEtichettaEscPos(activeLabelPreview, paperWidth)
            : new Uint8Array()
        }
        onBuildTsplData={(labelSize) =>
          activeLabelPreview
            ? buildEtichettaTspl(activeLabelPreview, labelSize)
            : new Uint8Array()
        }
        labelPreviewData={activeLabelPreview || undefined}
        onBuildCabJscriptData={(labelSize, extras) =>
          activeLabelPreview
            ? buildEtichettaCabJscript(activeLabelPreview, labelSize, extras)
            : new Uint8Array()
        }
      >
        {activeLabelPreview && (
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
                Prodotto
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0F294A] mt-0.5">
                {activeLabelPreview.nomeProdotto}
              </h2>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Ingredienti:
              </p>
              <p className="text-sm sm:text-base leading-relaxed text-slate-900">
                {activeLabelPreview.ingredienti.map((ing, index) => {
                  const isAlg = isIngredientAllergenic(
                    ing,
                    activeLabelPreview.allergeni
                  );
                  return (
                    <span key={`${ing}-${index}`}>
                      {index > 0 ? ', ' : ''}
                      {isAlg ? (
                        <strong className="font-extrabold uppercase text-slate-950">
                          {ing.toUpperCase()}
                        </strong>
                      ) : (
                        <span>{ing}</span>
                      )}
                    </span>
                  );
                })}
              </p>

              {activeLabelPreview.allergeni.length > 0 && (
                <p className="pt-1 text-xs sm:text-sm font-extrabold uppercase text-red-700">
                  ALLERGENI:{' '}
                  {activeLabelPreview.allergeni
                    .map((a) => a.toUpperCase())
                    .join(', ')}
                </p>
              )}
            </div>

            <footer className="border-t border-slate-300 pt-4 grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 items-center">
              <div className="rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2">
                <span className="block text-[11px] font-extrabold text-red-800 leading-tight">
                  Da consumarsi preferibilmente entro / Scadenza:
                </span>
                <span className="font-mono-tabular text-base sm:text-lg font-extrabold text-red-700">
                  {activeLabelPreview.dataScadenza
                    ? formatDateStringIT(activeLabelPreview.dataScadenza)
                    : '—'}
                </span>
              </div>
              <div className="sm:text-right print:text-right">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Codice Lotto
                </span>
                <span className="font-mono-tabular text-base sm:text-lg font-extrabold text-[#0F294A]">
                  {activeLabelPreview.codiceLotto}
                </span>
              </div>
            </footer>
          </div>
        )}
      </PrintPreviewModal>

      {/* Conferma controllo produzione già inserito oggi */}
      <ConfirmActionModal
        open={Boolean(duplicateProduzioneConfirm)}
        tone="warning"
        title="Controllo già inserito"
        message={
          duplicateProduzioneConfirm
            ? `Il lotto per "${duplicateProduzioneConfirm.nomeProdotto}" (${duplicateProduzioneConfirm.existingCodice}) è già stato inserito oggi alle ${duplicateProduzioneConfirm.existingTime}. Già inserito: continuare?`
            : ''
        }
        confirmLabel="Sì, continua e genera"
        loading={savingProduzione}
        onCancel={() => setDuplicateProduzioneConfirm(null)}
        onConfirm={() => {
          setDuplicateProduzioneConfirm(null);
          void executeGeneraLottoEtichetta();
        }}
      />

      {/* Conferma eliminazione dal registro lotti */}
      <ConfirmActionModal
        open={Boolean(deleteProdConfirm)}
        tone="danger"
        title={
          deleteProdConfirm?.mode === 'clear'
            ? 'Cancella Registro Lotti'
            : 'Elimina Lotto Prodotto Finito'
        }
        message={
          deleteProdConfirm?.mode === 'clear'
            ? `Vuoi eliminare tutti i ${lottiProdottiFiniti.length} lotti dallo storico prodotti finiti? L'operazione non è reversibile.`
            : deleteProdConfirm?.mode === 'single'
            ? `Vuoi eliminare il lotto ${deleteProdConfirm.record.codice_lotto} (${deleteProdConfirm.record.nome_prodotto}) dal registro?`
            : ''
        }
        confirmLabel={
          deleteProdConfirm?.mode === 'clear'
            ? 'Sì, cancella registro'
            : 'Sì, elimina'
        }
        loading={Boolean(deletingProdId)}
        onCancel={() => setDeleteProdConfirm(null)}
        onConfirm={() => void handleConfirmDeleteProd()}
      />
    </div>
  );
}
