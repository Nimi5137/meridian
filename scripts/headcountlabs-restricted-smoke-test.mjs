#!/usr/bin/env node
/**
 * One-record, read-only Headcount Labs API smoke test.
 *
 * Uses only the documented GET /v1/jobs fields allowlist. It does not write to
 * Supabase, import jobs, call the change feed, or print/store job content.
 */
const API_BASE = "https://api.headcountlabs.com";
const MAX_FREE_RECORDS = 100_000;
const MINIMUM_HEADROOM = 2;
const SAFE_FIELDS = [
  "job_id",
  "currentness",
  "stale",
  "job_first_seen_at",
  "curated_at",
  "job_updated_at",
  "postings",
];
const FORBIDDEN_KEYS = new Set([
  "title",
  "employer_name",
  "description",
  "company",
  "company_id",
  "evidence",
  "source_data",
  "logo",
  "employer_logo",
]);

function appendSummary(lines) {
  const block = `${lines.join("\n")}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) {
    // GitHub Actions runner only; no response payload or job text is written.
    require("node:fs").appendFileSync(process.env.GITHUB_STEP_SUMMARY, block);
  }
  process.stdout.write(block);
}

function fail(message) {
  appendSummary([
    "### Headcount Labs restricted smoke test",
    "",
    `- Result: **BLOCKED** — ${message}`,
    "- Database writes: none",
    "- Job content logged or persisted: none",
  ]);
  process.exitCode = 1;
}

async function getJson(path, apiKey) {
  const response = await fetch(new URL(path, API_BASE), {
    method: "GET",
    headers: {
      accept: "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  const raw = await response.text();
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error(`API returned non-JSON response (HTTP ${response.status})`);
  }
  if (!response.ok) {
    const code = typeof body?.error?.code === "string" ? body.error.code : "unknown_api_error";
    throw new Error(`API returned HTTP ${response.status} (${code})`);
  }
  return body;
}

function findForbiddenKeys(value, path = "$", found = []) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => findForbiddenKeys(item, `${path}[${index}]`, found));
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key.toLowerCase())) found.push(`${path}.${key}`);
      findForbiddenKeys(child, `${path}.${key}`, found);
    }
  }
  return found;
}

function hasHttpsValue(field) {
  const value = field && typeof field === "object" ? field.value : null;
  if (typeof value !== "string") return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

async function main() {
  const apiKey = process.env.HEADCOUNTLABS_API_KEY?.trim();
  if (!apiKey) {
    fail("HEADCOUNTLABS_API_KEY is not available to this workflow; no API request was made.");
    return;
  }

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const nowIso = now.toISOString();

  // Read-only, no-record usage preflight. The account-wide allowance is shared
  // by keys, so check the whole account before spending at most one job record.
  const usageQuery = new URLSearchParams({ from: monthStart, to: nowIso });
  const usage = await getJson(`/v1/usage/analytics?${usageQuery.toString()}`, apiKey);
  if (!Array.isArray(usage.data)) throw new Error("Usage preflight returned an unexpected response; no job request was made.");

  let usedRecords = 0;
  for (const group of usage.data) {
    const count = group?.returned_records;
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error("Usage preflight did not provide a reliable returned-record total; no job request was made.");
    }
    usedRecords += count;
  }

  if (usedRecords >= MAX_FREE_RECORDS - MINIMUM_HEADROOM) {
    appendSummary([
      "### Headcount Labs restricted smoke test",
      "",
      "- Result: **SAFELY SKIPPED** — the account is too close to its 100,000-record free allowance.",
      `- Account records returned this UTC month before the test: ${usedRecords.toLocaleString("en-US")}`,
      "- Job-list request: not made",
      "- Database writes: none",
      "- Job content logged or persisted: none",
    ]);
    return;
  }

  const query = new URLSearchParams({
    currentness: "current",
    stale: "false",
    has_posting_url: "true",
    limit: "1",
    fields: SAFE_FIELDS.join(","),
  });
  const result = await getJson(`/v1/jobs?${query.toString()}`, apiKey);
  if (!Array.isArray(result.data)) throw new Error("Jobs endpoint returned an unexpected data envelope.");
  if (result.data.length > 1) throw new Error("Jobs endpoint exceeded the one-record request limit.");

  const forbidden = findForbiddenKeys(result.data);
  if (forbidden.length) {
    // Print paths only, never the values that arrived under those keys.
    throw new Error(`The API returned a restricted field despite the allowlist: ${forbidden.join(", ")}`);
  }

  const jobs = result.data;
  if (jobs.length === 1) {
    const job = jobs[0];
    if (typeof job.job_id !== "string" ||
        typeof job.currentness !== "string" ||
        typeof job.stale !== "boolean" ||
        !Array.isArray(job.postings)) {
      throw new Error("The returned record is missing expected safe fields.");
    }
    if (!SAFE_FIELDS.every((field) => Object.hasOwn(job, field))) {
      throw new Error("The API did not return every requested safe field.");
    }
    const hasListedPosting = job.postings.some((posting) =>
      posting?.posting_status === "listed" &&
      (hasHttpsValue(posting.posting_url) || hasHttpsValue(posting.application_url))
    );
    if (!hasListedPosting) throw new Error("The sample had no listed posting with a valid HTTPS URL.");
  }

  appendSummary([
    "### Headcount Labs restricted smoke test",
    "",
    "- Result: **PASS** — authenticated request completed using the documented field allowlist.",
    `- Jobs returned: ${jobs.length} (request limit: 1)`,
    `- Account records returned this UTC month before the test: ${usedRecords.toLocaleString("en-US")}`,
    `- Fields requested: ${SAFE_FIELDS.join(", ")}`,
    "- Restricted fields checked: title, employer_name, description, company, company_id, evidence and source_data — none returned.",
    "- Current listed posting with an HTTPS link: checked without printing the link.",
    "- Database writes / Staging imports: none",
    "- Raw job content logged, uploaded or persisted: none",
    "",
    jobs.length === 0
      ? "The API connection worked, but no matching current posting was returned for this sample."
      : "This confirms API access and the restricted response shape only; it does not yet test Meridian database ingestion or establish rights for excluded fields.",
  ]);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "Unexpected smoke-test failure";
  fail(message);
});
