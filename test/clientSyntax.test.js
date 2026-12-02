import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// The client code needs a browser, so it cannot be run in the tests. This only
// makes sure every file parses, so a typo is found before someone opens the game.
// Imports are cut out and "export" is dropped; vm.Script compiles but never runs the code.

const clientDir = new URL('../client/src/', import.meta.url);

for (const name of readdirSync(clientDir).filter((file) => file.endsWith('.js'))) {
  test(`client/src/${name} is valid JavaScript`, () => {
    const source = readFileSync(new URL(name, clientDir), 'utf8')
      .replace(/^import .*$/gm, '')
      .replace(/^export (default )?/gm, '');
    assert.doesNotThrow(() => new vm.Script(source, { filename: name }));
  });
}
