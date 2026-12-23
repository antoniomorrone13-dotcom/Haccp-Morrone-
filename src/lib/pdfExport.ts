import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ALLERGENI_UE,
  AbbattitoreLottoRecord,
  AllergeneProdottoRecord,
  CATEGORIE_PRODOTTI,
  CATEGORIE_SHELF_LIFE,
  ControlloOlioRecord,
  LottoProdottoFinitoRecord,
  PULIZIE_MACRO_ZONE,
  PuliziaRecord,
  RicettaProduzioneRecord,
  ShelfLifeItem,
  TemperatureRecord,
  ZONA_PULIZIE_MENSILI,
  ZONA_PULIZIE_SETTIMANALI,
} from '../types/haccp';
import {
  formatDateIT,
  formatDateStringIT,
  formatDateTimeIT,
  formatTimeIT,
  isDailyZonaPuliziaRecord,
  isPeriodicPuliziaRecord,
  loadAttrezzatureList,
} from './supabase';

type JsPdfWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

const DARK_BLUE: [number, number, number] = [15, 41, 74];
const SLATE_TEXT: [number, number, number] = [15, 23, 42];
const MUTED_TEXT: [number, number, number] = [100, 116, 139];
const RED_TEXT: [number, number, number] = [185, 28, 28];
const GREEN_TEXT: [number, number, number] = [4, 120, 87];

function addHeader(
  doc: jsPDF,
  eyebrow: string,
  title: string,
  subtitle: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED_TEXT);
  doc.text(eyebrow.toUpperCase(), 14, 13);

  doc.setFontSize(14);
  doc.setTextColor(...DARK_BLUE);
  doc.text(title, 14, 20);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text('Via delle Sirene sn · 74020 Torricella (TA)', 14, 25);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_TEXT);
  doc.text('P.I. 03071610731 · C.F. MRRCSM77S02E882Q', 14, 29.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(subtitle, 14, 35.5);

  doc.setFontSize(8);
  doc.setTextColor(...MUTED_TEXT);
  doc.text(
    `Data stampa: ${formatDateIT(new Date().toISOString())}`,
    pageWidth - 14,
    35.5,
    { align: 'right' }
  );

  doc.setDrawColor(...DARK_BLUE);
  doc.setLineWidth(0.5);
  doc.line(14, 38.5, pageWidth - 14, 38.5);

  return 44.5;
}

function getNextY(doc: JsPdfWithAutoTable, fallback: number): number {
  return (doc.lastAutoTable?.finalY ?? fallback) + 8;
}

function ensureSpace(doc: jsPDF, currentY: number, needed = 28): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (currentY + needed > pageHeight - 16) {
    doc.addPage();
    return 18;
  }
  return currentY;
}

function addSignaturesFooter(
  doc: jsPDF,
  currentY: number,
  leftLabel: string,
  rightLabel: string
) {
  const y = ensureSpace(doc, currentY + 6, 26);
  const pageWidth = doc.internal.pageSize.getWidth();
  const mid = pageWidth / 2;

  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(14, y + 10, mid - 8, y + 10);
  doc.line(mid + 8, y + 10, pageWidth - 14, y + 10);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED_TEXT);
  doc.text(leftLabel, 14, y + 14);
  doc.text(rightLabel, mid + 8, y + 14);
}

