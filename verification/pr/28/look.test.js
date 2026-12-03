// QC acceptance tests for PR #28: the logo, the loading screen and the start
// screen as the intents state them, read from the source.
// Requirements: tenure.gameplay LOGO, LOADING, VERSION-PLACE, SOUND-TOGGLE,
// THREAT-RED, LOOK, View StartScreen; tenure Style ServerRoom.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RED_WORDS, colours, hsl, isRed, read, section } from './support.js';

const html = read('client/index.html');
const css = read('client/start.css');
const js = read('client/src/startScreen.js');
const main = read('client/src/main.js');
const logoSvg = read('client/assets/logo/logo.svg');
const markSvg = read('client/assets/logo/mark.svg');
const start = section(html, 'name-screen');
const boot = section(html, 'boot-screen');

const token = (name) => {
  const m = css.match(new RegExp(`--sr-${name}:\\s*([^;]+);`));
  return m ? m[1].trim() : null;
};
const rgb = (hex) => colours(hex)[0];
const stripCss = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (selector) => {
  const i = stripCss(css).indexOf(`${selector} {`);
  return i < 0 ? '' : stripCss(css).slice(i, stripCss(css).indexOf('}', i));
};

// --- THREAT-RED --------------------------------------------------------------

test('THREAT-RED: no red in start.css, startScreen.js, the logo, the mark or the new screens of index.html', () => {
  const sources = {
    'client/start.css': stripCss(css),
    'client/src/startScreen.js': js,
    'client/assets/logo/logo.svg': logoSvg,
    'client/assets/logo/mark.svg': markSvg,
    'index.html#name-screen': start,
    'index.html#boot-screen': boot,
  };
  const found = [];
  for (const [name, text] of Object.entries(sources)) {
    for (const c of colours(text)) if (isRed(c)) found.push(`${name}: ${c.text}`);
    const word = text.match(RED_WORDS);
    if (word) found.push(`${name}: keyword ${word[0]}`);
  }
  assert.deepEqual(found, []);
});

test('THREAT-RED: errors of the Alias form on the start screen are not red', () => {
  const error = rule('.start .error');
  assert.ok(error, 'start.css styles .start .error');
  const c = colours(error.replace(/var\(--sr-(\w+)\)/g, (_, n) => token(n) ?? ''));
  assert.ok(c.length > 0, 'the error has a colour of its own');
  for (const x of c) assert.ok(!isRed(x), `${x.text} is red`);
});

// --- Style ServerRoom: Palette ------------------------------------------------

test('Style ServerRoom Palette: the colour tokens of start.css are the named colours of the style', () => {
  const near = (hex, check, what) => {
    assert.ok(hex, `token for ${what}`);
    assert.ok(check(hsl(rgb(hex))), `${hex} is ${what}`);
  };
  near(token('page'), ({ l, s }) => l < 0.15 && s < 0.25, 'page: near-black charcoal');
  near(token('ink'), ({ l, s }) => l > 0.85 && s < 0.4, 'ink: off-white');
  near(token('signal'), ({ h, s }) => h >= 35 && h <= 52 && s > 0.6, 'signal: amber yellow');
  near(token('faculty'), ({ h }) => h >= 18 && h <= 40, 'faculty: warm orange');
  near(token('machine'), ({ h }) => h >= 170 && h <= 200, 'machine: cyan');
  near(token('teal'), ({ h }) => h >= 170 && h <= 200, 'machine: teal');
});

test('Style ServerRoom Palette: the backdrop draws the faculty warm and the machines cold (THREAT-RED)', () => {
  const C = Object.fromEntries([...js.matchAll(/^\s+(\w+): '(#[0-9a-f]{6})',$/gim)].map((m) => [m[1], m[2]]));
  assert.ok(hsl(rgb(C.faculty)).h >= 18 && hsl(rgb(C.faculty)).h <= 40, 'faculty orange');
  for (const k of ['machine', 'teal']) assert.ok(hsl(rgb(C[k])).h >= 170 && hsl(rgb(C[k])).h <= 200, `${k} cyan/teal`);
  assert.match(js, /sprite\(ctx, 'server', [^;]*C\.teal\)/, 'the Server falls back to a cold colour');
  assert.match(js, /sprite\(ctx, 'drone', [^;]*C\.machine\)/);
  assert.match(js, /sprite\(ctx, 'grunt', [^;]*C\.teal\)/);
  assert.match(js, /sprite\(ctx, 'player', [^;]*C\.faculty\)/);
});

