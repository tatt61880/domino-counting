'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/class-savedata.js'), 'utf8');

function load(initial, failWrite = false) {
  let stored = initial;
  const app = { elems: { notice: {} }, common: { maxX: 7, maxY: 6, defaultMaxX: 7, defaultMaxY: 6 } };
  vm.runInNewContext(source, {
    window: { app },
    localStorage: {
      getItem: () => stored,
      setItem: (_, value) => { if (failWrite) throw new Error('quota'); stored = value; },
    },
  });
  return app;
}
const board = (rows) => Array.from({ length: 6 }, (_, y) => Array.from({ length: 7 }, (_, x) => ((rows[y] || 0) >> x) & 1));

test('original and compact records update independently across reloads', () => {
  const original = [3, 3, 0, 0, 3];
  const compact = [0, 0, 0, 3, 3];
  const app = load(JSON.stringify({ counts: { 2: original } }));
  // All three candidates have exactly two tilings. The two rules disagree.
  app.savedata.saveCollectionState('2', board(compact));
  let data = JSON.parse(app.savedata.getSavedataString());
  assert.deepEqual(data.counts['2'], original);
  assert.deepEqual(data.compactCounts['2'], compact);
  const reloaded = load(JSON.stringify(data));
  reloaded.savedata.saveCollectionState('2', board([3, 3, 0, 3]));
  data = JSON.parse(reloaded.savedata.getSavedataString());
  assert.deepEqual(data.counts['2'], [3, 3, 0, 3]);
  assert.deepEqual(data.compactCounts['2'], compact);
  assert.deepEqual(Array.from(reloaded.savedata.getCollectionState('2')), [3, 3, 0, 3]);
  assert.deepEqual(Array.from(reloaded.savedata.getCollectionState('2', 'compact')), compact);
});

test('compact collection uses bounding area and preserves unrelated original records', () => {
  const original = { 1: [1, 0, 1], 2: [3, 3] };
  const app = load(JSON.stringify({ counts: original }));
  app.savedata.saveCollectionState('1', board([3]));
  const data = JSON.parse(app.savedata.getSavedataString());
  assert.deepEqual(data.compactCounts['1'], [3]);
  assert.deepEqual(data.counts['2'], original['2']);
  assert.deepEqual(data.compactCounts['2'], original['2']);
});

test('corrupted or unavailable storage does not stop editing', () => {
  for (const initial of ['broken', '{"counts":[]}', '{"counts":{"1":null,"2":[999]}}']) {
    const app = load(initial, true);
    assert.equal(app.savedata.getCollectionNum(), 0);
    assert.doesNotThrow(() => app.savedata.saveCollectionState('1', board([3])));
    assert.match(app.elems.notice.textContent, /保存できません/);
  }
});

test('collection pages skip gaps, merge counts on the same page and respect the selected order', () => {
  const counts = { 0: [1], 20: [3], 21: [3], 100: [3], 101: [3], 102: [3], 31529: [127, 127, 127, 127, 127, 127] };
  const compactCounts = { 0: [1], 101: [3], 31529: counts[31529] };
  const { savedata } = load(JSON.stringify({ counts, compactCounts }));
  assert.deepEqual(Array.from(savedata.getCollectionPages(20)), [0, 1, 4, 5, 1576]);
  assert.deepEqual(Array.from(savedata.getCollectionPages(100)), [0, 1, 315]);
  assert.deepEqual(Array.from(savedata.getCollectionPages(20, 'compact')), [5, 1576]);
  assert.deepEqual(Array.from(savedata.getCollectionPages(100, 'compact')), [1, 315]);
});

test('empty collections and zero tilings produce no pages, including legacy data', () => {
  for (const counts of [{}, { 0: [1] }]) {
    const { savedata } = load(JSON.stringify({ counts }));
    assert.deepEqual(Array.from(savedata.getCollectionPages(20)), []);
    assert.deepEqual(Array.from(savedata.getCollectionPages(100, 'compact')), []);
  }
  const { savedata } = load(JSON.stringify({ counts: { 25: [3] } }));
  assert.deepEqual(Array.from(savedata.getCollectionPages(20, 'compact')), [1]);
});

test('both collections reject damaged boards and keys without losing valid records', () => {
  const invalid = {
    '01': [3], '-1': [3], '9007199254740991': [3], 4: null, 5: [], 6: [128], 7: [-1],
    8: [0.5], 9: ['3'], 10: [1, 2, 3, 4, 5, 6, 7], 11: {},
  };
  const counts = { ...invalid, 1: [0], 2: [3, 3] };
  const compactCounts = { ...invalid, 1: null, 2: [0, 3, 3] };
  const { savedata } = load(JSON.stringify({ counts, compactCounts }));
  assert.deepEqual(JSON.parse(savedata.getSavedataString()), {
    counts: { 1: [0], 2: [3, 3] }, compactCounts: { 1: [0], 2: [0, 3, 3] },
  });
  for (const invalidCollection of [null, [], 'broken']) {
    const app = load(JSON.stringify({ counts, compactCounts: invalidCollection }));
    assert.deepEqual(Array.from(app.savedata.getCollectionState('2', 'compact')), [3, 3]);
  }
});

test('zero tilings are retained but never included in the displayed totals', () => {
  const { savedata } = load(JSON.stringify({ counts: { 0: [1], 1: [0] }, compactCounts: { 0: [1] } }));
  assert.equal(savedata.getCollectionNum(), 1);
  assert.equal(savedata.getCollectionNum('compact'), 0);
  for (const order of ['original', 'compact']) assert.deepEqual(Array.from(savedata.getCollectionState(0, order)), [1]);
});
