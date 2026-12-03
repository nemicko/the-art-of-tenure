// Reads the values the browser checks compare against straight from the AIM
// intents, so that a case never copies a number from the game's own code
// (AGENTS.md "Values as written"). Only the Records the cases need are read.

import { readFileSync } from 'node:fs';

const ROOT = new URL('../../aim/tenure/', import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), 'utf8').replaceAll('\r\n', '\n');

/** The rows of `## Record: <name>` as { id: { field: value } }, values as plain strings. */
export function recordRows(text, name) {
  const start = text.indexOf(`## Record: ${name}\n`);
  if (start < 0) throw new Error(`Record ${name} not found`);
  const rest = text.slice(start + 1);
  const end = rest.search(/\n## /);
  const section = end < 0 ? rest : rest.slice(0, end);
  const rowsAt = section.indexOf('### Rows');
  const rows = {};
  let current = null;
  for (const line of section.slice(rowsAt).split('\n')) {
    const row = line.match(/^- \*\*([^*]+)\*\*/);
    if (row) {
      current = rows[row[1]] = { text: line };
      continue;
    }
    const field = line.match(/^ {2}- ([A-Za-z0-9_]+): (.*)$/);
    if (field && current) current[field[1]] = field[2].replace(/^"(.*)"$/, '$1');
  }
  return rows;
}

const num = (v) => Number(v);

export function loadModel() {
  const gameplay = read('gameplay/tenure.gameplay.aim');
  const verification = read('verification/tenure.verification.aim');
  const rotation = read('rotation_4/tenure.rotation_4.aim');

  const weapons = Object.fromEntries(
    Object.entries(recordRows(gameplay, 'Weapon')).map(([id, r]) => [
      id,
      { damage: num(r.damage), pellets: num(r.pellets), shotsPerSecond: num(r.shotsPerSecond), rangeTiles: num(r.rangeTiles), spreadDegrees: num(r.spreadDegrees) },
    ]),
  );
  // WEAPON-RARITY names the gold weapons in its text ("the beer-bottle is gold"); Record Weapon has no rarity column.
  const rarity = gameplay.split(/\r?\n/).find((l) => l.startsWith('- **WEAPON-RARITY**')) ?? '';
  const goldWeapons = [...rarity.matchAll(/the ([a-z][a-z0-9-]*) (?:is|are) gold/g)].map((m) => m[1]).filter((id) => id in weapons);
  const tuning = Object.fromEntries(Object.entries(recordRows(gameplay, 'Tuning')).map(([id, r]) => [id, num(r.value)]));
  const sabotage = Object.fromEntries(
    Object.entries(recordRows(gameplay, 'Sabotage')).map(([id, r]) => [id, { tellSeconds: num(r.tellSeconds), effectSeconds: num(r.effectSeconds), firstPlayable: r.firstPlayable === 'true' }]),
  );
  const repair = Object.fromEntries(
    Object.entries(recordRows(gameplay, 'RepairWay')).map(([id, r]) => [
      id,
      Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'text').map(([k, v]) => [k, v === 'true' ? true : v === 'false' ? false : num(v)])),
    ]),
  );
  const rooms = Object.entries(recordRows(gameplay, 'RoomPlan')).map(([n, r]) => ({ number: num(n), name: r.name }));

  // Gates: adopted rows of tenure.verification, then the proposed rows of rotation 4 Record NewGate.
  const gates = {};
  for (const [id, r] of Object.entries(recordRows(verification, 'QualityGate'))) gates[id] = { stage: r.stage, responsible: r.responsible, blocking: r.blocking === 'true', checks: r.checks, source: 'tenure.verification#Record:QualityGate' };
  for (const [id, r] of Object.entries(recordRows(rotation, 'NewGate'))) gates[id] ??= { stage: r.stage, responsible: r.owner, blocking: r.blocking === 'true', checks: r.checks, source: 'tenure.rotation_4#Record:NewGate' };

  const decisions = Object.fromEntries(Object.entries(recordRows(rotation, 'Decision')).map(([id, r]) => [id, { status: r.status, owner: r.owner }]));
  const proposed = Object.fromEntries(Object.entries(recordRows(rotation, 'ProposedValue')).map(([id, r]) => [id, r.value]));
  const ofPx = (v) => {
    const m = String(v ?? '').match(/(\d+)\s*of\s*(\d+)/);
    return m ? { min: Number(m[1]), frame: Number(m[2]) } : null;
  };
  const minHeights = {
    figure: ofPx(proposed.figureMinHeightPx) ?? { min: 24, frame: 32 },
    'slide-bot': ofPx(proposed.slideBotMinHeightPx) ?? { min: 36, frame: 48 },
    server: ofPx(proposed.serverMinHeightPx) ?? { min: 48, frame: 64 },
  };

  return { weapons, goldWeapons, tuning, sabotage, repair, rooms, gates, decisions, minHeights };
}

/**
 * Gates whose case depends on an open row of rotation 4 Record Decision. While that row is
 * open, the case still runs, but its outcome is "Pending decision" and it blocks nothing.
 *   jam-case: M4 states the repair keys 1, 2, 3 and Space that the case has to press.
 */
export const GATE_DECISIONS = Object.freeze({ 'jam-case': ['M4'] });
