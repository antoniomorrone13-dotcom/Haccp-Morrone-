import { useState } from 'react';
import { AlertTriangle, Check, Copy, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { SUPABASE_SETUP_SQL } from '../lib/supabase';

interface SupabaseSetupBannerProps {
  errorMessage: string;
  isPermissionDenied: boolean;
  onRetry: () => void;
}

export function SupabaseSetupBanner({
  errorMessage,
  isPermissionDenied,
  onRetry,
}: SupabaseSetupBannerProps) {
  const [copied, setCopied] = useState(false);
  const [showSql, setShowSql] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SETUP_SQL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setShowSql(true);
    }
  };

  return (
    <div className="no-print mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 sm:p-5 text-slate-900">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm sm:text-base font-bold text-red-950">
              {isPermissionDenied
                ? 'Permessi Supabase (ruolo anon) da abilitare'
                : 'Errore di connessione a Supabase'}
            </h3>
            <p className="text-xs sm:text-sm text-red-900/90 leading-relaxed">
              {isPermissionDenied
                ? 'Il database Supabase è collegato, ma le tabelle o il bucket "etichette" bloccano ancora l’accesso al ruolo anon. Esegui lo script SQL nell’editor di Supabase e poi premi Riprova.'
                : errorMessage}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isPermissionDenied && (
            <>
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-red-900 hover:bg-red-100/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-700" /> : <Copy className="h-4 w-4" />}
                <span>{copied ? 'SQL Copiato' : 'Copia SQL Permessi'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSql((v) => !v)}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white/80 px-3 py-2 text-xs sm:text-sm font-medium text-red-900 hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{showSql ? 'Nascondi SQL' : 'Mostra SQL'}</span>
                {showSql ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Riprova</span>
          </button>
        </div>
      </div>

      {isPermissionDenied && showSql && (
        <pre className="mt-4 max-h-64 overflow-auto rounded-xl border border-red-200 bg-slate-950 p-4 text-xs font-mono-tabular text-slate-100 leading-relaxed">
          {SUPABASE_SETUP_SQL}
        </pre>
      )}
    </div>
  );
}
