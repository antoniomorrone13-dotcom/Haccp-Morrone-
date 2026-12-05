import { FormEvent, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Download,
  Flame,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Snowflake,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIE_SHELF_LIFE,
  CategoriaShelfLife,
  RicettaProduzioneRecord,
  ShelfLifeItem,
} from '../types/haccp';
import {
  formatDateIT,
  loadShelfLifeItems,
  resetShelfLifeItems,
  saveShelfLifeItems,
} from '../lib/supabase';
import { downloadShelfLifePdf } from '../lib/pdfExport';

interface ShelfLifeTableViewProps {
  ricette?: RicettaProduzioneRecord[];
  readOnly?: boolean;
  onOpenPrintPreview?: (items: ShelfLifeItem[]) => void;
}

function getTempTone(tempLabel: string): {
  bg: string;
  text: string;
  icon: 'cold' | 'frozen' | 'hot' | 'ambient';
} {
  const lower = tempLabel.toLowerCase();
  if (lower.includes('-18') || lower.includes('congel')) {
    return {
      bg: 'bg-indigo-50 border-indigo-200',
      text: 'text-indigo-800',
      icon: 'frozen',
    };
  }
  if (lower.includes('65') || lower.includes('caldo')) {
    return {
      bg: 'bg-amber-50 border-amber-200',
      text: 'text-amber-900',
      icon: 'hot',
    };
  }
  if (lower.includes('0°') || lower.includes('+4') || lower.includes('frigo')) {
    return {
      bg: 'bg-sky-50 border-sky-200',
      text: 'text-sky-900',
      icon: 'cold',
    };
  }
  return {
    bg: 'bg-slate-100 border-slate-200',
    text: 'text-slate-800',
    icon: 'ambient',
  };
}

