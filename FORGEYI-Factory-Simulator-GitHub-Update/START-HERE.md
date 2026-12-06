# FORGEYI Factory Simulator GitHub update

Repository `LQWYSLZG/ieas` · Baseline `a88517af0daf6cac74a67cefea1d332ef8465baf` · Verified candidate `41473ba0a659b17a421b1d47f61d71a2f3a1ae81`

The release contains 32 changed source and test files (31 modifications and one new regression test) under `files/`. No repository files need to be deleted. The Git tree after staging must equal `185233085494762419c34a4e79507ab7b05faaac`.

## Upload through Codespaces

Open a clean Codespace for `LQWYSLZG/ieas` and upload this ZIP next to the repository README. Run:

```bash
git fetch origin main
git switch --create forgeyi/factory-simulator-audit origin/main
runner=$(unzip -p FORGEYI-Factory-Simulator-GitHub-Update.zip APPLY.sh) &&
  bash -c "$runner" -- "$PWD/FORGEYI-Factory-Simulator-GitHub-Update.zip"
git diff --cached --stat
```

The script checks the baseline and ZIP checksums, stages only release files, and verifies the staged tree against the tested candidate. The ZIP stays out of the staged update. If the baseline differs or the script reports a conflict, stop and check the current branch and `git status` before proceeding.

After reviewing the staged files, commit and push the review branch:

```bash
git commit -m "Correct Factory Simulator optimization review and diagnostics"
git push -u origin forgeyi/factory-simulator-audit
```

Open a pull request into `main` and wait for the Engineering checks. Merging triggers GitHub Pages deployment. Check that the Render backend and Pages frontend both pick up the merged revision before replaying Auto-Optimize and Line Balance. The update changes both the backend API and frontend review workflow.

## Verification

The verified candidate passed 164 backend tests, 310 frontend tests, 26 UI workflows against the live test API, and a production frontend build. The separate Factory Simulator audit verification has the numerical checks and the remaining model boundaries.
