# Check Auto-Optimize in the IEAS repository

Use Node 24 and Python 3.11 or 3.12. From the repository root, with your Python virtual environment active, build the local review frontend and start the API.

```sh
python -m pip install -r backend/requirements.txt
(cd frontend && npm ci && npx --no-install vite build --config experiments/optimization_study/review.config.mjs)
python -m uvicorn --app-dir backend app.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000/experiments/optimization_study/review.html. The review launcher loads a synthetic canning line into the regular simulator. GitHub Pages uses the normal frontend build and opens the suite without a preloaded layout.

1. Set one shift, eight hours per shift, zero minutes of breaks and daily demand of 480. Takt should read 60 seconds.
2. Choose **Run Simulation**, **3 Optimize**, **Expand recommendations and Auto-Optimize to full screen**, then **Get Started with Settings**.
3. Keep the 85% utilization ceiling and listed precedence rules. Set **Seal** to **Free to move**. Leave Dose, Fill and Pack locked.
4. Choose **Run Auto-Optimize**. The proposal moves Seal from Filling to Packaging. Machines decrease from three to two. In the review, both layouts produced 60.0 units/hour. Discard keeps the original layout. Apply installs the proposal.
5. Run the regression suites with `(cd backend && python -m pytest -q)` and `(cd frontend && npm test && npm run build)`. The Pages build targets /ieas/. Its API base is set in frontend/.env.production. Render serves the Python API.

The model covers one fully automated serial line. Branching and mixed-resource layouts still use the simulation workflow and receive a scope message when optimization is requested. For the exact mathematics see MODEL_FORMULATION.md. For the benchmark see EXPERIMENT_RESULTS.md and experiments/optimization_study/README.md at the repository root.
