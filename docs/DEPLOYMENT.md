# VisuaLingo Deployment Guide

This guide covers deploying all three pieces of VisuaLingo: **Supabase** (database & auth), **Vercel** (web app), and **Expo EAS** (iOS & Android builds).

---

## 1. Supabase Setup

1. Create a new project at [supabase.com](https://supabase.com).
2. In the **SQL Editor**, run the SQL migrations in order:
   - [`supabase/migrations/20261204000000_init.sql`](../supabase/migrations/20261204000000_init.sql)
   - [`supabase/migrations/20261206000000_grants.sql`](../supabase/migrations/20261206000000_grants.sql) *(idempotent role grants for `anon` / `authenticated`)*
   - [`supabase/migrations/20261207000000_custom_signs.sql`](../supabase/migrations/20261207000000_custom_signs.sql) *(landmarks-only Admin Studio Custom Sign Trainer)*
3. Next, run the curriculum & starter resource seed:
   - [`supabase/seed.sql`](../supabase/seed.sql)
   *(Both files are idempotent if you need to re-run the seed later after running `npm run seed:generate`.)*
4. Go to **Project Settings → API** and copy:
   - **Project URL** → `EXPO_PUBLIC_SUPABASE_URL`
   - **Anon / Publishable Key** → `EXPO_PUBLIC_SUPABASE_ANON_KEY`
5. Configure Auth redirect URLs (**Authentication → URL Configuration**) and branded email templates (**Authentication → Email Templates**):
   - Add your Vercel production URL (e.g. `https://visualingo.vercel.app/**`), `visualingo://auth-callback`, `visualingo://reset-password`, and `http://localhost:8081/**`.
   - Paste the VisuaLingo branded HTML email templates from [`docs/EMAIL_TEMPLATES.md`](EMAIL_TEMPLATES.md) (standalone files also in [`supabase/email-templates/`](../supabase/email-templates/)).
6. Promote your first admin account (after signing up in the app):
   ```sql
   update public.profiles
   set is_admin = true
   where id = (select id from auth.users where email = 'you@example.com');
   ```

---

## 2. Vercel Web Deployment

[`vercel.json`](../vercel.json) is preconfigured for Expo's SPA export (`web.output: "single"` in [`app.json`](../app.json)):

```json
{
  "buildCommand": "npx expo export -p web",
  "outputDirectory": "dist",
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

### Steps

1. Import `HighOnKohi/VisuaLingo` into Vercel.
2. Leave **Framework Preset** as `Other` (or let `vercel.json` override the build command & output directory).
3. In **Project Settings → Environment Variables**, add:
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
   *(Optional: omitting them deploys the app in offline Guest mode.)*
4. Click **Deploy**. Note that HTTPS is automatically provided by Vercel — HTTPS is required by browsers for `navigator.mediaDevices.getUserMedia` (camera recognition).

### Verify the Web Export Locally

```bash
npm run build:web     # Exports production SPA into dist/
npx expo serve        # Preview dist/ locally
```

---

## 3. Local Signed Android APK Builds & Signing Automation

VisuaLingo includes automated local Android release signing & APK build tooling via [`plugins/withAndroidReleaseSigning.js`](../plugins/withAndroidReleaseSigning.js), [`scripts/java-env.mjs`](../scripts/java-env.mjs), [`scripts/run-android.mjs`](../scripts/run-android.mjs), and [`scripts/sign-apk.mjs`](../scripts/sign-apk.mjs).

### Prerequisites

- Android SDK installed with Build-Tools (`zipalign`, `apksigner`) and `ANDROID_HOME` configured.
- Any Android-compatible **JDK 17–21** (or Android Studio's bundled JBR) installed. Even if your system `JAVA_HOME` points to JDK 22+ (such as JDK 25), `scripts/java-env.mjs` automatically locates and uses a compatible JDK 17–21 for Gradle and `expo run:android`.

### Commands

```bash
# 1. Generate (or verify) gitignored release keystore & credentials/keystore.properties
npm run android:signing-setup

# 2. Build a universal signed release APK (runs expo prebuild automatically if android/ is missing)
npm run android:release

# 3. Faster arm64-v8a-only release APK for modern Android phones
npm run android:release:arm64

# 4. Sign an already-built APK using zipalign + apksigner (v1/v2/v3) and verify signature
npm run android:sign-apk
node scripts/sign-apk.mjs --apk path/to/app-release-unsigned.apk --out dist/VisuaLingo-signed.apk

# 5. Force clean Expo CNG prebuild before building
node scripts/sign-apk.mjs --prebuild --arch arm64-v8a

# 6. Run native Android dev build with auto-detected JDK 17–21
npm run android
```

### Credentials & CI Environment Variables

- First run creates gitignored `credentials/visualingo-release.jks` (PKCS12 RSA 2048-bit) and `credentials/keystore.properties`. **Keep a secure offline backup of `credentials/`** so future APK updates keep the same signing certificate.
- In CI or headless environments, you can provide credentials via environment variables instead of `credentials/keystore.properties`:
  - `VISUALINGO_UPLOAD_STORE_FILE`
  - `VISUALINGO_UPLOAD_STORE_PASSWORD`
  - `VISUALINGO_UPLOAD_KEY_ALIAS`
  - `VISUALINGO_UPLOAD_KEY_PASSWORD`

---

## 4. Mobile Builds (iOS & Android via EAS)

Native `ios/` and `android/` folders are managed via Expo Continuous Native Generation (CNG) and configured through [`app.json`](../app.json) (including `expo-camera` permissions).

```bash
# Install or run EAS CLI
npx eas-cli@latest login
npx eas-cli@latest build:configure

# Development build (recommended when testing WebView camera & haptics on physical devices)
npx eas-cli@latest build --profile development --platform all

# Production store builds
npx eas-cli@latest build --profile production --platform ios
npx eas-cli@latest build --profile production --platform android
```

Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` as EAS Environment Variables (`npx eas-cli@latest env:create`) before building.

---

## 5. Optional: Self-Hosting MediaPipe Assets

By default, [`src/recognition/HandScannerDom.tsx`](../src/recognition/HandScannerDom.tsx) loads MediaPipe Vision at runtime from public CDNs:

- JS bundle: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs`
- WASM files: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm`
- Landmark model: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`

To self-host (e.g. for restricted school networks), place those files under `public/mediapipe/` (copied into `dist/mediapipe/` on web export) and set the optional variables in `.env` / Vercel:

```env
EXPO_PUBLIC_MEDIAPIPE_BUNDLE_URL=/mediapipe/vision_bundle.mjs
EXPO_PUBLIC_MEDIAPIPE_WASM_URL=/mediapipe/wasm
EXPO_PUBLIC_HAND_LANDMARKER_MODEL_URL=/mediapipe/hand_landmarker.task
```
