# Release checklist

Run it before asking for the go to merge into main and run a production build.
Run it twice: once in the working copy, then again in a fresh clone of the pushed
branch with `npm ci`, so nothing passes only because of something left on one
machine.

What a merge to main does, and doesn't:

- **Merging to main publishes the website only while GitHub Pages is on.**
  `deploy-site.yml` runs on a push to main that touches the site pages (and,
  with the viewer, `src/**`). On 14 December 2026 GitHub reports Pages is OFF
  for this repository (`has_pages: false`): every deploy since 10 September has
  failed with "Ensure GitHub Pages has been enabled", and the last good one
  (6 September) went to mitchelllorin.github.io/ThePrints3D/. Turn it on first:
  GitHub → ThePrints3D → Settings → Pages → Source: **GitHub Actions**, custom
  domain theprints3d.com. Then check the *Deploy marketing site* run went green.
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

## The viewer on main, 15 December 2026: next Play run 79

Mitchell's go (15 December) for the browser link alone. Main had moved to
`98d5919` (PR #123, built as run 78), so the viewer commit was fitted onto it
again and checked twice there, then pushed to main as `a07b1e2`. Nothing else
from this branch went in. Two changes from the build 68 plan:

- The website is not this repository. theprints3d.com is ThePrints3D---Site
  (Next.js static export, uploaded to Cloudflare Pages from the laptop; no
  Cloudflare build runs on push). The viewer is in that repository at
  `public/view/` (`4121700`), and the GitHub Pages change was dropped from the
  app commit. It is live once the site is uploaded again.
- The link now also carries main's newer framing settings (outside and inside
  wall types) and the trim and flashing layers.

| Step | Pass 1 | Pass 2 (fresh clones, `npm ci`) |
|---|---|---|
| Types | clean | clean |
| Tests | 191 files, 2119 passed, 2 skipped | the same |
| Lint | changed app files clean; site lint clean with `public/view/**` left out | the same |
| Build | app `--mode capacitor` 1.0.79 / 79; viewer 2.2 MB; site export has `out/view/` | the same; the fresh viewer build is byte-identical to the site's copy |
| Phone | describe an apartment over 2 parkade levels, Share: picture + job file + a 9,600-character link; drawn building shares a link; the link opens in the site export's /view at 360x640, P2 to floor 5; P1 isolates; a damaged link says so | all clear |
| Site pages | /view 360 wide, no errors | Contact is 385 wide at 360 (the "Get the app" card, from site PR #7): not this change, reported |

Held: the Play upload. Run 79 (if no other run starts first), production
track, is main `a07b1e2`: run 78's app plus the browser link in Share. Only
after /view has been opened on a phone and a second go.

## Build 68, 14 December 2026: the browser viewer, on top of main (superseded)

Runs 61 to 67 were all built from main; 67 is main at `925536d` (PR #100). Main
and this branch each built parkade levels and L-shaped buildings their own way
since they split (main, PR #95: parkade levels below grade, -1 to -3 under a
podium at level 0; this branch: levels numbered up from the deepest parkade),
so the branch cannot go to main as it is. Build 68 is main plus ONE commit: the
browser viewer and the link in Share (`7aaa2b3` "Open a shared building in any
browser, no app needed", this branch's `1a49a81` with the short described-
building link left out, since main has no described spec to send). Everything
else on this branch waits for the two parkade layouts to be brought together:
the view fix, typed wall lengths, building options, hoistway and roof stair,
electrical rooms, balconies, P4, the F.U.S.E. privacy line, the website copy.

What 68 adds: Share puts "See it in 3D in your browser, no app needed: <link>"
in the message when the building fits in 30,000 characters (a four-storey
apartment over two parkade levels is about 10,900; a six-storey L with 24
suites a floor is about 36,800 and goes without the link, file and picture as
before). The link opens theprints3d.com/view/, so **the site has to be live
with /view before 68 goes out**, or every link in it goes nowhere.

| Step | Pass 1 (working copy) | Pass 2 (fresh clone, `npm ci`) |
|---|---|---|
| 1 Branch | main `925536d` + `7aaa2b3`, nothing uncommitted | cloned at `7aaa2b3` |
| 2 Types | `tsc -b` clean | clean |
| 3 Tests | 153 files, 1805 passed, 2 skipped | the same |
| 4 Lint | every changed source file clean (share link, share, the viewer, its config, two tests) | (same files) |
| 5 Build | `--mode capacitor`, 1.0.68 / 68, built; `build:view` 2.1 MB | both built |
| 6 Phone | main's own smoke (main's level names, no Building options): describe an apartment over 2 parkade levels (P2 and floor 4 on the bar), tap Share: picture + job file + a 10,900-character link; a drawn building shares a link too; that link opened in the viewer at 360x640 shows P2 to floor 5. All clear | all clear |
| 7 Website | pages unchanged; the viewer 360 wide, a damaged link says "did not come through whole" | the same |
| 8 Nothing that shouldn't ship | no keys, emails or passwords in the diff | (same commit) |
| 9 Privacy | nothing new leaves the device: the building rides after the #, which the browser never sends | (same) |
| 10 Data safety | no change needed | |
| 11 Variables | `FUSE_ENDPOINT` unchanged | |
| 12 The go | **waiting**: Pages on, push `7aaa2b3` to main, deploy green, /view opens on a phone, then *Build Android AAB* run 68 to production | |

The branch's `scripts/release-smoke.mjs` fails three checks on main for the
reason above (it looks for P4, "Level 4" and Building options, which are this
branch's); the build 68 run used a copy adapted to main.

## Run 65 (not built: see build 68)

Runs 65 to 67 were built from main instead, so this never happened. Kept for
the record.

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
