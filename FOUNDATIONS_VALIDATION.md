# Foundations validation checkpoint

## Executed checks

- Backend: `python -m pytest -q` — **70 passed**, one Starlette/AnyIO deprecation warning. Local Python 3.12; CI configured for production Python 3.11 (remote result not yet verified).
- Frontend: `npm test -- --reporter=dot` — **145 passed** across 18 files. Existing React act/router warnings remain; no failures.
- Production frontend: `npm run build` — TypeScript and Vite build passed with `/ieas/` base retained.
- `git diff HEAD --check` — passed.

## Independent evidence

New tests cover triangular sampling argument order and analytical distribution mean/bounds, fixed-seed repeatability, global RNG isolation, invalid observation windows and API rejection, nonfinite layout/operation fields, duplicate and blank identifiers, and a deterministic single-station hand calculation.

Before the finite-input and identity fixes, the new regression run exposed eight nonfinite-input acceptance cases and two ID-collision cases. After the fixes, all pass. The deterministic reference was corrected during test authoring to match the documented engine timing: the first source arrival is after one interarrival interval, not at time zero.

## Limits

No UI source changes in this checkpoint, and no fresh browser/end-to-end UI validation. This is not certification of all algorithms, calibrated reliability, privacy of hosted infrastructure or real-factory predictive accuracy. Existing OEE/bottleneck approximations and server compute budgets remain open audit findings. Inventory Trust Center is still pending reconstruction/integration after unpublished files were pruned. Recovered published Inventory source is commit `501a1f85b5ee4e80cc08dbeb850358560cd5e2ca`.

No live deployment or merge is part of this checkpoint. The backend fixes require a later Render release. See IMPLEMENTATION_PLAN.md for ordered next stages and acceptance criteria.