export function downloadDailyReportPdf(params: {
  dateLabel: string;
  fileDateSlug: string;
  temperatures: TemperatureRecord[];
  pulizie: PuliziaRecord[];
  olio: ControlloOlioRecord[];
  abbattitoreLotti: AbbattitoreLottoRecord[];
  lottiProdottiFiniti?: LottoProdottoFinitoRecord[];
  allergeni: AllergeneProdottoRecord[];
}) {
  const {
    dateLabel,
    fileDateSlug,
    temperatures,
    pulizie,
    olio,
    abbattitoreLotti,
    lottiProdottiFiniti = [],
    allergeni,
  } = params;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  let y = addHeader(
    doc,
    'Report Giornaliero Completo · Registro Autocontrollo HACCP',
    'Panificio Morrone Cosimo',
    `Giorno di riferimento: ${dateLabel}`
  );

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

  autoTable(doc, {
    startY: y,
    head: [
      [
        'Temperature',
        'Pulizie Macro-Zone',
        'Abbattimenti & Lotti',
        'Olio Frittura',
        'Allergeni',
        'Anomalie',
      ],
    ],
    body: [
      [
        `${attrezzatureControllate}/${attrezzatureTotali} (${temperatures.length})`,
        `${pulizieZoneCompletate}/${PULIZIE_MACRO_ZONE.length} (${pulizie.length})`,
        `${abbattitoreLotti.length + lottiProdottiFiniti.length}`,
        `${olio.length}`,
        `${allergeni.length}`,
        `${anomalieTotali}`,
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.2, textColor: SLATE_TEXT },
    headStyles: {
      fillColor: DARK_BLUE,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    margin: { left: 14, right: 14 },
  });

  y = getNextY(doc, y + 18);

  // 1. Temperature
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('1. Registro Monitoraggio Temperature', 14, y);
  y += 3;

  if (temperatures.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(
      'Nessuna rilevazione di temperatura registrata per questa giornata.',
      14,
      y + 4
    );
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      head: [
        [
          'Ora',
          'Zona',
          'Attrezzatura',
          'Valore',
          'Esito',
          'Operatore',
          'Azione Correttiva',
        ],
      ],
      body: temperatures.map((t) => [
        formatTimeIT(t.created_at),
        t.zona,
        t.attrezzatura,
        `${t.valore > 0 ? `+${t.valore}` : t.valore} °C`,
        t.conforme ? 'Conforme' : 'FUORI SOGLIA',
        t.operatore,
        t.azione_correttiva || '—',
      ]),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 4) {
          const val = String(data.cell.raw || '');
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor =
            val === 'Conforme' ? GREEN_TEXT : RED_TEXT;
        }
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 20);
  }

  // 2. Pulizie
  y = ensureSpace(doc, y, 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('2. Registro Pulizie e Sanificazione (3 Macro-Zone)', 14, y);
  y += 3;

  autoTable(doc, {
    startY: y,
    head: [['Macro-Zona', 'Stato', 'Ora', 'Operatore']],
    body: PULIZIE_MACRO_ZONE.map((z) => {
      const match = pulizie.find((p) => isDailyZonaPuliziaRecord(p, z.zona));
      return [
        z.zona,
        match ? 'Completata' : 'Non registrata',
        match ? formatTimeIT(match.created_at) : '—',
        match ? match.operatore : '—',
      ];
    }),
    theme: 'striped',
    styles: { fontSize: 8.5, cellPadding: 2, textColor: SLATE_TEXT },
    headStyles: {
      fillColor: DARK_BLUE,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 1) {
        const val = String(data.cell.raw || '');
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor =
          val === 'Completata' ? GREEN_TEXT : MUTED_TEXT;
      }
    },
    margin: { left: 14, right: 14 },
  });
  y = getNextY(doc, y + 20);

  if (periodicPulizie.length > 0) {
    y = ensureSpace(doc, y, 20);
    autoTable(doc, {
      startY: y,
      head: [
        [
          'Frequenza',
          'Pulizia Periodica HACCP',
          'Ora',
          'Operatore',
        ],
      ],
      body: periodicPulizie.map((p) => {
        const isMonthly =
          p.frequenza === 'mensile' || p.zona === ZONA_PULIZIE_MENSILI;
        const isWeekly =
          p.frequenza === 'settimanale' || p.zona === ZONA_PULIZIE_SETTIMANALI;
        return [
          isMonthly ? 'Mensile' : isWeekly ? 'Settimanale' : 'Periodica',
          p.elemento,
          formatTimeIT(p.created_at),
          p.operatore,
        ];
      }),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 18);
  }

  // 3. Abbattitore & Lotti (Produzione Finita + Materie Prime / Abbattitore)
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('3. Lotti di Produzione, Abbattitore Termico & Materie Prime', 14, y);
  y += 3;

  if (lottiProdottiFiniti.length === 0 && abbattitoreLotti.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(
      'Nessun ciclo abbattimento o lotto registrato per questa giornata.',
      14,
      y + 4
    );
    y += 10;
  } else {
    if (lottiProdottiFiniti.length > 0) {
      autoTable(doc, {
        startY: y,
        head: [
          ['Ora', 'Codice Lotto', 'Prodotto Finito', 'Scadenza', 'Operatore'],
        ],
        body: lottiProdottiFiniti.map((lot) => [
          formatTimeIT(lot.created_at),
          lot.codice_lotto,
          lot.nome_prodotto,
          lot.data_scadenza ? formatDateStringIT(lot.data_scadenza) : '—',
          lot.operatore || '—',
        ]),
        theme: 'striped',
        styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
        headStyles: {
          fillColor: DARK_BLUE,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
        },
        margin: { left: 14, right: 14 },
      });
      y = getNextY(doc, y + 18);
    }

    if (abbattitoreLotti.length > 0) {
      y = ensureSpace(doc, y, 18);
      autoTable(doc, {
        startY: y,
        head: [['Ora', 'Tipo', 'Prodotto', 'Dettagli', 'Operatore']],
        body: abbattitoreLotti.map((a) => [
          formatTimeIT(a.created_at),
          a.tipo,
          a.prodotto,
          a.dettagli,
          a.operatore,
        ]),
        theme: 'striped',
        styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
        headStyles: {
          fillColor: DARK_BLUE,
          textColor: [255, 255, 255],
          fontStyle: 'bold',
        },
        margin: { left: 14, right: 14 },
      });
      y = getNextY(doc, y + 18);
    }
  }

  // 4. Controllo Olio
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('4. Controllo Olio di Frittura (TPM & Cambi)', 14, y);
  y += 3;

  if (olio.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(
      'Nessun controllo olio registrato per questa giornata.',
      14,
      y + 4
    );
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      head: [
        ['Ora', 'Friggitrice', 'Operazione', 'TPM %', 'Esito', 'Operatore'],
      ],
      body: olio.map((o) => [
        formatTimeIT(o.created_at),
        o.friggitrice,
        o.tipo_operazione,
        o.valore_tpm !== null && o.valore_tpm !== undefined
          ? `${o.valore_tpm}%`
          : '—',
        o.conforme ? 'Conforme' : 'TPM > 25% (ESAUSTO)',
        o.operatore,
      ]),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 4) {
          const val = String(data.cell.raw || '');
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor =
            val === 'Conforme' ? GREEN_TEXT : RED_TEXT;
        }
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 18);
  }

  // 5. Allergeni Banco Vendita
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('5. Registro Allergeni Prodotti al Banco (Reg. UE 1169/2011)', 14, y);
  y += 3;

  if (allergeni.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text('Nessun prodotto registrato nel Libro Allergeni.', 14, y + 4);
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      head: [['Reparto', 'Prodotto', 'Allergeni Dichiarati']],
      body: allergeni.map((a) => [
        a.categoria,
        a.prodotto,
        a.lista_allergeni && a.lista_allergeni.length > 0
          ? a.lista_allergeni.join(', ')
          : 'Nessuno dei 14 allergeni dichiarato',
      ]),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 28 },
        1: { cellWidth: 46, fontStyle: 'bold' },
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 18);
  }

  addSignaturesFooter(
    doc,
    y,
    'Firma Responsabile Autocontrollo HACCP',
    'Note / Verifica Fine Turno'
  );

  doc.save(`Report_Giornaliero_HACCP_${fileDateSlug}.pdf`);
}

