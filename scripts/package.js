#!/usr/bin/env node
'use strict';

/**
 * Builds a portable Windows x64 folder: dist/BitrateAnalyzer-win32-x64/BitrateAnalyzer.exe
 * Run: ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node scripts/package.js
 */

const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');

async function main() {
  const { packager } = await import('@electron/packager');
  const outDir = path.join(ROOT, 'dist');
  fs.mkdirSync(outDir, { recursive: true });

  const appPaths = await packager({
    dir: ROOT,
    out: outDir,
    name: 'BitrateAnalyzer',
    executableName: 'BitrateAnalyzer',
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    asar: true,
    prune: true,
    icon: path.join(ROOT, 'assets', 'icon.ico'),
    appVersion: '1.0.0',
    appCopyright: 'Copyright © 2027 Bitrate Analyzer',
    win32metadata: {
      CompanyName: 'Bitrate Analyzer',
      FileDescription: '码率分析器 Bitrate Analyzer - 视频/音频码率波动分析',
      ProductName: '码率分析器 Bitrate Analyzer',
      OriginalFilename: 'BitrateAnalyzer.exe',
      InternalName: 'BitrateAnalyzer',
      ShortcutName: '码率分析器 Bitrate Analyzer',
    },
    ignore: [
      /^\/dist($|\/)/,
      /^\/\.preview($|\/)/,
      /^\/samples($|\/)/,
      /^\/scripts($|\/)/,
      /^\/\.workbuddy($|\/)/,
      /^\/README\.md$/,
      /^\/Start-.*\.bat$/,
      /^\/package-lock\.json$/,
    ],
  });

  console.log('PACKAGED ' + appPaths.join(', '));
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
