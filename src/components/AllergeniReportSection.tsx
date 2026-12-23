import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  History,
  Pencil,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  ALLERGENI_UE,
  AbbattitoreLottoRecord,
  AllergeneProdottoRecord,
  CATEGORIE_PRODOTTI,
  CategoriaAllergeni,
  ControlloOlioRecord,
  LottoProdottoFinitoRecord,
  PuliziaRecord,
  RicettaProduzioneRecord,
  ShelfLifeItem,
  TemperatureRecord,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  formatDateIT,
  formatDateTimeIT,
  formatTimeIT,
  getDayBoundsISO,
  getMonthBoundsISO,
  loadShelfLifeItems,
  supabase,
} from '../lib/supabase';
import {
  downloadDailyReportPdf,
  downloadLibroAllergeniPdf,
  downloadMonthlyAslPdf,
  downloadShelfLifePdf,
} from '../lib/pdfExport';
import {
  BluetoothPaperWidth,
  buildDailyReportEscPos,
  buildLibroAllergeniEscPos,
  buildMonthlyAslEscPos,
  buildShelfLifeEscPos,
} from '../lib/bluetoothPrint';
import { PrintableDailyReport } from './PrintableDailyReport';
import { PrintPreviewModal } from './PrintPreviewModal';
import { UslAccessManager } from './UslAccessManager';
import { DipendentiAccessManager } from './DipendentiAccessManager';
import {
  PrintableShelfLifeDocument,
  ShelfLifeTableView,
} from './ShelfLifeTableView';
import { StoricoCompletoModal } from './StoricoCompletoModal';

export type ReportTab =
  | 'libro_allergeni'
  | 'shelf_life'
  | 'report_giornaliero'
  | 'riepilogo_asl'
  | 'accesso_usl';

export type AccessSubTab = 'dipendenti' | 'usl';

interface AllergeniReportSectionProps {
  allergeni: AllergeneProdottoRecord[];
  ricette?: RicettaProduzioneRecord[];
  loadingAllergeni: boolean;
  onAllergeniChanged: () => Promise<void>;
  onSupabaseError: (error: unknown) => void;
  requestedTab?: ReportTab | null;
  requestedAccessSubTab?: AccessSubTab | null;
  onTabHandled?: () => void;
  onPreviewUslToken?: (token: string) => void;
  onPreviewEmployeeToken?: (token: string) => void;
  hideAccessManager?: boolean;
}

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

