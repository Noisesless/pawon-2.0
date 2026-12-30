# Panduan & Strategi Deployment PAWON

**Pasar Warga Pondokrejo — Target Server, Environment, Worker SOP & Prosedur Rollback**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` — routing seluruh alert kritis WA ke `admin_phone_2`, Web Push admin paralel `TTL 3600`, timeout Fonnte 12s, & guard registrasi publik; 0 migrasi DB baru)*

---

## 1. Deployment Targets

| Target | Tipe Lingkungan | Port Internal | Stack / Runtime | URL Akses |
|---|---|---|---|---|
| **Development** | Lokal (Linux / WSL) | `3100` | Node.js v20+, Turbopack (`npx next dev -p 3100`) | `http://localhost:3100` (atau `http://<LAN_IP>:3100` untuk uji HP) |
| **Production** | Ubuntu VPS (CloudPanel) | PM2 port aktif | Node.js v22 LTS, Next.js 16 Turbopack build, Nginx Reverse Proxy, SSL Let's Encrypt | `https://pawon.pondokrejo.id` |

---

## 2. Environment Mapping (Public-Safe)

| Variable Name | Development (`.env.local`) | Production (CloudPanel / Server Env) | Tingkat Sensitivitas |
|---|---|---|---|
| `DATABASE_URL` | `mysql://<USER>:<PW>@localhost:3306/pawon` | `mysql://<USER>:<PW>@localhost:3306/pawon` (MariaDB CloudPanel) | **Rahasia Server** |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | Alternatif variabel terpisah | Sama | **Rahasia Server** |
| `NEXT_PUBLIC_BASE_URL` | `http://localhost:3100` | `https://pawon.pondokrejo.id` | Publik (pembentukan link WA) |
| `FONNTE_TOKEN` | `<FONNTE_TOKEN>` | `<FONNTE_TOKEN>` | **Rahasia Server** |
| `SEED_FONNTE_TOKEN` | `true` | `true` *(sekali saja saat pertama deploy)* | Flag seed |
| `CRON_SECRET` | *(Opsional di Dev)* | `<RANDOM_STRONG_SECRET>` | **Rahasia Operasional** |
| `ENABLE_ORDER_SOP_WORKER` | `false` *(Default nonaktif)* | Tidak perlu diset *(Otomatis aktif di `production`)* | Guard worker SOP |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | *(Opsional)* | `<GENERATED_VAPID_PUBLIC_KEY>` | Publik (Web Push PWA) |
| `VAPID_PRIVATE_KEY` | *(Opsional)* | `<GENERATED_VAPID_PRIVATE_KEY>` | **Rahasia Server** |
| `VAPID_SUBJECT` | `mailto:admin@pawon.pondokrejo.id` | `mailto:admin@pawon.pondokrejo.id` | Publik (kontak Web Push) |
| `TZ` | `Asia/Jakarta` *(via `npm run dev`)* | `Asia/Jakarta` *(env PM2 / CloudPanel)* | Konfigurasi runtime |
| `NODE_ENV` | `development` | `production` | Flag runtime |

**Zona waktu (wajib sama di dev & production)**

Kolom `datetime` MariaDB tidak menyimpan zona, jadi nilai di-unifikasi ke **UTC wall-clock** (`DB_TIMEZONE = 'Z'`, ISS-045):

- `package.json` tetap memaku `TZ=Asia/Jakarta` pada skrip `dev`, `build`, dan `start`. Jangan hapus prefix ini.
- `src/db/index.ts` memaku `DB_TIMEZONE = 'Z'` (UTC wall-clock agar sezona dengan mapper `datetime` Drizzle), disertai **`enableKeepAlive: true`**, **`keepAliveInitialDelay: 10000`**, **`maxIdle: 4`**, dan **`idleTimeout: 30000`** (di bawah `wait_timeout=60s` MariaDB produksi untuk mencegah `write ECONNRESET`).
- Perbandingan SQL memakai `UTC_TIMESTAMP()` (bukan `NOW()` yang mengikuti zona sesi DB) dan filter periode admin dikonversi lewat `utcPeriodStart`.
- Seluruh tampilan memakai `formatWibDateTime`/`formatWibDate` dari `src/lib/formatDisplay.ts` (`Asia/Jakarta` via `Intl.DateTimeFormat`). Jangan pakai `toLocaleString('id-ID')` tanpa `timeZone`.

