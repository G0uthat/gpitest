import type { HolidayEntry, WorkerSecurityLogEntry } from './types';

export interface ElectronVaultAPI {
  saveFile: (
    docId: string,
    base64Data: string
  ) => Promise<{ ok: boolean; sha256: string; almacen: 'pc_hidden' }>;
  readFile: (docId: string) => Promise<{ base64Data: string; sha256: string }>;
  deleteFile: (docId: string) => Promise<{ ok: boolean }>;
  readLogs: () => Promise<WorkerSecurityLogEntry[]>;
  appendLog: (entry: WorkerSecurityLogEntry) => Promise<{ ok: boolean; count: number }>;
  readTxtLedger?: () => Promise<string>;
  appendTxtEntry?: (line: string) => Promise<{ ok: boolean }>;
}

export interface ElectronWindowAPI {
  isElectron: boolean;
  minimize: () => void;
  maximizeToggle: () => void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
  fetchHolidays?: (
    years: number[]
  ) => Promise<{ holidays: HolidayEntry[]; syncedAt: string; source: string }>;
  ocrAttendance?: (payload: {
    dataUrl: string;
    monthLabel: string;
    year: number;
  }) => Promise<{ unavailable?: boolean } | null>;
  vault?: ElectronVaultAPI;
  onMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    electronWindow?: ElectronWindowAPI;
  }
}

export {};
