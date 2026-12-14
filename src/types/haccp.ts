export type NavSection =
  | 'oggi'
  | 'temperature'
  | 'pulizie'
  | 'abbattitore'
  | 'olio'
  | 'lotti_etichette'
  | 'allergeni';

export type FriggitriceNome =
  | 'Friggitrice Gastronomia'
  | 'Friggitrice Pizzeria (Vasca SX)'
  | 'Friggitrice Pizzeria (Vasca DX)';

export const FRIGGITRICI: FriggitriceNome[] = [
  'Friggitrice Gastronomia',
  'Friggitrice Pizzeria (Vasca SX)',
  'Friggitrice Pizzeria (Vasca DX)',
];

export type TipoOperazioneOlio =
  | 'Test TPM (% Composti Polari)'
  | 'Cambio Olio Completo'
  | 'Filtrazione';

export const OPERAZIONI_OLIO: TipoOperazioneOlio[] = [
  'Test TPM (% Composti Polari)',
  'Cambio Olio Completo',
  'Filtrazione',
];

export interface ControlloOlioRecord {
  id: string | number;
  created_at: string;
  friggitrice: string;
  tipo_operazione: string;
  valore_tpm: number | null;
  conforme: boolean;
  operatore: string;
}

export type ZonaTemperatura =
  | 'Laboratorio'
  | 'Zona Vendita'
  | 'Zona Pizzeria / Deposito';

export const ZONE_TEMPERATURA: ZonaTemperatura[] = [
  'Laboratorio',
  'Zona Vendita',
  'Zona Pizzeria / Deposito',
];

export type TipoSogliaTemperatura =
  | 'Frigo (0°C / +4°C)'
  | 'Congelatore (≤ -18°C)'
  | 'Caldo (≥ +65°C)';

export type AttrezzaturaTemperatura = TipoSogliaTemperatura;

export interface AttrezzaturaItem {
  id: string;
  nome: string;
  tipoSoglia: TipoSogliaTemperatura;
  zonaConsigliata: ZonaTemperatura;
}

export interface TemperatureRecord {
  id: string | number;
  created_at: string;
  zona: string;
  attrezzatura: string;
  valore: number;
  operatore: string;
  conforme: boolean;
  azione_correttiva: string | null;
}

export type ZonaPulizia =
  | 'Laboratorio'
  | 'Zona Vendita'
  | 'Zona Pizzeria / Deposito';

export type FrequenzaPulizia = 'giornaliera' | 'settimanale' | 'mensile';

export interface PuliziaRecord {
  id: string | number;
  created_at: string;
  zona: string;
  elemento: string;
  frequenza?: FrequenzaPulizia | string | null;
  operatore: string;
}

export interface PuliziaPeriodicaItem {
  id: string;
  frequenza: 'settimanale' | 'mensile';
  zonaTag: 'Pulizie Settimanali HACCP' | 'Pulizie Mensili HACCP';
  reparto: string;
  elemento: string;
  descrizione: string;
}

export type TipoAbbattitoreLotto = 'Ciclo Abbattimento' | 'Lotto Materia Prima';

export interface AbbattitoreLottoRecord {
  id: string | number;
  created_at: string;
  tipo: TipoAbbattitoreLotto;
  prodotto: string;
  dettagli: string;
  operatore: string;
  foto_url: string | null;
}

export type CategoriaAllergeni = 'Panetteria' | 'Gastronomia' | 'Pasticceria';

export interface AllergeneProdottoRecord {
  id: string | number;
  created_at?: string;
  prodotto: string;
  categoria: CategoriaAllergeni;
  lista_allergeni: string[];
}

export interface LottoMateriaPrimaRecord {
  id: string | number;
  created_at: string;
  ingrediente: string;
  fornitore: string | null;
  lotto_fornitore: string;
  scadenza: string | null;
  foto_fattura_url: string | null;
  attivo: boolean;
}

export interface RicettaProduzioneRecord {
  id: string | number;
  created_at?: string;
  nome_ricetta: string;
  ingredienti: string[];
  allergeni: string[];
  giorni_scadenza?: number | null;
}

export interface IngredienteLottoAbbinato {
  ingrediente: string;
  lotto_fornitore: string;
  fornitore?: string | null;
  scadenza?: string | null;
  lotto_id?: string | number | null;
}

