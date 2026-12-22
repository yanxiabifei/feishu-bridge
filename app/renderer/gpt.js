(() => {
  const el = key => document.getElementById('gpt-' + key);
  const panel = document.getElementById('gpt');
  let state, pending = false;
  async function update(action) {
    if (pending) return;
    pending = true;
    const buttons = panel.querySelectorAll('button');
    buttons.forEach(b => { b.disabled = true; });
    try {
      if (action !== 'status') el('status').textContent = '处理中…';
      const s = await window.bridge.gpt(action);
      state = s;
      const active = s.proxy === 'ours';
      el('status').textContent = s.busy ? '恢复中…' : s.proxy === 'other' ? '其他代理使用中' :
        s.occupied ? '端口占用，规则未验证' : active ? (s.live ? '分流已启用' : '代理异常') : '已暂停';
      el('power').textContent = active ? '暂停分流' : '启用分流';
      el('node').textContent = s.live?.node || '未检测到 GPT 节点';
      el('count').textContent = s.live ? s.live.count + ' 个候选节点 · 故障自动切换' : '请检查 mihomo 服务与配置';
      el('auto').setAttribute('aria-checked', String(s.auto));
      el('tip').textContent = !s.startup ? '飞书桥开机启动已关闭，请先在托盘菜单开启。' :
        s.auto ? '随飞书桥启动，确认本地代理就绪后启用。' : '下次登录时不自动启动 GPT 分流。';
      el('error').textContent = s.error || (s.occupied ? '请检查占用 7897 的服务和规则，已保留原代理设置。' : !s.installed ? '请检查 state/mihomo 中的程序与 config.gpt.yaml。' :
        s.proxy === 'other' ? '检测到其他系统代理，已保留原设置。' : '');
      el('rules').textContent = s.live ? s.live.domains.length + ' 条规则 · 其余直连' : '规则未验证';
      el('domains').replaceChildren(...(s.live?.domains || []).map(d => {
        const item = document.createElement('code');
        item.textContent = d;
        return item;
      }));
    } catch {
      state = null;
      el('status').textContent = '读取失败，请刷新';
    } finally {
      pending = false;
      el('refresh').disabled = false;
      el('power').disabled = !state || state.busy || state.occupied || state.proxy === 'other' || (!state.installed && state.proxy !== 'ours');
      el('auto').disabled = !state || state.busy || (!state.auto && (!state.installed || !state.startup));
    }
  }
  el('power').onclick = () => update(state.proxy === 'ours' ? 'off' : 'on');
  el('auto').onclick = () => update(state.auto ? 'disable' : 'enable');
  el('refresh').onclick = () => update('status');
  panel.addEventListener('refresh', () => update('status'));
  setInterval(() => { if (!panel.hidden && !document.hidden) update('status'); }, 15000);
})();
