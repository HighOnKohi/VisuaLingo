# VisuaLingo — Internet-Sourced Datasets & Licensing Registry

_Verified and downloaded on: **2026-12-06**_

This document records every public sign language dataset evaluated, downloaded, preprocessed, or explicitly rejected for VisuaLingo, including verified license terms, redistribution restrictions, sample counts, vocabulary coverage, and preprocessing scripts.

> [!IMPORTANT]
> **Raw datasets are never committed to Git.** All downloaded archives, videos, `.npy` arrays, Parquet shards, and extracted landmark CSVs live under `ml/data/` (gitignored). Only compact, trained model weights (`assets/models/*.json`, derived strictly from permissively licensed datasets) and reusable preprocessing scripts (`ml/datasets/*.py`) are checked into the repository.

---

## 1. Summary Matrix (Evaluated Datasets)

| Dataset | Language | License (Verified) | Status in VisuaLingo | Modality | Samples Used | Purpose |
| --- | --- | --- | --- | --- | --- | --- |
| **FSL-105 (v2)** | **FSL** | **CC BY 4.0** | **Downloaded, Preprocessed & Trained** | 4s `.MOV` videos → MediaPipe 2-hand landmarks | 409 clips (326 official train, 83 official test) across 14 beginner signs + `_none` | Primary dynamic FSL model (`assets/models/fsl-seq.json`) |
| **Transactional FSL Dataset (v2)** | **FSL** | **CC BY 4.0** | **Downloaded, Preprocessed & Trained** | Pre-extracted `(75, 225)` MediaPipe Holistic `.npy` | 681 word/phrase sequences (16 classes) + 386 static number recordings (`1–9`) | Dynamic FSL model + standalone FSL numbers benchmark |
| **ASL-Now Fingerspelling (`sid220/asl-now-fingerspelling`)** | **ASL** | **MIT** | **Downloaded, Preprocessed & Trained** | Pre-extracted 21-point MediaPipe Web HandLandmarker JSON | 1,874 recordings (3,748 dual-handedness rows) across 24 static letters (`A–Y` excl. `J,Z`) | Production ASL static alphabet model (`assets/models/asl.json`) |
| **PopSign ASL v1.0 (`sign/popsign-images`)** | **ASL** | **CC BY 4.0** | **Verified & Preprocessor Tested (Sample Shard)** | Frame-sequence Parquet (48+ GB full) / MediaPipe Holistic Parquet | 16.5 MB sample shard verified (`ml/datasets/prepare_popsign.py`) | Reusable ASL dynamic preprocessing pipeline (full 48 GB download deferred) |
| **MS-ASL** | ASL | Microsoft Research License (non-commercial research only, no redistribution) | **Rejected for Bundled Weights** | YouTube URLs + annotations | 0 | License prohibits commercial use & redistribution |
| **ASL Citizen** | ASL | Microsoft Research License (non-commercial research only, no redistribution) | **Rejected for Bundled Weights** | Isolated `.mp4` videos (2,731 signs) | 0 | License explicitly prohibits non-research use & redistribution |
| **`ZahidYasinMittha/American-Sign-Language-Dataset`** | ASL | Listed MIT on HF, **unverified provenance** | **Rejected** | `.mp4` videos | 0 | Filenames (`<21-digit-id>-<GLOSS>.mp4`) match ASL Citizen structure; excluded to avoid provenance/license contamination |
| **`Siruyy/asl-static-landmarks-v1`** | ASL | CC BY 4.0 | **Not Used** | 86 custom engineered features (CSV) | 0 | Incompatible with raw 21-landmark `landmarks_v1` coordinate contract |

---

## 2. Integrated & Preprocessed Datasets (Detailed)

### 2.1 FSL-105 (Filipino Sign Language 105)
- **Source URL:** https://data.mendeley.com/datasets/48y2y99mb9/2
- **DOI / Version:** `10.17632/48y2y99mb9.2` (Version 2)
- **Authors / Institution:** Isaiah Jassen Tupal, Melvin K. Cabatuan (De La Salle University)
- **License:** **Creative Commons Attribution 4.0 International (CC BY 4.0)**
- **Download Date:** 2026-12-06 (retrieved `train.csv`, `test.csv`, and `clips.zip` — `379,081,783` bytes)
- **Full Corpus Composition:** `2,130` 4-second `.MOV` clips (`1,704` official train, `426` official test) across `105` classes in 10 categories (`GREETING`, `SURVIVAL`, `FAMILY`, `NUMBER`, `FOOD`, `DRINK`, `COLOR`, `DAYS`, `CALENDAR`, `RELATIONSHIPS`).
- **VisuaLingo Selected Subset (409 clips, 0 skipped):**
  - **14 Beginner Dynamic FSL Signs:** `hello` (`HELLO`), `thank-you` (`THANK YOU`), `good-morning` (`GOOD MORNING`), `how-are-you` (`HOW ARE YOU`), `nice-to-meet-you` (`NICE TO MEET YOU`), `yes` (`YES`), `no` (`NO`), `understand` (`UNDERSTAND`), `dont-understand` (`DON’T UNDERSTAND`), `mother` (`MOTHER`), `father` (`FATHER`), `family` (`PARENTS`), `good` (`IM FINE`), `welcome` (`YOURE WELCOME`).
  - **Real Human Out-of-Vocabulary Negatives (`_none`):** 6 unrelated FSL-105 color/calendar signs (`GRAY`, `VIOLET`, `BROWN`, `APRIL`, `AUGUST`, `NOVEMBER`) — `98` train + `26` test clips — so the dynamic classifier learns to reject real out-of-vocabulary signing motions rather than hallucinating beginner signs.
  - **Splits:** Strictly preserved official `train.csv` (`326` clips: `16–17`/class + `98` `_none`) and official `test.csv` (`83` clips: `4–5`/class + `26` `_none`). Official `test.csv` is never touched during training or hyperparameter/model selection.
