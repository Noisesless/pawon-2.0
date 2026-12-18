# Inventaris Tech Stack & Dependensi PAWON

**Pasar Warga Pondokrejo — Package Inventory, Lockfile Integrity, & Runtime Baseline**
*Terakhir disinkronkan: 2026-12-18 (Skema Opsi A `6000/4000/2000/0`, `order_items.seller_price`, `DynamicQrisCard` iOS/Mobile, & 113 uji unit)*

---

## 1. Runtime & Framework Inti

| Komponen | Spesifikasi | Catatan |
|---|---|---|
| **Framework Web** | `next@^16.5.1` (Turbopack build) | App Router, Server Components, Server Actions, `instrumentation.ts` |
| **UI Library** | `react@19.2.4`, `react-dom@19.2.4` | Strict TypeScript & Hooks |
| **Database (SSOT)** | `drizzle-orm@^0.45.4`, `mysql2@^3.26.6` (MariaDB/MySQL) | Skema **18 tabel** di `src/db/schema.ts`; read `src/db/queries.ts`, write `src/db/orderRepository.ts` |
| **CMS Legacy** | *(dihapus — Fase 4)* | `sanity`, `next-sanity`, `@sanity/icons`, `@sanity/vision`, `styled-components` dicabut; seluruh read/write via Drizzle (ADR-008) |
| **Styling Engine** | `tailwindcss@^4`, `@tailwindcss/postcss@^4` | Design tokens `:root --vibe-*`, `--bp-android-*`, & animasi `.animate-pawon-marquee` di `src/app/globals.css` |
| **Bahasa Pemrograman** | `typescript@^5` (`npx tsc --noEmit` wajib 0 error) | Kontrak entitas di `src/types/index.ts` |
| **Lockfile SHA-256** | `package-lock.json` | `DA4E21A952B64E03800AE61A0FC55363DF19BF7BB39578F3443F62C35E24125E` |
| **Kebijakan Paket** | `.npmrc` (`ignore-scripts=true`) | Mitigasi eksekusi skrip lifecycle paket pihak ketiga (`AUD-005`) |

---

## 2. Dependensi Produksi (`dependencies`)

| Paket | Versi (`package.json`) | Fungsi Utama |
|---|---|---|
| `next` | `^16.5.1` | App Router SSR/RSC, middleware adaptive mobile, Route Handlers |
| `react` / `react-dom` | `19.2.4` | Rendering UI client & server |
| `drizzle-orm` | `^0.45.4` | ORM SQL: query builder & transaksi Drizzle ke MariaDB/MySQL |
| `mysql2` | `^3.26.6` | Driver koneksi MySQL (pool; hanya sisi server — tidak boleh masuk bundle klien) |
| `@portabletext/react` | `^6.2.0` | Renderer konten rich-text Kabar Kalurahan & Inkubator |
| `@ducanh2912/next-pwa` | `^10.2.9` | Paket pendukung PWA (service worker runtime memakai `public/sw.js` native `pawon-v4`) |
| `leaflet` | `^1.9.4` | Peta interaktif sebaran UMKM & batas wilayah GeoJSON Pondokrejo (`/admin`) |
| `lucide-react` | `^1.16.0` | Pustaka ikon UI tunggal di seluruh komponen React (0 raw emoji UI) |
| `qrcode.react` | `^4.2.0` | Render SVG/Canvas Dynamic QRIS (`DynamicQrisCard.tsx`) & unduh PNG |

*(Catatan: `sharp` tersedia lewat runtime Next.js untuk konversi otomatis gambar unggahan admin & penjual ke WebP di `src/lib/imageOptimizer.ts`.)*

---

## 3. Dependensi Pengembangan & Pengujian (`devDependencies`)

| Paket | Versi (`package.json`) | Fungsi Utama |
|---|---|---|
| `vitest` | `^4.1.6` | Test runner unit & contract test (`npx vitest run` — **23 berkas, 113 uji unit** + `test:e2e` 2 berkas / 21 uji) |
| `@testing-library/react` | `^16.3.2` | Uji komponen UI (`AddToCartButton.test.tsx`, `PwaInstallToast.test.tsx`, `InstallGuideDialog.test.tsx`, `DynamicQrisCard.test.tsx`) |
| `@testing-library/jest-dom` | `^6.9.1` | Assertion DOM untuk Vitest |
| `@testing-library/user-event` | `^14.6.1` | Simulasi interaksi pengguna pada komponen React |
| `@vitejs/plugin-react` | `^6.0.2` | Transform JSX/TSX pada Vitest |
| `jsdom` | `^29.1.1` | Environment browser simulasi untuk uji UI |
| `typescript` | `^5` | Pemeriksaan tipe statis |
| `eslint` / `eslint-config-next` | `^9` / `^16.5.1` | Aturan linting Next.js |
| `@types/leaflet`, `@types/node`, `@types/react`, `@types/react-dom` | `^1.9.16` / `^20` / `^19` | Definisi tipe TypeScript |

