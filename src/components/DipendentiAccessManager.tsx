import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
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
  UserCheck,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { AccessoDipendenteRecord } from '../types/haccp';
import {
  ACCESSI_DIPENDENTI_SETUP_SQL,
  formatDateTimeIT,
  formatDurationLabelIT,
  formatRemainingTimeIT,
  getSavedOperator,
  supabase,
} from '../lib/supabase';

interface DipendentiAccessManagerProps {
  onPreviewEmployeeToken?: (token: string) => void;
}

type EmpDurationUnit = 'ore' | 'giorni' | 'mesi';

interface LocalEmployeePass {
  tokenId: string;
  tokenHash: string;
  token?: string;
  nomeDipendente: string;
  ruolo: string;
  durataMinuti: number;
  createdAt: string;
  expiresAt: string;
  revocato: boolean;
}

const PRESET_EMP_DURATIONS: {
  label: string;
  value: number;
  unit: EmpDurationUnit;
  minutes: number;
}[] = [
  { label: '8 ore', value: 8, unit: 'ore', minutes: 480 },
  { label: '1 giorno', value: 1, unit: 'giorni', minutes: 1440 },
  { label: '7 giorni', value: 7, unit: 'giorni', minutes: 10080 },
  { label: '15 giorni', value: 15, unit: 'giorni', minutes: 21600 },
  { label: '30 giorni', value: 30, unit: 'giorni', minutes: 43200 },
  { label: '90 giorni', value: 90, unit: 'giorni', minutes: 129600 },
  { label: '1 anno', value: 365, unit: 'giorni', minutes: 525600 },
];

const LOCAL_EMP_PASSES_KEY = 'haccp_dipendenti_passes_v1';

function isMissingEmpTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  const code = (err.code || '').toUpperCase();
  const msg = (err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === '42501' ||
    msg.includes('accessi_dipendenti') ||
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

function toDatetimeLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(
    d.getDate()
  )}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DipendentiAccessManager({
  onPreviewEmployeeToken,
}: DipendentiAccessManagerProps) {
  const [nomeDipendente, setNomeDipendente] = useState('');
  const [ruolo, setRuolo] = useState('Operatore Laboratorio');
  const [durationValue, setDurationValue] = useState('30');
  const [durationUnit, setDurationUnit] = useState<EmpDurationUnit>('giorni');
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [dbPasses, setDbPasses] = useState<AccessoDipendenteRecord[]>([]);
  const [localPasses, setLocalPasses] = useState<LocalEmployeePass[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_EMP_PASSES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as LocalEmployeePass[];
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
    nomeDipendente: string;
    ruolo: string;
  } | null>(null);

  const [editingPassId, setEditingPassId] = useState<string | null>(null);
  const [editExpiryLocal, setEditExpiryLocal] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const computedMinutes = useMemo(() => {
    const parsed = Number.parseInt(durationValue, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    const multiplier =
      durationUnit === 'ore' ? 60 : durationUnit === 'giorni' ? 1440 : 43200;
    return parsed * multiplier;
  }, [durationValue, durationUnit]);

  const previewExpiryIso = useMemo(() => {
    if (computedMinutes < 1 || computedMinutes > 525600) return null;
    return new Date(nowMs + computedMinutes * 60_000).toISOString();
  }, [computedMinutes, nowMs]);

  const loadPassesFromSupabase = useCallback(async () => {
    setLoadingList(true);
    try {
      const { data, error } = await supabase
        .from('accessi_dipendenti')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        if (isMissingEmpTableError(error)) {
          setSqlSetupNeeded(true);
        }
        return;
      }

      setSqlSetupNeeded(false);
      setDbPasses((data as AccessoDipendenteRecord[]) || []);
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
      localStorage.setItem(LOCAL_EMP_PASSES_KEY, JSON.stringify(localPasses));
    } catch {
      // Ignore storage limits
    }
  }, [localPasses]);

  const handleSelectPreset = (
    preset: (typeof PRESET_EMP_DURATIONS)[number]
  ) => {
    setDurationValue(String(preset.value));
    setDurationUnit(preset.unit);
    setErrorMsg(null);
  };

  const handleCreatePass = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setStatusMsg(null);

    const trimmedName = nomeDipendente.trim();
    if (!trimmedName) {
      setErrorMsg('Inserisci il nome del dipendente.');
      return;
    }

    if (computedMinutes < 1 || computedMinutes > 525600) {
      setErrorMsg(
        'Imposta una durata valida tra 1 ora e 365 giorni (1 anno).'
      );
      return;
    }

    setCreating(true);
    try {
      const response = await fetch('/api/employee-access/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nomeDipendente: trimmedName,
          ruolo: ruolo.trim() || 'Operatore Laboratorio',
          durataMinuti: computedMinutes,
        }),
      });

      const payload = (await response.json()) as {
        token?: string;
        tokenId?: string;
        tokenHash?: string;
        createdAt?: string;
        expiresAt?: string;
        durataMinuti?: number;
        nomeDipendente?: string;
        ruolo?: string;
        error?: string;
      };

      if (
        !response.ok ||
        !payload.token ||
        !payload.tokenId ||
        !payload.tokenHash
      ) {
        setErrorMsg(
          payload.error || 'Impossibile generare il link per il dipendente.'
        );
        return;
      }

      const shareUrl = `${window.location.origin}/?dip=${encodeURIComponent(
        payload.token
      )}`;

      const createdAt = payload.createdAt || new Date().toISOString();
      const expiresAt =
        payload.expiresAt ||
        new Date(Date.now() + computedMinutes * 60_000).toISOString();
      const finalName = payload.nomeDipendente || trimmedName;
      const finalRole = payload.ruolo || 'Operatore Laboratorio';
      const finalDur = payload.durataMinuti || computedMinutes;

      setLatestGenerated({
        token: payload.token,
        url: shareUrl,
        tokenId: payload.tokenId,
        expiresAt,
        durataMinuti: finalDur,
        nomeDipendente: finalName,
        ruolo: finalRole,
      });

      setLocalPasses((prev) => [
        {
          tokenId: payload.tokenId!,
          tokenHash: payload.tokenHash!,
          token: payload.token!,
          nomeDipendente: finalName,
          ruolo: finalRole,
          durataMinuti: finalDur,
          createdAt,
          expiresAt,
          revocato: false,
        },
        ...prev.filter((p) => p.tokenId !== payload.tokenId),
      ]);

      const { error: dbErr } = await supabase
        .from('accessi_dipendenti')
        .insert([
          {
            token_id: payload.tokenId,
            token_hash: payload.tokenHash,
            nome_dipendente: finalName,
            ruolo: finalRole,
            durata_minuti: finalDur,
            scade_il: expiresAt,
            revocato: false,
            creato_da: getSavedOperator() || 'Morrone Cosimo',
          },
        ]);

      if (dbErr) {
        if (isMissingEmpTableError(dbErr)) {
          setSqlSetupNeeded(true);
          setStatusMsg(
            `Link creato per ${finalName}! Esegui lo script SQL sotto in Supabase per poter variare la scadenza o togliere l'accesso da qualsiasi dispositivo.`
          );
        } else {
          setStatusMsg(
            `Link generato, ma salvataggio su Supabase non riuscito: ${dbErr.message}`
          );
        }
      } else {
        setSqlSetupNeeded(false);
        setStatusMsg(
          `Accesso creato per ${finalName} (${formatDurationLabelIT(finalDur)}).`
        );
        await loadPassesFromSupabase();
      }

      setNomeDipendente('');
    } catch {
      setErrorMsg(
        'Errore di rete durante la generazione del link dipendente.'
      );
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
      setErrorMsg(
        'Copia automatica non consentita dal browser: seleziona manualmente il link.'
      );
    }
  };

  const handleShareLink = async (
    url: string,
    empName: string,
    expiresAt: string
  ) => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Accesso App HACCP — ${empName}`,
          text: `Link operativo Registro HACCP per ${empName} (valido fino al ${formatDateTimeIT(
            expiresAt
          )}):`,
          url,
        });
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyLink(url, 'latest');
  };

  const handleRevokePass = async (tokenId: string, empName: string) => {
    setRevokingId(tokenId);
    setErrorMsg(null);
    try {
      await fetch('/api/employee-access/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tokenId }),
      });

      setLocalPasses((prev) =>
        prev.map((p) => (p.tokenId === tokenId ? { ...p, revocato: true } : p))
      );

      if (latestGenerated?.tokenId === tokenId) {
        setLatestGenerated(null);
      }

      const { error } = await supabase
        .from('accessi_dipendenti')
        .update({ revocato: true })
        .eq('token_id', tokenId);

      if (error && isMissingEmpTableError(error)) {
        setSqlSetupNeeded(true);
      } else if (!error) {
        await loadPassesFromSupabase();
      }

      setStatusMsg(
        `Accesso tolto immediatamente a ${empName}. Il suo link non è più utilizzabile.`
      );
    } catch {
      setErrorMsg('Errore durante la revoca dell’accesso dipendente.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleStartEditExpiry = (tokenId: string, currentExpiresAt: string) => {
    setEditingPassId(tokenId);
    const futureFallback = new Date(Date.now() + 7 * 86400_000).toISOString();
    const targetIso =
      new Date(currentExpiresAt).getTime() > Date.now()
        ? currentExpiresAt
        : futureFallback;
    setEditExpiryLocal(toDatetimeLocalInput(targetIso));
    setErrorMsg(null);
  };

  const handleApplyQuickExtension = (minutesFromNow: number) => {
    const newIso = new Date(Date.now() + minutesFromNow * 60_000).toISOString();
    setEditExpiryLocal(toDatetimeLocalInput(newIso));
  };

  const handleSaveExpiryUpdate = async (
    tokenId: string,
    createdAt: string,
    empName: string
  ) => {
    if (!editExpiryLocal) {
      setErrorMsg('Seleziona una data e ora di scadenza valida.');
      return;
    }
    const newExpDate = new Date(editExpiryLocal);
    if (Number.isNaN(newExpDate.getTime()) || newExpDate.getTime() <= Date.now()) {
      setErrorMsg('La nuova scadenza deve essere futura rispetto ad adesso.');
      return;
    }

    setSavingEdit(true);
    setErrorMsg(null);
    try {
      const newExpiresIso = newExpDate.toISOString();
      const newDurMinutes = Math.max(
        1,
        Math.round(
          (newExpDate.getTime() - new Date(createdAt).getTime()) / 60_000
        )
      );

      const { error } = await supabase
        .from('accessi_dipendenti')
        .update({
          scade_il: newExpiresIso,
          durata_minuti: newDurMinutes,
          revocato: false,
        })
        .eq('token_id', tokenId);

      if (error) {
        if (isMissingEmpTableError(error)) {
          setSqlSetupNeeded(true);
          setErrorMsg(
            'Per variare la durata di un link già emesso, attiva prima la tabella accessi_dipendenti su Supabase con il pulsante SQL sopra.'
          );
        } else {
          setErrorMsg(`Aggiornamento scadenza non riuscito: ${error.message}`);
        }
        return;
      }

      setLocalPasses((prev) =>
        prev.map((p) =>
          p.tokenId === tokenId
            ? {
                ...p,
                expiresAt: newExpiresIso,
                durataMinuti: newDurMinutes,
                revocato: false,
              }
            : p
        )
      );

      setEditingPassId(null);
      await loadPassesFromSupabase();
      setStatusMsg(
        `Durata aggiornata per ${empName}: accesso valido fino al ${formatDateTimeIT(
          newExpiresIso
        )}.`
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopySql = async () => {
    const ok = await copyTextSafely(ACCESSI_DIPENDENTI_SETUP_SQL);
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
        nomeDipendente: string;
        ruolo: string;
        durataMinuti: number;
        createdAt: string;
        expiresAt: string;
        revocato: boolean;
        token?: string;
      }
    >();

    for (const row of dbPasses) {
      byId.set(row.token_id, {
        tokenId: row.token_id,
        nomeDipendente: row.nome_dipendente,
        ruolo: row.ruolo || 'Operatore Laboratorio',
        durataMinuti: row.durata_minuti,
        createdAt: row.created_at,
        expiresAt: row.scade_il,
        revocato: row.revocato,
      });
    }

    for (const local of localPasses) {
      const existing = byId.get(local.tokenId);
      if (existing) {
        existing.token = local.token;
      } else {
        byId.set(local.tokenId, {
          tokenId: local.tokenId,
          nomeDipendente: local.nomeDipendente,
          ruolo: local.ruolo,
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
  }, [dbPasses, localPasses]);

  return (
    <div className="space-y-6">
      {sqlSetupNeeded && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Database className="h-5 w-5 text-amber-800 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-bold text-amber-950">
                  Attiva la tabella{' '}
                  <code className="font-mono-tabular">accessi_dipendenti</code>{' '}
                  su Supabase
                </h3>
                <p className="text-xs sm:text-sm text-amber-900">
                  Eseguendo questo script nell’SQL Editor di Supabase potrai variare la durata in qualsiasi momento e togliere subito l’accesso a un dipendente anche a distanza.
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
                <span>
                  {copiedSql ? 'SQL Copiato!' : 'Copia SQL accessi_dipendenti'}
                </span>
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
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Crea Accesso a Tempo per Dipendente
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Il dipendente potrà registrare e modificare i controlli HACCP (Temperature, Pulizie, Olio, Abbattitore, Lotti, Allergeni), ma{' '}
              <span className="font-semibold text-slate-700">
                non potrà modificare o revocare gli accessi
              </span>
              . Potrai variare la scadenza o togliergli l’uso in qualsiasi momento.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="emp-name"
              className="block text-sm font-bold text-slate-800"
            >
              Nome e Cognome Dipendente *
            </label>
            <input
              id="emp-name"
              type="text"
              required
              maxLength={80}
              value={nomeDipendente}
              onChange={(e) => setNomeDipendente(e.target.value)}
              placeholder="Es. Mario Rossi"
              className="w-full min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="emp-role"
              className="block text-sm font-bold text-slate-800"
            >
              Ruolo / Reparto
            </label>
            <input
              id="emp-role"
              type="text"
              maxLength={80}
              value={ruolo}
              onChange={(e) => setRuolo(e.target.value)}
              placeholder="Es. Panettiere / Gastronomia / Banconista"
              className="w-full min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 text-base font-medium text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            />
          </div>
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-bold text-slate-800">
            Durata iniziale autorizzazione
          </label>
          <div className="flex flex-wrap gap-2">
            {PRESET_EMP_DURATIONS.map((preset) => {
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div className="space-y-1.5">
            <label
              htmlFor="emp-duration-val"
              className="block text-sm font-bold text-slate-800"
            >
              Durata personalizzata *
            </label>
            <input
              id="emp-duration-val"
              type="number"
              min={1}
              max={
                durationUnit === 'ore'
                  ? 8760
                  : durationUnit === 'giorni'
                  ? 365
                  : 12
              }
              required
              value={durationValue}
              onChange={(e) => setDurationValue(e.target.value)}
              className="w-full min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 font-mono-tabular text-base font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="emp-duration-unit"
              className="block text-sm font-bold text-slate-800"
            >
              Unità di tempo
            </label>
            <select
              id="emp-duration-unit"
              value={durationUnit}
              onChange={(e) => setDurationUnit(e.target.value as EmpDurationUnit)}
              className="w-full min-h-[50px] rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none focus:ring-2 focus:ring-[#0F294A]/20"
            >
              <option value="ore">Ore</option>
              <option value="giorni">Giorni (max 365)</option>
              <option value="mesi">Mesi (da 30 giorni, max 12)</option>
            </select>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:text-sm text-slate-700 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#0F294A] shrink-0" />
            <span>
              {computedMinutes >= 1 && computedMinutes <= 525600 ? (
                <>
                  Validità:{' '}
                  <strong className="text-slate-900">
                    {formatDurationLabelIT(computedMinutes)}
                  </strong>
                </>
              ) : (
                <span className="text-red-700 font-semibold">
                  Durata fuori limite (massimo 365 giorni)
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
          disabled={creating || computedMinutes < 1 || computedMinutes > 525600}
          className="w-full min-h-[54px] rounded-xl bg-[#0F294A] px-6 py-3 text-base font-bold text-white hover:bg-[#173B68] active:scale-[0.99] transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
        >
          <Link2 className="h-5 w-5" />
          <span>
            {creating
              ? 'Generazione accesso...'
              : 'Genera Link Operativo Dipendente'}
          </span>
        </button>
      </form>

      {/* Newly Generated Card */}
      {latestGenerated && (
        <section className="rounded-2xl border-2 border-emerald-500 bg-emerald-50/60 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-bold text-white">
                <UserCheck className="h-3.5 w-3.5" />
                <span>Accesso Dipendente Pronto</span>
              </span>
              <h4 className="text-base font-bold text-slate-900 mt-2">
                {latestGenerated.nomeDipendente}{' '}
                <span className="text-xs font-semibold text-slate-600">
                  · {latestGenerated.ruolo}
                </span>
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
              <span>
                {copiedLinkId === 'latest' ? 'Link Copiato!' : 'Copia Link'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                void handleShareLink(
                  latestGenerated.url,
                  latestGenerated.nomeDipendente,
                  latestGenerated.expiresAt
                )
              }
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Share2 className="h-4 w-4 text-[#0F294A]" />
              <span>Invia al Dipendente</span>
            </button>

            {onPreviewEmployeeToken && (
              <button
                type="button"
                onClick={() => onPreviewEmployeeToken(latestGenerated.token)}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-sm font-bold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
              >
                <Eye className="h-4 w-4" />
                <span>Anteprima Vista Dipendente</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Employee Passes Management */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Dipendenti Autorizzati ({mergedPasses.length})
            </h3>
            <p className="text-xs text-slate-500">
              Varia la durata o togli immediatamente l’accesso quando un dipendente cessa il rapporto di lavoro.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadPassesFromSupabase()}
            disabled={loadingList}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`}
            />
            <span>Aggiorna</span>
          </button>
        </div>

        {mergedPasses.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            Nessun accesso dipendente creato finora.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {mergedPasses.map((pass) => {
              const expMs = new Date(pass.expiresAt).getTime();
              const isExpired = Number.isNaN(expMs) || expMs <= nowMs;
              const isActive = !pass.revocato && !isExpired;
              const isEditingThis = editingPassId === pass.tokenId;
              const passUrl = pass.token
                ? `${window.location.origin}/?dip=${encodeURIComponent(pass.token)}`
                : null;

              return (
                <div key={pass.tokenId} className="py-4 space-y-3">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm sm:text-base text-slate-900">
                          {pass.nomeDipendente}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          · {pass.ruolo}
                        </span>
                        {pass.revocato ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
                            <UserMinus className="h-3.5 w-3.5" />
                            <span>Accesso Tolto (Revocato)</span>
                          </span>
                        ) : isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 font-mono-tabular">
                            <Clock className="h-3.5 w-3.5" />
                            <span>
                              Attivo · {formatRemainingTimeIT(pass.expiresAt, nowMs)}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            <span>Scaduto</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 font-mono-tabular">
                        Creato: {formatDateTimeIT(pass.createdAt)} · Scadenza:{' '}
                        {formatDateTimeIT(pass.expiresAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isActive && passUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyLink(passUrl, pass.tokenId)
                            }
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                          >
                            {copiedLinkId === pass.tokenId ? (
                              <Check className="h-3.5 w-3.5 text-emerald-700" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                            <span>
                              {copiedLinkId === pass.tokenId
                                ? 'Copiato'
                                : 'Copia Link'}
                            </span>
                          </button>
                          {onPreviewEmployeeToken && pass.token && (
                            <button
                              type="button"
                              onClick={() =>
                                onPreviewEmployeeToken(pass.token!)
                              }
                              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-[#0F294A] hover:bg-blue-50 cursor-pointer"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Anteprima</span>
                            </button>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          isEditingThis
                            ? setEditingPassId(null)
                            : handleStartEditExpiry(
                                pass.tokenId,
                                pass.expiresAt
                              )
                        }
                        className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-[#0F294A]/30 bg-blue-50/70 px-3 text-xs font-bold text-[#0F294A] hover:bg-blue-100 cursor-pointer"
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        <span>
                          {isEditingThis
                            ? 'Chiudi Modifica'
                            : pass.revocato || isExpired
                            ? 'Riattiva / Varia Durata'
                            : 'Varia Durata'}
                        </span>
                      </button>

                      {!pass.revocato && (
                        <button
                          type="button"
                          disabled={revokingId === pass.tokenId}
                          onClick={() =>
                            void handleRevokePass(
                              pass.tokenId,
                              pass.nomeDipendente
                            )
                          }
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-800 hover:bg-red-100 cursor-pointer disabled:opacity-50"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                          <span>
                            {revokingId === pass.tokenId
                              ? 'Revoca...'
                              : 'Togli Accesso'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Edit Duration / Reactivate Panel */}
                  {isEditingThis && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-700">
                          Imposta rapidamente da ora:
                        </span>
                        <button
                          type="button"
                          onClick={() => handleApplyQuickExtension(480)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          +8 ore
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyQuickExtension(1440)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          +1 giorno
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyQuickExtension(10080)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          +7 giorni
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyQuickExtension(43200)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          +30 giorni
                        </button>
                      </div>

                      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                        <div className="flex-1 space-y-1">
                          <label
                            htmlFor={`edit-exp-${pass.tokenId}`}
                            className="block text-xs font-bold text-slate-700"
                          >
                            Nuova data e ora di scadenza
                          </label>
                          <input
                            id={`edit-exp-${pass.tokenId}`}
                            type="datetime-local"
                            value={editExpiryLocal}
                            onChange={(e) => setEditExpiryLocal(e.target.value)}
                            className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono-tabular text-sm font-bold text-slate-900"
                          />
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() =>
                              void handleSaveExpiryUpdate(
                                pass.tokenId,
                                pass.createdAt,
                                pass.nomeDipendente
                              )
                            }
                            className="min-h-[44px] rounded-xl bg-[#0F294A] px-4 text-xs sm:text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer disabled:opacity-50"
                          >
                            {savingEdit
                              ? 'Salvataggio...'
                              : 'Salva Nuova Scadenza'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPassId(null)}
                            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Annulla
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
