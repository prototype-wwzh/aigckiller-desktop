// 一次性打包 Windows / macOS / Linux 三个平台的免安装目录，并生成压缩包
// 产物：release/AIGCkiller-<platform>-<arch>/ 以及 release/ 下同名压缩包（Linux 为 .tar.gz，其余为 .zip）
// 说明：不使用 asar，保证 Python 脚本可以直接读取 vendor/ 下的规则文档与脚本；
//      macOS 包在 Windows 上交叉打包，未签名 / 未公证（首次打开需右键 → 打开）。
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const out = path.join(root, 'release');
fs.mkdirSync(out, { recursive: true });

// 国内网络下默认走 npmmirror 下载各平台 Electron 运行时，可用环境变量覆盖
process.env.ELECTRON_MIRROR ||= 'https://npmmirror.com/mirrors/electron/';

const TARGETS = [
  { platform: 'win32', arch: 'x64' },
  { platform: 'linux', arch: 'x64' },
  // macOS 单独处理：在 macOS 主机上由打包器直接生成；在 Windows / Linux 上交给 scripts/package-macos.py 做 zip 级交叉打包
  { platform: 'darwin', arch: 'x64' },
  { platform: 'darwin', arch: 'arm64' },
];

// 可选：只打包指定平台，例如 node scripts/package.mjs win32 darwin
const only = process.argv.slice(2);
const want = (platform) => only.length === 0 || only.includes(platform);

const keep = ['/dist', '/dist-electron', '/vendor', '/resources', '/package.json', '/LICENSE', '/THIRD_PARTY_NOTICES.md', '/legal'];
const ignore = (p) => {
  const rel = '/' + p.replace(/\\/g, '/').replace(/^\/+/, '');
  if (rel === '/') return false;
  if (keep.some((k) => rel === k || rel.startsWith(k + '/'))) return false;
  // 运行时依赖已全部打进 main.cjs 与渲染包，这里只保留 small 的生产依赖兜底
  if (rel.startsWith('/node_modules')) {
    return !/\/node_modules\/(marked|dompurify)(\/|$)/.test(rel);
  }
  return true;
};

const APP_COPYRIGHT = 'Copyright (c) 2026 prototype-wwzh. All rights reserved.';
const pyBin = process.env.ACG_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

// 打包前刷新第三方许可证原文汇总文件（写入 legal/THIRD-PARTY-NOTICES.txt）
{
  const r = spawnSync(pyBin, [path.join(root, 'scripts', 'build-legal.py')], { stdio: 'inherit', cwd: root });
  if (r.status !== 0) throw new Error('生成 THIRD-PARTY-NOTICES.txt 失败');
}

const winMeta = {
  CompanyName: 'prototype-wwzh',
  FileDescription: 'AIGCkiller 桌面版',
  ProductName: 'AIGCkiller',
  InternalName: 'AIGCkiller',
  OriginalFilename: 'AIGCkiller.exe',
};

const built = [];
const darwinTargets = [];
for (const t of TARGETS) {
  if (!want(t.platform)) continue;
  // macOS 在非 macOS 主机上走 Python 交叉打包（Windows 无法创建 .app 内符号链接，打包器会跳过）
  if (t.platform === 'darwin' && process.platform !== 'darwin') {
    darwinTargets.push(t);
    continue;
  }
  const iconFile = t.platform === 'win32' ? 'icon.ico' : t.platform === 'darwin' ? 'icon.icns' : 'icon.png';
  const icon = path.join(root, 'resources', iconFile);
  console.log(`\n[package] 正在打包 ${t.platform}-${t.arch} …`);
  const appPaths = await packager({
    dir: root,
    out,
    name: 'AIGCkiller',
    executableName: 'AIGCkiller',
    appVersion: pkg.version,
    appCopyright: APP_COPYRIGHT,
    platform: t.platform,
    arch: t.arch,
    icon: fs.existsSync(icon) ? icon : undefined,
    asar: false,
    prune: true,
    overwrite: true,
    ignore,
    appBundleId: 'com.aigckiller.desktop',
    appCategoryType: 'public.app-category.productivity',
    ...(t.platform === 'win32' ? { win32metadata: winMeta } : {}),
  });
  if (!appPaths.length) {
    console.warn(`[package] 打包器跳过了 ${t.platform}-${t.arch}`);
    continue;
  }
  // 把许可证、版权声明、用户必读与第三方声明写入包根目录并立即自检
  for (const arg of ['--write-dir', '--check-dir']) {
    const lr = spawnSync(pyBin, [path.join(root, 'scripts', 'package_legal.py'), arg, appPaths[0]], { stdio: 'inherit', cwd: root });
    if (lr.status !== 0) throw new Error(`写入/核验包根许可文件失败：${appPaths[0]}`);
  }
  built.push({ ...t, folder: path.basename(appPaths[0]) });
  console.log(`[package] 完成：${appPaths.join(', ')}`);
}

