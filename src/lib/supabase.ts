import { createClient } from '@supabase/supabase-js';
import {
  ATTREZZATURE_CONFIG,
  AttrezzaturaItem,
  ControlloOlioRecord,
  DEFAULT_ATTREZZATURE,
  DEFAULT_SHELF_LIFE_ITEMS,
  IngredienteLottoAbbinato,
  LottoMateriaPrimaRecord,
  PuliziaPeriodicaItem,
  PuliziaRecord,
  ShelfLifeItem,
  TipoSogliaTemperatura,
  ZONE_TEMPERATURA,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
  ZonaPulizia,
} from '../types/haccp';

export const SUPABASE_URL = 'https://lncpivjzxechovcrprop.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxuY3Bpdmp6eGVjaG92Y3Jwcm9wIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0Mzc1MDEsImV4cCI6MjExMTAxMzUwMX0.bKN75nQKstd3QEHyi7yATok8LfElF5q8e9BNTgsMWyI';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const AUTO_COMPILATION_ENABLED = false;

export const OPERATOR_STORAGE_KEY = 'haccp_ultimo_operatore';
export const ATTREZZATURE_STORAGE_KEY = 'haccp_attrezzature_custom_v2';
export const AUTO_GASTRONOMIA_DATE_KEY = 'haccp_auto_gastronomia_date';
export const AUTO_FULL_23_DATE_KEY = 'haccp_auto_full_23_date';
export const AUTO_YESTERDAY_23_DATE_KEY = 'haccp_auto_yesterday_23_date';
export const AUTO_WEEKLY_PULIZIE_KEY = 'haccp_auto_pulizie_settimanali_week';
export const AUTO_PREV_WEEK_PULIZIE_KEY = 'haccp_auto_pulizie_settimanali_prev';
export const AUTO_MONTHLY_PULIZIE_KEY = 'haccp_auto_pulizie_mensili_month';
export const AUTO_PREV_MONTH_PULIZIE_KEY = 'haccp_auto_pulizie_mensili_prev';
export const SHELF_LIFE_STORAGE_KEY = 'haccp_shelf_life_v1';

export function isAfterPulizieStart(nowDate = new Date()): boolean {
  const h = nowDate.getHours();
  const m = nowDate.getMinutes();
  return h > 13 || (h === 13 && m >= 1);
}

export function isInPulizieAfternoonWindow(nowDate = new Date()): boolean {
  return isAfterPulizieStart(nowDate) && nowDate.getHours() < 18;
}

export function isAfterPulizieAutoDeadline(nowDate = new Date()): boolean {
  return nowDate.getHours() >= 23;
}

export function isAfterWeeklyPulizieDeadline(nowDate = new Date()): boolean {
  // Settimanale: se entro la domenica non è stata fatta (dalle 20:00 di domenica)
  return nowDate.getDay() === 0 && nowDate.getHours() >= 20;
}

export function isAfterMonthlyPulizieDeadline(nowDate = new Date()): boolean {
  // Mensile: se non fatta entro il 20 del mese (dalle 20:00 del giorno 20 o dal 21 in poi)
  const day = nowDate.getDate();
  return day > 20 || (day === 20 && nowDate.getHours() >= 20);
}

