#!/usr/bin/env node
// Sets the image of the game in a DigitalOcean app spec to one digest, so that
// App Platform runs exactly that build and not whatever a tag names at the
// moment (tenure.release SAME-BUILD, STABLE-TAG).
//
//   node deploy/pin-image.js <spec.json> <ghcr.io/owner/name@sha256:digest>
//       prints the changed spec as JSON
//   node deploy/pin-image.js running <spec.json> <ghcr.io/owner/name@sha256:digest>
//       prints what the spec runs now: "digest sha256:<64 hex>" or "tag <tag>"
//       (App Platform reads a source without tag and digest as tag latest)
//
// Both fail unless exactly one component of the spec runs that GHCR
// repository. Used by deploy/deliver.sh.
//
// Tests: node --test deploy/pin-image.test.js
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const IMAGE_RE = /^ghcr\.io\/([a-z0-9][a-z0-9._-]*)\/([a-z0-9][a-z0-9._/-]*)@(sha256:[0-9a-f]{64})$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const TAG_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

// -> { component, digest }: the one component of the spec that runs the
// repository of <image>; throws with a reason otherwise
function find(spec, image) {
  const m = IMAGE_RE.exec(image || '');
  if (!m) throw new Error('the image must be ghcr.io/<owner>/<name>@sha256:<64 hex>');
  const [, owner, name, digest] = m;
  const found = [];
  for (const kind of ['services', 'workers', 'jobs']) {
    for (const component of (spec && spec[kind]) || []) {
      const source = component.image;
      if (!source || source.registry_type !== 'GHCR') continue;
      const repository = String(source.repository || '').toLowerCase();
      if (repository === name || repository === `${owner}/${name}`) found.push(component);
    }
  }
  if (found.length !== 1) {
    throw new Error(`expected one component with the GHCR image ${owner}/${name}, found ${found.length}`);
  }
  return { component: found[0], digest };
}

// -> a new spec; throws with a reason when the spec cannot be pinned
function pinImage(spec, image) {
  const next = structuredClone(spec);
  const { component, digest } = find(next, image);
  // App Platform accepts a tag or a digest, never both.
  delete component.image.tag;
  component.image.digest = digest;
  return next;
}

// -> { digest } or { tag }: what the component of <image> runs now
function runningImage(spec, image) {
  const source = find(spec, image).component.image;
  if (source.digest !== undefined) {
    if (!DIGEST_RE.test(String(source.digest))) throw new Error('the digest in the app spec is not sha256:<64 hex>');
    return { digest: source.digest };
  }
  const tag = source.tag === undefined || source.tag === '' ? 'latest' : String(source.tag);
  if (!TAG_RE.test(tag)) throw new Error('the tag in the app spec is not a valid image tag');
  return { tag };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const running = args[0] === 'running';
    if (running) args.shift();
    if (args.length !== 2) throw new Error('usage: pin-image.js [running] <spec.json> <image@sha256:digest>');
    const spec = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    if (running) {
      const now = runningImage(spec, args[1]);
      process.stdout.write(now.digest ? `digest ${now.digest}\n` : `tag ${now.tag}\n`);
    } else {
      process.stdout.write(`${JSON.stringify(pinImage(spec, args[1]), null, 2)}\n`);
    }
  } catch (error) {
    console.error(`pin-image: ${error.message}`);
    process.exit(1);
  }
}

export { pinImage, runningImage };
