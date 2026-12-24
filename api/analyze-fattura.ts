import { GoogleGenAI } from '@google/genai';

interface ExtractedFatturaItem {
  ingrediente: string;
  fornitore: string;
  lotto_fornitore: string;
  scadenza: string;
}

interface ServerlessRequest {
  method?: string;
  body?: unknown;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

const FATTURA_PROMPT = `Sei un assistente esperto di tracciabilità alimentare HACCP per panificio, pasticceria, pizzeria e gastronomia.
Analizza questa foto di una fattura, DDT o etichetta fornitore ed estrai TUTTE le materie prime/ingredienti alimentari presenti.
Per ciascun articolo restituisci:
- ingrediente: nome normalizzato e pulito dell'ingrediente base in italiano (esempio: "Farina Tipo 0", "Farina Manitoba", "Mozzarella", "Pomodoro Pelato", "Olio Extravergine di Oliva", "Lievito di Birra", "Sale Fino", "Burro", "Zucchero", "Prosciutto Cotto", "Uova"). Evita codici articolo, pesi o formati nel nome ingrediente se non necessari alla distinzione.
- fornitore: ragione sociale o nome del fornitore/produttore visibile sul documento (stringa vuota se non leggibile).
- lotto_fornitore: codice lotto o partita indicato (es. "L261104", "24/312", ecc.; stringa vuota se non presente).
- scadenza: data di scadenza / TMC preferibilmente in formato YYYY-MM-DD (se presente solo mese/anno es. "12/2026" scrivi "2026-12-31" o il testo originale; stringa vuota se non presente).

Restituisci esclusivamente un array JSON conforme allo schema.`;

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse
): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(204).end();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.status(405).json({ error: 'Metodo non consentito. Usa POST.' });
    return;
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(500).json({
        error:
          'Chiave API Gemini non configurata sul server (GEMINI_API_KEY mancante). Aggiungila nelle variabili d’ambiente su Vercel e ripubblica.',
      });
      return;
    }

    let parsedBody: { imageBase64?: unknown; mimeType?: unknown } = {};
    if (typeof req.body === 'string') {
      try {
        parsedBody = JSON.parse(req.body) as {
          imageBase64?: unknown;
          mimeType?: unknown;
        };
      } catch {
        res.status(400).json({ error: 'Richiesta JSON non valida.' });
        return;
      }
    } else if (req.body && typeof req.body === 'object') {
      parsedBody = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
      };
    }

    const imageBase64 =
      typeof parsedBody.imageBase64 === 'string'
        ? parsedBody.imageBase64.trim()
        : '';
    const mimeType =
      typeof parsedBody.mimeType === 'string' && parsedBody.mimeType.trim()
        ? parsedBody.mimeType.trim()
        : 'image/jpeg';

    if (!imageBase64) {
      res.status(400).json({
        error:
          'Immagine mancante. Scatta o seleziona una foto della fattura o etichetta.',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: [
        {
          type: 'image',
          mime_type: mimeType,
          data: imageBase64,
        },
        {
          type: 'text',
          text: FATTURA_PROMPT,
        },
      ],
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              ingrediente: {
                type: 'string',
                description:
                  "Nome normalizzato dell'ingrediente in italiano, es. 'Farina Tipo 0', 'Mozzarella'.",
              },
              fornitore: {
                type: 'string',
                description: 'Nome o ragione sociale del fornitore.',
              },
              lotto_fornitore: {
                type: 'string',
                description: 'Numero o codice lotto del fornitore.',
              },
              scadenza: {
                type: 'string',
                description:
                  'Data di scadenza (formato YYYY-MM-DD se possibile).',
              },
            },
            required: [
              'ingrediente',
              'fornitore',
              'lotto_fornitore',
              'scadenza',
            ],
          },
        },
      },
    });

    const rawText = (interaction.output_text ?? '[]').trim();
    let items: ExtractedFatturaItem[] = [];
    try {
      const json = JSON.parse(rawText);
      if (Array.isArray(json)) {
        items = json.map((item) => ({
          ingrediente: String(item?.ingrediente ?? '').trim(),
          fornitore: String(item?.fornitore ?? '').trim(),
          lotto_fornitore: String(item?.lotto_fornitore ?? '').trim(),
          scadenza: String(item?.scadenza ?? '').trim(),
        }));
      }
    } catch {
      res.status(502).json({
        error:
          'Risposta AI non interpretabile come JSON valido. Riprova con una foto più nitida.',
      });
      return;
    }

    res.status(200).json({ items });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Errore analisi immagine con Gemini';
    res.status(500).json({
      error: `Analisi AI non riuscita: ${message}`,
    });
  }
}