export function downloadMonthlyAslPdf(params: {
  monthLabel: string;
  year: number;
  fileSlug: string;
  temperatures: TemperatureRecord[];
  pulizie: PuliziaRecord[];
  olio: ControlloOlioRecord[];
}) {
  const { monthLabel, year, fileSlug, temperatures, pulizie, olio } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  let y = addHeader(
    doc,
    'Riepilogo Mensile Controlli ASL · Registro Autocontrollo HACCP',
    'Panificio Morrone Cosimo',
    `Periodo: ${monthLabel} ${year}`
  );

  const anomalies = temperatures.filter((t) => !t.conforme).length;
  const conformi = temperatures.length - anomalies;

  autoTable(doc, {
    startY: y,
    head: [
      [
        'Controlli T°',
        'T° Conformi',
        'Anomalie T°',
        'Pulizie Eseguite',
        'Controlli Olio',
      ],
    ],
    body: [
      [
        String(temperatures.length),
        String(conformi),
        String(anomalies),
        String(pulizie.length),
        String(olio.length),
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2.5, textColor: SLATE_TEXT },
    headStyles: {
      fillColor: DARK_BLUE,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    margin: { left: 14, right: 14 },
  });
  y = getNextY(doc, y + 18);

  // 1. Temperature
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('1. Registro Monitoraggio Temperature', 14, y);
  y += 3;

  if (temperatures.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(
      'Nessuna rilevazione registrata nel periodo selezionato.',
      14,
      y + 4
    );
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      head: [
        [
          'Data e Ora',
          'Zona',
          'Attrezzatura',
          'Valore',
          'Esito',
          'Operatore',
          'Azione Correttiva',
        ],
      ],
      body: temperatures.map((t) => [
        formatDateTimeIT(t.created_at),
        t.zona,
        t.attrezzatura,
        `${t.valore > 0 ? `+${t.valore}` : t.valore} °C`,
        t.conforme ? 'Conforme' : 'FUORI SOGLIA',
        t.operatore,
        t.azione_correttiva || '—',
      ]),
      theme: 'striped',
      styles: { fontSize: 7.5, cellPadding: 1.8, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 4) {
          const val = String(data.cell.raw || '');
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor =
            val === 'Conforme' ? GREEN_TEXT : RED_TEXT;
        }
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 20);
  }

  // 2. Pulizie
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('2. Registro Pulizie e Sanificazione', 14, y);
  y += 3;

  if (pulizie.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(
      'Nessuna pulizia registrata nel periodo selezionato.',
      14,
      y + 4
    );
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      head: [['Data', 'Ora', 'Freq.', 'Zona', 'Area / Attività', 'Operatore']],
      body: pulizie.map((p) => {
        const isMonthly =
          p.frequenza === 'mensile' || p.zona === ZONA_PULIZIE_MENSILI;
        const isWeekly =
          p.frequenza === 'settimanale' || p.zona === ZONA_PULIZIE_SETTIMANALI;
        return [
          formatDateIT(p.created_at),
          formatTimeIT(p.created_at),
          isMonthly ? 'Mensile' : isWeekly ? 'Settimanale' : 'Giornaliera',
          p.zona,
          p.elemento,
          p.operatore,
        ];
      }),
      theme: 'striped',
      styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 20);
  }

  // 3. Olio
  y = ensureSpace(doc, y, 22);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_BLUE);
  doc.text('3. Registro Controllo Olio di Frittura (TPM & Cambi)', 14, y);
  y += 3;

  if (olio.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...MUTED_TEXT);
    doc.text(
      'Nessun controllo olio registrato nel periodo selezionato.',
      14,
      y + 4
    );
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      head: [
        ['Data e Ora', 'Friggitrice', 'Operazione', 'TPM %', 'Esito', 'Operatore'],
      ],
      body: olio.map((o) => [
        formatDateTimeIT(o.created_at),
        o.friggitrice,
        o.tipo_operazione,
        o.valore_tpm !== null && o.valore_tpm !== undefined
          ? `${o.valore_tpm}%`
          : '—',
        o.conforme ? 'Conforme' : 'TPM > 25% (ESAUSTO)',
        o.operatore,
      ]),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 4) {
          const val = String(data.cell.raw || '');
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor =
            val === 'Conforme' ? GREEN_TEXT : RED_TEXT;
        }
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 18);
  }

  addSignaturesFooter(
    doc,
    y,
    'Firma Responsabile Autocontrollo HACCP',
    'Visto Autorità Competente / Verifica'
  );

  doc.save(`Registro_Mensile_ASL_${fileSlug}.pdf`);
}

