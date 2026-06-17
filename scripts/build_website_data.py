#!/usr/bin/env python3
"""
build_website_data.py
----------------------
Pre-aggregates the Siren Capital Master Call Ledger into small, website-SAFE JSON
files. Raw PII is NEVER read or written: the script only loads the analytical
columns it needs (usecols), so names/SSN/email/phone/etc. never enter memory.

Outputs (to --out, default ../data):
  overview.json            counts, accepted/rejected, VALUE distribution, value-by-status
  feature_importance.json  model feature importances (raw names -> labelled in the UI)
  fairness_summary.json    aggregate group stats for the fairness/discrimination audit
  model_journey.json       score progression + prediction summary
  what_if_reference.json   data-driven multipliers for the scenario simulator

Usage:
  python build_website_data.py \
      --train  "/path/to/calls_for_model_training.csv" \
      --holdout "/path/to/calls_to_be_valued.csv" \
      --fi      "feature_importance_source.csv" \
      --submission "/path/to/submission.csv" \
      --out     "../data"

Every input except the feature-importance CSV is optional; missing inputs produce
a clearly-marked partial JSON so the website degrades gracefully.

IMPORTANT: holdout.crc (the acquirer's answer key) is never read. Doing so would be
label leakage / oracle scoring. See README.
"""
import argparse, json, os, sys
import numpy as np
import pandas as pd

# Minimum group size before a fairness cell is shown without a "low sample" warning.
MIN_GROUP = 200
# Columns we actually need. PII columns are deliberately absent.
ANALYTIC_COLS = [
    "LOAN_APPLICATION_loan_accepted", "LOAN_REPAYMENT_payment_status", "VALUE",
    "LOAN_APPLICATION_loan_purpose", "LOAN_APPLICATION_requested_amount",
    "LOAN_requested_amount", "LOAN_final_rate", "LOAN_APPLICATION_final_offer_rate",
    "LOAN_APPLICATION_initial_offer_rate",
    "LOAN_REPAYMENT_outstanding_principal", "LOAN_REPAYMENT_total_amount_paid",
    "LOAN_REPAYMENT_monthly_payment_owed",
    "CLIENT_credit_score", "CLIENT_sex", "CLIENT_race", "CLIENT_urban_vs_rural",
    "CLIENT_age", "CLIENT_state", "CLIENT_yearly_earnings", "CLIENT_monthly_expenses",
    "CLIENT_marital_status", "CLIENT_employment_status", "CLIENT_nativity",
    "CLIENT_number_of_children", "CLIENT_educational_attainment",
]
NUMERIC = {
    "VALUE", "LOAN_APPLICATION_requested_amount", "LOAN_requested_amount",
    "LOAN_final_rate", "LOAN_APPLICATION_final_offer_rate", "LOAN_APPLICATION_initial_offer_rate",
    "LOAN_REPAYMENT_outstanding_principal", "LOAN_REPAYMENT_total_amount_paid",
    "LOAN_REPAYMENT_monthly_payment_owed", "CLIENT_credit_score", "CLIENT_age",
    "CLIENT_yearly_earnings", "CLIENT_monthly_expenses", "CLIENT_number_of_children",
}


def rnd(x, n=2):
    if x is None or (isinstance(x, float) and (np.isnan(x) or np.isinf(x))):
        return None
    return round(float(x), n)


def load(path, label):
    if not path or not os.path.exists(path):
        print(f"  [skip] {label}: not found ({path})")
        return None
    usecols = lambda c: c in ANALYTIC_COLS
    df = pd.read_csv(path, usecols=usecols, dtype=str, keep_default_na=False,
                     na_filter=False, low_memory=False)
    for c in df.columns:
        if c in NUMERIC:
            df[c] = pd.to_numeric(df[c], errors="coerce")
    print(f"  [ok]   {label}: {len(df):,} rows, {df.shape[1]} analytic cols")
    return df


def accepted_mask(df):
    s = df["LOAN_APPLICATION_loan_accepted"].astype(str).str.strip().str.lower()
    return s.isin(["true", "1", "yes", "t"])


