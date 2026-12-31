"""把打包好的 Linux 目录做成 tar.gz，并写入正确的 Unix 权限位。
Windows 上直接压缩会把所有文件记成 0666，解压后主程序无法执行；这里按角色设置：
  - chrome-sandbox: 4755（Electron 沙箱需要）
  - resources/app/ 下的文件: 0644（由应用读取，不需要可执行）
  - 其余文件（可执行程序与动态库）: 0755；目录: 0755
用法：python scripts/package-linux-tar.py <release 目录> <目录名> <输出 .tar.gz>
"""
from __future__ import annotations

import os
import sys
import tarfile


def main() -> None:
    release_dir, folder, out = sys.argv[1], sys.argv[2], sys.argv[3]
    base = os.path.join(release_dir, folder)
    if not os.path.isdir(base):
        raise SystemExit(f"目录不存在：{base}")
    if os.path.exists(out):
        os.remove(out)
    count = 0
    with tarfile.open(out, "w:gz", compresslevel=6) as tar:
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames.sort()
            filenames.sort()
            rel_dir = os.path.relpath(dirpath, base)
            for d in dirnames:
                full = os.path.join(dirpath, d)
                arc = f"{folder}/" + (d if rel_dir == "." else f"{rel_dir}/{d}".replace(os.sep, "/"))
                ti = tar.gettarinfo(full, arcname=arc)
                ti.mode = 0o755
                ti.uid = ti.gid = 0
                ti.uname = ti.gname = "root"
                tar.addfile(ti)
            for fn in filenames:
                full = os.path.join(dirpath, fn)
                rel = fn if rel_dir == "." else f"{rel_dir}/{fn}".replace(os.sep, "/")
                arc = f"{folder}/{rel}"
                ti = tar.gettarinfo(full, arcname=arc)
                ti.uid = ti.gid = 0
                ti.uname = ti.gname = "root"
                if rel.startswith("resources/app/") or fn.lower().endswith((".txt", ".asc")):
                    ti.mode = 0o644
                elif fn == "chrome-sandbox":
                    ti.mode = 0o4755
                else:
                    ti.mode = 0o755
                with open(full, "rb") as f:
                    tar.addfile(ti, f)
                count += 1
    print(f"[linux-tar] {out}（{os.path.getsize(out) / 1024 / 1024:.1f} MB，文件 {count} 个，权限位已写入）")


if __name__ == "__main__":
    main()
