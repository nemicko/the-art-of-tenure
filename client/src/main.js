// Client entry point: name input -> level by seed -> isometric view.

import { api } from './api.js';
import { IsoRenderer } from './isoRenderer.js';
import { FlatRenderer } from './flatRenderer.js';
import { Lobby } from './lobby.js';
import { RoundGame } from './round.js';
import { normalizePlayerName, validatePlayerName } from '/shared/playerName.js';
import { isValidSeed, normalizeSeed, randomSeed } from '/shared/rng.js';

const PLAYER_KEY = 'tenure.player';
const VIEW_KEY = 'tenure.view';
const VIEWS = ['iso', 'flat'];

const $ = (id) => document.getElementById(id);
const nameScreen = $('name-screen');
const levelScreen = $('level-screen');
const roundScreen = $('round-screen');
const lobbyScreen = $('lobby-screen');
const nameForm = $('name-form');
const nameInput = $('player-name');
const nameError = $('name-error');
const seedForm = $('seed-form');
const seedInput = $('seed');
const levelError = $('level-error');

// One renderer per view, each on its own canvas; only the chosen one is shown (VIEW-SWITCH).
let renderers = null;

function showScreen(screen) {
  nameScreen.hidden = screen !== nameScreen;
  levelScreen.hidden = screen !== levelScreen;
  roundScreen.hidden = screen !== roundScreen;
  lobbyScreen.hidden = screen !== lobbyScreen;
}

// --- Round (lecture hall demo) ----------------------------------------------

let round = null;
let playerForRounds = null;

async function openRound(mode = 'demo') {
  showScreen(roundScreen);
  round ??= new RoundGame();
  round.player = playerForRounds;
  round.onUnknownAlias = () => {
    localStorage.removeItem(PLAYER_KEY);
    round.stop();
    showNameScreen();
  };
  if (new URLSearchParams(location.search).has('debug')) window.tenureRound = round; // for browser tests
  round.setView(round.view);
  try {
    await round.start(mode);
  } catch (err) {
    $('round-status').textContent = `Start fehlgeschlagen: ${err.message}`;
  }
}

// Online rounds (T20): the lobby opens the connection; the round then runs on the game server.
let lobby = null;
$('start-online').addEventListener('click', () => {
  round ??= new RoundGame();
  lobby ??= new Lobby({
    game: round,
    show: (id) => showScreen($(id)),
    getPlayer: () => playerForRounds,
    onUnknownAlias: () => {
      localStorage.removeItem(PLAYER_KEY);
      showNameScreen();
    },
  });
  lobby.open();
});

$('start-round').addEventListener('click', () => openRound('demo'));
$('start-run').addEventListener('click', () => openRound('run'));
$('round-back').addEventListener('click', () => {
  if (round?.mode === 'online' && lobby) return lobby.leave();
  round?.stop();
  showScreen(levelScreen);
});

function storedPlayer() {
  try {
    return JSON.parse(localStorage.getItem(PLAYER_KEY));
  } catch {
    return null;
  }
}

// --- Name input -------------------------------------------------------------

function showNameScreen() {
  nameInput.value = storedPlayer()?.alias ?? '';
  nameError.textContent = '';
  showScreen(nameScreen);
  nameInput.focus();
}

nameInput.addEventListener('input', () => {
  nameError.textContent = '';
});

nameForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = normalizePlayerName(nameInput.value);
  const error = validatePlayerName(name);
  if (error) {
    nameError.textContent = error;
    return;
  }
  const button = nameForm.querySelector('button');
  button.disabled = true;
  try {
    // The browser keeps the secret key of the Alias; a lost key means a new Alias (ALIAS-KEY).
    const player = await api.registerAlias(name);
    localStorage.setItem(PLAYER_KEY, JSON.stringify(player));
    enterLevelScreen(player);
  } catch (err) {
    nameError.textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

$('change-name').addEventListener('click', showNameScreen);

// --- View ---------------------------------------------------------------------

function storedView() {
  const view = localStorage.getItem(VIEW_KEY);
  return VIEWS.includes(view) ? view : 'iso';
}

function showView(view) {
  $('game').hidden = view !== 'iso';
  $('game-flat').hidden = view !== 'flat';
  for (const button of document.querySelectorAll('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
  localStorage.setItem(VIEW_KEY, view);
}

for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => showView(button.dataset.view));
}

// --- Level --------------------------------------------------------------------

function enterLevelScreen(player) {
  $('current-player').textContent = player.alias;
  playerForRounds = player;
  showScreen(levelScreen);
  renderers ??= { iso: new IsoRenderer($('game')), flat: new FlatRenderer($('game-flat')) };
  showView(storedView());
  const seedFromUrl = new URLSearchParams(location.search).get('seed');
  loadLevel(seedFromUrl ?? randomSeed());
  const params = new URLSearchParams(location.search);
  if (params.has('run')) openRound('run');
  else if (params.has('demo')) openRound('demo');
}

async function loadLevel(seed) {
  levelError.textContent = '';
  if (!isValidSeed(seed)) {
    try {
      normalizeSeed(seed);
    } catch (err) {
      levelError.textContent = err.message;
    }
    return;
  }
  const button = seedForm.querySelector('button');
  button.disabled = true;
  try {
    const level = await api.createLevel(seed);
    for (const r of Object.values(renderers)) r.setLevel(level);
    seedInput.value = level.seed;
    $('download-json').href = api.levelUrl(level.seed, 'json');
    $('download-xml').href = api.levelUrl(level.seed, 'xml');
    const ai = level.entities.filter((e) => e.faction === 'ai').length;
    $('level-info').textContent =
      `Seed ${level.seed} · ${level.width}×${level.height} · ${level.rooms.length} Räume · ${ai} KI-Spawns · Generator v${level.generatorVersion}`;
    const url = new URL(location.href);
    url.searchParams.set('seed', level.seed);
    history.replaceState(null, '', url);
  } catch (err) {
    levelError.textContent = err.message;
  } finally {
    button.disabled = false;
  }
}

seedForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = seedInput.value.trim();
  loadLevel(value === '' ? randomSeed() : value);
  seedInput.blur(); // give the keys back to the camera
});

// --- Start ----------------------------------------------------------------------

async function start() {
  const player = storedPlayer();
  // A player stored before the Alias keys (no key) registers again.
  if (!player?.alias || !player?.key) return showNameScreen();
  enterLevelScreen(player);
}

async function showVersion() {
  try {
    const { version } = await (await fetch('/version.json')).json();
    $('app-version').textContent = `Version ${version}`;
  } catch {
    // The game works without the label.
  }
}

start();
showVersion();
