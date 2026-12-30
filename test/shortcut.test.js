const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { packagedExe, shortcutTarget } = require('../scripts/make-shortcut');

test('shortcutTarget：快捷方式直接拉起打包版控制台，不带参数', () => {
  const exe = 'D:\\example\\bridge\\dist\\feishu-bridge-win32-x64\\feishu-bridge.exe';
  const t = shortcutTarget({ exe });

  assert.strictEqual(t.target, exe);
  assert.strictEqual(t.arguments, '');
  assert.strictEqual(t.workingDirectory, path.dirname(exe));
});

test('packagedExe：指向 dist/feishu-bridge-win32-x64 下的 exe', () => {
  assert.strictEqual(
    packagedExe('D:\\example\\bridge'),
    'D:\\example\\bridge\\dist\\feishu-bridge-win32-x64\\feishu-bridge.exe',
  );
});
