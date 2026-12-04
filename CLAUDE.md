# CLAUDE.md — VisuaLingo Context

Read [`AGENTS.md`](AGENTS.md) first — it is the authoritative context file for this repository (architecture, Expo SDK 58 rules, critical invariants, and verification commands).

## Quick Reference

- **Stack**: Expo SDK 58 (React Native + Web SPA on Vercel), Expo Router (`src/app/`), Supabase (Auth + Postgres + RLS), on-device MediaPipe `HandLandmarker` (`src/recognition/HandScannerDom.tsx`), Python offline ML trainer (`ml/`).
- **Languages supported**: ASL (`asl`) and FSL (`fsl`), switchable in Profile/Settings.
- **Docs**:
  - Architecture & data flows: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
  - Database schema, RLS & RPC: [`docs/DATABASE.md`](docs/DATABASE.md)
  - Hand recognition & Python ML: [`docs/ML_PIPELINE.md`](docs/ML_PIPELINE.md)
  - Admin Studio & embeds: [`docs/ADMIN_GUIDE.md`](docs/ADMIN_GUIDE.md)
  - Deployment (Supabase, Vercel, EAS): [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

## Required Checks Before Finishing Changes

```bash
npm run test:core
ml/.venv/bin/python -m pytest ml/tests -q
npm run typecheck
npm run lint
npm run build:web
```
