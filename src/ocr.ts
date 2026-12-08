import { createWorker } from 'tesseract.js';
import type { OcrRow } from './types';
import { extractTimeMarks, normalizeTimeStr } from './motor';

interface OcrWordBox {
  text: string;
  cx: number;
  cy: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function cleanOcrTimeToken(token: string): string | null {
  // Fix common OCR confusions in digital clocks: O->0, l/I->1, S->5, ; or . -> :
  const fixed = token
    .replace(/[OoQD]/g, '0')
    .replace(/[lI|]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8')
    .replace(/[;,.]/g, ':');

  const direct = normalizeTimeStr(fixed);
  if (direct) return direct;

  const match = /(\d{1,2}):([0-5]\d)/.exec(fixed);
  if (match) return normalizeTimeStr(`${match[1]}:${match[2]}`);
  return null;
}

function extractTimesWithOcrFixes(text: string): string[] {
  const strict = extractTimeMarks(text);
  if (strict.length > 0) return strict;

  const out: string[] = [];
  const regex = /\b([0-2OoIlZzSsBb]?\d[:.;,hH][0-5OoIlZzSsBb]\d(?::[0-5OoIlZzSsBb]\d)?)\b/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const t = cleanOcrTimeToken(m[1]);
    if (t) out.push(t);
  }
  return out;
}

export function parseAttendanceText(text: string): OcrRow[] {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: OcrRow[] = [];

  lines.forEach((line, idx) => {
    // Extract explicit date YYYY-MM-DD or DD/MM(/YYYY) first, otherwise day number
    const isoMatch = /(\d{4})-(\d{2})-(\d{2})/.exec(line);
    const dmyMatch = /(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?/.exec(line);
    const strippedLine = line
      .replace(/\b\d{1,2}[:.;,hH][0-5]\d(?::[0-5]\d)?\b/g, ' ')
      .replace(/(\d{4})-(\d{2})-(\d{2})/g, ' ');

    const marks = extractTimesWithOcrFixes(line);
    if (marks.length === 0) return;

    let day: string | number = idx + 1;
    if (isoMatch) {
      day = Number(isoMatch[3]);
    } else if (dmyMatch && !/:/.test(dmyMatch[0])) {
      day = Number(dmyMatch[1]);
    } else {
      const explicitDay = /(?:d[ií]a\s*#?\s*|^\s*)([1-9]|[12]\d|3[01])\b/i.exec(strippedLine);
      if (explicitDay) {
        day = Number(explicitDay[1]);
      } else {
        const anyDay = /\b([1-9]|[12]\d|3[01])\b/.exec(strippedLine);
        if (anyDay) day = Number(anyDay[1]);
      }
    }

    parsed.push({
      day,
      marks: marks.join(' '),
      warning: marks.length === 2 || marks.length === 4 ? 'Revisar' : 'Marcaciones incompletas',
    });
  });

  return parsed;
}

function parseSvgBiometricGrid(dataUrl: string): { rows: OcrRow[]; text: string } | null {
  try {
    const decoded = decodeURIComponent(dataUrl.split(',')[1] || '');
    const textEls = Array.from(decoded.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/gi));
    if (textEls.length === 0) return null;

    const words: { text: string; x: number; y: number }[] = [];
    for (const el of textEls) {
      const attrs = el[1];
      const content = el[2].replace(/<[^>]+>/g, '').trim();
      if (!content) continue;
      const xm = /\bx="([^"]+)"/.exec(attrs);
      const ym = /\by="([^"]+)"/.exec(attrs);
      words.push({
        text: content,
        x: xm ? Number(xm[1]) : 0,
        y: ym ? Number(ym[1]) : 0,
      });
    }

    // Group column numbers 1..31 (prefer bottom/top row with >= 3 sequential numbers)
    const dayNodes = words.filter((w) => /^([1-9]|[12]\d|3[01])$/.test(w.text));
    const timeNodes = words
      .map((w) => ({ ...w, time: normalizeTimeStr(w.text) }))
      .filter((w): w is { text: string; x: number; y: number; time: string } => Boolean(w.time));

    if (dayNodes.length >= 2 && timeNodes.length > 0) {
      const sortedDays = [...dayNodes].sort((a, b) => a.x - b.x);
      const colBuckets = new Map<number, { y: number; time: string }[]>();
      for (const tn of timeNodes) {
        let bestDay = sortedDays[0];
        let bestDist = Infinity;
        for (const dn of sortedDays) {
          const dist = Math.abs(tn.x - dn.x);
          if (dist < bestDist) {
            bestDist = dist;
            bestDay = dn;
          }
        }
        const dayNum = Number(bestDay.text);
        const list = colBuckets.get(dayNum) || [];
        list.push({ y: tn.y, time: tn.time });
        colBuckets.set(dayNum, list);
      }

      const rows: OcrRow[] = Array.from(colBuckets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([day, items]) => {
          const marks = items.sort((a, b) => a.y - b.y).map((i) => i.time);
          return {
            day,
            marks: marks.join(' '),
            warning: marks.length === 2 || marks.length === 4 ? 'Revisar' : 'Marcaciones incompletas',
          };
        });

      const headerLine = words.find((w) => /name|nombre|no\s*:/i.test(w.text))?.text || '';
      const textLines = [
        ...(headerLine ? [headerLine] : []),
        ...rows.map((r) => `Día ${r.day}: ${r.marks}`),
      ];
      return { rows, text: textLines.join('\n') };
    }
  } catch {
    // ignore SVG decode errors
  }
  return null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen para lectura OCR'));
    img.src = src;
  });
}

