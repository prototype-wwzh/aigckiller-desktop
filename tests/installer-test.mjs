// Windows NSIS 安装向导（Setup.exe）真实安装 → 桌面/开始菜单快捷方式验证 → 已安装程序实测 → 卸载清理验证。
//
// 用法：先运行 npm run package（或 npm run package:win）生成 AIGCkiller-Setup-<版本>.exe，然后：
//   npm run test:installer
//
// 安全与隐私保护设计：
// - 不硬编码任何本机盘符或用户名路径；桌面/开始菜单路径通过 Windows 系统 API（Environment.GetFolderPath）获取（自动兼容 OneDrive 重定向桌面）。
// - 测试前若检测到系统里已经存在 AIGCkiller 的 NSIS 安装记录或同名桌面快捷方式，直接中止，绝不覆盖用户已有的安装。
// - 测试全程在 finally 中执行官方卸载（/S 静默卸载），验证卸载后注册表、快捷方式与安装目录均已清除。
// - 已安装应用的自动化测试使用隔离的 ACG_USERDATA（由 tests/api-mcp-test.mjs 内部创建临时目录），不触碰日常数据。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const SETUP_EXE = process.env.ACG_SETUP_EXE
  ? path.resolve(process.env.ACG_SETUP_EXE)
  : path.join(ROOT, 'release', `AIGCkiller-Setup-${pkg.version}.exe`);
