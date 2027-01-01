'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

// Drag & drop: Chromium does not expose real file paths to the page, but the preload script
// can resolve each dropped File via webUtils.getPathForFile. Paths are forwarded to the
// renderer with window.postMessage so no Node API leaks into the page context.
window.addEventListener(
  'dragover',
  (event) => {
    event.preventDefault();
    if (event.dataTransfer) {
      try {
        event.dataTransfer.dropEffect = 'copy';
      } catch {
        /* ignore */
      }
    }
  },
  true
);

window.addEventListener(
  'drop',
  (event) => {
    event.preventDefault();
    event.stopPropagation();
    let paths = [];
    try {
      const files = event.dataTransfer && event.dataTransfer.files ? Array.from(event.dataTransfer.files) : [];
      paths = files
        .map((file) => {
          try {
            return webUtils.getPathForFile(file);
          } catch {
            return '';
          }
        })
        .filter(Boolean);
    } catch {
      paths = [];
    }
    window.postMessage({ source: 'bitrate-analyzer', type: 'files-dropped', paths }, '*');
  },
  true
);

contextBridge.exposeInMainWorld('api', {
  getInfo: () => ipcRenderer.invoke('app:info'),
  pickFiles: () => ipcRenderer.invoke('dialog:pick-files'),
  analyze: (paths) => ipcRenderer.invoke('analyze:files', paths),
  openPath: (targetPath) => ipcRenderer.invoke('shell:open-path', targetPath),
  showItemInFolder: (targetPath) => ipcRenderer.invoke('shell:show-item', targetPath),
  onProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('analyze:progress', listener);
    return () => ipcRenderer.removeListener('analyze:progress', listener);
  },
  onOpenFiles: (callback) => {
    const listener = (_event, paths) => callback(paths);
    ipcRenderer.on('files:open', listener);
    return () => ipcRenderer.removeListener('files:open', listener);
  },
});
