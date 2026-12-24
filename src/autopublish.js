'use strict';

const { loadConfig, appendGithubOutput } = require('./config');
const { loadSchedule, loadState, saveState, recordHistory } = require('./store');
const { resolveEpisodeVideo, cleanupTempFile } = require('./media');
const { publishInstagramReel } = require('./platforms/metaInstagram');
const { publishFacebookReel } = require('./platforms/metaFacebook');
const { publishTikTokVideo } = require('./platforms/tiktok');

function parseArgs(argv) {
  const args = { dryRun: false, forceId: null, allDue: true };
  for (const a of argv) {
    if (a === '--dry-run') args.dryRun = true;
    else if (a.startsWith('--force-id=')) args.forceId = a.slice('--force-id='.length).trim();
    else if (a === '--all-due') args.allDue = true;
  }
  if (process.env.DRY_RUN === 'true') args.dryRun = true;
  if (process.env.FORCE_ID && process.env.FORCE_ID.trim()) args.forceId = process.env.FORCE_ID.trim();
  return args;
}

function isPlatformConfigured(cfg, platform) {
  if (platform === 'instagram') return cfg.meta.instagramConfigured;
  if (platform === 'facebook') return cfg.meta.facebookConfigured;
  if (platform === 'tiktok') return cfg.tiktok.configured;
  return false;
}

async function runAutopublish(options = {}) {
  const cfg = loadConfig(options.configOverrides || {});
  const dryRun = Boolean(options.dryRun);
  const forceId = options.forceId || null;
  const now = options.now instanceof Date ? options.now : new Date();

  const schedule = loadSchedule(cfg.schedulePath);
  const state = loadState(cfg.statePath);
  state.lastRunAt = now.toISOString();

  const dueEpisodes = schedule.episodes.filter((ep) => {
    if (!ep.enabled) return false;
    if (forceId) return ep.id === forceId;
    const dueTime = new Date(ep.publishAt).getTime();
    return Number.isFinite(dueTime) && dueTime <= now.getTime();
  });

  let publishedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  const summaryLines = [];

  for (const ep of dueEpisodes) {
    const epState = state.episodes[ep.id] || { title: ep.title, platforms: {} };
    epState.title = ep.title;
    epState.platforms = epState.platforms || {};

    const pendingPlatforms = (ep.platforms || []).filter((p) => {
      if (forceId) return true;
      const cur = epState.platforms[p];
      return !cur || (cur.status !== 'published' && cur.status !== 'inbox');
    });

    if (pendingPlatforms.length === 0) {
      continue;
    }

    const configuredPending = pendingPlatforms.filter((p) => isPlatformConfigured(cfg, p));
    const unconfiguredPending = pendingPlatforms.filter((p) => !isPlatformConfigured(cfg, p));

    for (const p of unconfiguredPending) {
      skippedCount += 1;
      epState.platforms[p] = {
        status: 'skipped_unconfigured',
        note: 'API sirri henuz eklenmedi (GitHub Secrets).',
        checkedAt: now.toISOString(),
      };
      summaryLines.push(`- ⏭️ **${ep.title}** → \`${p}\`: API anahtarı henüz eklenmedi (atlandı).`);
    }

    if (dryRun) {
      for (const p of pendingPlatforms) {
        summaryLines.push(`- 🧪 **[DRY-RUN] ${ep.title}** → \`${p}\`: yayınlanmaya hazır (${ep.assetName}).`);
      }
      continue;
    }

    if (configuredPending.length === 0) {
      state.episodes[ep.id] = epState;
      continue;
    }

    let videoInfo = null;
    try {
      videoInfo = await resolveEpisodeVideo(cfg, ep);

      for (const platform of configuredPending) {
        try {
          let result = null;
          if (platform === 'instagram') {
            result = await publishInstagramReel(cfg, ep, videoInfo.filePath);
          } else if (platform === 'facebook') {
            result = await publishFacebookReel(cfg, ep, videoInfo.filePath);
          } else if (platform === 'tiktok') {
            result = await publishTikTokVideo(cfg, ep, videoInfo.filePath);
          }

          const finalStatus = platform === 'tiktok' && result.mode === 'inbox' ? 'inbox' : 'published';
          epState.platforms[platform] = {
            status: finalStatus,
            id: result.id || null,
            url: result.url || null,
            uploadMode: result.uploadMode || result.mode || null,
            warnings: result.warnings || [],
            publishedAt: now.toISOString(),
            error: null,
          };
          publishedCount += 1;
          recordHistory(state, {
            episodeId: ep.id,
            title: ep.title,
            platform,
            status: finalStatus,
            remoteId: result.id || null,
            url: result.url || null,
          });
          summaryLines.push(`- ✅ **${ep.title}** → \`${platform}\`: ${finalStatus === 'inbox' ? 'TikTok taslak kutusuna gönderildi' : 'Yayınlandı'} (${result.url || result.id})`);
        } catch (err) {
          const prevRetries = Number((epState.platforms[platform] && epState.platforms[platform].retries) || 0);
          epState.platforms[platform] = {
            status: 'failed',
            error: err.message,
            retries: prevRetries + 1,
            failedAt: now.toISOString(),
          };
          failedCount += 1;
          recordHistory(state, {
            episodeId: ep.id,
            title: ep.title,
            platform,
            status: 'failed',
            error: err.message,
          });
          summaryLines.push(`- ❌ **${ep.title}** → \`${platform}\`: Hata — ${err.message}`);
        }
      }
    } catch (downloadErr) {
      for (const platform of configuredPending) {
        epState.platforms[platform] = {
          status: 'failed',
          error: downloadErr.message,
          failedAt: now.toISOString(),
        };
        failedCount += 1;
      }
      summaryLines.push(`- ❌ **${ep.title}** video indirme hatası: ${downloadErr.message}`);
    } finally {
      cleanupTempFile(videoInfo);
    }

    state.episodes[ep.id] = epState;
  }

  if (!dryRun) {
    saveState(cfg.statePath, state);
  }

  const nextUpcoming = schedule.episodes
    .filter((ep) => ep.enabled && new Date(ep.publishAt).getTime() > now.getTime())
    .sort((a, b) => a.publishAt.localeCompare(b.publishAt))[0];

  if (summaryLines.length === 0) {
    const nextMsg = nextUpcoming
      ? `Sıradaki bölüm: **${nextUpcoming.title}** (${nextUpcoming.publishAt})`
      : 'Bekleyen yeni bölüm yok.';
    summaryLines.push(`- ℹ️ Şu an yayın zamanı gelmiş bölüm bulunmuyor. ${nextMsg}`);
  }

  const summaryMd = summaryLines.join('\n');
  console.log(`\n=== MSIKA AUTOPILOT (${dryRun ? 'DRY-RUN' : 'LIVE'}) ===`);
  console.log(summaryMd);

  if (!options.skipGithubOutput) {
    appendGithubOutput({
      published_count: publishedCount,
      failed_count: failedCount,
      skipped_count: skippedCount,
      summary_md: summaryMd,
    });
  }

  return {
    dryRun,
    dueCount: dueEpisodes.length,
    publishedCount,
    failedCount,
    skippedCount,
    summaryMd,
    state,
  };
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  runAutopublish(args)
    .then((res) => {
      if (res.failedCount > 0 && !args.dryRun) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error('AUTOPUBLISH ERROR:', err);
      process.exit(1);
    });
}

module.exports = {
  runAutopublish,
};
