/* labels.js — plain-English labels + categories for model features.
   Mirrors the requested src/lib/labels.ts. Raw column names appear only in the
   Technical appendix; everywhere else we show these readable labels. */

const CATEGORIES = {
  A: { name: "Loan economics", color: "#2f6fed" },
  B: { name: "Repayment behaviour", color: "#0d9488" },
  C: { name: "Customer-history signals", color: "#7c3aed" },
  D: { name: "Risk & affordability", color: "#d97706" },
  E: { name: "Product & call details", color: "#64748b" },
  F: { name: "Sensitive / proxy-sensitive", color: "#dc2626" },
};

/* Explicit labels for the most important / shown features.
   { label, cat, sensitive } — sensitive=true adds a flag badge regardless of cat. */
const FEATURE_LABELS = {
  LOAN_REPAYMENT_outstanding_principal_to_amt: { label: "Remaining principal as share of loan", cat: "B" },
  TE_CLIENT_census_id_mean: { label: "Customer-history value pattern", cat: "C", sensitive: true },
  paid_plus_outstanding_to_amt: { label: "Paid + remaining as share of loan", cat: "B" },
  TE_CLIENT_census_id_median: { label: "Customer-history value pattern (typical)", cat: "C", sensitive: true },
  paid_plus_outstanding: { label: "Paid + remaining balance ($)", cat: "B" },
  TE_CLIENT_census_id_count: { label: "How often this customer appears", cat: "C", sensitive: true },
  total_outstanding_to_amt: { label: "Total outstanding as share of loan", cat: "B" },
  LOAN_REPAYMENT_outstanding_principal: { label: "Remaining principal ($)", cat: "B" },
  LOAN_APPLICATION_requested_amount: { label: "Requested loan size", cat: "A" },
  LOAN_REPAYMENT_total_amount_paid: { label: "Amount already repaid", cat: "B" },
  LOAN_REPAYMENT_amount_paid_to_fees_and_interest: { label: "Paid toward fees & interest", cat: "B" },
  CAT_LOAN_APPLICATION_loan_purpose: { label: "Loan purpose", cat: "E" },
  LOAN_REPAYMENT_outstanding_fees_and_interest_to_amt: { label: "Outstanding fees & interest (share)", cat: "B" },
  log1p_paid_plus_outstanding: { label: "Paid + remaining balance (scaled)", cat: "B" },
  TE_LOAN_REPAYMENT_payment_status__credit_score_bin_mean: { label: "History value by status × credit band", cat: "D", sensitive: true },
  TE_CLIENT_email_mean: { label: "Customer-history value (by contact id)", cat: "C", sensitive: true },
  amount_paid_plus_outstanding: { label: "Amount paid + remaining ($)", cat: "B" },
  loan_amount_x_rate: { label: "Loan size × interest rate", cat: "A" },
  total_outstanding: { label: "Total outstanding balance ($)", cat: "B" },
  LOAN_REPAYMENT_outstanding_fees_and_interest: { label: "Outstanding fees & interest ($)", cat: "B" },
  TE_LOAN_APPLICATION_loan_purpose_mean: { label: "History value by loan purpose", cat: "E" },
  LOAN_REPAYMENT_monthly_payment_owed: { label: "Monthly payment owed", cat: "A" },
  CLIENT_credit_score: { label: "Credit score", cat: "D", sensitive: true },
  CLIENT_monthly_expenses: { label: "Monthly expenses", cat: "D", sensitive: true },
};

/* Heuristic fallback for any feature not explicitly listed. */
function labelFor(feature) {
  if (FEATURE_LABELS[feature]) return FEATURE_LABELS[feature];
  const f = feature.toLowerCase();
  let cat = "E", sensitive = false, label = feature;
  if (/(race|sex|gender|nativity|marital|age|date_of_birth|children)/.test(f)) { cat = "F"; sensitive = true; }
  else if (/(credit_score|income|earnings|expenses|afford|property|employment|education)/.test(f)) { cat = "D"; sensitive = true; }
  else if (/(census_id|email|phone|ssn|social_security|passport|zipcode|latitude|longitude|city|county|state|client_id)/.test(f)) { cat = "C"; sensitive = true; }
  else if (/(outstanding|paid|repay|payment_status|amount_paid|balance)/.test(f)) cat = "B";
  else if (/(requested_amount|loan_amount|rate|fees|final_amount|offer)/.test(f)) cat = "A";
  // crude readable label
  label = feature.replace(/^TE_/, "history of ").replace(/^CAT_/, "").replace(/^FREQ_/, "frequency of ")
    .replace(/^log1p_/, "").replace(/_to_amt/, " / loan").replace(/_/g, " ");
  return { label, cat, sensitive };
}

if (typeof window !== "undefined") {
  window.CATEGORIES = CATEGORIES;
  window.labelFor = labelFor;
}
