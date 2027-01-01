'use strict';

// Developer end-to-end check for file drag & drop: a CDP-simulated drag delivers a real file
// path, which exercises the preload drop handler, overlay state and the whole analysis flow.
// Run:  npm run test:drop   (or node scripts/run-electron.js scripts/e2e-drop.js)

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { registerIpc } = require('../src/ipc');

app.disableHardwareAcceleration();
if (process.env.BITRATE_ANALYZER_NO_OPEN === undefined) process.env.BITRATE_ANALYZER_NO_OPEN = '1';

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'samples', 'demo_audio.mp3');
const REPORT = path.join(ROOT, 'samples', 'demo_audio.bitrate-report.html');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app.whenReady().then(async () => {
  let win;
  registerIpc(() => win);
  win = new BrowserWindow({
    width: 1120,
    height: 792,
    show: true,
    webPreferences: {
      preload: path.join(ROOT, 'src', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  const wc = win.webContents;
  wc.on('console-message', (event) => {
    const msg = event && event.message !== undefined ? event.message : '';
    if (msg) console.log('PAGE: ' + msg);
  });
  await win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
  await wait(900);

  if (fs.existsSync(REPORT)) fs.unlinkSync(REPORT);

  const rect = await wc.executeJavaScript(`(() => { const r = document.getElementById('dropzone').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`, true);
  wc.debugger.attach('1.3');
  const dragData = { items: [], files: [FILE], dragOperationsMask: 1 };
  try {
    await wc.debugger.sendCommand('Input.dispatchDragEvent', { type: 'dragEnter', x: rect.x, y: rect.y, data: dragData });
    await wait(150);
    const overlayDuring = await wc.executeJavaScript(`document.getElementById('dropOverlay').classList.contains('show')`, true);
    console.log('OVERLAY_DURING_DRAG ' + overlayDuring);
    await wc.debugger.sendCommand('Input.dispatchDragEvent', { type: 'dragOver', x: rect.x, y: rect.y, data: dragData });
    await wait(100);
    await wc.debugger.sendCommand('Input.dispatchDragEvent', { type: 'drop', x: rect.x, y: rect.y, data: dragData });
    await wait(1800);
    const state = await wc.executeJavaScript(`({ home: !document.getElementById('viewHome').hidden, progress: !document.getElementById('viewProgress').hidden, result: !document.getElementById('viewResult').hidden, title: document.getElementById('resultTitle').textContent, cards: document.querySelectorAll('.result-card').length, toast: document.getElementById('toast').textContent, overlay: document.getElementById('dropOverlay').classList.contains('show') })`, true);
    console.log('AFTER_DROP ' + JSON.stringify(state));
    console.log('REPORT_EXISTS ' + fs.existsSync(REPORT));
  } catch (error) {
    console.log('CDP_DRAG_ERROR ' + error.message);
  }
  try { wc.debugger.detach(); } catch (e) { /* ignore */ }
  win.destroy();
  app.exit(0);
}).catch((error) => {
  console.error(error.stack || error.message);
  app.exit(1);
});
