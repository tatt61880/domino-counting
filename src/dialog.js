(function () {
  'use strict';
  const isBrowser = typeof window !== 'undefined';
  if (!isBrowser) return;

  const app = window.app;
  console.assert(app.elems !== undefined);
  console.assert(app.savedata !== undefined);
  console.assert(app.svg !== undefined);

  const elems = app.elems;
  const svg = app.svg;

  const dialog = {
    collections: {
      show: showCollectionsDialog,
      prevPage: () => goToPage(prevPage),
      nextPage: () => goToPage(nextPage),
      close: closeCollectionsDialog,
      togglePagesize: toggleCollectionsPagesize,
      refresh: updateCollectionsDialog,
      firstPage: () => goToPage(0),
    },
  };

  // --------------------------------------------------------------------------

  const pagesize20 = 20;
  const pagesize100 = 100;
  let pagesize = pagesize20;
  let page = 0;
  let prevPage;
  let nextPage;

  function goToPage(target) {
    if (target === undefined) return;
    page = target;
    updateCollectionsDialog();
  }

  function toggleCollectionsPagesize() {
    const firstIndex = page * pagesize;
    pagesize = pagesize === pagesize20 ? pagesize100 : pagesize20;
    goToPage(Math.floor(firstIndex / pagesize));
  }

  function showCollectionsDialog() {
    updateCollectionsDialog();
    elems.collections.dialog.showModal();
    const { dialog, close, num } = elems.collections;
    dialog.scrollTop = 0;
    // 高さが足りないときは、矢印キーで登録基準が変わらないように件数にフォーカスする。
    (dialog.scrollHeight <= dialog.clientHeight ? close : num).focus({ preventScroll: true });
  }

  function updateCollectionsDialog() {
    window.getSelection().removeAllRanges();
    const order = document.getElementById('collection-order').value;
    const num = app.savedata.getCollectionNum(order);
    elems.collections.num.innerText = `コレクション数: ${num}`;

    if (document.getElementById('skip-empty-pages').checked) {
      const pages = app.savedata.getCollectionPages(pagesize, order);
      // 現在のページが空なら次の登録ページへ、次がなければ最後の登録ページへ移る。
      const index = pages.findIndex((p) => p >= page);
      const current = index === -1 ? pages.length - 1 : index;
      page = pages[current] ?? 0;
      prevPage = pages[current - 1];
      nextPage = pages[current + 1];
    } else {
      prevPage = page > 0 ? page - 1 : undefined;
      nextPage = page + 1;
    }
    elems.collections.prev.classList.toggle('hide', prevPage === undefined);
    elems.collections.next.classList.toggle('hide', nextPage === undefined);

    const focusedId = elems.collections.dialogSvg.contains(document.activeElement) ? document.activeElement.id : null;
    elems.collections.dialogSvg.innerHTML = '';
    const COLS = pagesize === pagesize20 ? 5 : 10;
    const ROWS = pagesize / COLS;
    const HEIGHT = pagesize === pagesize20 ? 90 : 36;
    const WIDTH = pagesize === pagesize20 ? 90 : 45;

    elems.collections.dialogSvg.setAttribute('width', WIDTH * COLS);
    elems.collections.dialogSvg.setAttribute('height', HEIGHT * ROWS);
    elems.collections.dialogSvg.setAttribute('viewBox', `0 0 ${WIDTH * COLS} ${HEIGHT * ROWS}`);

    for (let i = page * pagesize; i < (page + 1) * pagesize; i++) {
      const count = i + 1;
      addCell(count, i);
    }

    // 別タブの保存で一覧を描き直しても、操作中の通り数にフォーカスを残す。
    if (focusedId) (document.getElementById(focusedId) ?? elems.collections.close).focus({ preventScroll: true });

    function addCell(count, i) {
      const g = svg.createG();
      elems.collections.dialogSvg.appendChild(g);

      const x = (i % COLS) * WIDTH;
      const y = Math.floor((i % pagesize) / COLS) * HEIGHT;
      g.setAttribute('transform', `translate(${x},${y})`);

      const rect = app.svg.createRect(1, {
        x: 0,
        y: 0,
        width: WIDTH,
        height: HEIGHT,
        fill: '#ffffff',
        stroke: '#dddddd',
      });
      rect.setAttribute('stroke-width', '2');
      rect.setAttribute('rx', '5');
      rect.setAttribute('ry', '5');
      g.appendChild(rect);

      const sss = app.savedata.getCollectionState(count, order);
      const sameCount = String(count) === app.common.getResult();
      const sameBoard =
        sss !== undefined &&
        app.common.states.every(
          (row, y) => row.reduce((mask, cell, x) => mask + (cell === app.common.stateOn ? 2 ** x : 0), 0) === (sss[y] || 0),
        );
      if (sameBoard) rect.setAttribute('fill', '#dcecff');
      if (sss === undefined) {
        if (pagesize === pagesize20) {
          const titleColor = '#dd6b00';
          const text = app.svg.createText(1, {
            x: WIDTH / 2,
            y: HEIGHT / 2,
            text: '?',
            fill: titleColor,
          });
          text.setAttribute('font-size', '32px');
          g.appendChild(text);
        }
        rect.setAttribute('fill', '#fff0dd');
      } else {
        const states = sss.map((row) => {
          const state = [];
          for (let bits = row; bits > 0 && state.length < app.common.maxX; bits >>= 1) state.push(bits & 1);
          return state;
        });

        const gStates = app.common.createStatesG(states, (WIDTH - 14) / app.common.maxX);
        gStates.setAttribute('transform', `translate(7,5)`);
        g.appendChild(gStates);

        g.id = `collection-${count}`;
        g.classList.add('button');
        g.setAttribute('role', 'button');
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-label', `${count}通りの盤面を開く`);
        gStates.style.pointerEvents = 'none';
        const load = () => {
          if (!sameBoard) app.editBoard(states);
          closeCollectionsDialog();
        };
        g.addEventListener('click', load);
        g.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            load();
          }
        });
      }

      {
        const y = pagesize === pagesize20 ? HEIGHT - 9 : HEIGHT / 2 + 2;
        const text = app.svg.createText(1, {
          x: WIDTH / 2,
          y,
          text: count,
          fill: sameCount ? '#cc3300' : '#000000',
        });
        if (pagesize === pagesize20) {
          text.setAttribute('font-size', '16px');
        } else {
          text.setAttribute('font-size', '12px');
          text.setAttribute('opacity', '0.5');
        }
        g.appendChild(text);
      }
    }
  }

  function closeCollectionsDialog() {
    elems.collections.dialog.close();
    elems.collections.button.focus();
  }

  window.app = window.app || {};
  window.app.dialog = dialog;
})();
