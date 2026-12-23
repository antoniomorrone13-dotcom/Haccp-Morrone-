import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Droplet,
  FileText,
  History,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  Thermometer,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AbbattitoreLottoRecord,
  AllergeneProdottoRecord,
  ControlloOlioRecord,
  FRIGGITRICI,
  LottoProdottoFinitoRecord,
  NavSection,
  PULIZIE_MACRO_ZONE,
  PULIZIE_MENSILI_HACCP,
  PULIZIE_SETTIMANALI_HACCP,
  PuliziaRecord,
  TemperatureRecord,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  AUTO_COMPILATION_ENABLED,
  AUTO_FULL_23_DATE_KEY,
  AUTO_GASTRONOMIA_DATE_KEY,
  AUTO_MONTHLY_PULIZIE_KEY,
  AUTO_WEEKLY_PULIZIE_KEY,
  calculateTpmForFryer,
  formatDateStringIT,
  formatTimeIT,
  generateBancoGastronomiaTimestamp,
  generateRealisticTemperatureValue,
  generateStaggeredOlioTpmTimestamps,
  generateStaggeredPulizieAfternoonTimestamps,
  generateStaggeredTemperatureTimestamps,
  getMonthKey,
  getTodayDateKey,
  getWeekBoundsISO,
  isAfterBancoGastronomiaStart,
  isAfterMonthlyPulizieDeadline,
  isAfterPulizieAutoDeadline,
  isAfterPulizieStart,
  isAfterWeeklyPulizieDeadline,
  isBancoGastronomiaItem,
  isDailyZonaPuliziaRecord,
  isInBancoGastronomiaWindow,
  isPeriodicPuliziaRecord,
  loadAttrezzatureList,
  matchesPeriodicPulizia,
  saveOperator,
  supabase,
} from '../lib/supabase';
import { downloadDailyReportPdf } from '../lib/pdfExport';
import { buildDailyReportEscPos } from '../lib/bluetoothPrint';
import { ConfirmActionModal } from './ConfirmActionModal';
import { PrintableDailyReport } from './PrintableDailyReport';
import { PrintPreviewModal } from './PrintPreviewModal';
import { StoricoCompletoModal } from './StoricoCompletoModal';

type DashboardFeedItem =
  | { kind: 'temp'; id: string; created_at: string; data: TemperatureRecord }
  | { kind: 'pulizia'; id: string; created_at: string; data: PuliziaRecord }
  | { kind: 'lotto'; id: string; created_at: string; data: AbbattitoreLottoRecord }
  | {
      kind: 'lotto_pf';
      id: string;
      created_at: string;
      data: LottoProdottoFinitoRecord;
    }
  | { kind: 'olio'; id: string; created_at: string; data: ControlloOlioRecord };

interface DashboardOggiProps {
  temperatures: TemperatureRecord[];
  pulizie: PuliziaRecord[];
  weekPulizie?: PuliziaRecord[];
  monthPulizie?: PuliziaRecord[];
  abbattitoreLotti: AbbattitoreLottoRecord[];
  lottiProdottiFiniti: LottoProdottoFinitoRecord[];
  olio: ControlloOlioRecord[];
  allOlio?: ControlloOlioRecord[];
  allergeni: AllergeneProdottoRecord[];
  loading: boolean;
  onRefresh: () => Promise<void> | void;
  onNavigate: (section: NavSection) => void;
  onOpenUslAccess?: () => void;
  onOpenEmployeeAccess?: () => void;
  onSupabaseError: (error: unknown) => void;
}

