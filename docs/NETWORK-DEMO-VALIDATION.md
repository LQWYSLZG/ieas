# Network And Demonstration Follow-up

Source baseline 9c887f600ca5f860175455104e1f4a293b2e168e.

## Runtime Request Review

A temporary local bootstrap recorded fetch, XMLHttpRequest, sendBeacon, WebSocket sends, parser-worker requests and resource observations before application startup.
The bootstrap's local DOM panel held the evidence in memory. Headers and cookies were excluded.
The two parser worker types completed imports under the tracer. Their resource observations confirmed the worker portion was exercised.

The final trace contains 161 observations, including 21 from workers.
During demand/lot/production imports, basic Inventory & Demand analysis, both recovery scenarios and Excel exports, one fetch/XHR/beacon invocation occurred.
It was a GET to https://ieas-backend.onrender.com/api/v1/health with no body.
The tagged demand item did not appear in any outgoing URL.

A later factory import attempted a POST to the simulation import endpoint.
Its multipart body contained factory.xlsx and use_row_order=false.
The file's SHA-256 exactly matched the synthetic input manifest.

## Environment Boundary

The live server rejected an OPTIONS preflight from http://127.0.0.1:4173 with HTTP 400 and Disallowed CORS origin.
An OPTIONS preflight from the existing private preview origin returned HTTP 200 and the matching Access-Control-Allow-Origin.
The local browser's factory upload failed and preserved the empty canvas.
The private preview required a new ChatGPT sign-in in the test browser, so a successful authenticated factory browser run is not established by this review.

Using the matching synthetic workbook, separate live API requests returned HTTP 200 for import and simulation.
The resulting run measured 60 units/hour, 39.9 seconds average lead time and average WIP 0.7.
The saved run request includes only the synthetic layout and configuration.

This review validates the observed application request paths. Packet-level capture, browser extension traffic and optional Python analysis workflows remain outside its evidence.

## Complete Planning Example

The synthetic Lots example now includes a confirmed 24 EA bottle receipt due on 2026-12-08.
This makes the existing next-day booking a complete material recovery example.
Baseline behavior is preserved.

| Case | PLAN-2 tea shortage | PLAN-2 bottle shortage | Decision |
| --- | --- | --- | --- |
| Baseline | 3 KG | 20 EA | Material Shortage |
| Expedite TEA-PO-2 to 2026-12-07 | 0 KG | 20 EA | Material Shortage |
| Move PLAN-2 to DEMO-08 | 0 KG | 0 EA | Receipt Dependent |

Browser-exported workbooks were reopened with SheetJS and verified.
Each report contains eleven worksheets, versioned input provenance and the expected shortage values.
The synthetic incremental estimates 18.25 USD and 45 USD were preserved in the respective reports.
Both are declared demonstration assumptions.

The workflow was repeated after removing the tracer and the local environment override.
The clean application again returned Receipt Dependent for the moved order.
Screenshot evidence is in demo-results.jpg.

## Repeatable Checks

- node --check scripts/network-audit.js
- node scripts/verify-demo-reports.cjs /path/to/unzipped-demo-kit
- npm test
- npm run build

The updated frontend suite passes 231 tests across 33 files.
No backend source changed. The prior 70 backend regression tests remain the baseline, supplemented by the live import and run checks here.

scripts/network-audit.js is a local QA helper. It is not loaded by index.html or copied into public assets in the release.
Its Worker bootstrap queues initial messages while loading parser code.
The development-only origin override and temporary public copy were removed.
