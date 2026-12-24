# Msika Autopilot (`$0/ay` Otonom Yayın & Haftalık Rapor Sistemi)

**GetMsika** (`getmsika.com`) için **hiçbir ücretli aracı servis kullanmadan** (Ayrshare, Upload-Post, Postiz vb. **yok**) tamamen **GitHub Actions + Ücretsiz Resmi Meta Graph API + Ücretsiz Resmi TikTok Content Posting API v2** ile çalışan otonom sistem.

```mermaid
flowchart LR
  R["GitHub Release<br/>(season-1-media MP4s)"] --> A["GitHub Actions<br/>(Her gün 18:30 CAT / 19:30 TRT)"]
  C["campaign/schedule.json<br/>(Antigravity yönetir)"] --> A
  A --> IG["Instagram Reels<br/>(Ücretsiz Meta API)"]
  A --> FB["Facebook Reels<br/>(Ücretsiz Meta API)"]
  A --> TT["TikTok<br/>(Ücretsiz TikTok API v2)"]
  A --> S["state/published.json"]
  W["Haftalık Rapor<br/>(Her Pazar 20:00 TRT)"] --> IG & FB & TT
  W --> I["GitHub Issue + E-posta<br/>(reports/week-YYYY-WXX.md)"]
```

## Öne Çıkanlar
- **Maliyet:** **`$0/ay`** (Public repo olduğu için GitHub Actions sınırsız ve ücretsizdir; Meta ve TikTok resmi API'leri ücretsizdir).
- **Bilgisayarınız kapalıyken çalışır:** Tüm videolar **GitHub Release (`season-1-media`)** altında barındırılır ve her gün **18:30 CAT (19:30 TRT)** saatinde otomatik paylaşılır.
- **Sadece tek seferlik kurulum:** Ücretsiz Meta / TikTok anahtarlarınızı bir kez **GitHub Secrets**'a eklemeniz yeterlidir (detaylar: **[KURULUM.md](./KURULUM.md)**).
- **Haftalık Türkçe Rapor:** Her Pazar **20:00 TRT**'de canlı izlenme, erişim, beğeni, yorum, paylaşım ve kaydetme rakamları toplanıp `reports/` klasörüne kaydedilir ve **GitHub Issue + E-posta** olarak size iletilir.

## Yüklü Kampanya — Sezon 1: *Found on Msika*
| Bölüm | Başlık | Tarih (Zambiya CAT) | Tarih (Türkiye TRT) | Platformlar |
|---|---|---|---|---|
| **Ep 1** | The K 500 Box | 26 Ara 2026 · 18:30 | 26 Ara 2026 · 19:30 | IG, FB, TT |
| **Ep 2** | The Secret Inside | 28 Ara 2026 · 18:30 | 28 Ara 2026 · 19:30 | IG, FB, TT |
| **Ep 3** | Turn Your Drawer Into Kwacha | 30 Ara 2026 · 18:30 | 30 Ara 2026 · 19:30 | IG, FB, TT |
| **Ep 4** | The Copperbelt Connection | 01 Oca 2027 · 18:30 | 01 Oca 2027 · 19:30 | IG, FB, TT |
| **Ep 5** | Zambia's Pocket Market (Finale) | 03 Oca 2027 · 18:30 | 03 Oca 2027 · 19:30 | IG, FB, TT |

## Bana (Antigravity'ye) Verebileceğiniz Komutlar
- *"Haftalık raporu özetle"*
- *"Sezon 2'yi (Livingstone) üretip takvime ekle"*
- *"Ep 2'yi bugün hemen paylaş"*
- *"Yayın saatini değiştir"*
- *"Hata veren bir platform var mı kontrol et"*