def classify_status(series):
    """Map raw payment_status strings to plain buckets."""
    s = series.astype(str).str.strip().str.lower()
    out = pd.Series("other", index=s.index)
    out[s.isin(["", "nan", "none"])] = "no_loan"
    out[s.str.contains("close", na=False)] = "closed"
    out[s.str.contains("current|on_time|on time|active|performing|paid_on_time", na=False)] = "current"
    out[s.str.contains("delinq|late|arrear|past_due|past due", na=False)] = "delinquent"
    out[s.str.contains("charge|default|writ|loss", na=False)] = "charged_off"
    return out


def value_stats(v):
    v = v.dropna()
    if len(v) == 0:
        return None
    q = v.quantile([.05, .25, .5, .75, .95]).to_dict()
    return {
        "count": int(len(v)), "mean": rnd(v.mean()), "min": rnd(v.min()),
        "p5": rnd(q[.05]), "q1": rnd(q[.25]), "median": rnd(q[.5]),
        "q3": rnd(q[.75]), "p95": rnd(q[.95]), "max": rnd(v.max()),
    }


def histogram(v, lo, hi, step):
    v = v.dropna()
    edges = list(np.arange(lo, hi + step, step))
    bins, counts = [], []
    for i in range(len(edges) - 1):
        a, b = edges[i], edges[i + 1]
        counts.append(int(((v >= a) & (v < b)).sum()))
        bins.append(f"{int(a/1000)}k" if a >= 1000 else str(int(a)))
    over = int((v >= edges[-1]).sum())
    if over:
        counts.append(over)
        bins.append(f"{int(edges[-1]/1000)}k+")
    return {"bins": bins, "counts": counts, "step": step}


def build_overview(train, holdout):
    acc = accepted_mask(train)
    val = train["VALUE"]
    missing_target = int(val.isna().sum())
    usable = train[val.notna()]
    acc_u = accepted_mask(usable)
    o = {
        "train_rows_total": int(len(train)),
        "train_rows_missing_target": missing_target,
        "train_rows_usable": int(len(usable)),
        "train_accepted": int(acc_u.sum()),
        "train_rejected": int((~acc_u).sum()),
        "value_all": value_stats(usable["VALUE"]),
        "value_accepted": value_stats(usable.loc[acc_u, "VALUE"]),
        "value_rejected": value_stats(usable.loc[~acc_u, "VALUE"]),
        "hist_accepted": histogram(usable.loc[acc_u, "VALUE"], 0, 10000, 500),
        "hist_rejected": histogram(usable.loc[~acc_u, "VALUE"], 0, 200, 10),
    }
    # average VALUE by payment status (accepted loans only)
    st = classify_status(usable["LOAN_REPAYMENT_payment_status"])
    rows = []
    for k in ["current", "closed", "delinquent", "charged_off", "other"]:
        m = (st == k) & acc_u
        if m.sum() > 0:
            rows.append({"status": k, "count": int(m.sum()),
                         "mean_value": rnd(usable.loc[m, "VALUE"].mean()),
                         "median_value": rnd(usable.loc[m, "VALUE"].median())})
    o["value_by_status"] = rows
    if holdout is not None:
        ah = accepted_mask(holdout)
        o["holdout_rows"] = int(len(holdout))
        o["holdout_accepted"] = int(ah.sum())
        o["holdout_rejected"] = int((~ah).sum())
    return o


def build_feature_importance(fi_path, top=18):
    df = pd.read_csv(fi_path)
    df = df.sort_values("importance", ascending=False).head(top)
    total = pd.read_csv(fi_path)["importance"].sum()
    feats = [{"feature": r.feature, "importance": int(r.importance),
              "share": rnd(100 * r.importance / total, 1)} for r in df.itertuples()]
    return {"total_importance": int(total), "n_features_total": int(len(pd.read_csv(fi_path))),
            "features": feats}


