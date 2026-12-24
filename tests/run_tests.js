'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const { loadConfig } = require('../src/config');
const { publishInstagramReel, fetchInstagramInsights } = require('../src/platforms/metaInstagram');
const { publishFacebookReel, fetchFacebookInsights } = require('../src/platforms/metaFacebook');
const { publishTikTokVideo, fetchTikTokVideos } = require('../src/platforms/tiktok');
const { runAutopublish } = require('../src/autopublish');
const { generateWeeklyReport } = require('../src/weeklyReport');
const { runHealthCheck } = require('../src/healthCheck');

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

async function startMockServer() {
  const captured = [];
  let port = 0;
  let igStatusChecks = 0;

  const server = http.createServer(async (req, res) => {
    const buf = await readBody(req);
    captured.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      bodyText: buf.toString('utf8'),
      bodyLen: buf.length,
    });

    const send = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };

    const u = new URL(req.url, `http://127.0.0.1:${port}`);
    const p = u.pathname;

    // --- Instagram Reels Graph API ---
    if (p === '/v22.0/ig_123/media' && req.method === 'POST') {
      const form = new URLSearchParams(buf.toString('utf8'));
      if (form.get('upload_type') === 'resumable') {
        return send(200, { id: 'ig_cont_resumable', uri: `http://127.0.0.1:${port}/rupload/ig/ig_cont_resumable` });
      }
      assert.equal(form.get('media_type'), 'REELS');
      assert.ok(form.get('video_url'));
      return send(200, { id: 'ig_cont_url' });
    }
    if (p === '/rupload/ig/ig_cont_resumable' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'OAuth meta_test_token');
      assert.ok(buf.length > 0);
      return send(200, { success: true });
    }
    if ((p === '/v22.0/ig_cont_url' || p === '/v22.0/ig_cont_resumable') && req.method === 'GET') {
      igStatusChecks += 1;
      return send(200, { status_code: igStatusChecks === 1 ? 'IN_PROGRESS' : 'FINISHED' });
    }
    if (p === '/v22.0/ig_123/media_publish' && req.method === 'POST') {
      return send(200, { id: 'ig_media_999' });
    }
    if (p === '/v22.0/ig_media_999' && req.method === 'GET') {
      return send(200, { permalink: 'https://www.instagram.com/reel/msika_s1e1/' });
    }
    if (p === '/v22.0/ig_media_999/comments' && req.method === 'POST') {
      return send(200, { id: 'ig_comment_1' });
    }
    if (p === '/v22.0/ig_media_999/insights' && req.method === 'GET') {
      assert.ok(u.searchParams.get('metric').includes('views'));
      assert.ok(!u.searchParams.get('metric').includes('plays'));
      return send(200, {
        data: [
          { name: 'views', values: [{ value: 1420 }] },
          { name: 'reach', values: [{ value: 1180 }] },
          { name: 'likes', values: [{ value: 165 }] },
          { name: 'comments', values: [{ value: 42 }] },
          { name: 'shares', values: [{ value: 29 }] },
          { name: 'saved', values: [{ value: 53 }] },
          { name: 'total_interactions', values: [{ value: 289 }] },
        ],
      });
    }
    if (p === '/v22.0/ig_123' && req.method === 'GET') {
      return send(200, { id: 'ig_123', username: 'getmsika', followers_count: 540, media_count: 12 });
    }

    // --- Facebook Reels Graph API ---
    if (p === '/v22.0/1462920000241341/video_reels' && req.method === 'POST') {
      const form = new URLSearchParams(buf.toString('utf8'));
      if (form.get('upload_phase') === 'start') {
        return send(200, { video_id: 'fb_vid_777', upload_url: `http://127.0.0.1:${port}/rupload/fb/fb_vid_777` });
      }
      if (form.get('upload_phase') === 'finish') {
        assert.equal(form.get('video_state'), 'PUBLISHED');
        assert.equal(form.get('video_id'), 'fb_vid_777');
        return send(200, { success: true });
      }
    }
    if (p === '/rupload/fb/fb_vid_777' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'OAuth meta_test_token');
      assert.ok(buf.length > 0);
      return send(200, { success: true });
    }
    if (p === '/v22.0/fb_vid_777/comments' && req.method === 'POST') {
      return send(200, { id: 'fb_comment_1' });
    }
    if (p === '/v22.0/fb_vid_777' && req.method === 'GET') {
      return send(200, {
        views: 980,
        likes: { summary: { total_count: 84 } },
        comments: { summary: { total_count: 19 } },
        permalink_url: '/reel/fb_vid_777',
      });
    }
    if (p === '/v22.0/1462920000241341' && req.method === 'GET') {
      return send(200, { id: '1462920000241341', name: 'Msika', fan_count: 310 });
    }

    // --- TikTok Content Posting API v2 ---
    if (p === '/v2/oauth/token/' && req.method === 'POST') {
      const form = new URLSearchParams(buf.toString('utf8'));
      assert.equal(form.get('grant_type'), 'refresh_token');
      return send(200, { access_token: 'tt_access_fresh', refresh_token: 'tt_refresh_rotated', expires_in: 86400 });
    }
    if (p === '/v2/post/publish/creator_info/query/' && req.method === 'POST') {
      assert.equal(req.headers.authorization, 'Bearer tt_access_fresh');
      return send(200, {
        data: {
          creator_nickname: 'GetMsika',
          privacy_level_options: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
        },
        error: { code: 'ok' },
      });
    }
    if (p === '/v2/post/publish/inbox/video/init/' && req.method === 'POST') {
      return send(200, {
        data: { publish_id: 'tt_pub_inbox_1', upload_url: `http://127.0.0.1:${port}/tt-put/inbox` },
        error: { code: 'ok' },
      });
    }
    if (p === '/v2/post/publish/video/init/' && req.method === 'POST') {
      const body = JSON.parse(buf.toString('utf8'));
      assert.equal(body.post_info.privacy_level, 'PUBLIC_TO_EVERYONE');
      return send(200, {
        data: { publish_id: 'tt_pub_direct_1', upload_url: `http://127.0.0.1:${port}/tt-put/direct` },
        error: { code: 'ok' },
      });
    }
    if ((p === '/tt-put/inbox' || p === '/tt-put/direct') && req.method === 'PUT') {
      assert.equal(req.headers['content-type'], 'video/mp4');
      assert.ok(req.headers['content-range'].startsWith('bytes 0-'));
      res.writeHead(201);
      return res.end('ok');
    }
    if (p === '/v2/post/publish/status/fetch/' && req.method === 'POST') {
      const body = JSON.parse(buf.toString('utf8'));
      const status = body.publish_id.includes('inbox') ? 'SEND_TO_USER_INBOX' : 'PUBLISH_COMPLETE';
      return send(200, { data: { status }, error: { code: 'ok' } });
    }
    if (p === '/v2/video/list/' && req.method === 'POST') {
      return send(200, {
        data: {
          videos: [
            { id: 'ttv1', title: 'Ep 1', view_count: 2500, like_count: 310, comment_count: 64, share_count: 45 },
          ],
        },
        error: { code: 'ok' },
      });
    }

    return send(404, { error: `Unhandled mock: ${req.method} ${p}` });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    captured,
    resetIgChecks: () => { igStatusChecks = 0; },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'msika-autopilot-test-'));
  const mock = await startMockServer();
  let passed = 0;

  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  };

  try {
    const mediaDir = path.join(tmpDir, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });
    const dummyVideo = path.join(mediaDir, 'ep1.mp4');
    fs.writeFileSync(dummyVideo, Buffer.alloc(2048, 0x42));

    const baseEnv = {
      META_PAGE_ACCESS_TOKEN: 'meta_test_token',
      META_IG_USER_ID: 'ig_123',
      META_FB_PAGE_ID: '1462920000241341',
      TIKTOK_CLIENT_KEY: 'tt_ck',
      TIKTOK_CLIENT_SECRET: 'tt_cs',
      TIKTOK_REFRESH_TOKEN: 'tt_rt_old',
      TIKTOK_POST_MODE: 'inbox',
      LOCAL_MEDIA_DIR: mediaDir,
    };

    const episode = {
      id: 's1e1',
      title: 'Ep 1: The K 500 Box',
      publishAt: '2026-12-20T16:30:00Z',
      platforms: ['instagram', 'facebook', 'tiktok'],
      assetName: 'ep1.mp4',
      videoUrl: 'https://example.com/ep1.mp4',
      caption: 'Every market in Lusaka closes at 6… except one.',
      firstComment: 'What is inside?',
      enabled: true,
    };

    await check('Instagram Reels publishes via video_url, polls, posts first comment & fetches 2026 views', async () => {
      mock.resetIgChecks();
      const cfg = loadConfig({ env: baseEnv, graphBase: mock.baseUrl, tiktokBase: mock.baseUrl, pollIntervalMs: 0 });
      const res = await publishInstagramReel(cfg, episode, dummyVideo);
      assert.equal(res.uploadMode, 'video_url');
      assert.equal(res.id, 'ig_media_999');
      assert.equal(res.url, 'https://www.instagram.com/reel/msika_s1e1/');
      const ins = await fetchInstagramInsights(cfg, res.id);
      assert.equal(ins.views, 1420);
      assert.equal(ins.saved, 53);
    });

    await check('Instagram Reels falls back to rupload resumable binary upload', async () => {
      mock.resetIgChecks();
      const cfg = loadConfig({ env: { ...baseEnv, IG_UPLOAD_MODE: 'resumable' }, graphBase: mock.baseUrl, tiktokBase: mock.baseUrl, pollIntervalMs: 0 });
      const res = await publishInstagramReel(cfg, { ...episode, videoUrl: '' }, dummyVideo);
      assert.equal(res.uploadMode, 'resumable');
      assert.equal(res.id, 'ig_media_999');
    });

    await check('Facebook Reels 3-phase publish + first comment + insights', async () => {
      const cfg = loadConfig({ env: baseEnv, graphBase: mock.baseUrl, tiktokBase: mock.baseUrl });
      const res = await publishFacebookReel(cfg, episode, dummyVideo);
      assert.equal(res.id, 'fb_vid_777');
      assert.equal(res.url, 'https://www.facebook.com/reel/fb_vid_777');
      const ins = await fetchFacebookInsights(cfg, res.id);
      assert.equal(ins.views, 980);
      assert.equal(ins.likes, 84);
    });

    await check('TikTok OAuth refresh + inbox mode + direct mode + video list', async () => {
      const cfgInbox = loadConfig({ env: baseEnv, graphBase: mock.baseUrl, tiktokBase: mock.baseUrl, pollIntervalMs: 0 });
      const r1 = await publishTikTokVideo(cfgInbox, episode, dummyVideo);
      assert.equal(r1.mode, 'inbox');
      assert.equal(r1.publishStatus, 'SEND_TO_USER_INBOX');
      assert.ok(r1.warnings.some((w) => w.includes('rotasyon')));

      const cfgDirect = loadConfig({ env: { ...baseEnv, TIKTOK_POST_MODE: 'direct' }, graphBase: mock.baseUrl, tiktokBase: mock.baseUrl, pollIntervalMs: 0 });
      const r2 = await publishTikTokVideo(cfgDirect, episode, dummyVideo);
      assert.equal(r2.mode, 'direct');
      assert.equal(r2.publishStatus, 'PUBLISH_COMPLETE');

      const vids = await fetchTikTokVideos(cfgDirect);
      assert.equal(vids[0].view_count, 2500);
    });

    const schedPath = path.join(tmpDir, 'schedule.json');
    const statePath = path.join(tmpDir, 'published.json');
    const reportsDir = path.join(tmpDir, 'reports');
    fs.writeFileSync(schedPath, JSON.stringify({
      episodes: [
        episode,
        { ...episode, id: 's1e2', title: 'Ep 2: Future', publishAt: '2027-02-01T16:30:00Z' },
      ],
    }));

    await check('autopublish publishes due episode across all 3 platforms & skips future episode', async () => {
      mock.resetIgChecks();
      const res = await runAutopublish({
        now: new Date('2026-12-24T16:30:00Z'),
        skipGithubOutput: true,
        configOverrides: {
          env: baseEnv,
          graphBase: mock.baseUrl,
          tiktokBase: mock.baseUrl,
          schedulePath: schedPath,
          statePath,
          reportsDir,
          pollIntervalMs: 0,
        },
      });
      assert.equal(res.dueCount, 1);
      assert.equal(res.publishedCount, 3);
      assert.equal(res.failedCount, 0);
      assert.equal(res.state.episodes.s1e1.platforms.instagram.status, 'published');
      assert.equal(res.state.episodes.s1e1.platforms.facebook.status, 'published');
      assert.equal(res.state.episodes.s1e1.platforms.tiktok.status, 'inbox');
      assert.equal(res.state.episodes.s1e2, undefined);
    });

    await check('autopublish skips unconfigured platforms gracefully without failing', async () => {
      const state2 = path.join(tmpDir, 'published2.json');
      const res = await runAutopublish({
        now: new Date('2026-12-24T16:30:00Z'),
        skipGithubOutput: true,
        configOverrides: {
          env: { LOCAL_MEDIA_DIR: mediaDir },
          schedulePath: schedPath,
          statePath: state2,
          reportsDir,
        },
      });
      assert.equal(res.publishedCount, 0);
      assert.equal(res.failedCount, 0);
      assert.equal(res.skippedCount, 3);
    });

    await check('weeklyReport generates Turkish Markdown with combined IG/FB/TikTok metrics', async () => {
      const rep = await generateWeeklyReport({
        now: new Date('2026-12-27T17:00:00Z'),
        skipGithubOutput: true,
        configOverrides: {
          env: baseEnv,
          graphBase: mock.baseUrl,
          tiktokBase: mock.baseUrl,
          schedulePath: schedPath,
          statePath,
          reportsDir,
        },
      });
      assert.ok(fs.existsSync(rep.reportPath));
      assert.equal(rep.totals.instagram.views, 1420);
      assert.equal(rep.totals.facebook.views, 980);
      assert.equal(rep.totals.tiktok.views, 2500);
      assert.ok(rep.markdown.includes('4.900') || rep.markdown.includes('4,900') || rep.markdown.includes('4900'));
      assert.ok(rep.markdown.includes('Haftanın En İyi Bölümü'));
      assert.ok(rep.markdown.includes('Ep 2: Future'));
    });

    await check('healthCheck validates all 3 connected free APIs', async () => {
      const results = await runHealthCheck({
        configOverrides: {
          env: baseEnv,
          graphBase: mock.baseUrl,
          tiktokBase: mock.baseUrl,
        },
      });
      assert.equal(results.filter((r) => !r.ok).length, 0);
    });

    console.log(`\nALL ${passed} MSIKA AUTOPILOT TESTS PASSED`);
  } finally {
    await mock.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
