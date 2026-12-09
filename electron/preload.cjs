const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronWindow', {
  isElectron: true,
  saveAppearance:value=>ipcRenderer.invoke('appearance:save',value),
  checkUpdates:()=>ipcRenderer.invoke('updates:check'),
  database: {read:()=>ipcRenderer.invoke('database:read'),migrate:raw=>ipcRenderer.invoke('database:migrate',raw),save:raw=>ipcRenderer.invoke('database:save',raw)},
  minimize: () => ipcRenderer.send('window:minimize'),
  maximizeToggle: () => ipcRenderer.send('window:maximizeToggle'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  fetchHolidays: (years) => ipcRenderer.invoke('holidays:fetch', years),
  ai: {config:p=>ipcRenderer.invoke('ai:config',p),save:p=>ipcRenderer.invoke('ai:save',p),remove:p=>ipcRenderer.invoke('ai:remove',p)},
  ocrAttendance: (payload) => ipcRenderer.invoke('ocr:attendance', payload),
  vault: {
    saveFile: (docId, base64Data) => ipcRenderer.invoke('vault:saveFile', { docId, base64Data }),
    readFile: (docId) => ipcRenderer.invoke('vault:readFile', docId),
    deleteFile: (docId) => ipcRenderer.invoke('vault:deleteFile', docId),
    readLogs: () => ipcRenderer.invoke('vault:readLogs'),
    appendLog: (entry) => ipcRenderer.invoke('vault:appendLog', entry),
    readTxtLedger: () => ipcRenderer.invoke('vault:readTxtLedger'),
    appendTxtEntry: (line) => ipcRenderer.invoke('vault:appendTxtEntry', line),
  },
  onMaximizedChange: (cb) => {
    const handler = (_event, maximized) => {
      cb(Boolean(maximized));
    };
    ipcRenderer.on('window:maximized', handler);
    return () => {
      ipcRenderer.removeListener('window:maximized', handler);
    };
  },
});
