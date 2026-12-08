import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export interface GeminiOcrDuda {
  dia: number;
  motivo: string;
}

export interface GeminiAttendanceOcrResult {
  es_horario: boolean;
  no_reloj: number | null;
  nombre_reloj: string;
  dias: Record<string, string[]>;
  faltas_explicitas: number[];
  dudas: GeminiOcrDuda[];
}

interface RawGeminiOcrPayload {
  es_horario?: boolean;
  no_reloj?: number | null;
  nombre_reloj?: string | null;
  dias?: { dia?: number; marcas?: string[] }[];
  faltas_explicitas?: number[];
  dudas?: { dia?: number; motivo?: string }[];
}

const ATTENDANCE_OCR_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    es_horario: {
      type: Type.BOOLEAN,
      description:
        'true si la imagen muestra una tira biométrica, cuadro o tabla diaria de marcaciones/horarios; false si es un logo, bloque de texto resumen u observaciones sin cuadrícula diaria.',
    },
    no_reloj: {
      type: Type.INTEGER,
      nullable: true,
      description: 'Número de usuario que aparece junto a "No :" en la cabecera de la tira.',
    },
    nombre_reloj: {
      type: Type.STRING,
      description: 'Nombre corto del trabajador que aparece junto a "Name :" o encabezado.',
    },
    dias: {
      type: Type.ARRAY,
      description: 'Solo los días del mes (1..31) que tienen una o más marcaciones horarias HH:MM visibles.',
      items: {
        type: Type.OBJECT,
        properties: {
          dia: {
            type: Type.INTEGER,
            description: 'Número del día del mes (1 a 31).',
          },
          marcas: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Horas HH:MM en formato 24h apiladas verticalmente o listadas en orden cronológico.',
          },
        },
        required: ['dia', 'marcas'],
      },
    },
    faltas_explicitas: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'Días del mes (1..31) donde aparece explícitamente marca de falta (F, FALTA, INASISTENCIA, AUSENTE, I).',
    },
    dudas: {
      type: Type.ARRAY,
      description: 'Días con alguna marca borrosa, cortada o ilegible que no se deba adivinar.',
      items: {
        type: Type.OBJECT,
        properties: {
          dia: { type: Type.INTEGER },
          motivo: { type: Type.STRING },
        },
        required: ['dia', 'motivo'],
      },
    },
  },
  required: ['es_horario', 'no_reloj', 'nombre_reloj', 'dias', 'faltas_explicitas', 'dudas'],
};

const SYSTEM_INSTRUCTION = [
  'Eres un transcriptor exacto de capturas de asistencia (tiras ZKTeco, cuadros de tareo o reportes biométricos en PNG/JPG).',
  'SOLO debes transcribir los datos visibles en la imagen; NUNCA sumes ni calcules horas.',
  'Formatos soportados:',
  '- Tira ZKTeco: fila superior "No : <número>", "Name : <nombre>", columnas 1..31 con 0..4 horas HH:MM apiladas y números de día abajo.',
  '- Cuadro o tabla de asistencia: filas o columnas por día del mes con horas HH:MM o códigos de falta (F, FALTA, AUSENTE, I).',
  'Reglas obligatorias:',
  '1. Si la imagen es un logotipo, banner o bloque de texto/observaciones narrativas (como "Total bruto calculado... Observaciones: Día 3...") y NO una cuadrícula/tabla de marcaciones, devuelve es_horario: false con dias: [] y faltas_explicitas: [].',
  '2. Incluye en "dias" únicamente los días que tengan al menos una marca horaria HH:MM visible.',
  '3. Incluye en "faltas_explicitas" los números de día (1..31) que indiquen explícitamente falta/inasistencia (ej. F, FALTA, AUSENTE, I). No pongas días vacíos ahí.',
  '4. Respeta el orden cronológico/vertical dentro de cada día y usa formato 24h HH:MM de dos dígitos (ej. "08:05", "00:12").',
  '5. Si una hora es ilegible o cortada, NO la inventes: agrégala en "dudas" indicando día y motivo.',
].join('\n');

function normalizeStrictHHMM(raw: string): string | null {
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(raw || '').trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Formato de imagen no válido. Envía una imagen PNG, JPG o WEBP.');
  }
  const mimeType = match[1].toLowerCase();
  if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(mimeType)) {
    throw new Error(`Tipo de imagen no compatible (${mimeType}). Usa PNG, JPG o WEBP.`);
  }
  return {
    mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
    data: match[2].replace(/\s+/g, ''),
  };
}

