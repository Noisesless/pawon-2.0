# Tech Stack & Dependency Security Inventory

> **Last Scan:** 2026-12-30 (`ISS-064` — `npm audit --omit=dev` lokal: 0 celah runtime langsung; 6 transitif `@ducanh2912/next-pwa` non-runtime) | **Lockfile Fingerprint:** `e22e9d625b39`

## 1. Runtime & Core Stack
| Layer / Manifest | Component / Package | Count / Version | Source |
|---|---|---|---|
| Framework Web | `next` (Turbopack, App Router) | `^16.5.1` | `package.json` |
| UI Library | `react` / `react-dom` | `19.2.4` | `package.json` |
| Database (SSOT) | `drizzle-orm` / `mysql2` (MariaDB) | `^0.45.4` / `^3.26.6` (19 tabel) | `package.json` |
| Styling | `tailwindcss` / `@tailwindcss/postcss` | `^4` (`--vibe-*`, `--bp-android-*`) | `package.json` |
| UI, Peta, QR, Rich-Text, Push | `lucide-react`, `leaflet`, `qrcode.react`, `@portabletext/react`, `web-push` | `^1.16.0`, `^1.9.4`, `^4.2.0`, `^6.2.0`, `^4.0.0` | `package.json` |
| PWA | `@ducanh2912/next-pwa` (`public/sw.js` `pawon-v6`) | `^10.2.9` | `package.json` |
| Testing & Toolchain | `vitest`, `typescript`, `eslint`, `@testing-library/react`, `@types/web-push` | `^4.1.6` (25 berkas / 136 unit), `^5`, `^9`, `^16.3.2`, `^3.6.4` | `package.json` |
| Manifest Summary | `olshop` | 11 direct deps, 14 devDeps (`ignore-scripts=true` di `.npmrc`) | `package-lock.json` |
| Lockfile SHA-256 | `package-lock.json` | `e22e9d625b399089133d66648907f232b46162788c7b06b557ad71c7bd12a8c6` | `sha256sum` |

### Inline Engines (Zero Third-Party Bloat)
- `src/lib/qrisEngine.ts` (EMVCo TLV + Tag `54` + CRC-16) & `src/components/DynamicQrisCard.tsx` (PNG `<img>`, Share `{ files }` iOS).
- `src/lib/actionToken.ts` (HMAC `?k=` & sesi portal 14 hari di `/admin`, `/lapak`, `/kurir`, `/track`, `customer.ts`).
- `src/lib/shippingCalculator.ts` (multi-padukuhan + jarak pembeli, `shipping_road_factor` dinamis `1.30`, `LUAR_PONDOKREJO`, `detectOutsidePondokrejoAddress`, pembulatan `Rp500`).
- `src/lib/partialCancel.ts` (`computePartialCancel`, `resolveRefundDue`), `src/lib/orderStatus.ts`, `src/lib/orderSopEngine.ts`, `src/lib/sopClassifier.ts`.
- `src/lib/courierFinanceEngine.ts`, `src/lib/courierSettlementSync.ts`, `src/lib/courierAssigner.ts`, `src/lib/activityLogger.ts`, `src/lib/imageOptimizer.ts`, `src/lib/formatDisplay.ts`, `src/lib/incompletePartners.ts`, `src/lib/orderAlertSound.ts`, `src/lib/webPush.ts`, `src/lib/registrationGuard.ts`, `src/lib/slug.ts`, `src/lib/dbRetry.ts`, `src/lib/chunkRecovery.ts`, `src/lib/pwaInstall.ts`.

