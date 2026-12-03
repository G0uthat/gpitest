export interface OfficialHoliday {
  fecha: string; // YYYY-MM-DD
  nombre: string;
  tipo: string;
  fuente: string;
}

const SPANISH_MONTHS: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};

function decodeEntities(str: string): string {
  return str
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&ntilde;/gi, 'ñ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSpanishDates(rawDate: string, year: number): string[] {
  const clean = decodeEntities(rawDate).toLowerCase();
  const matches = Array.from(clean.matchAll(/(\d{1,2})\s+de\s+([a-záéíóúñ]+)/gi));
  if (matches.length === 0) return [];

  const toIso = (dayStr: string, monthStr: string): string | null => {
    const m = SPANISH_MONTHS[monthStr.toLowerCase()];
    const d = Number(dayStr);
    if (!m || !Number.isInteger(d) || d < 1 || d > 31) return null;
    return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };

  if (matches.length >= 2 && clean.includes('hasta')) {
    const startIso = toIso(matches[0][1], matches[0][2]);
    const endIso = toIso(matches[1][1], matches[1][2]);
    if (startIso && endIso) {
      const dates: string[] = [];
      const cur = new Date(`${startIso}T12:00:00Z`);
      const end = new Date(`${endIso}T12:00:00Z`);
      let guard = 0;
      while (cur <= end && guard < 15) {
        dates.push(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
        guard++;
      }
      if (dates.length > 0) return dates;
    }
  }

  const single = toIso(matches[0][1], matches[0][2]);
  return single ? [single] : [];
}

function parseGobUpcomingHtml(html: string): { year: number; items: OfficialHoliday[] } {
  const titleMatch = /Feriados\s+(\d{4})/i.exec(html);
  const year = titleMatch ? Number(titleMatch[1]) : new Date().getFullYear();
  const items: OfficialHoliday[] = [];

  const featuredDate = /class="holidays__recent-holiday-date"[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
  const featuredName = /class="holidays__recent-holiday-name"[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
  if (featuredDate && featuredName) {
    const nombre = decodeEntities(featuredName);
    for (const fecha of parseSpanishDates(featuredDate, year)) {
      items.push({ fecha, nombre, tipo: 'Feriado nacional', fuente: 'gob.pe/feriados' });
    }
  }

  const tbodyMatch = /<table[^>]*class="[^"]*table-holidays[^"]*"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i.exec(html);
  if (tbodyMatch) {
    const rowRegex = /<tr>([\s\S]*?)<\/tr>/gi;
    let rMatch: RegExpExecArray | null;
    while ((rMatch = rowRegex.exec(tbodyMatch[1])) !== null) {
      const cells = Array.from(rMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) =>
        decodeEntities(m[1])
      );
      if (cells.length >= 3) {
        const [tipo, fechaRaw, motivo] = cells;
        for (const fecha of parseSpanishDates(fechaRaw, year)) {
          items.push({
            fecha,
            nombre: motivo,
            tipo: tipo || 'Feriado nacional',
            fuente: 'gob.pe/feriados',
          });
        }
      }
    }
  }

  return { year, items };
}

function parseGobHistoricalHtml(html: string, year: number): OfficialHoliday[] {
  const items: OfficialHoliday[] = [];
  const start = html.indexOf('Nacionales:');
  if (start < 0) return items;
  const regIdx = html.indexOf('Regionales:', start);
  const section = regIdx > start ? html.slice(start, regIdx) : html.slice(start, start + 25000);

  const entryRegex = /<strong[^>]*>([\s\S]*?)<\/strong>\s*<span[^>]*>([\s\S]*?)<\/span>/gi;
  let m: RegExpExecArray | null;
  while ((m = entryRegex.exec(section)) !== null) {
    const fechaRaw = decodeEntities(m[1]);
    const nombre = decodeEntities(m[2]);
    if (!fechaRaw || !nombre) continue;
    const tipo = /no laborable/i.test(nombre) ? 'Día no laborable' : 'Feriado nacional';
    for (const fecha of parseSpanishDates(fechaRaw, year)) {
      items.push({ fecha, nombre, tipo, fuente: 'gob.pe/feriados' });
    }
  }
  return items;
}

async function fetchNagerHolidays(year: number): Promise<OfficialHoliday[]> {
  try {
    const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/PE`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { date: string; localName: string; name: string }[];
    if (!Array.isArray(data)) return [];
    return data
      .filter((h) => h.date && !/domingo santo/i.test(h.localName || ''))
      .map((h) => ({
        fecha: h.date,
        nombre: h.localName || h.name,
        tipo: 'Feriado nacional',
        fuente: 'Calendario oficial PE',
      }));
  } catch {
    return [];
  }
}

export async function fetchPeruHolidays(targetYears: number[]): Promise<{
  holidays: OfficialHoliday[];
  syncedAt: string;
  source: string;
}> {
  const map = new Map<string, OfficialHoliday>();
  const uniqueYears = Array.from(new Set(targetYears.filter((y) => Number.isInteger(y) && y >= 2017 && y <= 2035)));
  let liveGobOk = false;

  // 1. Live upcoming holidays from gob.pe/feriados
  try {
    const res = await fetch('https://www.gob.pe/feriados', {
      headers: { 'User-Agent': 'GPI-ERCON-GPS/5.4' },
      signal: AbortSignal.timeout(6500),
    });
    if (res.ok) {
      const html = await res.text();
      const parsed = parseGobUpcomingHtml(html);
      if (parsed.items.length > 0) {
        liveGobOk = true;
        for (const h of parsed.items) {
          map.set(h.fecha, h);
        }
      }
    }
  } catch {
    // Fallback below
  }

  // 2. Historical & current year national holidays from gob.pe/feriados/historicos + Nager PE for future years
  await Promise.all(
    uniqueYears.map(async (y) => {
      try {
        const res = await fetch(`https://www.gob.pe/feriados/historicos?year=${y}`, {
          headers: { 'User-Agent': 'GPI-ERCON-GPS/5.4' },
          signal: AbortSignal.timeout(6500),
        });
        if (res.ok) {
          const html = await res.text();
          const hist = parseGobHistoricalHtml(html, y);
          if (hist.length > 0) liveGobOk = true;
          for (const h of hist) {
            if (!map.has(h.fecha)) map.set(h.fecha, h);
          }
        }
      } catch {
        // Ignore network error for historical year
      }

      const nager = await fetchNagerHolidays(y);
      for (const h of nager) {
        if (!map.has(h.fecha)) map.set(h.fecha, h);
      }
    })
  );

  const holidays = Array.from(map.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
  return {
    holidays,
    syncedAt: new Date().toISOString(),
    source: liveGobOk ? 'gob.pe/feriados' : 'Calendario oficial PE',
  };
}
