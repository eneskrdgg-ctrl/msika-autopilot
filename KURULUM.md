# Tek Seferlik Ücretsiz Kurulum Rehberi (`$0/ay`)

Bu sistemde **hiçbir ücretli servis yoktur**. Paylaşımlar doğrudan ücretsiz **Meta Graph API** (Instagram Reels + Facebook Reels) ve ücretsiz **TikTok Content Posting API v2** üzerinden yapılır.

Anahtarlarınızı **hiçbir zaman sohbete yapıştırmayın** — yalnızca bu reponun **Settings → Secrets and variables → Actions** sayfasına ekleyin.

---

## Adım 1 — Instagram Reels & Facebook Reels Bağlantısı (Ücretsiz, Tam Otomatik)

1. [developers.facebook.com/apps](https://developers.facebook.com/apps) adresine gidip **Create App → Business** (veya *Other → Business*) seçin ve ücretsiz bir uygulama oluşturun (örnek ad: `Msika Autopilot`).
2. **Graph API Explorer**'a ([developers.facebook.com/tools/explorer](https://developers.facebook.com/tools/explorer)) girin:
   - Sağ üstte kendi `Msika Autopilot` uygulamanızı seçin.
   - **Permissions** altına şu ücretsiz izinleri ekleyin:
     - `pages_show_list`
     - `pages_read_engagement`
     - `pages_manage_posts`
     - `instagram_basic`
     - `instagram_content_publish`
     - `instagram_manage_insights`
     - `instagram_manage_comments`
   - **Generate Access Token** butonuna tıklayıp Facebook Sayfanızı (**Msika**) ve bağlı Instagram İşletme hesabınızı (**@getmsika**) onaylayın.
3. Bu kısa ömürlü token'ı **süresi hiç dolmayan kalıcı Page Access Token**'a çevirin:
   - Kendi bilgisayarınızda (Node.js ile):
     ```bash
     META_APP_ID=uygulama_id META_APP_SECRET=uygulama_secret META_SHORT_TOKEN=kisa_token node scripts/exchange-meta-token.js
     ```
   - Komut size doğrudan şu 3 değeri ekranda verir:
     - `META_FB_PAGE_ID` *(Msika Sayfa ID: genellikle `1462920000241341`)*
     - `META_IG_USER_ID`
     - `META_PAGE_ACCESS_TOKEN` *(Kalıcı — süresi dolmaz)*
4. Bu 3 değeri GitHub'da **Settings → Secrets and variables → Actions → New repository secret** altına ekleyin.

*(Opsiyonel)* Token süresini Health Check'te görmek isterseniz `META_APP_ID` ve `META_APP_SECRET` değerlerini de ekleyebilirsiniz.

---

## Adım 2 — TikTok Bağlantısı (Ücretsiz Resmi API v2)

> **Not:** TikTok'un yeni uygulamaları inceleme/onay sürecinden geçene kadar `inbox` (Taslak Kutusu) modunda çalışır — video tam saatinde TikTok telefon uygulamanızdaki **Gelen Kutusu / Taslaklar** bölümüne düşer. Uygulamanız onaylandığında `TIKTOK_POST_MODE` değerini `direct` yaparak doğrudan herkese açık yayınlayabilirsiniz.

1. [developers.tiktok.com](https://developers.tiktok.com) adresinde ücretsiz bir geliştirici uygulaması oluşturun.
2. **Products** bölümünden **Login Kit** ve **Content Posting API**'yi ekleyin.
3. `video.upload` *(ve onay sonrası `video.publish`)* + `video.list` *(haftalık izlenme raporu için)* izinlerini açın.
4. OAuth girişiyle aldığınız bilgileri GitHub Secrets'a ekleyin:
   - `TIKTOK_CLIENT_KEY`
   - `TIKTOK_CLIENT_SECRET`
   - `TIKTOK_REFRESH_TOKEN`
   - `TIKTOK_POST_MODE` → `inbox` *(onaydan sonra `direct`)*

> Meta anahtarlarını ekleyip TikTok'u sonraya bırakırsanız bile **Instagram + Facebook** hemen tam otomatik çalışır; TikTok anahtarı eksik olduğu için diğerlerini durdurmaz!

---

## Adım 3 — E-posta ile Haftalık Rapor Bildirimi

Bu repoda sağ üstteki **Watch → Custom → Issues** (veya **All Activity**) seçeneğini açtığınızda:
- Her **Pazar 20:00 TRT**'de otomatik açılan **Haftalık Performans Raporu** doğrudan e-posta kutunuza düşer.
- Olası bir yayın hatasında **Publish Error** uyarısı anında e-posta olarak gelir.

---

## Adım 4 — İlk Sağlık Kontrolü & Test

1. Repo içindeki **Actions** sekmesine girin.
2. Soldan **Health Check** → **Run workflow** deyin; tüm bağlantılar `✅` görünmelidir.
3. **Weekly Report (Sunday)** → **Run workflow** diyerek ilk örnek rapor Issue'nuzu hemen test edebilirsiniz!
