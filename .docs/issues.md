# Pelacak Isu & Catatan Teknis (Issues Tracker)

**Pasar Warga Pondokrejo — Pelacakan Masalah, Bug, & Riwayat Penyelesaian**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` routing seluruh alert kritis WA ke `admin_phone_2`, Web Push admin paralel `TTL 3600`, fix bug `problem`, timeout Fonnte 12s, & guard anti-spam registrasi mitra)*

---

### [ISS-064] Alert Kritis WA Admin 2, Web Push Admin Paralel, Fix `problem`, Timeout Fonnte, & Guard Registrasi Publik (2026-12-30)
- **Status**: RESOLVED *(verifikasi lokal `25/25` file / `136/136` test, `tsc --noEmit` 0 error, `next build` 30/30 halaman; commit & deploy Nargaroth)*
- **Komponen**: `src/lib/{whatsapp,webPush,registrationGuard,orderSopEngine,courierSettlementSync,paymentSettings}.ts`, `src/app/actions/{order,admin,vendor,courier,service-order,vendor-portal}.ts`, `src/app/api/push/subscribe/route.ts`, `src/db/adminRepository.ts`, `src/app/admin/_components/AdminSettingsQrisTab.tsx`, `src/__tests__/adminWaLog.test.ts`
- **Akar Masalah**: `admin_phone` (`+62895325586281`) adalah nomor device Fonnte sekaligus dipegang Admin 1, sehingga WhatsApp membisukan pesan *self-chat*. Alert kritis non-QRIS (tanpa kurir, tolak/timeout semua kurir COD, kurir dibekukan 48 jam, pendaftaran mitra baru) masih dikirim ke `admin_phone`; laporan kendala (`problem`) hanya masuk log info OFF; Web Push admin baru aktif di 2 event QRIS & tertahan antrean Fonnte; `fetch` Fonnte tanpa timeout; `TTL` push terlalu pendek (`180s`); badge `/admin` belum menghitung `refund_pending`/`problem`/produk tanpa kurir; dan pendaftaran publik belum memiliki dedup/cooldown.
- **Solusi**:
  1. Tambah `resolveAdminAlertPhone(settings)` (`adminPhone2 || adminPhone || '+62895325586281'`) dan `AbortController` timeout `12s` pada `fetch` Fonnte (`src/lib/whatsapp.ts`) — parameter anti-ban (`delay: '2-5'`, `typing: 'true'`, `duration: '2'`, spacing `600ms`, dedup `60s`) tetap utuh.
  2. Tambah `sendAdminWebPush()`, naikkan `TTL` ke `3600s` + `urgency: 'high'` (`src/lib/webPush.ts`), dan jalankan seluruh 12 titik alert kritis admin secara paralel via `Promise.allSettled([sendAdminWebPush(...), sendWhatsAppNotification(...)])`.
  3. Perbaiki bug `newStatus === 'problem'` agar mengirim alert kritis (dengan guard idempoten `problem → problem`), tambah Web Push kurir di `runCourierReassignSweep`, dan tambah alert admin saat pesanan jasa tidak memiliki WA penyedia jasa.
  4. Perbarui `saveAppSettings` memakai `normalizePhoneTo62()` (tolak `adminPhone2 === adminPhone` atau `< 8 digit`), perbarui fallback cookie valid di `/api/push/subscribe`, dan perluas `countAdminOrdersNeedingAction()` untuk `refund_pending`, `problem`, dan produk `processing`/`shipped` tanpa kurir (`orderCategory <> 'service'`).
  5. Tambah `src/lib/registrationGuard.ts` (validasi format WA, cooldown `5 menit` per nomor per role, plafon burst `15/jam` per role) di `registerVendor` & `registerCourier` (`name`/`phone` wajib).
  6. **Temuan log PM2 produksi (`web-push` v4)**: `import('web-push').default` bernilai `undefined` di Turbopack/ESM (`hasDefault: false`), sehingga seluruh Web Push di produksi gagal diam-diam (`Cannot read properties of undefined (reading 'setVapidDetails')`). Diperbaiki di `src/lib/webPush.ts` dengan resolusi namespace `mod` + fallback `mod.default`.

---

### [ISS-059] Pembaruan Panduan, Proteksi `/manual/admin`, Modal Data Mitra, Fix `dusun` Toggle Cepat, & SEO (2026-12-24)
- **Status**: RESOLVED (`0487b4b`, deployed ke Nargaroth)
- **Komponen**: `src/app/manual/{admin,pembeli,penjual,kurir}/page.tsx`, `src/app/manual/admin/_components/AdminManualClient.tsx`, `src/app/admin/page.tsx`, `src/app/admin/_components/{AdminIncompletePartnersModal,AdminPartnersTab}.tsx`, `src/lib/incompletePartners.ts`, `src/__tests__/incompletePartners.test.ts`, `src/app/robots.ts`, `public/og-image.jpg`, `src/app/layout.tsx`, `src/app/{products,services,vendors,categories,info,inkubator}/page.tsx`, `src/app/inkubator/[slug]/page.tsx`, `src/app/{register-vendor,register-courier}/layout.tsx`
- **Deskripsi & Solusi**: (1) Keempat halaman `/manual/*` diperbarui selaras fitur & label UI terbaru (`admin` ditulis ulang dari era Sanity v1.0); (2) `/manual/admin` dihapus dari layar login publik, dipindah ke header internal setelah login, dikunci `verifyAdminSession` (`noindex, nofollow`), dan masuk `Disallow` di `robots.txt`; (3) tambah modal `<dialog>` `AdminIncompletePartnersModal` + banner buka ulang untuk menyorot kurir/toko tanpa `No. WA`, `Padukuhan`, `Alamat`, atau `Titik GPS`; (4) `handleQuickToggleVendor` kini meneruskan `dusun: vendor.dusun || ''` agar tidak tertimpa `null`; (5) tambah `public/og-image.jpg` (`1200×630`), metadata + `canonical` + OG/Twitter di 8 halaman daftar utama, dan `twitter` card di `/inkubator/[slug]`.
- **Verifikasi**: `tsc --noEmit` 0 error, `eslint` 0 error pada file tersentuh, `vitest` 24/24 file (`126/126` lulus), build VPS Nargaroth (`31/31` route), **16/16** endpoint & aset `HTTP 200`, `robots.txt` memuat `Disallow: /manual/admin`.

---

### [ISS-058] 4 Temuan Audit Regresi Pasca Batch 1–4 (2026-12-24)
- **Status**: RESOLVED (`721c131`, deployed ke Nargaroth)
- **Komponen**: `src/app/actions/{admin,vendor-portal}.ts`, `src/app/{checkout,mobile/checkout}/page.tsx`, `src/db/orderRepository.ts`, `src/lib/orderSopEngine.ts`
- **Deskripsi & Solusi**: (1) `adminMarkOrderRefunded` sebelumnya memblokir refund sebagian pada order aktif/selesai — kini mengizinkan `status === 'cancelled' || paymentStatus === 'refund_pending' || Number(refundAmount || 0) > 0`; (2) `vendorOrderTransition` kini memverifikasi kepemilikan order (`verifyVendorOwnsOrder`), mengevaluasi `evaluateProductOrderTransition(..., role: 'seller')`, dan meneruskan token HMAC `role: 'seller'`; (3) checkout desktop/mobile melewati `estimateOrderShipping` dan menampilkan `Menunggu GPS` saat `LUAR_PONDOKREJO` belum punya koordinat; (4) `auto_complete_delivered` SOP memanggil `fetchCourierFloatCash` agar `exceededFloatCash` akurat.
- **Verifikasi**: `tsc --noEmit` 0 error, `vitest run --dir src` 23/23 file (124/124 lulus), build produksi VPS Nargaroth bersih (`31/31` route), 8/8 endpoint `HTTP 200`.

### [ISS-057] Hardening Batch 1–4: Filter Item Batal, Stok/Refund SOP, CAS Ulasan, Cron Fail-Closed, & Token HMAC Portal (2026-12-24)
- **Status**: RESOLVED (`66a29ed`, `4b8f891`, `bb4f952`, `d107740`, deployed ke Nargaroth)
- **Komponen**: `src/app/actions/{admin,courier,order,service-order,vendor,vendor-portal,vendor-products,vendor-services,courier-portal,buyer,customer,reviews}.ts`, `src/app/api/cron/order-sop/route.ts`, `src/db/{adminRepository,orderRepository}.ts`, `src/lib/orderSopEngine.ts`, komponen portal `/lapak`, `/kurir`, `/track`, & `/checkout`
- **Solusi**:
  1. Batch 1 (`66a29ed`): filter `isNull(orderItems.cancelledAt)` pada 6 query; auto-complete SOP pakai `finalizeCompletedOrderTx` + snapshot keuangan; refund QRIS kumulatif pada batal penuh setelah batal sebagian; guard item kosong di `adminRecoverCancelledQrisOrder`; alert kritis QRIS/refund ikut ke `adminPhone2`; guard jam operasional di `createServiceOrder`; `resolveDusunName` di `registerCourier`.
  2. Batch 2 (`4b8f891`): penegakan token sesi HMAC di seluruh mutasi & upload `/lapak`.
  3. Batch 3 (`bb4f952`): `filterOrdersForVendor` pakai `i.vendorId || i.product?.vendorId`; `getVendorDailyHistory` saring `!it.cancelledAt`; `insertAdminSettlement` perbarui seluruh snapshot saat duplicate key; `markOrderReviewed` CAS atomik sebelum `insertReview`; `registerVendor` pakai `sanitizeSlug(name, true)`; `/api/cron/order-sop` *fail-closed* `500` di produksi bila `CRON_SECRET` kosong.
  4. Batch 4 (`d107740`): penegakan token sesi HMAC di portal `/kurir`, riwayat/PIN pembeli (`buyer.ts`), dan profil pelanggan (`customer.ts`).

### [ISS-056] Ongkir Jarak Pembeli (`ORD-UYH4F2IHH`), Faktor Jalan Dinamis, Guard Luar Desa, & Bug Batal Sebagian (2026-12-24)
- **Status**: RESOLVED (`0954922`, `7e5612a`, deployed ke Nargaroth)
- **Komponen**: `db/init.sql`, `src/db/{schema,queries,orderRepository}.ts`, `src/lib/{shippingCalculator,partialCancel,whatsapp}.ts`, `src/app/actions/{admin,order,vendor-portal}.ts`, `src/app/{checkout,mobile/checkout,admin}/page.tsx`, `AdminSettingsQrisTab.tsx`, `VendorDashboard.tsx`
- **Deskripsi & Solusi**: Keluhan jarak `>5 km` tetap `Rp6.000` pada `ORD-UYH4F2IHH` terjadi karena `calculateDusunShipping` sebelumnya hanya menghitung jarak antar padukuhan penjual tanpa jarak ke pembeli. Diperbaiki dengan menyertakan jarak jalan terjauh penjual→pembeli (`app_settings.shipping_road_factor`, default `1.30`, dinamis di `/admin`), opsi dropdown `LUAR_PONDOKREJO` wajib GPS, `detectOutsidePondokrejoAddress`, dan label WA jujur `Belum pakai GPS`. Dilanjutkan perbaikan (`7e5612a`): jaga tarif luar kalurahan saat batal sebagian, `resolveDusunName`, guard refund QRIS `paid`, total checkout otoritatif server, pembulatan `Rp500` seragam, dan cek token penjual pada `cancelVendorItems`.

---

### [ISS-054] Klaim Darurat QRIS, Nomor WA Admin 2, & Pengingat Otomatis Menit ke-10 (2026-12-20)
- **Status**: RESOLVED (`fa3a9a1`, deployed ke Nargaroth)
- **Deskripsi**: Kasus `ORD-QKDD2NGMK` terlanjur batal otomatis karena WA alert QRIS dikirim ke nomor sendiri (`62895325586281` ➜ `62895325586281`).
- **Solusi**: Tambah kolom `app_settings.admin_phone_2` (diisi `+6287742203602` di produksi) + form di `/admin`, tombol darurat **"Saya Sudah Transfer QRIS"** (`claimQrisPayment`, cooldown 5 menit, maks 3×), tombol **"Chat WA Admin (Konfirmasi Cepat)"** (`wa.me`), badge `Klaim Transfer (Nx)` di `/admin`, dan 1× pengingat otomatis menit ke-10 (`qris_reminder_10_sent_at`). Batas auto-cancel tetap **20 menit**.

### [ISS-055] Bug Lama Force Delete MariaDB (`||` Concat) & Duplicate Settlement (2026-12-20)
- **Status**: RESOLVED (`b995438`, deployed ke Nargaroth)
- **Deskripsi**: Log PM2 mencatat `ER_TRUNCATED_WRONG_VALUE` akibat `'...' || ' (Arsip)'` pada MariaDB serta `ER_DUP_ENTRY` (`uq_settlements_courier_period`) di `insertAdminSettledSettlement`.
- **Solusi**: Ganti 4 ekspresi SQL `|| ' (Arsip)'` menjadi parameter string terikat di `adminRepository.ts` dan `portalRepository.ts`, serta tambah pengecekan & fallback `ER_DUP_ENTRY` menjadi `UPDATE` status `settled` pada baris `(courier_id, period_key)` yang sudah ada.

## OPEN ISSUES (Dalam Pemantauan)

### [ISS-063] 5 Perbaikan Audit Lanjutan Multi-Toko WA, `/lapak`, SOP, & Petunjuk iOS PWA (2026-12-25)
- **Status**: RESOLVED *(verifikasi penuh lokal `25/25` file / `133/133` test + commit & deploy Nargaroth)*
- **Komponen**: `src/db/orderRepository.ts`, `src/lib/orderNotifications.ts`, `src/lib/orderSopEngine.ts`, `src/app/actions/{order,vendor-portal}.ts`, `src/components/PushNotifyToggle.tsx`, `src/__tests__/multiVendorWaAndAlerts.test.ts`
- **Solusi**:
  1. `cancelVendorItems` (`/lapak`): selaraskan pesan WA pembeli saat `allCancelled` menggunakan `wasPaidQris` (tidak lagi menyebut refund pada COD/QRIS `unpaid`) dan pesan WA kurir menjadi instruksi pengantaran dibatalkan.
  2. `cancelVendorItemsTx` + helper bersama `notifyCourierOrderReadyAfterPartialCancel`: saat pembatalan sebagian toko terakhir menaikkan status ke `shipped`, kurir tetap menerima 1 WA dengan tautan `Ambil & Mulai Antar` (atau `Terima`/`Tolak` bila `courierOfferedAt` aktif) serta item/nominal tersisa yang akurat (dipakai `order.ts`, `vendor-portal.ts`, `orderSopEngine.ts`; `whatsapp.ts` tidak disentuh).
  3. `PushNotifyToggle.tsx`: ganti `hidden md:inline-block` menjadi tombol ringkas `iOS` yang tampil di layar iPhone (`< 768px`) dengan popover petunjuk `Bagikan -> Tambah ke Layar Utama`.
  4. `notifyVendorsGrouped`: dedup per `${targetPhone}|${vendorId || vendorName}` agar 1 pemilik dengan 2 toko berbeda bernomor WA sama tetap menerima kedua tautan `[1]`/`[2]`.
  5. `markVendorItemsReadyTx`: tambah `isNull(orderItems.vendorReadyAt)` + flag `alreadyReady`, sehingga klik ulang tautan `[1]` maupun delegasi `markMyItemsReady -> updateOrderStatus` tidak mencatat log `order.vendor_ready` duplikat.
- **Verifikasi**: `tsc --noEmit` 0 error, `eslint` 0 error file tersentuh, `vitest` **25/25 file (133/133 test)**, `CI=true npm run build` (`31/31` route), `src/lib/whatsapp.ts` tidak tersentuh, `check-secrets.sh all` 0 hit.

### [ISS-062] Celah Tombol WA Bantuan Admin, Guard WA Kurir, & QRIS Refund di `/track` (2026-12-25)
- **Status**: RESOLVED *(terverifikasi lokal; commit & deploy Nargaroth)*
- **Komponen**: `src/lib/paymentSettings.ts`, `src/app/track/[orderNumber]/page.tsx`, `src/app/mobile/track/[orderNumber]/page.tsx`, `src/app/mobile/product/[...slug]/page.tsx`
- **Solusi**:
  1. Pisahkan `supportAdminPhone` (`adminPhone || adminPhone2`) dari `qrisAdminPhone` (`adminPhone2 || adminPhone`) pada `getPublicPaymentSettings()`.
  2. Tampilkan 1 tombol **Chat Admin PAWON** di `/track/[orderNumber]` (desktop & mobile) saat `!showPendingQrisBox` (mencakup COD, QRIS `paid`, `cancelled`, `refund_pending`, `refunded`) dengan pesan otomatis berisi `orderNumber` + status saat ini; tidak dobel dengan `TrackQrisPaymentBox`.
  3. Perbaiki `showPendingQrisBox` menjadi `!['paid', 'refund_pending', 'refunded'].includes(order.paymentStatus) && order.status !== 'cancelled'` agar QR tagihan tidak muncul kembali pada order aktif yang direfund sebagian.
  4. Guard tombol WA kurir dengan `courierConfirmed && formatWhatsAppNumber(order.courier.phone)` agar pembeli tidak menghubungi kurir yang belum menerima pesanan.
  5. Hapus tombol WA penjual duplikat pada kartu toko `/mobile/product/[...slug]` (pertahankan 1 ikon ringkas dengan `aria-label` di bar bawah).
- **Verifikasi**: `tsc --noEmit` 0 error, `eslint` 0 error file tersentuh, `vitest` 25/25 file (`131/131` lulus), `next build` `31/31` route. Tanpa perubahan DB, `order.ts`, `orderRepository.ts`, `whatsapp.ts`, `partialCancel.ts`, maupun `actionToken.ts`.

### [ISS-060] Link WA Penjual Tidak Membawa `vendorId` — 1 Toko Membatalkan/Mengubah Status Seluruh Order Multi-Toko (2026-12-25)
- **Status**: RESOLVED *(diimplementasikan & lolos verifikasi lokal + audit ulang; siap commit & deploy Nargaroth)*
- **Prioritas**: Tinggi
- **Komponen**: `src/lib/actionToken.ts`, `src/lib/orderNotifications.ts`, `src/lib/whatsapp.ts` (`buildSellerOrderMessage` saja; engine kirim Fonnte tidak disentuh), `src/db/orderRepository.ts`, `src/app/actions/{order,vendor-portal,courier-portal,buyer-order,admin}.ts`, `src/lib/orderSopEngine.ts`, `src/app/{order,mobile/order}/[orderNumber]/action/page.tsx`
- **Bukti Produksi (`pawondb`, 2026-12-25, read-only)**:
  - `ORD-XOF5VPS3N` (`id: 82`, 2026-12-25 20:12 WIB, 2 toko: `Nasi Goreng 26` + `Seblak dan tomyam Kedai Safiyya`): `cancellation_reason = "Diperbarui oleh Penjual melalui tautan konfirmasi"` meski status saat ini `delivered` (`21:06 WIB`, kedua item `picked_up_at = 20:44 WIB`) karena sempat dibatalkan penuh lewat link WA penjual lalu dipulihkan Admin (`adminUpdateOrderDirect` tidak mengosongkan `cancellation_reason`). Perlu konfirmasi klien apakah kedua barang benar sudah sampai.
  - `ORD-AB6196K8Z` (`id: 62`, 2026-12-17, 2 toko: `Nasi Goreng 26` + `Ratu Pepes`): batal penuh **50 detik** setelah order dibuat, semua `order_items.cancelled_at = NULL`.
  - `ORD-6OQ3K92WM` (`id: 6`, 2026-12-11, 2 toko): pola serupa.
  - **0 baris** di seluruh `order_items` produksi pernah mengisi `cancelled_at` atau `vendor_ready_at` — penjual di lapangan memakai tautan WA, bukan Portal `/lapak`.
  - Tidak ada order multi-toko yang terkena `auto_cancel_stuck` 48 jam (`ORD-NMG3QFICY` 1 toko).
  - *Catatan sampingan:* `ORD-GGM0MDGTK` (`id: 80`, 2026-12-24, `Rp201.000`, `Nasi Goreng 26`) berstatus `completed` dengan `courier_id = NULL`.
- **Solusi & Hardening Audit Ulang**:
  1. `vendorId` opsional ditambahkan ke HMAC `createOrderActionToken` / `verifyOrderActionToken` / `buildOrderActionUrl` (kompatibel mundur untuk kurir/pembeli/admin) dan diteruskan lewat `notifyVendorsGrouped` + `buildSellerOrderMessage` (catatan multi-toko; engine kirim Fonnte tidak berubah).
  2. `role=seller` (`cancelled` & `shipped`) di `updateOrderStatus` diproses per toko via `cancelVendorItemsTx` / `markVendorItemsReadyTx` (1 toko tetap didukung; link WA lama tanpa `vendorId` ditolak aman di multi-toko; klik ganda `[1]` saat `status === 'shipped'` mengirim 0 WA ulang; refund kritis QRIS ke `adminPhone2 || adminPhone`).
  3. Kotak alasan batal singkat pada halaman konfirmasi WA desktop & mobile; `adminUpdateOrderDirect` membersihkan `cancellationReason`/`autoResolutionReason` saat memulihkan order dan mencatat `order.admin_update`; `auto_cancel_stuck` 48 jam hanya membatalkan toko yang belum siap bila >=1 toko sudah `vendorReadyAt`.
  4. **6 temuan audit ulang ditutup**: `updateOrderStatus` mewajibkan `actionGuard` + HMAC di semua pemanggilan (jalur admin/pembeli/kurir ikut ditandatangani); `createOrder` memvalidasi keranjang kosong, `quantity` bulat `1..999`, dan `productId` DB (harga otoritatif DB); `cancelVendorItemsTx` dibungkus satu `db.transaction` dengan `.for('update')` + cek `affectedRows` (cegah race refund ganda, fallback `products.vendorId`, `courierOfferedAt: null` saat `allCancelled`); `getVendorOrders`/`getVendorDailyHistory` wajib `sessionToken` HMAC; `courierOrderTransition` memeriksa ownership + allowlist status kurir; `buildSellerOrderMessage` guard duplikat `shipped`.
- **Jaminan Fonnte**: `git diff -- src/lib/whatsapp.ts` memastikan blok pengirim (`WA_MIN_SPACING_MS = 600`, `WA_DEDUP_WINDOW_MS = 60_000`, `delay: '2-5'`, `typing: 'true'`, `sendAdminLogNotification` default OFF) **tidak tersentuh**.
- **Verifikasi**: `tsc --noEmit` 0 error, `vitest run --dir src` **25/25 file (131/131 test)**, `CI=true npm run build` (`31/31` route), `check-secrets.sh all` 0 hit.

### [ISS-061] Belum Ada Push Notif & Suara Notif pada Portal Penjual, Kurir, Admin, dan Pembeli (2026-12-25)
- **Status**: RESOLVED *(Tingkat 1 + Tingkat 2 selesai diimplementasikan & diaktifkan dengan VAPID di Nargaroth)*
- **Prioritas**: Sedang
- **Komponen**: `src/lib/{orderAlertSound,webPush}.ts`, `src/components/{SoundAlertToggle,PushNotifyToggle,TrackOrderLiveWatcher}.tsx`, `src/app/api/push/subscribe/route.ts`, `public/sw.js` (`pawon-v5`), `src/db/schema.ts` & `db/init.sql` (`push_subscriptions`), `VendorDashboard.tsx`, `CourierDashboard.tsx`, `admin/page.tsx`, `track/[orderNumber]/page.tsx`, `mobile/track/[orderNumber]/page.tsx`
- **Solusi**:
  - **Tingkat 1 (0 library baru, 0 WA Fonnte):** auto-polling 20s di `/lapak` & `/kurir` (30s di `/admin`), Web Audio chime + `navigator.vibrate`, toast in-app, serta live watcher status pesanan di `/track` desktop/mobile.
  - **Tingkat 2 (Web Push PWA, fail-safe):** `web-push@4.0.0` (verified 0 OSV vulns, `--ignore-scripts`), tabel `push_subscriptions` (`UNIQUE endpoint_hash`), endpoint `/api/push/subscribe` (GET key, POST/DELETE HTTPS + HMAC `'admin-root'`/`vendor`/`courier`/buyer token atau `ORD-...`), auto-hapus endpoint `404`/`410`, `public/sw.js` (`pawon-v5`) dengan listener `push` & `notificationclick`, serta deteksi `isStandalone` pada `PushNotifyToggle.tsx` agar PWA iOS 16.4+ bisa berlangganan.
- **Sisa Catatan**: `POST /api/push/subscribe` untuk `role: 'buyer'` memakai capability `ORD-...` (payload hanya status singkat tanpa data pribadi) dan belum memiliki batas jumlah subscription per order.

### [ISS-001] Peringatan Konvensi Next.js 16 (`middleware.ts` ➜ `proxy.ts`)
- **Status**: OPEN
- **Prioritas**: Rendah (Non-blocking)
- **Komponen**: `src/middleware.ts`
- **Deskripsi**: Build Next.js menampilkan notice: `The "middleware" file convention is deprecated. Please use "proxy" instead.`
- **Rencana Solusi**: Migrasi ke konvensi `proxy.ts` saat seluruh adapter stabil.

### [ISS-030] Kerentanan Dependensi dari `npm audit` (13 produksi: 5 high, 7 moderate, 1 low)
- **Status**: OPEN — *diterima sebagai risiko (keputusan user 2026-12-14)*
- **Prioritas**: Rendah
- **Komponen**: rantai `@ducanh2912/next-pwa` → `workbox-build` → `@rollup/plugin-terser` → `serialize-javascript`, `browserslist`, `brace-expansion`, `fast-uri`, `source-map-js`, `terser`, `glob`
- **Deskripsi**: Hasil `npm audit --omit=dev` 2026-12-12: 13 kerentanan (total dengan dev-dependencies: 26 — 9 high, 16 moderate, 1 low). Mayoritas berada di rantai build-time PWA (workbox/terser) dan toolchain browser (`browserslist`), bukan jalur runtime server. Tanpa fix tersedia untuk `glob` dan `serialize-javascript` pada versi terpasang. `tar@7.5.23` punya safe-patch ke `7.5.24` yang belum diterapkan.
- **Kondisi per 2026-12-14**: `npm audit fix` sudah dijalankan — tersisa **6 kerentanan produksi** (5 moderate, 1 high `serialize-javascript`) yang semuanya ber-chain `next-pwa` (build-time) dan **tidak ada fix hulu**.
- **Keputusan (2026-12-14)**: sisanya diterima sebagai risiko karena berada di jalur build, bukan runtime server. dievaluasi ulang saat `@ducanh2912/next-pwa` rilis versi baru.
- **Rencana Solusi**: pantau rilis `next-pwa`; jalankan `npm audit fix` lagi saat fix tersedia.

### [ISS-034] Data produksi belum lengkap untuk ongkir berbasis jarak
- **Status**: OPEN — *ditunda (data diisi dari sisi klien saat produksi, bukan backfill massal)*
- **Prioritas**: Rendah
- **Komponen**: tabel `couriers` (`dusun`, `latitude`, `longitude`), `vendors` (koordinat), `orders.destination_dusun`
- **Deskripsi** (dihitung langsung dari DB, 2026-12-12): dari **5 kurir aktif hanya 1** yang punya dusun + koordinat, jadi 4 kurir lain selalu jatuh ke Lapis 3 (flat `Rp6.000`) dan antrean zona `1.5 km` tidak pernah aktif. **11 dari 22 vendor** belum punya koordinat (3 di antaranya juga belum terisi dusun). Kolom `orders.destination_dusun` masih **0 dari 82 order** terisi — write-path `createOrder` sudah ada (`resolveDusunName`), jadi ini murni soal data lama yang belum di-backfill; order baru akan terisi otomatis.
- **Kondisi per 2026-12-14** (dihitung ulang dari DB produksi): 7 kurir tanpa dusun, 13 vendor tanpa koordinat, 29 order tanpa `destination_dusun`.
- **Dampak produksi**: ongkir & prioritas kurir berjalan flat, bukan berbasis jarak. Tidak membuat order gagal, tapi formula multi-padukuhan belum benar-benar dipakai.
- **Keputusan (2026-12-14)**: backfill massal dilewati atas perintah user — data mitra (padukuhan/koordinat) dapat dilengkapi lewat antarmuka klien saat produksi berjalan. Issue tetap terbuka sebagai pemantau, tanpa pekerjaan backfill di sisi dev.
- **Rencana Solusi**: mitra mengisi dusun/koordinat lewat `/admin` (tab Mitra & Peta UMKM) seiring pemakaian; tidak ada migrasi data massal.

### [ISS-002] Deprecation Ekspor Default `@sanity/image-url`
- **Status**: RESOLVED (2026-12-11 — paket `@sanity/image-url` dan seluruh `src/sanity/` dihapus di Fase 4)

### [ISS-004] Penanganan Log Token Live Sanity di Dev
- **Status**: RESOLVED (2026-12-11 — `src/sanity/lib/live.ts` dihapus di Fase 4)

---

## RESOLVED ISSUES (Terbaru — FIFO Ringkas)

### [ISS-053] Perubahan Skema Harga: Ongkir `Rp4.000` 100% Kurir + Kontribusi Kas Kalurahan `Rp1.500`/Item pada Etalase Produk
- **Status**: RESOLVED (2026-12-18 — terverifikasi lokal; siap migrasi SQL non-destruktif & deploy produksi)
- **Komponen**: `db/init.sql`, `src/db/schema.ts` (`order_items.seller_price`, `app_settings.kalurahan_item_fee`), `src/lib/{courierFinanceEngine,shippingCalculator,partialCancel,paymentSettings}.ts`, `src/db/{queries,orderRepository,portalRepository,adminRepository}.ts`, `src/context/CartContext.tsx`, `src/app/actions/{order,admin}.ts`, `src/app/admin/{page.tsx,_components/AdminSettingsQrisTab.tsx,_components/AdminCatalogTab.tsx}`, `src/app/kurir/_components/CourierDashboard.tsx`, `src/app/lapak/_components/VendorProductManager.tsx`, `src/app/manual/{kurir,pembeli}/page.tsx`
- **Deskripsi**: Penyesuaian kebijakan operasional mengubah ongkir per padukuhan dari `Rp6.000` (`4.000` kurir + `2.000` kas) menjadi `Rp4.000` (`100%` upah penuh kurir, termasuk `4.000 × N` pada multi-padukuhan), sementara kontribusi kas Kalurahan `Rp1.500`/item produk langsung menyatu ke harga etalase produk publik (jasa tidak dikenakan). Tanpa pemisahan `seller_price` di `order_items`, kas `Bayar ke Penjual` kurir, portal `/lapak`, WA penjual, dan tutup buku `16:00 WIB` akan salah menghitung omzet kotor etalase sebagai hak penjual.
- **Solusi**: tambah `order_items.seller_price` & `app_settings.kalurahan_item_fee` (default `1500`) beserta default ongkir `4000 / 4000 / 0`; terapkan `toStorefrontProductPrice` pada 5 query produk publik di `queries.ts` (serta offset filter `minPrice`/`maxPrice`); simpan harga pembeli (`price`) dan bersih penjual (`sellerPrice`) secara otoritatif di `createOrder`; arahkan portal penjual, WA penjual, `Bayar ke Penjual` kurir, tutup buku `16:00 WIB`, dan pembatalan sebagian (`partialCancel.ts`) agar konsisten memakai `seller_price ?? price` untuk hak penjual dan `price` untuk refund/tagihan pembeli; serta tambah input `kalurahanItemFee` di `/admin`.
- **Verifikasi**: `eslint` 0 error, `tsc --noEmit` 0 error, `vitest run` **23 berkas / 112 uji unit** lolos (`courierFinance.test.ts`, `partialCancel.test.ts`, `dusunNormalisasi.test.ts`, `order.test.ts`), dan `TZ=Asia/Jakarta next build` (`31/31` route) bersih.

### [ISS-052] Perbaikan Unduh/Simpan Barcode QRIS Dinamis pada Mobile & iOS Safari
- **Status**: RESOLVED (2026-12-18 — terverifikasi lokal; siap deploy produksi)
- **Komponen**: `src/components/DynamicQrisCard.tsx`, `src/components/DynamicQrisCard.test.tsx`, `src/components/TrackQrisPaymentBox.tsx`, `src/app/checkout/page.tsx`, `src/app/mobile/checkout/page.tsx`
- **Deskripsi**: Tombol simpan barcode QRIS pada Safari iOS dan browser mobile tidak menyimpan gambar dengan andal karena `<a download>` diblokir atau membuka data URL mentah, dan iOS Web Share API gagal/menunjukkan status palsu saat `title`/`text` ikut dikirim bersama `files` atau ketika pengguna membatalkan sheet (`AbortError`).
- **Solusi**: render kartu QRIS sebagai gambar PNG `<img>` (memuat `orderNumber` & batas waktu WIB); tambahkan `resolveQrSaveStrategy` dan `dataUrlToPngFile`; gunakan `navigator.share({ files: [pngFile] })` strictly tanpa `title`/`text` + abaikan `AbortError` di iOS; gunakan `Blob` object URL download di Android/Desktop; serta tampilkan petunjuk tekan-lama pada WebView.
- **Verifikasi**: `DynamicQrisCard.test.tsx` (3 unit test) + `eslint` 0 error + `tsc --noEmit` 0 error + `next build` bersih.

### [ISS-051] Order Selesai Tanpa Kurir (`ORD-5RREHHVBN`), Produk Stok `0` di Etalase, & Foto Card Terpotong
- **Status**: RESOLVED (2026-12-16, commit `25f1b35` — terverifikasi live `https://pawon.pondokrejo.id`)
- **Komponen**: `src/lib/orderStatus.ts` (`canBuyerCompleteOrder`), `src/db/orderRepository.ts` (`fetchOrderOwnerById`), `src/app/actions/{buyer-order,order}.ts`, `src/app/track/[orderNumber]/page.tsx`, `src/app/mobile/track/[orderNumber]/page.tsx`, `src/app/admin/_components/{AdminOrdersTab,AdminCatalogTab}.tsx`, `src/components/{ImageCropModal,ProductCard,RelatedProductsMarquee}.tsx`, `src/components/Cart/AddToCartButton.tsx`, `src/app/lapak/_components/VendorProductManager.tsx`, `src/db/queries.ts`, `src/lib/bestSellers.ts`
- **Deskripsi**: (1) `ORD-5RREHHVBN` berstatus `completed` dengan `courier_id = NULL` karena tombol **Konfirmasi Pesanan Diterima** di halaman Lacak Pembeli sudah tampil sejak `processing` dan `evaluateProductOrderTransition` mengizinkan lompat langsung ke `completed` sebelum diantar kurir; (2) foto produk mentah tidak terpotong `1:1` saat upload dan kartu memakai `aspect-[4/5]`; serta (3) produk `stock <= 0` masih tampil di etalase publik dan bisa di-checkout.
- **Solusi**: batasi `CompleteOrderButton` & transisi `role: 'buyer'` khusus untuk status `delivering`/`delivered` (produk), tambah konfirmasi peringatan Admin jika menandai selesai order tanpa kurir, tambah `ImageCropModal` `1:1` (`<canvas>` `1000×1000`) + ubah `ProductCard` & `RelatedProductsMarquee` ke `aspect-square`, serta terapkan filter `stock > 0` di query etalase publik/kategori/terlaris dan validasi stok pada `AddToCartButton` + `createOrder`.
- **Verifikasi**: `tsc` 0 error, `eslint` 0 error, `22` berkas / `105` unit test lolos, `next build` bersih, serta cek live `/`, `/products`, `/product/siomay-o42i3` (desktop & mobile) `HTTP 200`.

### [ISS-050] Optimasi Lighthouse, Audit Trail (`activity_logs`), & Marquee Produk Sejenis
- **Status**: RESOLVED (2026-12-16, commit `9136b58` & `a0fa725` — terverifikasi live `https://pawon.pondokrejo.id`)
- **Komponen**: `public/hero.webp`, `src/app/{page,mobile/page}.tsx`, `src/components/{ProductCard,ServiceCard,ArticleCard,PromoBanner,RelatedProductsMarquee}.tsx`, `src/lib/{activityLogger,bestSellers}.ts`, `src/db/schema.ts`, `db/init.sql`, `src/app/admin/_components/AdminSettingsQrisTab.tsx`, `src/app/product/[...slug]/page.tsx`, `src/app/mobile/product/[...slug]/page.tsx`
- **Deskripsi**: (1) Audit Lighthouse menyoroti penghematan ukuran gambar hero (`Improve image delivery`) & `sizes` kartu katalog, (2) kebutuhan tabel jejak aktivitas/keamanan lengkap (`IP`, `User-Agent`, metadata tersanitasi tanpa PIN/token, retensi 90 hari) beserta panel audit di `/admin`, serta (3) tampilan strip **Produk Sejenis & Terlaris** berjalan (*marquee*) di halaman detail produk desktop & mobile dengan ukuran ringkas.
- **Solusi**: konversi latar hero menjadi `public/hero.webp` + `sizes` responsif di komponen kartu; tambah tabel ke-18 `activity_logs` + `logActivity` non-blocking di action admin/order/portal/worker + viewer di tab Pengaturan `/admin`; tambah `computeRelatedBestSellers` + komponen `RelatedProductsMarquee` (`animate-pawon-marquee` pause on hover/touch & `prefers-reduced-motion`).
- **Verifikasi**: `tsc` 0 error, `22` berkas / `101` unit test lolos, `next build` bersih, serta cek live `https://pawon.pondokrejo.id/product/siomay-o42i3` (desktop & mobile) `HTTP 200`.

### [ISS-049] Baris Ganda Keuangan Kurir, Gambar Upload Non-WebP Lambat, Ejaan `Banjarharjo`, & SLA `2 Jam` Delivered
- **Status**: RESOLVED (2026-12-16, commit `224fa10`)
- **Komponen**: `src/db/{schema,orderRepository}.ts`, `src/lib/{courierSettlementSync,imageOptimizer,shippingCalculator,sopClassifier}.ts`, `src/app/actions/{admin,vendor,vendor-products}.ts`, `src/app/uploads/[filename]/route.ts`, `src/app/admin/_components/{AdminOrdersTab,AdminSettingsQrisTab}.tsx`
- **Deskripsi**: Laporan harian kurir menampilkan baris duplikat untuk tanggal yang sama (`courier_settlements`), unggahan foto besar mentah tidak terkonversi ke WebP sehingga lambat dimuat, dropdown padukuhan di admin tertulis `Banjarajo` alih-alih `Banjarharjo`, serta badge ungu menunggu pembeli pada status `delivered` terlalu lama sebelum selesai otomatis (`24 jam`).
- **Solusi**: tambah index unik `courier_settlements.legacy_id` (`settlement-<courierId>-<date>`) + mutex in-flight & query dedupe di `syncDailyCourierSettlements`; buat `optimizeUploadedImage` (`sharp` WebP q82 maks `1200px`); perbaiki normalisasi ejaan `Banjarharjo` di `shippingCalculator.ts`; dan ubah default `sopDeliveredCompleteHours` menjadi `2` jam.
- **Verifikasi**: `dusunNormalisasi.test.ts`, `courierFinance.test.ts`, `orderSopEngine.test.ts` lulus; konversi WebP teruji pada handler upload admin & penjual.

### [ISS-048] Layar Blank Putih Kadang-Kadang Saat Load Produk & Hilangnya Panduan Install PWA di Mobile
- **Status**: RESOLVED (2026-12-16 — verifikasi: `tsc` 0 error, 21 berkas / 99 unit test lulus, `next build` 31/31 route bersih)
- **Komponen**: `src/lib/chunkRecovery.ts`, `src/components/AppErrorFallback.tsx`, `src/app/{error,global-error}.tsx`, `src/components/CatalogSkeleton.tsx`, `src/app/{products,categories}/loading.tsx`, `src/app/mobile/{products,categories}/loading.tsx`, `src/context/CartContext.tsx` (`sanitizeStoredCart`), `src/components/OutOfServiceBanner.tsx`, `src/components/InstallGuideDialog.tsx`, `src/app/mobile/page.tsx`, `public/sw.js` (`pawon-v4`), `src/components/InstallGuideDialog.test.tsx`, `src/__tests__/productionBugFixes.test.ts`
- **Deskripsi**: Laporan klien tentang layar blank putih sesekali saat memuat `/products` bukan berasal dari *session login* (`pawon_*_session` tidak dibaca di etalase publik), melainkan kombinasi: (1) PWA/tab lama yang tersuspensi memegang referensi chunk JS / Server Action hash lama pasca-deploy sementara `src/app/` belum memiliki `error.tsx`/`global-error.tsx`, (2) tidak ada `loading.tsx` di `/products` & `/categories` sehingga saat jaringan seluler lambat layar tampil putih polos menunggu DB `force-dynamic`, (3) `CartProvider` belum memvalidasi payload `localStorage['pondokrejo-cart']` korup/legacy Sanity (`"null"` atau `image` objek) serta `OutOfServiceBanner` tanpa `.catch()`, dan (4) `hideFooter = isMobile` menyembunyikan `<InstallGuideDialog />` dari pengguna mobile.
- **Solusi**: tambahkan `error.tsx` & `global-error.tsx` dengan deteksi chunk/action mismatch + 1x auto-reload aman ber-cooldown 15s (`chunkRecovery.ts`), skeleton `loading.tsx` untuk `/products` & `/categories` (desktop + mobile), `sanitizeStoredCart` + `.catch(() => {})` pada `OutOfServiceBanner`, bump Service Worker `pawon-v3` ➜ `pawon-v4`, dan tampilkan kartu `Cara Pasang Aplikasi PAWON` (`InstallGuideDialog variant="card" hideWhenStandalone`) di beranda `/mobile`.
- **Verifikasi**: `tsc` 0 error, `21` file / `99` unit test Vitest lulus, dan `next build` (`31/31` route) bersih.

### [ISS-047] Anomali Produk/Kategori Hilang-Muncul Saat Memilih Kategori & Makanan
- **Status**: RESOLVED (2026-12-15, commit `dafe09b` — terverifikasi live `https://pawon.pondokrejo.id`)
- **Komponen**: `src/db/index.ts`, `src/lib/dbRetry.ts` (baru), `src/db/queries.ts` (`buildSearchLikePattern`), `src/components/SearchFilter.tsx`, `src/app/{page,products,categories}.tsx`, `src/app/mobile/{page,products,categories}.tsx`, `src/__tests__/productionBugFixes.test.ts`
- **Deskripsi**: Pengawasan produksi menemukan MariaDB VPS memiliki `wait_timeout=60s` sedangkan `mysql2` pool default memakai `idleTimeout=60000ms` tanpa `enableKeepAlive`, memicu puluhan ribu baris `Error: write ECONNRESET` pada query `categories`, `products`, `vendors`, dan `app_settings`. Selain itu, pencarian di `getProducts`/`getServices` memakai prefix-only `LIKE 'kata%'` (tidak cocok kata di tengah maupun nama produk berspasi depan di DB seperti `" Tempura ori ( 7 biji )"`), dan debounce `SearchFilter` berpotensi menimpa pergantian kategori bila navigasi terjadi berdekatan.
- **Solusi**: set `enableKeepAlive: true`, `keepAliveInitialDelay: 10000`, `maxIdle: 4`, `idleTimeout: 30000` di `src/db/index.ts`; bungkus jalur baca utama dengan `withDbRetry` (retry 1x error soket transien); ubah `buildSearchLikePattern` ke contains `%keyword%` (trim + escape wildcard); pisahkan debounce `SearchFilter` agar hanya aktif dari input user dan batal saat URL berubah dari luar; serta tambahkan `export const dynamic = 'force-dynamic'` + `prefetch={false}` pada tautan kategori.
- **Verifikasi**: unit test `isTransientDbError`, `withDbRetry`, `buildSearchLikePattern` lulus (`20` file / `96` tes), `tsc` & `next build` bersih, dan uji HTTP produksi `/products?q=ayam` (`11` produk) serta `/products?q=tempura` (`3` produk) sukses `HTTP 200`.

### [ISS-046] Tombol Checkout/Keranjang iOS Terhalang Toast PWA & Tidak Ada Tombol Tutup (`X`)
- **Status**: RESOLVED (2026-12-15, commit `dafe09b` — terverifikasi live `https://pawon.pondokrejo.id`)
- **Komponen**: `src/lib/pwaInstall.ts` (`shouldHidePwaToast`), `src/components/PwaInstallToast.tsx`, `src/components/PwaInstallToast.test.tsx` (baru), `src/__tests__/productionBugFixes.test.ts`
- **Deskripsi**: Di `/mobile/cart` (URL `/cart`), tombol CTA bawah *"Lanjut ke Pembayaran"* berada di area fixed bawah (`z-40`), sedangkan `PwaInstallToast` melayang di `z-[60]` dan `isHiddenRoute` sebelumnya hanya mengecualikan `/checkout`, `/admin`, `/order/`. Lebih parah, tombol tutup `X` sengaja disembunyikan pada iOS (`!isIosGuide`) serta penutupan di `localStorage` dilewati, membuat pengguna iOS tidak dapat mengetuk tombol menuju checkout.
- **Solusi**: tambahkan `shouldHidePwaToast` agar toast tidak tampil di `/cart`, `/checkout`, `/product/*`, `/service/*`, `/inkubator/*`, `/order/*`, `/track`, dan portal (`/admin`, `/lapak`, `/kurir`, termasuk `/mobile/*`), tampilkan tombol tutup **`X`** (`min-w-[36px] min-h-[36px]`) untuk **semua platform** (iOS Safari, iOS in-app, Android, desktop) dengan simpan dismiss 7 hari ke `localStorage` (aman mode privat). Panduan instalasi permanen tetap tersedia di footer (`InstallGuideDialog.tsx`).
- **Verifikasi**: 3 tes render UI di `PwaInstallToast.test.tsx` + tes `shouldHidePwaToast` lulus (`96/96`), live `/cart` & `/checkout` dengan UA iPhone Safari `HTTP 200`.

### [ISS-045] Zona Waktu DB Campur: `created_at` UTC vs `updated_at` WIB dalam Baris yang Sama
- **Status**: RESOLVED (2026-12-14 — verifikasi: `tsc` 0 error, 91 tes lulus, build & gate PASS)
- **Komponen**: `src/db/index.ts`, `src/lib/courierFinanceEngine.ts`, `src/db/adminRepository.ts`, `src/__tests__/productionBugFixes.test.ts`
- **Deskripsi**: Fakta lapangan (order `ORD-C2H2YZ49N`, dibuat 18.54 WIB) menunjukkan `created_at` tersimpan 11.54 (dinding UTC) sedangkan `updated_at` tersimpan dinding WIB — satu baris dua zona. Akar masalah: mapper `datetime` drizzle-orm selalu mengonversi `Date` → `toISOString()` (UTC) dan mengabaikan opsi `timezone '+07:00'` mysql2, sementara parameter raw SQL (`${new Date()}`) justru memakai zona koneksi (WIB). Akibat: filter periode admin (ISS-040) meleset 7 jam, deteksi order tersangkut (`NOW()` zona server vs data UTC) salah, dan tampilan `updated_at` bergeser.
- **Solusi**: seragamkan ke **UTC wall-clock** — `DB_TIMEZONE='Z'` (parameter raw SQL ikut UTC), `wibPeriodStart` → `utcPeriodStart` (batas dikonversi −7 jam), `NOW()` → `UTC_TIMESTAMP()` di query stuck-order. Konversi WIB hanya di lapisan tampilan. Data historis `updated_at` yang campur dibiarkan (noise audit), tulis baru sudah konsisten.
- **Verifikasi**: tes `utcPeriodStart` diperbarui (batas UTC wall-clock); suite 91/91; `tsc` 0 error; build & gate PASS.

### [ISS-044] Titik GPS Tujuan Tidak Dikirim ke Pesan WA Admin & Kurir
- **Status**: RESOLVED (2026-12-14 — verifikasi: `tsc` 0 error, 91 tes lulus, build & gate PASS)
- **Komponen**: `src/lib/whatsapp.ts` (`formatOrderMessage`, `buildCourierOfferMessage`, `buildCourierNextStepMessage`), `src/app/actions/{order,admin}.ts`, `src/db/{orderRepository,adminRepository}.ts`, `src/lib/orderSopEngine.ts`
- **Deskripsi**: Permintaan klien — pesan WA admin/kurir kurang nomor telepon pembeli (sudah ada), ciri/patokan & alamat (sudah ada), dan titik GPS (belum terkirim). Koordinat tujuan sudah tersimpan di `orders.destination_lat/lng` sejak checkout, tetapi tidak pernah disisipkan ke pesan WA.
- **Solusi**: `formatOrderMessage` & seluruh builder pesan kurir menerima parameter `destination` dan menyisipkan baris `Titik GPS : https://maps.google.com/?q=lat,lng` hanya bila koordinat valid; jalur data koordinat dibuka di `fetchLifecycleOrder`, `fetchOfferedCourierOrders`, `fetchUnassignedCourierOrders`, dan `fetchAdminOrderForAction` sehingga semua alur (penawaran kurir, pengingat, langkah accepted/shipped/delivering, penugasan admin, sweep SOP) ikut terkirim.
- **Verifikasi**: tes `detectPwaInstallPlatform` + suite lengkap 91/91; `tsc` 0 error; eslint file tersentuh 0 error; `npm run build` sukses; `verify-gate.sh --fix` PASSED.

### [ISS-043] Instalasi PWA iOS Belum Efektif (hanya tombol unduh, panduan tidak muncul)
- **Status**: RESOLVED (2026-12-14 — verifikasi: `tsc` 0 error, 91 tes lulus, build & gate PASS)
- **Komponen**: `src/lib/pwaInstall.ts` (baru), `src/components/PwaInstallToast.tsx` (tulis ulang), `src/components/InstallGuideDialog.tsx` (baru), `src/app/layout.tsx`, `src/__tests__/productionBugFixes.test.ts`
- **Deskripsi**: Safari iOS/iPadOS tidak pernah menembakkan `beforeinstallprompt`, sehingga toast lama (yang bergantung event + timer 1,5 detik + supresi 7 hari) membuat panduan instalasi tidak pernah tampil di iOS — pengguna hanya melihat tombol "Unduh" yang mati.
- **Solusi**: deteksi platform terpusat `detectPwaInstallPlatform` (mencakup iPadOS modern `MacIntel`+`maxTouchPoints` dan WebView in-app FB/IG/WhatsApp); di iOS panduan langsung tampil tanpa timer, tanpa tombol tutup, dan tanpa supresi 7 hari; ditambah tautan permanen **Cara Pasang Aplikasi** (`InstallGuideDialog`) di footer sebagai jalur panduan yang tidak bisa hilang.
- **Verifikasi**: tes deteksi platform (iOS Safari, iPadOS, WebView, Chrome Android, Safari desktop) di `productionBugFixes.test.ts`; suite 91/91; `tsc` 0 error; build & gate PASS.

### [ISS-042] Instalasi PWA iOS & Rebranding Logo/Warna Merah PAWON
- **Status**: RESOLVED (2026-12-14, commit `906b89b`)
- **Komponen**: `src/app/layout.tsx`, `public/manifest.json`, `public/sw.js`, `public/apple-touch-icon.png`, `next.config.ts`, `src/components/PwaInstallToast.tsx`
- **Deskripsi**: Next.js 16 hanya mencetak `mobile-web-app-capable` tanpa `apple-mobile-web-app-capable`, `apple-touch-icon` belum berukuran 180×180, dan `sw.js` belum melakukan pre-cache/offline fallback. Diperbaiki dengan tag Apple eksplisit, ikon 180×180, `sw.js` `pawon-v3`, header `/manifest.json` & `/sw.js`, panduan iOS Safari/iPadOS, serta rebranding Merah (`#dc2626`) + Navy (`#0a2240`) + `/logo-pawon.webp`.

### [ISS-041] Gambar Upload Baru di Production Mengembalikan 404 Sebelum Restart PM2
- **Status**: RESOLVED (2026-12-14, commit `e73dda6`, ter-deploy & terverifikasi di `nargaroth`)
- **Komponen**: `src/app/uploads/[filename]/route.ts`, `src/app/actions/{admin,vendor,vendor-products}.ts`
- **Deskripsi**: `next start` meng-cache daftar file statis `public/` saat startup, sehingga file yang diunggah saat runtime ke `public/uploads/` memicu HTTP 404. Diperbaiki dengan dynamic App Router handler `src/app/uploads/[filename]/route.ts` (`force-dynamic`) serta penambahan guard ukuran maks `5 MB` & whitelist MIME (`SP-008`).

### [ISS-040] Batas Filter Periode Admin Bergantung pada Zona Waktu Proses
- **Status**: RESOLVED (2026-12-14, commit `166ab56`, ter-deploy ke produksi)
- **Komponen**: `src/lib/courierFinanceEngine.ts` (`wibPeriodStart`), `src/db/adminRepository.ts` (`buildOrderListFilters`), `src/__tests__/productionBugFixes.test.ts`
- **Deskripsi**: `buildOrderListFilters` (filter periode Pusat Kendali) menghitung batas "Hari Ini"/"Minggu Ini"/"Bulan Ini" dari `new Date()` — yaitu zona waktu proses Node — lalu membandingkannya dengan `orders.created_at` yang disimpan sebagai dinding jam WIB (`DB_TIMEZONE = '+07:00'`). Kalau proses berjalan di host non-WIB, batas bergeser sampai 7 jam dan filter tidak lagi selaras dengan isi kolom.
- **Catatan verifikasi (penting)**: premis awal "VPS berjalan UTC" **tidak terbukti**. Pemeriksaan 2026-12-14 (`date`, `timedatectl`) menunjukkan TZ server adalah **WIB**, dan tidak ada order pada tanggal hari itu atau minggu itu (order tersebar 4, 8, 9, 10, 11 Desember) — jadi gejala "filter tidak menyaring" tidak dapat direproduksi dari data produksi saat ini. Perbaikan dilakukan sebagai **penguatan preventif**: batas filter tidak boleh bergantung pada konfigurasi zona host.
- **Solusi**: helper `wibPeriodStart(period, nowMs)` (satu sumber perhitungan dinding jam WIB, mengikuti pola `getWibParts`/`addDaysToDateKey` yang sudah dipakai `getCourierDailyHistory`) dipakai `buildOrderListFilters`; blok `new Date()` lama dihapus.
- **Verifikasi**: unit test mengunci `process.env.TZ = 'UTC'` dan asserts batas `today`/`week`/`month` dalam WIB (`7/7` tes di `productionBugFixes.test.ts` lulus); `tsc` 0 error; suite `19` file / `90` tes lulus; `eslint` 3 file tersentuh 0 error; `npm run build` sukses; `verify-gate.sh --fix` PASSED; bundle produksi memuat `wibPeriodStart`. Integrasi terhadap DB nyata diuji lewat tes sementara (`all` > `today`, `month` == `all`) lalu dihapus.

### [ISS-039] Pembatalan Toko Tertutup oleh Toko Lain + Item Batal Masih Tampil di Kurir
- **Status**: RESOLVED (2026-12-14, commit `da6d88a`, `9cec7e5`)
- **Komponen**: `src/db/schema.ts` + `db/init.sql` (kolom `order_items.vendor_ready_at`, `picked_up_at`), `src/db/orderRepository.ts` (`markVendorItemsReadyTx`, `markOrderItemsPickedUpTx`, `cancelVendorItemsTx`), `src/db/portalRepository.ts`, `src/app/actions/{order,vendor-portal}.ts`, `VendorDashboard.tsx`, `CourierDashboard.tsx`, `src/components/ConfirmDialog.tsx` (baru)
- **Deskripsi**: Tiga gejala dari satu akar. (1) Tombol **Batalkan Item Saya** hanya dirender saat status order `processing`/`accepted`, padahal satu toko yang menekan "Siap Diambil Kurir" menaikkan `orders.status` ke `shipped` — sehingga toko lain kehilangan hak batal dan itemnya "dianggap tidak batal". (2) `fetchCourierTodayOrders` belum menyaring `cancelled_at`, jadi riwayat kas kurir ikut menghitung item batal. (3) `confirm()` bawaan tidak bisa disentuh di WebView/PWA sehingga tombol konfirmasi kurir mati tanpa pesan.
- **Solusi**:
  1. Kesiapan dijadikan penanda per item (`vendor_ready_at`) lewat `markVendorItemsReadyTx` — tidak lagi menyentuh `orders.status`, sehingga satu toko tidak mengunci toko lain.
  2. Pembatalan ditutup hanya oleh `picked_up_at`: status `delivering` memanggil `markOrderItemsPickedUpTx`; `cancelVendorItemsTx` menolak dengan pesan "Barang sudah diambil kurir".
  3. `fetchCourierPortalOrders`, `fetchCourierFinanceData`, dan `fetchCourierTodayOrders` semuanya menyaring `cancelled_at IS NULL`.
  4. `confirm()`/`alert()` di portal kurir diganti `ConfirmDialog` (elemen `<dialog>` Top Layer) + banner error inline.
  5. Portal kurir & penjual memuat ulang data saat `visibilitychange` agar pembatalan yang terjadi saat halaman terbuka langsung terlihat.
- **Verifikasi**: `tsc` 0 error, vitest 89/89, `verify-gate.sh --fix` PASSED. Tes produksi 4/4 (aktual, WA Fonnte terkirim): ongkir 1 toko `6.000`, 2 padukuhan `12.000`, 3 toko batal-2 → subtotal `5.000`, ongkir `6.000`, refund kumulatif `109.000`, order tetap hidup; pembatalan sesudah `picked_up_at` ditolak.
- **Tindak lanjut**: [ISS-040](#iss-040-batas-filter-periode-admin-bergantung-pada-zona-waktu-proses) sudah diselesaikan terpisah.

### [ISS-038] Pembatalan Sebagian per Toko + Refund Proporsional
- **Status**: RESOLVED (2026-12-12, commit `262f9e3`)
- **Komponen**: `src/lib/partialCancel.ts` (baru), `src/db/orderRepository.ts` (`cancelVendorItemsTx`), `src/db/schema.ts` + `db/init.sql`, `src/db/portalRepository.ts`, `src/app/actions/vendor-portal.ts`, `VendorDashboard.tsx`, `src/__tests__/partialCancel.test.ts`, `src/__tests__/partial-cancel-live.e2e.ts`
- **Deskripsi**: Pada order multi-toko, satu penjual yang kehabisan stok memaksa seluruh order dibatalkan — pembeli kehilangan semua barang padahal toko lain siap mengirim. Sebelum change ini `order_items` juga tidak punya penanda asal toko, sehingga item tidak bisa dikelompokkan per penjual.
- **Solusi**:
  1. Kolom `order_items.vendor_id` / `cancelled_at` / `cancelled_by` / `cancel_reason` dan `orders.refund_amount` ditambahkan (skema Drizzle + `init.sql` + ALTER DB; backfill `vendor_id` 53 dari 61 baris — 8 sisanya produknya sudah dihapus).
  2. `computePartialCancel()` (murni, tanpa DB) menghitung ulang ongkir multi-padukuhan untuk vendor yang tersisa; ongkir **tidak pernah naik** setelah pembatalan.
  3. `cancelVendorItemsTx()` menjalankan seluruh penulisan dalam satu transaksi ACID dengan guard: vendor tanpa item aktif (celah IDOR), alasan kosong, dan order `completed`/`cancelled` ditolak.
  4. UI `/lapak`: tombol **Batalkan Item Saya** untuk order multi-toko, item batal dicoret dengan badge & alasan.
  5. Notifikasi hemat kuota: hanya pembeli + kurir ditugasi yang menerima pesan kritis; log admin lewat gate `is_admin_wa_log_enabled`.
- **Verifikasi**: `tsc` 0 error, 13 tes (9 unit + 11 E2E live), `verify-gate.sh --fix --smoke` PASSED.
- **Tindak lanjut**: lihat [ISS-035](#iss-035-harness-e2e-live-tidak-pernah-bisa-dijalankan) dan [ISS-037](#iss-037-refund-tidak-kumulatif-pada-pembatalan-berurutan) yang ditemukan saat pengetesan.

### [ISS-036] Nominal Refund Salah Terbaca Setelah Pembatalan Sebagian
- **Status**: RESOLVED (2026-12-12, commit `784a4df`)
- **Komponen**: `src/lib/partialCancel.ts` (`resolveRefundDue`), `src/db/adminRepository.ts`, `src/db/queries.ts`, `src/app/actions/{admin,vendor-portal}.ts`, `AdminOrdersTab.tsx`, `track/[orderNumber]/page.tsx`, `mobile/track/[orderNumber]/page.tsx`
- **Deskripsi**: Setelah pembatalan sebagian, `orders.total_amount` berisi **sisa tagihan**, bukan uang yang harus dikembalikan. Enam titik baca (2 pesan WA admin, prompt konfirmasi admin, 4 blok info di halaman lacak pembeli & mobile) membaca `total_amount` langsung, sehingga pembeli diberi tahu "Rp0" pada pembatalan penuh dan sisa tagihan (bukan refund) pada pembatalan sebagian.
- **Solusi**: `resolveRefundDue(order)` jadi satu-satunya sumber nominal — pakai `refund_amount` bila ada pembatalan, kalau tidak jatuh ke `total_amount`. Kolom `refund_amount` diekspos lewat `fetchAdminOrderForAction`, `fetchAdminOrders`, dan `getOrderForTrack` agar admin & pembeli membaca angka yang sama. Pesan WA penjual memakai `totalRefundAmount` kumulatif, bukan hanya putaran terakhir.
- **Verifikasi**: `tsc` 0 error, 89 tes unit, 21 tes E2E live, `verify-gate.sh --fix --smoke` PASSED.

### [ISS-035] Harness E2E Live Tidak Pernah Bisa Dijalankan
- **Status**: RESOLVED (2026-12-12)
- **Komponen**: `vitest.e2e.config.ts` (baru), `package.json` (script `test:e2e`), `src/__tests__/e2e-live.e2e.ts`
- **Deskripsi**: Dua bug senyap sekaligus. (1) Include default Vitest `**/*.{test,spec}.?(c|m)[jt]s?(x)` tidak cocok dengan `*.e2e.ts`, jadi perintah terdokumentasi `npx vitest run e2e-live` tidak menemukan file apa pun — suite live tidak pernah berjalan. (2) Port `3333` di-hardcode sementara dev server jalan di `3100`, sehingga suite pun gagal `ECONNREFUSED` bila dijalankan paksa.
- **Solusi**: `vitest.e2e.config.ts` dengan include `src/__tests__/**/*.e2e.ts` + script `npm run test:e2e`. Port jadi `process.env.E2E_BASE_URL || 'http://localhost:3100'`.
- **Catatan**: tes kirim WA Fonnte masih bisa gagal bila perangkat gateway offline (`request invalid on disconnected device`) — itu kondisi infrastruktur, bukan bugs kode.

### [ISS-037] Refund Tidak Kumulatif pada Pembatalan Berurutan
- **Status**: RESOLVED (2026-12-12, commit `262f9e3`)
- **Komponen**: `src/db/orderRepository.ts` (`cancelVendorItemsTx`)
- **Deskripsi**: Saat dua toko membatalkan berurutan, `refund_amount` tulis kedua **menimpa** yang pertama — tes live menangkap `expected 19000 to be 75000`. Pembeli rugi, pembukuan kacau.
- **Solusi**: `cumulativeRefund = refundLama + refundPutaranIni`, plus field hasil `totalRefundAmount` agar pemanggil tahu total sejak order dibuat. Invarian dijaga tes: `refund_amount` kumulatif = `total_amount` awal − `total_amount` akhir.

### [ISS-033] Normalisasi 9 Padukuhan Resmi & Formula Ongkir Multi-Padukuhan
- **Status**: RESOLVED (2026-12-12)
- **Komponen**: `src/lib/shippingCalculator.ts` (`PONDOKREJO_DUSUNS`, `calculateDusunShipping`, `resolveDusunName`), `src/db/schema.ts` (`vendors.dusun`, `orders.destination_dusun`), `db/init.sql`, `src/db/orderRepository.ts`, `src/db/portalRepository.ts`, `src/db/adminRepository.ts`, `src/db/queries.ts`, `src/app/actions/{order,admin,vendor,vendor-portal}.ts`, `AdminMapTab.tsx`, `AdminPartnersTab.tsx`, `VendorDashboard.tsx`, `register-vendor` & `mobile/register-vendor`
- **Deskripsi**: Sebelumnya daftar dusun tersebar (26 entri lama termasuk `TEMPEL` kecamatan dan `PONDOKREJO` desa yang bukan padukuhan) dan ongkir selalu flat `Rp6.000` berapa pun jumlah toko. Data `dusun` juga belum ada di `vendors`/`orders` sehingga laporan per padukuhan dan prioritas zona kurir tidak bisa dihitung andal.
- **Solusi**:
  1. `PONDOKREJO_DUSUNS` dipangkas jadi **9 padukuhan resmi**: Banjararjo, Dukuh, Glagahombo, Jlapan, Jlopo, Karanglo, Ngentak, Plotengan, Watupecah. Alias ejaan (`banjar harjo`→`banjararjo`, `glagah ombo`→`glagahombo`) dipertahankan; alias dusun yang sudah tidak dipakai dihapus.
  2. Kolom `vendors.dusun` dan `orders.destination_dusun` ditambahkan (skema Drizzle + `init.sql` + ALTER/backfill produksi). `resolveDusunName()` memprioritaskan dusun eksplisit dari `<select>` di atas tebakan teks alamat.
  3. `calculateDusunShipping()`: `min(20.000, 6.000 × N padukuhan unik + pembulatan500(max(0, jarakTerjauh − 1,5) × 1.500))`. Basis jarak adalah **jarak terjauh antar padukuhan**, bukan centroid — sebelumnya `computeVendorOriginPoint` memakai titik tengah sehingga beban kurir order multi-toko di-estimate rendah.
  4. `app_settings` diselaraskan: `shipping_base_km` `2`→`1.5`, `shipping_extra_fee_per_km` `2000`→`1500`, `shipping_max_fee` `15000`→`20000`, plus tarif `6000/4000/2000` sesuai dokumen resmi `Penjelasan_Sistem_Antrean_dan_Keuangan_Kurir_PAWON.docx`.
  5. Label peta admin (`AdminMapTab`) difilter terhadap `PONDOKREJO_DUSUNS` sehingga hanya 9 padukuhan resmi yang muncul dari 28 fitur GeoJSON.
- **Verifikasi**: `tsc` 0 error, vitest **76/76** (termasuk `dusunNormalisasi.test.ts` 13 tes), `verify-gate.sh --fix --smoke` PASSED, select dusun terverifikasi menampilkan tepat 9 opsi.
- **Catatan**: data produksi masih perlu dilengkapi — 11 dari 22 vendor punya koordinat, dan kurir aktif belum terisi dusun/koordinat (semuanya masuk Lapis 3 antrean).

### [ISS-032] Kuota Fonnte Menipis (±100 dari 227) — Pengetatan Log WA Admin & Sweep Kurir Otomatis
- **Status**: RESOLVED (2026-12-12)
- **Komponen**: `src/db/schema.ts` (kolom `is_admin_wa_log_enabled`), `src/lib/whatsapp.ts` (`sendAdminLogNotification`), `src/app/actions/order.ts`, `src/lib/orderSopEngine.ts`, `src/lib/courierSettlementSync.ts`, `src/app/actions/admin.ts`, `src/app/actions/service-order.ts`, `AdminSettingsQrisTab.tsx`
- **Deskripsi**: Formula pemakaian `WA_bulan = 30 × [N × W + K × P] + 30 × N × r × E` (W = 19,8 WA/order campuran COD/QRIS, K = 6 kurir, P = 2 setoran/hari, r = 0,15, E = 3) memberi kapasitas ±16 order/hari pada kuota 10.000. Setelah pengetatan, kapasitas naik ke ±23 order/hari.
- **Solusi**: 14 titik *log progres* admin dialihkan ke `sendAdminLogNotification` yang di-gate `is_admin_wa_log_enabled` (default `0` = hemat). Pesan kritis tetap terkirim: verifikasi QRIS, alert refund, `PERLU TUGAS KURIR MANUAL`, semua kurir menolak, notifikasi pembeli/penjual/kurir, pendaftaran UMKM/kurir, dan alert beku 48 jam. Toggle tersedia di **Pusat Kendali → Pengaturan → Log WhatsApp ke Admin** untuk mode audit.
- **Perbaikan terkait (edge case kurir)**: `fetchUnassignedCourierOrders()` + `runCourierReassignSweep()` menugaskan ulang order `processing` tanpa kurir (kasus seluruh kurir nonaktif / round-robin habis) yang sebelumnya hanya dibatalkan otomatis setelah 48 jam; plus alert kritis saat checkout tanpa kurir tersedia.
- **Verifikasi**: `tsc` 0 error, vitest 63/63, `verify-gate.sh --fix --smoke` PASSED.

### [ISS-031] Pengetesan E2E Live Fase 4 (DB nyata + gateway WA Fonnte nyata)
- **Status**: RESOLVED (2026-12-12)
- **Komponen**: `src/__tests__/e2e-live.e2e.ts` (commit `2e4aa7f`), `src/app/actions/order.ts`, `src/lib/whatsapp.ts`, `src/lib/shippingCalculator.ts`, `src/db/orderRepository.ts`
- **Deskripsi**: Harness E2E live dengan data uji Toko/Kurir/Produk Dev Test: 10/10 lulus — checkout COD (status `processing`, kurir giliran + `courierOfferedAt`, stok tidak berkurang saat checkout), lifecycle COD lengkap sampai `completed` (stok berkurang 50→48, komisi 4000 + kalurahan 1000), anti-stale link WA ditolak, QRIS pending→paid→processing + double-confirm ditolak, batal COD (stok tidak restor), batal QRIS paid → `refund_pending` + `refundRequestedAt`, round-robin kurir + `last_assigned_at`, perhitungan jarak (flat 6000 split 4000/2000; 1,4 km → 6000; 3,9 km → 9000), dan 4 rute HTTP dev (200). Gateway Fonnte nyata: 41 pesan per run, dedupe 60 detik berfungsi.
- **Catatan**: Harness memakai ekstensi `.e2e.ts` agar tidak ikut `npm test` default (mengirim WA nyata).

### [ISS-029] Regresi Bundle Turbopack: `mysql2` Tertarik ke Bundle Client Component
- **Status**: RESOLVED (2026-12-11)
- **Komponen**: `src/lib/orderSopEngine.ts`, `src/lib/courierFinanceEngine.ts`, `src/lib/sopClassifier.ts`, `src/lib/courierSettlementSync.ts`, `AdminOrdersTab.tsx`, `instrumentation.ts`, `admin.ts`
- **Deskripsi**: Setelah Fase 3, `npm run build` gagal dengan 7 error `Can't resolve 'fs'/'net'` — driver `mysql2` ikut ter-bundle ke klien melalui `AdminOrdersTab` (Client Component) yang mengimpor `classifyOrderForSop` dari `orderSopEngine` (kini mengimpor `@/db/orderRepository` → mysql2).
- **Solusi**: Pisahkan kode murni dari kode ber-DB — `sopClassifier.ts` (classifier + tipe SOP, tanpa DB) dan `courierFinanceEngine.ts` (helper finance murni); fungsi SQL `syncDailyCourierSettlements` pindah ke `courierSettlementSync.ts`. `orderSopEngine` me-re-export tipe agar API publik tetap. Verifikasi: build lulus + `verify-gate --fix --smoke` PASSED (55/55 test).

