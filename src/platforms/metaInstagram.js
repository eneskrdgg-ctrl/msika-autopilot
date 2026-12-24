'use strict';

const fs = require('node:fs');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function parseMetaResponse(res, context) {
  const raw = await res.text();
  let json = null;
  try {
    json = JSON.parse(raw);
  } catch {
    json = null;
  }
  if (!res.ok || (json && json.error)) {
    const errMsg = (json && json.error && (json.error.error_user_msg || json.error.message)) || raw || `HTTP ${res.status}`;
    throw new Error(`Instagram Graph API (${context}): ${errMsg}`);
  }
  return json || {};
}

async function createContainerByUrl(cfg, episode) {
  const params = new URLSearchParams({
    media_type: 'REELS',
    video_url: episode.videoUrl,
    caption: episode.caption || '',
    share_to_feed: 'true',
    access_token: cfg.meta.pageAccessToken,
  });
  const res = await fetch(`${cfg.graphBase}/${cfg.apiVersion}/${cfg.meta.igUserId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const json = await parseMetaResponse(res, 'create_url_container');
  if (!json.id) {
    throw new Error('Instagram container ID alinamadi (video_url).');
  }
  return json.id;
}

async function createContainerResumable(cfg, episode, localVideoPath) {
  const params = new URLSearchParams({
    media_type: 'REELS',
    upload_type: 'resumable',
    caption: episode.caption || '',
    share_to_feed: 'true',
    access_token: cfg.meta.pageAccessToken,
  });
  const res = await fetch(`${cfg.graphBase}/${cfg.apiVersion}/${cfg.meta.igUserId}/media`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const json = await parseMetaResponse(res, 'create_resumable_container');
  if (!json.id || !json.uri) {
    throw new Error('Instagram resumable container ID veya uri alinamadi.');
  }

  const videoBuf = fs.readFileSync(localVideoPath);
  const upRes = await fetch(json.uri, {
    method: 'POST',
    headers: {
      Authorization: `OAuth ${cfg.meta.pageAccessToken}`,
      offset: '0',
      file_size: String(videoBuf.length),
      'Content-Type': 'application/octet-stream',
    },
    body: videoBuf,
  });
  await parseMetaResponse(upRes, 'resumable_binary_upload');
  return json.id;
}

async function waitForContainer(cfg, containerId) {
  for (let i = 0; i < cfg.maxPollAttempts; i += 1) {
    const url = `${cfg.graphBase}/${cfg.apiVersion}/${containerId}?fields=status_code,status&access_token=${encodeURIComponent(cfg.meta.pageAccessToken)}`;
    const res = await fetch(url, { method: 'GET' });
    const json = await parseMetaResponse(res, 'container_status');
    const code = String(json.status_code || '').toUpperCase();
    if (code === 'FINISHED' || code === 'PUBLISHED') {
      return;
    }
    if (code === 'ERROR' || code === 'EXPIRED') {
      throw new Error(`Instagram video isleme hatasi (${code}): ${json.status || 'bilinmiyor'}`);
    }
    if (cfg.pollIntervalMs > 0) {
      await sleep(cfg.pollIntervalMs);
    }
  }
  throw new Error('Instagram video isleme zaman asimina ugradi.');
}

async function publishInstagramReel(cfg, episode, localVideoPath) {
  if (!cfg.meta.instagramConfigured) {
    throw new Error('Instagram sirri eksik: META_PAGE_ACCESS_TOKEN ve META_IG_USER_ID tanimlanmali.');
  }

  let containerId = null;
  let uploadModeUsed = 'video_url';
  const warnings = [];

  if (cfg.igUploadMode === 'resumable' || !episode.videoUrl) {
    if (!localVideoPath) {
      throw new Error('Instagram resumable yukleme icin yerel video dosyasi gerekli.');
    }
    containerId = await createContainerResumable(cfg, episode, localVideoPath);
    uploadModeUsed = 'resumable';
  } else {
    try {
      containerId = await createContainerByUrl(cfg, episode);
    } catch (err) {
      if (!localVideoPath) throw err;
      warnings.push(`video_url basarisiz oldu, resumable yuklemeye gecildi: ${err.message}`);
      containerId = await createContainerResumable(cfg, episode, localVideoPath);
      uploadModeUsed = 'resumable';
    }
  }

  await waitForContainer(cfg, containerId);

  const pubParams = new URLSearchParams({
    creation_id: containerId,
    access_token: cfg.meta.pageAccessToken,
  });
  const pubRes = await fetch(`${cfg.graphBase}/${cfg.apiVersion}/${cfg.meta.igUserId}/media_publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: pubParams.toString(),
  });
  const pubJson = await parseMetaResponse(pubRes, 'media_publish');
  const mediaId = pubJson.id;

  let permalink = `https://www.instagram.com/${episode.instagramHandle || 'getmsika'}/`;
  try {
    const infoRes = await fetch(
      `${cfg.graphBase}/${cfg.apiVersion}/${mediaId}?fields=permalink&access_token=${encodeURIComponent(cfg.meta.pageAccessToken)}`
    );
    const infoJson = await parseMetaResponse(infoRes, 'fetch_permalink');
    if (infoJson.permalink) permalink = infoJson.permalink;
  } catch (err) {
    warnings.push(`Permalink alinamadi: ${err.message}`);
  }

  if (episode.firstComment && episode.firstComment.trim()) {
    try {
      const cParams = new URLSearchParams({
        message: episode.firstComment.trim(),
        access_token: cfg.meta.pageAccessToken,
      });
      const cRes = await fetch(`${cfg.graphBase}/${cfg.apiVersion}/${mediaId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: cParams.toString(),
      });
      await parseMetaResponse(cRes, 'first_comment');
    } catch (err) {
      warnings.push(`Ilk yorum eklenemedi: ${err.message}`);
    }
  }

  return {
    platform: 'instagram',
    id: mediaId,
    url: permalink,
    uploadMode: uploadModeUsed,
    warnings,
  };
}

async function fetchInstagramInsights(cfg, mediaId) {
  const metrics = 'views,reach,likes,comments,shares,saved,total_interactions';
  const url = `${cfg.graphBase}/${cfg.apiVersion}/${mediaId}/insights?metric=${metrics}&access_token=${encodeURIComponent(cfg.meta.pageAccessToken)}`;
  const res = await fetch(url, { method: 'GET' });
  const json = await parseMetaResponse(res, 'insights');
  const out = {
    views: 0,
    reach: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    saved: 0,
    totalInteractions: 0,
  };
  for (const item of Array.isArray(json.data) ? json.data : []) {
    const val = item && Array.isArray(item.values) && item.values[0] ? Number(item.values[0].value || 0) : 0;
    if (item.name === 'views') out.views = val;
    else if (item.name === 'reach') out.reach = val;
    else if (item.name === 'likes') out.likes = val;
    else if (item.name === 'comments') out.comments = val;
    else if (item.name === 'shares') out.shares = val;
    else if (item.name === 'saved') out.saved = val;
    else if (item.name === 'total_interactions') out.totalInteractions = val;
  }
  return out;
}

async function checkInstagramHealth(cfg) {
  if (!cfg.meta.instagramConfigured) {
    return { ok: false, configured: false, message: 'META_PAGE_ACCESS_TOKEN veya META_IG_USER_ID eksik.' };
  }
  const url = `${cfg.graphBase}/${cfg.apiVersion}/${cfg.meta.igUserId}?fields=id,username,followers_count,media_count&access_token=${encodeURIComponent(cfg.meta.pageAccessToken)}`;
  const res = await fetch(url, { method: 'GET' });
  const json = await parseMetaResponse(res, 'health');
  return {
    ok: true,
    configured: true,
    username: json.username || '',
    followersCount: Number(json.followers_count || 0),
    mediaCount: Number(json.media_count || 0),
    message: `@${json.username || cfg.meta.igUserId} bagli (${json.followers_count || 0} takipci).`,
  };
}

module.exports = {
  publishInstagramReel,
  fetchInstagramInsights,
  checkInstagramHealth,
};
