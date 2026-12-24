'use strict';

const fs = require('node:fs');
const path = require('node:path');

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadSchedule(schedulePath) {
  const data = readJson(schedulePath, { episodes: [] });
  if (!Array.isArray(data.episodes)) {
    throw new Error(`Gecersiz schedule.json formati: ${schedulePath}`);
  }
  return data;
}

function loadState(statePath) {
  const data = readJson(statePath, {
    version: 1,
    lastRunAt: null,
    lastReportAt: null,
    episodes: {},
    history: [],
  });
  return {
    version: data.version || 1,
    lastRunAt: data.lastRunAt || null,
    lastReportAt: data.lastReportAt || null,
    episodes: data.episodes && typeof data.episodes === 'object' ? data.episodes : {},
    history: Array.isArray(data.history) ? data.history : [],
  };
}

function saveState(statePath, state) {
  if (Array.isArray(state.history) && state.history.length > 200) {
    state.history = state.history.slice(0, 200);
  }
  writeJsonAtomic(statePath, state);
}

function recordHistory(state, entry) {
  state.history.unshift({
    timestamp: new Date().toISOString(),
    ...entry,
  });
}

module.exports = {
  loadSchedule,
  loadState,
  saveState,
  recordHistory,
};
