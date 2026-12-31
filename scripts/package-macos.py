"""在 Windows / Linux 上交叉生成 macOS 应用压缩包（无需管理员权限与符号链接权限）。

思路：不把 Electron 的 macOS 运行时解压到本地（.app 内的 Framework 符号链接在 Windows 上需要管理员权限），
而是直接以 zip 为容器做转换：
  1. 读取官方 electron-v<版本>-darwin-<arch>.zip（自动下载并缓存到 release/.electron-cache）；
  2. 把 Electron.app 改名为 AIGCkiller.app，主程序、各个 Helper、Login Helper 同步改名；
  3. 改写各 Info.plist（bundle id、名称、版本、图标等），替换图标为 resources/icon.icns，删除 default_app.asar；
  4. 在 AIGCkiller.app/Contents/Resources/app/ 写入本项目运行所需文件；
  5. 原样保留所有符号链接条目与 Unix 可执行权限。
产物：release/AIGCkiller-darwin-<arch>-v<版本>.zip（在 macOS 上解压后双击即可，未签名需右键 → 打开）。
用法：python scripts/package-macos.py [x64] [arm64]
"""
from __future__ import annotations

import hashlib
import json
import os
import plistlib
import re
import stat
import struct
import subprocess
import sys
import time
import urllib.request
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from package_legal import expected_app_legal_files, expected_root_files

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "release")
CACHE = os.path.join(OUT, ".electron-cache")

PKG = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf-8"))
VERSION = PKG["version"]
ELECTRON_VERSION = re.sub(r"^[^0-9]*", "", PKG["devDependencies"]["electron"])
ELECTRON_MIRROR = os.environ.get("ELECTRON_MIRROR", "https://npmmirror.com/mirrors/electron/").rstrip("/")

BUNDLE = "AIGCkiller"
BUNDLE_ID = "com.aigckiller.desktop"
HELPER_ID = BUNDLE_ID + ".helper"
APP_DIR = f"{BUNDLE}.app"
OPEN_HELPER_NAME = "Open-AIGCkiller-first-time.command"
OPEN_HELPER_BODY = (
    "#!/bin/bash\n"
    "# AIGCkiller macOS 首次打开辅助脚本：去掉下载隔离属性并启动应用（无需付费证书或公证）\n"
    'cd "$(dirname "$0")" || exit 1\n'
    f'APP="{APP_DIR}"\n'
    'if [ ! -d "$APP" ]; then\n'
    '  echo "找不到 AIGCkiller.app，请把本脚本与 AIGCkiller.app 解压放在同一个文件夹后再运行。"\n'
    '  read -r -p "按回车键关闭窗口..."\n'
    '  exit 1\n'
    "fi\n"
    'xattr -dr com.apple.quarantine "$APP" 2>/dev/null\n'
    'open "$APP"\n'
).encode("utf-8")

# 原 Helper 名 -> (新名称, 标识后缀)；Electron 45 实际包含前 4 个，其余为兼容旧版本保留
HELPERS = {
    "Electron Helper": ("AIGCkiller Helper", ""),
    "Electron Helper (Renderer)": ("AIGCkiller Helper (Renderer)", "(Renderer)"),
    "Electron Helper (Plugin)": ("AIGCkiller Helper (Plugin)", "(Plugin)"),
    "Electron Helper (GPU)": ("AIGCkiller Helper (GPU)", "(GPU)"),
    "Electron Helper EH": ("AIGCkiller Helper EH", "EH"),
    "Electron Helper NP": ("AIGCkiller Helper NP", "NP"),
}
LOGIN_HELPER_OLD = "Electron Login Helper"
LOGIN_HELPER_NEW = f"{BUNDLE} Login Helper"


def log(msg: str) -> None:
    print(f"[macos] {msg}", flush=True)