export function DashboardOggi({
  temperatures,
  pulizie,
  weekPulizie = pulizie,
  monthPulizie = pulizie,
  abbattitoreLotti,
  lottiProdottiFiniti,
  olio,
  allOlio = olio,
  allergeni,
  loading,
  onRefresh,
  onNavigate,
  onOpenUslAccess,
  onOpenEmployeeAccess,
  onSupabaseError,
}: DashboardOggiProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [storicoOpen, setStoricoOpen] = useState(false);
  const [quickModalOpen, setQuickModalOpen] = useState(false);
  const [quickOperator, setQuickOperator] = useState('Morrone Cosimo');
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [quickSuccess, setQuickSuccess] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<
    | { mode: 'single'; entry: DashboardFeedItem }
    | { mode: 'clear' }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const anomalie = temperatures.filter((t) => !t.conforme);
  const anomalieOlio = olio.filter((o) => !o.conforme);
  const conformiCount = temperatures.filter((t) => t.conforme).length;

  const attrezzatureList = loadAttrezzatureList();
  const attrezzatureTotali = attrezzatureList.length;
  const attrezzatureControllateSet = new Set(
    temperatures.map((t) => `${t.zona}::${t.attrezzatura}`)
  );
  const attrezzatureControllateCount = attrezzatureControllateSet.size;

  const missingTemperatures = attrezzatureList.filter(
    (item) =>
      !temperatures.some(
        (t) => t.zona === item.zonaConsigliata && t.attrezzatura === item.nome
      )
  );
  const missingColdTemperatures = missingTemperatures.filter(
    (item) => !isBancoGastronomiaItem(item)
  );
  const missingGastronomiaTemperatures = missingTemperatures.filter((item) =>
    isBancoGastronomiaItem(item)
  );

  const canRegisterGastronomiaNow = isAfterBancoGastronomiaStart(new Date());
  const quickFillTemperaturesCount =
    missingColdTemperatures.length +
    (canRegisterGastronomiaNow ? missingGastronomiaTemperatures.length : 0);

  const totalStazioniPulizie = PULIZIE_MACRO_ZONE.length;
  const stazioniCompletateCount = PULIZIE_MACRO_ZONE.filter((z) =>
    pulizie.some((p) => isDailyZonaPuliziaRecord(p, z.zona))
  ).length;

  const missingPulizie = PULIZIE_MACRO_ZONE.filter(
    (z) => !pulizie.some((p) => isDailyZonaPuliziaRecord(p, z.zona))
  );
  const dailyPulizieTodayCount = pulizie.filter(
    (p) => !isPeriodicPuliziaRecord(p)
  ).length;
  const settimanaliDoneCount = PULIZIE_SETTIMANALI_HACCP.filter((item) =>
    weekPulizie.some((p) => matchesPeriodicPulizia(p, item))
  ).length;
  const mensiliDoneCount = PULIZIE_MENSILI_HACCP.filter((item) =>
    monthPulizie.some((p) => matchesPeriodicPulizia(p, item))
  ).length;
  const canRegisterPulizieNow = isAfterPulizieStart(new Date());
  const quickFillPulizieCount = canRegisterPulizieNow
    ? missingPulizie.length
    : 0;

  const missingTpmFryers = FRIGGITRICI.filter(
    (frig) =>
      !olio.some(
        (o) =>
          o.friggitrice === frig &&
          o.tipo_operazione === 'Test TPM (% Composti Polari)'
      )
  );

  const openQuickModal = () => {
    setQuickOperator('Morrone Cosimo');
    setQuickError(null);
    setQuickModalOpen(true);
  };

  const handleConfirmQuickFill = async (e: FormEvent) => {
    e.preventDefault();
    const opName = quickOperator.trim();
    if (!opName) {
      setQuickError('Inserisci il nome dell’operatore.');
      return;
    }

    setQuickSaving(true);
    setQuickError(null);

    try {
      saveOperator(opName);
      const currentNow = new Date();
      const allowGastronomia = isAfterBancoGastronomiaStart(currentNow);
      const tempPayload: Array<{
        created_at: string;
        zona: string;
        attrezzatura: string;
        valore: number;
        operatore: string;
        conforme: boolean;
        azione_correttiva: null;
      }> = [];

      if (missingColdTemperatures.length > 0) {
        const coldTimestamps = generateStaggeredTemperatureTimestamps(
          missingColdTemperatures.length,
          currentNow
        );
        missingColdTemperatures.forEach((item, idx) => {
          tempPayload.push({
            created_at: coldTimestamps[idx],
            zona: item.zonaConsigliata,
            attrezzatura: item.nome,
            valore: generateRealisticTemperatureValue(item.tipoSoglia),
            operatore: opName,
            conforme: true,
            azione_correttiva: null,
          });
        });
      }

      if (allowGastronomia && missingGastronomiaTemperatures.length > 0) {
        missingGastronomiaTemperatures.forEach((item) => {
          tempPayload.push({
            created_at: generateBancoGastronomiaTimestamp(currentNow),
            zona: item.zonaConsigliata,
            attrezzatura: item.nome,
            valore: generateRealisticTemperatureValue(item.tipoSoglia),
            operatore: opName,
            conforme: true,
            azione_correttiva: null,
          });
        });
      }

      if (tempPayload.length > 0) {
        const { error: tempErr } = await supabase
          .from('temperature')
          .insert(tempPayload);

        if (tempErr) {
          onSupabaseError(tempErr);
          setQuickError(
            `Errore salvataggio temperature: ${tempErr.message}`
          );
          return;
        }
      }

      const allowPulizie = isAfterPulizieStart(currentNow);
      let insertedPulizieCount = 0;
      if (allowPulizie && missingPulizie.length > 0) {
        const pulizieTimestamps = generateStaggeredPulizieAfternoonTimestamps(
          missingPulizie.length,
          currentNow
        );
        const puliziePayload = missingPulizie.map((z, idx) => ({
          created_at: pulizieTimestamps[idx],
          zona: z.zona,
          elemento: z.zona,
          operatore: opName,
        }));

        const { error: pulErr } = await supabase
          .from('pulizie')
          .insert(puliziePayload);

        if (pulErr) {
          onSupabaseError(pulErr);
          setQuickError(`Errore salvataggio pulizie: ${pulErr.message}`);
          return;
        }
        insertedPulizieCount = puliziePayload.length;
      }

      let insertedOlioCount = 0;
      if (missingTpmFryers.length > 0) {
        const olioTimestamps = generateStaggeredOlioTpmTimestamps(
          missingTpmFryers.length,
          currentNow
        );
        const olioPayload = missingTpmFryers.map((frig, idx) => {
          const tpmVal = calculateTpmForFryer(frig, allOlio, currentNow).tpm;
          return {
            created_at: olioTimestamps[idx],
            friggitrice: frig,
            tipo_operazione: 'Test TPM (% Composti Polari)',
            valore_tpm: tpmVal,
            conforme: tpmVal <= 25,
            operatore: opName,
          };
        });

        const { error: olioErr } = await supabase
          .from('controllo_olio')
          .insert(olioPayload);

        if (olioErr) {
          onSupabaseError(olioErr);
          setQuickError(`Errore salvataggio controllo olio: ${olioErr.message}`);
          return;
        }
        insertedOlioCount = olioPayload.length;
      }

      await onRefresh();
      setQuickModalOpen(false);
      const notes: string[] = [];
      if (!allowGastronomia && missingGastronomiaTemperatures.length > 0) {
        notes.push(
          AUTO_COMPILATION_ENABLED
            ? 'Piano gastronomia sarà registrato in automatico nella fascia 11:00 – 19:00.'
            : 'Piano gastronomia può essere registrato nella fascia 11:00 – 19:00.'
        );
      }
      if (!allowPulizie && missingPulizie.length > 0) {
        notes.push(
          AUTO_COMPILATION_ENABLED
            ? 'Le pulizie avvengono nella fascia pomeridiana 13:00 – 18:00 (con compilazione automatica entro le 23:00).'
            : 'Le pulizie avvengono nella fascia pomeridiana 13:00 – 18:00.'
        );
      }
      const extraNote = notes.length > 0 ? ` ${notes.join(' ')}` : '';
      setQuickSuccess(
        `Compilazione rapida completata da ${opName}: registrate ${tempPayload.length} temperature, ${insertedPulizieCount} zone di pulizia e ${insertedOlioCount} test TPM olio.${extraNote}`
      );
    } catch (err) {
      onSupabaseError(err);
      setQuickError('Errore imprevisto durante la compilazione rapida.');
    } finally {
      setQuickSaving(false);
    }
  };

  const now = new Date();
  const todaySlug = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(now.getDate()).padStart(2, '0')}`;
  const todayFormatted = now.toLocaleDateString('it-IT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const totalTodayRecordsCount =
    temperatures.length +
    pulizie.length +
    abbattitoreLotti.length +
    lottiProdottiFiniti.length +
    olio.length;

  const markAutoKeysAfterDeletion = (
    kinds: Array<'temp' | 'pulizia' | 'olio' | 'lotto' | 'lotto_pf'>
  ) => {
    try {
      const currentNow = new Date();
      const todayKey = getTodayDateKey(currentNow);
      if (kinds.includes('temp') && isInBancoGastronomiaWindow(currentNow)) {
        localStorage.setItem(AUTO_GASTRONOMIA_DATE_KEY, todayKey);
      }
      if (
        (kinds.includes('temp') ||
          kinds.includes('pulizia') ||
          kinds.includes('olio')) &&
        isAfterPulizieAutoDeadline(currentNow)
      ) {
        localStorage.setItem(AUTO_FULL_23_DATE_KEY, todayKey);
      }
      if (kinds.includes('pulizia')) {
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
      }
    } catch {
      // Ignore storage errors
    }
  };

  const getEntryLabel = (entry: DashboardFeedItem): string => {
    switch (entry.kind) {
      case 'temp':
        return `${entry.data.attrezzatura} (${entry.data.valore} °C)`;
      case 'pulizia':
        return `Pulizia ${entry.data.elemento}`;
      case 'olio':
        return `${entry.data.friggitrice} — ${entry.data.tipo_operazione}`;
      case 'lotto_pf':
        return `Lotto ${entry.data.codice_lotto} (${entry.data.nome_prodotto})`;
      case 'lotto':
        return `${entry.data.tipo} — ${entry.data.prodotto}`;
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteConfirm) return;
    setDeleting(true);
    setQuickError(null);

    try {
      if (deleteConfirm.mode === 'single') {
        const entry = deleteConfirm.entry;
        const tableMap: Record<DashboardFeedItem['kind'], string> = {
          temp: 'temperature',
          pulizia: 'pulizie',
          olio: 'controllo_olio',
          lotto: 'abbattitore_lotti',
          lotto_pf: 'lotti_prodotti_finiti',
        };
        const { error } = await supabase
          .from(tableMap[entry.kind])
          .delete()
          .eq('id', entry.data.id);

        if (error) {
          onSupabaseError(error);
          setQuickError(`Eliminazione non riuscita: ${error.message}`);
          return;
        }
        markAutoKeysAfterDeletion([entry.kind]);
        setQuickSuccess(
          `Registrazione "${getEntryLabel(entry)}" eliminata dal registro.`
        );
      } else {
        const batches: Array<{
          table: string;
          ids: Array<string | number>;
        }> = [
          { table: 'temperature', ids: temperatures.map((t) => t.id) },
          { table: 'pulizie', ids: pulizie.map((p) => p.id) },
          { table: 'controllo_olio', ids: olio.map((o) => o.id) },
          {
            table: 'abbattitore_lotti',
            ids: abbattitoreLotti.map((a) => a.id),
          },
          {
            table: 'lotti_prodotti_finiti',
            ids: lottiProdottiFiniti.map((pf) => pf.id),
          },
        ];

        for (const batch of batches) {
          if (batch.ids.length === 0) continue;
          const { error } = await supabase
            .from(batch.table)
            .delete()
            .in('id', batch.ids);
          if (error) {
            onSupabaseError(error);
            setQuickError(
              `Cancellazione registro (${batch.table}) non riuscita: ${error.message}`
            );
            return;
          }
        }

        markAutoKeysAfterDeletion([
          'temp',
          'pulizia',
          'olio',
          'lotto',
          'lotto_pf',
        ]);
        setQuickSuccess(
          `Registro giornaliero cancellato (${totalTodayRecordsCount} registrazioni di oggi eliminate).`
        );
      }

      setDeleteConfirm(null);
      await onRefresh();
    } catch (err) {
      onSupabaseError(err);
      setQuickError('Errore imprevisto durante la cancellazione dal registro.');
    } finally {
      setDeleting(false);
    }
  };

  const feed: DashboardFeedItem[] = [
    ...temperatures.map((t) => ({
      kind: 'temp' as const,
      id: `temp-${t.id}`,
      created_at: t.created_at,
      data: t,
    })),
    ...pulizie.map((p) => ({
      kind: 'pulizia' as const,
      id: `pulizia-${p.id}`,
      created_at: p.created_at,
      data: p,
    })),
    ...abbattitoreLotti.map((a) => ({
      kind: 'lotto' as const,
      id: `lotto-${a.id}`,
      created_at: a.created_at,
      data: a,
    })),
    ...lottiProdottiFiniti.map((pf) => ({
      kind: 'lotto_pf' as const,
      id: `lotto-pf-${pf.id}`,
      created_at: pf.created_at,
      data: pf,
    })),
    ...olio.map((o) => ({
      kind: 'olio' as const,
      id: `olio-${o.id}`,
      created_at: o.created_at,
      data: o,
    })),
  ]
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )
    .slice(0, 12);

  return (
    <>
      <div className="no-print space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-500 capitalize">
              {todayFormatted}
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-0.5">
              Riepilogo Giornaliero HACCP
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={loading}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 active:scale-[0.99] transition-all disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Aggiorna Dati</span>
            </button>

            <button
              type="button"
              onClick={() => setStoricoOpen(true)}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F294A] bg-white px-4 py-2.5 text-sm font-bold text-[#0F294A] hover:bg-blue-50 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <History className="h-4 w-4" />
              <span>Storico dall&apos;Inizio</span>
            </button>

            {onOpenEmployeeAccess && (
              <button
                type="button"
                onClick={onOpenEmployeeAccess}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F294A] bg-white px-4 py-2.5 text-sm font-bold text-[#0F294A] hover:bg-blue-50 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserCheck className="h-4 w-4" />
                <span>Accesso Dipendenti</span>
              </button>
            )}

            {onOpenUslAccess && (
              <button
                type="button"
                onClick={onOpenUslAccess}
                className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F294A] bg-white px-4 py-2.5 text-sm font-bold text-[#0F294A] hover:bg-blue-50 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Link USL a Tempo</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileText className="h-4 w-4" />
              <span>Report Giornaliero</span>
            </button>
          </div>
        </div>

        {quickSuccess && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
              <span>{quickSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setQuickSuccess(null)}
              aria-label="Chiudi avviso"
              className="p-1 text-emerald-800 hover:text-emerald-950 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {quickError && !quickModalOpen && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
              <span>{quickError}</span>
            </div>
            <button
              type="button"
              onClick={() => setQuickError(null)}
              aria-label="Chiudi errore"
              className="p-1 text-red-800 hover:text-red-950 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

      {/* Oil TPM > 25% Alert Panel (if any today) */}
      {anomalieOlio.length > 0 && (
        <section className="rounded-2xl border border-red-300 bg-red-50 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                <Droplet className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-red-950">
                  OLIO ESAUSTO: Sostituire immediatamente ({anomalieOlio.length})
                </h3>
                <p className="text-xs sm:text-sm text-red-900/90">
                  {anomalieOlio
                    .map(
                      (o) =>
                        `${o.friggitrice} (${o.valore_tpm}% TPM alle ${formatTimeIT(
                          o.created_at
                        )})`
                    )
                    .join(' · ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('olio')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Vai a Controllo Olio</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* Anomaly Alert Panel */}
      {anomalie.length > 0 ? (
        <section className="rounded-2xl border border-red-200 bg-red-50 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-red-200/70">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-red-950">
                  {anomalie.length === 1
                    ? '1 Anomalia Rilevata Oggi'
                    : `${anomalie.length} Anomalie Rilevate Oggi`}
                </h3>
                <p className="text-xs sm:text-sm text-red-900/80">
                  Valori di temperatura fuori soglia con azione correttiva registrata
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('temperature')}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Verifica Temperature</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 divide-y divide-red-200/70">
            {anomalie.map((item) => (
              <div
                key={item.id}
                className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-red-950">
                      {item.attrezzatura}
                    </span>
                    <span className="text-red-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-sm text-red-900">{item.zona}</span>
                    <span className="text-red-400" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono-tabular text-xs text-red-800">
                      {formatTimeIT(item.created_at)}
                    </span>
                  </div>
                  <p className="text-sm text-red-900">
                    <span className="font-semibold">Azione correttiva:</span>{' '}
                    {item.azione_correttiva || 'Non specificata'}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-medium text-red-800">
                    Op. {item.operatore}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-mono-tabular text-sm font-bold text-white">
                    {item.valore > 0 ? `+${item.valore}` : item.valore} °C
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-emerald-950">
                Nessuna anomalia termica registrata oggi
              </h3>
              <p className="text-xs sm:text-sm text-emerald-900/80">
                {temperatures.length > 0
                  ? `Tutti i ${temperatures.length} controlli di temperatura rientrano nei limiti HACCP.`
                  : 'Inizia registrando i controlli di temperatura e igiene della giornata.'}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 self-start sm:self-center rounded-lg bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 whitespace-nowrap shrink-0">
            <CheckCircle2 className="h-4 w-4" />
            <span>Stato Regolare</span>
          </span>
        </section>
      )}

      {/* KPI 4-Column Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs sm:text-sm font-semibold">
              Temperature Oggi
            </span>
            <Thermometer className="h-5 w-5 text-[#0F294A]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono-tabular text-3xl font-bold text-slate-900">
              {attrezzatureControllateCount}/{attrezzatureTotali}
            </span>
            <span className="text-xs font-medium text-slate-500">
              ({temperatures.length} rilevazioni · {conformiCount} ok)
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs sm:text-sm font-semibold">
              Pulizie Completate
            </span>
            <ClipboardCheck className="h-5 w-5 text-[#0F294A]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono-tabular text-3xl font-bold text-slate-900">
              {stazioniCompletateCount}/{totalStazioniPulizie}
            </span>
            <span className="text-xs font-medium text-slate-500">
              ({dailyPulizieTodayCount} oggi · Sett. {settimanaliDoneCount}/
              {PULIZIE_SETTIMANALI_HACCP.length})
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs sm:text-sm font-semibold">
              Anomalie Oggi
            </span>
            <AlertTriangle
              className={`h-5 w-5 ${
                anomalie.length > 0 ? 'text-red-600' : 'text-emerald-600'
              }`}
            />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span
              className={`font-mono-tabular text-3xl font-bold ${
                anomalie.length > 0 ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {anomalie.length}
            </span>
            <span className="text-xs font-medium text-slate-500">
              {anomalie.length > 0 ? 'fuori soglia' : 'tutto nella norma'}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs sm:text-sm font-semibold">
              Abbattitore & Lotti
            </span>
            <Snowflake className="h-5 w-5 text-[#0F294A]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-mono-tabular text-3xl font-bold text-slate-900">
              {abbattitoreLotti.length + lottiProdottiFiniti.length}
            </span>
            <span className="text-xs font-medium text-slate-500">
              oggi · {lottiProdottiFiniti.length} prod. finiti
            </span>
          </div>
        </div>
      </div>

      {/* Quick Action Lab Buttons + Today's Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900">
            Azioni Rapide Laboratorio
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('temperature')}
              className="min-h-[60px] flex items-center justify-between rounded-xl bg-[#0F294A] px-5 py-3.5 text-left text-white hover:bg-[#173B68] active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Thermometer className="h-6 w-6 shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold">
                    Registra Temperatura
                  </div>
                  <div className="text-xs text-blue-100/80">
                    Laboratorio, Zona Vendita, Pizzeria / Deposito
                  </div>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('pulizie')}
              className="min-h-[60px] flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-5 py-3.5 text-left text-slate-900 hover:bg-slate-100 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <ClipboardCheck className="h-6 w-6 text-[#0F294A] shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold">
                    Checklist Pulizie
                  </div>
                  <div className="text-xs text-slate-500">
                    Oggi {stazioniCompletateCount}/{totalStazioniPulizie} · Sett. {settimanaliDoneCount}/{PULIZIE_SETTIMANALI_HACCP.length} · Mese {mensiliDoneCount}/{PULIZIE_MENSILI_HACCP.length}
                  </div>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('abbattitore')}
              className="min-h-[60px] flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-5 py-3.5 text-left text-slate-900 hover:bg-slate-100 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Snowflake className="h-6 w-6 text-[#0F294A] shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold">
                    Abbattitore & Lotti
                  </div>
                  <div className="text-xs text-slate-500">
                    Cicli termici e foto etichette materie prime
                  </div>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('olio')}
              className="min-h-[60px] flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-5 py-3.5 text-left text-slate-900 hover:bg-slate-100 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <Droplet className="h-6 w-6 text-[#0F294A] shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold">
                    Controllo Olio Frittura
                  </div>
                  <div className="text-xs text-slate-500">
                    Test TPM, cambio olio e filtrazione friggitrici
                  </div>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 text-slate-400 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('allergeni')}
              className="min-h-[60px] flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-5 py-3.5 text-left text-slate-900 hover:bg-slate-100 active:scale-[0.99] transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <PackageCheck className="h-6 w-6 text-[#0F294A] shrink-0" />
                <div>
                  <div className="text-sm sm:text-base font-bold">
                    Allergeni & Report ASL
                  </div>
                  <div className="text-xs text-slate-500">
                    Libro allergeni, tabelle shelf life e stampa ASL
                  </div>
                </div>
              </div>
              <ArrowRight className="h-5 w-5 text-slate-400 shrink-0" />
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <h3 className="text-base font-bold text-slate-900">
              Ultime Registrazioni di Oggi
            </h3>
            <div className="flex items-center gap-2.5">
              <span className="font-mono-tabular text-xs font-medium text-slate-500">
                {feed.length} attività
              </span>
              {totalTodayRecordsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setDeleteConfirm({ mode: 'clear' })}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 cursor-pointer transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Cancella Registro</span>
                </button>
              )}
            </div>
          </div>

          {loading && feed.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Caricamento registrazioni di oggi...
            </div>
          ) : feed.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-medium text-slate-700">
                Nessuna registrazione effettuata nella giornata odierna.
              </p>
              <p className="text-xs text-slate-500">
                Usa i pulsanti rapidi qui accanto per iniziare il turno.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {feed.map((entry) => {
                if (entry.kind === 'temp') {
                  const t = entry.data;
                  return (
                    <div
                      key={entry.id}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 truncate">
                            {t.attrezzatura}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-slate-500 truncate">
                            {t.zona}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                          <span className="font-mono-tabular">
                            {formatTimeIT(t.created_at)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Op. {t.operatore}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono-tabular text-sm font-bold text-slate-900">
                          {t.valore > 0 ? `+${t.valore}` : t.valore} °C
                        </span>
                        {t.conforme ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>OK</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2.5 py-1 text-xs font-bold text-red-800 whitespace-nowrap">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>Anomalia</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirm({ mode: 'single', entry })
                          }
                          aria-label={`Elimina ${t.attrezzatura}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                }

                if (entry.kind === 'pulizia') {
                  const p = entry.data;
                  const isWeekly =
                    p.frequenza === 'settimanale' ||
                    p.zona === ZONA_PULIZIE_SETTIMANALI;
                  const isMonthly =
                    p.frequenza === 'mensile' ||
                    p.zona === ZONA_PULIZIE_MENSILI;
                  return (
                    <div
                      key={entry.id}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 truncate">
                            Pulizia: {p.elemento}
                          </span>
                          {(isWeekly || isMonthly) && (
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                isMonthly
                                  ? 'bg-indigo-100 text-indigo-800'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {isMonthly ? 'Mensile' : 'Settimanale'}
                            </span>
                          )}
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-slate-500 truncate">
                            {p.zona}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                          <span className="font-mono-tabular">
                            {formatTimeIT(p.created_at)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Op. {p.operatore}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 whitespace-nowrap">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Eseguito</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirm({ mode: 'single', entry })
                          }
                          aria-label={`Elimina pulizia ${p.elemento}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                }

                if (entry.kind === 'olio') {
                  const o = entry.data;
                  return (
                    <div
                      key={entry.id}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 truncate">
                            {o.friggitrice}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-slate-500 truncate">
                            {o.tipo_operazione}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                          <span className="font-mono-tabular">
                            {formatTimeIT(o.created_at)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Op. {o.operatore}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {o.valore_tpm !== null && o.valore_tpm !== undefined && (
                          <span className="font-mono-tabular text-sm font-bold text-slate-900">
                            {o.valore_tpm}%
                          </span>
                        )}
                        {o.conforme ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 whitespace-nowrap">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>
                              {o.tipo_operazione.toLowerCase().includes('cambio')
                                ? 'Cambiato'
                                : 'OK'}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2.5 py-1 text-xs font-bold text-red-800 whitespace-nowrap">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            <span>TPM &gt; 25%</span>
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirm({ mode: 'single', entry })
                          }
                          aria-label={`Elimina controllo ${o.friggitrice}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                }

                if (entry.kind === 'lotto_pf') {
                  const pf = entry.data;
                  return (
                    <div
                      key={entry.id}
                      className="py-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 truncate">
                            {pf.nome_prodotto}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono-tabular text-xs font-bold text-[#0F294A]">
                            {pf.codice_lotto}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular">
                            {formatTimeIT(pf.created_at)}
                          </span>
                          {pf.data_scadenza && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-tabular">
                                Scad. {formatDateStringIT(pf.data_scadenza)}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>Op. {pf.operatore || 'Morrone Cosimo'}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 whitespace-nowrap">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Lotto OK</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirm({ mode: 'single', entry })
                          }
                          aria-label={`Elimina lotto ${pf.codice_lotto}`}
                          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                }

                const l = entry.data;
                return (
                  <div
                    key={entry.id}
                    className="py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 truncate">
                          {l.prodotto}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-slate-500 truncate">
                          {l.tipo}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-2">
                        <span className="font-mono-tabular">
                          {formatTimeIT(l.created_at)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Op. {l.operatore}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-semibold text-[#0F294A] whitespace-nowrap">
                        Registrato
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteConfirm({ mode: 'single', entry })
                        }
                        aria-label={`Elimina ${l.prodotto}`}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Quick-Fill Action */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900">
            Compilazione Rapida Manuale Controlli Giornalieri
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {AUTO_COMPILATION_ENABLED
              ? 'Registra con un tocco le rilevazioni mancanti della giornata con valori conformi.'
              : 'Compilazione automatica sospesa fino a nuovo ordine. Usa questo pulsante solo se desideri registrare manualmente in un tocco i controlli odierni.'}
          </p>
        </div>

        <button
          type="button"
          onClick={openQuickModal}
          className="min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          <CheckCheck className="h-4 w-4" />
          <span>Compilazione Rapida Tutto Regolare</span>
        </button>
      </div>
    </div>

      {/* Quick-Fill Confirmation Modal */}
      {quickModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-fill-title"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleConfirmQuickFill}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="quick-fill-title"
                  className="text-lg font-bold text-slate-900"
                >
                  Compilazione Rapida Tutto Regolare
                </h3>
                <p className="text-sm text-slate-600 mt-1">
                  Confermi che tutti i banchi sono in temperatura e le pulizie sono state eseguite?
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickModalOpen(false)}
                aria-label="Chiudi finestra"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:text-sm text-slate-700 space-y-1.5">
              {quickFillTemperaturesCount === 0 &&
              quickFillPulizieCount === 0 &&
              missingTpmFryers.length === 0 ? (
                <p className="font-semibold text-emerald-800">
                  {missingGastronomiaTemperatures.length > 0 && !canRegisterGastronomiaNow
                    ? 'Tutte le 13 attrezzature refrigerate e i test TPM risultano completati. Piano gastronomia (11:00–19:00) e pulizie pomeridiane (13:00–18:00) attendono la rispettiva fascia oraria.'
                    : missingPulizie.length > 0 && !canRegisterPulizieNow
                    ? 'Temperature e test TPM completati. Le pulizie si registrano dopo le 13:00 (13:00 – 18:00).'
                    : `Tutte le attrezzature (${attrezzatureTotali}/${attrezzatureTotali}), le macro-zone di pulizia (${totalStazioniPulizie}/${totalStazioniPulizie}) e i test TPM olio sono già completati al 100% oggi.`}
                </p>
              ) : (
                <>
                  <p>
                    Verranno salvate su Supabase le registrazioni mancanti di oggi:
                  </p>
                  <ul className="list-disc pl-5 font-semibold text-slate-900 space-y-0.5 pt-1">
                    <li>
                      {quickFillTemperaturesCount} attrezzature mancanti (valori conformi nella fascia 08:00 – 20:00)
                    </li>
                    <li>
                      {quickFillPulizieCount} macro-zone di pulizia mancanti (fascia 13:00 – 18:00)
                    </li>
                    <li>
                      {missingTpmFryers.length} test TPM olio mancanti (friggitrici conformi ≤ 25%)
                    </li>
                  </ul>
                  {!canRegisterGastronomiaNow &&
                    missingGastronomiaTemperatures.length > 0 && (
                      <p className="text-xs text-[#0F294A] font-semibold pt-1">
                        Nota: Piano gastronomia (banco caldo) è registrabile nella fascia 11:00 – 19:00.
                      </p>
                    )}
                  {!canRegisterPulizieNow && missingPulizie.length > 0 && (
                    <p className="text-xs text-[#0F294A] font-semibold pt-0.5">
                      Nota: le pulizie si registrano nella fascia pomeridiana 13:00 – 18:00.
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="space-y-2">
              <label
                htmlFor="quick-fill-operator"
                className="block text-sm font-bold text-slate-800"
              >
                Operatore Responsabile
              </label>
              <input
                id="quick-fill-operator"
                type="text"
                required
                value={quickOperator}
                onChange={(e) => setQuickOperator(e.target.value)}
                className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white px-4 text-base font-semibold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
              />
            </div>

            {quickError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-red-900"
              >
                {quickError}
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setQuickModalOpen(false)}
                disabled={quickSaving}
                className="flex-1 min-h-[50px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                Annulla
              </button>
              <button
                type="submit"
                disabled={
                  quickSaving ||
                  (quickFillTemperaturesCount === 0 &&
                    quickFillPulizieCount === 0 &&
                    missingTpmFryers.length === 0)
                }
                className="flex-1 min-h-[50px] rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
              >
                {quickSaving ? 'Salvataggio...' : 'Conferma e Registra'}
              </button>
            </div>
          </form>
        </div>
      )}

      <PrintPreviewModal
        open={previewOpen}
        subtitle={`Report Giornaliero — ${todayFormatted}`}
        onClose={() => setPreviewOpen(false)}
        onDownloadPdf={() =>
          downloadDailyReportPdf({
            dateLabel: todayFormatted,
            fileDateSlug: todaySlug,
            temperatures,
            pulizie,
            olio,
            abbattitoreLotti,
            lottiProdottiFiniti,
            allergeni,
          })
        }
        onBuildBluetoothData={(paperWidth) =>
          buildDailyReportEscPos(
            {
              dateLabel: todayFormatted,
              temperatures,
              pulizie,
              olio,
              abbattitoreLotti,
              lottiProdottiFiniti,
            },
            paperWidth
          )
        }
      >
        <PrintableDailyReport
          alwaysVisible
          dateLabel={todayFormatted}
          temperatures={temperatures}
          pulizie={pulizie}
          olio={olio}
          abbattitoreLotti={abbattitoreLotti}
          lottiProdottiFiniti={lottiProdottiFiniti}
          allergeni={allergeni}
        />
      </PrintPreviewModal>

      <ConfirmActionModal
        open={Boolean(deleteConfirm)}
        tone="danger"
        title={
          deleteConfirm?.mode === 'clear'
            ? 'Cancella Registro di Oggi'
            : 'Elimina Registrazione'
        }
        message={
          deleteConfirm?.mode === 'clear'
            ? `Vuoi eliminare tutte le ${totalTodayRecordsCount} registrazioni di oggi dal registro (temperature, pulizie, olio e lotti)? L'operazione non è reversibile.`
            : deleteConfirm?.mode === 'single'
            ? `Vuoi eliminare "${getEntryLabel(deleteConfirm.entry)}" delle ${formatTimeIT(
                deleteConfirm.entry.created_at
              )} dal registro?`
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

      <StoricoCompletoModal
        open={storicoOpen}
        onClose={() => setStoricoOpen(false)}
        onSupabaseError={onSupabaseError}
      />
    </>
  );
}