export function downloadLibroAllergeniPdf(
  allergeni: AllergeneProdottoRecord[]
) {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  let y = addHeader(
    doc,
    'Informazione ai Consumatori · Reg. (UE) n. 1169/2011',
    'Panificio Morrone Cosimo',
    'Libro Allergeni — Elenco ingredienti allergenici per prodotti sfusi al banco'
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  const notice =
    'Avviso per la gentile clientela: per ogni prodotto venduto sfuso al banco sono indicati gli ingredienti allergenici presenti (Allegato II Reg. UE 1169/2011). In caso di allergie o intolleranze rivolgersi al personale prima dell’acquisto.';
  const noticeLines = doc.splitTextToSize(notice, 182);
  doc.text(noticeLines, 14, y);
  y += noticeLines.length * 4.2 + 4;

  for (const cat of CATEGORIE_PRODOTTI) {
    const items = allergeni.filter((a) => a.categoria === cat);
    if (items.length === 0) continue;

    y = ensureSpace(doc, y, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...DARK_BLUE);
    doc.text(cat, 14, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      head: [['Prodotto', 'Allergeni Presenti']],
      body: items.map((item) => [
        item.prodotto,
        item.lista_allergeni && item.lista_allergeni.length > 0
          ? item.lista_allergeni.join(', ')
          : 'Nessun allergene tra i 14 principali dichiarato',
      ]),
      theme: 'striped',
      styles: { fontSize: 8.5, cellPadding: 2.2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold' } },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 18);
  }

  y = ensureSpace(doc, y, 36);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...DARK_BLUE);
  doc.text('Legenda 14 Allergeni Alimentari (Reg. UE 1169/2011)', 14, y);
  y += 4;

  autoTable(doc, {
    startY: y,
    head: [['N°', 'Allergene', 'Descrizione']],
    body: ALLERGENI_UE.map((a) => [String(a.codice), a.nome, a.descrizione]),
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 1.5, textColor: SLATE_TEXT },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: SLATE_TEXT,
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { cellWidth: 10 },
      1: { cellWidth: 46, fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  y = getNextY(doc, y + 20);
  addSignaturesFooter(
    doc,
    y,
    'Firma Responsabile Autocontrollo HACCP',
    'Data Aggiornamento & Verifica'
  );

  doc.save('Libro_Allergeni_Panificio_Gastronomia.pdf');
}

export function downloadEtichettaProdottoPdf(params: {
  nomeProdotto: string;
  ingredienti: string[];
  allergeni: string[];
  dataScadenza?: string | null;
  codiceLotto: string;
  labelSize?: { widthMm: number; heightMm: number };
}) {
  const {
    nomeProdotto,
    ingredienti,
    allergeni,
    dataScadenza,
    codiceLotto,
    labelSize,
  } = params;

  const allergenSynonyms: Record<string, string[]> = {
    glutine: ['glutine', 'farina', 'grano', 'frumento', 'semola', 'orzo', 'segale', 'avena', 'farro', 'kamut', 'malto'],
    crostacei: ['crostacei', 'gamberi', 'scampi', 'granchio', 'aragosta'],
    uova: ['uova', 'uovo', 'albume', 'tuorlo'],
    pesce: ['pesce', 'tonno', 'acciughe', 'alici', 'salmone', 'merluzzo'],
    arachidi: ['arachidi', 'arachide'],
    soia: ['soia', 'lecitina di soia'],
    latte: ['latte', 'lattosio', 'mozzarella', 'burro', 'panna', 'formaggio', 'parmigiano', 'ricotta', 'mascarpone', 'yogurt', 'scamorza', 'provola', 'fior di latte', 'stracciatella'],
    'frutta a guscio': ['frutta a guscio', 'mandorle', 'nocciole', 'noci', 'pistacchi', 'anacardi', 'pinoli'],
    sedano: ['sedano'],
    senape: ['senape'],
    sesamo: ['sesamo', 'semi di sesamo'],
    solfiti: ['solfiti', 'anidride solforosa', 'vino'],
    lupini: ['lupini', 'lupino'],
    molluschi: ['molluschi', 'cozze', 'vongole', 'calamari', 'polpo', 'seppie'],
  };
  const formattedIngredients = ingredienti
    .map((ing) => {
      const lower = ing.toLowerCase();
      const hasAllergen = allergeni.some((alg) => {
        const lowerAlg = alg.toLowerCase();
        if (lower.includes(lowerAlg)) return true;
        const synonyms = allergenSynonyms[lowerAlg];
        return synonyms ? synonyms.some((kw) => lower.includes(kw)) : false;
      });
      return hasAllergen ? ing.toUpperCase() : ing;
    })
    .join(', ');

  // Thermal label exact-size PDF (ideal for Labelnize / PL80E / shipping label printers)
  if (labelSize) {
    const w = labelSize.widthMm;
    const h = labelSize.heightMm;
    const isLandscape = w > h;
    const doc = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: isLandscape ? [w, h] : [h, w],
    });
    // Ensure jsPDF page matches width x height regardless of internal orientation swap
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const scale = Math.min(pageW / 80, pageH / 50);
    const pad = Math.max(2, Math.min(5, 3 * scale));
    const innerW = pageW - pad * 2;
    const isCompact = pageH <= 42;
    let y = pad + (isCompact ? 2.5 : 3.5);

    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(5.5, Math.min(11, 7.5 * scale)));
    doc.text('PANIFICIO MORRONE COSIMO', pageW / 2, y, { align: 'center' });

    if (!isCompact) {
      y += Math.max(2.6, 3.2 * scale);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(Math.max(4.5, Math.min(8, 5.5 * scale)));
      doc.text('Via delle Sirene sn - 74020 Torricella (TA)', pageW / 2, y, {
        align: 'center',
      });
      y += Math.max(2.3, 2.8 * scale);
      doc.text('P.I. 03071610731 · C.F. MRRCSM77S02E882Q', pageW / 2, y, {
        align: 'center',
      });
    }

    y += Math.max(1.5, 2 * scale);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.35);
    doc.line(pad, y, pageW - pad, y);
    y += Math.max(3, 4.2 * scale);

    // Product title
    doc.setFont('helvetica', 'bold');
    const titleSize = Math.max(8, Math.min(18, 11.5 * scale));
    doc.setFontSize(titleSize);
    const titleLines = doc.splitTextToSize(nomeProdotto, innerW);
    doc.text(titleLines.slice(0, 2), pad, y);
    y += Math.min(titleLines.length, 2) * (titleSize * 0.42) + (isCompact ? 1.5 : 2.5);

    // Reserve footer area
    const footerH = isCompact ? 8.5 : Math.min(18, 12.5 * scale);
    const bodyMaxY = pageH - pad - footerH;

    // Ingredients
    const ingSize = Math.max(5.2, Math.min(11, 7 * scale));
    const ingLineH = ingSize * 0.44;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(ingSize);
    if (y + ingLineH <= bodyMaxY) {
      doc.text('INGREDIENTI:', pad, y);
      y += ingLineH;
    }
    doc.setFont('helvetica', 'normal');
    const ingLines = doc.splitTextToSize(formattedIngredients || '—', innerW);
    const reserveAlg = allergeni.length > 0 ? ingLineH * 1.4 : 0;
    for (const line of ingLines) {
      if (y + ingLineH > bodyMaxY - reserveAlg) break;
      doc.text(line, pad, y);
      y += ingLineH;
    }

    // Allergens
    if (allergeni.length > 0 && y + ingLineH <= bodyMaxY) {
      y += 0.8;
      doc.setFont('helvetica', 'bold');
      const algLines = doc.splitTextToSize(
        `ALLERGENI: ${allergeni.map((a) => a.toUpperCase()).join(', ')}`,
        innerW
      );
      for (const line of algLines) {
        if (y + ingLineH > bodyMaxY) break;
        doc.text(line, pad, y);
        y += ingLineH;
      }
    }

    // Footer (Scadenza + Lotto)
    const footerTop = pageH - pad - footerH;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.35);
    doc.line(pad, footerTop, pageW - pad, footerTop);

    const lblSize = Math.max(4.6, Math.min(8, 5.4 * scale));
    const valSize = Math.max(7, Math.min(14, 9.5 * scale));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(lblSize);
    doc.text('SCADENZA:', pad, footerTop + lblSize * 0.55 + 1);
    doc.text('LOTTO', pageW - pad, footerTop + lblSize * 0.55 + 1, {
      align: 'right',
    });

    doc.setFontSize(valSize);
    doc.text(
      dataScadenza ? formatDateStringIT(dataScadenza) : '—',
      pad,
      pageH - pad - 0.8
    );
    doc.text(codiceLotto, pageW - pad, pageH - pad - 0.8, {
      align: 'right',
    });

    doc.save(
      `Etichetta_${w}x${h}mm_${codiceLotto}_${nomeProdotto.replace(/\s+/g, '_')}.pdf`
    );
    return;
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const labelLeft = 20;
  const labelWidth = 170;
  const cardTop = 24;
  let y = cardTop + 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...DARK_BLUE);
  doc.text('PANIFICIO MORRONE COSIMO', labelLeft + labelWidth / 2, y, {
    align: 'center',
  });

  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  doc.text(
    'Via delle Sirene sn - 74020 Torricella (TA)',
    labelLeft + labelWidth / 2,
    y,
    { align: 'center' }
  );

  y += 4;
  doc.setFontSize(7.8);
  doc.setTextColor(...MUTED_TEXT);
  doc.text(
    'P.I. 03071610731 · C.F. MRRCSM77S02E882Q',
    labelLeft + labelWidth / 2,
    y,
    { align: 'center' }
  );

  y += 4;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(labelLeft + 8, y, labelLeft + labelWidth - 8, y);

  y += 9;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...DARK_BLUE);
  const titleLines = doc.splitTextToSize(nomeProdotto, labelWidth - 16);
  doc.text(titleLines, labelLeft + 8, y);
  y += titleLines.length * 6.5 + 3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...SLATE_TEXT);
  doc.text('INGREDIENTI:', labelLeft + 8, y);
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...SLATE_TEXT);
  const ingText = formattedIngredients || '—';
  const ingLines = doc.splitTextToSize(ingText, labelWidth - 16);
  doc.text(ingLines, labelLeft + 8, y);
  y += ingLines.length * 4.8 + 4;

  if (allergeni.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...RED_TEXT);
    const algLine = `ALLERGENI: ${allergeni.map((a) => a.toUpperCase()).join(', ')}`;
    const algLines = doc.splitTextToSize(algLine, labelWidth - 16);
    doc.text(algLines, labelLeft + 8, y);
    y += algLines.length * 4.8 + 4;
  }

  const footerY = Math.max(122, y + 8);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(labelLeft + 8, footerY - 6, labelLeft + labelWidth - 8, footerY - 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...DARK_BLUE);
  doc.text(
    'Da consumarsi preferibilmente entro / Scadenza:',
    labelLeft + 8,
    footerY
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...MUTED_TEXT);
  doc.text('CODICE LOTTO', labelLeft + labelWidth - 8, footerY, {
    align: 'right',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...RED_TEXT);
  doc.text(
    dataScadenza ? formatDateStringIT(dataScadenza) : '—',
    labelLeft + 8,
    footerY + 6.5
  );

  doc.setFontSize(12);
  doc.setTextColor(...DARK_BLUE);
  doc.text(codiceLotto, labelLeft + labelWidth - 8, footerY + 6.5, {
    align: 'right',
  });

  // Outer card frame sized cleanly around content
  const cardHeight = footerY + 16 - cardTop;
  doc.setDrawColor(...DARK_BLUE);
  doc.setLineWidth(0.7);
  doc.roundedRect(labelLeft, cardTop, labelWidth, cardHeight, 3, 3);

  doc.save(`Etichetta_${codiceLotto}_${nomeProdotto.replace(/\s+/g, '_')}.pdf`);
}