// macOS 交叉打包：读取官方 darwin 运行时 zip，在 zip 层面改名、改 Info.plist、替换图标并注入应用文件
if (darwinTargets.length) {
  const py = process.env.ACG_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  const r = spawnSync(py, [path.join(root, 'scripts', 'package-macos.py'), ...new Set(darwinTargets.map((t) => t.arch))], { stdio: 'inherit', cwd: root });
  if (r.status !== 0) {
    console.error('[package] macOS 交叉打包失败（可单独运行 python scripts/package-macos.py 查看原因）');
    process.exitCode = 1;
  }
}

// 生成压缩包
// - Windows / macOS：用 Windows 自带 bsdtar（或系统 tar）按扩展名自动选 zip，保留 macOS 可执行权限
// - Linux：Windows 上直接压缩会丢失 Unix 权限位，改由 scripts/package-linux-tar.py 写入 0755 / 4755 / 0644 后打成 tar.gz
const bsdtar = process.platform === 'win32' ? 'C:////Windows////System32////tar.exe' : 'tar';
const py = pyBin;
for (const b of built) {
  let archive;
  if (b.platform === 'linux') {
    archive = path.join(out, `${b.folder}-v${pkg.version}.tar.gz`);
    const r = spawnSync(py, [path.join(root, 'scripts', 'package-linux-tar.py'), out, b.folder, archive], { encoding: 'utf8', cwd: root });
    if (r.status !== 0) {
      console.warn(`[package] Linux 压缩失败（可手动运行 python scripts/package-linux-tar.py）：${(r.stderr || r.stdout || '').trim().slice(0, 300)}`);
      continue;
    }
    console.log(`[package] 压缩包：${path.relative(root, archive)}（${(fs.statSync(archive).size / 1024 / 1024).toFixed(1)} MB）`);
    continue;
  }
  archive = path.join(out, `${b.folder}-v${pkg.version}.zip`);
  if (fs.existsSync(archive)) fs.rmSync(archive, { force: true });
  const r = spawnSync(bsdtar, ['-a', '-cf', archive, '-C', out, b.folder], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0 && fs.existsSync(archive)) {
    console.log(`[package] 压缩包：${path.relative(root, archive)}（${(fs.statSync(archive).size / 1024 / 1024).toFixed(1)} MB）`);
  } else {
    console.warn(`[package] 压缩失败（可手动压缩 ${b.folder}）：${(r.stderr || r.stdout || '').trim().slice(0, 200)}`);
  }
}
// Windows NSIS 安装向导程序（Setup.exe）：自动创建桌面快捷方式、开始菜单项与卸载程序
let setupExePath = '';
if (want('win32')) {
  console.log('\n[package] 正在构建 Windows 安装向导程序（NSIS Setup.exe）…');
  const ebCli = path.join(root, 'node_modules', 'electron-builder', 'cli.js');
  const ebEnv = {
    ...process.env,
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    ELECTRON_MIRROR: process.env.ELECTRON_MIRROR,
    ELECTRON_BUILDER_BINARIES_MIRROR: process.env.ELECTRON_BUILDER_BINARIES_MIRROR || 'https://npmmirror.com/mirrors/electron-builder-binaries/',
  };
  delete ebEnv.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(process.execPath, [ebCli, '--win', 'nsis', '--x64', '--publish', 'never', '--config', path.join(root, 'electron-builder.yml')], {
    stdio: 'inherit',
    cwd: root,
    env: ebEnv,
  });
  if (r.status !== 0) {
    throw new Error(`Windows 安装向导构建失败（electron-builder 返回码 ${r.status}）`);
  }
  setupExePath = path.join(out, `AIGCkiller-Setup-${pkg.version}.exe`);
  if (!fs.existsSync(setupExePath)) {
    throw new Error(`未找到构建生成的安装程序：${setupExePath}`);
  }
  // 校验安装程序内嵌元数据版权与名称，并确认未残留旧占位作者名
  const exeBuf = fs.readFileSync(setupExePath);
  if (exeBuf.includes(Buffer.from('AIGCkiller Desktop Contributors', 'utf16le')) || exeBuf.includes(Buffer.from('AIGCkiller Desktop Contributors', 'utf8'))) {
    throw new Error('安装程序内嵌了旧 CompanyName');
  }
  console.log(`[package] Windows 安装向导：${path.relative(root, setupExePath)}（${(fs.statSync(setupExePath).size / 1024 / 1024).toFixed(1)} MB）`);
}

console.log('\n[package] 全部完成：' + built.map((b) => b.folder).join('、') + (darwinTargets.length ? '、' + darwinTargets.map((t) => `AIGCkiller-darwin-${t.arch}-v${pkg.version}.zip`).join('、') : '') + (setupExePath ? '、' + path.basename(setupExePath) : ''));

// 生成 SHA256SUMS.txt 并对发布压缩包做 GPG 分离签名（.asc），随后自动验签自检
const sr = spawnSync(py, [path.join(root, 'scripts', 'sign-release.py')], {
  stdio: 'inherit',
  cwd: root,
  env: { ...process.env, PYTHONUTF8: '1' },
});
if (sr.status !== 0) {
  console.warn('[package] 发布签名或自检返回非零，请单独运行 python scripts/sign-release.py --verify 查看详情');
}
