#!/usr/bin/env node
// Sets the image of the game in a DigitalOcean app spec to one digest, so that
// App Platform runs exactly that build and not whatever a tag names at the
// moment (tenure.release SAME-BUILD, STABLE-TAG).
//
//   node deploy/pin-image.js <spec.json> <ghcr.io/owner/name@sha256:digest>
//
// Prints the changed spec as JSON. Fails unless exactly one component of the
// spec runs that GHCR repository. Used by deploy/deliver.sh.
//
// Tests: node --test deploy/pin-image.test.js
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const IMAGE_RE = /^ghcr\.io\/([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._/-]*)@(sha256:[0-9a-f]{64})$/;

// -> a new spec; throws with a reason when the spec cannot be pinned
function pinImage(spec, image) {
  const m = IMAGE_RE.exec(image || '');
  if (!m) throw new Error('the image must be ghcr.io/<owner>/<name>@sha256:<64 hex>');
  const [, owner, name, digest] = m;

  const next = structuredClone(spec);
  const found = [];
  for (const kind of ['services', 'workers', 'jobs']) {
    for (const component of (next && next[kind]) || []) {
      const source = component.image;
      if (!source || source.registry_type !== 'GHCR') continue;
      const repository = String(source.repository || '').toLowerCase();
      if (repository === name || repository === `${owner}/${name}`) found.push(component);
    }
  }
  if (found.length !== 1) {
    throw new Error(`expected one component with the GHCR image ${owner}/${name}, found ${found.length}`);
  }
  // App Platform accepts a tag or a digest, never both.
  delete found[0].image.tag;
  found[0].image.digest = digest;
  return next;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error('usage: pin-image.js <spec.json> <image@sha256:digest>');
    const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
    process.stdout.write(`${JSON.stringify(pinImage(spec, process.argv[3]), null, 2)}\n`);
  } catch (error) {
    console.error(`pin-image: ${error.message}`);
    process.exit(1);
  }
}

export { pinImage };
