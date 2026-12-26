(function () {
  'use strict';

  const { common, savedata } = window.app;
  const dialog = document.getElementById('backup-dialog');
  const title = document.getElementById('backup-dialog-title');
  const message = document.getElementById('backup-message');
  const question = document.getElementById('restore-question');
  const close = document.getElementById('backup-close');
  const save = window.app.elems.saveBackup;
  const load = document.getElementById('load-backup');
  const input = document.getElementById('backup-file');
  const confirmation = document.getElementById('restore-confirm');
  const cancel = document.getElementById('restore-cancel');
  const apply = document.getElementById('restore-apply');
  let selected = null;
  let checking = null;
  let opener;

  function showMessage(heading, text, { data = null, warning = false } = {}) {
    selected = data;
    title.textContent = heading;
    title.classList.toggle('warning', warning);
    message.textContent = text;
    question.hidden = confirmation.hidden = !selected;
    close.hidden = Boolean(selected);
    if (!dialog.open) dialog.showModal();
    (selected ? cancel : close).focus();
  }

  function warn(text) {
    showMessage('警告', text, { warning: true });
  }

  close.addEventListener('click', () => dialog.close());
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    // 書き込みを開始した後は、結果を表示するまでEscで閉じない。
    if (apply.disabled) event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    checking?.abort();
    selected = null;
    opener.focus({ preventScroll: true });
  });

  save.addEventListener('click', () => {
    opener = save;
    if (common.isCollectionPending()) {
      showMessage('現在の盤面の通り数を計算中です', '計算が終わったら、もう一度お試しください。');
      return;
    }
    save.querySelector('.file-arrow').classList.toggle('flipped');
    try {
      const partial = !savedata.reload();
      if (partial && !Object.keys(savedata.data.counts).length && !Object.keys(savedata.data.compactCounts).length) {
        warn('記録を読み込めなかったため、バックアップを中止しました。');
        return;
      }
      const now = new Date();
      const yyyymmdd = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('');
      const text = JSON.stringify({ yyyymmdd, backupData: savedata.data });
      const link = document.createElement('a');
      link.download = `domino-counting-backup-${yyyymmdd}${partial ? '-partial' : ''}.json`;
      link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      link.click();
      if (partial) {
        warn('保存済みの記録を読み込めなかったため、この画面の記録だけでファイルを作成しました。');
      } else {
        showMessage('バックアップ完了', 'バックアップファイルを作成しました。');
      }
    } catch {
      warn('バックアップファイルを作成できませんでした。');
    }
  });

  load.addEventListener('click', () => {
    load.querySelector('.file-arrow').classList.toggle('flipped');
    input.value = '';
    input.click();
  });

  // 確認中にダイアログを閉じた場合は、ファイルの検証も打ち切る。
  async function checkBackup(file, signal) {
    const text = await file.text();
    signal.throwIfAborted();
    const worker = new Worker('./src/backup-worker.js');
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = (event) => resolve(event.data);
        worker.onerror = reject;
        worker.onmessageerror = reject;
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        worker.postMessage(text);
      });
    } finally {
      worker.terminate();
    }
  }

  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    opener = load;
    if (file.size > 8 * 1024 * 1024) {
      warn('8MB以下のバックアップファイルを選んでください。');
      return;
    }
    const controller = new AbortController();
    checking = controller;
    showMessage('ファイルの確認', 'ファイルの記録を確認しています…');
    try {
      const backup = await checkBackup(file, controller.signal);
      if (controller.signal.aborted || !dialog.open) return;
      if (!backup) {
        warn('バックアップの形式または記録が正しくありません。');
        return;
      }
      const { counts, compactCounts } = backup.backupData;
      const kinds = new Set([...Object.keys(counts), ...Object.keys(compactCounts)]);
      kinds.delete('0');
      const date = backup.yyyymmdd?.replace(/(\d{4})(\d{2})(\d{2})/, '$1/$2/$3の') ?? '';
      showMessage('復元の確認', `${date}記録（${kinds.size}種類）を`, { data: backup.backupData });
    } catch {
      if (!controller.signal.aborted && dialog.open) warn('ファイルを確認できませんでした。');
    } finally {
      if (checking === controller) checking = null;
    }
  });

  apply.addEventListener('click', async () => {
    if (!selected || apply.disabled) return;
    cancel.disabled = apply.disabled = true;
    try {
      await savedata.restoreBackupData(selected);
      showMessage('復元完了', 'コレクションを復元しました。');
    } catch {
      warn('復元できませんでした。元の記録はそのままです。');
    } finally {
      cancel.disabled = apply.disabled = false;
    }
  });
})();
