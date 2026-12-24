import { ReactNode, useEffect, useRef, useState } from 'react';
import { Bluetooth, CheckCircle2, Download, Printer, X } from 'lucide-react';
import {
  BluetoothPaperWidth,
  BluetoothProtocol,
  CabLabelExtras,
  CabLabelPreviewData,
  TsplLabelSize,
  buildGenericTextCabJscript,
  buildGenericTextEscPos,
  buildGenericTextTspl,
  getConnectedPrinterName,
  subscribeBluetoothState,
} from '../lib/bluetoothPrint';
import { BluetoothPrintModal } from './BluetoothPrintModal';
import { RawBtPrintModal } from './RawBtPrintModal';

interface PrintPreviewModalProps {
  open: boolean;
  subtitle?: string;
  defaultBluetoothProtocol?: BluetoothProtocol;
  labelPreviewData?: CabLabelPreviewData;
  onClose: () => void;
  onDownloadPdf: () => void;
  onDownloadThermalLabelPdf?: (labelSize: TsplLabelSize) => void;
  onBuildBluetoothData?: (paperWidth: BluetoothPaperWidth) => Uint8Array;
  onBuildTsplData?: (labelSize: TsplLabelSize) => Uint8Array;
  onBuildCabJscriptData?: (
    labelSize: TsplLabelSize,
    extras?: Partial<CabLabelExtras>
  ) => Uint8Array;
  children: ReactNode;
}

export function PrintPreviewModal({
  open,
  subtitle,
  defaultBluetoothProtocol = 'escpos',
  labelPreviewData,
  onClose,
  onDownloadPdf,
  onDownloadThermalLabelPdf,
  onBuildBluetoothData,
  onBuildTsplData,
  onBuildCabJscriptData,
  children,
}: PrintPreviewModalProps) {
  const [pdfDownloaded, setPdfDownloaded] = useState(false);
  const [bluetoothOpen, setBluetoothOpen] = useState(false);
  const [rawBtOpen, setRawBtOpen] = useState(false);
  const [connectedPrinter, setConnectedPrinter] = useState<string | null>(() =>
    getConnectedPrinterName()
  );
  const previewContentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sync = () => setConnectedPrinter(getConnectedPrinterName());
    sync();
    return subscribeBluetoothState(sync);
  }, []);

  useEffect(() => {
    if (!open) {
      setPdfDownloaded(false);
      setBluetoothOpen(false);
      setRawBtOpen(false);
    }
  }, [open]);

  if (!open) return null;

  const handleDownload = () => {
    onDownloadPdf();
    setPdfDownloaded(true);
  };

  const handleNativePrint = () => {
    try {
      window.print();
    } catch {
      // Fallback handled by Scarica PDF button right beside Stampa
    }
  };

  const buildEscPosPayload = (paperWidth: BluetoothPaperWidth): Uint8Array => {
    if (onBuildBluetoothData) {
      return onBuildBluetoothData(paperWidth);
    }
    const text = previewContentRef.current?.innerText || '';
    return buildGenericTextEscPos(
      subtitle || 'Documento HACCP',
      text,
      paperWidth
    );
  };

  const buildTsplPayload = (labelSize: TsplLabelSize): Uint8Array => {
    if (onBuildTsplData) {
      return onBuildTsplData(labelSize);
    }
    const text = previewContentRef.current?.innerText || '';
    return buildGenericTextTspl(
      subtitle || 'Documento HACCP',
      text,
      labelSize
    );
  };

  const buildCabJscriptPayload = (
    labelSize: TsplLabelSize,
    extras?: Partial<CabLabelExtras>
  ): Uint8Array => {
    if (onBuildCabJscriptData) {
      return onBuildCabJscriptData(labelSize, extras);
    }
    const text = previewContentRef.current?.innerText || '';
    return buildGenericTextCabJscript(
      subtitle || 'Documento HACCP',
      text,
      labelSize,
      extras
    );
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Anteprima Documento"
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex flex-col print:static print:bg-white print:p-0"
      >
        {/* Top Toolbar (hidden on print) */}
        <div className="no-print bg-white border-b border-slate-200 px-4 py-3 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-extrabold text-[#0F294A] truncate">
                Anteprima Documento
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 truncate">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi anteprima"
              className="sm:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleDownload}
              className="flex-1 sm:flex-none min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
            >
              {pdfDownloaded ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  <span>PDF Scaricato</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Scarica PDF</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setBluetoothOpen(true)}
              className={`flex-1 sm:flex-none min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer ${
                connectedPrinter
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  : 'border-[#0F294A]/30 bg-blue-50 text-[#0F294A] hover:bg-blue-100'
              }`}
            >
              <Bluetooth className="h-4 w-4 shrink-0" />
              <span>{connectedPrinter ? 'Bluetooth •' : 'Bluetooth'}</span>
            </button>

            <button
              type="button"
              onClick={() => setRawBtOpen(true)}
              title="Stampa (cab EOS1 USB diretta)"
              className="flex-1 sm:flex-none min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Stampa</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="hidden sm:inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span>Chiudi</span>
            </button>
          </div>
        </div>

        {/* A4 Paper Scrollable Area */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6 print:overflow-visible print:p-0">
          <div
            ref={previewContentRef}
            className="mx-auto max-w-[210mm] rounded-xl border border-slate-200 bg-white p-4 sm:p-8 shadow-sm print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none"
          >
            {children}
          </div>
        </div>
      </div>

      <BluetoothPrintModal
        open={bluetoothOpen}
        documentLabel={subtitle}
        defaultProtocol={defaultBluetoothProtocol}
        labelPreviewData={labelPreviewData}
        onClose={() => setBluetoothOpen(false)}
        onBuildEscPos={buildEscPosPayload}
        onBuildTspl={buildTsplPayload}
        onFallbackPrint={handleNativePrint}
        onFallbackDownloadPdf={handleDownload}
        onDownloadThermalLabelPdf={onDownloadThermalLabelPdf}
      />

      <RawBtPrintModal
        open={rawBtOpen}
        documentLabel={subtitle}
        labelPreviewData={labelPreviewData}
        onClose={() => setRawBtOpen(false)}
        onBuildCabJscript={buildCabJscriptPayload}
        onBuildTspl={buildTsplPayload}
        onBuildEscPos={buildEscPosPayload}
        onFallbackSystemPrint={handleNativePrint}
      />
    </>
  );
}
