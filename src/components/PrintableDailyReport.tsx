import {
  AbbattitoreLottoRecord,
  AllergeneProdottoRecord,
  ControlloOlioRecord,
  LottoProdottoFinitoRecord,
  PULIZIE_MACRO_ZONE,
  PuliziaRecord,
  TemperatureRecord,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  formatDateIT,
  formatDateStringIT,
  formatTimeIT,
  isDailyZonaPuliziaRecord,
  isPeriodicPuliziaRecord,
  loadAttrezzatureList,
} from '../lib/supabase';

interface PrintableDailyReportProps {
  dateLabel: string;
  temperatures: TemperatureRecord[];
  pulizie: PuliziaRecord[];
  olio: ControlloOlioRecord[];
  abbattitoreLotti: AbbattitoreLottoRecord[];
  lottiProdottiFiniti?: LottoProdottoFinitoRecord[];
  allergeni: AllergeneProdottoRecord[];
  alwaysVisible?: boolean;
}

export function PrintableDailyReport({
  dateLabel,
  temperatures,
  pulizie,
  olio,
  abbattitoreLotti,
  lottiProdottiFiniti = [],
  allergeni,
  alwaysVisible = false,
}: PrintableDailyReportProps) {
  const attrezzatureTotali = loadAttrezzatureList().length;
  const attrezzatureControllate = new Set(
    temperatures.map((t) => `${t.zona}::${t.attrezzatura}`)
  ).size;
  const pulizieZoneCompletate = PULIZIE_MACRO_ZONE.filter((z) =>
    pulizie.some((p) => isDailyZonaPuliziaRecord(p, z.zona))
  ).length;
  const periodicPulizie = pulizie.filter((p) => isPeriodicPuliziaRecord(p));
  const anomalieTotali =
    temperatures.filter((t) => !t.conforme).length +
    olio.filter((o) => !o.conforme).length;

  return (
    <div
      className={`${
        alwaysVisible ? 'block' : 'hidden print-only'
      } text-slate-900 space-y-5`}
    >
      <header className="border-b-2 border-[#0F294A] pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Registro Autocontrollo HACCP · Scheda Giornaliera
          </p>
          <h1 className="text-lg sm:text-xl font-extrabold text-[#0F294A] mt-1">
            Panificio Morrone Cosimo
          </h1>
          <div className="text-xs font-semibold text-slate-700 mt-0.5 space-y-0.5">
            <p>Via delle Sirene sn · 74020 Torricella (TA)</p>
            <p className="font-mono-tabular">P.I. 03071610731 · C.F. MRRCSM77S02E882Q</p>
          </div>
          <p className="text-xs sm:text-sm font-semibold text-slate-700 mt-1.5 capitalize">
            Giorno di riferimento: {dateLabel}
          </p>
        </div>
        <div className="sm:text-right text-xs text-slate-600">
          <p>Data stampa</p>
          <p className="font-mono-tabular font-bold text-slate-900">
            {formatDateIT(new Date().toISOString())}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
        <div className="border border-slate-300 rounded-lg p-2.5">
          <div className="text-slate-500">Temperature</div>
          <div className="font-mono-tabular text-sm sm:text-base font-bold">
            {attrezzatureControllate}/{attrezzatureTotali} ({temperatures.length})
          </div>
        </div>
        <div className="border border-slate-300 rounded-lg p-2.5">
          <div className="text-slate-500">Pulizie Zone</div>
          <div className="font-mono-tabular text-sm sm:text-base font-bold">
            {pulizieZoneCompletate}/{PULIZIE_MACRO_ZONE.length} ({pulizie.length})
          </div>
        </div>
        <div className="border border-slate-300 rounded-lg p-2.5">
          <div className="text-slate-500">Abbatt. &amp; Lotti</div>
          <div className="font-mono-tabular text-sm sm:text-base font-bold">
            {abbattitoreLotti.length + lottiProdottiFiniti.length}
          </div>
        </div>
        <div className="border border-slate-300 rounded-lg p-2.5">
          <div className="text-slate-500">Olio Frittura</div>
          <div className="font-mono-tabular text-sm sm:text-base font-bold">
            {olio.length}
          </div>
        </div>
        <div className="border border-slate-300 rounded-lg p-2.5 col-span-2 sm:col-span-1">
          <div className="text-slate-500">Anomalie</div>
          <div
            className={`font-mono-tabular text-sm sm:text-base font-bold ${
              anomalieTotali > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {anomalieTotali}
          </div>
        </div>
      </div>

      {/* 1. Temperature */}
      <section className="space-y-2">
        <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
          1. Registro Monitoraggio Temperature
        </h2>
        {temperatures.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nessuna rilevazione di temperatura registrata per questa giornata.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                  <th className="py-1.5 px-2">Ora</th>
                  <th className="py-1.5 px-2">Zona</th>
                  <th className="py-1.5 px-2">Attrezzatura</th>
                  <th className="py-1.5 px-2 text-right">Valore</th>
                  <th className="py-1.5 px-2">Esito</th>
                  <th className="py-1.5 px-2">Operatore</th>
                  <th className="py-1.5 px-2">Azione Correttiva</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {temperatures.map((t) => (
                  <tr key={t.id}>
                    <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                      {formatTimeIT(t.created_at)}
                    </td>
                    <td className="py-1.5 px-2">{t.zona}</td>
                    <td className="py-1.5 px-2 font-semibold">{t.attrezzatura}</td>
                    <td className="py-1.5 px-2 text-right font-mono-tabular font-bold">
                      {t.valore > 0 ? `+${t.valore}` : t.valore} °C
                    </td>
                    <td
                      className={`py-1.5 px-2 font-bold ${
                        t.conforme ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {t.conforme ? 'Conforme' : 'FUORI SOGLIA'}
                    </td>
                    <td className="py-1.5 px-2">{t.operatore}</td>
                    <td className="py-1.5 px-2">{t.azione_correttiva || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. Pulizie */}
      <section className="space-y-2 print-break-inside-avoid">
        <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
          2. Registro Pulizie e Sanificazione (3 Macro-Zone)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                <th className="py-1.5 px-2">Macro-Zona</th>
                <th className="py-1.5 px-2">Stato</th>
                <th className="py-1.5 px-2">Ora</th>
                <th className="py-1.5 px-2">Operatore</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {PULIZIE_MACRO_ZONE.map((z) => {
                const match = pulizie.find((p) =>
                  isDailyZonaPuliziaRecord(p, z.zona)
                );
                return (
                  <tr key={z.zona}>
                    <td className="py-1.5 px-2 font-semibold">{z.zona}</td>
                    <td
                      className={`py-1.5 px-2 font-bold ${
                        match ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {match ? 'Completata' : 'Non registrata'}
                    </td>
                    <td className="py-1.5 px-2 font-mono-tabular">
                      {match ? formatTimeIT(match.created_at) : '—'}
                    </td>
                    <td className="py-1.5 px-2">{match ? match.operatore : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {periodicPulizie.length > 0 && (
          <div className="overflow-x-auto pt-2">
            <p className="text-[11px] font-bold text-[#0F294A] mb-1">
              Pulizie Periodiche Obbligatorie HACCP (Settimanali / Mensili) registrate in data
            </p>
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                  <th className="py-1.5 px-2">Frequenza</th>
                  <th className="py-1.5 px-2">Attività HACCP</th>
                  <th className="py-1.5 px-2">Ora</th>
                  <th className="py-1.5 px-2">Operatore</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {periodicPulizie.map((p) => {
                  const isMonthly =
                    p.frequenza === 'mensile' ||
                    p.zona === ZONA_PULIZIE_MENSILI;
                  const isWeekly =
                    p.frequenza === 'settimanale' ||
                    p.zona === ZONA_PULIZIE_SETTIMANALI;
                  return (
                    <tr key={p.id}>
                      <td className="py-1.5 px-2 font-bold text-[#0F294A] whitespace-nowrap">
                        {isMonthly
                          ? 'Mensile'
                          : isWeekly
                          ? 'Settimanale'
                          : 'Periodica'}
                      </td>
                      <td className="py-1.5 px-2 font-semibold">{p.elemento}</td>
                      <td className="py-1.5 px-2 font-mono-tabular">
                        {formatTimeIT(p.created_at)}
                      </td>
                      <td className="py-1.5 px-2">{p.operatore}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. Abbattitore & Lotti */}
      <section className="space-y-2 print-break-inside-avoid">
        <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
          3. Lotti di Produzione, Abbattitore Termico &amp; Materie Prime
        </h2>
        {lottiProdottiFiniti.length === 0 && abbattitoreLotti.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nessun ciclo abbattimento o lotto registrato per questa giornata.
          </p>
        ) : (
          <div className="space-y-3">
            {lottiProdottiFiniti.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                      <th className="py-1.5 px-2">Ora</th>
                      <th className="py-1.5 px-2">Codice Lotto</th>
                      <th className="py-1.5 px-2">Prodotto Finito</th>
                      <th className="py-1.5 px-2">Scadenza</th>
                      <th className="py-1.5 px-2">Operatore</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {lottiProdottiFiniti.map((lot) => (
                      <tr key={lot.id}>
                        <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                          {formatTimeIT(lot.created_at)}
                        </td>
                        <td className="py-1.5 px-2 font-mono-tabular font-bold text-[#0F294A]">
                          {lot.codice_lotto}
                        </td>
                        <td className="py-1.5 px-2 font-semibold">
                          {lot.nome_prodotto}
                        </td>
                        <td className="py-1.5 px-2 font-mono-tabular">
                          {lot.data_scadenza
                            ? formatDateStringIT(lot.data_scadenza)
                            : '—'}
                        </td>
                        <td className="py-1.5 px-2">{lot.operatore || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {abbattitoreLotti.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                      <th className="py-1.5 px-2">Ora</th>
                      <th className="py-1.5 px-2">Tipo</th>
                      <th className="py-1.5 px-2">Prodotto</th>
                      <th className="py-1.5 px-2">Dettagli</th>
                      <th className="py-1.5 px-2">Operatore</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {abbattitoreLotti.map((a) => (
                      <tr key={a.id}>
                        <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                          {formatTimeIT(a.created_at)}
                        </td>
                        <td className="py-1.5 px-2">{a.tipo}</td>
                        <td className="py-1.5 px-2 font-semibold">{a.prodotto}</td>
                        <td className="py-1.5 px-2">{a.dettagli}</td>
                        <td className="py-1.5 px-2">{a.operatore}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Olio */}
      <section className="space-y-2 print-break-inside-avoid">
        <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
          4. Controllo Olio di Frittura (TPM &amp; Cambi)
        </h2>
        {olio.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nessun controllo olio registrato per questa giornata.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                  <th className="py-1.5 px-2">Ora</th>
                  <th className="py-1.5 px-2">Friggitrice</th>
                  <th className="py-1.5 px-2">Operazione</th>
                  <th className="py-1.5 px-2 text-right">TPM %</th>
                  <th className="py-1.5 px-2">Esito</th>
                  <th className="py-1.5 px-2">Operatore</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {olio.map((o) => (
                  <tr key={o.id}>
                    <td className="py-1.5 px-2 font-mono-tabular whitespace-nowrap">
                      {formatTimeIT(o.created_at)}
                    </td>
                    <td className="py-1.5 px-2 font-semibold">{o.friggitrice}</td>
                    <td className="py-1.5 px-2">{o.tipo_operazione}</td>
                    <td className="py-1.5 px-2 text-right font-mono-tabular font-bold">
                      {o.valore_tpm !== null && o.valore_tpm !== undefined
                        ? `${o.valore_tpm}%`
                        : '—'}
                    </td>
                    <td
                      className={`py-1.5 px-2 font-bold ${
                        o.conforme ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {o.conforme ? 'Conforme' : 'TPM > 25% (ESAUSTO)'}
                    </td>
                    <td className="py-1.5 px-2">{o.operatore}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 5. Allergeni */}
      <section className="space-y-2 print-break-inside-avoid">
        <h2 className="text-sm font-bold text-[#0F294A] border-b border-slate-300 pb-1">
          5. Registro Allergeni Prodotti al Banco (Reg. UE 1169/2011)
        </h2>
        {allergeni.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nessun prodotto registrato nel Libro Allergeni.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-50 text-left text-slate-700">
                  <th className="py-1.5 px-2">Reparto</th>
                  <th className="py-1.5 px-2">Prodotto</th>
                  <th className="py-1.5 px-2">Allergeni Dichiarati</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {allergeni.map((a) => (
                  <tr key={a.id}>
                    <td className="py-1.5 px-2 whitespace-nowrap">{a.categoria}</td>
                    <td className="py-1.5 px-2 font-semibold">{a.prodotto}</td>
                    <td className="py-1.5 px-2">
                      {a.lista_allergeni && a.lista_allergeni.length > 0
                        ? a.lista_allergeni.join(', ')
                        : 'Nessuno dei 14 allergeni dichiarato'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <footer className="pt-8 grid grid-cols-1 sm:grid-cols-2 gap-8 text-xs print-break-inside-avoid">
        <div className="border-t border-slate-400 pt-2">
          Firma Responsabile Autocontrollo HACCP
        </div>
        <div className="border-t border-slate-400 pt-2">
          Note / Verifica Fine Turno
        </div>
      </footer>
    </div>
  );
}