// --- Style ServerRoom: Mark and LOGO -----------------------------------------

const markShape = (svg) => ({
  tile: svg.match(/<rect x="1" y="1" width="62" height="62" fill="(#[0-9a-f]{6})" stroke="(#[0-9a-f]{6})" stroke-width="2"\s*\/>/i)?.slice(1),
  reticle: (svg.match(/<rect x="\d+" y="\d+" width="\d+" height="\d+"\s*\/>/g) ?? []).length,
  ring: /<circle cx="32" cy="32" r="14"/.test(svg),
});

test('Style ServerRoom Mark: a reticle in signal amber inside a dark square tile with a thin outline', () => {
  const { tile, reticle, ring } = markShape(markSvg);
  assert.ok(tile, 'mark.svg has the square tile with an outline');
  assert.ok(hsl(rgb(tile[0])).l < 0.2, 'the tile is dark');
  assert.ok(ring && reticle === 5, 'a ring with four arms and a centre');
  assert.ok(!/fill="#(?!f2b632|1f2326)[0-9a-f]{6}"/i.test(markSvg.replace(/<rect x="1"[^>]*>/, '')), 'the reticle is drawn only in signal amber');
  assert.equal(token('signal').toLowerCase(), '#f2b632', 'the amber of the mark is the signal token of start.css');
});

test('LOGO: the logo on the start screen uses the same mark as mark.svg', () => {
  const inline = start.match(/<span class="logo-mark"[^>]*>\s*(<svg[\s\S]*?<\/svg>)/)?.[1];
  assert.ok(inline, 'the start screen logo has the mark');
  assert.deepEqual(markShape(inline), markShape(markSvg));
});

test('LOGO: the mark beside "THE ART OF" in the label face over "TENURE" in the title face, in ink, with a slice in machine cyan (start screen)', () => {
  const logo = start.match(/<h1 class="logo"[\s\S]*?<\/h1>/)?.[0] ?? '';
  assert.ok(logo.indexOf('logo-mark') < logo.indexOf('logo-words'), 'the mark stands before (beside) the words');
  assert.match(logo, /<span class="logo-small">The Art of<\/span>\s*<span class="logo-big" data-text="TENURE">TENURE<\/span>/, '"THE ART OF" over "TENURE"');
  assert.match(rule('.logo-small'), /text-transform:\s*uppercase/, '"THE ART OF" shows in capitals');
  assert.match(rule('.logo-small'), /font-family:\s*var\(--sr-pixel\)/, '"THE ART OF" in the label face');
  assert.match(rule('.logo-big'), /font-family:\s*var\(--sr-title\)/, '"TENURE" in the title face');
  assert.match(rule('.logo-big'), /color:\s*var\(--sr-ink\)/, '"TENURE" in ink');
  assert.match(rule('.logo-words'), /flex-direction:\s*column/, 'the words stand one over the other');
  assert.match(css, /\.logo-big::before\s*{[^}]*text-shadow:[^;]*var\(--sr-machine\)[^}]*clip-path:/, 'a slice of the word is edged in machine cyan');
  assert.match(css, /\.logo-big::before\s*{[^}]*transform:\s*translateX/, 'and shifted');
  assert.match(start, /aria-label="The Art of Tenure"/, 'the logo reads as the name of the game');
});

test('LOGO: logo.svg is the same logo (mark, label, title in ink, cyan slice)', () => {
  assert.match(logoSvg, /<text class="label"[^>]*>THE ART OF<\/text>/);
  assert.match(logoSvg, /<text class="title"[^>]*fill="#ece8df"[^>]*>TENURE<\/text>/, 'TENURE in ink');
  assert.equal(token('ink').toLowerCase(), '#ece8df');
  assert.match(logoSvg, /\.title\s*{[^}]*'Barlow Condensed'/);
  assert.match(logoSvg, /\.label\s*{[^}]*'VT323'/);
  assert.match(logoSvg, /<text class="title"[^>]*fill="#4fd1d9"[^>]*clip-path="url\(#slice-a\)"[^>]*>TENURE<\/text>/, 'a clipped slice of the word in machine cyan');
  assert.match(logoSvg, /<circle cx="72" cy="72" r="32" fill="none" stroke="#f2b632"/, 'the reticle of the mark');
});

