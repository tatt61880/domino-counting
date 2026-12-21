(function () {
  'use strict';
  const isBrowser = typeof window !== 'undefined';
  if (!isBrowser) return;

  const app = window.app;
  console.assert(app?.Elems !== undefined);

  const elems = new app.Elems({
    header: 'header',
    version: 'version',
    numOdd: 'num-odd',
    numEven: 'num-even',
    svg: 'main-svg',
    result: 'result',
    highlightIslands: 'highlight-islands',
    recordNotice: 'record-notice',
    notice: 'action-notice',
    saveWarning: 'save-warning',
    saveBackup: 'save-backup',

    collections: {
      button: 'button-collections',
      dialog: 'dialog-collections',
      num: 'collections-num',
      dialogSvg: 'dialog-collections-svg',
      dialogDiv: 'dialog-collections-div',
      close: 'dialog-collections-close',
      prev: 'button-collections-prev',
      next: 'button-collections-next',
      pagesize: 'button-toggle-pagesize',
    },
  });

  window.app = window.app || {};
  window.app.elems = elems;
})();
