"""为 release/ 下当前版本的发布压缩包生成 GPG 分离签名与 SHA-256 校验清单，并支持一键验证。

用法：
  python scripts/sign-release.py            # 签名并立即用 GPG 与 SHA-256 自检
  python scripts/sign-release.py --verify   # 只验证已有签名与清单（可手工指定目录：--dir <路径>）

说明：
- Linux 没有苹果式的强制代码签名与官方公证机制，发布签名标准是 GPG 分离签名（.asc）+ SHA-256 清单。
- 默认使用独立的 GPG 配置目录 ~/.aigckiller-gnupg（不混入个人日常 GPG 密钥环；可用 ACG_GNUPG_HOME 覆盖）。
- 私钥只保存在打包电脑的该目录内，绝不导出到项目目录；导出的 .asc 公钥文件是公开的，可随安装包分发。
- 本脚本不处理 macOS Developer ID 证书签名与苹果公证（那需要付费的 Apple Developer Program）。
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASE = ROOT / "release"
KEY_UID = "AIGCkiller Release <release@aigckiller.local>"
PUBKEY_FILENAME = "AIGCkiller-release-key.asc"
SUMS_FILENAME = "SHA256SUMS.txt"


def find_gpg() -> str | None:
    override = os.environ.get("ACG_GPG")
    if override and os.path.isfile(override):
        return override
    found = shutil.which("gpg")
    if found:
        return found
    for cand in (r"C:\Program Files\Git\usr\bin\gpg.exe", r"C:\Program Files (x86)\Git\usr\bin\gpg.exe"):
        if os.path.isfile(cand):
            return cand
    return None


def gnupg_home() -> Path:
    p = Path(os.environ.get("ACG_GNUPG_HOME") or (Path.home() / ".aigckiller-gnupg"))
    p.mkdir(parents=True, exist_ok=True)
    if os.name != "nt":
        os.chmod(p, 0o700)
    return p


def gpg_path(gpg: str, p: Path) -> str:
    """Git for Windows 的 MSYS 版 gpg 只识别 /d/... 形式路径，原生 GnuPG 用 Windows 路径。"""
    s = str(p.resolve())
    low = gpg.replace("/", "\\").lower()
    if "\\usr\\bin\\gpg" in low or "\\mingw64\\bin\\gpg" in low:
        s = s.replace("\\", "/")
        if len(s) >= 2 and s[1] == ":":
            s = "/" + s[0].lower() + s[2:]
    return s


def run_gpg(gpg: str, home: Path, args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    cmd = [
        gpg, "--homedir", gpg_path(gpg, home), "--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase", "",
        *args,
    ]
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", check=check)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def ensure_key(gpg: str, home: Path) -> str:
    """返回签名密钥指纹；不存在则用 Ed25519 生成一个纯签名密钥（无口令，便于打包脚本自动调用）。"""
    r = run_gpg(gpg, home, ["--with-colons", "--list-keys", KEY_UID], check=False)
    for line in r.stdout.splitlines():
        if line.startswith("fpr:"):
            return line.split(":")[9]
    print(f"[sign] 首次生成发布签名密钥（Ed25519）：{KEY_UID}")
    r = run_gpg(gpg, home, ["--quick-gen-key", KEY_UID, "ed25519", "sign", "never"], check=False)
    if r.returncode != 0:
        raise SystemExit(f"[sign] GPG 生成密钥失败：{(r.stderr + r.stdout)[-400:]}")
    r = run_gpg(gpg, home, ["--with-colons", "--list-keys", KEY_UID])
    for line in r.stdout.splitlines():
        if line.startswith("fpr:"):
            return line.split(":")[9]
    raise SystemExit("[sign] 生成后未找到签名密钥指纹")


def target_archives(release_dir: Path, version: str) -> list[Path]:
    """当前版本参与发布的全部文件：Windows NSIS 安装器（若存在）+ 各平台免安装压缩包。

    严格按 version 精确匹配文件名，目录里遗留的旧版本安装包不会被混入当前清单。
    """
    names = [
        f"AIGCkiller-Setup-{version}.exe",
        f"AIGCkiller-win32-x64-v{version}.zip",
        f"AIGCkiller-linux-x64-v{version}.tar.gz",
        f"AIGCkiller-darwin-x64-v{version}.zip",
        f"AIGCkiller-darwin-arm64-v{version}.zip",
    ]
    return [release_dir / n for n in names if (release_dir / n).is_file()]


def verify_dir(gpg: str | None, home: Path, release_dir: Path, version: str) -> int:
    archives = target_archives(release_dir, version)
    if not archives:
        print(f"[verify] 在 {release_dir} 没找到 v{version} 的发布文件")
        return 1
    failed = 0

    sums_file = release_dir / SUMS_FILENAME
    sums_sig = release_dir / (SUMS_FILENAME + ".asc")
    pubkey = release_dir / PUBKEY_FILENAME
    if pubkey.is_file() and gpg:
        run_gpg(gpg, home, ["--import", gpg_path(gpg, pubkey)])
    if gpg and sums_file.is_file() and sums_sig.is_file():
        r = run_gpg(gpg, home, ["--verify", gpg_path(gpg, sums_sig), gpg_path(gpg, sums_file)], check=False)
        ok = r.returncode == 0 and "Good signature" in (r.stdout + r.stderr)
        print(f"[verify] {SUMS_FILENAME}.asc GPG 签名：{'通过' if ok else '失败'}")
        if not ok:
            failed += 1

    for arc in archives:
        digest = sha256_file(arc)
        listed = ""
        if sums_file.is_file():
            for line in sums_file.read_text(encoding="utf-8").splitlines():
                parts = line.split()
                if len(parts) == 2 and parts[1].lstrip("*") == arc.name:
                    listed = parts[0]
                    break
        hash_ok = listed == digest
        asc = release_dir / (arc.name + ".asc")
        sig_ok = False
        if gpg and asc.is_file():
            r = run_gpg(gpg, home, ["--verify", gpg_path(gpg, asc), gpg_path(gpg, arc)], check=False)
            sig_ok = r.returncode == 0 and "Good signature" in (r.stdout + r.stderr)
        sig_text = "未验（缺 gpg 或 .asc）" if not (gpg and asc.is_file()) else ("通过" if sig_ok else "失败")
        print(f"[verify] {arc.name}：SHA-256 {'通过' if hash_ok else '失败'}，GPG 分离签名 {sig_text}")
        if not hash_ok or not sig_ok:
            failed += 1
    return 1 if failed else 0


def main() -> int:
    argv = sys.argv[1:]
    only_verify = "--verify" in argv
    release_dir = Path(argv[argv.index("--dir") + 1]).resolve() if "--dir" in argv else RELEASE
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    version = pkg["version"]
    gpg = find_gpg()
    home = gnupg_home()

    if only_verify:
        rc = verify_dir(gpg, home, release_dir, version)
        if rc == 0:
            print("[verify] 全部签名与哈希验证通过")
        else:
            print("[verify] 存在验证未通过的文件")
        return rc

    archives = target_archives(release_dir, version)
    if not archives:
        print(f"[sign] 在 {release_dir} 没有找到 v{version} 的压缩包，未执行签名")
        return 1

    sums_file = release_dir / SUMS_FILENAME
    with open(sums_file, "w", encoding="utf-8", newline="\n") as f:
        for a in archives:
            f.write(f"{sha256_file(a)}  {a.name}\n")
    print(f"[sign] 已生成 {sums_file.name}（覆盖 {len(archives)} 个当前版本发布文件）")

    if not gpg:
        print("[sign] 未找到 gpg，已跳过 GPG 签名（SHA256SUMS.txt 已生成；安装 GnuPG 或把 gpg 加入 PATH 后可重跑本脚本）")
        return 0

    fpr = ensure_key(gpg, home)
    pubkey_out = release_dir / PUBKEY_FILENAME
    run_gpg(gpg, home, ["--armor", "--output", gpg_path(gpg, pubkey_out), "--export", fpr])
    print(f"[sign] 公钥已导出：{pubkey_out.name}（密钥指纹 {fpr}）")

    for arc in archives:
        asc = release_dir / (arc.name + ".asc")
        run_gpg(gpg, home, ["--local-user", fpr, "--armor", "--detach-sign", "--output", gpg_path(gpg, asc), gpg_path(gpg, arc)])
    sums_sig = release_dir / (SUMS_FILENAME + ".asc")
    run_gpg(gpg, home, ["--local-user", fpr, "--armor", "--detach-sign", "--output", gpg_path(gpg, sums_sig), gpg_path(gpg, sums_file)])
    print(f"[sign] 已为 {len(archives)} 个发布文件与清单生成 GPG 分离签名（.asc）")

    rc = verify_dir(gpg, home, release_dir, version)
    if rc != 0:
        raise SystemExit("[sign] 签名后自检未通过")
    print("[sign] 签名与自检全部完成")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
