/**
 * DemoMed Healthcare API — Patient Risk Scoring System
 * =====================================================
 * Fetches all patients with pagination + retry logic,
 * scores each patient, and outputs alert lists.
 *
 * Run:  node index.js
 */

const API_KEY = "ak_f1baf7bdf708672703787afa2f72884c7827be40daf14239";
const BASE_URL = "https://assessment.ksensetech.com/api";
const MAX_RETRIES = 5;
const RETRY_BASE_DELAY_MS = 1000;
const PAGE_SIZE = 20; // max allowed by API

// ─── Fetch helpers ─────────────────────────────────────────────

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch with exponential-backoff retry for 429 / 5xx errors.
 */
async function fetchWithRetry(url, retries = MAX_RETRIES) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "x-api-key": API_KEY },
      });

      if (res.ok) return await res.json();

      // Rate-limited or server error → retry
      if (res.status === 429 || res.status >= 500) {
        const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
        console.warn(
          `  ⚠ ${res.status} on attempt ${attempt}/${retries} — retrying in ${delay}ms…`
        );
        await sleep(delay);
        continue;
      }

      // Other error — fail fast
      throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    } catch (err) {
      if (attempt === retries) throw err;
      const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt - 1);
      console.warn(
        `  ⚠ Network error on attempt ${attempt}/${retries}: ${err.message} — retrying in ${delay}ms…`
      );
      await sleep(delay);
    }
  }
}

// ─── Pagination: fetch ALL patients ────────────────────────────

async function fetchAllPatients() {
  const allPatients = [];
  let page = 1;
  let totalPages = Infinity;

  while (page <= totalPages) {
    const url = `${BASE_URL}/patients?page=${page}&limit=${PAGE_SIZE}`;
    console.log(`Fetching page ${page}…`);

    const json = await fetchWithRetry(url);

    // Handle inconsistent response shapes
    const patients = json.data || json.patients || [];
    if (Array.isArray(patients)) {
      allPatients.push(...patients);
    }

    // Determine total pages from pagination metadata
    const pag = json.pagination || {};
    if (pag.totalPages) {
      totalPages = pag.totalPages;
    } else if (pag.total) {
      totalPages = Math.ceil(pag.total / PAGE_SIZE);
    }

    // Safety: if no patients returned, stop
    if (patients.length === 0) break;

    page++;
  }

  console.log(`\n✅ Fetched ${allPatients.length} patients across ${page - 1} pages.\n`);
  return allPatients;
}

// ─── Risk scoring ──────────────────────────────────────────────

/**
 * Parse blood pressure string → { systolic, diastolic } or null.
 */
function parseBP(bp) {
  if (bp == null || bp === "") return null;
  const str = String(bp).trim();
  if (!str.includes("/")) return null;

  const [sysStr, diaStr] = str.split("/");
  const systolic = Number(sysStr);
  const diastolic = Number(diaStr);

  if (isNaN(systolic) || isNaN(diastolic)) return null;
  if (sysStr.trim() === "" || diaStr.trim() === "") return null;

  return { systolic, diastolic };
}

/**
 * Blood pressure risk score.
 * If systolic and diastolic fall into different risk categories,
 * use the HIGHER risk stage.
 */
function scoreBP(bp) {
  const parsed = parseBP(bp);
  if (!parsed) return { score: 0, invalid: true };

  const { systolic, diastolic } = parsed;

  // Determine systolic stage
  let sysStage;
  if (systolic < 120) sysStage = 1;
  else if (systolic <= 129) sysStage = 2;
  else if (systolic <= 139) sysStage = 3;
  else sysStage = 4;

  // Determine diastolic stage
  let diaStage;
  if (diastolic < 80) diaStage = 1;
  else if (diastolic <= 89) diaStage = 3;
  else diaStage = 4;

  // But we need to re-evaluate the combined rules:
  // Normal: systolic <120 AND diastolic <80 → 1
  // Elevated: systolic 120-129 AND diastolic <80 → 2
  // Stage 1: systolic 130-139 OR diastolic 80-89 → 3
  // Stage 2: systolic ≥140 OR diastolic ≥90 → 4
  //
  // "use the higher risk stage" when they differ.
  const score = Math.max(sysStage, diaStage);
  return { score, invalid: false };
}

/**
 * Temperature risk score.
 */
