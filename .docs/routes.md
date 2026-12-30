# Peta Rute & Middleware PAWON

**Pasar Warga Pondokrejo — Navigasi Halaman, API, & Device Routing**
*Terakhir disinkronkan: 2026-12-30 (`ISS-064` — fallback cookie valid `/api/push/subscribe`, guard anti-spam `register-vendor`/`register-courier`, & badge `refund_pending`/`problem`/produk tanpa kurir di `/admin`)*

---

## 1. Frontend Routes (Pages)

### A. Desktop & Universal Views
| Route Path | File Path | Fungsi & Fitur Utama | Auth / Peran | Status |
|---|---|---|---|---|
| `/` | `src/app/page.tsx` | Beranda etalase toko buka & produk berstok (`isOpen != false`, `stock > 0`, harga inklusif `kalurahanItemFee`), `force-dynamic`, kategori aktif (`prefetch={false}`), Paling Laris dinamis, banner Out of Service | Publik | STABLE |
| `/admin` | `src/app/admin/page.tsx` | Pusat Kendali Admin 8-Tab + tombol 1-klik **Tutup Serentak PAWON**, crop foto produk `1:1`, pengaturan `kalurahanItemFee` (`0` default) & ongkir (`6000/4000/2000`), peringatan selesai tanpa kurir, moderasi Ulasan, setting ETA, & viewer **Log Aktivitas** (`activity_logs`) | PIN Admin (Sesi 14 hari) | STABLE |
| `/cart` | `src/app/cart/page.tsx` | Keranjang belanja warga, estimasi ongkir, & pengaman blokir Checkout saat PAWON tutup (`PwaInstallToast` tersembunyi) | Publik | STABLE |
| `/categories` | `src/app/categories/page.tsx` | Katalog kategori produk & jasa aktif (`force-dynamic`, `prefetch={false}`, `loading.tsx` skeleton) | Publik | STABLE |
| `/checkout` | `src/app/checkout/page.tsx` | Form Alamat & Patokan Rumah, ongkir mulai `Rp6.000`/padukuhan + jarak pembeli (`shippingRoadFactor` dinamis), opsi `Luar Kalurahan Pondokrejo (wajib GPS)` (`Menunggu GPS` bila koordinat kosong), validasi stok produk `> 0`, COD / Dynamic QRIS PNG (`<img>` + simpan iOS/Android) terkunci sebelum `paid`, auto-simpan sesi pembeli | Publik / Warga | STABLE |
| `/info`, `/info/[slug]` | `src/app/info/...` | Kabar & panduan Kalurahan Pondokrejo | Publik | STABLE |
| `/inkubator`, `/inkubator/[slug]` | `src/app/inkubator/...` | Layanan pendampingan Inkubator Bisnis UMKM | Publik | STABLE |
| `/kurir` | `src/app/kurir/page.tsx` | Portal Kurir: Latar login `/hero.jpg`, tugas aktif (lokasi jemput, `Bayar ke Penjual` pakai `seller_price ?? price`, WA pembeli terformat `628...`), riwayat transaksi hari ini (tanpa item batal), kas awal & upah `Rp4.000`/padukuhan (`Rp2.000` kas Kalurahan), tombol **Beranda** | Kurir WA + PIN (HMAC 14 hari) | STABLE |
| `/lapak` | `src/app/lapak/page.tsx` | Portal Penjual: Latar login `/hero.jpg`, pesanan masuk (nominal bersih penjual `seller_price`, catatan per item, **tombol "Batalkan Item Saya"** untuk order multi-toko), riwayat transaksi hari ini (tanpa item batal), manajemen produk/jasa (`ImageCropModal` `1:1`, petunjuk harga bersih, Force Delete snapshot), GPS lapak, tombol **Beranda** | Penjual WA + PIN (HMAC 14 hari) | STABLE |
| `/manual/admin` | `src/app/manual/admin/page.tsx` + `AdminManualClient.tsx` | Panduan operasional internal 8-tab `/admin` (hanya diakses dari header internal setelah login; `noindex, nofollow` & `Disallow` di `robots.txt`) | Sesi Admin | STABLE |
| `/manual/kurir`, `/manual/pembeli`, `/manual/penjual` | `src/app/manual/*/page.tsx` | Buku panduan operasional responsif mobile (`360px`+) & desktop (sinkron ongkir jarak, QRIS 20m + klaim darurat, crop `1:1`, & `Siap Diambil Kurir` per toko) | Sesuai peran | STABLE |
| `/order/[orderNumber]/action` | `src/app/order/[orderNumber]/action/page.tsx` | Eksekusi Magic Link aksi pesanan via WhatsApp (token `?k=`, `vendorId` opsional, input alasan batal singkat penjual) | HMAC Token | STABLE |
| `/products`, `/product/[slug]` | `src/app/product...` | Katalog (`stock > 0`, harga inklusif `kalurahanItemFee`, `force-dynamic`, `loading.tsx` skeleton, pencarian contains `%keyword%`, filter kategori `prefetch={false}`) & detail produk UMKM + tombol `Stok Habis` nonaktif saat `stock <= 0` + marquee **Produk Sejenis & Terlaris** (`RelatedProductsMarquee`, `PwaInstallToast` tersembunyi) | Publik | STABLE |
| `/register-courier`, `/register-vendor` | `src/app/register-...` | Registrasi mitra kurir & lapak UMKM baru | Publik | STABLE |
| `/services`, `/service/[slug]` | `src/app/service...` | Katalog & detail layanan jasa warga | Publik | STABLE |
| `/studio/[[...tool]]` | ~~`src/app/studio/[[...tool]]/page.tsx`~~ | *(dihapus — Fase 4)* Embedded Sanity Studio CMS; admin kini via `/admin` | — | REMOVED |
| `/track` | `src/app/track/page.tsx` | Lacak ID order + Dasbor Riwayat Pembeli (auto-login 14 hari dari checkout atau WA + PIN), tombol **Beranda** | Publik / Warga | STABLE |
| `/track/[orderNumber]` | `src/app/track/[orderNumber]/page.tsx` | Detail, estimasi waktu WIB (`OrderEtaBanner`), kartu QRIS (`TrackQrisPaymentBox` + `orderNumber` untuk simpan PNG), info & bintang kurir, guard tombol selesai pembeli (`delivering`/`delivered` untuk produk), & form ulasan | Publik | STABLE |
| `/vendors`, `/vendor/[slug]` | `src/app/vendor...` | Direktori toko buka, profil UMKM, rating bintang, & daftar ulasan warga | Publik | STABLE |

