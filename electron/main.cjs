const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#f6f7f9',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    if (mainWindow) mainWindow.show();
  });

  mainWindow.on('maximize', () => {
    if (mainWindow) mainWindow.webContents.send('window:maximized', true);
  });

  mainWindow.on('unmaximize', () => {
    if (mainWindow) mainWindow.webContents.send('window:maximized', false);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

ipcMain.on('window:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.on('window:maximizeToggle', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});

ipcMain.on('window:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.close();
  }
});

ipcMain.handle('window:isMaximized', () => {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
});

ipcMain.handle('holidays:fetch', async (_event, yearsInput) => {
  const MONTHS = {
    enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6,
    julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  };
  const decode = (s) =>
    String(s || '')
      .replace(/&aacute;/gi, 'á').replace(/&eacute;/gi, 'é').replace(/&iacute;/gi, 'í')
      .replace(/&oacute;/gi, 'ó').replace(/&uacute;/gi, 'ú').replace(/&ntilde;/gi, 'ñ')
      .replace(/&quot;/gi, '"').replace(/&amp;/gi, '&')
      .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const parseDates = (raw, y) => {
    const clean = decode(raw).toLowerCase();
    const matches = Array.from(clean.matchAll(/(\d{1,2})\s+de\s+([a-záéíóúñ]+)/gi));
    if (!matches.length) return [];
    const iso = (d, m) => {
      const mm = MONTHS[m.toLowerCase()];
      return mm ? `${y}-${String(mm).padStart(2, '0')}-${String(Number(d)).padStart(2, '0')}` : null;
    };
    if (matches.length >= 2 && clean.includes('hasta')) {
      const s = iso(matches[0][1], matches[0][2]);
      const e = iso(matches[1][1], matches[1][2]);
      if (s && e) {
        const out = [];
        const cur = new Date(`${s}T12:00:00Z`);
        const end = new Date(`${e}T12:00:00Z`);
        for (let g = 0; cur <= end && g < 15; g++) {
          out.push(cur.toISOString().slice(0, 10));
          cur.setUTCDate(cur.getUTCDate() + 1);
        }
        return out;
      }
    }
    const one = iso(matches[0][1], matches[0][2]);
    return one ? [one] : [];
  };

  const nowY = new Date().getFullYear();
  const years = Array.isArray(yearsInput) && yearsInput.length ? yearsInput : [nowY, nowY + 1];
  const map = new Map();
  let liveGob = false;

  try {
    const r = await fetch('https://www.gob.pe/feriados', { headers: { 'User-Agent': 'GPI-ERCON-GPS/5.4' } });
    if (r.ok) {
      const html = await r.text();
      const y = Number(/Feriados\s+(\d{4})/i.exec(html)?.[1] || nowY);
      const fDate = /class="holidays__recent-holiday-date"[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
      const fName = /class="holidays__recent-holiday-name"[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
      if (fDate && fName) {
        liveGob = true;
        for (const f of parseDates(fDate, y)) {
          map.set(f, { fecha: f, nombre: decode(fName), tipo: 'Feriado nacional', fuente: 'gob.pe/feriados' });
        }
      }
      const tb = /<table[^>]*class="[^"]*table-holidays[^"]*"[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/i.exec(html)?.[1] || '';
      for (const row of tb.matchAll(/<tr>([\s\S]*?)<\/tr>/gi)) {
        const tds = Array.from(row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)).map((m) => decode(m[1]));
        if (tds.length >= 3) {
          liveGob = true;
          for (const f of parseDates(tds[1], y)) {
            map.set(f, { fecha: f, nombre: tds[2], tipo: tds[0] || 'Feriado nacional', fuente: 'gob.pe/feriados' });
          }
        }
      }
    }
  } catch {}

  for (const y of years) {
    try {
      const r = await fetch(`https://www.gob.pe/feriados/historicos?year=${y}`, { headers: { 'User-Agent': 'GPI-ERCON-GPS/5.4' } });
      if (r.ok) {
        const html = await r.text();
        const s = html.indexOf('Nacionales:');
        if (s >= 0) {
          const e = html.indexOf('Regionales:', s);
          const sec = e > s ? html.slice(s, e) : html.slice(s, s + 25000);
          for (const m of sec.matchAll(/<strong[^>]*>([\s\S]*?)<\/strong>\s*<span[^>]*>([\s\S]*?)<\/span>/gi)) {
            const nombre = decode(m[2]);
            const tipo = /no laborable/i.test(nombre) ? 'Día no laborable' : 'Feriado nacional';
            for (const f of parseDates(m[1], y)) {
              liveGob = true;
              if (!map.has(f)) map.set(f, { fecha: f, nombre, tipo, fuente: 'gob.pe/feriados' });
            }
          }
        }
      }
    } catch {}
    try {
      const r = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${y}/PE`);
      if (r.ok) {
        const list = await r.json();
        if (Array.isArray(list)) {
          for (const h of list) {
            if (h.date && !/domingo santo/i.test(h.localName || '') && !map.has(h.date)) {
              map.set(h.date, { fecha: h.date, nombre: h.localName || h.name, tipo: 'Feriado nacional', fuente: 'Calendario oficial PE' });
            }
          }
        }
      }
    } catch {}
  }

  return {
    holidays: Array.from(map.values()).sort((a, b) => a.fecha.localeCompare(b.fecha)),
    syncedAt: new Date().toISOString(),
    source: liveGob ? 'gob.pe/feriados' : 'Calendario oficial PE',
  };
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
