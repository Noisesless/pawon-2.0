# Inventaris Tech Stack & Dependensi PAWON

**Pasar Warga Pondokrejo — Package Inventory, Lockfile Integrity, & Runtime Baseline**
*Terakhir disinkronkan: 2026-12-11 (Fase 3 — worker & keuangan SQL)*

---

## 1. Runtime & Framework Inti

| Komponen | Spesifikasi | Catatan |
|---|---|---|
| **Framework Web** | `next@^16.5.1` (Turbopack build) | App Router, Server Components, Server Actions, `instrumentation.ts` |
| **UI Library** | `react@19.2.4`, `react-dom@19.2.4` | Strict TypeScript & Hooks |
| **Database (SSOT)** | `drizzle-orm@^0.45.4`, `mysql2@^3.26.6` (MariaDB/MySQL) | Skema 17 tabel di `src/db/schema.ts`; read `src/db/queries.ts`, write `src/db/orderRepository.ts` |
| **CMS Legacy** | `sanity@^5.25.1`, `next-sanity@^12.4.5` | Masih tersisa untuk Admin Center & portal sampai Fase 4/cutover (ADR-008) |
| **Styling Engine** | `tailwindcss@^4`, `@tailwindcss/postcss@^4` | Design tokens `:root --vibe-*` & `--bp-android-*` di `src/app/globals.css` |
| **Bahasa Pemrograman** | `typescript@^5` (`npx tsc --noEmit` wajib 0 error) | Kontrak entitas di `src/types/index.ts` |
| **Lockfile SHA-256** | `package-lock.json` | `729ACEF70997437839DDD27FE4D1DDAB77474C5B81C444AEDC5919378038EBB2` |

---

## 2. Dependensi Produksi (`dependencies`)

| Paket | Versi (`package.json`) | Fungsi Utama |
|---|---|---|
| `next` | `^16.5.1` | App Router SSR/RSC, middleware adaptive mobile, Route Handlers |
| `react` / `react-dom` | `19.2.4` | Rendering UI client & server |
| `next-sanity` | `^12.4.5` | Client Sanity legacy (sisa Admin Center & portal — Fase 4) |
| `sanity` | `^5.25.1` | Embedded Sanity Studio CMS (`/studio`) — dihapus di Fase 4.3 |
| `drizzle-orm` | `^0.45.4` | ORM SQL: query builder & transaksi Drizzle ke MariaDB/MySQL |
| `mysql2` | `^3.26.6` | Driver koneksi MySQL (pool; hanya sisi server — tidak boleh masuk bundle klien) |
| `@portabletext/react` | `^6.2.0` | Renderer konten rich-text Kabar Kalurahan & Inkubator |
| `@sanity/icons` | `^3.7.4` | Ikon internal konfigurasi Studio Sanity |
| `@sanity/vision` | `^5.25.1` | Plugin kueri GROQ interaktif di Studio `/studio` |
| `@ducanh2912/next-pwa` | `^10.2.9` | Paket pendukung PWA (service worker runtime saat ini memakai `public/sw.js` native) |
| `leaflet` | `^1.9.4` | Peta interaktif sebaran UMKM & batas wilayah GeoJSON Pondokrejo (`/admin`) |
| `lucide-react` | `^1.16.0` | Pustaka ikon UI tunggal di seluruh komponen React (0 raw emoji UI) |
| `qrcode.react` | `^4.2.0` | Render SVG/Canvas Dynamic QRIS (`DynamicQrisCard.tsx`) & unduh PNG |

---

## 3. Dependensi Pengembangan & Pengujian (`devDependencies`)

| Paket | Versi (`package.json`) | Fungsi Utama |
|---|---|---|
| `vitest` | `^4.1.6` | Test runner unit & contract test (`npx vitest run` — 15 berkas, 55 uji) |
| `@testing-library/react` | `^16.3.2` | Uji komponen UI (`AddToCartButton.test.tsx`) |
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
- **Dynamic QRIS EMVCo**: `src/lib/qrisEngine.ts` (TLV parser + Tag `54` injector + CRC-16/CCITT-FALSE).
- **HMAC Token & Phone Normalizer**: `src/lib/actionToken.ts` (`node:crypto` SHA-256 HMAC untuk magic link `?k=` dan sesi portal 14 hari).
- **Order SOP & Auto-Cancel Worker**: `src/lib/orderSopEngine.ts` (eksekusi SQL + CAS) dengan classifier murni `src/lib/sopClassifier.ts` (klasifikasi SLA, timeout kurir, dan timeout QRIS 20-menit).
- **Storefront Display Formatter & Phone Normalizer**: `src/lib/formatDisplay.ts` (kapitalisasi Title Case, format alamat desa/RT-RW, pembersih emoji mentah, parser bullet checklist, & normalisasi WA client-safe `628...`).
- **Courier Round-Robin & Guard**: `src/lib/courierAssigner.ts` (`pickNextRoundRobinCourier` & `isCourierConfirmedForOrder`) + klaim atomik SQL `pickNextRoundRobinCourierSql` (CAS `last_assigned_at`).
- **Courier Float & Settlement**: `src/lib/courierFinanceEngine.ts` (helper finance murni: pembukuan `16:00 WIB`, dana talangan) + `src/lib/courierSettlementSync.ts` (sinkronisasi SQL: rekap harian & blokir `48 jam`).
- **Layer Data SQL**: `src/db/schema.ts` (17 tabel), `src/db/queries.ts` (read), `src/db/orderRepository.ts` (write + CAS), `src/db/index.ts` (pool mysql2).
- **Distance Shipping & Operating Hours**: `src/lib/shippingCalculator.ts`, `src/lib/operatingHours.ts`.
- **Order ETA & Dynamic Best Sellers**: `src/lib/orderEta.ts` (estimasi waktu siapkan/kirim WIB), `src/lib/bestSellers.ts` (ranking Paling Laris otomatis dari frekuensi order).