### [ISS-028] Perapian Tampilan Publik, Hero Backdrop Login, Format Title/Alamat, & Keamanan `/api/debug-couriers`
- **Status**: RESOLVED (2026-12-09)
- **Komponen**: `src/lib/formatDisplay.ts`, `src/__tests__/formatDisplay.test.ts`, `vendor/[slug]`, `vendors`, `product/[...slug]`, `service/[slug]`, `mobile/*`, `ProductCard.tsx`, `ServiceCard.tsx`, `PromoBanner.tsx`, `ServiceBookingForm.tsx`, `track/[orderNumber]`, `kurir/page.tsx`, `lapak/page.tsx`, `CourierDashboard.tsx`, `src/app/api/debug-couriers/route.ts`
- **Solusi**:
  1. Menambah `formatDisplay.ts` di view layer untuk Title Case nama, normalisasi alamat desa & RT/RW, pembersihan emoji mentah + parser chip checklist Lucide `Check`, dan `formatWhatsAppNumber` client-safe (plus perbaikan `wa.me` di halaman publik & `CourierDashboard.tsx`).
  2. Menghapus bingkai border logo UMKM, mengganti ikon `⭐️`/SVG panah ke `lucide-react`, serta memberi latar gambar hero (`/hero.jpg` + overlay gelap blur) pada modal login `/kurir` dan `/lapak`.
  3. Menutup kebocoran data `GET /api/debug-couriers` di produksi (`404` pada `NODE_ENV=production` + guard `CRON_SECRET`).

