# VisuaLingo Admin Studio Guide

Admin Studio lets instructors and content managers upload, categorize, customize, and embed learning resources directly inside the VisuaLingo mobile app and website, as well as attach demo media links to individual ASL and FSL lesson signs.

---

## Accessing Admin Studio

1. Ensure Supabase is connected (`.env` / Vercel env vars) and your account has `profiles.is_admin = true` (see [`docs/DATABASE.md`](DATABASE.md#promoting-an-admin-user)).
2. Sign in via **Profile → Sign in or create account**.
3. Open Admin Studio from either:
   - **Profile → Open Admin Studio**, or
   - **Resources → Manage** (top-right button, visible only to admins).

All write operations are enforced on the server by Supabase Row Level Security (`public.is_admin()`).

---

## 1. Uploading & Customizing Resources

In the **Resources** tab of Admin Studio:

1. **Paste the Resource URL**: VisuaLingo automatically detects the resource type:
   - **YouTube** (`youtube.com/watch?v=...`, `youtu.be/...`, `/shorts/...`) — automatically converted to a privacy-enhanced embed player (`youtube-nocookie.com`) and auto-populates the video thumbnail!
   - **Vimeo** (`vimeo.com/<id>`) — converted to the Vimeo player embed.
   - **Google Drive** (`drive.google.com/file/d/<id>/view`) — converted to `/preview` for clean inline viewing.
   - **Direct images** (`.png`, `.jpg`, `.gif`, `.webp`) — rendered natively via `expo-image`.
   - **Direct videos** (`.mp4`, `.webm`, `.mov`) — rendered in an HTML5 video player.
   - **PDFs & Articles** — embedded inline in an `<iframe>` (web) or `WebView` (iOS/Android), always paired with an **"Open externally"** button in case a third-party site restricts framing.
2. **Assign a Category**: pick any admin-defined category (e.g. *Video Lessons*, *Fingerspelling*, *Deaf Culture*, *Dictionaries*) or leave uncategorized.
3. **Choose Display Mode**:
   - **Embed directly in app** — opens inside VisuaLingo's built-in resource viewer (`/resource/[id]`).
   - **Open external link** — opens directly in the system/in-app browser (recommended for websites that block iframe embedding).
4. **Target Language**: choose **Both (ASL & FSL)**, **ASL only**, or **FSL only**.
5. **Customize Appearance & Metadata**:
   - **Accent Color** (card border and category badge color)
   - **Thumbnail URL** (auto-filled for YouTube/images, overridable with any image URL)
   - **Tags** (comma-separated, searchable in the Resources tab)
   - **Order** (lower numbers appear first)
   - **Featured** toggle (pins to the Featured section at the top of Resources)
   - **Published** toggle (turn off to save as an admin-only draft)
6. **Live Embed Preview**: click **Show live embed preview** before saving to verify how the resource renders in-app.

---

## 2. Managing Categories

In the **Categories** tab:

- Create custom categories with a **Name**, **Slug** (auto-generated if blank), **Description**, **Icon**, and **Color**.
- Edit or delete existing categories. Deleting a category keeps its resources intact (`category_id` is safely set to `null`).

---

## 3. Attaching Demo Media to Lesson Signs

In the **Lesson Media** tab:

1. Pick a lesson from the active language (switch between **ASL** and **FSL** in **Profile → Sign Language** to manage the other language's lessons).
2. Tap the edit icon next to any sign (e.g. *Kumusta / Hello* in FSL or *Thank you* in ASL).
3. Paste a **Demo Media URL** (YouTube clip, GIF, video, or reference diagram), refine the written **Instructions**, and toggle whether the sign is **Recognizable by camera model**.
4. Save — learners immediately see the embedded media inside that lesson card!

---

## 4. Training & Publishing Custom Signs Live (Zero-Video Privacy Architecture)

In the **Train Signs** tab of Admin Studio, admins can teach VisuaLingo brand-new **ASL** or **FSL** signs directly from the browser or mobile app and roll them out live to every user with **zero app redeployment** and **zero video storage**.

### One-Time Database Setup

Before publishing your first custom sign, run [`supabase/migrations/20261207000000_custom_signs.sql`](../supabase/migrations/20261207000000_custom_signs.sql) once in the **Supabase SQL Editor** to create the `public.custom_signs` table, RLS policies, and role grants.

### Method A — Manual Multi-Take Webcam Trainer (Recommended)

1. Choose the **Language** (**ASL** or **FSL** — strictly separated), **Motion Type** (**Movement** or **Hold Steady**), **English Word/Phrase**, **Category**, and learner **Instructions**.
2. Optionally paste a **Tutorial Video URL** (e.g., YouTube or direct `.mp4`) so learners can watch an instructor demo in **Sign Guide** and **EN → Sign**.
3. Select **Webcam (Manual Multi-Take)** and click **Record Take #1 (2s timer)**. The 2-second countdown gives you time to get into starting position; perform the sign cleanly and pause briefly (or press **Stop & Save Take**).
4. Record **3–5 takes** (varying distance/angle/speed slightly across takes for stronger real-world accuracy).
5. Review the **Multi-Take Accuracy Check**:
   - VisuaLingo compares every pair of takes (cosine/RMS for static shapes, Sakoe-Chiba banded DTW + direction & hand-count gating for movements).
   - Any inconsistent take is automatically highlighted as an **Outlier** with a one-tap trash button so you can delete and re-record it.
   - Click **Test My Sign** to live-test recognition accuracy on camera before publishing.
6. Verify the auto-generated **21-point Animated Landmark Preview** (built from your most consistent medoid take — **no video is ever saved or uploaded**).
7. Tap **Save & Publish Sign**. Only compact JSON landmark vectors (~5–35 KB) are saved to Supabase.

### Method B — Extract Landmarks From a Tutorial Video Clip

1. Switch capture mode to **Extract From Video Clip**.
2. Pick a local video file (`.mp4`, `.webm`, `.mov`) — processed 100% inside browser memory via `URL.createObjectURL` and **never uploaded** — OR paste a direct CORS-enabled `.mp4` URL.
   - *Note on YouTube/Vimeo/Drive links:* Those platforms block browser pixel reads (CORS/ToS). Keep the YouTube link in **Optional Tutorial Video Link** so learners can watch it, and extract landmarks using either a local `.mp4` clip or the **Webcam** trainer.
3. Scrub to the sign start/end and click **Set Start** and **Set End**, then click **Extract Take From Clip**. If the tutorial repeats the sign multiple times, extract 3–5 repetitions to run the same consistency check!

### Automatic Live Rollout

Once published, every user automatically receives the new sign (with offline `AsyncStorage` caching) across:

- **Camera Recognition (`Sign → EN` & `Practice`)** — hybrid bundled AI model + few-shot prototype / DTW matcher.
- **Sign Guide ("What Can I Sign?")** — tagged **Custom AI** with its animated hand skeleton and optional tutorial video.
- **English → Sign (`EN → Sign`)** — searchable immediately and surfaced under **Admin-Trained Signs**.
