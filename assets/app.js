/* app.js — renders KPIs, charts (ECharts), the fairness dashboard and the
   what-if simulator. Data comes from window.SIREN_DATA (bundled) with a graceful
   fallback so the page still renders if the aggregated data is missing. */
(function () {
  "use strict";

  // ---------- Fallback data (keeps the page usable if site_data.js is absent) ----------
  var FALLBACK = {
    overview: {
      train_rows_total: 231276, train_rows_missing_target: 130, train_rows_usable: 231146,
      train_accepted: 128779, train_rejected: 102367,
      holdout_rows: 25698, holdout_accepted: 14445, holdout_rejected: 11253,
      value_accepted: { mean: 3951, median: 2914 }, value_rejected: { mean: 55, median: 55 },
      hist_accepted: { bins: ["0","500","1k","1.5k","2k","2.5k","3k","4k","5k","7k","10k+"],
        counts: [3164,10370,13553,14086,13291,11648,9953,8344,6934,5692,7273] },
      value_by_status: [
        { status: "current", count: 89653, mean_value: 4186, median_value: 3124 },
        { status: "closed", count: 20168, mean_value: 2457, median_value: 1975 },
        { status: "delinquent", count: 12086, mean_value: 5469, median_value: 4208 },
        { status: "charged_off", count: 6872, mean_value: 2600, median_value: 2179 }]
    },
    feature_importance: { n_features_total: 257, features: [
      { feature: "LOAN_REPAYMENT_outstanding_principal_to_amt", share: 10.8 },
      { feature: "TE_CLIENT_census_id_mean", share: 9.9 },
      { feature: "paid_plus_outstanding_to_amt", share: 8.0 },
      { feature: "LOAN_APPLICATION_requested_amount", share: 2.7 }] },
    fairness_summary: { min_group: 200, by_sex: [], by_race: [], by_urban_rural: [], by_marital: [], by_nativity: [] },
    model_journey: {
      public_scores: [{ label: "Conservative baseline", score: 78.114 }, { label: "Improved LightGBM", score: 87.302 }, { label: "Current model", score: null }],
      internal_validation: [{ label: "Conservative baseline", mae: 886 }, { label: "Boosted-tree model", mae: 524 }, { label: "Current model", mae: 132 }],
      prediction: { avg_predicted: 2257 }
    },
    what_if_reference: { base_accepted_value: 2914, base_rejected_value: 55,
      factors: { payment_status: {}, credit_band: {}, loan_purpose: {}, affordability: {} },
      curves: { loan_amount: [], outstanding_ratio: [] } },
    latest: { metadata: { rows: 25698 }, overall_prediction_stats: { mean: 2256.59 },
      by_loan_acceptance: [{ segment: "Accepted loans", mean: 3971.94, median: 2905.41 }, { segment: "Rejected calls", mean: 54.67, median: 54.69 }],
      predicted_value_bands: [], by_repayment_status: [], by_loan_purpose: [], by_credit_score_band: [] },
    predatory: { bands: [
      { band: "300-550", acceptance_rate: 62.8, avg_offer_rate: 11.76 },
      { band: "550-620", acceptance_rate: 64.0, avg_offer_rate: 12.87 },
      { band: "620-670", acceptance_rate: 61.5, avg_offer_rate: 14.08 },
      { band: "670-720", acceptance_rate: 57.6, avg_offer_rate: 15.10 },
      { band: "720-770", acceptance_rate: 51.1, avg_offer_rate: 16.14 },
      { band: "770-850", acceptance_rate: 44.9, avg_offer_rate: 17.70 }] }
  };

  var DATA = window.SIREN_DATA;
  var USING_FALLBACK = false;
  if (!DATA || !DATA.overview) { DATA = FALLBACK; USING_FALLBACK = true; }
  function getf(key) { return (DATA[key] && Object.keys(DATA[key]).length) ? DATA[key] : FALLBACK[key]; }
  var OV = getf("overview"), FI = getf("feature_importance"), FA = getf("fairness_summary"),
      MJ = getf("model_journey"), WI = getf("what_if_reference"), LATEST = getf("latest"), PRED = getf("predatory");

  if (USING_FALLBACK) { var w = document.getElementById("dataWarning"); if (w) w.classList.remove("hidden"); }

  // ---------- helpers ----------
  var charts = [];
  function mk(id, opt) {
    var el = document.getElementById(id); if (!el || !window.echarts) return null;
    var c = echarts.init(el); c.setOption(opt); charts.push(c); return c;
  }
  var FONT = '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  var C = { navy: "#0f2a4a", accent: "#2f6fed", teal: "#0d9488", amber: "#d97706", danger: "#dc2626", purple: "#7c3aed", slate: "#64748b", grid: "#eef1f6" };
  function base(extra) {
    return Object.assign({ textStyle: { fontFamily: FONT, color: "#16202c" },
      grid: { left: 8, right: 18, top: 24, bottom: 8, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" },
        backgroundColor: "#0f2a4a", borderColor: "#0f2a4a", textStyle: { color: "#fff" } } }, extra || {});
  }
  function money(v) { if (v == null) return "—"; return "$" + Math.round(v).toLocaleString(); }
  function num(v) { return v == null ? "—" : Math.round(v).toLocaleString(); }
  function pct(part, whole) { return whole ? Math.round(1000 * part / whole) / 10 + "%" : "—"; }

  // ================= KPIs =================
  function setText(id, t) { var e = document.getElementById(id); if (e) e.textContent = t; }
  setText("kpiTrain", num(OV.train_rows_usable));
  setText("kpiHold", num(OV.holdout_rows));
  setText("kpiAcc", pct(OV.train_accepted, OV.train_accepted + OV.train_rejected));
  setText("kpiExcl", num(OV.train_rows_missing_target));

  // ================= 3. DATA charts =================
  mk("chartAccepted", base({
    grid: { left: 8, right: 18, top: 40, bottom: 8, containLabel: true },
    legend: { top: 4, textStyle: { fontFamily: FONT } },
    tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
    xAxis: { type: "category", data: ["Training", "Holdout"], axisLine: { lineStyle: { color: "#c9d3e0" } } },
    yAxis: { type: "value", splitLine: { lineStyle: { color: C.grid } } },
    series: [
      { name: "Accepted loans", type: "bar", stack: "s", color: C.accent, data: [OV.train_accepted, OV.holdout_accepted || null], emphasis: { focus: "series" } },
      { name: "Rejected calls", type: "bar", stack: "s", color: "#9bb4d6", data: [OV.train_rejected, OV.holdout_rejected || null] }
    ]
  }));

  mk("chartValueByAcc", base({
    grid: { left: 8, right: 18, top: 40, bottom: 8, containLabel: true },
    tooltip: { trigger: "axis", valueFormatter: money },
    legend: { top: 4 },
    xAxis: { type: "category", data: ["Rejected calls", "Accepted loans"], axisLine: { lineStyle: { color: "#c9d3e0" } } },
    yAxis: { type: "value", name: "Value ($)", splitLine: { lineStyle: { color: C.grid } }, axisLabel: { formatter: function (v) { return "$" + (v >= 1000 ? v / 1000 + "k" : v); } } },
    series: [
      { name: "Mean value", type: "bar", color: C.navy, data: [OV.value_rejected.mean, OV.value_accepted.mean], label: { show: true, position: "top", formatter: function (p) { return money(p.value); } } },
      { name: "Median value", type: "bar", color: C.teal, data: [OV.value_rejected.median, OV.value_accepted.median] }
    ]
  }));

  mk("chartValueHist", base({
    tooltip: { trigger: "axis", formatter: function (p) { return "Loan value ≈ " + p[0].name + "<br/><b>" + num(p[0].value) + "</b> loans"; } },
    xAxis: { type: "category", data: OV.hist_accepted.bins, name: "Loan value ($)", nameLocation: "middle", nameGap: 32, axisLabel: { interval: 0 } },
    yAxis: { type: "value", name: "Number of accepted loans", nameTextStyle: { align: "left" }, splitLine: { lineStyle: { color: C.grid } } },
    series: [{ type: "bar", color: C.accent, data: OV.hist_accepted.counts, barCategoryGap: "12%" }]
  }));

  // value by payment status (used in model section narrative)
  // ================= 5. JOURNEY =================
  var ps = MJ.public_scores;
  mk("chartPublic", base({
    tooltip: { trigger: "axis", valueFormatter: function (v) { return v == null ? "pending" : v + "%"; } },
    xAxis: { type: "category", data: ps.map(function (x) { return x.label; }), axisLabel: { interval: 0, width: 90, overflow: "break" } },
    yAxis: { type: "value", min: 0, max: 100, name: "Leaderboard score (%)", nameTextStyle: { align: "left" }, splitLine: { lineStyle: { color: C.grid } } },
    series: [{
      type: "bar", data: ps.map(function (x, i) { return { value: x.score == null ? 0 : x.score, itemStyle: { color: x.score == null ? "#cbd5e1" : (i === ps.length - 1 ? C.accent : C.navy) } }; }),
      label: { show: true, position: "top", formatter: function (p) { return ps[p.dataIndex].score == null ? "pending" : ps[p.dataIndex].score + "%"; }, fontWeight: 700 }
    }]
  }));

  var iv = MJ.internal_validation;
  mk("chartInternal", base({
    tooltip: { trigger: "axis", valueFormatter: money },
    xAxis: { type: "category", data: iv.map(function (x) { return x.label; }), axisLabel: { interval: 0, width: 90, overflow: "break" } },
    yAxis: { type: "value", name: "Avg error ($, lower better)", nameTextStyle: { align: "left" }, splitLine: { lineStyle: { color: C.grid } } },
    series: [{ type: "bar", color: C.teal, data: iv.map(function (x) { return x.mae; }),
      label: { show: true, position: "top", formatter: function (p) { return money(p.value); }, fontWeight: 700 } }]
  }));

  // ================= 5b. LATEST MODEL PREDICTIONS =================
  (function latestModel() {
    var L = LATEST || {};
    setText("kpiAvgPred", money(L.overall_prediction_stats && L.overall_prediction_stats.mean));
    setText("kpiValued", num(L.metadata && L.metadata.rows));
    var usd = function (v) { return "$" + (v >= 1000 ? (v / 1000) + "k" : v); };

    // Predicted value distribution (human-readable bands)
    var bands = L.predicted_value_bands || [];
    mk("chartPredDist", base({
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: function (p) {
        var b = bands[p[0].dataIndex]; return b.predicted_value_band + "<br/><b>" + num(b.count) + "</b> calls · avg " + money(b.mean); } },
      xAxis: { type: "category", data: bands.map(function (b) { return b.predicted_value_band; }), axisLabel: { interval: 0, rotate: 32, fontSize: 11 } },
      yAxis: { type: "value", name: "Calls", nameTextStyle: { align: "left" }, splitLine: { lineStyle: { color: C.grid } } },
      series: [{ type: "bar", color: C.accent, data: bands.map(function (b) { return b.count; }) }]
    }));

    // Accepted vs rejected predicted value
    var acc = L.by_loan_acceptance || [];
    mk("chartPredAcc", base({
      grid: { left: 8, right: 18, top: 40, bottom: 8, containLabel: true },
      tooltip: { trigger: "axis", valueFormatter: money }, legend: { top: 4 },
      xAxis: { type: "category", data: acc.map(function (s) { return s.segment; }) },
      yAxis: { type: "value", axisLabel: { formatter: usd }, splitLine: { lineStyle: { color: C.grid } } },
      series: [
        { name: "Mean predicted", type: "bar", color: C.navy, data: acc.map(function (s) { return s.mean; }), label: { show: true, position: "top", formatter: function (p) { return money(p.value); } } },
        { name: "Median predicted", type: "bar", color: C.teal, data: acc.map(function (s) { return s.median; }) }
      ]
    }));

    // Predicted value by repayment status (accepted-loan statuses, severity order)
    var stOrder = [["on_time", "On-time / current"], ["loan_closed", "Paid off / closed"],
      ["30-days delinquent", "30 days delinquent"], ["60-days delinquent", "60 days delinquent"], ["charged_off", "Charged off"]];
    var stMap = {}; (L.by_repayment_status || []).forEach(function (r) { if (r.LOAN_REPAYMENT_payment_status) stMap[r.LOAN_REPAYMENT_payment_status] = r; });
    var stRows = stOrder.filter(function (o) { return stMap[o[0]]; });
    mk("chartPredStatus", base({
      grid: { left: 8, right: 18, top: 40, bottom: 8, containLabel: true },
      tooltip: { trigger: "axis", valueFormatter: money }, legend: { top: 4 },
      xAxis: { type: "category", data: stRows.map(function (o) { return o[1]; }), axisLabel: { interval: 0, rotate: 18, fontSize: 11 } },
      yAxis: { type: "value", axisLabel: { formatter: usd }, splitLine: { lineStyle: { color: C.grid } } },
      series: [
        { name: "Mean predicted", type: "bar", color: C.navy, data: stRows.map(function (o) { return stMap[o[0]].mean; }) },
        { name: "Median predicted", type: "bar", color: C.teal, data: stRows.map(function (o) { return stMap[o[0]].median; }) }
      ]
    }));

    // Predicted value by credit-score band (ordered low -> high)
    function cbRank(b) { if (/^</.test(b)) return 0; var m = String(b).match(/\d+/); return m ? +m[0] : 9999; }
    var cb = (L.by_credit_score_band || []).slice().sort(function (a, b) { return cbRank(a.credit_score_band) - cbRank(b.credit_score_band); });
    mk("chartPredCredit", base({
      tooltip: { trigger: "axis", valueFormatter: money },
      xAxis: { type: "category", data: cb.map(function (r) { return r.credit_score_band; }), axisLabel: { interval: 0, fontSize: 11 } },
      yAxis: { type: "value", axisLabel: { formatter: usd }, splitLine: { lineStyle: { color: C.grid } } },
      series: [{ type: "bar", color: C.amber, data: cb.map(function (r) { return r.mean; }),
        label: { show: true, position: "top", formatter: function (p) { return money(p.value); }, fontSize: 11 } }]
    }));

    // Predicted value by loan purpose (top 10 by mean, horizontal)
    var pur = (L.by_loan_purpose || []).slice().sort(function (a, b) { return b.mean - a.mean; }).slice(0, 10).reverse();
    mk("chartPredPurpose", base({
      grid: { left: 8, right: 50, top: 10, bottom: 36, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: function (p) {
        var d = pur[p[0].dataIndex]; return "<b>" + d.LOAN_APPLICATION_loan_purpose + "</b><br/>Avg predicted: " + money(d.mean) + "<br/>" + num(d.count) + " calls"; } },
      xAxis: { type: "value", name: "Average predicted value ($)", nameLocation: "middle", nameGap: 28, axisLabel: { formatter: usd }, splitLine: { lineStyle: { color: C.grid } } },
      yAxis: { type: "category", data: pur.map(function (d) { return d.LOAN_APPLICATION_loan_purpose; }), axisLabel: { width: 170, overflow: "break", fontSize: 12 } },
      series: [{ type: "bar", color: C.purple, data: pur.map(function (d) { return d.mean; }), barCategoryGap: "30%" }]
    }));
  })();

  // ============ Predatory-lending combo chart (Ethics headline) ============
  (function predatory() {
    var b = (PRED && PRED.bands) || [];
    mk("chartPredatory", base({
      grid: { left: 8, right: 14, top: 44, bottom: 34, containLabel: true },
      legend: { top: 4 },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: function (p) {
        var d = b[p[0].dataIndex];
        return "Credit " + d.band + "<br/>Acceptance: <b>" + d.acceptance_rate + "%</b><br/>Avg initial rate: <b>" + d.avg_offer_rate + "%</b>"; } },
      xAxis: { type: "category", data: b.map(function (x) { return x.band; }), name: "Credit-score band", nameLocation: "middle", nameGap: 30 },
      yAxis: [
        { type: "value", name: "Acceptance (%)", nameTextStyle: { align: "left" }, splitLine: { lineStyle: { color: C.grid } } },
        { type: "value", name: "Offer rate (%)", position: "right", nameTextStyle: { align: "right" }, splitLine: { show: false } }
      ],
      series: [
        { name: "Client acceptance rate", type: "bar", yAxisIndex: 0, color: C.navy, data: b.map(function (x) { return x.acceptance_rate; }), barCategoryGap: "40%" },
        { name: "Avg initial offer rate", type: "line", yAxisIndex: 1, color: C.danger, symbolSize: 9, lineWidth: 3, data: b.map(function (x) { return x.avg_offer_rate; }) }
      ]
    }));
  })();

  // ================= 6. DRIVERS =================
  var driverFeatures = (FI.features || []).map(function (f) {
    var meta = window.labelFor ? window.labelFor(f.feature) : { label: f.feature, cat: "E", sensitive: false };
    return { raw: f.feature, label: meta.label, cat: meta.cat, sensitive: !!meta.sensitive, share: f.share };
  });
  var activeCats = {};
  Object.keys(window.CATEGORIES || {}).forEach(function (k) { activeCats[k] = true; });

  function renderDriverLegend() {
    var box = document.getElementById("driverLegend"); if (!box) return;
    var cats = window.CATEGORIES || {};
    var present = {}; driverFeatures.forEach(function (d) { present[d.cat] = true; });
    var html = Object.keys(cats).filter(function (k) { return present[k]; }).map(function (k) {
      return '<button data-cat="' + k + '"' + (activeCats[k] ? "" : ' class="off"') + '>' +
        '<span class="sw" style="background:' + cats[k].color + '"></span>' + cats[k].name + "</button>";
    }).join("");
    html += '<button data-cat="__sens" style="border-color:#f3c2c2"><span class="sw" style="background:#fff;border:2px solid ' + C.danger + '"></span>⚠ Sensitive / proxy</button>';
    box.innerHTML = html;
    box.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        var k = b.getAttribute("data-cat"); if (k === "__sens") return;
        activeCats[k] = !activeCats[k]; b.classList.toggle("off", !activeCats[k]); renderDrivers();
      });
    });
  }
  function renderDrivers() {
    var cats = window.CATEGORIES || {};
    var rows = driverFeatures.filter(function (d) { return activeCats[d.cat]; }).slice().reverse();
    var c = charts.driverChart;
    var opt = base({
      grid: { left: 8, right: 30, top: 10, bottom: 38, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: function (p) {
        var d = rows[p[0].dataIndex]; return "<b>" + d.label + "</b><br/>Importance: " + d.share + "%" +
          (d.sensitive ? '<br/><span style="color:#fca5a5">⚠ sensitive / proxy-sensitive</span>' : "") +
          '<br/><span style="opacity:.6;font-size:11px">' + d.raw + "</span>"; } },
      xAxis: { type: "value", name: "Share of model importance (%)", nameLocation: "middle", nameGap: 28, splitLine: { lineStyle: { color: C.grid } } },
      yAxis: { type: "category", data: rows.map(function (d) { return (d.sensitive ? "⚠ " : "") + d.label; }), axisLabel: { width: 230, overflow: "break", fontSize: 12 } },
      series: [{ type: "bar", data: rows.map(function (d) {
        return { value: d.share, itemStyle: { color: (cats[d.cat] || {}).color || C.slate, borderColor: d.sensitive ? C.danger : "transparent", borderWidth: d.sensitive ? 2 : 0 } };
      }), barCategoryGap: "30%" }]
    });
    if (!c) { charts.driverChart = mk("chartDrivers", opt); } else { c.setOption(opt, true); }
  }
  renderDriverLegend(); renderDrivers();

  // ---- Top-5 focused chart + plain-English explanations ----
  var EXPLAIN = {
    LOAN_REPAYMENT_outstanding_principal_to_amt: "How much of the loan is still owed, relative to its size. More left to collect means more future repayments and interest still on the table for the buyer.",
    TE_CLIENT_census_id_mean: "What loans from the same customer-history group were typically worth in the past — a safely-encoded 'similar cases' signal (and a proxy-sensitive one).",
    paid_plus_outstanding_to_amt: "Cash already collected plus what's still outstanding, relative to loan size — a measure of the loan's overall economic footprint.",
    TE_CLIENT_census_id_median: "The same customer-history signal at its typical (median) level, which smooths out a few extreme cases.",
    paid_plus_outstanding: "The paid-plus-outstanding figure in raw dollars — bigger balances simply carry more value.",
    LOAN_APPLICATION_requested_amount: "How much the client asked to borrow. Loan size is one of the strongest, most actionable value levers.",
    total_outstanding_to_amt: "All money still owed (principal, fees and interest) relative to loan size — how much value is still to be realised.",
    LOAN_REPAYMENT_outstanding_principal: "Remaining principal in raw dollars — the core of what's still to be repaid."
  };
  (function renderTop5() {
    var cats = window.CATEGORIES || {};
    var top5 = driverFeatures.slice(0, 5);
    var share = top5.reduce(function (a, d) { return a + (d.share || 0); }, 0);
    var se = document.getElementById("top5Share"); if (se) se.textContent = "≈" + Math.round(share) + "%";
    var rows = top5.slice().reverse();
    mk("chartTop5", base({
      grid: { left: 8, right: 44, top: 10, bottom: 32, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: function (p) {
        var d = rows[p[0].dataIndex]; return "<b>" + d.label + "</b><br/>" + d.share + "% of model importance"; } },
      xAxis: { type: "value", name: "Share of importance (%)", nameLocation: "middle", nameGap: 28, splitLine: { lineStyle: { color: C.grid } } },
      yAxis: { type: "category", data: rows.map(function (d) { return (d.sensitive ? "⚠ " : "") + d.label; }), axisLabel: { width: 140, overflow: "break", fontSize: 11 } },
      series: [{ type: "bar", barCategoryGap: "34%",
        data: rows.map(function (d) { return { value: d.share, itemStyle: { color: (cats[d.cat] || {}).color || C.slate, borderColor: d.sensitive ? C.danger : "transparent", borderWidth: d.sensitive ? 2 : 0 } }; }),
        label: { show: true, position: "right", formatter: function (p) { return p.value + "%"; }, fontSize: 11, color: "#16202c" } }]
    }));
    var box = document.getElementById("top5Explain"); if (!box) return;
    box.innerHTML = top5.map(function (d, i) {
      var col = (cats[d.cat] || {}).color || C.slate;
      return '<div class="top5row"><div class="bar" style="background:' + col + '"></div><div>' +
        '<div class="lbl">' + (i + 1) + ". " + d.label + (d.sensitive ? ' <span style="color:' + C.danger + '">⚠</span>' : "") +
        ' <span class="muted" style="font-weight:600">· ' + d.share + '%</span></div>' +
        '<div class="ex">' + (EXPLAIN[d.raw] || "") + "</div></div></div>";
    }).join("");
  })();

  // ================= 7. MANAGEMENT ACTIONS =================
  var RECS = [
    { id: 1, t: "Push larger, higher-value loans", b: "Loan size is the #1 lever — a $10k+ loan is worth ~16x a sub-$1k loan. Shift marketing toward high-value purposes (business, fertility, home improvement).", x: 9.4, y: 7, first: true, color: C.accent, impact: "HIGH" },
    { id: 2, t: "Convert creditworthy walk-aways", b: "High-credit clients walk away because they're quoted poor rates. A modestly fairer rate for 700+ scores converts more into larger, performing loans.", x: 7.6, y: 7.6, first: true, color: C.accent, impact: "MED-HIGH" },
    { id: 3, t: "Reduce early full repayments", b: "Closed loans ($2,457) are worth less than active ones ($4,186). Incentivise longer repayment terms at the point of offer.", x: 7, y: 6, first: false, color: C.slate, impact: "MED-HIGH" },
    { id: 4, t: "Optimise loan terms & economics", b: "Fees, interest and repayment structure materially affect value — tune them transparently.", x: 6.4, y: 8, first: false, color: C.slate, impact: "MED" },
    { id: 5, t: "The delinquency lever — disclose, don't pursue", b: "The model values 30–60 day delinquency most. Targeting or structuring loans for delinquency would be predatory lending — treat it as a finding to disclose, not a strategy.", x: 8, y: 4.3, first: false, color: C.danger, impact: "ETHICAL RISK" },
    { id: 6, t: "Governance & independent counsel", b: "Use protected/proxy attributes for fairness monitoring only. Obtain independent legal & ethics counsel before operationalising or transacting.", x: 4.6, y: 5.6, first: false, color: C.danger, impact: "SAFEGUARD" }
  ];
  (function renderRecs() {
    var box = document.getElementById("recList"); if (!box) return;
    box.innerHTML = RECS.map(function (r) {
      var tag = r.first ? '<span class="tag" style="background:var(--accent-soft);color:var(--accent)">Do first</span>'
        : (r.color === C.danger ? '<span class="tag" style="background:var(--danger-soft);color:var(--danger)">' + r.impact + "</span>" : "");
      return '<div class="rec' + (r.first ? " dofirst" : "") + '"><div class="rank">' + r.id + '</div><div>' +
        "<h4>" + r.t + " " + tag + "</h4>" + '<p>' + r.b + "</p></div></div>";
    }).join("");
  })();
  mk("chartMatrix", base({
    grid: { left: 8, right: 18, top: 30, bottom: 40, containLabel: true },
    tooltip: { trigger: "item", formatter: function (p) { return "<b>" + p.data.t + "</b><br/>Impact: " + p.data.value[0] + "/10 · Controllability: " + p.data.value[1] + "/10 · " + p.data.impact; } },
    xAxis: { type: "value", min: 3, max: 10, name: "Impact on value →", nameLocation: "middle", nameGap: 26, splitLine: { lineStyle: { color: C.grid } } },
    yAxis: { type: "value", min: 4, max: 10, name: "Controllability →", nameLocation: "middle", nameGap: 28, splitLine: { lineStyle: { color: C.grid } } },
    series: [{
      type: "scatter", symbolSize: function (v) { return 18 + v[0] * 3.4; },
      data: RECS.map(function (r) { return { value: [r.x, r.y], t: r.t, impact: r.impact, itemStyle: { color: r.color, opacity: .9 } }; }),
      label: { show: true, formatter: function (p) { return p.dataIndex + 1 < 10 ? (RECS[p.dataIndex].id) : ""; }, color: "#fff", fontWeight: 800 },
      markArea: { silent: true, itemStyle: { color: "rgba(47,111,237,.05)" }, data: [[{ xAxis: 7, yAxis: 6.5 }, { xAxis: 10, yAxis: 10 }]] }
    }]
  }));

  // ================= 8. WHAT-IF SIMULATOR =================
  (function simulator() {
    var f = WI.factors || {}, curves = WI.curves || {};
    var baseV = WI.base_accepted_value || 2914, baseR = WI.base_rejected_value || 55;
    var type = "accepted";
    var el = {
      type: document.getElementById("simType"), amount: document.getElementById("simAmount"),
      amountOut: document.getElementById("simAmountOut"), status: document.getElementById("simStatus"),
      ratio: document.getElementById("simRatio"), ratioOut: document.getElementById("simRatioOut"),
      credit: document.getElementById("simCredit"), purpose: document.getElementById("simPurpose"),
      afford: document.getElementById("simAfford"), band: document.getElementById("simBand"),
      est: document.getElementById("simEst"), contrib: document.getElementById("simContrib")
    };
    if (!el.amount) return;
    function fill(sel, obj, prefer) {
      var keys = Object.keys(obj || {});
      sel.innerHTML = keys.map(function (k) { return '<option value="' + k + '">' + k + "</option>"; }).join("");
      if (prefer && obj[prefer]) sel.value = prefer;
    }
    fill(el.status, f.payment_status, "On-time / current");
    fill(el.credit, f.credit_band, "Good (670-739)");
    fill(el.purpose, f.loan_purpose, "Debt Consolidation");
    fill(el.afford, f.affordability, "Comfortable (<10%)");

    function interp(points, x) { // points: [[x,factor],...] sorted
      if (!points.length) return 1;
      if (x <= points[0][0]) return points[0][1];
      if (x >= points[points.length - 1][0]) return points[points.length - 1][1];
      for (var i = 1; i < points.length; i++) {
        if (x <= points[i][0]) {
          var a = points[i - 1], b = points[i];
          return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
        }
      }
      return points[points.length - 1][1];
    }
    var amtCenters = { "<1k": 750, "1-2k": 1500, "2-3k": 2500, "3-5k": 4000, "5-7.5k": 6250, "7.5-10k": 8750, "10k+": 12500 };
    var amtPts = (curves.loan_amount || []).map(function (d) { return [amtCenters[d.band] || 2500, d.factor]; }).sort(function (a, b) { return a[0] - b[0]; });
    var ratioCenters = { "0-20%": 10, "20-40%": 30, "40-60%": 50, "60-80%": 70, "80-100%": 90, "100%+": 105 };
    var ratioPts = (curves.outstanding_ratio || []).map(function (d) { return [ratioCenters[d.band] || 50, d.factor]; }).sort(function (a, b) { return a[0] - b[0]; });

    function fv(obj, key) { return (obj && obj[key]) ? obj[key].factor : 1; }
    function damp(factor, weight) { return 1 + weight * (factor - 1); }

    function update() {
      var amt = +el.amount.value, ratio = +el.ratio.value;
      el.amountOut.value = "$" + amt.toLocaleString();
      el.ratioOut.value = ratio + "%";
      var disabled = (type === "rejected");
      [el.amount, el.status, el.ratio, el.credit, el.purpose, el.afford].forEach(function (c) { c.disabled = disabled; });
      document.querySelector("#simulator .controls").style.opacity = disabled ? .55 : 1;

      if (disabled) {
        el.band.textContent = "LOW"; el.band.style.background = "rgba(255,255,255,.18)"; el.band.style.color = "#fff";
        el.est.innerHTML = money(baseR) + "<small> illustrative</small>";
        el.contrib.innerHTML = '<div class="row">Rejected calls cluster near a small, stable value (~' + money(baseR) + "), with little variation.</div>";
        return;
      }
      var contribs = [
        { name: "Loan size", m: interp(amtPts, amt) },
        { name: "Repayment status", m: damp(fv(f.payment_status, el.status.value), 0.5) },
        { name: "Remaining principal", m: damp(interp(ratioPts, ratio), 0.5) },
        { name: "Credit band", m: damp(fv(f.credit_band, el.credit.value), 0.3) },
        { name: "Loan purpose", m: damp(fv(f.loan_purpose, el.purpose.value), 0.7) },
        { name: "Affordability", m: damp(fv(f.affordability, el.afford.value), 0.3) }
      ];
      var est = baseV;
      contribs.forEach(function (c) { est *= c.m; });
      est = Math.max(150, Math.min(30000, est));

      var band = est < 1500 ? ["LOW", "#fca5a5", C.navy] : est <= 5000 ? ["MEDIUM", "#fde68a", C.navy] : ["HIGH", "#86efac", C.navy];
      el.band.textContent = band[0]; el.band.style.background = band[1]; el.band.style.color = band[2];
      el.est.innerHTML = money(est) + "<small> illustrative</small>";

      contribs.sort(function (a, b) { return Math.abs(b.m - 1) - Math.abs(a.m - 1); });
      el.contrib.innerHTML = contribs.map(function (c) {
        var p = Math.round((c.m - 1) * 100);
        var cls = p >= 0 ? "up" : "down", sign = p >= 0 ? "▲ +" : "▼ ";
        return '<div class="row"><span style="flex:1">' + c.name + '</span><span class="' + cls + '">' + sign + p + "%</span></div>";
      }).join("");
    }
    el.type.querySelectorAll("button").forEach(function (b) {
      b.addEventListener("click", function () {
        el.type.querySelectorAll("button").forEach(function (x) { x.classList.remove("active"); });
        b.classList.add("active"); type = b.getAttribute("data-v"); update();
      });
    });
    [el.amount, el.ratio, el.status, el.credit, el.purpose, el.afford].forEach(function (c) {
      c.addEventListener("input", update); c.addEventListener("change", update);
    });
    update();
  })();

  // ================= 9. FAIRNESS DASHBOARD =================
  var fairCharts = {};
  function setOpt(id, opt) {
    if (fairCharts[id]) { fairCharts[id].setOption(opt, true); return; }
    var el = document.getElementById(id); if (!el || !window.echarts) return;
    var c = echarts.init(el); c.setOption(opt); fairCharts[id] = c; charts.push(c);
  }
  (function fairness() {
    var dims = [
      { key: "by_race", label: "Race" }, { key: "by_sex", label: "Sex" },
      { key: "by_urban_rural", label: "Urban / rural" }, { key: "by_marital", label: "Marital status" },
      { key: "by_nativity", label: "Nativity" }
    ];
    var findings = {
      by_race: "Ruled out: acceptance, value and risk differ only marginally across racial groups (within a few points) and not in any consistent direction. Race carries near-zero weight in the value model. No evidence of racial discrimination — the real disparity is socioeconomic (see the predatory-lending finding above).",
      by_sex: "Ruled out: acceptance rates, average value and risk are effectively identical for women and men, and gender carries near-zero weight in the value model. No evidence of gender discrimination.",
      by_urban_rural: "⚠ Urban applicants are accepted markedly more often than rural applicants — the clearest disparity in the ledger. Because location is a proxy-sensitive attribute, this gap warrants investigation before any operational use.",
      by_marital: "Differences by marital status are modest and largely track loan size and affordability rather than the attribute itself.",
      by_nativity: "Differences by nativity are small in this ledger; treat nativity strictly as a monitored, never an operational, variable."
    };
    var active = "by_race";
    var box = document.getElementById("fairToggle");
    if (box) {
      box.innerHTML = dims.map(function (d) {
        return '<button data-dim="' + d.key + '"' + (d.key === active ? "" : ' class="off"') + ">" + d.label + "</button>";
      }).join("");
      box.querySelectorAll("button").forEach(function (b) {
        b.addEventListener("click", function () {
          active = b.getAttribute("data-dim");
          box.querySelectorAll("button").forEach(function (x) { x.classList.toggle("off", x.getAttribute("data-dim") !== active); });
          draw();
        });
      });
    }
    function topGroups(arr) {
      arr = (arr || []).filter(function (r) { return r.group && r.group !== "Unknown"; }).slice();
      arr.sort(function (a, b) { return b.n - a.n; });
      return arr.slice(0, 7);
    }
    function shortName(s) { s = String(s); return s.length > 18 ? s.slice(0, 17) + "…" : s; }
    function draw() {
      var rows = topGroups(FA[active]);
      var names = rows.map(function (r) { return shortName(r.group); });
      var lowFlag = rows.map(function (r) { return r.low_sample ? " ⚠" : ""; });
      var cats = names.map(function (n, i) { return n + lowFlag[i]; });
      function tip(unit) { return { trigger: "axis", valueFormatter: function (v) { return v == null ? "n/a" : v + unit; }, axisPointer: { type: "shadow" } }; }

      setOpt("chartFairAccept", base({
        tooltip: tip("%"), xAxis: { type: "category", data: cats, axisLabel: { interval: 0, rotate: 20, fontSize: 11 } },
        yAxis: { type: "value", axisLabel: { formatter: "{value}%" }, splitLine: { lineStyle: { color: C.grid } } },
        series: [{ type: "bar", color: C.accent, data: rows.map(function (r) { return r.acceptance_rate; }),
          label: { show: true, position: "top", formatter: "{c}%", fontSize: 11 } }]
      }));
      setOpt("chartFairValue", base({
        grid: { left: 8, right: 18, top: 40, bottom: 8, containLabel: true },
        tooltip: { trigger: "axis", valueFormatter: money, axisPointer: { type: "shadow" } },
        legend: { top: 2, textStyle: { fontSize: 11 } },
        xAxis: { type: "category", data: cats, axisLabel: { interval: 0, rotate: 20, fontSize: 11 } },
        yAxis: { type: "value", axisLabel: { formatter: function (v) { return "$" + (v >= 1000 ? v / 1000 + "k" : v); } }, splitLine: { lineStyle: { color: C.grid } } },
        series: [
          { name: "All calls", type: "bar", color: "#9bb4d6", data: rows.map(function (r) { return r.avg_value; }) },
          { name: "Accepted only", type: "bar", color: C.navy, data: rows.map(function (r) { return r.avg_value_accepted; }) }
        ]
      }));
      setOpt("chartFairRisk", base({
        grid: { left: 8, right: 18, top: 40, bottom: 8, containLabel: true },
        tooltip: tip("%"), legend: { top: 2, textStyle: { fontSize: 11 } },
        xAxis: { type: "category", data: cats, axisLabel: { interval: 0, rotate: 20, fontSize: 11 } },
        yAxis: { type: "value", axisLabel: { formatter: "{value}%" }, splitLine: { lineStyle: { color: C.grid } } },
        series: [
          { name: "Delinquency", type: "bar", color: C.amber, data: rows.map(function (r) { return r.delinquency_rate; }) },
          { name: "Charge-off", type: "bar", color: C.danger, data: rows.map(function (r) { return r.charge_off_rate; }) }
        ]
      }));
      setOpt("chartFairTerms", base({
        tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, formatter: function (p) {
          var r = rows[p[0].dataIndex]; return "<b>" + r.group + "</b><br/>Avg requested: " + money(r.avg_requested) + "<br/>Avg rate: " + (r.avg_rate == null ? "n/a" : r.avg_rate + "%"); } },
        xAxis: { type: "category", data: cats, axisLabel: { interval: 0, rotate: 20, fontSize: 11 } },
        yAxis: { type: "value", axisLabel: { formatter: function (v) { return "$" + (v >= 1000 ? v / 1000 + "k" : v); } }, splitLine: { lineStyle: { color: C.grid } } },
        series: [{ type: "bar", color: C.teal, data: rows.map(function (r) { return r.avg_requested; }) }]
      }));

      var anyLow = rows.some(function (r) { return r.low_sample; });
      var fnd = document.getElementById("fairFinding");
      if (fnd) fnd.innerHTML = "<b>Finding:</b> " + (findings[active] || "") +
        (anyLow ? ' <span class="muted">(⚠ marks groups below the reliable-sample threshold of ' + (FA.min_group || 200) + " records.)</span>" : "");
      resizeAll();
    }
    window.__fairDraw = draw;
    draw();
  })();

  // ================= Technical appendix =================
  (function appendix() {
    var d = document.getElementById("appData");
    if (d) d.innerHTML = "<ul>" +
      "<li><b>submission_latest_96392.csv</b> — latest submission; official (user-reported) leaderboard score <b>96.392%</b>, one VALUE per CALL_id (avg ≈ " + money(MJ.prediction && MJ.prediction.avg_predicted) + ").</li>" +
      "<li><b>submission_latest_96392_for_website.json</b> — website-safe aggregate (predictions only, no PII) used for the prediction charts.</li>" +
      "<li><b>calls_for_model_training.csv</b> — 231,276 calls with known VALUE (training).</li>" +
      "<li><b>calls_to_be_valued.csv</b> — 25,698 calls to value (holdout features only).</li>" +
      "<li><b>improved_modeling_only_feature_importance.csv</b> — driver importances (" + (FI.n_features_total || "—") + " features). The latest model is the OOF target-encoding family; a dedicated <code>final_oof_te_lgbm_feature_importance.csv</code> was not supplied, so these closely-related importances are shown.</li>" +
      "<li><b>model_explainer_for_website.md</b> &amp; <b>Siren_Capital_Phase2_Report.docx</b> — narrative model documentation (source for the 'Why LightGBM', Delinquency Paradox, predatory-lending and Phase 3 lever sections).</li>" +
      "<li class='muted'>holdout.crc — present in the package but <b>deliberately not used</b> (answer key).</li></ul>";
    var fe = document.getElementById("appFeatures");
    if (fe) fe.innerHTML = "<p class='muted small'>From the OOF target-encoding feature family (improved-model importances; dedicated OOF file not supplied).</p>" +
      "<table><tr><th>#</th><th>Plain-English label</th><th>Technical name</th><th>Importance</th></tr>" +
      driverFeatures.map(function (x, i) { return "<tr><td>" + (i + 1) + "</td><td>" + x.label + (x.sensitive ? ' <span style="color:#dc2626">⚠</span>' : "") + "</td><td><code>" + x.raw + "</code></td><td>" + x.share + "%</td></tr>"; }).join("") + "</table>";
    var st = document.getElementById("appStats");
    if (st) { var a = OV.value_accepted, r = OV.value_rejected;
      st.innerHTML = "<table><tr><th>Segment</th><th>Mean</th><th>Median</th><th>P5</th><th>P95</th><th>Max</th></tr>" +
        "<tr><td>Accepted loans</td><td>" + money(a.mean) + "</td><td>" + money(a.median) + "</td><td>" + money(a.p5) + "</td><td>" + money(a.p95) + "</td><td>" + money(a.max) + "</td></tr>" +
        "<tr><td>Rejected calls</td><td>" + money(r.mean) + "</td><td>" + money(r.median) + "</td><td>" + money(r.p5) + "</td><td>" + money(r.p95) + "</td><td>" + money(r.max) + "</td></tr></table>"; }
  })();

  // ================= nav + resize =================
  var navToggle = document.getElementById("navToggle"), navLinks = document.getElementById("navLinks");
  if (navToggle) navToggle.addEventListener("click", function () { navLinks.classList.toggle("open"); });
  if (navLinks) navLinks.querySelectorAll("a").forEach(function (a) { a.addEventListener("click", function () { navLinks.classList.remove("open"); }); });

  function resizeAll() { charts.forEach(function (c) { try { c.resize(); } catch (e) {} }); }
  window.addEventListener("resize", resizeAll);
  // ECharts inside initially-collapsed accordions resize when opened
  document.querySelectorAll("details.acc").forEach(function (d) { d.addEventListener("toggle", resizeAll); });
})();