export function AllergeniReportSection({
  allergeni,
  ricette = [],
  loadingAllergeni,
  onAllergeniChanged,
  onSupabaseError,
  requestedTab,
  requestedAccessSubTab,
  onTabHandled,
  onPreviewUslToken,
  onPreviewEmployeeToken,
  hideAccessManager = false,
}: AllergeniReportSectionProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('libro_allergeni');
  const [accessSubTab, setAccessSubTab] = useState<AccessSubTab>('dipendenti');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [storicoOpen, setStoricoOpen] = useState(false);
  const [shelfLifePreviewItems, setShelfLifePreviewItems] = useState<
    ShelfLifeItem[]
  >(() => loadShelfLifeItems());

  useEffect(() => {
    if (requestedTab) {
      if (hideAccessManager && requestedTab === 'accesso_usl') {
        setActiveTab('libro_allergeni');
      } else {
        setActiveTab(requestedTab);
      }
      if (requestedAccessSubTab) {
        setAccessSubTab(requestedAccessSubTab);
      }
      onTabHandled?.();
    }
  }, [requestedTab, requestedAccessSubTab, hideAccessManager, onTabHandled]);

  // Form Libro Allergeni
  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [prodotto, setProdotto] = useState('');
  const [categoria, setCategoria] = useState<CategoriaAllergeni>('Panetteria');
  const [selezionati, setSelezionati] = useState<string[]>([]);
  const [filtroCategoria, setFiltroCategoria] = useState<
    'Tutte' | CategoriaAllergeni
  >('Tutte');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | number | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  // Stato Riepilogo Mensile ASL
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [monthlyTemp, setMonthlyTemp] = useState<TemperatureRecord[]>([]);
  const [monthlyPulizie, setMonthlyPulizie] = useState<PuliziaRecord[]>([]);
  const [monthlyOlio, setMonthlyOlio] = useState<ControlloOlioRecord[]>([]);
  const [loadingMonthly, setLoadingMonthly] = useState(false);

  // Stato Report Giornaliero ASL
  const todayInputValue = `${now.getFullYear()}-${String(
    now.getMonth() + 1
  ).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [selectedDate, setSelectedDate] = useState<string>(todayInputValue);
  const [dailyTemp, setDailyTemp] = useState<TemperatureRecord[]>([]);
  const [dailyPulizie, setDailyPulizie] = useState<PuliziaRecord[]>([]);
  const [dailyOlio, setDailyOlio] = useState<ControlloOlioRecord[]>([]);
  const [dailyAbbattitore, setDailyAbbattitore] = useState<
    AbbattitoreLottoRecord[]
  >([]);
  const [dailyLottiPf, setDailyLottiPf] = useState<
    LottoProdottoFinitoRecord[]
  >([]);
  const [loadingDaily, setLoadingDaily] = useState(false);

  const toggleAllergene = (nome: string) => {
    setSelezionati((prev) =>
      prev.includes(nome) ? prev.filter((item) => item !== nome) : [...prev, nome]
    );
  };

  const resetForm = () => {
    setEditingId(null);
    setProdotto('');
    setCategoria('Panetteria');
    setSelezionati([]);
  };

  const handleStartEdit = (item: AllergeneProdottoRecord) => {
    setFeedback(null);
    setEditingId(item.id);
    setProdotto(item.prodotto || '');
    setCategoria(item.categoria || 'Panetteria');
    setSelezionati(
      Array.isArray(item.lista_allergeni) ? [...item.lista_allergeni] : []
    );
    formRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const handleSaveProdotto = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmed = prodotto.trim();
    if (!trimmed) {
      setFeedback({
        type: 'error',
        text: 'Inserisci il nome del prodotto da salvare nel libro allergeni.',
      });
      return;
    }

    setSaving(true);
    try {
      const isEditing = editingId !== null;
      const payload = {
        prodotto: trimmed,
        categoria,
        lista_allergeni: selezionati,
      };

      const { error } = isEditing
        ? await supabase
            .from('allergeni')
            .update(payload)
            .eq('id', editingId)
        : await supabase.from('allergeni').insert([payload]);

      if (error) {
        onSupabaseError(error);
        setFeedback({
          type: 'error',
          text: `Errore ${isEditing ? 'aggiornamento' : 'salvataggio'} prodotto: ${error.message}`,
        });
        return;
      }

      resetForm();
      setFeedback({
        type: 'success',
        text: `Prodotto "${trimmed}" (${categoria}) ${
          isEditing ? 'aggiornato' : 'aggiunto'
        } nel Libro Allergeni.`,
      });
      await onAllergeniChanged();
    } catch (err) {
      onSupabaseError(err);
      setFeedback({
        type: 'error',
        text: 'Errore imprevisto durante il salvataggio.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProdotto = async (id: string | number) => {
    setDeletingId(id);
    try {
      const { error } = await supabase.from('allergeni').delete().eq('id', id);
      if (error) {
        onSupabaseError(error);
        return;
      }
      if (String(editingId) === String(id)) {
        resetForm();
      }
      await onAllergeniChanged();
    } catch (err) {
      onSupabaseError(err);
    } finally {
      setDeletingId(null);
    }
  };

  const loadMonthlyRecords = async (year: number, month: number) => {
    setLoadingMonthly(true);
    try {
      const { start, end } = getMonthBoundsISO(year, month);
      const [tempRes, pulRes, olioRes] = await Promise.all([
        supabase
          .from('temperature')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
        supabase
          .from('pulizie')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
        supabase
          .from('controllo_olio')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
      ]);

      if (tempRes.error) onSupabaseError(tempRes.error);
      if (pulRes.error) onSupabaseError(pulRes.error);
      if (olioRes.error) onSupabaseError(olioRes.error);

      setMonthlyTemp((tempRes.data as TemperatureRecord[]) || []);
      setMonthlyPulizie((pulRes.data as PuliziaRecord[]) || []);
      setMonthlyOlio((olioRes.data as ControlloOlioRecord[]) || []);
    } catch (err) {
      onSupabaseError(err);
    } finally {
      setLoadingMonthly(false);
    }
  };

  const loadDailyRecords = async (dateStr: string) => {
    setLoadingDaily(true);
    try {
      const { start, end } = getDayBoundsISO(dateStr);
      const [tempRes, pulRes, olioRes, abbRes, pfRes] = await Promise.all([
        supabase
          .from('temperature')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
        supabase
          .from('pulizie')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
        supabase
          .from('controllo_olio')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
        supabase
          .from('abbattitore_lotti')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
        supabase
          .from('lotti_prodotti_finiti')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
      ]);

      if (tempRes.error) onSupabaseError(tempRes.error);
      if (pulRes.error) onSupabaseError(pulRes.error);
      if (olioRes.error) onSupabaseError(olioRes.error);
      if (abbRes.error) onSupabaseError(abbRes.error);
      if (pfRes.error) onSupabaseError(pfRes.error);

      setDailyTemp((tempRes.data as TemperatureRecord[]) || []);
      setDailyPulizie((pulRes.data as PuliziaRecord[]) || []);
      setDailyOlio((olioRes.data as ControlloOlioRecord[]) || []);
      setDailyAbbattitore((abbRes.data as AbbattitoreLottoRecord[]) || []);
      setDailyLottiPf((pfRes.data as LottoProdottoFinitoRecord[]) || []);
    } catch (err) {
      onSupabaseError(err);
    } finally {
      setLoadingDaily(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'riepilogo_asl') {
      void loadMonthlyRecords(selectedYear, selectedMonth);
    }
  }, [activeTab, selectedYear, selectedMonth]);

  useEffect(() => {
    void loadDailyRecords(selectedDate);
  }, [selectedDate, activeTab]);

  const filteredAllergeni = useMemo(() => {
    return allergeni.filter((item) => {
      const matchCat =
        filtroCategoria === 'Tutte' || item.categoria === filtroCategoria;
      const matchSearch =
        !searchQuery.trim() ||
        item.prodotto.toLowerCase().includes(searchQuery.toLowerCase());
      return matchCat && matchSearch;
    });
  }, [allergeni, filtroCategoria, searchQuery]);

  const handlePrint = () => {
    if (activeTab === 'shelf_life') {
      setShelfLifePreviewItems(loadShelfLifeItems());
    }
    setPreviewOpen(true);
  };

  const handleOpenDailyReportPreview = () => {
    setActiveTab('report_giornaliero');
    setPreviewOpen(true);
    void loadDailyRecords(selectedDate);
  };

  const handleDownloadActivePdf = () => {
    if (activeTab === 'report_giornaliero') {
      downloadDailyReportPdf({
        dateLabel: formatDateIT(selectedDate),
        fileDateSlug: selectedDate,
        temperatures: dailyTemp,
        pulizie: dailyPulizie,
        olio: dailyOlio,
        abbattitoreLotti: dailyAbbattitore,
        lottiProdottiFiniti: dailyLottiPf,
        allergeni,
      });
    } else if (activeTab === 'riepilogo_asl') {
      const monthSlug = `${selectedYear}-${String(selectedMonth + 1).padStart(
        2,
        '0'
      )}`;
      downloadMonthlyAslPdf({
        monthLabel: MESI_IT[selectedMonth],
        year: selectedYear,
        fileSlug: monthSlug,
        temperatures: monthlyTemp,
        pulizie: monthlyPulizie,
        olio: monthlyOlio,
      });
    } else if (activeTab === 'shelf_life') {
      downloadShelfLifePdf({
        items: loadShelfLifeItems(),
        ricette,
      });
    } else {
      downloadLibroAllergeniPdf(allergeni);
    }
  };

  const handleBuildBluetoothData = (paperWidth: BluetoothPaperWidth) => {
    if (activeTab === 'report_giornaliero') {
      return buildDailyReportEscPos(
        {
          dateLabel: formatDateIT(selectedDate),
          temperatures: dailyTemp,
          pulizie: dailyPulizie,
          olio: dailyOlio,
          abbattitoreLotti: dailyAbbattitore,
          lottiProdottiFiniti: dailyLottiPf,
        },
        paperWidth
      );
    }
    if (activeTab === 'riepilogo_asl') {
      return buildMonthlyAslEscPos(
        {
          monthLabel: MESI_IT[selectedMonth],
          year: selectedYear,
          temperatures: monthlyTemp,
          pulizie: monthlyPulizie,
          olio: monthlyOlio,
        },
        paperWidth
      );
    }
    if (activeTab === 'shelf_life') {
      return buildShelfLifeEscPos(loadShelfLifeItems(), ricette, paperWidth);
    }
    return buildLibroAllergeniEscPos(allergeni, paperWidth);
  };

  const previewSubtitle =
    activeTab === 'report_giornaliero'
      ? `Report Giornaliero — ${formatDateIT(selectedDate)}`
      : activeTab === 'riepilogo_asl'
      ? `Registro Mensile ASL — ${MESI_IT[selectedMonth]} ${selectedYear}`
      : activeTab === 'shelf_life'
      ? 'Tabelle Shelf Life Prodotti (HACCP)'
      : 'Libro Allergeni (Reg. UE 1169/2011)';

  const monthlyAnomalies = monthlyTemp.filter((t) => !t.conforme).length;
  const monthlyConformi = monthlyTemp.length - monthlyAnomalies;

  const yearOptions = [
    now.getFullYear() - 1,
    now.getFullYear(),
    now.getFullYear() + 1,
  ];

  return (
    <div className="space-y-6">
      {/* Interactive Screen UI (hidden when printing) */}
      <div className="no-print space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Allergeni &amp; Report ASL
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Gestisci i 14 allergeni europei, le tabelle Shelf Life dei prodotti e genera anteprima e PDF per clienti e controlli ASL.
            </p>
          </div>

          {activeTab !== 'accesso_usl' && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setStoricoOpen(true)}
                className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F294A] bg-white px-4 py-2.5 text-sm font-bold text-[#0F294A] hover:bg-blue-50 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <History className="h-4 w-4" />
                <span>Storico dall&apos;Inizio</span>
              </button>

              <button
                type="button"
                onClick={handleOpenDailyReportPreview}
                className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F294A] bg-white px-4 py-2.5 text-sm font-bold text-[#0F294A] hover:bg-blue-50 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <CalendarDays className="h-4 w-4" />
                <span>Report Giornaliero</span>
              </button>

              <button
                type="button"
                onClick={handlePrint}
                className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Stampa PDF</span>
              </button>
            </div>
          )}
        </div>

        {/* Sub-Navigation Tabs */}
        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            hideAccessManager ? 'lg:grid-cols-4' : 'lg:grid-cols-5'
          } gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-1.5`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('libro_allergeni')}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'libro_allergeni'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="h-5 w-5 shrink-0" />
            <span className="truncate">Libro Allergeni</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('shelf_life')}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'shelf_life'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarClock className="h-5 w-5 shrink-0" />
            <span className="truncate">Tabelle Shelf Life</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('report_giornaliero')}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'report_giornaliero'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="h-5 w-5 shrink-0" />
            <span className="truncate">Report Giornaliero</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('riepilogo_asl')}
            className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'riepilogo_asl'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="h-5 w-5 shrink-0" />
            <span className="truncate">Riepilogo Mensile ASL</span>
          </button>

          {!hideAccessManager && (
            <button
              type="button"
              onClick={() => setActiveTab('accesso_usl')}
              className={`min-h-[52px] flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all cursor-pointer ${
                activeTab === 'accesso_usl'
                  ? 'bg-white text-[#0F294A] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-5 w-5 shrink-0" />
              <span className="truncate">Accessi a Tempo</span>
            </button>
          )}
        </div>

        {activeTab === 'accesso_usl' && !hideAccessManager ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAccessSubTab('dipendenti')}
                className={`min-h-[60px] rounded-2xl border p-4 text-left transition-all flex items-center gap-3 cursor-pointer ${
                  accessSubTab === 'dipendenti'
                    ? 'border-[#0F294A] bg-[#0F294A] text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <UserCheck className="h-6 w-6 shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold">
                    Dipendenti a Tempo
                  </div>
                  <div
                    className={`text-xs ${
                      accessSubTab === 'dipendenti'
                        ? 'text-blue-100'
                        : 'text-slate-500'
                    }`}
                  >
                    Operativo · Varia scadenza o togli accesso subito
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setAccessSubTab('usl')}
                className={`min-h-[60px] rounded-2xl border p-4 text-left transition-all flex items-center gap-3 cursor-pointer ${
                  accessSubTab === 'usl'
                    ? 'border-[#0F294A] bg-[#0F294A] text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <ShieldCheck className="h-6 w-6 shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold">
                    Controlli USL / ASL
                  </div>
                  <div
                    className={`text-xs ${
                      accessSubTab === 'usl'
                        ? 'text-blue-100'
                        : 'text-slate-500'
                    }`}
                  >
                    Sola lettura · Report giornaliero, mensile, lotti e allergeni
                  </div>
                </div>
              </button>
            </div>

            {accessSubTab === 'dipendenti' ? (
              <DipendentiAccessManager
                onPreviewEmployeeToken={onPreviewEmployeeToken}
              />
            ) : (
              <UslAccessManager onPreviewUslToken={onPreviewUslToken} />
            )}
          </div>
        ) : activeTab === 'shelf_life' ? (
          <ShelfLifeTableView
            ricette={ricette}
            onOpenPrintPreview={(items) => {
              setShelfLifePreviewItems(items);
              setPreviewOpen(true);
            }}
          />
        ) : activeTab === 'libro_allergeni' ? (
          <>
            {/* Add / Edit Product Form */}
            <form
              ref={formRef}
              onSubmit={handleSaveProdotto}
              className={`rounded-2xl border bg-white p-5 sm:p-6 space-y-5 transition-colors ${
                editingId !== null
                  ? 'border-[#0F294A] ring-2 ring-[#0F294A]/15'
                  : 'border-slate-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  {editingId !== null
                    ? `Modifica Prodotto${prodotto.trim() ? `: ${prodotto.trim()}` : ''}`
                    : 'Aggiungi Prodotto al Banco Vendita'}
                </h3>
                {editingId !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setFeedback(null);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-100 self-start sm:self-auto cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                    <span>Annulla modifica</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
                <div className="lg:col-span-6 space-y-2">
                  <label
                    htmlFor="all-prodotto"
                    className="block text-sm font-bold text-slate-800"
                  >
                    Nome Prodotto *
                  </label>
                  <input
                    id="all-prodotto"
                    type="text"
                    required
                    value={prodotto}
                    onChange={(e) => setProdotto(e.target.value)}
                    placeholder="Es. Pane Casereccio / Parmigiana / Crostata"
                    className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
                  />
                </div>

                <div className="lg:col-span-6 space-y-2">
                  <label className="block text-sm font-bold text-slate-800">
                    Reparto / Categoria *
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {CATEGORIE_PRODOTTI.map((cat) => {
                      const active = categoria === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoria(cat)}
                          className={`min-h-[52px] rounded-xl px-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0F294A] text-white'
                              : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="block text-sm font-bold text-slate-800">
                    Spunta i 14 Allergeni Europei presenti ({selezionati.length}{' '}
                    selezionati)
                  </label>
                  {selezionati.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelezionati([])}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Azzera selezione
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {ALLERGENI_UE.map((alg) => {
                    const checked = selezionati.includes(alg.nome);
                    return (
                      <button
                        key={alg.codice}
                        type="button"
                        onClick={() => toggleAllergene(alg.nome)}
                        className={`min-h-[54px] rounded-xl border p-3 text-left transition-all flex items-center justify-between gap-2 cursor-pointer ${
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

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[54px] rounded-xl bg-[#0F294A] px-6 py-3 text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {editingId !== null ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <Plus className="h-5 w-5" />
                  )}
                  <span>
                    {saving
                      ? 'Salvataggio...'
                      : editingId !== null
                      ? 'Salva Modifiche Prodotto'
                      : 'Salva Prodotto nel Libro Allergeni'}
                  </span>
                </button>
                {editingId !== null && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      resetForm();
                      setFeedback(null);
                    }}
                    className="min-h-[54px] rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm sm:text-base font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Annulla
                  </button>
                )}
              </div>
            </form>

            {/* Product List */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    ['Tutte', ...CATEGORIE_PRODOTTI] as (
                      | 'Tutte'
                      | CategoriaAllergeni
                    )[]
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setFiltroCategoria(cat)}
                      className={`min-h-[42px] rounded-xl px-4 text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                        filtroCategoria === cat
                          ? 'bg-[#0F294A] text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-64">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cerca prodotto..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
                  />
                </div>
              </div>

              {loadingAllergeni && allergeni.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Caricamento prodotti e allergeni...
                </p>
              ) : filteredAllergeni.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Nessun prodotto trovato. Aggiungi il primo prodotto dal modulo qui sopra.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredAllergeni.map((item) => {
                    const isBeingEdited = String(editingId) === String(item.id);
                    return (
                      <div
                        key={item.id}
                        className={`py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isBeingEdited
                            ? '-mx-3 px-3 rounded-xl bg-blue-50/60'
                            : ''
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-slate-900 text-base">
                              {item.prodotto}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-xs font-semibold text-[#0F294A]">
                              {item.categoria}
                            </span>
                            {isBeingEdited && (
                              <span className="rounded-lg bg-[#0F294A] px-2 py-0.5 text-[11px] font-bold text-white">
                                In modifica
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm text-slate-600">
                            {item.lista_allergeni &&
                            item.lista_allergeni.length > 0 ? (
                              <>
                                <span className="font-semibold text-slate-800">
                                  Allergeni:
                                </span>{' '}
                                {item.lista_allergeni.join(', ')}
                              </>
                            ) : (
                              <span className="text-emerald-700 font-medium">
                                Nessuno dei 14 allergeni dichiarati
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEdit(item)}
                            aria-label={`Modifica ${item.prodotto}`}
                            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5 text-[#0F294A]" />
                            <span>Modifica</span>
                          </button>

                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => handleDeleteProdotto(item.id)}
                            aria-label={`Elimina ${item.prodotto}`}
                            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                            <span>Elimina</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : activeTab === 'report_giornaliero' ? (
          /* Report Giornaliero ASL UI */
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Seleziona Giorno per Report Giornaliero
                </h3>
                <p className="text-xs sm:text-sm text-slate-500">
                  Stampa o salva in PDF tutti i controlli di una specifica giornata (Temperature, Pulizie, Olio, Abbattitore).
                </p>
              </div>

              <input
                type="date"
                aria-label="Giorno report"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-4 font-mono-tabular text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            {loadingDaily ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Caricamento dati della giornata da Supabase...
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Temperature del Giorno
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                      {dailyTemp.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Pulizie Registrate
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                      {dailyPulizie.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Controlli Olio
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                      {dailyOlio.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Abbattitore &amp; Lotti
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                      {dailyAbbattitore.length + dailyLottiPf.length}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-blue-50/50 p-4">
                  <p className="text-sm font-medium text-slate-800">
                    Scheda giornaliera pronta per il{' '}
                    <span className="font-bold font-mono-tabular">
                      {formatDateIT(selectedDate)}
                    </span>
                    .
                  </p>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Stampa PDF</span>
                  </button>
                </div>
              </>
            )}
          </section>
        ) : (
          /* Riepilogo Mensile ASL UI */
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Seleziona Mese per Report ASL
                </h3>
                <p className="text-xs sm:text-sm text-slate-500">
                  Anteprima dei registri Temperature e Pulizie pronti per la stampa PDF.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Mese report"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
                >
                  {MESI_IT.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Anno report"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono-tabular text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
                >
                  {yearOptions.map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {loadingMonthly ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Caricamento dati mensili da Supabase...
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Rilevazioni Temperature
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                      {monthlyTemp.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Temperature Conformi
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-emerald-700">
                      {monthlyConformi}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Anomalie Gestite
                    </p>
                    <p
                      className={`mt-1 font-mono-tabular text-2xl font-bold ${
                        monthlyAnomalies > 0 ? 'text-red-600' : 'text-slate-900'
                      }`}
                    >
                      {monthlyAnomalies}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-semibold text-slate-500">
                      Pulizie Registrate
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                      {monthlyPulizie.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 col-span-2 lg:col-span-1">
                    <p className="text-xs font-semibold text-slate-500">
                      Controlli Olio
                    </p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
                      {monthlyOlio.length}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-blue-50/50 p-4">
                  <p className="text-sm font-medium text-slate-800">
                    Documento pronto per{' '}
                    <span className="font-bold">
                      {MESI_IT[selectedMonth]} {selectedYear}
                    </span>{' '}
                    con {monthlyTemp.length} temperature, {monthlyPulizie.length} pulizie e {monthlyOlio.length} controlli olio.
                  </p>
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Stampa PDF</span>
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      {/* PRINTABLE / PREVIEWABLE A4 DOCUMENT */}
      <PrintPreviewModal
        open={previewOpen}
        subtitle={previewSubtitle}
        onClose={() => setPreviewOpen(false)}
        onDownloadPdf={handleDownloadActivePdf}
        onBuildBluetoothData={handleBuildBluetoothData}
      >
        {activeTab === 'report_giornaliero' ? (
          <PrintableDailyReport
            alwaysVisible
            dateLabel={formatDateIT(selectedDate)}
            temperatures={dailyTemp}
            pulizie={dailyPulizie}
            olio={dailyOlio}
            abbattitoreLotti={dailyAbbattitore}
            lottiProdottiFiniti={dailyLottiPf}
            allergeni={allergeni}
          />
        ) : activeTab === 'shelf_life' ? (
          <PrintableShelfLifeDocument
            items={shelfLifePreviewItems}
            ricette={ricette}
          />
        ) : (
          <div className="text-slate-900">
        {activeTab === 'libro_allergeni' ? (
          <div className="space-y-6">
            <header className="border-b-2 border-[#0F294A] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Informazione ai Consumatori · Reg. (UE) n. 1169/2011
                </p>
                <h1 className="text-lg sm:text-xl font-extrabold text-[#0F294A] mt-1">
                  Panificio Morrone Cosimo
                </h1>
                <div className="text-xs font-semibold text-slate-700 mt-0.5 space-y-0.5">
                  <p>Via delle Sirene sn · 74020 Torricella (TA)</p>
                  <p className="font-mono-tabular">P.I. 03071610731 · C.F. MRRCSM77S02E882Q</p>
                </div>
                <p className="text-xs sm:text-sm font-semibold text-slate-700 mt-1.5">
                  Libro Allergeni — Prodotti Venduti Sfusi al Banco
                </p>
              </div>
              <div className="sm:text-right text-xs text-slate-600">
                <p>Aggiornato al</p>
                <p className="font-mono-tabular font-bold text-slate-900">
                  {formatDateIT(new Date().toISOString())}
                </p>
              </div>
            </header>

            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs leading-relaxed">
              <strong>Avviso per la gentile clientela:</strong> per ogni prodotto venduto sfuso al banco sono indicati gli ingredienti allergenici presenti (Allegato II Reg. UE 1169/2011). In caso di allergie o intolleranze alimentari rivolgersi sempre al personale addetto prima dell’acquisto.
            </div>

            {CATEGORIE_PRODOTTI.map((cat) => {
              const items = allergeni.filter((a) => a.categoria === cat);
              if (items.length === 0) return null;
              return (
                <section key={cat} className="space-y-2 print-break-inside-avoid">
                  <h2 className="text-base font-bold text-[#0F294A] border-b border-slate-300 pb-1">
                    {cat}
                  </h2>
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-300 text-left text-slate-600">
                        <th className="py-2 pr-3 w-1/3">Prodotto</th>
                        <th className="py-2">Allergeni Presenti</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2 pr-3 font-bold text-slate-900 align-top">
                            {item.prodotto}
                          </td>
                          <td className="py-2 text-slate-800">
                            {item.lista_allergeni && item.lista_allergeni.length > 0
                              ? item.lista_allergeni.join(', ')
                              : 'Nessun allergene tra i 14 principali dichiarato'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              );
            })}

            <section className="pt-4 border-t border-slate-300 print-break-inside-avoid">
              <h3 className="text-xs font-bold text-slate-700 mb-2">
                Elenco dei 14 Allergeni Alimentari (Reg. UE 1169/2011)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[10px] text-slate-600">
                {ALLERGENI_UE.map((a) => (
                  <div key={a.codice}>
                    <span className="font-bold text-slate-800">
                      {a.codice}. {a.nome}:
                    </span>{' '}
                    {a.descrizione}
                  </div>
                ))}
              </div>
            </section>

            <footer className="pt-6 grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs print-break-inside-avoid">
              <div className="border-t border-slate-400 pt-2">
                Firma Responsabile Autocontrollo HACCP
              </div>
              <div className="border-t border-slate-400 pt-2">
                Data Aggiornamento &amp; Verifica
              </div>
            </footer>
          </div>
        ) : (
          <div className="space-y-6">
            <header className="border-b-2 border-[#0F294A] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Autocontrollo HACCP · Riepilogo per Controlli ASL
                </p>
                <h1 className="text-lg sm:text-xl font-extrabold text-[#0F294A] mt-1">
                  Panificio Morrone Cosimo
                </h1>
                <div className="text-xs font-semibold text-slate-700 mt-0.5 space-y-0.5">
                  <p>Via delle Sirene sn · 74020 Torricella (TA)</p>
                  <p className="font-mono-tabular">P.I. 03071610731 · C.F. MRRCSM77S02E882Q</p>
                </div>
                <p className="text-xs sm:text-sm font-semibold text-slate-700 mt-1.5">
                  Riepilogo Mensile Temperature, Pulizie &amp; Olio · {MESI_IT[selectedMonth]} {selectedYear}
                </p>
              </div>
              <div className="sm:text-right text-xs text-slate-600">
                <p>Data stampa</p>
                <p className="font-mono-tabular font-bold text-slate-900">
                  {formatDateIT(new Date().toISOString())}
                </p>
              </div>
            </header>

            <div className="grid grid-cols-5 gap-2.5 text-xs">
              <div className="border border-slate-300 rounded p-2.5">
                <div className="text-slate-500">Controlli T° Totali</div>
                <div className="font-mono-tabular text-lg font-bold">
                  {monthlyTemp.length}
                </div>
              </div>
              <div className="border border-slate-300 rounded p-2.5">
                <div className="text-slate-500">T° Conformi</div>
                <div className="font-mono-tabular text-lg font-bold">
                  {monthlyConformi}
                </div>
              </div>
              <div className="border border-slate-300 rounded p-2.5">
                <div className="text-slate-500">Anomalie T°</div>
                <div className="font-mono-tabular text-lg font-bold">
                  {monthlyAnomalies}
                </div>
              </div>
              <div className="border border-slate-300 rounded p-2.5">
                <div className="text-slate-500">Pulizie Eseguite</div>
                <div className="font-mono-tabular text-lg font-bold">
                  {monthlyPulizie.length}
                </div>
              </div>
              <div className="border border-slate-300 rounded p-2.5">
                <div className="text-slate-500">Controlli Olio</div>
                <div className="font-mono-tabular text-lg font-bold">
                  {monthlyOlio.length}
                </div>
              </div>
            </div>

            <section className="space-y-2">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-400 pb-1">
                1. Registro Monitoraggio Temperature
              </h2>
              {monthlyTemp.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Nessuna rilevazione registrata nel periodo selezionato.
                </p>
              ) : (
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-300 text-left text-slate-600">
                      <th className="py-1.5 pr-2">Data e Ora</th>
                      <th className="py-1.5 pr-2">Zona</th>
                      <th className="py-1.5 pr-2">Attrezzatura</th>
                      <th className="py-1.5 pr-2 text-right">Valore</th>
                      <th className="py-1.5 pr-2">Esito</th>
                      <th className="py-1.5 pr-2">Operatore</th>
                      <th className="py-1.5">Azione Correttiva</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {monthlyTemp.map((t) => (
                      <tr key={t.id}>
                        <td className="py-1.5 pr-2 font-mono-tabular whitespace-nowrap">
                          {formatDateTimeIT(t.created_at)}
                        </td>
                        <td className="py-1.5 pr-2">{t.zona}</td>
                        <td className="py-1.5 pr-2 font-semibold">
                          {t.attrezzatura}
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono-tabular font-bold">
                          {t.valore > 0 ? `+${t.valore}` : t.valore} °C
                        </td>
                        <td className="py-1.5 pr-2 font-bold">
                          {t.conforme ? 'Conforme' : 'FUORI SOGLIA'}
                        </td>
                        <td className="py-1.5 pr-2">{t.operatore}</td>
                        <td className="py-1.5">{t.azione_correttiva || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="space-y-2">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-400 pb-1">
                2. Registro Pulizie e Sanificazione
              </h2>
              {monthlyPulizie.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Nessuna pulizia registrata nel periodo selezionato.
                </p>
              ) : (
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-300 text-left text-slate-600">
                      <th className="py-1.5 pr-2">Data</th>
                      <th className="py-1.5 pr-2">Ora</th>
                      <th className="py-1.5 pr-2">Freq.</th>
                      <th className="py-1.5 pr-2">Zona</th>
                      <th className="py-1.5 pr-2">Elemento / Attività</th>
                      <th className="py-1.5">Operatore</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {monthlyPulizie.map((p) => {
                      const isMonthly =
                        p.frequenza === 'mensile' ||
                        p.zona === ZONA_PULIZIE_MENSILI;
                      const isWeekly =
                        p.frequenza === 'settimanale' ||
                        p.zona === ZONA_PULIZIE_SETTIMANALI;
                      return (
                        <tr key={p.id}>
                          <td className="py-1.5 pr-2 font-mono-tabular whitespace-nowrap">
                            {formatDateIT(p.created_at)}
                          </td>
                          <td className="py-1.5 pr-2 font-mono-tabular whitespace-nowrap">
                            {formatTimeIT(p.created_at)}
                          </td>
                          <td className="py-1.5 pr-2 font-bold text-[#0F294A] whitespace-nowrap">
                            {isMonthly
                              ? 'Mensile'
                              : isWeekly
                              ? 'Settimanale'
                              : 'Giornaliera'}
                          </td>
                          <td className="py-1.5 pr-2">{p.zona}</td>
                          <td className="py-1.5 pr-2 font-semibold">
                            {p.elemento}
                          </td>
                          <td className="py-1.5">{p.operatore}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>

            <section className="space-y-2">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-400 pb-1">
                3. Registro Controllo Olio di Frittura (TPM &amp; Cambi)
              </h2>
              {monthlyOlio.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Nessun controllo olio registrato nel periodo selezionato.
                </p>
              ) : (
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-300 text-left text-slate-600">
                      <th className="py-1.5 pr-2">Data e Ora</th>
                      <th className="py-1.5 pr-2">Friggitrice</th>
                      <th className="py-1.5 pr-2">Operazione</th>
                      <th className="py-1.5 pr-2 text-right">TPM %</th>
                      <th className="py-1.5 pr-2">Esito</th>
                      <th className="py-1.5">Operatore</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {monthlyOlio.map((o) => (
                      <tr key={o.id}>
                        <td className="py-1.5 pr-2 font-mono-tabular whitespace-nowrap">
                          {formatDateTimeIT(o.created_at)}
                        </td>
                        <td className="py-1.5 pr-2 font-semibold">
                          {o.friggitrice}
                        </td>
                        <td className="py-1.5 pr-2">{o.tipo_operazione}</td>
                        <td className="py-1.5 pr-2 text-right font-mono-tabular font-bold">
                          {o.valore_tpm !== null && o.valore_tpm !== undefined
                            ? `${o.valore_tpm}%`
                            : '—'}
                        </td>
                        <td className="py-1.5 pr-2 font-bold">
                          {o.conforme ? 'Conforme' : 'TPM > 25% (ESAUSTO)'}
                        </td>
                        <td className="py-1.5">{o.operatore}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <footer className="pt-8 grid grid-cols-2 gap-8 text-xs print-break-inside-avoid">
              <div className="border-t border-slate-400 pt-2">
                Firma Responsabile Autocontrollo HACCP
              </div>
              <div className="border-t border-slate-400 pt-2">
                Visto Autorità Competente / Verifica
              </div>
            </footer>
          </div>
        )}
      </div>
        )}
      </PrintPreviewModal>

      <StoricoCompletoModal
        open={storicoOpen}
        onClose={() => setStoricoOpen(false)}
        onSupabaseError={onSupabaseError}
      />
    </div>
  );
}
