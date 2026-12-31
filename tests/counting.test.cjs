'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, countByDeterminant } = require('../src/counting.js');

function brute(board) {
  const h = board.length;
  const w = board[0].length;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!board[y][x]) continue;
      let count = 0n;
      board[y][x] = 0;
      for (const [nx, ny] of [
        [x + 1, y],
        [x, y + 1],
      ]) {
        if (nx >= w || ny >= h || !board[ny][nx]) continue;
        board[ny][nx] = 0;
        count += brute(board);
        board[ny][nx] = 1;
      }
      board[y][x] = 1;
      return count;
    }
  }
  return 1n;
}

test('all 4096 subsets of a 4×3 board match independent enumeration', () => {
  for (let mask = 0; mask < 4096; mask++) {
    const board = Array.from({ length: 3 }, (_, y) => Array.from({ length: 4 }, (_, x) => (mask >> (4 * y + x)) & 1));
    const before = JSON.stringify(board);
    assert.equal(analyze(board).count, brute(board).toString(), `mask ${mask}`);
    const cells = board.flat().flatMap((on, id) => (on ? [id] : []));
    assert.equal(countByDeterminant(cells, 4), brute(board), `determinant ${mask}`);
    assert.equal(JSON.stringify(board), before);
  }
});

test('full standard board and exact integers above Number.MAX_SAFE_INTEGER', () => {
  assert.equal(analyze(Array.from({ length: 6 }, () => Array(7).fill(1))).count, '31529');
  const board = Array.from({ length: 30 }, (_, y) => Array.from({ length: 30 }, (_, x) => (x % 3 < 2 && y % 3 < 2 ? 1 : 0)));
  const result = analyze(board);
  assert.equal(result.islands.length, 100);
  assert.equal(result.count, (2n ** 100n).toString());
});

test('wide and tall strips have the same count under a small budget', () => {
  for (const [w, h] of [
    [30, 2],
    [2, 30],
  ]) {
    const board = Array.from({ length: h }, () => Array(w).fill(1));
    const result = analyze(board, 200);
    assert.equal(result.count, '1346269');
    assert.deepEqual(
      result.islands[0].cells,
      Array.from({ length: 60 }, (_, i) => i),
    );
  }
});

test('memoization distinguishes large masks with identical low bits', () => {
  for (const [w, h] of [
    [30, 10],
    [10, 30],
  ]) {
    const board = Array.from({ length: h }, () => Array(w).fill(1));
    assert.equal(analyze(board).count, '336575314603876110364700686838155709');
  }
});

test('each island uses its own short side and preserves the original cell IDs', () => {
  const board = Array.from({ length: 30 }, (_, y) =>
    Array.from({ length: 30 }, (_, x) => Number((y < 2 && x >= 3) || (y >= 3 && (x === 8 || x === 9)))),
  );
  const result = analyze(board, 300);
  assert.equal(result.count, (317811n ** 2n).toString());
  assert.deepEqual(
    result.islands.map((island) => island.count),
    ['317811', '317811'],
  );
  assert.deepEqual(
    result.islands[0].cells,
    Array.from({ length: 54 }, (_, i) => i + (i < 27 ? 3 : 6)),
  );
  assert.deepEqual(
    result.islands[1].cells,
    Array.from({ length: 54 }, (_, i) => 98 + 30 * Math.floor(i / 2) + (i % 2)),
  );
});

test('impossible islands and calculation limits are distinguished', () => {
  const result = analyze([[1, 0, 1]]);
  assert.equal(result.count, '0');
  assert.ok(result.islands.every((island) => island.count === '0'));
  assert.equal(
    analyze(
      [
        [1, 1],
        [1, 1],
      ],
      0,
    ).count,
    null,
  );
  assert.equal(
    analyze(
      [
        [1, 1, 0, 1],
        [1, 1, 0, 0],
      ],
      0,
    ).count,
    '0',
  );
});

test('forced pairs and isolated cells are settled before branching', () => {
  assert.equal(analyze([[1, 1, 1, 1]], 0).count, '1');
  const blockers = [
    [1, 0, 0, 1],
    [1, 1, 1, 1],
    [1, 0, 0, 1],
  ];
  const result = analyze(blockers, 0);
  assert.equal(result.numEven, result.numOdd);
  assert.equal(result.count, '0');
});

test('odd hole and large board counts agree with a frontier DP and the rectangle product formula', () => {
  const hole = Array.from({ length: 9 }, () => Array(9).fill(1));
  hole[4][4] = 0;
  assert.equal(analyze(hole).count, '599466256');
  const full = Array.from({ length: 30 }, () => Array(30).fill(1));
  assert.equal(
    analyze(full).count,
    '131841545472244027406496188757912375363891696443221279694626947912188459956437700105571773334900360294912000000',
  );
});

test('the signed matrix is independent of the input order', () => {
  const cells = Object.freeze([5, 3, 1, 0, 6, 7, 2, 4]);
  assert.equal(countByDeterminant(cells, 4), 5n);
});
