'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { analyzeFile, checkEnvironment } = require('./analyzer');

let envCache = null;

function registerIpc(getWindow) {
  ipcMain.handle('app:info', async () => {
    if (!envCache) envCache = await checkEnvironment();
    return {
      name: '码率分析器 Bitrate Analyzer',
      version: app.getVersion(),
      electron: process.versions.electron,
      ffprobe: envCache,
    };
  });

  ipcMain.handle('dialog:pick-files', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender) || (getWindow ? getWindow() : null);
    const result = await dialog.showOpenDialog(win, {
      title: '选择视频或音频文件',
      buttonLabel: '开始分析',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: '视频与音频',
          extensions: [
            'mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'ts', 'm2ts', 'mts', 'mpg', 'mpeg', 'm4v', '3gp', 'ogv',
            'mp3', 'flac', 'wav', 'aac', 'm4a', 'ogg', 'opus', 'wma', 'aiff', 'aif', 'ape', 'mka', 'ac3', 'dts',
          ],
        },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle('analyze:files', async (event, paths) => {
    const sender = event.sender;
    const list = Array.isArray(paths) ? paths.filter((p) => typeof p === 'string' && p.trim()) : [];
    const results = [];
    const total = list.length;

    for (let index = 0; index < total; index += 1) {
      const file = list[index];
      const send = (payload) => {
        if (!sender.isDestroyed()) sender.send('analyze:progress', payload);
      };
      send({ kind: 'file-start', file, index, total });
      try {
        const result = await analyzeFile(file, {
          onProgress: (step) => send({ kind: 'step', file, index, total, step }),
        });
        results.push({ ok: true, ...result });
      } catch (error) {
        results.push({
          ok: false,
          inputPath: file,
          error: {
            message: error && error.message ? error.message : '分析失败，请稍后重试。',
            code: error && error.code ? error.code : 'ANALYSIS_FAILED',
          },
        });
      }
    }
    return results;
  });

  ipcMain.handle('shell:open-path', async (_event, targetPath) => {
    if (typeof targetPath !== 'string' || !targetPath) return '无效的文件路径';
    if (process.env.BITRATE_ANALYZER_NO_OPEN === '1') return '';
    try {
      return await shell.openPath(targetPath);
    } catch (error) {
      return error.message || '打开失败';
    }
  });

  ipcMain.handle('shell:show-item', async (_event, targetPath) => {
    if (typeof targetPath !== 'string' || !targetPath) return false;
    try {
      shell.showItemInFolder(targetPath);
      return true;
    } catch {
      return false;
    }
  });
}

module.exports = { registerIpc };
