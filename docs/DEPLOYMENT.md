# VisuaLingo Deployment Guide

This guide covers deploying all three pieces of VisuaLingo: **Supabase** (database & auth), **Vercel** (web app), and **Expo EAS** (iOS & Android builds).

---

## 1. Supabase Setup

1. Create a new project at [supabase.com](https://supabase.com).
2. In the **SQL Editor**, run the SQL migrations in order:
   - [`supabase/migrations/20261204000000_init.sql`](../supabase/migrations/20261204000000_init.sql)
   - [`supabase/migrations/20261206000000_grants.sql`](../supabase/migrations/20261206000000_grants.sql) *(idempotent role grants for `anon` / `authenticated`)*
3. Next, run the curriculum & starter resource seed:
   - [`supabase/seed.sql`](../supabase/seed.sql)
   *(Both files are idempotent if you need to re-run the seed later after running `npm run seed:generate`.)*
4. Go to **Project Settings → API** and copy:
   - **Project URL** → `EXPO_PUBLIC_SUPABASE_URL`
   - **Anon / Publishable Key** → `EXPO_PUBLIC_SUPABASE_ANON_KEY`
5. Configure Auth redirect URLs (**Authentication → URL Configuration**):
   - Add your Vercel production URL (e.g. `https://visualingo.vercel.app`) and `http://localhost:8081` for local dev.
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

## 3. Mobile Builds (iOS & Android via EAS)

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

## 4. Optional: Self-Hosting MediaPipe Assets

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
