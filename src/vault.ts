import type { WorkerLogCategory, WorkerSecurityLogEntry } from './types';

const IDB_NAME = 'gpi_ercon_protected_vault_v1';
const IDB_VERSION = 2;
const STORE_FILES = 'files';
const STORE_LOGS = 'security_logs';
const STORE_TXT = 'txt_ledger';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

export async function sha256HexString(text: string): Promise<string> {
  return sha256HexBytes(new TextEncoder().encode(text));
}

function openVaultIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        db.createObjectStore(STORE_LOGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TXT)) {
        db.createObjectStore(STORE_TXT, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Error al abrir bóveda local'));
  });
}

function obfuscateBytes(bytes: Uint8Array, docId: string): Uint8Array {
  const mask = new TextEncoder().encode(`gpi_ercon_vault:${docId}`);
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[i] ^ mask[i % mask.length];
  }
  return out;
}

export async function saveProtectedFile(
  docId: string,
  fileBytes: Uint8Array
): Promise<{ sha256: string; almacen: 'pc_hidden' | 'indexeddb' }> {
  if (typeof window !== 'undefined' && window.electronWindow?.vault) {
    const b64 = bytesToBase64(fileBytes);
    const res = await window.electronWindow.vault.saveFile(docId, b64);
    return { sha256: res.sha256, almacen: 'pc_hidden' };
  }

  const sha256 = await sha256HexBytes(fileBytes);
  const sealed = obfuscateBytes(fileBytes, docId);
  const db = await openVaultIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).put({
        id: docId,
        sha256,
        data: sealed,
        savedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('No se pudo guardar en bóveda local'));
    });
  } finally {
    db.close();
  }
  return { sha256, almacen: 'indexeddb' };
}

export async function readProtectedFileBytes(
  docId: string,
  expectedSha?: string
): Promise<Uint8Array> {
  if (typeof window !== 'undefined' && window.electronWindow?.vault) {
    const res = await window.electronWindow.vault.readFile(docId);
    if (expectedSha && res.sha256 && res.sha256 !== expectedSha) {
      throw new Error('Integridad comprometida: el archivo protegido fue alterado fuera del sistema.');
    }
    return base64ToBytes(res.base64Data);
  }

  const db = await openVaultIdb();
  try {
    const record = await new Promise<{ id: string; sha256: string; data: Uint8Array } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_FILES, 'readonly');
        const req = tx.objectStore(STORE_FILES).get(docId);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('No se pudo leer el archivo'));
      }
    );
    if (!record || !record.data) {
      throw new Error('Documento no encontrado en la bóveda protegida.');
    }
    const raw = obfuscateBytes(new Uint8Array(record.data), docId);
    const sha = await sha256HexBytes(raw);
    if (expectedSha && sha !== expectedSha) {
      throw new Error('Integridad comprometida: el documento almacenado no coincide con su huella.');
    }
    return raw;
  } finally {
    db.close();
  }
}

export async function readProtectedFileAsBlobUrl(
  docId: string,
  mimeType: string,
  expectedSha?: string
): Promise<string> {
  const bytes = await readProtectedFileBytes(docId, expectedSha);
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy.buffer], {
    type: mimeType || 'application/octet-stream',
  });
  return URL.createObjectURL(blob);
}

export async function deleteProtectedFile(docId: string): Promise<void> {
  if (typeof window !== 'undefined' && window.electronWindow?.vault) {
    await window.electronWindow.vault.deleteFile(docId);
    return;
  }
  const db = await openVaultIdb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      tx.objectStore(STORE_FILES).delete(docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('No se pudo eliminar de bóveda local'));
    });
  } finally {
    db.close();
  }
}

export async function buildChainedLogEntry(
  prevLogs: WorkerSecurityLogEntry[],
  payload: {
    id: string;
    fecha: string;
    accion: string;
    trabajador: string;
    personaId?: string;
    categoria?: WorkerLogCategory;
    motivo?: string;
    empresa?: string;
    detalle: string;
  }
): Promise<WorkerSecurityLogEntry> {
  const hashPrev = prevLogs[0]?.hash || 'GENESIS';
  const rawString = `${hashPrev}|${payload.id}|${payload.fecha}|${payload.accion}|${payload.trabajador}|${payload.personaId || ''}|${payload.detalle}`;
  const hash = await sha256HexString(rawString);
  return {
    ...payload,
    hashPrev,
    hash,
  };
}

export async function verifyLogChain(logs: WorkerSecurityLogEntry[]): Promise<boolean> {
  // Logs are stored newest-first
  for (let i = 0; i < logs.length; i++) {
    const cur = logs[i];
    const older = logs[i + 1];
    const expectedPrev = older ? older.hash : 'GENESIS';
    if (cur.hashPrev !== expectedPrev) return false;
    const rawString = `${cur.hashPrev}|${cur.id}|${cur.fecha}|${cur.accion}|${cur.trabajador}|${cur.personaId || ''}|${cur.detalle}`;
    const expectedHash = await sha256HexString(rawString);
    if (cur.hash !== expectedHash) return false;
  }
  return true;
}

