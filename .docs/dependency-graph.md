# Graf Dependensi & Analisis Dampak

**Pasar Warga Pondokrejo — Peta Ketergantungan Modul & Komponen**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` — 19 tabel, `registrationGuard.ts`, `resolveAdminAlertPhone`, `sendAdminWebPush`; 25 berkas / 136 unit test)*

---

## 1. Critical Files (Pondasi Inti — Ubah dengan Hati-Hati)

| File Path | Tipe Modul | Dampak Jika Berubah |
|---|---|---|
| `src/types/index.ts` | TypeScript Core Contracts | Mengubah `Product`, `Vendor`, `Service`, atau `Order` memengaruhi halaman, admin tabs, dan server actions. |
| `src/db/schema.ts` | Drizzle Schema (19 tabel) | Perubahan kolom memengaruhi seluruh query Drizzle, `db/init.sql`, dan seeder (termasuk `activity_logs`, `push_subscriptions`, & `courier_settlements.legacy_id` UNIQUE). |
| `src/db/orderRepository.ts` | Write-path SQL + CAS | Semua mutasi order, kurir, settlement, dan worker bergantung pada guard status/claim atomik di sini (`verifyVendorOwnsOrder`, `fetchCourierFloatCash`, `fetchActiveOrderStockItems`, `markOrderReviewed`). |
| `src/db/index.ts` | Driver & Pool MySQL (`mysql2`) | Konfigurasi `DB_TIMEZONE='Z'`, `enableKeepAlive`, `idleTimeout: 30000`, `maxIdle: 4` untuk mencegah `ECONNRESET`. |
| `src/db/queries.ts` | Read-path SQL (`getAppSettings`, katalog) | Konfigurasi aplikasi (`kalurahanItemFee` default `0`, ongkir `6000/4000/2000`) & etalase publik (`gt(products.stock, 0)` + `isOpen`); `getStorefrontItemFee` + `toStorefrontProductPrice` pada 5 query produk & offset filter `minPrice`/`maxPrice`; `buildSearchLikePattern` (`%keyword%`) & `withDbRetry`. |
| `src/lib/whatsapp.ts` | Notification Formatter & Fonnte Client | Format pesan WA multi-channel bebas emoji & alamat jemput penjual ke `https://api.fonnte.com/send`, timeout `AbortController` `12s`, `resolveAdminAlertPhone(settings)` (`admin_phone_2 \|\| admin_phone`), plus `sendAdminLogNotification` (gate kuota log admin via `is_admin_wa_log_enabled`). |
| `src/lib/registrationGuard.ts` | Public Registration Anti-Spam Guard | Validasi nomor WA, cooldown `5 menit` per nomor per role, dan plafon burst `15/jam` per role pada `registerVendor` & `registerCourier`. |
| `src/context/CartContext.tsx` | Global State Management | State keranjang (`localStorage`), sanitasi `sanitizeStoredCart` (tahan payload korup/era Sanity), & estimasi ongkir. |
| ~~`src/sanity/lib/client.ts` & `live.ts`~~ | *(dihapus — Fase 4)* Sanity Client & No-Store Fetch | Tidak lagi dipakai; seluruh read/write via Drizzle. |
| ~~`src/sanity/lib/queries.ts`~~ | *(dihapus — Fase 4)* GROQ Query Library | Digantikan `src/db/queries.ts` (Drizzle). |
| ~~`src/sanity/lib/image.ts`~~ | *(dihapus — Fase 4)* Sanity Image Asset Builder | Aset kini self-host `public/uploads/` via helper path `/uploads`. |

---

## 2. High-Impact Files (Alur Transaksi, Pembayaran, Admin, & Routing)

