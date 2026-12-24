import { useEffect, useMemo, useRef, useState } from 'react';
import type { CabLabelPreviewData } from '../lib/bluetoothPrint';
import { formatDateStringIT } from '../lib/supabase';

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  glutine: [
    'glutine',
    'farina',
    'grano',
    'frumento',
    'semola',
    'orzo',
    'segale',
    'avena',
    'farro',
    'kamut',
    'malto',
  ],
  crostacei: ['crostacei', 'gamberi', 'scampi', 'granchio', 'aragosta'],
  uova: ['uova', 'uovo', 'albume', 'tuorlo'],
  pesce: ['pesce', 'tonno', 'acciughe', 'alici', 'salmone', 'merluzzo'],
  arachidi: ['arachidi', 'arachide'],
  soia: ['soia', 'lecitina di soia'],
  latte: [
    'latte',
    'lattosio',
    'mozzarella',
    'burro',
    'panna',
    'formaggio',
    'parmigiano',
    'ricotta',
    'mascarpone',
    'yogurt',
    'scamorza',
    'provola',
    'fior di latte',
    'stracciatella',
  ],
  'frutta a guscio': [
    'frutta a guscio',
    'mandorle',
    'nocciole',
    'noci',
    'pistacchi',
    'anacardi',
    'pinoli',
  ],
  sedano: ['sedano'],
  senape: ['senape'],
  sesamo: ['sesamo', 'semi di sesamo'],
  solfiti: ['solfiti', 'anidride solforosa', 'vino'],
  lupini: ['lupini', 'lupino'],
  molluschi: ['molluschi', 'cozze', 'vongole', 'calamari', 'polpo', 'seppie'],
};

function hasAllergenKeyword(ingredient: string, allergeni: string[]): boolean {
  const lower = ingredient.toLowerCase();
  return allergeni.some((alg) => {
    const lowerAlg = alg.toLowerCase();
    if (lower.includes(lowerAlg)) return true;
    const syns = ALLERGEN_SYNONYMS[lowerAlg];
    return syns ? syns.some((kw) => lower.includes(kw)) : false;
  });
}

function estimateLines(text: string, availW: number, fontSizePx: number, widthFactor = 0.56): number {
  const charsPerLine = Math.max(8, Math.floor(availW / Math.max(1, fontSizePx * widthFactor)));
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 0;
  let lines = 1;
  let current = 0;
  for (const word of words) {
    const len = word.length;
    if (current === 0) {
      current = len;
      if (len > charsPerLine) {
        lines += Math.floor((len - 1) / charsPerLine);
        current = len % charsPerLine || charsPerLine;
      }
    } else if (current + 1 + len <= charsPerLine) {
      current += 1 + len;
    } else {
      lines += 1;
      current = len;
    }
  }
  return lines;
}

interface TsplLabelPreviewProps {
  widthMm: number;
  heightMm: number;
  includeHeader: boolean;
  labelPreviewData?: CabLabelPreviewData;
  documentLabel?: string;
}

