"""生成随包分发的 THIRD-PARTY-NOTICES.txt（含各组件完整许可证原文，不含任何本机路径）。

输入只取自仓库内的 vendor/AIGCkiller/LICENSE 与 node_modules 中的 LICENSE 文件，
因此生成的文件可安全提交到公开仓库，不嵌入本机 site-packages 路径。
用法：python scripts/build-legal.py
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read_required(rel: str) -> str:
    p = ROOT / rel
    if not p.is_file():
        raise SystemExit(f"[legal] 缺少第三方许可原文文件：{rel}（请先运行 npm install）")
    text = p.read_text(encoding="utf-8", errors="strict")
    return "\n".join(line.rstrip() for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n")).strip()


HEADER = """AIGCkiller 桌面版 · 第三方组件与许可证声明（Third-Party Notices）
====================================================================

桌面版自研部分（界面、Electron 主进程与预加载、流水线编排、本地 HTTP API 与 MCP 接入、打包脚本）
著作权归 prototype-wwzh 所有，按 AIGCkiller Desktop Free Use License 1.0 授权（见 AIGCkiller-LICENSE.txt）。

本文件列出本软件包含、捆绑或在运行时依赖的第三方组件及其许可证说明与原文。所有第三方组件的
著作权归各自作者/组织所有，本软件的专有免费许可不改变这些第三方组件的原始开源许可，也不限制
任何人依其原始许可证单独获取和使用这些第三方组件。
"""


def section(title: str, body: str) -> str:
    return f"\n{'=' * 68}\n{title}\n{'=' * 68}\n{body}\n"


def build() -> str:
    parts: list[str] = [HEADER]

    parts.append(section(
        "1. 上游 AIGCkiller 规则文档与 Python 脚本（vendor/AIGCkiller/）",
        "来源：https://github.com/FuChuanPro/AIGCkiller （提交 836cdc0e58fe7bdad06c41adb4d546cba76bdc45）\n"
        "说明：vendor/AIGCkiller/ 为上游原样副本，未修改任何文件。上游原件按 MIT License 授权。\n\n"
        "----- 上游 LICENSE 原文 -----\n" + read_required("vendor/AIGCkiller/LICENSE"),
    ))

    parts.append(section(
        "2. Electron 运行时（MIT License）",
        "说明：应用基于 Electron 构建。Electron 官方许可文件 LICENSE 与 Chromium 组件声明\n"
        "LICENSES.chromium.html 已随安装包放在应用根目录（请勿删除或覆盖）。以下为 Electron LICENSE 原文：\n\n"
        + read_required("node_modules/electron/LICENSE"),
    ))

    parts.append(section(
        "3. Chromium 及其内置组件（BSD / MIT / LGPL 等多种许可）",
        "Chromium 及其内置第三方组件遵循各自的开源许可证。完整清单随安装包附带在\n"
        "LICENSES.chromium.html（Windows、Linux 和 macOS 均位于解压后压缩包的根目录；macOS 上即与 AIGCkiller.app 同级）。\n"
        "该文件为 Chromium 原样附带文件，分发本软件时必须一并保留。",
    ))

    parts.append(section(
        "4. React 与 React DOM（MIT License）",
        "来源：https://github.com/facebook/react ，Copyright (c) Meta Platforms, Inc. and affiliates.\n"
        "说明：React 与 React DOM 经构建工具打包进前端静态文件。\n\n"
        "----- React LICENSE 原文 -----\n" + read_required("node_modules/react/LICENSE") + "\n\n"
        "----- React DOM LICENSE 原文 -----\n" + read_required("node_modules/react-dom/LICENSE"),
    ))

    parts.append(section(
        "5. marked（Markdown 渲染库：MIT 与 BSD 许可）",
        "来源：https://github.com/markedjs/marked ，经构建工具打包进前端静态文件。\n\n"
        "----- marked LICENSE.md 原文 -----\n" + read_required("node_modules/marked/LICENSE.md"),
    ))

    parts.append(section(
        "6. DOMPurify（HTML 消毒库：MPL-2.0 或 Apache-2.0 双许可）",
        "来源：https://github.com/cure53/DOMPurify ，声明为 (MPL-2.0 OR Apache-2.0)，经构建工具打包进前端静态文件。\n"
        "按双许可规则，使用者可从两种许可中择一适用。以下完整附上其包内提供的两份许可证原文。\n\n"
        "----- DOMPurify LICENSE（Apache-2.0）原文 -----\n" + read_required("node_modules/dompurify/LICENSE") + "\n\n"
        "----- DOMPurify LICENSE-MPL（MPL-2.0）原文 -----\n" + read_required("node_modules/dompurify/LICENSE-MPL"),
    ))

    parts.append(section(
        "7. 用户在本机自行安装的 Python 依赖（本软件不随包捆绑分发）",
        "本软件通过用户本机 Python 子进程调用以下四个 PyPI 包。它们不打包进本安装包，也不随源码仓库分发，\n"
        "由用户点击软件内「一键安装依赖」（pip install）时从 Python Package Index 下载安装到用户自己的环境。\n"
        "安装和使用这些包时，用户须遵守各包自身的许可条款：\n\n"
        "  - python-docx：MIT License。项目：https://github.com/python-openxml/python-docx\n"
        "  - lxml：BSD-3-Clause License。项目：https://github.com/lxml/lxml\n"
        "  - beautifulsoup4（bs4）：MIT License。项目：https://www.crummy.com/software/BeautifulSoup/\n"
        "  - PyMuPDF（pymupdf）：AGPL-3.0 或 Artifex 商业双许可。\n"
        "    项目：https://github.com/pymupdf/PyMuPDF\n"
        "    重要提示：PyMuPDF 采用 AGPL-3.0 / 商业双许可。个人在本机作为独立工具使用时应遵守 AGPL-3.0 条款；\n"
        "    若任何主体试图违反本软件许可证进行二次开发、闭源集成或商业分发，还须自行确保同时满足 PyMuPDF\n"
        "    的许可证义务（或向 Artifex 取得商业授权）。著作权人不因你安装依赖而授予任何第三方许可。\n\n"
        "  （上述许可名称与项目地址为公开事实说明；因这些包不在安装包内，具体完整条款以用户安装到本机的\n"
        "   对应版本包内 LICENSE 文件及上述官方地址为准。）",
    ))

    return "\n".join(parts).rstrip() + "\n"


def main() -> None:
    out = ROOT / "legal" / "THIRD-PARTY-NOTICES.txt"
    out.parent.mkdir(parents=True, exist_ok=True)
    with open(out, "w", encoding="utf-8", newline="\n") as f:
        f.write(build())
    print(f"[legal] 已生成 {out.relative_to(ROOT)}（{out.stat().st_size} 字节，含第三方许可证完整原文）")


if __name__ == "__main__":
    main()