def grp_stats(df, col):
    """Aggregate fairness stats for one grouping column. Aggregate-only, with sample sizes."""
    acc = accepted_mask(df)
    st = classify_status(df["LOAN_REPAYMENT_payment_status"])
    g = df[col].astype(str).str.strip().replace({"": "Unknown", "nan": "Unknown"})
    rate_col = "LOAN_APPLICATION_final_offer_rate"
    out = []
    for name, idx in g.groupby(g).groups.items():
        sub = df.loc[idx]
        a = acc.loc[idx]
        n = len(sub)
        acc_idx = idx[a.values]
        n_acc = int(a.sum())
        deld = int((st.loc[acc_idx] == "delinquent").sum()) if n_acc else 0
        chg = int((st.loc[acc_idx] == "charged_off").sum()) if n_acc else 0
        out.append({
            "group": name, "n": int(n), "n_accepted": n_acc,
            "low_sample": bool(n < MIN_GROUP),
            "acceptance_rate": rnd(100 * a.mean(), 1) if n else None,
            "avg_value": rnd(sub["VALUE"].dropna().mean()) if sub["VALUE"].notna().any() else None,
            "avg_value_accepted": rnd(df.loc[acc_idx, "VALUE"].dropna().mean()) if n_acc else None,
            "delinquency_rate": rnd(100 * deld / n_acc, 1) if n_acc else None,
            "charge_off_rate": rnd(100 * chg / n_acc, 1) if n_acc else None,
            "avg_requested": rnd(df.loc[acc_idx, "LOAN_APPLICATION_requested_amount"].dropna().mean()) if n_acc else None,
            "avg_rate": rnd(df.loc[acc_idx, rate_col].dropna().mean()) if n_acc else None,
        })
    out.sort(key=lambda r: -r["n"])
    return out


def build_predatory(train):
    """Acceptance rate and avg initial offer rate by credit-score band — the
    'predatory lending' pattern: as credit improves, rates rise and acceptance falls."""
    cs = pd.to_numeric(train["CLIENT_credit_score"], errors="coerce")
    rate = pd.to_numeric(train["LOAN_APPLICATION_initial_offer_rate"], errors="coerce")
    acc = accepted_mask(train)
    edges = [300, 550, 620, 670, 720, 770, 851]
    labels = ["300-550", "550-620", "620-670", "670-720", "720-770", "770-850"]
    band = pd.cut(cs, edges, labels=labels, right=False)
    rows = []
    for lab in labels:
        m = (band == lab).values
        n = int(m.sum())
        if n == 0:
            continue
        rows.append({"band": lab, "n": n,
                     "acceptance_rate": rnd(100 * acc[m].mean(), 1),
                     "avg_offer_rate": rnd(rate[m].dropna().mean(), 2)})
    return {"bands": rows}


def build_fairness(train):
    return {
        "min_group": MIN_GROUP,
        "by_race": grp_stats(train, "CLIENT_race"),
        "by_sex": grp_stats(train, "CLIENT_sex"),
        "by_urban_rural": grp_stats(train, "CLIENT_urban_vs_rural"),
        "by_marital": grp_stats(train, "CLIENT_marital_status"),
        "by_nativity": grp_stats(train, "CLIENT_nativity"),
    }


def credit_band(s):
    s = pd.to_numeric(s, errors="coerce")
    bands = pd.cut(s, [-1, 579, 669, 739, 799, 1000],
                   labels=["Poor (<580)", "Fair (580-669)", "Good (670-739)",
                           "Very good (740-799)", "Excellent (800+)"])
    return bands


def factor_table(df, key_series, base_median, label_map=None, min_n=150):
    out = {}
    val = df["VALUE"]
    for k, idx in val.groupby(key_series).groups.items():
        v = val.loc[idx].dropna()
        if len(v) < min_n:
            continue
        label = label_map.get(k, str(k)) if label_map else str(k)
        out[label] = {"factor": rnd(v.median() / base_median, 3), "n": int(len(v)),
                      "median_value": rnd(v.median())}
    return out


