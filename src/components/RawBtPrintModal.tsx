import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Printer,
  RefreshCw,
  Tag,
  Usb,
  X,
} from 'lucide-react';
import {
  BluetoothPaperWidth,
  CAB_LABEL_PRESETS,
  CabLabelExtras,
  CabLabelPreviewData,
  RawBtProtocol,
  TSPL_LABEL_PRESETS,
  TsplLabelSize,
  TsplPrintOptions,
  buildCabHeaderLine2,
  buildMinimalTestCabJscript,
  buildRawBtDirectUrl,
  buildRawBtIntentUrl,
  buildTestLabelCabJscript,
  buildTestLabelTspl,
  getCabLayoutOffsets,
  loadBluetoothPaperWidth,
  loadCabCustomLabelSize,
  loadCabHeaderPhone,
  loadCabLabelSize,
  loadCustomTsplLabelSize,
  loadRawBtProtocol,
  loadTsplLabelSize,
  loadTsplPrintOptions,
  makeCustomTsplLabelSize,
  saveBluetoothPaperWidth,
  saveCabCustomLabelSize,
  saveCabHeaderPhone,
  saveCabLabelSize,
  saveCustomTsplLabelSize,
  saveRawBtProtocol,
  saveTsplLabelSize,
  saveTsplPrintOptions,
} from '../lib/bluetoothPrint';
import { formatDateStringIT } from '../lib/supabase';
import { TsplLabelPreview } from './TsplLabelPreview';
import {
  UsbAvailability,
  disconnectUsbPrinter,
  getConnectedUsbPrinterName,
  getWebUsbAvailability,
  isUsbPolicyBlockedError,
  printRawUsb,
} from '../lib/usbPrint';

interface RawBtPrintModalProps {
  open: boolean;
  documentLabel?: string;
  labelPreviewData?: CabLabelPreviewData;
  onClose: () => void;
  onBuildCabJscript: (
    labelSize: TsplLabelSize,
    extras?: Partial<CabLabelExtras>
  ) => Uint8Array;
  onBuildTspl: (labelSize: TsplLabelSize) => Uint8Array;
  onBuildEscPos: (paperWidth: BluetoothPaperWidth) => Uint8Array;
  onFallbackSystemPrint?: () => void;
}

