# Shared Data Integrity Checkpoint

## Scope

Browser-tab-only, in-memory workspace. No employee access, persistent database, new backend or collaboration capability. No stock transactions are posted. Private preview source only; no public GitHub updates.

Production Planning now opens Data Management. Materials & Lots moved into that app; the previous Inventory route redirects. Dataset IDs remain unchanged. Production workbooks and lot workbooks/CSV are imported through one multi-file control. One Excel file may contain both profiles. Imports parse in a worker and publish atomically only after all selected files validate. Invalid imports, cancellation, source changes, navigation and clearing cannot restore obsolete reads. Files omitted from an import stay available.

## Integrity contracts

| Concern | Current contract |
| --- | --- |
| Item identity | Exact IDs, including case. Near case/Unicode matches are flagged, never merged. Unrelated IDs remain distinct; genuinely missing supply remains a shortage. Correct aliases in the source files. |
| Multiple item roles | No exclusive finished/raw-material enum or app ownership restriction. The same ID can be a scheduled output, component and sellable item. Data ownership remains shared. |
| Summary versus lots | Summary is a control total, never added to lot supply. Overlap requires one summary row per exact item/location/unit, the same snapshot date and matching physical on-hand to 0.001 precision. Holds and reservations remain part of the physical control total. |
| Expected/actual supply | Netting uses released lot availability plus confirmed dated receipts. Planned manufacturing output and aggregate on-order balances are not additional sources. Simulations do not mutate balances. Receiving/consumption transaction tracking is outside this snapshot-analysis product. |
| Units and locations | Exact matches only, no implied transfer or conversion. If an item's only known supply has another location or unit, planning is blocked with an explanation. When exact supply exists, other units/sites remain excluded, as before. |
| Date basis | Shared snapshot and current source versions displayed; orders before snapshot remain excluded. Overlapping summaries require a Snapshot Date column. Missing/mismatched dates block cross-source planning. |
| QC | Uploaded lot snapshot is the authoritative QC input; only Released stock is eligible. QC source replacement withdraws dependent results. Quality Control still has no separate release workflow. |
| Expiry | Optional Expiry Required column: Yes by default. No is valid only with a blank Use By date; these lots are eligible after finite-expiry lots. Missing dates never imply non-expiring stock. |
| Stale results | InventorySelection watches source versions, including the stock control summary. Changes withdraw feasibility results and require another run; lot replacement requires explicit snapshot selection. |
| Aggregate replenishment | Overlapping summaries with mismatches, restricted or reserved lots block the aggregate replenishment/portfolio tools. Users are directed to lot-aware MRP; no unsafe availability is substituted. |
| Removal | Planning reset names and removes only production and lot datasets. Database Management confirms affected source files and downstream effects before removing an import. Clear All explicitly covers every app. Inventory's existing per-file reparsing remains intact. |

## Limits

No automatic item-alias resolution, density/pack conversion, physical transfer, quality approval or receiving transaction model. These are explicit exclusions, rather than inferred operations. All normalization must be verified in source files before import. Data checks establish internal consistency, not that uploaded balances or supplier promises are true. Expected receipts remain subject to arrival and QC release.

The app does not net finished-goods demand into a new production order automatically; its existing planning calculations use the explicit imported MPS. Lot-based netting already supplies cross-app material analysis. Further integrations must preserve these contracts.

## Verification

- Full frontend regression suite and production build.
- Added batch parsing and worker lifecycle tests, reconciliation tests, non-expiring lot validation and MRP eligibility tests, deletion scope and cross-source/QC invalidation tests.
- Existing generated conservation checks and demo baseline tests retained.
- Local browser: two-file import, HELP auto-close, rejected demand CSV preserving both valid imports, lot analysis navigation and baseline feasibility (3 KG tea / 20 EA bottle shortage).
- No factory API or backend changes. Existing authenticated factory browser verification remains a separate pending item; no Google login used for this checkpoint.