def build_what_if(train, submission):
    acc = accepted_mask(train)
    a = train[acc & train["VALUE"].notna()].copy()
    base = float(a["VALUE"].median())
    rej = train[~acc & train["VALUE"].notna()]["VALUE"]

    # payment status factor
    a["__status"] = classify_status(a["LOAN_REPAYMENT_payment_status"])
    status_map = {"current": "On-time / current", "closed": "Paid off / closed",
                  "delinquent": "Delinquent", "charged_off": "Charged off", "other": "Other"}
    status_f = factor_table(a, a["__status"], base, status_map)

    # credit band factor
    cb = credit_band(a["CLIENT_credit_score"])
    credit_f = factor_table(a, cb, base)

    # loan purpose factor (top purposes only)
    purpose_f = factor_table(a, a["LOAN_APPLICATION_loan_purpose"].astype(str).str.strip(), base, min_n=300)

    # requested-amount reference curve (median value by amount band)
    amt = a["LOAN_APPLICATION_requested_amount"]
    amt_bins = [0, 1000, 2000, 3000, 5000, 7500, 10000, 1e9]
    amt_labels = ["<1k", "1-2k", "2-3k", "3-5k", "5-7.5k", "7.5-10k", "10k+"]
    a["__amt"] = pd.cut(amt, amt_bins, labels=amt_labels)
    amount_curve = []
    for lab in amt_labels:
        v = a.loc[a["__amt"] == lab, "VALUE"].dropna()
        if len(v) > 50:
            amount_curve.append({"band": lab, "factor": rnd(v.median() / base, 3),
                                 "median_value": rnd(v.median()), "n": int(len(v))})

    # outstanding-principal ratio factor
    ratio = a["LOAN_REPAYMENT_outstanding_principal"] / a["LOAN_APPLICATION_requested_amount"].replace(0, np.nan)
    rb = pd.cut(ratio, [-0.01, 0.2, 0.4, 0.6, 0.8, 1.0, 1e9],
                labels=["0-20%", "20-40%", "40-60%", "60-80%", "80-100%", "100%+"])
    a["__ratio"] = rb
    outstanding_curve = []
    for lab in ["0-20%", "20-40%", "40-60%", "60-80%", "80-100%", "100%+"]:
        v = a.loc[a["__ratio"] == lab, "VALUE"].dropna()
        if len(v) > 50:
            outstanding_curve.append({"band": lab, "factor": rnd(v.median() / base, 3),
                                      "median_value": rnd(v.median()), "n": int(len(v))})

    # affordability: monthly payment owed / monthly income
    inc = a["CLIENT_yearly_earnings"] / 12.0
    afford = a["LOAN_REPAYMENT_monthly_payment_owed"] / inc.replace(0, np.nan)
    ab = pd.cut(afford, [-0.01, 0.1, 0.2, 0.35, 1e9],
                labels=["Comfortable (<10%)", "Manageable (10-20%)", "Stretched (20-35%)", "High strain (35%+)"])
    a["__afford"] = ab
    afford_f = factor_table(a, a["__afford"], base, min_n=100)

    pred_summary = None
    if submission is not None:
        pv = pd.to_numeric(submission["VALUE"], errors="coerce").dropna()
        pred_summary = {"n": int(len(pv)), "mean": rnd(pv.mean()), "median": rnd(pv.median())}

    return {
        "base_accepted_value": rnd(base),
        "base_rejected_value": rnd(rej.median()),
        "factors": {
            "payment_status": status_f, "credit_band": credit_f, "loan_purpose": purpose_f,
            "affordability": afford_f,
        },
        "curves": {"loan_amount": amount_curve, "outstanding_ratio": outstanding_curve},
        "prediction_summary": pred_summary,
    }


def build_model_journey(submission, wi, latest_score=96.392, latest_mean=None, latest_n=None):
    pred = None
    if submission is not None:
        pv = pd.to_numeric(submission["VALUE"], errors="coerce").dropna()
        pred = {"avg_predicted": rnd(pv.mean()), "n": int(len(pv))}
    if latest_mean is not None:
        pred = {"avg_predicted": rnd(latest_mean), "n": latest_n or (pred["n"] if pred else None)}
    return {
        "public_scores": [
            {"label": "Clean modeling-only baseline", "score": 78.114, "kind": "Official leaderboard score"},
            {"label": "Improved modeling-only model", "score": 87.302, "kind": "Official leaderboard score"},
            {"label": "Latest OOF target-encoding model", "score": latest_score, "kind": "Official leaderboard score (user-reported)"},
        ],
        "internal_validation": [
            {"label": "Conservative baseline", "mae": 886, "desc": "Simple formula + linear model"},
            {"label": "Boosted-tree model", "mae": 524, "desc": "LightGBM on richer features"},
            {"label": "Current model", "mae": 132, "desc": "Out-of-fold history features + LightGBM"},
        ],
        "metric": "Mean Absolute Error (lower = better); scores are leaderboard %.",
        "prediction": pred,
    }