function buildPreprocessedCanvas(
  img: HTMLImageElement,
  crop: { x: number; y: number; w: number; h: number } | null
): HTMLCanvasElement {
  const sx = crop ? Math.max(0, Math.floor(crop.x)) : 0;
  const sy = crop ? Math.max(0, Math.floor(crop.y)) : 0;
  const sw = crop ? Math.min(img.naturalWidth - sx, Math.ceil(crop.w)) : img.naturalWidth;
  const sh = crop ? Math.min(img.naturalHeight - sy, Math.ceil(crop.h)) : img.naturalHeight;

  const safeW = Math.max(1, sw);
  const safeH = Math.max(1, sh);
  const scale = Math.min(3, Math.max(1.5, 1400 / safeW));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(safeW * scale);
  canvas.height = Math.round(safeH * scale);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.filter = 'grayscale(1) contrast(1.35)';
    ctx.drawImage(img, sx, sy, safeW, safeH, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
}

function reconstructFromWordBoxes(words: OcrWordBox[]): OcrRow[] {
  if (words.length === 0) return [];

  // Identify all time tokens and candidate day tokens
  const timeWords: { word: OcrWordBox; time: string }[] = [];
  for (const w of words) {
    const times = extractTimesWithOcrFixes(w.text);
    for (const t of times) {
      timeWords.push({ word: w, time: t });
    }
  }
  if (timeWords.length === 0) return [];

  // Look for a horizontal band of day numbers (1..31) ordered roughly monotonically left-to-right
  const dayCandidates = words.filter((w) => /^([1-9]|[12]\d|3[01])$/.test(w.text.trim()));
  let bestDayBand: OcrWordBox[] = [];
  for (const anchor of dayCandidates) {
    const band = dayCandidates
      .filter((d) => Math.abs(d.cy - anchor.cy) <= Math.max(18, (anchor.y1 - anchor.y0) * 1.4))
      .sort((a, b) => a.cx - b.cx);
    // Count increasing day sequence
    let inc = 0;
    for (let i = 1; i < band.length; i++) {
      if (Number(band[i].text) > Number(band[i - 1].text)) inc++;
    }
    if (band.length >= 3 && inc >= band.length - 2 && band.length > bestDayBand.length) {
      bestDayBand = band;
    }
  }

  // If we found a clear column header/footer band (e.g. ZKTeco grid 1 2 3 4 ...), map times by X coordinate!
  if (bestDayBand.length >= 3) {
    const diffs: number[] = [];
    for (let i = 1; i < bestDayBand.length; i++) {
      const numDiff = Number(bestDayBand[i].text) - Number(bestDayBand[i - 1].text);
      if (numDiff > 0) diffs.push((bestDayBand[i].cx - bestDayBand[i - 1].cx) / numDiff);
    }
    const avgColW =
      diffs.length > 0 ? diffs.reduce((a, b) => a + b, 0) / diffs.length : 80;

    const buckets = new Map<number, { cy: number; time: string }[]>();
    for (const tw of timeWords) {
      let bestCol = bestDayBand[0];
      let minDist = Infinity;
      for (const col of bestDayBand) {
        const dist = Math.abs(tw.word.cx - col.cx);
        if (dist < minDist) {
          minDist = dist;
          bestCol = col;
        }
      }
      if (minDist <= avgColW * 0.75) {
        const dayNum = Number(bestCol.text);
        const list = buckets.get(dayNum) || [];
        list.push({ cy: tw.word.cy, time: tw.time });
        buckets.set(dayNum, list);
      }
    }

    if (buckets.size >= 1) {
      return Array.from(buckets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([day, list]) => {
          const marks = list.sort((a, b) => a.cy - b.cy).map((x) => x.time);
          return {
            day,
            marks: marks.join(' '),
            warning: marks.length === 2 || marks.length === 4 ? 'Revisar' : 'Marcaciones incompletas',
          };
        });
    }
  }

  return [];
}

export async function scanDocumentImage(
  dataUrl: string,
  options: {
    cropImageCoords?: { x: number; y: number; w: number; h: number } | null;
    onProgress?: (pct: number, status: string) => void;
  } = {}
): Promise<{ rows: OcrRow[]; text: string; method: 'svg' | 'tesseract' }> {
  if (dataUrl.startsWith('data:image/svg+xml')) {
    const svgResult = parseSvgBiometricGrid(dataUrl);
    if (svgResult && svgResult.rows.length > 0) {
      return { ...svgResult, method: 'svg' };
    }
  }

  if (dataUrl.startsWith('data:application/pdf')) {
    throw new Error(
      'Para documentos PDF, copia y pega el texto de las horas en el cuadro inferior o importa el archivo Excel/CSV en Asistencia.'
    );
  }

  options.onProgress?.(5, 'Preparando imagen...');
  const img = await loadImage(dataUrl);
  const canvas = buildPreprocessedCanvas(img, options.cropImageCoords || null);

  options.onProgress?.(15, 'Iniciando motor OCR...');
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        options.onProgress?.(20 + Math.round(m.progress * 75), 'Leyendo horas en la imagen...');
      }
    },
  });

  try {
    const result = await worker.recognize(canvas, {}, { text: true, blocks: true });
    const rawText = (result.data.text || '').trim();

    // Collect word bounding boxes for column-grid detection
    const boxes: OcrWordBox[] = [];
    for (const block of result.data.blocks || []) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          for (const w of line.words || []) {
            if (!w.text?.trim()) continue;
            boxes.push({
              text: w.text.trim(),
              cx: (w.bbox.x0 + w.bbox.x1) / 2,
              cy: (w.bbox.y0 + w.bbox.y1) / 2,
              x0: w.bbox.x0,
              y0: w.bbox.y0,
              x1: w.bbox.x1,
              y1: w.bbox.y1,
            });
          }
        }
      }
    }

    const lineRows = parseAttendanceText(rawText);
    const gridRows = reconstructFromWordBoxes(boxes);

    // Prefer whichever detected more structured multi-mark rows
    const score = (list: OcrRow[]) =>
      list.reduce((sum, r) => {
        const cnt = r.marks.split(/\s+/).filter(Boolean).length;
        return sum + cnt + (cnt === 2 || cnt === 4 ? 2 : 0);
      }, 0);

    const bestRows = score(gridRows) > score(lineRows) ? gridRows : lineRows;
    options.onProgress?.(100, 'Lectura finalizada');
    return {
      rows: bestRows,
      text: rawText || bestRows.map((r) => `Día ${r.day}: ${r.marks}`).join('\n'),
      method: 'tesseract',
    };
  } finally {
    await worker.terminate();
  }
}

