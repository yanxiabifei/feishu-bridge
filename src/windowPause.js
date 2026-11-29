// 托盘点「退出」= 关窗口，但守护进程继续跑、手机照常可用。
// 代价是不再自动弹窗，否则用户刚关掉的窗口会被下一条手机消息重新拉起来。
// 标记落盘而不是只放内存：守护进程顺手重启一次，用户的意思也不该丢。
// 下次窗口程序启动（手动点图标或开机自启）时解除——那一刻用户已经同意窗口存在。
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