### [ISS-027] Antrean Kurir Zona Terdekat 1.5km, Direct Assign Admin, Lock 1 Order, Catatan Per-Item, & Riwayat Harian
- **Status**: RESOLVED (2026-12-09, `c6733fe`, `cbb61cb`, `570d613`)
- **Komponen**: `courierAssigner.ts`, `admin.ts`, `courier.ts`, `courier-portal.ts`, `vendor-portal.ts`, `CourierDashboard.tsx`, `VendorDashboard.tsx`, `AdminOrdersTab.tsx`, `AdminPartnersTab.tsx`, `CartContext.tsx`, `checkout/*`
- **Solusi**: Penunjukan kurir memakai zona terdekat `1.5 km` berbasis fairness jumlah selesai harian + `lastAssignedAt`; dukungan `adminDirectAssignCourier` kapan saja (`_rev` lock); penguncian kurir dengan 1 order aktif hingga `delivered`; catatan opsional per-item; aksi tunggal **Lanjut Kas**; dan kartu **Riwayat Hari Ini** pada `/lapak` dan `/kurir`.

### [ISS-026] Toko Tutup Muncul di Etalase & Ranking Dinamis "Paling Laris" dari Order Nyata
- **Status**: RESOLVED (2026-12-08, Commit `b2b9160`)
- **Komponen**: `src/sanity/lib/queries.ts`, `src/lib/bestSellers.ts`, `src/app/page.tsx`, `src/app/mobile/page.tsx`, `src/components/ProductCard.tsx`, `src/__tests__/bestSellers.test.ts`
- **Solusi**:
  1. Menambahkan filter `vendor->isOpen != false` / `isOpen != false` di seluruh kueri etalase utama (`PRODUCTS_QUERY`, `BEST_SELLERS_QUERY`, `PROMO_PRODUCTS_QUERY`, `SERVICES_QUERY`, `VENDORS_QUERY`, `CATEGORIES_QUERY`) serta menonaktifkan Add-to-Cart di `ProductCard` bila toko tutup diakses langsung.
  2. Menambahkan `ORDER_PRODUCT_FREQUENCY_QUERY` & `computeDynamicBestSellers()` agar seksi **Paling Laris** di beranda desktop & mobile otomatis diisi oleh produk aktif yang paling sering dan paling banyak diorder warga.

