# Pelacak Isu & Catatan Teknis (Issues Tracker)

**Pasar Warga Pondokrejo — Pelacakan Masalah, Bug, & Riwayat Penyelesaian**
*Terakhir disinkronkan: 2026-12-04*

---

## OPEN ISSUES (Dalam Pemantauan)

### [ISS-001] Peringatan Konvensi Next.js 16 (`middleware.ts` ➜ `proxy.ts`)
- **Status**: OPEN
- **Prioritas**: Rendah (Non-blocking)
- **Komponen**: `src/middleware.ts`
- **Deskripsi**: Build Next.js menampilkan notice: `The "middleware" file convention is deprecated. Please use "proxy" instead.`
- **Rencana Solusi**: Migrasi ke konvensi `proxy.ts` saat seluruh adapter stabil.

### [ISS-002] Deprecation Ekspor Default `@sanity/image-url`
- **Status**: OPEN
- **Prioritas**: Rendah (Non-blocking)
- **Komponen**: `src/sanity/lib/image.ts`
- **Deskripsi**: Peringatan build `The default export of @sanity/image-url has been deprecated.`
- **Rencana Solusi**: Ganti ke named export `{ createImageUrlBuilder }`.

### [ISS-004] Penanganan Log Token Live Sanity di Dev
- **Status**: OPEN
- **Prioritas**: Rendah
- **Komponen**: `src/sanity/lib/live.ts`
- **Deskripsi**: Log opsional ketiadaan token live preview saat dijalankan lokal.

---

## RESOLVED ISSUES (Terbaru — FIFO Ringkas)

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
