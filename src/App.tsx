import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
  Clock,
  Droplet,
  LayoutDashboard,
  Lock,
  Snowflake,
  Tag,
  Thermometer,
  UserCheck,
} from 'lucide-react';
import {
  AbbattitoreLottoRecord,
  AccessoDipendenteRecord,
  AllergeneProdottoRecord,
  ControlloOlioRecord,
  FRIGGITRICI,
  LottoMateriaPrimaRecord,
  LottoProdottoFinitoRecord,
  NavSection,
  PULIZIE_MACRO_ZONE,
  PULIZIE_MENSILI_HACCP,
  PULIZIE_SETTIMANALI_HACCP,
  PuliziaRecord,
  RicettaProduzioneRecord,
  TemperatureRecord,
} from './types/haccp';
import {
  AUTO_COMPILATION_ENABLED,
  AUTO_FULL_23_DATE_KEY,
  AUTO_GASTRONOMIA_DATE_KEY,
  AUTO_MONTHLY_PULIZIE_KEY,
  AUTO_PREV_MONTH_PULIZIE_KEY,
  AUTO_PREV_WEEK_PULIZIE_KEY,
  AUTO_WEEKLY_PULIZIE_KEY,
  AUTO_YESTERDAY_23_DATE_KEY,
  SupabaseErrorInfo,
  calculateTpmForFryer,
  computeSha256Hex,
  formatDateTimeIT,
  formatRemainingTimeIT,
  generateBancoGastronomiaTimestamp,
  generateRealisticTemperatureValue,
  generateStaggeredOlioTpmTimestamps,
  generateStaggeredPeriodicPulizieTimestamps,
  generateStaggeredPulizieAfternoonTimestamps,
  generateStaggeredTemperatureTimestamps,
  getCurrentMonthTwentiethDate,
  getDayBoundsISO,
  getMonthBoundsISO,
  getMonthKey,
  getPreviousMonthTwentiethDate,
  getPreviousWeekReferenceDate,
  getSavedOperator,
  getTodayBoundsISO,
  getTodayDateKey,
  getWeekBoundsISO,
  getYesterdayDateKey,
  getYesterdayReferenceDate,
  isAfterMonthlyPulizieDeadline,
  isAfterPulizieAutoDeadline,
  isAfterWeeklyPulizieDeadline,
  isBancoGastronomiaItem,
  isDailyZonaPuliziaRecord,
  isInBancoGastronomiaWindow,
  loadAttrezzatureList,
  matchesPeriodicPulizia,
  parseSupabaseError,
  saveOperator,
  supabase,
} from './lib/supabase';
import { SupabaseSetupBanner } from './components/SupabaseSetupBanner';
import { DashboardOggi } from './components/DashboardOggi';
import { TemperatureSection } from './components/TemperatureSection';
import { PulizieSection } from './components/PulizieSection';
import { AbbattitoreLottiSection } from './components/AbbattitoreLottiSection';
import { OlioSection } from './components/OlioSection';
import { LottiEtichetteSection } from './components/LottiEtichetteSection';
import {
  AccessSubTab,
  AllergeniReportSection,
  ReportTab,
} from './components/AllergeniReportSection';
import { UslInspectionPortal } from './components/UslInspectionPortal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'oggi',
    label: 'Oggi',
    shortLabel: 'Oggi',
    icon: LayoutDashboard,
  },
  {
    id: 'temperature',
    label: 'Temperature',
    shortLabel: 'Temp.',
    icon: Thermometer,
  },
  {
    id: 'pulizie',
    label: 'Pulizie',
    shortLabel: 'Pulizie',
    icon: ClipboardCheck,
  },
  {
    id: 'abbattitore',
    label: 'Abbattitore & Lotti',
    shortLabel: 'Abbatt.',
    icon: Snowflake,
  },
  {
    id: 'olio',
    label: 'Olio',
    shortLabel: 'Olio',
    icon: Droplet,
  },
  {
    id: 'lotti_etichette',
    label: 'Lotti & Etichette',
    shortLabel: 'Etichette',
    icon: Tag,
  },
  {
    id: 'allergeni',
    label: 'Allergeni & Report',
    shortLabel: 'Allergeni',
    icon: BookOpen,
  },
];

type EmployeeAuthState =
  | { status: 'none' }
  | { status: 'checking' }
  | {
      status: 'valid';
      tokenId: string;
      nomeDipendente: string;
      ruolo: string;
      expiresAt: string;
    }
  | {
      status: 'denied';
      reason: string;
      expired?: boolean;
      revoked?: boolean;
    };