export function getWeekBoundsISO(refDate = new Date()): {
  start: string;
  end: string;
  weekKey: string;
  sundayDate: Date;
  mondayLabel: string;
  sundayLabel: string;
} {
  const day = refDate.getDay();
  const diffToMonday = day === 0 ? 6 : day - 1;
  const monday = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate() - diffToMonday,
    0,
    0,
    0,
    0
  );
  const sunday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 6,
    23,
    59,
    59,
    999
  );
  const fmtShort = (d: Date) =>
    `${String(d.getDate()).padStart(2, '0')}/${String(
      d.getMonth() + 1
    ).padStart(2, '0')}`;
  const weekKey = `${monday.getFullYear()}-${String(
    monday.getMonth() + 1
  ).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;

  return {
    start: monday.toISOString(),
    end: sunday.toISOString(),
    weekKey,
    sundayDate: new Date(
      sunday.getFullYear(),
      sunday.getMonth(),
      sunday.getDate(),
      17,
      0,
      0,
      0
    ),
    mondayLabel: fmtShort(monday),
    sundayLabel: fmtShort(sunday),
  };
}

export function getPreviousWeekReferenceDate(refDate = new Date()): Date {
  const day = refDate.getDay();
  const daysBackToPrevSunday = day === 0 ? 7 : day;
  return new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate() - daysBackToPrevSunday,
    17,
    30,
    0,
    0
  );
}

export function getMonthKey(refDate = new Date()): string {
  return `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(
    2,
    '0'
  )}`;
}

export function getPreviousMonthTwentiethDate(refDate = new Date()): Date {
  return new Date(refDate.getFullYear(), refDate.getMonth() - 1, 20, 17, 0, 0, 0);
}

export function getCurrentMonthTwentiethDate(refDate = new Date()): Date {
  return new Date(refDate.getFullYear(), refDate.getMonth(), 20, 17, 0, 0, 0);
}

export function generateStaggeredPeriodicPulizieTimestamps(
  count: number,
  targetDate: Date,
  clampToNow = true
): string[] {
  if (count <= 0) return [];
  const startMs = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
    15,
    15,
    10,
    0
  ).getTime();
  const maxDayMs = new Date(
    targetDate.getFullYear(),
    targetDate.getMonth(),
    targetDate.getDate(),
    18,
    30,
    0,
    0
  ).getTime();
  const capMs = clampToNow
    ? Math.min(maxDayMs, Date.now() - 30_000)
    : maxDayMs;
  const effectiveEnd = Math.max(startMs, capMs);
  const stepMs =
    count > 1
      ? Math.min(
          15 * 60_000,
          Math.floor((effectiveEnd - startMs) / (count - 1))
        )
      : 0;

  return Array.from({ length: count }, (_, idx) =>
    new Date(Math.min(effectiveEnd, startMs + idx * stepMs)).toISOString()
  );
}

export function isPeriodicPuliziaRecord(p: PuliziaRecord): boolean {
  return (
    p.frequenza === 'settimanale' ||
    p.frequenza === 'mensile' ||
    p.zona === ZONA_PULIZIE_SETTIMANALI ||
    p.zona === ZONA_PULIZIE_MENSILI
  );
}

export function isDailyZonaPuliziaRecord(
  p: PuliziaRecord,
  zona: ZonaPulizia
): boolean {
  if (isPeriodicPuliziaRecord(p)) return false;
  return p.zona === zona || p.elemento === zona;
}

export function matchesPeriodicPulizia(
  p: PuliziaRecord,
  item: PuliziaPeriodicaItem
): boolean {
  const freqMatches =
    p.zona === item.zonaTag || p.frequenza === item.frequenza;
  return freqMatches && p.elemento === item.elemento;
}

export function generateStaggeredTemperatureTimestamps(
  count: number,
  nowDate = new Date()
): string[] {
  if (count <= 0) return [];
  const nowMs = nowDate.getTime();
  const dayStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    0,
    1,
    0,
    0
  ).getTime();

  const windowStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    8,
    0,
    0,
    0
  ).getTime();

  const windowEndMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    19,
    58,
    0,
    0
  ).getTime();

  let effectiveStartMs: number;
  let effectiveEndMs: number;

  if (nowMs >= windowEndMs) {
    effectiveStartMs = windowStartMs;
    effectiveEndMs = windowEndMs;
  } else if (nowMs > windowStartMs + 120_000) {
    effectiveStartMs = windowStartMs;
    effectiveEndMs = Math.min(windowEndMs, nowMs - 60_000);
  } else {
    effectiveEndMs = Math.max(dayStartMs + 60_000, nowMs - 60_000);
    effectiveStartMs = Math.max(
      dayStartMs,
      effectiveEndMs - Math.max(1, count) * 4 * 60_000
    );
  }

  const totalSpanMs = Math.max(60_000, effectiveEndMs - effectiveStartMs);

  if (count === 1) {
    const singleMs =
      effectiveStartMs + Math.floor(Math.random() * (totalSpanMs + 1));
    return [new Date(Math.min(effectiveEndMs, singleMs)).toISOString()];
  }

  const slotSize = totalSpanMs / count;
  const timestamps: number[] = [];

  for (let i = 0; i < count; i++) {
    const slotStart = effectiveStartMs + i * slotSize;
    const jitterMin = slotSize * 0.15;
    const jitterRange = Math.max(0, slotSize * 0.7);
    const ts = Math.round(slotStart + jitterMin + Math.random() * jitterRange);
    const prev = timestamps.length > 0 ? timestamps[timestamps.length - 1] + 5_000 : effectiveStartMs;
    timestamps.push(
      Math.min(effectiveEndMs, Math.max(prev, ts))
    );
  }

  return timestamps.map((ms) => new Date(ms).toISOString());
}

export function generateStaggeredOlioTpmTimestamps(
  count: number,
  nowDate = new Date()
): string[] {
  if (count <= 0) return [];
  const nowMs = nowDate.getTime();
  const windowStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    17,
    15,
    10,
    0
  ).getTime();
  const maxEndMs = Math.max(
    new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate(),
      0,
      5,
      0,
      0
    ).getTime(),
    nowMs - 60_000
  );

  const targetEndMs = Math.min(
    maxEndMs,
    new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate(),
      18,
      20 + Math.floor(Math.random() * 25),
      Math.floor(Math.random() * 50),
      0
    ).getTime()
  );

  const gaps: number[] = [];
  let totalSpan = 0;
  for (let i = 1; i < count; i++) {
    const gapMs = (600 + Math.floor(Math.random() * 301)) * 1000; // 10-15 min
    gaps.push(gapMs);
    totalSpan += gapMs;
  }

  const startFloor = Math.min(windowStartMs, targetEndMs);
  let cursor = Math.max(startFloor, targetEndMs - totalSpan);
  const timestamps: number[] = [cursor];
  for (const gap of gaps) {
    cursor = Math.min(maxEndMs, cursor + gap);
    timestamps.push(cursor);
  }
  return timestamps.map((ms) => new Date(ms).toISOString());
}

export const TPM_BASELINE_START_DATE = '2026-12-14';

function diffCalendarDays(startYmd: string, endYmd: string): number {
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  const [ey, em, ed] = endYmd.split('-').map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return 0;
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  return Math.max(0, Math.round((endUtc - startUtc) / 86_400_000));
}

function seededDailyTpmIncrement(friggitrice: string, dateKey: string): number {
  const seedInput = `${friggitrice}::${dateKey}`;
  let hash = 2166136261;
  for (let i = 0; i < seedInput.length; i++) {
    hash ^= seedInput.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  // 9 possible half-point steps between 1.0% and 5.0%: 1.0, 1.5, 2.0, ..., 5.0
  const steps = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const idx = (hash >>> 0) % steps.length;
  return steps[idx];
}

function addDaysYmd(startYmd: string, daysToAdd: number): string {
  const [sy, sm, sd] = startYmd.split('-').map(Number);
  if (!sy || !sm || !sd) return startYmd;
  const d = new Date(Date.UTC(sy, sm - 1, sd + daysToAdd));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function calculateTpmForFryer(
  friggitrice: string,
  olioRecords: ControlloOlioRecord[],
  targetDate = new Date()
): {
  tpm: number;
  daysElapsed: number;
  cycleStartDateKey: string;
  fromCambioOlio: boolean;
} {
  const targetDateKey = getTodayDateKey(targetDate);

  let latestCambioKey: string | null = null;
  let latestCambioMs = -1;
  for (const r of olioRecords) {
    if (r.friggitrice !== friggitrice) continue;
    if (!r.tipo_operazione.toLowerCase().includes('cambio')) continue;
    const recKey = getTodayDateKey(new Date(r.created_at));
    if (recKey > targetDateKey) continue;
    const recMs = new Date(r.created_at).getTime();
    if (
      !latestCambioKey ||
      recKey > latestCambioKey ||
      (recKey === latestCambioKey && recMs > latestCambioMs)
    ) {
      latestCambioKey = recKey;
      latestCambioMs = recMs;
    }
  }

  const useCambioOlio =
    Boolean(latestCambioKey) && latestCambioKey! >= TPM_BASELINE_START_DATE;

  const cycleStartDateKey = useCambioOlio
    ? (latestCambioKey as string)
    : TPM_BASELINE_START_DATE;

  const daysElapsed = diffCalendarDays(cycleStartDateKey, targetDateKey);

  if (daysElapsed === 0) {
    return {
      tpm: 3,
      daysElapsed: 0,
      cycleStartDateKey,
      fromCambioOlio: useCambioOlio,
    };
  }

  let anchorTpm = 3;
  let anchorDateKey = cycleStartDateKey;
  let anchorMs = -1;

  for (const r of olioRecords) {
    if (r.friggitrice !== friggitrice) continue;
    if (r.valore_tpm === null || r.valore_tpm === undefined) continue;
    if (r.tipo_operazione.toLowerCase().includes('cambio')) continue;
    const recKey = getTodayDateKey(new Date(r.created_at));
    if (recKey < cycleStartDateKey || recKey >= targetDateKey) continue;
    const recMs = new Date(r.created_at).getTime();
    if (useCambioOlio && recMs <= latestCambioMs) continue;
    if (
      recKey > anchorDateKey ||
      (recKey === anchorDateKey && recMs > anchorMs)
    ) {
      anchorDateKey = recKey;
      anchorMs = recMs;
      anchorTpm = Number(r.valore_tpm);
    }
  }

  const stepDays = diffCalendarDays(anchorDateKey, targetDateKey);
  let tpm = anchorTpm;
  for (let d = 1; d <= stepDays; d++) {
    const dayKey = addDaysYmd(anchorDateKey, d);
    tpm += seededDailyTpmIncrement(friggitrice, dayKey);
  }

  tpm = Math.round(tpm * 10) / 10;

  return {
    tpm,
    daysElapsed,
    cycleStartDateKey,
    fromCambioOlio: useCambioOlio,
  };
}

export function generateRealisticTpmValue(): number {
  return 3;
}

export function generateStaggeredPulizieAfternoonTimestamps(
  count: number,
  nowDate = new Date()
): string[] {
  if (count <= 0) return [];
  const nowMs = nowDate.getTime();
  const windowStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    13,
    1,
    15,
    0
  ).getTime();
  const windowEndMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    17,
    55,
    0,
    0
  ).getTime();

  // Strictly after 13:00, strictly before 18:00, and never exceeding real current time
  const maxAllowedMs = Math.max(
    windowStartMs,
    Math.min(windowEndMs, nowMs - 30_000)
  );

  // 10-15 min staggered gaps between macro-zones
  const gaps: number[] = [];
  let totalSpan = 0;
  for (let i = 1; i < count; i++) {
    const gapMs = (600 + Math.floor(Math.random() * 301)) * 1000;
    gaps.push(gapMs);
    totalSpan += gapMs;
  }

  let anchorEndMs = maxAllowedMs;
  if (nowMs > windowEndMs) {
    // Late afternoon / evening (e.g. >= 18:00 or 23:00 fallback): place in late afternoon 17:10-17:45
    const lateAfternoonEnd = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate(),
      17,
      20 + Math.floor(Math.random() * 25),
      Math.floor(Math.random() * 50),
      0
    ).getTime();
    anchorEndMs = Math.min(maxAllowedMs, lateAfternoonEnd);
  }

  const availableSpan = Math.max(0, anchorEndMs - windowStartMs);
  const scale = totalSpan > availableSpan && totalSpan > 0 ? availableSpan / totalSpan : 1;
  const scaledSpan = totalSpan * scale;
  let cursor = Math.max(windowStartMs, anchorEndMs - scaledSpan);

  const timestamps: number[] = [cursor];
  for (const gap of gaps) {
    cursor += Math.round(gap * scale);
    timestamps.push(Math.min(maxAllowedMs, cursor));
  }

  return timestamps.map((ms) => new Date(ms).toISOString());
}

export function isBancoGastronomiaItem(item: {
  id?: string;
  nome?: string;
  tipoSoglia?: TipoSogliaTemperatura;
}): boolean {
  const nomeLower = (item.nome || '').toLowerCase();
  return (
    item.id === 'vendita-piano-gastronomia' ||
    nomeLower.includes('gastronomia') ||
    item.tipoSoglia === 'Caldo (≥ +65°C)'
  );
}

export function isAfterBancoGastronomiaStart(nowDate = new Date()): boolean {
  const h = nowDate.getHours();
  const m = nowDate.getMinutes();
  return h > 11 || (h === 11 && m >= 1);
}

export function isInBancoGastronomiaWindow(nowDate = new Date()): boolean {
  return isAfterBancoGastronomiaStart(nowDate) && nowDate.getHours() < 19;
}

export function generateRealisticTemperatureValue(
  tipoSoglia: TipoSogliaTemperatura
): number {
  if (tipoSoglia === 'Congelatore (≤ -18°C)') {
    return Math.round((-18.5 - Math.random() * 2.5) * 10) / 10;
  }
  if (tipoSoglia === 'Caldo (≥ +65°C)') {
    return Math.round((66.5 + Math.random() * 5.5) * 10) / 10;
  }
  return Math.round((1.5 + Math.random() * 2.0) * 10) / 10;
}

export function generateBancoGastronomiaTimestamp(
  nowDate = new Date()
): string {
  const nowMs = nowDate.getTime();
  const windowStartMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    11,
    1,
    10,
    0
  ).getTime();
  const windowEndMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    18,
    55,
    0,
    0
  ).getTime();

  // Strictly after 11:00, strictly before 19:00, and never exceeding current real time
  const maxAllowedMs = Math.max(
    windowStartMs,
    Math.min(windowEndMs, nowMs - 30_000)
  );
  const lunchServiceCapMs = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    13,
    30,
    0,
    0
  ).getTime();
  const preferredUpperMs = Math.min(maxAllowedMs, lunchServiceCapMs);
  const effectiveUpperMs =
    preferredUpperMs > windowStartMs + 60_000
      ? preferredUpperMs
      : maxAllowedMs;
  const span = Math.max(0, effectiveUpperMs - windowStartMs);
  const ts = windowStartMs + Math.floor(Math.random() * (span + 1));
  return new Date(ts).toISOString();
}

export function getTodayDateKey(nowDate = new Date()): string {
  return `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(nowDate.getDate()).padStart(2, '0')}`;
}

export function getYesterdayReferenceDate(nowDate = new Date()): Date {
  return new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate() - 1,
    23,
    55,
    0,
    0
  );
}

export function getYesterdayDateKey(nowDate = new Date()): string {
  return getTodayDateKey(getYesterdayReferenceDate(nowDate));
}

export function loadAttrezzatureList(): AttrezzaturaItem[] {
  try {
    const raw = localStorage.getItem(ATTREZZATURE_STORAGE_KEY);
    if (!raw) return DEFAULT_ATTREZZATURE;
    const parsed = JSON.parse(raw) as AttrezzaturaItem[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_ATTREZZATURE;
    }
    const validSoglie = new Set(ATTREZZATURE_CONFIG.map((c) => c.nome));
    const validZone = new Set(ZONE_TEMPERATURA);
    const valid = parsed.every(
      (item) =>
        item &&
        typeof item.nome === 'string' &&
        validSoglie.has(item.tipoSoglia) &&
        validZone.has(item.zonaConsigliata)
    );
    return valid ? parsed : DEFAULT_ATTREZZATURE;
  } catch {
    return DEFAULT_ATTREZZATURE;
  }
}

export function saveAttrezzatureList(items: AttrezzaturaItem[]): void {
  try {
    localStorage.setItem(ATTREZZATURE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors in private contexts
  }
}

export function loadShelfLifeItems(): ShelfLifeItem[] {
  try {
    const raw = localStorage.getItem(SHELF_LIFE_STORAGE_KEY);
    if (!raw) return DEFAULT_SHELF_LIFE_ITEMS;
    const parsed = JSON.parse(raw) as ShelfLifeItem[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return DEFAULT_SHELF_LIFE_ITEMS;
    }
    const valid = parsed.every(
      (item) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.prodotto === 'string' &&
        typeof item.reparto === 'string' &&
        typeof item.durata_label === 'string'
    );
    return valid ? parsed : DEFAULT_SHELF_LIFE_ITEMS;
  } catch {
    return DEFAULT_SHELF_LIFE_ITEMS;
  }
}

export function saveShelfLifeItems(items: ShelfLifeItem[]): void {
  try {
    localStorage.setItem(SHELF_LIFE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage errors in private contexts
  }
}

export function resetShelfLifeItems(): ShelfLifeItem[] {
  try {
    localStorage.removeItem(SHELF_LIFE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_SHELF_LIFE_ITEMS;
}

export function getSavedOperator(): string {
  try {
    return localStorage.getItem(OPERATOR_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveOperator(nome: string): void {
  try {
    const trimmed = nome.trim();
    if (trimmed) {
      localStorage.setItem(OPERATOR_STORAGE_KEY, trimmed);
    }
  } catch {
    // Ignore storage errors in private contexts
  }
}

export function getTodayBoundsISO(): { start: string; end: string } {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

export function getDayBoundsISO(dateStr: string): { start: string; end: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return getTodayBoundsISO();
  const start = new Date(y, m - 1, d, 0, 0, 0, 0);
  const end = new Date(y, m - 1, d, 23, 59, 59, 999);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

export function getMonthBoundsISO(year: number, monthZeroBased: number): {
  start: string;
  end: string;
} {
  const start = new Date(year, monthZeroBased, 1, 0, 0, 0, 0);
  const end = new Date(year, monthZeroBased + 1, 0, 23, 59, 59, 999);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

export function formatTimeIT(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString('it-IT', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateIT(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--/--/----';
  return date.toLocaleDateString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatDateTimeIT(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface SupabaseErrorInfo {
  isPermissionDenied: boolean;
  message: string;
  code?: string;
}

export function parseSupabaseError(error: unknown): SupabaseErrorInfo {
  if (!error) {
    return { isPermissionDenied: false, message: 'Errore sconosciuto' };
  }
  const err = error as { code?: string; message?: string; details?: string; hint?: string };
  const code = err.code || '';
  const msg = err.message || 'Errore di comunicazione con Supabase';
  const isPermissionDenied =
    code === '42501' ||
    msg.toLowerCase().includes('permission denied') ||
    msg.toLowerCase().includes('row-level security');

  return {
    isPermissionDenied,
    code,
    message: msg,
  };
}

export function computeExpiryDateInputValue(
  days?: number | null,
  baseDate = new Date()
): string {
  if (days === null || days === undefined || !Number.isFinite(days) || days <= 0) {
    return '';
  }
  const target = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + Math.round(days)
  );
  const yyyy = target.getFullYear();
  const mm = String(target.getMonth() + 1).padStart(2, '0');
  const dd = String(target.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatDateStringIT(value?: string | null): string {
  if (!value) return '--/--/----';
  const trimmed = value.trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    return `${ymdMatch[3]}/${ymdMatch[2]}/${ymdMatch[1]}`;
  }
  return formatDateIT(trimmed);
}

export function matchActiveIngredientLots(
  ingredienti: string[],
  lottiMateriePrime: LottoMateriaPrimaRecord[]
): IngredienteLottoAbbinato[] {
  const normalizeKey = (val: string) =>
    val
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const activeLots = [...lottiMateriePrime]
    .filter((l) => l.attivo)
    .sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

  return ingredienti.map((ing) => {
    const target = normalizeKey(ing);
    const exact = activeLots.find(
      (l) => normalizeKey(l.ingrediente) === target
    );
    const partial =
      exact ||
      activeLots.find((l) => {
        const norm = normalizeKey(l.ingrediente);
        return Boolean(target && norm && (norm.includes(target) || target.includes(norm)));
      });

    return {
      ingrediente: ing,
      lotto_fornitore: partial?.lotto_fornitore || 'NON ASSEGNATO',
      fornitore: partial?.fornitore || null,
      scadenza: partial?.scadenza || null,
      lotto_id: partial?.id ?? null,
    };
  });
}

export function generateNextCodiceLotto(
  existingCodes: string[],
  nowDate = new Date()
): string {
  const gg = String(nowDate.getDate()).padStart(2, '0');
  const mm = String(nowDate.getMonth() + 1).padStart(2, '0');
  const aa = String(nowDate.getFullYear()).slice(-2);
  const prefix = `L${gg}${mm}${aa}-`;

  let maxSeq = 0;
  for (const code of existingCodes) {
    if (typeof code === 'string' && code.startsWith(prefix)) {
      const seqPart = Number.parseInt(code.slice(prefix.length), 10);
      if (!Number.isNaN(seqPart) && seqPart > maxSeq) {
        maxSeq = seqPart;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(2, '0')}`;
}

