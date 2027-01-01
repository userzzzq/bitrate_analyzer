'use strict';

const { app, BrowserWindow, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { registerIpc } = require('./ipc');

const APP_NAME = '码率分析器 Bitrate Analyzer';
const APP_ID = 'com.bitrateanalyzer.app';

let mainWindow = null;

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const paths = extractOpenPaths(argv);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (paths.length) mainWindow.webContents.send('files:open', paths);
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerIpc(() => mainWindow);
    createWindow();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

/** Paths passed on the command line (dev: electron . <file>; packaged: BitrateAnalyzer.exe <file>). */
function extractOpenPaths(argv) {
  const candidates = Array.isArray(argv) ? argv.slice(app.isPackaged ? 1 : 2) : [];
  const result = [];
  for (const candidate of candidates) {
    if (!candidate || candidate.startsWith('-')) continue;
    try {
      const resolved = path.resolve(candidate);
      if (fs.statSync(resolved).isFile()) result.push(resolved);
    } catch {
      /* not an existing file (for example a Chromium switch value) */
    }
  }
  return result;
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.ico');
  const windowOptions = {
    width: 1120,
    height: 792,
    minWidth: 900,
    minHeight: 680,
    show: false,
    backgroundColor: '#dddddd',
    title: APP_NAME,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };

  if (process.platform === 'win32') {
    windowOptions.titleBarStyle = 'hidden';
    windowOptions.titleBarOverlay = {
      color: '#dddddd',
      symbolColor: '#232928',
      height: 42,
    };
  } else if (process.platform === 'darwin') {
    windowOptions.titleBarStyle = 'hiddenInset';
  }

  mainWindow = new BrowserWindow(windowOptions);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return;
    mainWindow.show();
    const initialPaths = extractOpenPaths(process.argv);
    if (initialPaths.length) {
      mainWindow.webContents.send('files:open', initialPaths);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}
