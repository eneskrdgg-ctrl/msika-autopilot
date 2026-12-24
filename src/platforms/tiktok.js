'use strict';

const fs = require('node:fs');
const { shortTitle } = require('../config');

const SINGLE_CHUNK_LIMIT = 64 * 1024 * 1024;
const CHUNK_SIZE = 10 * 1024 * 1024;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function parseTikTokResponse(res, context) {
  const raw = await res.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    json = null;
  }
  const errCode = json && json.error && json.error.code;
  if (!res.ok || (errCode && errCode !== 'ok')) {
    const errMsg = (json && json.error && json.error.message) || (json && json.error_description) || raw || `HTTP ${res.status}`;
    throw new Error(`TikTok API (${context}): ${errCode ? `[${errCode}] ` : ''}${errMsg}`);
  }
  return json || {};
}

async function refreshTikTokToken(cfg) {
  if (!cfg.tiktok.clientKey || !cfg.tiktok.clientSecret || !cfg.tiktok.refreshToken) {
    throw new Error('TikTok refresh token bilgileri eksik.');
  }
  const params = new URLSearchParams({
    client_key: cfg.tiktok.clientKey,
    client_secret: cfg.tiktok.clientSecret,
    grant_type: 'refresh_token',
    refresh_token: cfg.tiktok.refreshToken,
  });
  const res = await fetch(`${cfg.tiktokBase}/v2/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const json = await parseTikTokResponse(res, 'oauth_refresh');
  const accessToken = json.access_token || (json.data && json.data.access_token);
  const rotatedRefresh = json.refresh_token || (json.data && json.data.refresh_token);
  if (!accessToken) {
    throw new Error('TikTok OAuth refresh access_token dondurmedi.');
  }
  return {
    accessToken,
    refreshToken: rotatedRefresh || cfg.tiktok.refreshToken,
    rotated: Boolean(rotatedRefresh && rotatedRefresh !== cfg.tiktok.refreshToken),
    expiresIn: Number(json.expires_in || 86400),
  };
}

async function resolveAccessToken(cfg) {
  const warnings = [];
  if (cfg.tiktok.clientKey && cfg.tiktok.clientSecret && cfg.tiktok.refreshToken) {
    const refreshed = await refreshTikTokToken(cfg);
    if (refreshed.rotated) {
      warnings.push('TikTok refresh_token yenilendi (rotasyon); GitHub Secrets guncellenmesi onerilir.');
    }
    return { accessToken: refreshed.accessToken, warnings };
  }
  if (cfg.tiktok.accessToken) {
    return { accessToken: cfg.tiktok.accessToken, warnings };
  }
  throw new Error('TikTok sirri eksik: TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET ve TIKTOK_REFRESH_TOKEN tanimlanmali.');
}

function buildSourceInfo(videoSize) {
  if (videoSize <= SINGLE_CHUNK_LIMIT) {
    return {
      source: 'FILE_UPLOAD',
      video_size: videoSize,
      chunk_size: videoSize,
      total_chunk_count: 1,
    };
  }
  const chunkCount = Math.floor(videoSize / CHUNK_SIZE);
  return {
    source: 'FILE_UPLOAD',
    video_size: videoSize,
    chunk_size: CHUNK_SIZE,
    total_chunk_count: Math.max(1, chunkCount),
  };
}

async function uploadChunks(uploadUrl, videoBuf, sourceInfo) {
  const total = sourceInfo.video_size;
  const count = sourceInfo.total_chunk_count;
  for (let i = 0; i < count; i += 1) {
    const start = i * sourceInfo.chunk_size;
    const end = i === count - 1 ? total - 1 : Math.min(start + sourceInfo.chunk_size - 1, total - 1);
    const slice = videoBuf.subarray(start, end + 1);
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'video/mp4',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${end}/${total}`,
      },
      body: slice,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`TikTok chunk yukleme hatasi (HTTP ${res.status}): ${txt}`);
    }
  }
}

async function queryCreatorInfo(cfg, accessToken) {
  const res = await fetch(`${cfg.tiktokBase}/v2/post/publish/creator_info/query/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: '{}',
  });
  const json = await parseTikTokResponse(res, 'creator_info');
  return json.data || {};
}

async function pollPublishStatus(cfg, accessToken, publishId) {
  const maxChecks = Math.min(10, cfg.maxPollAttempts);
  for (let i = 0; i < maxChecks; i += 1) {
    const res = await fetch(`${cfg.tiktokBase}/v2/post/publish/status/fetch/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    const json = await parseTikTokResponse(res, 'status_fetch');
    const st = String((json.data && json.data.status) || '').toUpperCase();
    if (st === 'PUBLISH_COMPLETE' || st === 'SEND_TO_USER_INBOX') {
      return st;
    }
    if (st === 'FAILED') {
      const reason = (json.data && json.data.fail_reason) || 'bilinmiyor';
      throw new Error(`TikTok isleme basarisiz: ${reason}`);
    }
    if (cfg.pollIntervalMs > 0) {
      await sleep(cfg.pollIntervalMs);
    }
  }
  return 'PROCESSING_UPLOAD';
}

