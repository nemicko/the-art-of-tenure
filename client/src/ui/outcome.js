// View OutcomeScreen (tenure.gameplay): the panel over the dimmed play field when a
// round has ended, in Style ServerRoom, after design/assets-preview/screens.html
// (section "5. Outcome"). It shows only what the round state holds (ROUND-OUTCOME):
// the outcome and its reason, the round time, the rooms cleared, which Ally was the
// Impostor and, after the round, every Ally with its end. The timeline shows the
// sabotages of state.sabotageLog; glitches and room clears are not kept by the
// simulation, so they are not drawn. A round without Allies (SOLO-ROUND, the lecture
// hall demo) shows no reveal.

import { ALLY_IDS } from '/shared/sim.js';
import { TUNING } from '/shared/tuning.js';
import { impostorEnd } from '/shared/resultRules.js';
import { assets } from '../assets.js';

const $ = (id) => document.getElementById(id);

function mmss(seconds) {
  const total = Math.ceil(seconds);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function span(cls, text) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

/**
 * Writes the outcome detail as label/value rows. The text content stays exactly
 * "<reason> The Impostor was <who>. Round time mm:ss · rooms cleared n/m"; the
 * separators are hidden spans, so tests and screen readers read the same sentence.
 */
export function renderOutcomeDetail(el, { reason, impostor, time, cleared, total }) {
  const text = `${reason} The Impostor was ${impostor}. Round time ${time} · rooms cleared ${cleared}${total == null ? '' : `/${total}`}`;
  el.replaceChildren(
    span('oc-reason', reason), span('oc-sep', ' '),
    span('oc-k', 'The Impostor was'), span('oc-sep', ' '), span('oc-v oc-imp', `${impostor}.`), span('oc-sep', ' '),
    span('oc-k', 'Round time'), span('oc-sep', ' '), span('oc-v oc-time', time), span('oc-sep', ' · '),
    span('oc-k', 'rooms cleared'), span('oc-sep', ' '), span('oc-v', total == null ? `${cleared}` : `${cleared}/${total}`),
  );
  if (el.textContent !== text) el.textContent = text; // never change what the round reports
  el.classList.add('oc-detail');
}

/** The Allies the round started with: the ones still there and the ones the player destroyed. */
function roster(state) {
  const count = state.allies.length + state.genuineAlliesDestroyed + (state.impostorExposed ? 1 : 0);
  return ALLY_IDS.slice(0, count).map((id) => ({
    id,
    n: Number(id.slice(1)),
    impostor: id === state.impostorId,
    destroyed: !state.allies.some((a) => a.id === id),
  }));
}

/** One frame of an Ally texture at 3×, or the pixel face of the HUD when the texture is missing. */
function figure(ally) {
  const k = 3;
  const c = document.createElement('canvas');
  c.width = 32 * k;
  c.height = 32 * k;
  c.className = 'oc-fig';
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const pose = ally.destroyed && !ally.impostor ? ['logout', 3] : ally.impostor ? ['tell', 5] : [null, 0];
  const img = (pose[0] && assets.images.get(`ally-${ally.n}-${pose[0]}:flat`)) || assets.images.get(`ally-${ally.n}:flat`);
  if (img) {
    const frames = Math.max(1, Math.floor(img.width / 32));
    const f = img === assets.images.get(`ally-${ally.n}:flat`) ? 0 : Math.min(pose[1], frames - 1);
    ctx.drawImage(img, f * 32, 0, 32, 32, 0, 0, 32 * k, 32 * k);
    return c;
  }
  const ui = window.TenureAssets?.ui;
  const a = ui?.allies?.[ally.n - 1];
  if (a) {
    const P = ui.palette();
    const coat = P[a.coat] ?? P.faculty;
    ui.draw.pic(ctx, a.face, 11 * k, 6 * k, { h: P.faculty, s: P.skin, e: P.outline, m: P.skin, c: coat, d: coat, w: P.ink, b: P.faculty, g: P.muted }, k);
  }
  return c;
}

const SABOTAGE_LETTER = { 'weapon-jam': 'J', 'exit-lock': 'L', 'back-shot': 'B' };

/** The sabotages of the round on its time axis, in the pixel font of the HUD (2×). */
function timeline(state, seconds) {
  const ui = window.TenureAssets?.ui;
  const log = state.sabotageLog ?? [];
  const wrap = document.createElement('div');
  wrap.className = 'oc-timeline';
  if (!ui) return wrap;
  const W = 280, H = 34, k = 2, x0 = 46, x1 = W - 8;
  const c = document.createElement('canvas');
  c.width = W * k;
  c.height = H * k;
  c.style.width = `${W * k}px`; // whole-number scale keeps the pixel font sharp
  const ctx = c.getContext('2d');
  ctx.scale(k, k);
  const P = ui.palette();
  const { box, rect } = ui.draw;
  const text = ui.font.text;
  const T = Math.max(1, seconds);
  const X = (t) => Math.round(x0 + (x1 - x0) * Math.min(1, Math.max(0, t / T)));
  box(ctx, 0, 0, W, H, P.page, P.line);
  text(ctx, 'SABOTAGE', 4, 8, P.muted, { font: 's' });
  rect(ctx, x0, 12, x1 - x0, 1, P.line);
  for (const e of log) {
    const col = e.status === 'cancelled' ? P.line : P.threat;
    rect(ctx, X(e.tell), 5, 2, 8, col);
    text(ctx, SABOTAGE_LETTER[e.sabotage] ?? '!', X(e.tell) + 3, 6, col, { font: 's' });
  }
  rect(ctx, x0, 22, x1 - x0, 1, P.muted);
  for (let m = 0; m <= T; m += 60) rect(ctx, X(m), 22, 1, 3, P.muted);
  rect(ctx, x1, 3, 1, 20, P.ink);
  text(ctx, '0:00', x0, 26, P.muted, { font: 's' });
  text(ctx, mmss(T).replace(/^0/, ''), x1, 26, P.muted, { font: 's', align: 'right' });
  wrap.appendChild(c);
  const note = document.createElement('p');
  note.className = 'oc-note';
  note.textContent = log.length
    ? `${log.length} sabotage${log.length === 1 ? '' : 's'}: J weapon-jam · L exit-lock · B back-shot${log.some((e) => e.status === 'cancelled') ? ' · grey: cancelled by a hit' : ''}`
    : 'No sabotage was started in this round.';
  wrap.appendChild(note);
  return wrap;
}

const END_TEXT = {
  exposed: 'exposed and destroyed',
  undetected: 'never found',
  wronglyAccused: 'never found; you destroyed a genuine colleague',
};

/** Fills the parts of the outcome panel around the texts that round.js writes. */
export function renderOutcome(state, { seconds, alias } = {}) {
  const won = state.outcome?.result === 'win';
  const panel = $('round-overlay');
  panel.classList.toggle('oc-won', won);
  panel.classList.toggle('oc-lost', !won);
  $('oc-tag').textContent = won ? 'Round won' : 'Round lost';

  const allies = roster(state);
  const facts = $('oc-facts');
  facts.replaceChildren();
  const row = (k, v, cls = '') => {
    const dt = document.createElement('dt');
    dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = v;
    if (cls) dd.className = cls;
    facts.append(dt, dd);
  };
  row('Time limit', `${mmss(TUNING.timeLimitSeconds)}${state.penaltySeconds ? `, incl. +${state.penaltySeconds} s penalty` : ''}`);
  if (allies.length && state.impostorId) {
    row('End of the Impostor', END_TEXT[impostorEnd(state)] ?? '', 'oc-machine');
    row('Colleagues you destroyed', String(state.genuineAlliesDestroyed));
  }
  if (alias) row('Alias', alias);

  const reveal = $('oc-reveal');
  reveal.replaceChildren();
  reveal.hidden = allies.length === 0;
  if (allies.length) {
    const head = span('oc-tag oc-muted', 'Your colleagues');
    const cards = document.createElement('div');
    cards.className = 'oc-cards';
    const look = window.TenureAssets?.ui?.allies ?? [];
    for (const a of allies) {
      const card = document.createElement('div');
      card.className = `oc-card${a.impostor ? ' imp' : ''}${a.destroyed && !a.impostor ? ' gone' : ''}`;
      card.appendChild(figure(a));
      card.appendChild(span('oc-nm', `Colleague ${a.n}`));
      if (look[a.n - 1]?.prop) card.appendChild(span('oc-ty', look[a.n - 1].prop));
      card.appendChild(span('oc-st', a.impostor ? `The Impostor, ${state.impostorExposed ? 'exposed' : 'not found'}` : a.destroyed ? 'genuine, destroyed by you' : 'genuine'));
      cards.appendChild(card);
    }
    reveal.append(head, cards, span('oc-tag oc-muted', 'Sabotages of the round'), timeline(state, seconds));
  }

  const version = $('app-version')?.textContent?.trim();
  $('oc-version').textContent = version || '';
}