export interface LocalBiometricOcrResult {
  es_horario: boolean;
  no_reloj: number | null;
  nombre_reloj: string;
  dias: Record<string, string[]>;
  faltas_explicitas: number[];
  dudas: { dia: number; motivo: string }[];
}

export async function scanBiometricStripLocal(
  dataUrl: string,
  options: {
    onProgress?: (pct: number, status: string) => void;
  } = {}
): Promise<LocalBiometricOcrResult> {
  const res = await scanDocumentImage(dataUrl, options);
  const rawText = res.text || '';

  const noMatch = /\b(?:no|id|cod(?:igo)?)\s*[:.]\s*(\d{1,8})\b/i.exec(rawText);
  const nameMatch = /\b(?:name|nombre|trabajador)\s*[:.]\s*([^\n\r|]+)/i.exec(rawText);
  const cleanName = nameMatch
    ? nameMatch[1].replace(/\b(?:dept|area|cargo|dpto)\s*[:.].*$/i, '').trim()
    : '';

  const dias: Record<string, string[]> = {};
  const faltas = new Set<number>();
  const dudas: { dia: number; motivo: string }[] = [];

  for (const row of res.rows) {
    const dayNum = Number(row.day);
    if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) continue;
    const marks = row.marks
      .split(/\s+/)
      .map((m) => normalizeTimeStr(m))
      .filter((m): m is string => Boolean(m));
    if (marks.length > 0) {
      const k = String(dayNum);
      dias[k] = dias[k] ? Array.from(new Set([...dias[k], ...marks])) : marks;
      if (marks.length % 2 === 1) {
        dudas.push({
          dia: dayNum,
          motivo: 'Marcación impar detectada en lectura local (verificar)',
        });
      }
    }
  }

  // Scan explicit absence markers paired with day numbers (e.g. "Dia 5 FALTA" or "05 F")
  for (const line of rawText.split('\n')) {
    const absMatch =
      /(?:d[ií]a\s*#?\s*|^\s*)([1-9]|[12]\d|3[01])\b[^\n]*\b(falta|inasistencia|ausente)\b/i.exec(
        line
      );
    if (absMatch) {
      const dNum = Number(absMatch[1]);
      if (!dias[String(dNum)]) faltas.add(dNum);
    }
  }

  const looksLikeNonSchedule =
    Object.keys(dias).length === 0 &&
    faltas.size === 0 &&
    /total bruto calculado|resumen de observaciones|observaciones:/i.test(rawText);

  return {
    es_horario: !looksLikeNonSchedule,
    no_reloj: noMatch ? Number(noMatch[1]) : null,
    nombre_reloj: cleanName,
    dias,
    faltas_explicitas: Array.from(faltas).sort((a, b) => a - b),
    dudas,
  };
}
