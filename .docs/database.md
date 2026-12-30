# Skema Database: MySQL/Drizzle (SSOT) & Dokumen Sanity (Legacy)

**Pasar Warga Pondokrejo — Desain Skema Relasional & Dokumen**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` — `admin_phone_2` sebagai penerima seluruh alert kritis WA; `countAdminOrdersNeedingAction` mencakup `refund_pending`, `problem`, & produk tanpa kurir)*

Mulai Fase 0 (ADR-008), **MariaDB/MySQL + Drizzle ORM** adalah sumber kebenaran untuk order, keuangan, kurir, katalog publik, dan pengaturan aplikasi. Skema didefinisikan di `src/db/schema.ts` (19 tabel), inisialisasi via `db/init.sql`, dan data awal dari snapshot `published.ndjson` (`scripts/import-published.mjs`). **Sanity.io telah dicabut sepenuhnya di Fase 4** — seluruh read/write aplikasi berjalan via Drizzle; dokumen Sanity legacy hanya menjadi arsip snapshot `published.ndjson`.

---

## 0. Skema MySQL/Drizzle (SSOT — `src/db/schema.ts`)

| Tabel | Drizzle Export | Isi Utama |
|---|---|---|
| `vendors` | `vendors` | UMKM: nama, slug, phone, address, **`dusun`** (padukuhan resmi), pin, latitude/longitude, isVerified, isOpen, ratingAvg/ratingCount |
| `categories` | `categories` | Kategori produk/jasa |
| `products` | `products` | Katalog produk: `price` menyimpan **harga bersih penjual** (query publik etalase menambahkan `app_settings.kalurahan_item_fee`), `stock`, FK vendor & kategori (via `product_categories`) |
| `product_categories` | `productCategories` | Many-to-many produk↔kategori |
| `services` | `services` | Jasa warga (priceType fixed/starting_from/hourly/negotiable — tidak dikenakan `kalurahan_item_fee`) |
| `service_categories` | `serviceCategories` | Many-to-many jasa↔kategori |
| `couriers` | `couriers` | Kurir: pin, dusun, koordinat domisili, `last_assigned_at` (CAS round-robin), `custom_float_cash`, `is_settlement_blocked` |
| `customers` | `customers` | Warga: pin, alamat, successfulOrders/failedOrders |
| `orders` | `orders` | Order lengkap: snapshot finansial (`product_subtotal` = `SUM(seller_price × qty)`, `kalurahan_fee_amount`, `total_amount`), status, payment_method/status, **`qris_claimed_at`**, **`qris_claim_count`**, **`qris_reminder_10_sent_at`**, **`destination_dusun`**, **`refund_amount`** (refund kumulatif), `courier_offered_at`, `rejected_courier_ids` (array JSON), timestamp tahapan, ETA, `*NameSnapshot` |
| `order_items` | `orderItems` | Item order: `price` (harga satuan pembeli di etalase), **`seller_price`** (`DECIMAL(12,2) NULL` harga bersih penjual; order lama fallback `COALESCE(seller_price, price)`), snapshot nama produk/toko + catatan per item + **`vendor_id`** (asal toko, dasar pembatalan sebagian), **`cancelled_at`/`cancelled_by`/`cancel_reason`**, **`vendor_ready_at`** (penjual siap), **`picked_up_at`** (kurir ambil) |
| `reviews` | `reviews` | Ulasan bintang 1–5 per order selesai (vendor/kurir) |
| `courier_settlements` | `courierSettlements` | Buku kas harian kurir: `period_key`, `legacy_id` (`settlement-<courierId>-<date>`), cutoff/due, rincian kas, status (`waiting_settlement`/`overdue_warning`/`blocked_overdue`/`settled`) |
| `banners` | `banners` | Banner beranda |
| `articles` | `articles` | Kabar kalurahan |
| `incubator_services` | `incubatorServices` | Layanan inkubator UMKM |
| `incubator_settings` | `incubatorSettings` | Singleton pengaturan inkubator |
| `app_settings` | `appSettings` | Singleton: `admin_phone` (Bot Fonnte & Admin 1 / CS warga), **`admin_phone_2`** (Admin 2 — penerima seluruh alert kritis WA, tervalidasi berbeda dari `admin_phone`), tarif ongkir Opsi A (`default_shipping_fee=6000`, `courier_commission_amount=4000`, `kalurahan_fee_amount=2000`, `kalurahan_item_fee=0`, **`shipping_road_factor=1.30`**), keuangan kurir, QRIS, SOP (`sop_*`, `sop_qris_timeout_minutes=20`, `sop_delivered_complete_hours=2`, `sop_courier_timeout_minutes=5`), jam operasional, `admin_pin`, `is_maintenance`, `is_admin_wa_log_enabled` (default `0`) |
| `activity_logs` | `activityLogs` | Audit trail aktivitas & keamanan (aktor, `action`, `entity_type/id`, `ip_address`, `user_agent`, `metadata` tersanitasi tanpa rahasia, retensi 90 hari) |
| `push_subscriptions` | `pushSubscriptions` | Langganan Web Push PWA (`role`, `subject_id`, `endpoint`, `UNIQUE endpoint_hash`, `p256dh`, `auth`, `user_agent`, timestamp); endpoint `404`/`410` dibersihkan otomatis |

**Konvensi write-path (`src/db/orderRepository.ts`)**:
- Pengganti CAS `_rev` Sanity: guard `WHERE status = <expected>` (`patchOrder`) dan klaim atomik CAS (`claimCourierTimeoutSkip` pada `courier_offered_at`, `cancelPendingQrisOrder`, `pickNextRoundRobinCourierSql` pada `last_assigned_at`, `markOrderReviewed` sebelum `insertReview`).
- `insertAdminSettlement` memperbarui seluruh field snapshot pada duplicate key `(courier_id, period_key)`.
- Seluruh query item order pada laporan, portal, stok auto-complete SOP (`fetchActiveOrderStockItems`), dan keuangan menyaring `cancelled_at IS NULL` agar item batal tidak pernah terhitung ulang.
- Helper `verifyVendorOwnsOrder` memvalidasi kepemilikan item/jasa penjual sebelum transisi status, dan `fetchCourierFloatCash` menyuplai `custom_float_cash` kurir pada `auto_complete_delivered` SOP.
- Kolom `decimal` dipetakan sebagai string; affected rows dibaca dari `result.affectedRows`.
- Semua mutasi multi-write dibungkus transaksi SQL (ACID).
- **Konvensi Pool & Ketahanan Koneksi (`src/db/index.ts`, `src/lib/dbRetry.ts`)**: `DB_TIMEZONE='Z'` (UTC wall-clock), `enableKeepAlive: true`, `keepAliveInitialDelay: 10000`, `maxIdle: 4`, `idleTimeout: 30000` (di bawah `wait_timeout=60s` MariaDB), dan jalur baca `src/db/queries.ts` dibungkus `withDbRetry` (1x retry untuk error soket transien `ECONNRESET` dkk.).

### Pembatalan Sebagian per Toko (`cancelVendorItemsTx`)

Order multi-toko bisa dibatalkan **per penjual**, bukan seluruh order. Seluruh alur berjalan dalam **satu `db.transaction`** dengan lock baris `.for('update')` pada `orders` & `order_items`, cek `affectedRows`, serta fallback `products.vendorId` untuk data lama (mencegah race condition double-refund):

| Kolom | Peran |
|---|---|
| `order_items.vendor_id` | Menandai asal item. Wajib terisi saat checkout — tanpa ini item tidak bisa dikelompokkan per toko. Index `order_items_vendor_idx`. |
| `order_items.seller_price` | Harga bersih satuan penjual (`NULL` pada order lama, fallback ke `price`). Dipakai menghitung sisa `product_subtotal` (`newProductSubtotal`) dan `kalurahan_fee_amount` tersisa, sementara refund pembeli tetap memakai `price` etalase. |
| `order_items.cancelled_at` / `cancelled_by` / `cancel_reason` | Jejak audit per item. `cancelled_at IS NOT NULL` = item batal. |
| `order_items.vendor_ready_at` | Ditandai penjual lewat "Siap Diambil Kurir". Per toko, **tidak** mengubah `orders.status` supaya toko lain pada order yang sama tidak ikut terkunci (`markVendorItemsReadyTx`). |
| `order_items.picked_up_at` | Ditandai kurir saat status berpindah ke `delivering` (`markOrderItemsPickedUpTx`). Ini satu-satunya penanda yang **menutup** pembatalan penjual. |
| `orders.refund_amount` | **Refund kumulatif** — dijumlahkan antar pembatalan berurutan, bukan ditimpa. |

**Aturan hitung** (`src/lib/partialCancel.ts`):
- `refundAmount` = subtotal barang batal + selisih ongkir (bila ongkir turun).
- Ongkir **tidak pernah naik** setelah pembatalan: `min(hasil_hitung_ulang, ongkir_lama)`.
- Bila semua item batal → `status = 'cancelled'`, `courier_offered_at = NULL`, `total_amount = 0`, refund = total awal. Jika masih ada toko aktif dan seluruhnya sudah `vendor_ready_at`, status naik otomatis ke `'shipped'`.
- `wasPaidQris` memeriksa `['paid', 'refund_pending', 'refunded']`; bila nominal refund baru `> 0`, `payment_status` disetel ke `'refund_pending'`.
- Guard: vendor tanpa item aktif (celah IDOR), alasan kosong, dan order `completed`/`cancelled` semuanya ditolak.
- Pembatalan tetap terbuka setelah kurir menerima order; hanya `picked_up_at` yang menolaknya (`Barang sudah diambil kurir`).

**Penyajian**: daftar tugas kurir (`fetchCourierPortalOrders`), kas kurir (`fetchCourierFinanceData`), dan riwayat harian (`fetchCourierTodayOrders`) semuanya menyaring `cancelled_at IS NULL` agar item batal tidak pernah dihitung. Portal kurir dan penjual memuat ulang data saat `visibilitychange` supaya pembatalan yang terjadi saat halaman terbuka langsung terlihat.

**Invarian keuangan** (dijaga tes E2E): `refund_amount` kumulatif = `total_amount` awal − `total_amount` akhir. Setelah pembatalan, `total_amount` adalah **sisa tagihan**, bukan nominal refund — semua tampilan refund wajib memakai `resolveRefundDue()` yang membaca `refund_amount` lebih dulu.

---

## 1. Diagram Relasi Dokumen (Sanity Legacy — Fase 0–2 reference)

```mermaid
erDiagram
    VENDOR ||--o{ PRODUCT : "memiliki"
    VENDOR ||--o{ SERVICE : "menawarkan"
    CATEGORY ||--o{ PRODUCT : "kategorisasi"
    CATEGORY ||--o{ SERVICE : "kategorisasi"
    CUSTOMER ||--o{ ORDER : "memesan"
    COURIER ||--o{ ORDER : "mengantar"
    COURIER ||--o{ COURIER_SETTLEMENT : "rekonsiliasi harian"
    ORDER ||--|{ ORDER_ITEM : "berisi"
    ORDER_ITEM }|--o| PRODUCT : "merujuk / arsip snapshot"
    ORDER ||--o| SERVICE : "jasa / arsip snapshot"

    VENDOR {
        string _id PK
        string name
        string slug
        string phone
        string address
        number latitude
        number longitude
        boolean isVerified
        boolean isOpen
        string closingMessage
    }

    PRODUCT {
        string _id PK
        string name
        string slug
        number price
        number stock
        image image
        reference vendor FK
        boolean isBestSeller
        boolean isPromo
    }

    SERVICE {
        string _id PK
        string name
        string slug
        number price
        string priceType
        reference vendor FK
    }

    COURIER {
        string _id PK
        string name
        string phone
        image photo
        string vehicleInfo
        string plateNumber
        boolean isActive
        string status
        datetime lastAssignedAt
        boolean isSettlementBlocked
    }

    CUSTOMER {
        string _id PK
        string name
        string phone
        string address
        boolean isVerified
        number successfulOrders
        number failedOrders
    }

    ORDER {
        string _id PK
        string orderNumber
        string customerName
        string customerPhone
        string deliveryAddress
        string orderCategory
        number totalAmount
        number shippingFee
        string paymentMethod
        string paymentStatus
        string status
        string autoResolutionReason
        string productNameSnapshot
        string serviceNameSnapshot
        string vendorNameSnapshot
        string courierNameSnapshot
        reference customer FK
        reference courier FK
    }

    APP_SETTINGS {
        string _id PK
        string adminPhone
        number defaultShippingFee
        string siteName
        boolean isMaintenance
        boolean isQrisEnabled
        string qrisMerchantName
        string qrisNmid
        text qrisStaticPayload
        boolean isSopAutoEnabled
        number sopPendingCancelHours
        number sopStuckWarningHours
        number sopDeliveredCompleteHours
        number sopProcessingCancelHours
        number sopCourierTimeoutMinutes
        number sopQrisTimeoutMinutes
        datetime sopLastRunAt
    }
```

---

## 2. Arsip Skema Dokumen Sanity (`src/sanity/schemaTypes/*` — **sudah dihapus**, Fase 4)

> **Catatan**: folder `src/sanity/` sudah tidak ada. Bagian ini disimpan murni sebagai arsip desain field. Sumber kebenaran aktif adalah **bagian 0** (Drizzle). Jangan mengikuti bagian ini saat menulis kode.

### 1. `product` (`productType.ts`)
- `name` (String, Required), `slug` (Slug, Required), `price` (Number, Required, min: 0), `stock` (Number, Required, min: 0)
- `image` (Image w/ Hotspot, Required), `description` (Text)
- `vendor` (Reference → `vendor`, Required), `categories` (Array of Reference → `category`)
- `isBestSeller` (Boolean), `isPromo` (Boolean), `promoDiscount` (Number, 0–100%)

### 2. `service` (`serviceType.ts`)
- `name` (String, Required), `slug` (Slug, Required), `price` (Number, Required)
- `priceType` (`fixed` | `starting_from` | `hourly` | `negotiable`)
- `vendor` (Reference → `vendor`, Required), `categories` (Array of Reference → `category`), `image` (Image, Required)

### 3. `vendor` (`vendorType.ts`)
- `name` (String, Required), `slug` (Slug, Required), `phone` (String, Required), `address` (Text — digunakan sebagai alamat penjemputan kurir)
- `pin` (String, 4–6 digit, untuk login `/lapak`), `isVerified` (Boolean), `isOpen` (Boolean), `closingMessage` (String)
- `latitude` (Number), `longitude` (Number): Koordinat lokasi lapak UMKM di peta wilayah Pondokrejo & tautan navigasi Google Maps kurir.
- `ratingAvg` (Number), `ratingCount` (Number): Agregat rata-rata bintang & total ulasan dari pembeli.

### 4. `courier` (`courierType.ts`)
- `name` (String, Required), `phone` (String, Required), `pin` (String, 4–6 digit, untuk login `/kurir`)
- `dusun` (String), `address` (Text), `latitude` (Number), `longitude` (Number): Domisili kurir & koordinat awal untuk kalkulasi antrean zona terdekat (`1.5 km`).
- `photo` (Image), `vehicleInfo` (String, misal *Honda Beat Hitam*), `plateNumber` (String, misal *AB 1234 XY*)
- `isActive` (Boolean), `statusMessage` (String), `status` (`active` | `inactive`)
- `lastAssignedAt` (Datetime, ReadOnly): Stempel giliran Round-Robin.
- `customFloatCash` (Number, Opsional): Override kas awal kurir bila berbeda dari default `Rp100.000`.
- `isSettlementBlocked` (Boolean, ReadOnly), `settlementBlockedReason` (String, ReadOnly), `lastSettledAt` (Datetime, ReadOnly).
- `ratingAvg` (Number), `ratingCount` (Number): Agregat rata-rata bintang & total ulasan kurir.

### 5. `customer` (`customerType.ts`)
- `name` (String, Required), `phone` (String, Required), `address` (Text, Required)
- `pin` (String), `isVerified` (Boolean), `successfulOrders` (Number), `failedOrders` (Number)
- Dikelola sebagai tabel terstruktur (pencarian + ekspor CSV) pada tab **Mitra & Warga** di `/admin`.

### 6. `order` (`orderType.ts`)
- `orderNumber` (String, ReadOnly — format `ORD-XXXXXX`)
- `customerName`, `customerPhone`, `deliveryAddress` *(Alamat + ciri/patokan rumah)*, `customer` (Reference → `customer`)
- `orderCategory` (`product` | `service`), `serviceItem` (Reference → `service`), `serviceDate` (Datetime)
- `items` (Array of Object: `product` Ref, `quantity`, `price`, `note`, `productNameSnapshot`, `vendorNameSnapshot`)
- `serviceNameSnapshot`, `vendorNameSnapshot`, `courierNameSnapshot` *(diisi otomatis saat penghapusan paksa agar histori transaksi tetap terbaca utuh)*
- `totalAmount` (Number), `shippingFee` (Number)
- **Snapshot Finansial**: `productSubtotal`, `courierCommissionAmount`, `kalurahanFeeAmount`, `completedAt`, `exceededFloatCash`, `settlementId`
- `paymentMethod` (`cod` | `qris`), `paymentStatus` (`unpaid` | `paid`)
- `status`: `pending` | `accepted` | `processing` | `shipped` | `delivering` | `delivered` | `completed` | `cancelled` | `problem`
- `courier` (Reference → `courier`), `courierNotes` (Text), `autoResolutionReason` (String), `courierOfferedAt` (Datetime), `rejectedCourierIds` (Array of String).
- **Timestamp Tahapan, ETA & Ulasan**: `processingAt`, `acceptedAt`, `deliveringAt`, `deliveredAt` (Datetime), `estimatedPrepMinutes` (`15`), `estimatedDeliveryMinutes` (`20`), `hasSubmittedReview` (Boolean).

### 7. `review` (`reviewType.ts`)
- Penilaian bintang & komentar terverifikasi per order `completed`: `order` (Ref), `orderNumber`, `targetType` (`vendor` | `courier`), `vendor` (Ref), `courier` (Ref), `reviewerName`, `reviewerPhone`, `rating` (`1..5`), `comment`.

### 8. `appSettings` (`appSettingsType.ts`)
- **Identitas & Operasional**: `adminPhone`, `siteName`, `isMaintenance`, `adminPin`, `isOperatingHoursEnabled`, `operatingOpenHour`, `operatingCloseHour`, `operatingClosedMessage`.
- **Tarif & Keuangan Kurir**: `defaultShippingFee` (`6000`), `courierCommissionAmount` (`4000`), `kalurahanFeeAmount` (`2000`), `defaultCourierFloatCash` (`100000`), `dailySettlementCutoffHour` (`16`), `maxSettlementDelayHours` (`48`), `financeLedgerStartedAt`.
- **Ongkir Multi-Padukuhan**: `isDistanceShippingEnabled`, `shippingBaseKm` (`1.5` — ambang gratis antar padukuhan), `shippingExtraFeePerKm` (`1500`), `shippingMaxFee` (`20000` — plafon ongkir).
- **Dynamic QRIS EMVCo Settings**: `isQrisEnabled`, `qrisMerchantName`, `qrisNmid`, `qrisStaticPayload` (validasi `validateCRC16`).
- **Order SOP, Timeout & ETA Settings**: `isSopAutoEnabled`, `sopPendingCancelHours` (`24` jam), `sopStuckWarningHours` (`4` jam), `sopDeliveredCompleteHours` (`24` jam), `sopProcessingCancelHours` (`48` jam), `sopCourierTimeoutMinutes` (`5` menit), **`sopQrisTimeoutMinutes` (`20` menit — batas bayar QRIS)**, **`estimatedPrepMinutes` (`15` menit)**, **`estimatedDeliveryMinutes` (`20` menit)**, `sopLastRunAt`.

### 9. `courierSettlement` (`courierSettlementType.ts`)
- Rekap harian per kurir (`settlement-<courierId>-YYYY-MM-DD`): `periodKey`, `courier` (Ref), `courierName`, `courierNameSnapshot`, `courierPhone`, `cutoffAt`, `dueAt`, `openingFloatCash`, `orderCount`, `orderNumbers`, `codOrderTotal`, `qrisOrderTotal`, `sellerCashPaid`, `courierCommissionTotal`, `kalurahanFeeTotal`, `endingCashInHand`, `kurirOutOfPocket`, `netContinueNextDay`, `netFullClose`, `settlementMode`, `status`, `warning24SentAt`, `blocked48SentAt`, `settledAt`, `settledAmount`, `notes`.

### 10. Skema Pendukung
- `category` (`categoryType.ts`), `banner` (`bannerType.ts`), `article` (`articleType.ts`)
- `incubatorService` (`incubatorServiceType.ts`), `incubatorSettings` (`incubatorSettingsType.ts`)

---

## 3. Arsip GROQ Query Sanity (`src/sanity/lib/queries.ts` — **sudah dihapus**, Fase 4)

> **Catatan**: GROQ tidak lagi dipakai. Kueri berikut kini setara dengan helper di `src/db/queries.ts` (`getProducts`, `getBestSellers`, `getPromoProducts`, `getAppSettings`, `getOrderForTrack`, `getBuyerOrdersByPhone`). Daftar ini hanya memetakan niat asli tiap kueri.

1. **`PRODUCTS_QUERY`, `PROMO_PRODUCTS_QUERY`, `SERVICES_QUERY`, `VENDORS_QUERY`**: Otomatis menyaring toko yang sedang tutup (`vendor->isOpen != false` / `isOpen != false`) agar etalase utama hanya menampilkan lapak aktif.
2. **`ORDER_PRODUCT_FREQUENCY_QUERY`**: Mengambil item pesanan non-batal untuk menyusun ranking dinamis seksi **Paling Laris** (`computeDynamicBestSellers`).
3. **`CATEGORIES_QUERY`**: Kategori beserta jumlah produk & jasa dari toko yang sedang buka.
4. **`APP_SETTINGS_QUERY`**: Konfigurasi global termasuk QRIS, keuangan kurir, jarak ongkir, jam operasional, `sopCourierTimeoutMinutes`, `sopQrisTimeoutMinutes`, `estimatedPrepMinutes`, dan `estimatedDeliveryMinutes`.
5. **`ORDER_BY_NUMBER_QUERY`**: Detail pesanan lengkap untuk `/track/[orderNumber]` & `/mobile/track/[orderNumber]` (termasuk `courierOfferedAt`, foto/kendaraan/plat/rating kurir, ETA, `hasSubmittedReview`, dan `*NameSnapshot`). *(Kueri katalog aktif di `src/db/queries.ts` menyaring `products.stock > 0` agar produk habis otomatis tersembunyi dari etalase publik.)*