## 2. Production Dependencies (`prod` = 1404, `dev` = 366)
| Scope | Ecosystem | Package | Version | Lockfile |
|---|---|---|---|---|
| `prod` | `npm` | `@asamuzakjp/css-color` | `5.1.11` | `package-lock.json` |
| `prod` | `npm` | `@asamuzakjp/dom-selector` | `7.1.1` | `package-lock.json` |
| `prod` | `npm` | `@asamuzakjp/generational-cache` | `1.0.1` | `package-lock.json` |
| `prod` | `npm` | `@asamuzakjp/nwsapi` | `2.3.9` | `package-lock.json` |
| `prod` | `npm` | `@babel/code-frame` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/compat-data` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/core` | `7.29.19` | `package-lock.json` |
| `prod` | `npm` | `@babel/generator` | `7.29.19` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-annotate-as-pure` | `7.27.3` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-compilation-targets` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-create-class-features-plugin` | `7.29.3` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-create-regexp-features-plugin` | `7.28.5` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-define-polyfill-provider` | `0.6.8` | `package-lock.json` |
| `prod` | `npm` | `resolve` | `1.22.12` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-globals` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-member-expression-to-functions` | `7.28.5` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-module-imports` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-module-transforms` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-optimise-call-expression` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-plugin-utils` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-remap-async-to-generator` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-replace-supers` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-skip-transparent-expression-wrappers` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-string-parser` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-validator-identifier` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-validator-option` | `7.29.17` | `package-lock.json` |
| `prod` | `npm` | `@babel/helper-wrap-function` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/helpers` | `7.29.19` | `package-lock.json` |
| `prod` | `npm` | `@babel/parser` | `7.29.19` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-bugfix-firefox-class-in-computed-class-key` | `7.28.5` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-bugfix-safari-class-field-initializer-scope` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-bugfix-safari-id-destructuring-collision-in-function-expression` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-bugfix-safari-rest-destructuring-rhs-array` | `7.29.3` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-bugfix-v8-spread-parameters-in-optional-chaining` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-bugfix-v8-static-class-fields-redefine-readonly` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-proposal-private-property-in-object` | `7.21.0-placeholder-for-preset-env.2` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-syntax-import-assertions` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-syntax-import-attributes` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-syntax-unicode-sets-regex` | `7.18.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-arrow-functions` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-async-generator-functions` | `7.29.0` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-async-to-generator` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-block-scoped-functions` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-block-scoping` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-class-properties` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-class-static-block` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-classes` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-computed-properties` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-destructuring` | `7.28.5` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-dotall-regex` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-duplicate-keys` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-duplicate-named-capturing-groups-regex` | `7.29.0` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-dynamic-import` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-explicit-resource-management` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-exponentiation-operator` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-export-namespace-from` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-for-of` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-function-name` | `7.27.1` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-json-strings` | `7.28.6` | `package-lock.json` |
| `prod` | `npm` | `@babel/plugin-transform-literals` | `7.27.1` | `package-lock.json` |
| `prod` | ... | *(1344 more transitive packages omitted for conciseness)* | - | lockfile |

## 3. Active CVE / Patched Floor Findings
| Advisory / CVE | Package | Scope | Severity | Remediation / Safe-Patch |
|---|---|---|---|---|
| `GHSA-wp8c-jm64-5g84` | `parse5@8.0.1` | `dev` | `HIGH` | `[Safe-Patch: 8.1.1]` |
| `GHSA-5c6j-r48x-rmvq` | `serialize-javascript@6.0.2` | `prod` | `HIGH` | `[Major-Only Fix: 7.0.3 -> Mitigate in code/config]` |
| `GHSA-2883-xcg3-v3hh` | `js-yaml@3.13.1` | `prod` | `HIGH` | `[Safe-Patch: 3.15.2]` |
| `GHSA-52cp-r559-cp3m` | `js-yaml@3.13.1` | `prod` | `HIGH` | `[Safe-Patch: 3.15.0]` |
| `GHSA-5p4m-2wfm-xmqj` | `js-yaml@3.13.1` | `prod` | `HIGH` | `[Safe-Patch: 3.15.1]` |
| `GHSA-7q85-xj36-vmfc` | `adm-zip@0.5.18` | `prod` | `HIGH` | `[Safe-Patch: 0.6.1]` |
| `GHSA-8238-w5pm-2374` | `adm-zip@0.5.18` | `prod` | `HIGH` | `[Safe-Patch: 0.6.1]` |
| `GHSA-j5f4-cc29-5x44` | `adm-zip@0.5.18` | `prod` | `HIGH` | `[Safe-Patch: 0.6.1]` |
| `GHSA-rcw4-f5rp-g42v` | `adm-zip@0.5.18` | `prod` | `HIGH` | `[Safe-Patch: 0.6.1]` |
| `GHSA-xcpc-8h2w-3j85` | `adm-zip@0.5.18` | `prod` | `HIGH` | `[Safe-Patch: 0.6.0]` |
| `GHSA-42h4-gpjh-8xhf` | `domutils@3.2.2` | `prod` | `HIGH` | `[Major-Only Fix: 4.1.0 -> Mitigate in code/config]` |
| `GHSA-67qx-9g9r-35qr` | `domutils@3.2.2` | `prod` | `HIGH` | `[Major-Only Fix: 4.1.0 -> Mitigate in code/config]` |
| `GHSA-wp8c-jm64-5g84` | `parse5@7.3.0` | `prod` | `HIGH` | `[Major-Only Fix: 8.1.1 -> Mitigate in code/config]` |
| `GHSA-25mm-r35j-6hgm` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-343g-5v7x-x325` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-3wwj-8j6r-q339` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-4pf9-5fpx-xmr6` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-5qxq-cgm8-6j7r` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-6wwr-g865-f46r` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-72fp-85cc-g945` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-7c32-79xj-j3jp` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.2 -> Mitigate in code/config]` |
| `GHSA-9239-v992-p74f` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-98v3-7xjr-fg83` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-9hmx-4f52-v64x` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-ffhw-4r4q-5cwv` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-gvrf-jx37-rjv5` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-hqgx-p3r3-2cfg` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-jmj2-9c5q-vw73` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-mhqm-9wj8-w7r4` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-mpg7-vg3p-wc3m` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-ph3c-p786-j4rp` | `tar@7.5.23` | `prod` | `HIGH` | `[Safe-Patch: 7.5.24]` |
| `GHSA-qv2w-fc3h-pm27` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-rgjp-p5j7-w36x` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-wpwg-r92p-fjjh` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |
| `GHSA-xm6h-2993-3ch9` | `tar@7.5.23` | `prod` | `HIGH` | `[Major-Only Fix: 8.0.0 -> Mitigate in code/config]` |

## 4. Mitigated-In-Code Exceptions (`[MITIGATED-IN-CODE: <ADVID>]`)
<!-- Catat ID CVE/advisory yang dimitigasi via kode/config agar tidak memicu false-block deploy tanpa upgrade major breaking -->
- Catatan `ISS-030`: hasil `check-deps.sh quick` (2026-12-25, **1783 paket** pasca tambah `web-push@4.0.0`, 0 OSV vulns pada `web-push`) mencatat `0 blocking prod issues` (34 non-strict prod-high pada dependensi transitif seperti `tar@7.5.23`, `adm-zip@0.5.18`, `js-yaml@3.13.1`, `serialize-javascript@6.0.2`, `parse5@7.3.0`, `domutils@3.2.2`, serta 3 dev-only warn). Dipantau berkala tanpa *blind major upgrade*.
