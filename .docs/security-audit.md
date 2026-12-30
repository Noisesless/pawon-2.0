# Security Audit — PAWON (Pasar Warga Pondokrejo)

| Parameter | Nilai |
|---|---|
| Tanggal Audit Terbaru | 2026-12-30 (`[ANTI-STALE]`, `ISS-064`) |
| Stack | Next.js 16.5.1 (App Router/Turbopack) + React 19.2.4 + MariaDB/Drizzle (19 tabel) + Tailwind v4 |
| Scan Mode | Fresh static grep SP-001..SP-040 + `npm audit --omit=dev` + secret regex scan |
| Admin Action Auth (`SP-034`) | **36/36** action di `src/app/actions/admin.ts` memanggil `requireAdminSession()` |
| Portal Auth (`SP-021`/`SP-034`) | `vendor-portal`, `vendor-products`, `vendor-services`, `courier-portal`, `buyer` menegakkan `verifyPortalSessionToken()` |
| SQLi / XSS (`SP-001`/`SP-002`) | `sql.raw(col)` allowlist `PATCHABLE_COLUMNS`; JSON-LD `dangerouslySetInnerHTML` escape `<` → `\u003c` |
| Prod Dependency Scan (`SP-016`) | `npm audit --omit=dev`: **0** celah runtime langsung; **6** transitif hanya di `@ducanh2912/next-pwa` / `workbox-build` (`[MITIGATED-IN-CODE]`, tidak dijalankan di runtime/Turbopack) |
| Threat Watch Floor | `next 16.5.1` (`>=16.0.7`), `react 19.2.4` (`>=19.2.1`) — aman terhadap CVE-2025-55182 & CVE-2025-29927 |
| Secret Hygiene (`SP-032`/`SP-033`) | **0** secret nyata di `README.md`, `.docs/*.md`, dan `src/` (1 match komentar placeholder `src/db/index.ts:24`) |
| Temuan Baru 2026-12-30 | `[AUD-SP-REG]` MEDIUM — **FIXED**: `registerVendor` & `registerCourier` (Server Action publik) kini memakai `checkPublicRegistrationGuard` (validasi WA, cooldown `5 menit` per nomor/role, burst cap `15/jam` per role) |

### Riwayat Audit Sebelumnya (2026-12-11)

| Parameter | Nilai |
|---|---|
| Tanggal | 2026-12-11 23:45 |
| Git Anchor | `70ee49b` (feat/sql-migration) |
| Files Since Last Audit | First audit |
| Stack | Next.js 16.5.1 (App Router/Turbopack) + MariaDB/Drizzle + Sanity legacy + Tailwind v4 |
| Scan Mode | Hybrid (check-secrets + check-deps OSV + grep faktual SP-001..SP-040) |
| Total File Diperiksa | 13 action files + 4 lib DB/engine + next.config + middleware |
| OSV Dependency Scan (`check-deps`) | `[DEP SCAN] WARN — 0 blocking prod, 110 non-strict prod-high, 8 dev-only, 0 lockfile warn (2102 paket)` |
| Secret Hygiene Scan (`check-secrets`) | `[SECRET SCAN] OK (0 hit docs; parity & secret isolation verified)` |
| Threat Watch Freshness | ✅ Fresh (last verified 2026-11-09, 32 hari) |
| Auditor | AI (Antigravity IDE / CLI) |

---

## Ringkasan Temuan

| Severity | Jumlah | Status |
|---|---|---|
| 🔴 CRITICAL | 1 | ✅ FIXED (AUD-001) |
| 🟠 HIGH | 1 | ✅ FIXED (AUD-002) |
| 🟡 MEDIUM | 2 | ✅ FIXED (AUD-003, AUD-004) |
| ℹ️ INFO | 2 | OPEN (AUD-005, AUD-006 — non-blocking) |

**Verifikasi pasca-perbaikan (2026-12-12):** `tsc --noEmit` bersih, vitest 55/55 lulus, `npm run build` sukses, `verify-gate.sh --fix --smoke 3100` PASSED (0 failures, `/` → HTTP 200).

---

## 🔴 CRITICAL — Vulnerability Aktif (Harus Fix SEBELUM Deploy)

### [AUD-001] Server Action Admin Tanpa Verifikasi Sesi di Handler (Broken Access Control) — ✅ FIXED

**Status:** FIXED — 29 server action sensitif di `src/app/actions/admin.ts` kini diproteksi `await requireAdminSession()` (cookie httpOnly `pawon_admin_session`, HMAC `verifyPortalSessionToken(token, 'admin', 'admin-root')`, masa berlaku 14 hari). Sesiissued oleh `verifyAdminPin` via `issueAdminSession()`. Pengecualian: `verifyAdminPin` (login) & `verifyAdminSession` (helper verifikasi). Test `workflowSync.test.ts` diadaptasi dengan mock `next/headers` (seed token lazy agar secret signing sama dengan runtime).

