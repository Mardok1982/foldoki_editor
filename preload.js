const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (s) => ipcRenderer.invoke('settings:set', s),
  sbnSearch: (criteria) => ipcRenderer.invoke('sbn:search', criteria),
  ltCheck: (text) => ipcRenderer.invoke('lt:check', text),
  save: (doc, filePath) => ipcRenderer.invoke('file:save', { doc, filePath }),
  open: () => ipcRenderer.invoke('file:open'),
  exportIcml: (doc) => ipcRenderer.invoke('export:icml', doc),
  exportTxt: (doc) => ipcRenderer.invoke('export:txt', doc),
  cleanTypography: (doc) => ipcRenderer.invoke('typo:clean', doc),
  updateDoc: (doc) => ipcRenderer.send('doc:update', doc),
  pushToIndesign: () => ipcRenderer.invoke('indesign:push'),
  phonePairing: () => ipcRenderer.invoke('phone:pairing'),
  phoneDrafts: () => ipcRenderer.invoke('phone:drafts'),
  phoneDraft: (id) => ipcRenderer.invoke('phone:draft', id),
  phoneDeleteDraft: (id) => ipcRenderer.invoke('phone:deleteDraft', id),
  phoneResetToken: () => ipcRenderer.invoke('phone:resetToken'),
  on: (channel, fn) => {
    const allowed = ['menu', 'indesign:status', 'indesign:text', 'lt:status', 'phone:drafts', 'phone:received'];
    if (allowed.includes(channel)) ipcRenderer.on(channel, (_e, data) => fn(data));
  },
});