export function RawBtPrintModal({
  open,
  documentLabel,
  labelPreviewData,
  onClose,
  onBuildCabJscript,
  onBuildTspl,
  onBuildEscPos,
  onFallbackSystemPrint,
}: RawBtPrintModalProps) {
  const [protocol, setProtocol] = useState<RawBtProtocol>(() =>
    loadRawBtProtocol('cab_jscript')
  );
  const [paperWidth, setPaperWidth] = useState<BluetoothPaperWidth>(() =>
    loadBluetoothPaperWidth()
  );
  const [tsplLabelSize, setTsplLabelSize] = useState<TsplLabelSize>(() =>
    loadTsplLabelSize()
  );
  const [cabLabelSize, setCabLabelSize] = useState<TsplLabelSize>(() =>
    loadCabLabelSize()
  );
  const [tsplCustomDraft, setTsplCustomDraft] = useState<{
    width: string;
    height: string;
    gap: string;
  }>(() => {
    const c = loadCustomTsplLabelSize();
    return {
      width: String(c.widthMm),
      height: String(c.heightMm),
      gap: String(c.gapMm),
    };
  });
  const [cabCustomDraft, setCabCustomDraft] = useState<{
    width: string;
    height: string;
    gap: string;
  }>(() => {
    const c = loadCabCustomLabelSize();
    return {
      width: String(c.widthMm),
      height: String(c.heightMm),
      gap: String(c.gapMm),
    };
  });
  const [printOptions, setPrintOptions] = useState<TsplPrintOptions>(() =>
    loadTsplPrintOptions()
  );
  const [cabTelefono, setCabTelefono] = useState<string>(() =>
    loadCabHeaderPhone()
  );
  const [cabPeso, setCabPeso] = useState<string>('');
  const [cabPrezzo, setCabPrezzo] = useState<string>('');
  const [tsplIncludeHeader, setTsplIncludeHeader] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [usbAvailability, setUsbAvailability] = useState<UsbAvailability>(() =>
    getWebUsbAvailability()
  );
  const [usbPrinterName, setUsbPrinterName] = useState<string | null>(() =>
    getConnectedUsbPrinterName()
  );
  const [usbPrinting, setUsbPrinting] = useState(false);
  const [usbStatus, setUsbStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setProtocol(loadRawBtProtocol('cab_jscript'));
      setTsplLabelSize(loadTsplLabelSize());
      setCabLabelSize(loadCabLabelSize());
      setPrintOptions(loadTsplPrintOptions());
      setPaperWidth(loadBluetoothPaperWidth());
      setCabTelefono(loadCabHeaderPhone());
      setCabPeso('');
      setCabPrezzo('');
      setTsplIncludeHeader(false);
      setCopiedCmd(false);
      setUsbAvailability(getWebUsbAvailability());
      setUsbPrinterName(getConnectedUsbPrinterName());
      setUsbStatus(null);
    }
  }, [open]);

  const isCab = protocol === 'cab_jscript';
  const activePresets = isCab ? CAB_LABEL_PRESETS : TSPL_LABEL_PRESETS;
  const activeLabelSize = isCab ? cabLabelSize : tsplLabelSize;
  const activeCustomDraft = isCab ? cabCustomDraft : tsplCustomDraft;

  const effectiveLabelSize = useMemo<TsplLabelSize>(() => {
    const base =
      activeLabelSize.id === 'custom'
        ? makeCustomTsplLabelSize(
            Number(activeCustomDraft.width),
            Number(activeCustomDraft.height),
            Number(activeCustomDraft.gap)
          )
        : activeLabelSize;
    return {
      ...base,
      density: printOptions.density,
      copies: printOptions.copies,
      includeHeader: isCab ? true : tsplIncludeHeader,
    };
  }, [activeLabelSize, activeCustomDraft, printOptions, isCab, tsplIncludeHeader]);

  const cabExtras = useMemo<CabLabelExtras>(
    () => ({
      telefono: cabTelefono,
      peso: cabPeso,
      prezzo: cabPrezzo,
    }),
    [cabTelefono, cabPeso, cabPrezzo]
  );

  const cabOffsets = useMemo(
    () => getCabLayoutOffsets(effectiveLabelSize.heightMm, cabExtras),
    [effectiveLabelSize.heightMm, cabExtras]
  );

  const cabHeaderLine2 = useMemo(
    () => buildCabHeaderLine2(cabTelefono),
    [cabTelefono]
  );

  const {
    rawBytes,
    cabTestBytes,
    minimalTestBytes,
    intentUrl,
    directUrl,
    testIntentUrl,
    rawPayloadText,
  } = useMemo(() => {
    if (!open) {
      return {
        rawBytes: new Uint8Array(),
        cabTestBytes: new Uint8Array(),
        minimalTestBytes: new Uint8Array(),
        intentUrl: '#',
        directUrl: '#',
        testIntentUrl: '#',
        rawPayloadText: '',
      };
    }
    try {
      const payload =
        protocol === 'cab_jscript'
          ? onBuildCabJscript(effectiveLabelSize, cabExtras)
          : protocol === 'tspl'
          ? onBuildTspl(effectiveLabelSize)
          : onBuildEscPos(paperWidth);
      const testBytes =
        protocol === 'tspl'
          ? buildTestLabelTspl(effectiveLabelSize)
          : buildTestLabelCabJscript(effectiveLabelSize, cabExtras);
      const minTestBytes = buildMinimalTestCabJscript(effectiveLabelSize);
      const rawText =
        protocol === 'escpos'
          ? ''
          : new TextDecoder('ascii').decode(payload);
      return {
        rawBytes: payload,
        cabTestBytes: testBytes,
        minimalTestBytes: minTestBytes,
        intentUrl:
          protocol === 'cab_jscript' ? '#' : buildRawBtIntentUrl(payload),
        directUrl:
          protocol === 'cab_jscript' ? '#' : buildRawBtDirectUrl(payload),
        testIntentUrl:
          protocol === 'cab_jscript' ? '#' : buildRawBtIntentUrl(testBytes),
        rawPayloadText: rawText,
      };
    } catch {
      return {
        rawBytes: new Uint8Array(),
        cabTestBytes: new Uint8Array(),
        minimalTestBytes: new Uint8Array(),
        intentUrl: '#',
        directUrl: '#',
        testIntentUrl: '#',
        rawPayloadText: '',
      };
    }
  }, [
    open,
    protocol,
    effectiveLabelSize,
    cabExtras,
    paperWidth,
    onBuildCabJscript,
    onBuildTspl,
    onBuildEscPos,
  ]);

  if (!open) return null;

  const handleProtocolChange = (next: RawBtProtocol) => {
    setProtocol(next);
    saveRawBtProtocol(next);
  };

  const handleLabelSizeChange = (next: TsplLabelSize) => {
    if (isCab) {
      setCabLabelSize(next);
      saveCabLabelSize(next.id);
    } else {
      setTsplLabelSize(next);
      saveTsplLabelSize(next.id);
    }
  };

  const handleSelectCustomSize = () => {
    const custom = makeCustomTsplLabelSize(
      Number(activeCustomDraft.width),
      Number(activeCustomDraft.height),
      Number(activeCustomDraft.gap)
    );
    if (isCab) {
      setCabLabelSize(custom);
      saveCabCustomLabelSize(custom);
      saveCabLabelSize('custom');
    } else {
      setTsplLabelSize(custom);
      saveCustomTsplLabelSize(custom);
      saveTsplLabelSize('custom');
    }
  };

  const updateCustomDraft = (
    field: 'width' | 'height' | 'gap',
    value: string
  ) => {
    const cleaned = value.replace(/[^0-9]/g, '').slice(0, 3);
    const nextDraft = { ...activeCustomDraft, [field]: cleaned };
    if (isCab) {
      setCabCustomDraft(nextDraft);
    } else {
      setTsplCustomDraft(nextDraft);
    }
    const parsedW = Number(nextDraft.width);
    const parsedH = Number(nextDraft.height);
    const parsedG = Number(nextDraft.gap);
    if (parsedW >= 20 && parsedH >= 15) {
      const updated = makeCustomTsplLabelSize(
        parsedW,
        parsedH,
        nextDraft.gap === '' ? 2 : parsedG
      );
      if (isCab) {
        setCabLabelSize(updated);
        saveCabCustomLabelSize(updated);
        saveCabLabelSize('custom');
      } else {
        setTsplLabelSize(updated);
        saveCustomTsplLabelSize(updated);
        saveTsplLabelSize('custom');
      }
    }
  };

  const commitCustomDraft = () => {
    const committed = makeCustomTsplLabelSize(
      Number(activeCustomDraft.width),
      Number(activeCustomDraft.height),
      Number(activeCustomDraft.gap)
    );
    const draftStr = {
      width: String(committed.widthMm),
      height: String(committed.heightMm),
      gap: String(committed.gapMm),
    };
    if (isCab) {
      setCabCustomDraft(draftStr);
      setCabLabelSize(committed);
      saveCabCustomLabelSize(committed);
      saveCabLabelSize('custom');
    } else {
      setTsplCustomDraft(draftStr);
      setTsplLabelSize(committed);
      saveCustomTsplLabelSize(committed);
      saveTsplLabelSize('custom');
    }
  };

  const updatePrintOptions = (patch: Partial<TsplPrintOptions>) => {
    const next: TsplPrintOptions = {
      density: Math.max(1, Math.min(15, patch.density ?? printOptions.density)),
      copies: Math.max(1, Math.min(20, patch.copies ?? printOptions.copies)),
    };
    setPrintOptions(next);
    saveTsplPrintOptions(next);
  };

  const handlePhoneChange = (value: string) => {
    setCabTelefono(value);
    saveCabHeaderPhone(value);
  };

  const protocolLabel =
    protocol === 'cab_jscript'
      ? 'cab EOS1 (JScript)'
      : protocol === 'tspl'
      ? 'TSPL'
      : 'ESC/POS';

  const handleDirectUsbPrint = async (
    bytes: Uint8Array,
    label: string,
    forceNewDevice = false
  ) => {
    setUsbPrinting(true);
    setUsbStatus(null);
    try {
      const res = await printRawUsb(bytes, { forceNewDevice });
      setUsbPrinterName(res.printerName);
      setUsbStatus({
        type: 'success',
        text: `${label} inviato direttamente via USB a "${res.printerName}" (${res.bytesWritten} byte).`,
      });
    } catch (err) {
      if (isUsbPolicyBlockedError(err)) {
        setUsbAvailability('blocked_by_policy');
        setUsbStatus(null);
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Errore durante la stampa USB diretta.';
      if (msg.toLowerCase().includes('no device selected')) {
        setUsbStatus({
          type: 'error',
          text: 'Selezione stampante USB annullata.',
        });
      } else {
        setUsbStatus({
          type: 'error',
          text: msg,
        });
      }
    } finally {
      setUsbPrinting(false);
    }
  };

  const handleDisconnectUsb = async () => {
    await disconnectUsbPrinter();
    setUsbPrinterName(null);
    setUsbStatus(null);
  };

  const topBlankPct =
    effectiveLabelSize.heightMm > 0
      ? (cabOffsets.topOffsetMm / effectiveLabelSize.heightMm) * 100
      : 0;
  const bottomBarPct =
    effectiveLabelSize.heightMm > 0
      ? (cabOffsets.bottomBarMm / effectiveLabelSize.heightMm) * 100
      : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isCab ? 'Stampa cab EOS1 USB' : 'Stampa con RawBT'}
      className="no-print fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="sticky top-0 z-10 bg-white px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0F294A]">
              <Printer className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900">
                {isCab ? 'Stampa cab EOS1 (USB)' : 'Stampa con RawBT'}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {documentLabel ||
                  (isCab ? 'Connessione USB diretta (JScript)' : 'Stampante termica')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra stampa"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Printer Language Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Stampante / linguaggio
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'cab_jscript', label: 'cab EOS1', sub: 'USB · JScript' },
                  { id: 'tspl', label: 'PL80E', sub: 'TSPL' },
                  { id: 'escpos', label: 'Scontrini', sub: 'ESC/POS' },
                ] as const
              ).map((item) => {
                const active = protocol === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleProtocolChange(item.id)}
                    className={`min-h-[48px] rounded-xl px-2 py-2 text-xs font-bold border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                    <span
                      className={`block text-[10px] font-medium ${
                        active ? 'text-blue-100' : 'text-slate-500'
                      }`}
                    >
                      {item.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Label Format Selector (cab EOS1 or TSPL) */}
          {protocol !== 'escpos' ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Formato etichetta ({effectiveLabelSize.widthMm}×
                  {effectiveLabelSize.heightMm} mm)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {activePresets.map((preset) => {
                    const active = activeLabelSize.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleLabelSizeChange(preset)}
                        className={`min-h-[42px] rounded-xl px-2 py-2 text-xs font-bold border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                            : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {preset.widthMm}×{preset.heightMm}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={handleSelectCustomSize}
                    className={`min-h-[42px] rounded-xl px-2 py-2 text-xs font-bold border transition-all cursor-pointer ${
                      activeLabelSize.id === 'custom'
                        ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    Personalizzato
                  </button>
                </div>
              </div>

              {activeLabelSize.id === 'custom' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="rawbt-custom-width"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Largh. (mm)
                    </label>
                    <input
                      id="rawbt-custom-width"
                      type="text"
                      inputMode="numeric"
                      value={activeCustomDraft.width}
                      onChange={(e) => updateCustomDraft('width', e.target.value)}
                      onBlur={commitCustomDraft}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 text-center"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="rawbt-custom-height"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Altezza (mm)
                    </label>
                    <input
                      id="rawbt-custom-height"
                      type="text"
                      inputMode="numeric"
                      value={activeCustomDraft.height}
                      onChange={(e) =>
                        updateCustomDraft('height', e.target.value)
                      }
                      onBlur={commitCustomDraft}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 text-center"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="rawbt-custom-gap"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Gap (mm)
                    </label>
                    <input
                      id="rawbt-custom-gap"
                      type="text"
                      inputMode="numeric"
                      value={activeCustomDraft.gap}
                      onChange={(e) => updateCustomDraft('gap', e.target.value)}
                      onBlur={commitCustomDraft}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 text-center"
                    />
                  </div>
                </div>
              )}

              {/* cab EOS1 specific fields: Peso, Prezzo, Telefono intestazione */}
              {isCab && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="cab-peso"
                        className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1"
                      >
                        Peso (opzionale)
                      </label>
                      <input
                        id="cab-peso"
                        type="text"
                        placeholder="es. 500 g"
                        value={cabPeso}
                        onChange={(e) => setCabPeso(e.target.value)}
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/15"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="cab-prezzo"
                        className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1"
                      >
                        Prezzo (opzionale)
                      </label>
                      <input
                        id="cab-prezzo"
                        type="text"
                        placeholder="es. € 4,50"
                        value={cabPrezzo}
                        onChange={(e) => setCabPrezzo(e.target.value)}
                        className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/15"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="cab-telefono"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-600 mb-1"
                    >
                      Telefono intestazione (salvato automaticamente)
                    </label>
                    <input
                      id="cab-telefono"
                      type="tel"
                      placeholder="es. 099 1234567"
                      value={cabTelefono}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/15"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Copie
                  </span>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      disabled={printOptions.copies <= 1}
                      onClick={() =>
                        updatePrintOptions({ copies: printOptions.copies - 1 })
                      }
                      aria-label="Diminuisci copie"
                      className="h-9 w-9 rounded-lg border border-slate-300 bg-white text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {printOptions.copies}
                    </span>
                    <button
                      type="button"
                      disabled={printOptions.copies >= 20}
                      onClick={() =>
                        updatePrintOptions({ copies: printOptions.copies + 1 })
                      }
                      aria-label="Aumenta copie"
                      className="h-9 w-9 rounded-lg border border-slate-300 bg-white text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Intensità stampa
                  </span>
                  <div className="grid grid-cols-4 gap-1">
                    {(
                      [
                        { label: 'Chiara', value: 5 },
                        { label: 'Media', value: 8 },
                        { label: 'Scura', value: 12 },
                        { label: 'Max', value: 15 },
                      ] as const
                    ).map((opt) => {
                      const active = printOptions.density === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            updatePrintOptions({ density: opt.value })
                          }
                          className={`h-9 rounded-lg text-[10px] font-bold border cursor-pointer transition-all ${
                            active
                              ? 'bg-[#0F294A] border-[#0F294A] text-white'
                              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Live true-to-scale print preview for cab EOS1 */}
              {isCab && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Anteprima di stampa ({effectiveLabelSize.widthMm}×
                      {effectiveLabelSize.heightMm} mm)
                    </span>
                    <span className="text-[10px] font-semibold text-slate-500">
                      {cabOffsets.topOffsetMm > 0
                        ? `Offset ${cabOffsets.topOffsetMm / 10} cm · `
                        : ''}
                      {cabOffsets.bottomBarMm > 0
                        ? `Bordo nero ${cabOffsets.bottomBarMm / 10} cm`
                        : ''}
                    </span>
                  </div>

                  <div className="rounded-xl bg-slate-100 border border-slate-200 p-3 flex justify-center">
                    <div
                      className="relative w-full max-w-[300px] bg-white border-2 border-slate-400 shadow-sm overflow-hidden flex flex-col text-black"
                      style={{
                        aspectRatio: `${effectiveLabelSize.widthMm} / ${effectiveLabelSize.heightMm}`,
                      }}
                    >
                      {/* Top blank offset zone (8 cm on 105x150) */}
                      {topBlankPct > 0 && (
                        <div
                          className="w-full shrink-0 border-b border-dashed border-slate-300 bg-slate-50/80 flex items-center justify-center px-2 text-center"
                          style={{ height: `${topBlankPct}%` }}
                        >
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Spazio vuoto superiore ({cabOffsets.topOffsetMm / 10}{' '}
                            cm)
                          </span>
                        </div>
                      )}

                      {/* Printable body */}
                      <div className="flex-1 min-h-0 px-2.5 py-1.5 flex flex-col justify-between overflow-hidden">
                        {/* Top block: 2-line Header + Centered Product Name + Ingredients */}
                        <div className="space-y-1 min-h-0 overflow-hidden">
                          <div className="text-center border-b border-black pb-1">
                            <p className="text-[13px] font-extrabold leading-tight tracking-wide uppercase">
                              PANIFICIO MORRONE COSIMO
                            </p>
                            <p className="text-[8.5px] font-semibold leading-tight text-slate-900 break-words">
                              {cabHeaderLine2}
                            </p>
                          </div>

                          <p className="text-center text-[15px] font-extrabold uppercase leading-tight pt-0.5 line-clamp-2">
                            {labelPreviewData?.nomeProdotto ||
                              documentLabel ||
                              'NOME PRODOTTO'}
                          </p>

                          {labelPreviewData && (
                            <div className="text-[8.5px] leading-snug text-slate-950 space-y-0.5 overflow-hidden">
                              <p className="line-clamp-3">
                                <span className="font-extrabold">INGREDIENTI: </span>
                                {labelPreviewData.ingredienti.length > 0
                                  ? labelPreviewData.ingredienti.join(', ')
                                  : '—'}
                              </p>
                              {labelPreviewData.allergeni.length > 0 && (
                                <p className="font-extrabold uppercase line-clamp-2">
                                  ALLERGENI:{' '}
                                  {labelPreviewData.allergeni
                                    .map((a) => a.toUpperCase())
                                    .join(', ')}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Bottom block: optional Peso/Prezzo + Footer Scadenza (left) / Lotto (right) */}
                        <div className="shrink-0 space-y-1 pt-0.5">
                          {(cabPeso.trim() || cabPrezzo.trim()) && (
                            <div className="flex items-baseline justify-between gap-2 text-[11px] font-extrabold">
                              <span className="truncate">
                                {cabPeso.trim() ? `PESO: ${cabPeso.trim()}` : ''}
                              </span>
                              <span className="truncate text-right">
                                {cabPrezzo.trim()
                                  ? `PREZZO: ${cabPrezzo.trim()}`
                                  : ''}
                              </span>
                            </div>
                          )}

                          <div className="border-t border-black pt-1 flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <span className="block text-[7.5px] font-bold uppercase text-slate-800 leading-none">
                                SCADENZA:
                              </span>
                              <span className="block text-[12.5px] font-extrabold font-mono-tabular leading-tight">
                                {labelPreviewData?.dataScadenza
                                  ? formatDateStringIT(
                                      labelPreviewData.dataScadenza
                                    )
                                  : '—'}
                              </span>
                            </div>
                            <div className="min-w-0 text-right">
                              <span className="block text-[7.5px] font-bold uppercase text-slate-800 leading-none">
                                LOTTO:
                              </span>
                              <span className="block text-[12.5px] font-extrabold font-mono-tabular leading-tight truncate">
                                {labelPreviewData?.codiceLotto || '—'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Bottom solid black bar (0.5 cm = 5 mm) */}
                      {bottomBarPct > 0 && (
                        <div
                          className="w-full shrink-0 bg-black"
                          style={{ height: `${bottomBarPct}%` }}
                          aria-label="Fascia nera finale 0,5 cm"
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* PL80E / TSPL header toggle (default OFF) + live preview */}
              {protocol === 'tspl' && (
                <div className="space-y-3">
                  <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={tsplIncludeHeader}
                      onChange={(e) => setTsplIncludeHeader(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F294A] focus:ring-[#0F294A]"
                    />
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-slate-900">
                        Includi intestazione azienda
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        Predefinito: disattivata (stampa diretta dal nome prodotto)
                      </span>
                    </div>
                  </label>

                  <TsplLabelPreview
                    widthMm={effectiveLabelSize.widthMm}
                    heightMm={effectiveLabelSize.heightMm}
                    includeHeader={tsplIncludeHeader}
                    labelPreviewData={labelPreviewData}
                    documentLabel={documentLabel}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                Formato rotolo ESC/POS
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {([58, 80] as BluetoothPaperWidth[]).map((w) => {
                  const active = paperWidth === w;
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() => {
                        setPaperWidth(w);
                        saveBluetoothPaperWidth(w);
                      }}
                      className={`min-h-[48px] rounded-xl px-4 py-2 text-sm font-bold border cursor-pointer transition-all ${
                        active
                          ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {w} mm
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Direct WebUSB Section */}
          {usbAvailability === 'supported' ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Usb className="h-4 w-4 text-emerald-800 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-emerald-950">
                      Stampa USB diretta
                    </p>
                    <p className="text-[11px] text-emerald-800 truncate">
                      {usbPrinterName
                        ? `Collegata: ${usbPrinterName}`
                        : isCab
                        ? 'Invio JScript puro diretto via cavo USB'
                        : 'Invio diretto via cavo USB'}
                    </p>
                  </div>
                </div>
                {usbPrinterName && (
                  <button
                    type="button"
                    disabled={usbPrinting}
                    onClick={() => void handleDisconnectUsb()}
                    className="min-h-[32px] rounded-lg border border-emerald-300 bg-white px-2 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer shrink-0"
                  >
                    Scollega
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={usbPrinting}
                onClick={() =>
                  void handleDirectUsbPrint(rawBytes, protocolLabel, false)
                }
                className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
              >
                {usbPrinting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>Invio USB in corso...</span>
                  </>
                ) : (
                  <>
                    <Usb className="h-4 w-4" />
                    <span>
                      {usbPrinterName
                        ? `Stampa USB diretta (${protocolLabel})`
                        : `Connetti USB e Stampa (${protocolLabel})`}
                    </span>
                  </>
                )}
              </button>

              {isCab && (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={usbPrinting}
                    onClick={() =>
                      void handleDirectUsbPrint(
                        cabTestBytes,
                        'Test etichetta',
                        false
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-emerald-300 bg-white px-2 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                  >
                    Test USB
                  </button>
                  <button
                    type="button"
                    disabled={usbPrinting}
                    onClick={() =>
                      void handleDirectUsbPrint(
                        minimalTestBytes,
                        'Test minimo',
                        false
                      )
                    }
                    className="min-h-[38px] rounded-lg border border-emerald-300 bg-white px-2 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                  >
                    Test minimo
                  </button>
                  <button
                    type="button"
                    disabled={usbPrinting}
                    onClick={() =>
                      void handleDirectUsbPrint(rawBytes, protocolLabel, true)
                    }
                    className="min-h-[38px] rounded-lg border border-emerald-300 bg-white px-2 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                  >
                    Cambia USB
                  </button>
                </div>
              )}

              {usbStatus && (
                <div
                  role="status"
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold flex items-start gap-2 ${
                    usbStatus.type === 'success'
                      ? 'border-emerald-300 bg-white text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  {usbStatus.type === 'success' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                  )}
                  <span>{usbStatus.text}</span>
                </div>
              )}
            </div>
          ) : isCab ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 flex items-start gap-2 leading-relaxed">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                La stampa USB diretta verso <strong>cab EOS1</strong> richiede{' '}
                <strong>Chrome</strong> su Android o PC con cavo USB collegato.
              </span>
            </div>
          ) : null}

          {/* Secondary Actions (RawBT only for non-cab printers) */}
          <div className="space-y-2 pt-1">
            {!isCab && (
              <>
                <a
                  href={intentUrl}
                  className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-3 text-sm font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all"
                >
                  <Printer className="h-4 w-4" />
                  <span>Invia a RawBT — {protocolLabel}</span>
                </a>

                <div className="grid grid-cols-2 gap-2">
                  {protocol !== 'escpos' && (
                    <a
                      href={testIntentUrl}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-[#0F294A] hover:bg-blue-100"
                    >
                      <Tag className="h-3.5 w-3.5" />
                      <span>Test TSPL</span>
                    </a>
                  )}
                  <a
                    href={directUrl}
                    className={`min-h-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 ${
                      protocol === 'escpos' ? 'col-span-2' : ''
                    }`}
                  >
                    Link diretto rawbt:
                  </a>
                </div>
              </>
            )}

            {rawPayloadText && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(rawPayloadText);
                    setCopiedCmd(true);
                    window.setTimeout(() => setCopiedCmd(false), 2500);
                  } catch {
                    // ignore clipboard errors
                  }
                }}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                {copiedCmd ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    <span>Comandi copiati</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>
                      Copia comandi {isCab ? 'JScript cab' : 'TSPL'}
                    </span>
                  </>
                )}
              </button>
            )}

            {onFallbackSystemPrint && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onFallbackSystemPrint();
                }}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Apri stampa di sistema (PDF / PC / AirPrint)</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
