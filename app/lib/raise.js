// 把窗口拉到用户眼前。
// Windows 前台锁会无视 focus()：窗口明明可见、只是被别的程序盖住时，
// Electron 的 isFocused() 还可能照样报 true，所以不能拿它当判据。
// 「最小化再还原」能真正激活窗口（最小化的窗口直接走 restore）。
function raiseWindow(win, schedule = setTimeout) {
  if (!win || win.isDestroyed()) return;
  const wasMinimized = win.isMinimized();
  if (wasMinimized) win.restore();
  win.setAlwaysOnTop(true);
  win.show();
  win.focus();
  win.setAlwaysOnTop(false);
  // 已经是最小化过再还原的，restore 本身就是激活，不必再闪一次
  if (wasMinimized) return;
  schedule(() => {
    if (!win || win.isDestroyed()) return;
    win.minimize();
    schedule(() => {
      if (!win || win.isDestroyed()) return;
      win.restore();
      win.show();
      win.focus();
    }, 80);
  }, 120);
}

module.exports = { raiseWindow };
