'use strict';

const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');

function loadConfig(overrides = {}) {
  const env = overrides.env || process.env;
  const apiVersion = String(env.META_API_VERSION || 'v22.0').trim();
  const graphBase = String(overrides.graphBase || env.META_GRAPH_BASE_URL || 'https://graph.facebook.com').replace(/\/+$/, '');
  const tiktokBase = String(overrides.tiktokBase || env.TIKTOK_BASE_URL || 'https://open.tiktokapis.com').replace(/\/+$/, '');

  const metaToken = String(env.META_PAGE_ACCESS_TOKEN || '').trim();
  const igUserId = String(env.META_IG_USER_ID || '').trim();
  const fbPageId = String(env.META_FB_PAGE_ID || '').trim();
  const metaAppId = String(env.META_APP_ID || '').trim();
  const metaAppSecret = String(env.META_APP_SECRET || '').trim();

  const tiktokClientKey = String(env.TIKTOK_CLIENT_KEY || '').trim();
  const tiktokClientSecret = String(env.TIKTOK_CLIENT_SECRET || '').trim();
  const tiktokRefreshToken = String(env.TIKTOK_REFRESH_TOKEN || '').trim();
  const tiktokAccessToken = String(env.TIKTOK_ACCESS_TOKEN || '').trim();
  const tiktokMode = String(env.TIKTOK_POST_MODE || 'inbox').trim().toLowerCase() === 'direct' ? 'direct' : 'inbox';

  return {
    rootDir: overrides.rootDir || ROOT_DIR,
    schedulePath: overrides.schedulePath || path.join(ROOT_DIR, 'campaign', 'schedule.json'),
    statePath: overrides.statePath || path.join(ROOT_DIR, 'state', 'published.json'),
    reportsDir: overrides.reportsDir || path.join(ROOT_DIR, 'reports'),
    tmpDir: overrides.tmpDir || path.join(ROOT_DIR, 'tmp'),
    localMediaDir: String(env.LOCAL_MEDIA_DIR || '').trim(),
    apiVersion,
    graphBase,
    tiktokBase,
    pollIntervalMs: Number(overrides.pollIntervalMs !== undefined ? overrides.pollIntervalMs : 5000),
    maxPollAttempts: Number(overrides.maxPollAttempts !== undefined ? overrides.maxPollAttempts : 36),
    igUploadMode: String(env.IG_UPLOAD_MODE || 'auto').trim().toLowerCase(),
    meta: {
      pageAccessToken: metaToken,
      igUserId,
      fbPageId,
      appId: metaAppId,
      appSecret: metaAppSecret,
      instagramConfigured: Boolean(metaToken && igUserId),
      facebookConfigured: Boolean(metaToken && fbPageId),
    },
    tiktok: {
      clientKey: tiktokClientKey,
      clientSecret: tiktokClientSecret,
      refreshToken: tiktokRefreshToken,
      accessToken: tiktokAccessToken,
      postMode: tiktokMode,
      configured: Boolean(tiktokAccessToken || (tiktokClientKey && tiktokClientSecret && tiktokRefreshToken)),
    },
  };
}

function appendGithubOutput(kvMap) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const fs = require('node:fs');
  const lines = [];
  for (const [k, v] of Object.entries(kvMap)) {
    const val = String(v ?? '');
    if (val.includes('\n')) {
      const delim = `MSIKA_EOF_${Date.now()}`;
      lines.push(`${k}<<${delim}\n${val}\n${delim}\n`);
    } else {
      lines.push(`${k}=${val}\n`);
    }
  }
  fs.appendFileSync(outFile, lines.join(''), 'utf8');
}

function shortTitle(text, maxLen = 90) {
  const line = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean) || 'Found on Msika';
  return line.length <= maxLen ? line : `${line.slice(0, maxLen - 1).trimEnd()}…`;
}

module.exports = {
  ROOT_DIR,
  loadConfig,
  appendGithubOutput,
  shortTitle,
};
