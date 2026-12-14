(function (root) {
  'use strict';

  function isBlack(id, width) {
    return ((id % width) + Math.floor(id / width)) % 2 === 0;
  }

  function neighborsOf(id, width, free) {
    const next = [id - width, id + width];
    if (id % width !== 0) next.push(id - 1);
    if (id % width !== width - 1) next.push(id + 1);
    return next.filter((other) => free.has(other));
  }

  function removeForced(cells, width) {
    const free = new Set(cells);
    const queue = [...cells];
    while (queue.length) {
      const id = queue.pop();
      if (!free.has(id)) continue;
      const next = neighborsOf(id, width, free);
      if (!next.length) return null;
      if (next.length > 1) continue;
      free.delete(id);
      free.delete(next[0]);
      queue.push(...neighborsOf(next[0], width, free));
    }
    return [...free];
  }

  // 大きな島は黒・白を行・列とする符号付き隣接行列（Kasteleyn 行列）を使う。
  // 縦辺の符号は、上端の行で左にある「残ったマス」の数が奇数なら負。
  // 全面を埋めた格子の交互符号に、穴の各マスから右へ伸びる半直線と
  // 交わる辺の符号反転を加えたもの。交互閉路内の空きマスの偶奇が
  // 補正され、どの完全マッチングの項も同符号になる。
  function countByDeterminant(cells, width) {
    const black = cells.filter((id) => isBlack(id, width));
    const white = new Map();
    const signs = new Map();
    const rowSigns = new Map();
    // 符号を各行の左から順に割り当てる。呼び出し側の配列は変更しない。
    for (const id of [...cells].sort((a, b) => a - b)) {
      if (!isBlack(id, width)) white.set(id, white.size);
      const row = Math.floor(id / width);
      const sign = rowSigns.get(row) ?? 1;
      signs.set(id, sign);
      rowSigns.set(row, -sign);
    }
    if (black.length !== white.size) return 0n;
    const n = black.length;
    const matrix = black.map((id) => {
      const row = new Int32Array(n);
      for (const other of neighborsOf(id, width, white)) {
        row[white.get(other)] = Math.abs(id - other) === width ? signs.get(Math.min(id, other)) : 1;
      }
      return row;
    });

    // 各行のノルムは高々2。法の積が行列式の絶対値の上限 2^n の
    // 2倍を超えたら、中国剰余定理で符号も含め一意に復元できる。
    let modulus = 1n;
    let value = 0n;
    const bound = 2n << BigInt(n);
    // 26ビット未満の素数なら剰余どうしの積と加減算が Number で正確。
    for (let p = 2 ** 26 - 1; modulus <= bound; p -= 2) {
      if (!isPrime(p)) continue;
      const residue = determinantMod(matrix, p);
      const prime = BigInt(p);
      const inverse = inverseMod(Number(modulus % prime), p);
      const correction = ((residue - Number(value % prime)) * inverse) % p;
      value += modulus * BigInt((correction + p) % p);
      modulus *= prime;
    }
    return value * 2n <= modulus ? value : modulus - value;
  }

  function isPrime(n) {
    for (let d = 3; d * d <= n; d += 2) {
      if (n % d === 0) return false;
    }
    return true;
  }

  function inverseMod(value, p) {
    let a = (value + p) % p;
    let b = p;
    let x = 1;
    let y = 0;
    while (a) {
      const q = Math.floor(b / a);
      [b, a] = [a, b % a];
      [y, x] = [x, y - q * x];
    }
    return y;
  }

  function determinantMod(matrix, p) {
    const rows = matrix.map((row) => row.slice());
    let det = 1;
    for (let k = 0; k < rows.length; k++) {
      let pivot = k;
      while (pivot < rows.length && !rows[pivot][k]) pivot++;
      if (pivot === rows.length) return 0;
      if (pivot !== k) {
        [rows[k], rows[pivot]] = [rows[pivot], rows[k]];
        det = -det;
      }
      const row = rows[k];
      det = (det * row[k]) % p;
      const inverse = inverseMod(row[k], p);
      const columns = [];
      for (let j = k + 1; j < row.length; j++) {
        if (row[j]) columns.push(j);
      }
      for (let i = k + 1; i < rows.length; i++) {
        const dest = rows[i];
        if (!dest[k]) continue;
        const factor = (dest[k] * inverse) % p;
        for (const j of columns) dest[j] = (dest[j] - factor * row[j]) % p;
      }
    }
    return (det + p) % p;
  }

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
    // すべての島で不成立と強制配置を先に調べる。表示には元の cells を使う。
    const pending = [];
    for (const island of islands) {
      const cells = island.cells.sort((a, b) => a - b);
      if (cells.filter((id) => isBlack(id, width)).length * 2 !== cells.length) {
        island.count = '0';
        continue;
      }
      const free = removeForced(cells, width);
      if (!free) island.count = '0';
      else if (free.length === 0) island.count = '1';
      else pending.push({ island, free });
    }
    for (const { island, free: cells } of pending) {
      const xs = cells.map((id) => id % width);
      const spanX = Math.max(...xs) - Math.min(...xs);
      const spanY = Math.floor(cells[cells.length - 1] / width) - Math.floor(cells[0] / width);
      if (cells.length > 64 && Math.min(spanX, spanY) >= 7) {
        island.count = countByDeterminant(cells, width).toString();
        continue;
      }
      // 横長の島は列ごとに走査して、未確定の境界を短くする。表示用の cells は行順のまま。
      const order = spanX > spanY ? [...cells].sort((a, b) => (a % width) - (b % width) || a - b) : cells;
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
    for (const island of islands) {
      if (island.count !== null) total *= BigInt(island.count);
    }
    const limited = total !== 0n && islands.some((island) => island.count === null);
    return { count: limited ? null : total.toString(), numEven, numOdd, islands };
  }

  if (typeof module !== 'undefined') module.exports = { analyze, countByDeterminant };
  else root.analyzeDomino = analyze;
})(globalThis);
