const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(name, ...args);

contextBridge.exposeInMainWorld('api', {
  meta: call('meta'),
  state: call('state'),
  importFile: call('import'),
  template: call('template'),
  savePassenger: call('savePassenger'),
  remove: call('remove'),
  newBatch: call('newBatch'),
  renameBatch: call('renameBatch'),
  deleteBatch: call('deleteBatch'),
  clearAll: call('clearAll'),
  setDone: call('setDone'),
  applyFields: call('applyFields'),
  fillMissing: call('fillMissing'),
  saveSettings: call('saveSettings'),
  chooseFolder: call('chooseFolder'),
  showSaved: call('showSaved'),
  openFolder: call('openFolder'),
  savePreset: call('savePreset'),
  deletePreset: call('deletePreset'),
  run: call('run'),
  mrz: call('mrz'),
  showForms: call('showForms'),
  dismissNotice: call('dismissNotice'),
  copy: call('copy'),
  checkUpdate: call('checkUpdate'),
  installUpdate: call('installUpdate'),
  pathOf: (file) => webUtils.getPathForFile(file),
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
});
