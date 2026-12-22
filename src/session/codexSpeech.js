// 优先在本地解析转写文字。只有指向不明的任务查询才尝试一次语义检索。
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const clean = text => String(text || '').normalize('NFKC').toLowerCase()
  .replace(/[\s\p{P}]/gu,'').replace(/飞鼠桥|飞叔桥|飞书乔|feishubridge/g,'飞书桥');
const ordinal = /^(?:第)?(10|[1-9一二两三四五六七八九十])(?:个|条|项|段|号)?$/;
const relative = /^(这个|那个|它|他|这条|刚才那个|刚才这个|上一个)$/;

function parse(body) {
  const explicit = /^codex\s*(查看|关注|接力)\s+([0-9a-f]{6})$/i.exec(body);
  if (explicit) return {action:explicit[1],code:explicit[2].toLowerCase()};
  const text = clean(body).replace(/^(?:请|麻烦|帮我|给我|你|能不能|我想|一下|呃)+/,'');
  const prefix = /^(?:codex|cortex|扣得克斯)/;
  if (/^(?:结束|关闭|关掉|改名)/.test(body.trim())) return null;
  const q = text.replace(prefix,'').replace(/^(?:帮我|给我|请)/,'').replace(/(?:好吗|吧|呢|啊|呀|谢谢)+$/,'')
    .replace(/^把(.+?)(?:接过来|接到手机上|转到手机上)$/,'接力$1')
    .replace(/^给我看一下/,'看看');
  if ((prefix.test(text) && /^(?:打开|查看|看看|列出)?(?:最近的?)?(?:任务|对话|会话)?列表$/.test(q)) ||
      /^(?:看看|查看|列出|有哪些|显示)?(?:最近|现在)(?:的|有)?(?:哪些|什么)?(?:任务|对话|会话)(?:列表|有哪些)?$/.test(q)) return {action:'列表'};
  if (/^(?:停止|取消|不用再|别再)关注(?:了|这个|它)?$/.test(q)) return {action:'停止关注'};
  if (q === '确认接力') return {action:'确认'};
  if (q === '取消接力') return {action:'取消'};
  const lead = /^(查看|看看|看下|看一下|查一下|查查|查询|关注|盯着|接力|接手|接管)(?:一下)?/.exec(q);
  let query = q.replace(lead?.[0] || '', '').replace(prefix,'');
  const end = /(?:现在)?(?:做到哪(?:儿|里|一步)?了|进行到哪(?:儿|里|一步)?了|怎么样了|完成了吗|做完了吗|有什么进展|的?进度|的?状态|的?结果)$/;
  if (!lead && !end.test(query) && !ordinal.test(query)) return null;
  query = query.replace(end,'').replace(/(?:的|这个|那个|这条|那条|任务|项目|对话|会话)+$/,'');
  if (!relative.test(query)) {
    query = query.replace(/^(?:那个|这个|关于|刚才在电脑上聊的|刚刚在电脑上聊的|之前聊的|之前说的|电脑上那个|我说的|我那个|呃)+/, '')
      .replace(/^刚刚$/, '刚才');
  }
  if (!query && lead && relative.test(q.slice(lead[0].length))) query = '这个';
  const action = !lead ? (ordinal.test(q) ? null : '查看') :
    /^接/.test(lead[1]) ? '接力' : /关注|盯着/.test(lead[1]) ? '关注' : '查看';
  return {action,query};
}

function spokenRequest(body) {
  if (body.length < 5 || body.length > 800 || /^(结束|关闭|关掉|改名|取消|不要|别)/.test(body)) return null;
  if (!/(codex|cortex|任务|项目|对话|会话|进展|搞得|做得|弄得|搞完|弄完|做完|做到哪|之前让|让它|让他|接手|接过来|通知我)/i.test(body)) return null;
  return {action:'查看',query:clean(body),unknown:true};
}

