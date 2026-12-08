const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { execFile } = require('child_process');

let mainWindow = null;

function getVaultBaseDir() {
  return path.join(app.getPath('userData'), '.vault_gpi_ercon');
}

function hideFolderOnWindows(dirPath) {
  if (process.platform !== 'win32') return;
  try {
    execFile('attrib', ['+h', '+s', dirPath], { windowsHide: true }, () => {});
  } catch {
    // Ignore attribute failures on restricted filesystems
  }
}

function ensureVaultStructure() {
  const vaultDir = getVaultBaseDir();
  const docsDir = path.join(vaultDir, 'docs');
  fs.mkdirSync(docsDir, { recursive: true });
  hideFolderOnWindows(vaultDir);
  hideFolderOnWindows(docsDir);
  const keyPath = path.join(vaultDir, '.vault.key');
  if (!fs.existsSync(keyPath)) {
    const key = crypto.randomBytes(32);
    fs.writeFileSync(keyPath, key, { mode: 0o600 });
    hideFolderOnWindows(keyPath);
  }
  return { vaultDir, docsDir, keyPath };
}

function getVaultKey() {
  const { keyPath } = ensureVaultStructure();
  const raw = fs.readFileSync(keyPath);
  if (raw.length !== 32) {
    throw new Error('Clave de bóveda local dañada o alterada');
  }
  return raw;
}

function resolveVaultDocPath(docId) {
  const safeId = String(docId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeId || safeId.length < 4) {
    throw new Error('Identificador de documento inválido');
  }
  const { docsDir } = ensureVaultStructure();
  const base = path.resolve(docsDir);
  const target = path.resolve(base, `${safeId}.gpienc`);
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Acceso denegado fuera de la bóveda protegida');
  }
  return target;
}

function getVaultLogPath() {
  const { vaultDir } = ensureVaultStructure();
  const base = path.resolve(vaultDir);
  const target = path.resolve(base, 'worker_security_audit.json');
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Ruta de auditoría inválida');
  }
  return target;
}

function encryptBuffer(key, plainBuf) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]);
}

function decryptBuffer(key, payload) {
  if (payload.length < 28) {
    throw new Error('Archivo cifrado incompleto o alterado');
  }
  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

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

ipcMain.handle('vault:saveFile', async (_event, payload) => {
  const { docId, base64Data } = payload || {};
  const target = resolveVaultDocPath(docId);
  const plainBuf = Buffer.from(String(base64Data || ''), 'base64');
  if (plainBuf.length === 0) {
    throw new Error('El archivo está vacío');
  }
  const sha256 = crypto.createHash('sha256').update(plainBuf).digest('hex');
  const key = getVaultKey();
  const encrypted = encryptBuffer(key, plainBuf);
  try {
    if (fs.existsSync(target)) fs.chmodSync(target, 0o600);
  } catch {}
  fs.writeFileSync(target, encrypted);
  try {
    fs.chmodSync(target, 0o444);
  } catch {}
  hideFolderOnWindows(target);
  return { ok: true, sha256, almacen: 'pc_hidden' };
});

ipcMain.handle('vault:readFile', async (_event, docId) => {
  const target = resolveVaultDocPath(docId);
  if (!fs.existsSync(target)) {
    throw new Error('Documento no encontrado en la bóveda oculta del equipo');
  }
  const encrypted = fs.readFileSync(target);
  const key = getVaultKey();
  const plain = decryptBuffer(key, encrypted);
  const sha256 = crypto.createHash('sha256').update(plain).digest('hex');
  return {
    base64Data: plain.toString('base64'),
    sha256,
  };
});

ipcMain.handle('vault:deleteFile', async (_event, docId) => {
  const target = resolveVaultDocPath(docId);
  if (fs.existsSync(target)) {
    try {
      fs.chmodSync(target, 0o600);
    } catch {}
    fs.unlinkSync(target);
  }
  return { ok: true };
});

ipcMain.handle('vault:readLogs', async () => {
  const logPath = getVaultLogPath();
  if (!fs.existsSync(logPath)) return [];
  try {
    const encrypted = fs.readFileSync(logPath);
    const key = getVaultKey();
    const plain = decryptBuffer(key, encrypted);
    const parsed = JSON.parse(plain.toString('utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
});

ipcMain.handle('vault:appendLog', async (_event, entry) => {
  const logPath = getVaultLogPath();
  let list = [];
  if (fs.existsSync(logPath)) {
    try {
      const encrypted = fs.readFileSync(logPath);
      const key = getVaultKey();
      const plain = decryptBuffer(key, encrypted);
      const parsed = JSON.parse(plain.toString('utf8'));
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const next = [entry, ...list].slice(0, 2000);
  const key = getVaultKey();
  const encrypted = encryptBuffer(key, Buffer.from(JSON.stringify(next), 'utf8'));
  try {
    if (fs.existsSync(logPath)) fs.chmodSync(logPath, 0o600);
  } catch {}
  fs.writeFileSync(logPath, encrypted);
  try {
    fs.chmodSync(logPath, 0o444);
  } catch {}
  hideFolderOnWindows(logPath);
  return { ok: true, count: next.length };
});

function getVaultTxtLedgerPath() {
  const { vaultDir } = ensureVaultStructure();
  const base = path.resolve(vaultDir);
  const target = path.resolve(base, 'bitacora_cambios_gpi.gpitxt');
  if (!target.startsWith(base + path.sep)) {
    throw new Error('Ruta de bitácora TXT inválida');
  }
  return target;
}

ipcMain.handle('vault:readTxtLedger', async () => {
  const txtPath = getVaultTxtLedgerPath();
  if (!fs.existsSync(txtPath)) return '';
  try {
    const encrypted = fs.readFileSync(txtPath);
    const key = getVaultKey();
    const plain = decryptBuffer(key, encrypted);
    return plain.toString('utf8');
  } catch {
    return '';
  }
});

ipcMain.handle('vault:appendTxtEntry', async (_event, line) => {
  const txtPath = getVaultTxtLedgerPath();
  let current = '';
  if (fs.existsSync(txtPath)) {
    try {
      const encrypted = fs.readFileSync(txtPath);
      const key = getVaultKey();
      current = decryptBuffer(key, encrypted).toString('utf8');
    } catch {
      current = '';
    }
  }
  const cleanLine = String(line || '').replace(/[\r\n]+/g, ' ').trim();
  if (!cleanLine) return { ok: false };
  const header = '# GPI-ERCON-GPS APP-ONLY BITACORA (NO EDITABLE EXTERNAMENTE)\n';
  const body = current.startsWith('# GPI-ERCON-GPS') ? current : `${header}${current}`;
  const lines = body.split('\n').filter(Boolean);
  const nextText = [lines[0], cleanLine, ...lines.slice(1, 2500)].join('\n') + '\n';
  const key = getVaultKey();
  const encrypted = encryptBuffer(key, Buffer.from(nextText, 'utf8'));
  try {
    if (fs.existsSync(txtPath)) fs.chmodSync(txtPath, 0o600);
  } catch {}
  fs.writeFileSync(txtPath, encrypted);
  try {
    fs.chmodSync(txtPath, 0o444);
  } catch {}
  hideFolderOnWindows(txtPath);
  return { ok: true };
});

ipcMain.handle('ocr:attendance', async () => {
  // Desktop build uses on-device local OCR cleanly when no HTTP server is running
  return { unavailable: true };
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
  ensureVaultStructure();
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
