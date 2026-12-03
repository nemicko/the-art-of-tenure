#!/usr/bin/env node
// Quality Control: browser check of PR #28 (logo, loading screen, start screen).
//
// Usage (from the repository root, on the host):
//   node verification/pr/28/browser-check.mjs [--out <dir>] [--clone <dir>] [--keep]
//
// What it does:
//   1. Clones the head of PR #28 into a scratch folder (default $TMPDIR/qc-pr28-browser),
//      installs its dependencies and starts its game server in docker node:22-alpine
//      on a random local port (as the image does: client/version.json is written).
//   2. Opens the page in the system Chrome (playwright-core, headless) and checks:
//      LOADING  the loading screen shows first, with the mark and a bar that reaches 100 %;
//               a key shortens the show; the second visit in the session is short.
//      LOGO     the logo is visible on the start screen and the loading screen.
//      Type     the fonts Barlow Condensed 800 and VT323 are loaded (document.fonts)
//               and used by the logo.
//      View StartScreen: Alias form, then "Playing as", Start round, sound button
//               at the top right, version in the footer, the backdrop is drawn.
//      THREAT-RED  no red text, border or background on the start or loading screen.
//      SOUND-TOGGLE  the start screen button and the round button share the choice.
//      Enter opens a round; Back returns to the start screen.
//      No console error, page error, failed request or HTTP status >= 400.
//   3. Saves screenshots and result.json into --out (default $TMPDIR/qc-pr28-shots).
// playwright-core is a devDependency of the QC branch, not of PR #28, so this
// script runs on the host, not inside the clone of the pull request.
// Exit: 0 when every check passes, 1 otherwise, 2 on a setup error.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const clone = resolve(arg('--clone', join(process.env.TMPDIR ?? tmpdir(), 'qc-pr28-browser')));
const out = resolve(arg('--out', join(process.env.TMPDIR ?? tmpdir(), 'qc-pr28-shots')));
const keep = process.argv.includes('--keep');
const container = `qc-pr28-${process.pid}`;
mkdirSync(out, { recursive: true });

const sh = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed:\n${r.stderr || r.stdout}`);
  return r.stdout.trim();
};

// --- 1. the PR head in docker ---------------------------------------------------

function setup() {
  sh('git', ['-C', repo, 'fetch', '-q', 'origin', 'pull/28/head:refs/remotes/pr/28']);
  if (!existsSync(join(clone, '.git'))) sh('git', ['clone', '-q', '--no-hardlinks', '--no-checkout', repo, clone]);
  sh('git', ['-C', clone, 'fetch', '-q', repo, '+refs/remotes/pr/28:refs/qc/pr28']);
  sh('git', ['-C', clone, 'checkout', '-q', '--force', 'refs/qc/pr28']);
  const head = sh('git', ['-C', clone, 'rev-parse', '--short=12', 'HEAD']);
  // As the Dockerfile does: the version label reads client/version.json.
  writeFileSync(join(clone, 'client/version.json'), JSON.stringify({ version: `qc-pr28-${head}`, revision: head }) + '\n');
  const user = `${process.getuid()}:${process.getgid()}`;
  sh('docker', ['run', '--rm', '-u', user, '-e', 'HOME=/tmp', '-v', `${clone}:/app`, '-w', '/app', 'node:22-alpine', 'sh', '-c', 'npm ci --silent --no-audit --no-fund >/dev/null 2>&1 || npm install --silent --no-audit --no-fund']);
  sh('docker', ['run', '-d', '--rm', '--name', container, '-u', user, '-e', 'HOME=/tmp', '-e', 'PORT=8080', '-e', 'DB_PATH=/tmp/qc.sqlite', '-p', '127.0.0.1::8080', '-v', `${clone}:/app:ro`, '-w', '/app', 'node:22-alpine', 'node', '--experimental-sqlite', '--disable-warning=ExperimentalWarning', 'server/index.js']);
  const port = sh('docker', ['port', container, '8080/tcp']).split('\n')[0].split(':').pop();
  return { head, base: `http://127.0.0.1:${port}` };
}

async function waitFor(url, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${url} did not answer`);
}

function chromePath() {
  for (const p of [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (p && existsSync(p)) return p;
  }
  return undefined;
}

// --- 2. the checks ----------------------------------------------------------------

const results = [];
const check = (id, ok, detail = '') => {
  results.push({ id, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}${detail ? `  (${detail})` : ''}`);
};

