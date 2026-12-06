# FORGEYI Factory Simulator GitHub update

This package targets `LQWYSLZG/ieas` at `aa4951bc863cc0dc7ace6231dd3559278792ab36`. The tested tree comes from local release commit `8a9e8a80aff016d967185f53a654c77eb797c292`.

It includes the line-specific recipes and routing fix, explicit staffing after time-study import, WIP and lead-time protection for Auto Optimization, and the Factory Simulator interface cleanup from private Site version 70. It contains 33 changed source and test files. The academic A–D code is outside this update.

## Apply through Codespaces

Open a clean Codespace on the repository's `main` branch. Upload `FORGEYI-Factory-Simulator-Routing-GitHub-Update.zip` next to the repository README. From the repository root, run this single command.

```bash
unzip -p FORGEYI-Factory-Simulator-Routing-GitHub-Update.zip APPLY.sh | bash -s -- "$PWD/FORGEYI-Factory-Simulator-Routing-GitHub-Update.zip"
```

The command verifies the base commit and archive checksums, creates the review branch, copies the files to their repository paths, and stages only the release files. It verifies the staged Git tree against the tested tree. It leaves the uploaded ZIP available for reference. If the base commit differs, preserve your files and compare the new `main` before proceeding.

## Review and release

1. Review the staged source with `git diff --cached`. Then commit and push the review branch.

   ```bash
   git commit -m "Fix Factory Simulator routing and protect production flow"
   git push -u origin forgeyi/factory-simulator-routing-release
   ```

2. Open a pull request into `main` and wait for the engineering checks. Merge when you are ready to release to GitHub Pages and the Render service.
3. Verify that `ieas-backend` on Render and GitHub Pages picked up the merged revision. Re-import both Three Line Overlap workbooks to regenerate the corrected routes and recipes, enter available workers, and rerun Auto Optimization.

See `VERIFICATION.md` for the demand test and `CHANGED-FILES.txt` for a complete file list. No repository deletions are part of the release.