export async function computeSha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function formatDurationLabelIT(minutes: number): string {
  const mins = Math.max(1, Math.round(minutes));
  if (mins < 60) {
    return mins === 1 ? '1 minuto' : `${mins} minuti`;
  }
  const days = Math.floor(mins / 1440);
  const remAfterDays = mins % 1440;
  const hours = Math.floor(remAfterDays / 60);
  const remMins = remAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(days === 1 ? '1 giorno' : `${days} giorni`);
  if (hours > 0) parts.push(hours === 1 ? '1 ora' : `${hours} ore`);
  if (remMins > 0) parts.push(remMins === 1 ? '1 minuto' : `${remMins} minuti`);
  return parts.join(' e ');
}

export function formatRemainingTimeIT(
  expiresAtISO: string,
  nowMs = Date.now()
): string {
  const diffMs = new Date(expiresAtISO).getTime() - nowMs;
  if (Number.isNaN(diffMs) || diffMs <= 0) return 'Scaduto';
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) {
    return `${days}g ${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export const ACCESSI_USL_SETUP_SQL = `-- Tabella pass temporanei per ispezioni USL / ASL
CREATE TABLE IF NOT EXISTS public.accessi_usl (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  token_id text NOT NULL UNIQUE,
  token_hash text NOT NULL UNIQUE,
  etichetta text,
  durata_minuti integer NOT NULL,
  scade_il timestamptz NOT NULL,
  revocato boolean NOT NULL DEFAULT false,
  operatore text
);

CREATE INDEX IF NOT EXISTS idx_accessi_usl_token_hash ON public.accessi_usl (token_hash);
CREATE INDEX IF NOT EXISTS idx_accessi_usl_scade_il ON public.accessi_usl (scade_il DESC);

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.accessi_usl TO anon, authenticated;

ALTER TABLE public.accessi_usl ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Accesso completo anon accessi_usl" ON public.accessi_usl;
CREATE POLICY "Accesso completo anon accessi_usl" ON public.accessi_usl
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);`;

export const ACCESSI_DIPENDENTI_SETUP_SQL = `-- Tabella accessi temporanei per dipendenti
CREATE TABLE IF NOT EXISTS public.accessi_dipendenti (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  token_id text NOT NULL UNIQUE,
  token_hash text NOT NULL UNIQUE,
  nome_dipendente text NOT NULL,
  ruolo text DEFAULT 'Operatore Laboratorio',
  durata_minuti integer NOT NULL,
  scade_il timestamptz NOT NULL,
  revocato boolean NOT NULL DEFAULT false,
  creato_da text
);

