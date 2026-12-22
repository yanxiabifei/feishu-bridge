// 只通过官方本地接口枚举；列表不回传预览、路径、工具参数或对话正文。
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const { spawn } = require('node:child_process');
const { createSelector, parse, spokenRequest } = require('./codexSpeech');

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function listThreads(entry, limit = 10) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [entry, 'app-server', '--listen', 'stdio://'],
      { windowsHide: true, stdio: ['pipe','pipe','ignore'] });
    const reader = readline.createInterface({ input: child.stdout });
    let done = false;
    const timer = setTimeout(() => finish(), 15000);
    function finish(data) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reader.close();
      child.stdin.end();
      const kill = setTimeout(() => child.kill(), 4000);
      kill.unref();
      child.once('close', () => clearTimeout(kill));
      if (Array.isArray(data)) resolve(data.filter(t => UUID.test(t.id) &&
        ['vscode','cli','appServer'].includes(t.source) && t.path && t.cwd)
        .map(({id,name,cwd,path:file,updatedAt}) => ({id,name,cwd,file,updatedAt})));
      else reject(Error('Codex 列表读取失败'));
    }
    const write = msg => child.stdin.write(JSON.stringify(msg) + '\n');
    child.once('error', () => finish());
    child.stdin.on('error', () => finish());
    child.once('close', () => finish());
    reader.on('line', line => {
      if (done) return;
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      if (msg.error) return finish();
      if (msg.id === 1) {
        write({method:'initialized'});
        write({method:'thread/list',id:2,params:{limit,sourceKinds:['vscode','cli','appServer']}});
      } else if (msg.id === 2) finish(msg.result?.data);
    });
    write({method:'initialize',id:1,params:{clientInfo:{name:'feishu_bridge',version:'1.0.0'}}});
  });
}

// 跨进程的 notLoaded 不代表空闲。只读末尾事件；看不到结束标记时禁止接力。
async function latest(thread) {
  const root = await fs.promises.realpath(path.join(process.env.CODEX_HOME || path.join(os.homedir(),'.codex'),'sessions'));
  const file = await fs.promises.realpath(thread.file);
  const rel = path.relative(root,file);
  if (rel.startsWith('..') || path.isAbsolute(rel) || !UUID.test(thread.id) ||
      !file.endsWith(thread.id+'.jsonl')) throw Error('会话路径不匹配');
  const fd = await fs.promises.open(file,'r');
  try {
    const {size} = await fd.stat();
    const buf = Buffer.alloc(Math.min(size, 4*1024*1024));
    const {bytesRead} = await fd.read(buf,0,buf.length,size-buf.length);
    if (bytesRead !== buf.length || buf.at(-1) !== 10) return {status:'未知'};
    return parseEvents(buf.toString('utf8'), size > buf.length);
  } finally { await fd.close(); }
}

function parseEvents(text, partial = false) {
  const lines = text.trimEnd().split('\n');
  for (let i=lines.length-1; i >= Number(partial); i--) {
    if (!lines[i].includes('"event_msg"')) continue;
    let e;
    try { e = JSON.parse(lines[i]); } catch { return {status:'未知'}; }
    if (e.type !== 'event_msg') continue;
    const p = e.payload || {};
    const key = p.turn_id || e.timestamp;
    if (p.type === 'task_started') return {status:'执行中',key};
    if (p.type === 'turn_aborted') return {status:'已中断',key};
    if (p.type === 'task_complete') return {status:'已完成',key,
      reply:typeof p.last_agent_message === 'string' ? p.last_agent_message : ''};
  }
  return {status:'未知'};
}

function createDesktop({entry, send, handoff, intake, list = () => listThreads(entry), read = latest,
  now = Date.now, interval = 5000}) {
  const selector = createSelector({list,now,intake});
  let watcher, timer, busy = false, polling = false;
  function stop() {
    clearInterval(timer);
    watcher = null;
  }
  function replyText(s) {
    if (!s.reply) return s.status;
    return s.status + '\n' + s.reply.slice(0,3000) + (s.reply.length > 3000 ? '\n（长回复已截断）' : '');
  }
  async function poll() {
    const w = watcher;
    if (!w || polling) return;
    if (now() >= w.until) { stop(); return; }
    polling = true;
    try {
      const s = await read(w.thread);
      if (watcher !== w || !s.key || s.status !== '已完成' || s.key === w.key) return;
      await send(w.chatId, 'Codex · ' + w.title + '\n' + replyText(s));
      w.key = s.key;
    } catch { /* 临时占用或发送失败，下一次重试 */ }
    finally { polling = false; }
  }
  async function handle(chatId, body) {
    const request = parse(body) || (intake && spokenRequest(body));
    if (!request) return false;
    if (busy) { await send(chatId,'正在处理上一条 Codex 指令，请稍等。'); return true; }
    busy = true;
    try {
      const {action,item,message} = await selector.select(chatId,{...request,body});
      if (message) {
        await send(chatId,message);
      } else if (action === '停止关注') {
        stop();
        await send(chatId,'已停止关注。');
      } else {
        const s = await read(item.thread);
        if (action === '查看') await send(chatId,item.title+'\n'+replyText(s));
        if (action === '关注' && s.status === '未知') {
          await send(chatId,'暂时无法确认对话状态，请稍后再试。');
        } else if (action === '关注') {
          stop();
          watcher = {...item,key:s.status==='已完成' ? s.key : null,until:now()+86400000};
          timer = setInterval(poll,interval);
          timer.unref();
          await send(chatId,'正在关注「'+item.title+'」，当前'+s.status+'。24 小时内只推送新完成的回复，切换关注或后台重启后结束。可发「Codex停止关注」。');
        }
        if (action === '接力') {
          if (!['已完成','已中断'].includes(s.status)) {
            await send(chatId,'这段对话'+s.status+'，暂不接力。请等桌面任务结束，或说「关注这个」。');
          } else {
            const rec = await handoff(item.thread);
            if (watcher?.thread.id === item.thread.id) stop();
            await send(chatId,'已提交接力，进入「'+rec.chatName+'」后 @机器人 继续。请勿同时在原桌面对话输入。');
          }
        }
      }
    } catch {
      await send(chatId,'Codex 操作未完成。请检查本机 CLI、对话状态和已有会话，或重新发送「Codex列表」。');
    } finally { busy = false; }
    return true;
  }
  return {handle,stop,poll};
}
module.exports = {createDesktop,listThreads,latest,parseEvents,UUID};
