/**
 * Submit assessment results to the DemoMed API.
 *
 * Usage:
 *   1. Run `node index.js` first to get the alert lists.
 *   2. Paste the arrays below.
 *   3. Run `node submit.js`
 *
 * You have 3 attempts.
 */

const API_KEY = "ak_f1baf7bdf708672703787afa2f72884c7827be40daf14239";
const SUBMIT_URL = "https://assessment.ksensetech.com/api/submit-assessment";

// ──────────────────────────────────────────────────────────
// PASTE YOUR RESULTS HERE (output from index.js)
// ──────────────────────────────────────────────────────────
const submission = {
  high_risk_patients: [
    "DEMO001","DEMO002","DEMO006","DEMO007","DEMO008","DEMO009","DEMO010",
    "DEMO012","DEMO016","DEMO017","DEMO019","DEMO020","DEMO021","DEMO022",
    "DEMO027","DEMO028","DEMO029","DEMO031","DEMO032","DEMO033","DEMO034",
    "DEMO035","DEMO037","DEMO038","DEMO039","DEMO040","DEMO041","DEMO043",
    "DEMO045","DEMO047","DEMO048"
  ],
  fever_patients: [
    "DEMO005","DEMO008","DEMO009","DEMO012","DEMO021","DEMO023","DEMO037",
    "DEMO038","DEMO047"
  ],
  data_quality_issues: [
    "DEMO004","DEMO005","DEMO007","DEMO023","DEMO024","DEMO035","DEMO036",
    "DEMO043"
  ],
};

async function submit() {
  console.log("Submitting assessment…\n");
  console.log("Payload:", JSON.stringify(submission, null, 2), "\n");

  const res = await fetch(SUBMIT_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
    },
    body: JSON.stringify(submission),
  });

  const data = await res.json();
  console.log("Response:", JSON.stringify(data, null, 2));
}

submit().catch(console.error);