*Catatan: variabel Sanity (`NEXT_PUBLIC_SANITY_PROJECT_ID`, `NEXT_PUBLIC_SANITY_DATASET`, `SANITY_API_WRITE_TOKEN`) sudah **tidak dibutuhkan** — Sanity dicabut total di Fase 4. Hapus dari environment server pasca-cutover.*

**Token gateway WhatsApp (Fonnte)**

Token dibaca dari DB lebih dulu, lalu jatuh ke `FONNTE_TOKEN` env ([`resolveFonnteToken`](../src/lib/whatsapp.ts)). Panel Admin akan tetap menampilkan "Belum ada token" bila DB kosong walau env terisi, jadi token perlu masuk ke DB.

- Set `SEED_FONNTE_TOKEN=true` sekali saat deploy pertama. [`seedFonnteTokenFromEnv`](../src/db/orderRepository.ts) menyalin `FONNTE_TOKEN` ke `app_settings.fonnte_token` **hanya bila kolomnya masih kosong**, jadi token yang sudah diisi lewat panel admin tidak pernah tertimpa.
- Setelah token tersimpan, flag boleh dimatikan atau dibiarkan — keduanya aman.
- Kolom `fonnte_webhook_url` sudah dibuang: field itu tidak pernah dibaca kode mana pun dan tidak ada route `/api/webhook/*`. Jalankan sekali di server yang masih punya kolom tersebut:
  ```sql
  ALTER TABLE app_settings DROP COLUMN fonnte_webhook_url;
  ```

---

## 3. Operasional Worker SOP & QRIS Timeout di Production

1. **Di Local Development (`NODE_ENV=development`)**: Interval background nonaktif otomatis agar pengujian lokal tidak memicu penutupan order atau WA ganda ke pengguna produksi.
2. **Di Production (`NODE_ENV=production`)**: `src/instrumentation.ts` menyala otomatis dengan 3 interval utama:
   - **Tiap 1 menit**: `runCourierTimeoutCheck()` (alihkan tawaran kurir tidak merespons) dan `runQrisTimeoutCheck()` (batalkan otomatis pesanan QRIS belum bayar melewati `sopQrisTimeoutMinutes`, default `20` menit).
   - **Tiap 5 menit**: `syncDailyCourierSettlements()` (tutup buku kas harian `16:00 WIB` & blokir tunggakan `> 48 jam`).
   - **Tiap 10 menit**: `runOrderSopEvaluation()` (tutup order `pending` 24 jam, `delivered` **2 jam**, dan macet 48 jam).
3. **External Crontab Backup (Opsional)**:
   ```cron
   */15 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://pawon.pondokrejo.id/api/cron/order-sop > /dev/null
   ```

---

## 4. Checklist Pra-Deployment

- [ ] Seluruh env rahasia (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `FONNTE_TOKEN`, `CRON_SECRET`) terpasang aman di server dan `.env*` tidak ter-track Git. Variabel Sanity sudah tidak diperlukan (Fase 4).
- [x] Database MySQL/MariaDB tersedia dan skema **19 tabel** ter-apply (`db/init.sql`, termasuk `activity_logs`, `push_subscriptions`, & `UNIQUE` `courier_settlements.legacy_id`). Kolom `app_settings.is_admin_wa_log_enabled` (default `0`) terpasang untuk pengetatan kuota WA admin.
- [ ] Instalasi di atas basis lama wajib menjalankan migrasi kolom baru sebelum `npm run build`:
  ```sql
  ALTER TABLE order_items
    ADD COLUMN vendor_ready_at DATETIME NULL,
    ADD COLUMN picked_up_at DATETIME NULL,
    ADD COLUMN seller_price DECIMAL(12,2) NULL AFTER price;

  ALTER TABLE app_settings
    ADD COLUMN IF NOT EXISTS kalurahan_item_fee DECIMAL(12,2) DEFAULT 0 AFTER kalurahan_fee_amount,
    ADD COLUMN IF NOT EXISTS admin_phone_2 VARCHAR(32) NULL AFTER admin_phone,
    ADD COLUMN IF NOT EXISTS shipping_road_factor DECIMAL(4,2) DEFAULT 1.30;

  ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS qris_claimed_at DATETIME NULL,
    ADD COLUMN IF NOT EXISTS qris_claim_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS qris_reminder_10_sent_at DATETIME NULL;

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    role VARCHAR(16) NOT NULL,
    subject_id VARCHAR(64) NOT NULL,
    endpoint VARCHAR(512) NOT NULL,
    endpoint_hash VARCHAR(64) NOT NULL,
    p256dh VARCHAR(255) NOT NULL,
    auth VARCHAR(255) NOT NULL,
    user_agent VARCHAR(255),
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY push_sub_endpoint_hash_uq (endpoint_hash),
    KEY push_sub_role_subject_idx (role, subject_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

  UPDATE app_settings
  SET default_shipping_fee = 6000,
      courier_commission_amount = 4000,
      kalurahan_fee_amount = 2000,
      kalurahan_item_fee = 0
  WHERE id = 1;
  ```
  Kolom `picked_up_at` dipakai sebagai batas tutup pembatalan penjual; order yang sudah `delivering`/`delivered`/`completed` sebaiknya di-backfill agar pembatalan lama tetap tertutup. Sedangkan `seller_price` aman bernilai `NULL` untuk order historis (fallback otomatis ke `price`).