CREATE INDEX IF NOT EXISTS idx_accessi_dipendenti_token_hash ON public.accessi_dipendenti (token_hash);
CREATE INDEX IF NOT EXISTS idx_accessi_dipendenti_scade_il ON public.accessi_dipendenti (scade_il DESC);

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.accessi_dipendenti TO anon, authenticated;

ALTER TABLE public.accessi_dipendenti ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Accesso completo anon accessi_dipendenti" ON public.accessi_dipendenti;
CREATE POLICY "Accesso completo anon accessi_dipendenti" ON public.accessi_dipendenti
FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);`;

export const SUPABASE_SETUP_SQL = `-- Esegui questo script nell'SQL Editor di Supabase per abilitare l'accesso operativo alle tabelle HACCP e al bucket "etichette"

ALTER TABLE public.ricette_produzione ADD COLUMN IF NOT EXISTS giorni_scadenza integer;
ALTER TABLE public.lotti_prodotti_finiti ADD COLUMN IF NOT EXISTS data_scadenza date;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.temperature TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pulizie TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.abbattitore_lotti TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.controllo_olio TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.allergeni TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lotti_materie_prime TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ricette_produzione TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.lotti_prodotti_finiti TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Policy RLS permissive per il registro da tablet laboratorio (se RLS è attivo)
ALTER TABLE public.temperature ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pulizie ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.abbattitore_lotti ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.controllo_olio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allergeni ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lotti_materie_prime ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ricette_produzione ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lotti_prodotti_finiti ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'temperature',
    'pulizie',
    'abbattitore_lotti',
    'controllo_olio',
    'allergeni',
    'lotti_materie_prime',
    'ricette_produzione',
    'lotti_prodotti_finiti'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "Accesso completo anon %I" ON public.%I', tbl, tbl);
    EXECUTE format('CREATE POLICY "Accesso completo anon %I" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)', tbl, tbl);
  END LOOP;
END $$;

${ACCESSI_USL_SETUP_SQL}

${ACCESSI_DIPENDENTI_SETUP_SQL}

-- Bucket Storage "etichette"
INSERT INTO storage.buckets (id, name, public)
VALUES ('etichette', 'etichette', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Upload etichette anon" ON storage.objects;
CREATE POLICY "Upload etichette anon" ON storage.objects
FOR ALL TO anon, authenticated
USING (bucket_id = 'etichette')
WITH CHECK (bucket_id = 'etichette');`;