### B. Dedicated Mobile Views (`/mobile/*`)
*Rute ini dipanggil transparan oleh `src/middleware.ts` untuk perangkat smartphone.*

| Mobile Route | File Path | Catatan Khusus |
|---|---|---|
| `/mobile` | `src/app/mobile/page.tsx` | BottomNav 5 tab, akses cepat portal, & kartu **Cara Pasang Aplikasi PAWON** (`InstallGuideDialog` `hideWhenStandalone`) |
| `/mobile/cart` | `src/app/mobile/cart/page.tsx` | Sticky bar & touch target `>=36px`, padding aman bottom bar |
| `/mobile/checkout` | `src/app/mobile/checkout/page.tsx` | Checkout mobile + opsi `LUAR_PONDOKREJO` wajib GPS (`Menunggu GPS`) + QRIS Dinamis (`DynamicQrisCard` + `orderNumber` simpan PNG iOS/Android) terkunci sebelum `paid`, auto-save `pawon_buyer_session` (`BottomNav` tersembunyi) |
| `/mobile/track` | `src/app/mobile/track/page.tsx` | Lacak cepat & auto-restore `pawon_buyer_session` |
| `/mobile/track/[orderNumber]` | `src/app/mobile/track/[orderNumber]/page.tsx` | Status order mobile + `TrackQrisPaymentBox` (simpan PNG QRIS) saat QRIS belum dibayar + foto/kendaraan kurir |
| `/mobile/order/[orderNumber]/action` | `src/app/mobile/order/[orderNumber]/action/page.tsx` | Eksekusi Magic Link 1-tap via WA |
| `/mobile/products`, `/mobile/product/[slug]`, `/mobile/services`, `/mobile/service/[slug]`, `/mobile/vendors`, `/mobile/vendor/[slug]`, `/mobile/categories`, `/mobile/inkubator`, `/mobile/inkubator/[slug]`, `/mobile/register-courier`, `/mobile/register-vendor` | `src/app/mobile/*/page.tsx` | Seluruh tampilan mobile-first setara desktop (termasuk `RelatedProductsMarquee` di `/mobile/product/[...slug]`) |

---

## 2. API Routes, SEO & Runtime Hooks

| Method / Hook | Route / File | Auth | Fungsi |
|---|---|---|---|
| `GET` | `/robots.txt` (`src/app/robots.ts`) | Publik | Blokir indeks mesin pencari pada `/admin`, `/manual/admin`, `/api/`, `/kurir`, `/lapak`, `/cart`, `/checkout`, `/track`, `/order/`, `/mobile/` |
| `GET` | `/sitemap.xml` (`src/app/sitemap.ts`) | Publik | Peta URL dinamis produk, jasa, UMKM, kabar, & inkubator |
| `GET` | `/uploads/[filename]` (`src/app/uploads/[filename]/route.ts`) | Publik (validasi ekstensi & anti path-traversal) | Menyajikan file `public/uploads/*` secara dinamis di runtime agar upload baru langsung tampil tanpa restart PM2 |
| `GET` | `/api/version` (`src/app/api/version/route.ts`) | Publik | Versi runtime & timestamp server |
| `GET` | `/api/debug-couriers` (`src/app/api/debug-couriers/route.ts`) | Dev-only + `CRON_SECRET` (`404` di prod) | Diagnostik kurir aktif di lingkungan dev (terkunci di production) |
| `GET` | `/api/cron/order-sop` (`src/app/api/cron/order-sop/route.ts`) | `CRON_SECRET` (*fail-closed* `500` di prod bila kosong) | Trigger eksternal `runOrderSopEvaluation()` |
| `GET/POST/DELETE` | `/api/push/subscribe` (`src/app/api/push/subscribe/route.ts`) | Publik (GET key); HMAC atau `ORD-...` buyer (POST/DELETE) | Langganan Web Push PWA (`push_subscriptions`) |
| `register()` | `src/instrumentation.ts` | Startup Worker (`production`) | Worker otomatis: `1m` (`runCourierTimeoutCheck` + `runQrisTimeoutCheck` 20m — CAS SQL), `5m` (`syncDailyCourierSettlements` via `courierSettlementSync.ts`), `10m` (`runOrderSopEvaluation`) |

---

## 3. Middleware Chain

- **`src/middleware.ts`** (`matcher: /((?!_next/static|_next/image|favicon.ico).*)`): Melewati aset statis, `sw.js`, `manifest.json`, `/api`, `/admin`, `/lapak`, `/kurir`, `/manual`, `/info`, `/studio`, lalu melakukan *invisible rewrite* ke `/mobile/*` berdasarkan deteksi User-Agent mobile dan menyematkan header `x-is-mobile: true`.
