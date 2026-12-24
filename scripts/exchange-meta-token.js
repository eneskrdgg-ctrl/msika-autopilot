'use strict';

/**
 * Zero-dependency helper: converts a short-lived Meta User Access Token into a
 * permanent (never-expiring) Page Access Token and prints the linked Page ID
 * and Instagram Business Account ID.
 *
 * Usage:
 *   META_APP_ID=... META_APP_SECRET=... META_SHORT_TOKEN=... node scripts/exchange-meta-token.js
 */

async function main() {
  const appId = process.env.META_APP_ID;
  const appSecret = process.env.META_APP_SECRET;
  const shortToken = process.env.META_SHORT_TOKEN;
  const apiVersion = process.env.META_API_VERSION || 'v22.0';

  if (!appId || !appSecret || !shortToken) {
    console.error('Kullanim:');
    console.error('  META_APP_ID=... META_APP_SECRET=... META_SHORT_TOKEN=... node scripts/exchange-meta-token.js');
    process.exit(1);
  }

  // Step 1: Exchange short user token for 60-day long-lived user token
  const exUrl = new URL(`https://graph.facebook.com/${apiVersion}/oauth/access_token`);
  exUrl.searchParams.set('grant_type', 'fb_exchange_token');
  exUrl.searchParams.set('client_id', appId);
  exUrl.searchParams.set('client_secret', appSecret);
  exUrl.searchParams.set('fb_exchange_token', shortToken);

  const exRes = await fetch(exUrl);
  const exJson = await exRes.json();
  if (!exRes.ok || !exJson.access_token) {
    throw new Error(`Uzun omurlu token alinamadi: ${JSON.stringify(exJson)}`);
  }

  // Step 2: Fetch Page Access Tokens (never expire when derived from long-lived user token!)
  const accUrl = new URL(`https://graph.facebook.com/${apiVersion}/me/accounts`);
  accUrl.searchParams.set('fields', 'id,name,access_token,instagram_business_account{id,username}');
  accUrl.searchParams.set('access_token', exJson.access_token);

  const accRes = await fetch(accUrl);
  const accJson = await accRes.json();
  if (!accRes.ok || !Array.isArray(accJson.data)) {
    throw new Error(`Sayfa bilgileri alinamadi: ${JSON.stringify(accJson)}`);
  }

  console.log('\n=== BULUNAN FACEBOOK SAYFALARI & INSTAGRAM HESAPLARI ===');
  for (const page of accJson.data) {
    console.log(`\nSayfa: ${page.name}`);
    console.log(`  META_FB_PAGE_ID        = ${page.id}`);
    console.log(`  META_IG_USER_ID        = ${page.instagram_business_account ? page.instagram_business_account.id : '(bagli degil)'}`);
    if (page.instagram_business_account) {
      console.log(`  Instagram Kullanici    = @${page.instagram_business_account.username}`);
    }
    console.log(`  META_PAGE_ACCESS_TOKEN = ${page.access_token}`);
  }
  console.log('\nBu 3 degeri GitHub > Settings > Secrets and variables > Actions bolumune ekleyin.');
  console.log('Uyari: Token degerlerini hicbir zaman sohbete veya GitHub koduna yapistirmayin!');
}

main().catch((err) => {
  console.error('HATA:', err.message);
  process.exit(1);
});
