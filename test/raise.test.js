const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { raiseWindow } = require('../app/lib/raise');

// 立即执行延迟回调，模拟「一拍之后」
const now = (fn) => { fn(); return 0; };

function fakeWindow({ minimized = false } = {}) {
  const calls = [];
  return {
    calls,
    isDestroyed: () => false,
    isMinimized: () => minimized && !calls.includes('restore'),
    restore: () => calls.push('restore'),
    minimize: () => calls.push('minimize'),
    show: () => calls.push('show'),
    hide: () => calls.push('hide'),
    focus: () => calls.push('focus'),
    setAlwaysOnTop: (on) => calls.push(`top:${on}`),
  };
}

test('最小化的窗口还原并聚焦，不再多闪一次', () => {
  const win = fakeWindow({ minimized: true });
  raiseWindow(win, now);
  const i = (op) => win.calls.indexOf(op);
  assert.ok(i('restore') >= 0, '应还原最小化窗口');
  assert.ok(i('restore') < i('show'), '先还原再显示');
  assert.ok(i('top:true') < i('show'), '显示前置顶，防止被别的窗口盖住');
  assert.ok(i('top:false') > i('focus'), '聚焦后取消置顶');
  assert.ok(!win.calls.includes('minimize'), '还原本身就是激活，不必再最小化');
});

test('可见窗口一律用「最小化再还原」抢前台', () => {
  // Electron 的 isFocused() 在被别的程序盖住时仍可能报 true，不能当判据，
  // 所以这里刻意让它一直返回 false，验证兜底不依赖它也能走完。
  const win = fakeWindow();
  raiseWindow(win, now);
  const i = (op) => win.calls.indexOf(op);
  assert.ok(i('show') >= 0 && i('focus') >= 0, '先正常显示并聚焦');
  assert.ok(i('minimize') > i('focus'), '聚焦后再最小化');
  assert.ok(win.calls.lastIndexOf('restore') > i('minimize'), '最小化后还原');
  assert.ok(win.calls.lastIndexOf('show') > win.calls.lastIndexOf('restore'), '还原后重新显示');
  assert.ok(win.calls.lastIndexOf('focus') > win.calls.lastIndexOf('show'), '显示后重新聚焦');
});

test('窗口已销毁时什么都不做', () => {
  let touched = 0;
  const win = {
    isDestroyed: () => true,
    isMinimized: () => { touched += 1; return false; },
    isFocused: () => false,
    restore: () => { touched += 1; },
    minimize: () => { touched += 1; },
    show: () => { touched += 1; },
    hide: () => { touched += 1; },
    focus: () => { touched += 1; },
    setAlwaysOnTop: () => { touched += 1; },
  };
  raiseWindow(win, now);
  assert.strictEqual(touched, 0);
});

test('main.js：新建控制台在 did-finish-load 里抬窗口，不挂 ready-to-show', () => {
  // 冷启动时 ready-to-show 可能一直不触发，窗口出来了却没人抬它 —— 用户以为点了没反应。
  const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');
  const start = main.indexOf('function openPicker');
  assert.ok(start > 0, '找不到 openPicker');
  const block = main.slice(start, start + 2500);

  assert.ok(block.includes('did-finish-load'), '抬窗口要挂在一定会触发的 did-finish-load 上');
  assert.ok(block.includes('raiseWindow(win)'), '控制台加载完要拉到前台');
  assert.ok(!block.includes("once('ready-to-show'"), 'ready-to-show 冷启动不来，不能当抬窗口的时机');
});