export async function extractBiometricStripWithGemini(params: {
  dataUrl: string;
  monthLabel?: string;
  year?: number;
}): Promise<GeminiAttendanceOcrResult> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error(
      'Falta configurar GEMINI_API_KEY en el servidor (Settings > Secrets o variable de entorno).'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }

  const { mimeType, data } = parseDataUrl(params.dataUrl);
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const periodHint =
    params.monthLabel && params.year
      ? `Periodo de referencia: ${params.monthLabel} ${params.year}. `
      : '';

  const promptText =
    `${periodHint}Transcribe esta captura de asistencia día por día. ` +
    'Devuelve exclusivamente el JSON con no_reloj, nombre_reloj, dias, faltas_explicitas y dudas.';

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType, data } },
            { text: promptText },
          ],
        },
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: ATTENDANCE_OCR_SCHEMA,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const rawText = (response.text || '').trim();
      if (!rawText) {
        throw new Error('La respuesta de lectura OCR llegó vacía. Intenta con una captura más nítida.');
      }

      const parsed = JSON.parse(rawText) as RawGeminiOcrPayload;
      const dias: Record<string, string[]> = {};
      const dudas: GeminiOcrDuda[] = [];
      const faltasSet = new Set<number>();

      if (Array.isArray(parsed.faltas_explicitas)) {
        for (const d of parsed.faltas_explicitas) {
          if (Number.isInteger(d) && d >= 1 && d <= 31) faltasSet.add(d);
        }
      }

      if (Array.isArray(parsed.dudas)) {
        for (const d of parsed.dudas) {
          if (d && Number.isInteger(d.dia) && d.dia! >= 1 && d.dia! <= 31) {
            dudas.push({
              dia: d.dia!,
              motivo: String(d.motivo || 'Marca dudosa o ilegible').trim(),
            });
          }
        }
      }

      if (Array.isArray(parsed.dias)) {
        for (const entry of parsed.dias) {
          if (!entry || !Number.isInteger(entry.dia) || entry.dia! < 1 || entry.dia! > 31) continue;
          const cleanMarks: string[] = [];
          for (const rawMark of entry.marcas || []) {
            const hhmm = normalizeStrictHHMM(rawMark);
            if (hhmm) {
              cleanMarks.push(hhmm);
            } else if (/^(f|falta|inasistencia|ausente|i)$/i.test(String(rawMark || '').trim())) {
              faltasSet.add(entry.dia!);
            } else if (String(rawMark || '').trim()) {
              dudas.push({
                dia: entry.dia!,
                motivo: `Marca con formato dudoso: "${String(rawMark).trim()}"`,
              });
            }
          }
          if (cleanMarks.length > 0) {
            const key = String(entry.dia!);
            dias[key] = dias[key] ? [...dias[key], ...cleanMarks] : cleanMarks;
            faltasSet.delete(entry.dia!);
          }
        }
      }

      const hasData = Object.keys(dias).length > 0 || faltasSet.size > 0;
      return {
        es_horario: parsed.es_horario === false ? false : parsed.es_horario === true || hasData,
        no_reloj:
          typeof parsed.no_reloj === 'number' && Number.isFinite(parsed.no_reloj)
            ? Math.trunc(parsed.no_reloj)
            : null,
        nombre_reloj: String(parsed.nombre_reloj || '').trim(),
        dias,
        faltas_explicitas: Array.from(faltasSet).sort((a, b) => a - b),
        dudas,
      };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /429|500|502|503|504|temporarily|ECONNRESET|ETIMEDOUT/i.test(msg);
      if (!isTransient || attempt === 1) break;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }

  const rawMsg = lastError instanceof Error ? lastError.message : String(lastError);
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(rawMsg)) {
    throw new Error('La clave de Gemini API es inválida o no tiene permisos. Verifica Settings > Secrets.');
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
    throw new Error('Se alcanzó el límite temporal de consultas OCR. Espera unos segundos e inténtalo nuevamente.');
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|network/i.test(rawMsg)) {
    throw new Error('Sin conexión a internet para consultar el servicio OCR.');
  }
  throw new Error(`No se pudo transcribir la imagen: ${rawMsg}`);
}