export function PrintableShelfLifeDocument({
  items,
  ricette = [],
}: {
  items: ShelfLifeItem[];
  ricette?: RicettaProduzioneRecord[];
}) {
  const ricetteConScadenza = ricette.filter(
    (r) => r.giorni_scadenza && r.giorni_scadenza > 0
  );

  return (
    <div className="text-slate-900 space-y-5">
      <header className="border-b-2 border-[#0F294A] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Tabelle Shelf Life Prodotti · Reg. (CE) 852/2004 &amp; Reg. (UE) 1169/2011
          </p>
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0F294A] mt-1">
            Panificio Morrone Cosimo
          </h1>
          <div className="text-xs font-semibold text-slate-700 mt-0.5 space-y-0.5">
            <p>Via delle Sirene sn · 74020 Torricella (TA)</p>
            <p className="font-mono-tabular">P.I. 03071610731 · C.F. MRRCSM77S02E882Q</p>
          </div>
        </div>
        <div className="sm:text-right text-xs text-slate-600">
          <p>Aggiornato al</p>
          <p className="font-mono-tabular font-bold text-slate-900">
            {formatDateIT(new Date().toISOString())}
          </p>
        </div>
      </header>

      <div className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs leading-relaxed">
        <strong>Criteri di durabilità (Shelf Life):</strong> tempi massimi di conservazione e temperature target applicati in laboratorio, banco vendita, pizzeria e pasticceria per garantire la sicurezza alimentare e la corretta tracciabilità dei lotti.
      </div>

      {CATEGORIE_SHELF_LIFE.map((reparto) => {
        const group = items.filter((item) => item.reparto === reparto);
        if (group.length === 0) return null;
        return (
          <section key={reparto} className="space-y-2 print-break-inside-avoid">
            <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
              {reparto}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[11px]">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                    <th className="py-1.5 px-2">Prodotto</th>
                    <th className="py-1.5 px-2">Conservazione</th>
                    <th className="py-1.5 px-2">T° Target</th>
                    <th className="py-1.5 px-2">Shelf Life</th>
                    <th className="py-1.5 px-2">Note HACCP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {group.map((it) => (
                    <tr key={it.id}>
                      <td className="py-1.5 px-2 font-bold text-slate-900">
                        {it.prodotto}
                      </td>
                      <td className="py-1.5 px-2">{it.modalita_conservazione}</td>
                      <td className="py-1.5 px-2 font-mono-tabular font-bold whitespace-nowrap">
                        {it.temperatura_target}
                      </td>
                      <td className="py-1.5 px-2 font-mono-tabular font-bold text-[#0F294A] whitespace-nowrap">
                        {it.durata_label}
                      </td>
                      <td className="py-1.5 px-2 text-slate-600">
                        {it.note_haccp || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}

      {ricetteConScadenza.length > 0 && (
        <section className="space-y-2 print-break-inside-avoid">
          <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
            Shelf Life Impostata sulle Ricette di Produzione
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                  <th className="py-1.5 px-2">Prodotto / Ricetta</th>
                  <th className="py-1.5 px-2">Durata Impostata</th>
                  <th className="py-1.5 px-2">Allergeni</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ricetteConScadenza.map((r) => (
                  <tr key={r.id}>
                    <td className="py-1.5 px-2 font-bold">{r.nome_ricetta}</td>
                    <td className="py-1.5 px-2 font-mono-tabular font-bold text-[#0F294A]">
                      {r.giorni_scadenza}{' '}
                      {r.giorni_scadenza === 1 ? 'giorno' : 'giorni'}
                    </td>
                    <td className="py-1.5 px-2">
                      {r.allergeni && r.allergeni.length > 0
                        ? r.allergeni.join(', ')
                        : 'Nessuno dichiarato'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <footer className="pt-6 grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs print-break-inside-avoid">
        <div className="border-t border-slate-400 pt-2">
          Firma Responsabile Autocontrollo HACCP
        </div>
        <div className="border-t border-slate-400 pt-2">
          Data Verifica &amp; Aggiornamento
        </div>
      </footer>
    </div>
  );
}

export function ShelfLifeTableView({
  ricette = [],
  readOnly = false,
  onOpenPrintPreview,
}: ShelfLifeTableViewProps) {
  const [items, setItems] = useState<ShelfLifeItem[]>(() =>
    loadShelfLifeItems()
  );
  const [selectedReparto, setSelectedReparto] = useState<
    'Tutti' | CategoriaShelfLife
  >('Tutti');
  const [searchQuery, setSearchQuery] = useState('');

  // Form state (when editable)
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reparto, setReparto] = useState<CategoriaShelfLife>('Panetteria');
  const [prodotto, setProdotto] = useState('');
  const [modalita, setModalita] = useState('Ambiente fresco e asciutto');
  const [temperaturaTarget, setTemperaturaTarget] = useState('+15°C / +22°C');
  const [durataLabel, setDurataLabel] = useState('');
  const [giorniIndicativi, setGiorniIndicativi] = useState('');
  const [noteHaccp, setNoteHaccp] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const formRef = useRef<HTMLFormElement | null>(null);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((it) => {
      const repOk = selectedReparto === 'Tutti' || it.reparto === selectedReparto;
      const qOk =
        !q ||
        it.prodotto.toLowerCase().includes(q) ||
        it.modalita_conservazione.toLowerCase().includes(q) ||
        it.temperatura_target.toLowerCase().includes(q) ||
        it.durata_label.toLowerCase().includes(q) ||
        it.note_haccp.toLowerCase().includes(q);
      return repOk && qOk;
    });
  }, [items, selectedReparto, searchQuery]);

  const groupedReparti = useMemo(() => {
    return CATEGORIE_SHELF_LIFE.map((rep) => ({
      reparto: rep,
      rows: filteredItems.filter((it) => it.reparto === rep),
    })).filter((g) => g.rows.length > 0);
  }, [filteredItems]);

  const ricetteConScadenza = useMemo(
    () => ricette.filter((r) => r.giorni_scadenza && r.giorni_scadenza > 0),
    [ricette]
  );

  const resetForm = () => {
    setEditingId(null);
    setReparto('Panetteria');
    setProdotto('');
    setModalita('Ambiente fresco e asciutto');
    setTemperaturaTarget('+15°C / +22°C');
    setDurataLabel('');
    setGiorniIndicativi('');
    setNoteHaccp('');
  };

  const handleStartAdd = () => {
    resetForm();
    setFeedback(null);
    setFormOpen(true);
  };

  const handleStartEdit = (item: ShelfLifeItem) => {
    setFeedback(null);
    setEditingId(item.id);
    setReparto(item.reparto);
    setProdotto(item.prodotto);
    setModalita(item.modalita_conservazione);
    setTemperaturaTarget(item.temperatura_target);
    setDurataLabel(item.durata_label);
    setGiorniIndicativi(
      item.giorni_indicativi !== null && item.giorni_indicativi !== undefined
        ? String(item.giorni_indicativi)
        : ''
    );
    setNoteHaccp(item.note_haccp || '');
    setFormOpen(true);
    window.setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleSaveItem = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const prodTrim = prodotto.trim();
    const modTrim = modalita.trim();
    const tempTrim = temperaturaTarget.trim();
    const durTrim = durataLabel.trim();

    if (!prodTrim || !modTrim || !tempTrim || !durTrim) {
      setFeedback({
        type: 'error',
        text: 'Compila Prodotto, Modalità di conservazione, Temperatura target e Shelf Life.',
      });
      return;
    }

    let parsedDays: number | null = null;
    if (giorniIndicativi.trim()) {
      const n = Number.parseInt(giorniIndicativi.trim(), 10);
      if (!Number.isNaN(n) && n >= 1) {
        parsedDays = n;
      }
    }

    const nextItem: ShelfLifeItem = {
      id: editingId || `sl-custom-${Date.now()}`,
      reparto,
      prodotto: prodTrim,
      modalita_conservazione: modTrim,
      temperatura_target: tempTrim,
      durata_label: durTrim,
      giorni_indicativi: parsedDays,
      note_haccp: noteHaccp.trim(),
    };

    const nextList = editingId
      ? items.map((it) => (it.id === editingId ? nextItem : it))
      : [nextItem, ...items];

    setItems(nextList);
    saveShelfLifeItems(nextList);
    setFormOpen(false);
    resetForm();
    setFeedback({
      type: 'success',
      text: editingId
        ? `Voce shelf life "${prodTrim}" aggiornata.`
        : `Voce shelf life "${prodTrim}" aggiunta alla tabella.`,
    });
  };

  const handleDeleteItem = (id: string) => {
    const nextList = items.filter((it) => it.id !== id);
    setItems(nextList);
    saveShelfLifeItems(nextList);
    if (editingId === id) {
      setFormOpen(false);
      resetForm();
    }
    setFeedback({
      type: 'success',
      text: 'Voce rimossa dalla tabella Shelf Life.',
    });
  };

  const handleConfirmResetDefaults = () => {
    const defaults = resetShelfLifeItems();
    setItems(defaults);
    setConfirmReset(false);
    setFormOpen(false);
    resetForm();
    setFeedback({
      type: 'success',
      text: 'Tabella Shelf Life ripristinata ai valori HACCP standard.',
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Summary Strip */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-[#0F294A]" />
              <h3 className="text-lg font-bold text-slate-900">
                Tabelle Shelf Life Prodotti (HACCP)
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              Tempi massimi di conservazione, temperature target e regole di stoccaggio per ogni reparto del laboratorio e punto vendita.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!readOnly && (
              <button
                type="button"
                onClick={handleStartAdd}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Aggiungi Prodotto</span>
              </button>
            )}

            {onOpenPrintPreview && (
              <button
                type="button"
                onClick={() => onOpenPrintPreview(items)}
                className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#0F294A] bg-white px-4 py-2 text-xs sm:text-sm font-bold text-[#0F294A] hover:bg-blue-50 cursor-pointer"
              >
                <Printer className="h-4 w-4" />
                <span>Anteprima / Stampa</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => downloadShelfLifePdf({ items, ricette })}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-100 cursor-pointer"
            >
              <Download className="h-4 w-4 text-[#0F294A]" />
              <span>Scarica PDF Shelf Life</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-500">
              Voci Shelf Life
            </p>
            <p className="mt-1 font-mono-tabular text-2xl font-bold text-slate-900">
              {items.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-500">
              Reparti Coperti
            </p>
            <p className="mt-1 font-mono-tabular text-2xl font-bold text-[#0F294A]">
              {
                CATEGORIE_SHELF_LIFE.filter((r) =>
                  items.some((i) => i.reparto === r)
                ).length
              }
              /{CATEGORIE_SHELF_LIFE.length}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-500">
              Catena del Freddo (0/+4°C)
            </p>
            <p className="mt-1 font-mono-tabular text-2xl font-bold text-sky-800">
              {
                items.filter(
                  (i) =>
                    i.temperatura_target.includes('0°') ||
                    i.temperatura_target.includes('+4')
                ).length
              }
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <p className="text-xs font-semibold text-slate-500">
              Ricette con Scadenza
            </p>
            <p className="mt-1 font-mono-tabular text-2xl font-bold text-emerald-700">
              {ricetteConScadenza.length}
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            {(['Tutti', ...CATEGORIE_SHELF_LIFE] as const).map((rep) => (
              <button
                key={rep}
                type="button"
                onClick={() => setSelectedReparto(rep)}
                className={`min-h-[40px] rounded-xl px-3.5 text-xs font-bold transition-colors cursor-pointer ${
                  selectedReparto === rep
                    ? 'bg-[#0F294A] text-white'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {rep}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cerca prodotto o T°..."
              className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
            />
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-sm font-semibold flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-red-200 bg-red-50 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Chiudi avviso"
              className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
      </section>

      {/* Add / Edit Modal Form */}
      {!readOnly && formOpen && (
        <form
          ref={formRef}
          onSubmit={handleSaveItem}
          className="rounded-2xl border-2 border-[#0F294A] bg-white p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-base sm:text-lg font-bold text-slate-900">
              {editingId
                ? `Modifica Shelf Life: ${prodotto || 'Prodotto'}`
                : 'Nuova Voce Tabella Shelf Life'}
            </h4>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
              <span>Chiudi</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="sl-reparto"
                className="block text-xs font-bold text-slate-800"
              >
                Reparto *
              </label>
              <select
                id="sl-reparto"
                value={reparto}
                onChange={(e) =>
                  setReparto(e.target.value as CategoriaShelfLife)
                }
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
              >
                {CATEGORIE_SHELF_LIFE.map((rep) => (
                  <option key={rep} value={rep}>
                    {rep}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="sl-prodotto"
                className="block text-xs font-bold text-slate-800"
              >
                Prodotto / Categoria *
              </label>
              <input
                id="sl-prodotto"
                type="text"
                required
                value={prodotto}
                onChange={(e) => setProdotto(e.target.value)}
                placeholder="Es. Panettone artigianale / Rustici con wurstel"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sl-modalita"
                className="block text-xs font-bold text-slate-800"
              >
                Modalità di Conservazione *
              </label>
              <input
                id="sl-modalita"
                type="text"
                required
                value={modalita}
                onChange={(e) => setModalita(e.target.value)}
                placeholder="Es. Vetrina refrigerata / Ambiente asciutto"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sl-temp"
                className="block text-xs font-bold text-slate-800"
              >
                Temperatura Target *
              </label>
              <input
                id="sl-temp"
                type="text"
                required
                value={temperaturaTarget}
                onChange={(e) => setTemperaturaTarget(e.target.value)}
                placeholder="Es. 0°C / +4°C oppure +15°C / +22°C"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono-tabular text-sm font-bold text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {[
                  '+15°C / +22°C',
                  '0°C / +4°C',
                  '≤ -18°C',
                  '≥ +65°C',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTemperaturaTarget(preset)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono-tabular text-[11px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sl-durata"
                className="block text-xs font-bold text-slate-800"
              >
                Durata / Shelf Life *
              </label>
              <input
                id="sl-durata"
                type="text"
                required
                value={durataLabel}
                onChange={(e) => setDurataLabel(e.target.value)}
                placeholder="Es. 48 ore (2 giorni) / 30 giorni"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono-tabular text-sm font-bold text-[#0F294A] focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="sl-giorni"
                className="block text-xs font-bold text-slate-800"
              >
                Giorni indicativi (opzionale)
              </label>
              <input
                id="sl-giorni"
                type="number"
                min={1}
                max={3650}
                value={giorniIndicativi}
                onChange={(e) => setGiorniIndicativi(e.target.value)}
                placeholder="Es. 2"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 font-mono-tabular text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="sl-note"
                className="block text-xs font-bold text-slate-800"
              >
                Note Operative HACCP (confezionamento, etichettatura, gestione)
              </label>
              <input
                id="sl-note"
                type="text"
                value={noteHaccp}
                onChange={(e) => setNoteHaccp(e.target.value)}
                placeholder="Es. Conservare in contenitori chiusi con data di produzione e lotto"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#0F294A] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F294A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B68] cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{editingId ? 'Salva Modifiche' : 'Salva nella Tabella'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFormOpen(false);
                resetForm();
              }}
              className="min-h-[48px] rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Annulla
            </button>
          </div>
        </form>
      )}

      {/* Department Shelf Life Tables */}
      {groupedReparti.length === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Nessuna voce Shelf Life trovata per i filtri selezionati.
        </section>
      ) : (
        <div className="space-y-5">
          {groupedReparti.map(({ reparto: repName, rows }) => (
            <section
              key={repName}
              className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
            >
              <div className="bg-slate-50 border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-3">
                <h4 className="text-sm sm:text-base font-extrabold text-[#0F294A]">
                  {repName}
                </h4>
                <span className="font-mono-tabular text-xs font-bold text-slate-500">
                  {rows.length} {rows.length === 1 ? 'voce' : 'voci'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-white text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Prodotto / Categoria</th>
                      <th className="py-3 px-3">Conservazione</th>
                      <th className="py-3 px-3">T° Target</th>
                      <th className="py-3 px-3">Shelf Life / Durata</th>
                      <th className="py-3 px-4">Note Operative HACCP</th>
                      {!readOnly && (
                        <th className="py-3 px-4 text-right">Azioni</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((it) => {
                      const tone = getTempTone(it.temperatura_target);
                      return (
                        <tr
                          key={it.id}
                          className="hover:bg-slate-50/70 transition-colors align-top"
                        >
                          <td className="py-3.5 px-4 font-bold text-slate-900 min-w-[200px]">
                            {it.prodotto}
                          </td>
                          <td className="py-3.5 px-3 text-slate-700 min-w-[160px]">
                            {it.modalita_conservazione}
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono-tabular text-xs font-bold ${tone.bg} ${tone.text}`}
                            >
                              {tone.icon === 'frozen' ? (
                                <Snowflake className="h-3.5 w-3.5 shrink-0" />
                              ) : tone.icon === 'hot' ? (
                                <Flame className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                <Thermometer className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>{it.temperatura_target}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span className="inline-flex items-center rounded-lg bg-[#0F294A] px-2.5 py-1 font-mono-tabular text-xs font-bold text-white">
                              {it.durata_label}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600 leading-relaxed min-w-[220px]">
                            {it.note_haccp || '—'}
                          </td>
                          {!readOnly && (
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleStartEdit(it)}
                                  aria-label={`Modifica ${it.prodotto}`}
                                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5 text-[#0F294A]" />
                                  <span>Modifica</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(it.id)}
                                  aria-label={`Elimina ${it.prodotto}`}
                                  className="min-h-[36px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Live Recipes Shelf Life Table (synced from ricette_produzione) */}
      {ricetteConScadenza.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="bg-blue-50/70 border-b border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h4 className="text-sm sm:text-base font-extrabold text-[#0F294A]">
                Shelf Life Collegata alle Ricette di Produzione
              </h4>
              <p className="text-xs text-slate-600">
                Durata impostata direttamente sulle ricette in Lotti &amp; Etichette (usata per il calcolo automatico della scadenza sui lotti).
              </p>
            </div>
            <span className="font-mono-tabular text-xs font-bold text-[#0F294A]">
              {ricetteConScadenza.length} ricette
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-white text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Prodotto / Ricetta</th>
                  <th className="py-3 px-4">Durata Impostata</th>
                  <th className="py-3 px-4">Allergeni Dichiarati</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ricetteConScadenza.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 font-bold text-slate-900">
                      {r.nome_ricetta}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 font-mono-tabular text-xs font-bold text-amber-900">
                        <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {r.giorni_scadenza}{' '}
                          {r.giorni_scadenza === 1 ? 'giorno' : 'giorni'}
                        </span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {r.allergeni && r.allergeni.length > 0
                        ? r.allergeni.join(', ')
                        : 'Nessuno dichiarato'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Restore Defaults Footer (editable mode only) */}
      {!readOnly && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs sm:text-sm font-bold text-slate-800">
              Ripristino Tabella HACCP Standard
            </p>
            <p className="text-xs text-slate-500">
              Ripristina tutte le 16 voci predefinite per Panetteria, Gastronomia, Pasticceria, Pizzeria e Semilavorati.
            </p>
          </div>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Ripristina Predefiniti</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleConfirmResetDefaults}
                className="min-h-[44px] rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 cursor-pointer"
              >
                Conferma Ripristino
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Annulla
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
