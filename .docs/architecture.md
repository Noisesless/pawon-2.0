# Arsitektur Sistem PAWON

**Pasar Warga Pondokrejo — Platform Marketplace & Layanan Kalurahan**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` — seluruh alert kritis WA ke `admin_phone_2`, Web Push admin paralel `TTL 3600`, timeout Fonnte 12s, & guard registrasi mitra)*

Dokumen ini mendokumentasikan arsitektur teknis aplikasi **PAWON**, mencakup aliran data makro, alur pembayaran Dynamic QRIS EMVCo beserta timeout otomatis, automasi SOP pesanan (`instrumentation.ts` & cron), strategi multi-device (Desktop vs Mobile `/mobile/*` + PWA), integrasi WhatsApp Fonnte, serta sesi autentikasi 14 hari.

---

## 1. Aliran Data Makro (Macro Data Flow)

Sistem PAWON mengadopsi pola **3-Tier Modern Jamstack + Server Instrumentation Worker**:

```mermaid
graph TD
    subgraph Client ["Tier 1: Presentation Layer"]
        Desktop["Desktop Browser (Next.js SSR/Client Components)"]
        Mobile["Mobile Browser / PWA (/mobile/* + public/sw.js)"]
        AdminUI["Pusat Kendali Admin (/admin — 8-Tab Zero-Draft)"]
    end

    subgraph Middleware ["Device Detection & Routing"]
        MW["Next.js Middleware (src/middleware.ts)"]
    end

    subgraph Server ["Tier 2: Business Logic & Automation Layer"]
        AppRouter["Next.js 16 App Router"]
        ServerActions["Server Actions (src/app/actions/*)"]
        QrisEngine["Dynamic QRIS EMVCo Engine (src/lib/qrisEngine.ts)"]
        FinanceEngine["Courier Float & Settlement Engine (src/lib/courierFinanceEngine.ts)"]
        SopEngine["Order SOP & QRIS Timeout Engine (src/lib/orderSopEngine.ts)"]
        Worker["Instrumentation Worker (src/instrumentation.ts) & /api/cron/order-sop"]
    end

    subgraph Backend ["Tier 3: Data & External Services"]
        MySQL[(MariaDB/MySQL — Drizzle ORM)]
        Fonnte[Fonnte API - WhatsApp Gateway]
        Uploads[/public/uploads — aset self-host via /uploads/[filename]/]
    end

    Desktop --> MW
    Mobile --> MW
    AdminUI --> AppRouter
    MW -->|Desktop Path| AppRouter
    MW -->|Rewrite to /mobile/*| AppRouter
    AppRouter --> ServerActions
    AppRouter --> QrisEngine
    ServerActions -->|Drizzle SQL (semua read/write)| MySQL
    ServerActions -->|Dispatch Notifikasi| Fonnte
    ServerActions -->|Upload gambar| Uploads
    Worker -->|1m: Courier Skip & QRIS 20m Timeout| SopEngine
    Worker -->|5m: Cutoff 16.00 WIB & 48h Block| FinanceEngine
    FinanceEngine -->|Rekap Setoran & Blokir Kurir| MySQL
    SopEngine -->|Auto-Cancel / Auto-Complete (CAS)| MySQL
    SopEngine -->|Notifikasi Perubahan SLA| Fonnte
```

### Penjelasan Lapisan:
1. **Presentation Layer (Next.js 16)**:
    - **Server-First Components** untuk beranda, katalog (`stock > 0`), detail produk (termasuk `RelatedProductsMarquee` di `/product/[...slug]` dan `/mobile/product/[...slug]`), kabar kalurahan, dan detail pesanan (`/track/[orderNumber]`, `/mobile/track/[orderNumber]` dengan pengaman `canBuyerCompleteOrder`) membaca lewat helper Drizzle (`src/db/queries.ts`) dan optimasi hero lokal `/hero.webp`.
    - **Client Components** terisolasi untuk keranjang (`CartContext`), `AddToCartButton` (guard `Stok Habis` & `Toko Tutup`), `ImageCropModal` (potong foto produk `1:1` `<canvas>` di `/lapak` & `/admin`), banner/toast tutup (`OutOfServiceBanner`), kartu QRIS dinamis (`DynamicQrisCard`, `TrackQrisPaymentBox`), bintang/ulasan (`OrderReviewForm`, `RatingBadge`), marquee produk sejenis (`RelatedProductsMarquee`), notifikasi instalasi (`PwaInstallToast`), 8 tab `/admin` (termasuk sub-panel Log Aktivitas), `/lapak`, dan `/kurir`.
    - **Optimasi Upload Gambar (`src/components/ImageCropModal.tsx` & `src/lib/imageOptimizer.ts`)**: Saat penjual/admin memilih foto produk, `ImageCropModal` memotong gambar ke rasio `1:1` (`1000×1000`) berbasis `<canvas>` sebelum upload; selanjutnya server memvalidasi (`<= 5 MB`, whitelist MIME) lalu mengompres otomatis ke `.webp` kualitas `82` (maks `1200px`) via `sharp` dan menyajikannya lewat `/uploads/[filename]` (`Cache-Control: immutable`).
2. **Business Logic, Payment & Automation Layer**:
   - **Server Actions (`src/app/actions/*`)**: Mutasi transaksional (checkout, status order, registrasi, buyer login, worker) berjalan di **MariaDB/MySQL via Drizzle** (`src/db/orderRepository.ts`). Sejak Fase 4, seluruh mutasi Admin Center & Portal Penjual/Kurir juga via Drizzle — tidak ada lagi write-path Sanity.
   - **Alur Hybrid COD vs Dynamic QRIS (`order.ts`, `checkout`, `track`)**:
     - **COD**: Pesanan langsung berstatus `processing`, memvalidasi stok produk (`stock > 0` & kecukupan jumlah) saat checkout, otomatis memilih kurir zona terdekat (`1.5 km`) dengan pemerataan order harian + `lastAssignedAt` dan penguncian 1 tugas aktif hingga `delivered` (`courierAssigner.ts`), serta dukungan penunjukan langsung Admin (`adminDirectAssignCourier`) dan pengaman konfirmasi selesai pembeli (`canBuyerCompleteOrder` / `evaluateProductOrderTransition` membatasi penyelesaian pesanan produk ke status `delivering`/`delivered`). Memuat catatan per-item di WA ke penjual & kurir, alamat lapak, serta tautan Google Maps.
     - **QRIS Dinamis (`qrisEngine.ts`, `DynamicQrisCard.tsx`, `TrackQrisPaymentBox.tsx`)**: QRIS hanya dirender setelah tombol **Buat Pesanan** diklik (`status: 'pending'`, `paymentStatus: 'unpaid'`). Pembeli tidak dapat melanjutkan sampai Admin mengonfirmasi pembayaran lunas (`paid`). Kartu QRIS dirender sebagai gambar PNG `<img>` (memuat nomor order & batas waktu WIB) dengan dukungan simpan/bagikan lintas platform: iOS Safari memakai Web Share API `{ files }` tanpa `title`/`text` + penanganan `AbortError`, Android/Desktop memakai unduh `Blob`, dan WebView menampilkan petunjuk tekan-lama. Alert verifikasi QRIS dikirim ke `admin_phone_2` (jika terisi) agar tidak terkena *self-send* WA. Tersedia tombol darurat **Saya Sudah Transfer QRIS** (anti-spam maks `3×`, cooldown `5 menit`, badge `Klaim Transfer (Nx)` di `/admin`), tombol **Chat WA Admin (Konfirmasi Cepat)** (`wa.me`), serta **1× pengingat otomatis menit ke-10** (batas batal otomatis tetap `20 menit`).
   - **Courier Finance Engine (`src/lib/courierFinanceEngine.ts`)**: Mengatur tarif ongkir default (`Rp6.000` = `Rp4.000` upah kurir + `Rp2.000` kas Kalurahan) serta opsi kontribusi kas Kalurahan per item produk (`kalurahanItemFee`, default `Rp0` sehingga harga etalase sama persis dengan harga jual penjual). Kolom `order_items.seller_price` tetap dipertahankan untuk isolasi harga bersih penjual pada order historis, `/lapak`, WA penjual, `Bayar ke Penjual` kurir, dan tutup buku harian `16:00 WIB`, serta menghitung modal kas awal kurir (`Rp100.000`), dana talangan, peringatan `> 24 jam`, pembekuan `> 48 jam`, dan filter `financeLedgerStartedAt`.
   - **Ongkir Multi-Padukuhan & Jarak Pembeli (`src/lib/shippingCalculator.ts`)**: `calculateDusunShipping` menghitung `min(20.000, 6.000 × N padukuhan unik + pembulatan500(max(0, spreadKm − 1,5 km) × 1.500))` dengan split `Rp4.000` upah kurir + `Rp2.000` kas Kalurahan per padukuhan (`kalurahan_fee_amount = 2000`), faktor jalan dinamis `app_settings.shipping_road_factor` (default `1.30`, dapat diatur Admin `1.0–3.0`), dan pembulatan seragam `FEE_ROUNDING_STEP = 500`. `spreadKm` mengambil nilai maksimum antara jarak jalan terjauh antar padukuhan penjual dan jarak jalan terjauh lapak penjual ke titik GPS pembeli (bila mode jarak aktif & koordinat tujuan valid). `PONDOKREJO_DUSUNS` memuat **9 padukuhan resmi** Pondokrejo plus opsi **`LUAR_PONDOKREJO`** (wajib titik GPS; checkout menampilkan `Menunggu GPS` bila belum ada koordinat), disertai `detectOutsidePondokrejoAddress` untuk mendeteksi teks alamat luar desa.
   - **Pembatalan Sebagian per Toko (`src/lib/partialCancel.ts` + `cancelVendorItemsTx`)**: Pada order multi-toko, satu penjual yang kehabisan stok hanya membatalkan **item miliknya sendiri**, bukan seluruh order. Satu transaksi ACID menandai item (`order_items.cancelled_at`), menghitung ulang ongkir untuk vendor yang tersisa (mempertahankan tarif luar kalurahan dan memakai `resolveDusunName`), dan menulis `orders.refund_amount` secara **kumulatif** berdasarkan harga etalase pembeli (`price × qty + shippingRefund`). Pembatalan penuh setelah pembatalan sebagian juga mengakumulasi refund QRIS penuh. Sementara itu, `newProductSubtotal` sisa pesanan dihitung dari `seller_price` (bersih untuk penjual/kurir) dan `newKalurahanFeeAmount` mempertahankan selisih fee item yang tersisa. Ongkir tidak pernah dinaikkan setelah pembatalan; bila item terakhir dibatalkan, order jadi `cancelled` dengan `total_amount = 0`.
     - **Jebakan nominal**: setelah pembatalan, `total_amount` adalah **sisa tagihan**, bukan uang yang dikembalikan. Semua tampilan & pesan refund (admin, pembeli, portal penjual) wajib memakai `resolveRefundDue()` yang membaca `refund_amount` lebih dulu — memakai `total_amount` langsung akan menyebut "Rp0" pada pembatalan penuh. Admin (`adminMarkOrderRefunded`) mengizinkan penandaan selesai refund saat `status === 'cancelled'`, `paymentStatus === 'refund_pending'`, atau `refundAmount > 0` (mendukung refund sebagian pada order aktif/selesai).
     - **Guard**: vendor tanpa item aktif ditolak (celah IDOR), alasan kosong ditolak, order `completed`/`cancelled` ditolak, item yang sudah batal tidak bisa dibatalkan dua kali (idempoten), dan item yang sudah `picked_up_at` ditolak.
     - **Batas waktu pembatalan**: penanda kesiapan per toko (`order_items.vendor_ready_at`, lewat `markVendorItemsReadyTx`) **tidak** mengubah `orders.status`, supaya satu toko yang siap tidak mengunci pembatalan toko lain. Pembatalan baru tertutup saat kurir menandai barang diambil — status `delivering` memanggil `markOrderItemsPickedUpTx` yang mengisi `order_items.picked_up_at`.
     - **Segar data**: portal kurir & penjual memuat ulang saat `visibilitychange`, karena pembatalan bisa terjadi sementara halaman terbuka.
    - **Hemat kuota WA & dual-admin routing (`ISS-064`)**: `admin_phone` (`+62895325586281`) tetap dipegang Admin 1 sebagai bot pengirim Fonnte & chat CS warga (`supportAdminPhone`); seluruh alert kritis WA (verifikasi/klaim/reminder/refund QRIS, tanpa kurir, tolak/timeout semua kurir COD/QRIS, kendala `problem`, kurir dibekukan 48 jam, jasa tanpa WA mitra, & pendaftaran mitra baru) dikirim lewat `resolveAdminAlertPhone(settings)` ke `admin_phone_2` (Admin 2, fallback `admin_phone` bila kosong) agar tidak terkena *self-chat* yang membisukan notifikasi WA. Antrean Fonnte kini memakai timeout `12s` (`AbortController`) tanpa mengubah parameter anti-ban (`delay: '2-5'`, `typing: 'true'`, `duration: '2'`, spacing `600ms`, dedup `60s`). Log non-kritis admin tetap lewat gate `is_admin_wa_log_enabled` (default OFF).
    - **Notifikasi Real-Time Tingkat 1 & 2 (`ISS-061`, `ISS-064`)**: Tingkat 1 memakai auto-polling ringan (20s `/lapak` & `/kurir`, 30s `/admin`) + Web Audio chime & getar (`src/lib/orderAlertSound.ts`, `TrackOrderLiveWatcher.tsx`); badge/chime `/admin` kini ikut menghitung `refund_pending`, `problem`, dan produk `processing`/`shipped` tanpa kurir. Tingkat 2 memakai Web Push PWA fail-safe (`src/lib/webPush.ts`, `TTL: 3600`, `urgency: 'high'`, `/api/push/subscribe` dengan fallback cookie `httpOnly`, `push_subscriptions`, `public/sw.js` `pawon-v6`) yang dipicu paralel via `Promise.allSettled` bersama WA pada seluruh alert kritis admin maupun penugasan ulang kurir (`runCourierReassignSweep`). Catatan iOS: tab Safari/Chrome iOS biasa memblokir Web Push (kebijakan Apple) sehingga admin iPhone tetap mengandalkan WA `admin_phone_2`.
   - **Order SOP & Timeout Worker (`src/lib/orderSopEngine.ts`, `src/instrumentation.ts`)**:
     - **Interval 1 menit (`production`)**: `runCourierTimeoutCheck()` (alihkan tawaran kurir tidak merespons melewati `sopCourierTimeoutMinutes`, klaim atomik CAS `courier_offered_at` via `claimCourierTimeoutSkip`) + `runQrisTimeoutCheck()` (batalkan otomatis pesanan QRIS belum dibayar melewati `sopQrisTimeoutMinutes`, default **20 menit**, dapat diubah via `/admin`, dengan guard CAS `cancelPendingQrisOrder` & WA pemberitahuan ke pembeli).
     - **Interval 5 menit**: `syncDailyCourierSettlements()` (`src/lib/courierSettlementSync.ts` — rekap `16:00 WIB` ber-index unik `legacy_id`, blokir antrean `<= 48 jam` & pencabutan blokir otomatis).
     - **Interval 10 menit**: `runOrderSopEvaluation()` (tutup pesanan kedaluwarsa `pending` 24 jam / `delivered` **2 jam** setelah diterima pembeli / macet 48 jam; `auto_complete_delivered` memakai `finalizeCompletedOrderTx` + `fetchActiveOrderStockItems` untuk pengurangan stok aktif & `fetchCourierFloatCash` untuk `computeOrderFinanceSnapshot` yang akurat; `patchOrder` dengan guard status sebagai pengganti CAS `_rev`).
     - **Audit Trail Aktivitas (`src/lib/activityLogger.ts`)**: Mencatat aksi admin, penjual, kurir, pembeli, dan sistem worker (beserta IP, User-Agent, dan metadata tersanitasi tanpa PIN/token) ke tabel `activity_logs` dengan retensi 90 hari dan pemantauan di `/admin`.
     - **Sweep kurir**: `runCourierReassignSweep()` menugaskan ulang order `processing` yang `courierId = null` (kasus seluruh kurir tidak aktif / round-robin habis) begitu ada kurir tersedia, plus alert kritis `PERLU TUGAS KURIR MANUAL` saat checkout tanpa kurir.
     - **Pemisahan modul bundle**: `sopClassifier.ts` & `courierFinanceEngine.ts` murni (tanpa DB) agar aman diimpor Client Component; `orderSopEngine.ts` & `courierSettlementSync.ts` ber-DB (mysql2 tidak boleh masuk bundle klien).
     - Worker nonaktif otomatis di mode pengembangan (`NODE_ENV !== 'production'`).
3. **Database (MariaDB/MySQL + Drizzle — Fase 0–4)**:
   - Sumber kebenaran order, keuangan kurir, kurir, katalog publik, audit trail, dan pengaturan aplikasi: `src/db/schema.ts` (**18 tabel** termasuk `activity_logs`), `src/db/index.ts` (pool `mysql2` dengan `enableKeepAlive: true`, `keepAliveInitialDelay: 10000`, `maxIdle: 4`, dan `idleTimeout: 30000` di bawah `wait_timeout=60s` MariaDB), `src/lib/dbRetry.ts` (`withDbRetry` 1x retry error soket transien), `src/db/queries.ts` (read path + `buildSearchLikePattern` contains `%keyword%`), `src/db/orderRepository.ts` (write path, kas dengan index unik `courier_settlements.legacy_id`). Data awal dari snapshot `published.ndjson` (`scripts/import-published.mjs`); gambar self-host di `public/uploads/`.
   - Penghapusan paksa dengan `*NameSnapshot` dijaga lewat snapshot nama di baris order SQL (mengantisipasi mutasi katalog yang masih berjalan).
   - **Konvensi zona waktu DB (ISS-045)**: seluruh kolom `datetime` menyimpan **dinding jam UTC** — mapper `datetime` drizzle-orm selalu mengonversi `Date` → `toISOString()`, dan koneksi mysql2 disetel `DB_TIMEZONE='Z'` agar parameter raw SQL (`${new Date()}`) sezona. Perbandingan SQL memakai `UTC_TIMESTAMP()` (bukan `NOW()` yang mengikuti zona server), dan batas filter periode (`utcPeriodStart`) dikonversi −7 jam dari dinding WIB. Konversi ke WIB hanya di lapisan tampilan (`formatWibDateTime`).
4. **Sesi Portal 14 Hari, Gateway WhatsApp, & Perlindungan Operasional**:
   - Token sesi HMAC (`createPortalSessionToken`, TTL 14 hari) tersimpan di `localStorage` untuk Admin (`/admin`), Penjual (`/lapak`), Kurir (`/kurir`), dan Pembeli (`pawon_buyer_session`, otomatis dibuat saat checkout). Sejak Batch 2 & 4 (`4b8f891`, `d107740`, `721c131`), seluruh mutasi & unggah `/lapak`, seluruh aksi portal `/kurir`, riwayat/ganti PIN pembeli (`buyer.ts`), profil pelanggan (`customer.ts`), serta kepemilikan `vendorOrderTransition` (plus token HMAC `role: 'seller'`) diverifikasi ketat di server. Halaman panduan internal `/manual/admin` (`AdminManualClient.tsx`) juga dikunci `verifyAdminSession` dan diblokir di `robots.ts` (`0487b4b`). Endpoint `/api/cron/order-sop` juga *fail-closed* (`500`) di produksi apabila `CRON_SECRET` kosong.
   - Gateway Fonnte mengirim pesan teks bersih (0 emoji UI) dengan parameter jeda acak `delay: '2-5'` detik (anti-ban WhatsApp) dan tautan aksi bertanda tangan HMAC (`?k=...`). Pesan order ke admin dan kurir menyertakan titik GPS tujuan (`orders.destination_lat/lng`) sebagai tautan `maps.google.com/?q=lat,lng` bila koordinat tersedia, atau label jujur `Belum pakai GPS (cek alamat teks; sesuaikan ongkir bila luar Pondokrejo)` bila tidak tersedia. Alert kritis QRIS & refund ikut dikirim ke `admin_phone_2` bila dikonfigurasi.
   - **Penghematan kuota WA admin**: 14 titik *log progres* ke admin (checkout, kurir diterima, diantar, tiba, tutup buku, ringkasan SOP & setoran harian) digunting lewat helper `sendAdminLogNotification` saat `app_settings.is_admin_wa_log_enabled = 0` (default). Notifikasi pembeli/penjual/kurir dan pesan kritis (verifikasi QRIS, refund, `PERLU TUGAS KURIR MANUAL`, semua kurir menolak, alert beku 48 jam) selalu terkirim. Toggle tersedia di **Pusat Kendali → Pengaturan → Log WhatsApp ke Admin**.
   - **Tutup Serentak PAWON (*Out of Service*)**: Tombol 1-klik di header Admin (`adminToggleOutOfService`) mengaktifkan `isMaintenance` seketika, memunculkan banner + toast peringatan publik dan mengunci Checkout di Keranjang, tanpa memutus penyelesaian order yang sudah terlanjur masuk.
   - **Etalase Toko Buka, Paling Laris Dinamis, Format Tampilan Bersih, ETA, & Ulasan**: Katalog beranda menyaring produk/jasa toko tutup (`vendor->isOpen != false`); seksi **Paling Laris** diranking dari frekuensi order nyata (`bestSellers.ts`); teks publik & tautan `wa.me` dinormalisasi lewat `formatDisplay.ts` (Title Case, alamat RT/RW, tanpa emoji mentah); portal `/lapak` & `/kurir` menampilkan riwayat transaksi hari ini dan modal login berlatar gambar hero (`/hero.jpg`); serta pembeli menerima estimasi waktu WIB & dapat memberi ulasan bintang 1–5.

---

## 2. Strategi Hybrid Mobile & PWA

- **Middleware Rewrite (`src/middleware.ts`)**: Mendeteksi `user-agent` mobile dan melakukan *invisible rewrite* ke `/mobile/*` tanpa mengubah URL di address bar.
- **PWA (`public/manifest.json`, `public/sw.js`, `PwaInstallToast.tsx`, `InstallGuideDialog.tsx`)**: Service worker native network-first (`pawon-v4`), ikon Android `192x192` & `512x512`. Deteksi platform & rute terpusat di `src/lib/pwaInstall.ts` (`detectPwaInstallPlatform`, `shouldHidePwaToast`): Android/Chromium memakai `beforeinstallprompt`; iOS/iPadOS (termasuk `MacIntel`+touch untuk iPadOS modern dan WebView in-app) menampilkan panduan manual langsung; **semua platform** dilengkapi tombol tutup **`X`** (`min-w-[36px] min-h-[36px]`) dengan simpan dismiss 7 hari ke `localStorage`, toast disembunyikan pada `/cart`, `/checkout`, detail item (`/product/*`, `/service/*`, `/inkubator/*`), `/order/*`, `/track`, dan portal (`/admin`, `/lapak`, `/kurir`), serta tautan permanen **Cara Pasang Aplikasi** tersedia baik di footer desktop maupun sebagai kartu ringkas di beranda `/mobile` (`hideWhenStandalone`).
- **Ketahanan Hydration & Pasca-Deploy (`chunkRecovery.ts`, `error.tsx`, `global-error.tsx`, `loading.tsx`, `CartContext.tsx`)**: Halaman katalog (`/products`, `/categories`, & `/mobile/*`) memakai skeleton `CatalogSkeleton`; `AppErrorFallback` mendeteksi `ChunkLoadError` / mismatch Server Action pasca-deploy untuk 1x auto-reload aman ber-cooldown 15 detik; `sanitizeStoredCart` membersihkan keranjang `localStorage` lama/korup (termasuk `image` objek Sanity legacy); dan `OutOfServiceBanner` menangkap rejection Server Action lama tanpa unhandled error.
- **Bottom Navigation Bar**: 5 tab mobile (*Beranda*, *Produk*, *Jasa*, *Toko*, *Keranjang*), otomatis disembunyikan pada halaman detail/aksi/checkout (`cleanPath`) agar tidak menutupi tombol aksi bawah.
