import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  Eye,
  Link2,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { AccessoUslRecord } from '../types/haccp';
import {
  ACCESSI_USL_SETUP_SQL,
  formatDateTimeIT,
  formatDurationLabelIT,
  formatRemainingTimeIT,
  getSavedOperator,
  supabase,
} from '../lib/supabase';

interface UslAccessManagerProps {
  onPreviewUslToken?: (token: string) => void;
}

type DurationUnit = 'minuti' | 'ore' | 'giorni';

interface LocalSessionPass {
  tokenId: string;
  tokenHash: string;
  token?: string;
  etichetta: string;
  durataMinuti: number;
  createdAt: string;
  expiresAt: string;
  revocato: boolean;
}

const PRESET_DURATIONS: { label: string; value: number; unit: DurationUnit; minutes: number }[] = [
  { label: '15 min', value: 15, unit: 'minuti', minutes: 15 },
  { label: '30 min', value: 30, unit: 'minuti', minutes: 30 },
  { label: '1 ora', value: 1, unit: 'ore', minutes: 60 },
  { label: '2 ore', value: 2, unit: 'ore', minutes: 120 },
  { label: '4 ore', value: 4, unit: 'ore', minutes: 240 },
  { label: '24 ore', value: 24, unit: 'ore', minutes: 1440 },
  { label: '7 giorni', value: 7, unit: 'giorni', minutes: 10080 },
];

const SESSION_PASSES_KEY = 'haccp_usl_session_passes_v1';

function isMissingUslTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42501' ||
    msg.includes('accessi_usl') ||
    msg.includes('does not exist') ||
    msg.includes('permission denied')
  );
}