**Klasifikasi:**
| Parameter | Nilai |
|---|---|
| OWASP | A01 Broken Access Control (SP-034, SP-024, SP-006) |
| Severity | CRITICAL |
| Attack Vector | Network |
| Exploitability | Mudah — ID action Next.js terekspos di bundle JS klien |

**Lokasi Presisi:**
| Parameter | Nilai |
|---|---|
| File | `src/app/actions/admin.ts` |
| Baris | 68–2604 (seluruh `export async function` mutasi) |
| Fungsi/Method | `adminDeleteDocument`, `saveAppSettings`, `adminDirectAssignCourier`, `adminUpdateOrderDirect`, `adminMarkOrderRefunded`, `syncCourierSettlementsAction`, `resetCourierFinanceLedgerAction`, `saveVendor`, `saveCourier`, dll. (~25 aksi) |
| Konteks Bisnis | Mutasi penuh dasbor admin (hapus dokumen, ubah pengaturan, tunjuk kurir, tandai refund, reset ledger) |

**Konteks:**
`verifyAdminSession()` didefinisikan (baris 94) tetapi TIDAK pernah dipanggil oleh action manapun — hanya page load yang memverifikasi token secara client-side (`src/app/admin/page.tsx:145`). Setiap server action adalah endpoint HTTP publik yang bisa dipanggil langsung via POST ke action ID tanpa login.

**Vektor Serangan:**
Attacker membuka DevTools → menemukan action ID di bundle → POST langsung ke `adminDeleteDocument` / `adminMarkOrderRefunded` / `saveAppSettings` → hapus data & ubah konfigurasi tanpa PIN.

**Remediasi:**
Tambahkan parameter `sessionToken` di setiap action admin dan panggil `verifyPortalSessionToken(sessionToken, 'admin', 'admin-root')` di awal handler; tolak dengan `{ success: false }` bila tidak valid. Sertakan token saat pemanggilan dari `AdminOrdersTab` dkk.

---

## 🟠 HIGH — Vulnerability Aktif

### [AUD-002] IDOR `completeOrder` — Mark Order Selesai Tanpa Ownership Check — ✅ FIXED

**Status:** FIXED — `completeOrder(orderId, sessionToken?)` kini memverifikasi token sesi pembeli terhadap varian nomor HP pemilik order (`fetchOrderOwnerById` + `getPhoneLookupVariants` + `verifyPortalSessionToken(..., 'buyer', ...)`). `CompleteOrderButton` membaca `pawon_buyer_session` dari localStorage. Test mencakup kasus token invalid (ditolak) dan token valid (diterima).

**Klasifikasi:**
| Parameter | Nilai |
|---|---|
| OWASP | A01 Broken Access Control / IDOR (SP-021) |
| Severity | HIGH |
| Attack Vector | Network |
| Exploitability | Mudah — order ID terenumerasi dari halaman track publik |

**Lokasi Presisi:**
| Parameter | Nilai |
|---|---|
| File | `src/app/actions/buyer-order.ts` |
| Baris | 6–24 |
| Fungsi/Method | `completeOrder(orderId)` |
| Konteks Bisnis | Pembeli konfirmasi pesanan selesai dari halaman Lacak |

**Konteks:**
`completeOrder` menerima `orderId` mentah tanpa sesi pembeli / token aksi, lalu memanggil `updateOrderStatus(..., 'completed')`. Dampak finansial: status `completed` mengaktifkan pengkreditan kas kurir (`isOrderEligibleForCashLedger`) dan stok/omzet vendor.

**Vektor Serangan:**
Attacker menebak/mengenumerasi nomor order → panggil `completeOrder` → order orang lain dipaksa selesai, ledger kas kurir terdistorsi.

**Remediasi:**
Wajibkan verifikasi sesi pembeli (`verifyBuyerSession`) atau token aksi HMAC (pola `verifyOrderActionToken` yang sudah ada di `updateOrderStatus`) sebelum transisi ke `completed`.

---

## 🟡 MEDIUM

### [AUD-003] Stored XSS via JSON-LD (`</script>` Breakout) — ✅ FIXED

**Lokasi awal:** `src/app/product/[...slug]/page.tsx:102`, `src/app/vendor/[slug]/page.tsx:107` (pola sama di `src/app/layout.tsx:132` — statis, aman).

**Konteks:** `JSON.stringify` tidak meng-escape `</script>`. Nama produk/jasa/vendor adalah konten yang dibuat user (registrasi UMKM). Nama berisi `</script><script>…</script>` akan break-out dari blok `<script type="application/ld+json">` → XSS tersimpan di halaman publik.

**Status:** FIXED — `JSON.stringify(...).replace(/</g, '\\u003c')` di kedua halaman tersebut.

