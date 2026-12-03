import type { HolidayEntry } from './types';

export interface ElectronWindowAPI {
  isElectron: boolean;
  minimize: () => void;
  maximizeToggle: () => void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
  fetchHolidays?: (
    years: number[]
  ) => Promise<{ holidays: HolidayEntry[]; syncedAt: string; source: string }>;
  onMaximizedChange: (cb: (maximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    electronWindow?: ElectronWindowAPI;
  }
}

export {};