def download_runtime(arch: str) -> str:
    os.makedirs(CACHE, exist_ok=True)
    name = f"electron-v{ELECTRON_VERSION}-darwin-{arch}.zip"
    dst = os.path.join(CACHE, name)
    if os.path.exists(dst) and os.path.getsize(dst) > 50 * 1024 * 1024:
        log(f"使用已缓存的运行时：{name}")
        return dst
    url = f"{ELECTRON_MIRROR}/{ELECTRON_VERSION}/{name}"
    log(f"下载 {url}")
    tmp = dst + ".part"
    req = urllib.request.Request(url, headers={"User-Agent": "aigckiller-packager"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(tmp, "wb") as f:
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            f.write(chunk)
    os.replace(tmp, dst)
    log(f"下载完成：{os.path.getsize(dst) / 1024 / 1024:.1f} MB")
    return dst


def map_helper_segments(parts: list[str]) -> list[str]:
    """把路径中的旧 Helper 名替换为新名称（目录名与可执行文件名）。"""
    out: list[str] = []
    for i, seg in enumerate(parts):
        prev = parts[i - 1] if i > 0 else ""
        if seg == f"{LOGIN_HELPER_OLD}.app":
            out.append(f"{LOGIN_HELPER_NEW}.app")
        elif seg == LOGIN_HELPER_OLD and prev == "MacOS":
            out.append(LOGIN_HELPER_NEW)
        elif seg.endswith(".app") and seg[:-4] in HELPERS:
            out.append(HELPERS[seg[:-4]][0] + ".app")
        elif prev == "MacOS" and seg in HELPERS:
            out.append(HELPERS[seg][0])
        else:
            out.append(seg)
    return out


def map_entry_name(name: str) -> str:
    trailing = "/" if name.endswith("/") else ""
    parts = [p for p in name.strip("/").split("/")]
    if not parts:
        return name
    if parts[0] == "Electron.app":
        parts[0] = APP_DIR
    parts = map_helper_segments(parts)
    # 主程序：Contents/MacOS/Electron -> Contents/MacOS/AIGCkiller
    if len(parts) >= 3 and parts[-1] == "Electron" and parts[-3:-1] == ["Contents", "MacOS"]:
        parts[-1] = BUNDLE
    return "/".join(parts) + trailing


def is_symlink(zi: zipfile.ZipInfo) -> bool:
    return stat.S_ISLNK((zi.external_attr >> 16) & 0xFFFF)


def has_macho_sig(data: bytes) -> bool:
    if len(data) < 32 or struct.unpack("<I", data[:4])[0] != 0xFEEDFACF:
        return False
    ncmds = struct.unpack("<I", data[16:20])[0]
    off = 32
    for _ in range(ncmds):
        cmd, cmdsize = struct.unpack("<II", data[off : off + 8])
        if cmd == 0x1D:
            return True
        off += cmdsize
    return False


def check_macho_adhoc_pages(data: bytes, label: str, require_sig: bool) -> None:
    """校验 64 位 Mach-O 的 ad-hoc 代码签名代码页哈希完好（仅哈希代码页，未绑定 Info.plist 等外层资源）。"""
    if len(data) < 32 or struct.unpack("<I", data[:4])[0] != 0xFEEDFACF:
        raise SystemExit(f"不是有效的 64 位 Mach-O 二进制：{label}")
    ncmds = struct.unpack("<I", data[16:20])[0]
    off = 32
    lc = None
    for _ in range(ncmds):
        cmd, cmdsize = struct.unpack("<II", data[off : off + 8])
        if cmd == 0x1D:  # LC_CODE_SIGNATURE
            lc = struct.unpack("<II", data[off + 8 : off + 16])
        off += cmdsize
    if not lc:
        if require_sig:
            raise SystemExit(f"缺少 LC_CODE_SIGNATURE（arm64 必须有签名）：{label}")
        return
    dataoff, datasize = lc
    sb = data[dataoff : dataoff + datasize]
    _, _, scount = struct.unpack(">III", sb[:12])
    for i in range(scount):
        _, soff = struct.unpack(">II", sb[12 + i * 8 : 20 + i * 8])
        if struct.unpack(">I", sb[soff : soff + 4])[0] != 0xFADE0C02:  # CSMAGIC_CODEDIRECTORY
            continue
        _, _, flags, hash_offset, _, n_special, n_code, code_limit = struct.unpack(">8I", sb[soff + 4 : soff + 36])
        hash_size, hash_type, _, page_exp = sb[soff + 36], sb[soff + 37], sb[soff + 38], sb[soff + 39]
        if not (flags & 0x2):  # CS_ADHOC
            raise SystemExit(f"不是 ad-hoc 代码签名：{label}")
        if hash_type != 2:
            raise SystemExit(f"非预期的签名哈希类型（期望 SHA-256）：{label}")
        page_size = 1 << page_exp
        for s in range(n_code):
            start = s * page_size
            chunk = data[start : min(start + page_size, code_limit)]
            p = soff + hash_offset + s * hash_size
            if hashlib.sha256(chunk).digest() != sb[p : p + hash_size]:
                raise SystemExit(f"代码页哈希不匹配（二进制被修改导致签名失效）：{label} 第 {s} 页")
        for s in range(1, n_special + 1):
            p = soff + hash_offset - s * hash_size
            if any(sb[p : p + hash_size]):
                raise SystemExit(f"签名绑定了外层特殊资源槽（slot {s}），修改资源后需重新 codesign：{label}")
        return
    raise SystemExit(f"未找到 CodeDirectory 签名槽：{label}")


def rewrite_plist(data: bytes, new_name: str, new_exec: str, identifier: str, display_name: str | None = None) -> bytes:
    pl = plistlib.loads(data)
    pl["CFBundleDisplayName"] = display_name or new_name
    pl["CFBundleExecutable"] = new_exec
    pl["CFBundleIdentifier"] = identifier
    pl["CFBundleName"] = new_name
    pl["CFBundleShortVersionString"] = VERSION
    pl["CFBundleVersion"] = VERSION
    return plistlib.dumps(pl, fmt=plistlib.FMT_XML)


def app_plist_bytes(data: bytes) -> bytes:
    pl = plistlib.loads(data)
    pl.update(
        {
            "CFBundleDisplayName": BUNDLE,
            "CFBundleExecutable": BUNDLE,
            "CFBundleIdentifier": BUNDLE_ID,
            "CFBundleName": BUNDLE,
            "CFBundleShortVersionString": VERSION,
            "CFBundleVersion": VERSION,
            "LSApplicationCategoryType": "public.app-category.productivity",
            "NSHumanReadableCopyright": "Copyright (c) 2026 prototype-wwzh. All rights reserved.",
        }
    )
    # 未使用 asar，去掉默认应用完整性校验信息（否则启动时会校验 default_app.asar）
    pl.pop("ElectronAsarIntegrity", None)
    return plistlib.dumps(pl, fmt=plistlib.FMT_XML)


def helper_plist_bytes(data: bytes, new_name: str, identifier: str) -> bytes:
    return rewrite_plist(data, new_name, new_name, identifier, display_name=new_name)


def project_files() -> list[tuple[str, bytes]]:
    """需要放进 Contents/Resources/app/ 的文件（与 Windows 免安装版保持一致的精简集合）。"""
    files: list[tuple[str, bytes]] = []

    def add(rel: str) -> None:
        full = os.path.join(ROOT, rel)
        if os.path.isfile(full):
            files.append((rel.replace("\\", "/"), open(full, "rb").read()))

    def walk(rel_dir: str) -> None:
        base = os.path.join(ROOT, rel_dir)
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames[:] = sorted(d for d in dirnames if d not in ("__pycache__", ".git"))
            for fn in sorted(filenames):
                if fn.endswith((".pyc", ".log")):
                    continue
                rel = os.path.relpath(os.path.join(dirpath, fn), ROOT)
                add(rel)

    add("package.json")
    add("LICENSE")
    add("THIRD_PARTY_NOTICES.md")
    walk("legal")
    walk("dist")
    add("dist-electron/main.cjs")
    add("dist-electron/preload.cjs")
    add("dist-electron/mcp-server.cjs")
    walk("vendor")
    for f in ("icon.png", "icon.ico", "icon.icns", "icon-256.png"):
        add(f"resources/{f}")
    return files


def build(arch: str) -> str:
    src = download_runtime(arch)
    os.makedirs(OUT, exist_ok=True)
    out_zip = os.path.join(OUT, f"{BUNDLE}-darwin-{arch}-v{VERSION}.zip")
    tmp_zip = out_zip + ".part"
    icon_bytes = open(os.path.join(ROOT, "resources", "icon.icns"), "rb").read()
    app_files = project_files()
    now = time.localtime()[:6]

    count = replaced_icon = plists = added = symlinks = 0
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zout:
        for zi in zin.infolist():
            name = zi.filename
            new_name = map_entry_name(name)

            # 删除默认应用壳，由我们自己的 app 目录替代
            if new_name.endswith("Contents/Resources/default_app.asar"):
                continue

            data = zin.read(name)
            mode = (zi.external_attr >> 16) & 0xFFFF

            # Info.plist 改写
            if not name.endswith("/") and new_name.endswith("/Contents/Info.plist") and not is_symlink(zi):
                parent = new_name[: -len("/Contents/Info.plist")]
                if parent == APP_DIR:
                    data = app_plist_bytes(data)
                    plists += 1
                elif parent.endswith(".app") and parent.startswith(f"{APP_DIR}/Contents/"):
                    base = parent.rsplit("/", 1)[-1][:-4]  # 去掉 .app
                    if base == LOGIN_HELPER_NEW:
                        data = rewrite_plist(data, base, base, BUNDLE_ID + ".loginhelper", display_name=base)
                        plists += 1
                    elif base.startswith(BUNDLE + " Helper"):
                        suffix = base[len(BUNDLE + " Helper"):].strip()
                        # 与 @electron/packager 保持一致：普通/渲染/插件/GPU Helper 共用 .helper，仅 EH/NP 附加后缀
                        ident = HELPER_ID + (f".{suffix}" if suffix in ("EH", "NP") else "")
                        data = helper_plist_bytes(data, base, ident)
                        plists += 1
                # 其它框架/系统组件的 Info.plist 原样保留

            # 替换应用图标
            if new_name == f"{APP_DIR}/Contents/Resources/electron.icns" and not is_symlink(zi):
                data = icon_bytes
                replaced_icon += 1

            # 写入新条目：保留原始压缩方式、权限与符号链接属性
            new_zi = zipfile.ZipInfo(new_name, date_time=zi.date_time)
            new_zi.external_attr = zi.external_attr
            new_zi.create_system = zi.create_system if zi.create_system else 3
            new_zi.compress_type = zi.compress_type
            if is_symlink(zi):
                symlinks += 1
            zout.writestr(new_zi, data)
            count += 1

        # 写入一键首次打开脚本（LF 换行 + 0755 可执行权限）
        cmd_zi = zipfile.ZipInfo(OPEN_HELPER_NAME, date_time=now)
        cmd_zi.external_attr = (0o100755 << 16)
        cmd_zi.create_system = 3
        cmd_zi.compress_type = zipfile.ZIP_DEFLATED
        zout.writestr(cmd_zi, OPEN_HELPER_BODY)

        # 写入包根目录许可与版权说明（不覆盖 Electron 原生的 LICENSE / LICENSES.chromium.html）
        for name, content in expected_root_files().items():
            zi = zipfile.ZipInfo(name, date_time=now)
            zi.external_attr = (0o100644 << 16)
            zi.create_system = 3
            zi.compress_type = zipfile.ZIP_DEFLATED
            zout.writestr(zi, content)

        # 同时在 .app/Contents/Resources/legal/ 内放一份，保证 app 包内部也自带完整许可文件
        for name, content in expected_app_legal_files().items():
            zi = zipfile.ZipInfo(f"{APP_DIR}/Contents/Resources/legal/{name}", date_time=now)
            zi.external_attr = (0o100644 << 16)
            zi.create_system = 3
            zi.compress_type = zipfile.ZIP_DEFLATED
            zout.writestr(zi, content)

        # 写入应用文件
        for rel, data in app_files:
            new_zi = zipfile.ZipInfo(f"{APP_DIR}/Contents/Resources/app/{rel}", date_time=now)
            new_zi.external_attr = (0o100644 << 16)
            new_zi.create_system = 3
            new_zi.compress_type = zipfile.ZIP_DEFLATED
            zout.writestr(new_zi, data)
            added += 1

    os.replace(tmp_zip, out_zip)
    log(f"{arch} 完成：{out_zip}（{os.path.getsize(out_zip) / 1024 / 1024:.1f} MB；条目 {count}，应用文件 {added}，Info.plist 改写 {plists}，符号链接 {symlinks}，图标替换 {replaced_icon}）")
    verify(out_zip)
    return out_zip


def verify(path: str) -> None:
    """确定性校验产物结构（zip 级，不依赖 macOS 环境）。"""
    arch = "arm64" if "arm64" in os.path.basename(path) else "x64"
    with zipfile.ZipFile(path) as z:
        bad = z.testzip()
        if bad is not None:
            raise SystemExit(f"zip 损坏：{bad}")
        names = set(z.namelist())
        required = [
            f"{APP_DIR}/Contents/MacOS/{BUNDLE}",
            f"{APP_DIR}/Contents/Info.plist",
            f"{APP_DIR}/Contents/Resources/electron.icns",
            f"{APP_DIR}/Contents/Resources/app/package.json",
            f"{APP_DIR}/Contents/Resources/app/dist/index.html",
            f"{APP_DIR}/Contents/Resources/app/dist-electron/main.cjs",
            f"{APP_DIR}/Contents/Resources/app/dist-electron/preload.cjs",
            f"{APP_DIR}/Contents/Resources/app/dist-electron/mcp-server.cjs",
            f"{APP_DIR}/Contents/Resources/app/vendor/AIGCkiller/scripts/extract_report_red.py",
            f"{APP_DIR}/Contents/Resources/app/resources/icon.png",
            f"{APP_DIR}/Contents/Resources/app/LICENSE",
            f"{APP_DIR}/Contents/Resources/app/THIRD_PARTY_NOTICES.md",
            "LICENSE",
            "LICENSES.chromium.html",
        ]
        for rn in expected_root_files():
            required.append(rn)
        for ln in expected_app_legal_files():
            required.append(f"{APP_DIR}/Contents/Resources/legal/{ln}")
        missing = [r for r in required if r not in names]
        if missing:
            raise SystemExit(f"缺少必要文件：{missing}")
        stale = [n for n in names if n.startswith("Electron.app/") or "/Electron Helper" in n or "/Electron Login Helper" in n]
        if stale:
            raise SystemExit(f"残留未改名的 Electron 条目：{stale[:5]}")
        if f"{APP_DIR}/Contents/Resources/default_app.asar" in names:
            raise SystemExit("default_app.asar 未删除")
        pl = plistlib.loads(z.read(f"{APP_DIR}/Contents/Info.plist"))
        assert pl["CFBundleExecutable"] == BUNDLE and pl["CFBundleIdentifier"] == BUNDLE_ID and pl["CFBundleShortVersionString"] == VERSION, pl
        assert "ElectronAsarIntegrity" not in pl
        cr = str(pl.get("NSHumanReadableCopyright", ""))
        assert "prototype-wwzh" in cr and "MIT" not in cr, f"主程序 Info.plist 版权字段异常：{cr}"
        # 校验 Electron 自带许可文件未被覆盖，且本软件许可/声明文件与仓库源文件逐字节一致
        electron_lic = z.read("LICENSE")
        if b"Electron" not in electron_lic and b"Permission is hereby granted" not in electron_lic:
            raise SystemExit("zip 根目录 LICENSE 被误改，Electron 原始 MIT 许可文件必须保留")
        for rn, content in expected_root_files().items():
            if z.read(rn) != content:
                raise SystemExit(f"zip 根目录许可/声明文件内容不一致：{rn}")
            if (z.getinfo(rn).external_attr >> 16) & 0o111:
                raise SystemExit(f"许可说明文件不应带可执行权限：{rn}")
        for ln, content in expected_app_legal_files().items():
            if z.read(f"{APP_DIR}/Contents/Resources/legal/{ln}") != content:
                raise SystemExit(f".app 内 legal 文件内容不一致：{ln}")
        if z.read(f"{APP_DIR}/Contents/Resources/app/LICENSE") != read_repo_license_bytes():
            raise SystemExit("resources/app/LICENSE 与根 LICENSE 不一致")
        for n in sorted(names):
            if not (n.startswith(f"{APP_DIR}/") and n.endswith(".app/Contents/Info.plist")):
                continue
            hpl = plistlib.loads(z.read(n))
            bid = str(hpl.get("CFBundleIdentifier", ""))
            if not re.fullmatch(r"[A-Za-z0-9]+([.-][A-Za-z0-9]+)*", bid):
                raise SystemExit(f"Bundle ID 含非法字符或格式不正确：{n} -> {bid}")
            app_root = n[: -len("/Contents/Info.plist")]
            exe = str(hpl.get("CFBundleExecutable", ""))
            if not exe or f"{app_root}/Contents/MacOS/{exe}" not in names:
                raise SystemExit(f"Info.plist 指定的可执行文件不存在：{n} -> {exe}")
        main_mode = (z.getinfo(f"{APP_DIR}/Contents/MacOS/{BUNDLE}").external_attr >> 16) & 0o777
        if not main_mode & 0o111:
            raise SystemExit("主程序缺少可执行权限位")
        helper_exes = [n for n in names if n.endswith(f".app/Contents/MacOS/{BUNDLE} Helper") or re.search(rf"{BUNDLE} Helper( \([A-Za-z]+\)| EH| NP)$", n)]
        helper_exes = [n for n in helper_exes if "/Contents/MacOS/" in n]
        for h in helper_exes:
            if not ((z.getinfo(h).external_attr >> 16) & 0o111):
                raise SystemExit(f"Helper 缺少可执行权限：{h}")
        links = [n for n in names if stat.S_ISLNK((z.getinfo(n).external_attr >> 16) & 0xFFFF)]
        if len(links) < 5:
            raise SystemExit(f"符号链接数量异常：{len(links)}")
        icon = z.read(f"{APP_DIR}/Contents/Resources/electron.icns")[:4]
        if icon != b"icns":
            raise SystemExit("图标不是有效的 icns")
        if OPEN_HELPER_NAME not in names:
            raise SystemExit("缺少一键首次打开脚本")
        cmd_mode = (z.getinfo(OPEN_HELPER_NAME).external_attr >> 16) & 0o777
        if not cmd_mode & 0o111 or b"\r" in z.read(OPEN_HELPER_NAME):
            raise SystemExit("一键首次打开脚本权限或可执行格式（LF 换行）不正确")
        # 校验所有 Mach-O 二进制：1) 与官方原始运行时字节完全一致；2) ad-hoc 代码页哈希完好
        pairs = [
            (f"{APP_DIR}/Contents/MacOS/{BUNDLE}", "Electron.app/Contents/MacOS/Electron"),
            (
                f"{APP_DIR}/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework",
                "Electron.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework",
            ),
        ]
        for old_name, (new_name, _) in HELPERS.items():
            pairs.append(
                (
                    f"{APP_DIR}/Contents/Frameworks/{new_name}.app/Contents/MacOS/{new_name}",
                    f"Electron.app/Contents/Frameworks/{old_name}.app/Contents/MacOS/{old_name}",
                )
            )
        src_zip_path = download_runtime(arch)
        checked = 0
        signed_count = 0
        with zipfile.ZipFile(src_zip_path) as zsrc:
            for new_path, old_path in pairs:
                if old_path not in zsrc.namelist():
                    continue  # 该 Electron 版本不含此可选 Helper（如 EH / NP）
                new_bytes = z.read(new_path)
                old_bytes = zsrc.read(old_path)
                if hashlib.sha256(new_bytes).digest() != hashlib.sha256(old_bytes).digest():
                    raise SystemExit(f"二进制内容与官方运行时原版不一致：{new_path}")
                # check_macho_adhoc_pages 内部按 load commands 精确判断是否有 LC_CODE_SIGNATURE
                has_sig = has_macho_sig(new_bytes)
                check_macho_adhoc_pages(new_bytes, new_path, require_sig=(arch == "arm64"))
                if has_sig:
                    signed_count += 1
                checked += 1
        app_pkg = json.loads(z.read(f"{APP_DIR}/Contents/Resources/app/package.json"))
        if app_pkg.get("main") != "dist-electron/main.cjs":
            raise SystemExit("package.json main 字段异常")
    log(f"校验通过：{os.path.basename(path)}（Helper {len(helper_exes)} 个，符号链接 {len(links)} 个，Info.plist 与权限位正确；{checked} 个 Mach-O 与官方原版字节一致，其中 {signed_count} 个的 ad-hoc 代码页签名逐页核验完好）")


def read_repo_license_bytes() -> bytes:
    return open(os.path.join(ROOT, "LICENSE"), "rb").read()


def main() -> None:
    subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build-legal.py")], check=True, cwd=ROOT)
    arches = [a for a in sys.argv[1:] if a in ("x64", "arm64")] or ["x64", "arm64"]
    for arch in arches:
        build(arch)
    log("全部完成")


if __name__ == "__main__":
    main()