### [ISS-025] Tutup Serentak PAWON, Bintang & Ulasan Toko/Kurir, Identitas Kurir Lengkap, ETA Pesanan, & Fonnte Delay
- **Status**: RESOLVED (2026-12-08, Commit `ae5d1e4`)
- **Komponen**: `admin/page.tsx`, `AdminPartnersTab.tsx`, `AdminSettingsQrisTab.tsx`, `OutOfServiceBanner.tsx`, `reviewType.ts`, `reviews.ts`, `RatingBadge.tsx`, `OrderReviewForm.tsx`, `VendorReviewsSection.tsx`, `orderEta.ts`, `OrderEtaBanner.tsx`, `order.ts`, `buyer.ts`, `whatsapp.ts`, `cart/page.tsx`, `mobile/cart/page.tsx`, `track/*`, `vendor/*`
- **Solusi**: Menambah tombol header 1-klik **Tutup Serentak PAWON** + banner/toast `Out of Service` & kunci Checkout Keranjang; skema `review` + bintang toko/kurir + ulasan order `completed` + moderasi Admin; kelengkapan kendaraan/plat/WA kurir di pesan WA & daftar `/track`; estimasi waktu penyiapan (`15`m) & pengiriman (`20`m) berbasis pengaturan Admin; serta jeda `delay: '2-5'` detik di Fonnte API.

