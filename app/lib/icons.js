const path = require('node:path');

// 托盘、窗口、exe 共用同一份图标。ico 里带 16/20/24/32 等尺寸，Windows 按 DPI 自选，
// 不要再单独维护一张 32×32 的小图——那样托盘看起来会和程序图标不一样。
// 小尺寸帧必须是 DIB（BMP），只有 256 能用 PNG：electron-packager 把 ico 原样写进 exe 的
// RT_ICON，PNG 帧会让资源管理器/任务栏认不出，显示成通用图标。
function trayIconCandidates(assetsDir) {
  return [path.join(assetsDir, 'icon.ico'), path.join(assetsDir, 'icon.png')];
}

// 打包后托盘交给系统自己渲染：App.getFileIcon 给的就是资源管理器/任务栏那张 16 或 32，
// 不会再出现「nativeImage 只取 ico 里最大的 256 帧、缩到托盘就发虚」的问题。
function shellTrayIconSize(scaleFactor) {
  return Number(scaleFactor) > 1 ? 'normal' : 'small';
}

module.exports = { trayIconCandidates, shellTrayIconSize };
