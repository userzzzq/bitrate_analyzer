'use strict';

// Developer end-to-end harness for the desktop UI. Uses the real renderer, preload and IPC handlers.
// Run with the Electron runtime:
//   BITRATE_ANALYZER_NO_OPEN=1 SHOT_DIR=.preview node_modules/electron/dist/electron.exe scripts/e2e-app.js

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { registerIpc } = require('../src/ipc');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');
if (process.env.BITRATE_ANALYZER_NO_OPEN === undefined) process.env.BITRATE_ANALYZER_NO_OPEN = '1';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.resolve(process.env.SHOT_DIR || path.join(ROOT, '.preview'));
const WIN_W = Number(process.env.APP_W || 1120);
const WIN_H = Number(process.env.APP_H || 792);
const VIDEO = path.join(ROOT, 'samples', 'demo_video.mp4');
const AUDIO = path.join(ROOT, 'samples', 'demo_audio.mp3');
const NOT_MEDIA = path.join(ROOT, 'package.json');

let win = null;
const errors = [];

function assert(condition, message) {
  if (!condition) throw new Error('ASSERT FAILED: ' + message);
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  registerIpc(() => win);

  win = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    show: true,
    backgroundColor: '#dddddd',
    title: '码率分析器 Bitrate Analyzer',
    icon: path.join(ROOT, 'assets', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#dddddd', symbolColor: '#232928', height: 42 },
    webPreferences: {
      preload: path.join(ROOT, 'src', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  const wc = win.webContents;
  wc.on('console-message', (event, level, message) => {
    const lvl = event && event.level !== undefined ? event.level : level;
    const msg = event && event.message !== undefined ? event.message : message;
    if (lvl === 'error' || lvl === 3) errors.push('CONSOLE: ' + msg);
  });
  wc.on('render-process-gone', (_event, details) => errors.push('RENDER_GONE: ' + JSON.stringify(details)));

  const evalJs = (code) => wc.executeJavaScript(code, true);
  const shot = async (name) => {
    const image = await win.capturePage();
    const file = path.join(OUT, name);
    fs.writeFileSync(file, image.toPNG());
    console.log('SHOT ' + file + ' ' + image.getSize().width + 'x' + image.getSize().height);
  };
  const waitFor = async (expression, timeout = 20000) => {
    const started = Date.now();
    while (Date.now() - started < timeout) {
      if (await evalJs(expression)) return;
      await wait(40);
    }
    throw new Error('waitFor timed out: ' + expression);
  };

  await win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));
  await wait(1000);

  // ---------- home screen ----------
  const home = await evalJs(`(() => {
    const bg = (sel) => getComputedStyle(document.querySelector(sel)).backgroundColor;
    const main = document.getElementById('main');
    const dz = document.getElementById('dropzone').getBoundingClientRect();
    const hero = document.querySelector('.hero').getBoundingClientRect();
    const steps = document.querySelector('.steps').getBoundingClientRect();
    return {
      views: { home: !document.getElementById('viewHome').hidden, progress: document.getElementById('viewProgress').hidden === false, result: document.getElementById('viewResult').hidden === false },
      envState: document.getElementById('envChip').dataset.state,
      envText: document.getElementById('envText').textContent,
      autoOpen: document.getElementById('autoOpen').checked,
      apiKeys: Object.keys(window.api || {}),
      hasNodeRequire: typeof window.require !== 'undefined' || typeof window.process !== 'undefined',
      backgrounds: {
        html: getComputedStyle(document.documentElement).backgroundColor,
        body: bg('body'), app: bg('.app'), titlebar: bg('.titlebar'), main: bg('.main'), dropzone: bg('.dropzone'),
        primaryBtn: bg('.btn-primary'), envChip: bg('.env-chip'), appfoot: bg('.appfoot'), checkBox: bg('.check-box'), overlay: bg('.drop-overlay'), toast: bg('.toast')
      },
      layout: {
        mainScrollH: main.scrollHeight, mainClientH: main.clientHeight, mainScrollW: main.scrollWidth, mainClientW: main.clientWidth,
        docScrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
        dropzoneTop: Math.round(dz.top), dropzoneBottom: Math.round(dz.bottom), dropzoneH: Math.round(dz.height),
        heroTop: Math.round(hero.top), stepsBottom: Math.round(steps.bottom), viewportH: window.innerHeight,
        titlebarH: document.querySelector('.titlebar').getBoundingClientRect().height,
        footH: document.querySelector('.appfoot').getBoundingClientRect().height
      }
    };
  })()`);
  console.log('HOME ' + JSON.stringify(home, null, 2));
  assert(home.views.home && !home.views.progress && !home.views.result, 'home view should be visible first');
  assert(home.envState === 'ok' && /已就绪/.test(home.envText), 'ffprobe environment chip should be ready, got: ' + home.envText);
  assert(home.hasNodeRequire === false, 'renderer must not see Node globals');
  assert(home.apiKeys.includes('analyze') && !home.apiKeys.includes('ipcRenderer'), 'preload API should expose only safe methods');
  assert(home.layout.mainScrollH <= home.layout.mainClientH + 1, 'home should fit without vertical scroll at 1120x792: ' + JSON.stringify(home.layout));
  assert(home.layout.mainScrollW <= home.layout.mainClientW + 1, 'home should not scroll horizontally');
  for (const [name, color] of Object.entries(home.backgrounds)) {
    assert(color !== 'rgb(255, 255, 255)', 'background of ' + name + ' must not be white');
  }
  await shot('app-home.png');

  // ---------- drag overlay (visual state used while dragging files over the window) ----------
  await evalJs(`document.getElementById('dropOverlay').classList.add('show'); true`);
  await wait(260);
  await shot('app-overlay.png');
  await evalJs(`document.getElementById('dropOverlay').classList.remove('show'); true`);
  await wait(220);

  // ---------- single video: progress -> result ----------
  if (fs.existsSync(path.join(ROOT, 'samples', 'demo_video.bitrate-report.html'))) {
    fs.unlinkSync(path.join(ROOT, 'samples', 'demo_video.bitrate-report.html'));
  }
  wc.send('files:open', [VIDEO]);
  await waitFor(`!document.getElementById('viewProgress').hidden || !document.getElementById('viewResult').hidden`);
  await wait(35);
  const progressSnapshot = await evalJs(`(() => ({
    progressVisible: !document.getElementById('viewProgress').hidden,
    title: document.getElementById('progFileName').textContent,
    meta: document.getElementById('progFileMeta').textContent,
    steps: [...document.querySelectorAll('.live-step')].map((li) => ({ state: li.dataset.state, label: li.querySelector('.ls-label').textContent, detail: li.querySelector('.ls-detail').textContent }))
  }))()`);
  console.log('PROGRESS_SNAPSHOT ' + JSON.stringify(progressSnapshot));
  await shot('app-progress.png');

  await waitFor(`!document.getElementById('viewResult').hidden && document.querySelectorAll('.result-card').length === 1`);
  await wait(450);
  const result = await evalJs(`(() => {
    const card = document.querySelector('.result-card');
    return {
      title: document.getElementById('resultTitle').textContent,
      sub: document.getElementById('resultSub').textContent,
      resultVisible: !document.getElementById('viewResult').hidden,
      progressHidden: document.getElementById('viewProgress').hidden,
      cards: document.querySelectorAll('.result-card').length,
      errorCards: document.querySelectorAll('.result-card.is-error').length,
      fileName: card.querySelector('h3').textContent,
      badge: card.querySelector('.rc-badge').textContent,
      path: card.querySelector('.rc-path').textContent,
      metrics: [...card.querySelectorAll('.rc-metric')].map((m) => ({ k: m.querySelector('.k').textContent, v: m.querySelector('.v').textContent })),
      actions: [...card.querySelectorAll('button[data-action]')].map((b) => ({ action: b.dataset.action, text: b.textContent.trim(), path: b.dataset.path })),
      foot: card.querySelector('.rc-foot').textContent,
      bgCard: getComputedStyle(card).backgroundColor,
      mainScrollH: document.getElementById('main').scrollHeight, mainClientH: document.getElementById('main').clientHeight,
      reportExists: true
    };
  })()`);
  const reportPath = path.join(ROOT, 'samples', 'demo_video.bitrate-report.html');
  result.reportExists = fs.existsSync(reportPath);
  console.log('RESULT_SINGLE ' + JSON.stringify(result, null, 2));
  assert(result.resultVisible && result.progressHidden, 'result view should replace progress view');
  assert(result.cards === 1 && result.errorCards === 0, 'one successful result card expected');
  assert(result.title === '分析完成', 'result title should be 分析完成');
  assert(result.fileName === 'demo_video.mp4' && result.badge === 'MP4', 'file name and container badge');
  assert(result.metrics.length === 5 && result.metrics[0].v === '22.8MB' && result.metrics[1].v === '00:00:48', 'summary metrics wrong: ' + JSON.stringify(result.metrics));
  assert(result.metrics[2].k === '文件总码率' && result.metrics[2].v === '3989.3Kbps', 'file total bitrate metric wrong: ' + JSON.stringify(result.metrics[2]));
  assert(/视频流均值/.test(result.metrics[3].k) && /音频流均值/.test(result.metrics[4].k), 'both stream averages should be present');
  assert(result.actions.some((a) => a.action === 'open') && result.actions.some((a) => a.action === 'folder'), 'open and folder actions expected');
  assert(result.actions[0].path === reportPath, 'report path should be beside the source file');
  assert(result.reportExists, 'report HTML should exist on disk');
  assert(result.bgCard !== 'rgb(255, 255, 255)', 'result card background must not be white');
  assert(result.mainScrollH <= result.mainClientH + 1, 'single result should fit without scroll: ' + result.mainScrollH + ' vs ' + result.mainClientH);
  await shot('app-result.png');

  // back to home
  await evalJs(`document.getElementById('againBtn').click(); true`);
  await wait(450);
  const backHome = await evalJs(`({ home: !document.getElementById('viewHome').hidden, resultHidden: document.getElementById('viewResult').hidden, scroll: document.getElementById('main').scrollTop })`);
  console.log('BACK_HOME ' + JSON.stringify(backHome));
  assert(backHome.home && backHome.resultHidden && backHome.scroll === 0, 'again button should return to home');

  // ---------- multiple files: audio + video ----------
  wc.send('files:open', [AUDIO, VIDEO]);
  await waitFor(`!document.getElementById('viewResult').hidden && document.querySelectorAll('.result-card').length === 2`);
  await wait(450);
  const multi = await evalJs(`(() => ({
    title: document.getElementById('resultTitle').textContent,
    sub: document.getElementById('resultSub').textContent,
    cards: [...document.querySelectorAll('.result-card')].map((card) => ({
      name: card.querySelector('h3').textContent,
      badge: card.querySelector('.rc-badge').textContent,
      metricLabels: [...card.querySelectorAll('.rc-metric .k')].map((k) => k.textContent),
      metricValues: [...card.querySelectorAll('.rc-metric .v')].map((v) => v.textContent),
      actions: [...card.querySelectorAll('button[data-action]')].map((b) => b.dataset.action)
    })),
    scrollH: document.getElementById('main').scrollHeight, clientH: document.getElementById('main').clientHeight
  }))()`);
  console.log('RESULT_MULTI ' + JSON.stringify(multi, null, 2));
  assert(multi.cards.length === 2, 'two result cards expected');
  assert(multi.cards[0].name === 'demo_audio.mp3' && multi.cards[1].name === 'demo_video.mp4', 'results should follow input order');
  assert(multi.cards[0].metricLabels.length === 4 && /音频流均值/.test(multi.cards[0].metricLabels[3]), 'audio-only card should show 4 metrics ending with audio average');
  assert(fs.existsSync(path.join(ROOT, 'samples', 'demo_audio.bitrate-report.html')), 'audio report should exist beside source file');
  assert(multi.title === '分析完成' && /2 份报告/.test(multi.sub), 'multi result heading');
  await shot('app-result-multi.png');

  // ---------- failure case ----------
  await evalJs(`document.getElementById('againBtn').click(); true`);
  await wait(350);
  wc.send('files:open', [NOT_MEDIA]);
  await waitFor(`!document.getElementById('viewResult').hidden && document.querySelectorAll('.result-card').length === 1`);
  await wait(450);
  const failed = await evalJs(`(() => {
    const card = document.querySelector('.result-card');
    return {
      title: document.getElementById('resultTitle').textContent,
      sub: document.getElementById('resultSub').textContent,
      isError: card.classList.contains('is-error'),
      name: card.querySelector('h3').textContent,
      message: card.querySelector('.rc-error-msg').textContent,
      actions: [...card.querySelectorAll('button[data-action]')].map((b) => b.dataset.action),
      badge: card.querySelector('.rc-badge').textContent
    };
  })()`);
  console.log('RESULT_ERROR ' + JSON.stringify(failed, null, 2));
  assert(failed.isError && failed.title === '分析未完成' && failed.actions.includes('retry'), 'error card should be shown with retry action');
  assert(/无法解析|没有可分析/.test(failed.message), 'error message should be human readable');
  await shot('app-error.png');

  // ---------- progress view styling snapshot (manually populated for visual review) ----------
  await evalJs(`(() => {
    document.getElementById('viewResult').hidden = true;
    document.getElementById('viewProgress').hidden = false;
    document.getElementById('progFileName').textContent = 'demo_video.mp4';
    document.getElementById('progFileMeta').textContent = 'MP4 · 视频流 + 音频流 · 00:00:48';
    const list = document.getElementById('liveSteps');
    list.innerHTML = '';
    const rows = [
      ['done', '读取媒体信息', 'MP4 · 视频流 + 音频流 · 00:00:48', '✓'],
      ['active', '分析视频流', 'H.264 · 1280 × 720 · 30 fps', ''],
      ['skipped', '音频流', '文件中没有音频流', '–'],
      ['pending', '生成 HTML 报告', '', '·']
    ];
    for (const [state, label, detail, icon] of rows) {
      const li = document.createElement('li');
      li.className = 'live-step';
      li.dataset.state = state;
      li.innerHTML = '<span class="ls-ico" aria-hidden="true">' + icon + '</span><div class="ls-body"><div class="ls-label"></div><div class="ls-detail"></div></div>';
      li.querySelector('.ls-label').textContent = label;
      li.querySelector('.ls-detail').textContent = detail;
      list.appendChild(li);
    }
    window.scrollTo(0, 0);
    document.getElementById('main').scrollTop = 0;
    return true;
  })()`);
  // The renderer's animations keep running, so a short wait shows the pulse bars mid-motion.
  await wait(380);
  await shot('app-progress-styled.png');

  assert(errors.length === 0, 'renderer errors: ' + errors.join(' | '));
  console.log('E2E_OK');
  win.destroy();
  app.exit(0);
}

app.whenReady().then(main).catch((error) => {
  console.error(error.stack || error.message);
  app.exit(1);
});
