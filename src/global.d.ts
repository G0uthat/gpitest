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
  saveAppearance?:(value:{theme:'light'|'dark';corporate:'unified'|'gpi'|'ercon'|'gps';reduceMotion:boolean})=>Promise<boolean>;
  checkUpdates?:()=>Promise<{state:'available'|'current'|'unavailable';installed:string;latest?:string;releaseUrl:string}>;
  database?: {read:()=>Promise<string|null>;migrate:(raw:string)=>Promise<boolean>;save:(raw:string)=>Promise<boolean>};
  minimize: () => void;
  maximizeToggle: () => void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
  fetchHolidays?: (
    years: number[]
  ) => Promise<{ holidays: HolidayEntry[]; syncedAt: string; source: string }>;
  ai?: {
    config:(provider:'gemini'|'openai')=>Promise<{configured:boolean;model:string}>;
    save:(payload:{provider:'gemini'|'openai';model:string;key:string})=>Promise<{configured:boolean;model:string}>;
    remove:(provider:'gemini'|'openai')=>Promise<{configured:boolean;model:string}>;
  };
  ocrAttendance?: (payload: {
    dataUrl: string;
    monthLabel: string;
    year: number;
    provider?: 'gemini'|'openai';
    authorized?: boolean;
  }) => Promise<unknown>;
  vault?: ElectronVaultAPI;
  onMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    electronWindow?: ElectronWindowAPI;
  }
}

export {};