- **Preprocessing Pipeline ([`ml/datasets/prepare_fsl105.py`](../ml/datasets/prepare_fsl105.py)):**
  1. Reads official `train.csv` / `test.csv` and extracts only needed `.MOV` clips from `clips.zip`.
  2. Resizes frames to max width `480px`, samples at `15 fps`, converts BGR → RGB (**unmirrored**, matching runtime `HandScannerDom.tsx`).
  3. Runs MediaPipe `HandLandmarker(mode="video", num_hands=2)` with strictly monotonic timestamps.
  4. Converts detections to 67-dim `frame_vector_v1` vectors, segments active motion with `segment_clip()` (220 ms dropout bridging), resamples to `seq_v1`, and saves both `fsl105_{train,test}_sequences.csv` and raw variable-length `fsl105_raw_sequences.npz`.
- **Attribution Requirement (CC BY 4.0):** Credit Tupal & Cabatuan (De La Salle University), DOI `10.17632/48y2y99mb9.2`, CC BY 4.0, and indicate transformations applied (landmark extraction and subset selection).

---

### 2.2 Transactional Filipino Sign Language Dataset
- **Source URL:** https://data.mendeley.com/datasets/jdyrr7cm4z/2
- **DOI / Version:** `10.17632/jdyrr7cm4z.2` (Version 2)
- **Authors / Institution:** Franz Columna, Angela Cardano (Mapúa University)
- **License:** **Creative Commons Attribution 4.0 International (CC BY 4.0)**
- **Download Date:** 2026-12-06 (retrieved full archive — `55,853,185` bytes)
- **Raw Corpus Composition (Verified on Disk):** `1,107` `.npy` files of shape `(75, 225)` `float64` extracted via MediaPipe Holistic on unmirrored frames:
  - Columns `[0:99]` = 33 Pose landmarks `(x, y, z)`
  - Columns `[99:162]` = 21 Left Hand landmarks `(x, y, z)` (zero-padded when absent)
  - Columns `[162:225]` = 21 Right Hand landmarks `(x, y, z)` (zero-padded when absent)
- **Strict Static vs. Dynamic Separation ([`ml/datasets/prepare_transactional_fsl.py`](../ml/datasets/prepare_transactional_fsl.py)):**
  - **Dynamic Words & Phrases (`681` sequences, `0` skipped, `16` classes):** `hello`, `thank-you`, `please`, `yes`, `no`, `welcome`, `again`, `wait`, `how-much`, `how-many`, `problem`, `coin`, `cash`, `card`, `receipt`, `discount` (`38–49` recordings per class). Exported to `transactional_fsl_words_sequences.csv` and `transactional_fsl_words_raw.npz`.
  - **Static Numbers (`386` recordings → `1,158` rows, `9` classes `1–9`):** Dynamic number `TEN` (shake) is excluded from static handshape training. Up to 3 steady middle frames per recording are exported to `transactional_fsl_numbers_static.csv` grouped under the same recording `source` ID so splits never leak across train/val/test.
  - **Combined FSL Dynamic Vocabulary:** When combined with FSL-105, 10 high-value everyday signs (`hello`, `thank-you`, `yes`, `no`, `welcome`, `please`, `wait`, `again`, `how-much`, `how-many`) augment the 14 FSL-105 beginner signs (`19` active FSL dynamic signs + `_none`) while keeping source provenance and held-out test splits completely isolated.
- **Attribution Requirement (CC BY 4.0):** Credit Columna & Cardano (Mapúa University), DOI `10.17632/jdyrr7cm4z.2`, CC BY 4.0, and indicate transformations applied (conversion from MediaPipe Holistic `.npy` to `seq_v1` / `landmarks_v1`).

---