export function TsplLabelPreview({
  widthMm,
  heightMm,
  includeHeader,
  labelPreviewData,
  documentLabel,
}: TsplLabelPreviewProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number }>({
    w: 280,
    h: Math.max(120, Math.min(420, Math.round(280 * (heightMm / Math.max(1, widthMm))))),
  });

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setBox({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [widthMm, heightMm]);

  const nomeProdotto =
    labelPreviewData?.nomeProdotto || documentLabel || 'Nome prodotto';
  const ingredienti = useMemo(
    () => labelPreviewData?.ingredienti ?? [],
    [labelPreviewData?.ingredienti]
  );
  const allergeni = useMemo(
    () => labelPreviewData?.allergeni ?? [],
    [labelPreviewData?.allergeni]
  );
  const scadenzaText = labelPreviewData?.dataScadenza
    ? formatDateStringIT(labelPreviewData.dataScadenza)
    : '—';
  const lottoText = labelPreviewData?.codiceLotto || '—';

  const metrics = useMemo(() => {
    const w = box.w;
    const h = box.h;
    const padX = Math.max(10, Math.min(20, Math.round(w * 0.052)));
    const padY = Math.max(8, Math.min(18, Math.round(h * 0.042)));
    const innerW = Math.max(80, w - padX * 2);
    const innerH = Math.max(80, h - padY * 2);
    const isShort = heightMm / Math.max(1, widthMm) < 0.72;
    const showFullHeaderDetails = includeHeader && h >= 190;
    const showFullExpiryLabel = innerW >= 180 && !isShort;

    const gap = Math.max(5, Math.min(14, Math.round(innerH * 0.032)));
    const lblPx = Math.max(
      7.5,
      Math.min(12, Math.round(Math.min(innerW * 0.042, innerH * 0.044) * 2) / 2)
    );

    // Header estimate
    const hdrTitlePx = includeHeader
      ? Math.max(9.5, Math.min(16, Math.round(innerW * 0.052)))
      : 0;
    const hdrSubPx = showFullHeaderDetails
      ? Math.max(7, Math.min(10, Math.round(innerW * 0.032)))
      : 0;
    const headerH = includeHeader
      ? hdrTitlePx * 1.2 +
        (showFullHeaderDetails ? hdrSubPx * 2.6 + 2 : 0) +
        gap +
        4
      : 0;

    // Expiry & Lot footer — size as big as cleanly fits both width and height budget (~40–44% of label)
    const maxFooterH = innerH * (includeHeader ? 0.39 : 0.43);
    const boxPadY = Math.max(4, Math.min(11, Math.round(innerH * 0.025)));
    const boxPadX = Math.max(6, Math.min(13, Math.round(innerW * 0.038)));
    const maxDateChars = Math.max(scadenzaText.length, lottoText.length, 10);
    const maxValByWidth = (innerW - boxPadX * 2) / (maxDateChars * 0.62);
    const maxValByHeight =
      (maxFooterH - boxPadY * 2 - lblPx * 2.3 - gap * 2 - 4) / 2.25;
    const valPx = Math.max(
      11,
      Math.min(28, Math.floor(Math.min(maxValByWidth, maxValByHeight) * 2) / 2)
    );
    const footerH =
      4 +
      gap +
      (boxPadY * 2 + lblPx * 1.25 + 2 + valPx * 1.1) +
      gap +
      (lblPx * 1.2 + 2 + valPx * 1.1);

    // Body zone (Product label + Product name + Ingredients + Allergens)
    const bodyBudgetH = Math.max(36, innerH - headerH - footerH - gap);
    const prodLblH = lblPx * 1.18 + 2;
    const afterProdLblH = Math.max(24, bodyBudgetH - prodLblH);

    // Maximize product title (1–2 lines) within 42% of body space and full width
    let titlePx = 12;
    const maxTitleStart = Math.max(
      13,
      Math.min(34, Math.floor(Math.min(innerW * 0.115, afterProdLblH * 0.48)))
    );
    for (let s = maxTitleStart; s >= 11; s -= 1) {
      const lines = estimateLines(nomeProdotto, innerW, s, 0.59);
      const estH = lines * s * 1.12;
      titlePx = s;
      if (lines <= 2 && estH <= afterProdLblH * 0.48) break;
    }
    const titleLines = Math.min(2, estimateLines(nomeProdotto, innerW, titlePx, 0.59));
    const titleBlockH = prodLblH + titleLines * titlePx * 1.12;

    // Maximize ingredients & allergens inside remaining body space
    const ingStr =
      ingredienti.length > 0 ? `INGREDIENTI: ${ingredienti.join(', ')}` : '';
    const algStr =
      allergeni.length > 0
        ? `ALLERGENI: ${allergeni.map((a) => a.toUpperCase()).join(', ')}`
        : '';
    const ingBudgetH = Math.max(18, bodyBudgetH - titleBlockH - gap);
    let bodyPx = 9.5;
    const maxBodyStart = Math.max(
      9.5,
      Math.min(18.5, Math.floor(Math.min(innerW * 0.068, ingBudgetH * 0.36) * 2) / 2)
    );
    for (let s = maxBodyStart; s >= 8; s -= 0.5) {
      const ingLines = ingStr ? estimateLines(ingStr, innerW, s, 0.55) : 0;
      const algLines = algStr ? estimateLines(algStr, innerW, s, 0.6) : 0;
      const needed =
        ingLines * s * 1.24 +
        (algLines > 0 ? 4 + algLines * s * 1.22 : 0);
      bodyPx = s;
      if (needed <= ingBudgetH) break;
    }

    return {
      padX,
      padY,
      gap,
      boxPadX,
      boxPadY,
      lblPx,
      hdrTitlePx,
      hdrSubPx,
      titlePx,
      bodyPx,
      valPx,
      showFullHeaderDetails,
      showFullExpiryLabel,
    };
  }, [
    box.w,
    box.h,
    widthMm,
    heightMm,
    includeHeader,
    nomeProdotto,
    ingredienti,
    allergeni,
    scadenzaText,
    lottoText,
  ]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Anteprima di stampa ({widthMm}×{heightMm} mm)
        </span>
        <span className="text-[10px] font-semibold text-slate-500">
          {includeHeader ? 'Con intestazione' : 'Senza intestazione'}
        </span>
      </div>

      <div className="rounded-xl bg-slate-100 border border-slate-200 p-2.5 flex justify-center">
        <div
          ref={cardRef}
          className="w-full max-w-[290px] bg-white border-2 border-black rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between text-black"
          style={{
            aspectRatio: `${widthMm} / ${heightMm}`,
            padding: `${metrics.padY}px ${metrics.padX}px`,
            maxHeight: '420px',
          }}
        >
          {/* Top & Body zone */}
          <div
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
            style={{ gap: `${metrics.gap}px` }}
          >
            {includeHeader && (
              <div
                className="text-center border-b-2 border-black shrink-0"
                style={{ paddingBottom: `${Math.max(4, metrics.gap * 0.6)}px` }}
              >
                <p
                  className="font-extrabold leading-tight tracking-wide uppercase text-black"
                  style={{ fontSize: `${metrics.hdrTitlePx}px` }}
                >
                  PANIFICIO MORRONE COSIMO
                </p>
                {metrics.showFullHeaderDetails && (
                  <>
                    <p
                      className="font-semibold leading-tight text-black"
                      style={{ fontSize: `${metrics.hdrSubPx}px` }}
                    >
                      Via delle Sirene sn · 74020 Torricella (TA)
                    </p>
                    <p
                      className="font-mono-tabular leading-tight text-black"
                      style={{ fontSize: `${Math.max(6.5, metrics.hdrSubPx - 0.5)}px` }}
                    >
                      P.I. 03071610731 · C.F. MRRCSM77S02E882Q
                    </p>
                  </>
                )}
              </div>
            )}

            <div className="shrink-0">
              <p
                className="font-bold uppercase tracking-wider text-black leading-none"
                style={{ fontSize: `${metrics.lblPx}px` }}
              >
                PRODOTTO
              </p>
              <p
                className="font-extrabold text-black leading-[1.08] mt-0.5 line-clamp-2"
                style={{ fontSize: `${metrics.titlePx}px` }}
              >
                {nomeProdotto}
              </p>
            </div>

            {labelPreviewData && (
              <div
                className="flex-1 min-h-0 flex flex-col justify-center overflow-hidden"
                style={{
                  fontSize: `${metrics.bodyPx}px`,
                  gap: `${Math.max(3, Math.round(metrics.gap * 0.55))}px`,
                }}
              >
                <p className="leading-[1.22] text-black line-clamp-4">
                  <span className="font-extrabold uppercase text-black">
                    INGREDIENTI:{' '}
                  </span>
                  {ingredienti.length > 0 ? (
                    ingredienti.map((ing, idx) => {
                      const isAlg = hasAllergenKeyword(ing, allergeni);
                      return (
                        <span key={`${ing}-${idx}`}>
                          {idx > 0 ? ', ' : ''}
                          {isAlg ? (
                            <strong className="font-extrabold uppercase">
                              {ing}
                            </strong>
                          ) : (
                            ing
                          )}
                        </span>
                      );
                    })
                  ) : (
                    '—'
                  )}
                </p>
                {allergeni.length > 0 && (
                  <p className="font-extrabold uppercase text-black leading-[1.18] line-clamp-2">
                    ALLERGENI: {allergeni.map((a) => a.toUpperCase()).join(', ')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Bottom footer: divider + boxed Expiry + CODICE LOTTO */}
          <div
            className="shrink-0 border-t-2 border-black flex flex-col"
            style={{
              paddingTop: `${metrics.gap}px`,
              marginTop: `${Math.max(3, Math.round(metrics.gap * 0.6))}px`,
              gap: `${metrics.gap}px`,
            }}
          >
            <div
              className="rounded-lg border-2 border-black bg-white"
              style={{
                padding: `${metrics.boxPadY}px ${metrics.boxPadX}px`,
              }}
            >
              <span
                className="block font-extrabold text-black leading-tight"
                style={{ fontSize: `${metrics.lblPx}px` }}
              >
                {metrics.showFullExpiryLabel
                  ? 'Da consumarsi preferibilmente entro / Scadenza:'
                  : 'Scadenza:'}
              </span>
              <span
                className="block font-extrabold font-mono-tabular text-black leading-[1.08] mt-0.5"
                style={{ fontSize: `${metrics.valPx}px` }}
              >
                {scadenzaText}
              </span>
            </div>

            <div>
              <span
                className="block font-bold uppercase tracking-wider text-black leading-none"
                style={{ fontSize: `${metrics.lblPx}px` }}
              >
                CODICE LOTTO
              </span>
              <span
                className="block font-extrabold font-mono-tabular text-black leading-[1.08] mt-0.5 truncate"
                style={{ fontSize: `${metrics.valPx}px` }}
              >
                {lottoText}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