const PY_ENV = process.env.ACG_PYTHON || 'python';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `  (${detail})` : ''}`);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 通过 Base64(UTF-16LE) 编码调用 PowerShell，彻底规避中文 Windows 下命令行编码问题
function ps(script) {
  const b64 = Buffer.from(script, 'utf16le').toString('base64');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', b64], {
    encoding: 'utf8',
    timeout: 60000,
  });
  if (r.status !== 0) {
    throw new Error(`PowerShell 执行失败（退出码 ${r.status}）：${(r.stderr || r.stdout || '').trim()}`);
  }
  return (r.stdout || '').trim();
}

// 查询当前用户 HKCU 下 AIGCkiller 的卸载注册表项（返回 JSON 或 null）。
// 注意：electron-builder 的 NSIS 脚本将安装目录写在软件自身注册表键的 InstallLocation，卸载列表项的 InstallLocation 常为空；
// 因此这里从卸载程序路径（UninstallString）与桌面快捷方式目标路径交叉解析绝对安装目录。
function queryUninstallInfo() {
  const raw = ps(`
    $items = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -and ($_.DisplayName -like 'AIGCkiller*') -and $_.UninstallString }
    if ($items) {
      $u = @($items)[0]
      $un = [string]$u.UninstallString
      $up = if ($un -match '^"([^"]+)"') { $matches[1] } else { ($un -split ' ')[0] }
      $dirFromUn = if ($up) { Split-Path -Parent $up } else { '' }
      $desk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'AIGCkiller.lnk'
      $ws = New-Object -ComObject WScript.Shell
      $deskTarget = if (Test-Path -LiteralPath $desk) { $ws.CreateShortcut($desk).TargetPath } else { '' }
      $dirFromDesk = if ($deskTarget) { Split-Path -Parent $deskTarget } else { '' }
      [PSCustomObject]@{
        DisplayName = $u.DisplayName
        DisplayVersion = $u.DisplayVersion
        UninstallString = $un
        PSChildName = $u.PSChildName
        InstallDirResolved = $(if ($dirFromUn) { $dirFromUn } else { $dirFromDesk })
        DesktopTarget = $deskTarget
      } | ConvertTo-Json -Compress
    }
  `);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed[0] : parsed;
}

function desktopShortcutPath() {
  return ps(`Write-Output (Join-Path ([Environment]::GetFolderPath('Desktop')) 'AIGCkiller.lnk')`);
}

function findStartMenuShortcuts() {
  const raw = ps(`
    $dir = [Environment]::GetFolderPath('Programs')
    $f = Get-ChildItem -Path $dir -Recurse -Filter 'AIGCkiller.lnk' -ErrorAction SilentlyContinue
    if ($f) { @($f.FullName) | ConvertTo-Json -Compress }
  `);
  if (!raw) return [];
  const p = JSON.parse(raw);
  return Array.isArray(p) ? p : [p];
}

function shortcutInfo(lnkPath) {
  const safe = lnkPath.replace(/'/g, "''");
  const raw = ps(`
    if (Test-Path -LiteralPath '${safe}') {
      $ws = New-Object -ComObject WScript.Shell
      $sc = $ws.CreateShortcut('${safe}')
      [PSCustomObject]@{ TargetPath = $sc.TargetPath; IconLocation = $sc.IconLocation } | ConvertTo-Json -Compress
    }
  `);
  return raw ? JSON.parse(raw) : null;
}

async function waitFor(cond, timeoutMs, label) {
  const t0 = Date.now();
  for (;;) {
    if (await cond()) return;
    if (Date.now() - t0 > timeoutMs) throw new Error(`等待超时：${label}`);
    await sleep(1000);
  }
}

function runUninstaller(uninstallCmd) {
  // UninstallString 形如 "C:\\...\\Uninstall AIGCkiller.exe"（可能带引号）
  let exe = uninstallCmd.trim();
  const m = exe.match(/^"([^"]+)"/);
  if (m) exe = m[1];
  else exe = exe.split(' ')[0];
  if (!fs.existsSync(exe)) {
    // 若卸载程序已随目录移除则不重复执行
    return { code: 0, stdout: '', stderr: 'uninstaller already absent' };
  }
  const r = spawnSync(exe, ['/S'], { encoding: 'utf8', timeout: 180000 });
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

async function main() {
  console.log(`[installer-test] 安装程序路径：${SETUP_EXE}`);
  if (process.platform !== 'win32') {
    throw new Error('安装器实测仅支持在 Windows 上运行');
  }
  if (!fs.existsSync(SETUP_EXE)) {
    throw new Error(`未找到安装程序 ${SETUP_EXE}，请先执行 npm run package:win`);
  }

  // 前置安全检查：不得覆盖用户电脑上已有的 AIGCkiller 安装或桌面快捷方式
  const preReg = queryUninstallInfo();
  const deskLnk = desktopShortcutPath();
  if (preReg || fs.existsSync(deskLnk)) {
    throw new Error(`检测到电脑上已存在 AIGCkiller 安装或桌面快捷方式（注册表=${JSON.stringify(preReg)}，桌面=${deskLnk}），为保护已有环境已中止测试`);
  }

  let installed = false;
  let installedDirSeen = '';
  try {
    console.log('\n[1] 静默安装 Setup.exe（模拟标准安装流程）');
    const r = spawnSync(SETUP_EXE, ['/S'], { encoding: 'utf8', timeout: 300000 });
    check('Setup.exe 静默安装返回退出码 0', r.status === 0, `exitCode=${r.status}`);

    let info = null;
    await waitFor(async () => {
      info = queryUninstallInfo();
      return !!(info && info.InstallDirResolved && path.isAbsolute(info.InstallDirResolved) && fs.existsSync(path.join(info.InstallDirResolved, 'AIGCkiller.exe')));
    }, 120000, '安装完成且注册表与主程序就绪').catch(() => {});
    installed = !!info;
    check('已写入 HKCU 卸载注册表项（系统设置「应用」里可见）', !!info && !!info.UninstallString, info ? `DisplayName=${info.DisplayName} version=${info.DisplayVersion}` : '未找到');

    const installDir = info?.InstallDirResolved || '';
    installedDirSeen = installDir;
    const mainExe = installDir ? path.join(installDir, 'AIGCkiller.exe') : '';
    console.log(`  安装目录：${installDir}`);

    console.log('\n[2] 桌面与开始菜单快捷方式检查');
    if (!installDir || !path.isAbsolute(installDir) || !fs.existsSync(mainExe)) {
      throw new Error(`无法确认已安装主程序的绝对路径（installDir=${installDir}, mainExe=${mainExe}），已中止后续测试并进入卸载清理`);
    }
    // NSIS 安装器后台线程可能晚几百毫秒写完快捷方式，做短轮询等待
    await waitFor(async () => fs.existsSync(deskLnk), 15000, '桌面快捷方式生成').catch(() => {});
    check('桌面已生成 AIGCkiller.lnk', fs.existsSync(deskLnk), deskLnk);
    const dInfo = fs.existsSync(deskLnk) ? shortcutInfo(deskLnk) : null;
    const norm = (s) => path.resolve(String(s || '')).toLowerCase();
    check('桌面快捷方式指向已安装的 AIGCkiller.exe 且配置图标', !!dInfo && norm(dInfo.TargetPath) === norm(mainExe) && !!dInfo.IconLocation, JSON.stringify(dInfo));

    const startLnks = findStartMenuShortcuts();
    check('开始菜单已生成 AIGCkiller.lnk 且指向主程序', startLnks.length >= 1 && startLnks.every((p) => norm(shortcutInfo(p)?.TargetPath) === norm(mainExe)), JSON.stringify(startLnks));

    console.log('\n[3] 安装目录内容与随包保护文件检查');
    const mustInInstallRoot = [
      'AIGCkiller-LICENSE.txt', 'READ-ME-FIRST.txt', 'LICENSE-SUMMARY-ZH.txt',
      'COPYRIGHT-AND-NOTICE.txt', 'THIRD-PARTY-NOTICES.txt', 'VERIFY-SIGNATURE.txt',
      'AIGCkiller-release-key.asc', 'LICENSES.chromium.html',
    ];
    const missingRoot = installDir ? mustInInstallRoot.filter((f) => !fs.existsSync(path.join(installDir, f))) : mustInInstallRoot;
    check('安装目录根包含全部 7 个许可/版权文件、公钥及 Chromium 许可清单', missingRoot.length === 0, missingRoot.join(',') || '全部齐全');
    const elLicTxt = installDir && fs.existsSync(path.join(installDir, 'LICENSE.electron.txt'))
      ? path.join(installDir, 'LICENSE.electron.txt')
      : (installDir ? path.join(installDir, 'LICENSE') : '');
    check('Electron 自带许可文件保留未覆盖', elLicTxt && fs.existsSync(elLicTxt) && fs.readFileSync(elLicTxt, 'utf8').includes('Electron'));
    const ownLic = installDir ? fs.readFileSync(path.join(installDir, 'AIGCkiller-LICENSE.txt'), 'utf8') : '';
    check('安装目录内本软件许可证为专有免费许可（禁售禁改）', ownLic.includes('禁止销售、出售与变相收费') && ownLic.includes('禁止修改、逆向与二次封装'));
    const appPkgPath = installDir ? path.join(installDir, 'resources', 'app', 'package.json') : '';
    const appPkg = fs.existsSync(appPkgPath) ? JSON.parse(fs.readFileSync(appPkgPath, 'utf8')) : null;
    check('安装目录内应用版本为当前版本且许可字段正确', appPkg?.version === pkg.version && appPkg?.license === 'SEE LICENSE IN LICENSE', `version=${appPkg?.version}`);
    check('安装目录内纯 Node MCP 入口与许可 legal 目录齐全', !!installDir && fs.existsSync(path.join(installDir, 'resources', 'app', 'dist-electron', 'mcp-server.cjs')) && fs.existsSync(path.join(installDir, 'resources', 'app', 'legal', 'LICENSE-SUMMARY-ZH.txt')));

    console.log('\n[4] 在已安装的主程序上运行完整 API 与 MCP 37 项测试');
    const apiRun = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'api-mcp-test.mjs')], {
      cwd: ROOT,
      env: { ...process.env, ACG_TEST_EXE: mainExe, ACG_PYTHON: PY_ENV },
      encoding: 'utf8',
      timeout: 600000,
    });
    const tailLines = (apiRun.stdout || '').trim().split(/\r?\n/).slice(-4).join(' | ');
    check('已安装程序完整通过 37 项 API 与 MCP 测试', apiRun.status === 0, `exitCode=${apiRun.status} ${tailLines}`);
    if (apiRun.status !== 0) {
      console.log((apiRun.stdout || '').slice(-3000));
      console.log((apiRun.stderr || '').slice(-1500));
    }
  } finally {
    if (installed || queryUninstallInfo()) {
      console.log('\n[5] 执行官方卸载并验证清理结果');
      const info = queryUninstallInfo();
      if (info) runUninstaller(info.UninstallString);
      try {
        await waitFor(async () => !queryUninstallInfo(), 120000, '卸载完成且注册表项移除');
      } catch (e) {
        console.log(`  [warn] ${e.message}`);
      }
      await sleep(2000);
    }
  }

  const afterReg = queryUninstallInfo();
  check('卸载后 HKCU 卸载注册表项已移除', !afterReg, afterReg ? JSON.stringify(afterReg) : '已清除');
  check('卸载后桌面 AIGCkiller.lnk 已自动删除', !fs.existsSync(deskLnk));
  const leftStart = findStartMenuShortcuts();
  check('卸载后开始菜单 AIGCkiller.lnk 已自动删除', leftStart.length === 0, JSON.stringify(leftStart));
  check('卸载后安装目录内主程序已移除', (() => {
    const defaultDir = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'AIGCkiller', 'AIGCkiller.exe');
    const seenDir = installedDirSeen ? path.join(installedDirSeen, 'AIGCkiller.exe') : '';
    return !fs.existsSync(defaultDir) && (!seenDir || !fs.existsSync(seenDir));
  })());

  console.log(`\n==== 安装向导实测结果：${passed} 通过，${failed} 失败 ====`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error('安装向导测试异常终止：', e);
  try {
    const info = queryUninstallInfo();
    if (info) runUninstaller(info.UninstallString);
  } catch { /* 忽略兜底卸载异常，上面已报错 */ }
  process.exit(1);
});