### 2.3 ASL-Now Fingerspelling (`sid220/asl-now-fingerspelling`)
- **Source URL:** https://huggingface.co/datasets/sid220/asl-now-fingerspelling
- **License:** **MIT License**
- **Download Date:** 2026-12-06
- **Raw Corpus Composition:** `2,122` individual JSON recordings across all 26 ASL letters (`A–Z`), captured from multiple webcam participants using **MediaPipe Web HandLandmarker** — the exact same browser runtime used by VisuaLingo (`HandScannerDom.tsx`).
- **VisuaLingo Static Subset ([`ml/datasets/prepare_asl_now.py`](../ml/datasets/prepare_asl_now.py)):**
  - Excludes dynamic motion letters **`J`** and **`Z`** so Alphabet static recognition remains strictly isolated from motion signs.
  - **`1,874` unique recordings** across **24 static ASL letters** (`A–Y` excl. `J, Z`; `53–106` recordings per letter).
  - Because the source JSON omits the handedness label while containing both left- and right-handed signers, each recording is exported with both `Right` and `Left` `landmarks_v1` views tagged with the **identical recording UUID `source`**. Grouping by `source` during 70/15/15 train/val/test splitting guarantees **zero recording leakage** across splits.
- **Attribution Requirement (MIT):** Retain MIT license attribution to `sid220/asl-now-fingerspelling`.

---

### 2.4 PopSign ASL v1.0 (`sign/popsign-images`)
- **Source URLs:**
  - Paper: Starner et al., *"PopSign ASL v1.0: An Isolated American Sign Language Dataset Collected via Smartphones"*, NeurIPS 2023 Datasets & Benchmarks Track.
  - Hugging Face image shards: https://huggingface.co/datasets/sign/popsign-images
  - Georgia Tech Contextual Computing Group portal: https://signdata.cc.gatech.edu/
- **License:** **Creative Commons Attribution 4.0 International (CC BY 4.0)**
- **Corpus Composition:** `250` isolated ASL signs from `47` consenting Deaf adult signers (31 train / 8 val / 8 test signers; `110,641` train / `29,766` val / `33,492` test rows in `sign/popsign-images`).
- **Status in VisuaLingo:**
  - Downloaded and verified the `16.5 MB` sample shard (`data/game/test-00000-of-00001.parquet`, 50 rows of `TV`), confirmed signer ID encoding in `file` (`gtsignstudy4a.8031-...`), and smoke-tested the reusable preprocessor [`ml/datasets/prepare_popsign.py`](../ml/datasets/prepare_popsign.py).
  - Because the full HF image-shard corpus is ~48–60 GB (178 Parquet shards at ~350 MB each), full local download was deferred to avoid excessive bandwidth/storage; [`ml/datasets/prepare_popsign.py`](../ml/datasets/prepare_popsign.py) supports **both** `--format images` (HF `sign/popsign-images` shards) and `--format landmarks` (PopSign/Kaggle MediaPipe Holistic `.parquet` landmark directories) out of the box so any developer can build a full ASL dynamic GRU model locally.
- **Attribution Requirement (CC BY 4.0):** Credit Starner et al., Georgia Institute of Technology / Google / DPAN / RIT, *PopSign ASL v1.0*, CC BY 4.0.

---

## 3. Excluded / Rejected Datasets & Licensing Rationale

1. **MS-ASL** (https://www.microsoft.com/en-us/research/project/ms-asl/) & **ASL Citizen** (https://www.microsoft.com/en-us/research/project/asl-citizen/):
   - Official Microsoft Research Dataset License Terms restrict use strictly to **"non-commercial, non-revenue generating, research purposes"** and explicitly forbid redistribution (*"you may not distribute the data or your modifications to the data"*).
   - **Decision:** Excluded from VisuaLingo bundled weights (`assets/models/*.json`) to preserve clean open-source & commercial-safe licensing.
2. **WLASL** (https://dxli94.github.io/WLASL/):
   - Licensed under **C-UDA 1.0** (academic/computational use only, non-commercial) and suffers from YouTube link rot. **Excluded.**
3. **Unverified Third-Party Mirrors** (e.g., `ZahidYasinMittha/American-Sign-Language-Dataset` on HF):
   - Even when tagged `MIT` on a community hub, filenames matching ASL Citizen (`<21-digit-id>-<GLOSS>.mp4`) indicate probable unauthorized redistribution of restricted Microsoft Research data. **Excluded.**
4. **Incompatible Pre-Engineered Feature Sets** (e.g., `Siruyy/asl-static-landmarks-v1`):
   - Contains 86 custom scalar features rather than raw 21-point `(x, y, z)` MediaPipe coordinates, making it incompatible with VisuaLingo's `landmarks_v1` Python ↔ TypeScript parity contract. **Excluded.**

---

## 4. Language Separation & Ethical Safeguards

- **ASL and FSL are strictly separated.** FSL models are trained exclusively on authentic Filipino Sign Language corpora (**FSL-105** and **Transactional FSL**). ASL datasets are never mixed into FSL training sets, and ASL dynamic heuristics are never enabled when FSL is selected.
- **No synthetic test inflation.** Every evaluation split enforces strict recording-level (or official dataset split) separation, with data augmentation applied exclusively to training splits.
- **Privacy & redistribution.** VisuaLingo ships only compact numerical weight matrices (`~146–240 KiB` JSON) derived from CC BY 4.0 / MIT datasets and never redistributes raw video recordings or signer biometric imagery in the repository.