test('LOGO and LOADING: the loading screen shows the mark and a progress bar', () => {
  assert.ok(boot, 'index.html has #boot-screen');
  assert.match(boot, /<img class="boot-mark" src="assets\/logo\/mark\.svg"/);
  assert.match(boot, /class="boot-bar"[\s\S]*class="boot-fill"/);
  assert.match(boot, /class="boot-percent"/);
});

// --- LOADING ------------------------------------------------------------------

test('LOADING: the bar follows the real loading of textures and fonts', () => {
  assert.match(js, /textures:\s*assets\.loaded \? Promise\.resolve\(\) : assets\.load\(\)/, 'the textures are loaded by the loading screen');
  assert.match(js, /fonts:\s*document\.fonts\?\.ready/, 'the fonts are waited for');
  assert.match(js, /if \(line\.task\) await tasks\[line\.task\]/, 'a line with a task waits for it before the bar moves on');
  assert.match(js, /await all;/, 'the start screen waits for every load');
  // the progress moves only after the await of the task in the same loop step
  const loop = js.slice(js.indexOf('for (let i = 0; i < BOOT_LINES.length'), js.indexOf('await all;'));
  assert.ok(loop.indexOf('await tasks[line.task]') < loop.indexOf('setProgress((i + 1)'), 'progress after the task');
  for (const t of ['textures', 'fonts']) assert.match(js, new RegExp(`task: '${t}'`), `a boot line waits for ${t}`);
});

