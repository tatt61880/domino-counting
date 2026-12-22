(function () {
  'use strict';
  const VERSION_TEXT = 'v' + '2026.12.12';

  const app = window.app;
  const elems = app.elems;
  const common = app.common;

  let pointerId = null;
  let drawingState = null;
  let previous = null;
  let strokeBefore = null;
  const historyLimit = 100;
  const undoStack = [];
  const redoStack = [];
  let repeat = null;
  const snapshot = () => ({
    states: common.states.map((row) => row.slice()),
    analysis: common.getAnalysis(),
  });

  app.editBoard = (states) => {
    finishStroke();
    remember(snapshot());
    restore({ states });
  };

  document.addEventListener('DOMContentLoaded', onloadApp);
  return;
  // ==========================================================================

  function onloadApp() {
    elems.version.textContent = VERSION_TEXT;
    setupHeader();
    const author = document.querySelector('.profile-icon');
    author.disabled = false;
    author.addEventListener('click', (event) => {
      if (pointerId === null && !repeat && !document.getElementById('header-animation')) app.playAuthorAnimation(author, event.detail > 0);
    });
    setupTouchFeedback();

    if (new URLSearchParams(location.search).has('backup')) {
      document.getElementById('main-inner').classList.add('backup');
      elems.collections.button.addEventListener('click', copySavedataToClipboard);
      elems.collections.button.textContent = 'バックアップ';
      elems.collections.button.removeAttribute('aria-haspopup');
      return;
    }

    if (common.maxX !== common.defaultMaxX || common.maxY !== common.defaultMaxY) {
      elems.collections.button.classList.add('hide');
    }

    elems.collections.button.addEventListener('click', app.dialog.collections.show);
    elems.collections.dialog.addEventListener('click', (event) => {
      if (event.target === elems.collections.dialog) app.dialog.collections.close();
    });
    setupButton(elems.collections.close, app.dialog.collections.close, '閉じる');
    setupButton(elems.collections.pagesize, app.dialog.collections.togglePagesize, '表示件数切り替え');
    setupRepeatButton(elems.collections.prev, app.dialog.collections.prevPage, '前のページ');
    setupRepeatButton(elems.collections.next, app.dialog.collections.nextPage, '次のページ');
    elems.collections.dialog.addEventListener('close', stopRepeat);
    document.getElementById('collection-order').addEventListener('change', app.dialog.collections.refresh);
    document.getElementById('skip-empty-pages').addEventListener('change', app.dialog.collections.refresh);
    document.addEventListener('keydown', (event) => {
      if (!elems.collections.dialog.open || event.target.tagName === 'SELECT') return;
      if (event.key === 'ArrowLeft') app.dialog.collections.prevPage();
      else if (event.key === 'ArrowRight') app.dialog.collections.nextPage();
      else if (event.key === 'Home') app.dialog.collections.firstPage();
      else return;
      event.preventDefault();
    });
    if (common.maxY > common.maxX) elems.svg.classList.add('portrait');
    // Safariで盤面上のタッチ移動をページスクロールへ渡さない。
    for (const type of ['touchstart', 'touchmove']) {
      elems.svg.addEventListener(
        type,
        (event) => {
          if (event.cancelable) event.preventDefault();
        },
        { passive: false },
      );
    }
    elems.svg.addEventListener('pointerdown', pointerdown);
    elems.svg.addEventListener('pointermove', pointermove);
    elems.svg.addEventListener('pointerup', finishStroke);
    elems.svg.addEventListener('pointercancel', finishStroke);
    elems.svg.addEventListener('lostpointercapture', finishStroke);
    window.addEventListener('blur', () => {
      finishStroke();
      stopRepeat();
    });
    window.matchMedia('(orientation: portrait)').addEventListener('change', stopRepeat);
    window.screen.orientation?.addEventListener('change', stopRepeat);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopRepeat();
    });
    elems.highlightIslands.addEventListener('change', updateSvg);
    document.addEventListener('domino-result', () => {
      if (elems.highlightIslands.checked) updateSvg();
      if (elems.collections.dialog.open) app.dialog.collections.refresh();
    });
    setupRepeatButton(document.getElementById('undo'), undo);
    setupRepeatButton(document.getElementById('redo'), redo);
    document.getElementById('clear').addEventListener('click', () => {
      app.editBoard(common.states.map((row) => row.map(() => common.stateOff)));
    });
    document.getElementById('share-url').addEventListener('click', copyUrl);
    document.getElementById('copy-image').addEventListener('click', copyImage);
    document.getElementById('save-image').addEventListener('click', saveImage);
    const helpDialog = document.getElementById('help-dialog');
    document.getElementById('help-button').addEventListener('click', (event) => {
      helpDialog.showModal();
      // タップやクリックで開いたときは「閉じる」にフォーカス枠を出さない。
      if (event.detail > 0) helpDialog.focus({ preventScroll: true });
      helpDialog.scrollTop = 0;
    });
    helpDialog.addEventListener('click', (event) => {
      if (event.target !== helpDialog) return;
      const { left, right, top, bottom } = helpDialog.getBoundingClientRect();
      if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) {
        helpDialog.close();
      }
    });
    document.getElementById('help-close').addEventListener('click', () => helpDialog.close());
    document.addEventListener('keydown', (event) => {
      if (document.querySelector('dialog[open], #header-animation')) return;
      if (event.target !== elems.highlightIslands && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      }
    });
    // WebKit では pagehide の時点で replaceState しても移動前の履歴に反映されない。
    window.addEventListener(window.navigation?.currentEntry ? 'pagehide' : 'beforeunload', savePageState);
    if (!restorePageState()) {
      updateHistoryButtons();
      update();
    }
  }

  function setupHeader() {
    const header = elems.header;
    const title = header.querySelector('.page-title');
    const icon = document.getElementById('app-icon');
    icon.disabled = false;
    icon.addEventListener('click', () => {
      if (pointerId === null && !repeat && !document.querySelector('dialog[open]')) app.toggleHeaderAnimation(header, icon);
    });

    // 文字を拡大してタイトルが折り返しても、フォーカス先がヘッダーに隠れないようにする。
    new ResizeObserver(() => {
      document.documentElement.style.setProperty('--header-height', `${header.offsetHeight}px`);
    }).observe(header);

    function updateTitleLink() {
      title.toggleAttribute('href', window.scrollY > 0);
    }
    updateTitleLink();
    window.addEventListener('scroll', updateTitleLink);
    window.addEventListener('pageshow', updateTitleLink);
    title.addEventListener('click', (event) => {
      if (!title.hasAttribute('href') || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      window.scrollTo({ top: 0 });
    });
  }

  function stopRepeat() {
    if (!repeat) return;
    clearInterval(repeat.timer);
    repeat.button.classList.remove('pressed');
    repeat = null;
  }

  function setupRepeatButton(button, action, label) {
    let suppressClick = false;
    const isInside = (event) => button.contains(document.elementFromPoint(event.clientX, event.clientY));
    const isCurrent = (event) => repeat?.button === button && repeat.pointerId === event.pointerId;
    const dialog = button.closest('dialog');
    const unavailable = () => button.disabled || button.classList.contains('hide') || document.querySelector('dialog[open]') !== dialog;

    setupButton(
      button,
      (event) => {
        // キー操作や支援技術からの操作は受け付ける。
        if (suppressClick && (event?.detail || event?.pointerType)) return;
        action();
      },
      label,
    );

    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !event.isPrimary || unavailable()) return;
      stopRepeat();
      suppressClick = true;
      // ボタンの外に指が移動しても長押しを続ける。
      button.setPointerCapture(event.pointerId);
      const timer = setInterval(() => {
        if (unavailable()) return stopRepeat();
        repeat.repeated = true;
        action();
        if (unavailable()) stopRepeat();
      }, 300);
      repeat = { button, pointerId: event.pointerId, timer, repeated: false };
    });
    button.addEventListener('pointermove', (event) => {
      if (isCurrent(event) && !event.buttons) stopRepeat();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, (event) => {
        if (!isCurrent(event)) return;
        // タッチでは click が押し始めの座標で届くことがあるので、離した位置で判定する。
        if (type === 'pointerup' && !repeat.repeated && isInside(event)) suppressClick = false;
        stopRepeat();
      });
    }
  }

  // タッチでは :active が指を離すまで反映されない場合がある。
  function setupTouchFeedback() {
    let pressed = null;

    function release(event) {
      if (!pressed || (event.pointerId !== undefined && event.pointerId !== pressed.id)) return;
      pressed.button.classList.remove('pressed');
      pressed = null;
    }

    document.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' || !event.isPrimary || event.button !== 0) return;
      const button = event.target.closest('button:enabled, .button');
      if (!button) return;
      pressed?.button.classList.remove('pressed');
      pressed = { id: event.pointerId, button };
      button.classList.add('pressed');
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      document.addEventListener(type, release, true);
    }
    window.addEventListener('blur', release);
  }

  function setupButton(button, action, label) {
    button.addEventListener('click', action);
    // 通常のbutton要素ではブラウザがEnterとSpaceをクリックに変換する。
    if (button instanceof HTMLButtonElement) return;
    button.setAttribute('role', 'button');
    button.setAttribute('tabindex', '0');
    button.setAttribute('aria-label', label);
    button.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        action();
      }
    });
  }

  function getCursorXY(event) {
    // ドラッグ中にヘッダーの裏に隠れたマスを塗らない。
    if (event.clientY < elems.header.getBoundingClientRect().bottom) return null;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(elems.svg.getScreenCTM().inverse());
    const x = Math.floor(point.x / common.blockSize);
    const y = Math.floor(point.y / common.blockSize);
    if (x < 0 || y < 0 || x >= common.maxX || y >= common.maxY) return null;
    return { x, y };
  }

  function pointerdown(event) {
    if (pointerId !== null || event.button !== 0) return;
    const cur = getCursorXY(event);
    if (!cur) return;
    event.preventDefault();
    pointerId = event.pointerId;
    elems.svg.setPointerCapture(pointerId);
    strokeBefore = snapshot();
    drawingState = common.states[cur.y][cur.x] === common.stateOff ? common.stateOn : common.stateOff;
    previous = null;
    pointermove(event);
  }

  function pointermove(event) {
    if (event.pointerId !== pointerId) return;
    const cur = getCursorXY(event);
    if (!cur) {
      previous = null;
      return;
    }
    let changed = false;
    const start = previous || cur;
    const steps = Math.max(Math.abs(cur.x - start.x), Math.abs(cur.y - start.y));
    for (let i = 0; i <= steps; i++) {
      const ratio = steps === 0 ? 0 : i / steps;
      const x = Math.round(start.x + (cur.x - start.x) * ratio);
      const y = Math.round(start.y + (cur.y - start.y) * ratio);
      if (common.states[y][x] !== drawingState) {
        common.states[y][x] = drawingState;
        changed = true;
      }
    }
    previous = cur;
    if (changed) update();
  }

  function finishStroke(event) {
    if (pointerId === null || (event?.pointerId !== undefined && event.pointerId !== pointerId)) return;
    const id = pointerId;
    pointerId = null;
    if (elems.svg.hasPointerCapture(id)) elems.svg.releasePointerCapture(id);
    if (JSON.stringify(strokeBefore.states) !== JSON.stringify(common.states)) remember(strokeBefore);
    strokeBefore = null;
    previous = null;
  }

  function remember(entry) {
    undoStack.push(entry);
    if (undoStack.length > historyLimit) undoStack.shift();
    redoStack.length = 0;
    updateHistoryButtons();
  }

  function restore({ states, analysis }) {
    for (let y = 0; y < common.maxY; y++) {
      for (let x = 0; x < common.maxX; x++) common.states[y][x] = states[y]?.[x] === common.stateOn ? common.stateOn : common.stateOff;
    }
    update(analysis);
    updateHistoryButtons();
  }

  function undo() {
    finishStroke();
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    restore(undoStack.pop());
  }

  function redo() {
    finishStroke();
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    restore(redoStack.pop());
  }

  function updateHistoryButtons() {
    document.getElementById('undo').disabled = undoStack.length === 0;
    document.getElementById('redo').disabled = redoStack.length === 0;
  }

  function boardString({ states }) {
    return states.map((row) => row.join('')).join('-');
  }

  function savePageState() {
    finishStroke();
    stopRepeat();
    // 計算結果は保存せず、復元した盤面を表示するときに再計算する。
    const domino = {
      board: boardString(common),
      undo: undoStack.map(boardString),
      redo: redoStack.map(boardString),
      highlight: elems.highlightIslands.checked,
    };
    try {
      const entry = window.navigation?.currentEntry;
      if (entry) window.navigation.updateCurrentEntry({ state: { ...entry.getState(), domino } });
      else history.replaceState({ ...history.state, domino }, '');
    } catch (error) {
      console.warn('盤面を履歴に保存できませんでした。', error);
    }
  }

  function restorePageState() {
    if (performance.getEntriesByType('navigation')[0]?.type !== 'back_forward') return false;
    const saved = window.navigation?.currentEntry?.getState()?.domino ?? history.state?.domino;
    if (!Array.isArray(saved?.undo) || !Array.isArray(saved.redo) || saved.undo.length + saved.redo.length > historyLimit) return false;
    const valid = (text) => {
      if (typeof text !== 'string') return false;
      const rows = text.split('-');
      return rows.length === common.maxY && rows.every((row) => row.length === common.maxX && /^[01]+$/.test(row));
    };
    if (![saved.board, ...saved.undo, ...saved.redo].every(valid)) return false;
    const unpack = (text) => ({ states: text.split('-').map((row) => Array.from(row, Number)) });
    undoStack.push(...saved.undo.map(unpack));
    redoStack.push(...saved.redo.map(unpack));
    elems.highlightIslands.checked = saved.highlight === true;
    restore(unpack(saved.board));
    return true;
  }

  async function copyUrl() {
    const url = new URL(location.href);
    url.search = '';
    url.hash = '';
    if (common.maxX !== common.defaultMaxX) url.searchParams.set('w', common.maxX);
    if (common.maxY !== common.defaultMaxY) url.searchParams.set('h', common.maxY);
    url.searchParams.set('s', boardString(common));
    try {
      await navigator.clipboard.writeText(url.href);
      elems.notice.textContent = 'URLをコピーしました';
    } catch {
      window.prompt('盤面の共有URL', url.href);
    }
  }

  async function imageBlob() {
    const clone = elems.svg.cloneNode(false);
    clone.appendChild(common.createImageG());
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const url = URL.createObjectURL(
      new Blob([new XMLSerializer().serializeToString(clone)], {
        type: 'image/svg+xml',
      }),
    );
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = common.blockSize * common.maxX;
      canvas.height = common.blockSize * common.maxY;
      canvas.getContext('2d').drawImage(img, 0, 0);
      return await new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('image')))));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function copyImage() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': imageBlob() })]);
      elems.notice.textContent = '画像をコピーしました';
    } catch {
      elems.notice.textContent = '画像コピーに対応していません。「画像保存」をお使いください';
    }
  }

  async function saveImage() {
    try {
      const url = URL.createObjectURL(await imageBlob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'domino-board.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      elems.notice.textContent = '画像を保存できませんでした';
    }
  }

  function update(analysis) {
    document.getElementById('clear').disabled = !common.states.some((row) => row.includes(common.stateOn));
    common.updateResult(analysis);
    updateSvg();
  }

  function updateSvg() {
    elems.svg.textContent = '';

    elems.svg.setAttribute('width', app.common.blockSize * app.common.maxX);
    elems.svg.setAttribute('height', app.common.blockSize * app.common.maxY);
    elems.svg.setAttribute('viewBox', `0 0 ${common.blockSize * common.maxX} ${common.blockSize * common.maxY}`);

    const g = app.common.createStatesG(app.common.states, app.common.blockSize);
    elems.svg.appendChild(g);
  }

  async function copySavedataToClipboard() {
    const manual = document.getElementById('manual-backup');
    manual.hidden = true;
    if (!app.savedata.reload()) {
      alert('記録を読み込めなかったため、バックアップを中止しました。');
      return;
    }
    const text = app.savedata.getSavedataString();
    const num = app.savedata.getCollectionNum();
    try {
      await navigator.clipboard.writeText(text);
      alert(`コレクションの全データをクリップボードにコピーしました。\nコレクション数: ${num}`);
    } catch {
      const field = document.getElementById('backup-data');
      field.value = text;
      manual.hidden = false;
      field.focus();
      field.select();
    }
  }
})();
