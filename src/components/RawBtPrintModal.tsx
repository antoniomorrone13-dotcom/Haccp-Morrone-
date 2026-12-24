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
  RawBtProtocol,
  TSPL_LABEL_PRESETS,
  TsplLabelSize,
  TsplPrintOptions,
  buildMinimalTestCabJscript,
  buildRawBtDirectUrl,
  buildRawBtIntentUrl,
  buildTestLabelCabJscript,
  buildTestLabelTspl,
  loadBluetoothPaperWidth,
  loadCustomTsplLabelSize,
  loadRawBtProtocol,
  loadTsplLabelSize,
  loadTsplPrintOptions,
  makeCustomTsplLabelSize,
  saveBluetoothPaperWidth,
  saveCustomTsplLabelSize,
  saveRawBtProtocol,
  saveTsplLabelSize,
  saveTsplPrintOptions,
} from '../lib/bluetoothPrint';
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
  onClose: () => void;
  onBuildCabJscript: (labelSize: TsplLabelSize) => Uint8Array;
  onBuildTspl: (labelSize: TsplLabelSize) => Uint8Array;
  onBuildEscPos: (paperWidth: BluetoothPaperWidth) => Uint8Array;
  onFallbackSystemPrint?: () => void;
}

export function RawBtPrintModal({
  open,
  documentLabel,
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
  const [labelSize, setLabelSize] = useState<TsplLabelSize>(() =>
    loadTsplLabelSize()
  );
  const [customDraft, setCustomDraft] = useState<{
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
  const [printOptions, setPrintOptions] = useState<TsplPrintOptions>(() =>
    loadTsplPrintOptions()
  );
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
      setLabelSize(loadTsplLabelSize());
      setPrintOptions(loadTsplPrintOptions());
      setPaperWidth(loadBluetoothPaperWidth());
      setCopiedCmd(false);
      setUsbAvailability(getWebUsbAvailability());
      setUsbPrinterName(getConnectedUsbPrinterName());
      setUsbStatus(null);
    }
  }, [open]);

  const effectiveLabelSize = useMemo<TsplLabelSize>(() => {
    const base =
      labelSize.id === 'custom'
        ? makeCustomTsplLabelSize(
            Number(customDraft.width),
            Number(customDraft.height),
            Number(customDraft.gap)
          )
        : labelSize;
    return {
      ...base,
      density: printOptions.density,
      copies: printOptions.copies,
    };
  }, [labelSize, customDraft, printOptions]);

  const {
    rawBytes,
    minimalTestBytes,
    intentUrl,
    directUrl,
    testIntentUrl,
    minimalTestIntentUrl,
    rawPayloadText,
  } = useMemo(() => {
    if (!open) {
      return {
        rawBytes: new Uint8Array(),
        minimalTestBytes: new Uint8Array(),
        intentUrl: '#',
        directUrl: '#',
        testIntentUrl: '#',
        minimalTestIntentUrl: '#',
        rawPayloadText: '',
      };
    }
    try {
      const payload =
        protocol === 'cab_jscript'
          ? onBuildCabJscript(effectiveLabelSize)
          : protocol === 'tspl'
          ? onBuildTspl(effectiveLabelSize)
          : onBuildEscPos(paperWidth);
      const testBytes =
        protocol === 'tspl'
          ? buildTestLabelTspl(effectiveLabelSize)
          : buildTestLabelCabJscript(effectiveLabelSize);
      const minTestBytes = buildMinimalTestCabJscript(effectiveLabelSize);
      const rawText =
        protocol === 'escpos'
          ? ''
          : new TextDecoder('ascii').decode(payload);
      return {
        rawBytes: payload,
        minimalTestBytes: minTestBytes,
        intentUrl: buildRawBtIntentUrl(payload),
        directUrl: buildRawBtDirectUrl(payload),
        testIntentUrl: buildRawBtIntentUrl(testBytes),
        minimalTestIntentUrl: buildRawBtIntentUrl(minTestBytes),
        rawPayloadText: rawText,
      };
    } catch {
      return {
        rawBytes: new Uint8Array(),
        minimalTestBytes: new Uint8Array(),
        intentUrl: '#',
        directUrl: '#',
        testIntentUrl: '#',
        minimalTestIntentUrl: '#',
        rawPayloadText: '',
      };
    }
  }, [
    open,
    protocol,
    effectiveLabelSize,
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
    setLabelSize(next);
    saveTsplLabelSize(next.id);
  };

  const handleSelectCustomSize = () => {
    const custom = makeCustomTsplLabelSize(
      Number(customDraft.width),
      Number(customDraft.height),
      Number(customDraft.gap)
    );
    setLabelSize(custom);
    saveCustomTsplLabelSize(custom);
    saveTsplLabelSize('custom');
  };

  const updateCustomDraft = (
    field: 'width' | 'height' | 'gap',
    value: string
  ) => {
    const cleaned = value.replace(/[^0-9]/g, '').slice(0, 3);
    const nextDraft = { ...customDraft, [field]: cleaned };
    setCustomDraft(nextDraft);
    const parsedW = Number(nextDraft.width);
    const parsedH = Number(nextDraft.height);
    const parsedG = Number(nextDraft.gap);
    if (parsedW >= 20 && parsedH >= 15) {
      const updated = makeCustomTsplLabelSize(
        parsedW,
        parsedH,
        nextDraft.gap === '' ? 2 : parsedG
      );
      setLabelSize(updated);
      saveCustomTsplLabelSize(updated);
      saveTsplLabelSize('custom');
    }
  };

  const commitCustomDraft = () => {
    const committed = makeCustomTsplLabelSize(
      Number(customDraft.width),
      Number(customDraft.height),
      Number(customDraft.gap)
    );
    setCustomDraft({
      width: String(committed.widthMm),
      height: String(committed.heightMm),
      gap: String(committed.gapMm),
    });
    setLabelSize(committed);
    saveCustomTsplLabelSize(committed);
    saveTsplLabelSize('custom');
  };

  const updatePrintOptions = (patch: Partial<TsplPrintOptions>) => {
    const next: TsplPrintOptions = {
      density: Math.max(1, Math.min(15, patch.density ?? printOptions.density)),
      copies: Math.max(1, Math.min(20, patch.copies ?? printOptions.copies)),
    };
    setPrintOptions(next);
    saveTsplPrintOptions(next);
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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stampa RawBT cab EOS1"
      className="no-print fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="sticky top-0 z-10 bg-white px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0F294A]">
              <Printer className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900">
                Stampa con RawBT
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {documentLabel || 'Stampante cab EOS1 (JScript)'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra stampa RawBT"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Printer Language Selector */}
          <div className="space-y-1.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Stampante / linguaggio in RawBT
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'cab_jscript', label: 'cab EOS1', sub: 'JScript' },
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
                  Formato etichetta ({effectiveLabelSize.widthMm}×{effectiveLabelSize.heightMm} mm)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {TSPL_LABEL_PRESETS.map((preset) => {
                    const active = labelSize.id === preset.id;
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
                      labelSize.id === 'custom'
                        ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                        : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    Personalizzato
                  </button>
                </div>
              </div>

              {labelSize.id === 'custom' && (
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
                      value={customDraft.width}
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
                      value={customDraft.height}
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
                      value={customDraft.gap}
                      onChange={(e) => updateCustomDraft('gap', e.target.value)}
                      onBlur={commitCustomDraft}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 text-center"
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

          {/* Direct WebUSB Section (Recommended for cab EOS1 via USB!) */}
          {usbAvailability === 'supported' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Usb className="h-4 w-4 text-emerald-800 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-emerald-950">
                      Stampa USB diretta (consigliata)
                    </p>
                    <p className="text-[11px] text-emerald-800 truncate">
                      {usbPrinterName
                        ? `Collegata: ${usbPrinterName}`
                        : 'Invia JScript puro senza passare da RawBT'}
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

              {protocol === 'cab_jscript' && (
                <div className="grid grid-cols-2 gap-2">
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
                    className="min-h-[38px] rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                  >
                    Test minimo USB
                  </button>
                  <button
                    type="button"
                    disabled={usbPrinting}
                    onClick={() =>
                      void handleDirectUsbPrint(rawBytes, protocolLabel, true)
                    }
                    className="min-h-[38px] rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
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
          )}

          {/* Direct RawBT Actions (Fallback / Alternative) */}
          <div className="space-y-2 pt-1">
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
                  <span>Test {protocol === 'cab_jscript' ? 'cab EOS1' : 'TSPL'}</span>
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
                      Copia comandi {protocol === 'cab_jscript' ? 'JScript cab' : 'TSPL'}
                    </span>
                  </>
                )}
              </button>
            )}

            {protocol === 'cab_jscript' && (
              <a
                href={minimalTestIntentUrl}
                className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Tag className="h-3.5 w-3.5" />
                <span>Test minimo via RawBT (solo &ldquo;TEST OK&rdquo;)</span>
              </a>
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

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] sm:text-xs text-amber-950 space-y-1.5 leading-relaxed">
            <p className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
              <span>cab EOS1 USB (firmware V4.31)</span>
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                <strong>Chiudi RawBT</strong> e prova prima il pulsante verde <strong>Connetti USB e Stampa</strong>: invia JScript puro senza byte ESC/POS che mandano in blocco la EOS1 (errori 840/846).
              </li>
              <li>
                Dopo un errore rosso, <strong>spegni e riaccendi</strong> la cab EOS1 per svuotare il buffer.
              </li>
              <li>
                La versione <strong>V4.31 (2019)</strong> è superata: sul sito cab è disponibile l&apos;aggiornamento finale <strong>V4.34</strong> per la serie EOS1/EOS4.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
