# VisuaLingo — Datasets & Licensing Registry

_Last updated: **2026-12-08**_

This document records the public Filipino Sign Language (FSL) datasets integrated into VisuaLingo, including verified license terms, sample counts, vocabulary coverage, and preprocessing scripts.

> [!IMPORTANT]
> **Raw datasets are never committed to Git.** All downloaded archives, videos, `.npy` arrays, and extracted landmark CSVs live under `ml/data/` (gitignored). Only compact, trained model weights (`assets/models/fsl.json`, `assets/models/fsl-seq.json`) and reusable preprocessing scripts (`ml/datasets/*.py`) are checked into the repository.

---

## 1. Summary Matrix

| Dataset | Scope | License (Verified) | Status in VisuaLingo | Modality | Samples Used | Purpose |
| --- | --- | --- | --- | --- | --- | --- |
| **FSL-105 (v2)** | **FSL dynamic words & phrases** | **CC BY 4.0** | **Preprocessed & Trained** | 4s `.MOV` videos → MediaPipe 2-hand landmarks | 409 clips (326 official train, 83 official test) across 14 beginner signs + `_none` | Primary dynamic FSL model (`assets/models/fsl-seq.json`) |
| **Transactional FSL Dataset (v2)** | **FSL dynamic words & static numbers** | **CC BY 4.0** | **Preprocessed & Trained** | Pre-extracted `(75, 225)` MediaPipe Holistic `.npy` | 681 word/phrase sequences (16 classes) + 386 static number recordings (`1–9`) | Combined dynamic FSL model (`assets/models/fsl-seq.json`) + static numbers demo/benchmark |
| **FSL Manual Alphabet (24 static letters)** | **FSL static fingerspelling (`A–Y` excl. `J,Z`)** | **MIT** | **Trained & Bundled** | 21-point MediaPipe HandLandmarker coordinates | 1,874 recordings across 24 static letters (`A–Y` excl. `J,Z`) | Bundled FSL static manual alphabet model (`assets/models/fsl.json`) |

---

## 2. Integrated Datasets (Detailed)

### 2.1 FSL-105 (Filipino Sign Language 105)
- **Source URL:** https://data.mendeley.com/datasets/48y2y99mb9/2
- **DOI / Version:** `10.17632/48y2y99mb9.2` (Version 2)
- **Authors / Institution:** Isaiah Jassen Tupal, Melvin K. Cabatuan (De La Salle University)
- **License:** **Creative Commons Attribution 4.0 International (CC BY 4.0)**
- **Selected Subset (409 clips, 0 skipped):**
  - **14 Beginner Dynamic FSL Signs:** `hello` (`HELLO`), `thank-you` (`THANK YOU`), `good-morning` (`GOOD MORNING`), `how-are-you` (`HOW ARE YOU`), `nice-to-meet-you` (`NICE TO MEET YOU`), `yes` (`YES`), `no` (`NO`), `understand` (`UNDERSTAND`), `dont-understand` (`DON’T UNDERSTAND`), `mother` (`MOTHER`), `father` (`FATHER`), `family` (`PARENTS`), `good` (`IM FINE`), `welcome` (`YOURE WELCOME`).
  - **Real Human Out-of-Vocabulary Negatives (`_none`):** 6 unrelated FSL-105 color/calendar signs (`98` train + `26` test clips) so the dynamic classifier rejects out-of-vocabulary signing motions cleanly.
  - **Splits:** Preserves official `train.csv` (`326` clips) and official `test.csv` (`83` clips).
- **Preprocessing Pipeline:** [`ml/datasets/prepare_fsl105.py`](../ml/datasets/prepare_fsl105.py)
- **Attribution Requirement (CC BY 4.0):** Credit Tupal & Cabatuan (De La Salle University), DOI `10.17632/48y2y99mb9.2`, CC BY 4.0, and indicate transformations applied (landmark extraction and subset selection).

### 2.2 Transactional Filipino Sign Language Dataset
- **Source URL:** https://data.mendeley.com/datasets/jdyrr7cm4z/2
- **DOI / Version:** `10.17632/jdyrr7cm4z.2` (Version 2)
- **Authors / Institution:** Franz Columna, Angela Cardano (Mapúa University)
- **License:** **Creative Commons Attribution 4.0 International (CC BY 4.0)**
- **Corpus Composition:** `1,107` `.npy` files of shape `(75, 225)` `float64` extracted via MediaPipe Holistic on unmirrored frames.
- **Preprocessing Pipeline ([`ml/datasets/prepare_transactional_fsl.py`](../ml/datasets/prepare_transactional_fsl.py)):**
  - **Dynamic Words & Phrases (`681` sequences, `16` classes):** combined with FSL-105 to yield **19 active FSL dynamic signs + `_none`** in `assets/models/fsl-seq.json`.
  - **Static Numbers (`386` recordings, `1–9`):** dynamic `TEN` (shake) kept separate from static handshapes.
- **Attribution Requirement (CC BY 4.0):** Credit Columna & Cardano (Mapúa University), DOI `10.17632/jdyrr7cm4z.2`, CC BY 4.0, and indicate transformations applied.

### 2.3 Manual Alphabet Static Model (`assets/models/fsl.json`)
- **Scope:** 24 static manual alphabet letters (`A–Y`, excluding motion letters `J` and `Z`) trained from 21-point MediaPipe HandLandmarker recordings (`MIT` license) with dual-handedness normalization and grouped recording splits (`98.05%` held-out test accuracy, `146.3 KiB`).
- **Privacy & Redistribution:** VisuaLingo ships only compact numerical weight matrices (`assets/models/fsl.json`, `assets/models/fsl-seq.json`) and anonymized 21-point medoid skeleton demos (`assets/demos/sign-demos.json`); raw signer videos and images are never distributed in the repository.