### [AUD-004] Security Headers Tidak Ada (SP-012 / SP-023 / SP-031) — ✅ FIXED

**Lokasi awal:** `next.config.ts`, `src/middleware.ts`.

**Konteks:** Tidak ada `poweredByHeader: false`, CSP, HSTS, `X-Content-Type-Options`, `X-Frame-Options`, COOP/CORP, `Permissions-Policy` di config maupun middleware.

**Status:** FIXED — `next.config.ts`: `poweredByHeader: false` + blok `headers()` (X-Content-Type-Options nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, HSTS, COOP `same-origin`, CORP `same-site`). Catatan: CSP nonce-based belum dipasang (risiko regresi skrip inline/PWA); disarankan sebagai tindak lanjut terpisah.

---

## ℹ️ INFO

### [AUD-005] `.npmrc` `ignore-scripts` Tidak Ada (SP-016)
Mitigasi worm lifecycle (Shai-Hulud) belum dipasang. Tambahkan `ignore-scripts=true` + `save-exact=true` (verifikasi build setelahnya — PWA/workbox tidak butuh postinstall).

### [AUD-006] Advisory OSV HIGH non-blocking pada dependensi transitif
`tar@7.5.23` (fix major-only → mitigasi kode), `adm-zip@0.5.18`, `ws@8.20.1`, `zod@4.4.3` — mayoritas DoS pada dependensi transitif build tooling. 0 blocking, 0 MALICIOUS, 0 CRITICAL. Policy same-major safe-patch berlaku; tidak ada auto-upgrade major.

---

## Yang Sudah Baik (Terverifikasi)

- Parameterized SQL Drizzle; `sql.raw()` hanya dari whitelist kolom statis (`PATCHABLE_COLUMNS`) — aman (SP-040).
- `check-secrets`: 0 hit di docs & env; paritas `.env.example` OK (SP-032/SP-033).
- Floor CVE: `next@16.5.1` ≥ 16.0.7 (CVE-2025-55182/29927), `react@19.2.4` ≥ 19.2.1.
- Guard CAS SQL (pengganti `_rev`) pada worker SOP & settlement — tidak ada double-write WA.
- `CRON_SECRET` diverifikasi di `/api/cron/order-sop`.
- Sesi login kurir/vendor/pembeli diverifikasi server-side di action login/resume.
- Lockfile ada, tanpa versi wildcard (`*`/`latest`).

---

*Catatan pasca-remediasi (2026-12-12): AUD-001..AUD-004 telah diperbaiki dan terverifikasi (tsc/vitest/build/verify-gate PASSED). Sesuai protokol, berkas berisi detail kerentanan ini tidak boleh tayang di repo publik — simpan di luar tree atau hapus setelah tidak dibutuhkan.*

---

## Audit Ulang `[ANTI-STALE]` (2026-12-14)

- **SP-001 (SQL Injection / Drizzle):** `[Evidence:]` `rg -n "sql\.raw" src/` hanya di `src/db/orderRepository.ts:347,630` menggunakan whitelist kolom statis `PATCHABLE_COLUMNS`; seluruh query lain memakai Drizzle parameterized binding. Status: **PASSED**.
- **SP-002 (XSS / JSON-LD):** `[Evidence:]` `src/app/product/[...slug]/page.tsx:103`, `src/app/vendor/[slug]/page.tsx:108`, dan `src/app/layout.tsx:140` seluruhnya meng-escape `<` menjadi `\u003c`; `AdminMapTab.tsx:28` memakai `escapeHtml()`. Status: **PASSED** (layout.tsx diperbaiki 2026-12-14).
- **SP-003 (Auth & Diagnostic Route):** `[Evidence:]` `src/app/actions/admin.ts` dilindungi `requireAdminSession()`; `src/app/api/debug-couriers/route.ts:6` mengembalikan `404` di `production` dan memvalidasi `CRON_SECRET`. Status: **PASSED**.
- **SP-008 (File Upload):** `[Evidence:]` `uploadAdminImage` (`src/app/actions/admin.ts:335-355`), `registerVendor` (`src/app/actions/vendor.ts:30-37`), dan `uploadVendorImage` (`src/app/actions/vendor-products.ts:6-20`) memvalidasi ekstensi (`jpg|jpeg|png|webp|gif`), MIME type (`image/*`), dan batas ukuran maksimal `5 MB`. Status: **PASSED** (diperbaiki 2026-12-14).
- **SP-012 / SP-023 (Security & PWA Headers):** `[Evidence:]` `next.config.ts` memasang `poweredByHeader: false`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, HSTS, COOP/CORP, serta header `/manifest.json` & `/sw.js`. Status: **PASSED**.
- **SP-032 / SP-033 (Secret Hygiene):** `[Evidence:]` Pemindaian `rg` pada `src/`, `.docs/`, `README.md` menemukan **0** API key/private key/token hardcoded. Status: **PASSED**.