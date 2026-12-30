# PAWON (Pasar Warga Pondokrejo)

**PAWON** adalah platform marketplace digital resmi milik **Kalurahan Pondokrejo** yang menghubungkan produk UMKM, hasil bumi, dan layanan jasa profesional warga langsung ke pembeli dengan kurir kalurahan terintegrasi.

> **Versi**: `v2.1` · **Branch kerja**: `main` (satu-satunya branch aktif — lihat [Konvensi Versi & Branch](#konvensi-versi--branch))

---

## Fitur Utama

### Marketplace Produk UMKM & Jasa Warga
- **Katalog Toko Buka (`stock > 0`), Paling Laris Dinamis, Produk Sejenis Berjalan & Inkubator**: Produk dan jasa toko tutup (`isOpen == false`) serta produk berstok `<= 0` otomatis disembunyikan dari etalase utama (dan diblokir di keranjang/checkout); seksi **Paling Laris** diranking otomatis dari frekuensi order nyata; halaman detail produk desktop & mobile menampilkan marquee kompak **Produk Sejenis & Terlaris** (`RelatedProductsMarquee`, `aspect-square`); serta penyelesaian pesanan oleh pembeli dikunci hingga tahap pengantaran kurir (`delivering`/`delivered`).
- **Checkout COD & Dynamic QRIS (EMVCo)**:
  - Formulir **Alamat dan Ciri-Ciri / Patokan Rumah** + **ongkir multi-padukuhan & jarak pembeli**: `min(20.000, 6.000 × N padukuhan unik + pembulatan500(max(0, max(jarakPadukuhan, jarakPenjualKePembeli) − 1,5 km) × 1.500))` dengan faktor jalan dinamis (`app_settings.shipping_road_factor`, default `1.30`, dapat diatur Admin) dan pembulatan seragam `Rp500`. Beberapa order dari satu padukuhan tetap `Rp6.000` (`Rp4.000` upah kurir + `Rp2.000` kas Kalurahan); pengiriman ke **Luar Kalurahan Pondokrejo** (`LUAR_PONDOKREJO`) wajib memakai titik GPS (tampilan checkout menunjukkan `Menunggu GPS` hingga koordinat tersedia) dan dilengkapi deteksi kata kunci alamat luar desa (`detectOutsidePondokrejoAddress`). Harga produk di etalase sama persis dengan harga jual penjual (`kalurahanItemFee` default `Rp0`; kolom `order_items.seller_price` tetap terjaga untuk kompatibilitas historis).
  - **Dynamic QRIS**: QRIS dibuat otomatis setelah menekan **Buat Pesanan** (nominal terkunci TLV Tag `54` + CRC-16 + kartu PNG `<img>` yang mendukung **Simpan / Bagikan** via iOS Share Sheet `{ files }`, unduh `Blob` Android/Desktop, dan tekan-lama WebView). Halaman checkout maupun tautan lacak WA (`/track/[orderNumber]` & `/mobile/track/[orderNumber]`) menampilkan QRIS + timer mundur real-time + tombol cek status hingga Admin memverifikasi pembayaran `paid`.
  - **Timeout QRIS Otomatis, Admin 2 & Pengingat Darurat**: Default **20 menit** (tetap 20 menit walau diklaim), dicek tiap 1 menit oleh worker server untuk **1× pengingat otomatis di menit ke-10** dan batal otomatis di menit ke-20. Halaman lacak QRIS dilengkapi tombol **"Saya Sudah Transfer QRIS"** (maks. 3×, cooldown 5 menit, badge prioritas di `/admin`) dan **"Chat WA Admin (Konfirmasi Cepat)"** (`wa.me`) yang mengarah ke **`No. Admin 2`** (`app_settings.admin_phone_2`).
  - **Catatan Pesanan Per Item & Estimasi Waktu/Ulasan**: Pembeli dapat mengisi catatan bebas per item (misalnya tingkat kepedasan atau potongan), melihat perkiraan jam selesai penyiapan & pengiriman (WIB), info kendaraan/plat/WA kurir saat order diterima, serta memberi bintang & ulasan toko/kurir setelah pesanan selesai.
- **Pembatalan Sebagian & Link WA Per Toko (`ISS-060`)**: Baik melalui portal `/lapak` maupun tautan aksi WhatsApp (kini membawa `vendorId` dalam HMAC token), satu penjual yang kehabisan stok pada order multi-toko hanya membatalkan **item miliknya sendiri** — toko lain tetap diproses. Penjual menandai kesiapan per toko (`order_items.vendor_ready_at`); status global baru naik ke `shipped` setelah semua toko aktif siap (menghemat 2–4 pesan WA). Pembatalan berjalan dalam satu transaksi DB (`FOR UPDATE` anti double-refund), mempertahankan ongkir luar kalurahan, mencatat refund kumulatif di `orders.refund_amount`, dan mengirim alert refund QRIS kritis ke `admin_phone_2 || admin_phone`. Pembatalan baru tertutup saat kurir menandai barang diambil (`order_items.picked_up_at`). Order `completed` tidak bisa dibatalkan.
- **Konfirmasi Dalam Aplikasi (PWA-Safe)**: Portal kurir memakai `<dialog>` asli (Top Layer) alih-alih `confirm()` bawaan yang tidak menanggapi sentuhan di WebView, plus banner error inline saat aksi gagal. Portal kurir & penjual memuat ulang data saat halaman kembali aktif sehingga pembatalan terbaru langsung terlihat.
- **Tampilan Publik Terstandar (`formatDisplay.ts`)**: Nama toko/produk, alamat RT/RW desa, dan tautan `wa.me` otomatis dirapikan dan dibersihkan dari ikon emoji mentah tanpa merusak data CMS.

### Pusat Kendali Admin Zero-Draft (`/admin`)
- **Kontrol Cepat & 8-Tab Manajemen Langsung**: Tombol 1-klik **Tutup Serentak PAWON** (*Out of Service* banner/toast & blokir checkout baru) di header Admin; kelola **Pesanan**, **Keuangan Kurir** (kas awal `Rp100.000`, ongkir `Rp6.000` split `Rp4.000` upah kurir + `Rp2.000` kas Kalurahan, opsi `kalurahanItemFee` default `Rp0`, cutoff `16:00 WIB`, dana talangan, & blokir `> 48 jam`), **Mitra, Data Warga & Moderasi Ulasan** (tabel + ekspor CSV + **pop-up peringatan data mitra belum lengkap** otomatis sekali per sesi dengan tombol **Lengkapi**), **Peta UMKM** (Leaflet + GeoJSON batas Pondokrejo), **Katalog & Kategori**, **Konten & Banner**, **Inkubator UMKM**, dan **Pengaturan & QRIS** (`Timeout QRIS`, `Respons Kurir`, `Estimasi Penyiapan/Pengiriman`, `kalurahanItemFee`). Panduan internal `/manual/admin` disembunyikan dari halaman publik, diblokir di `robots.txt`, dan dikunci sesi Admin.
- **Antrean Kurir Zona Terdekat (`1.5 km`), Kunci 1 Order, & Tunjuk Langsung**: Pemilihan kurir mempertimbangkan alamat/koordinat rumah kurir vs lapak penjual dengan pemerataan order harian serta penguncian 1 tugas aktif hingga `delivered`; Admin dapat menunjuk langsung kurir kapan saja (`adminDirectAssignCourier`).
- **Force Delete History-Preserving**: Penghapusan katalog/mitra tetap menjaga histori pesanan melalui snapshot nama arsip (`*NameSnapshot`).

### Portal Mandiri, Sesi 14 Hari & Adaptive Mobile (PWA)
- **Portal Penjual (`/lapak`) & Portal Kurir (`/kurir`)**: Latar login gambar hero (`/hero.jpg`), login WA (`08`/`628`) + PIN sesi persisten 14 hari (seluruh aksi mutasi & unggah `/lapak`, portal `/kurir`, riwayat/PIN pembeli, dan profil pelanggan dilindungi token sesi HMAC), tombol **Kembali ke Beranda**, ringkasan **Riwayat Hari Ini** (memfilter item batal), manajemen produk/jasa, serta info kendaraan/foto/alamat kurir.
- **Auto-Login Riwayat Pembeli (`/track`)**: Sesi 14 hari otomatis tersimpan saat checkout sehingga riwayat pesanan langsung tampil pada perangkat yang sama.
- **Adaptive Mobile, Suara Notif & Web Push PWA (`public/sw.js` `pawon-v6`, `manifest.json`)**: Middleware rewrite ke `/mobile/*`, BottomNav 5 tab, auto-polling + chime suara/getar in-app di `/lapak`, `/kurir`, `/admin` (ikut menghitung `refund_pending`, `problem`, & produk tanpa kurir), & `/track` (0 library, 0 kuota WA), serta Web Push PWA fail-safe (`web-push` + VAPID opsional, `TTL: 3600`, `urgency: 'high'`, paralel dengan seluruh alert kritis WA ke `admin_phone_2` agar Admin 1 & Admin 2 sama-sama menerima notifikasi). Catatan: di iPhone/iPad, tab Safari/Chrome biasa tidak mendukung Web Push (batasan OS Apple) sehingga alert iOS mengandalkan WA `admin_phone_2`. Toast instalasi punya tombol `X` di semua platform dan tersembunyi di `/cart`, `/checkout`, detail item, `/track`, & portal; disertai auto-recovery chunk skew (`error.tsx`/`global-error.tsx`) dan skeleton katalog (`loading.tsx`).

---

## Tech Stack

- **Framework**: [Next.js 16](https://nextjs.org/) (App Router + Turbopack, TypeScript 5)
- **Crop Tool `1:1`, Optimasi Gambar WebP & Aset Hero**: Pemotong foto produk rasio `1:1` berbasis `<canvas>` (`ImageCropModal`) aktif di Portal Penjual & Admin agar kartu `aspect-square` seragam; seluruh unggahan gambar otomatis dikompres ke format `.webp` kualitas `82` (`max 1200px`) via `imageOptimizer.ts`, dan hero beranda memakai `/hero.webp` dengan `sizes` responsif.
- **Audit Trail Aktivitas (`activity_logs`)**: Mencatat aksi admin, penjual, kurir, pembeli, dan worker beserta IP, User-Agent, & metadata tersanitasi ke tabel `activity_logs` (retensi 90 hari) yang dapat dipantau dari tab Pengaturan `/admin`.
- **Database**: MariaDB/MySQL + [Drizzle ORM](https://orm.drizzle.team/) + `mysql2` (`src/db/schema.ts`, **19 tabel** termasuk `activity_logs` & `push_subscriptions`) — migrasi dari Sanity selesai penuh Fase 0–4 (ADR-008)
- **Styling**: [Tailwind CSS v4](https://tailwindcss.com/) (`--vibe-*` tokens & Android 3M `--bp-android-*`)
- **UI, Peta & QR**: [Lucide React](https://lucide.dev/) (0 raw emoji UI), [Leaflet](https://leafletjs.com/), [`qrcode.react`](https://www.npmjs.com/package/qrcode.react)
- **Testing**: [Vitest v4](https://vitest.dev/) & React Testing Library (**131 uji unit pada 25 berkas** + harness E2E live `npm run test:e2e` yang menguji DB & gateway WA nyata)
- **WhatsApp Gateway**: Fonnte API (teks bersih tanpa emoji UI, jeda acak `delay: '2-5'` detik anti-ban; pesan order menyertakan titik GPS tujuan sebagai tautan maps bila koordinat tersedia, atau keterangan jujur `Belum pakai GPS` bila kosong; log progres admin di-gate `is_admin_wa_log_enabled` untuk menghemat kuota — default nonaktif; alert kritis QRIS/refund ikut dikirim ke `admin_phone_2` bila terisi)
- **Deployment**: Ubuntu VPS (CloudPanel + Nginx Reverse Proxy + PM2)

---

## Dokumentasi Lengkap (10 Berkas SSOT di `.docs/`)

1. [Arsitektur Sistem](.docs/architecture.md) — Aliran data makro, hybrid COD/QRIS, worker timeout, & PWA.
2. [Inventaris Tech Stack](.docs/tech-stack.md) — Paket produksi/dev `package.json`, SHA-256 lockfile, & inline engines.
3. [Spesifikasi API & Server Actions](.docs/api-spec.md) — Endpoint `/api/*`, library engines, & seluruh Server Actions.
4. [Skema Database](.docs/database.md) — Skema MySQL/Drizzle (**19 tabel**) & ERD dokumen Sanity legacy.
5. [Peta Rute & Middleware](.docs/routes.md) — Rute desktop, subpath `/mobile/*`, cron endpoint, `/api/push/subscribe`, & `instrumentation.ts`.
6. [Tinjauan Kualitas Kode](.docs/quality_review.md) — Hasil `tsc`, Vitest (**25 berkas / 131 uji unit** + 21 uji E2E), pengamanan HMAC endpoint & action, serta catatan modernisasi Next.js 16.
7. [Graf Dependensi](.docs/dependency-graph.md) — Modul inti dan peta keterikatan komponen.
8. [Panduan Deployment](.docs/deployment.md) — Mapping env public-safe, worker SOP produksi, & prosedur rollback.
9. [Pelacak Isu Teknis](.docs/issues.md) — Isu terbuka (`ISS-*`) & riwayat penyelesaian terkini.
10. [Sistem Desain Visual](.docs/design-system.md) — Token CSS `:root`, tipografi, ikonografi `lucide-react`, & Android 3M.

*(Dokumen panduan Word operasional tersedia di [`SOP_PAWON_Admin_Penjual_Kurir.docx`](SOP_PAWON_Admin_Penjual_Kurir.docx) dan [`Penjelasan_Sistem_Antrean_dan_Keuangan_Kurir_PAWON.docx`](Penjelasan_Sistem_Antrean_dan_Keuangan_Kurir_PAWON.docx).)*

---

## Konvensi Versi & Branch

| Versi | Tag Git | Titik Acuan |
|---|---|---|
| `v2.0` | `v2.0` | Commit `70ee49b` — batas era Sanity: migrasi SOP & settlement ke MySQL/Drizzle dengan CAS atomik (Fase 3). Sanity resmi dicabut pada Fase 4 (`5f421a3`). |
| `v2.1` | `v2.1` | Normalisasi **9 padukuhan resmi**, formula ongkir multi-padukuhan, & filter label peta admin (ISS-033). |

**Aturan branch**: seluruh pekerjaan sekarang dikerjakan langsung di **`main`** — satu-satunya branch aktif. Branch fitur lama (`feat/sql-migration`) sudah dihapus setelah di-merge. Branch `dependabot/*` dari remote tidak dipakai.

```bash
# Alur kerja yang benar
git checkout main
git pull
# ... kerjakan & commit ...
git push origin main
git tag -a v2.1 -m "..." && git push origin v2.1
```

---

## Instalasi & Pengembangan Lokal

1. **Clone & Instal Dependensi**:
   ```bash
   git clone https://github.com/Noisesless/pawon-2.0.git
   cd pawon-2.0
   npm install --ignore-scripts
   ```

2. **Konfigurasi `.env.local`** *(jangan pernah commit berkas `.env*`)*:
   ```env
   # Database (WAJIB — Fase 0+)
   DATABASE_URL="mysql://<USER>:<PASSWORD>@<HOST>:3306/pawon"
   # atau variabel terpisah: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME

   # Sanity sudah dicabut total (Fase 4) — tidak ada variabel Sanity yang dibutuhkan lagi
   NEXT_PUBLIC_BASE_URL="http://localhost:3100"
   FONNTE_TOKEN="<FONNTE_TOKEN>"
   CRON_SECRET="<CRON_SECRET_OPSIONAL>"
   ENABLE_ORDER_SOP_WORKER="false"

   # Web Push Notification PWA (opsional; buat sekali via: npx web-push generate-vapid-keys)
   NEXT_PUBLIC_VAPID_PUBLIC_KEY=""
   VAPID_PRIVATE_KEY=""
   VAPID_SUBJECT="mailto:admin@pawon.pondokrejo.id"
   ```
   Skema DB dibuat via `db/init.sql` + data awal dari `scripts/import-published.mjs` (snapshot `published.ndjson`).

3. **Jalankan Server Pengembangan (Port `3100`)**:
   ```bash
   npx next dev -p 3100
   ```

4. **Pemeriksaan Tipe & Unit Test**:
   ```bash
   npx tsc --noEmit
   npx vitest run
   ```
5. **E2E Live (opsional — menyentuh DB & gateway WA nyata)**:
   ```bash
   npm run test:e2e
   ```

---

## Verifikasi & Pengetesan (2026-12-24)

- **Panduan, modal mitra, fix `dusun` & SEO (`0487b4b`, 2026-12-24)**: `tsc --noEmit` (0 error), `eslint` (0 error pada file tersentuh), **126/126 unit test lulus** (**24 berkas**, termasuk `incompletePartners.test.ts`), dan build produksi VPS Nargaroth bersih (`31/31` route, **16/16** endpoint & aset termasuk `/og-image.jpg`, `/robots.txt`, `/sitemap.xml`, & `/manual/*` `HTTP 200`).
- **Unit test, audit keamanan & build produksi sebelumnya (`721c131`, 2026-12-24)**: `npx tsc --noEmit` (0 error), **124/124 unit test lulus** (**23 berkas**, `./node_modules/.bin/vitest run --dir src` — mencakup jarak pembeli & faktor jalan dinamis `shipping_road_factor`, guard `LUAR_PONDOKREJO`, `partialCancel` & pembulatan `Rp500`, penegakan token sesi HMAC di `/lapak`, `/kurir`, `/track`, & profil pelanggan, serta 4 fix audit regresi), dan build produksi VPS Nargaroth bersih (`31/31` route, seluruh 8 endpoint utama `HTTP 200`).
- **Pemeriksaan build, go-live & live**: `npx tsc --noEmit` 0 error, `next build` (31/31 route) bersih; verifikasi skenario QRIS dinamis, COD >Rp100.000 (dana talangan), reset buku kas, pemulihan `sopCourierTimeoutMinutes`, guard penyelesaian pembeli, crop foto `1:1`, filter stok `> 0`, hardening Nginx + `.npmrc`, serta cek rute produksi (`/`, `/products`, `/product/siomay-o42i3` desktop & mobile iOS Safari) lulus `HTTP 200`.
- **E2E live** (DB MariaDB nyata + gateway WA Fonnte nyata, data uji Toko/Kurir/Produk Dev Test + vendor Banjararjo/Dukuh): 21/21 lulus — alur COD lengkap (checkout → antrean kurir → selesai), QRIS (pending → paid → kurir ditugaskan, double-confirm ditolak), batal jual (COD & QRIS `refund_pending`), anti-stale magic link, round-robin kurir, perhitungan jarak ongkir, pembatalan sebagian per toko (IDOR, idempoten, rollback ACID, refund kumulatif), dan rute HTTP dev. Dijalankan dengan:
  ```bash
  npm run test:e2e
  ```
  *Perhatian: harness ini mengirim pesan WhatsApp nyata dan menulis ke DB — tidak ikut `npm test` default (ekstensi `.e2e.ts`). Butuh dev server di `http://localhost:3100` (bisa dioverride via `E2E_BASE_URL`).*
- **Verifikasi produksi 2026-12-14** (`verify-gate.sh --fix` + 4 skenario berjalan di server, WA terkirim sungguhan): ongkir 1 padukuhan `Rp6.000`, 2 padukuhan `Rp12.000`; order 3 toko dengan 2 pembatalan → subtotal `Rp5.000`, ongkir `Rp6.000`, refund kumulatif `Rp109.000`, order tetap hidup dengan satu nomor; pembatalan sesudah barang diambil kurir ditolak.
- **Audit keamanan dependensi** (`npm audit`): 13 kerentanan pada dependensi produksi (5 high, 7 moderate, 1 low), mayoritas di rantai build-time (`next-pwa` → `workbox-build` → `@rollup/plugin-terser`, `browserslist`, `glob`). Details: [ISS-030 di issues.md](.docs/issues.md).
- **Temuan perilaku faktual**: stok berkurang saat order `completed` (bukan saat checkout — tanpa reservasi); refund hanya untuk QRIS yang sudah `paid`.
- **Kuota WhatsApp**: log progres ke admin (14 titik) di-gate `app_settings.is_admin_wa_log_enabled` (default `0`/nonaktif) supaya kuota Fonnte cukup untuk ±23 order/hari pada paket 10.000 pesan. Pesan kritis (verifikasi QRIS, refund, penugasan kurir manual, serta seluruh notifikasi pembeli/penjual/kurir) tetap terkirim. Details: [ISS-032 di issues.md](.docs/issues.md).

---

**PAWON** — *Membangun Kalurahan dari Tetangga.*  
© 2026 Pemerintah Kalurahan Pondokrejo.
