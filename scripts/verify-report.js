'use strict';

// Developer verification harness for the generated HTML report.
// Run with the Electron runtime (not plain node):
//   REPORT_FILE=samples/demo_video.bitrate-report.html SHOT_DIR=.preview SHOT_TAG=video \
//     node_modules/electron/dist/electron.exe scripts/verify-report.js

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');

const ROOT = path.resolve(__dirname, '..');
const reportPath = path.resolve(process.env.REPORT_FILE || path.join(ROOT, 'samples', 'demo_video.bitrate-report.html'));
const outDir = path.resolve(process.env.SHOT_DIR || path.join(ROOT, '.preview'));
const tag = process.env.SHOT_TAG || path.basename(reportPath, '.html');

function assert(condition, message) {
  if (!condition) throw new Error('ASSERT FAILED: ' + message);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const win = new BrowserWindow({
    width: 1440,
    height: 1000,
    useContentSize: true,
    show: true,
    backgroundColor: '#dddddd',
    webPreferences: { contextIsolation: true, backgroundThrottling: false },
  });
  const wc = win.webContents;
  const errors = [];
  wc.on('console-message', (event, level, message) => {
    const lvl = event && event.level !== undefined ? event.level : level;
    const msg = event && event.message !== undefined ? event.message : message;
    if (lvl === 'error' || lvl === 3) errors.push('CONSOLE: ' + msg);
  });
  wc.on('render-process-gone', (_event, details) => errors.push('RENDER_GONE: ' + JSON.stringify(details)));

  const evaluate = (code) => wc.executeJavaScript(code, true);

  async function fullShot(file) {
    try {
      wc.debugger.attach('1.3');
      const metrics = await wc.debugger.sendCommand('Page.getLayoutMetrics');
      const size = metrics.cssContentSize || metrics.contentSize;
      const result = await wc.debugger.sendCommand('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        fromSurface: true,
        clip: { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 },
      });
      fs.writeFileSync(file, Buffer.from(result.data, 'base64'));
      wc.debugger.detach();
      console.log('SHOT_FULL ' + file + ' ' + Math.ceil(size.width) + 'x' + Math.ceil(size.height));
    } catch (error) {
      console.log('SHOT_FULL_FALLBACK ' + error.message);
      const image = await win.capturePage();
      fs.writeFileSync(file, image.toPNG());
    }
  }

  async function viewShot(file) {
    const image = await win.capturePage();
    fs.writeFileSync(file, image.toPNG());
    console.log('SHOT_VIEW ' + file + ' ' + image.getSize().width + 'x' + image.getSize().height);
  }

  await win.loadFile(reportPath);
  await wait(800);

  const initial = await evaluate(`(() => {
    const bgOf = (sel) => getComputedStyle(document.querySelector(sel)).backgroundColor;
    const ticks = [...document.querySelectorAll('#chart text')].map((t) => t.textContent);
    const paths = [...document.querySelectorAll('#chart path')].map((p) => ({
      stroke: p.getAttribute('stroke'), width: p.getAttribute('stroke-width'), dash: p.getAttribute('stroke-dasharray')
    }));
    const avgLine = [...document.querySelectorAll('#chart line')].find((l) => l.getAttribute('stroke-dasharray'));
    const metricIds = ['mSizeValue','mSizeUnit','mDurationValue','mMaxValue','mMinValue','mAvgValue'];
    const subIds = ['mSizeSub','mMaxSub','mMinSub','mAvgSub'];
    return {
      title: document.title,
      generatedAt: document.getElementById('generatedAt').textContent,
      footMeta: document.getElementById('footMeta').textContent,
      metrics: metricIds.map((id) => document.getElementById(id).textContent),
      subs: subIds.map((id) => document.getElementById(id).textContent),
      chartTag: document.getElementById('chartStreamTag').textContent,
      chartAria: document.getElementById('chart').getAttribute('aria-label'),
      xTicks: ticks.filter((t) => /^\\d\\d:\\d\\d:\\d\\d$/.test(t)),
      yTicks: ticks.filter((t) => /^\\d+(\\.\\d+)?$/.test(t)),
      paths,
      avgLine: avgLine ? { stroke: avgLine.getAttribute('stroke'), width: avgLine.getAttribute('stroke-width'), dash: avgLine.getAttribute('stroke-dasharray'), x1: avgLine.getAttribute('x1'), x2: avgLine.getAttribute('x2'), y1: avgLine.getAttribute('y1'), y2: avgLine.getAttribute('y2') } : null,
      avgLabel: document.querySelector('#chart .avg-label') ? document.querySelector('#chart .avg-label').textContent : null,
      readout: document.getElementById('rangeReadout').textContent,
      legend: document.querySelector('.legend').innerText,
      tabCount: document.querySelectorAll('.stream-tab').length,
      tabTexts: [...document.querySelectorAll('.stream-tab')].map((t) => t.innerText.replace(/\\n/g, ' | ')),
      backgrounds: {
        html: getComputedStyle(document.documentElement).backgroundColor,
        body: bgOf('body'), topbar: bgOf('.topbar'), fileHead: bgOf('.file-head'), chip: bgOf('.chip'),
        tabSelected: bgOf(document.querySelector('.stream-tab[aria-selected="true"]') ? '.stream-tab[aria-selected="true"]' : '.stream-single'), metric: bgOf('.metric'), chartCard: bgOf('.chart-card'),
        chartWrap: bgOf('.chart-wrap'), plotSvg: getComputedStyle(document.getElementById('chart')).backgroundColor,
        noteCard: bgOf('.note-card'), zoomBtn: bgOf('.zoom-btn'), tooltip: bgOf('.chart-tooltip'), nav: getComputedStyle(document.getElementById('navigator')).backgroundColor
      },
      scroll: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight, cw: document.documentElement.clientWidth, ch: document.documentElement.clientHeight },
      chartBox: (() => { const r = document.getElementById('chart').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()
    };
  })()`);

  console.log('INITIAL ' + JSON.stringify(initial, null, 2));
  assert(initial.generatedAt && initial.generatedAt !== '—', 'generated time should be filled');
  assert(/^报告生成于 \d{4}-/.test(initial.footMeta), 'footer timestamp should be filled');
  assert(initial.metrics.every((v) => v && v !== '—'), 'all metric cards should be filled');
  assert(initial.paths.some((p) => p.stroke && p.width === '1' && !p.dash), 'bitrate polyline should use 1px stroke');
  assert(initial.avgLine && initial.avgLine.dash && initial.avgLine.stroke === '#171c1a' && initial.avgLine.y1 === initial.avgLine.y2, 'average dashed horizontal line missing');
  assert(initial.avgLabel && /^平均 /.test(initial.avgLabel), 'average label missing');
  assert(initial.xTicks.length >= 3 && initial.xTicks.every((t) => /^\d\d:\d\d:\d\d$/.test(t)), 'X ticks should be hh:mm:ss');
  assert(initial.yTicks.length >= 3, 'Y ticks missing');
  assert(initial.scroll.w <= initial.scroll.cw + 1, 'page should not overflow horizontally: ' + JSON.stringify(initial.scroll));
  for (const [name, bg] of Object.entries(initial.backgrounds)) {
    assert(bg !== 'rgb(255, 255, 255)', 'background of ' + name + ' must not be pure white, got ' + bg);
  }

  await fullShot(path.join(outDir, tag + '-full.png'));

  // ---------- hover tooltip ----------
  const hoverResult = await evaluate(`(() => {
    const el = document.getElementById('chart');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 1, clientX: r.left + r.width * 0.43, clientY: r.top + r.height * 0.45 }));
    const tip = document.getElementById('tooltip');
    return { text: tip.innerText, show: tip.classList.contains('show'), visibility: getComputedStyle(tip).visibility, bg: getComputedStyle(tip).backgroundColor, left: tip.style.left, top: tip.style.top, hoverMarks: document.querySelectorAll('#hoverLayer *').length };
  })()`);
  console.log('HOVER ' + JSON.stringify(hoverResult));
  assert(hoverResult.show && hoverResult.visibility === 'visible' && /Kbps/.test(hoverResult.text), 'tooltip should appear on hover');
  assert(hoverResult.hoverMarks >= 2, 'hover crosshair/marker missing');
  await wait(200);
  await viewShot(path.join(outDir, tag + '-hover.png'));

  // ---------- wheel zoom ----------
  const afterWheel = await evaluate(`(() => {
    const el = document.getElementById('chart');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -520, clientX: r.left + r.width * 0.43, clientY: r.top + r.height * 0.45 }));
    return {
      readout: document.getElementById('rangeReadout').textContent,
      zoomInDisabled: document.getElementById('zoomIn').disabled,
      zoomOutDisabled: document.getElementById('zoomOut').disabled,
      resetDisabled: document.getElementById('zoomReset').disabled,
      xTicks: [...document.querySelectorAll('#chart text')].map((t) => t.textContent).filter((t) => /^\\d\\d:\\d\\d:\\d\\d$/.test(t)),
      canPan: document.getElementById('chart').classList.contains('can-pan'),
      tooltipShownAfterZoom: document.getElementById('tooltip').classList.contains('show')
    };
  })()`);
  console.log('AFTER_WHEEL ' + JSON.stringify(afterWheel));
  assert(/^显示范围/.test(afterWheel.readout), 'wheel up should zoom in');
  assert(afterWheel.zoomOutDisabled === false && afterWheel.resetDisabled === false && afterWheel.canPan, 'zoom controls should reflect zoomed state');
  assert(JSON.stringify(afterWheel.xTicks) !== JSON.stringify(initial.xTicks), 'X ticks should change after zoom');
  assert(afterWheel.tooltipShownAfterZoom === false, 'tooltip should hide on zoom');

  // hover again on zoomed view, then screenshot
  const zoomHover = await evaluate(`(() => {
    const el = document.getElementById('chart');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 1, clientX: r.left + r.width * 0.52, clientY: r.top + r.height * 0.42 }));
    const tip = document.getElementById('tooltip');
    return { show: tip.classList.contains('show'), text: tip.innerText, top: tip.style.top, left: tip.style.left };
  })()`);
  console.log('ZOOM_HOVER ' + JSON.stringify(zoomHover));
  assert(zoomHover.show, 'tooltip should work in zoomed view');
  await wait(200);
  await viewShot(path.join(outDir, tag + '-zoom.png'));

  // ---------- drag pan ----------
  const afterPan = await evaluate(`(() => {
    const el = document.getElementById('chart');
    const r = el.getBoundingClientRect();
    const y = r.top + r.height * 0.45;
    const x0 = r.left + r.width * 0.6;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 3, button: 0, buttons: 1, clientX: x0, clientY: y }));
    el.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 3, buttons: 1, clientX: x0 - 140, clientY: y }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 3, button: 0, clientX: x0 - 140, clientY: y }));
    return { readout: document.getElementById('rangeReadout').textContent, draggingClass: el.classList.contains('is-dragging') };
  })()`);
  console.log('AFTER_PAN ' + JSON.stringify(afterPan));
  assert(afterPan.readout !== afterWheel.readout, 'drag should pan the X range');
  assert(!afterPan.draggingClass, 'dragging class should be removed after pointerup');

  // ---------- reset via button ----------
  const afterReset = await evaluate(`(() => {
    document.getElementById('zoomReset').click();
    return {
      readout: document.getElementById('rangeReadout').textContent,
      zoomOutDisabled: document.getElementById('zoomOut').disabled,
      resetDisabled: document.getElementById('zoomReset').disabled,
      xTicks: [...document.querySelectorAll('#chart text')].map((t) => t.textContent).filter((t) => /^\\d\\d:\\d\\d:\\d\\d$/.test(t))
    };
  })()`);
  console.log('AFTER_RESET ' + JSON.stringify(afterReset));
  assert(/完整范围/.test(afterReset.readout) && afterReset.zoomOutDisabled && afterReset.resetDisabled, 'reset should restore the full range');
  assert(JSON.stringify(afterReset.xTicks) === JSON.stringify(initial.xTicks), 'X ticks should be restored after reset');

  // ---------- navigator brush zoom ----------
  const afterNav = await evaluate(`(() => {
    const nav = document.getElementById('navigator');
    const r = nav.getBoundingClientRect();
    const y = r.top + r.height / 2;
    const x0 = r.left + r.width - 15;
    const x1 = r.left + r.width * 0.52;
    nav.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 5, button: 0, buttons: 1, clientX: x0, clientY: y }));
    nav.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 5, buttons: 1, clientX: x1, clientY: y }));
    nav.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 5, button: 0, clientX: x1, clientY: y }));
    return { readout: document.getElementById('rangeReadout').textContent };
  })()`);
  console.log('AFTER_NAV ' + JSON.stringify(afterNav));
  assert(/^显示范围/.test(afterNav.readout), 'dragging navigator right handle should select a sub range');
  await wait(200);
  await viewShot(path.join(outDir, tag + '-navzoom.png'));

  // move the selected window
  const afterNavMove = await evaluate(`(() => {
    const nav = document.getElementById('navigator');
    const r = nav.getBoundingClientRect();
    const y = r.top + r.height / 2;
    const x0 = r.left + r.width * 0.25;
    const x1 = r.left + r.width * 0.37;
    nav.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 6, button: 0, buttons: 1, clientX: x0, clientY: y }));
    nav.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, pointerId: 6, buttons: 1, clientX: x1, clientY: y }));
    nav.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 6, button: 0, clientX: x1, clientY: y }));
    return { readout: document.getElementById('rangeReadout').textContent };
  })()`);
  console.log('AFTER_NAV_MOVE ' + JSON.stringify(afterNavMove));
  assert(afterNavMove.readout !== afterNav.readout, 'dragging navigator window should move the view');

  // double click resets
  const afterDbl = await evaluate(`(() => {
    const el = document.getElementById('chart');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    return { readout: document.getElementById('rangeReadout').textContent };
  })()`);
  console.log('AFTER_DBLCLICK ' + JSON.stringify(afterDbl));
  assert(/完整范围/.test(afterDbl.readout), 'double click should reset zoom');

  // ---------- stream tabs ----------
  if (initial.tabCount > 1) {
    const before = initial.metrics[initial.metrics.length - 1];
    const swapped = await evaluate(`(() => {
      document.getElementById('tab-1').click();
      const after = {
        avg: document.getElementById('mAvgValue').textContent,
        max: document.getElementById('mMaxValue').textContent,
        min: document.getElementById('mMinValue').textContent,
        tag: document.getElementById('chartStreamTag').textContent,
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
        selected: document.querySelector('.stream-tab[aria-selected="true"]').innerText.replace(/\\n/g, ' | '),
        readout: document.getElementById('rangeReadout').textContent,
        lineStroke: [...document.querySelectorAll('#chart path')].map((p) => p.getAttribute('stroke')).filter(Boolean)[0],
        tabAriaSelected: [...document.querySelectorAll('.stream-tab')].map((t) => t.getAttribute('aria-selected')),
        metricsBump: [...document.querySelectorAll('.metric')].every((m) => m.classList.contains('bump'))
      };
      return { before: ${JSON.stringify(before)}, after };
    })()`);
    console.log('TAB_SWITCH ' + JSON.stringify(swapped));
    assert(swapped.after.avg !== swapped.before, 'switching tab should change average bitrate metric');
    assert(swapped.after.accent === '#b5502a', 'audio stream accent should be rust');
    assert(swapped.after.lineStroke === '#b5502a', 'audio chart line should use audio accent');
    assert(/完整范围/.test(swapped.after.readout), 'switching stream should reset zoom');
    assert(swapped.after.metricsBump, 'metric swap animation class should be applied');
    await wait(500);
    await fullShot(path.join(outDir, tag + '-tab2-full.png'));

    const afterKey = await evaluate(`(() => {
      const tab = document.getElementById('tab-1');
      tab.focus();
      tab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
      return {
        avg: document.getElementById('mAvgValue').textContent,
        selected: document.querySelector('.stream-tab[aria-selected="true"]').innerText.replace(/\\n/g, ' | '),
        readout: document.getElementById('rangeReadout').textContent
      };
    })()`);
    console.log('TAB_KEY ' + JSON.stringify(afterKey));
    assert(afterKey.avg === before, 'ArrowLeft should switch back to the first stream');
    assert(/完整范围/.test(afterKey.readout), 'keyboard tab switch should reset zoom');
  }

  // ---------- keyboard / wheel boundary: zoom out at full range does nothing ----------
  const boundary = await evaluate(`(() => {
    const el = document.getElementById('chart');
    const r = el.getBoundingClientRect();
    const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 400, clientX: r.left + r.width * 0.5, clientY: r.top + r.height * 0.5 });
    el.dispatchEvent(ev);
    return { readout: document.getElementById('rangeReadout').textContent, prevented: ev.defaultPrevented };
  })()`);
  console.log('WHEEL_OUT_AT_FULL ' + JSON.stringify(boundary));
  assert(/完整范围/.test(boundary.readout) && boundary.prevented === false, 'wheel out at full range should be a no-op and not block page scrolling');

  await wait(200);
  assert(errors.length === 0, 'renderer errors: ' + errors.join(' | '));
  console.log('VERIFY_OK ' + tag);
  win.destroy();
  app.exit(0);
}

app.whenReady().then(main).catch((error) => {
  console.error(error.stack || error.message);
  app.exit(1);
});
