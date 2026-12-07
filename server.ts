import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const ACCESS_SIGNING_SECRET =
  process.env.USL_TOKEN_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const MAX_USL_DURATION_MINUTES = 43200; // 30 giorni
const MAX_EMPLOYEE_DURATION_MINUTES = 525600; // 365 giorni
const revokedUslTokenIds = new Set<string>();
const revokedEmployeeTokenIds = new Set<string>();

interface UslTokenPayload {
  id: string;
  exp: number;
  dur: number;
  lbl: string;
}

interface EmployeeTokenPayload {
  id: string;
  typ: 'dip';
  exp: number;
  dur: number;
  emp: string;
  role: string;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function signTokenPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', ACCESS_SIGNING_SECRET)
    .update(payloadB64, 'utf8')
    .digest('base64url');
}

function verifySignatureAndParse<T>(token: string): {
  ok: boolean;
  reason?: string;
  parsed?: Partial<T>;
} {
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0 || dotIdx >= trimmed.length - 1) {
    return { ok: false, reason: 'Formato token non valido.' };
  }

  const payloadB64 = trimmed.slice(0, dotIdx);
  const sig = trimmed.slice(dotIdx + 1);
  if (!payloadB64 || !sig || sig.includes('.')) {
    return { ok: false, reason: 'Formato firma token non valido.' };
  }

  const expectedSig = signTokenPayload(payloadB64);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return { ok: false, reason: 'Firma token non valida o non più attiva.' };
  }

  try {
    const jsonStr = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonStr) as Partial<T>;
    return { ok: true, parsed };
  } catch {
    return { ok: false, reason: 'Contenuto token illeggibile.' };
  }
}

function verifyUslTokenString(token: string): {
  valid: boolean;
  expired?: boolean;
  revoked?: boolean;
  reason?: string;
  payload?: UslTokenPayload;
} {
  const sigCheck = verifySignatureAndParse<UslTokenPayload>(token);
  if (!sigCheck.ok || !sigCheck.parsed) {
    return { valid: false, reason: sigCheck.reason };
  }
  const parsed = sigCheck.parsed;

  if (
    typeof parsed.id !== 'string' ||
    !parsed.id ||
    typeof parsed.exp !== 'number' ||
    !Number.isFinite(parsed.exp)
  ) {
    return { valid: false, reason: 'Dati token incompleti.' };
  }

  if (revokedUslTokenIds.has(parsed.id)) {
    return {
      valid: false,
      revoked: true,
      reason: 'Accesso revocato dal responsabile HACCP.',
      payload: {
        id: parsed.id,
        exp: parsed.exp,
        dur: typeof parsed.dur === 'number' ? parsed.dur : 60,
        lbl: typeof parsed.lbl === 'string' ? parsed.lbl : 'Controllo USL / ASL',
      },
    };
  }

  if (Date.now() >= parsed.exp) {
    return {
      valid: false,
      expired: true,
      reason: 'Tempo di accesso scaduto.',
      payload: {
        id: parsed.id,
        exp: parsed.exp,
        dur: typeof parsed.dur === 'number' ? parsed.dur : 60,
        lbl: typeof parsed.lbl === 'string' ? parsed.lbl : 'Controllo USL / ASL',
      },
    };
  }

  return {
    valid: true,
    payload: {
      id: parsed.id,
      exp: parsed.exp,
      dur: typeof parsed.dur === 'number' ? parsed.dur : 60,
      lbl: typeof parsed.lbl === 'string' ? parsed.lbl : 'Controllo USL / ASL',
    },
  };
}

