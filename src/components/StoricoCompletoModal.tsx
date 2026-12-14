import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  History,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  AbbattitoreLottoRecord,
  ControlloOlioRecord,
  LottoProdottoFinitoRecord,
  PuliziaRecord,
  TemperatureRecord,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  formatDateIT,
  formatDateStringIT,
  formatDateTimeIT,
  getTodayDateKey,
  supabase,
} from '../lib/supabase';

interface StoricoCompletoModalProps {
  open: boolean;
  onClose: () => void;
  onSupabaseError?: (error: unknown) => void;
}

type CategoryFilter =
  | 'tutte'
  | 'temperature'
  | 'pulizie'
  | 'olio'
  | 'abbattitore'
  | 'lotti_pf';

interface UnifiedHistoryRow {
  uid: string;
  category: Exclude<CategoryFilter, 'tutte'>;
  categoryLabel: string;
  created_at: string;
  dateKey: string;
  title: string;
  subtitle: string;
  valueLabel: string;
  operatore: string;
  status: 'ok' | 'anomaly' | 'info';
  statusLabel: string;
}

async function fetchAllRowsFromStart<T>(table: string): Promise<T[]> {
  const pageSize = 1000;
  const maxPages = 15;
  const allRows: T[] = [];

  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      throw error;
    }

    const chunk = (data as T[]) || [];
    allRows.push(...chunk);
    if (chunk.length < pageSize) {
      break;
    }
  }

  return allRows;
}

