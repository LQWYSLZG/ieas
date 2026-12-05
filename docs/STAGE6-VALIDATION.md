# Stage 6 Validation Checkpoint

This checkpoint starts from private-preview source commit d20b6bd907dae09f3614faea62a8f1617b7f75a8.
The engineering report identifies the revised calculation safeguards as IEAS feasibility 2.

## Verified fixes

- Production and lot imports now parse in cancellable local workers. Removing or replacing the affected dataset, Clear All, cancellation, or unmount prevents a late response from publishing.
- Material Requirements Planning and Feasibility Studio require an explicit inventory version. A replacement requires selection again. Dependent feasibility results and exports disappear when that inventory becomes invalid.
- Reload protection is active while the shared registry contains data. Clear All releases it. Each tab has its own workspace.
- Operational imports reject cached formula cells and excessively wide worksheets. Error messages identify the cell or worksheet and request verified values.
- Purchase totals beyond exact supported numeric precision are blocked instead of exported as usable quantities.
- API timeouts remain active while reading response bodies. Plain text HTTP failures retain their server detail.
- Escape closes the suite drawer and returns focus to its toggle. Tables have named keyboard-focusable scroll regions and column headers.
- Production tables keep readable column widths on narrow screens and use the Production theme.

## Automated evidence

The existing 215 tests passed before changes. The checkpoint passes 230 tests across 33 files, including the existing Inventory and Factory Simulator regression suites.
The production TypeScript/Vite build and git diff whitespace check pass.

Added tests cover worker completion, cancellation, unmount, source replacement, Clear All during file reading, parse failure preserving original data, explicit version selection, result invalidation, formula cells, worksheet dimensions, large aggregate precision, reload protection, drawer focus, plain text server errors, and response-body timeout.
A property test runs 100 generated decimal demand/reservation cases and checks conservation, repeatability, and source immutability.

## Browser evidence

A Chromium session exercised both real import workers with the synthetic Production and Lots examples.
The baseline tea shortage was 3 KG. Expediting TEA-PO-2 to 2026-12-07 reduced that shortage to zero while the 20 EA bottle shortage remained.
The engineering workbook downloaded successfully.
Removing the lot import withdrew analysis availability. Re-importing created a new selectable version.
Clear All emptied Database Management, and a subsequent reload remained empty.
A separate tab started with an empty production workspace.

A temporary 375-pixel iframe exercised the actual responsive breakpoint, imported production data, and opened the tool menu.
The document remained 375 pixels wide while the scheduled-order table scrolled within a 289-pixel region. Keyboard ArrowRight moved its scroll position by 40 pixels.
This is a browser viewport check. Physical touch devices and other browsers were not exercised.
The temporary test page is excluded from the release.

## Live simulation check

The deployed Render health endpoint returned HTTP 200 and status ok.
A synthetic deterministic line with one source, station and sink returned HTTP 200, throughput 60 units/hour, average lead time 40 seconds, and average WIP 0.7.
The source supplied 60 units/hour and the station had a 40-second cycle, no failures, no scrap, and no variability.
This is a live smoke test. Separately, the GitHub connector confirmed main at bfdc33ab4750f3128cec94c881a7591434c982df. Its backend tree a69d52345cce08f9120d0f8d1e7a64d38b2601e9 was fetched into an isolated checkout and tested with the repository's pinned dependencies. All 70 backend tests passed with one third-party anyio deprecation warning. The live server's deployed commit is not exposed by the health response. An actual server cold start was not reproduced. Timeout behavior is covered by local tests.

## Performance and privacy scope

A Node test on the development host evaluated 5,000 firm orders, 10,000 lots, and 50,000 component requirements in approximately 622 ms.
This measures the pure baseline analysis. It excludes workbook parsing, rendering, and export and is not a browser timing guarantee.
Imports run in workers and can be cancelled. Large analysis tables and Excel exports can still take time and memory on slower devices.

Source inspection found no dataset persistence via localStorage, sessionStorage, or IndexedDB, and no telemetry upload path in the new import/planning flow.
Workbook bytes travel to the local worker via postMessage. Inventory advanced engines can download third-party runtime libraries.
The suite sends a data-free simulation-server health GET on entry. Factory imports and runs send their inputs to the simulation server.
The browser-control environment did not expose a network capture API. A full packet capture audit remains unverified. The follow-up in NETWORK-DEMO-VALIDATION.md now records page/worker request tracing and matched factory payload checks.
Clear All removes in-memory datasets and dependent views. Downloaded reports, browser caches, and operating-system storage have separate lifecycles.

## Demonstration limits and follow-up

- Validate company-specific recipes, lot status, storage/opening rules, use-by policy, units, and as-of dates before a real pilot.
- Lot Use By is an inclusive supplied calendar date. Opened-container expiry, explicit QC-release timestamps, and supplier-specific receipt shelf life are not modeled.
- Confirmed receipts are conditional projected supply. They require actual arrival and QC release.
- Capacity is one daily pool per site, using a declared site time zone.
- Supplier terms currently select one supplier per component/site/unit. The roadmap's comparison of alternative suppliers remains a follow-up.
- Purchases use calendar lead days, minimum quantities, pack multiples, and declared capacity per delivery. Surplus from a suggested future purchase is not carried into later dates without a use-by basis.
- Recovery options currently cover confirmed receipt expediting and moving firm orders to existing confirmed slots. Approved ingredient substitution and quantity-adjustment scenarios remain follow-ups.
- The current fictional flavors are Original, Lemon and Peach. They exercise shared tea, distinct flavor inputs and packaging. The document's Strawberry/Lavender naming is illustrative; no formulation or performance claim is made about a real brand.
- Production inputs support 8 MB, 5,000 rows per worksheet, 64 columns, and 50,000 order-component combinations. Lot inputs support 5 MB, 10,000 rows per worksheet, and 64 columns.
- Operational inputs require verified values in place of formulas. Supported quantity precision is 0.001 units.
- B2B integrations remain an optional study after pilot requirements are confirmed.
