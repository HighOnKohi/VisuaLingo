# VisuaLingo — Development Progress

> **For incoming AI agents:** Read this file and [`docs/AI_HANDOFF.md`](AI_HANDOFF.md) first, then inspect `git status` and `git log --oneline -n 10` before editing any code.

---

## 1. Project Overview

- **Project:** VisuaLingo — Duolingo-style **Filipino Sign Language (FSL)** learning & beginner translation app.
- **Repository:** `HighOnKohi/VisuaLingo` (branch: `main`)
- **Core Capabilities:**
  - **Structured FSL Curriculum:** Alphabet (`A–Z`), Numbers (`0–10`), Words, and Phrases with interactive lessons, quizzes, XP, and daily streaks.
  - **Sign → English:** Real-time 1- and 2-hand static + dynamic FSL gesture recognition with strict mode isolation (`Alphabet`, `Word`, `Phrase`, `Practice`).
  - **English → Sign:** Beginner English word/phrase lookup with FSL gloss order, grammar notes, animated 21-point hand-skeleton demos, and optional tutorial video embeds.
  - **Admin Studio:** RLS-protected Resources, Categories, Lesson Media, and live landmarks-only Custom FSL Sign Trainer.
- **Stack:** Expo SDK 58, React Native 0.88, React 19.3 (React Compiler), Expo Router 58, TypeScript 6, native Android CameraX + MediaPipe C++ module (`modules/visualingo-hand-tracker`), `@mediapipe/tasks-vision` (Web/iOS `'use dom'`), Supabase + offline `AsyncStorage` Guest Mode, Vercel Web SPA, and offline Python ML pipeline (`ml/`).

---

## 2. Completed Milestones

- Core Expo app, Supabase schema + RLS + atomic `record_quiz_attempt()` RPC, offline Guest Mode, and single-source curriculum/seed generation.
- Mode-isolated 8-state `TemporalRecognitionEngine`, `landmarks_v1` static MLP, `seq_v1` + `visualingo-gru-v1` dynamic GRU, and verified Python ↔ TypeScript parity tests.
- Bundled trained FSL models: `assets/models/fsl.json` (24-letter static manual alphabet MLP) and `assets/models/fsl-seq.json` (19-sign FSL-105 + Transactional FSL GRU + `_none`), plus 57 offline 21-point hand-skeleton demos in `assets/demos/sign-demos.json`.
- Serverless Admin Studio **Train Signs** workflow (`public.custom_signs`, Sakoe-Chiba DTW + consistency outlier detector, zero video storage, live client sync).
- Native Android CameraX + MediaPipe C++ hand tracker module integrated into both `HandScanner` (`NativeHandScanner.tsx`) and Admin Sign Trainer (`NativeAdminSignTrainer.tsx`) for consistent high-FPS mobile camera performance.
- Full conversion to **FSL-only** scope (all non-FSL curriculum, models, demos, UI switchers, email copy, tests, scripts, and docs removed while retaining the trained static manual alphabet model and demos for FSL).