function scoreTemp(temp) {
  if (temp == null || temp === "") return { score: 0, invalid: true };
  const val = Number(temp);
  if (isNaN(val)) return { score: 0, invalid: true };

  if (val <= 99.5) return { score: 0, invalid: false };
  if (val <= 100.9) return { score: 1, invalid: false };
  return { score: 2, invalid: false }; // >= 101.0
}

/**
 * Age risk score.
 */
function scoreAge(age) {
  if (age == null || age === "") return { score: 0, invalid: true };
  const val = Number(age);
  if (isNaN(val)) return { score: 0, invalid: true };

  if (val < 40) return { score: 1, invalid: false };
  if (val <= 65) return { score: 1, invalid: false };
  return { score: 2, invalid: false }; // > 65
}

/**
 * Check if temperature qualifies as fever (>= 99.6°F).
 */
function hasFever(temp) {
  if (temp == null || temp === "") return false;
  const val = Number(temp);
  if (isNaN(val)) return false;
  return val >= 99.6;
}

// ─── Main ──────────────────────────────────────────────────────

async function main() {
  // 1. Fetch all patients
  const patients = await fetchAllPatients();

  // 2. Score each patient
  const highRiskPatients = [];
  const feverPatients = [];
  const dataQualityIssues = [];

  const scoredPatients = [];

  for (const p of patients) {
    const id = p.patient_id || p.id || "UNKNOWN";

    const bp = scoreBP(p.blood_pressure);
    const temp = scoreTemp(p.temperature);
    const age = scoreAge(p.age);

    const totalScore = bp.score + temp.score + age.score;
    const hasDataIssue = bp.invalid || temp.invalid || age.invalid;

    scoredPatients.push({
      id,
      bp: bp.score,
      temp: temp.score,
      age: age.score,
      total: totalScore,
      dataIssue: hasDataIssue,
      fever: hasFever(p.temperature),
      raw: {
        bp: p.blood_pressure,
        temp: p.temperature,
        age: p.age,
      },
    });

    if (totalScore >= 4) highRiskPatients.push(id);
    if (hasFever(p.temperature)) feverPatients.push(id);
    if (hasDataIssue) dataQualityIssues.push(id);
  }

  // 3. Print detailed breakdown
  console.log("═══════════════════════════════════════════════════════════");
  console.log("  PATIENT RISK SCORING BREAKDOWN");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(
    "ID".padEnd(12) +
    "BP_raw".padEnd(14) +
    "BP".padEnd(5) +
    "Temp_raw".padEnd(12) +
    "Tmp".padEnd(5) +
    "Age_raw".padEnd(10) +
    "Age".padEnd(5) +
    "TOTAL".padEnd(7) +
    "Flags"
  );
  console.log("─".repeat(80));

  for (const s of scoredPatients) {
    const flags = [];
    if (s.total >= 4) flags.push("HIGH-RISK");
    if (s.fever) flags.push("FEVER");
    if (s.dataIssue) flags.push("DATA-ISSUE");

    console.log(
      String(s.id).padEnd(12) +
      String(s.raw.bp ?? "null").padEnd(14) +
      String(s.bp).padEnd(5) +
      String(s.raw.temp ?? "null").padEnd(12) +
      String(s.temp).padEnd(5) +
      String(s.raw.age ?? "null").padEnd(10) +
      String(s.age).padEnd(5) +
      String(s.total).padEnd(7) +
      flags.join(", ")
    );
  }

  // 4. Print alert lists
  console.log("\n═══════════════════════════════════════════════════════════");
  console.log("  ALERT LISTS");
  console.log("═══════════════════════════════════════════════════════════");

  console.log(`\n🔴 High-Risk Patients (score ≥ 4): ${highRiskPatients.length}`);
  console.log(JSON.stringify(highRiskPatients));

  console.log(`\n🌡  Fever Patients (temp ≥ 99.6°F): ${feverPatients.length}`);
  console.log(JSON.stringify(feverPatients));

  console.log(`\n⚠  Data Quality Issues: ${dataQualityIssues.length}`);
  console.log(JSON.stringify(dataQualityIssues));

  // 5. Output submission-ready JSON
  const submission = {
    high_risk_patients: highRiskPatients,
    fever_patients: feverPatients,
    data_quality_issues: dataQualityIssues,
  };

  console.log("\n═══════════════════════════════════════════════════════════");
  console.log("  SUBMISSION PAYLOAD (copy this)");
  console.log("═══════════════════════════════════════════════════════════");
  console.log(JSON.stringify(submission, null, 2));

  return submission;
}

main().catch(console.error);
