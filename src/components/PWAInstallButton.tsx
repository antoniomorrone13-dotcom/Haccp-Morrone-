import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#0F294A] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#173B68] whitespace-nowrap shrink-0 cursor-pointer'
            : 'w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#173B68] transition-colors cursor-pointer'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Installa App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-[#0F294A] hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer'
              : 'w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-bold text-[#0F294A] hover:bg-slate-100 transition-colors cursor-pointer'
          }
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>{compact ? 'Installa' : 'Installa su iPhone / iPad'}</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          >
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F294A] text-white shrink-0">
                    <Smartphone className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-slate-900">
                    Installa HACCP Morrone su iOS
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Chiudi"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <ol className="space-y-2.5 text-sm text-slate-700 list-decimal pl-5">
                <li>
                  Tocca il pulsante{' '}
                  <strong className="inline-flex items-center gap-1 text-[#0F294A]">
                    <Share className="h-3.5 w-3.5" /> Condividi
                  </strong>{' '}
                  nella barra di Safari.
                </li>
                <li>
                  Scorri verso il basso e seleziona{' '}
                  <strong>Aggiungi a schermata Home</strong>.
                </li>
                <li>
                  Tocca <strong>Aggiungi</strong> in alto a destra per installare l&apos;app.
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[46px] rounded-xl bg-[#0F294A] px-4 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
              >
                Ho capito
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