function escapeCsvField(val: string): string {
  const clean = val.replace(/\r?\n/g, ' ');
  if (clean.includes(';') || clean.includes('"') || clean.includes(',')) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function StoricoCompletoModal({
  open,
  onClose,
  onSupabaseError,
}: StoricoCompletoModalProps) {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rows, setRows] = useState<UnifiedHistoryRow[]>([]);

  const [category, setCategory] = useState<CategoryFilter>('tutte');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(120);

  const loadAllHistory = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [temps, pulizie, olio, abbattitore, lottiPf] = await Promise.all([
        fetchAllRowsFromStart<TemperatureRecord>('temperature'),
        fetchAllRowsFromStart<PuliziaRecord>('pulizie'),
        fetchAllRowsFromStart<ControlloOlioRecord>('controllo_olio'),
        fetchAllRowsFromStart<AbbattitoreLottoRecord>('abbattitore_lotti'),
        fetchAllRowsFromStart<LottoProdottoFinitoRecord>('lotti_prodotti_finiti'),
      ]);

      const unified: UnifiedHistoryRow[] = [];

      for (const t of temps) {
        unified.push({
          uid: `temp-${t.id}`,
          category: 'temperature',
          categoryLabel: 'Temperatura',
          created_at: t.created_at,
          dateKey: getTodayDateKey(new Date(t.created_at)),
          title: t.attrezzatura,
          subtitle: t.azione_correttiva
            ? `${t.zona} · Azione: ${t.azione_correttiva}`
            : t.zona,
          valueLabel: `${t.valore > 0 ? `+${t.valore}` : t.valore} °C`,
          operatore: t.operatore || '—',
          status: t.conforme ? 'ok' : 'anomaly',
          statusLabel: t.conforme ? 'Conforme' : 'Fuori soglia',
        });
      }

      for (const p of pulizie) {
        const isMonthly =
          p.frequenza === 'mensile' || p.zona === ZONA_PULIZIE_MENSILI;
        const isWeekly =
          p.frequenza === 'settimanale' || p.zona === ZONA_PULIZIE_SETTIMANALI;
        const freqLabel = isMonthly
          ? 'Mensile'
          : isWeekly
          ? 'Settimanale'
          : 'Giornaliera';
        unified.push({
          uid: `pul-${p.id}`,
          category: 'pulizie',
          categoryLabel: 'Pulizia',
          created_at: p.created_at,
          dateKey: getTodayDateKey(new Date(p.created_at)),
          title: p.elemento,
          subtitle: p.zona,
          valueLabel: freqLabel,
          operatore: p.operatore || '—',
          status: 'ok',
          statusLabel: 'Eseguita',
        });
      }

      for (const o of olio) {
        unified.push({
          uid: `olio-${o.id}`,
          category: 'olio',
          categoryLabel: 'Controllo Olio',
          created_at: o.created_at,
          dateKey: getTodayDateKey(new Date(o.created_at)),
          title: o.friggitrice,
          subtitle: o.tipo_operazione,
          valueLabel:
            o.valore_tpm !== null && o.valore_tpm !== undefined
              ? `${o.valore_tpm}% TPM`
              : o.tipo_operazione.toLowerCase().includes('cambio')
              ? 'Cambio olio'
              : 'Filtrazione',
          operatore: o.operatore || '—',
          status: o.conforme ? 'ok' : 'anomaly',
          statusLabel: o.conforme ? 'Conforme' : 'TPM > 25%',
        });
      }

      for (const a of abbattitore) {
        unified.push({
          uid: `abb-${a.id}`,
          category: 'abbattitore',
          categoryLabel: a.tipo,
          created_at: a.created_at,
          dateKey: getTodayDateKey(new Date(a.created_at)),
          title: a.prodotto,
          subtitle: a.dettagli,
          valueLabel: a.foto_url ? 'Con foto etichetta' : a.tipo,
          operatore: a.operatore || '—',
          status: 'info',
          statusLabel: 'Registrato',
        });
      }

      for (const pf of lottiPf) {
        const scadTxt = pf.data_scadenza
          ? `Scad. ${formatDateStringIT(pf.data_scadenza)}`
          : 'Senza scadenza';
        unified.push({
          uid: `pf-${pf.id}`,
          category: 'lotti_pf',
          categoryLabel: 'Lotto Prodotto',
          created_at: pf.created_at,
          dateKey: getTodayDateKey(new Date(pf.created_at)),
          title: `${pf.nome_prodotto} (${pf.codice_lotto})`,
          subtitle: scadTxt,
          valueLabel: pf.codice_lotto,
          operatore: pf.operatore || 'Morrone Cosimo',
          status: 'ok',
          statusLabel: 'Tracciato',
        });
      }

      unified.sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setRows(unified);
    } catch (err) {
      onSupabaseError?.(err);
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Errore nel caricamento dello storico completo.';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, [onSupabaseError]);

  useEffect(() => {
    if (open) {
      setVisibleLimit(120);
      void loadAllHistory();
    }
  }, [open, loadAllHistory]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const countsByCategory = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      tutte: rows.length,
      temperature: 0,
      pulizie: 0,
      olio: 0,
      abbattitore: 0,
      lotti_pf: 0,
    };
    for (const r of rows) {
      counts[r.category] += 1;
    }
    return counts;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (category !== 'tutte' && r.category !== category) return false;
      if (onlyAnomalies && r.status !== 'anomaly') return false;
      if (dateFrom && r.dateKey < dateFrom) return false;
      if (dateTo && r.dateKey > dateTo) return false;
      if (q) {
        const haystack = `${r.categoryLabel} ${r.title} ${r.subtitle} ${r.valueLabel} ${r.operatore} ${r.statusLabel}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [rows, category, onlyAnomalies, dateFrom, dateTo, searchQuery]);

  const stats = useMemo(() => {
    const daysSet = new Set<string>();
    let anomalies = 0;
    for (const r of filteredRows) {
      daysSet.add(r.dateKey);
      if (r.status === 'anomaly') anomalies += 1;
    }
    const oldest =
      filteredRows.length > 0
        ? filteredRows[filteredRows.length - 1].created_at
        : null;
    const newest = filteredRows.length > 0 ? filteredRows[0].created_at : null;
    return {
      total: filteredRows.length,
      days: daysSet.size,
      anomalies,
      oldest,
      newest,
    };
  }, [filteredRows]);

  const visibleRows = useMemo(
    () => filteredRows.slice(0, visibleLimit),
    [filteredRows, visibleLimit]
  );

  const hasActiveFilters =
    category !== 'tutte' ||
    Boolean(searchQuery.trim()) ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    onlyAnomalies;

  const resetFilters = () => {
    setCategory('tutte');
    setSearchQuery('');
    setDateFrom('');
    setDateTo('');
    setOnlyAnomalies(false);
    setVisibleLimit(120);
  };

  const handleExportCsv = () => {
    if (filteredRows.length === 0) return;
    const header = [
      'Data e Ora',
      'Categoria',
      'Attrezzatura / Voce',
      'Dettagli / Zona',
      'Valore / Riferimento',
      'Esito',
      'Operatore',
    ].join(';');
    const lines = filteredRows.map((r) =>
      [
        escapeCsvField(formatDateTimeIT(r.created_at)),
        escapeCsvField(r.categoryLabel),
        escapeCsvField(r.title),
        escapeCsvField(r.subtitle),
        escapeCsvField(r.valueLabel),
        escapeCsvField(r.statusLabel),
        escapeCsvField(r.operatore),
      ].join(';')
    );
    const csv = `\uFEFF${header}\n${lines.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `storico-haccp-morrone-${getTodayDateKey()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  const tabs: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'tutte', label: 'Tutte' },
    { id: 'temperature', label: 'Temperature' },
    { id: 'pulizie', label: 'Pulizie' },
    { id: 'olio', label: 'Olio' },
    { id: 'abbattitore', label: 'Abbattitore & Lotti' },
    { id: 'lotti_pf', label: 'Lotti Prodotti' },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="storico-completo-title"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4 lg:p-6"
    >
      <div className="flex flex-col w-full h-full sm:h-auto sm:max-h-[92vh] max-w-6xl bg-white sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-4 sm:px-6 border-b border-slate-200 bg-white shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F294A] text-white">
              <History className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="storico-completo-title"
                className="text-lg sm:text-xl font-bold text-slate-900 truncate"
              >
                Verifica Registrazioni dall&apos;Inizio
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                {stats.oldest && stats.newest
                  ? `Archivio completo dal ${formatDateIT(
                      stats.oldest
                    )} al ${formatDateIT(stats.newest)}`
                  : 'Storico completo di tutte le registrazioni HACCP salvate su Supabase'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAllHistory()}
              disabled={loading}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Aggiorna</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredRows.length === 0}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-[#0F294A] bg-white px-3.5 py-2 text-xs sm:text-sm font-bold text-[#0F294A] hover:bg-blue-50 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              <span>Esporta CSV</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi storico completo"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* Filters + Summary Bar */}
        <div className="px-4 py-3.5 sm:px-6 border-b border-slate-200 bg-slate-50/70 space-y-3 shrink-0">
          {/* Category Segmented Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-200/70 border border-slate-200">
            {tabs.map((t) => {
              const active = category === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setCategory(t.id);
                    setVisibleLimit(120);
                  }}
                  className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0F294A] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-white/80'
                  }`}
                >
                  <span>{t.label}</span>
                  <span
                    className={`font-mono-tabular text-xs ${
                      active ? 'text-blue-200' : 'text-slate-500'
                    }`}
                  >
                    ({countsByCategory[t.id]})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search, Date Range, Anomalies Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center">
            <div className="lg:col-span-5 relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleLimit(120);
                }}
                placeholder="Cerca attrezzatura, zona, prodotto, lotto o operatore..."
                className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white pl-10 pr-3 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="lg:col-span-4 grid grid-cols-2 gap-2">
              <div className="relative">
                <input
                  type="date"
                  aria-label="Dalla data"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setVisibleLimit(120);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-mono-tabular text-xs sm:text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
                />
              </div>
              <div className="relative">
                <input
                  type="date"
                  aria-label="Alla data"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setVisibleLimit(120);
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-mono-tabular text-xs sm:text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
                />
              </div>
            </div>

            <div className="lg:col-span-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setOnlyAnomalies((prev) => !prev);
                  setVisibleLimit(120);
                }}
                className={`flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  onlyAnomalies
                    ? 'border-red-600 bg-red-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Solo Anomalie ({stats.anomalies})</span>
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                >
                  Azzera
                </button>
              )}
            </div>
          </div>

          {/* Unboxed Tabular Summary Metadata */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 pt-0.5">
            <span>
              <strong className="font-mono-tabular text-slate-900">
                {stats.total}
              </strong>{' '}
              registrazioni trovate
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span>
              <strong className="font-mono-tabular text-slate-900">
                {stats.days}
              </strong>{' '}
              {stats.days === 1 ? 'giorno registrato' : 'giorni registrati'}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span
              className={
                stats.anomalies > 0 ? 'text-red-700 font-semibold' : ''
              }
            >
              <strong className="font-mono-tabular">{stats.anomalies}</strong>{' '}
              anomalie rilevate
            </span>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {loadError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900 flex items-center justify-between gap-3"
            >
              <span>Errore caricamento storico: {loadError}</span>
              <button
                type="button"
                onClick={() => void loadAllHistory()}
                className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800 cursor-pointer shrink-0"
              >
                Riprova
              </button>
            </div>
          )}

          {loading && rows.length === 0 ? (
            <div className="space-y-2.5 py-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 rounded-xl bg-slate-100 animate-pulse"
                />
              ))}
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="py-14 text-center space-y-3">
              <p className="text-base font-bold text-slate-800">
                Nessuna registrazione trovata
              </p>
              <p className="text-sm text-slate-500">
                {hasActiveFilters
                  ? 'Prova a modificare o azzerare i filtri di ricerca e data.'
                  : 'Non sono ancora presenti registrazioni archiviate nel database.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[#0F294A] px-5 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
                >
                  Mostra tutto dall&apos;inizio
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                      <th className="py-2.5 pr-4 whitespace-nowrap">Data e Ora</th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Categoria</th>
                      <th className="py-2.5 pr-4">Controllo / Voce</th>
                      <th className="py-2.5 pr-4 text-right whitespace-nowrap">
                        Valore / Rif.
                      </th>
                      <th className="py-2.5 pr-4 whitespace-nowrap">Esito</th>
                      <th className="py-2.5 whitespace-nowrap">Operatore</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleRows.map((row) => (
                      <tr
                        key={row.uid}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3 pr-4 font-mono-tabular text-xs text-slate-600 whitespace-nowrap align-top">
                          {formatDateTimeIT(row.created_at)}
                        </td>
                        <td className="py-3 pr-4 text-xs font-semibold text-[#0F294A] whitespace-nowrap align-top">
                          {row.categoryLabel}
                        </td>
                        <td className="py-3 pr-4 align-top">
                          <div className="font-semibold text-slate-900">
                            {row.title}
                          </div>
                          {row.subtitle && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              {row.subtitle}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-right font-mono-tabular font-bold text-slate-900 whitespace-nowrap align-top">
                          {row.valueLabel}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap align-top">
                          {row.status === 'anomaly' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>{row.statusLabel}</span>
                            </span>
                          ) : row.status === 'ok' ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              <span>{row.statusLabel}</span>
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-slate-600">
                              {row.statusLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-xs text-slate-700 whitespace-nowrap align-top">
                          {row.operatore}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Compact List */}
              <div className="md:hidden divide-y divide-slate-100">
                {visibleRows.map((row) => (
                  <div key={row.uid} className="py-3.5 space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900">
                          {row.title}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5">
                          <span className="font-semibold text-[#0F294A]">
                            {row.categoryLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">
                            {formatDateTimeIT(row.created_at)}
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="font-mono-tabular text-sm font-bold text-slate-900">
                          {row.valueLabel}
                        </div>
                        {row.status === 'anomaly' ? (
                          <div className="inline-flex items-center gap-1 text-xs font-bold text-red-700">
                            <AlertTriangle className="h-3 w-3" />
                            <span>{row.statusLabel}</span>
                          </div>
                        ) : (
                          <div className="text-xs font-semibold text-emerald-700">
                            {row.statusLabel}
                          </div>
                        )}
                      </div>
                    </div>
                    {row.subtitle && (
                      <p className="text-xs text-slate-600">{row.subtitle}</p>
                    )}
                    <p className="text-xs text-slate-500">
                      Operatore: {row.operatore}
                    </p>
                  </div>
                ))}
              </div>

              {filteredRows.length > visibleRows.length && (
                <div className="pt-5 pb-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 150)}
                    className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-5 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    Mostra altri ({filteredRows.length - visibleRows.length}{' '}
                    rimanenti)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
