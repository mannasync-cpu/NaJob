# Xjobs Dependency & Open-Source License Inventory

**Monorepo Package Manager:** `pnpm@11.9.0`  
**Node.js Runtime Engine:** `>= 24.0.0` (verified `v24.11.1`)  
**External npm Package Count:** **43 unique packages** (23 runtime + 20 dev/build/test)  
**License Policy Result:** **100% Open-Source** — zero GPL/AGPL runtime dependencies, zero proprietary SaaS SDK lock-in.

---

## 1. Runtime npm Dependencies (23 Packages)

| Package | Specifier | Resolved | SPDX License | Consuming Workspaces | Purpose |
|---|---|---|---|---|---|
| `@capacitor/android` | `^7.6.11` | `7.6.11` | `MIT` | `@xjobs/mobile` | Native Android Capacitor runtime bridge |
| `@capacitor/core` | `^7.6.11` | `7.6.11` | `MIT` | `@xjobs/mobile` | Cross-platform Capacitor core runtime |
| `@capacitor/ios` | `^7.6.11` | `7.6.11` | `MIT` | `@xjobs/mobile` | Native iOS Capacitor runtime bridge |
| `@electric-sql/pglite` | `^0.6.0` | `0.6.0` | `Apache-2.0` | `@xjobs/db` (runtime); `@xjobs/payments`, `@xjobs/api`, `@xjobs/web` (dev) | Zero-Docker embedded PostgreSQL (WASM) for local dev & CI |
| `@fastify/cors` | `^11.4.3` | `11.4.3` | `MIT` | `@xjobs/api` | Strict origin CORS allowlist enforcement |
| `@fastify/helmet` | `^13.2.0` | `13.2.0` | `MIT` | `@xjobs/api` | HTTP security headers (`CSP`, `X-Frame-Options`, `HSTS`) |
| `@fastify/multipart` | `^10.1.9` | `10.1.9` | `MIT` | `@xjobs/api` | Multipart CV file upload streaming & size cap |
| `@fastify/rate-limit` | `^11.3.0` | `11.3.0` | `MIT` | `@xjobs/api` | IP/route rate limiting (`login`, `mfa/verify`, global) |
| `@fontsource/inter` | `^5.3.0` | `5.3.0` | `OFL-1.1` | `@xjobs/ui` | Self-hosted Inter UI/body font (zero Google CDN dependency) |
| `@fontsource/poppins` | `^5.3.0` | `5.3.0` | `OFL-1.1` | `@xjobs/ui` | Self-hosted Poppins heading font |
| `clsx` | `^2.1.1` | `2.1.1` | `MIT` | `@xjobs/ui` | Conditional CSS class helper |
| `drizzle-orm` | `^0.45.4` | `0.45.4` | `Apache-2.0` | `@xjobs/db`, `@xjobs/payments`, `@xjobs/api` | Type-safe PostgreSQL query builder & migrations |
| `fastify` | `^5.12.8` | `5.12.8` | `MIT` | `@xjobs/api` | High-throughput Node.js HTTP framework |
| `lucide-react` | `^1.81.0` | `1.81.0` | `ISC` | `@xjobs/ui`, `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/web` | Icon set |
| `next` | `^16.4.6` | `16.4.6` | `MIT` | `@xjobs/web` | App Router SSR web framework |
| `nodemailer` | `^10.6.1` | `10.6.1` | `MIT-0` | `@xjobs/email` | Standard SMTP transactional email transport |
| `pg` | `^8.23.1` | `8.23.1` | `MIT` | `@xjobs/db` | Standard PostgreSQL client driver (`node-postgres`) |
| `qrcode` | `^1.5.4` | `1.5.4` | `MIT` | `@xjobs/admin` | Client-side TOTP `otpauth://` QR SVG generation |
| `react` | `^19.3.1` | `19.3.1` | `MIT` | `@xjobs/web`, `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/ui` | Declarative UI runtime |
| `react-dom` | `^19.3.1` | `19.3.1` | `MIT` | `@xjobs/web`, `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/ui` | React DOM renderer |
| `react-router-dom` | `^7.18.7` | `7.18.7` | `MIT` | `@xjobs/admin` | Admin Console client-side routing |
| `tailwind-merge` | `^3.7.1` | `3.7.1` | `MIT` | `@xjobs/ui` | Conflict-free Tailwind class merging |
| `zod` | `^4.6.7` | `4.6.7` | `MIT` | `@xjobs/config`, `@xjobs/contracts`, `@xjobs/email`, `@xjobs/admin`, `@xjobs/api`, `@xjobs/web` (dev in root) | Runtime schema validation & TypeScript DTO inference |

---

## 2. Development, Build & Test npm Dependencies (20 Packages)

