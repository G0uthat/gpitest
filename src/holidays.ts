import type { HolidayEntry } from './types';

export interface HolidaySyncResponse {
  holidays: HolidayEntry[];
  syncedAt: string;
  source: string;
}

export async function syncOfficialHolidays(years: number[]): Promise<HolidaySyncResponse> {
  const uniqueYears = Array.from(new Set(years.filter((y) => Number.isInteger(y) && y >= 2017 && y <= 9999)));
  if (uniqueYears.length === 0) {
    const nowY = new Date().getFullYear();
    uniqueYears.push(nowY, nowY + 1);
  }

  // 1. Electron desktop IPC bridge (direct HTTPS without CORS)
  if (typeof window !== 'undefined' && window.electronWindow?.fetchHolidays) {
    try {
      const data = await window.electronWindow.fetchHolidays(uniqueYears);
      if (data?.holidays?.length) return data;
    } catch {
      // Fallback to API / Nager
    }
  }

  // 2. Backend /api/holidays proxy (scrapes gob.pe/feriados directly)
  try {
    const res = await fetch(`/api/holidays?years=${uniqueYears.join(',')}`);
    if (res.ok) {
      const data = (await res.json()) as HolidaySyncResponse;
      if (Array.isArray(data.holidays) && data.holidays.length > 0) {
        return data;
      }
    }
  } catch {
    // Fallback below
  }

  // 3. CORS-enabled public fallback (Nager.Date PE)
  const map = new Map<string, HolidayEntry>();
  await Promise.all(
    uniqueYears.map(async (y) => {
      try {
        const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${y}/PE`);
        if (!res.ok) return;
        const rows = (await res.json()) as { date: string; localName: string; name: string }[];
        for (const h of rows) {
          if (h.date && !/domingo santo/i.test(h.localName || '')) {
            map.set(h.date, {
              fecha: h.date,
              nombre: h.localName || h.name,
              tipo: 'Feriado nacional',
              fuente: 'Calendario oficial PE',
            });
          }
        }
      } catch {
        // Ignore offline error
      }
    })
  );

  return {
    holidays: Array.from(map.values()).sort((a, b) => a.fecha.localeCompare(b.fecha)),
    syncedAt: new Date().toISOString(),
    source: 'Calendario oficial PE',
  };
}
