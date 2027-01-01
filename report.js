'use strict';

const fs = require('node:fs');
const path = require('node:path');

const TEMPLATE_PATH = path.join(__dirname, 'report-template.html');
const DATA_TOKEN = '/*__REPORT_DATA__*/null';
let cachedTemplate = null;

function escapeForInlineScript(json) {
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildReportHtml(data) {
  if (!cachedTemplate) {
    cachedTemplate = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  }
  if (!cachedTemplate.includes(DATA_TOKEN)) {
    throw new Error('报告模板缺少数据占位符');
  }
  const json = escapeForInlineScript(JSON.stringify(data));
  return cachedTemplate.replace(DATA_TOKEN, () => json);
}

module.exports = { buildReportHtml, DATA_TOKEN };
