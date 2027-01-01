'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';
const MAX_BUFFER = 1024 * 1024 * 1024; // 1 GiB, enough for very long media's packet JSON
const TARGET_POINTS = 720;

const CODEC_LABELS = {
  h264: 'H.264',
  hevc: 'H.265 / HEVC',
  h265: 'H.265 / HEVC',
  vp8: 'VP8',
  vp9: 'VP9',
  av1: 'AV1',
  mpeg1video: 'MPEG-1',
  mpeg2video: 'MPEG-2',
  mpeg4: 'MPEG-4',
  msmpeg4v3: 'MS MPEG-4 v3',
  wmv3: 'WMV9',
  vc1: 'VC-1',
  theora: 'Theora',
  prores: 'ProRes',
  mjpeg: 'Motion JPEG',
  aac: 'AAC',
  mp3: 'MP3',
  mp2: 'MP2',
  opus: 'Opus',
  vorbis: 'Vorbis',
  flac: 'FLAC',
  alac: 'ALAC',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  dts: 'DTS',
  truehd: 'TrueHD',
  pcm_s16le: 'PCM 16-bit',
  pcm_s24le: 'PCM 24-bit',
  pcm_s32le: 'PCM 32-bit',
  pcm_f32le: 'PCM 32-bit float',
  pcm_u8: 'PCM 8-bit',
  pcm_alaw: 'PCM A-law',
  pcm_mulaw: 'PCM μ-law',
  adpcm_ima_wav: 'ADPCM',
  wmav2: 'WMA',
};

class AnalysisError extends Error {
  constructor(message, code = 'ANALYSIS_FAILED') {
    super(message);
    this.name = 'AnalysisError';
    this.code = code;
  }
}

function runFfprobe(args, { maxBuffer = MAX_BUFFER } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      FFPROBE,
      args,
      { encoding: 'utf8', maxBuffer, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(stdout);
          return;
        }
        if (error.code === 'ENOENT') {
          reject(
            new AnalysisError(
              '未找到 ffprobe。请确认已安装 ffmpeg 并将其 bin 目录加入环境变量 PATH，然后重新启动应用。',
              'FFPROBE_NOT_FOUND'
            )
          );
          return;
        }
        const stderrText = String(stderr || '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' ');
        const message = stderrText || error.message || 'ffprobe 执行失败';
        const unsupported = /invalid data found|moov atom not found|end of file|could not find codec parameters/i.test(message);
        reject(
          new AnalysisError(
            unsupported ? `无法解析该文件，可能不是有效的媒体文件，或文件已损坏。（${message}）` : `ffprobe 执行失败：${message}`,
            unsupported ? 'UNSUPPORTED_MEDIA' : 'FFPROBE_FAILED'
          )
        );
      }
    );
  });
}

function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new AnalysisError(`${what}返回了无法解析的内容。`, 'BAD_FFPROBE_OUTPUT');
  }
}

