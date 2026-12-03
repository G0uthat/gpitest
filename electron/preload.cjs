const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronWindow', {
  isElectron: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  maximizeToggle: () => ipcRenderer.send('window:maximizeToggle'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  fetchHolidays: (years) => ipcRenderer.invoke('holidays:fetch', years),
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