| File Path | Depends On | Used By | Impact | Catatan Khusus |
|---|---|---|---|---|
| `src/middleware.ts` | Next.js Engine, UA Regex | Seluruh HTTP request | **Tinggi** | Rewrite mobile (`/mobile/*`) & pengecualian `/admin`, `/lapak`, `/kurir`, `sw.js`, `manifest.json`. |
| `src/app/actions/order.ts` | `whatsapp.ts`, `qrisEngine.ts`, `courierFinanceEngine.ts`, `courierAssigner.ts`, `actionToken.ts`, `shippingCalculator.ts`, `operatingHours.ts`, `orderStatus.ts`, `queries.ts` | `/checkout`, `/mobile/checkout`, `/track/[orderNumber]`, `/order/action` | **Tinggi** | Checkout COD/QRIS (validasi toko buka & stok `> 0`), auto-issue `buyerSessionToken`, estimasi ongkir jarak, snapshot finansial, & transisi order (`evaluateProductOrderTransition`). |
| `src/app/actions/admin.ts` | `orderSopEngine.ts`, `courierFinanceEngine.ts`, `qrisEngine.ts`, `actionToken.ts` | `/admin` (8 tab), `vendor-products.ts`, `vendor-services.ts` | **Tinggi** | Auth Admin, Zero-Draft CRUD semua entitas, `adminDeleteDocument` Force Snapshot, rekonsiliasi kas, SOP trigger. |
| `src/app/actions/buyer.ts` | `actionToken.ts` | `/track`, `/mobile/track` | **Sedang** | Auto-restore `pawon_buyer_session`, lookup multi-varian nomor HP, riwayat order + snapshot nama. |
| `src/lib/qrisEngine.ts` | Pure TS | `DynamicQrisCard.tsx`, `order.ts`, `admin.ts`, `appSettingsType.ts` | **Tinggi** | Parser TLV EMVCo, validasi CRC-16, injeksi Tag 54 nominal terkunci. |
| `src/lib/actionToken.ts` | Node `crypto` | `whatsapp.ts`, `order.ts`, `service-order.ts`, `buyer.ts`, `vendor-portal.ts`, `courier-portal.ts`, `courierAssigner.ts`, `admin.ts` | **Tinggi** | HMAC `?k=...`, sesi portal 14 hari, & normalisasi telepon `08`/`628`/`+628`. |
| `src/lib/courierAssigner.ts` | `actionToken.ts`, `shippingCalculator.ts` | `order.ts`, `orderSopEngine.ts`, `admin.ts`, `/track`, `/mobile/track`, `VendorDashboard.tsx`, `CourierDashboard.tsx` | **Tinggi** | Zona dekat `1.5 km` + fairness harian + `lastAssignedAt`, lock 1 order aktif hingga `delivered`, & guard `isCourierConfirmedForOrder`. |
| `src/lib/orderSopEngine.ts` | `sopClassifier.ts`, `courierSettlementSync.ts`, `orderRepository.ts`, `queries.ts`, `whatsapp.ts` | `instrumentation.ts`, `/api/cron/order-sop`, `admin.ts` | **Tinggi** | Evaluasi SLA order (`auto_complete_delivered` memakai `finalizeCompletedOrderTx`, `fetchActiveOrderStockItems`, & `fetchCourierFloatCash`), auto-skip kurir (`sopCourierTimeoutMinutes`, CAS `courier_offered_at`), & pembatalan QRIS (`sopQrisTimeoutMinutes` default 20m) via guard CAS SQL. |
| `src/lib/sopClassifier.ts` | Pure TS (tanpa DB) | `orderSopEngine.ts`, `AdminOrdersTab.tsx`, test | **Sedang** | Klasifikasi SLA & tipe SOP — client-safe (tidak menarik mysql2). |
| `src/lib/courierSettlementSync.ts` | `courierFinanceEngine.ts`, `orderRepository.ts`, `queries.ts`, `whatsapp.ts` | `orderSopEngine.ts`, `instrumentation.ts`, `admin.ts` | **Tinggi** | Tutup buku `16:00 WIB`, peringatan `24 jam`, blokir `48 jam`, & flag blokir kurir via SQL. |
| `src/instrumentation.ts` | `orderSopEngine.ts`, `courierSettlementSync.ts` | Next.js Runtime Startup | **Sedang** | Interval `1m` (skip kurir & QRIS 20m timeout), `5m` (setoran `16:00 WIB`), `10m` (SOP umum) pada `NODE_ENV=production`. |
| `src/components/DynamicQrisCard.tsx` | `qrisEngine.ts`, `qrcode.react` | `/checkout`, `/mobile/checkout`, `TrackQrisPaymentBox.tsx` | **Sedang** | Render kartu QRIS PNG `<img>` (`orderNumber` & batas waktu WIB), `resolveQrSaveStrategy` & `dataUrlToPngFile`, iOS Share `{ files }` + `AbortError`, unduh `Blob` Android/Desktop, & fallback WebView. |
| `src/components/TrackQrisPaymentBox.tsx` | `DynamicQrisCard.tsx`, `order.ts` | `/track/[orderNumber]`, `/mobile/track/[orderNumber]` | **Sedang** | Menampilkan QRIS belum bayar pada link WA + auto-poll 4 detik & `router.refresh()`. |
| `src/components/PwaInstallToast.tsx` | `src/lib/pwaInstall.ts` (pure TS) | `src/app/layout.tsx` | **Rendah** | Toast pasang aplikasi HP; semua platform punya tombol `X` + simpan 7 hari, serta disembunyikan (`shouldHidePwaToast`) di `/cart`, `/checkout`, detail item, `/track`, `/order/*`, & portal. |
| `src/components/OutOfServiceBanner.tsx` | `order.ts` (`getPublicPaymentSettings`) | `src/app/layout.tsx` | **Sedang** | Banner & toast *Out of Service* saat `isMaintenance` aktif / di luar jam operasional. |
| `src/app/actions/reviews.ts` & `OrderReviewForm.tsx` | `orderRepository.ts`, `admin.ts` | `/track/[orderNumber]`, `/vendor/[slug]`, `/admin` | **Sedang** | Simpan & moderasi bintang 1–5 + ulasan toko/kurir serta agregasi cache `ratingAvg`. |
| `src/lib/partialCancel.ts` | `shippingCalculator.ts` (pure TS, tanpa DB) | `orderRepository.ts`, `admin.ts`, `vendor-portal.ts`, `AdminOrdersTab.tsx`, test | **Tinggi** | `computePartialCancel` (menjaga tarif luar kalurahan, refund pembeli dari `price` + selisih ongkir, sisa `newProductSubtotal` dari `sellerPrice`, sisa `newKalurahanFeeAmount`) & `resolveRefundDue` (satu-satunya sumber nominal refund). Client-safe — tidak menarik mysql2. |
| `src/lib/incompletePartners.ts` | Pure TS | `admin/page.tsx`, `AdminIncompletePartnersModal.tsx`, `incompletePartners.test.ts` | **Rendah** | Deteksi `No. WA`, `Padukuhan`, `Alamat`, dan `Titik GPS` kosong pada kurir & toko untuk peringatan modal `/admin`. |
| `src/lib/slug.ts` | Pure TS | `actions/vendor.ts` | **Rendah** | `sanitizeSlug` (dengan suffix acak untuk mencegah benturan slug `registerVendor`) & `normalizeSlugSegments`. |
| `src/lib/orderEta.ts` & `OrderEtaBanner.tsx` | Pure TS (`Asia/Jakarta`) | `order.ts`, `/track/[orderNumber]`, `/mobile/track/[orderNumber]` | **Rendah** | Hitung & tampilkan estimasi waktu selesai penyiapan/pengiriman (WIB). |
| `src/lib/financeReport.ts` & `AdminFinancePrintReport.tsx` | `courierFinanceEngine.ts`, `formatDisplay.ts` | `AdminFinanceTab.tsx`, `admin/page.tsx` | **Sedang** | Pratinjau & cetak laporan kas formal ukuran kertas A4/F4 (Harian, Bulanan, Tahunan). |
| `src/lib/bestSellers.ts` & `formatDisplay.ts` | Pure TS (`types`) | `page.tsx`, `mobile/page.tsx`, `product/[...slug]`, `mobile/product/[...slug]`, `RelatedProductsMarquee.tsx`, `vendors/*`, `vendor/*`, `service/*`, `track/*`, `CourierDashboard.tsx` | **Sedang** | Ranking Paling Laris (`computeDynamicBestSellers`), produk sejenis berjalan (`computeRelatedBestSellers`), & normalisasi Title Case, alamat RT/RW, bebas emoji UI, dan `wa.me` `628...`. |
| `src/lib/imageOptimizer.ts` | `sharp` | `actions/admin.ts`, `actions/vendor.ts`, `actions/vendor-products.ts` | **Sedang** | Validasi & konversi otomatis seluruh gambar unggahan ke `.webp` (maks `1200px`, q82; GIF animasi dipertahankan). |
| `src/lib/activityLogger.ts` | `db/schema.ts`, `next/headers` | `actions/admin.ts`, `actions/order.ts`, `actions/vendor-portal.ts`, `actions/courier-portal.ts`, `orderSopEngine.ts`, `AdminSettingsQrisTab.tsx` | **Sedang** | Pencatatan audit trail IP, User-Agent, & metadata tersanitasi ke `activity_logs` (retensi 90 hari). |
| `src/components/RelatedProductsMarquee.tsx` | `lucide-react`, `img.ts`, `formatDisplay.ts`, `globals.css` | `/product/[...slug]`, `/mobile/product/[...slug]` | **Rendah** | Marquee horizontal produk sejenis & terlaris (`aspect-square`, jeda hover/sentuh, kompak untuk desktop & mobile). |
| `src/components/ImageCropModal.tsx` | Pure `<canvas>` + `lucide-react` | `VendorProductManager.tsx`, `AdminCatalogTab.tsx`, `productionBugFixes.test.ts` | **Rendah** | Pemotong foto produk rasio `1:1` (`1000×1000`, geser & zoom sentuh/mouse) sebelum dikirim ke `imageOptimizer.ts`. |
| `src/lib/orderStatus.ts` | Pure TS | `order.ts`, `buyer-order.ts`, `/track/[orderNumber]`, `/mobile/track/[orderNumber]`, `productionBugFixes.test.ts` | **Tinggi** | Validasi transisi maju status order & guard `canBuyerCompleteOrder` (pembeli hanya bisa konfirmasi selesai saat `delivering`/`delivered` untuk produk). |
| `src/lib/orderAlertSound.ts` & `SoundAlertToggle.tsx` & `TrackOrderLiveWatcher.tsx` | Web Audio API + `localStorage` | `VendorDashboard.tsx`, `CourierDashboard.tsx`, `admin/page.tsx`, `/track/[orderNumber]`, `/mobile/track/[orderNumber]` | **Rendah** | Notifikasi Tingkat 1: auto-polling ringan, chime suara, getar, & deteksi baseline order baru (0 library, 0 kuota WA). |
| `src/lib/webPush.ts` & `PushNotifyToggle.tsx` & `src/app/api/push/subscribe/route.ts` | `web-push`, `db/schema.ts` (`push_subscriptions`), `actionToken.ts` | `public/sw.js` (`pawon-v5`), `order.ts`, `orderNotifications.ts`, `orderSopEngine.ts`, portal `/lapak`, `/kurir`, `/admin`, `/track` | **Sedang** | Web Push PWA fail-safe (skip diam bila VAPID belum disetel, auto-hapus endpoint `404`/`410`, dukung iOS 16.4+ PWA via `isStandalone`). |

