(() => {
  'use strict';

  const api = window.api || {
    getInfo: async () => ({ ffprobe: { ok: false, error: '请在桌面应用中运行。' } }),
    pickFiles: async () => [],
    analyze: async () => [],
    openPath: async () => '请在桌面应用中运行。',
    showItemInFolder: async () => false,
    onProgress: () => () => {},
    onOpenFiles: () => () => {},
  };

  const COLORS = { video: '#0b5d55', audio: '#b5502a' };
  const ICON_TEXT = { active: '', done: '✓', skipped: '–', error: '!', pending: '·' };
  const $ = (id) => document.getElementById(id);

  const els = {
    main: $('main'),
    viewHome: $('viewHome'),
    viewProgress: $('viewProgress'),
    viewResult: $('viewResult'),
    envChip: $('envChip'),
    envText: $('envText'),
    dropzone: $('dropzone'),
    pickBtn: $('pickBtn'),
    autoOpen: $('autoOpen'),
    progFileName: $('progFileName'),
    progFileMeta: $('progFileMeta'),
    pulseBars: $('pulseBars'),
    liveSteps: $('liveSteps'),
    resultTitle: $('resultTitle'),
    resultSub: $('resultSub'),
    resultList: $('resultList'),
    againBtn: $('againBtn'),
    dropOverlay: $('dropOverlay'),
    toast: $('toast'),
  };

  const state = {
    busy: false,
    steps: new Map(),
    dragDepth: 0,
    toastTimer: 0,
  };

  const basename = (p) => {
    const parts = String(p || '').split(/[\\/]/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : String(p || '');
  };

  const makeEl = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  };

  function toast(message, duration = 3200) {
    els.toast.textContent = message;
    els.toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => els.toast.classList.remove('show'), duration);
  }

  function showView(name) {
    els.viewHome.hidden = name !== 'home';
    els.viewProgress.hidden = name !== 'progress';
    els.viewResult.hidden = name !== 'result';
    els.main.scrollTop = 0;
  }

  /* ---------- decorations ---------- */
  function buildPulse() {
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < 56; i += 1) {
      const wrap = makeEl('span', 'pulse-bar');
      const bar = document.createElement('i');
      const wave = Math.abs(Math.sin(i * 0.57 + 0.4)) * 46 + Math.abs(Math.sin(i * 0.19 + 1.1)) * 26 + 12;
      bar.style.setProperty('--h', Math.min(96, Math.round(wave)) + '%');
      bar.style.setProperty('--d', '-' + ((i * 67) % 1000) + 'ms');
      wrap.appendChild(bar);
      fragment.appendChild(wrap);
    }
    els.pulseBars.appendChild(fragment);
  }

  function updateEnvironment() {
    api
      .getInfo()
      .then((info) => {
        const probe = info && info.ffprobe;
        if (probe && probe.ok) {
          const version = String(probe.version || '');
          const short = version.length > 0 && version.length <= 16 ? ' ' + version : '';
          els.envChip.dataset.state = 'ok';
          els.envText.textContent = 'ffprobe' + short + ' 已就绪';
          els.envChip.title = 'ffprobe ' + version;
        } else {
          els.envChip.dataset.state = 'error';
          els.envText.textContent = '未检测到 ffprobe';
          els.envChip.title = (probe && probe.error) || '请确认 ffmpeg 已加入环境变量 PATH';
        }
      })
      .catch(() => {
        els.envChip.dataset.state = 'error';
        els.envText.textContent = '环境检查失败';
      });
  }

  /* ---------- drag overlay ---------- */
  const hasFiles = (event) => {
    const types = event.dataTransfer && event.dataTransfer.types;
    if (!types) return false;
    for (let i = 0; i < types.length; i += 1) {
      if (types[i] === 'Files') return true;
    }
    return false;
  };

  function hideOverlay() {
    state.dragDepth = 0;
    els.dropOverlay.classList.remove('show');
  }

  function wireDragAndDrop() {
    window.addEventListener('dragenter', (event) => {
      if (!hasFiles(event)) return;
      state.dragDepth += 1;
      els.dropOverlay.classList.add('show');
    });
    window.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) {
        try { event.dataTransfer.dropEffect = 'copy'; } catch (e) { /* ignore */ }
      }
    });
    window.addEventListener('dragleave', (event) => {
      if (!hasFiles(event)) return;
      if (event.relatedTarget === null) {
        hideOverlay();
        return;
      }
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) els.dropOverlay.classList.remove('show');
    });
    window.addEventListener('drop', () => hideOverlay());
    window.addEventListener('dragend', hideOverlay);
    window.addEventListener('blur', hideOverlay);

    // Paths resolved by the preload script arrive here. Never trust/execute arbitrary messages.
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || data.source !== 'bitrate-analyzer' || data.type !== 'files-dropped') return;
      hideOverlay();
      const paths = Array.isArray(data.paths) ? data.paths : [];
      if (!paths.length) {
        toast('没有检测到可分析的文件，请拖入视频或音频文件');
        return;
      }
      handleFiles(paths);
    });
  }

  /* ---------- progress ---------- */
  function upsertStep(step) {
    if (!step || !step.id) return;
    let row = state.steps.get(step.id);
    if (!row) {
      row = makeEl('li', 'live-step');
      row.dataset.state = 'pending';
      row.innerHTML =
        '<span class="ls-ico" aria-hidden="true"></span>' +
        '<div class="ls-body"><div class="ls-label"></div><div class="ls-detail"></div></div>';
      state.steps.set(step.id, row);
      els.liveSteps.appendChild(row);
    }
    const stepState = step.state || 'pending';
    row.dataset.state = stepState;
    const icon = row.querySelector('.ls-ico');
    if (icon) icon.textContent = ICON_TEXT[stepState] !== undefined ? ICON_TEXT[stepState] : '';
    const label = row.querySelector('.ls-label');
    if (label) label.textContent = step.label || '';
    const detail = row.querySelector('.ls-detail');
    if (detail) detail.textContent = step.detail || '';
  }

  function onProgressPayload(payload) {
    if (!state.busy || !payload) return;
    if (payload.kind === 'file-start') {
      els.liveSteps.textContent = '';
      state.steps.clear();
      els.progFileName.textContent = basename(payload.file);
      els.progFileMeta.textContent =
        payload.total > 1 ? `第 ${payload.index + 1} / ${payload.total} 个文件 · 正在读取媒体信息…` : '正在读取媒体信息…';
      return;
    }
    if (payload.kind === 'step' && payload.step) {
      if (payload.step.id === 'probe' && payload.step.state === 'done') {
        els.progFileMeta.textContent =
          (payload.total > 1 ? `第 ${payload.index + 1} / ${payload.total} 个文件 · ` : '') + (payload.step.detail || '');
      }
      upsertStep(payload.step);
    }
  }

  /* ---------- results ---------- */
  function addMetric(container, label, value, unit, dotColor) {
    const box = makeEl('div', 'rc-metric');
    const key = makeEl('div', 'k');
    if (dotColor) {
      const dot = document.createElement('i');
      dot.style.background = dotColor;
      key.appendChild(dot);
    }
    key.appendChild(document.createTextNode(label));
    const val = makeEl('div', 'v', value);
    if (unit) val.appendChild(makeEl('small', null, unit));
    box.appendChild(key);
    box.appendChild(val);
    container.appendChild(box);
  }

  function checkIcon() {
    const span = makeEl('span', 'rc-ok');
    span.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">' +
      '<path d="M2.4 6.3 4.9 8.7 9.6 3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return span;
  }

  function buildSuccessCard(result) {
    const summary = result.summary;
    const card = makeEl('article', 'result-card');

    const head = makeEl('div', 'rc-head');
    const title = makeEl('div', 'rc-title');
    const fileRow = makeEl('div', 'rc-file');
    fileRow.appendChild(checkIcon());
    fileRow.appendChild(makeEl('h3', null, summary.name));
    fileRow.appendChild(makeEl('span', 'rc-badge', summary.container || 'MEDIA'));
    const pathRow = makeEl('div', 'rc-path');
    pathRow.appendChild(makeEl('span', null, '报告已写入'));
    pathRow.appendChild(document.createTextNode(result.outputPath));
    title.appendChild(fileRow);
    title.appendChild(pathRow);

    const actions = makeEl('div', 'rc-actions');
    const openBtn = makeEl('button', 'btn btn-primary btn-sm', '打开分析报告');
    openBtn.type = 'button';
    openBtn.dataset.action = 'open';
    openBtn.dataset.path = result.outputPath;
    const arrow = makeEl('span', 'btn-arrow', '↗');
    arrow.setAttribute('aria-hidden', 'true');
    openBtn.appendChild(arrow);
    const folderBtn = makeEl('button', 'btn btn-ghost btn-sm', '打开所在文件夹');
    folderBtn.type = 'button';
    folderBtn.dataset.action = 'folder';
    folderBtn.dataset.path = result.outputPath;
    actions.appendChild(openBtn);
    actions.appendChild(folderBtn);

    head.appendChild(title);
    head.appendChild(actions);
    card.appendChild(head);

    const metrics = makeEl('div', 'rc-metrics');
    addMetric(metrics, '文件大小', summary.sizeValue, summary.sizeUnit);
    addMetric(metrics, '时长', summary.durationText, '');
    addMetric(metrics, '文件总码率', summary.overallBitrateText, 'Kbps');
    (summary.streams || []).forEach((stream) => {
      addMetric(metrics, stream.label + '均值', stream.averageText, 'Kbps', COLORS[stream.type] || COLORS.video);
    });
    card.appendChild(metrics);

    if (Array.isArray(summary.warnings) && summary.warnings.length) {
      card.appendChild(makeEl('p', 'rc-error-msg', '提示：' + summary.warnings.join('；')));
    }

    const foot = makeEl('div', 'rc-foot');
    const seconds = Math.max(0.1, (Number(result.elapsedMs) || 0) / 1000);
    const details = (summary.streams || [])
      .map((s) => `${s.label} ${s.points} 个采样点 / 窗口 ${Number(Number(s.bucketSeconds).toFixed(3))} 秒`)
      .join(' · ');
    foot.appendChild(makeEl('span', null, `分析耗时 ${seconds.toFixed(1)} 秒 · ${details}`));
    foot.appendChild(makeEl('code', null, result.reportName));
    card.appendChild(foot);
    return card;
  }

  function buildErrorCard(result) {
    const card = makeEl('article', 'result-card is-error');
    const head = makeEl('div', 'rc-head');
    const title = makeEl('div', 'rc-title');
    const fileRow = makeEl('div', 'rc-file');
    const badge = makeEl('span', 'rc-ok', '!');
    badge.setAttribute('aria-hidden', 'true');
    fileRow.appendChild(badge);
    fileRow.appendChild(makeEl('h3', null, basename(result.inputPath)));
    fileRow.appendChild(makeEl('span', 'rc-badge', '未分析'));
    const pathRow = makeEl('div', 'rc-path');
    pathRow.appendChild(makeEl('span', null, '输入文件'));
    pathRow.appendChild(document.createTextNode(result.inputPath));
    title.appendChild(fileRow);
    title.appendChild(pathRow);
    head.appendChild(title);

    const actions = makeEl('div', 'rc-actions');
    const retryBtn = makeEl('button', 'btn btn-ghost btn-sm', '重试');
    retryBtn.type = 'button';
    retryBtn.dataset.action = 'retry';
    retryBtn.dataset.path = result.inputPath;
    actions.appendChild(retryBtn);
    head.appendChild(actions);
    card.appendChild(head);

    const message = result.error && result.error.message ? result.error.message : '分析失败，请稍后重试。';
    card.appendChild(makeEl('p', 'rc-error-msg', message));
    return card;
  }

  function renderResults(results) {
    const okCount = results.filter((r) => r.ok).length;
    const failCount = results.length - okCount;
    if (failCount === 0) {
      $('resultKicker').textContent = 'ANALYSIS COMPLETE';
      els.resultTitle.textContent = '分析完成';
      els.resultSub.textContent =
        results.length > 1 ? `${okCount} 份报告已分别写入各自源文件所在目录。` : '报告已写入源文件所在目录，点击下方按钮即可打开。';
    } else if (okCount > 0) {
      $('resultKicker').textContent = 'PARTIAL RESULT';
      els.resultTitle.textContent = '部分文件分析完成';
      els.resultSub.textContent = `${okCount} 个成功，${failCount} 个失败。失败原因见下方卡片。`;
    } else {
      $('resultKicker').textContent = 'ANALYSIS FAILED';
      els.resultTitle.textContent = '分析未完成';
      els.resultSub.textContent = '没有生成报告，请查看失败原因后重试。';
    }
    els.resultList.textContent = '';
    const fragment = document.createDocumentFragment();
    results.forEach((result) => {
      fragment.appendChild(result.ok ? buildSuccessCard(result) : buildErrorCard(result));
    });
    els.resultList.appendChild(fragment);
  }

  /* ---------- main flow ---------- */
  async function handleFiles(rawPaths) {
    if (state.busy) {
      toast('正在分析中，请稍候…');
      return;
    }
    const paths = (Array.isArray(rawPaths) ? rawPaths : []).filter((p) => typeof p === 'string' && p.trim());
    if (!paths.length) {
      toast('没有检测到文件，请拖入视频或音频文件');
      return;
    }

    state.busy = true;
    state.steps.clear();
    els.liveSteps.textContent = '';
    els.resultList.textContent = '';
    els.progFileName.textContent = paths.length > 1 ? `${basename(paths[0])} 等 ${paths.length} 个文件` : basename(paths[0]);
    els.progFileMeta.textContent = paths.length > 1 ? `共 ${paths.length} 个文件，将依次分析` : '正在读取媒体信息…';
    upsertStep({
      id: 'prepare',
      label: '准备分析',
      state: 'active',
      detail: paths.length > 1 ? `队列中有 ${paths.length} 个文件` : basename(paths[0]),
    });
    showView('progress');

    let results;
    try {
      results = await api.analyze(paths);
      if (!Array.isArray(results)) results = [];
    } catch (error) {
      results = paths.map((p) => ({
        ok: false,
        inputPath: p,
        error: { message: (error && error.message) || '分析过程出现异常，请重试。' },
      }));
    }

    state.busy = false;
    if (!results.length) {
      results = paths.map((p) => ({ ok: false, inputPath: p, error: { message: '没有返回分析结果。' } }));
    }
    renderResults(results);
    showView('result');

    if (els.autoOpen.checked) {
      for (const result of results) {
        if (!result.ok) continue;
        try {
          const error = await api.openPath(result.outputPath);
          if (error) toast('报告已生成，但自动打开失败：' + error);
        } catch (error) {
          toast('报告已生成，但自动打开失败。');
        }
      }
    }
  }

  async function pickFiles() {
    if (state.busy) {
      toast('正在分析中，请稍候…');
      return;
    }
    try {
      const paths = await api.pickFiles();
      if (Array.isArray(paths) && paths.length) handleFiles(paths);
    } catch (error) {
      toast('无法打开文件选择窗口，请重试。');
    }
  }

  function wireUi() {
    els.pickBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      pickFiles();
    });

    els.dropzone.addEventListener('click', (event) => {
      if (event.target.closest('#pickBtn, .check, input')) return;
      pickFiles();
    });

    els.dropzone.addEventListener('keydown', (event) => {
      if (event.target !== els.dropzone) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pickFiles();
      }
    });

    window.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && String(event.key).toLowerCase() === 'o') {
        event.preventDefault();
        if (state.busy) toast('正在分析中，请稍候…');
        else pickFiles();
      }
    });

    els.againBtn.addEventListener('click', () => {
      if (state.busy) return;
      showView('home');
      els.dropzone.focus({ preventScroll: true });
    });

    els.resultList.addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      const action = button.dataset.action;
      const targetPath = button.dataset.path;
      if (!targetPath) return;
      if (action === 'open') {
        const error = await api.openPath(targetPath);
        if (error) toast('无法打开报告：' + error);
      } else if (action === 'folder') {
        const ok = await api.showItemInFolder(targetPath);
        if (!ok) toast('无法在文件夹中定位该报告。');
      } else if (action === 'retry') {
        handleFiles([targetPath]);
      }
    });

    try {
      const stored = window.localStorage.getItem('bitrateLens.autoOpen');
      if (stored === '0') els.autoOpen.checked = false;
    } catch (e) {
      /* localStorage may be unavailable on some file:// setups */
    }
    els.autoOpen.addEventListener('change', () => {
      try {
        window.localStorage.setItem('bitrateLens.autoOpen', els.autoOpen.checked ? '1' : '0');
      } catch (e) {
        /* ignore */
      }
    });
  }

  function init() {
    buildPulse();
    wireUi();
    wireDragAndDrop();
    api.onProgress(onProgressPayload);
    api.onOpenFiles((paths) => {
      if (Array.isArray(paths) && paths.length) handleFiles(paths);
    });
    updateEnvironment();
    showView('home');
  }

  init();
})();
