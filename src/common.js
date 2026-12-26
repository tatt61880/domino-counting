(function () {
  'use strict';
  const isBrowser = typeof window !== 'undefined';

  const app = window.app;
  console.assert(app.svg !== undefined);

  const stateOff = 0;
  const stateOn = 1;

  const svg = app.svg;

  const option = {};

  const params = new URLSearchParams(location.search);
  for (const key of ['w', 'h']) {
    const value = Number(params.get(key));
    if (Number.isInteger(value) && value >= 1 && value <= 30) option[key] = value;
  }
  option.s = params.get('s');

  const defaultMaxX = 7;
  const defaultMaxY = 6;
  const states = [];
  const maxX = option.w ?? defaultMaxX;
  const maxY = option.h ?? defaultMaxY;
  const blockSize = (() => {
    let res = 60;
    if (maxX > defaultMaxX) {
      res = 460 / maxX;
      if (res < 30) res = 30;
    }
    return res;
  })();

  for (let y = 0; y < maxY; ++y) {
    states[y] = [];
    for (let x = 0; x < maxX; ++x) {
      states[y][x] = stateOff;
    }
  }

  if (option.s) {
    for (let y = 0; y < maxY; ++y) {
      states[y] = [];
      for (let x = 0; x < maxX; ++x) {
        states[y][x] = stateOff;
      }
    }

    let y = 0;
    let x = 0;
    for (const c of stateCharGenerator(option.s)) {
      if (c === '-') {
        y++;
        if (y >= maxY) break;
        x = 0;
      } else {
        if (x >= maxX) continue;
        states[y][x] = c === '1' ? stateOn : stateOff;
        x++;
      }
    }
  }

  function* stateCharGenerator(stateStr) {
    for (let i = 0; i < stateStr.length; ++i) {
      let c = stateStr[i];
      if (c === '(') {
        c = '';
        while (i !== stateStr.length - 1 && stateStr[++i] !== ')') {
          c += stateStr[i];
        }
      }
      yield c;
    }
  }

  const common = {
    states,
    stateOff,
    stateOn,
    blockSize,
    createStatesG,
    updateResult,
    maxX,
    maxY,
    defaultMaxX,
    defaultMaxY,
  };

  let worker;
  let requestId = 0;
  let timeout;
  let startTimer;
  let collectionPending = false;
  let analysis = null;
  // 再計算中もマスの色を保つため、表示には前回確定した判定を使う。
  let colorAnalysis = null;

  function countCells() {
    let numEven = 0;
    let numOdd = 0;
    for (let y = 0; y < maxY; y++) {
      for (let x = 0; x < maxX; x++) {
        if (states[y][x] === stateOn) {
          if ((x + y) % 2 === 0) numEven++;
          else numOdd++;
        }
      }
    }
    return { numEven, numOdd };
  }

  function summarize({ count, numEven, numOdd, islands }) {
    // 履歴には島の一覧を残さず、色分けの対象だけを1マス1ビットで保持する。
    let invalidCells = null;
    if (count === '0') {
      invalidCells = new Uint8Array(Math.ceil((maxX * maxY) / 8));
      for (const island of islands) {
        if (island.count !== '0') continue;
        for (const id of island.cells) invalidCells[id >> 3] |= 1 << (id & 7);
      }
    }
    return { count, numEven, numOdd, invalidCells };
  }

  function applyResult(result) {
    analysis = colorAnalysis = result;
    app.elems.result.textContent = `${result.count}通り`;
    app.savedata.saveCollectionState(result.count, states);
  }

  function updateResult(cachedAnalysis = null) {
    const id = ++requestId;
    clearTimeout(startTimer);
    clearTimeout(timeout);
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      worker = null;
    }
    app.elems.recordNotice.textContent = '';
    app.elems.notice.textContent = '';
    const { numEven, numOdd } = cachedAnalysis ?? countCells();
    app.elems.numEven.textContent = `×${numEven}`;
    app.elems.numOdd.textContent = `×${numOdd}`;

    // コレクションに登録する標準サイズでは、計算の予約から結果の確定まで保存を待つ。
    collectionPending = cachedAnalysis === null && maxX === defaultMaxX && maxY === defaultMaxY;

    // 履歴の結果を使うときも、直前の盤面の計算を止めてから反映する。
    if (cachedAnalysis !== null) {
      applyResult(cachedAnalysis);
      return;
    }
    analysis = null;
    app.elems.result.textContent = '計算中…';
    // Coalesce rapid pointer updates instead of starting a worker per event.
    startTimer = setTimeout(() => {
      let currentWorker;
      const isCurrent = () => id === requestId && worker === currentWorker;
      function finish(data) {
        clearTimeout(timeout);
        currentWorker?.terminate();
        worker = null;
        if (data.error || data.count === null || data.count === undefined) {
          colorAnalysis = null;
          app.elems.result.textContent = data.error ? '計算を実行できませんでした' : '計算量の上限に達しました';
        } else {
          applyResult(summarize(data));
        }
        collectionPending = false;
        document.dispatchEvent(new Event('domino-result'));
      }
      try {
        currentWorker = new Worker('./src/count-worker.js');
        worker = currentWorker;
        currentWorker.onmessage = ({ data }) => {
          if (isCurrent() && data.id === id) finish(data);
        };
        currentWorker.onerror = () => {
          if (isCurrent()) finish({ error: true });
        };
        timeout = setTimeout(() => {
          if (isCurrent()) finish({ count: null });
        }, 5000);
        currentWorker.postMessage({ id, states });
      } catch {
        if (id === requestId) finish({ error: true });
      }
    }, 40);
  }

  common.getResult = () => analysis?.count ?? null;
  common.getAnalysis = () => analysis;
  common.isCollectionPending = () => collectionPending;

  // 画像には現在の盤面で確定した判定だけを使い、未確定のマスは通常色で描く。
  common.createImageG = () => createStatesG(states, blockSize, analysis);

  // 盤面図形を作成
  function createStatesG(states, blockSize, colors = states === common.states ? colorAnalysis : null) {
    const g = svg.createG();
    const lineColor = '#888888';

    const emptyColor = 'none';
    const emptyStroke = 'none';

    const floorColorEven = '#ffbb88';
    const floorColorOdd = '#ffaa88';
    const invalidCells = app.elems.highlightIslands.checked ? colors?.invalidCells : null;
    const floorStroke = '#fd7e00';

    {
      const fill = 'white';
      const stroke = 'none';
      const rect = svg.createRect(blockSize, {
        x: 0,
        y: 0,
        width: maxX,
        height: maxY,
        fill,
        stroke,
      });
      g.appendChild(rect);
    }

    // 点線
    {
      const dotRatio = 1 / 40;
      const size = blockSize * dotRatio;
      const strokeDasharray = `${size} ${4 * size}`;
      for (let y = 1; y < maxY; y++) {
        const line = svg.createLine(blockSize, {
          x1: -0.5 * dotRatio,
          y1: y,
          x2: maxX,
          y2: y,
          stroke: lineColor,
        });

        line.setAttribute('stroke-dasharray', strokeDasharray);
        g.appendChild(line);
      }
      for (let x = 1; x < maxX; x++) {
        const line = svg.createLine(blockSize, {
          x1: x,
          y1: -0.5 * dotRatio,
          x2: x,
          y2: maxY,
          stroke: lineColor,
        });
        line.setAttribute('stroke-dasharray', strokeDasharray);
        g.appendChild(line);
      }
    }

    for (let y = 0; y < maxY; y++) {
      if (states[y] === undefined) break;
      for (let x = 0; x < maxX; x++) {
        if (states[y][x] === undefined) break;
        const id = y * maxX + x;
        const invalid = invalidCells && (invalidCells[id >> 3] & (1 << (id & 7))) !== 0;
        const floorColor = invalid ? ((x + y) % 2 === 0 ? '#c9c9dc' : '#aaaac4') : (x + y) % 2 === 0 ? floorColorEven : floorColorOdd;
        const fill = states[y][x] !== stateOn ? emptyColor : floorColor;
        const stroke = states[y][x] !== stateOn ? emptyStroke : floorStroke;
        const rect = svg.createRect(blockSize, {
          x,
          y,
          width: 1,
          height: 1,
          fill,
          stroke,
        });
        g.appendChild(rect);
      }
    }

    return g;
  }

  if (isBrowser) {
    window.app = window.app || {};
    window.app.common = common;
  }
})();
