# Sistem Desain Visual PAWON (Design System)

**Pasar Warga Pondokrejo — Single Source of Truth Visual & Token Komponen**
*Terakhir disinkronkan: 2026-12-24 (`0487b4b` — `AdminIncompletePartnersModal` `<dialog>` native responsif, banner mitra belum lengkap, & `public/og-image.jpg` `1200×630`)*

---

## 1. Visual DNA & Color Tokens (`src/app/globals.css`)

PAWON mengusung identitas visual **Merah PAWON (`#dc2626`)** dan **Navy Gelap (`#0a2240`)** di atas permukaan clean slate (`#f8fafc`), selaras dengan logo `/logo-pawon.webp` dan ikon troli merah (`/apple-touch-icon.png` 180×180, `/icon-192.png`, `/icon-512.png`, `/favicon.png`). Warna hijau (`#16a34a`) dipertahankan khusus untuk tombol WhatsApp dan badge status sukses/lunas/toko buka.

```css
:root {
  --background: #f8fafc;
  --foreground: #0a2240;
  --primary: #dc2626;
  --primary-light: #fef2f2;
  --accent: #0a2240;

  /* PAWON Design System SSOT Tokens */
  --vibe-background: #f8fafc;
  --vibe-surface: #ffffff;
  --vibe-surface-sub: #f1f5f9;
  --vibe-border: #e2e8f0;
  --vibe-text-main: #0a2240;
  --vibe-text-sub: #475569;
  --vibe-text-muted: #94a3b8;
  --vibe-accent-1: #dc2626;
  --vibe-accent-1-lt: #fef2f2;
  --vibe-accent-2: #0a2240;
  --vibe-accent-2-lt: #eff6ff;
  --vibe-success: #16a34a;
  --vibe-warning: #eab308;
  --vibe-error: #dc2626;
  --radius-sm: 8px;
  --radius-md: 16px;
  --radius-lg: 24px;
  --radius-full: 9999px;
  --vibe-font-main: var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif;
  --vibe-font-head: var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif;
  --vibe-font-mono: var(--font-geist-mono), ui-monospace, SFMono-Regular, monospace;
  --vibe-transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);

  /* Android 3M Breakpoint Reference */
  --bp-android-s: 360px;
  --bp-android-m: 393px;
  --bp-android-l: 412px;
}
```

---

## 2. Tipografi, Ikonografi, & Aturan Anti-Slop

- **Tipografi**: `Geist Sans` (`--vibe-font-main` / `--vibe-font-head`) dan `Geist Mono` (`--vibe-font-mono`) untuk kode order (`ORD-...`), NMID QRIS, countdown timer, dan nominal Rupiah.
- **Ikonografi Tunggal (`lucide-react`) & Bebas Emoji Mentah**: Seluruh komponen UI wajib menggunakan `lucide-react` dan view-layer formatter `formatDisplay.ts` membersihkan emoji Unicode mentah dari CMS (terverifikasi `0` emoji mentah di `src/` UI).
- **Logo UMKM & Elevasi**: Logo UMKM tampil *as-is* (`object-contain` tanpa border/shadow bingkai); hero beranda & latar login portal `/kurir` & `/lapak` memakai gambar WebP teroptimasi `/hero.webp` (Lighthouse image delivery) + overlay gelap `bg-slate-900/70 backdrop-blur-[2px]`. Grid form responsif seperti *Aturan Batas Waktu Pesanan* di `/admin` memakai `grid-cols-2 sm:grid-cols-3` dengan `flex-col justify-between` agar input selalu sejajar rata.

---

## 3. Component Registry & Viewport Standar

- **`DynamicQrisCard` & `TrackQrisPaymentBox`**: Menampilkan pratinjau kartu QRIS PNG lewat `<img>` (memuat `orderNumber` & batas waktu WIB), countdown `expiresAt` persisten, tombol salin nominal, tombol kontekstual **Simpan / Bagikan Gambar QR** (iOS Share Sheet `{ files }`), **Unduh Gambar QR** (`Blob` Android/Desktop), fallback tekan-lama pada WebView, dan tombol **Cek Status Pembayaran QRIS**.
- **`PwaInstallToast`, `InstallGuideDialog` & `OutOfServiceBanner`**: Toast pemasangan aplikasi PWA (Android via prompt; iOS/iPadOS panduan manual langsung; tombol tutup **`X`** `>=36px` hadir di semua platform dengan dismiss 7 hari ke `localStorage`, disembunyikan otomatis via `shouldHidePwaToast` di `/cart`, `/checkout`, detail item, `/track`, `/order/*`, dan portal) + dialog permanen panduan instalasi baik di footer desktop (`variant="footer"`) maupun di beranda mobile (`variant="card"` + `hideWhenStandalone`), serta banner/toast status tutup serentak PAWON.
- **`CatalogSkeleton` & `AppErrorFallback`**: Skeleton pemuatan katalog produk/kategori (desktop & mobile) agar koneksi seluler lambat tidak tampil polos putih, serta tampilan pemulihan error & chunk-skew (`error.tsx` / `global-error.tsx`).
- **`RelatedProductsMarquee` (`.animate-pawon-marquee`)**: Strip marquee horizontal kompak di halaman detail produk desktop & mobile (`w-[132px] sm:w-[156px]`, foto `aspect-square`, `sizes="180px"`, `Flame` icon `lucide-react`, jeda otomatis via `.hover-pause-marquee` saat hover/sentuh, dan menghormati `@media (prefers-reduced-motion: reduce)`).
- **`ImageCropModal`**: Modal pemotong gambar produk `1:1` (`<canvas>` `1000×1000`, geser pointer/sentuh + slider zoom, panduan grid 3×3) berbasis token `var(--vibe-*)` di portal penjual (`/lapak`) dan admin (`/admin`).
- **`RatingBadge`, `OrderReviewForm`, `VendorReviewsSection`, & `OrderEtaBanner`**: Komponen bintang rating (`Star`), ulasan pembeli, dan info estimasi waktu penyiapan/pengiriman WIB berbasis token `var(--vibe-*)`.
- **`AdminIncompletePartnersModal` (`<dialog>` native)**: Modal responsif desktop & mobile (`w-[min(94vw,38rem)] max-h-[86dvh]`, token `var(--vibe-*)`, 0 raw emoji) yang menampilkan kurir/toko tanpa `No. WA`, `Padukuhan`, `Alamat`, atau `Titik GPS` lengkap, disertai tombol **Lengkapi** langsung ke tab `Mitra & Warga`.
- **`ProductCard` (`aspect-square`, `TOKO TUTUP` & `STOK HABIS` Guard)**: Memakai rasio `aspect-square` selaras dengan crop `1:1`, menampilkan bintang toko, dan menonaktifkan tombol keranjang bila toko tutup atau stok `<= 0` diakses langsung.
- **Android 3M (`360px` / `393px` / `412px`) & Laptop (`1366×768`)**:
  - Memakai `min-h-[100dvh]`, `overflow-x: clip`, `.no-scrollbar`, `viewportFit: 'cover'`, dan `env(safe-area-inset-bottom)`.
  - Panduan (`/manual/*`) responsif penuh (`p-5 sm:p-8 md:p-12`, `pl-0 sm:pl-11`).
  - Bottom Navigation (`z-50`) otomatis tersembunyi pada halaman detail/aksi/checkout agar tombol utama tidak tertutup.
