# Siren Capital — Call Value Analysis (Group 03)

A single-page, board-ready website that explains a **modeling-only** analysis of an
acquirer's call-valuation model: what problem we solved, how the model works (in plain
English), what drives call value, what management should do next, and the ethical /
discrimination risks — **built without using the holdout answer labels**.

> **Integrity guardrail:** the scoring package includes `holdout.crc` (the answer key).
> We never read it and never ran the local scorer during iteration. Doing so would be
> label leakage / "oracle" scoring. See the *Technical appendix → Why holdout.crc must
> not be used* on the site.

---

## Quick start

This is a **zero-build static site** — no Node, npm, or framework toolchain required.

**Option A — share a single file (best for sending to others)**
Open **`Siren_Capital_Call_Value_Group03.html`** — one self-contained file with the CSS, JS,
charting library and data all inlined. No other files needed: email it, drop it in Slack, or
double-click it on any device. Regenerate it after any change with:
```bash
python3 scripts/build_standalone.py
```

**Option B — open the multi-file version**
Double-click `index.html`. The aggregated data is bundled into `data/site_data.js`, so all
charts work directly from disk (no server needed) — but you must keep the `assets/` and
`data/` folders alongside it.

**Option C — serve locally** (avoids any browser file:// quirks)
```bash
cd siren-value-website
python3 -m http.server 8000
# then open http://localhost:8000
```

Everything (including the ECharts charting library in `assets/echarts.min.js`) is vendored
locally, so the site also works fully offline.

> **Why static and not Vite/React/TypeScript?** The build machine had no Node.js/npm
> toolchain available, so a React/TS build could not be installed *or verified* here.
> This static build delivers the identical executive dashboard, is guaranteed to run, and
> maps 1:1 to the requested component structure (see *Project structure* below) if you
> later port it to Vite + React on a machine with Node.

---

## Rebuilding the data JSON

All numbers shown on the site are **pre-aggregated, PII-free** summaries produced by one
Python script. Raw PII columns (names, SSN, email, phone, passport, IP, card, barcode,
password) are **never read** — the script only loads the analytical columns it needs.

```bash
# needs: python3 with pandas + numpy  (pip install pandas numpy)
cd siren-value-website/scripts
python3 build_website_data.py \
  --train      "~/Downloads/calls_for_model_training.csv" \
  --holdout    "~/Downloads/calls_to_be_valued.csv" \
  --submission "~/Downloads/submission(5).csv" \
  --latest-json  "~/Downloads/submission_latest_96392_for_website.json" \
  --latest-score 96.392 \
  --fi         "feature_importance_source.csv" \
  --out        "../data"
```

Defaults point at `~/Downloads/...`, so on the original machine you can just run
`python3 build_website_data.py`. The script writes the JSON files **and** regenerates the
bundled `data/site_data.js` used for offline/file:// viewing.

### Outputs (in `data/`)
| File | Contents |
|---|---|
| `overview.json` | Row counts, accepted/rejected, VALUE distribution + histogram, value-by-status |
| `feature_importance.json` | Top model drivers (raw names → labelled in the UI) |
| `fairness_summary.json` | Aggregate group stats (race, sex, urban/rural, marital, nativity) with sample sizes |
| `predatory_lending.json` | Acceptance rate + avg initial offer rate by credit-score band (powers the Ethics "predatory-lending" combo chart) |
| `model_journey.json` | Score progression (78.114% → 87.302% → **96.392%**) + prediction summary |
| `what_if_reference.json` | Data-driven multipliers for the scenario simulator |
| `latest_submission.json` | Website-safe aggregate of the latest 96.392% submission (predictions only, no PII) — powers the "What the latest model predicts" charts. Passed through verbatim from `--latest-json`. |
| `site_data.js` | All of the above bundled into one JS global (for offline use) |

---

## Required vs optional files

**Required to rebuild data:** `feature_importance_source.csv` (shipped in `scripts/`) and
`calls_for_model_training.csv`. Everything else is optional — if `--holdout` or
`--submission` is missing, the corresponding numbers are simply omitted and the site
degrades gracefully. If `site_data.js` is missing entirely, the site falls back to
built-in summary values and shows a small warning banner.

---

## Where to update key values

| What | Where |
|---|---|
| **Group number** | `index.html` — search for `Group 03` (appears in the nav badge, hero, and footer). |
| **Official score for the latest model** | Pass `--latest-score <number>` to `build_website_data.py` (default **96.392**), or edit `build_model_journey()`'s `latest_score` default. The score also appears in `website_config_96392.json`. Currently the latest OOF target-encoding model shows **96.392%** (official/user-reported). |
| **Latest submission aggregate** | Pass `--latest-json <path>` (default `~/Downloads/submission_latest_96392_for_website.json`). This website-safe file drives the "What the latest model predicts" charts; raw CSVs are never shipped to the browser. |
| **Feature labels / categories** | `assets/labels.js` (`FEATURE_LABELS`, `CATEGORIES`). |
| **Recommendations / priority matrix** | `assets/app.js` → `RECS` array. |

The site is careful to distinguish **"Official leaderboard score"** from **"Internal
validation estimate"** — please keep that distinction when editing.

---

## Project structure & mapping to the requested components

```
siren-value-website/
├── index.html              # All 11 sections (Hero … Closing) + Technical appendix
├── assets/
│   ├── styles.css           # Executive-dashboard design system
│   ├── labels.js            # → src/lib/labels.ts  (feature labels & categories)
│   ├── app.js               # → all section components + charts + interactivity
│   └── echarts.min.js       # Vendored charting library (offline)
├── data/                    # → public/data/*.json  (PII-free, pre-aggregated)
│   ├── overview.json  feature_importance.json  fairness_summary.json
│   ├── model_journey.json  what_if_reference.json  site_data.js
└── scripts/
    ├── build_website_data.py   # → scripts/build_website_data.py
    └── feature_importance_source.csv
```

Section ↔ requested component: Hero, Storyboard, DataOverview, ModelProcess, ModelJourney,
ValueDrivers, ManagementActions, WhatIfSimulator, EthicsDashboard, RigorSection,
ClosingRecommendations — each is a `<section>` in `index.html` rendered/wired by `app.js`.

---

## Notes on accuracy & ethics

- **No raw PII** reaches the browser; only aggregates. Small groups are flagged below a
  reliable-sample threshold (200 records).
- Fairness differences shown are **unadjusted** — a signal to investigate, not proof of
  discrimination. The dataset is **synthetic** and for instructional use only.
- The what-if tool is **illustrative** (built from observed averages); it is not for
  underwriting, pricing, or customer-treatment decisions.