async function checkEnvironment() {
  try {
    const stdout = await runFfprobe(['-version'], { maxBuffer: 8 * 1024 * 1024 });
    const firstLine = String(stdout).split(/\r?\n/)[0] || '';
    const match = firstLine.match(/ffprobe version\s+(\S+)/i);
    return { ok: true, version: match ? match[1] : firstLine.trim() };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

function positive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatClock(seconds, { withFraction = false } = {}) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalWhole = Math.floor(safe + 1e-7);
  const h = Math.floor(totalWhole / 3600);
  const m = Math.floor((totalWhole % 3600) / 60);
  const s = totalWhole % 60;
  let text = `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  if (withFraction) {
    const tenth = Math.floor((safe - totalWhole) * 10 + 1e-6);
    if (tenth > 0) text += `.${tenth}`;
  }
  return text;
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return { value: String(n), unit: 'B', text: `${n} B` };
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  const fixed = value.toFixed(digits);
  return {
    value: fixed,
    unit: units[unitIndex],
    text: `${fixed} ${units[unitIndex]}`,
  };
}

/** Bitrate in Kbps (1 Kbps = 1000 bit/s). */
function formatKbps(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.000';
  if (n >= 100) return n.toFixed(1);
  if (n >= 10) return n.toFixed(2);
  return n.toFixed(3);
}

function formatSecondsShort(seconds) {
  const n = Number(seconds) || 0;
  if (n >= 60 && Math.abs(n / 60 - Math.round(n / 60)) < 1e-9) return `${Math.round(n / 60)} 分钟`;
  if (n >= 1 && Math.abs(n - Math.round(n)) < 1e-9) return `${Math.round(n)} 秒`;
  if (n < 1) return `${Number(n.toFixed(3))} 秒`;
  return `${Number(n.toFixed(2))} 秒`;
}

function formatDateTime(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(
    date.getMinutes()
  )}:${pad2(date.getSeconds())}`;
}

function formatRational(value) {
  if (!value || typeof value !== 'string') return 0;
  const [num, den] = value.split('/').map(Number);
  if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return 0;
  return num / den;
}

function formatFps(fps) {
  if (!Number.isFinite(fps) || fps <= 0) return '';
  if (Math.abs(fps - Math.round(fps)) < 0.005) return `${Math.round(fps)} fps`;
  return `${fps.toFixed(2)} fps`;
}

function codecLabelOf(name) {
  if (!name) return '未知编码';
  return CODEC_LABELS[name] || String(name).toUpperCase();
}

function profileLabelOf(profile) {
  if (!profile) return '';
  const p = String(profile);
  const map = {
    'Constrained Baseline': 'Constrained Baseline',
    High: 'High',
    Main: 'Main',
    'High 10': 'High 10',
    'High 4:2:2': 'High 4:2:2',
    'High 4:4:4 Predictive': 'High 4:4:4',
    LC: 'LC',
    'HE-AAC': 'HE-AAC',
    'HE-AACv2': 'HE-AACv2',
  };
  return map[p] || p;
}

function channelTextOf(stream) {
  const channels = Number(stream.channels) || 0;
  const layout = String(stream.channel_layout || '').trim();
  if (channels === 1 || layout === 'mono') return '单声道';
  if (channels === 2 || layout === 'stereo') return '立体声';
  if (layout) return `${layout} 声道`;
  return channels > 0 ? `${channels} 声道` : '';
}

function describeVideoStream(stream) {
  const codec = codecLabelOf(stream.codec_name);
  const width = Number(stream.width) || 0;
  const height = Number(stream.height) || 0;
  const fps = formatRational(stream.avg_frame_rate) || formatRational(stream.r_frame_rate);
  const fpsText = formatFps(fps);
  const parts = [codec];
  if (width && height) parts.push(`${width} × ${height}`);
  if (fpsText) parts.push(fpsText);
  return {
    type: 'video',
    tabLabel: '视频流',
    streamIndex: stream.index,
    codec,
    codecRaw: stream.codec_name || '',
    profile: profileLabelOf(stream.profile),
    width,
    height,
    fps: Math.round(fps * 1000) / 1000,
    fpsText,
    pixFmt: stream.pix_fmt || '',
    summary: parts.join(' · '),
    shortMeta: [codec, height ? `${height}p` : ''].filter(Boolean).join(' · '),
  };
}

function describeAudioStream(stream) {
  const codec = codecLabelOf(stream.codec_name);
  const sampleRate = Number(stream.sample_rate) || 0;
  const channels = Number(stream.channels) || 0;
  const channelText = channelTextOf(stream);
  const rateText = sampleRate ? `${(sampleRate / 1000).toFixed(sampleRate % 1000 === 0 ? 0 : 1)} kHz` : '';
  const parts = [codec];
  if (rateText) parts.push(rateText);
  if (channelText) parts.push(channelText);
  return {
    type: 'audio',
    tabLabel: '音频流',
    streamIndex: stream.index,
    codec,
    codecRaw: stream.codec_name || '',
    profile: profileLabelOf(stream.profile),
    sampleRate,
    channels,
    channelLayout: stream.channel_layout || '',
    channelText,
    bitRateDeclared: positive(stream.bit_rate),
    summary: parts.join(' · '),
    shortMeta: [codec, rateText].filter(Boolean).join(' · '),
  };
}

function chooseBucket(span, targetPoints = TARGET_POINTS) {
  const raw = span / targetPoints;
  const nice = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600];
  for (const step of nice) {
    if (step >= raw) return step;
  }
  return Math.ceil(raw / 600) * 600;
}

