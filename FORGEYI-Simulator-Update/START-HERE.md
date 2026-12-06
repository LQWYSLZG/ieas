# FORGEYI simulator update for Codespaces

This ZIP contains the nine changed files at their actual repository paths, the simulator audit, and the release script.

Open the Codespace for **LQWYSLZG/ieas**. Drag the ZIP into the Codespaces Explorer next to `README.md`. Paste this one line in the terminal from the repository root:

```bash
runner=$(unzip -p FORGEYI-Simulator-Update.zip APPLY.sh) && bash -c "$runner" -- "$PWD/FORGEYI-Simulator-Update.zip"
```

The script fetches GitHub `main` and verifies the expected source. It copies the nine files into an isolated checkout, installs the pinned dependencies, and runs the backend, frontend, browser-workflow and build checks. It commits and pushes to GitHub `main` only after all checks pass. The temporary checkout is removed on exit. Your existing Codespace branch and files are left in place, and the uploaded ZIP stays outside the release commit.

This uses Python 3 with venv and Node.js 22 or 24. Node.js 24 matches the GitHub Pages workflow. GitHub write access and a branch that accepts a fast-forward push are required.

If the terminal prints **Published commit**, check that both GitHub Pages and Render deploy that commit. If the command stops, read its first error. A changed `main` requires a package verified against the new source. The script uses a normal fast-forward push and retains the ZIP for a retry.

`files/` contains the nine release files with their repository paths. There are zero repository deletions in this update.
