(function (root) {
  'use strict';

  // Pure calculation shared by the worker and regression tests.
  function analyze(states, budget = 200000) {
    const height = states.length;
    const width = states[0]?.length || 0;
    const seen = new Set();
    const islands = [];
    let remaining = budget;
    let total = 1n;
    let numEven = 0;
    let numOdd = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (states[y][x] !== 1) continue;
        if ((x + y) % 2 === 0) numEven++;
        else numOdd++;
        const start = y * width + x;
        if (seen.has(start)) continue;
        const cells = [start];
        seen.add(start);
        for (let i = 0; i < cells.length; i++) {
          const id = cells[i];
          const cx = id % width;
          const cy = Math.floor(id / width);
          for (const [nx, ny] of [
            [cx - 1, cy],
            [cx + 1, cy],
            [cx, cy - 1],
            [cx, cy + 1],
          ]) {
            const next = ny * width + nx;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height || states[ny][nx] !== 1 || seen.has(next)) continue;
            seen.add(next);
            cells.push(next);
          }
        }
        islands.push({ cells });
      }
    }
    for (const island of islands) {
      const cells = island.cells.sort((a, b) => a - b);
      let even = 0;
      let minX = width;
      let maxX = -1;
      for (const id of cells) {
        const x = id % width;
        if ((x + Math.floor(id / width)) % 2 === 0) even++;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      }
      if (even * 2 !== cells.length) {
        island.count = '0';
      } else {
        // 横長の島は列ごとに走査して、未確定の境界を短くする。表示用の cells は行順のまま。
        const spanY = Math.floor(cells[cells.length - 1] / width) - Math.floor(cells[0] / width);
        const order = maxX - minX > spanY ? [...cells].sort((a, b) => (a % width) - (b % width) || a - b) : cells;
        const index = new Map(order.map((id, i) => [id, i]));
        const bits = order.map((_, i) => 1n << BigInt(i));
        // 行順でも列順でも、最初の未配置マスの候補は右と下だけ。
        const neighbors = order.map((id) =>
          [(id % width) + 1 < width ? index.get(id + 1) : undefined, index.get(id + width)].filter((i) => i !== undefined),
        );
        const memo = new Map();
        function count(mask) {
          if (mask === 0n) return 1n;
          // 大きな島では下位ビットが同じ状態が多く、BigInt のままだと一部の環境で Map の検索が遅くなる。
          const key = cells.length > 64 ? mask.toString(16) : mask;
          const cached = memo.get(key);
          if (cached !== undefined) return cached;
          if (--remaining < 0) throw new Error('limit');
          let i = 0;
          while ((mask & bits[i]) === 0n) i++;
          let result = 0n;
          for (const j of neighbors[i]) {
            if (mask & bits[j]) result += count(mask ^ bits[i] ^ bits[j]);
          }
          memo.set(key, result);
          return result;
        }
        try {
          island.count = count((1n << BigInt(cells.length)) - 1n).toString();
        } catch (error) {
          if (error.message !== 'limit') throw error;
          island.count = null;
        }
      }
      if (island.count !== null) total *= BigInt(island.count);
    }
    const limited = total !== 0n && islands.some((island) => island.count === null);
    return { count: limited ? null : total.toString(), numEven, numOdd, islands };
  }

  if (typeof module !== 'undefined') module.exports = { analyze };
  else root.analyzeDomino = analyze;
})(globalThis);