export interface LottoProdottoFinitoRecord {
  id: string | number;
  created_at: string;
  codice_lotto: string;
  nome_prodotto: string;
  ricetta_id?: string | number | null;
  ingredienti_lotti: IngredienteLottoAbbinato[];
  allergeni: string[];
  data_scadenza?: string | null;
  operatore?: string | null;
}

export interface AccessoUslRecord {
  id: string;
  created_at: string;
  token_id: string;
  token_hash: string;
  etichetta: string | null;
  durata_minuti: number;
  scade_il: string;
  revocato: boolean;
  operatore: string | null;
}

export interface AccessoDipendenteRecord {
  id: string;
  created_at: string;
  token_id: string;
  token_hash: string;
  nome_dipendente: string;
  ruolo: string | null;
  durata_minuti: number;
  scade_il: string;
  revocato: boolean;
  creato_da: string | null;
}

export interface AttrezzaturaConfig {
  nome: TipoSogliaTemperatura;
  sogliaLabel: string;
  defaultValore: number;
  verificaConformita: (val: number) => boolean;
}

export const ATTREZZATURE_CONFIG: AttrezzaturaConfig[] = [
  {
    nome: 'Frigo (0°C / +4°C)',
    sogliaLabel: 'da 0 °C a +4 °C',
    defaultValore: 2.5,
    verificaConformita: (val) => val >= 0 && val <= 4,
  },
  {
    nome: 'Congelatore (≤ -18°C)',
    sogliaLabel: '≤ -18 °C',
    defaultValore: -19.5,
    verificaConformita: (val) => val <= -18,
  },
  {
    nome: 'Caldo (≥ +65°C)',
    sogliaLabel: '≥ +65 °C',
    defaultValore: 68.0,
    verificaConformita: (val) => val >= 65,
  },
];

export const DEFAULT_ATTREZZATURE: AttrezzaturaItem[] = [
  // 1. Laboratorio (3 attrezzature)
  {
    id: 'lab-frigo-materie-prime',
    nome: 'Frigo Materie Prime',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Laboratorio',
  },
  {
    id: 'lab-frigo-impasti',
    nome: 'Frigo Impasti',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Laboratorio',
  },
  {
    id: 'lab-congelatore',
    nome: 'Congelatore',
    tipoSoglia: 'Congelatore (≤ -18°C)',
    zonaConsigliata: 'Laboratorio',
  },

  // 2. Zona Vendita (7 attrezzature)
  {
    id: 'vendita-banco-salumi',
    nome: 'Banco Salumi',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Zona Vendita',
  },
  {
    id: 'vendita-banco-mozzarella',
    nome: 'Banco Mozzarella',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Zona Vendita',
  },
  {
    id: 'vendita-vetrina-dolci-1',
    nome: 'Vetrina Dolci 1',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Zona Vendita',
  },
  {
    id: 'vendita-vetrina-dolci-2',
    nome: 'Vetrina Dolci 2',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Zona Vendita',
  },
  {
    id: 'vendita-vetrina-congelatore',
    nome: 'Vetrina Congelatore',
    tipoSoglia: 'Congelatore (≤ -18°C)',
    zonaConsigliata: 'Zona Vendita',
  },
  {
    id: 'vendita-frigo-sottobanco',
    nome: 'Frigo Sottobanco',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Zona Vendita',
  },
  {
    id: 'vendita-piano-gastronomia',
    nome: 'Piano gastronomia',
    tipoSoglia: 'Caldo (≥ +65°C)',
    zonaConsigliata: 'Zona Vendita',
  },

  // 3. Zona Pizzeria / Deposito (4 attrezzature)
  {
    id: 'pizzeria-congelatore-pozzetto',
    nome: 'Congelatore a Pozzetto',
    tipoSoglia: 'Congelatore (≤ -18°C)',
    zonaConsigliata: 'Zona Pizzeria / Deposito',
  },
  {
    id: 'pizzeria-congelatore',
    nome: 'Congelatore',
    tipoSoglia: 'Congelatore (≤ -18°C)',
    zonaConsigliata: 'Zona Pizzeria / Deposito',
  },
  {
    id: 'pizzeria-vetrina-banco-pizza',
    nome: 'Vetrina Banco Pizza',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Zona Pizzeria / Deposito',
  },
  {
    id: 'pizzeria-vetrina-muro',
    nome: 'Vetrina Muro',
    tipoSoglia: 'Frigo (0°C / +4°C)',
    zonaConsigliata: 'Zona Pizzeria / Deposito',
  },
];