---

## 3. Leaf & Verification Files

- `src/app/uploads/[filename]/route.ts` (dynamic runtime media handler untuk `public/uploads/*`)
- `src/components/InstallGuideDialog.tsx` (dialog permanen panduan instalasi PWA — footer desktop & kartu beranda mobile `hideWhenStandalone`)
- `src/app/api/version/route.ts`, `src/app/api/debug-couriers/route.ts`
- `src/app/manual/{admin,kurir,pembeli,penjual}/page.tsx`
- `src/app/info/page.tsx` & `[slug]/page.tsx`
- `src/lib/dbRetry.ts` (pure TS helper retry koneksi SQL transien `ECONNRESET`/`PROTOCOL_CONNECTION_LOST`)
- `src/lib/chunkRecovery.ts`, `src/components/AppErrorFallback.tsx`, `src/app/{error,global-error}.tsx` (pemulihan chunk skew pasca-deploy)
- `src/components/CatalogSkeleton.tsx`, `src/app/{products,categories}/loading.tsx`, `src/app/mobile/{products,categories}/loading.tsx`
- `src/__tests__/*.test.ts`, `src/app/actions/order.test.ts`, `src/components/Cart/AddToCartButton.test.tsx`, `src/components/PwaInstallToast.test.tsx`, `src/components/InstallGuideDialog.test.tsx`, `src/components/DynamicQrisCard.test.tsx` (24 berkas unit / 126 test Vitest)
- `src/__tests__/*.e2e.ts` (2 berkas / 21 test, dijalankan terpisah via `npm run test:e2e`)
