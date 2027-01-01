#!/usr/bin/env node
'use strict';

// Launches the Electron runtime with a clean environment. Some terminals/CI shells export
// ELECTRON_RUN_AS_NODE=1, which would turn Electron into plain Node, so strip it here.

const { spawn } = require('node:child_process');
const electronPath = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, process.argv.slice(2), { stdio: 'inherit', env, windowsHide: false });
child.on('error', (error) => {
  console.error(error.message);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code === null ? 1 : code);
});