export function calcolaConformitaTemperatura(
  tipoSoglia: TipoSogliaTemperatura,
  valore: number
): boolean {
  if (Number.isNaN(valore)) return false;
  const cfg = ATTREZZATURE_CONFIG.find((c) => c.nome === tipoSoglia);
  return cfg ? cfg.verificaConformita(valore) : false;
}

export function getSogliaLabel(tipoSoglia: TipoSogliaTemperatura): string {
  return (
    ATTREZZATURE_CONFIG.find((c) => c.nome === tipoSoglia)?.sogliaLabel ?? ''
  );
}

export function getDefaultValore(tipoSoglia: TipoSogliaTemperatura): number {
  return (
    ATTREZZATURE_CONFIG.find((c) => c.nome === tipoSoglia)?.defaultValore ?? 2.5
  );
}

export const PULIZIE_MACRO_ZONE: {
  zona: ZonaPulizia;
  descrizione: string;
}[] = [
  {
    zona: 'Laboratorio',
    descrizione: 'Impastatrici, forni, piani di lavoro, celle frigo e pavimenti',
  },
  {
    zona: 'Zona Vendita',
    descrizione: 'Banchi taglio, vetrine dolci/salumi, bilance e piano gastronomia',
  },
  {
    zona: 'Zona Pizzeria / Deposito',
    descrizione: 'Banco pizza, vetrine, congelatori a pozzetto e area deposito',
  },
];

export const ZONA_PULIZIE_SETTIMANALI = 'Pulizie Settimanali HACCP' as const;
export const ZONA_PULIZIE_MENSILI = 'Pulizie Mensili HACCP' as const;

export const PULIZIE_SETTIMANALI_HACCP: PuliziaPeriodicaItem[] = [
  {
    id: 'sett-affettatrici-banchi',
    frequenza: 'settimanale',
    zonaTag: ZONA_PULIZIE_SETTIMANALI,
    reparto: 'Zona Vendita',
    elemento: 'Sanificazione approfondita affettatrici, bilance e banchi taglio',
    descrizione:
      'Smontaggio parti mobili e paralama affettatrici, detersione, disinfezione alimentare e risciacquo.',
  },
  {
    id: 'sett-cappe-cottura',
    frequenza: 'settimanale',
    zonaTag: ZONA_PULIZIE_SETTIMANALI,
    reparto: 'Laboratorio / Gastronomia',
    elemento: 'Pulizia e sgrassaggio cappe aspiranti, filtri e piastre cottura',
    descrizione:
      'Lavaggio filtri cappa, sgrassaggio piani cottura, piano gastronomia e zone adiacenti alle friggitrici.',
  },
  {
    id: 'sett-impastatrici-teglie',
    frequenza: 'settimanale',
    zonaTag: ZONA_PULIZIE_SETTIMANALI,
    reparto: 'Laboratorio / Pizzeria',
    elemento: 'Igienizzazione impastatrici, spezzatrici e carrelli porta-teglie',
    descrizione:
      'Pulizia profonda vasche, spirali, griglie di protezione, banco pizza e telai carrelli.',
  },
  {
    id: 'sett-guarnizioni-frigo',
    frequenza: 'settimanale',
    zonaTag: ZONA_PULIZIE_SETTIMANALI,
    reparto: 'Tutte le Zone',
    elemento: 'Pulizia guarnizioni, ripiani interni e vaschette frigo e vetrine',
    descrizione:
      'Sanificazione guarnizioni magnetiche, ripiani interni e vaschette condensa frigo/vetrine 0°/+4°C.',
  },
  {
    id: 'sett-pavimenti-scarichi',
    frequenza: 'settimanale',
    zonaTag: ZONA_PULIZIE_SETTIMANALI,
    reparto: 'Tutte le Zone',
    elemento: 'Lavaggio approfondito pavimenti, piletti di scarico e bidoni rifiuti',
    descrizione:
      'Spostamento attrezzature su ruote, disinfezione piletti di scarico a pavimento e contenitori rifiuti.',
  },
];

