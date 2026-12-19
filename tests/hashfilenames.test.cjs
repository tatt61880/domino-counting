'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('both workers load the same renamed counting script in the Pages build', (t) => {
  const root = path.join(__dirname, '..');
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'domino-pages-'));
  t.after(() => fs.rmSync(dist, { recursive: true, force: true }));
  fs.cpSync(path.join(root, 'src'), path.join(dist, 'src'), { recursive: true });
  fs.copyFileSync(path.join(root, 'index.html'), path.join(dist, 'index.html'));
  execFileSync(process.execPath, [path.join(root, '.github/scripts/hashfilenames.mjs'), dist]);

  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  const read = (file) => fs.readFileSync(path.join(dist, 'src', file), 'utf8');
  const scripts = fs.readdirSync(path.join(dist, 'src'));
  const counting = scripts.find((name) => /^counting\.[0-9a-f]{16}\.js$/.test(name));
  assert.ok(counting);
  for (const name of ['common', 'backup']) {
    const entry = scripts.find((file) => file.startsWith(name + '.'));
    assert.ok(html.includes('./src/' + entry));
    const [, worker] = read(entry).match(/new Worker\('\.\/src\/([^']+)'\)/);
    assert.ok(read(worker).includes(`importScripts('./${counting}')`));
  }
});