/**
 * Turn per-packet sizes into a fixed-cadence bitrate series.
 * Packets are assigned to the window containing their presentation timestamp;
 * a window's bitrate = bytes in window * 8 / actual window seconds / 1e6.
 */
function computeSeries(packets, stream, format, targetPoints = TARGET_POINTS) {
  const items = [];
  for (const packet of packets) {
    const size = Number(packet.size);
    if (!Number.isFinite(size) || size <= 0) continue;
    let t = Number(packet.pts_time);
    if (!Number.isFinite(t)) t = Number(packet.dts_time);
    let dur = Number(packet.duration_time);
    if (!Number.isFinite(dur) || dur < 0) dur = 0;
    items.push({ t: Number.isFinite(t) ? t : null, size, dur });
  }
  if (!items.length) return null;

  const declared = positive(stream.duration);
  const validTimes = items.filter((it) => it.t !== null);
  const useIndexFallback = validTimes.length / items.length < 0.8;

  let span;
  if (useIndexFallback) {
    span = declared || positive(format.duration) || Math.max(0.5, items.length * 0.02);
    const step = span / items.length;
    items.forEach((it, i) => {
      it.rel = i * step;
      it.end = (i + 1) * step;
      it.durUsed = step;
    });
  } else {
    const minT = validTimes.reduce((min, it) => (it.t < min ? it.t : min), Infinity);
    const positiveDurs = items.filter((it) => it.dur > 0).map((it) => it.dur).sort((a, b) => a - b);
    const typicalDur = positiveDurs.length ? positiveDurs[Math.floor(positiveDurs.length / 2)] : 0.001;
    let packetEnd = 0;
    for (const it of items) {
      if (it.t === null) it.t = minT;
      it.rel = Math.max(0, it.t - minT);
      const d = it.dur > 0 ? it.dur : typicalDur;
      it.durUsed = d;
      packetEnd = Math.max(packetEnd, it.rel + d);
    }
    const packetSpan = Math.max(packetEnd, 0.001);
    span = packetSpan;
    if (declared > 0 && declared <= packetSpan * 1.02 + 0.5) {
      span = Math.max(declared, packetSpan);
    }
    if (declared > 0 && declared > packetSpan * 1.02 + 0.5) {
      // Container reports a much longer stream than its packets cover (or vice versa):
      // trust the packets so we do not invent a long tail of zero bitrate.
      span = packetSpan;
    }
  }

  const bucketSeconds = chooseBucket(span, targetPoints);
  let count = Math.max(1, Math.ceil(span / bucketSeconds - 1e-9));
  const sums = new Float64Array(count);
  let totalBytes = 0;
  // A packet's bytes belong to the time it actually occupies. Spread each packet across
  // every window it overlaps, in proportion to the overlap, instead of dropping the whole
  // packet into the window containing its timestamp. Without this, large PCM packets (or
  // any packet stream whose cadence does not line up with the bucket size) produce a
  // phantom sawtooth even for a perfectly constant bitrate.
  for (const it of items) {
    const d = it.durUsed > 0 ? it.durUsed : 0.001;
    const start = it.rel;
    const end = start + d;
    let idx = Math.floor(start / bucketSeconds);
    if (idx < 0) idx = 0;
    while (idx < count) {
      const bStart = idx * bucketSeconds;
      const bEnd = Math.min(span, (idx + 1) * bucketSeconds);
      if (bEnd <= start + 1e-12) {
        idx += 1;
        continue;
      }
      const overlap = Math.min(end, bEnd) - Math.max(start, bStart);
      if (overlap > 0) sums[idx] += it.size * (overlap / d);
      if (bEnd >= end - 1e-12) break;
      idx += 1;
    }
    totalBytes += it.size;
  }
  // A tiny trailing window contains just a packet or two and would show up as a fake
  // min/max spike. Fold it into the previous window when it covers less than half a bucket.
  if (count > 1) {
    const tailSpan = span - (count - 1) * bucketSeconds;
    if (tailSpan < bucketSeconds * 0.5) {
      sums[count - 2] += sums[count - 1];
      count -= 1;
    }
  }

  const values = new Array(count);
  let maxVal = -1;
  let maxIdx = 0;
  let minVal = Infinity;
  let minIdx = 0;
  let coveredSpan = 0;
  let weightedSum = 0;
  let weightedSq = 0;
  let nonZeroBuckets = 0;

  for (let i = 0; i < count; i += 1) {
    const windowSpan = Math.max(1e-6, Math.min(bucketSeconds, span - i * bucketSeconds));
    const kbps = (sums[i] * 8) / windowSpan / 1e3;
    values[i] = Math.round(kbps * 100) / 100;
    if (sums[i] > 0) {
      nonZeroBuckets += 1;
      coveredSpan += windowSpan;
      weightedSum += kbps * windowSpan;
      weightedSq += kbps * kbps * windowSpan;
      if (kbps > maxVal) {
        maxVal = kbps;
        maxIdx = i;
      }
      if (kbps < minVal) {
        minVal = kbps;
        minIdx = i;
      }
    }
  }

  if (nonZeroBuckets === 0) return null;

  const average = (totalBytes * 8) / span / 1e3;
  const variance = coveredSpan > 0 ? Math.max(0, weightedSq / coveredSpan - Math.pow(weightedSum / coveredSpan, 2)) : 0;
  const stdDev = Math.sqrt(variance);
  const centerOf = (index) => Math.min(span, (index + 0.5) * bucketSeconds);

  return {
    span: Math.round(span * 1000) / 1000,
    packetCount: items.length,
    bucketSeconds,
    values,
    totalBytes,
    metrics: {
      max: Math.round(maxVal * 100) / 100,
      maxIndex: maxIdx,
      maxAt: Math.round(centerOf(maxIdx) * 1000) / 1000,
      min: Math.round(minVal * 100) / 100,
      minIndex: minIdx,
      minAt: Math.round(centerOf(minIdx) * 1000) / 1000,
      average: Math.round(average * 100) / 100,
      stdDev: Math.round(stdDev * 100) / 100,
      peakRatio: average > 0 ? Math.round((maxVal / average) * 100) / 100 : 0,
      nonZeroBuckets,
    },
  };
}