export const PULIZIE_MENSILI_HACCP: PuliziaPeriodicaItem[] = [
  {
    id: 'mens-congelatori-sbrinamento',
    frequenza: 'mensile',
    zonaTag: ZONA_PULIZIE_MENSILI,
    reparto: 'Laboratorio / Pizzeria / Vendita',
    elemento: 'Sbrinamento e sanificazione interna congelatori e pozzetti',
    descrizione:
      'Rimozione accumuli di ghiaccio, pulizia pareti interne e controllo guarnizioni dei congelatori ≤ -18°C.',
  },
  {
    id: 'mens-celle-evaporatori',
    frequenza: 'mensile',
    zonaTag: ZONA_PULIZIE_MENSILI,
    reparto: 'Laboratorio / Vendita',
    elemento: 'Pulizia profonda celle frigo, evaporatori e griglie aerazione',
    descrizione:
      'Pulizia griglie ventole, canaline di scolo condensa e sanificazione completa pareti interne celle.',
  },
  {
    id: 'mens-forni-cottura',
    frequenza: 'mensile',
    zonaTag: ZONA_PULIZIE_MENSILI,
    reparto: 'Laboratorio / Pizzeria',
    elemento: 'Detersione straordinaria forni di cottura, vetri e camini',
    descrizione:
      'Pulizia camere di cottura, vetri sportelli, guarnizioni e superfici esterne forni panificio e pizzeria.',
  },
  {
    id: 'mens-deposito-scaffali',
    frequenza: 'mensile',
    zonaTag: ZONA_PULIZIE_MENSILI,
    reparto: 'Zona Pizzeria / Deposito',
    elemento: 'Sanificazione deposito materie prime, scaffalature e pedane',
    descrizione:
      'Pulizia sotto pedane e scaffali farine/materie prime con verifica visiva assenza tracce di infestanti.',
  },
  {
    id: 'mens-pareti-zanzariere',
    frequenza: 'mensile',
    zonaTag: ZONA_PULIZIE_MENSILI,
    reparto: 'Tutte le Zone',
    elemento: 'Pulizia approfondita pareti lavabili, porte e reti zanzariere',
    descrizione:
      'Detersione rivestimenti lavabili ad altezza uomo, maniglie, guarnizioni porte e zanzariere.',
  },
];

export const CATEGORIE_PRODOTTI: CategoriaAllergeni[] = [
  'Panetteria',
  'Gastronomia',
  'Pasticceria',
];

export interface AllergeneUE {
  codice: number;
  nome: string;
  descrizione: string;
}

export const ALLERGENI_UE: AllergeneUE[] = [
  {
    codice: 1,
    nome: 'Glutine',
    descrizione: 'Cereali contenenti glutine (grano, segale, orzo, avena, farro)',
  },
  {
    codice: 2,
    nome: 'Crostacei',
    descrizione: 'Crostacei e prodotti a base di crostacei',
  },
  {
    codice: 3,
    nome: 'Uova',
    descrizione: 'Uova e prodotti a base di uova',
  },
  {
    codice: 4,
    nome: 'Pesce',
    descrizione: 'Pesce e prodotti a base di pesce',
  },
  {
    codice: 5,
    nome: 'Arachidi',
    descrizione: 'Arachidi e prodotti a base di arachidi',
  },
  {
    codice: 6,
    nome: 'Soia',
    descrizione: 'Soia e prodotti a base di soia',
  },
  {
    codice: 7,
    nome: 'Latte',
    descrizione: 'Latte e prodotti a base di latte (incluso lattosio)',
  },
  {
    codice: 8,
    nome: 'Frutta a guscio',
    descrizione: 'Mandorle, nocciole, noci, anacardi, pistacchi, noci pecan',
  },
  {
    codice: 9,
    nome: 'Sedano',
    descrizione: 'Sedano e prodotti a base di sedano',
  },
  {
    codice: 10,
    nome: 'Senape',
    descrizione: 'Senape e prodotti a base di senape',
  },
  {
    codice: 11,
    nome: 'Sesamo',
    descrizione: 'Semi di sesamo e prodotti a base di semi di sesamo',
  },
  {
    codice: 12,
    nome: 'Solfiti',
    descrizione: 'Anidride solforosa e solfiti in concentrazioni > 10 mg/kg',
  },
  {
    codice: 13,
    nome: 'Lupini',
    descrizione: 'Lupini e prodotti a base di lupini',
  },
  {
    codice: 14,
    nome: 'Molluschi',
    descrizione: 'Molluschi e prodotti a base di molluschi',
  },
];

export type CategoriaShelfLife =
  | 'Panetteria'
  | 'Gastronomia'
  | 'Pasticceria'
  | 'Pizzeria & Impasti'
  | 'Semilavorati & Aperti';

export const CATEGORIE_SHELF_LIFE: CategoriaShelfLife[] = [
  'Panetteria',
  'Gastronomia',
  'Pasticceria',
  'Pizzeria & Impasti',
  'Semilavorati & Aperti',
];

