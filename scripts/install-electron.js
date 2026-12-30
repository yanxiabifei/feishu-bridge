// electron 45 起 npm 包里不再带 postinstall：npm install 只装 JS 包，不会下载 ~160 MB 的
// 运行时二进制，npm run window / npm run pack 就会报「Electron failed to install correctly」。
// 这里补上这一步。下载失败只警告、不中断安装——守护进程和终端本来就不依赖 Electron。
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const electronDir = path.join(root, 'node_modules', 'electron');
const exe = path.join(electronDir, 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');

if (!fs.existsSync(path.join(electronDir, 'package.json'))) {
  // 依赖还没装（例如 npm ci --omit=dev），没有要补的东西
  process.exit(0);
}

if (process.env.ELECTRON_SKIP_BINARY_DOWNLOAD) {
  console.log('已跳过 Electron 二进制下载（ELECTRON_SKIP_BINARY_DOWNLOAD 已设置）。');
  process.exit(0);
}

if (fs.existsSync(exe)) process.exit(0);

console.log('下载 Electron 运行时（约 160 MB，只有控制台和打包版需要）…');
const result = spawnSync(process.execPath, [path.join(electronDir, 'install.js')], {
  cwd: root,
  stdio: 'inherit',
});

if (result.status !== 0) {
  console.warn('\n⚠️  Electron 运行时没下载成功（多半是网络）。守护进程和终端不受影响，');
  console.warn('   但控制台（npm run window）、桌面快捷方式和 npm run pack 暂时用不了。');
  console.warn('   设置镜像后重跑：ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm run postinstall');
  console.warn('   （PowerShell：先 $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" 再 npm run postinstall）');
  console.warn('   完整环境自检：npm run doctor');
  process.exit(0);
}
