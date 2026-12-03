# QC tests for PR #28: logo, loading screen and start screen

Pull request #28 (`game-design/logo-start-screen`, Game Design) adds a logo, a
loading screen and a new start screen. Its intent change moved to PR #32
(`game-design/G1-gameplay-logo`). Both were merged into `main` on 2026-12-03
(`c1da649`), so these tests now work as acceptance checks on `main`.

The tests check the requirements of `tenure.gameplay`: LOGO, LOADING (should),
View StartScreen (Display, Layout, Bindings), VERSION-PLACE, SOUND-TOGGLE,
THREAT-RED, CONTROLS-LEGEND and LOOK. They also check Style ServerRoom
(Palette, Type, Shape, Mark) of the root intent `tenure`.

## Files

| File | What it checks |
|---|---|
| `support.js` | Helpers: colour parsing, red detection, WOFF2 table decompression, `index.html` sections |
| `assets.test.js` | Bound and referenced files exist. The fonts are WOFF2 of the named family (name table) with OFL 1.1 license files. The SVGs are well formed, with no script, event handler or external reference. The favicon is the mark. `banner.png` is 2560 × 800. The backdrop sprites have texture files. The loading screen elements are present. |
| `look.test.js` | THREAT-RED: no red in the new CSS, JS, SVGs or screens. Palette tokens follow Style ServerRoom. Mark and LOGO structure, faces and colours. LOADING: real loading, skipping, once per session. StartScreen texts, Enter, sound button, layout and version. Shape: square corners, no glow. Type: buttons in the label face. Kept ids, CONTROLS-LEGEND, `?run`/`?demo`, English text. |
| `serve.test.js` | Starts `server/app.js` on a random port with an in-memory database. Each new asset returns 200 with the right content type and the bytes of the repository. The Dockerfile copies `client/` and `.dockerignore` does not drop it. |
| `browser-check.mjs` | Host-side browser check (playwright-core with the system Chrome). It runs the PR head in docker `node:22-alpine`. |

## Running

```sh
verification/pr/run.sh 28          # QC tests + npm test against the PR head
verification/pr/run.sh 28 --base   # the same against origin/main
node verification/pr/28/browser-check.mjs [--clone <dir>] [--out <dir>] [--keep]
```

`browser-check.mjs` needs git, docker and Chrome (`/usr/bin/google-chrome` or
`CHROME_PATH`). It uses `playwright-core` from the QC branch, because PR #28 has
no such dependency. It writes screenshots `01-loading.png` … `08-logo-svg-as-img-vs-embedded.png`
and `result.json` into `--out`.

`run.sh` copies this folder into `test/` of the clone. `npm test` of the clone
therefore also runs the QC tests, and a failing QC test shows there as well.
On a host where `$TMPDIR` is a tmpfs, `run.sh` fails at `git clone --local`
("invalid cross-device link"). Set `TMPDIR` to a folder on the repository's
file system. The files that docker writes as root under `$TMPDIR` must then be
removed with docker.

## Findings (2026-12-03, PR head `8a03a12`, `main` `c1da649`)

1. **Style ServerRoom Type** (Game Design). The "Start round" button
   (`.start-main` in `client/start.css`) is set in the title face. Type gives
   the label face (pixel monospace) to buttons. `look.test.js`:
   "Style ServerRoom Type: buttons are in the label face".
2. **LOGO, binding `client/assets/logo/logo.svg` "the logo as a file"** (Game
   Design). Shown as an image (`<img>`, README, other pages), the SVG cannot
   load the fonts it links. "TENURE" and "THE ART OF" then render in fallback
   faces and the word is cut off at the right edge. 23 % of the pixels differ
   from the same SVG with embedded fonts. `browser-check.mjs`, screenshot 08.
   Fix: embed the fonts as data URLs or convert the text to paths.

Open questions for Game Design (not tested as failures):

- LOGO says "… over "TENURE" in the title face, in ink". Both the logo on the
  page and `logo.svg` set "THE ART OF" in signal amber. Does "in ink" cover the
  whole wordmark or only "TENURE"?
- At 390 px width the premise wraps to two lines. Does "one-line premise" in
  View StartScreen mean one line on screen?
- Should the gate `name-entry` of `tenure.verification` also cover the new
  start screen? PR #28 asks Quality Control this.
