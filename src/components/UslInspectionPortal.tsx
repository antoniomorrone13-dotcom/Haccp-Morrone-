import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bluetooth,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  PackageCheck,
  Printer,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  AbbattitoreLottoRecord,
  AccessoUslRecord,
  AllergeneProdottoRecord,
  CATEGORIE_PRODOTTI,
  CategoriaAllergeni,
  ControlloOlioRecord,
  LottoMateriaPrimaRecord,
  LottoProdottoFinitoRecord,
  PuliziaRecord,
  RicettaProduzioneRecord,
  TemperatureRecord,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  computeSha256Hex,
  formatDateIT,
  formatDateStringIT,
  formatDateTimeIT,
  formatRemainingTimeIT,
  formatTimeIT,
  getDayBoundsISO,
  getMonthBoundsISO,
  supabase,
} from '../lib/supabase';
import {
  downloadDailyReportPdf,
  downloadLibroAllergeniPdf,
  downloadMonthlyAslPdf,
} from '../lib/pdfExport';
import {
  buildDailyReportEscPos,
  buildGenericTextTspl,
  buildMonthlyAslEscPos,
} from '../lib/bluetoothPrint';
import { BluetoothPrintModal } from './BluetoothPrintModal';
import { PrintableDailyReport } from './PrintableDailyReport';
import { ShelfLifeTableView } from './ShelfLifeTableView';

interface UslInspectionPortalProps {
  token: string;
  previewMode?: boolean;
  onExitPreview?: () => void;
}

type PortalTab =
  | 'report_giornaliero'
  | 'riepilogo_asl'
  | 'lotti'
  | 'allergeni'
  | 'shelf_life';

type AuthState =
  | { status: 'checking' }
  | {
      status: 'valid';
      tokenId: string;
      expiresAt: string;
      etichetta: string;
    }
  | {
      status: 'denied';
      reason: string;
      expired?: boolean;
      revoked?: boolean;
    };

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