---

## 4. Inline Engines (Zero Third-Party Bloat)

Mengikuti prinsip *Inline-First*, logika domain inti dibangun tanpa library eksternal berat:
- **Dynamic QRIS EMVCo & Simpan PNG**: `src/lib/qrisEngine.ts` (TLV parser + Tag `54` injector + CRC-16/CCITT-FALSE) + `src/components/DynamicQrisCard.tsx` (`resolveQrSaveStrategy`, `dataUrlToPngFile`, kartu PNG `<img>`, Web Share `{ files }` iOS + unduh `Blob` Android/Desktop).
- **HMAC Token & Phone Normalizer**: `src/lib/actionToken.ts` (`node:crypto` SHA-256 HMAC untuk magic link `?k=` dan sesi portal 14 hari).
- **Status Transisi & Guard Selesai Pembeli**: `src/lib/orderStatus.ts` (`evaluateProductOrderTransition`, `canBuyerCompleteOrder` — mengunci konfirmasi selesai pembeli ke status `delivering`/`delivered`).
- **Order SOP & Auto-Cancel Worker**: `src/lib/orderSopEngine.ts` (eksekusi SQL + CAS) dengan classifier murni `src/lib/sopClassifier.ts` (klasifikasi SLA termasuk `2 jam` otomatis selesai `delivered`, timeout kurir `5 menit`, dan timeout QRIS `20 menit`).
- **Audit Trail Aktivitas (`activity_logs`)**: `src/lib/activityLogger.ts` (pencatatan aksi operasional, IP, User-Agent, sanitasi field rahasia, retensi 90 hari).
- **Crop Tool `1:1` & Optimasi Upload WebP**: `src/components/ImageCropModal.tsx` (`computeSquareCropGeometry` HTML5 `<canvas>` 1000×1000 tanpa library crop eksternal) + `src/lib/imageOptimizer.ts` (`optimizeUploadedImage` validasi `5 MB` + MIME, konversi `.webp` q82 maks `1200px`).
- **Storefront Display Formatter & Phone Normalizer**: `src/lib/formatDisplay.ts` (kapitalisasi Title Case, format alamat desa/RT-RW, pembersih emoji mentah, parser bullet checklist, & normalisasi WA client-safe `628...`).
- **Courier Round-Robin & Guard**: `src/lib/courierAssigner.ts` (`pickNextRoundRobinCourier` & `isCourierConfirmedForOrder`) + klaim atomik SQL `pickNextRoundRobinCourierSql` (CAS `last_assigned_at`).
- **Courier Float, Settlement & Fee Kalurahan**: `src/lib/courierFinanceEngine.ts` (`toStorefrontProductPrice`, ongkir default `6.000` = `4.000` kurir + `2.000` kas Kalurahan, fee item default `0`, `sellerPrice` kompatibel historis, pembukuan `16:00 WIB`, dana talangan) + `src/lib/courierSettlementSync.ts` (sinkronisasi SQL: rekap harian `legacy_id` unik & blokir `48 jam`).
- **Layer Data SQL & Keepalive**: `src/db/schema.ts` (18 tabel, incl. `order_items.seller_price` & `app_settings.kalurahan_item_fee`), `src/db/queries.ts` (read + `getStorefrontItemFee` + filter `stock > 0` + `buildSearchLikePattern`), `src/db/orderRepository.ts` (write + CAS), `src/db/index.ts` (pool `mysql2` `idleTimeout: 30000`, `enableKeepAlive: true`, `DB_TIMEZONE='Z'`), & `src/lib/dbRetry.ts` (retry 1x error soket transien).
- **Kategori, PWA & Pemulihan Pasca-Deploy**: `src/lib/categories.ts`, `src/lib/pwaInstall.ts` (`detectPwaInstallPlatform`, `shouldHidePwaToast`), `src/lib/chunkRecovery.ts` (`isChunkLoadError`, `tryAutoRecoverChunkError`), `src/lib/shippingCalculator.ts` (`6.000 × N` padukuhan), `src/lib/operatingHours.ts`.
- **Order ETA, Dynamic Best Sellers & Related Marquee**: `src/lib/orderEta.ts` (estimasi waktu siapkan/kirim WIB), `src/lib/bestSellers.ts` (`computeDynamicBestSellers` + `computeRelatedBestSellers` dengan filter `stock > 0`).

---

## 5. Status CVE & Risiko Dependensi Terpantau (`ISS-030`)

- Hasil `npm audit --omit=dev` (2026-12-14, pasca `npm audit fix`): tersisa **6 kerentanan build-time** (5 moderate, 1 high `serialize-javascript`) pada rantai `@ducanh2912/next-pwa` → `workbox-build` (hanya dijalankan saat build, bukan jalur runtime HTTP/DB server) tanpa fix hulu. Diterima sebagai risiko terpantau (`ISS-030` di `issues.md`).
