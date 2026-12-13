# Release checklist

Run it before asking for the go to merge into main and run a production build.
Run it twice: once in the working copy, then again in a fresh clone of the pushed
branch with `npm ci`, so nothing passes only because of something left on one
machine.

What a merge to main does, and doesn't:

- **Merging to main publishes the website at once** (`deploy-site.yml` runs on any
  push to main that touches the site pages).
- **Merging to main does not build or upload the app.** The app goes to Play only
  when Actions → *Build Android AAB* → *Run workflow* is run by hand with the
  track chosen. The versionCode is that run's number.

## Checked here

1. **Branch:** main merged in, nothing uncommitted, pushed.
   `git fetch origin main && git merge origin/main`
2. **Types:** `npx tsc -b`, no errors.
3. **Tests:** `npx vitest run`, all pass.
4. **Lint:** no new errors in the files this release changes. The repo has older
   errors, so count on main and on the branch for the same files and compare.
5. **Build the way CI does:**
   `VITE_APP_VERSION=1.0.N VITE_APP_BUILD=N npm run build -- --mode capacitor`
6. **Phone smoke test on the built app:** `npx vite preview --port 4173 --strictPort`,
   then `node scripts/release-smoke.mjs http://localhost:4173/` ends "all clear".
   (Set `PW_CHROMIUM` to a Chromium binary if the project's Playwright has no
   browser of its own installed.)
7. **Website** (`public/landing.html`, `privacy.html`, `datasafety.html`): no
   sideways scroll at 360 wide; every local link is a file the deploy copies.
8. **Nothing that shouldn't ship:** no keys, passwords, personal email addresses
   or model names in the diff or the commit messages.
9. **Privacy says the same everywhere:** `privacy.html`, `datasafety.html`, the
   front page and the Play data safety form agree on what leaves the device.

## Done by hand

10. **Play Console → App content → Data safety**, if what leaves the device
    changed. Submit it before the production build goes out.
11. **Build variables** (GitHub → Settings → Secrets and variables → Actions →
    Variables), for example `FUSE_ENDPOINT`. Empty means F.U.S.E. sends nothing.
12. **The go**, then: merge to main, and run *Build Android AAB* with the
    production track.

## Next build: run 65

Runs 61 to 64 were built from main on 12 and 13 December (64 to production)
before this branch was merged, so none of the work below is in them: the view
fix, the parkade levels, L-shaped and podium buildings, the F.U.S.E. privacy
line, and the browser viewer. Run 64 still had `FUSE_ENDPOINT` empty. The next
build from this branch is versionCode 65; the whole checklist is run again for it.

## Build 61, 12 December 2026 (not built from this branch: see above)

Branch `ccr-e6b64ed4-qhu4yo`. The last build was run 60 (production, from main,
10 December), so the next run is versionCode 61.

| Step | Pass 1 (working copy) | Pass 2 (fresh clone, `npm ci`) |
|---|---|---|
| 1 Branch | main merged in (3 nightly bench logs), clean, pushed | cloned from the pushed branch at aa09378, `npm ci` |
| 2 Types | clean | clean |
| 3 Tests | 1785 passed, 2 skipped | 1785 passed, 2 skipped |
| 4 Lint | one new error, from the typed-length fix (a ref set while rendering); fixed. Then none new | none new: 5 errors in the changed files, the same 5 as main; 22 errors and 2 warnings in the whole project, the same as main |
| 5 Build | 1.0.61 built | 1.0.61 built; the bundle carries 1.0.61 |
| 6 Smoke | all clear: L-shape over P1 to P4 shows P4 and Level 4; drawn box goes to Ground to 3rd floor; Draw walls opens the drawing bar | all clear, same six checks |
| 7 Website | 360 wide on all three pages; every local link deployed. The data safety table was 484 wide and is fixed | 360 wide on all three pages, no errors, no missing files |
| 8 Nothing that shouldn't ship | none found | same diff |
| 9 Privacy | F.U.S.E. wording on all three pages; the Play form is step 10 | F.U.S.E. on all three pages |
| 10 Data safety form | **to do by hand** | **to do by hand** |
| 11 `FUSE_ENDPOINT` | **empty in build 60**, so nothing has been sent yet. Set it before running 61 if F.U.S.E. is to send | **to do by hand** |

The hand-done steps (10 to 12) are left. Merging and running the build wait for the go.