- [ ] Hanya 1 instance PM2 (`pawon-app`) aktif agar worker tidak mengirim WA ganda.
- [ ] `TZ=Asia/Jakarta` terpasang di environment server (PM2 `ecosystem.config.js` / env CloudPanel) agar jam produksi sama dengan jam dev.
- [x] `npx tsc --noEmit`, `npx vitest run` (**25 berkas / 131 uji unit**), dan `npm run build` (`31/31` route termasuk `/api/push/subscribe`) lulus 100% secara lokal.
- [x] `CRON_SECRET` wajib terisi di lingkungan produksi (`/api/cron/order-sop` *fail-closed* `HTTP 500` bila kosong).
- [x] Hardening server produksi: `.npmrc` (`ignore-scripts=true`), backup `.env.local.bak-*` dipindah ke `/home/pondokrejo-pawon/env-backups/` (`chmod 600`/`700`), & Nginx memakai `proxy_hide_header` untuk mencegah duplikasi header `X-Frame-Options` / `X-Content-Type-Options` / `Referrer-Policy`.
- [x] Pengujian go-live selesai (skenario QRIS dinamis, COD >Rp100.000 / dana talangan, reset buku kas, & pemulihan `sopCourierTimeoutMinutes`). Jangan pernah menimpa, me-reset, atau menghapus tabel database MariaDB produksi yang sedang berjalan.
- [x] Di `/admin` tab **Pengaturan & QRIS**, **Timeout QRIS (Menit)** (`20`), **Respons Kurir (Menit)** (dikembalikan untuk go-live), **Selesai Otomatis `delivered` (Jam)** (`2`), **Estimasi Penyiapan/Pengiriman (Menit)** (`15`/`20`), tarif ongkir, dan **QRIS Statis resmi** sudah sesuai kebutuhan operasional. Biarkan **Log WhatsApp ke Admin** dalam posisi **Nonaktif** (hemat kuota); aktifkan sementara hanya saat butuh audit penuh. Gunakan tombol header **Tutup Serentak PAWON** bila ingin menghentikan sementara order baru.

---

## 5. Langkah Deployment (Ubuntu VPS + PM2)

```bash
cd ~/htdocs/pawon.pondokrejo.id
git pull origin main
npm install --ignore-scripts
npm run build
pm2 restart all
pm2 list
```

---

## 6. Verifikasi Pasca-Deployment (Smoke Test)

1. Cek status HTTP `200` pada `/`, `/checkout`, `/track`, `/lapak`, `/kurir`, `/admin`, `/manual/pembeli`, `/manual/penjual`, `/manual/kurir`, dan `/api/version`.
2. Cek aset PWA, Hero & Peta: `/manifest.json`, `/sw.js`, `/pwa-toast.png`, `/hero.webp`, `/logo-pawon.webp`, `/apple-touch-icon.png`, `/favicon.png`, `/icon-192.png`, `/icon-512.png`, `/geo/pondokrejo-boundary.geojson`.
3. Cek `pm2 logs pawon-app --lines 50` untuk memastikan worker startup dan query Drizzle berjalan tanpa error.

---

## 7. Prosedur Rollback Cepat

| Skenario Insiden | Penanganan |
|---|---|
| **Build Gagal di Server** | `git reset --hard HEAD~1` lalu `npm run build && pm2 restart all`. |
| **Worker SOP Terlalu Agresif** | Matikan saklar **SOP Otomatis** di `/admin` → Pengaturan & QRIS (efek langsung tanpa restart server). |
| **Kirim WA Gagal** | Cek `FONNTE_TOKEN` & koneksi device Fonnte; koordinasi tetap tersedia via tautan WA langsung di `/admin`. |
