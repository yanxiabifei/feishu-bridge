const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const paths = require('./paths');

const targets = [
  ['Codex', 'https://chatgpt.com/backend-api/codex/tasks', [401, 200]],
  ['DeepSeek', 'https://api.deepseek.com/models', [401, 200]],
  ['飞书', 'https://open.feishu.cn/', [200, 301, 302, 404]],
];

async function check(fetchImpl = fetch) {
  return Promise.all(targets.map(async ([name, url, expected]) => {
    try {
      const res = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
      await res.body?.cancel();
      return { name, ok: expected.includes(res.status), status: res.status };
    } catch {
      return { name, ok: false, status: '连接失败' };
    }
  }));
}

// Only a deliberate watch command can contact the configured owner.
function ownerNotifier() {
  const config = require('./config').loadConfig(paths.CONFIG);
  const secret = require('./secrets').createSecretStore({ file: paths.SECRET }).load();
  if (!config.ownerChatId || !config.appId || !secret) throw Error('请先配置飞书桥和通知会话');
  const api = require('./feishu/api').createApi({ appId: config.appId, appSecret: secret });
  return text => api.sendText(config.ownerChatId, text);
}

function transitions(notify) {
  let last = '', consecutive = 0, sent = '';
  return async rows => {
    const problem = rows.filter(r => !r.ok).map(r => r.name).join('、');
    consecutive = problem === last ? consecutive + 1 : 1;
    last = problem;
    if (problem === sent || consecutive < (problem ? 3 : 2)) return;
    await notify(problem ? '飞书桥连续三次检测异常，涉及 ' + problem : '飞书桥网络检测已恢复');
    sent = problem;
  };
}

async function run(args, out) {
  const [action = 'status', ...rest] = args;
  if (action === 'check' || action === 'watch') {
    const update = action === 'watch' && transitions(ownerNotifier());
    for (;;) {
      const rows = await check();
      for (const row of rows) out.write(row.name + ' ' + row.status + (row.ok ? ' 可达' : ' 异常') + '\n');
      if (!update) return rows.every(r => r.ok) ? 0 : 1;
      try { await update(rows); } catch { out.write('通知未送达，下轮重试\n'); }
      await new Promise(resolve => setTimeout(resolve, 120000));
    }
  }
  const commands = ['status','list','on','off','reload','add','remove'];
  if (!commands.includes(action) || rest.length !== (['add','remove'].includes(action) ? 1 : 0)) {
    out.write('fb direct status|list|check|watch|on|off|reload|add 域名|remove 域名\n');
    return 2;
  }
  const dir = path.join(process.env.ProgramW6432 || process.env.ProgramFiles || 'C:\\Program Files', 'FeishuBridgeDirect');
  const ctl = path.join(dir, 'ctl.py');
  if (!fs.existsSync(ctl)) { out.write('尚未安装直连组件\n'); return 1; }
  const python = fs.readFileSync(path.join(dir, 'python.txt'), 'utf8').trim();
  const r = spawnSync(python, ['-I','-B',ctl,action,...rest], { encoding:'utf8', windowsHide:true });
  out.write(r.stdout || r.stderr || '无法启动直连组件\n');
  return r.status ?? 1;
}
module.exports = { run, check, transitions };
