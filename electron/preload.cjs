const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronWindow', {
  isElectron: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  maximizeToggle: () => ipcRenderer.send('window:maximizeToggle'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  fetchHolidays: (years) => ipcRenderer.invoke('holidays:fetch', years),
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
