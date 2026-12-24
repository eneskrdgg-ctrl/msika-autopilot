'use strict';

const { loadConfig } = require('./config');
const { checkInstagramHealth } = require('./platforms/metaInstagram');
const { checkFacebookHealth } = require('./platforms/metaFacebook');
const { checkTikTokHealth } = require('./platforms/tiktok');

async function runHealthCheck(options = {}) {
  const cfg = loadConfig(options.configOverrides || {});
  const results = [];

  try {
    results.push({ platform: 'instagram', ...(await checkInstagramHealth(cfg)) });
  } catch (err) {
    results.push({ platform: 'instagram', ok: false, configured: true, message: err.message });
  }

  try {
    results.push({ platform: 'facebook', ...(await checkFacebookHealth(cfg)) });
  } catch (err) {
    results.push({ platform: 'facebook', ok: false, configured: true, message: err.message });
  }

  try {
    results.push({ platform: 'tiktok', ...(await checkTikTokHealth(cfg)) });
  } catch (err) {
    results.push({ platform: 'tiktok', ok: false, configured: true, message: err.message });
  }

  // Optional Meta token expiry check when App ID + Secret provided
  if (cfg.meta.pageAccessToken && cfg.meta.appId && cfg.meta.appSecret) {
    try {
      const url = `${cfg.graphBase}/${cfg.apiVersion}/debug_token?input_token=${encodeURIComponent(cfg.meta.pageAccessToken)}&access_token=${encodeURIComponent(`${cfg.meta.appId}|${cfg.meta.appSecret}`)}`;
      const res = await fetch(url);
      const json = await res.json();
      const data = json && json.data;
      if (data) {
        const expText = data.expires_at === 0
          ? 'Kalici (suresi dolmaz!)'
          : new Date(data.expires_at * 1000).toISOString();
        results.push({
          platform: 'meta_token',
          ok: Boolean(data.is_valid),
          configured: true,
          message: `Token gecerli: ${data.is_valid} · Bitis: ${expText}`,
        });
      }
    } catch (err) {
      results.push({ platform: 'meta_token', ok: false, configured: true, message: err.message });
    }
  }

  console.log('\n=== MSIKA AUTOPILOT BAGLANTI KONTROLU ===');
  for (const r of results) {
    const icon = r.ok ? '✅' : (r.configured ? '❌' : '⚠️');
    console.log(`${icon} ${r.platform.toUpperCase()}: ${r.message}`);
  }
  return results;
}

if (require.main === module) {
  runHealthCheck()
    .then((results) => {
      const realFailures = results.filter((r) => r.configured && !r.ok);
      if (realFailures.length > 0) process.exit(1);
    })
    .catch((err) => {
      console.error('HEALTH CHECK ERROR:', err);
      process.exit(1);
    });
}

module.exports = {
  runHealthCheck,
};
