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

  function compareCompact(a, b) {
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

  function updateRecord(records, count, rows, compare) {
    if (records[count] !== undefined && compare(records[count], rows) <= 0) return false;
    records[count] = rows;
    return true;
  }

  function mergeRecords(data, records) {
    for (const [count, rows] of Object.entries(records.counts)) {
      updateRecord(data.counts, count, rows, compareBits);
    }
    for (const [count, rows] of Object.entries(records.compactCounts)) {
      updateRecord(data.compactCounts, count, rows, compareCompact);
    }
  }

  class Savedata {
    data = { counts: {}, compactCounts: {} };
    #pending = null;

    constructor() {
      this.reload();
      window.addEventListener('storage', (event) => {
        if (event.key !== LOCAL_STORAGE_KEY && event.key !== null) return;
        if (this.reload() && elems.collections.dialog.open) app.dialog.collections.refresh();
      });
    }

    // 別のタブの最新データに、このタブでまだ保存できていない変更だけを反映する。
    #readLatest() {
      const data = readSavedata();
      if (this.#pending) mergeRecords(data, this.#pending);
      return data;
    }

    reload() {
      try {
        this.data = this.#readLatest();
        if (!this.#pending) elems.saveWarning.textContent = '';
        return true;
      } catch {
        if (!this.#pending) elems.saveWarning.textContent = '記録を読み込めませんでした。';
        return false;
      }
    }

    #write(backupData = null) {
      const write = () => {
        if (!this.#pending && !backupData) return;
        const data = this.#readLatest();
        if (backupData) mergeRecords(data, backupData);
        // 書き込みに失敗した復元内容が、その後の自動保存に混ざらないようにする。
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
        this.data = data;
        this.#pending = null;
        elems.saveWarning.textContent = '';
      };
      // 通常の保存と復元で同じロックを使い、読み直しから書き込みまでをタブ間で直列化する。
      if (window.navigator?.locks) return window.navigator.locks.request(LOCAL_STORAGE_KEY, write);
      return write();
    }

    async restoreBackupData(backupData) {
      return this.#write(backupData);
    }

    async #save() {
      if (!this.#pending) return;
      try {
        await this.#write();
      } catch {
        elems.saveWarning.textContent = '記録を保存できません。画面を閉じると未保存の記録は失われます。';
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

      const prev = this.data.counts[count];
      const current = this.#statesToArray(states);
      const original = updateRecord(this.data.counts, count, current, compareBits);
      const compact = updateRecord(this.data.compactCounts, count, current, compareCompact);
      elems.recordNotice.textContent = '';
      if ((original || compact) && String(count) !== '0') elems.recordNotice.textContent = prev === undefined ? 'New!' : 'Update!';

      if (original || compact) {
        this.#pending ??= { counts: {}, compactCounts: {} };
        if (original) this.#pending.counts[count] = current;
        if (compact) this.#pending.compactCounts[count] = current;
      }
      // 同じ盤面でも、前回保存に失敗した記録があれば再試行する。
      this.#save();
    }
  }

  window.app = window.app || {};
  const savedata = new Savedata();
  window.app.savedata = savedata;
})();