### [ISS-024] QRIS Belum Tampil di `/track/[orderNumber]`, Sesi Otomatis Pembeli & Timeout QRIS 20 Menit
- **Status**: RESOLVED (2026-12-04, Commit `d29124c` & `a513d93`)
- **Komponen**: `TrackQrisPaymentBox.tsx`, `DynamicQrisCard.tsx`, `track/[orderNumber]/page.tsx`, `mobile/track/[orderNumber]/page.tsx`, `order.ts`, `buyer.ts`, `checkout/page.tsx`, `mobile/checkout/page.tsx`, `orderSopEngine.ts`, `instrumentation.ts`, `AdminSettingsQrisTab.tsx`, `admin.ts`, `appSettingsType.ts`
- **Solusi**:
  1. Merender `TrackQrisPaymentBox` + `DynamicQrisCard` (dengan countdown real berbasis `_createdAt + sopQrisTimeoutMinutes`) langsung pada `/track/[orderNumber]` & `/mobile/track/[orderNumber]` saat order QRIS belum dibayar.
  2. Mengembalikan `buyerSessionToken` saat checkout dan menyimpannya ke `pawon_buyer_session`, ditambah `getPhoneLookupVariants` di `buyer.ts`.
  3. Menambah pengaturan dinamis **Timeout QRIS (Menit)** (default `20` menit) di `/admin` (`grid-cols-2 sm:grid-cols-3` rata baseline) serta eksekusi pembatalan otomatis tiap 1 menit lewat `runQrisTimeoutCheck()`.

