const { contextBridge, ipcRenderer } = require('electron');
// The bridge the window sees as window.desktop; its shape is Livery.Desktop in types/window.d.ts.
// Payloads go to the main process as they are: the handlers there check them.
contextBridge.exposeInMainWorld('desktop', {
  load: () => ipcRenderer.invoke('library:load'),
  version: () => ipcRenderer.invoke('app:version'),
  ready: () => ipcRenderer.send('app:ready'),
  save: (/** @type {unknown} */ data) => ipcRenderer.invoke('library:save', data),
  restore: (/** @type {unknown} */ data) => ipcRenderer.invoke('library:restore', data),
  libraryItem: (/** @type {string} */ key) => ipcRenderer.invoke('library:item', key),
  libraryPreview: (/** @type {string} */ key) => ipcRenderer.invoke('library:preview', key),
  libraryThumbnail: (/** @type {unknown} */ data) => ipcRenderer.invoke('library:thumbnail', data),
  libraryMissingMedia: (/** @type {string[]} */ hashes) => ipcRenderer.invoke('library:missing-media', hashes),
  librarySnapshot: () => ipcRenderer.invoke('library:snapshot'),
  exportPackage: (/** @type {unknown} */ payload) => ipcRenderer.invoke('package:save', payload),
  exportDecals: (/** @type {unknown} */ payload) => ipcRenderer.invoke('decals:save', payload),
  chooseBackupFolder: () => ipcRenderer.invoke('backup:choose-folder'),
  writeBackup: (/** @type {unknown} */ payload) => ipcRenderer.invoke('backup:write', payload),
  listBackups: (/** @type {string} */ folder) => ipcRenderer.invoke('backup:list', folder),
  readBackup: (/** @type {unknown} */ payload) => ipcRenderer.invoke('backup:read', payload),
  revealBackup: (/** @type {unknown} */ payload) => ipcRenderer.invoke('backup:reveal', payload),
  knownBackupFolder: () => ipcRenderer.invoke('backup:known-folder'),
  libraryFiles: () => ipcRenderer.invoke('library:files'),
  revealLibrary: () => ipcRenderer.invoke('library:reveal'),
  // Update check (Settings → Updates and the update window); resolves to { ok, value } or { error }.
  updateCheck: (/** @type {string} */ action, /** @type {unknown} */ payload) =>
    ipcRenderer.invoke('update:action', String(action), payload),
  // Listeners return nothing and pass no event: the page never gets ipcRenderer or its sender.
  onUpdateChange: (/** @type {() => void} */ callback) => {
    ipcRenderer.on('update:changed', () => callback());
  },
  exportPNG: (/** @type {unknown} */ payload) => ipcRenderer.invoke('png:save', payload),
  exportPDF: (/** @type {unknown} */ payload) => ipcRenderer.invoke('pdf:save', payload),
  convertVector: (/** @type {unknown} */ payload) => ipcRenderer.invoke('vector:convert', payload),
  onClosing: (/** @type {() => void} */ callback) => {
    ipcRenderer.on('app:closing', () => callback());
  },
  closeReady: () => ipcRenderer.send('app:close-ready')
});
