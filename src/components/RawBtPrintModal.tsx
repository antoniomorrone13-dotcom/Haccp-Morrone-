import { useEffect, useMemo, useState } from 'react';
import { Printer, Tag, X } from 'lucide-react';
import {
  BluetoothPaperWidth,
  RawBtProtocol,
  TSPL_LABEL_PRESETS,
  TsplLabelSize,
  TsplPrintOptions,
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

  useEffect(() => {
    if (open) {
      setProtocol(loadRawBtProtocol('cab_jscript'));
      setLabelSize(loadTsplLabelSize());
      setPrintOptions(loadTsplPrintOptions());
      setPaperWidth(loadBluetoothPaperWidth());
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

  const { intentUrl, directUrl, testIntentUrl } = useMemo(() => {
    if (!open) {
      return { intentUrl: '#', directUrl: '#', testIntentUrl: '#' };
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
      return {
        intentUrl: buildRawBtIntentUrl(payload),
        directUrl: buildRawBtDirectUrl(payload),
        testIntentUrl: buildRawBtIntentUrl(testBytes),
      };
    } catch {
      return { intentUrl: '#', directUrl: '#', testIntentUrl: '#' };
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
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { label: 'Chiara', value: 5 },
                        { label: 'Media', value: 8 },
                        { label: 'Scura', value: 12 },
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

          {/* Direct RawBT Actions */}
          <div className="space-y-2 pt-1">
            <a
              href={intentUrl}
              className="w-full min-h-[54px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-3 text-sm font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all"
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

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Assicurati di avere installata l&apos;app <strong>RawBT</strong> su Android e di aver selezionato la stampante <strong>cab EOS1</strong> (Bluetooth, Wi-Fi/LAN o USB) nelle impostazioni di RawBT. I dati vengono inviati in linguaggio nativo <strong>JScript cab</strong>.
          </p>
        </div>
      </div>
    </div>
  );
}
