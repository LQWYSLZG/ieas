# Baseline checks · December 5, 2026

The artifacts tested were an untouched Git archive of private frontend commit `fbe14d24ed7a30c9ea05e620f6bf04d0847e7687` and the unmodified `backend/` directory from public reference `bfdc33ab4750f3128cec94c881a7591434c982df`. The frontend checkout contains its package.json at root. No source edit was included in these baselines.

| Check | Actual result |
| --- | --- |
| Frontend, `npm test` | 301 passed in 47 files, 9.17 seconds |
| Frontend, `npm run build` | TypeScript and Vite succeeded, Vite 7.05 seconds. Existing bundle-size advisory for chunks above 500 kB. |
| Backend, `python -m pytest -q` from backend | 70 passed in 1.34 seconds |
| POST /validate and /run, serial-canning.json | 200 / valid and 200 / 60.0 units per hour |
| POST /validate and /run, branch-canning.json | 200 / valid and 200 / 60.0 units per hour |
| POST /optimize, serial and branching layouts | Original API returned HTTP 200 and optimal for both, including the branching topology outside the upgraded model's scope. |

Tests ran on Linux x86_64, Python 3.12.16, Node 24.22.3, PuLP 2.8.0, CBC 2.10.3, SimPy 4.1.1, pytest 8.3.4. Installed the backend/requirements.txt pins in a temporary environment. The installer warned about an unrelated globally available sse-starlette dependency; the isolated backend test run completed. Frontend dependencies were the existing private preview install. No commercial solver license was used.

Both synthetic JSON fixtures are provided alongside this document. For the HTTP runs the horizon was 3,600 s, warmup 600 s, target 60 units/h, takt 60 s, fixed labor pool 4, seed 42. The original /optimize has its own fixed screening seed. The API prefix is /api/v1/operations-assistant/simulator.
