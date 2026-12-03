// Client entry point: loading screen -> start screen with the Alias -> the playable round.
// Single player starts a whole round, Multiplayer opens the lobby (LANDING).

import { api } from './api.js';
import { Lobby } from './lobby.js';
import { RoundGame } from './round.js';
import { Backdrop, runBoot } from './startScreen.js';
import { normalizePlayerName, validatePlayerName } from '/shared/playerName.js';

const PLAYER_KEY = 'tenure.player';

const $ = (id) => document.getElementById(id);
const nameScreen = $('name-screen');
const roundScreen = $('round-screen');
const lobbyScreen = $('lobby-screen');
const nameForm = $('name-form');
const nameInput = $('player-name');
const nameError = $('name-error');

const backdrop = new Backdrop($('start-backdrop'));

function showScreen(screen) {
  if (screen === nameScreen) backdrop.start();
  else backdrop.stop();
  nameScreen.hidden = screen !== nameScreen;
  roundScreen.hidden = screen !== roundScreen;
  lobbyScreen.hidden = screen !== lobbyScreen;
}

// --- Round ----------------------------------------------

let round = null;
let playerForRounds = null;

async function openRound(mode = 'run') {
  showScreen(roundScreen);
  round ??= new RoundGame();
  round.player = playerForRounds;
  round.onUnknownAlias = () => {
    localStorage.removeItem(PLAYER_KEY);
    round.stop();
    showNameScreen();
  };
  if (new URLSearchParams(location.search).has('debug')) window.tenureRound = round; // for browser tests
  round.renderer.resize();
  try {
    await round.start(mode);
  } catch (err) {
    $('round-status').textContent = `Start failed: ${err.message}`;
  }
}

// Online rounds (T20): the lobby opens the connection; the round then runs on the game server.
let lobby = null;
$('start-online').addEventListener('click', () => {
  round ??= new RoundGame();
  lobby ??= new Lobby({
    game: round,
    show: (id) => (id === 'name-screen' ? showStartScreen() : showScreen($(id))), // leaving the lobby goes back to the start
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
$('start-endless').addEventListener('click', () => openRound('endless'));
$('round-back').addEventListener('click', () => {
  if (round?.mode === 'online' && lobby) return lobby.leave();
  round?.stop();
  showStartScreen();
});

function storedPlayer() {
  try {
    return JSON.parse(localStorage.getItem(PLAYER_KEY));
  } catch {
    return null;
  }
}

// --- Name input -------------------------------------------------------------

/** The start screen asks for an Alias until the browser holds one with its key (ALIAS-KEY). */
function showNameScreen() {
  nameInput.value = storedPlayer()?.alias ?? '';
  nameError.textContent = '';
  nameForm.hidden = false;
  $('start-actions').hidden = true;
  showScreen(nameScreen);
  nameInput.focus();
}

/** The start screen with the start actions for the known Alias (View StartScreen). */
function showStartScreen() {
  const player = playerForRounds;
  if (!player) return showNameScreen();
  $('current-player').textContent = player.alias;
  syncStartSound();
  nameForm.hidden = true;
  $('start-actions').hidden = false;
  showScreen(nameScreen);
  $('start-run').focus();
}

// Enter starts a round from the start screen; while typing, the form handles it.
window.addEventListener('keydown', (e) => {
  if (nameScreen.hidden || $('start-actions').hidden || e.repeat) return;
  if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
  if (e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) return;
  e.preventDefault();
  openRound('run');
});

// The sound button of the start screen sets the same choice as the one in the round (SOUND-TOGGLE).
function soundOn() {
  try {
    return localStorage.getItem('tenure.sound') !== 'off';
  } catch {
    return true;
  }
}
function syncStartSound() {
  const on = soundOn();
  $('start-sound').textContent = on ? 'Sound on' : 'Sound off';
  $('start-sound').setAttribute('aria-pressed', String(on));
}
$('start-sound').addEventListener('click', () => {
  try {
    localStorage.setItem('tenure.sound', soundOn() ? 'off' : 'on');
  } catch {
    // Not remembered.
  }
  syncStartSound();
  round?.sound.set(soundOn());
});
syncStartSound();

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
    playerForRounds = player;
    const params = new URLSearchParams(location.search);
    if (params.has('run') || params.has('demo')) openRound(params.has('run') ? 'run' : 'demo');
    else showStartScreen();
  } catch (err) {
    nameError.textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

$('change-name').addEventListener('click', showNameScreen);

// --- Start ----------------------------------------------------------------------

async function start() {
  const params = new URLSearchParams(location.search);
  const player = storedPlayer();
  // A player stored before the Alias keys (no key) registers again.
  playerForRounds = player?.alias && player?.key ? player : null;
  // ?run and ?demo go straight into a round, as before (browser checks); there is no loading show then.
  if (playerForRounds && (params.has('run') || params.has('demo'))) return openRound(params.has('run') ? 'run' : 'demo');
  // The full loading show once per browser session, a short one after that.
  let seen = false;
  try {
    seen = sessionStorage.getItem('tenure.booted') === '1';
    sessionStorage.setItem('tenure.booted', '1');
  } catch {
    // Always the full show.
  }
  await runBoot($('boot-screen'), { quick: seen || params.has('nointro') });
  showStartScreen();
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