export interface ShelfLifeItem {
  id: string;
  reparto: CategoriaShelfLife;
  prodotto: string;
  modalita_conservazione: string;
  temperatura_target: string;
  durata_label: string;
  giorni_indicativi: number | null;
  note_haccp: string;
}

export const DEFAULT_SHELF_LIFE_ITEMS: ShelfLifeItem[] = [
  {
    id: 'sl-pane-semola',
    reparto: 'Panetteria',
    prodotto: 'Pane e panini di semola (sfusi)',
    modalita_conservazione: 'Ambiente fresco e asciutto',
    temperatura_target: '+15°C / +22°C',
    durata_label: '24–48 ore (1–2 giorni)',
    giorni_indicativi: 2,
    note_haccp:
      'Conservare in ceste forate o sacchetti di carta alimentare microforata; non chiudere a caldo in plastica.',
  },
  {
    id: 'sl-focaccia-barese',
    reparto: 'Panetteria',
    prodotto: 'Focaccia barese e focacce semplici al taglio',
    modalita_conservazione: 'Ambiente / Banco vendita coperto',
    temperatura_target: '+15°C / +22°C',
    durata_label: '24 ore (in giornata)',
    giorni_indicativi: 1,
    note_haccp:
      'Vendita e consumo preferibile in giornata; proteggere con teche/vetrine chiuse da contaminazioni.',
  },
  {
    id: 'sl-focacce-farcite',
    reparto: 'Panetteria',
    prodotto: 'Focacce farcite e saltimbocca (con salumi/latticini)',
    modalita_conservazione: 'Vetrina refrigerata',
    temperatura_target: '0°C / +4°C',
    durata_label: '24 ore (1 giorno)',
    giorni_indicativi: 1,
    note_haccp:
      'Mantenere catena del freddo costante tra 0°C e +4°C; non esporre a temperatura ambiente oltre 2 ore.',
  },
  {
    id: 'sl-friselle-taralli',
    reparto: 'Panetteria',
    prodotto: 'Taralli, friselle e prodotti da forno secchi',
    modalita_conservazione: 'Ambiente asciutto e sigillato',
    temperatura_target: '+15°C / +22°C',
    durata_label: '60 giorni (TMC)',
    giorni_indicativi: 60,
    note_haccp:
      'Confezionamento ermetico in buste idonee al contatto alimentare con codice lotto e TMC in etichetta.',
  },
  {
    id: 'sl-gastronomia-calda',
    reparto: 'Gastronomia',
    prodotto:
      'Gastronomia cotta al banco caldo (Lasagne, Parmigiana, Melanzane ripiene, Patate e salsiccia, Polpette)',
    modalita_conservazione: 'Mantenimento a caldo (Piano Gastronomia)',
    temperatura_target: '≥ +65°C',
    durata_label: 'Fine servizio (max 6–12 ore)',
    giorni_indicativi: 1,
    note_haccp:
      'Mantenere sempre ≥ +65°C al cuore. Le eccedenze non abbattute entro 2 ore vanno scartate a fine turno.',
  },
  {
    id: 'sl-arancini-crocchette',
    reparto: 'Gastronomia',
    prodotto: 'Arancini, crocchette di patate e fritti di gastronomia',
    modalita_conservazione: 'Caldo (≥ +65°C) o Refrigerato post-cottura',
    temperatura_target: '≥ +65°C / 0°C..+4°C',
    durata_label: 'In giornata (max 12h caldo / 48h frigo)',
    giorni_indicativi: 2,
    note_haccp:
      'Se non consumati in giornata, abbattere entro 120 min a ≤ +10°C e conservare a 0/+4°C max 48 ore.',
  },
  {
    id: 'sl-gastronomia-abbattuta',
    reparto: 'Gastronomia',
    prodotto: 'Piatti pronti e sughi cotti dopo abbattimento positivo',
    modalita_conservazione: 'Abbattimento rapido + Frigorifero',
    temperatura_target: '0°C / +4°C',
    durata_label: '3 giorni (72 ore)',
    giorni_indicativi: 3,
    note_haccp:
      'Abbattimento da +65°C a +3°C entro 90–120 min. Stoccare in contenitori chiusi con etichetta data e lotto.',
  },
  {
    id: 'sl-gastronomia-congelata',
    reparto: 'Gastronomia',
    prodotto: 'Preparazioni gastronomiche e basi cotte congelate',
    modalita_conservazione: 'Abbattimento negativo + Congelatore',
    temperatura_target: '≤ -18°C',
    durata_label: '60 giorni',
    giorni_indicativi: 60,
    note_haccp:
      'Indicare data congelamento e scadenza in etichetta. Scongelare esclusivamente in frigorifero a 0/+4°C.',
  },
  {
    id: 'sl-biscotti-latte',
    reparto: 'Pasticceria',
    prodotto: 'Biscotti da latte e frollini da forno secchi',
    modalita_conservazione: 'Ambiente fresco e asciutto',
    temperatura_target: '+15°C / +22°C',
    durata_label: '30 giorni',
    giorni_indicativi: 30,
    note_haccp:
      'Conservare in contenitori alimentari ermetici o confezioni sigillate al riparo da umidità e luce diretta.',
  },
  {
    id: 'sl-pasta-mandorle',
    reparto: 'Pasticceria',
    prodotto: 'Pasta di mandorle e pasticceria secca alle mandorle',
    modalita_conservazione: 'Ambiente fresco / Vetrina asciutta',
    temperatura_target: '+12°C / +18°C',
    durata_label: '15 giorni',
    giorni_indicativi: 15,
    note_haccp:
      'Proteggere dall’umidità e da fonti di calore; indicare sempre allergene frutta a guscio e lotto.',
  },
  {
    id: 'sl-pasticceria-fresca',
    reparto: 'Pasticceria',
    prodotto: 'Pasticceria fresca (crema, panna, ricotta, mascarpone)',
    modalita_conservazione: 'Vetrina Dolci refrigerata',
    temperatura_target: '0°C / +4°C',
    durata_label: '48 ore (2 giorni)',
    giorni_indicativi: 2,
    note_haccp:
      'Prodotto ad alta deperibilità microbiologica: mantenere rigorosamente tra 0°C e +4°C fino alla vendita.',
  },
  {
    id: 'sl-pasticceria-congelata',
    reparto: 'Pasticceria',
    prodotto: 'Torte, semifreddi e basi di pasticceria congelati',
    modalita_conservazione: 'Vetrina Congelatore / Congelatore',
    temperatura_target: '≤ -18°C',
    durata_label: '60–90 giorni',
    giorni_indicativi: 60,
    note_haccp:
      'Una volta scongelato in frigo (0/+4°C), consumare entro 24–48 ore e non ricongelare mai.',
  },
  {
    id: 'sl-impasti-maturazione',
    reparto: 'Pizzeria & Impasti',
    prodotto: 'Impasti per pane e pizza in maturazione',
    modalita_conservazione: 'Frigo Impasti',
    temperatura_target: '0°C / +4°C',
    durata_label: '24–72 ore (1–3 giorni)',
    giorni_indicativi: 3,
    note_haccp:
      'Cassette alimentari pulite e coperte con indicazione di data/ora impasto e farina utilizzata.',
  },
  {
    id: 'sl-basi-pizza',
    reparto: 'Pizzeria & Impasti',
    prodotto: 'Panetti stesi e basi pizza precotte',
    modalita_conservazione: 'Vetrina Banco Pizza / Frigo',
    temperatura_target: '0°C / +4°C',
    durata_label: '48–72 ore (2–3 giorni)',
    giorni_indicativi: 3,
    note_haccp:
      'Raffreddare completamente le basi precotte prima di chiudere in contenitori o film alimentare.',
  },
  {
    id: 'sl-mozzarella-latticini',
    reparto: 'Semilavorati & Aperti',
    prodotto: 'Mozzarella, fiordilatte e formaggi freschi (confezione aperta)',
    modalita_conservazione: 'Banco Mozzarella / Frigo Materie Prime',
    temperatura_target: '0°C / +4°C',
    durata_label: '48–72 ore dall’apertura',
    giorni_indicativi: 3,
    note_haccp:
      'Conservare immersi nel liquido di governo o avvolti in pellicola con etichetta data apertura e lotto origine.',
  },
  {
    id: 'sl-salumi-salse-aperti',
    reparto: 'Semilavorati & Aperti',
    prodotto: 'Salumi affettati / aperti e polpa di pomodoro aperta',
    modalita_conservazione: 'Banco Salumi / Frigo Sottobanco',
    temperatura_target: '0°C / +4°C',
    durata_label: '3 giorni (72 ore dall’apertura)',
    giorni_indicativi: 3,
    note_haccp:
      'Trasferire eventuali conserve in vaschette alimentari idonee con coperchio, data di apertura e lotto fornitore.',
  },
];

