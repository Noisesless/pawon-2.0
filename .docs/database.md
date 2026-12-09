# Skema Database & Model Konten Sanity

**Pasar Warga Pondokrejo — Desain Skema Dokumen & GROQ Queries**
*Terakhir disinkronkan: 2026-12-09*

Aplikasi PAWON menggunakan **Sanity.io** sebagai *headless document store* (`projectId: i5mr5ihx`, `dataset: production`). Seluruh entitas ditulis dalam mode **Published (Zero-Draft)** untuk memastikan sinkronisasi langsung antara `/admin`, `/lapak`, `/kurir`, `/track`, dan etalase warga.

---

## 1. Diagram Relasi Dokumen (Document ERD)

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

## 2. Katalog Skema Dokumen (`src/sanity/schemaTypes/*`)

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
- **Ongkir Berbasis Jarak**: `isDistanceShippingEnabled`, `shippingBaseKm` (`2`), `shippingExtraFeePerKm` (`2000`), `shippingMaxFee` (`15000`).
- **Dynamic QRIS EMVCo Settings**: `isQrisEnabled`, `qrisMerchantName`, `qrisNmid`, `qrisStaticPayload` (validasi `validateCRC16`).
- **Order SOP, Timeout & ETA Settings**: `isSopAutoEnabled`, `sopPendingCancelHours` (`24` jam), `sopStuckWarningHours` (`4` jam), `sopDeliveredCompleteHours` (`24` jam), `sopProcessingCancelHours` (`48` jam), `sopCourierTimeoutMinutes` (`5` menit), **`sopQrisTimeoutMinutes` (`20` menit — batas bayar QRIS)**, **`estimatedPrepMinutes` (`15` menit)**, **`estimatedDeliveryMinutes` (`20` menit)**, `sopLastRunAt`.

### 9. `courierSettlement` (`courierSettlementType.ts`)
- Rekap harian per kurir (`settlement-<courierId>-YYYY-MM-DD`): `periodKey`, `courier` (Ref), `courierName`, `courierNameSnapshot`, `courierPhone`, `cutoffAt`, `dueAt`, `openingFloatCash`, `orderCount`, `orderNumbers`, `codOrderTotal`, `qrisOrderTotal`, `sellerCashPaid`, `courierCommissionTotal`, `kalurahanFeeTotal`, `endingCashInHand`, `kurirOutOfPocket`, `netContinueNextDay`, `netFullClose`, `settlementMode`, `status`, `warning24SentAt`, `blocked48SentAt`, `settledAt`, `settledAmount`, `notes`.

### 10. Skema Pendukung
- `category` (`categoryType.ts`), `banner` (`bannerType.ts`), `article` (`articleType.ts`)
- `incubatorService` (`incubatorServiceType.ts`), `incubatorSettings` (`incubatorSettingsType.ts`)

---

## 3. GROQ Queries Utama (`src/sanity/lib/queries.ts`)

1. **`PRODUCTS_QUERY`, `PROMO_PRODUCTS_QUERY`, `SERVICES_QUERY`, `VENDORS_QUERY`**: Otomatis menyaring toko yang sedang tutup (`vendor->isOpen != false` / `isOpen != false`) agar etalase utama hanya menampilkan lapak aktif.
2. **`ORDER_PRODUCT_FREQUENCY_QUERY`**: Mengambil item pesanan non-batal untuk menyusun ranking dinamis seksi **Paling Laris** (`computeDynamicBestSellers`).
3. **`CATEGORIES_QUERY`**: Kategori beserta jumlah produk & jasa dari toko yang sedang buka.
4. **`APP_SETTINGS_QUERY`**: Konfigurasi global termasuk QRIS, keuangan kurir, jarak ongkir, jam operasional, `sopCourierTimeoutMinutes`, `sopQrisTimeoutMinutes`, `estimatedPrepMinutes`, dan `estimatedDeliveryMinutes`.
5. **`ORDER_BY_NUMBER_QUERY`**: Detail pesanan lengkap untuk `/track/[orderNumber]` & `/mobile/track/[orderNumber]` (termasuk `courierOfferedAt`, foto/kendaraan/plat/rating kurir, ETA, `hasSubmittedReview`, dan `*NameSnapshot`).
