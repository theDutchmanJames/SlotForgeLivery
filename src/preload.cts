import { contextBridge, ipcRenderer } from 'electron';
// The bridge the window sees as window.desktop; its shape is Livery.Desktop in types/window.d.ts.
// Payloads go to the main process as they are: the handlers there check them.
contextBridge.exposeInMainWorld('desktop', {
  load: () => ipcRenderer.invoke('library:load'),
  version: () => ipcRenderer.invoke('app:version'),
  ready: () => ipcRenderer.send('app:ready'),
  save: (data: unknown) => ipcRenderer.invoke('library:save', data),
  restore: (data: unknown) => ipcRenderer.invoke('library:restore', data),
  libraryItem: (key: string) => ipcRenderer.invoke('library:item', key),
  libraryPreview: (key: string) => ipcRenderer.invoke('library:preview', key),
  libraryThumbnail: (data: unknown) => ipcRenderer.invoke('library:thumbnail', data),
  libraryMissingMedia: (hashes: string[]) => ipcRenderer.invoke('library:missing-media', hashes),
  librarySnapshot: () => ipcRenderer.invoke('library:snapshot'),
  exportPackage: (payload: unknown) => ipcRenderer.invoke('package:save', payload),
  exportDecals: (payload: unknown) => ipcRenderer.invoke('decals:save', payload),
  chooseBackupFolder: () => ipcRenderer.invoke('backup:choose-folder'),
  writeBackup: (payload: unknown) => ipcRenderer.invoke('backup:write', payload),
  listBackups: (folder: string) => ipcRenderer.invoke('backup:list', folder),
  readBackup: (payload: unknown) => ipcRenderer.invoke('backup:read', payload),
  revealBackup: (payload: unknown) => ipcRenderer.invoke('backup:reveal', payload),
  knownBackupFolder: () => ipcRenderer.invoke('backup:known-folder'),
  libraryFiles: () => ipcRenderer.invoke('library:files'),
  revealLibrary: () => ipcRenderer.invoke('library:reveal'),
  // Update check (Settings → Updates and the update window); resolves to { ok, value } or { error }.
  updateCheck: (action: string, payload: unknown) => ipcRenderer.invoke('update:action', String(action), payload),
  // Listeners return nothing and pass no event: the page never gets ipcRenderer or its sender.
  onUpdateChange: (callback: () => void) => {
    ipcRenderer.on('update:changed', () => callback());
  },
  exportCutFile: (payload: unknown) => ipcRenderer.invoke('cut:save', payload),
  exportPNG: (payload: unknown) => ipcRenderer.invoke('png:save', payload),
  exportPDF: (payload: unknown) => ipcRenderer.invoke('pdf:save', payload),
  convertVector: (payload: unknown) => ipcRenderer.invoke('vector:convert', payload),
  // Exact 2D geometry in the native engine; resolves to { ok, value } or { error }.
  geometry: (op: string, args: unknown[]) => ipcRenderer.invoke('geometry:run', String(op), args),
  onClosing: (callback: () => void) => {
    ipcRenderer.on('app:closing', () => callback());
  },
  closeReady: () => ipcRenderer.send('app:close-ready')
});
