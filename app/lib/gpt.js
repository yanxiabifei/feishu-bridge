const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { execFile, spawn } = require('node:child_process');
const run = require('node:util').promisify(execFile);
const delay = require('node:timers/promises').setTimeout;
// 固定到项目私有目录，避免从启动时的工作目录查找可执行文件。
function runtimeFolder(appRoot) {
  const root = path.basename(appRoot) === 'app.asar' ? path.resolve(appRoot, '../../../..') : appRoot;
  return path.join(root, 'state', 'mihomo');
}
const folder = runtimeFolder(path.resolve(__dirname, '../..'));
const profile = path.join(folder, 'config.gpt.yaml');
const engine = path.join(folder, 'mihomo.exe');
const target = '127.0.0.1:7897';
const domains = ['openai.com','chatgpt.com','chat.com','oaistatic.com','oaiusercontent.com',
  'sora.com','openai.org','openaiapi-site.azureedge.net','openai.com.cdn.cloudflare.net'];
const registry = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
const options = { windowsHide: true, timeout: 5000 };
const reg = (...args) => run(path.join(process.env.SystemRoot,'System32','reg.exe'),args,options);

function validRules(rules) {
  return Array.isArray(rules) && rules.length === domains.length + 1 &&
    rules.at(-1) === 'MATCH,DIRECT' && domains.every((d,i) => rules[i] === 'DOMAIN-SUFFIX,' + d + ',GPT');
}
function installed() {
  try {
    const c = JSON.parse(fs.readFileSync(profile,'utf8').replace(/^\uFEFF/,''));
    return fs.existsSync(engine) && c.mode === 'rule' && !c['allow-lan'] && !c.tun?.enable &&
      c['external-controller'] === '127.0.0.1:9099' && c['mixed-port'] === 7897 && validRules(c.rules);
  } catch { return false; }
}
async function proxyState() {
  const { stdout } = await reg('query',registry);
  if (/^\s*AutoConfigURL\s+REG_SZ\s+\S/im.test(stdout)) return 'other';
  if (!/^\s*ProxyEnable\s+REG_DWORD\s+0x1\s*$/im.test(stdout)) return 'off';
  return /^\s*ProxyServer\s+REG_SZ\s+127\.0\.0\.1:7897\s*$/im.test(stdout) ? 'ours' : 'other';
}
async function setProxy(enabled) {
  const state = await proxyState();
  if (state === 'other') throw Error('已有其他系统代理或自动配置，未接管。');
  if (enabled === (state === 'ours')) return;
  if (enabled) await reg('add',registry,'/v','ProxyServer','/t','REG_SZ','/d',target,'/f');
  await reg('add',registry,'/v','ProxyEnable','/t','REG_DWORD','/d',enabled?'1':'0','/f');
  const notify = 'Add-Type -Namespace Bridge -Name WinInet -MemberDefinition \x27[System.Runtime.InteropServices.DllImport("wininet.dll")] public static extern bool InternetSetOption(System.IntPtr h,int op,System.IntPtr b,int len);\x27; foreach($n in 39,37){[void][Bridge.WinInet]::InternetSetOption([IntPtr]::Zero,$n,[IntPtr]::Zero,0)}';
  await run(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),
    ['-NoProfile','-NonInteractive','-Command',notify],options);
}
function listening(port) {
  return new Promise(resolve => {
    const s = net.connect(port,'127.0.0.1');
    const finish = ok => { s.destroy(); resolve(ok); };
    s.setTimeout(900,()=>finish(false)).once('error',()=>finish(false)).once('connect',()=>finish(true));
  });
}
async function api(route) {
  const r = await fetch('http://127.0.0.1:9099/'+route, {redirect:'error',signal:AbortSignal.timeout(2000)});
  if (!r.ok) throw Error('控制器无响应');
  return r.json();
}
// 两个端口须属于同一进程，避免把流量交给碰巧占用 7897 的其他软件。
async function sameListener() {
  const { stdout } = await run(path.join(process.env.SystemRoot,'System32','netstat.exe'),['-ano','-p','tcp'],options);
  const owners = new Map();
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^\s*TCP\s+127\.0\.0\.1:(7897|9099)\s+0\.0\.0\.0:0\s+\S+\s+(\d+)\s*$/);
    if (m) owners.set(m[1],m[2]);
  }
  return owners.size === 2 && owners.get('7897') === owners.get('9099');
}
async function live() {
  try {
    if (!await listening(7897) || !await sameListener()) return null;
    const [c,r,g] = await Promise.all(['configs','rules','proxies/GPT'].map(api));
    const rules = r.rules.map(x => x.type === 'DomainSuffix' ? 'DOMAIN-SUFFIX,'+x.payload+','+x.proxy :
      x.type === 'Match' ? 'MATCH,'+x.proxy : '');
    if (!validRules(rules) || c.mode !== 'rule' || c['allow-lan'] || c.tun?.enable ||
      c['mixed-port'] !== 7897 || g.type !== 'Fallback' || !g.all.includes(g.now)) return null;
    return {node:g.now,count:g.all.length,domains};
  } catch { return null; }
}
function launch() {
  return new Promise((resolve,reject) => {
    const child = spawn(engine,['-d',folder,'-f',profile],{cwd:folder,windowsHide:true,stdio:'ignore',detached:true});
    child.once('error',()=>reject(Error('mihomo 启动失败')));
    child.once('spawn',()=>{child.unref();resolve();});
  });
}
async function connect(io = {proxyState,installed,live,listening,launch,setProxy,delay}) {
  if (!io.installed()) throw Error('请检查 state/mihomo 的 GPT 配置和程序。');
  const state = await io.proxyState();
  if (state === 'other') throw Error('已有其他系统代理或自动配置，未接管。');
  const running = await io.live();
  if (!running && await io.listening(7897)) throw Error('端口 7897 已使用，规则未验证。已保留原代理设置。');
  if (!running && state === 'ours') await io.setProxy(false);
  if (!running) {
    if (!await io.listening(7897) && !await io.listening(9099)) await io.launch();
    for (let i=0;i<24;i++) {
      await io.delay(500);
      if (await io.live()) break;
    }
    if (!await io.live()) throw Error('端口或分流规则未通过检查，未启用系统代理。');
  }
  await io.setProxy(true);
}
async function disconnect(io = {installed,live,listening,setProxy}) {
  if (!io.installed()) throw Error('请检查 state/mihomo 的 GPT 配置和程序。');
  if (!await io.live() && await io.listening(7897)) throw Error('端口 7897 已使用，规则未验证。已保留原代理设置。');
  await io.setProxy(false);
}
async function status() {
  if (!installed()) return {proxy:await proxyState(),live:null,installed:false,occupied:false};
  const [proxy,info] = await Promise.all([proxyState(),live()]);
  return {proxy,occupied:!info && await listening(7897),live:info,installed:installed()};
}
module.exports = {runtimeFolder,status,connect,disconnect,validRules,domains};
