const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bar', {
  state: () => ipcRenderer.invoke('bar:state'),
  act: (action, id) => ipcRenderer.invoke('bar:act', action, id),
  onState: (fn) => ipcRenderer.on('bar:state', (_e, s) => fn(s)),
});
