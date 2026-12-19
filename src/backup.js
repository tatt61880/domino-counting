(function () {
  'use strict';

  const { savedata } = window.app;
  const status = document.getElementById('backup-status');
  const actions = document.getElementById('backup-actions');
  const save = document.getElementById('save-backup');
  const load = document.getElementById('load-backup');
  const input = document.getElementById('backup-file');
  const confirmation = document.getElementById('restore-confirm');
  const cancel = document.getElementById('restore-cancel');
  const apply = document.getElementById('restore-apply');
  let selected = null;

  save.addEventListener('click', () => {
    save.querySelector('.file-arrow').classList.toggle('flipped');
    try {
      const partial = !savedata.reload();
      if (partial && !Object.keys(savedata.data.counts).length && !Object.keys(savedata.data.compactCounts).length) {
        status.textContent = '記録を読み込めなかったため、バックアップを中止しました。';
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
      status.textContent = partial
        ? '保存済みの記録を読み込めなかったため、この画面の記録だけでファイルを作成しました。'
        : 'バックアップファイルを作成しました。';
    } catch {
      status.textContent = 'バックアップファイルを作成できませんでした。';
    }
  });

  load.addEventListener('click', () => {
    load.querySelector('.file-arrow').classList.toggle('flipped');
    input.value = '';
    input.click();
  });

  // 盤面の編集や通り数の計算を止めずに、ファイルの全記録を検証する。
  async function checkBackup(text) {
    const worker = new Worker('./src/backup-worker.js');
    try {
      return await new Promise((resolve, reject) => {
        worker.onmessage = (event) => resolve(event.data);
        worker.onerror = reject;
        worker.onmessageerror = reject;
        worker.postMessage(text);
      });
    } finally {
      worker.terminate();
    }
  }

  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      status.textContent = '8MB以下のバックアップファイルを選んでください。';
      return;
    }
    save.disabled = load.disabled = true;
    status.textContent = 'ファイルの記録を確認しています…';
    try {
      const backup = await checkBackup(await file.text());
      if (!backup) {
        status.textContent = 'バックアップの形式または記録が正しくありません。';
        return;
      }
      selected = backup.backupData;
      const counts = new Set([...Object.keys(selected.counts), ...Object.keys(selected.compactCounts)]);
      counts.delete('0');
      const date = backup.yyyymmdd?.replace(/(\d{4})(\d{2})(\d{2})/, '$1/$2/$3の') ?? '';
      status.textContent = `${date}記録（${counts.size}種類）を復元しますか？`;
      actions.hidden = true;
      confirmation.hidden = false;
      cancel.focus();
    } catch {
      status.textContent = 'ファイルを確認できませんでした。';
    } finally {
      save.disabled = load.disabled = false;
    }
  });

  function finish(message) {
    selected = null;
    confirmation.hidden = true;
    actions.hidden = false;
    status.textContent = message;
    load.focus({ preventScroll: true });
  }

  cancel.addEventListener('click', () => finish('復元をキャンセルしました。'));
  confirmation.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') cancel.click();
  });
  apply.addEventListener('click', async () => {
    if (!selected) return;
    cancel.disabled = apply.disabled = true;
    try {
      await savedata.restoreBackupData(selected);
      finish('コレクションを復元しました。');
    } catch {
      finish('復元できませんでした。元の記録はそのままです。');
    } finally {
      cancel.disabled = apply.disabled = false;
    }
  });
})();
