'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { loadConfig, appendGithubOutput } = require('./config');
const { loadSchedule, loadState, saveState } = require('./store');
const { fetchInstagramInsights, checkInstagramHealth } = require('./platforms/metaInstagram');
const { fetchFacebookInsights, checkFacebookHealth } = require('./platforms/metaFacebook');
const { fetchTikTokVideos } = require('./platforms/tiktok');

function getIsoWeekLabel(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function fmtDateTr(iso, tz = 'Europe/Istanbul') {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      timeZone: tz,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('tr-TR');
}

async function generateWeeklyReport(options = {}) {
  const cfg = loadConfig(options.configOverrides || {});
  const now = options.now instanceof Date ? options.now : new Date();
  const weekLabel = getIsoWeekLabel(now);
  const schedule = loadSchedule(cfg.schedulePath);
  const state = loadState(cfg.statePath);

  const totals = {
    instagram: { views: 0, reach: 0, likes: 0, comments: 0, shares: 0, saved: 0, count: 0 },
    facebook: { views: 0, likes: 0, comments: 0, count: 0 },
    tiktok: { views: 0, likes: 0, comments: 0, shares: 0, count: 0 },
  };
  const accountStats = { igFollowers: null, fbFollowers: null };
  const episodeRows = [];
  let bestEpisode = null;

  const statusNotes = [];
  if (cfg.meta.instagramConfigured) {
    try {
      const h = await checkInstagramHealth(cfg);
      accountStats.igFollowers = h.followersCount;
      statusNotes.push(`- ✅ **Instagram Reels**: ${h.message}`);
    } catch (err) {
      statusNotes.push(`- ❌ **Instagram Reels**: Sağlık kontrolü hatası (${err.message})`);
    }
  } else {
    statusNotes.push('- ⚠️ **Instagram Reels**: Henüz bağlanmadı (`META_PAGE_ACCESS_TOKEN`, `META_IG_USER_ID` gerekli)');
  }

  if (cfg.meta.facebookConfigured) {
    try {
      const h = await checkFacebookHealth(cfg);
      accountStats.fbFollowers = h.fanCount;
      statusNotes.push(`- ✅ **Facebook Reels**: ${h.message}`);
    } catch (err) {
      statusNotes.push(`- ❌ **Facebook Reels**: Sağlık kontrolü hatası (${err.message})`);
    }
  } else {
    statusNotes.push('- ⚠️ **Facebook Reels**: Henüz bağlanmadı (`META_PAGE_ACCESS_TOKEN`, `META_FB_PAGE_ID` gerekli)');
  }

  if (cfg.tiktok.configured) {
    statusNotes.push(`- ✅ **TikTok**: Bağlı (mod: \`${cfg.tiktok.postMode}\`)`);
  } else {
    statusNotes.push('- ⚠️ **TikTok**: Henüz bağlanmadı (`TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REFRESH_TOKEN` gerekli)');
  }

  // Pull TikTok video stats if configured
  const ttVideos = cfg.tiktok.configured ? await fetchTikTokVideos(cfg) : [];
  for (const v of ttVideos) {
    totals.tiktok.count += 1;
    totals.tiktok.views += Number(v.view_count || 0);
    totals.tiktok.likes += Number(v.like_count || 0);
    totals.tiktok.comments += Number(v.comment_count || 0);
    totals.tiktok.shares += Number(v.share_count || 0);
  }

  // Pull per-episode Meta insights
  for (const ep of schedule.episodes) {
    const epState = state.episodes[ep.id];
    if (!epState || !epState.platforms) continue;

    let igMetrics = null;
    let fbMetrics = null;

    const igInfo = epState.platforms.instagram;
    if (igInfo && igInfo.status === 'published' && igInfo.id && cfg.meta.instagramConfigured) {
      try {
        igMetrics = await fetchInstagramInsights(cfg, igInfo.id);
        totals.instagram.count += 1;
        totals.instagram.views += igMetrics.views;
        totals.instagram.reach += igMetrics.reach;
        totals.instagram.likes += igMetrics.likes;
        totals.instagram.comments += igMetrics.comments;
        totals.instagram.shares += igMetrics.shares;
        totals.instagram.saved += igMetrics.saved;
      } catch (err) {
        statusNotes.push(`- ⚠️ **${ep.title}** IG metrik hatası: ${err.message}`);
      }
    }

    const fbInfo = epState.platforms.facebook;
    if (fbInfo && fbInfo.status === 'published' && fbInfo.id && cfg.meta.facebookConfigured) {
      try {
        fbMetrics = await fetchFacebookInsights(cfg, fbInfo.id);
        totals.facebook.count += 1;
        totals.facebook.views += fbMetrics.views;
        totals.facebook.likes += fbMetrics.likes;
        totals.facebook.comments += fbMetrics.comments;
      } catch (err) {
        statusNotes.push(`- ⚠️ **${ep.title}** FB metrik hatası: ${err.message}`);
      }
    }

    const totalViews = (igMetrics ? igMetrics.views : 0) + (fbMetrics ? fbMetrics.views : 0);
    const totalLikes = (igMetrics ? igMetrics.likes : 0) + (fbMetrics ? fbMetrics.likes : 0);
    const totalComments = (igMetrics ? igMetrics.comments : 0) + (fbMetrics ? fbMetrics.comments : 0);

    episodeRows.push({
      title: ep.title,
      igStatus: igInfo ? igInfo.status : 'pending',
      fbStatus: fbInfo ? fbInfo.status : 'pending',
      ttStatus: epState.platforms.tiktok ? epState.platforms.tiktok.status : 'pending',
      igViews: igMetrics ? igMetrics.views : null,
      fbViews: fbMetrics ? fbMetrics.views : null,
      totalViews,
      totalLikes,
      totalComments,
    });

    if (!bestEpisode || totalViews > bestEpisode.totalViews) {
      bestEpisode = { title: ep.title, totalViews, totalLikes, totalComments };
    }
  }

  const publishedEpCount = schedule.episodes.filter((ep) => {
    const es = state.episodes[ep.id];
    if (!es || !es.platforms) return false;
    return Object.values(es.platforms).some((p) => p.status === 'published' || p.status === 'inbox');
  }).length;

  const upcoming = schedule.episodes.filter((ep) => {
    const es = state.episodes[ep.id];
    const done = es && es.platforms && Object.values(es.platforms).every((p) => p.status === 'published' || p.status === 'inbox');
    return ep.enabled && !done;
  });

  const combinedViews = totals.instagram.views + totals.facebook.views + totals.tiktok.views;
  const combinedLikes = totals.instagram.likes + totals.facebook.likes + totals.tiktok.likes;
  const combinedComments = totals.instagram.comments + totals.facebook.comments + totals.tiktok.comments;

  const reportTitle = `📊 Msika Haftalık Sosyal Medya Raporu (${weekLabel})`;
  const lines = [
    `# ${reportTitle}`,
    '',
    `> **Rapor Tarihi:** ${fmtDateTr(now.toISOString(), 'Europe/Istanbul')} (TRT) · **Maliyet:** \`$0/ay\` (GitHub Actions + Ücretsiz Resmi API)`,
    '',
    '## 1. Genel Özet',
    `- **Yayınlanan Bölüm:** ${publishedEpCount} / ${schedule.episodes.length}`,
    `- **Toplam İzlenme (IG + FB + TT):** **${fmtNum(combinedViews)}**`,
    `- **Toplam Beğeni:** **${fmtNum(combinedLikes)}** · **Toplam Yorum:** **${fmtNum(combinedComments)}**`,
  ];

  if (accountStats.igFollowers !== null) {
    lines.push(`- **Instagram Takipçi (@getmsika):** **${fmtNum(accountStats.igFollowers)}**`);
  }
  if (accountStats.fbFollowers !== null) {
    lines.push(`- **Facebook Takipçi:** **${fmtNum(accountStats.fbFollowers)}**`);
  }
  if (bestEpisode && bestEpisode.totalViews > 0) {
    lines.push(`- 🏆 **Haftanın En İyi Bölümü:** **${bestEpisode.title}** (${fmtNum(bestEpisode.totalViews)} izlenme, ${fmtNum(bestEpisode.totalLikes)} beğeni, ${fmtNum(bestEpisode.totalComments)} yorum)`);
  }

  lines.push(
    '',
    '## 2. Platform Bazlı Performans',
    '| Platform | Ölçülen Video | İzlenme | Erişim | Beğeni | Yorum | Paylaşım | Kaydetme |',
    '|---|---:|---:|---:|---:|---:|---:|---:|',
    `| **Instagram Reels** | ${totals.instagram.count} | ${fmtNum(totals.instagram.views)} | ${fmtNum(totals.instagram.reach)} | ${fmtNum(totals.instagram.likes)} | ${fmtNum(totals.instagram.comments)} | ${fmtNum(totals.instagram.shares)} | ${fmtNum(totals.instagram.saved)} |`,
    `| **Facebook Reels** | ${totals.facebook.count} | ${fmtNum(totals.facebook.views)} | — | ${fmtNum(totals.facebook.likes)} | ${fmtNum(totals.facebook.comments)} | — | — |`,
    `| **TikTok** | ${totals.tiktok.count} | ${fmtNum(totals.tiktok.views)} | — | ${fmtNum(totals.tiktok.likes)} | ${fmtNum(totals.tiktok.comments)} | ${fmtNum(totals.tiktok.shares)} | — |`,
    '',
    '## 3. Bölüm Bazlı Durum',
  );

  if (episodeRows.length === 0) {
    lines.push('_Henüz yayınlanan bölüm bulunmuyor. İlk bölüm zamanı geldiğinde (veya manuel tetiklendiğinde) istatistikler burada görünecektir._');
  } else {
    lines.push('| Bölüm | IG | FB | TT | IG İzlenme | FB İzlenme | Toplam Beğeni | Yorum |');
    lines.push('|---|---|---|---|---:|---:|---:|---:|');
    for (const r of episodeRows) {
      lines.push(`| **${r.title}** | \`${r.igStatus}\` | \`${r.fbStatus}\` | \`${r.ttStatus}\` | ${r.igViews === null ? '—' : fmtNum(r.igViews)} | ${r.fbViews === null ? '—' : fmtNum(r.fbViews)} | ${fmtNum(r.totalLikes)} | ${fmtNum(r.totalComments)} |`);
    }
  }

  lines.push('', '## 4. Sıradaki Yayın Takvimi');
  if (upcoming.length === 0) {
    lines.push('✅ Sezon 1’deki tüm bölümler tamamlandı! Sohbette bana **"Sezon 2’yi başlat"** yazabilirsiniz.');
  } else {
    lines.push('| Bölüm | Zambiya (CAT) | Türkiye (TRT) | Platformlar |');
    lines.push('|---|---|---|---|');
    for (const ep of upcoming) {
      lines.push(`| **${ep.title}** | ${fmtDateTr(ep.publishAt, 'Africa/Lusaka')} | ${fmtDateTr(ep.publishAt, 'Europe/Istanbul')} | ${(ep.platforms || []).join(', ')} |`);
    }
  }

  lines.push('', '## 5. Sistem & Bağlantı Durumu', ...statusNotes);
  if (!cfg.meta.instagramConfigured || !cfg.meta.facebookConfigured || !cfg.tiktok.configured) {
    lines.push('', '> 💡 Eksik bağlantıları tamamlamak için depodaki `KURULUM.md` dosyasını açıp ücretsiz API anahtarlarınızı **Settings → Secrets and variables → Actions** altına ekleyin.');
  }

  const markdown = `${lines.join('\n')}\n`;
  fs.mkdirSync(cfg.reportsDir, { recursive: true });
  const reportFileName = `week-${weekLabel}.md`;
  const reportPath = path.join(cfg.reportsDir, reportFileName);
  fs.writeFileSync(reportPath, markdown, 'utf8');

  state.lastReportAt = now.toISOString();
  saveState(cfg.statePath, state);

  console.log(markdown);
  if (!options.skipGithubOutput) {
    appendGithubOutput({
      report_title: reportTitle,
      report_path: path.relative(cfg.rootDir, reportPath),
      week_label: weekLabel,
    });
  }

  return {
    weekLabel,
    reportTitle,
    reportPath,
    markdown,
    totals,
    accountStats,
  };
}

if (require.main === module) {
  generateWeeklyReport().catch((err) => {
    console.error('WEEKLY REPORT ERROR:', err);
    process.exit(1);
  });
}

module.exports = {
  generateWeeklyReport,
  getIsoWeekLabel,
};