async function readPackets(filePath, streamIndex) {
  const stdout = await runFfprobe([
    '-v',
    'error',
    '-select_streams',
    String(streamIndex),
    '-show_entries',
    'packet=pts_time,dts_time,duration_time,size',
    '-show_packets',
    '-of',
    'json',
    filePath,
  ]);
  const parsed = parseJson(stdout, '数据包列表');
  return Array.isArray(parsed.packets) ? parsed.packets : [];
}

function pickStreams(streams) {
  const video = streams.filter(
    (s) => s.codec_type === 'video' && !(s.disposition && Number(s.disposition.attached_pic) === 1)
  );
  const audio = streams.filter((s) => s.codec_type === 'audio');
  const defaultAudio = audio.find((s) => s.disposition && Number(s.disposition.default) === 1);
  const defaultVideo = video.find((s) => s.disposition && Number(s.disposition.default) === 1);
  return {
    video: defaultVideo || video[0] || null,
    audio: defaultAudio || audio[0] || null,
  };
}

function containerLabelOf(format, ext) {
  const cleanExt = String(ext || '').replace(/^\./, '').toUpperCase();
  if (cleanExt) return cleanExt;
  const first = String(format.format_name || '').split(',')[0];
  return first ? first.toUpperCase() : '未知容器';
}