async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function UslAccessManager({ onPreviewUslToken }: UslAccessManagerProps) {
  const [durationValue, setDurationValue] = useState<string>('2');
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('ore');
  const [etichetta, setEtichetta] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [dbPasses, setDbPasses] = useState<AccessoUslRecord[]>([]);
  const [sessionPasses, setSessionPasses] = useState<LocalSessionPass[]>(() => {
    try {
      const raw = sessionStorage.getItem(SESSION_PASSES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as LocalSessionPass[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [loadingList, setLoadingList] = useState(false);
  const [sqlSetupNeeded, setSqlSetupNeeded] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const [latestGenerated, setLatestGenerated] = useState<{
    token: string;
    url: string;
    tokenId: string;
    expiresAt: string;
    durataMinuti: number;
    etichetta: string;
  } | null>(null);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const computedMinutes = useMemo(() => {
    const parsed = Number.parseInt(durationValue, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    const multiplier =
      durationUnit === 'minuti' ? 1 : durationUnit === 'ore' ? 60 : 1440;
    return parsed * multiplier;
  }, [durationValue, durationUnit]);

  const previewExpiryIso = useMemo(() => {
    if (computedMinutes <= 0 || computedMinutes > 43200) return null;
    return new Date(nowMs + computedMinutes * 60_000).toISOString();
  }, [computedMinutes, nowMs]);

  const loadPassesFromSupabase = useCallback(async () => {
    setLoadingList(true);
    try {
      const { data, error } = await supabase
        .from('accessi_usl')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) {
        if (isMissingUslTableError(error)) {
          setSqlSetupNeeded(true);
        }
        return;
      }

      setSqlSetupNeeded(false);
      setDbPasses((data as AccessoUslRecord[]) || []);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadPassesFromSupabase();
  }, [loadPassesFromSupabase]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(SESSION_PASSES_KEY, JSON.stringify(sessionPasses));
    } catch {
      // Ignore storage limits
    }
  }, [sessionPasses]);

  const handleSelectPreset = (preset: (typeof PRESET_DURATIONS)[number]) => {
    setDurationValue(String(preset.value));
    setDurationUnit(preset.unit);
    setErrorMsg(null);
  };

  const handleCreatePass = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    if (computedMinutes < 1 || computedMinutes > 43200) {
      setErrorMsg(
        'Imposta una durata valida tra 1 minuto e 30 giorni (43.200 minuti).'
      );
      return;
    }

    setCreating(true);
    try {
      const response = await fetch('/api/usl-access/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          durataMinuti: computedMinutes,
          etichetta: etichetta.trim() || 'Controllo USL / ASL',
        }),
      });

      const payload = (await response.json()) as {
        token?: string;
        tokenId?: string;
        tokenHash?: string;
        createdAt?: string;
        expiresAt?: string;
        durataMinuti?: number;
        etichetta?: string;
        error?: string;
      };

      if (!response.ok || !payload.token || !payload.tokenId || !payload.tokenHash) {
        setErrorMsg(payload.error || 'Impossibile generare il link temporaneo.');
        return;
      }

      const shareUrl = `${window.location.origin}/?usl=${encodeURIComponent(
        payload.token
      )}`;

      const createdAt = payload.createdAt || new Date().toISOString();
      const expiresAt =
        payload.expiresAt ||
        new Date(Date.now() + computedMinutes * 60_000).toISOString();
      const finalLabel = payload.etichetta || 'Controllo USL / ASL';
      const finalDur = payload.durataMinuti || computedMinutes;

      setLatestGenerated({
        token: payload.token,
        url: shareUrl,
        tokenId: payload.tokenId,
        expiresAt,
        durataMinuti: finalDur,
        etichetta: finalLabel,
      });

      setSessionPasses((prev) => [
        {
          tokenId: payload.tokenId!,
          tokenHash: payload.tokenHash!,
          token: payload.token!,
          etichetta: finalLabel,
          durataMinuti: finalDur,
          createdAt,
          expiresAt,
          revocato: false,
        },
        ...prev.filter((p) => p.tokenId !== payload.tokenId),
      ]);

      const { error: dbErr } = await supabase.from('accessi_usl').insert([
        {
          token_id: payload.tokenId,
          token_hash: payload.tokenHash,
          etichetta: finalLabel,
          durata_minuti: finalDur,
          scade_il: expiresAt,
          revocato: false,
          operatore: getSavedOperator() || 'Morrone Cosimo',
        },
      ]);

      if (dbErr) {
        if (isMissingUslTableError(dbErr)) {
          setSqlSetupNeeded(true);
          setStatusMsg(
            'Link temporaneo generato! Esegui lo script SQL sotto in Supabase se vuoi condividere il link su altri dispositivi o revocarlo da remoto.'
          );
        } else {
          setStatusMsg(
            `Link generato, ma registrazione storico su Supabase non riuscita: ${dbErr.message}`
          );
        }
      } else {
        setSqlSetupNeeded(false);
        setStatusMsg(
          `Link temporaneo USL creato per ${formatDurationLabelIT(finalDur)}.`
        );
        await loadPassesFromSupabase();
      }

      setEtichetta('');
    } catch {
      setErrorMsg('Errore di rete durante la generazione del link temporaneo.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLink = async (url: string, key: string) => {
    const ok = await copyTextSafely(url);
    if (ok) {
      setCopiedLinkId(key);
      window.setTimeout(() => setCopiedLinkId(null), 2500);
    } else {
      setErrorMsg('Copia automatica non consentita dal browser: seleziona manualmente il link.');
    }
  };

  const handleShareLink = async (url: string, label: string, expiresAt: string) => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Accesso Controllo USL — ${label}`,
          text: `Registro HACCP Panificio Morrone Cosimo (sola lettura, valido fino al ${formatDateTimeIT(
            expiresAt
          )}):`,
          url,
        });
        return;
      } catch {
        // Fallback to copy if share cancelled or blocked in iframe
      }
    }
    await handleCopyLink(url, 'latest');
  };

  const handleRevokePass = async (tokenId: string) => {
    setRevokingId(tokenId);
    setErrorMsg(null);
    try {
      await fetch('/api/usl-access/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenId }),
      });

      setSessionPasses((prev) =>
        prev.map((p) => (p.tokenId === tokenId ? { ...p, revocato: true } : p))
      );

      if (latestGenerated?.tokenId === tokenId) {
        setLatestGenerated(null);
      }

      const { error } = await supabase
        .from('accessi_usl')
        .update({ revocato: true })
        .eq('token_id', tokenId);

      if (!error) {
        await loadPassesFromSupabase();
      }
      setStatusMsg('Accesso temporaneo revocato immediatamente.');
    } catch {
      setErrorMsg('Errore durante la revoca del link.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopySql = async () => {
    const ok = await copyTextSafely(ACCESSI_USL_SETUP_SQL);
    if (ok) {
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 3000);
    }
  };

  const mergedPasses = useMemo(() => {
    const byId = new Map<
      string,
      {
        tokenId: string;
        etichetta: string;
        durataMinuti: number;
        createdAt: string;
        expiresAt: string;
        revocato: boolean;
        token?: string;
        operatore?: string | null;
      }
    >();

    for (const row of dbPasses) {
      byId.set(row.token_id, {
        tokenId: row.token_id,
        etichetta: row.etichetta || 'Controllo USL / ASL',
        durataMinuti: row.durata_minuti,
        createdAt: row.created_at,
        expiresAt: row.scade_il,
        revocato: row.revocato,
        operatore: row.operatore,
      });
    }

    for (const local of sessionPasses) {
      const existing = byId.get(local.tokenId);
      if (existing) {
        existing.token = local.token;
        existing.revocato = existing.revocato || local.revocato;
      } else {
        byId.set(local.tokenId, {
          tokenId: local.tokenId,
          etichetta: local.etichetta,
          durataMinuti: local.durataMinuti,
          createdAt: local.createdAt,
          expiresAt: local.expiresAt,
          revocato: local.revocato,
          token: local.token,
        });
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [dbPasses, sessionPasses]);

  return (
    <div className="space-y-6">
      {/* SQL Notice if accessi_usl table is not yet created */}
      {sqlSetupNeeded && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Database className="h-5 w-5 text-amber-800 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-bold text-amber-950">
                  Attiva la tabella <code className="font-mono-tabular">accessi_usl</code> su Supabase (consigliato)
                </h3>
                <p className="text-xs sm:text-sm text-amber-900">
                  I link funzionano già su questa sessione, ma eseguendo questo script nell’SQL Editor di Supabase i pass temporanei restano validi su tutti i dispositivi e puoi revocarli in tempo reale ovunque.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopySql}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-amber-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-950 cursor-pointer"
              >
                {copiedSql ? (
                  <Check className="h-4 w-4" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
                <span>{copiedSql ? 'SQL Copiato!' : 'Copia SQL accessi_usl'}</span>
              </button>
              <button
                type="button"
                onClick={() => void loadPassesFromSupabase()}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Riprova</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Generator Card */}
      <form
        onSubmit={handleCreatePass}
        className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-start gap-3 pb-4 border-b border-slate-100">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F294A] text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Genera Link Temporaneo per Controllo USL / ASL
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Chi riceve il link potrà consultare e scaricare in PDF i registri HACCP (Temperature, Pulizie, Olio, Lotti, Libro Allergeni) in modalità{' '}
              <span className="font-semibold text-slate-700">sola lettura</span> solo per la durata che imposti qui.
            </p>
          </div>
        </div>

        {/* Preset Durations */}
        <div className="space-y-2">
          <label className="block text-sm font-bold text-slate-800">
            Durata rapida predefinita
          </label>
          <div className="flex flex-wrap gap-2">
            {PRESET_DURATIONS.map((preset) => {
              const active = computedMinutes === preset.minutes;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => handleSelectPreset(preset)}
                  className={`min-h-[44px] rounded-xl px-4 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0F294A] text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Duration + Label */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-3 space-y-1.5">
            <label
              htmlFor="usl-duration-val"
              className="block text-sm font-bold text-slate-800"
            >
              Durata personalizzata *
            </label>
            <input
              id="usl-duration-val"
              type="number"
              min={1}
              max={durationUnit === 'minuti' ? 43200 : durationUnit === 'ore' ? 720 : 30}
              required
              value={durationValue}
              onChange={(e) => setDurationValue(e.target.value)}
              className="w-full min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 font-mono-tabular text-base font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            />
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <label
              htmlFor="usl-duration-unit"
              className="block text-sm font-bold text-slate-800"
            >
              Unità di tempo
            </label>
            <select
              id="usl-duration-unit"
              value={durationUnit}
              onChange={(e) => setDurationUnit(e.target.value as DurationUnit)}
              className="w-full min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            >
              <option value="minuti">Minuti</option>
              <option value="ore">Ore</option>
              <option value="giorni">Giorni (max 30)</option>
            </select>
          </div>

          <div className="lg:col-span-6 space-y-1.5">
            <label
              htmlFor="usl-label"
              className="block text-sm font-bold text-slate-800"
            >
              Nota / Riferimento ispezione (opzionale)
            </label>
            <input
              id="usl-label"
              type="text"
              maxLength={120}
              value={etichetta}
              onChange={(e) => setEtichetta(e.target.value)}
              placeholder="Es. Controllo ASL Taranto — Verifica semestrale"
              className="w-full min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:text-sm text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#0F294A] shrink-0" />
            <span>
              {computedMinutes >= 1 && computedMinutes <= 43200 ? (
                <>
                  Validità:{' '}
                  <strong className="text-slate-900">
                    {formatDurationLabelIT(computedMinutes)}
                  </strong>
                </>
              ) : (
                <span className="text-red-700 font-semibold">
                  Durata fuori limite (min 1 minuto · max 30 giorni)
                </span>
              )}
            </span>
          </div>
          {previewExpiryIso && (
            <span className="font-mono-tabular text-xs font-semibold text-slate-600">
              Scadenza prevista: {formatDateTimeIT(previewExpiryIso)}
            </span>
          )}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900 flex items-center gap-2"
          >
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950 flex items-center gap-2"
          >
            <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={creating || computedMinutes < 1 || computedMinutes > 43200}
          className="w-full min-h-[54px] rounded-xl bg-[#0F294A] px-6 py-3 text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
        >
          <Link2 className="h-5 w-5" />
          <span>
            {creating
              ? 'Generazione link sicuro...'
              : 'Genera Link Temporaneo per USL'}
          </span>
        </button>
      </form>

      {/* Newly Generated Link Card */}
      {latestGenerated && (
        <section className="rounded-2xl border-2 border-emerald-500 bg-emerald-50/60 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-bold text-white">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Link Pronto per l’Invio</span>
              </span>
              <h4 className="text-base font-bold text-slate-900 mt-2">
                {latestGenerated.etichetta}
              </h4>
            </div>
            <div className="text-xs sm:text-right text-slate-700">
              <div>
                Tempo residuo:{' '}
                <strong className="font-mono-tabular text-emerald-800">
                  {formatRemainingTimeIT(latestGenerated.expiresAt, nowMs)}
                </strong>
              </div>
              <div className="font-mono-tabular text-slate-500">
                Scade il {formatDateTimeIT(latestGenerated.expiresAt)}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-white p-3 font-mono-tabular text-xs text-slate-800 break-all select-all">
            {latestGenerated.url}
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => handleCopyLink(latestGenerated.url, 'latest')}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-4 py-2 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
            >
              {copiedLinkId === 'latest' ? (
                <Check className="h-4 w-4" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              <span>{copiedLinkId === 'latest' ? 'Link Copiato!' : 'Copia Link'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void handleShareLink(
                  latestGenerated.url,
                  latestGenerated.etichetta,
                  latestGenerated.expiresAt
                )
              }
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Share2 className="h-4 w-4 text-[#0F294A]" />
              <span>Invia / Condividi</span>
            </button>

            {onPreviewUslToken && (
              <button
                type="button"
                onClick={() => onPreviewUslToken(latestGenerated.token)}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-bold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
              >
                <Eye className="h-4 w-4" />
                <span>Anteprima Vista USL</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Active & Past Passes History */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Storico Link Temporanei USL
            </h3>
            <p className="text-xs text-slate-500">
              Puoi revocare in qualsiasi momento un accesso attivo prima della scadenza naturale.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPassesFromSupabase()}
            disabled={loadingList}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>Aggiorna</span>
          </button>
        </div>

        {mergedPasses.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Nessun link temporaneo USL generato finora.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {mergedPasses.map((pass) => {
              const expMs = new Date(pass.expiresAt).getTime();
              const isExpired = Number.isNaN(expMs) || expMs <= nowMs;
              const isActive = !pass.revocato && !isExpired;
              const passUrl = pass.token
                ? `${window.location.origin}/?usl=${encodeURIComponent(pass.token)}`
                : null;

              return (
                <div
                  key={pass.tokenId}
                  className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm sm:text-base text-slate-900">
                        {pass.etichetta}
                      </span>
                      {pass.revocato ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Revocato</span>
                        </span>
                      ) : isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 font-mono-tabular">
                          <Clock className="h-3.5 w-3.5" />
                          <span>Attivo · {formatRemainingTimeIT(pass.expiresAt, nowMs)}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          <span>Scaduto</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-slate-500 font-mono-tabular">
                      Creato: {formatDateTimeIT(pass.createdAt)} · Durata:{' '}
                      {formatDurationLabelIT(pass.durataMinuti)} · Scadenza:{' '}
                      {formatDateTimeIT(pass.expiresAt)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isActive && passUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleCopyLink(passUrl, pass.tokenId)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          {copiedLinkId === pass.tokenId ? (
                            <Check className="h-3.5 w-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {copiedLinkId === pass.tokenId ? 'Copiato' : 'Copia Link'}
                          </span>
                        </button>
                        {onPreviewUslToken && pass.token && (
                          <button
                            type="button"
                            onClick={() => onPreviewUslToken(pass.token!)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-[#0F294A] hover:bg-blue-50 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>Anteprima</span>
                          </button>
                        )}
                      </>
                    )}

                    {isActive && (
                      <button
                        type="button"
                        disabled={revokingId === pass.tokenId}
                        onClick={() => void handleRevokePass(pass.tokenId)}
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-800 hover:bg-red-100 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        <span>
                          {revokingId === pass.tokenId
                            ? 'Revoca...'
                            : 'Revoca Subito'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