def main():
    ap = argparse.ArgumentParser()
    here = os.path.dirname(os.path.abspath(__file__))
    dl = os.path.expanduser("~/Downloads")
    ap.add_argument("--train", default=os.path.join(dl, "calls_for_model_training.csv"))
    ap.add_argument("--holdout", default=os.path.join(dl, "calls_to_be_valued.csv"))
    ap.add_argument("--submission", default=os.path.join(dl, "submission(5).csv"))
    ap.add_argument("--latest-json", default=os.path.join(dl, "submission_latest_96392_for_website.json"),
                    help="Website-safe aggregate JSON for the latest submission (preferred frontend source).")
    ap.add_argument("--latest-score", type=float, default=96.392,
                    help="Official/user-reported leaderboard score of the latest submission.")
    ap.add_argument("--fi", default=os.path.join(here, "feature_importance_source.csv"))
    ap.add_argument("--out", default=os.path.join(here, "..", "data"))
    args = ap.parse_args()

    out = os.path.abspath(args.out)
    os.makedirs(out, exist_ok=True)
    print("Building website data ->", out)

    print("Loading inputs (analytic columns only; PII columns are never read)...")
    train = load(args.train, "training ledger")
    holdout = load(args.holdout, "holdout ledger")
    sub = None
    if args.submission and os.path.exists(args.submission):
        sub = pd.read_csv(args.submission)
        print(f"  [ok]   submission: {len(sub):,} predictions")

    def dump(name, obj):
        with open(os.path.join(out, name), "w") as f:
            json.dump(obj, f, indent=2)
        print(f"  wrote {name}")

    # Latest website-safe aggregate (predictions only, no PII) — preferred frontend source.
    latest = None
    if args.latest_json and os.path.exists(args.latest_json):
        latest = json.load(open(args.latest_json))
        dump("latest_submission.json", latest)
        print(f"  [ok]   latest aggregate: score {args.latest_score}%, "
              f"{latest.get('metadata', {}).get('rows', '?')} predictions")
    else:
        print(f"  [skip] latest aggregate JSON not found ({args.latest_json})")
    lmean = (latest or {}).get("overall_prediction_stats", {}).get("mean") if latest else None
    ln = (latest or {}).get("metadata", {}).get("rows") if latest else None

    if train is not None:
        dump("overview.json", build_overview(train, holdout))
        dump("fairness_summary.json", build_fairness(train))
        dump("predatory_lending.json", build_predatory(train))
        wi = build_what_if(train, sub)
        dump("what_if_reference.json", wi)
        dump("model_journey.json", build_model_journey(sub, wi, args.latest_score, lmean, ln))
    else:
        print("  [warn] training ledger missing -> overview/fairness/what-if not built")

    if os.path.exists(args.fi):
        dump("feature_importance.json", build_feature_importance(args.fi))
    else:
        print("  [warn] feature importance CSV missing")

    # Bundle every JSON into a single JS global so the site works when opened
    # directly from disk (file://) without a server (browsers block file:// fetch).
    bundle = {}
    bundle_map = {"overview": "overview", "feature_importance": "feature_importance",
                  "fairness_summary": "fairness_summary", "model_journey": "model_journey",
                  "what_if_reference": "what_if_reference", "latest": "latest_submission",
                  "predatory": "predatory_lending"}
    for key, name in bundle_map.items():
        p = os.path.join(out, name + ".json")
        if os.path.exists(p):
            bundle[key] = json.load(open(p))
    with open(os.path.join(out, "site_data.js"), "w") as f:
        f.write("/* Auto-generated by build_website_data.py. Do not edit by hand. */\n")
        f.write("window.SIREN_DATA = " + json.dumps(bundle) + ";\n")
    print("  wrote site_data.js (bundled global for offline/file:// use)")

    print("Done.")


if __name__ == "__main__":
    main()
