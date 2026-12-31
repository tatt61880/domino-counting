'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/class-savedata.js'), 'utf8');

function storage(initial = null) {
  return {
    value: initial,
    getItem() {
      if (this.failRead) throw new Error('unavailable');
      return this.value;
    },
    setItem(_, value) {
      if (this.failWrite) throw new Error('quota');
      this.value = value;
    },
  };
}

function load(initial, localStorage = storage(initial), locks) {
  const elems = { recordNotice: {}, saveWarning: {}, collections: { dialog: { open: false } } };
  const app = { elems, common: { maxX: 7, maxY: 6, defaultMaxX: 7, defaultMaxY: 6 } };
  const window = {
    app,
    navigator: { locks },
    addEventListener(type, handler) {
      app[type] = handler;
    },
  };
  vm.runInNewContext(source, { window, localStorage });
  return app;
}
const board = (rows) => Array.from({ length: 6 }, (_, y) => Array.from({ length: 7 }, (_, x) => ((rows[y] || 0) >> x) & 1));

test('original and compact records update independently across reloads', () => {
  const original = [3, 3, 0, 0, 3];
  const compact = [0, 0, 0, 3, 3];
  const app = load(JSON.stringify({ counts: { 2: original } }));
  // All three candidates have exactly two tilings. The two rules disagree.
  app.savedata.saveCollectionState('2', board(compact));
  assert.equal(app.elems.recordNotice.textContent, 'Update!');
  app.savedata.saveCollectionState('2', board(compact));
  assert.equal(app.elems.recordNotice.textContent, '');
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
    const store = storage(initial);
    store.failWrite = true;
    const app = load(null, store);
    assert.equal(app.savedata.getCollectionNum(), 0);
    assert.doesNotThrow(() => app.savedata.saveCollectionState('1', board([3])));
    assert.match(app.elems.saveWarning.textContent, /保存できません/);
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
    '01': [3],
    '-1': [3],
    9007199254740991: [3],
    4: null,
    5: [],
    6: [128],
    7: [-1],
    8: [0.5],
    9: ['3'],
    10: [1, 2, 3, 4, 5, 6, 7],
    11: {},
  };
  const counts = { ...invalid, 1: [0], 2: [3, 3] };
  const compactCounts = { ...invalid, 1: null, 2: [0, 3, 3] };
  const { savedata } = load(JSON.stringify({ counts, compactCounts }));
  assert.deepEqual(JSON.parse(savedata.getSavedataString()), {
    counts: { 1: [0], 2: [3, 3] },
    compactCounts: { 1: [0], 2: [0, 3, 3] },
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

test('stale tabs merge each rule independently and refresh without writing back', () => {
  const store = storage();
  const a = load(null, store);
  const b = load(null, store);
  a.savedata.saveCollectionState('2', board([3, 3, 0, 3]));
  a.savedata.saveCollectionState('3', board([7, 7]));
  b.savedata.saveCollectionState('2', board([0, 0, 0, 3, 3]));
  const expected = {
    counts: { 2: [3, 3, 0, 3], 3: [7, 7] },
    compactCounts: { 2: [0, 0, 0, 3, 3], 3: [7, 7] },
  };
  assert.deepEqual(JSON.parse(store.value), expected);
  a.storage({ key: 'tatt61880-domino-counting' });
  assert.deepEqual(JSON.parse(a.savedata.getSavedataString()), expected);
  store.value = null;
  a.storage({ key: null });
  assert.equal(a.savedata.getCollectionNum(), 0);
  assert.equal(store.value, null);
});

test('an unchanged board retries failed writes and merges intervening saves', () => {
  const store = storage();
  const a = load(null, store);
  const b = load(null, store);
  store.failWrite = true;
  a.savedata.saveCollectionState('2', board([3, 3]));
  a.savedata.saveCollectionState('2', board([3, 3]));
  assert.equal(store.value, null);
  assert.match(a.elems.saveWarning.textContent, /保存できません/);
  store.failWrite = false;
  b.savedata.saveCollectionState('3', board([7, 7]));
  a.storage({ key: 'tatt61880-domino-counting' });
  assert.match(a.elems.saveWarning.textContent, /保存できません/);
  assert.equal(a.savedata.getCollectionNum(), 2);
  a.savedata.saveCollectionState('2', board([3, 3]));
  assert.equal(a.elems.saveWarning.textContent, '');
  const records = { 2: [3, 3], 3: [7, 7] };
  assert.deepEqual(JSON.parse(store.value), { counts: records, compactCounts: records });
});

test('a failed read cannot overwrite earlier records', () => {
  const initial = JSON.stringify({ counts: { 2: [3, 3] } });
  const store = storage(initial);
  store.failRead = true;
  const a = load(null, store);
  a.savedata.saveCollectionState('3', board([7, 7]));
  assert.equal(store.value, initial);
  store.failRead = false;
  a.savedata.saveCollectionState('3', board([7, 7]));
  assert.deepEqual(JSON.parse(store.value).counts, { 2: [3, 3], 3: [7, 7] });
});

test('the lock covers the fresh read and all records accumulated while waiting', async () => {
  const store = storage();
  const queue = [];
  const locks = { request: (name, callback) => new Promise((resolve) => queue.push(() => resolve(callback()))) };
  const a = load(null, store, locks);
  const b = load(null, store, locks);
  a.savedata.saveCollectionState('2', board([3, 3, 0, 3]));
  a.savedata.saveCollectionState('3', board([7, 7]));
  b.savedata.saveCollectionState('2', board([0, 0, 0, 3, 3]));
  assert.equal(store.value, null);
  assert.ok(queue.length >= 2);
  for (const release of queue.reverse()) await release();
  assert.deepEqual(JSON.parse(store.value), {
    counts: { 2: [3, 3, 0, 3], 3: [7, 7] },
    compactCounts: { 2: [0, 0, 0, 3, 3], 3: [7, 7] },
  });
});

test('restore merges each rule with other tabs and edits made while waiting for the lock', async () => {
  const store = storage(JSON.stringify({ counts: { 1: [0] } }));
  const queue = [];
  const locks = {
    request(name, callback) {
      assert.equal(name, 'tatt61880-domino-counting');
      return new Promise((resolve) => queue.push(() => resolve(callback())));
    },
  };
  const { savedata } = load(null, store, locks);
  const records = { 0: [1], 2: [0, 0, 0, 3, 3], 3: [7, 7, 0, 3] };
  const restoring = savedata.restoreBackupData({
    counts: { ...records, 5: [15, 15, 0, 3] },
    compactCounts: { ...records, 5: [0, 0, 0, 15, 15] },
  });
  assert.equal(queue.length, 1);
  const other = load(null, store);
  other.savedata.saveCollectionState('2', board([3, 3, 0, 3]));
  savedata.saveCollectionState('3', board([0, 0, 0, 7, 7]));
  queue.shift()();
  await restoring;
  const expected = {
    counts: { 0: [1], 1: [0], 2: [3, 3, 0, 3], 3: [7, 7, 0, 3], 5: [15, 15, 0, 3] },
    compactCounts: { 0: [1], 1: [0], 2: [0, 0, 0, 3, 3], 3: [0, 0, 0, 7, 7], 5: [0, 0, 0, 15, 15] },
  };
  assert.deepEqual(JSON.parse(store.value), expected);
  assert.deepEqual(JSON.parse(savedata.getSavedataString()), expected);
  for (const release of queue) await release();
  assert.deepEqual(JSON.parse(store.value), expected);
});

test('failed restores leave pending edits intact and never leak imported records into a later save', async () => {
  for (const failure of ['read', 'write', 'lock']) {
    const store = storage(JSON.stringify({ counts: { 2: [3, 3] } }));
    const locks = { request: (_name, callback) => callback() };
    const { savedata } = load(null, store, locks);
    store.failWrite = true;
    savedata.saveCollectionState('3', board([7, 7]));
    const before = savedata.getSavedataString();
    store.failWrite = false;
    load(null, store).savedata.saveCollectionState('4', board([7, 7, 3]));
    const stored = store.value;
    store.failRead = failure === 'read';
    store.failWrite = failure === 'write';
    if (failure === 'lock') locks.request = () => Promise.reject(new Error('unavailable'));
    const records = { 5: [15, 15] };
    await assert.rejects(savedata.restoreBackupData({ counts: records, compactCounts: records }));
    assert.equal(store.value, stored);
    assert.equal(savedata.getSavedataString(), before);

    store.failRead = store.failWrite = false;
    locks.request = (_name, callback) => callback();
    savedata.saveCollectionState('3', board([7, 7]));
    const expected = { 2: [3, 3], 3: [7, 7], 4: [7, 7, 3] };
    assert.deepEqual(JSON.parse(store.value), { counts: expected, compactCounts: expected });
  }
});
