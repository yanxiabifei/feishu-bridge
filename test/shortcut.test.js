const test = require('node:test');
const assert = require('node:assert');

const { shortcutTarget } = require('../scripts/make-shortcut');

test('shortcutTarget：快捷方式直接拉起 wt 跑 fb new，工作目录即会话目录', () => {
  const t = shortcutTarget({
    wtExe: 'C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe',
    nodeExe: 'C:\\Program Files\\nodejs\\node.exe',
    fbJs: 'D:\\feishu-bridge\\bin\\fb.js',
    dir: 'D:\\工作\\demo',
    title: '飞书桥',
  });

  assert.strictEqual(t.target, 'C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe');
  assert.strictEqual(
    t.arguments,
    'new-tab --title "飞书桥" -d "D:\\工作\\demo" -- "C:\\Program Files\\nodejs\\node.exe" "D:\\feishu-bridge\\bin\\fb.js" new',
  );
  assert.strictEqual(t.workingDirectory, 'D:\\工作\\demo');
});