function watch(page, label, problems) {
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`${label} console error: ${m.text()}`);
    if (m.type() === 'warning') problems.push(`${label} console warning: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`${label} page error: ${e.message}`));
  page.on('requestfailed', (r) => problems.push(`${label} request failed: ${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`${label} HTTP ${r.status()}: ${r.url()}`);
  });
}

/** Elements of a screen whose text, border or background colour is red (THREAT-RED). */
const redElements = (selector) =>
  // eslint-disable-next-line no-undef
  Array.from(document.querySelectorAll(`${selector}, ${selector} *`))
    .filter((el) => el.getClientRects().length)
    .flatMap((el) => {
      // eslint-disable-next-line no-undef
      const cs = getComputedStyle(el);
      return ['color', 'backgroundColor', 'borderTopColor', 'borderBottomColor', 'outlineColor']
        .map((p) => [p, cs[p]])
        .filter(([, v]) => {
          const m = v.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/);
          if (!m || (m[4] !== undefined && +m[4] < 0.1)) return false;
          const [r, g, b] = [+m[1] / 255, +m[2] / 255, +m[3] / 255];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const l = (max + min) / 2;
          const d = max - min;
          if (!d) return false;
          const s = d / (1 - Math.abs(2 * l - 1));
          let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
          h = (h * 60 + 360) % 360;
          return (h <= 20 || h >= 340) && s >= 0.4 && l >= 0.2 && l <= 0.8;
        })
        .map(([p, v]) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${el.className} ${p}=${v}`);
    });

async function bootTrace(page) {
  // Samples the loading screen every 30 ms until it is hidden: what it showed and when.
  return page.evaluate(
    () =>
      new Promise((done) => {
        const root = document.getElementById('boot-screen');
        const t0 = performance.now();
        const seen = { visibleAt: null, percents: [], alert: false, markLoaded: false, hiddenAt: null };
        const tick = () => {
          const shown = !root.hidden && getComputedStyle(root).display !== 'none';
          if (shown && seen.visibleAt === null) seen.visibleAt = performance.now() - t0;
          if (shown) {
            const p = root.querySelector('.boot-percent').textContent.trim();
            if (seen.percents.at(-1) !== p) seen.percents.push(p);
            if (root.querySelector('.boot-log li.alert')) seen.alert = true;
            const img = root.querySelector('.boot-mark');
            if (img.complete && img.naturalWidth > 0) seen.markLoaded = true;
          }
          if (seen.visibleAt !== null && !shown) {
            seen.hiddenAt = performance.now() - t0;
            return done(seen);
          }
          if (performance.now() - t0 > 30000) return done(seen);
          setTimeout(tick, 30);
        };
        tick();
      }),
  );
}

async function main() {
  let browser;
  const problems = [];
  try {
    const { head, base } = setup();
    console.log(`PR #28 head ${head} served at ${base} (container ${container})`);
    await waitFor(`${base}/api/health`);
    const executablePath = chromePath();
    browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : { channel: 'chrome' }) });

    // --- first visit of a session: the full loading show -----------------------
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    watch(page, 'desktop', problems);
    await page.goto(base, { waitUntil: 'commit' });
    await page.waitForSelector('#boot-screen:not([hidden])', { timeout: 5000 });
    const tracing = bootTrace(page);
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(out, '01-loading.png') });
    const trace = await tracing;
    check('LOADING: the loading screen shows first', trace.visibleAt !== null, `visible at ${Math.round(trace.visibleAt)} ms after commit`);
    check('LOGO/LOADING: the mark shows on the loading screen', trace.markLoaded);
    check('LOADING: the progress bar reaches 100 % before the start screen', trace.percents.at(-1) === '100 %', trace.percents.join(' > '));
    check('LOADING: the bar moves in steps (follows the loading)', trace.percents.length >= 3, `${trace.percents.length} distinct values`);
    check('LOADING: the show ends with "unauthorised human detected. Welcome, professor."', trace.alert);
    const fullShow = trace.hiddenAt - trace.visibleAt;
    check('LOADING: the full show of the first visit takes a moment', fullShow > 1500, `${Math.round(fullShow)} ms`);

    // --- start screen with the Alias form --------------------------------------
    await page.waitForSelector('#name-screen:not([hidden]) #name-form:not([hidden])', { timeout: 5000 });
    await page.waitForTimeout(700); // the fade-in of the start screen
    await page.screenshot({ path: join(out, '02-start-alias.png') });
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      const list = [...document.fonts].map((f) => ({ family: f.family.replace(/['"]/g, ''), weight: f.weight, status: f.status }));
      const used = (sel) => getComputedStyle(document.querySelector(sel)).fontFamily;
      return {
        list,
        barlow: document.fonts.check('800 64px "Barlow Condensed"'),
        vt323: document.fonts.check('24px "VT323"'),
        logoBig: used('.logo-big'),
        logoSmall: used('.logo-small'),
        button: used('#name-form button'),
      };
    });
    const loaded = (family) => fonts.list.some((f) => f.family === family && f.status === 'loaded');
    check('Style ServerRoom Type: Barlow Condensed 800 (title face) is loaded', loaded('Barlow Condensed') && fonts.barlow, JSON.stringify(fonts.list));
    check('Style ServerRoom Type: VT323 (label face) is loaded', loaded('VT323') && fonts.vt323);
    check('LOGO: "TENURE" is set in Barlow Condensed, "THE ART OF" in VT323', /^"?Barlow Condensed/.test(fonts.logoBig) && /^"?VT323/.test(fonts.logoSmall), `${fonts.logoBig} / ${fonts.logoSmall}`);
    const logoBox = await page.locator('#name-screen h1.logo').boundingBox();
    check('LOGO: the logo is visible on the start screen', logoBox && logoBox.width > 200 && logoBox.height > 60, JSON.stringify(logoBox));
    check('THREAT-RED: no red on the start screen (Alias form)', (await page.evaluate(redElements, '#name-screen')).length === 0, (await page.evaluate(redElements, '#name-screen')).join('; '));

    // A wrong Alias: the error shows, not in red.
    await page.fill('#player-name', 'x');
    await page.press('#player-name', 'Enter');
    await page.waitForFunction(() => document.getElementById('name-error').textContent.trim().length > 0, null, { timeout: 3000 });
    const reds = await page.evaluate(redElements, '#name-screen');
    check('THREAT-RED: the Alias error is not red', reds.length === 0, reds.join('; ') || (await page.textContent('#name-error')));
    await page.screenshot({ path: join(out, '03-start-alias-error.png') });

    const alias = `QC ${Date.now().toString(36).slice(-6)}`;
    await page.fill('#player-name', alias);
    await page.press('#player-name', 'Enter');
    await page.waitForSelector('#start-actions:not([hidden])', { timeout: 5000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(out, '04-start-screen.png') });

    // --- View StartScreen ------------------------------------------------------
    const view = await page.evaluate(() => {
      const box = (sel) => {
        const el = document.querySelector(sel);
        if (!el || !el.getClientRects().length) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, text: el.textContent.trim() };
      };
      const canvas = document.getElementById('start-backdrop');
      const c = canvas.getContext('2d');
      const data = c.getImageData(0, 0, canvas.width, canvas.height).data;
      const colours = new Set();
      for (let i = 0; i < data.length; i += 4 * 97) colours.add((data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4));
      return {
        W: innerWidth,
        H: innerHeight,
        who: box('.start-who'),
        run: box('#start-run'),
        press: box('.start-press'),
        sound: box('#start-sound'),
        version: box('#app-version'),
        premise: box('.tagline'),
        logo: box('h1.logo'),
        backdrop: { w: canvas.width, h: canvas.height, colours: colours.size },
        focus: document.activeElement?.id,
      };
    });
    check('View StartScreen: "Playing as <Alias>"', view.who?.text.includes(`Playing as ${alias}`), view.who?.text);
    check('View StartScreen: the start action "Start round" with Enter as its key', view.run?.text === 'Start round' && /press\s+Enter/.test(view.press?.text ?? ''));
    check('View StartScreen: the one-line premise under the logo', view.premise && view.premise.h < 60 && view.premise.y > view.logo.y, `${view.premise?.text} (${Math.round(view.premise?.h)} px high)`);
    check('View StartScreen Layout: the title block is centred above the start action', Math.abs(view.logo.x + view.logo.w / 2 - view.W / 2) < 40 && view.logo.y < view.run.y);
    check('View StartScreen Layout / SOUND-TOGGLE: the sound button stands at the top right', view.sound && view.sound.x + view.sound.w > view.W - 80 && view.sound.y < 80, JSON.stringify(view.sound));
    check('VERSION-PLACE: the version identifier in the footer', view.version && /Version qc-pr28-/.test(view.version.text) && view.version.y > view.H - 60, JSON.stringify(view.version));
    check('View StartScreen Display: a server room is drawn behind (backdrop canvas not empty)', view.backdrop.w > 100 && view.backdrop.colours > 20, `${view.backdrop.w}x${view.backdrop.h}, ${view.backdrop.colours} colours sampled`);
    check('THREAT-RED: no red on the start screen', (await page.evaluate(redElements, '#name-screen')).length === 0);

    // SOUND-TOGGLE: the start screen button and the round button share the choice.
    await page.click('#start-sound');
    const soundStart = await page.evaluate(() => [document.getElementById('start-sound').textContent, document.getElementById('start-sound').getAttribute('aria-pressed'), localStorage.getItem('tenure.sound')]);
    check('SOUND-TOGGLE: the start screen button switches sound off and shows it', soundStart.join('|') === 'Sound off|false|off', soundStart.join('|'));

    // Enter (focus on the page, not a button) opens a round.
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Enter');
    await page.waitForSelector('#round-screen:not([hidden])', { timeout: 5000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(out, '05-round.png') });
    const round = await page.evaluate(() => ({
      start: document.getElementById('name-screen').hidden,
      status: document.getElementById('round-status')?.textContent ?? '',
      sound: document.getElementById('sound-toggle').textContent,
    }));
    check('View StartScreen: Enter opens a round', round.start && !/Start failed/.test(round.status), round.status);
    check('SOUND-TOGGLE: the round shows the choice made on the start screen', round.sound === 'Sound off', round.sound);
    await page.click('#sound-toggle');
    await page.click('#round-back');
    await page.waitForSelector('#name-screen:not([hidden]) #start-actions:not([hidden])', { timeout: 5000 });
    const back = await page.evaluate(() => document.getElementById('start-sound').textContent);
    check('Back returns to the start screen, which shows the sound choice made in the round', back === 'Sound on', back);

    // The click on Start round opens a round as well.
    await page.click('#start-run');
    await page.waitForSelector('#round-screen:not([hidden])', { timeout: 5000 });
    check('View StartScreen: the Start round button opens a round', true);
    await page.click('#round-back');
    await page.waitForSelector('#name-screen:not([hidden])');

    // Second visit in the same session: the short show.
    const t0 = Date.now();
    await page.reload({ waitUntil: 'commit' });
    await page.waitForSelector('#name-screen:not([hidden]) #start-actions:not([hidden])', { timeout: 10000 });
    const quick = Date.now() - t0;
    check('LOADING: the full show plays once per browser session (reload is short)', quick < fullShow, `${quick} ms after reload vs ${Math.round(fullShow)} ms full show`);
    await ctx.close();

    // --- a new session: a key shortens the show, never the loading ----------------
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p2 = await ctx2.newPage();
    watch(p2, 'skip', problems);
    await p2.goto(base, { waitUntil: 'commit' });
    await p2.waitForSelector('#boot-screen:not([hidden])', { timeout: 5000 });
    const tracing2 = bootTrace(p2);
    await p2.waitForTimeout(150);
    await p2.keyboard.press('x');
    const trace2 = await tracing2;
    const skipShow = trace2.hiddenAt - trace2.visibleAt;
    const after = await p2.evaluate(async () => {
      const { assets } = await import('/src/assets.js');
      return { textures: assets.loaded, fonts: document.fonts.status };
    });
    check('LOADING: a key shortens the show', skipShow < fullShow * 0.7, `${Math.round(skipShow)} ms with a key vs ${Math.round(fullShow)} ms`);
    check('LOADING: ...but never skips the loading (bar at 100 %, textures and fonts loaded)', trace2.percents.at(-1) === '100 %' && after.textures && after.fonts === 'loaded', `${trace2.percents.join(' > ')}; ${JSON.stringify(after)}`);
    await ctx2.close();

    // --- a phone ---------------------------------------------------------------------
    const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const p3 = await ctx3.newPage();
    watch(p3, 'phone', problems);
    await p3.goto(`${base}/?nointro`);
    await p3.waitForSelector('#name-screen:not([hidden])', { timeout: 10000 });
    await p3.waitForTimeout(700);
    await p3.screenshot({ path: join(out, '06-start-phone.png') });
    const overflow = await p3.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check('phone 390 x 844: the start screen fits the width', overflow <= 0, `${overflow} px wider than the screen`);
    await ctx3.close();

    // --- logo.svg as a file (LOGO, Binding "the logo as a file") ---------------------------
    const ctx4 = await browser.newContext({ viewport: { width: 760, height: 520 } });
    const p4 = await ctx4.newPage();
    // A bare SVG or JSON page has no icon link, so Chrome asks for /favicon.ico (404): only page errors count here.
    p4.on('pageerror', (e) => problems.push(`logo page error: ${e.message}`));
    await p4.goto(`${base}/assets/logo/logo.svg`);
    await p4.waitForTimeout(500);
    await p4.screenshot({ path: join(out, '07-logo-svg-direct.png') });
    // An SVG shown through <img> (README, other pages) may not load the fonts it links;
    // compare it with the same SVG whose fonts are embedded (in an HTML page of the same origin).
    await p4.goto(`${base}/api/health`);
    const asImage = await p4.evaluate(async () => {
      const svg = await (await fetch('/assets/logo/logo.svg')).text();
      const dataUrl = async (path) => {
        const buf = await (await fetch(path)).arrayBuffer();
        let bin = '';
        new Uint8Array(buf).forEach((b) => (bin += String.fromCharCode(b)));
        return `data:font/woff2;base64,${btoa(bin)}`;
      };
      const embedded = svg
        .replace("url('../fonts/barlow-condensed-800-latin.woff2')", `url('${await dataUrl('/assets/fonts/barlow-condensed-800-latin.woff2')}')`)
        .replace("url('../fonts/vt323-latin.woff2')", `url('${await dataUrl('/assets/fonts/vt323-latin.woff2')}')`);
      const draw = (src) =>
        new Promise((ok, fail) => {
          const img = new Image();
          img.onload = () => {
            setTimeout(() => {
              try {
              const c = document.createElement('canvas');
              c.width = 720;
              c.height = 220;
              c.getContext('2d').drawImage(img, 0, 0);
              ok(c.getContext('2d').getImageData(0, 0, 720, 220).data);
              } catch (err) {
                fail(err);
              }
            }, 300);
          };
          img.onerror = fail;
          img.src = src;
        });
      const plain = await draw('/assets/logo/logo.svg');
      const withFonts = await draw(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(embedded)}`);
      let diff = 0;
      for (let i = 0; i < plain.length; i += 4) if (Math.abs(plain[i] - withFonts[i]) + Math.abs(plain[i + 1] - withFonts[i + 1]) + Math.abs(plain[i + 2] - withFonts[i + 2]) > 60) diff++;
      const page = document.createElement('div');
      page.innerHTML = `<img src="/assets/logo/logo.svg" style="background:#1b1d1f"><br><img src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(embedded)}" style="background:#1b1d1f">`;
      document.body.replaceChildren(page);
      return { differentPixels: diff, share: diff / (720 * 220) };
    });
    await p4.waitForTimeout(500);
    await p4.screenshot({ path: join(out, '08-logo-svg-as-img-vs-embedded.png'), fullPage: true });
    check('LOGO: logo.svg shown as an <img> renders with its own fonts', asImage.share < 0.01, `${(asImage.share * 100).toFixed(1)} % of the pixels differ from the same SVG with embedded fonts`);
    await ctx4.close();

    // --- console --------------------------------------------------------------------
    const uniq = [...new Set(problems)];
    check('no console error or warning, page error, failed request or HTTP status >= 400', uniq.length === 0, uniq.join(' | '));
    writeFileSync(join(out, 'result.json'), JSON.stringify({ head, base, results, problems: uniq }, null, 2));
  } finally {
    await browser?.close();
    if (!keep) spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} of ${results.length} browser checks passed; screenshots and result.json in ${out}`);
  return failed.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    spawnSync('docker', ['rm', '-f', container], { stdio: 'ignore' });
    process.exit(2);
  },
);
