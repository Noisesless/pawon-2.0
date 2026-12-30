# Tinjauan Kualitas Kode & Analisis Deprecation

**Pasar Warga Pondokrejo — Evaluasi Arsitektur Next.js 16, Testing, & Sanity**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` — 25 berkas / 136 unit test; routing `admin_phone_2`, Web Push paralel `TTL 3600`, timeout Fonnte 12s, & guard registrasi publik)*

---

## 1. Ringkasan Status Kesehatan Kode

| Aspek | Status | Catatan Terverifikasi |
|---|---|---|
| **TypeScript Type Checking** | Bersih | `npx tsc --noEmit` lulus dengan `0` error; kontrak entitas di `src/types/index.ts`. |
| **Server-First Architecture** | Baik | Pemisahan tegas antara Server Components, Client Components, dan Server Actions (`src/app/actions/*`). |
| **Admin & Vendor Zero-Draft** | Baik | CRUD Admin (`/admin`) dan hapus katalog Penjual (`/lapak`) menjaga integritas transaksi lewat `*NameSnapshot`. |
| **Dynamic QRIS, Shipping & SOP** | Teruji | Logika TLV EMVCo (`qrisEngine.ts`), klasifikasi SLA & QRIS timeout (`orderSopEngine.ts`), serta `shippingCalculator.ts` dipisahkan sebagai pure functions. |
| **Automated Testing (Vitest)** | Baik | **25 berkas unit** (**136 test case**) lulus 100% — mencakup `adminWaLog.test.ts` (gate log admin, `resolveAdminAlertPhone`, timeout `AbortError`, `checkPublicRegistrationGuard`), `multiVendorWaAndAlerts.test.ts` (`vendorId` HMAC, catatan multi-toko WA, `collectNewOrderIds`, validasi endpoint push HTTPS), `order.test.ts`, `incompletePartners.test.ts`, `dusunNormalisasi.test.ts`, `partialCancel.test.ts`, `operatingAndShipping.test.ts`, `workflowSync.test.ts`, `DynamicQrisCard.test.tsx`, `courierFinance.test.ts`, `activityLogger.test.ts`, `bestSellers.test.ts`, `AddToCartButton.test.tsx`, `PwaInstallToast.test`, `InstallGuideDialog.test`, dan `productionBugFixes`. Ditambah **2 berkas E2E live** (**21 test case**). |
| **UI Anti-Slop, Lighthouse & PWA iOS** | Bersih | Pemindaian `src/` mengonfirmasi `0` raw Unicode UI emoji; seluruh ikon memakai `lucide-react`; hero beranda dioptimasi ke `/hero.webp` & kartu produk `aspect-square` selaras dengan `ImageCropModal` `1:1`; marquee produk sejenis (`RelatedProductsMarquee`) kompak & patuh `prefers-reduced-motion`; serta PWA iOS/Android kompatibel penuh (`pawon-v4`, panduan mobile, `error.tsx`/`loading.tsx`). |
| **Next.js 16 Conventions** | Pantau | Peringatan deprecation non-blocking (`middleware.ts` ➜ `proxy.ts`, `@sanity/image-url` default export, `defineLive` log dev). |

---

## 2. Temuan Deprecation & Modernisasi (Next.js 16 & Sanity v5)

1. **`src/middleware.ts` ➜ `proxy.ts` (`[ISS-001]`)**: Next.js 16 menampilkan deprecation notice; dipertahankan sementara sampai migrasi resmi dievaluasi penuh.
2. **`src/sanity/lib/image.ts` (`[ISS-002]`)**: ~~Default export `@sanity/image-url`~~ — **Resolved**: paket & seluruh `src/sanity/` dihapus di Fase 4; aset kini self-host `public/uploads/`.
3. **`src/app/layout.tsx` (`themeColor`)**: **Selesai** — sudah dipindahkan ke `export const viewport: Viewport`.
4. **`src/sanity/lib/live.ts` (`[ISS-004]`)**: ~~`sanityFetch()` no-store~~ — **Resolved**: dihapus di Fase 4; seluruh read/write via Drizzle (MariaDB), tidak ada lagi jalur Sanity.

---

## 3. Analisis Kompleksitas & Keamanan Kode

- **Sanitasi Nomor WhatsApp, Anti-Ban & Varian Lookup**: Normalisasi `08...` ↔ `628...` ↔ `+628...` diterapkan seragam di `actionToken.ts`, `vendor-portal.ts`, `courier-portal.ts`, `buyer.ts`, dan `whatsapp.ts`, disertai parameter jeda acak Fonnte (`delay: '2-5'` detik).
- **Anti-Spam Ulasan**: Penilaian bintang & ulasan (`reviews.ts`) hanya diperbolehkan 1 kali per order berstatus `completed` (`hasSubmittedReview`), dilengkapi moderasi Admin (`adminDeleteReview`).
- **HMAC Magic Link & Sesi 14 Hari**: Seluruh link aksi WA (`?k=`) dan token sesi 14 hari (`/admin`, `/lapak`, `/kurir`, `/track`) diverifikasi di server tanpa menyimpan PIN mentah di `localStorage`. Batch 2 & 4 (`4b8f891`, `d107740`, `721c131`) menegakkan token sesi HMAC di seluruh mutasi & upload `/lapak`, portal `/kurir`, riwayat/PIN pembeli (`buyer.ts`), profil pelanggan (`customer.ts`), serta pemeriksaan kepemilikan `verifyVendorOwnsOrder` dan transisi `role: 'seller'` di `vendorOrderTransition`. Endpoint `/api/cron/order-sop` *fail-closed* (`500`) di produksi bila `CRON_SECRET` kosong.
- **Pengamanan Endpoint Diagnostik & Sanitasi Input**: `GET /api/debug-couriers` diblokir (`404`) pada `NODE_ENV=production` dan dijaga `CRON_SECRET`; marker popup Leaflet disanitasi via `escapeHtml()`; mutasi order/admin seluruhnya via Drizzle dengan guard status (`patchOrder`/`finalizeCompletedOrderTx`); QRIS Statis tervalidasi checksum CRC-16; normalisasi link `wa.me` lewat `formatWhatsAppNumber()` diterapkan konsisten termasuk di `CourierDashboard` & halaman publik.
- **Kunci Atomik Worker (CAS SQL)**: `runCourierTimeoutCheck()` memakai `claimCourierTimeoutSkip` (CAS `courier_offered_at`) dan `runQrisTimeoutCheck()` memakai `cancelPendingQrisOrder` (guard `status='pending'` + belum dibayar) untuk mencegah eksekusi ganda / dobel notifikasi WA — pengganti `_rev` Sanity (Fase 3).
- **Guard Bundle Turbopack**: driver `mysql2` (modul `fs`/`net`) hanya boleh tertarik dari sisi server. Helper murni dipisah ke `sopClassifier.ts` & `courierFinanceEngine.ts` agar Client Component (`AdminOrdersTab`, `AdminFinanceTab`) tidak menarik layer DB ke bundle klien (`verify-gate` memverifikasi build). Prinsip sama berlaku untuk `partialCancel.ts` — murni tanpa DB, aman diimpor Client Component (`AdminOrdersTab` memakai `resolveRefundDue`).
- **Pembatalan sebagian sebagai invarian keuangan**: `refund_amount` kumulatif = `total_amount` awal − `total_amount` akhir. Invarian ini dijaga tes E2E live, bukan hanya asumsi. Nominal refund tidak boleh dibaca dari `total_amount` setelah pembatalan.
- **Isolasi Harga Etalase (`price`) vs Harga Bersih Penjual (`seller_price`)**: Etalase publik & checkout menambahkan `kalurahanItemFee` (default `Rp0` sesuai Opsi A; bila dinaikkan, otomatis diterapkan di server untuk produk, jasa `+0`), sedangkan `order_items.seller_price`, `orders.product_subtotal`, portal `/lapak`, WA penjual, `Bayar ke Penjual` kurir, dan tutup buku `16:00 WIB` tetap menggunakan harga bersih penjual (`COALESCE(seller_price, price)` untuk order historis). Pada pembatalan sebagian, refund pembeli dihitung dari `price` etalase sedangkan sisa `product_subtotal` & `kalurahan_fee_amount` tetap konsisten.
- **Hardening Audit Ulang `ISS-060` & `ISS-061` (2026-12-25)**: 6 celah kritis/tinggi ditutup: (1) `updateOrderStatus` mewajibkan `actionGuard` + HMAC token valid di semua pemanggilan; (2) `createOrder` menolak keranjang kosong, `quantity` non-bulat/`<=0`/`>999`, dan `productId` tidak dikenal (harga otoritatif DB); (3) `cancelVendorItemsTx` dalam satu `db.transaction` dengan `.for('update')` + cek `affectedRows` mencegah race refund ganda; (4) `getVendorOrders`/`getVendorDailyHistory` wajib `sessionToken` HMAC & `courierOrderTransition` memverifikasi kepemilikan kurir; (5) guard duplikat `shipped` mencegah WA ulang >60s & `adminUpdateOrderDirect` membersihkan alasan batal + mencatat `order.admin_update`; (6) `/api/push/subscribe` menyelaraskan subject `'admin-root'` & `PushNotifyToggle.tsx` memakai `isStandalone` untuk PWA iOS 16.4+. Catatan jujur: `POST /api/push/subscribe` `role: 'buyer'` memakai capability `ORD-...` tanpa batas jumlah subscription per order, dan lock `FOR UPDATE` MySQL belum diuji stres koneksi paralel nyata.
- **Verifikasi produksi & kesiapan go-live (2026-12-14 s/d 2026-12-30)**: Rilis lokal terbaru (`ISS-064`) lulus `tsc --noEmit` (0 error), `vitest` **25 berkas / 136 unit test**, dan `next build` (`30/30` route incl. `/api/push/subscribe`). `npm audit --omit=dev` melaporkan 0 celah runtime langsung (6 temuan transitif hanya di `@ducanh2912/next-pwa` / `workbox-build`, tidak dieksekusi di runtime/Turbopack — dicatat di `tech-stack.md`).
- **Temuan yang harus diwaspadai saat menambah penanda status**: `orders.status` bersifat **global** untuk satu nomor order. Kesiapan per toko wajib disimpan per item (`order_items.vendor_ready_at`), bukan menaikkan `orders.status`, karena satu toko yang menyatakan siap akan mengunci hak batal toko lain (lihat [ISS-039](issues.md)).
- **Harness E2E yang tidak pernah jalan adalah bug senyap**: include default Vitest (`**/*.{test,spec}.*`) tidak cocok dengan `*.e2e.ts`, sehingga suite live selama ini tidak bisa dijalankan lewat perintah terdokumentasi. Diperbaiki dengan `vitest.e2e.config.ts` + script `npm run test:e2e`. Port juga tidak lagi di-hardcode — default port aman `3100`, bisa dioverride `E2E_BASE_URL`.
