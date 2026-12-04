import { ReactNode, useEffect, useState } from 'react';
import { CheckCircle2, Download, Printer, X } from 'lucide-react';

interface PrintPreviewModalProps {
  open: boolean;
  subtitle?: string;
  onClose: () => void;
  onDownloadPdf: () => void;
  children: ReactNode;
}

export function PrintPreviewModal({
  open,
  subtitle,
  onClose,
  onDownloadPdf,
  children,
}: PrintPreviewModalProps) {
  const [pdfDownloaded, setPdfDownloaded] = useState(false);

  useEffect(() => {
    if (!open) {
      setPdfDownloaded(false);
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

  return (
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
            onClick={handleNativePrint}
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
        <div className="mx-auto max-w-[210mm] rounded-xl border border-slate-200 bg-white p-4 sm:p-8 shadow-sm print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
          {children}
        </div>
      </div>
    </div>
  );
}
