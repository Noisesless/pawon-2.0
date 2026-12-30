# Spesifikasi API & Server Actions PAWON

**Pasar Warga Pondokrejo — Integrasi Endpoint, Engine, & Logika Server**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` — `resolveAdminAlertPhone`, `sendAdminWebPush`, timeout Fonnte 12s, `registrationGuard.ts`, fallback cookie `/api/push/subscribe`, & fix `problem`)*

Aplikasi PAWON mengombinasikan **REST Route Handlers** (diagnostik & cron worker), **Core Library Engines** (`src/lib/*`), dan **Next.js Server Actions** (`'use server'`).

---

## 1. REST Route Handlers (`src/app/api/*`)

| Endpoint | File | Akses | Deskripsi |
|---|---|---|---|
| `GET /uploads/[filename]` | `src/app/uploads/[filename]/route.ts` | Publik (validasi nama & ekstensi) | Menyajikan aset `public/uploads/*` secara dinamis di runtime (`force-dynamic`, anti path-traversal, MIME gambar, `Cache-Control: immutable`). |
| `GET /api/version` | `src/app/api/version/route.ts` | Publik | Status aplikasi, versi runtime, dan timestamp anti-cache. |
| `GET /api/debug-couriers` | `src/app/api/debug-couriers/route.ts` | Dev-only + `CRON_SECRET` (`404` di production) | Diagnostik kurir aktif di lingkungan dev (diblokir di produksi). |
| `GET /api/cron/order-sop` | `src/app/api/cron/order-sop/route.ts` | `CRON_SECRET` (`Bearer` / `?secret=`, *fail-closed* `500` di produksi bila kosong) | Eksekusi SOP SLA & timeout (`?dryRun=true`, `?force=true`). |
| `GET/POST/DELETE /api/push/subscribe` | `src/app/api/push/subscribe/route.ts` | Publik (GET public key); HTTPS + HMAC (`admin-root` token atau fallback cookie `httpOnly` `pawon_admin_session` / `vendor` / `courier`) atau buyer session / `ORD-...` (POST/DELETE) | Kelola langganan Web Push PWA di `push_subscriptions` (`UNIQUE endpoint_hash`). |

---

## 2. Core Business, Payment & SOP Engines (`src/lib/*`)

| Modul | Simbol Utama | Deskripsi |
|---|---|---|
| `src/lib/qrisEngine.ts` | `calculateCRC16`, `validateCRC16`, `parseTLVString`, `parseQRIS`, `DEFAULT_PAWON_STATIC_QRIS`, `generateDynamicQRIS` | Parser EMVCo QRIS, injeksi nominal Tag `54`, dan hitung ulang CRC-16 Tag `63`. |
| `src/lib/actionToken.ts` | `createOrderActionToken`, `verifyOrderActionToken`, `buildOrderActionUrl`, `createPortalSessionToken`, `verifyPortalSessionToken`, `normalizePhoneTo62`, `getPhoneLookupVariants` | Token HMAC untuk tautan aksi WA (`?k=...`, mendukung `vendorId` opsional agar terikat per toko pada multi-vendor) & sesi portal 14 hari + normalisasi nomor telepon (`08`/`628`/`+628`). |
| `src/lib/courierAssigner.ts` | `pickNextRoundRobinCourier`, `isCourierConfirmedForOrder`, `isOrderLockingCourier` | Antrean kurir zona dekat (`1.5 km`) berbasis pemerataan order harian + tie-break `lastAssignedAt`, kunci 1 order aktif hingga `delivered`, serta guard visibilitas kurir sebelum `Terima Order`. |
| `src/lib/orderSopEngine.ts` | `runCourierTimeoutCheck`, `runQrisTimeoutCheck`, `runOrderSopEvaluation` (re-export tipe `SopConfig`, `SopCandidate`, `SopEvaluationResult`) | Pembatalan QRIS belum bayar dinamis (`sopQrisTimeoutMinutes`, default `20` menit — guard CAS `cancelPendingQrisOrder`), auto-skip kurir (`sopCourierTimeoutMinutes` — klaim CAS `courier_offered_at`), penutupan SLA order (`pending`/`delivered`/macet via `patchOrder`), & pemicu tutup buku kas. |
| `src/lib/sopClassifier.ts` | `classifyOrderForSop`, `getHumanActionSummary`, `DEFAULT_SOP`, tipe `SopConfig`/`SopCandidate`/`SopEvaluationResult` | Classifier SLA **murni** (tanpa DB) — aman dipakai Client Component (`AdminOrdersTab`) & test. |
| `src/lib/courierFinanceEngine.ts` | `DEFAULT_KALURAHAN_ITEM_FEE`, `toStorefrontProductPrice`, `resolveFinanceConfig`, `assignOrderSettlementPeriodKey`, `isOrderEligibleForCashLedger`, `computeOrderFinanceSnapshot`, `computeCourierLedgerSummary`, `getWibParts`, `wibDateHourToIso` | Helper finance **murni**: kas awal kurir (`Rp100.000`), ongkir default (`6000` = `4000` kurir : `2000` kas Kalurahan), fee kas Kalurahan per item default `0` (`toStorefrontProductPrice`, `sellerPrice` kompatibel historis), dana talangan, cutoff `16:00 WIB`, filter `financeLedgerStartedAt`. |
| `src/lib/courierSettlementSync.ts` | `syncDailyCourierSettlements` | Sinkronisasi SQL buku kas harian: tutup buku `16:00 WIB`, peringatan `24 jam`, blokir `48 jam`, & flag `is_settlement_blocked` kurir. |
| `src/lib/shippingCalculator.ts` | `OUTSIDE_PONDOKREJO_VALUE`, `PONDOKREJO_DUSUNS`, `calculateDusunShipping`, `calculateDistanceShipping`, `estimateVillageRoadKm`, `detectOutsidePondokrejoAddress`, `resolveDusunName`, `resolveLocationPoint` | Ongkir multi-padukuhan + jarak pembeli: `min(plafon, 6000 × N padukuhan unik + pembulatan500(max(0, max(jarakPadukuhan, jarakPenjualKePembeli) − 1,5) × 1500))` dengan `shippingRoadFactor` dinamis (default `1.30`), pembulatan seragam `FEE_ROUNDING_STEP = 500`, split `4000` kurir : `2000` kas Kalurahan, opsi `LUAR_PONDOKREJO` wajib GPS, & deteksi kata kunci alamat luar desa. |
| `src/lib/partialCancel.ts` | `computePartialCancel`, `resolveRefundDue` | **Murni (tanpa DB)** — inti pembatalan sebagian: tandai item satu vendor, hitung refund pembeli dari `price` + selisih ongkir, hitung sisa `newProductSubtotal` dari `sellerPrice` dan `newKalurahanFeeAmount` dari item tersisa. `resolveRefundDue(order)` = satu-satunya sumber nominal refund. |
| `src/lib/operatingHours.ts` | `getStoreOperatingStatus` | Validasi jam operasional PAWON (mode pemeliharaan & jam buka-tutup WIB). |
| `src/lib/orderEta.ts` | `computeOrderEtaInfo`, `formatWibTime` | Menghitung estimasi waktu selesai penyiapan & pengiriman dalam zona waktu WIB (`Asia/Jakarta`). |
| `src/lib/orderStatus.ts` | `evaluateProductOrderTransition`, `canBuyerCompleteOrder`, `getProductOrderRank` | Validasi transisi maju status order, pencegah lompat status oleh pembeli sebelum `delivering`/`delivered`, & penentu visibilitas tombol selesai di halaman lacak. |
| `src/lib/bestSellers.ts` | `computeDynamicBestSellers`, `computeRelatedBestSellers` | Mengurutkan produk toko buka berstok `> 0` berdasarkan frekuensi & kuantitas order non-batal serta memilih hingga 8 produk sejenis & terlaris untuk marquee halaman detail produk. |
| `src/lib/imageOptimizer.ts` | `optimizeUploadedImage`, `ALLOWED_UPLOAD_EXT`, `ALLOWED_UPLOAD_MIME`, `MAX_UPLOAD_BYTES` | Validasi MIME/ukuran (`<= 5 MB`) dan konversi otomatis unggahan gambar ke WebP kualitas `82` (maks `1200px`) via `sharp` (GIF animasi tetap). |
| `src/lib/activityLogger.ts` | `logActivity`, `fetchRecentActivityLogs`, `purgeOldActivityLogs`, `sanitizeActivityMetadata` | Audit trail non-blocking ke `activity_logs` (aktor, aksi, IP, User-Agent, redaksi field rahasia PIN/token, retensi 90 hari). |
| `src/lib/formatDisplay.ts` | `formatDisplayTitle`, `formatDisplayAddress`, `stripRawEmojis`, `parseStructuredDescription`, `formatDescriptionText`, `formatWhatsAppNumber` | Normalisasi Title Case, alamat RT/RW, pembersihan emoji mentah view-layer, & normalisasi link WA `628...`. |
| `src/lib/financeReport.ts` | `buildFinanceCashReport`, `getDefaultReportSelectors` | Menyusun laporan rekapitulasi kas formal Harian, Bulanan, & Tahunan untuk cetak kertas A4/F4. |
| `src/lib/categories.ts` | `resolveCategoryTargetType`, `filterCategoriesForForm`, `getActiveStorefrontCategories`, `getActiveProductFilterCategories`, `getActiveServiceFilterCategories`, `getCategoryStorefrontHref` | Klasifikasi `targetType`, penyaringan kategori aktif etalase/filter, & pembentuk tautan aman kategori. |
| `src/lib/pwaInstall.ts` | `detectPwaInstallPlatform`, `shouldHidePwaToast` | Deteksi platform instalasi PWA (iOS/iPadOS/WebView/Android/desktop) & pengecualian rute transaksi/detail/portal. |
| `src/lib/incompletePartners.ts` | `findIncompletePartners` | Helper murni pendeteksi field wajib kosong (`No. WA`, `Padukuhan`, `Alamat`, `Titik GPS`) pada kurir dan toko untuk modal peringatan `/admin`. |
| `src/lib/slug.ts` | `sanitizeSlug`, `normalizeSlugSegments` | Normalisasi slug unik (opsi random suffix pada `registerVendor`) & segmen URL aman. |
| `src/lib/dbRetry.ts` | `isTransientDbError`, `withDbRetry` | Deteksi error soket SQL transien (`ECONNRESET`, `PROTOCOL_CONNECTION_LOST`, dkk.) & retry 1x otomatis pada `src/db/queries.ts`. |
| `src/lib/chunkRecovery.ts` | `isChunkLoadError`, `tryAutoRecoverChunkError` | Deteksi `ChunkLoadError` / mismatch Server Action pasca-deploy & trigger 1x reload aman dengan cooldown `sessionStorage` 15 detik. |
| `src/lib/orderAlertSound.ts` | `isSoundAlertEnabled`, `setSoundAlertEnabled`, `unlockAlertAudio`, `playOrderAlertChime`, `vibrateAlert`, `collectNewOrderIds` | Suara notifikasi Web Audio API, getar ringan, dan deteksi baseline order baru untuk `/lapak`, `/kurir`, `/admin`, dan `/track`. |
| `src/lib/webPush.ts` | `hashPushEndpoint`, `isValidPushEndpoint`, `getPublicVapidKey`, `isWebPushConfigured`, `sendWebPushToTarget`, `sendAdminWebPush`, `sendWebPushToVendors` | Pengirim Web Push PWA lazy-load & fail-safe (`TTL: 3600`, `urgency: 'high'`, skip diam bila VAPID kosong, hapus otomatis endpoint `404`/`410`). |
| `src/lib/registrationGuard.ts` | `checkPublicRegistrationGuard` | Validasi format WA & anti-spam ringan pendaftaran mitra publik (cooldown `5 menit` per nomor per role, plafon burst `15/jam` per role). |

---

## 3. Katalog Server Actions (`src/app/actions/*`)

Mutasi transaksional (checkout, status order, registrasi, buyer login, worker) menulis ke **MariaDB/MySQL via Drizzle**. Sejak Fase 4, mutasi Admin Center & Portal Penjual/Kurir juga via Drizzle — write-path Sanity (`SANITY_API_WRITE_TOKEN`) sudah dicabut sepenuhnya.

### A. Pesanan Barang & Konfigurasi Pembayaran (`order.ts`)
| Fungsi | Parameter | Deskripsi |
|---|---|---|
| `getPublicPaymentSettings` | `-` | Mengembalikan status QRIS, merchant/NMID/payload, `qrisTimeoutMinutes` (default `20`), jam operasional, dan parameter ongkir jarak. |
| `estimateOrderShipping` | `productIds, destinationPoint?` | Menghitung estimasi ongkir: memakai `calculateDusunShipping` bila vendor punya padukuhan resmi, fallback ke `calculateDistanceShipping` berbasis koordinat. |
| `createOrder` | `formData, items, totalAmount, shippingFee, customerId?, destinationCoords?, destinationDusun?` | Validasi buka/tutup toko, keranjang tidak kosong, integer `quantity` `1..999`, `productId` valid DB (harga 100% otoritatif dari DB), & stok (`stock > 0`, kecukupan qty), snapshot finansial & ongkir multi-padukuhan (`6000 × N`), COD otomatis Round-Robin, QRIS menunggu verifikasi Admin, Web Push non-blocking, dan `buyerSessionToken`. |
| `updateOrderStatus` | `orderNumber, newStatus, note?, courierId?, courierPhoneParam?, actionGuard?` | **Wajib** `actionGuard` + HMAC token valid di semua panggilan; scope per toko via `cancelVendorItemsTx`/`markVendorItemsReadyTx` untuk `role=seller` (1 toko & multi-toko; guard duplikat `shipped`, refund kritis ke `adminPhone2 || adminPhone`, `logActivity`); `delivering` mengisi `picked_up_at`; broadcast WA & Web Push. |
| `getOrderPaymentStatus` | `orderNumber` | Mengecek `status`, `paymentStatus`, `qrisClaimedAt`, dan `qrisClaimCount` real-time (dipakai polling checkout & `TrackQrisPaymentBox`). |
| `claimQrisPayment` | `orderNumber` | Konfirmasi darurat pembeli ("Saya Sudah Transfer QRIS"): anti-spam maks `3×` & cooldown `5 menit`, tidak memperpanjang batas batal `20 menit`, mengirim WA prioritas ke `adminPhone2 || adminPhone`, & mencatat `activity_logs` (`order.qris_claim`). |
| `getOrderPickupDetails` | `orderNumber` | Mengambil kelompok titik penjemputan penjual (nama toko, alamat, WA, koordinat `lat`/`lng`, daftar barang). |

### B. Pemesanan Jasa Warga (`service-order.ts`)
- `createServiceOrder({ serviceId, customerName, customerPhone, deliveryAddress, serviceDate, notes? })`: Validasi jam operasional & mode *maintenance* (`getStoreOperatingStatus`), lalu mencatat booking jasa (`orderCategory: 'service'`) dengan snapshot harga & notifikasi WA ke penyedia jasa + admin.

### C. Pusat Kendali Admin Zero-Draft (`admin.ts`)
- `verifyAdminPin(pin)`, `verifyAdminSession(token)`: Auth Admin + verifikasi token sesi 14 hari.
- `fetchAdminDashboardData()`, `fetchAllOrders()`: Loader batch 8 tab admin (termasuk `appSettings`, `customers`, `vendors`, `couriers`, `courierSettlements`).
- `updateVendorLocationAction(vendorId, lat, lng)`: Simpan titik GPS UMKM langsung dari peta Leaflet.
- `adminConfirmAndAssignOrder`, `adminDirectAssignCourier`, `adminUpdateOrderDirect`, `adminQuickOrderTransition`: Konfirmasi pembayaran QRIS, penunjukan kurir langsung (meneruskan `actionGuard` HMAC `role: 'admin'`), pembersihan `cancellationReason`/`autoResolutionReason` saat order dipulihkan aktif, dan pencatatan `order.admin_update` ke `activity_logs`.
- `previewOrderSopAction`, `executeOrderSopAction`: Pratinjau (dry-run) dan eksekusi SOP pembatalan/penyelesaian.
- `adminRecoverCancelledQrisOrder(orderId, orderNumber, mode, ...)` & `adminMarkOrderRefunded(orderId, orderNumber, refundNote?)`: Pemulihan order QRIS yang dibatalkan setelah dana masuk (`mode: 'proceed' | 'refund'`, menolak order tanpa item aktif) dan penandaan refund selesai (`status === 'cancelled' || paymentStatus === 'refund_pending' || refundAmount > 0` agar mendukung refund sebagian pada order aktif/selesai). Keduanya memakai `resolveRefundDue()` untuk nominal — **bukan** `total_amount`. Notifikasi kritis QRIS/refund ikut diteruskan ke `adminPhone2` bila terisi.
- `syncCourierSettlementsAction`, `confirmCourierSettlementAction`, `resetCourierFinanceLedgerAction`: Rekonsiliasi kas harian, pencabutan blokir kurir, dan reset periode buku kas.
- `uploadAdminImage`: Unggah gambar ke `public/uploads/` dengan konversi otomatis ke WebP (`optimizeUploadedImage`).
- `fetchActivityLogsAction(params)` & `purgeActivityLogsAction(retentionDays)`: Membaca dan membersihkan histori audit trail `activity_logs` (default retensi 90 hari) dari tab Pengaturan `/admin`.
- `adminDeleteDocument(docId, { force? })`: Zero-draft delete dengan deteksi referrer Sanity (`requiresForce: true`, `refCount`) dan mode `force: true` (melepas referensi order/settlement sambil menyisipkan `*NameSnapshot`).
- `adminToggleOutOfService(isClosed, reason?)`: Saklar 1-klik **Tutup Serentak PAWON** pada header Admin.
- `adminDeleteReview(reviewId)`: Menghapus ulasan publik dan menghitung ulang rata-rata rating toko/kurir.
- `saveAppSettings(...)`: Menyimpan pengaturan global termasuk `defaultShippingFee` (`6000`), `courierCommissionAmount` (`4000`), `kalurahanFeeAmount` (`2000`), `kalurahanItemFee` (`0`), `shippingRoadFactor` (`1.30`, rentang `1.0–3.0`), `adminPhone2`, `sopQrisTimeoutMinutes`, `sopCourierTimeoutMinutes`, `estimatedPrepMinutes`, `estimatedDeliveryMinutes`, jarak ongkir, jam operasional, dan QRIS.
- Full CRUD Zero-Draft: `saveVendor`, `saveCourier`, `saveCustomer`, `saveProduct`, `saveService`, `saveCategory`, `saveBanner`, `saveArticle`, `saveIncubatorService`, `saveIncubatorSettings`.

### D. Portal Penjual (`/lapak` — `vendor.ts`, `vendor-portal.ts`, `vendor-products.ts`, `vendor-services.ts`)
- `registerVendor` *(memakai `sanitizeSlug(name, true)` untuk mencegah tabrakan slug)*, `getVendorByPhone` (varian `08`/`628`/`+628` + session token 14 hari), `resumeVendorSession`, `updateVendorProfile` *(wajib `sessionToken`)* (status buka/tutup & GPS lapak).
- `getVendorOrders(vendorId, sessionToken?)`, `getVendorDailyHistory(vendorId, sessionToken?)`: **Wajib** `sessionToken` HMAC penjual; mengembalikan order aktif (`i.vendorId || i.product?.vendorId`) dan ringkasan histori transaksi hari ini (WIB, memfilter `!it.cancelledAt`) milik toko beserta catatan per item & info kurir terkonfirmasi.
- `vendorOrderTransition(orderNumber, nextStatus, note, vendorId?, sessionToken?)`: Wajib `sessionToken` penjual, memverifikasi kepemilikan order via `verifyVendorOwnsOrder`, mengevaluasi `evaluateProductOrderTransition(..., role: 'seller')`, lalu meneruskan token HMAC `role: 'seller'` ke `updateOrderStatus`.
- `markMyItemsReady(orderNumber, vendorId, sessionToken?)`: Wajib `sessionToken`; menandai barang **toko ini** siap diambil kurir (`order_items.vendor_ready_at`) tanpa mengubah `orders.status`, sehingga toko lain pada order multi-vendor tidak ikut terkunci.
- `cancelVendorItems(orderNumber, vendorId, reason, sessionToken?)`: Wajib `sessionToken`. **Pembatalan sebagian per toko.** Memanggil `cancelVendorItemsTx` (satu transaksi ACID, mempertahankan ongkir luar kalurahan & memakai `resolveDusunName`), lalu mengirim WA ke pembeli & kurir yang ditugasi (kritis) dan log admin lewat gate `is_admin_wa_log_enabled`. Menolak order `completed`/`cancelled`, alasan kosong, vendor tanpa item aktif (celah IDOR), dan item yang sudah `picked_up_at`. Mengembalikan `refundAmount`, `totalRefundAmount` (kumulatif), `shippingRefund`, dan `newTotalAmount`.
- `uploadVendorImage`, `getVendorProducts`, `createVendorProduct`, `updateVendorProduct`, `deleteVendorProduct(id, vendorId, { force? }, sessionToken?)` *(seluruhnya wajib `sessionToken` penjual; delegasi ownership-checked ke `adminDeleteDocument`)*.
- `getVendorServices`, `createVendorService`, `updateVendorService`, `deleteVendorService(id, vendorId, { force? }, sessionToken?)` *(seluruhnya wajib `sessionToken` penjual; delegasi ownership-checked ke `adminDeleteDocument`)*.

### E. Portal Kurir (`/kurir` — `courier.ts`, `courier-portal.ts`)
- `registerCourier` *(menormalkan `dusun` via `resolveDusunName`)*, `getCourierByPhone` (+ token 14 hari), `resumeCourierSession`, `updateCourierStatus`, `getCourierOrders` (dilengkapi daftar lokasi penjemputan penjual + Google Maps), `getCourierDailyHistory`, `getCourierFinanceSummary`, `courierOrderTransition` *(HMAC + cek kepemilikan kurir + allowlist `accepted|reject|shipped|delivering|delivered`)* *(seluruh aksi portal pasca-login wajib `sessionToken` kurir)*.

### F. Warga, Pembeli & Ulasan (`/track` — `customer.ts`, `buyer.ts`, `buyer-order.ts`, `reviews.ts`)
- `getOrCreateCustomer`, `getCustomerById(id, sessionToken?)` *(wajib `sessionToken`)*
- `loginBuyer(phone, pin)`, `verifyBuyerSession(phone, token)`, `getBuyerOrders(phone, sessionToken?)` *(wajib `sessionToken`, varian `getPhoneLookupVariants`, snapshot nama, & identitas kurir terkonfirmasi)*, `changeBuyerPin(..., sessionToken?)` *(wajib `sessionToken`)*.
- `completeOrder`: Validasi kepemilikan sesi pembeli, guard transisi `evaluateProductOrderTransition` (`role: 'buyer'`, mewajibkan `delivering`/`delivered` untuk pesanan produk), dan penyelesaian order.
- `submitOrderReviews`, `getVendorPublicReviews`: Klaim atomik CAS `markOrderReviewed` sebelum `insertReview` untuk mencegah ulasan ganda paralel, simpan rating 1–5 & komentar untuk toko/kurir setelah `completed`, lalu perbarui agregat `ratingAvg`/`ratingCount`.

---

## 4. Layanan Gateway WhatsApp Fonnte (`src/lib/whatsapp.ts`)

Seluruh template pesan bebas emoji mentah UI dengan normalisasi nomor tujuan ke `628...` dan parameter anti-ban `delay: '2-5'` detik:
- `sendWhatsAppNotification(target, message)`
- `sendAdminLogNotification(target, message, isEnabled)` — *gate* kuota: log info admin hanya terkirim bila `is_admin_wa_log_enabled` aktif (default `false` = hemat). Pesan kritis (verifikasi QRIS, refund, penugasan kurir manual) **tidak** melewati helper ini.
- `formatOrderMessage`, `formatServiceOrderMessage`
- `buildCourierOfferMessage` *(memuat alamat jemput lapak, WA penjual, & tautan Google Maps)*, `buildCourierNextStepMessage` *(1-link `Ambil & Mulai Antar`)*
- `buildBuyerStatusMessage`, `buildSellerOrderMessage`
- `buildAdminCodLogMessage`, `buildAdminQrisVerifyMessage`, `buildAdminProgressLogMessage`, `buildSettlementNotificationMessage`
