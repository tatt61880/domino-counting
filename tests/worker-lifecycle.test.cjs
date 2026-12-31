'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { analyze } = require('../src/counting.js');

function setup(search = '') {
  const workers = [];
  const timers = new Map();
  let nextTimer = 0;
  const saved = [];
  const elems = {
    result: {},
    saveBackup: { disabled: false },
    recordNotice: {},
    notice: {},
    numEven: {},
    numOdd: {},
    highlightIslands: { checked: false },
  };
  const app = { svg: {}, elems, savedata: { saveCollectionState: (...args) => saved.push(args) } };
  app.svg.createG = () => ({
    children: [],
    appendChild(child) {
      this.children.push(child);
    },
  });
  app.svg.createRect = (_, attrs) => ({ type: 'rect', ...attrs });
  app.svg.createLine = () => ({ type: 'line', setAttribute() {} });
  class Worker {
    constructor() {
      this.terminated = false;
      workers.push(this);
    }
    terminate() {
      this.terminated = true;
    }
    postMessage(message) {
      this.message = structuredClone(message);
    }
  }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/common.js'), 'utf8'), {
    window: { app },
    location: { search },
    URLSearchParams,
    console,
    Worker,
    setTimeout: (callback, delay) => {
      const id = ++nextTimer;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    document: { dispatchEvent() {} },
    Event: class {},
  });
  const runStart = () => {
    for (const [id, timer] of [...timers]) {
      if (timer.delay === 40) {
        timers.delete(id);
        timer.callback();
      }
    }
  };
  return { app, workers, runStart, timers, saved };
}

test('backup stays clickable while waiting for the latest collection calculation', () => {
  const { app, workers, runStart } = setup();
  const { common, elems } = app;
  common.updateResult();
  assert.equal(common.isCollectionPending(), true);
  assert.equal(elems.saveBackup.disabled, false);
  runStart();
  const staleResult = workers[0].onmessage;
  common.states[0][0] = 1;
  common.updateResult();
  runStart();
  staleResult({ data: { id: workers[0].message.id, ...analyze(workers[0].message.states) } });
  assert.equal(common.isCollectionPending(), true);
  assert.equal(elems.saveBackup.disabled, false);
  complete(workers[1]);
  assert.equal(common.isCollectionPending(), false);
  assert.equal(elems.saveBackup.disabled, false);
});

