'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { analyze } = require('../src/counting.js');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/backup-worker.js'), 'utf8');

function read(file) {
  let result;
  const self = {
    importScripts() {},
    analyzeDomino: analyze,
    postMessage(value) {
      result = structuredClone(value);
    },
  };
  vm.runInNewContext(source, { self });
  self.onmessage({ data: typeof file === 'string' ? file : JSON.stringify(file) });
  return result;
}

test('dated backups validate both criteria including zero and the full 7×6 board', () => {
  const counts = { 0: [1], 1: [0], 2: [3, 3, 0, 3], 31529: [127, 127, 127, 127, 127, 127] };
  const compactCounts = { ...counts, 2: [0, 0, 0, 3, 3] };
  const file = { yyyymmdd: '20261219', backupData: { counts, compactCounts } };
  assert.deepEqual(read(file), file);
});

test('clipboard backups support both the original and the two-criterion formats', () => {
  const counts = { 1: [0], 4: [7, 7, 3] };
  const compactCounts = { 1: [0], 4: [3, 3, 0, 3, 3] };
  assert.deepEqual(read({ counts: { 1: [0, 0], 4: [7, 7, 3, 0] } }).backupData, { counts, compactCounts: counts });
  assert.deepEqual(read({ counts, compactCounts }).backupData, { counts, compactCounts });
});

test('wrong files, damaged rows or a wrong tiling count reject the entire import', () => {
  for (const invalid of [
    'broken',
    null,
    [],
    {},
    { yyyymmdd: '20261219', backupData: { steps: {} } },
    { backupData: { counts: {} } },
    { counts: [] },
    { counts: {}, compactCounts: null },
  ]) {
    assert.equal(read(invalid), null);
  }
  const valid = { 1: [0], 2: [3, 3] };
  for (const entry of [
    { '02': [3, 3] },
    { 2: [7, 7] },
    { 1: [] },
    { 1: [128] },
    { 1: [-1] },
    { 1: [0.5] },
    { 1: ['3'] },
    { 1: null },
    { 1: [0, 0, 0, 0, 0, 0, 0] },
  ]) {
    const damaged = { ...valid, ...entry };
    assert.equal(read({ counts: damaged, compactCounts: valid }), null);
    assert.equal(read({ counts: valid, compactCounts: damaged }), null);
  }
});