### [ISS-023] Panduan Mobile, Tautan Beranda Portal, Hapus Produk Snapshot, & Zero Raw UI Emoji
- **Status**: RESOLVED (2026-12-04, Commit `5cdcb87`)
- **Komponen**: `manual/{pembeli,penjual,kurir}/page.tsx`, `lapak/page.tsx`, `VendorDashboard.tsx`, `kurir/page.tsx`, `CourierDashboard.tsx`, `track/page.tsx`, `vendor-products.ts`, `vendor-services.ts`, `VendorProductManager.tsx`, `VendorServiceManager.tsx`, `vendor-portal.ts`, `layout.tsx`, `page.tsx`, `mobile/page.tsx`, `ProductCard.tsx`, `customerType.ts`
- **Solusi**: Merapikan indentasi mobile manual (`pl-0 sm:pl-11`), menyinkronkan isi manual dengan fitur terbaru, menambah tombol **Kembali ke Beranda** di `/lapak`, `/kurir`, & `/track`, mengaktifkan 2-tahap Force Delete snapshot di `/lapak`, dan mengganti 100% raw emoji UI ke `lucide-react` / label teks bersih.

### [ISS-022] Penguatan Alur Checkout QRIS Terkunci, Patokan Rumah, Portal Login Cepat, & Tabel Data Warga
- **Status**: RESOLVED (2026-12-04, Commit `1005284`)
- **Komponen**: `checkout/page.tsx`, `mobile/checkout/page.tsx`, `Navbar.tsx`, `mobile/page.tsx`, `AdminPartnersTab.tsx`, `order.ts`, `orderSopEngine.ts`
- **Solusi**: Label eksplisit *"Alamat dan Ciri-Ciri / Patokan Rumah"*, menyembunyikan tombol lanjut/lacak di checkout QRIS hingga status `paid` (poll 4 detik), akses cepat Login Penjual/Kurir/Lacak di header & beranda mobile, serta konversi Data Warga `/admin` ke tabel + CSV export.

