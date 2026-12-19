(function () {
  'use strict';

  self.importScripts('counting.js');

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  // 保存済みデータの読み込みと違い、ファイル内の記録が1件でも不正なら復元しない。
  function validRecords(records, checked = {}) {
    if (!isObject(records)) return false;
    for (const [count, rows] of Object.entries(records)) {
      if (!Array.isArray(rows) || rows.length < 1 || rows.length > 6) return false;
      if (!rows.every((row) => Number.isInteger(row) && row >= 0 && row < 128)) return false;
      while (rows.length > 1 && rows.at(-1) === 0) rows.pop();
      if (Array.isArray(checked[count]) && checked[count].join() === rows.join()) continue;

      const states = rows.map((row) => Array.from({ length: 7 }, (_, x) => (row >> x) & 1));
      if (self.analyzeDomino(states).count !== count) return false;
    }
    return true;
  }

  function parseBackup(file) {
    if (!isObject(file)) return null;
    // ?backup でコピーした従来のJSONには日付と外枠がない。
    const wrapped = Object.hasOwn(file, 'backupData');
    if (wrapped && (typeof file.yyyymmdd !== 'string' || !/^\d{8}$/.test(file.yyyymmdd))) return null;
    const data = wrapped ? file.backupData : file;
    if (!isObject(data) || !validRecords(data.counts)) return null;
    const { counts, compactCounts = counts } = data;
    if (compactCounts !== counts && !validRecords(compactCounts, counts)) return null;
    return { yyyymmdd: wrapped ? file.yyyymmdd : null, backupData: { counts, compactCounts } };
  }

  self.onmessage = (event) => {
    try {
      self.postMessage(parseBackup(JSON.parse(event.data)));
    } catch {
      self.postMessage(null);
    }
  };
})();
