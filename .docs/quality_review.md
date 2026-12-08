# Tinjauan Kualitas Kode & Analisis Deprecation

**Pasar Warga Pondokrejo — Evaluasi Arsitektur Next.js 16, Testing, & Sanity**
*Terakhir disinkronkan: 2026-12-08*

---

## 1. Ringkasan Status Kesehatan Kode

| Aspek | Status | Catatan Terverifikasi |
|---|---|---|
| **TypeScript Type Checking** | Bersih | `npx tsc --noEmit` lulus dengan `0` error; kontrak entitas di `src/types/index.ts`. |
| **Server-First Architecture** | Baik | Pemisahan tegas antara Server Components, Client Components, dan Server Actions (`src/app/actions/*`). |
| **Admin & Vendor Zero-Draft** | Baik | CRUD Admin (`/admin`) dan hapus katalog Penjual (`/lapak`) menjaga integritas transaksi lewat `*NameSnapshot`. |
| **Dynamic QRIS, Shipping & SOP** | Teruji | Logika TLV EMVCo (`qrisEngine.ts`), klasifikasi SLA & QRIS timeout (`orderSopEngine.ts`), serta `shippingCalculator.ts` dipisahkan sebagai pure functions. |
| **Automated Testing (Vitest)** | Baik | **10 file test** (**33 test case**: `bestSellers`, `cart`, `orderEta`, `operatingAndShipping`, `order`, `workflowSync`, `courierFinance`, `AddToCartButton`, `qrisEngine`, `orderSopEngine`) lulus 100%. |
| **UI Anti-Slop & Zero-Emoji UI** | Bersih | Pemindaian `src/` mengonfirmasi `0` raw Unicode UI emoji; seluruh ikon memakai `lucide-react`. |
| **Next.js 16 Conventions** | Pantau | Peringatan deprecation non-blocking (`middleware.ts` ➜ `proxy.ts`, `@sanity/image-url` default export, `defineLive` log dev). |

---

## 2. Temuan Deprecation & Modernisasi (Next.js 16 & Sanity v5)

1. **`src/middleware.ts` ➜ `proxy.ts` (`[ISS-001]`)**: Next.js 16 menampilkan deprecation notice; dipertahankan sementara sampai migrasi resmi dievaluasi penuh.
2. **`src/sanity/lib/image.ts` (`[ISS-002]`)**: Menggunakan default export `@sanity/image-url`; dapat bermigrasi ke `createImageUrlBuilder`.
3. **`src/app/layout.tsx` (`themeColor`)**: **Selesai** — sudah dipindahkan ke `export const viewport: Viewport`.
4. **`src/sanity/lib/live.ts` (`[ISS-004]`)**: `sanityFetch()` sudah memakai `connection()` + `cache: 'no-store'` agar data order & QRIS selalu segar tanpa caching statis.

---

## 3. Analisis Kompleksitas & Keamanan Kode

- **Sanitasi Nomor WhatsApp, Anti-Ban & Varian Lookup**: Normalisasi `08...` ↔ `628...` ↔ `+628...` diterapkan seragam di `actionToken.ts`, `vendor-portal.ts`, `courier-portal.ts`, `buyer.ts`, dan `whatsapp.ts`, disertai parameter jeda acak Fonnte (`delay: '2-5'` detik).
- **Anti-Spam Ulasan**: Penilaian bintang & ulasan (`reviews.ts`) hanya diperbolehkan 1 kali per order berstatus `completed` (`hasSubmittedReview`), dilengkapi moderasi Admin (`adminDeleteReview`).
- **HMAC Magic Link & Sesi 14 Hari**: Seluruh link aksi WA (`?k=`) dan token sesi 14 hari (`/admin`, `/lapak`, `/kurir`, `/track`) diverifikasi di server tanpa menyimpan PIN mentah di `localStorage`.
- **Anti-XSS & Validasi Input**: Marker popup Leaflet disanitasi via `escapeHtml()`; mutasi order/admin memakai `SANITY_API_WRITE_TOKEN` server-only; QRIS Statis tervalidasi checksum CRC-16.
- **Kunci Atomik Worker (`_rev`)**: `runCourierTimeoutCheck()` dan `runQrisTimeoutCheck()` memakai `ifRevisionId(ord._rev)` untuk mencegah eksekusi ganda / dobel notifikasi WA.