### [ISS-021] Ikon PWA Android, Service Worker Native, & Toast Instalasi PWA
- **Status**: RESOLVED (2026-12-04, Commit `1005284`)
- **Komponen**: `public/sw.js`, `public/manifest.json`, `public/pwa-toast.png`, `public/icon-192.png`, `public/icon-512.png`, `PwaInstallToast.tsx`, `layout.tsx`
- **Solusi**: Menambah Service Worker native bersih, ikon Android PWA, dan `PwaInstallToast` interaktif.

### [ISS-020] Audit Mobile Android 3M (`360px` / `393px` / `412px`) & Session 14 Hari
- **Status**: RESOLVED (2026-12-04)
- **Solusi**: Menambahkan token sesi 14 hari HMAC untuk semua portal, breakpoint Android 3M, touch target minimal `36px`, dan mencegah overflow horizontal.

### [ISS-019] s.d. [ISS-005] Stabilisasi Portal Penjual/Kurir, Keuangan Kas `16:00 WIB`, & Peta UMKM
- **Status**: RESOLVED (2026-11-25 – 2026-12-02)
- **Ringkasan**: Menambahkan portal pesanan `/lapak` & `/kurir` tahan format `08`/`628`, 1-link `Ambil & Mulai Antar` lengkap alamat/WA/Maps lapak penjual, `isCourierConfirmedForOrder` guard, pembukuan kas awal kurir `Rp100.000` & blokir `48 jam`, serta tab **Peta UMKM** (`Leaflet` + GeoJSON Pondokrejo).

### [ISS-003] & [RES-001]–[RES-002] Migrasi `viewport.themeColor` & Setup Port Dev
- **Status**: RESOLVED (2026-09-16 & 2026-12-02)
- **Solusi**: `themeColor` dipindah ke `export const viewport: Viewport`. Port dev sempat distandarkan di `3333`; sejak 2026-12-12 dipakai **`3100`** (port aman sesuai konvensi) dan seluruh dokumentasi sudah diselaraskan.
