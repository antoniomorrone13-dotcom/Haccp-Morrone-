import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  BluetoothConnected,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Printer,
  RefreshCw,
  Tag,
  X,
} from 'lucide-react';
import {
  BluetoothAvailability,
  BluetoothPaperWidth,
  BluetoothProtocol,
  CabLabelPreviewData,
  TSPL_LABEL_PRESETS,
  TsplLabelSize,
  TsplPrintOptions,
  buildTestLabelTspl,
  cycleBluetoothChannel,
  disconnectBluetoothPrinter,
  getBluetoothChannelInfo,
  getConnectedPrinterName,
  getWebBluetoothAvailability,
  isBluetoothPolicyBlockedError,
  isLikelyTsplPrinter,
  loadBluetoothPaperWidth,
  loadBluetoothProtocol,
  loadCustomTsplLabelSize,
  loadTsplLabelSize,
  loadTsplPrintOptions,
  makeCustomTsplLabelSize,
  printEscPosBluetooth,
  saveBluetoothPaperWidth,
  saveBluetoothProtocol,
  saveCustomTsplLabelSize,
  saveTsplLabelSize,
  saveTsplPrintOptions,
  subscribeBluetoothState,
} from '../lib/bluetoothPrint';
import { TsplLabelPreview } from './TsplLabelPreview';

interface BluetoothPrintModalProps {
  open: boolean;
  documentLabel?: string;
  defaultProtocol?: BluetoothProtocol;
  labelPreviewData?: CabLabelPreviewData;
  onClose: () => void;
  onBuildEscPos: (paperWidth: BluetoothPaperWidth) => Uint8Array;
  onBuildTspl?: (labelSize: TsplLabelSize) => Uint8Array;
  onFallbackPrint?: () => void;
  onFallbackDownloadPdf?: () => void;
  onDownloadThermalLabelPdf?: (labelSize: TsplLabelSize) => void;
}

