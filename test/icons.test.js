const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { trayIconCandidates, shellTrayIconSize } = require('../app/lib/icons');

const ASSETS = path.join(__dirname, '..', 'app', 'assets');

test('托盘图标和窗口/exe 同源：优先 icon.ico，退回 icon.png', () => {
  const [first, second] = trayIconCandidates(ASSETS);
  assert.strictEqual(first, path.join(ASSETS, 'icon.ico'));
  assert.strictEqual(second, path.join(ASSETS, 'icon.png'));
});

test('icon.ico 带齐托盘要用的尺寸（16/20/24/32）', () => {
  const buf = fs.readFileSync(path.join(ASSETS, 'icon.ico'));
  const count = buf.readUInt16LE(4);
  const sizes = new Set();
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    const w = buf[off] || 256; // ICO 里 0 表示 256
    const h = buf[off + 1] || 256;
    assert.strictEqual(w, h);
    sizes.add(w);
  }
  for (const px of [16, 20, 24, 32]) {
    assert.ok(sizes.has(px), `ICO 缺少 ${px}px，托盘会被缩放糊掉`);
  }
});

test('icon.ico 除 256 外必须是 DIB 帧（PNG 帧打进 exe 后资源管理器认不出）', () => {
  const buf = fs.readFileSync(path.join(ASSETS, 'icon.ico'));
  const count = buf.readUInt16LE(4);
  for (let i = 0; i < count; i += 1) {
    const off = 6 + i * 16;
    const w = buf[off] || 256; // ICO 里 0 表示 256
    const size = buf.readUInt32LE(off + 8);
    const dataOff = buf.readUInt32LE(off + 12);
    const isPng = buf[dataOff] === 0x89 && buf[dataOff + 1] === 0x50;
    if (w === 256) continue;
    assert.ok(!isPng, `${w}px 帧是 PNG：electron-packager 会把它原样塞进 exe 的 RT_ICON， Windows 不认，快捷方式/任务栏会变成通用图标`);
    assert.ok(size > 40, `${w}px 帧太小`);
  }
});

test('托盘图标按 DPI 选系统渲染尺寸：100% 用 16，缩放后 >100% 用 32', () => {
  assert.strictEqual(shellTrayIconSize(1), 'small');
  assert.strictEqual(shellTrayIconSize(1.25), 'normal');
  assert.strictEqual(shellTrayIconSize(1.5), 'normal');
  assert.strictEqual(shellTrayIconSize(2), 'normal');
});

test('打包后托盘用系统渲染的图标，不再直接缩 256 帧', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');
  assert.ok(main.includes('getFileIcon(process.execPath'), '托盘应改用 app.getFileIcon 拿系统渲染结果');
  assert.ok(main.includes('shellTrayIconSize'), '托盘尺寸应按 DPI 选');
});

test('主进程不再单独引用 tray.png', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'app', 'main.js'), 'utf8');
  assert.ok(!main.includes('tray.png'), '托盘直接用 icon.ico / icon.png');
  assert.ok(main.includes('trayIconCandidates'), '托盘图标应走 trayIconCandidates');
});