async function publishTikTokVideo(cfg, episode, localVideoPath) {
  if (!cfg.tiktok.configured) {
    throw new Error('TikTok sirri eksik: TIKTOK_CLIENT_KEY / SECRET / REFRESH_TOKEN tanimlanmali.');
  }
  if (!localVideoPath || !fs.existsSync(localVideoPath)) {
    throw new Error('TikTok yuklemesi icin yerel MP4 dosyasi gerekli.');
  }

  const { accessToken, warnings } = await resolveAccessToken(cfg);
  const videoBuf = fs.readFileSync(localVideoPath);
  const sourceInfo = buildSourceInfo(videoBuf.length);
  const mode = cfg.tiktok.postMode === 'direct' ? 'direct' : 'inbox';

  let initUrl = `${cfg.tiktokBase}/v2/post/publish/inbox/video/init/`;
  let body = { source_info: sourceInfo };

  if (mode === 'direct') {
    const info = await queryCreatorInfo(cfg, accessToken);
    const options = Array.isArray(info.privacy_level_options) ? info.privacy_level_options : ['SELF_ONLY'];
    const privacy = options.includes('PUBLIC_TO_EVERYONE') ? 'PUBLIC_TO_EVERYONE' : options[0];
    initUrl = `${cfg.tiktokBase}/v2/post/publish/video/init/`;
    body = {
      post_info: {
        title: shortTitle(episode.caption || episode.title, 2200),
        privacy_level: privacy,
        disable_duet: false,
        disable_stitch: false,
        disable_comment: false,
      },
      source_info: sourceInfo,
    };
  }

  const initRes = await fetch(initUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: JSON.stringify(body),
  });
  const initJson = await parseTikTokResponse(initRes, `video_init_${mode}`);
  const publishId = initJson.data && initJson.data.publish_id;
  const uploadUrl = initJson.data && initJson.data.upload_url;
  if (!publishId || !uploadUrl) {
    throw new Error('TikTok publish_id veya upload_url alinamadi.');
  }

  await uploadChunks(uploadUrl, videoBuf, sourceInfo);

  let finalStatus = mode === 'inbox' ? 'SEND_TO_USER_INBOX' : 'PUBLISH_COMPLETE';
  try {
    finalStatus = await pollPublishStatus(cfg, accessToken, publishId);
  } catch (err) {
    warnings.push(`TikTok durum sorgusu uyarisi: ${err.message}`);
  }

  if (mode === 'inbox') {
    warnings.push('TikTok taslak (Inbox) modunda gonderildi — aciklama metnini uygulamada onaylarken yapistirin.');
  }

  return {
    platform: 'tiktok',
    id: publishId,
    url: 'https://www.tiktok.com/@getmsika',
    mode,
    publishStatus: finalStatus,
    warnings,
  };
}

async function fetchTikTokVideos(cfg) {
  if (!cfg.tiktok.configured) return [];
  try {
    const { accessToken } = await resolveAccessToken(cfg);
    const res = await fetch(
      `${cfg.tiktokBase}/v2/video/list/?fields=id,title,create_time,view_count,like_count,comment_count,share_count,share_url`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({ max_count: 20 }),
      }
    );
    const json = await parseTikTokResponse(res, 'video_list');
    return Array.isArray(json.data && json.data.videos) ? json.data.videos : [];
  } catch {
    return [];
  }
}

async function checkTikTokHealth(cfg) {
  if (!cfg.tiktok.configured) {
    return { ok: false, configured: false, message: 'TikTok sirri henuz eklenmedi (opsiyonel).' };
  }
  const { accessToken, warnings } = await resolveAccessToken(cfg);
  const info = await queryCreatorInfo(cfg, accessToken);
  return {
    ok: true,
    configured: true,
    nickname: info.creator_nickname || '',
    privacyOptions: info.privacy_level_options || [],
    warnings,
    message: `TikTok hesabi bagli (${info.creator_nickname || 'hazir'}, mod: ${cfg.tiktok.postMode}).`,
  };
}

module.exports = {
  refreshTikTokToken,
  publishTikTokVideo,
  fetchTikTokVideos,
  checkTikTokHealth,
};
