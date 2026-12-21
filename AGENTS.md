# Rutinitas-Hafiz — Strict Agent Workflow Rules

## Hard Gate: Plan + Diff Proposal Mode by Default
Whenever a task involves modifying, creating, deleting, or renaming any file (code, config, tests, assets, or docs), you MUST follow this two-phase workflow. Only skip to direct answers for pure read-only Q&A where no edits are requested.

### Phase 1 — Read & Verify Only (NO disk writes)
1. **Read relevant workspace files directly** before proposing changes:
   - `app/src/main/AndroidManifest.xml`
   - `app/src/main/java/com/rutinitas/hafiz/MainActivity.java`
   - `app/src/main/java/com/rutinitas/hafiz/bridge/RutinitasJsBridge.java`
   - `app/src/main/assetsSource/src/**`
   - `app/src/main/assetsSource/Rutinitas_test.js`
   - `app/src/main/assetsSource/esbuild.mjs`
2. **Read-only verification only:** You may run non-mutating baseline checks such as `git status`, `git diff`, or `cd app/src/main/assetsSource && node Rutinitas_test.js ../assets/Rutinitas.html` (against the existing bundle).
   - **Do NOT** run `node esbuild.mjs` in Phase 1 if it overwrites `app/src/main/assets/Rutinitas.html` on disk—ask first if you believe the existing bundle is stale.
   - **Do NOT** write, modify, format, create, or delete ANY file on disk during Phase 1, whether via file tools or terminal commands (`sed -i`, redirects, `tee`, `node -e` writes, etc.).
3. **Output for Phase 1:**
   1. Call out anything unclear, ambiguous, or missing **first** (do not guess or invent behavior/paths).
   2. List **every file** you propose to change and show **complete, exact `"Find"` / `"Replace with"` or unified diff blocks** for every change. Do not edit the compiled bundle (`app/src/main/assets/Rutinitas.html`) by hand—plan changes in `assetsSource/src/**` instead.
   3. **STOP and wait for my explicit confirmation** before editing any file on disk. Do not proceed on silence, implied intent, or partial approval.

### Phase 2 — Execute Confirmed Edits Only (AFTER explicit approval)
1. Apply **strictly and ONLY** the edits I confirmed—no drive-by refactors, formatting sweeps, extra comments, or unapproved fixes. If you discover a new issue while applying edits, stop and propose it as a new diff first.
2. Run verification from the repo root:
   - `cd app/src/main/assetsSource && node esbuild.mjs && node Rutinitas_test.js ../assets/Rutinitas.html`
   - `./gradlew compileDebugJavaWithR8` (or `./gradlew compileDebugSources` if `compileDebugJavaWithR8` is unavailable)
3. Report the **exact** verification command output (pass/fail counts and full error lines—do not summarize away failures).