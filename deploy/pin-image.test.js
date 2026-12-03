// Run: node --test deploy/pin-image.test.js
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pinImage, runningImage } from './pin-image.js';

const digest = `sha256:${'ab'.repeat(32)}`;
const image = `ghcr.io/nemicko/the-art-of-tenure@${digest}`;

function spec(imageSource = { registry_type: 'GHCR', registry: 'nemicko', repository: 'the-art-of-tenure', tag: 'latest' }) {
  return {
    name: 'the-art-of-tenure',
    services: [
      {
        name: 'game',
        image: imageSource,
        http_port: 8080,
        envs: [{ key: 'DATABASE_URL', type: 'SECRET', value: 'EV[1:abc:def]' }],
      },
    ],
  };
}

test('a tag is replaced by the digest and nothing else changes', () => {
  const before = spec();
  const after = pinImage(before, image);
  assert.deepEqual(after.services[0].image, { registry_type: 'GHCR', registry: 'nemicko', repository: 'the-art-of-tenure', digest });
  assert.equal(before.services[0].image.tag, 'latest', 'the given spec is kept for the rollback');
  delete after.services[0].image;
  const rest = spec();
  delete rest.services[0].image;
  assert.deepEqual(after, rest);
});

test('an older digest is replaced', () => {
  const after = pinImage(spec({ registry_type: 'GHCR', registry: 'nemicko', repository: 'the-art-of-tenure', digest: `sha256:${'00'.repeat(32)}` }), image);
  assert.equal(after.services[0].image.digest, digest);
  assert.equal('tag' in after.services[0].image, false);
});

test('a repository written with its owner is found', () => {
  const after = pinImage(spec({ registry_type: 'GHCR', repository: 'Nemicko/The-Art-Of-Tenure', tag: 'latest' }), image);
  assert.equal(after.services[0].image.digest, digest);
});

test('a spec without that image, or with two of them, is refused', () => {
  assert.throws(() => pinImage(spec({ registry_type: 'GHCR', registry: 'nemicko', repository: 'other', tag: 'latest' }), image), /found 0/);
  assert.throws(() => pinImage(spec({ registry_type: 'DOCKER_HUB', registry: 'nemicko', repository: 'the-art-of-tenure' }), image), /found 0/);
  assert.throws(() => pinImage({ name: 'x' }, image), /found 0/);
  const two = spec();
  two.workers = [{ name: 'w', image: { registry_type: 'GHCR', registry: 'nemicko', repository: 'the-art-of-tenure', tag: 'latest' } }];
  assert.throws(() => pinImage(two, image), /found 2/);
});

test('an image named by a tag is refused', () => {
  for (const bad of ['ghcr.io/nemicko/the-art-of-tenure:latest', 'ghcr.io/nemicko/the-art-of-tenure', `docker.io/nemicko/x@${digest}`, '', undefined]) {
    assert.throws(() => pinImage(spec(), bad), /must be ghcr\.io/);
  }
});

test('running names the digest, the tag, or latest when the spec has neither', () => {
  assert.deepEqual(runningImage(spec(), image), { tag: 'latest' });
  assert.deepEqual(runningImage(spec({ registry_type: 'GHCR', registry: 'nemicko', repository: 'the-art-of-tenure', tag: '668e2e12323c' }), image), { tag: '668e2e12323c' });
  assert.deepEqual(runningImage(spec({ registry_type: 'GHCR', registry: 'nemicko', repository: 'the-art-of-tenure' }), image), { tag: 'latest' });
  assert.deepEqual(runningImage(spec({ registry_type: 'GHCR', registry: 'nemicko', repository: 'the-art-of-tenure', digest }), image), { digest });
});

test('running refuses what it cannot pass on safely', () => {
  assert.throws(() => runningImage(spec({ registry_type: 'GHCR', repository: 'the-art-of-tenure', digest: 'sha256:x; id' }), image), /digest in the app spec/);
  assert.throws(() => runningImage(spec({ registry_type: 'GHCR', repository: 'the-art-of-tenure', tag: 'a b' }), image), /tag in the app spec/);
  assert.throws(() => runningImage(spec({ registry_type: 'GHCR', repository: 'other', tag: 'latest' }), image), /found 0/);
});
