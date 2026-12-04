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
