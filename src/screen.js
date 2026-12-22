const { Terminal } = require('@xterm/headless');
const { SerializeAddon } = require('@xterm/addon-serialize');

const BRACKET_OPEN = '\x1b[200~';
const BRACKET_CLOSE = '\x1b[201~';

// 提示符必须锚定行首：Claude Code 用 ❯(U+276F)，Codex 用 ›(U+203A)
const PROMPT_RE = /^\s*[❯›]\s*/;
// 输入框下方的状态栏/页脚形状（页脚允许出现在提示符行下方）
const STATUS_RE = /(shift\+tab|for shortcuts|bypass permissions|esc to interrupt|\bctrl\+[a-z]\b|^\s*[─━]{3,}\s*$)/i;
// 菜单/确认弹窗的提示关键字，出现即不当作输入框
const MENU_RE = /esc to cancel|enter to confirm|enter to select|↑\/↓|to navigate/i;

function createScreen({
  cols = 120,
  rows = 30,
  // scrollback 决定保留多少历史行：每行约 1.4KB（120 列），5000 行约 7MB/会话；
  // snapshot 最多只用 40 行，故默认降到 1000，仍可按需覆盖。
  scrollback = 1000,
  quietMs = 400,
  now = () => Date.now(),
  terminalFactory = (opts) => new Terminal(opts),
} = {}) {
  // allowProposedApi 必须为 true，否则访问 term.buffer 会直接抛错
  const term = terminalFactory({ cols, rows, scrollback, allowProposedApi: true });
  // 镜像窗口连上来时要把当前画面补给它。直接重放原始字节流会撞上「连上后已经在收
  // 实时 data」的时序，序列化视口不会重也不会漏。
  let serializeAddon = null;
  if (typeof term.loadAddon === 'function') {
    serializeAddon = new SerializeAddon();
    term.loadAddon(serializeAddon);
  }
  let lastDataAt = 0;
  let pendingWrites = 0;
  let disposed = false;

  // 读取 y <= endRow 的末尾 n 个物理行（保留 isWrapped，供折行拼接/续行判定）
  function readLines(endRow, n) {
    const buf = term.buffer.active;
    const end = Math.max(0, endRow);
    const start = Math.max(0, end - n + 1);
    const out = [];
    for (let y = start; y <= end; y += 1) {
      const line = buf.getLine(y);
      if (line) {
        out.push({
          text: line.translateToString(true),
          wrapped: line.isWrapped,
        });
      }
    }
    return out;
  }

  // 输入检测用的尾部窗口：以视口底部为终点（而不是光标行），
  // 因为 Claude Code 的状态页脚可能渲染在光标所在输入行的下方。
  // 视口比 n 行高时（比如 156x41 的终端标签页），开场画面画在视口顶部、
  // 提示符离底部超过 n 行，固定 n 行会漏掉提示符——窗口至少覆盖整个视口。
  function inputTail(n) {
    const buf = term.buffer.active;
    const viewportRows = term.rows || buf.cursorY + 1;
    const end = buf.baseY + Math.max(0, viewportRows - 1);
    const out = readLines(end, Math.max(n, viewportRows));
    while (out.length > 0 && out[out.length - 1].text === '') out.pop();
    return out;
  }

  function lastPromptIndex(lines) {
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      if (PROMPT_RE.test(lines[i].text)) return i;
    }
    return -1;
  }

  const screen = {
    write(data) {
      if (disposed) return Promise.resolve();
      pendingWrites += 1;
      lastDataAt = now();
      return new Promise((resolve) => {
        term.write(data, () => {
          pendingWrites -= 1;
          resolve();
        });
      });
    },

    get bracketedPasteMode() {
      return Boolean(term.modes && term.modes.bracketedPasteMode);
    },

    bracketedPaste(text) {
      return screen.bracketedPasteMode
        ? `${BRACKET_OPEN}${text}${BRACKET_CLOSE}`
        : text;
    },

    isReady() {
      // 必须「无待解析写入」且「距最后一次写入静默满 quietMs」
      return (
        !disposed &&
        pendingWrites === 0 &&
        lastDataAt > 0 &&
        now() - lastDataAt >= quietMs
      );
    },

    snapshot({ lines = 40 } = {}) {
      if (disposed) return '';
      const buf = term.buffer.active;
      // alternate buffer 的光标可能不在底部，按整屏取；普通缓冲保持 baseY + cursorY
      const end =
        buf.type === 'alternate'
          ? buf.length - 1
          : buf.baseY + buf.cursorY;
      const physical = readLines(end, lines);
      while (physical.length > 0 && physical[physical.length - 1].text === '') {
        physical.pop();
      }
      const out = [];
      for (const line of physical) {
        if (line.wrapped && out.length > 0) out[out.length - 1] += line.text;
        else out.push(line.text);
      }
      return out.join('\n');
    },

    // 当前视口的 ANSI 序列化，供镜像窗口 attach 时还原画面。
    // 默认不带 scrollback：窗口只需要「现在屏幕上是什么」，重放 1000 行既慢又没用。
    serialize({ scrollback = 0 } = {}) {
      if (disposed || !serializeAddon) return '';
      try {
        return serializeAddon.serialize({ scrollback });
      } catch {
        return '';
      }
    },

    inputLine() {
      if (disposed) return '';
      const lines = inputTail(30);
      const idx = lastPromptIndex(lines);
      if (idx < 0) return '';
      // 提示符之后的内容，并拼接长草稿自动折行产生的续行
      let out = lines[idx].text.replace(PROMPT_RE, '');
      for (let i = idx + 1; i < lines.length; i += 1) {
        if (!lines[i].wrapped) break;
        out += lines[i].text;
      }
      return out.trim();
    },

    inInputBox() {
      if (disposed) return false;
      const lines = inputTail(30);
      const idx = lastPromptIndex(lines);
      if (idx < 0) return false;
      // Codex 在恢复历史时提前绘制输入框；这时尚未决定是否要弹出目录信任菜单。
      if (/^\s*›/.test(lines[idx].text) &&
          lines.slice(0, idx).some(l => /^\s*Resuming session(?:…|\.\.\.)\s*$/.test(l.text))) return false;
      // 菜单/确认弹窗的提示关键字：只扫描提示符下方的非折行页脚。
      // 草稿本身（提示符行）和自动折行产生的续行都属于输入内容，不能拿来判菜单。
      for (let i = idx + 1; i < lines.length; i += 1) {
        if (!lines[i].wrapped && MENU_RE.test(lines[i].text)) return false;
      }
      // 提示符之后的每个非空物理行，要么是折行续行，要么是状态页脚；
      // 弹窗选项（"Yes, I trust this folder"）与菜单项（"2. No..."）都不满足。
      for (let i = idx + 1; i < lines.length; i += 1) {
        const line = lines[i];
        if (!line.text.trim()) continue;
        // Codex 的模型和目录状态栏会随版本变化，只接受明确的模型前缀和分隔符。
        if (/^\s*›/.test(lines[idx].text) && /^\s*gpt-[\w.-]+\s+[^·]*·\s*\S/i.test(line.text)) continue;
        if (line.wrapped) continue;
        if (STATUS_RE.test(line.text)) continue;
        return false;
      }
      return true;
    },

    resize(nextCols, nextRows) {
      if (!disposed) term.resize(nextCols, nextRows);
    },

    // dispose 契约：之后 write() 静默丢弃、isReady() 恒为 false、resize() 无操作
    dispose() {
      if (disposed) return;
      disposed = true;
      term.dispose();
    },

    get lastDataAt() {
      return lastDataAt;
    },
  };

  return screen;
}

module.exports = { createScreen };