| Package | Specifier | Resolved | SPDX License | Workspaces |
|---|---|---|---|---|
| `@capacitor/cli` | `^7.6.11` | `7.6.11` | `MIT` | `@xjobs/mobile` |
| `@tailwindcss/postcss` | `^4.3.5` | `4.3.5` | `MIT` | `@xjobs/web` |
| `@tailwindcss/vite` | `^4.3.5` | `4.3.5` | `MIT` | `@xjobs/admin`, `@xjobs/mobile` |
| `@testing-library/dom` | `^10.4.0` | `10.4.2` | `MIT` | `@xjobs/web` |
| `@testing-library/react` | `^16.3.3` | `16.3.3` | `MIT` | `@xjobs/ui`, `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/web` |
| `@types/node` | `^24.19.4` | `24.19.4` | `MIT` | root + all 10 workspaces |
| `@types/nodemailer` | `^8.0.2` | `8.0.2` | `MIT` | `@xjobs/email` |
| `@types/pg` | `^8.23.1` | `8.23.1` | `MIT` | `@xjobs/db` |
| `@types/qrcode` | `^1.5.6` | `1.5.6` | `MIT` | `@xjobs/admin` |
| `@types/react` | `^19.3.3` | `19.3.3` | `MIT` | `@xjobs/ui`, `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/web` |
| `@types/react-dom` | `^19.3.0` | `19.3.0` | `MIT` | `@xjobs/ui`, `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/web` |
| `@vitejs/plugin-react` | `^6.3.0` | `6.3.0` | `MIT` | `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/web` |
| `drizzle-kit` | `^0.31.11` | `0.31.11` | `MIT` | `@xjobs/db` |
| `jsdom` | `^31.0.1` | `31.0.1` | `MIT` | `@xjobs/ui`, `@xjobs/admin`, `@xjobs/mobile` |
| `postcss` | `^8.5.33` | `8.5.33` | `MIT` | `@xjobs/web` |
| `tailwindcss` | `^4.3.5` | `4.3.5` | `MIT` | `@xjobs/admin`, `@xjobs/mobile`, `@xjobs/web` |
| `tsx` | `^4.23.15` | `4.23.15` | `MIT` | root, `@xjobs/db`, `@xjobs/api` |
| `typescript` | `^5.9.3` | `5.9.3` | `Apache-2.0` | root + all 10 workspaces |
| `vite` | `^8.3.8` | `8.3.8` | `MIT` | `@xjobs/admin`, `@xjobs/mobile` |
| `vitest` | `^5.1.2` | `5.1.2` | `MIT` | root + all 10 workspaces |

---

## 3. Native Mobile Dependencies

### 3.1 Android Gradle & AndroidX (`apps/mobile/android/`)

| Dependency / Tool | Version | License | Scope / Notes |
|---|---|---|---|
| Gradle Wrapper | `8.11.1` | `Apache-2.0` | Build system (`gradle-wrapper.properties`) |
| Android Gradle Plugin (`com.android.tools.build:gradle`) | `8.7.2` | `Apache-2.0` | Build plugin (`compileSdk=36`, `targetSdk=36`, `minSdk=23`) |
| Google Services Plugin (`com.google.gms:google-services`) | `4.4.2` | `Apache-2.0` | Optional buildscript classpath; conditionally applied **only** if `google-services.json` is present |
| `androidx.appcompat:appcompat` | `1.7.0` | `Apache-2.0` | AndroidX compatibility UI runtime |
| `androidx.coordinatorlayout:coordinatorlayout` | `1.2.0` | `Apache-2.0` | AndroidX layout container |
| `androidx.core:core-splashscreen` | `1.0.1` | `Apache-2.0` | Android 12+ splash screen API |
| `org.apache.cordova:framework` | `10.1.1` | `Apache-2.0` | Capacitor-Cordova plugin compatibility |
| `:capacitor-android`, `:capacitor-cordova-android-plugins` | `7.6.11` | `MIT` | Local workspace Capacitor Android modules |
| `junit:junit` | `4.13.2` | `EPL-1.0` | Unit test runner (`testImplementation` only) |
| `androidx.test.ext:junit` | `1.2.1` | `Apache-2.0` | Android instrumented test (`androidTestImplementation` only) |
| `androidx.test.espresso:espresso-core` | `3.6.1` | `Apache-2.0` | Android UI test (`androidTestImplementation` only) |

### 3.2 iOS Swift Package Manager (`apps/mobile/ios/App/CapApp-SPM/Package.swift`)

| Dependency | Version | License | Products |
|---|---|---|---|
| `https://github.com/ionic-team/capacitor-swift-pm.git` | `exact: "7.6.11"` | `MIT` | `Capacitor`, `Cordova` (Swift 5.9+, iOS 14.0+) |

---

## 4. License Compliance & Zero Vendor Lock-In Verification

1. **Zero GPL / AGPL / SSPL Runtime Dependencies**: Every production runtime dependency across npm, Gradle, and SwiftPM uses permissive or font licenses (`MIT`, `MIT-0`, `Apache-2.0`, `ISC`, `OFL-1.1`). The single `EPL-1.0` package (`junit:4.13.2`) is Android `testImplementation`-only and never ships in production APKs/AABs.
2. **Database Portability**: Standard PostgreSQL (`pg` + Drizzle SQL migrations) with zero proprietary extensions—deployable on BVODAC VPS, AWS RDS, Neon, Supabase, or bare-metal PostgreSQL.
3. **Auth, MFA & Crypto Independence**: Password hashing (`crypto.scrypt`), HS256 JWT signing, RFC 6238 TOTP MFA, AES-256-GCM encryption, and backup/restore encryption (`infra/backup-restore/`) are built entirely on Node.js `node:crypto`—no Auth0, Clerk, Cognito, or Firebase Auth lock-in.
4. **Payments & Email Adapters**: `packages/payments` and `packages/email` define clean TypeScript interfaces (`PaymentGatewayAdapter`, `EmailTransport`) supporting Paystack, Flutterwave, Sandbox, and standard SMTP (`nodemailer`).
5. **Typography & Assets**: `@fontsource/poppins` and `@fontsource/inter` are self-hosted inside the application bundles with zero external CDN requests.
