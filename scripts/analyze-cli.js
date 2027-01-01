#!/usr/bin/env node
'use strict';

/**
 * 命令行入口：
 *   node scripts/analyze-cli.js <文件1> [文件2 ...]
 * 报告会写到每个输入文件所在目录下的 <文件名>.bitrate-report.html
 */

const path = require('node:path');
const { analyzeFile, checkEnvironment } = require('../src/analyzer');

async function main() {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log('用法: node scripts/analyze-cli.js <视频或音频文件> [更多文件...]');
    console.log('说明: 报告会生成在输入文件同级目录，文件名为 <文件名>.bitrate-report.html');
    process.exit(args.length ? 0 : 1);
  }

  const env = await checkEnvironment();
  if (!env.ok) {
    console.error(env.error);
    process.exit(1);
  }

  let failed = 0;
  for (const arg of args) {
    const input = path.resolve(arg);
    console.log('\n▶ ' + input);
    let lastStep = '';
    try {
      const result = await analyzeFile(input, {
        onProgress(event) {
          const key = event.id + ':' + event.state;
          if (key === lastStep && event.state === 'active') return;
          lastStep = key;
          const mark = event.state === 'done' ? '✓' : event.state === 'skipped' ? '–' : event.state === 'error' ? '✗' : '…';
          console.log(`  ${mark} ${event.label}${event.detail ? ' — ' + event.detail : ''}`);
        },
      });
      console.log(`  报告已生成: ${result.outputPath}`);
    } catch (error) {
      failed += 1;
      console.error(`  ✗ 分析失败: ${error.message}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

main();