test('LOADING: a key or a click shortens the show but never skips the loading', () => {
  assert.match(js, /addEventListener\('keydown', skip/);
  assert.match(js, /addEventListener\('pointerdown', skip/);
  // The skip flag guards only the waits of the show, never the await of a task.
  for (const m of js.matchAll(/if \(!skipped\)([^\n]*)/g)) assert.doesNotMatch(m[1], /tasks|all\b/, 'skipping never guards a load');
  assert.doesNotMatch(js, /if \(!skipped\)[^\n]*await tasks/);
});

test('LOADING: the full show plays once per browser session', () => {
  assert.match(main, /sessionStorage\.getItem\('tenure\.booted'\) === '1'/);
  assert.match(main, /sessionStorage\.setItem\('tenure\.booted', '1'\)/);
  assert.match(main, /runBoot\(\$\('boot-screen'\), \{ quick: seen/);
});

// --- View StartScreen ---------------------------------------------------------

test('View StartScreen Display: the logo and a one-line premise', () => {
  const premise = [...start.matchAll(/<p class="tagline">([^<]+)<\/p>/g)].map((m) => m[1].trim());
  assert.equal(premise.length, 1, 'one premise');
  assert.ok(!premise[0].includes('\n') && premise[0].length <= 100, `one line: "${premise[0]}"`);
  assert.ok(start.indexOf('<h1 class="logo"') < start.indexOf('class="tagline"'));
});

test('View StartScreen Display: the Alias and the start action, with Enter as its key', () => {
  assert.match(start, /id="player-name"/, 'the Alias field');
  assert.match(start, /Playing as <strong id="current-player"><\/strong>/, 'the Alias of the player');
  assert.match(start, /<button id="start-run" [^>]*>Start round<\/button>/, 'the start action');
  assert.match(start, /press <span class="key">Enter<\/span>/, 'Enter shown as its key');
  assert.match(main, /e\.code !== 'Enter' && e\.code !== 'NumpadEnter'/);
  assert.match(main, /openRound\('run'\);\n\}\);/, 'Enter opens the same round as the start action');
  assert.match(main, /\$\('start-run'\)\.addEventListener\('click', \(\) => openRound\('run'\)\)/);
});

test('View StartScreen Display / SOUND-TOGGLE: the sound button shows which is set and shares the choice with the round', () => {
  assert.match(start, /<header class="start-top">\s*<button id="start-sound"[^>]*aria-pressed="true">Sound on<\/button>/);
  assert.match(main, /'Sound on' : 'Sound off'/);
  assert.match(main, /localStorage\.setItem\('tenure\.sound'/);
  assert.match(read('client/src/round.js'), /localStorage\.getItem\('tenure\.sound'\)/, 'the round reads the same key');
  assert.match(main, /round\?\.sound\.set\(soundOn\(\)\)/, 'an existing round follows the start screen button');
});

test('View StartScreen Layout: sound button at the top right, footer along the bottom (CSS)', () => {
  assert.match(rule('.start-top'), /justify-content:\s*flex-end/, 'the sound button stands at the right');
  assert.match(stripCss(css), /#name-screen\.start:not\(\[hidden\]\)\s*{[^}]*grid-template-rows:\s*auto 1fr auto/, 'top row, centre, footer');
  assert.match(rule('.start-center'), /align-items:\s*center/, 'the title block is centred');
  assert.match(start, /<footer class="start-foot">/);
});

test('VERSION-PLACE: the version identifier stays in the page and sits in the footer row of the start screen', () => {
  assert.match(html, /<footer id="app-version" class="app-version"><\/footer>/);
  assert.match(css, /body:has\(#name-screen:not\(\[hidden\]\)\) \.app-version\s*{[^}]*bottom:/);
});

test('View StartScreen Display: a dimmed server room behind everything', () => {
  assert.match(start, /<canvas id="start-backdrop" class="start-backdrop" aria-hidden="true"><\/canvas>\s*<div class="start-shade"/);
  assert.match(css, /\.start-shade\s*{[^}]*rgba\(27, 29, 31, 0\.\d+\)/, 'the shade dims the room in the page colour');
  assert.match(main, /if \(screen === nameScreen\) backdrop\.start\(\);\s*else backdrop\.stop\(\);/, 'the backdrop runs only on the start screen');
});

// --- Style ServerRoom: Type and Shape ----------------------------------------

test('Style ServerRoom Shape: panels have square corners, a thin outline and no glow', () => {
  const c = stripCss(css);
  for (const m of c.matchAll(/border-radius:\s*([^;]+);/g)) assert.equal(m[1].trim(), '0', 'square corners');
  for (const m of c.matchAll(/(?:box|text)-shadow:\s*([^;]+);/g)) {
    for (const part of m[1].split(/,(?![^(]*\))/)) {
      const lengths = part.trim().split(/\s+/).filter((x) => /^-?[\d.]+(px|em|rem)?$/.test(x));
      assert.ok(lengths.length < 3 || parseFloat(lengths[2]) === 0, `no blurred shadow (glow): ${part.trim()}`);
    }
  }
  assert.match(rule('.start-panel'), /border:\s*1px solid var\(--sr-line\)/, 'thin outline');
});

test('Style ServerRoom Type: buttons are in the label face (pixel monospace)', () => {
  // "label: pixel monospace, for the subtitle, wall signs, the legend and buttons"
  assert.match(stripCss(css), /\.start input, \.start button\s*{[^}]*font-family:\s*var\(--sr-pixel\)/);
  const main_ = rule('.start-main');
  assert.doesNotMatch(main_, /font-family:\s*var\(--sr-title\)/, '.start-main (the "Start round" button) is set in the title face, not the label face');
});

test('Style ServerRoom Type: the key cap of Enter is a key name inside a thin outlined box', () => {
  assert.match(rule('.start-press .key'), /border:\s*1px solid/);
});

// --- Existing behaviour stays --------------------------------------------------

test('the ids that the PR says stay are still in index.html, exactly once', () => {
  for (const id of ['name-screen', 'name-form', 'player-name', 'name-error', 'current-player', 'change-name', 'start-run', 'start-round', 'start-online', 'sound-toggle', 'round-back', 'app-version']) {
    assert.equal((html.match(new RegExp(`\\bid="${id}"`, 'g')) ?? []).length, 1, `#${id}`);
  }
});

test('CONTROLS-LEGEND is untouched by the PR: the round legend still shows every key cap', () => {
  const round = section(html, 'round-screen');
  for (const k of ['WASD / Arrows', 'Mouse', 'Left click', 'E', 'Q', 'Hold Shift', 'Space']) {
    assert.ok(round.includes(`>${k}</span>`), `key cap ${k}`);
  }
});

test('?run and ?demo still go straight into a round (browser checks of the e2e runner rely on it)', () => {
  assert.match(main, /if \(playerForRounds && \(params\.has\('run'\) \|\| params\.has\('demo'\)\)\) return openRound/);
});

test('all new player-facing text is English', () => {
  const GERMAN = /[äöüßÄÖÜ]|\b(Raum|Spieler|Runde|Laden|Ton|Weiter|Zurück|Anmelden|und|nicht)\b/;
  const texts = [start, boot, ...[...js.matchAll(/(?:text|done): '([^']+)'/g)].map((m) => m[1])].join('\n').replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(texts, GERMAN);
});
