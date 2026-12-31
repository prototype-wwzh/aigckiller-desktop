# 第三方组件与许可说明（Third-Party Notices）

本仓库的桌面版自研代码（界面、Electron 主进程与预加载、流水线编排、本地 API / MCP 接入、打包与签名脚本）由著作权人 **prototype-wwzh** 以 **AIGCkiller Desktop Free Use License 1.0**（自定义专有免费使用许可证，见根目录 `LICENSE`）发布。该许可证**不是 OSI 开源许可证**：个人与团体内部使用免费，禁止出售、变相收费、修改与二次封装（允许附带完整许可原样免费转发）。

仓库内包含或运行时依赖的第三方组件仍遵循其各自的原始许可，说明如下。随安装包一同提供的纯文本文件 `THIRD-PARTY-NOTICES.txt` 收录了相关许可证完整原文（由 `scripts/build-legal.py` 生成）。

## 1. 上游 AIGCkiller 规则库与脚本（`vendor/AIGCkiller/`）

- 项目：[FuChuanPro/AIGCkiller](https://github.com/FuChuanPro/AIGCkiller)（提交 `836cdc0e58fe7bdad06c41adb4d546cba76bdc45`）
- 版权：`Copyright (c) 2026 FuChuanPro`
- 许可证：**MIT License**（原文完整保留于 `vendor/AIGCkiller/LICENSE`）
- 说明：`vendor/AIGCkiller/` 为上游原样副本，未改动其文件。上游文件本身的授权仍遵循其 MIT 许可证；根目录 `LICENSE`（AIGCkiller Desktop Free Use License 1.0）仅适用于本桌面版著作权人自研的封装代码、界面与编排部分，不改变上游文件的 MIT 授权。

## 2. Electron 与 Chromium 运行时

- Electron：MIT License，`Copyright (c) Electron contributors`，`Copyright (c) 2013-2020 GitHub Inc.`。
- Chromium 及内置第三方组件：BSD、LGPL、MIT 等多种开源许可，具体清单见运行时附带文件。
- **重要**：打包后的应用程序目录中附带的 `LICENSE` 与 `LICENSES.chromium.html` 属于 Electron / Chromium 运行时自身的许可文件，**必须原样保留，不得用本项目许可证覆盖或删除**（本项目的许可证文件在包根目录命名为 `AIGCkiller-LICENSE.txt`，存放在 `resources/app/LICENSE`）。

## 3. 前端运行依赖（经打包进入前端静态资源）

- `react` 与 `react-dom`：MIT License，`Copyright (c) Meta Platforms, Inc. and affiliates.`
- `marked`：MIT License 与 Markdown BSD 许可（见 `node_modules/marked/LICENSE.md`）
- `dompurify`：Apache-2.0 或 MPL-2.0 双许可（`MPL-2.0 OR Apache-2.0`），原文见 `node_modules/dompurify/LICENSE` 与 `node_modules/dompurify/LICENSE-MPL`

## 4. Python 运行依赖（用户本机自行安装，本软件与安装包均不分发）

软件运行时调用用户本机 Python 环境中的 `python-docx`（MIT）、`lxml`（BSD-3-Clause）、`beautifulsoup4`（MIT）与 `PyMuPDF`（**AGPL-3.0 或商业双许可**）四个包。这些包不随源码仓库或安装包捆绑分发，由用户通过软件内「一键安装依赖」（`pip install`）自行安装。使用者须遵守各包自身许可条款；如需把相关组件用于闭源商业集成等场景，请自行评估 PyMuPDF 的许可证义务并选择合适的授权方式。
