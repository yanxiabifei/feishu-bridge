// Windows 的单实例锁是命名管道：管理员权限启动的主实例，普通权限的第二次点击连不进去，
// 副进程会静默退出（用户看到的就是「点了快捷方式没反应」）。
// 这里用同目录下的一个标记文件补一条单向通道：副进程把唤醒请求写进去，
// 主进程每秒看一眼，变了就把窗口拉出来——文件读写对同用户的跨权限级别是通的。
const fs = require('node:fs');
const path = require('node:path');

const POLL_MS = 1000;

function wakeFile(stateDir) {
  return path.join(stateDir, 'wake.json');
}

// 写失败只返回 false，不抛：副进程本来就要退出了，别再添一个错误弹窗。
function requestWake(stateDir, args = {}) {
  try {
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(wakeFile(stateDir), JSON.stringify({ at: Date.now(), sessionId: args.sessionId || null }));
    return true;
  } catch {
    return false;
  }
}

function readWake(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// 只认「启动之后发生的变化」：启动前留下的旧文件是上一次没处理完的点击，不能补弹一次。
function watchWake(stateDir, onWake, { interval = POLL_MS } = {}) {
  const file = wakeFile(stateDir);
  let last = readWake(file);
  const timer = setInterval(() => {
    const now = readWake(file);
    if (now === null || now === last) return;
    last = now;
    let payload = {};
    try { payload = JSON.parse(now) || {}; } catch { /* 内容坏了就当一次普通唤出 */ }
    onWake(payload);
  }, interval);
  if (typeof timer.unref === 'function') timer.unref(); // 别拦着进程退出
  return () => clearInterval(timer);
}

module.exports = { wakeFile, requestWake, watchWake };