export async function persistVaultLogEntry(entry: WorkerSecurityLogEntry): Promise<void> {
  if (typeof window !== 'undefined' && window.electronWindow?.vault) {
    try {
      await window.electronWindow.vault.appendLog(entry);
    } catch {
      // Ignore Electron log write errors cleanly
    }
    return;
  }
  try {
    const db = await openVaultIdb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_LOGS, 'readwrite');
        tx.objectStore(STORE_LOGS).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore IDB unavailable in tests
  }
}

export async function readVaultLogs(): Promise<WorkerSecurityLogEntry[]> {
  if (typeof window !== 'undefined' && window.electronWindow?.vault) {
    try {
      return await window.electronWindow.vault.readLogs();
    } catch {
      return [];
    }
  }
  try {
    const db = await openVaultIdb();
    try {
      const rows = await new Promise<WorkerSecurityLogEntry[]>((resolve, reject) => {
        const tx = db.transaction(STORE_LOGS, 'readonly');
        const req = tx.objectStore(STORE_LOGS).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error);
      });
      return rows.sort((a, b) => b.fecha.localeCompare(a.fecha));
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export function formatTxtAuditLine(entry: WorkerSecurityLogEntry): string {
  const clean = (s?: string) => String(s || '').replace(/[\r\n|]+/g, ' ').trim();
  const parts = [
    `[${clean(entry.fecha)}]`,
    clean(entry.categoria || 'general').toUpperCase(),
    clean(entry.accion),
    clean(entry.trabajador) + (entry.empresa ? ` (${clean(entry.empresa)})` : ''),
    entry.motivo ? `POR_QUE: ${clean(entry.motivo)}` : 'POR_QUE: —',
    clean(entry.detalle),
    `SIG:${entry.hash.slice(0, 12)}`,
  ];
  return parts.join(' | ');
}

export async function appendProtectedTxtEntry(entry: WorkerSecurityLogEntry): Promise<void> {
  const line = formatTxtAuditLine(entry);
  if (typeof window !== 'undefined' && window.electronWindow?.vault?.appendTxtEntry) {
    try {
      await window.electronWindow.vault.appendTxtEntry(line);
    } catch {
      // Ignore Electron write issues cleanly
    }
    return;
  }
  try {
    const db = await openVaultIdb();
    try {
      const prev = await new Promise<string>((resolve) => {
        const tx = db.transaction(STORE_TXT, 'readonly');
        const req = tx.objectStore(STORE_TXT).get('ledger');
        req.onsuccess = () => {
          const rec = req.result as { id: string; sealed?: Uint8Array } | undefined;
          if (!rec?.sealed) {
            resolve('');
            return;
          }
          const raw = obfuscateBytes(new Uint8Array(rec.sealed), 'gpi_txt_ledger');
          resolve(new TextDecoder().decode(raw));
        };
        req.onerror = () => resolve('');
      });
      const header = '# GPI-ERCON-GPS APP-ONLY BITACORA (SOLO LECTURA DEL SISTEMA)\n';
      const body = prev.startsWith('# GPI-ERCON-GPS') ? prev : `${header}${prev}`;
      const existingLines = body.split('\n').filter(Boolean);
      const nextText = [existingLines[0], line, ...existingLines.slice(1, 2500)].join('\n') + '\n';
      const sealed = obfuscateBytes(new TextEncoder().encode(nextText), 'gpi_txt_ledger');
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_TXT, 'readwrite');
        tx.objectStore(STORE_TXT).put({ id: 'ledger', sealed });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore IDB unavailable in tests
  }
}

export async function readProtectedTxtEntries(): Promise<string> {
  if (typeof window !== 'undefined' && window.electronWindow?.vault?.readTxtLedger) {
    try {
      return await window.electronWindow.vault.readTxtLedger();
    } catch {
      return '';
    }
  }
  try {
    const db = await openVaultIdb();
    try {
      return await new Promise<string>((resolve) => {
        const tx = db.transaction(STORE_TXT, 'readonly');
        const req = tx.objectStore(STORE_TXT).get('ledger');
        req.onsuccess = () => {
          const rec = req.result as { id: string; sealed?: Uint8Array } | undefined;
          if (!rec?.sealed) {
            resolve('');
            return;
          }
          const raw = obfuscateBytes(new Uint8Array(rec.sealed), 'gpi_txt_ledger');
          resolve(new TextDecoder().decode(raw));
        };
        req.onerror = () => resolve('');
      });
    } finally {
      db.close();
    }
  } catch {
    return '';
  }
}
