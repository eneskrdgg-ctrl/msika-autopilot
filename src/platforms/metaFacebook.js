'use strict';

const fs = require('node:fs');
const { shortTitle } = require('../config');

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
    throw new Error(`Facebook Graph API (${context}): ${errMsg}`);
  }
  return json || {};
}

async function publishFacebookReel(cfg, episode, localVideoPath) {
  if (!cfg.meta.facebookConfigured) {
    throw new Error('Facebook sirri eksik: META_PAGE_ACCESS_TOKEN ve META_FB_PAGE_ID tanimlanmali.');
  }
  if (!localVideoPath || !fs.existsSync(localVideoPath)) {
    throw new Error('Facebook Reels yuklemesi icin yerel MP4 dosyasi gerekli.');
  }

  const pageId = cfg.meta.fbPageId;
  const token = cfg.meta.pageAccessToken;
  const warnings = [];

  // Phase 1: Initialize upload session
  const startParams = new URLSearchParams({
    upload_phase: 'start',
    access_token: token,
  });
  const startRes = await fetch(`${cfg.graphBase}/${cfg.apiVersion}/${pageId}/video_reels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: startParams.toString(),
  });
  const startJson = await parseMetaResponse(startRes, 'reels_start');
  const videoId = startJson.video_id;
  const uploadUrl = startJson.upload_url;
  if (!videoId || !uploadUrl) {
    throw new Error('Facebook Reels video_id veya upload_url alinamadi.');
  }

  // Phase 2: Binary upload to rupload.facebook.com
  const videoBuf = fs.readFileSync(localVideoPath);
  const upRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `OAuth ${token}`,
      offset: '0',
      file_size: String(videoBuf.length),
      'Content-Type': 'application/octet-stream',
    },
    body: videoBuf,
  });
  await parseMetaResponse(upRes, 'reels_upload');

  // Phase 3: Finish & publish
  const finishParams = new URLSearchParams({
    upload_phase: 'finish',
    video_id: videoId,
    video_state: 'PUBLISHED',
    title: shortTitle(episode.title || episode.caption, 90),
    description: episode.caption || '',
    access_token: token,
  });
  const finishRes = await fetch(`${cfg.graphBase}/${cfg.apiVersion}/${pageId}/video_reels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: finishParams.toString(),
  });
  const finishJson = await parseMetaResponse(finishRes, 'reels_finish');
  if (finishJson.success === false) {
    throw new Error('Facebook Reels finish asamasi success=false dondurdu.');
  }

  // Optional first comment
  if (episode.firstComment && episode.firstComment.trim()) {
    try {
      const cParams = new URLSearchParams({
        message: episode.firstComment.trim(),
        access_token: token,
      });
      const cRes = await fetch(`${cfg.graphBase}/${cfg.apiVersion}/${videoId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: cParams.toString(),
      });
      await parseMetaResponse(cRes, 'first_comment');
    } catch (err) {
      warnings.push(`Facebook ilk yorum eklenemedi: ${err.message}`);
    }
  }

  return {
    platform: 'facebook',
    id: videoId,
    url: `https://www.facebook.com/reel/${videoId}`,
    warnings,
  };
}

async function fetchFacebookInsights(cfg, videoId) {
  const fields = 'views,likes.summary(true),comments.summary(true),permalink_url';
  const url = `${cfg.graphBase}/${cfg.apiVersion}/${videoId}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(cfg.meta.pageAccessToken)}`;
  const res = await fetch(url, { method: 'GET' });
  const json = await parseMetaResponse(res, 'insights');
  return {
    views: Number(json.views || 0),
    likes: Number(json.likes && json.likes.summary ? json.likes.summary.total_count : 0),
    comments: Number(json.comments && json.comments.summary ? json.comments.summary.total_count : 0),
    permalink: json.permalink_url ? `https://www.facebook.com${json.permalink_url}` : `https://www.facebook.com/reel/${videoId}`,
  };
}

async function checkFacebookHealth(cfg) {
  if (!cfg.meta.facebookConfigured) {
    return { ok: false, configured: false, message: 'META_PAGE_ACCESS_TOKEN veya META_FB_PAGE_ID eksik.' };
  }
  const url = `${cfg.graphBase}/${cfg.apiVersion}/${cfg.meta.fbPageId}?fields=id,name,fan_count&access_token=${encodeURIComponent(cfg.meta.pageAccessToken)}`;
  const res = await fetch(url, { method: 'GET' });
  const json = await parseMetaResponse(res, 'health');
  return {
    ok: true,
    configured: true,
    pageName: json.name || '',
    fanCount: Number(json.fan_count || 0),
    message: `"${json.name || cfg.meta.fbPageId}" sayfasi bagli (${json.fan_count || 0} takipci).`,
  };
}

module.exports = {
  publishFacebookReel,
  fetchFacebookInsights,
  checkFacebookHealth,
};