async function analyzeFile(inputPath, options = {}) {
  const targetPoints = options.targetPoints || TARGET_POINTS;
  const emit = (event) => {
    if (typeof options.onProgress === 'function') {
      try {
        options.onProgress(event);
      } catch {
        /* progress listeners must never break analysis */
      }
    }
  };

  let resolved;
  try {
    resolved = path.resolve(inputPath);
  } catch {
    throw new AnalysisError('文件路径无效。', 'BAD_PATH');
  }

  let stat;
  try {
    stat = await fsp.stat(resolved);
  } catch {
    throw new AnalysisError('找不到输入文件，它可能已被移动或删除。', 'FILE_NOT_FOUND');
  }
  if (!stat.isFile()) {
    throw new AnalysisError('仅支持拖入单个媒体文件，不支持文件夹。', 'NOT_A_FILE');
  }

  emit({ id: 'probe', label: '读取媒体信息', state: 'active' });

  const probeRaw = await runFfprobe([
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    '-show_error',
    resolved,
  ]);
  const probe = parseJson(probeRaw, '媒体信息');
  if (probe.error && probe.error.string) {
    throw new AnalysisError(`无法解析该文件：${probe.error.string}`, 'UNSUPPORTED_MEDIA');
  }
  if (!probe.format || !Array.isArray(probe.streams)) {
    throw new AnalysisError('无法识别该文件，它可能不是有效的视频或音频。', 'UNSUPPORTED_MEDIA');
  }

  const format = probe.format;
  const selected = pickStreams(probe.streams);
  if (!selected.video && !selected.audio) {
    throw new AnalysisError('这个文件里没有可分析的视频流或音频流。', 'NO_MEDIA_STREAM');
  }

  const ext = path.extname(resolved);
  const containerLabel = containerLabelOf(format, ext);
  const formatDuration = positive(format.duration);
  const streamKinds = [selected.video ? '视频流' : null, selected.audio ? '音频流' : null].filter(Boolean);
  emit({
    id: 'probe',
    label: '读取媒体信息',
    state: 'done',
    detail: `${containerLabel} · ${streamKinds.join(' + ')}${formatDuration ? ` · ${formatClock(formatDuration)}` : ''}`,
  });

  const streams = [];
  const warnings = [];

  const tasks = [
    {
      key: 'video',
      stream: selected.video,
      labelOf: '视频流',
      describe: describeVideoStream,
    },
    {
      key: 'audio',
      stream: selected.audio,
      labelOf: '音频流',
      describe: describeAudioStream,
    },
  ];

  for (const task of tasks) {
    const stepId = `stream-${task.key}`;
    if (!task.stream) {
      emit({ id: stepId, label: task.labelOf, state: 'skipped', detail: `文件中没有${task.labelOf}` });
      continue;
    }

    const meta = task.describe(task.stream);
    emit({ id: stepId, label: `分析${task.labelOf}`, state: 'active', detail: meta.summary });

    try {
      const packets = await readPackets(resolved, task.stream.index);
      if (!packets.length) {
        throw new AnalysisError(`${task.labelOf}中没有可用的数据包。`, 'NO_PACKETS');
      }
      const series = computeSeries(packets, task.stream, format, targetPoints);
      if (!series) {
        throw new AnalysisError(`${task.labelOf}的数据包大小均为 0，无法统计码率。`, 'NO_PACKETS');
      }
      const streamData = {
        ...meta,
        ...series,
        declaredDuration: positive(task.stream.duration) || 0,
      };
      streams.push(streamData);
      emit({
        id: stepId,
        label: `分析${task.labelOf}`,
        state: 'done',
        detail: `${series.values.length} 个采样点 · 平均 ${formatKbps(series.metrics.average)} Kbps`,
      });
    } catch (error) {
      const message = error instanceof AnalysisError ? error.message : `分析${task.labelOf}失败：${error.message}`;
      warnings.push(message);
      emit({ id: stepId, label: `分析${task.labelOf}`, state: 'error', detail: message });
    }
  }

  if (!streams.length) {
    throw new AnalysisError(warnings[0] || '未能从文件中分析出任何码率数据。', 'NO_ANALYZED_STREAM');
  }

  const longestSpan = Math.max(...streams.map((s) => s.span));
  const duration = formatDuration || longestSpan;
  const sizeBytes = positive(format.size) || stat.size;
  const declaredOverall = positive(format.bit_rate);
  const overallBitrate = declaredOverall || (duration > 0 ? (sizeBytes * 8) / duration : 0);
  const sizeParts = formatBytes(sizeBytes);
  const generatedAt = new Date();
  const reportName = `${path.basename(resolved, ext) || path.basename(resolved)}.bitrate-report.html`;
  const outputPath = path.join(path.dirname(resolved), reportName);

  const streamSummaries = streams.map((stream) => ({
    type: stream.type,
    label: stream.tabLabel,
    codec: stream.codec,
    summary: stream.summary,
    shortMeta: stream.shortMeta,
    average: stream.metrics.average,
    averageText: formatKbps(stream.metrics.average),
    max: stream.metrics.max,
    maxText: formatKbps(stream.metrics.max),
    min: stream.metrics.min,
    minText: formatKbps(stream.metrics.min),
    peakRatio: stream.metrics.peakRatio,
    points: stream.values.length,
    bucketSeconds: stream.bucketSeconds,
    duration: stream.span,
    durationText: formatClock(stream.span),
  }));

  const data = {
    schema: 1,
    generatedAt: generatedAt.toISOString(),
    generatedAtText: formatDateTime(generatedAt),
    file: {
      name: path.basename(resolved),
      path: resolved,
      dir: path.dirname(resolved),
      ext,
      container: containerLabel,
      formatLongName: format.format_long_name || '',
      sizeBytes,
      sizeValue: sizeParts.value,
      sizeUnit: sizeParts.unit,
      sizeText: sizeParts.text,
      duration: Math.round(duration * 1000) / 1000,
      durationText: formatClock(duration),
      overallBitrate: Math.round(overallBitrate * 1000) / 1000,
      overallBitrateText: formatKbps(overallBitrate / 1e3),
      streamCount: probe.streams.filter((s) => s.codec_type === 'video' || s.codec_type === 'audio').length,
    },
    streams,
    warnings,
  };

  emit({ id: 'report', label: '生成 HTML 报告', state: 'active', detail: reportName });

  const { buildReportHtml } = require('./report');
  let html;
  try {
    html = buildReportHtml(data);
  } catch (error) {
    throw new AnalysisError(`生成报告失败：${error.message}`, 'REPORT_BUILD_FAILED');
  }

  try {
    await fsp.writeFile(outputPath, html, 'utf8');
  } catch (error) {
    let reason = error.message;
    if (error.code === 'EACCES' || error.code === 'EPERM') reason = '没有写入权限，目标目录可能是只读的';
    else if (error.code === 'EROFS') reason = '目标目录位于只读磁盘';
    else if (error.code === 'ENOSPC') reason = '磁盘空间不足';
    else if (error.code === 'EBUSY') reason = '报告文件正被其他程序占用';
    throw new AnalysisError(`无法把报告写入源文件所在目录：${reason}。`, 'REPORT_WRITE_FAILED');
  }

  emit({ id: 'report', label: '生成 HTML 报告', state: 'done', detail: `${reportName} · ${formatBytes(Buffer.byteLength(html, 'utf8')).text}` });

  return {
    inputPath: resolved,
    outputPath,
    reportName,
    elapsedMs: Date.now() - generatedAt.getTime(),
    summary: {
      name: data.file.name,
      sizeValue: data.file.sizeValue,
      sizeUnit: data.file.sizeUnit,
      sizeText: data.file.sizeText,
      sizeBytes: data.file.sizeBytes,
      durationText: data.file.durationText,
      overallBitrateText: data.file.overallBitrateText,
      container: data.file.container,
      streams: streamSummaries,
      warnings,
    },
  };
}

module.exports = {
  AnalysisError,
  analyzeFile,
  checkEnvironment,
  __internal: { computeSeries, chooseBucket, formatClock, formatBytes, formatKbps },
};