export function BluetoothPrintModal({
  open,
  documentLabel,
  defaultProtocol = 'escpos',
  labelPreviewData,
  onClose,
  onBuildEscPos,
  onBuildTspl,
  onFallbackPrint,
  onFallbackDownloadPdf,
  onDownloadThermalLabelPdf,
}: BluetoothPrintModalProps) {
  const [protocol, setProtocol] = useState<BluetoothProtocol>(() =>
    onBuildTspl && defaultProtocol === 'tspl'
      ? 'tspl'
      : loadBluetoothProtocol(defaultProtocol)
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
  const [tsplOptions, setTsplOptions] = useState<TsplPrintOptions>(() =>
    loadTsplPrintOptions()
  );
  const [includeHeader, setIncludeHeader] = useState(false);
  const [printerName, setPrinterName] = useState<string | null>(() =>
    getConnectedPrinterName()
  );
  const [channelInfo, setChannelInfo] = useState(() =>
    getBluetoothChannelInfo()
  );
  const [availability, setAvailability] = useState<BluetoothAvailability>(() =>
    getWebBluetoothAvailability()
  );
  const [printing, setPrinting] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showUrlFallback, setShowUrlFallback] = useState(false);
  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const directAppUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    const sync = () => {
      const name = getConnectedPrinterName();
      setPrinterName(name);
      setChannelInfo(getBluetoothChannelInfo());
      if (name && onBuildTspl && isLikelyTsplPrinter(name)) {
        setProtocol('tspl');
        saveBluetoothProtocol('tspl');
      }
    };
    sync();
    return subscribeBluetoothState(sync);
  }, [onBuildTspl]);

  useEffect(() => {
    if (!open) {
      setStatus(null);
      setProgress(0);
      setCopiedLink(false);
      setShowUrlFallback(false);
    } else {
      const name = getConnectedPrinterName();
      setPrinterName(name);
      setChannelInfo(getBluetoothChannelInfo());
      setAvailability(getWebBluetoothAvailability());
      setIncludeHeader(false);
      if (onBuildTspl && (defaultProtocol === 'tspl' || isLikelyTsplPrinter(name))) {
        setProtocol('tspl');
      } else {
        setProtocol(loadBluetoothProtocol(defaultProtocol));
      }
    }
  }, [open, defaultProtocol, onBuildTspl]);

  if (!open) return null;

  const handleProtocolChange = (next: BluetoothProtocol) => {
    setProtocol(next);
    saveBluetoothProtocol(next);
    setStatus(null);
  };

  const handlePaperWidthChange = (next: BluetoothPaperWidth) => {
    setPaperWidth(next);
    saveBluetoothPaperWidth(next);
  };

  const getEffectiveLabelSize = (): TsplLabelSize => {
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
      density: tsplOptions.density,
      copies: tsplOptions.copies,
      includeHeader,
    };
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

  const updateTsplOptions = (patch: Partial<TsplPrintOptions>) => {
    const next: TsplPrintOptions = {
      density: Math.max(1, Math.min(15, patch.density ?? tsplOptions.density)),
      copies: Math.max(1, Math.min(20, patch.copies ?? tsplOptions.copies)),
    };
    setTsplOptions(next);
    saveTsplPrintOptions(next);
  };

  const handleCopyDirectLink = async () => {
    if (!directAppUrl) return;
    try {
      await navigator.clipboard.writeText(directAppUrl);
      setCopiedLink(true);
      setShowUrlFallback(false);
      window.setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      setShowUrlFallback(true);
    }
  };

  const handlePrintTestLabel = async () => {
    setPrinting(true);
    setProgress(0);
    setStatus(null);
    try {
      const effSize = getEffectiveLabelSize();
      const payload = buildTestLabelTspl(effSize);
      const res = await printEscPosBluetooth(payload, {
        onProgress: setProgress,
      });
      setPrinterName(res.printerName);
      const chInfo = getBluetoothChannelInfo();
      setChannelInfo(chInfo);
      setStatus({
        type: 'success',
        text: `Etichetta di test TSPL inviata a "${res.printerName}" (${effSize.label})${chInfo ? ` · canale ${chInfo.index}/${chInfo.total} (${chInfo.label})` : ''}.`,
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Impossibile inviare il test alla stampante.',
      });
    } finally {
      setPrinting(false);
    }
  };

  const handleCycleChannel = () => {
    const next = cycleBluetoothChannel();
    setChannelInfo(next);
    if (next) {
      setStatus({
        type: 'success',
        text: `Canale dati impostato su ${next.index}/${next.total} (${next.label}). Prova ora "Stampa test".`,
      });
    }
  };

  const handlePrint = async (forceNewDevice = false, showAllDevices = false) => {
    setPrinting(true);
    setProgress(0);
    setStatus(null);

    try {
      const effSize = getEffectiveLabelSize();
      const sendingTsplInitially = protocol === 'tspl' && Boolean(onBuildTspl);
      const initialPayload = sendingTsplInitially
        ? onBuildTspl!(effSize)
        : onBuildEscPos(paperWidth);
      const res = await printEscPosBluetooth(initialPayload, {
        forceNewDevice,
        showAllDevices,
        onProgress: setProgress,
      });
      setPrinterName(res.printerName);
      const chInfo = getBluetoothChannelInfo();
      setChannelInfo(chInfo);

      const shouldAutoSwitchToTspl =
        !sendingTsplInitially &&
        Boolean(onBuildTspl) &&
        isLikelyTsplPrinter(res.printerName);

      if (shouldAutoSwitchToTspl) {
        setProtocol('tspl');
        saveBluetoothProtocol('tspl');
        await printEscPosBluetooth(onBuildTspl!(effSize), {
          onProgress: setProgress,
        });
      }

      const usedTspl = sendingTsplInitially || shouldAutoSwitchToTspl;
      setStatus({
        type: 'success',
        text: usedTspl
          ? `Dati TSPL inviati a "${res.printerName}" (${effSize.label}, ${effSize.copies ?? 1} ${effSize.copies === 1 ? 'copia' : 'copie'})${chInfo && chInfo.total > 1 ? ` · canale ${chInfo.index}/${chInfo.total}` : ''}.`
          : `Stampa inviata correttamente a "${res.printerName}" (${paperWidth} mm).`,
      });
    } catch (err) {
      if (isBluetoothPolicyBlockedError(err)) {
        setAvailability('blocked_by_policy');
        setStatus(null);
        return;
      }
      const msg =
        err instanceof Error
          ? err.message
          : 'Impossibile completare la stampa Bluetooth.';
      const lower = msg.toLowerCase();
      if (lower.includes('user cancelled') || lower.includes('cancelled')) {
        setStatus({
          type: 'error',
          text: 'Selezione stampante Bluetooth annullata.',
        });
      } else if (lower.includes('bluetooth adapter not available')) {
        setStatus({
          type: 'error',
          text: 'Bluetooth spento o non disponibile sul dispositivo. Attivalo nelle impostazioni e riprova.',
        });
      } else {
        setStatus({
          type: 'error',
          text: msg,
        });
      }
    } finally {
      setPrinting(false);
    }
  };

  const handleDisconnect = () => {
    disconnectBluetoothPrinter();
    setPrinterName(null);
    setStatus(null);
  };

  const showTsplToggle = Boolean(onBuildTspl);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Stampa Bluetooth"
      className="no-print fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200">
        <div className="sticky top-0 z-10 bg-white px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-[#0F294A]">
              <Bluetooth className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900">
                Stampa Bluetooth
              </h3>
              {documentLabel && (
                <p className="text-xs text-slate-500 truncate">
                  {documentLabel}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra stampa Bluetooth"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Protocol selector when TSPL label printing is available */}
          {showTsplToggle && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                Tipo stampante
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={printing}
                  onClick={() => handleProtocolChange('tspl')}
                  className={`min-h-[48px] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                    protocol === 'tspl'
                      ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Etichette PL80E
                  <span
                    className={`block text-[10px] font-medium ${
                      protocol === 'tspl' ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    TSPL / Labelnize
                  </span>
                </button>
                <button
                  type="button"
                  disabled={printing}
                  onClick={() => handleProtocolChange('escpos')}
                  className={`min-h-[48px] rounded-xl px-3 py-2 text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                    protocol === 'escpos'
                      ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Scontrini
                  <span
                    className={`block text-[10px] font-medium ${
                      protocol === 'escpos' ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    ESC/POS 58/80 mm
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Format selector (TSPL label size OR ESC/POS roll width) */}
          {protocol === 'tspl' && showTsplToggle ? (
            <div className="space-y-3">
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Formato etichetta (PL80E / Labelnize)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {TSPL_LABEL_PRESETS.map((preset) => {
                    const active = labelSize.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={printing}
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
                    disabled={printing}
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

              {/* Custom dimensions inputs */}
              {labelSize.id === 'custom' && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 grid grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="bt-custom-width"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Largh. (mm)
                    </label>
                    <input
                      id="bt-custom-width"
                      type="text"
                      inputMode="numeric"
                      value={customDraft.width}
                      onChange={(e) => updateCustomDraft('width', e.target.value)}
                      onBlur={commitCustomDraft}
                      disabled={printing}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 text-center"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bt-custom-height"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Altezza (mm)
                    </label>
                    <input
                      id="bt-custom-height"
                      type="text"
                      inputMode="numeric"
                      value={customDraft.height}
                      onChange={(e) => updateCustomDraft('height', e.target.value)}
                      onBlur={commitCustomDraft}
                      disabled={printing}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 text-center"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bt-custom-gap"
                      className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1"
                    >
                      Gap (mm)
                    </label>
                    <input
                      id="bt-custom-gap"
                      type="text"
                      inputMode="numeric"
                      value={customDraft.gap}
                      onChange={(e) => updateCustomDraft('gap', e.target.value)}
                      onBlur={commitCustomDraft}
                      disabled={printing}
                      className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 text-center"
                    />
                  </div>
                  <p className="col-span-3 text-[10px] text-slate-500 text-center">
                    Largh. 20–120 mm · Altezza 15–250 mm · Gap 0–10 mm
                  </p>
                </div>
              )}

              {/* Copies & Print Density */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1.5">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Copie
                  </span>
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      disabled={printing || tsplOptions.copies <= 1}
                      onClick={() =>
                        updateTsplOptions({ copies: tsplOptions.copies - 1 })
                      }
                      aria-label="Diminuisci copie"
                      className="h-9 w-9 rounded-lg border border-slate-300 bg-white text-base font-bold text-slate-800 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                      {tsplOptions.copies}
                    </span>
                    <button
                      type="button"
                      disabled={printing || tsplOptions.copies >= 20}
                      onClick={() =>
                        updateTsplOptions({ copies: tsplOptions.copies + 1 })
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
                    Densità stampa
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { label: 'Chiara', value: 5 },
                        { label: 'Media', value: 8 },
                        { label: 'Scura', value: 12 },
                      ] as const
                    ).map((opt) => {
                      const active = tsplOptions.density === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={printing}
                          onClick={() =>
                            updateTsplOptions({ density: opt.value })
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

              {/* Optional header toggle (PL80E default: OFF) */}
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeHeader}
                  disabled={printing}
                  onChange={(e) => setIncludeHeader(e.target.checked)}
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

              {/* Live PL80E / TSPL print preview */}
              {(() => {
                const eff = getEffectiveLabelSize();
                return (
                  <TsplLabelPreview
                    widthMm={eff.widthMm}
                    heightMm={eff.heightMm}
                    includeHeader={includeHeader}
                    labelPreviewData={labelPreviewData}
                    documentLabel={documentLabel}
                  />
                );
              })()}
            </div>
          ) : (
            availability === 'supported' && (
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  Formato rotolo termico (ESC/POS)
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  {([58, 80] as BluetoothPaperWidth[]).map((w) => {
                    const active = paperWidth === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        disabled={printing}
                        onClick={() => handlePaperWidthChange(w)}
                        className={`min-h-[50px] rounded-xl px-4 py-2.5 text-sm font-bold transition-all cursor-pointer border ${
                          active
                            ? 'bg-[#0F294A] border-[#0F294A] text-white shadow-sm'
                            : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                        }`}
                      >
                        {w} mm
                        <span
                          className={`block text-[11px] font-medium ${
                            active ? 'text-blue-100' : 'text-slate-500'
                          }`}
                        >
                          {w === 58 ? '32 colonne' : '48 colonne'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )
          )}

          {/* Direct thermal label PDF button for Labelnize / PL80E (works everywhere!) */}
          {onDownloadThermalLabelPdf && protocol === 'tspl' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5">
              <div className="flex items-start gap-2">
                <Tag className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <p className="text-xs text-emerald-950 leading-relaxed">
                  <strong>PDF per Labelnize:</strong> scarica nel formato esatto{' '}
                  <strong>{getEffectiveLabelSize().label}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const eff = getEffectiveLabelSize();
                  onDownloadThermalLabelPdf(eff);
                  setStatus({
                    type: 'success',
                    text: `PDF etichetta ${eff.label} scaricato. Aprilo con l'app Labelnize per stampare sulla PL80E.`,
                  });
                }}
                className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 active:scale-[0.99] cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>
                  Scarica PDF Labelnize ({getEffectiveLabelSize().label})
                </span>
              </button>
            </div>
          )}

          {availability === 'supported' ? (
            <>
              {/* Connection Status */}
              <div
                className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                  printerName
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                    : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {printerName ? (
                    <BluetoothConnected className="h-5 w-5 text-emerald-700 shrink-0" />
                  ) : (
                    <Bluetooth className="h-5 w-5 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold opacity-75">
                      {printerName
                        ? 'Stampante connessa'
                        : 'Connessione diretta Bluetooth'}
                    </p>
                    <p className="text-sm font-bold truncate">
                      {printerName || 'Premi "Connetti e Stampa" per abbinarla'}
                    </p>
                  </div>
                </div>
                {printerName && (
                  <button
                    type="button"
                    disabled={printing}
                    onClick={handleDisconnect}
                    className="min-h-[36px] rounded-lg border border-emerald-300 bg-white px-2.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    Scollega
                  </button>
                )}
              </div>

              {/* Primary Print Buttons */}
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={printing}
                  onClick={() => void handlePrint(false)}
                  className="w-full min-h-[52px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-3 text-sm font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all cursor-pointer disabled:opacity-60"
                >
                  {printing ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>
                        Invio in corso{progress > 0 ? ` (${progress}%)` : '...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <Bluetooth className="h-4 w-4" />
                      <span>
                        {printerName
                          ? `Stampa Ora (${protocol === 'tspl' ? 'TSPL' : 'ESC/POS'})`
                          : `Connetti e Stampa (${protocol === 'tspl' ? 'TSPL' : 'ESC/POS'})`}
                      </span>
                    </>
                  )}
                </button>

                {printerName && showTsplToggle && protocol === 'escpos' && isLikelyTsplPrinter(printerName) && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <p>
                      <strong>{printerName}</strong> è una stampante per etichette <strong>TSPL</strong>: seleziona <strong>Etichette PL80E</strong> in alto, perché ignora i comandi ESC/POS.
                    </p>
                  </div>
                )}

                {printerName ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      {protocol === 'tspl' && (
                        <button
                          type="button"
                          disabled={printing}
                          onClick={() => void handlePrintTestLabel()}
                          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-bold text-[#0F294A] hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                        >
                          <Tag className="h-3.5 w-3.5" />
                          <span>Stampa test</span>
                        </button>
                      )}
                      {channelInfo && channelInfo.total > 1 && (
                        <button
                          type="button"
                          disabled={printing}
                          onClick={handleCycleChannel}
                          className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50 ${
                            protocol !== 'tspl' ? 'col-span-2' : ''
                          }`}
                        >
                          <span>
                            Canale {channelInfo.index}/{channelInfo.total} ({channelInfo.label})
                          </span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={printing}
                      onClick={() => void handlePrint(true, false)}
                      className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      <span>Cambia stampante Bluetooth</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={printing}
                      onClick={() => void handlePrint(true, true)}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                    >
                      <span>Non la vedi? Mostra tutti i dispositivi</span>
                    </button>
                    <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-[11px] sm:text-xs text-blue-950 leading-relaxed space-y-1">
                      <p className="font-bold">
                        Stampante già accoppiata ma non compare?
                      </p>
                      <p>
                        Su <strong>PL80E</strong> e stampanti BLE, se risulta{' '}
                        <em>&ldquo;Dispositivo connesso&rdquo;</em> nel Bluetooth del telefono o nell&apos;app Labelnize, smette di essere visibile a Chrome.{' '}
                        <strong>Scollegala/dissociala dalle impostazioni Bluetooth del telefono</strong>, chiudi l&apos;app Labelnize, lasciala accesa e riprova la ricerca qui.
                      </p>
                    </div>
                  </>
                )}

                {onFallbackDownloadPdf && !onDownloadThermalLabelPdf && (
                  <button
                    type="button"
                    onClick={() => {
                      onFallbackDownloadPdf();
                      onClose();
                    }}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    <span>Scarica PDF (per app Labelnize / stampa)</span>
                  </button>
                )}
              </div>

              <p className="text-[11px] text-slate-500 leading-relaxed">
                {protocol === 'tspl'
                  ? 'Invio comandi TSPL2 diretti (203 DPI) per stampanti etichette BLE come PL80E. Se la stampante accetta solo l’app proprietaria, usa il pulsante verde “Scarica PDF per Labelnize” qui sopra.'
                  : 'Compatibile con stampanti termiche Bluetooth BLE (ESC/POS) da 58 mm o 80 mm su Chrome / Edge (Android e desktop).'}
              </p>
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs sm:text-sm text-amber-950 flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  {availability === 'blocked_by_policy' ? (
                    <>
                      <p className="font-bold">
                        Bluetooth diretto bloccato nell&apos;anteprima
                      </p>
                      <p className="leading-relaxed">
                        Il riquadro integrato non consente il Bluetooth diretto. Apri l&apos;app in una normale scheda di <strong>Chrome</strong> o <strong>Edge</strong>, oppure usa subito il <strong>PDF per Labelnize</strong> o la stampa di sistema.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-bold">
                        Bluetooth diretto non supportato da questo browser
                      </p>
                      <p className="leading-relaxed">
                        Per la connessione diretta usa <strong>Chrome o Edge</strong> su Android/PC, oppure apri il PDF nell&apos;app <strong>Labelnize</strong>.
                      </p>
                    </>
                  )}
                </div>
              </div>

              {availability === 'blocked_by_policy' && directAppUrl && (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyDirectLink()}
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="h-4 w-4" />
                        <span>Link copiato! Aprilo in Chrome</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        <span>Copia link diretto dell&apos;app</span>
                      </>
                    )}
                  </button>
                  {showUrlFallback && (
                    <input
                      type="text"
                      readOnly
                      value={directAppUrl}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-label="Link diretto dell'applicazione"
                      className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-800 font-mono"
                    />
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2">
                {onFallbackPrint && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onFallbackPrint();
                    }}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="h-4 w-4" />
                    <span>Apri Stampa di Sistema</span>
                  </button>
                )}
                {onFallbackDownloadPdf && !onDownloadThermalLabelPdf && (
                  <button
                    type="button"
                    onClick={() => {
                      onFallbackDownloadPdf();
                      onClose();
                    }}
                    className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-4 w-4" />
                    <span>Scarica PDF</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {status && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-3 text-xs sm:text-sm font-semibold flex items-start gap-2 ${
                status.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              {status.type === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              )}
              <span>{status.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
