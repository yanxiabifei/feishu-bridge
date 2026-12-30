// 已退役：旧版「关窗后别再被手机消息拉起来」的暂停标记，随窗口兜底一起退出。
// 现在只有 app/main.js 还在写/清，没有读取方；保留是为了兼容旧版本混跑。
const fs = require('node:fs');
const path = require('node:path');

function isPaused(file) {
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Boolean(doc) && doc.autoLaunchPaused === true;
  } catch {
    // 文件不存在 / 损坏都按「没暂停」处理：坏数据不能把弹窗永久锁死
    return false;
  }
}

function setPaused(file, paused) {
  if (!paused) {
    try { fs.rmSync(file, { force: true }); } catch { /* 本来就没有 */ }
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ autoLaunchPaused: true }));
  fs.renameSync(tmp, file);
}

module.exports = { isPaused, setPaused };