function verifyEmployeeTokenString(token: string): {
  signatureValid: boolean;
  valid: boolean;
  expired?: boolean;
  revoked?: boolean;
  reason?: string;
  payload?: EmployeeTokenPayload;
} {
  const sigCheck = verifySignatureAndParse<EmployeeTokenPayload>(token);
  if (!sigCheck.ok || !sigCheck.parsed) {
    return {
      signatureValid: false,
      valid: false,
      reason: sigCheck.reason,
    };
  }
  const parsed = sigCheck.parsed;

  if (
    parsed.typ !== 'dip' ||
    typeof parsed.id !== 'string' ||
    !parsed.id ||
    typeof parsed.exp !== 'number' ||
    !Number.isFinite(parsed.exp) ||
    typeof parsed.emp !== 'string' ||
    !parsed.emp.trim()
  ) {
    return {
      signatureValid: false,
      valid: false,
      reason: 'Token dipendente non valido.',
    };
  }

  const normalizedPayload: EmployeeTokenPayload = {
    id: parsed.id,
    typ: 'dip',
    exp: parsed.exp,
    dur: typeof parsed.dur === 'number' ? parsed.dur : 480,
    emp: parsed.emp.trim(),
    role:
      typeof parsed.role === 'string' && parsed.role.trim()
        ? parsed.role.trim()
        : 'Operatore Laboratorio',
  };

  if (revokedEmployeeTokenIds.has(parsed.id)) {
    return {
      signatureValid: true,
      valid: false,
      revoked: true,
      reason: 'Accesso revocato dal titolare.',
      payload: normalizedPayload,
    };
  }

  if (Date.now() >= parsed.exp) {
    return {
      signatureValid: true,
      valid: false,
      expired: true,
      reason: 'Periodo di accesso scaduto.',
      payload: normalizedPayload,
    };
  }

  return {
    signatureValid: true,
    valid: true,
    payload: normalizedPayload,
  };
}

interface ExtractedFatturaItem {
  ingrediente: string;
  fornitore: string;
  lotto_fornitore: string;
  scadenza: string;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.post('/api/usl-access/create', (req, res) => {
    const body = req.body as {
      durataMinuti?: unknown;
      etichetta?: unknown;
    };

    const rawDuration = Number(body?.durataMinuti);
    if (
      !Number.isFinite(rawDuration) ||
      !Number.isInteger(rawDuration) ||
      rawDuration < 1 ||
      rawDuration > MAX_USL_DURATION_MINUTES
    ) {
      res.status(400).json({
        error: `Durata non valida. Inserisci un valore intero tra 1 minuto e ${MAX_USL_DURATION_MINUTES} minuti (30 giorni).`,
      });
      return;
    }

    const rawLabel =
      typeof body?.etichetta === 'string' ? body.etichetta.trim() : '';
    if (rawLabel.length > 120) {
      res.status(400).json({
        error: 'Etichetta troppo lunga (massimo 120 caratteri).',
      });
      return;
    }

    const etichetta = rawLabel || 'Controllo USL / ASL';
    const tokenId = crypto.randomBytes(16).toString('hex');
    const createdAtMs = Date.now();
    const expiresAtMs = createdAtMs + rawDuration * 60_000;

    const payload: UslTokenPayload = {
      id: tokenId,
      exp: expiresAtMs,
      dur: rawDuration,
      lbl: etichetta,
    };

    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url'
    );
    const sig = signTokenPayload(payloadB64);
    const token = `${payloadB64}.${sig}`;

    res.json({
      token,
      tokenId,
      tokenHash: sha256Hex(token),
      createdAt: new Date(createdAtMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      durataMinuti: rawDuration,
      etichetta,
    });
  });

  app.get('/api/usl-access/verify', (req, res) => {
    const rawToken = typeof req.query.token === 'string' ? req.query.token : '';
    if (!rawToken || rawToken.length > 2048) {
      res.json({
        valid: false,
        reason: 'Link di accesso mancante o non valido.',
      });
      return;
    }

    const result = verifyUslTokenString(rawToken);
    if (!result.valid || !result.payload) {
      res.json({
        valid: false,
        expired: Boolean(result.expired),
        revoked: Boolean(result.revoked),
        reason: result.reason || 'Accesso non valido.',
      });
      return;
    }

    res.json({
      valid: true,
      tokenId: result.payload.id,
      tokenHash: sha256Hex(rawToken.trim()),
      expiresAt: new Date(result.payload.exp).toISOString(),
      durataMinuti: result.payload.dur,
      etichetta: result.payload.lbl,
    });
  });

