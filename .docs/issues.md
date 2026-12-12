# Pelacak Isu & Catatan Teknis (Issues Tracker)

**Pasar Warga Pondokrejo — Pelacakan Masalah, Bug, & Riwayat Penyelesaian**
*Terakhir disinkronkan: 2026-12-12 (Pengetatan kuota WA admin + sweep kurir otomatis; Fase 4 Sanity dicabut total; E2E live 10/10; audit dependensi)*

---

## OPEN ISSUES (Dalam Pemantauan)

### [ISS-001] Peringatan Konvensi Next.js 16 (`middleware.ts` ➜ `proxy.ts`)
- **Status**: OPEN
- **Prioritas**: Rendah (Non-blocking)
- **Komponen**: `src/middleware.ts`
- **Deskripsi**: Build Next.js menampilkan notice: `The "middleware" file convention is deprecated. Please use "proxy" instead.`
- **Rencana Solusi**: Migrasi ke konvensi `proxy.ts` saat seluruh adapter stabil.

### [ISS-030] Kerentanan Dependensi dari `npm audit` (13 produksi: 5 high, 7 moderate, 1 low)
- **Status**: OPEN
- **Prioritas**: Sedang (sebelum cutover produksi)
- **Komponen**: rantai `@ducanh2912/next-pwa` → `workbox-build` → `@rollup/plugin-terser` → `serialize-javascript`, `browserslist`, `brace-expansion`, `fast-uri`, `source-map-js`, `terser`, `glob`
- **Deskripsi**: Hasil `npm audit --omit=dev` 2026-12-12: 13 kerentanan (total dengan dev-dependencies: 26 — 9 high, 16 moderate, 1 low). Mayoritas berada di rantai build-time PWA (workbox/terser) dan toolchain browser (`browserslist`), bukan jalur runtime server. Tanpa fix tersedia untuk `glob` dan `serialize-javascript` pada versi terpasang.
- **Rencana Solusi**: Jalankan `npm audit fix` untuk yang tersedia fix, evaluasi ulang setelah `next-pwa` rilis versi baru; catat sebagai prasyarat sebelum deploy 5.4.

### [ISS-002] Deprecation Ekspor Default `@sanity/image-url`
- **Status**: RESOLVED (2026-12-11 — paket `@sanity/image-url` dan seluruh `src/sanity/` dihapus di Fase 4)

### [ISS-004] Penanganan Log Token Live Sanity di Dev
- **Status**: RESOLVED (2026-12-11 — `src/sanity/lib/live.ts` dihapus di Fase 4)

---

## RESOLVED ISSUES (Terbaru — FIFO Ringkas)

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

### [ISS-003] & [RES-001]–[RES-002] Migrasi `viewport.themeColor` & Setup Port Dev `3333`
- **Status**: RESOLVED (2026-09-16 & 2026-12-02)
- **Solusi**: `themeColor` dipindah ke `export const viewport: Viewport`; server pengembangan lokal distandarkan di port `3333`.