function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function UslInspectionPortal({
  token,
  previewMode = false,
  onExitPreview,
}: UslInspectionPortalProps) {
  const [auth, setAuth] = useState<AuthState>({ status: 'checking' });
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeTab, setActiveTab] = useState<PortalTab>('report_giornaliero');

  const now = new Date();
  const todayInputValue = `${now.getFullYear()}-${String(
    now.getMonth() + 1
  ).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  // Daily report state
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

  // Monthly state
  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [monthlyTemp, setMonthlyTemp] = useState<TemperatureRecord[]>([]);
  const [monthlyPulizie, setMonthlyPulizie] = useState<PuliziaRecord[]>([]);
  const [monthlyOlio, setMonthlyOlio] = useState<ControlloOlioRecord[]>([]);
  const [loadingMonthly, setLoadingMonthly] = useState(false);

  // Lots & Allergens state
  const [lottiMateriePrime, setLottiMateriePrime] = useState<
    LottoMateriaPrimaRecord[]
  >([]);
  const [lottiProdottiFiniti, setLottiProdottiFiniti] = useState<
    LottoProdottoFinitoRecord[]
  >([]);
  const [recentAbbattitore, setRecentAbbattitore] = useState<
    AbbattitoreLottoRecord[]
  >([]);
  const [allergeni, setAllergeni] = useState<AllergeneProdottoRecord[]>([]);
  const [ricette, setRicette] = useState<RicettaProduzioneRecord[]>([]);
  const [loadingBase, setLoadingBase] = useState(false);

  const [allergeniSearch, setAllergeniSearch] = useState('');
  const [allergeniCat, setAllergeniCat] = useState<'Tutte' | CategoriaAllergeni>(
    'Tutte'
  );
  const [btModalTarget, setBtModalTarget] = useState<'daily' | 'monthly' | null>(
    null
  );

  const verifyAccess = useCallback(async () => {
    const trimmed = token.trim();
    if (!trimmed) {
      setAuth({
        status: 'denied',
        reason: 'Link di accesso mancante o non valido.',
      });
      return;
    }

    try {
      const tokenHash = await computeSha256Hex(trimmed);
      const [dbRes, apiRes] = await Promise.all([
        supabase
          .from('accessi_usl')
          .select('*')
          .eq('token_hash', tokenHash)
          .maybeSingle(),
        fetch(`/api/usl-access/verify?token=${encodeURIComponent(trimmed)}`)
          .then((r) => r.json())
          .catch(() => null) as Promise<{
          valid?: boolean;
          expired?: boolean;
          revoked?: boolean;
          reason?: string;
          tokenId?: string;
          expiresAt?: string;
          etichetta?: string;
        } | null>,
      ]);

      const dbRow = !dbRes.error ? (dbRes.data as AccessoUslRecord | null) : null;

      if (dbRow) {
        if (dbRow.revocato) {
          setAuth({
            status: 'denied',
            revoked: true,
            reason: 'Questo link temporaneo è stato revocato dal responsabile HACCP.',
          });
          return;
        }
        if (new Date(dbRow.scade_il).getTime() <= Date.now()) {
          setAuth({
            status: 'denied',
            expired: true,
            reason: 'Il periodo di validità di questo link è terminato.',
          });
          return;
        }
        setAuth({
          status: 'valid',
          tokenId: dbRow.token_id,
          expiresAt: dbRow.scade_il,
          etichetta: dbRow.etichetta || 'Controllo USL / ASL',
        });
        return;
      }

      if (apiRes && apiRes.valid && apiRes.expiresAt && apiRes.tokenId) {
        setAuth({
          status: 'valid',
          tokenId: apiRes.tokenId,
          expiresAt: apiRes.expiresAt,
          etichetta: apiRes.etichetta || 'Controllo USL / ASL',
        });
        return;
      }

      setAuth({
        status: 'denied',
        expired: Boolean(apiRes?.expired),
        revoked: Boolean(apiRes?.revoked),
        reason:
          apiRes?.reason ||
          'Link di accesso USL non valido, scaduto o revocato.',
      });
    } catch {
      setAuth({
        status: 'denied',
        reason: 'Impossibile verificare la validità del link di accesso.',
      });
    }
  }, [token]);

  useEffect(() => {
    void verifyAccess();
  }, [verifyAccess]);

  // 1-second clock + automatic lock on expiration
  useEffect(() => {
    const ticker = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      setAuth((prev) => {
        if (
          prev.status === 'valid' &&
          new Date(prev.expiresAt).getTime() <= current
        ) {
          return {
            status: 'denied',
            expired: true,
            reason: 'Il tempo concesso per l’ispezione è scaduto.',
          };
        }
        return prev;
      });
    }, 1000);
    return () => window.clearInterval(ticker);
  }, []);

  // Poll revocation every 20 seconds while valid
  useEffect(() => {
    if (auth.status !== 'valid') return;
    const poller = window.setInterval(() => {
      void verifyAccess();
    }, 20_000);
    return () => window.clearInterval(poller);
  }, [auth.status, verifyAccess]);

  // Load read-only base datasets when authorized
  useEffect(() => {
    if (auth.status !== 'valid') return;
    let cancelled = false;

    const loadBase = async () => {
      setLoadingBase(true);
      try {
        const [allRes, mpRes, pfRes, abbRes, ricRes] = await Promise.all([
          supabase
            .from('allergeni')
            .select('*')
            .order('prodotto', { ascending: true }),
          supabase
            .from('lotti_materie_prime')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(150),
          supabase
            .from('lotti_prodotti_finiti')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(150),
          supabase
            .from('abbattitore_lotti')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100),
          supabase
            .from('ricette_produzione')
            .select('*')
            .order('nome_prodotto', { ascending: true }),
        ]);

        if (cancelled) return;
        setAllergeni((allRes.data as AllergeneProdottoRecord[]) || []);
        setLottiMateriePrime((mpRes.data as LottoMateriaPrimaRecord[]) || []);
        setLottiProdottiFiniti(
          (pfRes.data as LottoProdottoFinitoRecord[]) || []
        );
        setRecentAbbattitore((abbRes.data as AbbattitoreLottoRecord[]) || []);
        setRicette((ricRes.data as RicettaProduzioneRecord[]) || []);
      } finally {
        if (!cancelled) setLoadingBase(false);
      }
    };

    void loadBase();
    return () => {
      cancelled = true;
    };
  }, [auth.status]);

  // Load selected day records
  useEffect(() => {
    if (auth.status !== 'valid') return;
    let cancelled = false;

    const loadDaily = async () => {
      setLoadingDaily(true);
      try {
        const { start, end } = getDayBoundsISO(selectedDate);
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

        if (cancelled) return;
        setDailyTemp((tempRes.data as TemperatureRecord[]) || []);
        setDailyPulizie((pulRes.data as PuliziaRecord[]) || []);
        setDailyOlio((olioRes.data as ControlloOlioRecord[]) || []);
        setDailyAbbattitore((abbRes.data as AbbattitoreLottoRecord[]) || []);
        setDailyLottiPf((pfRes.data as LottoProdottoFinitoRecord[]) || []);
      } finally {
        if (!cancelled) setLoadingDaily(false);
      }
    };

    void loadDaily();
    return () => {
      cancelled = true;
    };
  }, [auth.status, selectedDate]);

  // Load selected month records
  useEffect(() => {
    if (auth.status !== 'valid') return;
    let cancelled = false;

    const loadMonthly = async () => {
      setLoadingMonthly(true);
      try {
        const { start, end } = getMonthBoundsISO(selectedYear, selectedMonth);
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

        if (cancelled) return;
        setMonthlyTemp((tempRes.data as TemperatureRecord[]) || []);
        setMonthlyPulizie((pulRes.data as PuliziaRecord[]) || []);
        setMonthlyOlio((olioRes.data as ControlloOlioRecord[]) || []);
      } finally {
        if (!cancelled) setLoadingMonthly(false);
      }
    };

    void loadMonthly();
    return () => {
      cancelled = true;
    };
  }, [auth.status, selectedYear, selectedMonth]);

  const filteredAllergeni = useMemo(() => {
    return allergeni.filter((a) => {
      const catOk = allergeniCat === 'Tutte' || a.categoria === allergeniCat;
      const qOk =
        !allergeniSearch.trim() ||
        a.prodotto.toLowerCase().includes(allergeniSearch.toLowerCase());
      return catOk && qOk;
    });
  }, [allergeni, allergeniCat, allergeniSearch]);

  if (auth.status === 'checking') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <ShieldCheck className="h-10 w-10 text-[#0F294A] mx-auto animate-pulse" />
          <h1 className="text-lg font-bold text-slate-900">
            Verifica Accesso Controllo USL...
          </h1>
          <p className="text-sm text-slate-500">
            Controllo validità e durata residua del link temporaneo in corso.
          </p>
        </div>
      </div>
    );
  }

  if (auth.status === 'denied') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-4 shadow-sm">
          <div className="flex h-14 w-14 mx-auto items-center justify-center rounded-2xl bg-red-100 text-red-700">
            <Lock className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-slate-900">
              {auth.revoked
                ? 'Accesso USL Revocato'
                : auth.expired
                ? 'Accesso Temporaneo Scaduto'
                : 'Accesso Non Valido'}
            </h1>
            <p className="text-sm text-slate-600">{auth.reason}</p>
          </div>
          <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
            Per consultare nuovamente il Registro HACCP richiedi al responsabile
            dell’attività la generazione di un nuovo link temporaneo.
          </p>
          {previewMode && onExitPreview && (
            <button
              type="button"
              onClick={onExitPreview}
              className="w-full min-h-[46px] rounded-xl bg-[#0F294A] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
            >
              Torna all’App HACCP
            </button>
          )}
        </div>
      </div>
    );
  }

  const monthlyAnomalies = monthlyTemp.filter((t) => !t.conforme).length;
  const monthlyConformi = monthlyTemp.length - monthlyAnomalies;
  const yearOptions = [
    now.getFullYear() - 1,
    now.getFullYear(),
    now.getFullYear() + 1,
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Inspection Header */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-[#0F294A] text-white">
        <div className="max-w-6xl mx-auto px-4 py-3.5 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                  Portale Ispezione USL / ASL · Sola Lettura
                </span>
                <span className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-white">
                  {auth.etichetta}
                </span>
              </div>
              <h1 className="text-base sm:text-lg font-extrabold leading-tight mt-0.5">
                Panificio Morrone Cosimo — Registro Autocontrollo HACCP
              </h1>
              <p className="text-xs text-blue-100/90">
                Via delle Sirene sn · 74020 Torricella (TA) · P.I. 03071610731 · C.F. MRRCSM77S02E882Q
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="rounded-xl bg-white/10 border border-white/20 px-3.5 py-2 text-xs">
              <div className="flex items-center gap-1.5 text-blue-100">
                <Clock className="h-3.5 w-3.5" />
                <span>Tempo residuo:</span>
                <strong className="font-mono-tabular text-white">
                  {formatRemainingTimeIT(auth.expiresAt, nowMs)}
                </strong>
              </div>
              <div className="font-mono-tabular text-[11px] text-blue-200/90 mt-0.5">
                Valido fino al {formatDateTimeIT(auth.expiresAt)}
              </div>
            </div>

            {previewMode && onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs sm:text-sm font-bold text-[#0F294A] hover:bg-blue-50 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Chiudi Anteprima</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 sm:px-6 space-y-6">
        {/* Read-only Navigation Tabs */}
        <div className="no-print grid grid-cols-2 lg:grid-cols-5 gap-2 rounded-2xl border border-slate-200 bg-slate-100 p-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('report_giornaliero')}
            className={`min-h-[48px] flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'report_giornaliero'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="h-4 w-4 shrink-0" />
            <span className="truncate">Report Giornaliero</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('riepilogo_asl')}
            className={`min-h-[48px] flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'riepilogo_asl'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            <span className="truncate">Riepilogo Mensile ASL</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('lotti')}
            className={`min-h-[48px] flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'lotti'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <PackageCheck className="h-4 w-4 shrink-0" />
            <span className="truncate">Lotti &amp; Tracciabilità</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('allergeni')}
            className={`min-h-[48px] flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'allergeni'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="h-4 w-4 shrink-0" />
            <span className="truncate">Libro Allergeni</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('shelf_life')}
            className={`col-span-2 lg:col-span-1 min-h-[48px] flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              activeTab === 'shelf_life'
                ? 'bg-white text-[#0F294A] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarClock className="h-4 w-4 shrink-0" />
            <span className="truncate">Tabelle Shelf Life</span>
          </button>
        </div>

        {/* 1. Report Giornaliero */}
        {activeTab === 'report_giornaliero' && (
          <section className="space-y-4">
            <div className="no-print rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label
                  htmlFor="usl-daily-date"
                  className="text-sm font-bold text-slate-800 whitespace-nowrap"
                >
                  Data controlli:
                </label>
                <input
                  id="usl-daily-date"
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono-tabular text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadDailyReportPdf({
                      dateLabel: formatDateIT(selectedDate),
                      fileDateSlug: selectedDate,
                      temperatures: dailyTemp,
                      pulizie: dailyPulizie,
                      olio: dailyOlio,
                      abbattitoreLotti: dailyAbbattitore,
                      lottiProdottiFiniti: dailyLottiPf,
                      allergeni,
                    })
                  }
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#0F294A] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Scarica PDF Giornaliero</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBtModalTarget('daily')}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#0F294A]/30 bg-blue-50 px-4 py-2 text-xs sm:text-sm font-bold text-[#0F294A] hover:bg-blue-100 cursor-pointer"
                >
                  <Bluetooth className="h-4 w-4" />
                  <span>Bluetooth</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  <span>Stampa</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">
              {loadingDaily ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Caricamento scheda giornaliera...
                </p>
              ) : (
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
              )}
            </div>
          </section>
        )}

        {/* 2. Riepilogo Mensile ASL */}
        {activeTab === 'riepilogo_asl' && (
          <section className="space-y-4">
            <div className="no-print rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Mese controllo USL"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(Number(e.target.value))}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-900"
                >
                  {MESI_IT.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Anno controllo USL"
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono-tabular text-sm font-bold text-slate-900"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadMonthlyAslPdf({
                      monthLabel: MESI_IT[selectedMonth],
                      year: selectedYear,
                      fileSlug: `${selectedYear}-${String(
                        selectedMonth + 1
                      ).padStart(2, '0')}`,
                      temperatures: monthlyTemp,
                      pulizie: monthlyPulizie,
                      olio: monthlyOlio,
                    })
                  }
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#0F294A] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>Scarica PDF Mensile ASL</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBtModalTarget('monthly')}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-[#0F294A]/30 bg-blue-50 px-4 py-2 text-xs sm:text-sm font-bold text-[#0F294A] hover:bg-blue-100 cursor-pointer"
                >
                  <Bluetooth className="h-4 w-4" />
                  <span>Bluetooth</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <Printer className="h-4 w-4" />
                  <span>Stampa</span>
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
              {loadingMonthly ? (
                <p className="py-10 text-center text-sm text-slate-500">
                  Caricamento riepilogo mensile...
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="text-slate-500">Controlli T° Totali</div>
                      <div className="font-mono-tabular text-xl font-bold mt-1">
                        {monthlyTemp.length}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="text-slate-500">T° Conformi</div>
                      <div className="font-mono-tabular text-xl font-bold text-emerald-700 mt-1">
                        {monthlyConformi}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="text-slate-500">Anomalie T°</div>
                      <div
                        className={`font-mono-tabular text-xl font-bold mt-1 ${
                          monthlyAnomalies > 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {monthlyAnomalies}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                      <div className="text-slate-500">Pulizie Eseguite</div>
                      <div className="font-mono-tabular text-xl font-bold mt-1">
                        {monthlyPulizie.length}
                      </div>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 col-span-2 lg:col-span-1">
                      <div className="text-slate-500">Controlli Olio</div>
                      <div className="font-mono-tabular text-xl font-bold mt-1">
                        {monthlyOlio.length}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
                      1. Registro Temperature — {MESI_IT[selectedMonth]} {selectedYear}
                    </h2>
                    {monthlyTemp.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Nessuna rilevazione nel mese selezionato.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-600">
                              <th className="py-2 px-2">Data e Ora</th>
                              <th className="py-2 px-2">Zona</th>
                              <th className="py-2 px-2">Attrezzatura</th>
                              <th className="py-2 px-2 text-right">Valore</th>
                              <th className="py-2 px-2">Esito</th>
                              <th className="py-2 px-2">Operatore</th>
                              <th className="py-2 px-2">Azione Correttiva</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {monthlyTemp.map((t) => (
                              <tr key={t.id}>
                                <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                                  {formatDateTimeIT(t.created_at)}
                                </td>
                                <td className="py-1.5 px-2">{t.zona}</td>
                                <td className="py-1.5 px-2 font-semibold">
                                  {t.attrezzatura}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono-tabular font-bold">
                                  {t.valore > 0 ? `+${t.valore}` : t.valore} °C
                                </td>
                                <td
                                  className={`py-1.5 px-2 font-bold ${
                                    t.conforme ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {t.conforme ? 'Conforme' : 'FUORI SOGLIA'}
                                </td>
                                <td className="py-1.5 px-2">{t.operatore}</td>
                                <td className="py-1.5 px-2">
                                  {t.azione_correttiva || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
                      2. Registro Pulizie e Sanificazione
                    </h2>
                    {monthlyPulizie.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Nessuna pulizia registrata nel mese selezionato.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-600">
                              <th className="py-2 px-2">Data</th>
                              <th className="py-2 px-2">Ora</th>
                              <th className="py-2 px-2">Freq.</th>
                              <th className="py-2 px-2">Zona</th>
                              <th className="py-2 px-2">Elemento / Attività</th>
                              <th className="py-2 px-2">Operatore</th>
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
                                  <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                                    {formatDateIT(p.created_at)}
                                  </td>
                                  <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                                    {formatTimeIT(p.created_at)}
                                  </td>
                                  <td className="py-1.5 px-2 font-bold text-[#0F294A] whitespace-nowrap">
                                    {isMonthly
                                      ? 'Mensile'
                                      : isWeekly
                                      ? 'Settimanale'
                                      : 'Giornaliera'}
                                  </td>
                                  <td className="py-1.5 px-2">{p.zona}</td>
                                  <td className="py-1.5 px-2 font-semibold">
                                    {p.elemento}
                                  </td>
                                  <td className="py-1.5 px-2">{p.operatore}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
                      3. Controllo Olio Frittura (TPM &amp; Cambi)
                    </h2>
                    {monthlyOlio.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Nessun controllo olio nel mese selezionato.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-600">
                              <th className="py-2 px-2">Data e Ora</th>
                              <th className="py-2 px-2">Friggitrice</th>
                              <th className="py-2 px-2">Operazione</th>
                              <th className="py-2 px-2 text-right">TPM %</th>
                              <th className="py-2 px-2">Esito</th>
                              <th className="py-2 px-2">Operatore</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {monthlyOlio.map((o) => (
                              <tr key={o.id}>
                                <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                                  {formatDateTimeIT(o.created_at)}
                                </td>
                                <td className="py-1.5 px-2 font-semibold">
                                  {o.friggitrice}
                                </td>
                                <td className="py-1.5 px-2">{o.tipo_operazione}</td>
                                <td className="py-1.5 px-2 text-right font-mono-tabular font-bold">
                                  {o.valore_tpm !== null &&
                                  o.valore_tpm !== undefined
                                    ? `${o.valore_tpm}%`
                                    : '—'}
                                </td>
                                <td
                                  className={`py-1.5 px-2 font-bold ${
                                    o.conforme ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {o.conforme ? 'Conforme' : 'TPM > 25%'}
                                </td>
                                <td className="py-1.5 px-2">{o.operatore}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* 3. Lotti & Tracciabilità */}
        {activeTab === 'lotti' && (
          <section className="space-y-6">
            {loadingBase ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                Caricamento registri lotti e tracciabilità...
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
                  <h2 className="text-base font-bold text-[#0F294A]">
                    Lotti Prodotti Finiti ({lottiProdottiFiniti.length})
                  </h2>
                  {lottiProdottiFiniti.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      Nessun lotto di produzione registrato.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-600">
                            <th className="py-2 px-2">Codice Lotto</th>
                            <th className="py-2 px-2">Prodotto</th>
                            <th className="py-2 px-2">Scadenza</th>
                            <th className="py-2 px-2">Ingredienti &amp; Lotti Materie Prime</th>
                            <th className="py-2 px-2">Allergeni</th>
                            <th className="py-2 px-2">Data Reg.</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {lottiProdottiFiniti.map((lot) => (
                            <tr key={lot.id}>
                              <td className="py-2 px-2 font-mono-tabular font-bold text-[#0F294A] whitespace-nowrap">
                                {lot.codice_lotto}
                              </td>
                              <td className="py-2 px-2 font-semibold text-slate-900">
                                {lot.nome_prodotto}
                              </td>
                              <td className="py-2 px-2 font-mono-tabular whitespace-nowrap">
                                {lot.data_scadenza
                                  ? formatDateStringIT(lot.data_scadenza)
                                  : '—'}
                              </td>
                              <td className="py-2 px-2 text-slate-700">
                                {Array.isArray(lot.ingredienti_lotti) &&
                                lot.ingredienti_lotti.length > 0
                                  ? lot.ingredienti_lotti
                                      .map(
                                        (il) =>
                                          `${il.ingrediente} (${il.lotto_fornitore})`
                                      )
                                      .join(', ')
                                  : '—'}
                              </td>
                              <td className="py-2 px-2 font-semibold text-slate-800">
                                {Array.isArray(lot.allergeni) &&
                                lot.allergeni.length > 0
                                  ? lot.allergeni.join(', ').toUpperCase()
                                  : 'Nessuno'}
                              </td>
                              <td className="py-2 px-2 font-mono-tabular whitespace-nowrap text-slate-500">
                                {formatDateTimeIT(lot.created_at)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
                  <h2 className="text-base font-bold text-[#0F294A]">
                    Lotti Materie Prime in Ingresso ({lottiMateriePrime.length})
                  </h2>
                  {lottiMateriePrime.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      Nessun lotto materia prima registrato.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-600">
                            <th className="py-2 px-2">Ingrediente</th>
                            <th className="py-2 px-2">Fornitore</th>
                            <th className="py-2 px-2">Lotto Fornitore</th>
                            <th className="py-2 px-2">Scadenza</th>
                            <th className="py-2 px-2">Stato</th>
                            <th className="py-2 px-2">Documento</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {lottiMateriePrime.map((mp) => {
                            const docUrl = safeExternalUrl(mp.foto_fattura_url);
                            return (
                              <tr key={mp.id}>
                                <td className="py-2 px-2 font-semibold text-slate-900">
                                  {mp.ingrediente}
                                </td>
                                <td className="py-2 px-2 text-slate-700">
                                  {mp.fornitore || '—'}
                                </td>
                                <td className="py-2 px-2 font-mono-tabular font-bold">
                                  {mp.lotto_fornitore}
                                </td>
                                <td className="py-2 px-2 font-mono-tabular whitespace-nowrap">
                                  {mp.scadenza
                                    ? formatDateStringIT(mp.scadenza)
                                    : '—'}
                                </td>
                                <td className="py-2 px-2 font-bold">
                                  {mp.attivo ? (
                                    <span className="text-emerald-700">Attivo</span>
                                  ) : (
                                    <span className="text-slate-500">Esaurito</span>
                                  )}
                                </td>
                                <td className="py-2 px-2">
                                  {docUrl ? (
                                    <a
                                      href={docUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 font-bold text-[#0F294A] hover:underline"
                                    >
                                      <span>Vedi Foto</span>
                                      <ExternalLink className="h-3 w-3" />
                                    </a>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {recentAbbattitore.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
                    <h2 className="text-base font-bold text-[#0F294A]">
                      Registrazioni Abbattitore Termico ({recentAbbattitore.length})
                    </h2>
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-600">
                            <th className="py-2 px-2">Data e Ora</th>
                            <th className="py-2 px-2">Tipo</th>
                            <th className="py-2 px-2">Prodotto</th>
                            <th className="py-2 px-2">Dettagli</th>
                            <th className="py-2 px-2">Operatore</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {recentAbbattitore.map((a) => (
                            <tr key={a.id}>
                              <td className="py-2 px-2 font-mono-tabular whitespace-nowrap">
                                {formatDateTimeIT(a.created_at)}
                              </td>
                              <td className="py-2 px-2">{a.tipo}</td>
                              <td className="py-2 px-2 font-semibold">
                                {a.prodotto}
                              </td>
                              <td className="py-2 px-2">{a.dettagli}</td>
                              <td className="py-2 px-2">{a.operatore}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* 4. Libro Allergeni */}
        {activeTab === 'allergeni' && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Libro Allergeni — Reg. UE 1169/2011
                </h2>
                <p className="text-xs text-slate-500">
                  Consultazione in sola lettura dei prodotti venduti sfusi al banco.
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadLibroAllergeniPdf(allergeni)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>Scarica PDF Libro Allergeni</span>
              </button>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(
                  ['Tutte', ...CATEGORIE_PRODOTTI] as (
                    | 'Tutte'
                    | CategoriaAllergeni
                  )[]
                ).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setAllergeniCat(cat)}
                    className={`min-h-[40px] rounded-xl px-3.5 text-xs font-bold cursor-pointer ${
                      allergeniCat === cat
                        ? 'bg-[#0F294A] text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={allergeniSearch}
                  onChange={(e) => setAllergeniSearch(e.target.value)}
                  placeholder="Cerca prodotto..."
                  className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900"
                />
              </div>
            </div>

            {filteredAllergeni.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">
                Nessun prodotto trovato.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-600">
                      <th className="py-2.5 px-3">Reparto</th>
                      <th className="py-2.5 px-3">Prodotto</th>
                      <th className="py-2.5 px-3">Allergeni Presenti</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredAllergeni.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2.5 px-3 font-semibold text-[#0F294A] whitespace-nowrap">
                          {item.categoria}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">
                          {item.prodotto}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">
                          {item.lista_allergeni && item.lista_allergeni.length > 0
                            ? item.lista_allergeni.join(', ')
                            : 'Nessuno dei 14 allergeni dichiarato'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* 5. Tabelle Shelf Life */}
        {activeTab === 'shelf_life' && (
          <ShelfLifeTableView ricette={ricette} readOnly />
        )}
      </main>

      <BluetoothPrintModal
        open={btModalTarget !== null}
        documentLabel={
          btModalTarget === 'monthly'
            ? `Riepilogo Mensile ASL — ${MESI_IT[selectedMonth]} ${selectedYear}`
            : `Report Giornaliero — ${formatDateIT(selectedDate)}`
        }
        onClose={() => setBtModalTarget(null)}
        onBuildEscPos={(paperWidth) =>
          btModalTarget === 'monthly'
            ? buildMonthlyAslEscPos(
                {
                  monthLabel: MESI_IT[selectedMonth],
                  year: selectedYear,
                  temperatures: monthlyTemp,
                  pulizie: monthlyPulizie,
                  olio: monthlyOlio,
                },
                paperWidth
              )
            : buildDailyReportEscPos(
                {
                  dateLabel: formatDateIT(selectedDate),
                  temperatures: dailyTemp,
                  pulizie: dailyPulizie,
                  olio: dailyOlio,
                  abbattitoreLotti: dailyAbbattitore,
                  lottiProdottiFiniti: dailyLottiPf,
                },
                paperWidth
              )
        }
        onBuildTspl={(labelSize) => {
          if (btModalTarget === 'monthly') {
            const anomalies = monthlyTemp.filter((t) => !t.conforme).length;
            const summary = [
              `Periodo: ${MESI_IT[selectedMonth]} ${selectedYear}`,
              `Controlli T: ${monthlyTemp.length} (Anomalie: ${anomalies})`,
              `Pulizie eseguite: ${monthlyPulizie.length}`,
              `Controlli olio: ${monthlyOlio.length}`,
              'Nota: per dettaglio completo scarica il PDF ASL.',
            ].join('\n');
            return buildGenericTextTspl('RIEPILOGO MENSILE ASL', summary, labelSize);
          }
          const lines = [
            `Data: ${formatDateIT(selectedDate)}`,
            `Temperature rilevate: ${dailyTemp.length}`,
            ...dailyTemp.map(
              (t) => `${t.attrezzatura}: ${t.valore} C ${t.conforme ? 'OK' : 'NO'}`
            ),
            `Pulizie eseguite: ${dailyPulizie.length}`,
            `Controlli olio: ${dailyOlio.length}`,
          ].join('\n');
          return buildGenericTextTspl('REPORT GIORNALIERO HACCP', lines, labelSize);
        }}
        onFallbackPrint={() => window.print()}
        onFallbackDownloadPdf={() => {
          if (btModalTarget === 'monthly') {
            downloadMonthlyAslPdf({
              monthLabel: MESI_IT[selectedMonth],
              year: selectedYear,
              fileSlug: `${selectedYear}-${String(selectedMonth + 1).padStart(
                2,
                '0'
              )}`,
              temperatures: monthlyTemp,
              pulizie: monthlyPulizie,
              olio: monthlyOlio,
            });
          } else {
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
          }
        }}
      />
    </div>
  );
}
