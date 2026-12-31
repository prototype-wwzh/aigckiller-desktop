# 第三方组件与许可说明（Third-Party Notices）

本仓库的主体代码（桌面版外壳与自研脚本）由作者以 **PolyForm Shield 1.0.0** 许可证发布（见根目录 `LICENSE`）。仓库内包含或运行时依赖的第三方组件仍遵循其各自的原始许可，说明如下。

## 1. 上游 AIGCkiller 规则库与脚本（`vendor/AIGCkiller/`）

- 项目：[FuChuanPro/AIGCkiller](https://github.com/FuChuanPro/AIGCkiller)（提交 `836cdc0e58fe7bdad06c41adb4d546cba76bdc45`）
- 版权：`Copyright (c) 2026 FuChuanPro`
- 许可证：**MIT License**（原文完整保留于 `vendor/AIGCkiller/LICENSE`）
- 说明：`vendor/AIGCkiller/` 为上游原样副本，未改动其文件。上游文件本身的授权仍遵循其 MIT 许可证；根目录 `LICENSE`（PolyForm Shield 1.0.0）适用于本桌面版作者自研的封装代码与界面部分，不改变上游文件的 MIT 授权，亦不要求上游文件改按非 MIT 条款授权。

## 2. Electron 与 Chromium 运行时

- 桌面应用使用 Electron（MIT License，OpenJS Foundation 与 Electron 贡献者）及 Chromium（BSD 等多种开源许可）。
- 打包后的应用程序目录中附带 Electron 的 `LICENSE` 与 `LICENSES.chromium.html`，分发免安装包时请保留这些文件。

## 3. 前端运行依赖

- `dompurify`（Apache-2.0 或 MPL-2.0 双许可）与 `marked`（MIT License）：经构建工具打包进前端静态资源，遵循各自开源许可证（完整许可证文本见对应 npm 包 `node_modules` 目录）。

## 4. Python 运行依赖（用户本机自行安装，本仓库不分发其二进制）

软件在运行时调用用户本机 Python 环境中的 `python-docx`、`lxml`、`beautifulsoup4`、`PyMuPDF` 四个包。这些包不随源码仓库或安装包捆绑分发，由用户通过 `pip` 自行安装，使用时须遵守各包自身许可条款（其中 PyMuPDF 采用 AGPL-3.0 或商业双许可）。