export function downloadShelfLifePdf(params: {
  items: ShelfLifeItem[];
  ricette?: RicettaProduzioneRecord[];
}) {
  const { items, ricette = [] } = params;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  let y = addHeader(
    doc,
    'Tabelle Shelf Life Prodotti · Piano Autocontrollo HACCP',
    'Panificio Morrone Cosimo',
    'Tempi di conservazione (TMC / Scadenza) e temperature di stoccaggio per reparto'
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...SLATE_TEXT);
  const intro =
    'Documento di riferimento HACCP (Reg. CE 852/2004 e Reg. UE 1169/2011) per la gestione della durabilità (Shelf Life) dei prodotti sfusi, preparazioni gastronomiche, pasticceria, impasti e materie prime aperte.';
  const introLines = doc.splitTextToSize(intro, 182);
  doc.text(introLines, 14, y);
  y += introLines.length * 4.2 + 4;

  for (const reparto of CATEGORIE_SHELF_LIFE) {
    const groupItems = items.filter((item) => item.reparto === reparto);
    if (groupItems.length === 0) continue;

    y = ensureSpace(doc, y, 22);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...DARK_BLUE);
    doc.text(reparto, 14, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      head: [
        [
          'Prodotto / Categoria',
          'Conservazione',
          'T° Target',
          'Shelf Life / Durata',
          'Note Operative HACCP',
        ],
      ],
      body: groupItems.map((it) => [
        it.prodotto,
        it.modalita_conservazione,
        it.temperatura_target,
        it.durata_label,
        it.note_haccp || '—',
      ]),
      theme: 'striped',
      styles: { fontSize: 7.8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 42, fontStyle: 'bold' },
        1: { cellWidth: 32 },
        2: { cellWidth: 24, fontStyle: 'bold' },
        3: { cellWidth: 30, fontStyle: 'bold' },
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 18);
  }

  const ricetteConScadenza = ricette.filter(
    (r) => r.giorni_scadenza && r.giorni_scadenza > 0
  );
  if (ricetteConScadenza.length > 0) {
    y = ensureSpace(doc, y, 24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...DARK_BLUE);
    doc.text('Shelf Life Configurata sulle Ricette di Produzione', 14, y);
    y += 3;

    autoTable(doc, {
      startY: y,
      head: [['Ricetta / Prodotto Finito', 'Durata Impostata', 'Allergeni']],
      body: ricetteConScadenza.map((r) => [
        r.nome_ricetta,
        `${r.giorni_scadenza} ${r.giorni_scadenza === 1 ? 'giorno' : 'giorni'}`,
        r.allergeni && r.allergeni.length > 0
          ? r.allergeni.join(', ')
          : 'Nessuno dichiarato',
      ]),
      theme: 'striped',
      styles: { fontSize: 8, cellPadding: 2, textColor: SLATE_TEXT },
      headStyles: {
        fillColor: DARK_BLUE,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      margin: { left: 14, right: 14 },
    });
    y = getNextY(doc, y + 18);
  }

  addSignaturesFooter(
    doc,
    y,
    'Firma Responsabile Autocontrollo HACCP',
    'Data Verifica & Aggiornamento'
  );

  doc.save('Tabelle_Shelf_Life_HACCP.pdf');
}