test('clicking backup during calculation shows a notice without starting a download', () => {
  const { app } = setup();
  const elements = { 'save-backup': app.elems.saveBackup };
  const document = {
    getElementById(id) {
      return (elements[id] ??= {
        addEventListener() {},
        focus() {},
        classList: { toggle() {} },
        showModal() {
          this.open = true;
        },
      });
    },
  };
  const save = app.elems.saveBackup;
  save.addEventListener = (type, listener) => {
    save[type] = listener;
  };
  let reloads = 0;
  app.savedata.reload = () => {
    reloads++;
    return true;
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/backup.js'), 'utf8'), { window: { app }, document });

  app.common.updateResult();
  assert.ok(!elements['backup-dialog'].open);
  save.click();
  assert.equal(elements['backup-dialog'].open, true);
  assert.equal(elements['backup-dialog-title'].textContent, '現在の盤面の通り数を計算中です');
  assert.match(elements['backup-message'].textContent, /もう一度/);
  assert.equal(reloads, 0);
});

test('calculations outside the collection board do not delay backup', () => {
  for (const search of ['?w=8', '?h=5']) {
    const { app, runStart } = setup(search);
    app.common.updateResult();
    assert.equal(app.common.isCollectionPending(), false);
    runStart();
    assert.equal(app.common.isCollectionPending(), false);
  }
});

test('rapid updates launch only the latest board', () => {
  const { app, workers, runStart } = setup();
  for (let i = 0; i < 200; i++) {
    app.common.states[0][0] = i % 2;
    app.common.updateResult();
  }
  assert.equal(workers.length, 0);
  runStart();
  assert.equal(workers.length, 1);
  assert.equal(workers[0].message.states[0][0], 1);
  assert.equal(workers[0].message.id, 200);
});

function cellFills(common, states = common.states) {
  return fills(common.createStatesG(states, common.blockSize));
}

function fills(group) {
  return group.children
    .filter((element) => element.type === 'rect' && element.width === 1 && element.height === 1)
    .map((element) => element.fill);
}

function complete(worker) {
  worker.onmessage({ data: { id: worker.message.id, ...analyze(worker.message.states) } });
}

test('restoring a completed zero count cancels pending work and restores the matching colors immediately', () => {
  const { app, workers, runStart, saved, timers } = setup();
  const { common, elems } = app;
  elems.highlightIslands.checked = true;
  common.states[0][0] = 1;
  common.updateResult();
  runStart();
  complete(workers[0]);
  const cached = common.getAnalysis();

  common.states[0][1] = 1;
  common.updateResult();
  runStart();
  const stale = workers[1].onmessage;
  common.states[0][1] = 0;
  common.updateResult(cached);
  assert.equal(workers[1].terminated, true);
  assert.equal(timers.size, 0);
  stale({ data: { id: workers[1].message.id, ...analyze(workers[1].message.states) } });
  assert.equal(elems.result.textContent, '0通り');
  assert.equal(elems.numEven.textContent, '×1');
  assert.equal(elems.numOdd.textContent, '×0');
  assert.equal(cellFills(common)[0], '#c9c9dc');
  assert.deepEqual(fills(common.createImageG()), cellFills(common));
  assert.equal(saved.length, 2, 'restoration still allows a pending save to be retried');
});

test('highlighting survives byte boundaries and switching colors on after restoration', () => {
  const { app, workers, runStart } = setup();
  const { common } = app;
  common.states[1].splice(0, 3, 1, 1, 1);
  common.states[3].splice(0, 2, 1, 1);
  common.states[5][6] = 1;
  common.updateResult();
  runStart();
  complete(workers[0]);
  const cached = common.getAnalysis();
  assert.deepEqual(Array.from(cached.invalidCells), [0x80, 3, 0, 0, 0, 2]);
  common.updateResult(cached);
  app.elems.highlightIslands.checked = true;
  const colors = cellFills(common);
  assert.deepEqual(colors.slice(7, 10), ['#aaaac4', '#c9c9dc', '#aaaac4']);
  assert.deepEqual(colors.slice(21, 23), ['#ffaa88', '#ffbb88']);
  assert.equal(colors[41], '#aaaac4');
});

test('restoring a completed count during debounce cancels the scheduled worker', () => {
  const { app, workers, runStart } = setup();
  const { common, elems } = app;
  common.updateResult();
  runStart();
  complete(workers[0]);
  const cached = common.getAnalysis();
  assert.equal(cached.invalidCells, null);
  common.states[0][0] = 1;
  common.updateResult();
  const unfinished = common.getAnalysis();
  common.states[0][0] = 0;
  common.updateResult(cached);
  runStart();
  assert.equal(workers.length, 1);
  assert.equal(elems.result.textContent, '1通り');
  assert.equal(common.isCollectionPending(), false);
  common.states[0][0] = 1;
  common.updateResult(unfinished);
  runStart();
  assert.equal(workers.length, 2);
  assert.equal(elems.result.textContent, '計算中…');
  assert.equal(common.isCollectionPending(), true);
  complete(workers[1]);
  assert.equal(common.getResult(), '0');
});

test('island highlighting is opt-in and also controls exported colors without recalculation', () => {
  const { app, workers, runStart, saved } = setup();
  const { common, elems } = app;
  common.states[0].splice(0, 4, 1, 1, 0, 1);
  common.updateResult();
  runStart();
  complete(workers[0]);
  for (const enabled of [false, true, false]) {
    elems.highlightIslands.checked = enabled;
    const colors = ['#ffbb88', '#ffaa88', 'none', enabled ? '#aaaac4' : '#ffaa88'];
    assert.deepEqual(cellFills(common).slice(0, 4), colors);
    assert.deepEqual(fills(common.createImageG()).slice(0, 4), colors);
    assert.equal(common.getResult(), '0');
  }
  assert.equal(workers.length, 1);
  assert.equal(saved.length, 1);
});

test('island colors remain until the latest calculation completes, while edits appear immediately', () => {
  const { app, workers, runStart } = setup();
  const { common } = app;
  app.elems.highlightIslands.checked = true;
  common.states[0].splice(0, 3, 1, 1, 1);
  common.updateResult();
  runStart();
  complete(workers[0]);
  assert.deepEqual(cellFills(common).slice(0, 4), ['#c9c9dc', '#aaaac4', '#c9c9dc', 'none']);

  common.states[0][2] = 0;
  common.states[0][3] = 1;
  common.updateResult();
  assert.equal(common.getResult(), null);
  assert.equal(common.getAnalysis(), null);
  const pending = ['#c9c9dc', '#aaaac4', 'none', '#ffaa88'];
  assert.deepEqual(cellFills(common).slice(0, 4), pending, 'keep colors during debounce');
  assert.deepEqual(fills(common.createImageG()).slice(0, 4), ['#ffbb88', '#ffaa88', 'none', '#ffaa88']);
  runStart();
  assert.deepEqual(cellFills(common).slice(0, 4), pending, 'keep colors while worker runs');
  complete(workers[1]);
  assert.deepEqual(cellFills(common).slice(0, 4), ['#ffbb88', '#ffaa88', 'none', '#aaaac4']);
  assert.equal(common.getResult(), '0');
  assert.deepEqual(fills(common.createImageG()), cellFills(common), 'export uses confirmed colors');

  const collectionStates = common.states.map((row) => row.slice());
  assert.equal(cellFills(common, collectionStates)[3], '#ffaa88', 'main board colors do not leak to collection thumbnails');
});

test('interrupted calculations cannot replace the retained island colors', () => {
  const { app, workers, runStart } = setup();
  const { common } = app;
  app.elems.highlightIslands.checked = true;
  common.states[0][0] = 1;
  common.updateResult();
  runStart();
  complete(workers[0]);
  common.states[0][1] = 1;
  common.updateResult();
  runStart();
  const old = workers[1];
  const staleResult = old.onmessage;
  common.states[0][2] = 1;
  common.updateResult();
  runStart();
  staleResult({ data: { id: old.message.id, ...analyze(old.message.states) } });
  assert.equal(app.elems.result.textContent, '計算中…');
  assert.equal(cellFills(common)[0], '#c9c9dc');
  complete(workers[2]);
  assert.deepEqual(cellFills(common).slice(0, 3), ['#c9c9dc', '#aaaac4', '#c9c9dc']);
});

test('failed and limited calculations clear previous colors', () => {
  for (const failure of ['error', 'timeout', 'worker-error', 'limit']) {
    const { app, workers, runStart, timers } = setup();
    const { common } = app;
    app.elems.highlightIslands.checked = true;
    common.states[0][0] = 1;
    common.updateResult();
    runStart();
    complete(workers[0]);
    common.states[0][1] = 1;
    common.updateResult();
    runStart();
    const current = workers[1];
    if (failure === 'error') current.onerror();
    else if (failure === 'timeout') [...timers.values()].find((timer) => timer.delay === 5000).callback();
    else
      current.onmessage({
        data:
          failure === 'worker-error'
            ? { id: current.message.id, error: true }
            : { id: current.message.id, count: null, islands: [{ cells: [0, 1], count: null }] },
      });
    assert.equal(common.getAnalysis(), null, failure);
    assert.equal(common.isCollectionPending(), false, failure);
    assert.equal(cellFills(common)[0], '#ffbb88', failure);
    assert.equal(fills(common.createImageG())[0], '#ffbb88', failure);
    common.updateResult();
    runStart();
    complete(workers[2]);
    assert.deepEqual(cellFills(common).slice(0, 2), ['#ffbb88', '#ffaa88']);
  }
});

test('stale worker error, timeout and result cannot stop or overwrite a newer calculation', () => {
  const { app, workers, runStart, timers, saved } = setup();
  app.common.updateResult();
  runStart();
  const old = workers[0];
  const error = old.onerror;
  const result = old.onmessage;
  const timeout = [...timers.values()].find((timer) => timer.delay === 5000).callback;
  app.common.states[0][0] = 1;
  app.common.updateResult();
  runStart();
  const current = workers[1];
  error();
  timeout();
  result({ data: { id: old.message.id, count: '999' } });
  assert.equal(current.terminated, false);
  assert.equal(app.elems.result.textContent, '計算中…');
  assert.equal(saved.length, 0);
  current.onmessage({ data: { id: current.message.id, count: '0', islands: [] } });
  assert.equal(app.elems.result.textContent, '0通り');
  assert.equal(saved.length, 1);
  error();
  timeout();
  assert.equal(app.elems.result.textContent, '0通り');
});