function createSelector({list,now,intake}) {
  let menu = [], owner, expires = 0, selected, pending, intent;
  const prompt = '请说「Codex列表」或「看看飞书桥的进度」。';
  function show() {
    return menu.map((it,i)=> (i+1)+'．'+it.title+'  '+it.code).join('\n');
  }
  function allowed(chatId) { return chatId === owner && now() < expires; }
  async function select(chatId, cmd) {
    let {action,query,code} = cmd;
    const confirmation = pending;
    pending = null;
    if (action === '取消') return {message:'已取消接力。'};
    if (action === '停止关注') return {action};
    let item;
    if (action === '确认') {
      if (!allowed(chatId) || !confirmation || now() >= confirmation.until) return {message:'没有待确认的接力。'+prompt};
      return {action:'接力',item:confirmation.item};
    }
    const n = ordinal.exec(query);
    if (code || n || relative.test(query)) {
      if (!allowed(chatId)) return {message:prompt};
      const index = n && (Number(n[1]) || '零一二三四五六七八九十'.indexOf(n[1].replace('两','二')));
      item = code ? menu.find(t=>t.code===code) : n ? menu[index-1] : selected;
      if (!item) return {message:'无法确定是哪段对话。'+prompt};
      action = action || intent || '查看';
    } else {
      if (action !== '列表' && !query) return {message:prompt};
      const threads = await list();
      owner = chatId;
      expires = now()+15*60000;
      selected = null;
      intent = action === '列表' ? '查看' : action;
      const latest = /^(?:最近|最新|刚才)(?:的)?(?:一个|一条|一段)?$/.test(query);
      const fields = t => [t.name,path.win32.basename(t.cwd)].map(clean);
      let matches = threads.filter(t => action === '列表' || latest || fields(t).some(v=>v.includes(query)));
      // 长口述里有多余修饰语时，只列出有连续关键词重合的候选，不自动选择。
      const suggest = !matches.length && query?.length >= 3;
      if (suggest) {
        const grams = new Set();
        for (let i=0;i+3<=Math.min(query.length,180);i++) grams.add(query.slice(i,i+3));
        matches = threads.filter(t=>fields(t).some(v=>[...grams].some(g=>v.includes(g))));
      }
      let recommendation = false;
      let unavailable = false;
      if (intake && threads.length && cmd.body && action !== '列表' && !latest &&
          (cmd.unknown || suggest || matches.length !== 1)) {
        try {
          const result = await intake(cmd.body,threads,now());
          if (result?.numbers.length) {
            const candidates = result.numbers.map(n=>threads[n-1]);
            // 明确的本地多选结果不被模型替换，只允许在原候选中调整顺序。
            if (!suggest && matches.length && !cmd.unknown) {
              matches = [...new Set([...candidates.filter(t=>matches.includes(t)), ...matches])];
            } else {
              matches = candidates;
            }
            if (cmd.unknown) intent = result.intent;
            recommendation = true;
          }
        } catch { unavailable = true; }
      }
      if (unavailable && !matches.length) {
        matches = threads;
        intent = '查看';
      }
      menu = matches
        .map(thread=>({thread,code:randomBytes(3).toString('hex'),
          title:(thread.name || path.win32.basename(thread.cwd) || '未命名').replace(/\s+/g,' ').slice(0,48)}));
      if (!menu.length) return {message:'最近的对话里没有找到匹配项。可说「Codex列表」查看标题。'};
      if (recommendation || unavailable || cmd.unknown || action === '列表' || suggest || (!latest && menu.length > 1)) {
        const intro = unavailable ? '智能接待暂不可用，以下是本地候选。' :
          recommendation ? '你想'+intent+'哪一段？说「第一个」即可。' : '';
        return {message:intro+(intro ? '' : action === '列表' ? '最近的 Codex 对话' : '请选对话，可直接说「第一个」')+
          '（15 分钟内有效）\n'+show()+'\n\n可以说「看看第二个」「关注第一个」「接力第三个」，也可用原来的六位编号。'};
      }
      item = menu[0];
    }
    selected = item;
    intent = null;
    if (action === '接力' && !code) {
      pending = {item,until:now()+60000};
      return {message:'要接力「'+item.title+'」吗？将用原对话创建或复用飞书群。请先停止在桌面输入，再于一分钟内说「确认接力」或「取消接力」。'};
    }
    return {action,item};
  }
  return {select};
}
module.exports = {createSelector,parse,spokenRequest};
