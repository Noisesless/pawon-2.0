# Inventaris Tech Stack & Dependensi PAWON

**Pasar Warga Pondokrejo — Package Inventory, Lockfile Integrity, & Runtime Baseline**
*Terakhir disinkronkan: 2026-12-08 (Commit acuan: `b2b9160`)*

---

## 1. Runtime & Framework Inti

| Komponen | Spesifikasi | Catatan |
|---|---|---|
| **Framework Web** | `next@16.2.6` (Server build runtime: Next.js `16.4.6` Turbopack) | App Router, Server Components, Server Actions, `instrumentation.ts` |
| **UI Library** | `react@19.2.4`, `react-dom@19.2.4` | Strict TypeScript & Hooks |
| **Headless CMS & Database** | `sanity@^5.25.1`, `next-sanity@^12.4.5` | Document store JSON Zero-Draft (`dataset: production`) |
| **Styling Engine** | `tailwindcss@^4`, `@tailwindcss/postcss@^4` | Design tokens `:root --vibe-*` & `--bp-android-*` di `src/app/globals.css` |
| **Bahasa Pemrograman** | `typescript@^5` (`npx tsc --noEmit` wajib 0 error) | Kontrak entitas di `src/types/index.ts` |
| **Lockfile SHA-256** | `package-lock.json` | `6A92A0F18C31BA7F0DBA209E1E64C50BDA7AA45246F58857323C288CC1AF6156` |

---

## 2. Dependensi Produksi (`dependencies`)

| Paket | Versi (`package.json`) | Fungsi Utama |
|---|---|---|
| `next` | `16.2.6` | App Router SSR/RSC, middleware adaptive mobile, Route Handlers |
| `react` / `react-dom` | `19.2.4` | Rendering UI client & server |
| `next-sanity` | `^12.4.5` | Client Sanity, `defineQuery`, `cache: 'no-store'` real-time queries |
| `sanity` | `^5.25.1` | Embedded Sanity Studio CMS (`/studio`) & definisi schema |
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
| `vitest` | `^4.1.6` | Test runner unit & contract test (`npx vitest run` — 10 berkas, 33 uji) |
| `@testing-library/react` | `^16.3.2` | Uji komponen UI (`AddToCartButton.test.tsx`) |
| `@testing-library/jest-dom` | `^6.9.1` | Assertion DOM untuk Vitest |
| `@testing-library/user-event` | `^14.6.1` | Simulasi interaksi pengguna pada komponen React |
| `@vitejs/plugin-react` | `^6.0.2` | Transform JSX/TSX pada Vitest |
| `jsdom` | `^29.1.1` | Environment browser simulasi untuk uji UI |
| `typescript` | `^5` | Pemeriksaan tipe statis |
| `eslint` / `eslint-config-next` | `^9` / `16.2.6` | Aturan linting Next.js |
| `@types/leaflet`, `@types/node`, `@types/react`, `@types/react-dom` | `^1.9.16` / `^20` / `^19` | Definisi tipe TypeScript |

---

## 4. Inline Engines (Zero Third-Party Bloat)

Mengikuti prinsip *Inline-First*, logika domain inti dibangun tanpa library eksternal berat:
- **Dynamic QRIS EMVCo**: `src/lib/qrisEngine.ts` (TLV parser + Tag `54` injector + CRC-16/CCITT-FALSE).
- **HMAC Token & Phone Normalizer**: `src/lib/actionToken.ts` (`node:crypto` SHA-256 HMAC untuk magic link `?k=` dan sesi portal 14 hari).
- **Order SOP & Auto-Cancel Worker**: `src/lib/orderSopEngine.ts` (klasifikasi SLA, timeout kurir 1-menit, dan timeout QRIS 20-menit).
- **Courier Round-Robin & Guard**: `src/lib/courierAssigner.ts` (`pickNextRoundRobinCourier` & `isCourierConfirmedForOrder`).
- **Courier Float & Settlement**: `src/lib/courierFinanceEngine.ts` (pembukuan `16:00 WIB`, dana talangan, blokir `48 jam`).
- **Distance Shipping & Operating Hours**: `src/lib/shippingCalculator.ts`, `src/lib/operatingHours.ts`.
- **Order ETA & Dynamic Best Sellers**: `src/lib/orderEta.ts` (estimasi waktu siapkan/kirim WIB), `src/lib/bestSellers.ts` (ranking Paling Laris otomatis dari frekuensi order).