  app.post('/api/usl-access/revoke', (req, res) => {
    const body = req.body as { tokenId?: unknown };
    const tokenId =
      typeof body?.tokenId === 'string' ? body.tokenId.trim() : '';
    if (!/^[a-f0-9]{16,64}$/i.test(tokenId)) {
      res.status(400).json({ error: 'Identificativo token non valido.' });
      return;
    }

    revokedUslTokenIds.add(tokenId);
    res.json({ revoked: true, tokenId });
  });

  app.post('/api/employee-access/create', (req, res) => {
    const body = req.body as {
      nomeDipendente?: unknown;
      ruolo?: unknown;
      durataMinuti?: unknown;
    };

    const nomeDipendente =
      typeof body?.nomeDipendente === 'string' ? body.nomeDipendente.trim() : '';
    if (!nomeDipendente || nomeDipendente.length > 80) {
      res.status(400).json({
        error: 'Inserisci il nome del dipendente (massimo 80 caratteri).',
      });
      return;
    }

    const rawRuolo = typeof body?.ruolo === 'string' ? body.ruolo.trim() : '';
    if (rawRuolo.length > 80) {
      res.status(400).json({
        error: 'Ruolo troppo lungo (massimo 80 caratteri).',
      });
      return;
    }
    const ruolo = rawRuolo || 'Operatore Laboratorio';

    const rawDuration = Number(body?.durataMinuti);
    if (
      !Number.isFinite(rawDuration) ||
      !Number.isInteger(rawDuration) ||
      rawDuration < 1 ||
      rawDuration > MAX_EMPLOYEE_DURATION_MINUTES
    ) {
      res.status(400).json({
        error: `Durata non valida. Inserisci un valore intero tra 1 minuto e ${MAX_EMPLOYEE_DURATION_MINUTES} minuti (365 giorni).`,
      });
      return;
    }

    const tokenId = crypto.randomBytes(16).toString('hex');
    const createdAtMs = Date.now();
    const expiresAtMs = createdAtMs + rawDuration * 60_000;

    const payload: EmployeeTokenPayload = {
      id: tokenId,
      typ: 'dip',
      exp: expiresAtMs,
      dur: rawDuration,
      emp: nomeDipendente,
      role: ruolo,
    };

    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString(
      'base64url'
    );
    const sig = signTokenPayload(payloadB64);
    const token = `${payloadB64}.${sig}`;

    res.json({
      token,
      tokenId,
      tokenHash: sha256Hex(token),
      createdAt: new Date(createdAtMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      durataMinuti: rawDuration,
      nomeDipendente,
      ruolo,
    });
  });

  app.get('/api/employee-access/verify', (req, res) => {
    const rawToken = typeof req.query.token === 'string' ? req.query.token : '';
    if (!rawToken || rawToken.length > 2048) {
      res.json({
        signatureValid: false,
        valid: false,
        reason: 'Link dipendente mancante o non valido.',
      });
      return;
    }

    const result = verifyEmployeeTokenString(rawToken);
    if (!result.signatureValid || !result.payload) {
      res.json({
        signatureValid: false,
        valid: false,
        reason: result.reason || 'Link dipendente non valido.',
      });
      return;
    }

    res.json({
      signatureValid: true,
      valid: result.valid,
      expired: Boolean(result.expired),
      revoked: Boolean(result.revoked),
      reason: result.reason,
      tokenId: result.payload.id,
      tokenHash: sha256Hex(rawToken.trim()),
      expiresAt: new Date(result.payload.exp).toISOString(),
      durataMinuti: result.payload.dur,
      nomeDipendente: result.payload.emp,
      ruolo: result.payload.role,
    });
  });

  app.post('/api/employee-access/revoke', (req, res) => {
    const body = req.body as { tokenId?: unknown };
    const tokenId =
      typeof body?.tokenId === 'string' ? body.tokenId.trim() : '';
    if (!/^[a-f0-9]{16,64}$/i.test(tokenId)) {
      res.status(400).json({ error: 'Identificativo token non valido.' });
      return;
    }

    revokedEmployeeTokenIds.add(tokenId);
    res.json({ revoked: true, tokenId });
  });

  app.post('/api/analyze-fattura', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.status(500).json({
          error:
            'Chiave API Gemini non configurata nel server (GEMINI_API_KEY mancante). Verifica Settings > Secrets.',
        });
        return;
      }

      const body = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      const imageBase64 = body?.imageBase64?.trim();
      const mimeType = body?.mimeType?.trim() || 'image/jpeg';

      if (!imageBase64) {
        res.status(400).json({
          error: 'Immagine mancante. Scatta o seleziona una foto della fattura o etichetta.',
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

      const prompt = `Sei un assistente esperto di tracciabilità alimentare HACCP per panificio, pasticceria, pizzeria e gastronomia.
Analizza questa foto di una fattura, DDT o etichetta fornitore ed estrai TUTTE le materie prime/ingredienti alimentari presenti.
Per ciascun articolo restituisci:
- ingrediente: nome normalizzato e pulito dell'ingrediente base in italiano (esempio: "Farina Tipo 0", "Farina Manitoba", "Mozzarella", "Pomodoro Pelato", "Olio Extravergine di Oliva", "Lievito di Birra", "Sale Fino", "Burro", "Zucchero", "Prosciutto Cotto", "Uova"). Evita codici articolo, pesi o formati nel nome ingrediente se non necessari alla distinzione.
- fornitore: ragione sociale o nome del fornitore/produttore visibile sul documento (stringa vuota se non leggibile).
- lotto_fornitore: codice lotto o partita indicato (es. "L261104", "24/312", ecc.; stringa vuota se non presente).
- scadenza: data di scadenza / TMC preferibilmente in formato YYYY-MM-DD (se presente solo mese/anno es. "12/2026" scrivi "2026-12-31" o il testo originale; stringa vuota se non presente).

Restituisci esclusivamente un array JSON conforme allo schema.`;

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                ingrediente: {
                  type: Type.STRING,
                  description:
                    "Nome normalizzato dell'ingrediente in italiano, es. 'Farina Tipo 0', 'Mozzarella'.",
                },
                fornitore: {
                  type: Type.STRING,
                  description: 'Nome o ragione sociale del fornitore.',
                },
                lotto_fornitore: {
                  type: Type.STRING,
                  description: 'Numero o codice lotto del fornitore.',
                },
                scadenza: {
                  type: Type.STRING,
                  description: 'Data di scadenza (formato YYYY-MM-DD se possibile).',
                },
              },
              required: ['ingrediente', 'fornitore', 'lotto_fornitore', 'scadenza'],
            },
          },
        },
      });

      const rawText = (response.text ?? '[]').trim();
      let parsed: ExtractedFatturaItem[] = [];
      try {
        const json = JSON.parse(rawText);
        if (Array.isArray(json)) {
          parsed = json.map((item) => ({
            ingrediente: String(item?.ingrediente ?? '').trim(),
            fornitore: String(item?.fornitore ?? '').trim(),
            lotto_fornitore: String(item?.lotto_fornitore ?? '').trim(),
            scadenza: String(item?.scadenza ?? '').trim(),
          }));
        }
      } catch {
        res.status(502).json({
          error: 'Risposta AI non interpretabile come JSON valido. Riprova con una foto più nitida.',
        });
        return;
      }

      res.json({ items: parsed });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Errore analisi immagine con Gemini';
      res.status(500).json({
        error: `Analisi AI non riuscita: ${message}`,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.json')
          ) {
            res.setHeader(
              'Cache-Control',
              'no-cache, no-store, must-revalidate'
            );
          }
        },
      })
    );
    app.get('/{*splat}', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build non trovata');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server HACCP in ascolto su http://0.0.0.0:${PORT}`);
  });
}

void startServer();