export default function App() {
  const [uslToken] = useState<string | null>(() => {
    try {
      const val = new URLSearchParams(window.location.search).get('usl');
      return val && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  });
  const [dipToken] = useState<string | null>(() => {
    try {
      const val = new URLSearchParams(window.location.search).get('dip');
      return val && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  });
  const [previewUslToken, setPreviewUslToken] = useState<string | null>(null);
  const [previewEmployeeToken, setPreviewEmployeeToken] = useState<string | null>(
    null
  );
  const activeEmployeeToken = dipToken || previewEmployeeToken;

  const [employeeAuth, setEmployeeAuth] = useState<EmployeeAuthState>(() =>
    dipToken ? { status: 'checking' } : { status: 'none' }
  );
  const [empNowMs, setEmpNowMs] = useState<number>(() => Date.now());

  const [requestedAllergeniTab, setRequestedAllergeniTab] =
    useState<ReportTab | null>(null);
  const [requestedAccessSubTab, setRequestedAccessSubTab] =
    useState<AccessSubTab | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('oggi');

  const [todayTemperatures, setTodayTemperatures] = useState<
    TemperatureRecord[]
  >([]);
  const [todayPulizie, setTodayPulizie] = useState<PuliziaRecord[]>([]);
  const [weekPulizie, setWeekPulizie] = useState<PuliziaRecord[]>([]);
  const [monthPulizie, setMonthPulizie] = useState<PuliziaRecord[]>([]);
  const [abbattitoreLotti, setAbbattitoreLotti] = useState<
    AbbattitoreLottoRecord[]
  >([]);
  const [controlliOlio, setControlliOlio] = useState<ControlloOlioRecord[]>([]);
  const [allergeni, setAllergeni] = useState<AllergeneProdottoRecord[]>([]);
  const [lottiMateriePrime, setLottiMateriePrime] = useState<
    LottoMateriaPrimaRecord[]
  >([]);
  const [ricetteProduzione, setRicetteProduzione] = useState<
    RicettaProduzioneRecord[]
  >([]);
  const [lottiProdottiFiniti, setLottiProdottiFiniti] = useState<
    LottoProdottoFinitoRecord[]
  >([]);

  const [loading, setLoading] = useState(() => !uslToken && !dipToken);
  const [dbError, setDbError] = useState<SupabaseErrorInfo | null>(null);
  const autoGastronomiaLockRef = useRef(false);
  const autoFull23LockRef = useRef(false);
  const autoYesterday23LockRef = useRef(false);
  const autoWeeklyPulizieLockRef = useRef(false);
  const autoPrevWeekPulizieLockRef = useRef(false);
  const autoMonthlyPulizieLockRef = useRef(false);
  const autoPrevMonthPulizieLockRef = useRef(false);

  const handleSupabaseError = useCallback((error: unknown) => {
    const parsed = parseSupabaseError(error);
    setDbError(parsed);
  }, []);

  const ensureAutoCompleteAll23 = useCallback(
    async (
      currentTemps: TemperatureRecord[],
      currentPulizie: PuliziaRecord[],
      currentTodayOlio: ControlloOlioRecord[],
      allOlioRecords: ControlloOlioRecord[]
    ): Promise<{
      tempsInserted: boolean;
      pulizieInserted: boolean;
      olioInserted: boolean;
    }> => {
      const result = {
        tempsInserted: false,
        pulizieInserted: false,
        olioInserted: false,
      };
      const now = new Date();
      if (!isAfterPulizieAutoDeadline(now)) return result;
      if (autoFull23LockRef.current) return result;

      const todayKey = getTodayDateKey(now);
      try {
        if (localStorage.getItem(AUTO_FULL_23_DATE_KEY) === todayKey) {
          return result;
        }
      } catch {
        // Ignore storage restrictions
      }

      const allAttrezzature = loadAttrezzatureList();
      const missingTemps = allAttrezzature.filter(
        (item) =>
          !currentTemps.some(
            (t) =>
              t.zona === item.zonaConsigliata && t.attrezzatura === item.nome
          )
      );
      const missingCold = missingTemps.filter(
        (item) => !isBancoGastronomiaItem(item)
      );
      const missingGastronomia = missingTemps.filter((item) =>
        isBancoGastronomiaItem(item)
      );

      const missingPulizie = PULIZIE_MACRO_ZONE.filter(
        (z) => !currentPulizie.some((p) => isDailyZonaPuliziaRecord(p, z.zona))
      );

      const missingTpmFryers = FRIGGITRICI.filter(
        (frig) =>
          !currentTodayOlio.some(
            (o) =>
              o.friggitrice === frig &&
              o.tipo_operazione === 'Test TPM (% Composti Polari)'
          )
      );

      if (
        missingTemps.length === 0 &&
        missingPulizie.length === 0 &&
        missingTpmFryers.length === 0
      ) {
        try {
          localStorage.setItem(AUTO_FULL_23_DATE_KEY, todayKey);
        } catch {
          // Ignore storage restrictions
        }
        return result;
      }

      autoFull23LockRef.current = true;
      try {
        const opName = getSavedOperator() || 'Morrone Cosimo';
        let hasError = false;

        if (missingTemps.length > 0) {
          const tempPayload: Array<{
            created_at: string;
            zona: string;
            attrezzatura: string;
            valore: number;
            operatore: string;
            conforme: boolean;
            azione_correttiva: null;
          }> = [];

          if (missingCold.length > 0) {
            const coldTimestamps = generateStaggeredTemperatureTimestamps(
              missingCold.length,
              now
            );
            missingCold.forEach((item, idx) => {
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

          if (missingGastronomia.length > 0) {
            missingGastronomia.forEach((item) => {
              tempPayload.push({
                created_at: generateBancoGastronomiaTimestamp(now),
                zona: item.zonaConsigliata,
                attrezzatura: item.nome,
                valore: generateRealisticTemperatureValue(item.tipoSoglia),
                operatore: opName,
                conforme: true,
                azione_correttiva: null,
              });
            });
          }

          const { error } = await supabase
            .from('temperature')
            .insert(tempPayload);
          if (error) {
            setDbError(parseSupabaseError(error));
            hasError = true;
          } else {
            result.tempsInserted = true;
          }
        }

        if (missingPulizie.length > 0) {
          const pulizieTimestamps = generateStaggeredPulizieAfternoonTimestamps(
            missingPulizie.length,
            now
          );
          const puliziePayload = missingPulizie.map((z, idx) => ({
            created_at: pulizieTimestamps[idx],
            zona: z.zona,
            elemento: z.zona,
            operatore: opName,
          }));

          const { error } = await supabase
            .from('pulizie')
            .insert(puliziePayload);
          if (error) {
            setDbError(parseSupabaseError(error));
            hasError = true;
          } else {
            result.pulizieInserted = true;
          }
        }

        if (missingTpmFryers.length > 0) {
          const tpmTimestamps = generateStaggeredOlioTpmTimestamps(
            missingTpmFryers.length,
            now
          );
          const olioPayload = missingTpmFryers.map((frig, idx) => {
            const tpmVal = calculateTpmForFryer(frig, allOlioRecords, now).tpm;
            return {
              created_at: tpmTimestamps[idx],
              friggitrice: frig,
              tipo_operazione: 'Test TPM (% Composti Polari)',
              valore_tpm: tpmVal,
              conforme: tpmVal <= 25,
              operatore: opName,
            };
          });

          const { error } = await supabase
            .from('controllo_olio')
            .insert(olioPayload);
          if (error) {
            setDbError(parseSupabaseError(error));
            hasError = true;
          } else {
            result.olioInserted = true;
          }
        }

        if (!hasError) {
          try {
            localStorage.setItem(AUTO_FULL_23_DATE_KEY, todayKey);
          } catch {
            // Ignore storage restrictions
          }
        }

        return result;
      } finally {
        autoFull23LockRef.current = false;
      }
    },
    []
  );

  const ensureAutoCompleteYesterday23 = useCallback(async (): Promise<boolean> => {
    if (autoYesterday23LockRef.current) return false;
    const now = new Date();
    const yesterdayRef = getYesterdayReferenceDate(now);
    const yesterdayKey = getYesterdayDateKey(now);

    try {
      if (localStorage.getItem(AUTO_YESTERDAY_23_DATE_KEY) === yesterdayKey) {
        return false;
      }
    } catch {
      // Ignore storage restrictions
    }

    autoYesterday23LockRef.current = true;
    try {
      const { start, end } = getDayBoundsISO(yesterdayKey);
      const [yTempRes, yPulRes, yOlioRes, yCambioRes] = await Promise.all([
        supabase
          .from('temperature')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end),
        supabase
          .from('pulizie')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end),
        supabase
          .from('controllo_olio')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end),
        supabase
          .from('controllo_olio')
          .select('*')
          .eq('tipo_operazione', 'Cambio Olio Completo')
          .lte('created_at', end)
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      if (yTempRes.error || yPulRes.error || yOlioRes.error) {
        return false;
      }

      const yTemps = (yTempRes.data as TemperatureRecord[]) || [];
      const yPulizie = (yPulRes.data as PuliziaRecord[]) || [];
      const yOlio = (yOlioRes.data as ControlloOlioRecord[]) || [];
      const yCambioHistory = [
        ...yOlio,
        ...((!yCambioRes.error &&
          (yCambioRes.data as ControlloOlioRecord[])) ||
          []),
      ];

      const allAttrezzature = loadAttrezzatureList();
      const missingTemps = allAttrezzature.filter(
        (item) =>
          !yTemps.some(
            (t) =>
              t.zona === item.zonaConsigliata && t.attrezzatura === item.nome
          )
      );
      const missingCold = missingTemps.filter(
        (item) => !isBancoGastronomiaItem(item)
      );
      const missingGastronomia = missingTemps.filter((item) =>
        isBancoGastronomiaItem(item)
      );

      const missingPulizie = PULIZIE_MACRO_ZONE.filter(
        (z) => !yPulizie.some((p) => isDailyZonaPuliziaRecord(p, z.zona))
      );

      const missingTpmFryers = FRIGGITRICI.filter(
        (frig) =>
          !yOlio.some(
            (o) =>
              o.friggitrice === frig &&
              o.tipo_operazione === 'Test TPM (% Composti Polari)'
          )
      );

      if (
        missingTemps.length === 0 &&
        missingPulizie.length === 0 &&
        missingTpmFryers.length === 0
      ) {
        try {
          localStorage.setItem(AUTO_YESTERDAY_23_DATE_KEY, yesterdayKey);
        } catch {
          // Ignore storage restrictions
        }
        return false;
      }

      const opName = getSavedOperator() || 'Morrone Cosimo';
      let hasError = false;
      let insertedAny = false;

      if (missingTemps.length > 0) {
        const tempPayload: Array<{
          created_at: string;
          zona: string;
          attrezzatura: string;
          valore: number;
          operatore: string;
          conforme: boolean;
          azione_correttiva: null;
        }> = [];

        if (missingCold.length > 0) {
          const coldTimestamps = generateStaggeredTemperatureTimestamps(
            missingCold.length,
            yesterdayRef
          );
          missingCold.forEach((item, idx) => {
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

        if (missingGastronomia.length > 0) {
          missingGastronomia.forEach((item) => {
            tempPayload.push({
              created_at: generateBancoGastronomiaTimestamp(yesterdayRef),
              zona: item.zonaConsigliata,
              attrezzatura: item.nome,
              valore: generateRealisticTemperatureValue(item.tipoSoglia),
              operatore: opName,
              conforme: true,
              azione_correttiva: null,
            });
          });
        }

        const { error } = await supabase.from('temperature').insert(tempPayload);
        if (error) {
          hasError = true;
        } else {
          insertedAny = true;
        }
      }

      if (missingPulizie.length > 0) {
        const pulizieTimestamps = generateStaggeredPulizieAfternoonTimestamps(
          missingPulizie.length,
          yesterdayRef
        );
        const puliziePayload = missingPulizie.map((z, idx) => ({
          created_at: pulizieTimestamps[idx],
          zona: z.zona,
          elemento: z.zona,
          operatore: opName,
        }));

        const { error } = await supabase.from('pulizie').insert(puliziePayload);
        if (error) {
          hasError = true;
        } else {
          insertedAny = true;
        }
      }

      if (missingTpmFryers.length > 0) {
        const tpmTimestamps = generateStaggeredOlioTpmTimestamps(
          missingTpmFryers.length,
          yesterdayRef
        );
        const olioPayload = missingTpmFryers.map((frig, idx) => {
          const tpmVal = calculateTpmForFryer(
            frig,
            yCambioHistory,
            yesterdayRef
          ).tpm;
          return {
            created_at: tpmTimestamps[idx],
            friggitrice: frig,
            tipo_operazione: 'Test TPM (% Composti Polari)',
            valore_tpm: tpmVal,
            conforme: tpmVal <= 25,
            operatore: opName,
          };
        });

        const { error } = await supabase
          .from('controllo_olio')
          .insert(olioPayload);
        if (error) {
          hasError = true;
        } else {
          insertedAny = true;
        }
      }

      if (!hasError) {
        try {
          localStorage.setItem(AUTO_YESTERDAY_23_DATE_KEY, yesterdayKey);
        } catch {
          // Ignore storage restrictions
        }
      }

      return insertedAny;
    } finally {
      autoYesterday23LockRef.current = false;
    }
  }, []);

  const ensureAutoBancoGastronomia = useCallback(
    async (currentTemps: TemperatureRecord[]): Promise<boolean> => {
      const now = new Date();
      if (!isInBancoGastronomiaWindow(now)) return false;
      if (autoGastronomiaLockRef.current) return false;

      const todayKey = getTodayDateKey(now);
      try {
        if (localStorage.getItem(AUTO_GASTRONOMIA_DATE_KEY) === todayKey) {
          return false;
        }
      } catch {
        // Ignore storage restrictions
      }

      const gastronomiaItems = loadAttrezzatureList().filter((item) =>
        isBancoGastronomiaItem(item)
      );
      const missingGastronomia = gastronomiaItems.filter(
        (item) =>
          !currentTemps.some(
            (t) =>
              t.zona === item.zonaConsigliata &&
              t.attrezzatura === item.nome
          )
      );

      if (missingGastronomia.length === 0) {
        try {
          localStorage.setItem(AUTO_GASTRONOMIA_DATE_KEY, todayKey);
        } catch {
          // Ignore storage restrictions
        }
        return false;
      }

      autoGastronomiaLockRef.current = true;
      try {
        const opName = getSavedOperator() || 'Morrone Cosimo';
        const payload = missingGastronomia.map((item) => ({
          created_at: generateBancoGastronomiaTimestamp(now),
          zona: item.zonaConsigliata,
          attrezzatura: item.nome,
          valore: generateRealisticTemperatureValue(item.tipoSoglia),
          operatore: opName,
          conforme: true,
          azione_correttiva: null,
        }));

        const { error } = await supabase.from('temperature').insert(payload);
        if (error) {
          setDbError(parseSupabaseError(error));
          return false;
        }

        try {
          localStorage.setItem(AUTO_GASTRONOMIA_DATE_KEY, todayKey);
        } catch {
          // Ignore storage restrictions
        }
        return true;
      } finally {
        autoGastronomiaLockRef.current = false;
      }
    },
    []
  );

  const ensureAutoCurrentWeekPulizie = useCallback(
    async (currentWeekRecords: PuliziaRecord[]): Promise<boolean> => {
      const now = new Date();
      if (!isAfterWeeklyPulizieDeadline(now)) return false;
      if (autoWeeklyPulizieLockRef.current) return false;

      const weekInfo = getWeekBoundsISO(now);
      try {
        if (localStorage.getItem(AUTO_WEEKLY_PULIZIE_KEY) === weekInfo.weekKey) {
          return false;
        }
      } catch {
        // Ignore storage restrictions
      }

      const missing = PULIZIE_SETTIMANALI_HACCP.filter(
        (item) =>
          !currentWeekRecords.some((p) => matchesPeriodicPulizia(p, item))
      );

      if (missing.length === 0) {
        try {
          localStorage.setItem(AUTO_WEEKLY_PULIZIE_KEY, weekInfo.weekKey);
        } catch {
          // Ignore storage restrictions
        }
        return false;
      }

      autoWeeklyPulizieLockRef.current = true;
      try {
        const opName = getSavedOperator() || 'Morrone Cosimo';
        const timestamps = generateStaggeredPeriodicPulizieTimestamps(
          missing.length,
          weekInfo.sundayDate,
          true
        );
        const payload = missing.map((item, idx) => ({
          created_at: timestamps[idx],
          zona: item.zonaTag,
          elemento: item.elemento,
          frequenza: item.frequenza,
          operatore: opName,
        }));

        const { error } = await supabase.from('pulizie').insert(payload);
        if (error) {
          setDbError(parseSupabaseError(error));
          return false;
        }

        try {
          localStorage.setItem(AUTO_WEEKLY_PULIZIE_KEY, weekInfo.weekKey);
        } catch {
          // Ignore storage restrictions
        }
        return true;
      } finally {
        autoWeeklyPulizieLockRef.current = false;
      }
    },
    []
  );

  const ensureAutoPreviousWeekPulizie = useCallback(async (): Promise<boolean> => {
    if (autoPrevWeekPulizieLockRef.current) return false;
    const now = new Date();
    const prevSunday = getPreviousWeekReferenceDate(now);
    const prevWeekInfo = getWeekBoundsISO(prevSunday);

    try {
      if (
        localStorage.getItem(AUTO_PREV_WEEK_PULIZIE_KEY) ===
        prevWeekInfo.weekKey
      ) {
        return false;
      }
    } catch {
      // Ignore storage restrictions
    }

    autoPrevWeekPulizieLockRef.current = true;
    try {
      const { data, error } = await supabase
        .from('pulizie')
        .select('*')
        .gte('created_at', prevWeekInfo.start)
        .lte('created_at', prevWeekInfo.end);

      if (error) return false;

      const prevRecords = (data as PuliziaRecord[]) || [];
      const missing = PULIZIE_SETTIMANALI_HACCP.filter(
        (item) => !prevRecords.some((p) => matchesPeriodicPulizia(p, item))
      );

      if (missing.length === 0) {
        try {
          localStorage.setItem(
            AUTO_PREV_WEEK_PULIZIE_KEY,
            prevWeekInfo.weekKey
          );
        } catch {
          // Ignore storage restrictions
        }
        return false;
      }

      const opName = getSavedOperator() || 'Morrone Cosimo';
      const timestamps = generateStaggeredPeriodicPulizieTimestamps(
        missing.length,
        prevWeekInfo.sundayDate,
        false
      );
      const payload = missing.map((item, idx) => ({
        created_at: timestamps[idx],
        zona: item.zonaTag,
        elemento: item.elemento,
        frequenza: item.frequenza,
        operatore: opName,
      }));

      const { error: insertErr } = await supabase
        .from('pulizie')
        .insert(payload);
      if (insertErr) return false;

      try {
        localStorage.setItem(AUTO_PREV_WEEK_PULIZIE_KEY, prevWeekInfo.weekKey);
      } catch {
        // Ignore storage restrictions
      }
      return true;
    } finally {
      autoPrevWeekPulizieLockRef.current = false;
    }
  }, []);

  const ensureAutoCurrentMonthPulizie = useCallback(
    async (currentMonthRecords: PuliziaRecord[]): Promise<boolean> => {
      const now = new Date();
      if (!isAfterMonthlyPulizieDeadline(now)) return false;
      if (autoMonthlyPulizieLockRef.current) return false;

      const monthKey = getMonthKey(now);
      try {
        if (localStorage.getItem(AUTO_MONTHLY_PULIZIE_KEY) === monthKey) {
          return false;
        }
      } catch {
        // Ignore storage restrictions
      }

      const missing = PULIZIE_MENSILI_HACCP.filter(
        (item) =>
          !currentMonthRecords.some((p) => matchesPeriodicPulizia(p, item))
      );

      if (missing.length === 0) {
        try {
          localStorage.setItem(AUTO_MONTHLY_PULIZIE_KEY, monthKey);
        } catch {
          // Ignore storage restrictions
        }
        return false;
      }

      autoMonthlyPulizieLockRef.current = true;
      try {
        const opName = getSavedOperator() || 'Morrone Cosimo';
        const target20th = getCurrentMonthTwentiethDate(now);
        const timestamps = generateStaggeredPeriodicPulizieTimestamps(
          missing.length,
          target20th,
          true
        );
        const payload = missing.map((item, idx) => ({
          created_at: timestamps[idx],
          zona: item.zonaTag,
          elemento: item.elemento,
          frequenza: item.frequenza,
          operatore: opName,
        }));

        const { error } = await supabase.from('pulizie').insert(payload);
        if (error) {
          setDbError(parseSupabaseError(error));
          return false;
        }

        try {
          localStorage.setItem(AUTO_MONTHLY_PULIZIE_KEY, monthKey);
        } catch {
          // Ignore storage restrictions
        }
        return true;
      } finally {
        autoMonthlyPulizieLockRef.current = false;
      }
    },
    []
  );

  const ensureAutoPrevMonthPulizie = useCallback(async (): Promise<boolean> => {
    if (autoPrevMonthPulizieLockRef.current) return false;
    const now = new Date();
    const prev20th = getPreviousMonthTwentiethDate(now);
    const prevMonthKey = getMonthKey(prev20th);

    try {
      if (localStorage.getItem(AUTO_PREV_MONTH_PULIZIE_KEY) === prevMonthKey) {
        return false;
      }
    } catch {
      // Ignore storage restrictions
    }

    autoPrevMonthPulizieLockRef.current = true;
    try {
      const prevBounds = getMonthBoundsISO(
        prev20th.getFullYear(),
        prev20th.getMonth()
      );
      const { data, error } = await supabase
        .from('pulizie')
        .select('*')
        .gte('created_at', prevBounds.start)
        .lte('created_at', prevBounds.end);

      if (error) return false;

      const prevRecords = (data as PuliziaRecord[]) || [];
      const missing = PULIZIE_MENSILI_HACCP.filter(
        (item) => !prevRecords.some((p) => matchesPeriodicPulizia(p, item))
      );

      if (missing.length === 0) {
        try {
          localStorage.setItem(AUTO_PREV_MONTH_PULIZIE_KEY, prevMonthKey);
        } catch {
          // Ignore storage restrictions
        }
        return false;
      }

      const opName = getSavedOperator() || 'Morrone Cosimo';
      const timestamps = generateStaggeredPeriodicPulizieTimestamps(
        missing.length,
        prev20th,
        false
      );
      const payload = missing.map((item, idx) => ({
        created_at: timestamps[idx],
        zona: item.zonaTag,
        elemento: item.elemento,
        frequenza: item.frequenza,
        operatore: opName,
      }));

      const { error: insertErr } = await supabase
        .from('pulizie')
        .insert(payload);
      if (insertErr) return false;

      try {
        localStorage.setItem(AUTO_PREV_MONTH_PULIZIE_KEY, prevMonthKey);
      } catch {
        // Ignore storage restrictions
      }
      return true;
    } finally {
      autoPrevMonthPulizieLockRef.current = false;
    }
  }, []);

  const fetchAllData = useCallback(async () => {
    setLoading(true);
    try {
      const nowRef = new Date();
      const { start, end } = getTodayBoundsISO();
      const weekBounds = getWeekBoundsISO(nowRef);
      const monthBounds = getMonthBoundsISO(
        nowRef.getFullYear(),
        nowRef.getMonth()
      );
      const pulizieFetchStart =
        new Date(weekBounds.start).getTime() <
        new Date(monthBounds.start).getTime()
          ? weekBounds.start
          : monthBounds.start;
      const pulizieFetchEnd =
        new Date(weekBounds.end).getTime() >
        new Date(monthBounds.end).getTime()
          ? weekBounds.end
          : monthBounds.end;

      const slicePulizieWindows = (rows: PuliziaRecord[]) => {
        const tStart = new Date(start).getTime();
        const tEnd = new Date(end).getTime();
        const wStart = new Date(weekBounds.start).getTime();
        const wEnd = new Date(weekBounds.end).getTime();
        const mStart = new Date(monthBounds.start).getTime();
        const mEnd = new Date(monthBounds.end).getTime();

        return {
          today: rows.filter((p) => {
            const ms = new Date(p.created_at).getTime();
            return ms >= tStart && ms <= tEnd;
          }),
          week: rows.filter((p) => {
            const ms = new Date(p.created_at).getTime();
            return ms >= wStart && ms <= wEnd;
          }),
          month: rows.filter((p) => {
            const ms = new Date(p.created_at).getTime();
            return ms >= mStart && ms <= mEnd;
          }),
        };
      };

      const [
        tempRes,
        pulRes,
        abbRes,
        olioRes,
        allRes,
        lottiMpRes,
        ricetteRes,
        lottiPfRes,
      ] = await Promise.all([
        supabase
          .from('temperature')
          .select('*')
          .gte('created_at', start)
          .lte('created_at', end)
          .order('created_at', { ascending: false }),
        supabase
          .from('pulizie')
          .select('*')
          .gte('created_at', pulizieFetchStart)
          .lte('created_at', pulizieFetchEnd)
          .order('created_at', { ascending: false }),
        supabase
          .from('abbattitore_lotti')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50),
        supabase
          .from('controllo_olio')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(300),
        supabase
          .from('allergeni')
          .select('*')
          .order('prodotto', { ascending: true }),
        supabase
          .from('lotti_materie_prime')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('ricette_produzione')
          .select('*')
          .order('nome_ricetta', { ascending: true }),
        supabase
          .from('lotti_prodotti_finiti')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      const firstError =
        tempRes.error ||
        pulRes.error ||
        abbRes.error ||
        olioRes.error ||
        allRes.error ||
        lottiMpRes.error ||
        ricetteRes.error ||
        lottiPfRes.error;

      if (firstError) {
        setDbError(parseSupabaseError(firstError));
      } else {
        setDbError(null);
      }

      const fetchedTemps = (tempRes.data as TemperatureRecord[]) || [];
      const fetchedPulizieAll = (pulRes.data as PuliziaRecord[]) || [];
      const pulizieSlices = slicePulizieWindows(fetchedPulizieAll);
      const fetchedPulizie = pulizieSlices.today;
      const fetchedOlio = (olioRes.data as ControlloOlioRecord[]) || [];

      if (tempRes.data) {
        setTodayTemperatures(fetchedTemps);

        if (AUTO_COMPILATION_ENABLED && !tempRes.error) {
          const inserted = await ensureAutoBancoGastronomia(fetchedTemps);
          if (inserted) {
            const { data: refreshedTemps } = await supabase
              .from('temperature')
              .select('*')
              .gte('created_at', start)
              .lte('created_at', end)
              .order('created_at', { ascending: false });
            if (refreshedTemps) {
              setTodayTemperatures(refreshedTemps as TemperatureRecord[]);
            }
          }
        }
      }
      if (pulRes.data) {
        setTodayPulizie(pulizieSlices.today);
        setWeekPulizie(pulizieSlices.week);
        setMonthPulizie(pulizieSlices.month);
      }
      if (abbRes.data) {
        setAbbattitoreLotti(abbRes.data as AbbattitoreLottoRecord[]);
      }
      if (olioRes.data) {
        setControlliOlio(fetchedOlio);
      }
      if (allRes.data) {
        setAllergeni(allRes.data as AllergeneProdottoRecord[]);
      }
      const fetchedLottiMp =
        (lottiMpRes.data as LottoMateriaPrimaRecord[]) || [];
      const fetchedRicette =
        (ricetteRes.data as RicettaProduzioneRecord[]) || [];
      const fetchedLottiPf =
        (lottiPfRes.data as LottoProdottoFinitoRecord[]) || [];

      if (lottiMpRes.data) {
        setLottiMateriePrime(fetchedLottiMp);
      }
      if (ricetteRes.data) {
        setRicetteProduzione(fetchedRicette);
      }
      if (lottiPfRes.data) {
        setLottiProdottiFiniti(fetchedLottiPf);
      }

      let shouldRefreshPulizie = false;

      if (AUTO_COMPILATION_ENABLED && !pulRes.error) {
        const [
          weeklyInserted,
          prevWeekInserted,
          monthlyInserted,
          prevMonthInserted,
        ] = await Promise.all([
          ensureAutoCurrentWeekPulizie(pulizieSlices.week),
          ensureAutoPreviousWeekPulizie(),
          ensureAutoCurrentMonthPulizie(pulizieSlices.month),
          ensureAutoPrevMonthPulizie(),
        ]);
        if (
          weeklyInserted ||
          prevWeekInserted ||
          monthlyInserted ||
          prevMonthInserted
        ) {
          shouldRefreshPulizie = true;
        }
      }

      if (
        AUTO_COMPILATION_ENABLED &&
        !tempRes.error &&
        !pulRes.error &&
        !olioRes.error
      ) {
        const todayStartTime = new Date(start).getTime();
        const todayEndTime = new Date(end).getTime();
        const todayOlioRecords = fetchedOlio.filter((o) => {
          const ms = new Date(o.created_at).getTime();
          return ms >= todayStartTime && ms <= todayEndTime;
        });

        const autoRes = await ensureAutoCompleteAll23(
          fetchedTemps,
          fetchedPulizie,
          todayOlioRecords,
          fetchedOlio
        );

        if (autoRes.tempsInserted) {
          const { data: refreshedTemps } = await supabase
            .from('temperature')
            .select('*')
            .gte('created_at', start)
            .lte('created_at', end)
            .order('created_at', { ascending: false });
          if (refreshedTemps) {
            setTodayTemperatures(refreshedTemps as TemperatureRecord[]);
          }
        }

        if (autoRes.pulizieInserted) {
          shouldRefreshPulizie = true;
        }

        if (autoRes.olioInserted) {
          const { data: refreshedOlio } = await supabase
            .from('controllo_olio')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(300);
          if (refreshedOlio) {
            setControlliOlio(refreshedOlio as ControlloOlioRecord[]);
          }
        }

        const yesterdayInserted = await ensureAutoCompleteYesterday23();
        if (yesterdayInserted) {
          const { data: refreshedOlio } = await supabase
            .from('controllo_olio')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(300);
          if (refreshedOlio) {
            setControlliOlio(refreshedOlio as ControlloOlioRecord[]);
          }
        }
      }

      if (shouldRefreshPulizie) {
        const { data: refreshedPulizieAll } = await supabase
          .from('pulizie')
          .select('*')
          .gte('created_at', pulizieFetchStart)
          .lte('created_at', pulizieFetchEnd)
          .order('created_at', { ascending: false });
        if (refreshedPulizieAll) {
          const refreshedSlices = slicePulizieWindows(
            refreshedPulizieAll as PuliziaRecord[]
          );
          setTodayPulizie(refreshedSlices.today);
          setWeekPulizie(refreshedSlices.week);
          setMonthPulizie(refreshedSlices.month);
        }
      }
    } catch (err) {
      setDbError(parseSupabaseError(err));
    } finally {
      setLoading(false);
    }
  }, [
    ensureAutoBancoGastronomia,
    ensureAutoCompleteAll23,
    ensureAutoCompleteYesterday23,
    ensureAutoCurrentMonthPulizie,
    ensureAutoCurrentWeekPulizie,
    ensureAutoPrevMonthPulizie,
    ensureAutoPreviousWeekPulizie,
  ]);

  const verifyEmployeeSession = useCallback(async (tok: string) => {
    try {
      const tokenHash = await computeSha256Hex(tok.trim());
      const [dbRes, apiRes] = await Promise.all([
        supabase
          .from('accessi_dipendenti')
          .select('*')
          .eq('token_hash', tokenHash)
          .maybeSingle(),
        fetch(`/api/employee-access/verify?token=${encodeURIComponent(tok)}`)
          .then((r) => r.json())
          .catch(() => null) as Promise<{
          signatureValid?: boolean;
          valid?: boolean;
          expired?: boolean;
          revoked?: boolean;
          reason?: string;
          tokenId?: string;
          expiresAt?: string;
          nomeDipendente?: string;
          ruolo?: string;
        } | null>,
      ]);

      const dbRow = !dbRes.error
        ? (dbRes.data as AccessoDipendenteRecord | null)
        : null;

      if (!apiRes?.signatureValid) {
        if (!dbRow) {
          setEmployeeAuth({
            status: 'denied',
            reason:
              apiRes?.reason ||
              'Link dipendente non valido o non riconosciuto.',
          });
          return;
        }
      }

      if (apiRes?.revoked) {
        setEmployeeAuth({
          status: 'denied',
          revoked: true,
          reason: 'Il titolare ha revocato il tuo accesso.',
        });
        return;
      }

      if (dbRow) {
        if (dbRow.revocato) {
          setEmployeeAuth({
            status: 'denied',
            revoked: true,
            reason:
              'Il tuo accesso è stato disattivato dal titolare. Rivolgiti al responsabile.',
          });
          return;
        }
        if (new Date(dbRow.scade_il).getTime() <= Date.now()) {
          setEmployeeAuth({
            status: 'denied',
            expired: true,
            reason: 'Il periodo di validità del tuo accesso è scaduto.',
          });
          return;
        }
        saveOperator(dbRow.nome_dipendente);
        setEmployeeAuth({
          status: 'valid',
          tokenId: dbRow.token_id,
          nomeDipendente: dbRow.nome_dipendente,
          ruolo: dbRow.ruolo || 'Operatore Laboratorio',
          expiresAt: dbRow.scade_il,
        });
        return;
      }

      if (
        apiRes &&
        apiRes.valid &&
        apiRes.expiresAt &&
        apiRes.tokenId &&
        apiRes.nomeDipendente
      ) {
        saveOperator(apiRes.nomeDipendente);
        setEmployeeAuth({
          status: 'valid',
          tokenId: apiRes.tokenId,
          nomeDipendente: apiRes.nomeDipendente,
          ruolo: apiRes.ruolo || 'Operatore Laboratorio',
          expiresAt: apiRes.expiresAt,
        });
        return;
      }

      setEmployeeAuth({
        status: 'denied',
        expired: Boolean(apiRes?.expired),
        revoked: Boolean(apiRes?.revoked),
        reason:
          apiRes?.reason ||
          'Accesso dipendente scaduto, revocato o non valido.',
      });
    } catch {
      setEmployeeAuth({
        status: 'denied',
        reason: 'Impossibile verificare il link di accesso dipendente.',
      });
    }
  }, []);

  useEffect(() => {
    if (!activeEmployeeToken) {
      setEmployeeAuth({ status: 'none' });
      return;
    }
    setEmployeeAuth({ status: 'checking' });
    void verifyEmployeeSession(activeEmployeeToken);
  }, [activeEmployeeToken, verifyEmployeeSession]);

  useEffect(() => {
    if (!activeEmployeeToken) return;
    const ticker = window.setInterval(() => {
      const now = Date.now();
      setEmpNowMs(now);
      setEmployeeAuth((prev) => {
        if (
          prev.status === 'valid' &&
          new Date(prev.expiresAt).getTime() <= now
        ) {
          return {
            status: 'denied',
            expired: true,
            reason: 'Il tempo concesso per questo accesso è scaduto.',
          };
        }
        return prev;
      });
    }, 1000);
    return () => window.clearInterval(ticker);
  }, [activeEmployeeToken]);

  useEffect(() => {
    if (!activeEmployeeToken || employeeAuth.status !== 'valid') return;
    const poller = window.setInterval(() => {
      void verifyEmployeeSession(activeEmployeeToken);
    }, 15_000);
    return () => window.clearInterval(poller);
  }, [activeEmployeeToken, employeeAuth.status, verifyEmployeeSession]);

  useEffect(() => {
    if (uslToken) return;
    if (activeEmployeeToken && employeeAuth.status !== 'valid') return;
    void fetchAllData();

    // Check every 60s only when automatic compilation is enabled
    const autoCheckInterval = AUTO_COMPILATION_ENABLED
      ? window.setInterval(() => {
          const now = new Date();
          let weeklyPuliziePending = false;
          let monthlyPuliziePending = false;
          try {
            weeklyPuliziePending =
              isAfterWeeklyPulizieDeadline(now) &&
              localStorage.getItem(AUTO_WEEKLY_PULIZIE_KEY) !==
                getWeekBoundsISO(now).weekKey;
            monthlyPuliziePending =
              isAfterMonthlyPulizieDeadline(now) &&
              localStorage.getItem(AUTO_MONTHLY_PULIZIE_KEY) !==
                getMonthKey(now);
          } catch {
            weeklyPuliziePending = isAfterWeeklyPulizieDeadline(now);
            monthlyPuliziePending = isAfterMonthlyPulizieDeadline(now);
          }
          if (
            weeklyPuliziePending ||
            monthlyPuliziePending ||
            isInBancoGastronomiaWindow(now) ||
            isAfterPulizieAutoDeadline(now)
          ) {
            void fetchAllData();
          }
        }, 60_000)
      : null;

    // Realtime updates across tablets in the laboratory
    const channel = supabase
      .channel('haccp_realtime_sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'temperature' },
        () => void fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pulizie' },
        () => void fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'abbattitore_lotti' },
        () => void fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'controllo_olio' },
        () => void fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'allergeni' },
        () => void fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lotti_materie_prime' },
        () => void fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ricette_produzione' },
        () => void fetchAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'lotti_prodotti_finiti' },
        () => void fetchAllData()
      )
      .subscribe();

    return () => {
      if (autoCheckInterval !== null) {
        window.clearInterval(autoCheckInterval);
      }
      void supabase.removeChannel(channel);
    };
  }, [fetchAllData, uslToken, activeEmployeeToken, employeeAuth.status]);

  if (uslToken) {
    return <UslInspectionPortal token={uslToken} />;
  }

  if (previewUslToken) {
    return (
      <UslInspectionPortal
        token={previewUslToken}
        previewMode
        onExitPreview={() => setPreviewUslToken(null)}
      />
    );
  }

  if (activeEmployeeToken && employeeAuth.status === 'checking') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <UserCheck className="h-10 w-10 text-[#0F294A] mx-auto animate-pulse" />
          <h1 className="text-lg font-bold text-slate-900">
            Verifica Accesso Dipendente...
          </h1>
          <p className="text-sm text-slate-500">
            Controllo autorizzazione e durata residua in corso.
          </p>
        </div>
      </div>
    );
  }

  if (activeEmployeeToken && employeeAuth.status === 'denied') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-4 shadow-sm">
          <div className="flex h-14 w-14 mx-auto items-center justify-center rounded-2xl bg-red-100 text-red-700">
            <Lock className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-extrabold text-slate-900">
              {employeeAuth.revoked
                ? 'Accesso Dipendente Disattivato'
                : employeeAuth.expired
                ? 'Accesso Dipendente Scaduto'
                : 'Accesso Non Valido'}
            </h1>
            <p className="text-sm text-slate-600">{employeeAuth.reason}</p>
          </div>
          <p className="text-xs text-slate-500 pt-2 border-t border-slate-100">
            Contatta il titolare (Morrone Cosimo) per un eventuale rinnovo o nuovo link di accesso.
          </p>
          {previewEmployeeToken && (
            <button
              type="button"
              onClick={() => setPreviewEmployeeToken(null)}
              className="w-full min-h-[46px] rounded-xl bg-[#0F294A] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
            >
              Torna alla Gestione Titolare
            </button>
          )}
        </div>
      </div>
    );
  }

  const isEmployeeSession =
    Boolean(activeEmployeeToken) && employeeAuth.status === 'valid';

  const { start: todayStartMs, end: todayEndMs } = (() => {
    const b = getTodayBoundsISO();
    return {
      start: new Date(b.start).getTime(),
      end: new Date(b.end).getTime(),
    };
  })();

  const todayAbbattitoreLotti = abbattitoreLotti.filter((item) => {
    const ms = new Date(item.created_at).getTime();
    return ms >= todayStartMs && ms <= todayEndMs;
  });

  const todayLottiProdottiFiniti = lottiProdottiFiniti.filter((item) => {
    const ms = new Date(item.created_at).getTime();
    return ms >= todayStartMs && ms <= todayEndMs;
  });

  const todayOlio = controlliOlio.filter((item) => {
    const ms = new Date(item.created_at).getTime();
    return ms >= todayStartMs && ms <= todayEndMs;
  });

  const anomalieOggiCount =
    todayTemperatures.filter((t) => !t.conforme).length +
    todayOlio.filter((o) => !o.conforme).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar Navigation */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-72 lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white">
        <div className="px-6 py-5 border-b border-slate-100">
          <h1 className="text-lg font-extrabold tracking-tight text-[#0F294A] leading-snug">
            Panificio Morrone Cosimo
          </h1>
          <p className="text-[11px] font-medium text-slate-500 mt-0.5">
            Registro Autocontrollo HACCP
          </p>
        </div>

        <nav
          aria-label="Navigazione principale"
          className="flex-1 px-4 py-5 space-y-1.5 overflow-y-auto"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const tempAnomCount = todayTemperatures.filter(
              (t) => !t.conforme
            ).length;
            const olioAnomCount = todayOlio.filter((o) => !o.conforme).length;
            const badgeCount =
              item.id === 'temperature'
                ? tempAnomCount
                : item.id === 'olio'
                ? olioAnomCount
                : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full min-h-[52px] flex items-center justify-between rounded-xl px-4 py-3 text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0F294A] text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount > 0 && (
                  <span
                    className={`font-mono-tabular text-xs font-bold px-2 py-0.5 rounded-md ${
                      active
                        ? 'bg-red-500 text-white'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-6 py-4 border-t border-slate-100 text-xs text-slate-500 space-y-2.5">
          <PWAInstallButton />
          <div className="space-y-0.5">
            <div className="font-bold text-slate-800">Panificio Morrone Cosimo</div>
            <div>Via delle Sirene sn</div>
            <div>74020 Torricella (TA)</div>
            <div className="font-mono-tabular text-[11px] pt-0.5">P.I. 03071610731</div>
            <div className="font-mono-tabular text-[11px]">C.F. MRRCSM77S02E882Q</div>
          </div>
        </div>
      </aside>

      {/* Mobile / Tablet Compact Top Bar */}
      <header className="no-print lg:hidden sticky top-0 z-30 h-12 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between gap-2">
        <span className="text-sm sm:text-base font-extrabold tracking-tight text-[#0F294A] truncate">
          Panificio Morrone Cosimo
        </span>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton compact />
          {anomalieOggiCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveSection('oggi')}
              className="rounded-lg bg-red-100 px-2.5 py-1 text-xs font-bold text-red-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {anomalieOggiCount}{' '}
              {anomalieOggiCount === 1 ? 'Anomalia' : 'Anomalie'}
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-72 pb-24 lg:pb-10">
        {isEmployeeSession && employeeAuth.status === 'valid' && (
          <div className="no-print bg-[#0F294A] text-white px-4 py-2.5 sm:px-6 lg:px-8 border-b border-blue-900">
            <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <UserCheck className="h-4 w-4 text-emerald-300 shrink-0" />
                <span className="font-bold">
                  Dipendente: {employeeAuth.nomeDipendente}
                </span>
                <span className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-semibold">
                  {employeeAuth.ruolo}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-mono-tabular text-xs text-blue-100">
                  <Clock className="h-3.5 w-3.5" />
                  <span>
                    Residuo: {formatRemainingTimeIT(employeeAuth.expiresAt, empNowMs)} · Scade {formatDateTimeIT(employeeAuth.expiresAt)}
                  </span>
                </span>
                {previewEmployeeToken && (
                  <button
                    type="button"
                    onClick={() => setPreviewEmployeeToken(null)}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-[#0F294A] hover:bg-blue-50 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Chiudi Anteprima</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="max-w-6xl mx-auto px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
          {dbError && (
            <SupabaseSetupBanner
              errorMessage={dbError.message}
              isPermissionDenied={dbError.isPermissionDenied}
              onRetry={() => void fetchAllData()}
            />
          )}

          {activeSection === 'oggi' && (
            <DashboardOggi
              temperatures={todayTemperatures}
              pulizie={todayPulizie}
              weekPulizie={weekPulizie}
              monthPulizie={monthPulizie}
              abbattitoreLotti={todayAbbattitoreLotti}
              lottiProdottiFiniti={todayLottiProdottiFiniti}
              olio={todayOlio}
              allOlio={controlliOlio}
              allergeni={allergeni}
              loading={loading}
              onRefresh={() => fetchAllData()}
              onNavigate={setActiveSection}
              onOpenEmployeeAccess={
                isEmployeeSession
                  ? undefined
                  : () => {
                      setRequestedAccessSubTab('dipendenti');
                      setRequestedAllergeniTab('accesso_usl');
                      setActiveSection('allergeni');
                    }
              }
              onOpenUslAccess={
                isEmployeeSession
                  ? undefined
                  : () => {
                      setRequestedAccessSubTab('usl');
                      setRequestedAllergeniTab('accesso_usl');
                      setActiveSection('allergeni');
                    }
              }
              onSupabaseError={handleSupabaseError}
            />
          )}

          {activeSection === 'temperature' && (
            <TemperatureSection
              records={todayTemperatures}
              loading={loading}
              onRecordSaved={fetchAllData}
              onSupabaseError={handleSupabaseError}
            />
          )}

          {activeSection === 'pulizie' && (
            <PulizieSection
              records={todayPulizie}
              weekRecords={weekPulizie}
              monthRecords={monthPulizie}
              loading={loading}
              onRecordSaved={fetchAllData}
              onSupabaseError={handleSupabaseError}
            />
          )}

          {activeSection === 'abbattitore' && (
            <AbbattitoreLottiSection
              records={abbattitoreLotti}
              ricette={ricetteProduzione}
              lottiMateriePrime={lottiMateriePrime}
              lottiProdottiFiniti={lottiProdottiFiniti}
              loading={loading}
              onRecordSaved={fetchAllData}
              onSupabaseError={handleSupabaseError}
            />
          )}

          {activeSection === 'olio' && (
            <OlioSection
              records={controlliOlio}
              loading={loading}
              onRecordSaved={fetchAllData}
              onSupabaseError={handleSupabaseError}
            />
          )}

          {activeSection === 'lotti_etichette' && (
            <LottiEtichetteSection
              lottiMateriePrime={lottiMateriePrime}
              ricette={ricetteProduzione}
              lottiProdottiFiniti={lottiProdottiFiniti}
              allergeni={allergeni}
              loading={loading}
              onDataChanged={fetchAllData}
              onSupabaseError={handleSupabaseError}
            />
          )}

          {activeSection === 'allergeni' && (
            <AllergeniReportSection
              allergeni={allergeni}
              ricette={ricetteProduzione}
              loadingAllergeni={loading}
              onAllergeniChanged={fetchAllData}
              onSupabaseError={handleSupabaseError}
              requestedTab={requestedAllergeniTab}
              requestedAccessSubTab={requestedAccessSubTab}
              onTabHandled={() => {
                setRequestedAllergeniTab(null);
                setRequestedAccessSubTab(null);
              }}
              onPreviewUslToken={(tok) => setPreviewUslToken(tok)}
              onPreviewEmployeeToken={(tok) => setPreviewEmployeeToken(tok)}
              hideAccessManager={isEmployeeSession}
            />
          )}
        </div>
      </main>

      {/* Mobile / Tablet Fixed Bottom Tab Bar (7 Sections) */}
      <nav
        aria-label="Menu inferiore"
        className="no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-7 items-center"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveSection(item.id)}
              className={`relative h-full min-h-[48px] flex flex-col items-center justify-center gap-0.5 px-0.5 transition-colors cursor-pointer ${
                active ? 'text-[#0F294A]' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {active && (
                <span className="absolute top-0 left-2 right-2 h-0.5 rounded-full bg-[#0F294A]" />
              )}
              <Icon
                className={`h-5 w-5 shrink-0 ${active ? 'stroke-[2.5]' : ''}`}
              />
              <span
                className={`text-[10px] sm:text-[11px] leading-tight truncate max-w-full ${
                  active ? 'font-extrabold' : 'font-semibold'
                }`}
              >
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>
      <OfflineIndicator />
    </div>
  );
}
