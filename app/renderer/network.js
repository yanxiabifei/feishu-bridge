(() => {
  const get = id => document.getElementById(id);
  const panel = get('network');
  const message = get('net-message');
  const search = get('search');
  let state = {}, busy = false;
  function text(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  }
  function show(network, gpt = false) {
    get('gpt').hidden = !gpt;
    get('gpt-tab').setAttribute('aria-pressed', String(gpt));
    if (gpt) get('gpt').dispatchEvent(new Event('refresh'));
    panel.hidden = !network;
    document.body.classList.toggle('network-open', network || gpt);
    get('sessions-tab').setAttribute('aria-pressed', String(!network && !gpt));
    get('network-tab').setAttribute('aria-pressed', String(network));
    if (network) run('status');
  }

  function hosts() {
    const list = get('hosts');
    list.replaceChildren();
    const all = state.hosts || [];
    const matches = all.filter(item => item.host.includes(search.value.trim().toLowerCase()));
    get('count').textContent = search.value ? matches.length + ' / ' + all.length : all.length + ' 个域名';
    for (const item of matches) {
      const row = document.createElement('div');
      const remove = text('button', '移除');
      remove.disabled = busy || all.length === 1;
      remove.setAttribute('aria-label', '移除 ' + item.host);
      remove.onclick = () => run('remove', item.host);
      row.append(text('code', item.host), text('small', item.ip), remove);
      list.append(row);
    }
    if (!matches.length && state.installed) list.append(text('p', '没有匹配的域名'));
  }

  function tile(name, detail, ok) {
    const box = document.createElement('div');
    box.append(text('small', name), text('strong', detail));
    if (ok !== undefined) box.className = ok ? 'healthy' : 'abnormal';
    return box;
  }
  function render() {
    const { installed, metrics = [], watching, notice } = state;
    const up = metrics[0]?.ok;
    get('metrics').replaceChildren(...metrics.map(m => tile(m.name, m.detail, m.ok)));
    get('summary').textContent = !installed ? (state.error ? '不可用' : '未安装') :
      metrics.slice(0, 4).every(m => m.ok) ? '运行正常' : metrics.slice(0, 4).some(m => m.ok) ? '需要检查' : '已暂停';
    get('power').textContent = up ? '暂停' : '启动';
    get('power').dataset.action = up ? 'off' : 'on';
    get('watch').textContent = watching ? '关闭飞书告警' : '开启飞书告警';
    get('watch').dataset.action = watching ? 'stop' : 'watch';
    get('watch-info').textContent = notice || (watching ? '告警已开启 · 每两分钟检测，退出托盘程序后停止。' :
      '检测不发送账号信息。HTTP 401 表示接口可达，不能证明账号已登录。');
    get('hint').textContent = installed ? '仅匹配完整域名。修改会重启中继，影响本机所有程序。' :
      '请在项目根目录用管理员 PowerShell 运行 .\\direct\\install.ps1 安装组件。';
    for (const b of panel.querySelectorAll('button[data-action], #domain, #search')) {
      b.disabled = busy || (!installed && !['check', 'status', 'watch', 'stop'].includes(b.dataset.action));
    }
    hosts();
  }
  async function run(action, host, silent = false) {
    if (busy) return;
    busy = true;
    if (!silent) {
      message.textContent = action === 'check' ? '正在检测三个接口…' : '正在处理…';
      render();
    }
    try {
      const result = await window.bridge.network(action, host);
      if (result.rows) {
        get('probes').replaceChildren(...result.rows.map(r =>
          tile(r.name, (r.ok ? '可达 · ' : '异常 · ') + r.status, r.ok)));
        get('checked').textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
      }
      if (result.hosts) state = result;
      if (action === 'watch' && result.watching) setTimeout(() => run('status', null, true), 3000);
      if (result.hosts && action === 'add' && !result.error) get('domain').value = search.value = '';
      if (!silent || result.error) message.textContent = result.error || (result.cancelled ? '已取消' : '');
    } catch { message.textContent = '操作失败，请刷新重试。'; }
    finally { busy = false; render(); }
  }

  get('gpt-tab').onclick = () => show(false, true);
  window.bridge.onEffect(e => { if (e?.type === 'gpt') show(false, true); });
  get('sessions-tab').onclick = () => show(false);
  get('network-tab').onclick = () => show(true);
  for (const button of panel.querySelectorAll('button[data-action]:not([data-action="add"])')) {
    button.onclick = () => run(button.dataset.action);
  }
  get('add-host').onsubmit = e => { e.preventDefault(); run('add', get('domain').value); };
  search.oninput = hosts;
  window.bridge.onEffect(e => { if (e?.type === 'network') show(true); });
  get('probes').replaceChildren(...['Codex', 'DeepSeek', '飞书'].map(name => tile(name, '待检测')));
  setInterval(() => {
    if (!panel.hidden && !document.hidden && !panel.querySelector('input:focus, #hosts button:focus')) run('status', null, true);
  }, 15000);
})();
