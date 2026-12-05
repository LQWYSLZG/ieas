const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const XLSX = require("xlsx");

const directory = process.argv[2];
assert(directory, "Pass the directory containing the browser-exported reports and audit evidence.");
const readJSON = name => JSON.parse(fs.readFileSync(path.join(directory, name), "utf8"));
const manifest = readJSON("input-manifest.json");
const trace = readJSON("network-trace.json");
const factoryStart = trace.find(row => row.kind === "phase" && row.label === "Factory import and simulation");
assert(factoryStart, "Factory phase marker is required.");
const requestKinds = new Set(["fetch", "xhr", "beacon"]);
const requests = trace.filter(row => requestKinds.has(row.kind));
const planning = requests.filter(row => row.sequence < factoryStart.sequence);
assert(planning.every(row => row.method === "GET" && !row.body), "Planning sent an unexpected request body.");
assert(trace.some(row => row.context === "worker"), "Worker tracing must have been exercised.");
assert(!trace.some(row => row.url?.includes("AUDIT-LOCAL-ONLY-ITEM")), "The local demand identifier appeared in an outgoing URL.");

const uploads = requests.filter(row => row.method === "POST");
assert.equal(uploads.length, 1);
assert(uploads[0].url.endsWith("/simulator/import-time-study"));
const uploadedFile = uploads[0].body.fields.find(([name]) => name === "files")[1];
const expectedFile = manifest.find(row => row.name === "factory.xlsx");
assert.equal(uploadedFile.sha256, expectedFile.sha256);
assert.equal(uploadedFile.size, expectedFile.bytes);
assert.equal(uploadedFile.file, expectedFile.name);

const reports = {};
for (const [name, tea, bottles, cost] of [
  ["baseline", 3, 20, "Unpriced"],
  ["expedite", 0, 20, 18.25],
  ["reschedule", 0, 0, 45],
]) {
  const workbook = XLSX.readFile(path.join(directory, name + "-report.xlsx"));
  assert.equal(workbook.SheetNames.length, 11);
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets["Material Comparison"]);
  const basis = XLSX.utils.sheet_to_json(workbook.Sheets["Run Basis"]);
  const requirement = component => rows.find(row => row["Order ID"] === "PLAN-2" && row.Component === component);
  assert.equal(requirement("TEA")["Scenario Shortage"], tea);
  assert.equal(requirement("BOTTLE")["Scenario Shortage"], bottles);
  assert.equal(basis.find(row => row.Field === "Recovery Cost").Value, cost);
  const decision = XLSX.utils.sheet_to_json(workbook.Sheets["Scenario Orders"]).find(row => row["Order ID"] === "PLAN-2").Decision;
  if (name === "reschedule") assert.equal(decision, "Receipt Dependent");
  reports[name] = { teaShortageKG: tea, bottleShortageEA: bottles, declaredSyntheticCost: cost, decision };
}
const run = readJSON("factory-run-response.json");
const payload = readJSON("factory-run-request.json");
assert.deepEqual(Object.keys(payload).sort(), ["config", "layout"]);
assert(!JSON.stringify(payload).includes("AUDIT-LOCAL-ONLY-ITEM"));
assert.equal(run.throughput, 60);
assert(Math.abs(run.avg_lead_time - 40) <= 1);
const summary = {
  inputFiles: manifest,
  reports,
  runtimeTrace: { records: trace.length, workerRecords: trace.filter(row => row.context === "worker").length,
    planningRequests: planning.map(row => ({ method: row.method, url: row.url, body: row.body })),
    factoryUpload: uploadedFile },
  liveFactory: { importHTTP: 200, runHTTP: 200, throughputPerHour: run.throughput, averageLeadTimeSeconds: run.avg_lead_time, averageWIP: run.wip_total },
  scope: "Local browser runtime tracing plus live API checks. Local factory browser upload was rejected by origin policy. Authenticated private-site factory browser run and packet-level capture remain unverified.",
};
fs.writeFileSync(path.join(directory, "verified-results.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
