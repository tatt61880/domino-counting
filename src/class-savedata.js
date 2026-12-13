(function () {
  'use strict';
  const isBrowser = typeof window !== 'undefined';
  if (!isBrowser) return;
  if (window.app?.savedata) return;

  const app = window.app;
  const elems = app.elems;

  const LOCAL_STORAGE_KEY = 'tatt61880-domino-counting';

  const stateOff = 0;

  // 7×6 では最大21枚。先頭の空きマスに置ける向きは各手で高々2通り。
  const maxCount = 2 ** 21;

  function isCollection(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function readCollection(records, fallback = {}) {
    if (!isCollection(records)) return { ...fallback };
    const result = {};
    for (const [key, rows] of Object.entries(records)) {
      if (!/^(0|[1-9]\d*)$/.test(key) || Number(key) > maxCount) continue;
      if (
        Array.isArray(rows) &&
        rows.length >= 1 &&
        rows.length <= 6 &&
        rows.every((row) => Number.isInteger(row) && row >= 0 && row < 128)
      ) {
        result[key] = rows;
      } else if (fallback[key] !== undefined) {
        result[key] = fallback[key];
      }
    }
    return result;
  }

  function readSavedata() {
    const parsed = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY));
    const counts = readCollection(parsed?.counts);
    // 旧形式にはマス数基準の記録がないので、ビット列基準の記録を初期値にする。
    const compactCounts = readCollection(parsed?.compactCounts, counts);
    return { counts, compactCounts };
  }

  class Savedata {
    constructor() {
      try {
        this.data = readSavedata();
      } catch {
        this.data = { counts: {}, compactCounts: {} };
      }
    }

    #save() {
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(this.data));
      } catch {
        elems.notice.textContent = '保存できませんでした。この画面を閉じると今回の記録は失われます';
      }
    }

    #statesToArray(states) {
      const res = [];
      let index = 0;
      let indexMax = 0;
      for (const state of states) {
        for (const s of state) {
          if (s !== stateOff) {
            indexMax = index;
            break;
          }
        }
        index++;
      }
      for (let i = 0; i <= indexMax; i++) {
        let val = 0;
        let v = 1;
        for (const s of states[i]) {
          if (s !== stateOff) {
            val += v;
          }
          v *= 2;
        }
        res.push(val);
      }

      return res;
    }

    getSavedataString() {
      return JSON.stringify(this.data);
    }

    #getCollection(order) {
      return order === 'compact' ? this.data.compactCounts : this.data.counts;
    }

    getCollectionNum(order = 'original') {
      return Object.keys(this.#getCollection(order)).filter((key) => key !== '0').length;
    }

    getCollectionState(count, order = 'original') {
      return this.#getCollection(order)[count];
    }

    getCollectionPages(pageSize, order = 'original') {
      const pages = new Set();
      for (const key of Object.keys(this.#getCollection(order))) {
        const count = Number(key);
        // 一覧は1通りから始まるので、0通りはページの判定に含めない。
        if (Number.isSafeInteger(count) && count > 0) pages.add(Math.floor((count - 1) / pageSize));
      }
      return [...pages].sort((a, b) => a - b);
    }

    saveCollectionState(count, states) {
      if (app.common.maxX !== app.common.defaultMaxX) return;
      if (app.common.maxY !== app.common.defaultMaxY) return;

      elems.notice.innerHTML = '<br>';
      const prev = this.data.counts[count];
      const current = this.#statesToArray(states);
      let changed = false;
      if (prev === undefined || compareBits(prev, current) > 0) {
        if (String(count) !== '0') elems.notice.innerHTML = prev === undefined ? 'New!<br>' : 'Update!<br>';
        this.data.counts[count] = current.slice();
        changed = true;
      }
      const compactPrev = this.data.compactCounts[count];
      if (compactPrev === undefined || comp(compactPrev, current) > 0) {
        this.data.compactCounts[count] = current.slice();
        changed = true;
      }
      if (changed) this.#save();

      function comp(a, b) {
        function score(rows) {
          let cells = 0;
          let minX = 7;
          let maxX = -1;
          let minY = 6;
          let maxY = -1;
          rows.forEach((row, y) => {
            for (let x = 0; x < 7; x++) {
              if (!(row & (1 << x))) continue;
              cells++;
              minX = Math.min(minX, x);
              maxX = Math.max(maxX, x);
              minY = Math.min(minY, y);
              maxY = Math.max(maxY, y);
            }
          });
          return [cells, cells ? (maxX - minX + 1) * (maxY - minY + 1) : 0];
        }
        const sa = score(a);
        const sb = score(b);
        for (let i = 0; i < sa.length; i++) {
          if (sa[i] !== sb[i]) return sa[i] - sb[i];
        }
        return compareBits(a, b);
      }

      function compareBits(a, b) {
        if (a.length < b.length) return -1;
        if (a.length > b.length) return 1;

        for (let i = a.length - 1; i >= 0; i--) {
          if (a[i] < b[i]) return -1;
          if (a[i] > b[i]) return 1;
        }
        return 0;
      }
    }
  }

  window.app = window.app || {};
  const savedata = new Savedata();
  window.app.savedata = savedata;
})();
