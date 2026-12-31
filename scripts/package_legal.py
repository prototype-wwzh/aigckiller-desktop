"""把保护著作权人与用户的许可/声明文件写入打包目录根，并提供确定性字节一致性校验。

设计约束：
- Electron 运行时自带的 LICENSE（Electron MIT）与 LICENSES.chromium.html 绝不覆盖、不删除；
  本项目许可证在包根目录以 AIGCkiller-LICENSE.txt 命名（内容等于仓库根 LICENSE）。
- 所有注入安装包的文件名均为纯 ASCII，避免 Windows/macOS/Linux 解压中文文件名乱码。
- 同时把 legal/ 目录留在 resources/app/legal/ 中供软件界面「许可与版权全文」读取。

用法：
  python scripts/package-legal.py --write-dir <解压目录>
  python scripts/package-legal.py --check-dir <解压目录>
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEGAL_DIR = ROOT / "legal"

# 包内 legal/ 目录保留的相对文件名（资源内读取与直接查看都用）
APP_LEGAL_FILES = [
    "READ-ME-FIRST.txt",
    "LICENSE-SUMMARY-ZH.txt",
    "COPYRIGHT-AND-NOTICE.txt",
    "THIRD-PARTY-NOTICES.txt",
    "VERIFY-SIGNATURE.txt",
    "AIGCkiller-release-key.asc",
]

# 解压后包根目录（紧挨主程序或 .app）的文件名映射：目标名 -> 内容来源相对仓库路径
ROOT_PACKAGE_MAP = {
    "READ-ME-FIRST.txt": "legal/READ-ME-FIRST.txt",
    "AIGCkiller-LICENSE.txt": "LICENSE",
    "LICENSE-SUMMARY-ZH.txt": "legal/LICENSE-SUMMARY-ZH.txt",
    "COPYRIGHT-AND-NOTICE.txt": "legal/COPYRIGHT-AND-NOTICE.txt",
    "THIRD-PARTY-NOTICES.txt": "legal/THIRD-PARTY-NOTICES.txt",
    "VERIFY-SIGNATURE.txt": "legal/VERIFY-SIGNATURE.txt",
    "AIGCkiller-release-key.asc": "legal/AIGCkiller-release-key.asc",
}


def read_repo(rel: str) -> bytes:
    p = ROOT / rel
    if not p.is_file():
        raise SystemExit(f"[legal] 缺少必需文件：{rel}")
    data = p.read_bytes()
    if not data.strip():
        raise SystemExit(f"[legal] 文件为空：{rel}")
    return data


def expected_root_files() -> dict[str, bytes]:
    return {name: read_repo(rel) for name, rel in ROOT_PACKAGE_MAP.items()}


def expected_app_legal_files() -> dict[str, bytes]:
    files = {name: read_repo(f"legal/{name}") for name in APP_LEGAL_FILES}
    files["AIGCkiller-LICENSE.txt"] = read_repo("LICENSE")
    return files


def _electron_license_blobs(target_dir: Path) -> tuple[bytes, bytes]:
    candidates = [target_dir, target_dir / "Contents" / "Resources", target_dir / "AIGCkiller.app" / "Contents" / "Resources"]
    for base in candidates:
        lic = base / "LICENSE"
        ch = base / "LICENSES.chromium.html"
        if lic.is_file() and ch.is_file() and ch.stat().st_size > 0:
            return lic.read_bytes(), ch.read_bytes()
    raise SystemExit(f"[legal] 找不到 Electron 自带 LICENSE 或 LICENSES.chromium.html（禁止删除）于 {target_dir}")


def write_root_files(target_dir: Path) -> None:
    target_dir.mkdir(parents=True, exist_ok=True)
    # 先确认 Electron 自带许可文件完好，再写入本软件独立命名的许可文件（绝不覆盖 LICENSE）
    elic, _ = _electron_license_blobs(target_dir)
    if b"Electron" not in elic and b"Permission is hereby granted" not in elic:
        raise SystemExit("[legal] LICENSE 内容不像 Electron MIT 原文，已停止以防覆盖第三方许可")
    for name, data in expected_root_files().items():
        (target_dir / name).write_bytes(data)


def check_root_files(target_dir: Path) -> None:
    for name, expected in expected_root_files().items():
        p = target_dir / name
        if not p.is_file():
            raise SystemExit(f"[legal] 打包目录缺少许可/声明文件：{name}")
        if p.read_bytes() != expected:
            raise SystemExit(f"[legal] 打包目录中的 {name} 内容与源文件不一致")
    elic, _ = _electron_license_blobs(target_dir)
    if b"Electron" not in elic and b"Permission is hereby granted" not in elic:
        raise SystemExit("[legal] Electron 根目录 LICENSE 校验失败（可能被覆盖或删除）")


def main() -> None:
    if len(sys.argv) != 3 or sys.argv[1] not in ("--write-dir", "--check-dir"):
        raise SystemExit("用法：python scripts/package-legal.py --write-dir|--check-dir <目录>")
    target = Path(sys.argv[2]).resolve()
    if sys.argv[1] == "--write-dir":
        write_root_files(target)
        print(f"[legal] 已写入 {len(ROOT_PACKAGE_MAP)} 个许可/说明文件到 {target.name} 根目录（Electron 原 LICENSE 保留）")
    else:
        check_root_files(target)
        print(f"[legal] 目录核验通过：{target}")


if __name__ == "__main__":
    main()
