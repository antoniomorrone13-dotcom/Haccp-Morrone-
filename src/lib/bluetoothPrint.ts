import {
  AbbattitoreLottoRecord,
  AllergeneProdottoRecord,
  CATEGORIE_PRODOTTI,
  CATEGORIE_SHELF_LIFE,
  ControlloOlioRecord,
  LottoProdottoFinitoRecord,
  PULIZIE_MACRO_ZONE,
  PuliziaRecord,
  RicettaProduzioneRecord,
  ShelfLifeItem,
  TemperatureRecord,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  formatDateIT,
  formatDateStringIT,
  formatDateTimeIT,
  formatTimeIT,
  isDailyZonaPuliziaRecord,
  isPeriodicPuliziaRecord,
  loadAttrezzatureList,
} from './supabase';

export type BluetoothPaperWidth = 58 | 80;
export type BluetoothProtocol = 'escpos' | 'tspl';

export interface TsplLabelSize {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  gapMm: number;
  density?: number;
  copies?: number;
}

export interface TsplPrintOptions {
  density: number; // 1..15
  copies: number; // 1..20
}

export const TSPL_LABEL_PRESETS: TsplLabelSize[] = [
  { id: '100x150', label: '100×150 mm', widthMm: 100, heightMm: 150, gapMm: 2 },
  { id: '100x100', label: '100×100 mm', widthMm: 100, heightMm: 100, gapMm: 2 },
  { id: '80x50', label: '80×50 mm', widthMm: 80, heightMm: 50, gapMm: 2 },
  { id: '60x40', label: '60×40 mm', widthMm: 60, heightMm: 40, gapMm: 2 },
  { id: '50x30', label: '50×30 mm', widthMm: 50, heightMm: 30, gapMm: 2 },
];

const PAPER_WIDTH_STORAGE_KEY = 'haccp_bt_paper_width';
const PROTOCOL_STORAGE_KEY = 'haccp_bt_protocol';
const LABEL_SIZE_STORAGE_KEY = 'haccp_bt_tspl_label_size';
const CUSTOM_LABEL_SIZE_STORAGE_KEY = 'haccp_bt_tspl_custom_size';
const TSPL_OPTIONS_STORAGE_KEY = 'haccp_bt_tspl_options';

// Common BLE GATT Service UUIDs used by ESC/POS & TSPL thermal printers (58/80mm, PL80E/Labelnize)
const PRINTER_SERVICE_UUIDS: string[] = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard BLE Printer Service
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Star / Generic ESC/POS BLE
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent UART (MTP-II, ZJ, Rongta, Xprinter, PL80E)
  '0000fff0-0000-1000-8000-00805f9b34fb', // Labelnize / Polono / LuckPrinter / generic thermal BLE
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ae00-0000-1000-8000-00805f9b34fb',
  '0000af30-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / Serial BLE
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service
  '00001101-0000-1000-8000-00805f9b34fb', // SPP fallback
];

interface BluetoothCharacteristicLike {
  uuid?: string;
  properties: {
    write: boolean;
    writeWithoutResponse: boolean;
  };
  writeValue: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
}

interface BluetoothPrimaryServiceLike {
  uuid?: string;
  getCharacteristics: () => Promise<BluetoothCharacteristicLike[]>;
}

interface BluetoothGattServerLike {
  connected: boolean;
  connect: () => Promise<BluetoothGattServerLike>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<BluetoothPrimaryServiceLike[]>;
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: BluetoothGattServerLike;
  addEventListener: (event: string, listener: () => void) => void;
}

interface BluetoothScanFilter {
  services?: string[];
  namePrefix?: string;
}

interface NavigatorWithBluetooth extends Navigator {
  bluetooth?: {
    requestDevice: (options: {
      acceptAllDevices?: boolean;
      filters?: BluetoothScanFilter[];
      optionalServices?: string[];
    }) => Promise<BluetoothDeviceLike>;
  };
}

const PRINTER_NAME_PREFIXES: string[] = [
  'PL',
  'pl',
  'Label',
  'label',
  'Polono',
  'Nelko',
  'Print',
  'print',
  'PRINTER',
  'POS',
  'MTP',
  'XP',
  'ZJ',
  'RPP',
  'PT-',
  'BP',
  'HM',
  'BT',
  'BLE',
];

const PRINTER_DEVICE_FILTERS: BluetoothScanFilter[] = [
  ...PRINTER_SERVICE_UUIDS.map((uuid) => ({ services: [uuid] })),
  ...PRINTER_NAME_PREFIXES.map((prefix) => ({ namePrefix: prefix })),
];

interface WritableChannel {
  serviceUuid: string;
  charUuid: string;
  characteristic: BluetoothCharacteristicLike;
  isKnownPrinterService: boolean;
  prefersNoResponse: boolean;
}

let cachedDevice: BluetoothDeviceLike | null = null;
let cachedCharacteristic: BluetoothCharacteristicLike | null = null;
let cachedChannels: WritableChannel[] = [];
let cachedChannelIndex = 0;
const connectionListeners = new Set<() => void>();

export function isLikelyTsplPrinter(name?: string | null): boolean {
  if (!name) return false;
  const lower = name.toLowerCase();
  return (
    lower.startsWith('pl') ||
    lower.includes('label') ||
    lower.includes('polono') ||
    lower.includes('nelko') ||
    lower.includes('hprt') ||
    lower.includes('idprt') ||
    lower.includes('tsc') ||
    lower.includes('zebra')
  );
}

export function getBluetoothChannelInfo(): {
  index: number;
  total: number;
  label: string;
} | null {
  if (cachedChannels.length === 0) return null;
  const current = cachedChannels[cachedChannelIndex];
  const shortUuid = current?.charUuid?.slice(4, 8)?.toUpperCase() || 'GATT';
  return {
    index: cachedChannelIndex + 1,
    total: cachedChannels.length,
    label: shortUuid,
  };
}

export function cycleBluetoothChannel(): {
  index: number;
  total: number;
  label: string;
} | null {
  if (cachedChannels.length <= 1) return getBluetoothChannelInfo();
  cachedChannelIndex = (cachedChannelIndex + 1) % cachedChannels.length;
  cachedCharacteristic = cachedChannels[cachedChannelIndex].characteristic;
  notifyListeners();
  return getBluetoothChannelInfo();
}

function notifyListeners() {
  connectionListeners.forEach((cb) => cb());
}

export function subscribeBluetoothState(listener: () => void): () => void {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
}

export type BluetoothAvailability =
  | 'supported'
  | 'blocked_by_policy'
  | 'unsupported';

interface DocumentWithPolicy extends Document {
  permissionsPolicy?: {
    allowsFeature?: (feature: string) => boolean;
  };
  featurePolicy?: {
    allowsFeature?: (feature: string) => boolean;
  };
}

export function getWebBluetoothAvailability(): BluetoothAvailability {
  if (typeof navigator === 'undefined') return 'unsupported';
  if (!(navigator as NavigatorWithBluetooth).bluetooth) return 'unsupported';
  if (typeof document !== 'undefined') {
    const doc = document as DocumentWithPolicy;
    const allowed =
      doc.permissionsPolicy?.allowsFeature?.('bluetooth') ??
      doc.featurePolicy?.allowsFeature?.('bluetooth');
    if (allowed === false) {
      return 'blocked_by_policy';
    }
  }
  return 'supported';
}

export function isBluetoothPolicyBlockedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  return (
    lower.includes('permissions policy') ||
    lower.includes('feature policy') ||
    lower.includes('disallowed by')
  );
}

export function isWebBluetoothSupported(): boolean {
  return getWebBluetoothAvailability() === 'supported';
}

export function getConnectedPrinterName(): string | null {
  if (!cachedDevice || !cachedDevice.gatt?.connected || !cachedCharacteristic) {
    return null;
  }
  return cachedDevice.name?.trim() || 'Stampante Bluetooth';
}

export function loadBluetoothPaperWidth(): BluetoothPaperWidth {
  try {
    const raw = localStorage.getItem(PAPER_WIDTH_STORAGE_KEY);
    return raw === '80' ? 80 : 58;
  } catch {
    return 58;
  }
}

export function saveBluetoothPaperWidth(width: BluetoothPaperWidth): void {
  try {
    localStorage.setItem(PAPER_WIDTH_STORAGE_KEY, String(width));
  } catch {
    // Ignore storage errors
  }
}

export function loadBluetoothProtocol(
  fallback: BluetoothProtocol = 'escpos'
): BluetoothProtocol {
  try {
    const raw = localStorage.getItem(PROTOCOL_STORAGE_KEY);
    if (raw === 'tspl' || raw === 'escpos') return raw;
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveBluetoothProtocol(protocol: BluetoothProtocol): void {
  try {
    localStorage.setItem(PROTOCOL_STORAGE_KEY, protocol);
  } catch {
    // Ignore storage errors
  }
}

function clampNum(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function makeCustomTsplLabelSize(
  widthMm: number,
  heightMm: number,
  gapMm: number
): TsplLabelSize {
  const w = clampNum(widthMm, 20, 120, 80);
  const h = clampNum(heightMm, 15, 250, 50);
  const g = clampNum(gapMm, 0, 10, 2);
  return {
    id: 'custom',
    label: `${w}×${h} mm`,
    widthMm: w,
    heightMm: h,
    gapMm: g,
  };
}

export function loadCustomTsplLabelSize(): TsplLabelSize {
  try {
    const raw = localStorage.getItem(CUSTOM_LABEL_SIZE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TsplLabelSize>;
      return makeCustomTsplLabelSize(
        Number(parsed.widthMm ?? 80),
        Number(parsed.heightMm ?? 50),
        Number(parsed.gapMm ?? 2)
      );
    }
  } catch {
    // Ignore storage errors
  }
  return makeCustomTsplLabelSize(80, 50, 2);
}

export function saveCustomTsplLabelSize(size: TsplLabelSize): void {
  try {
    localStorage.setItem(
      CUSTOM_LABEL_SIZE_STORAGE_KEY,
      JSON.stringify({
        widthMm: size.widthMm,
        heightMm: size.heightMm,
        gapMm: size.gapMm,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export function loadTsplLabelSize(): TsplLabelSize {
  try {
    const raw = localStorage.getItem(LABEL_SIZE_STORAGE_KEY);
    if (raw === 'custom') return loadCustomTsplLabelSize();
    const found = TSPL_LABEL_PRESETS.find((p) => p.id === raw);
    if (found) return found;
  } catch {
    // Ignore storage errors
  }
  return TSPL_LABEL_PRESETS[2]; // 80×50 mm default
}

export function saveTsplLabelSize(sizeId: string): void {
  try {
    localStorage.setItem(LABEL_SIZE_STORAGE_KEY, sizeId);
  } catch {
    // Ignore storage errors
  }
}

export function loadTsplPrintOptions(): TsplPrintOptions {
  try {
    const raw = localStorage.getItem(TSPL_OPTIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TsplPrintOptions>;
      return {
        density: clampNum(Number(parsed.density ?? 8), 1, 15, 8),
        copies: clampNum(Number(parsed.copies ?? 1), 1, 20, 1),
      };
    }
  } catch {
    // Ignore storage errors
  }
  return { density: 8, copies: 1 };
}

export function saveTsplPrintOptions(options: TsplPrintOptions): void {
  try {
    localStorage.setItem(
      TSPL_OPTIONS_STORAGE_KEY,
      JSON.stringify({
        density: clampNum(options.density, 1, 15, 8),
        copies: clampNum(options.copies, 1, 20, 1),
      })
    );
  } catch {
    // Ignore storage errors
  }
}

async function discoverWritableChannels(
  server: BluetoothGattServerLike
): Promise<WritableChannel[]> {
  const services = await server.getPrimaryServices();
  const knownLower = new Set(PRINTER_SERVICE_UUIDS.map((u) => u.toLowerCase()));
  const channels: WritableChannel[] = [];

  for (const service of services) {
    const serviceUuid = (service.uuid || '').toLowerCase();
    const isKnown = knownLower.has(serviceUuid);
    try {
      const characteristics = await service.getCharacteristics();
      for (const ch of characteristics) {
        if (ch.properties.writeWithoutResponse || ch.properties.write) {
          channels.push({
            serviceUuid,
            charUuid: (ch.uuid || '').toLowerCase(),
            characteristic: ch,
            isKnownPrinterService: isKnown,
            prefersNoResponse: Boolean(ch.properties.writeWithoutResponse),
          });
        }
      }
    } catch {
      // Skip services whose characteristics are unreadable
    }
  }

  // Prioritize known thermal printer services, then writeWithoutResponse
  channels.sort((a, b) => {
    if (a.isKnownPrinterService !== b.isKnownPrinterService) {
      return a.isKnownPrinterService ? -1 : 1;
    }
    if (a.prefersNoResponse !== b.prefersNoResponse) {
      return a.prefersNoResponse ? -1 : 1;
    }
    return 0;
  });

  return channels;
}

export async function connectBluetoothPrinter(
  forceNewDevice = false,
  showAllDevices = false
): Promise<{ name: string }> {
  const nav = navigator as NavigatorWithBluetooth;
  if (!nav.bluetooth) {
    throw new Error(
      'Web Bluetooth non è supportato da questo browser. Su Android usa Chrome o Edge; su iPhone/iPad usa "Stampa di Sistema" o "Scarica PDF".'
    );
  }

  if (!forceNewDevice && cachedDevice?.gatt?.connected && cachedCharacteristic) {
    return { name: cachedDevice.name?.trim() || 'Stampante Bluetooth' };
  }

  if (forceNewDevice) {
    disconnectBluetoothPrinter();
  }

  // Reuse already-selected device if still paired and just disconnected
  let device = !forceNewDevice ? cachedDevice : null;
  if (!device) {
    device = await nav.bluetooth.requestDevice(
      showAllDevices
        ? {
            acceptAllDevices: true,
            optionalServices: PRINTER_SERVICE_UUIDS,
          }
        : {
            filters: PRINTER_DEVICE_FILTERS,
            optionalServices: PRINTER_SERVICE_UUIDS,
          }
    );
    device.addEventListener('gattserverdisconnected', () => {
      cachedCharacteristic = null;
      cachedChannels = [];
      cachedChannelIndex = 0;
      notifyListeners();
    });
    cachedDevice = device;
  }

  if (!device.gatt) {
    throw new Error('La stampante selezionata non supporta la connessione GATT BLE.');
  }

  const server = device.gatt.connected
    ? device.gatt
    : await device.gatt.connect();

  const channels = await discoverWritableChannels(server);
  if (channels.length === 0) {
    try {
      server.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    cachedDevice = null;
    cachedCharacteristic = null;
    cachedChannels = [];
    cachedChannelIndex = 0;
    notifyListeners();
    throw new Error(
      'Nessun canale di stampa compatibile trovato su questo dispositivo. Assicurati di selezionare una stampante termica BLE.'
    );
  }

  cachedChannels = channels;
  cachedChannelIndex = 0;
  cachedCharacteristic = channels[0].characteristic;
  notifyListeners();
  return { name: device.name?.trim() || 'Stampante Bluetooth' };
}

export function disconnectBluetoothPrinter(): void {
  try {
    if (cachedDevice?.gatt?.connected) {
      cachedDevice.gatt.disconnect();
    }
  } catch {
    // Ignore disconnect errors
  }
  cachedDevice = null;
  cachedCharacteristic = null;
  cachedChannels = [];
  cachedChannelIndex = 0;
  notifyListeners();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function printEscPosBluetooth(
  data: Uint8Array,
  options?: {
    forceNewDevice?: boolean;
    showAllDevices?: boolean;
    onProgress?: (percent: number) => void;
  }
): Promise<{ printerName: string }> {
  const { name } = await connectBluetoothPrinter(
    options?.forceNewDevice,
    options?.showAllDevices
  );
  const ch = cachedCharacteristic;
  if (!ch) {
    throw new Error('Stampante Bluetooth non connessa.');
  }

  const writeChunk = async (chunk: Uint8Array) => {
    // Copy into an exact-sized ArrayBuffer to satisfy strict BufferSource types
    const buf = new Uint8Array(chunk.byteLength);
    buf.set(chunk);
    if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) {
      await ch.writeValueWithoutResponse(buf);
    } else {
      await ch.writeValue(buf);
    }
  };

  let chunkSize = 60;
  let offset = 0;

  while (offset < data.length) {
    const end = Math.min(data.length, offset + chunkSize);
    const slice = data.subarray(offset, end);
    try {
      await writeChunk(slice);
      offset = end;
      if (options?.onProgress) {
        options.onProgress(Math.round((offset / data.length) * 100));
      }
      if (offset < data.length) {
        await delay(35);
      }
    } catch (err) {
      // Retry once with smaller 20-byte MTU-safe packets
      if (chunkSize > 20) {
        chunkSize = 20;
        continue;
      }
      throw err instanceof Error
        ? new Error(`Errore durante l'invio alla stampante: ${err.message}`)
        : new Error("Errore durante l'invio dei dati alla stampante Bluetooth.");
    }
  }

  return { printerName: name };
}

/**
 * Transliterates Italian / Unicode symbols to clean printable ASCII
 * so every ESC/POS printer prints readable output regardless of codepage.
 */
function toAsciiSafe(input: string): string {
  return String(input || '')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u00b7/g, '-')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00b0C/g, ' C')
    .replace(/\u00b0/g, ' ')
    .replace(/[\u00e0\u00e1\u00e2\u00e3\u00e4]/g, 'a')
    .replace(/[\u00c0\u00c1\u00c2\u00c3\u00c4]/g, 'A')
    .replace(/[\u00e8\u00e9\u00ea\u00eb]/g, 'e')
    .replace(/[\u00c8\u00c9\u00ca\u00cb]/g, 'E')
    .replace(/[\u00ec\u00ed\u00ee\u00ef]/g, 'i')
    .replace(/[\u00cc\u00cd\u00ce\u00cf]/g, 'I')
    .replace(/[\u00f2\u00f3\u00f4\u00f5\u00f6]/g, 'o')
    .replace(/[\u00d2\u00d3\u00d4\u00d5\u00d6]/g, 'O')
    .replace(/[\u00f9\u00fa\u00fb\u00fc]/g, 'u')
    .replace(/[\u00d9\u00da\u00db\u00dc]/g, 'U')
    .replace(/\u00e7/g, 'c')
    .replace(/\u00c7/g, 'C')
    .replace(/\u20ac/g, 'EUR')
    .replace(/[^\x20-\x7e\n]/g, '');
}

function wrapText(text: string, width: number): string[] {
  const clean = toAsciiSafe(text).trim();
  if (!clean) return [''];
  const paragraphs = clean.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      if (word.length > width) {
        if (current) {
          lines.push(current);
          current = '';
        }
        let pos = 0;
        while (pos < word.length) {
          lines.push(word.slice(pos, pos + width));
          pos += width;
        }
        continue;
      }
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= width) {
        current += ` ${word}`;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }

  return lines;
}

class EscPosBuilder {
  private readonly bytes: number[] = [];
  readonly cols: number;

  constructor(paperWidth: BluetoothPaperWidth) {
    this.cols = paperWidth === 80 ? 48 : 32;
    // Initialize printer (ESC @)
    this.bytes.push(0x1b, 0x40);
  }

  private pushAscii(text: string) {
    const safe = toAsciiSafe(text);
    for (let i = 0; i < safe.length; i++) {
      this.bytes.push(safe.charCodeAt(i));
    }
  }

  align(mode: 'left' | 'center' | 'right'): this {
    const n = mode === 'center' ? 1 : mode === 'right' ? 2 : 0;
    this.bytes.push(0x1b, 0x61, n);
    return this;
  }

  bold(on: boolean): this {
    this.bytes.push(0x1b, 0x45, on ? 1 : 0);
    return this;
  }

  size(mode: 'normal' | 'tall' | 'large'): this {
    const n = mode === 'large' ? 0x11 : mode === 'tall' ? 0x01 : 0x00;
    this.bytes.push(0x1d, 0x21, n);
    return this;
  }

  line(text = ''): this {
    this.pushAscii(text);
    this.bytes.push(0x0a);
    return this;
  }

  wrapped(text: string): this {
    for (const l of wrapText(text, this.cols)) {
      this.line(l);
    }
    return this;
  }

  pair(left: string, right: string): this {
    const l = toAsciiSafe(left).trim();
    const r = toAsciiSafe(right).trim();
    if (l.length + r.length + 1 <= this.cols) {
      const gap = ' '.repeat(this.cols - l.length - r.length);
      this.line(`${l}${gap}${r}`);
    } else {
      this.wrapped(l);
      this.align('right').wrapped(r).align('left');
    }
    return this;
  }

  rule(char: '-' | '=' = '-'): this {
    this.line(char.repeat(this.cols));
    return this;
  }

  feed(lines = 1): this {
    for (let i = 0; i < lines; i++) {
      this.bytes.push(0x0a);
    }
    return this;
  }

  header(eyebrow?: string): this {
    this.align('center');
    if (eyebrow) {
      this.line(eyebrow.toUpperCase());
    }
    this.bold(true).line('PANIFICIO MORRONE COSIMO').bold(false);
    this.line('Via delle Sirene sn');
    this.line('74020 Torricella (TA)');
    this.line('P.I. 03071610731');
    this.line('C.F. MRRCSM77S02E882Q');
    this.align('left');
    this.rule('=');
    return this;
  }

  cut(): this {
    this.feed(4);
    // Partial cut (GS V 66 0) — safely ignored by printers without auto-cutter
    this.bytes.push(0x1d, 0x56, 0x42, 0x00);
    return this;
  }

  build(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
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

function formatIngredientsForLabel(
  ingredienti: string[],
  allergeni: string[]
): string {
  return ingredienti
    .map((ing) => {
      const lower = ing.toLowerCase();
      const hasAllergen = allergeni.some((alg) => {
        const lowerAlg = alg.toLowerCase();
        if (lower.includes(lowerAlg)) return true;
        const keywords = ALLERGEN_SYNONYMS[lowerAlg];
        return keywords ? keywords.some((kw) => lower.includes(kw)) : false;
      });
      return hasAllergen ? ing.toUpperCase() : ing;
    })
    .join(', ');
}

export function buildEtichettaEscPos(
  params: {
    nomeProdotto: string;
    ingredienti: string[];
    allergeni: string[];
    dataScadenza?: string | null;
    codiceLotto: string;
  },
  paperWidth: BluetoothPaperWidth
): Uint8Array {
  const b = new EscPosBuilder(paperWidth);
  b.header();

  b.align('center');
  b.bold(true).size('tall');
  b.wrapped(params.nomeProdotto.toUpperCase());
  b.size('normal').bold(false);
  b.align('left');
  b.rule('-');

  b.bold(true).line('INGREDIENTI:').bold(false);
  const ingText = formatIngredientsForLabel(
    params.ingredienti,
    params.allergeni
  );
  b.wrapped(ingText || '-');

  if (params.allergeni.length > 0) {
    b.feed(1);
    b.bold(true);
    b.wrapped(
      `ALLERGENI: ${params.allergeni.map((a) => a.toUpperCase()).join(', ')}`
    );
    b.bold(false);
  }

  b.rule('-');
  b.bold(true).line('DA CONSUMARSI ENTRO / SCAD.:').bold(false);
  b.bold(true).size('tall');
  b.line(params.dataScadenza ? formatDateStringIT(params.dataScadenza) : '-');
  b.size('normal').bold(false);
  b.feed(1);
  b.pair('CODICE LOTTO:', params.codiceLotto);
  b.cut();
  return b.build();
}

export function buildDailyReportEscPos(
  params: {
    dateLabel: string;
    temperatures: TemperatureRecord[];
    pulizie: PuliziaRecord[];
    olio: ControlloOlioRecord[];
    abbattitoreLotti: AbbattitoreLottoRecord[];
    lottiProdottiFiniti: LottoProdottoFinitoRecord[];
  },
  paperWidth: BluetoothPaperWidth
): Uint8Array {
  const b = new EscPosBuilder(paperWidth);
  b.header('Report Giornaliero HACCP');

  b.pair('Data:', params.dateLabel);
  b.pair('Stampa:', formatDateIT(new Date().toISOString()));
  b.rule('-');

  const attrezzature = loadAttrezzatureList();
  const okCount = params.temperatures.filter((t) => t.conforme).length;
  const anomCount = params.temperatures.length - okCount;
  const dailyZonesDone = PULIZIE_MACRO_ZONE.filter((z) =>
    params.pulizie.some((p) => isDailyZonaPuliziaRecord(p, z.zona))
  ).length;

  b.bold(true).line('RIEPILOGO').bold(false);
  b.pair(
    'Temp. rilevate:',
    `${params.temperatures.length}/${attrezzature.length}`
  );
  b.pair('Conformi / Anomalie:', `${okCount} / ${anomCount}`);
  b.pair('Pulizie aree:', `${dailyZonesDone}/${PULIZIE_MACRO_ZONE.length}`);
  b.pair('Controlli olio:', `${params.olio.length}`);
  if (params.abbattitoreLotti.length > 0) {
    b.pair('Abbatt./Lotti:', `${params.abbattitoreLotti.length}`);
  }
  if (params.lottiProdottiFiniti.length > 0) {
    b.pair('Lotti prod. fin.:', `${params.lottiProdottiFiniti.length}`);
  }

  // 1. Temperature
  b.rule('-');
  b.bold(true).line('1. TEMPERATURE').bold(false);
  if (params.temperatures.length === 0) {
    b.line('Nessuna rilevazione.');
  } else {
    for (const t of params.temperatures) {
      const valStr = `${t.valore > 0 ? `+${t.valore}` : t.valore} C`;
      b.pair(
        `${formatTimeIT(t.created_at)} ${t.attrezzatura}`,
        `${valStr} ${t.conforme ? 'OK' : 'NO'}`
      );
      if (!t.conforme && t.azione_correttiva) {
        b.wrapped(`  Az.corr: ${t.azione_correttiva}`);
      }
    }
  }

  // 2. Pulizie
  b.rule('-');
  b.bold(true).line('2. PULIZIE E SANIFICAZIONE').bold(false);
  if (params.pulizie.length === 0) {
    b.line('Nessuna pulizia registrata.');
  } else {
    for (const p of params.pulizie) {
      const tag = isPeriodicPuliziaRecord(p)
        ? p.frequenza === 'mensile' || p.zona === ZONA_PULIZIE_MENSILI
          ? '[M]'
          : '[S]'
        : '[G]';
      b.wrapped(`${formatTimeIT(p.created_at)} ${tag} ${p.zona}`);
      if (p.elemento && p.elemento !== p.zona) {
        b.wrapped(`  ${p.elemento}`);
      }
    }
  }

  // 3. Olio
  b.rule('-');
  b.bold(true).line('3. CONTROLLO OLIO FRITTURA').bold(false);
  if (params.olio.length === 0) {
    b.line('Nessun controllo olio.');
  } else {
    for (const o of params.olio) {
      const tpm =
        o.valore_tpm !== null && o.valore_tpm !== undefined
          ? `${o.valore_tpm}%`
          : '';
      b.pair(
        `${formatTimeIT(o.created_at)} ${o.tipo_operazione.toLowerCase().includes('cambio') ? 'CAMBIO' : 'TPM'}`,
        `${tpm} ${o.conforme ? 'OK' : 'ESAUSTO'}`.trim()
      );
      b.wrapped(`  ${o.friggitrice}`);
    }
  }

  // 4. Abbattitore & Lotti
  if (params.abbattitoreLotti.length > 0) {
    b.rule('-');
    b.bold(true).line('4. ABBATTITORE & LOTTI MP').bold(false);
    for (const a of params.abbattitoreLotti) {
      b.wrapped(`${formatTimeIT(a.created_at)} ${a.prodotto}`);
      b.wrapped(`  ${a.dettagli}`);
    }
  }

  // 5. Lotti Prodotti Finiti
  if (params.lottiProdottiFiniti.length > 0) {
    b.rule('-');
    b.bold(true).line('5. LOTTI PRODOTTI FINITI').bold(false);
    for (const pf of params.lottiProdottiFiniti) {
      b.pair(pf.codice_lotto, pf.data_scadenza ? formatDateStringIT(pf.data_scadenza) : '');
      b.wrapped(`  ${pf.nome_prodotto}`);
    }
  }

  b.rule('=');
  b.feed(1);
  b.line('Firma Responsabile HACCP:');
  b.feed(2);
  b.line('_'.repeat(Math.min(b.cols, 28)));
  b.cut();
  return b.build();
}

export function buildMonthlyAslEscPos(
  params: {
    monthLabel: string;
    year: number;
    temperatures: TemperatureRecord[];
    pulizie: PuliziaRecord[];
    olio: ControlloOlioRecord[];
  },
  paperWidth: BluetoothPaperWidth
): Uint8Array {
  const b = new EscPosBuilder(paperWidth);
  b.header('Riepilogo Mensile ASL');
  b.pair('Periodo:', `${params.monthLabel} ${params.year}`);
  b.pair('Data stampa:', formatDateIT(new Date().toISOString()));
  b.rule('-');

  const anomalies = params.temperatures.filter((t) => !t.conforme).length;
  const ok = params.temperatures.length - anomalies;

  b.bold(true).line('TOTALI MESE').bold(false);
  b.pair('Controlli T° totali:', `${params.temperatures.length}`);
  b.pair('T° Conformi:', `${ok}`);
  b.pair('Anomalie T°:', `${anomalies}`);
  b.pair('Pulizie eseguite:', `${params.pulizie.length}`);
  b.pair('Controlli olio:', `${params.olio.length}`);

  const oilChanges = params.olio.filter((o) =>
    o.tipo_operazione.toLowerCase().includes('cambio')
  );
  b.pair('Cambi olio completi:', `${oilChanges.length}`);

  if (oilChanges.length > 0) {
    b.rule('-');
    b.bold(true).line('CAMBI OLIO DEL MESE').bold(false);
    for (const c of oilChanges) {
      b.wrapped(`${formatDateTimeIT(c.created_at)} - ${c.friggitrice}`);
    }
  }

  const periodiche = params.pulizie.filter((p) => isPeriodicPuliziaRecord(p));
  if (periodiche.length > 0) {
    b.rule('-');
    b.bold(true).line(`PULIZIE PERIODICHE (${periodiche.length})`).bold(false);
    for (const p of periodiche.slice(0, 40)) {
      const freq =
        p.frequenza === 'mensile' || p.zona === ZONA_PULIZIE_MENSILI
          ? 'M'
          : 'S';
      b.wrapped(`[${freq}] ${formatDateIT(p.created_at)} ${p.elemento}`);
    }
    if (periodiche.length > 40) {
      b.line(`...altre ${periodiche.length - 40} voci nel PDF`);
    }
  }

  if (anomalies > 0) {
    b.rule('-');
    b.bold(true).line('ANOMALIE TEMPERATURA').bold(false);
    for (const t of params.temperatures.filter((x) => !x.conforme)) {
      b.wrapped(
        `${formatDateTimeIT(t.created_at)} ${t.attrezzatura}: ${t.valore} C`
      );
      if (t.azione_correttiva) {
        b.wrapped(`  Az.corr: ${t.azione_correttiva}`);
      }
    }
  }

  b.rule('-');
  b.wrapped(
    'Nota: per il dettaglio riga per riga di tutto il mese scarica il PDF mensile ASL.'
  );
  b.rule('=');
  b.feed(1);
  b.line('Firma Responsabile HACCP:');
  b.feed(2);
  b.line('_'.repeat(Math.min(b.cols, 28)));
  b.cut();
  return b.build();
}

export function buildLibroAllergeniEscPos(
  allergeni: AllergeneProdottoRecord[],
  paperWidth: BluetoothPaperWidth
): Uint8Array {
  const b = new EscPosBuilder(paperWidth);
  b.header('Libro Allergeni UE 1169/2011');
  b.pair('Aggiornato al:', formatDateIT(new Date().toISOString()));
  b.rule('-');

  for (const cat of CATEGORIE_PRODOTTI) {
    const items = allergeni.filter((a) => a.categoria === cat);
    if (items.length === 0) continue;
    b.bold(true).line(cat.toUpperCase()).bold(false);
    b.rule('-');
    for (const item of items) {
      b.bold(true).wrapped(item.prodotto).bold(false);
      const alg =
        item.lista_allergeni && item.lista_allergeni.length > 0
          ? item.lista_allergeni.join(', ')
          : 'Nessun allergene dichiarato';
      b.wrapped(`  ${alg}`);
    }
    b.feed(1);
  }

  b.rule('=');
  b.cut();
  return b.build();
}

export function buildShelfLifeEscPos(
  items: ShelfLifeItem[],
  ricette: RicettaProduzioneRecord[],
  paperWidth: BluetoothPaperWidth
): Uint8Array {
  const b = new EscPosBuilder(paperWidth);
  b.header('Tabelle Shelf Life HACCP');
  b.pair('Data stampa:', formatDateIT(new Date().toISOString()));
  b.rule('-');

  for (const cat of CATEGORIE_SHELF_LIFE) {
    const group = items.filter((i) => i.reparto === cat);
    if (group.length === 0) continue;
    b.bold(true).line(cat.toUpperCase()).bold(false);
    for (const item of group) {
      b.bold(true).wrapped(item.prodotto).bold(false);
      b.wrapped(`  ${item.durata_label} (${item.temperatura_target})`);
    }
    b.rule('-');
  }

  if (ricette.length > 0) {
    b.bold(true).line('RICETTE & SCADENZE').bold(false);
    for (const r of ricette) {
      const label = r.giorni_scadenza ? `${r.giorni_scadenza} gg` : '-';
      b.pair(r.nome_ricetta, label);
    }
  }

  b.rule('=');
  b.cut();
  return b.build();
}

export function buildGenericTextEscPos(
  title: string,
  bodyText: string,
  paperWidth: BluetoothPaperWidth
): Uint8Array {
  const b = new EscPosBuilder(paperWidth);
  b.header(title);
  b.wrapped(bodyText);
  b.rule('=');
  b.cut();
  return b.build();
}

function escapeTsplText(input: string): string {
  return toAsciiSafe(input).replace(/"/g, "'").replace(/\r?\n/g, ' ').trim();
}

function encodeAsciiBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[i] = code >= 0x0a && code <= 0x7e ? code : 0x20;
  }
  return out;
}

/**
 * Generates native TSPL2 commands (203 DPI / 8 dots per mm) for thermal label
 * printers such as Labelnize / Polono PL80E.
 */
export function buildEtichettaTspl(
  params: {
    nomeProdotto: string;
    ingredienti: string[];
    allergeni: string[];
    dataScadenza?: string | null;
    codiceLotto: string;
  },
  labelSize: TsplLabelSize
): Uint8Array {
  const dpm = 8; // 203 DPI
  const widthDots = Math.round(labelSize.widthMm * dpm);
  const heightDots = Math.round(labelSize.heightMm * dpm);
  const isCompact = labelSize.heightMm <= 45;
  const margin = isCompact ? 16 : 24;
  const innerWidth = widthDots - margin * 2;
  const cmds: string[] = [];

  const density = clampNum(labelSize.density ?? 8, 1, 15, 8);
  const copies = clampNum(labelSize.copies ?? 1, 1, 20, 1);
  cmds.push(`SIZE ${labelSize.widthMm} mm,${labelSize.heightMm} mm`);
  cmds.push(`GAP ${labelSize.gapMm} mm,0 mm`);
  cmds.push(`DENSITY ${density}`);
  cmds.push('DIRECTION 1');
  cmds.push('REFERENCE 0,0');
  cmds.push('CLS');

  let y = isCompact ? 14 : 20;

  // Header
  const headerFont = labelSize.widthMm >= 75 ? '2' : '1';
  const headerCharW = headerFont === '2' ? 12 : 8;
  const headerLineH = headerFont === '2' ? 24 : 16;
  const titleText = 'PANIFICIO MORRONE COSIMO';
  const titleX = Math.max(
    margin,
    Math.round((widthDots - titleText.length * headerCharW) / 2)
  );
  cmds.push(`TEXT ${titleX},${y},"${headerFont}",0,1,1,"${titleText}"`);
  y += headerLineH;

  if (!isCompact) {
    const addr = 'Via delle Sirene sn - Torricella (TA)';
    const addrX = Math.max(margin, Math.round((widthDots - addr.length * 8) / 2));
    cmds.push(`TEXT ${addrX},${y},"1",0,1,1,"${addr}"`);
    y += 16;
    const tax = 'P.I. 03071610731 - C.F. MRRCSM77S02E882Q';
    const taxX = Math.max(margin, Math.round((widthDots - tax.length * 8) / 2));
    cmds.push(`TEXT ${taxX},${y},"1",0,1,1,"${tax}"`);
    y += 18;
  }

  cmds.push(`BAR ${margin},${y},${innerWidth},2`);
  y += isCompact ? 10 : 16;

  // Product Name
  const prodFont = labelSize.widthMm >= 80 && labelSize.heightMm >= 80 ? '4' : labelSize.widthMm >= 60 ? '3' : '2';
  const prodCharW = prodFont === '4' ? 24 : prodFont === '3' ? 16 : 12;
  const prodLineH = prodFont === '4' ? 38 : prodFont === '3' ? 28 : 22;
  const prodCols = Math.max(8, Math.floor(innerWidth / prodCharW));
  const prodLines = wrapText(params.nomeProdotto.toUpperCase(), prodCols);
  for (const line of prodLines.slice(0, isCompact ? 2 : 3)) {
    cmds.push(
      `TEXT ${margin},${y},"${prodFont}",0,1,1,"${escapeTsplText(line)}"`
    );
    y += prodLineH;
  }
  y += isCompact ? 4 : 8;

  // Reserve bottom footer height
  const footerHeight = isCompact ? 62 : 96;
  const bodyMaxY = Math.max(y + 18, heightDots - footerHeight);

  // Ingredients
  const bodyFont = labelSize.widthMm >= 80 && labelSize.heightMm >= 80 ? '2' : '1';
  const bodyCharW = bodyFont === '2' ? 12 : 8;
  const bodyLineH = bodyFont === '2' ? 22 : 15;
  const bodyCols = Math.max(12, Math.floor(innerWidth / bodyCharW));

  if (y + bodyLineH <= bodyMaxY) {
    cmds.push(
      `TEXT ${margin},${y},"${bodyFont}",0,1,1,"INGREDIENTI:"`
    );
    y += bodyLineH;
  }
  const ingText = formatIngredientsForLabel(
    params.ingredienti,
    params.allergeni
  );
  for (const line of wrapText(ingText || '-', bodyCols)) {
    if (y + bodyLineH > bodyMaxY - (params.allergeni.length > 0 ? bodyLineH : 0)) {
      break;
    }
    cmds.push(
      `TEXT ${margin},${y},"${bodyFont}",0,1,1,"${escapeTsplText(line)}"`
    );
    y += bodyLineH;
  }

  // Allergens
  if (params.allergeni.length > 0 && y + bodyLineH <= bodyMaxY) {
    y += isCompact ? 2 : 6;
    const algStr = `ALLERGENI: ${params.allergeni.map((a) => a.toUpperCase()).join(', ')}`;
    for (const line of wrapText(algStr, bodyCols)) {
      if (y + bodyLineH > bodyMaxY) break;
      cmds.push(
        `TEXT ${margin},${y},"${bodyFont}",0,1,1,"${escapeTsplText(line)}"`
      );
      y += bodyLineH;
    }
  }

  // Footer
  const footerTop = Math.max(y + 4, heightDots - footerHeight);
  cmds.push(`BAR ${margin},${footerTop},${innerWidth},2`);
  const labelY = footerTop + (isCompact ? 8 : 14);
  const valY = labelY + (isCompact ? 16 : 24);
  const scadText = params.dataScadenza
    ? formatDateStringIT(params.dataScadenza)
    : '-';
  const lottoText = escapeTsplText(params.codiceLotto);
  const valFont = labelSize.widthMm >= 75 ? '3' : '2';
  const valCharW = valFont === '3' ? 16 : 12;

  cmds.push(`TEXT ${margin},${labelY},"1",0,1,1,"SCADENZA:"`);
  const rightHeader = 'LOTTO';
  cmds.push(
    `TEXT ${Math.max(margin, widthDots - margin - rightHeader.length * 8)},${labelY},"1",0,1,1,"${rightHeader}"`
  );
  cmds.push(`TEXT ${margin},${valY},"${valFont}",0,1,1,"${escapeTsplText(scadText)}"`);
  cmds.push(
    `TEXT ${Math.max(margin, widthDots - margin - lottoText.length * valCharW)},${valY},"${valFont}",0,1,1,"${lottoText}"`
  );

  const labelCopies = clampNum(labelSize.copies ?? 1, 1, 20, 1);
  cmds.push(`PRINT ${labelCopies},1`);
  return encodeAsciiBytes(`${cmds.join('\r\n')}\r\n`);
}

export function buildGenericTextTspl(
  title: string,
  bodyText: string,
  labelSize: TsplLabelSize
): Uint8Array {
  const dpm = 8;
  const widthDots = Math.round(labelSize.widthMm * dpm);
  const heightDots = Math.round(labelSize.heightMm * dpm);
  const margin = 20;
  const innerWidth = widthDots - margin * 2;
  const font = labelSize.widthMm >= 80 ? '2' : '1';
  const charW = font === '2' ? 12 : 8;
  const lineH = font === '2' ? 22 : 15;
  const cols = Math.max(12, Math.floor(innerWidth / charW));

  const headerY = 18;
  const bodyStartY = headerY + lineH + 14;
  const usableLines = wrapText(bodyText, cols);
  const maxLinesPerPage = Math.max(
    4,
    Math.floor((heightDots - 16 - bodyStartY) / lineH)
  );
  const maxPages = 10;
  const pageCount = Math.min(
    maxPages,
    Math.max(1, Math.ceil(usableLines.length / maxLinesPerPage))
  );

  const density = clampNum(labelSize.density ?? 8, 1, 15, 8);
  const copies = clampNum(labelSize.copies ?? 1, 1, 20, 1);

  const allCmds: string[] = [];
  for (let p = 0; p < pageCount; p++) {
    const startIdx = p * maxLinesPerPage;
    const chunk = usableLines.slice(startIdx, startIdx + maxLinesPerPage);
    allCmds.push(`SIZE ${labelSize.widthMm} mm,${labelSize.heightMm} mm`);
    allCmds.push(`GAP ${labelSize.gapMm} mm,0 mm`);
    allCmds.push(`DENSITY ${density}`);
    allCmds.push('DIRECTION 1');
    allCmds.push('REFERENCE 0,0');
    allCmds.push('CLS');

    let py = headerY;
    const headerSuffix = pageCount > 1 ? ` (${p + 1}/${pageCount})` : '';
    const headerTxt = escapeTsplText(
      `${title.toUpperCase()}${headerSuffix}`.slice(0, cols)
    );
    allCmds.push(`TEXT ${margin},${py},"${font}",0,1,1,"${headerTxt}"`);
    py += lineH + 4;
    allCmds.push(`BAR ${margin},${py},${innerWidth},2`);
    py += 10;

    for (const line of chunk) {
      allCmds.push(
        `TEXT ${margin},${py},"${font}",0,1,1,"${escapeTsplText(line)}"`
      );
      py += lineH;
    }

    allCmds.push(`PRINT ${copies},1`);
  }

  return encodeAsciiBytes(`${allCmds.join('\r\n')}\r\n`);
}

export function buildTestLabelTspl(labelSize: TsplLabelSize): Uint8Array {
  const dpm = 8;
  const widthDots = Math.round(labelSize.widthMm * dpm);
  const margin = 20;
  const innerWidth = Math.max(80, widthDots - margin * 2);
  const font = labelSize.widthMm >= 75 ? '3' : '2';
  const lineH = font === '3' ? 30 : 22;
  const density = clampNum(labelSize.density ?? 8, 1, 15, 8);
  const copies = clampNum(labelSize.copies ?? 1, 1, 20, 1);

  const cmds: string[] = [
    `SIZE ${labelSize.widthMm} mm,${labelSize.heightMm} mm`,
    `GAP ${labelSize.gapMm} mm,0 mm`,
    `DENSITY ${density}`,
    'DIRECTION 1',
    'REFERENCE 0,0',
    'CLS',
    `TEXT ${margin},24,"${font}",0,1,1,"PANIFICIO MORRONE"`,
    `BAR ${margin},${24 + lineH + 4},${innerWidth},2`,
    `TEXT ${margin},${24 + lineH + 16},"2",0,1,1,"TEST STAMPANTE TSPL OK"`,
    `TEXT ${margin},${24 + lineH + 44},"2",0,1,1,"FORMATO: ${labelSize.widthMm}x${labelSize.heightMm} mm"`,
    `TEXT ${margin},${24 + lineH + 72},"1",0,1,1,"DATA: ${formatDateIT(new Date().toISOString())}"`,
    `PRINT ${copies},1`,
  ];
  return encodeAsciiBytes(`${cmds.join('\r\n')}\r\n`);
}

// --- RAWBT & CAB EOS1 (JSCRIPT) SUPPORT ---

export type RawBtProtocol = 'cab_jscript' | 'tspl' | 'escpos';

const RAWBT_PROTOCOL_KEY = 'haccp_rawbt_protocol_v1';

export function loadRawBtProtocol(
  fallback: RawBtProtocol = 'cab_jscript'
): RawBtProtocol {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(RAWBT_PROTOCOL_KEY);
    if (raw === 'cab_jscript' || raw === 'tspl' || raw === 'escpos') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function saveRawBtProtocol(protocol: RawBtProtocol): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RAWBT_PROTOCOL_KEY, protocol);
  } catch {
    // ignore storage errors
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function buildRawBtIntentUrl(bytes: Uint8Array): string {
  const b64 = bytesToBase64(bytes);
  return `intent:base64,${b64}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}

export function buildRawBtDirectUrl(bytes: Uint8Array): string {
  const b64 = bytesToBase64(bytes);
  return `rawbt:base64,${b64}`;
}

function escapeCabText(value: string): string {
  return toAsciiSafe(value)
    .replace(/;/g, ',')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function mapDensityToCabParams(density?: number): {
  speed: number;
  heat: number;
} {
  const d = clampNum(density ?? 12, 1, 15, 12);
  if (d <= 5) return { speed: 100, heat: 0 }; // Chiara
  if (d <= 8) return { speed: 75, heat: 5 }; // Media
  if (d <= 12) return { speed: 50, heat: 9 }; // Scura
  return { speed: 50, heat: 10 }; // Max
}

function estimateCabCharsPerMm(pt: number): number {
  // Swiss 721 average char width is ~0.52 * em height (1 pt = 0.3528 mm)
  const mmPerChar = Math.max(0.9, pt * 0.3528 * 0.54);
  return 1 / mmPerChar;
}

export function buildEtichettaCabJscript(
  params: {
    nomeProdotto: string;
    ingredienti: string[];
    allergeni: string[];
    dataScadenza?: string | null;
    codiceLotto: string;
  },
  labelSize: TsplLabelSize
): Uint8Array {
  const w = Math.round(clampNum(labelSize.widthMm, 20, 120, 80));
  const h = Math.round(clampNum(labelSize.heightMm, 15, 250, 50));
  const gap = Math.round(clampNum(labelSize.gapMm, 0, 10, 2));
  const feed = h + gap;
  const copies = Math.round(clampNum(labelSize.copies ?? 1, 1, 20, 1));

  const margin = w <= 50 ? 2 : 3;
  const innerW = Math.max(14, w - margin * 2);
  const isCompact = h <= 42;
  const scale = Math.min(w / 80, h / 50);

  const cabParams = mapDensityToCabParams(labelSize.density);
  const cmds: string[] = [
    'm m',
    'J',
    `H ${cabParams.speed},${cabParams.heat}`,
    `S l1;0,0,${h},${feed},${w}`,
  ];

  // Header
  const headerPt = Math.max(6, Math.min(11, Math.round(8 * scale)));
  const headerLineH = headerPt * 0.3528 * 1.25;
  let y = margin + headerLineH;

  const headerText = 'PANIFICIO MORRONE COSIMO';
  const headerWidthEst = headerText.length / estimateCabCharsPerMm(headerPt);
  const headerX = Math.max(margin, (w - headerWidthEst) / 2);
  cmds.push(
    `T ${headerX.toFixed(1)},${y.toFixed(1)},0,5,pt${headerPt};${escapeCabText(headerText)}`
  );

  if (!isCompact) {
    const subPt = Math.max(5, Math.min(8, Math.round(6 * scale)));
    const subLineH = subPt * 0.3528 * 1.25;
    y += subLineH;
    const addr = 'Via delle Sirene sn - 74020 Torricella (TA)';
    const addrX = Math.max(
      margin,
      (w - addr.length / estimateCabCharsPerMm(subPt)) / 2
    );
    cmds.push(
      `T ${addrX.toFixed(1)},${y.toFixed(1)},0,3,pt${subPt};${escapeCabText(addr)}`
    );
    y += subLineH;
    const tax = 'P.I. 03071610731 - C.F. MRRCSM77S02E882Q';
    const taxX = Math.max(
      margin,
      (w - tax.length / estimateCabCharsPerMm(subPt)) / 2
    );
    cmds.push(
      `T ${taxX.toFixed(1)},${y.toFixed(1)},0,3,pt${subPt};${escapeCabText(tax)}`
    );
  }

  y += isCompact ? 1.5 : 2;
  cmds.push(`G ${margin},${y.toFixed(1)},0;L:${innerW.toFixed(1)},0.3`);

  // Product Name
  const titlePt = Math.max(8, Math.min(16, Math.round(12 * scale)));
  const titleLineH = titlePt * 0.3528 * 1.25;
  const titleCols = Math.max(
    8,
    Math.floor(innerW * estimateCabCharsPerMm(titlePt))
  );
  y += titleLineH + (isCompact ? 0.5 : 1);
  const titleLines = wrapText(params.nomeProdotto.toUpperCase(), titleCols);
  for (const line of titleLines.slice(0, isCompact ? 2 : 3)) {
    cmds.push(
      `T ${margin},${y.toFixed(1)},0,5,pt${titlePt};${escapeCabText(line)}`
    );
    y += titleLineH;
  }

  // Reserve footer space
  const footerH = isCompact ? 8.5 : Math.min(17, 12 * scale);
  const footerLineY = Math.max(y + 1, h - margin - footerH);

  // Ingredients & Allergens
  const bodyPt = Math.max(5.5, Math.min(10, Math.round(7.5 * scale)));
  const bodyLineH = bodyPt * 0.3528 * 1.3;
  const bodyCols = Math.max(
    12,
    Math.floor(innerW * estimateCabCharsPerMm(bodyPt))
  );
  y += 0.5;
  if (y + bodyLineH <= footerLineY) {
    cmds.push(
      `T ${margin},${y.toFixed(1)},0,5,pt${bodyPt};INGREDIENTI:`
    );
    y += bodyLineH;
  }

  const ingText = formatIngredientsForLabel(
    params.ingredienti,
    params.allergeni
  );
  const reserveAlg = params.allergeni.length > 0 ? bodyLineH * 1.2 : 0;
  for (const line of wrapText(ingText || '-', bodyCols)) {
    if (y + bodyLineH > footerLineY - reserveAlg) break;
    cmds.push(
      `T ${margin},${y.toFixed(1)},0,3,pt${bodyPt};${escapeCabText(line)}`
    );
    y += bodyLineH;
  }

  if (params.allergeni.length > 0 && y + bodyLineH <= footerLineY) {
    y += 0.6;
    const algStr = `ALLERGENI: ${params.allergeni
      .map((a) => a.toUpperCase())
      .join(', ')}`;
    for (const line of wrapText(algStr, bodyCols)) {
      if (y + bodyLineH > footerLineY) break;
      cmds.push(
        `T ${margin},${y.toFixed(1)},0,5,pt${bodyPt};${escapeCabText(line)}`
      );
      y += bodyLineH;
    }
  }

  // Footer
  cmds.push(`G ${margin},${footerLineY.toFixed(1)},0;L:${innerW.toFixed(1)},0.3`);
  const lblPt = Math.max(5, Math.min(8, Math.round(5.5 * scale)));
  const valPt = Math.max(7, Math.min(13, Math.round(9.5 * scale)));
  const lblY = footerLineY + lblPt * 0.3528 * 1.3 + 0.6;
  const valY = h - margin - 0.5;

  const scadText = params.dataScadenza
    ? formatDateStringIT(params.dataScadenza)
    : '-';
  const lottoText = escapeCabText(params.codiceLotto);
  const rightLbl = 'LOTTO:';
  const rightLblX = Math.max(
    margin,
    w - margin - rightLbl.length / estimateCabCharsPerMm(lblPt)
  );
  const rightValX = Math.max(
    margin,
    w - margin - lottoText.length / estimateCabCharsPerMm(valPt)
  );

  cmds.push(`T ${margin},${lblY.toFixed(1)},0,3,pt${lblPt};SCADENZA:`);
  cmds.push(`T ${rightLblX.toFixed(1)},${lblY.toFixed(1)},0,3,pt${lblPt};${rightLbl}`);
  cmds.push(`T ${margin},${valY.toFixed(1)},0,5,pt${valPt};${escapeCabText(scadText)}`);
  cmds.push(`T ${rightValX.toFixed(1)},${valY.toFixed(1)},0,5,pt${valPt};${lottoText}`);

  cmds.push(`A ${copies}`);
  return encodeAsciiBytes(`${cmds.join('\r\n')}\r\n`);
}

export function buildGenericTextCabJscript(
  title: string,
  bodyText: string,
  labelSize: TsplLabelSize
): Uint8Array {
  const w = Math.round(clampNum(labelSize.widthMm, 20, 120, 80));
  const h = Math.round(clampNum(labelSize.heightMm, 15, 250, 50));
  const gap = Math.round(clampNum(labelSize.gapMm, 0, 10, 2));
  const feed = h + gap;
  const copies = Math.round(clampNum(labelSize.copies ?? 1, 1, 20, 1));

  const margin = w <= 50 ? 2 : 3;
  const innerW = Math.max(14, w - margin * 2);
  const fontPt = w >= 80 ? 8 : 6;
  const lineH = fontPt * 0.3528 * 1.35;
  const cols = Math.max(12, Math.floor(innerW * estimateCabCharsPerMm(fontPt)));

  const headerY = margin + lineH;
  const bodyStartY = headerY + lineH + 1.5;
  const usableLines = wrapText(bodyText, cols);
  const maxLinesPerPage = Math.max(
    4,
    Math.floor((h - margin - bodyStartY) / lineH)
  );
  const maxPages = 10;
  const pageCount = Math.min(
    maxPages,
    Math.max(1, Math.ceil(usableLines.length / maxLinesPerPage))
  );

  const allCmds: string[] = [];
  for (let p = 0; p < pageCount; p++) {
    const chunk = usableLines.slice(
      p * maxLinesPerPage,
      (p + 1) * maxLinesPerPage
    );
    const cabParams = mapDensityToCabParams(labelSize.density);
    allCmds.push('m m');
    allCmds.push('J');
    allCmds.push(`H ${cabParams.speed},${cabParams.heat}`);
    allCmds.push(`S l1;0,0,${h},${feed},${w}`);

    const suffix = pageCount > 1 ? ` (${p + 1}/${pageCount})` : '';
    const hdr = escapeCabText(`${title.toUpperCase()}${suffix}`.slice(0, cols));
    allCmds.push(`T ${margin},${headerY.toFixed(1)},0,5,pt${fontPt};${hdr}`);
    allCmds.push(
      `G ${margin},${(headerY + 1.2).toFixed(1)},0;L:${innerW.toFixed(1)},0.3`
    );

    let py = bodyStartY;
    for (const line of chunk) {
      allCmds.push(
        `T ${margin},${py.toFixed(1)},0,3,pt${fontPt};${escapeCabText(line)}`
      );
      py += lineH;
    }
    allCmds.push(`A ${copies}`);
  }

  return encodeAsciiBytes(`${allCmds.join('\r\n')}\r\n`);
}

export function buildTestLabelCabJscript(
  labelSize: TsplLabelSize
): Uint8Array {
  const w = Math.round(clampNum(labelSize.widthMm, 20, 120, 80));
  const h = Math.round(clampNum(labelSize.heightMm, 15, 250, 50));
  const gap = Math.round(clampNum(labelSize.gapMm, 0, 10, 2));
  const feed = h + gap;
  const copies = Math.round(clampNum(labelSize.copies ?? 1, 1, 20, 1));

  const margin = w <= 50 ? 2 : 3;

  const cabParams = mapDensityToCabParams(labelSize.density);
  const cmds: string[] = [
    'm m',
    'J',
    `H ${cabParams.speed},${cabParams.heat}`,
    `S l1;0,0,${h},${feed},${w}`,
    `T ${margin},10,0,5,pt10;PANIFICIO MORRONE`,
    `T ${margin},18,0,3,pt8;TEST CAB EOS1 OK`,
    `T ${margin},25,0,3,pt7;FORMATO: ${w}x${h} mm`,
    `A ${copies}`,
  ];
  return encodeAsciiBytes(`${cmds.join('\r\n')}\r\n`);
}

export function buildMinimalTestCabJscript(
  labelSize: TsplLabelSize
): Uint8Array {
  const w = Math.round(clampNum(labelSize.widthMm, 20, 120, 80));
  const h = Math.round(clampNum(labelSize.heightMm, 15, 250, 50));
  const gap = Math.round(clampNum(labelSize.gapMm, 0, 10, 2));
  const feed = h + gap;
  const cmds = [
    'm m',
    'J',
    `S l1;0,0,${h},${feed},${w}`,
    'T 5,15,0,3,pt10;TEST OK',
    'A 1',
  ];
  return encodeAsciiBytes(`${cmds.join('\r\n')}\r\n`);
}

