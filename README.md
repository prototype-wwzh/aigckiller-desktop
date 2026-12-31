# AIGCkiller 桌面版

基于开源项目 [FuChuanPro/AIGCkiller](https://github.com/FuChuanPro/AIGCkiller) 构建的跨平台桌面应用（Windows / macOS / Linux）。把「知网 / 维普 AIGC 检测报告解析 → 按平台分支规则深度改写 → 官方校验脚本逐块校验 → 写回原排版 Word → 十保一自动收割」整条流程收进一个本地桌面软件里，界面全中文。论文、报告和生成的 Word 保存在你本机；只有改写时，需要改写的段落会发送给你自行配置的模型服务商。

> 本应用是上游项目的桌面封装：规则文档与四个 Python 脚本（解析、校验、写入、收割）原样内置于 `vendor/AIGCkiller/`，未改动上游逻辑（上游原件仍为 MIT License）。桌面版外壳与界面版权归 **prototype-wwzh** 所有，采用**专有免费许可**（个人与团体内部免费、禁售禁改，非 OSI 开源许可，详见下文「许可证与使用限制」）。改写质量取决于你自行配置的大语言模型接口。

**官方渠道**：免费下载安装包请到 [GitHub Releases](https://github.com/prototype-wwzh/aigckiller-desktop/releases/latest)；作者本人爱发电主页：https://afdian.com/a/prototype-wwzh （纯自愿支持，与下载权限和软件功能完全无关）。

## 直接下载安装包（不懂代码也能用）

前往官方 Releases 页面下载最新版压缩包（唯一官方地址，谨防第三方倒卖或改名冒充）：

**https://github.com/prototype-wwzh/aigckiller-desktop/releases/latest**

| 你的电脑 | 下载哪个文件 | 怎么安装 / 打开与快捷方式 |
| --- | --- | --- |
| **Windows 10 / 11（64 位）· 推荐安装版** | `AIGCkiller-Setup-1.0.1.exe` | **双击运行安装向导**（默认装到用户目录、不需要管理员权限，可自定义路径），**自动创建桌面「AIGCkiller」图标和开始菜单项**，装完双击桌面图标即可。首次若弹 SmartScreen 蓝色提示，核对哈希后点「更多信息 → 仍要运行」。卸载走系统「设置 → 应用」，会自动删掉桌面和开始菜单图标 |
| Windows 10 / 11 · 免安装绿色版 | `AIGCkiller-win32-x64-v1.0.1.zip` | 完整解压到英文路径（如 `D:\AIGCkiller\`），双击 `AIGCkiller.exe`。**不会自动建桌面图标**，需要时右键 `AIGCkiller.exe` →「发送到」→「桌面快捷方式」 |
| 苹果 Mac（M1/M2/M3/M4 等 M 系列芯片） | `AIGCkiller-darwin-arm64-v1.0.1.zip` | 解压后右键 `Open-AIGCkiller-first-time.command` 选「打开」，或右键 `AIGCkiller.app` 选「打开」。想常驻入口可把 `AIGCkiller.app` 拖进「应用程序（Applications）」文件夹（之后启动台和 Spotlight 搜索都能直接找到）或拖入底部程序坞（Dock） |
| 苹果 Mac（老款 Intel 芯片） | `AIGCkiller-darwin-x64-v1.0.1.zip` | 同上（在「苹果图标 → 关于本机 → 芯片」查看是不是 Intel） |
| Linux（64 位桌面） | `AIGCkiller-linux-x64-v1.0.1.tar.gz` | 解压后进入 `AIGCkiller-linux-x64` 目录运行 `./AIGCkiller`（不会自动写入系统应用菜单） |

> **Windows 卸载是否会删我的论文？** 不会。安装版特意设置为卸载时**保留**你的任务与论文数据目录（在软件「设置 → 数据与关于」里能看到具体路径），防止卸载顺手删掉文档。确认不要那些文件时，自己手动删掉那个数据文件夹即可。桌面快捷方式和开始菜单项则由卸载程序自动清理。

**运行前必须准备的两样东西（安装包内不含 Python 本体）**：

1. **Python 3（3.10+）**：到 [python.org](https://www.python.org/downloads/) 安装，Windows 安装第一屏务必勾选 **Add python.exe to PATH**。装好后打开软件「设置 → 运行环境」，缺包时点「一键安装依赖」。macOS / Linux 因系统保护（PEP 668），建议先建虚拟环境（`python3 -m venv ~/aigckiller-venv`），在设置里手动指定该环境的 `bin/python` 再一键安装。
2. **一个大模型接口（OpenAI 兼容）**：在「设置 → 模型服务」填入服务商的 Base URL、API Key 与模型名，点「测试连接」。接口费由模型服务商收取；也可以填本地网关（需本机运行网关软件）。「设置 → Agent 接入」平时保持默认关闭即可；只有你主动想让外部 AI 助手操作本软件时才打开，不用时随时关闭最安全。

**安装包里已经为你放好的文件**（Windows 免安装版在解压后的根目录、Windows 安装版在安装完成后的程序目录里都能看到，纯文本可直接双击用记事本打开）：
- `READ-ME-FIRST.txt`：中文大白话上手说明（含选包、安装/快捷方式与卸载、装 Python、四步用法、密钥与 Agent 安全提醒）；
- `AIGCkiller-LICENSE.txt`：完整中英双语许可证全文（注意：免安装 zip 根目录的 `LICENSE` 与安装版目录里的 `LICENSE.electron.txt` 都属于 Electron 运行时自身的 MIT 许可，二者都已保留、互不覆盖）；
- `LICENSE-SUMMARY-ZH.txt`：许可要点与免责声明中文通俗版；
- `COPYRIGHT-AND-NOTICE.txt`：版权归属、Required Notice、官方渠道、反假冒与商标不关联声明；
- `THIRD-PARTY-NOTICES.txt`：上游 MIT 及 Electron、React、marked、DOMPurify 等第三方许可证完整原文；
- `VERIFY-SIGNATURE.txt` 与 `AIGCkiller-release-key.asc`：SHA-256 与 GPG 签名核验教程及公钥。

**如何确认下载的包没被改过**：下载同一 Release 页上的 `SHA256SUMS.txt`、`SHA256SUMS.txt.asc` 与 `AIGCkiller-release-key.asc`，按包内 `VERIFY-SIGNATURE.txt` 执行 `gpg --verify` 和 `sha256sum -c`；或在 Windows PowerShell 运行 `Get-FileHash <压缩包> -Algorithm SHA256` 与 Release 说明中的哈希比对。发布公钥指纹：`854E7D39207F8FC2CB0F4FC7B8DBC1BA91E4CFC3`。

![首页](docs/screenshots/01-home-light.png)

## 给新手的几件事

- **首次启动会自动弹出 4 页「新手指引」**：用大白话讲清楚它是干什么的、开始前要准备哪两样东西、两种改法怎么选、为什么可以放心用。看过后不会再打扰，侧栏左下角「新手指引」随时可以重看。
- **侧栏「使用指南」**：四步流程、两种改法对比表、14 个名词解释（标红、标橙、十保一收割、分块、拆卷、温度、Token……）、常见问题，全是大白话。
- **界面里的「?」小图标**：每个专业词旁边都有注解，悬停或点一下就会弹出解释。
- **每个功能自带说明小字**：输入框下面、按钮旁边、进度步骤下面都写清了「这个选项是干什么的、不懂该怎么选」。

| 新手指引 · 第 1 页 | 新手指引 · 第 2 页 |
| --- | --- |
| ![新手指引 1](docs/screenshots/03-guide-1.png) | ![新手指引 2](docs/screenshots/04-guide-2.png) |

## 功能

- **双平台严格隔离**：知网（CNKI）与维普（CQVIP / R729）各自独立的规则库与 10 变体矩阵；改写时把对应平台的全部规则文档逐字注入提示词，模型与校验脚本遵循同一套标准。
- **两种改写模式**：极致单项（每段输出 1 个最稳妥版本，干净替换）；极致影分身 · 十保一（每段 10 个两两相似度低于 0.78 的候选版本，标黄并写入标准 Word 批注，超字数自动拆卷）。
- **官方校验 + 自动修复**：每块结果都交给上游 `validate_rewrites.py` 真实校验；未通过时把具体错误回传给模型重写，仍不通过则自动拆小批次重试，单段反复失败只影响该段，可一键「重试失败段落」。
- **十保一自动收割**：把送检后回传的 `.zip / .html / .pdf` 报告拖进任务即可逐段挑出没被标红的版本、清除标黄与批注，输出干净终稿与收割统计（全黑率、各写法胜率、顽固段落清单）。
- **透明的过程反馈**：四步进度条、实时进度、逐块日志、每段原文与改写版本对照（可切换 C01–C10 / K01–K10 查看）。
- **贴近桌面软件的使用体验**：无边框自绘标题栏与窗口按钮、原生文件拖放、浅色 / 深色双主题、可取消可断点续跑、删除前确认、细微过渡动效并尊重系统「减少动态效果」。
- **开箱即检查环境**：自动探测本机 Python 3 与四个依赖包，设置页一键 `pip install` 并展示安装日志；支持四平台打包产物。

## 界面截图

| 新建任务 | 任务改写对照 |
| --- | --- |
| ![新建任务](docs/screenshots/02-new-task.png) | ![任务改写](docs/screenshots/10-task-rewritten.png) |

| 收割结果 | 收割完成 |
| --- | --- |
| ![收割结果](docs/screenshots/12-harvest-result.png) | ![收割完成](docs/screenshots/11-task-harvested.png) |

| 使用指南 | 名词解释 |
| --- | --- |
| ![使用指南](docs/screenshots/07-handbook-top.png) | ![名词解释](docs/screenshots/09-handbook-glossary.png) |

| 设置 · 模型服务 | 设置 · 运行环境 |
| --- | --- |
| ![设置模型](docs/screenshots/13-settings-model.png) | ![运行环境](docs/screenshots/14-settings-env.png) |

深色主题与规则库：

![首页深色](docs/screenshots/15-home-dark.png)
![规则库](docs/screenshots/17-rules-matrix.png)

## 下载与运行

所有产物都在 `release/` 目录：

| 平台 | 推荐产物 | 说明 |
| --- | --- | --- |
| Windows 10/11 x64（安装版，推荐） | `AIGCkiller-Setup-1.0.1.exe` | NSIS 安装向导，自动创建桌面快捷方式与开始菜单项并注册卸载程序；卸载不删用户数据 |
| Windows 10/11 x64（免安装） | `AIGCkiller-win32-x64/AIGCkiller.exe`（或 `AIGCkiller-win32-x64-v1.0.1.zip`） | 解压后双击 `AIGCkiller.exe`；需桌面图标可右键 exe →「发送到 → 桌面快捷方式」 |
| macOS 11+（Intel） | `AIGCkiller-darwin-x64-v1.0.1.zip` | 解压得到 `AIGCkiller.app`（可拖入「应用程序」文件夹或程序坞） |
| macOS 11+（Apple 芯片） | `AIGCkiller-darwin-arm64-v1.0.1.zip` | 解压得到 `AIGCkiller.app`（可拖入「应用程序」文件夹或程序坞） |
| Linux x64 | `AIGCkiller-linux-x64-v1.0.1.tar.gz`（或目录 `AIGCkiller-linux-x64/`） | `tar -xzf` 解压后运行 `./AIGCkiller` |

各平台首次运行提示：

- **Windows**：安装版（`Setup.exe`）安装后桌面与开始菜单都有图标；免安装版（zip）不会自动建图标，右键 `AIGCkiller.exe` →「发送到 → 桌面快捷方式」即可。安装器未购买付费代码签名证书，首次运行若出现 SmartScreen 蓝色提示，请先在 Release 页核对 SHA-256 或 GPG 签名确认是官方原版，再点「更多信息 → 仍要运行」。卸载在系统「设置 → 应用」操作，会清除快捷方式但保留你的论文任务数据文件夹。
- **macOS**：安装包在 Windows 上交叉打包，未购买苹果 Developer ID 证书与公证（需 99 美元/年会员，本项目默认不使用付费方案）；内部主程序与各辅助程序的 ad-hoc 代码页签名已逐页校验完好（与官方运行时二进制字节完全一致）。首次打开任选一种免费方式去掉系统的下载隔离属性（`com.apple.quarantine`）即可，之后正常双击运行：
  1. 推荐：把 zip 解压到同一文件夹，找到随包附带的 **`Open-AIGCkiller-first-time.command`**，**右键它选「打开」**（它会自动去掉应用的隔离属性并启动应用）。
  2. 或手动：右键 `AIGCkiller.app` → 「打开」，或在终端执行 `xattr -dr com.apple.quarantine AIGCkiller.app`。
- **Linux**：若提示 `chrome-sandbox` 权限错误，执行 `sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox`，或在启动时加 `--no-sandbox`。
- **三个平台首次使用前都需要准备同样的两样东西**：

1. **Python 3（3.10 及以上）**：用于运行内置脚本。装好后进入应用「设置 → 运行环境」，若提示缺少依赖，点「一键安装依赖」即可（等价于 `pip install -r vendor/AIGCkiller/requirements.txt`，含 python-docx、lxml、beautifulsoup4、PyMuPDF）。
   - **macOS / Linux 提示**：Homebrew Python 与 Ubuntu 24.04 等新版系统的 Python 默认开启外部托管环境保护（PEP 668），不允许直接往系统环境装包。若「一键安装依赖」因此失败，请先自建虚拟环境并在「Python 位置」填入该虚拟环境的解释器路径，再点一键安装：
     ```bash
     python3 -m venv ~/aigckiller-venv
     ```
     随后在「Python 位置」填入该环境的解释器完整路径（如 `/Users/<用户名>/aigckiller-venv/bin/python` 或 `/home/<用户名>/aigckiller-venv/bin/python`），再点击「一键安装依赖」。
     指定解释器后，应用会固定使用该解释器（即使它暂时缺少依赖也不会改用其他 Python），一键安装的依赖也会装进这个环境。
2. **OpenAI 兼容的模型接口**：进入「设置 → 模型服务」，选服务商预设（DeepSeek、通义千问、智谱 GLM、Kimi、硅基流动、OpenAI 或自定义），填 API Key 与模型名，点「测试连接」确认可用。

### 发布包签名与校验（GPG + SHA-256，全部免费）

Linux 桌面系统没有苹果式的官方代码签名或强制公证机制，因此发布签名采用开源免费的 **GPG（GnuPG）分离签名**配合 **SHA-256 哈希清单**，不需要购买任何商业证书：

- 四个平台的发布压缩包（含 Linux `.tar.gz`、Windows 与 macOS `.zip`）都附带同名的 `.asc` **GPG 分离签名文件**，以及汇总的哈希清单 `SHA256SUMS.txt` 和它的签名 `SHA256SUMS.txt.asc`。
- 发布公钥文件：`release/AIGCkiller-release-key.asc`（随发布包一起提供，可公开分发）。
- 发布密钥指纹（Ed25519，用于核对公钥没被替换）：
  `854E7D39207F8FC2CB0F4FC7B8DBC1BA91E4CFC3`
- 私钥只保存在打包电脑的本机专用 GPG 目录（默认 `~/.aigckiller-gnupg`），不导出、不放进项目仓库或安装包；每次打包复用同一把密钥。

**下载后如何验证（Linux 终端，macOS 安装 GnuPG 后同样适用）**：把压缩包、同名 `.asc` 文件、`SHA256SUMS.txt` 和公钥文件放在同一目录，运行：

```bash
# 1. 导入公钥（首次导入看到未建立信任警告属正常现象，可核对上方指纹）
gpg --import AIGCkiller-release-key.asc

# 2. 验证 Linux 安装包的 GPG 签名（看到 Good signature 即表示签名有效且未被篡改）
gpg --verify AIGCkiller-linux-x64-v1.0.0.tar.gz.asc AIGCkiller-linux-x64-v1.0.0.tar.gz

# 或一次性用清单校验全部下载到的压缩包哈希
sha256sum -c SHA256SUMS.txt
```

**打包者如何签名与自检**：运行 `npm run package` 打包全部平台（含 Windows `Setup.exe` 安装向导、Windows 免安装 zip、Linux tar.gz 与 macOS 两个 zip）时会自动调用 `scripts/sign-release.py`，为当前版本的这 5 个发布文件生成签名、导出公钥并立即验签；也可单独执行：

```bash
python scripts/sign-release.py            # 生成/更新签名与清单并自动自检（找不到 gpg 时只生成 SHA256SUMS.txt）
python scripts/sign-release.py --verify   # 只验证当前签名与哈希，全部通过返回退出码 0
```

macOS 的 Developer ID 证书签名与苹果公证（Notarization）需要付费的 Apple Developer Program（99 美元/年），本项目默认不启用付费签名；Linux 不需要付费签名或公证。

### 从源码运行

```bash
npm install
npm run build
npm start
```

环境要求：Node.js 22.12+、Python 3.10+。`npm start` 会处理 `ELECTRON_RUN_AS_NODE` 环境变量，在任意终端都能正常以桌面模式启动。

## 使用流程

1. **新建任务**：选报告来自哪个平台（知网 / 维普）、用哪种改法（极致单项 / 极致影分身）；「高级选项」里可改分批数量、是否顺手改标橙段落、影分身分卷阈值。
2. **放入材料**：拖入或选择已经排好版的 `.docx` 论文原稿，以及对应平台导出的 AIGC 检测报告（`.zip` 最准，其次 `.pdf`、`.html`）。
3. **核对解析结果**：应用调用上游 `extract_report_red.py` 找出标红段落。若报告里还有标橙（有点像 AI）段落，可在提示条里一键「把标橙段落也加上」。
4. **开始改写**：逐批请求模型，自动校验、回炉修复、失败拆小重试。过程中可随时取消，已完成的分批会保留，下次继续只处理剩余部分。
5. **写回 Word**：生成保留原字体、行距、图表、页眉页脚与 `[n]` 上标的成品：
   - 单项模式：`<任务名>_<平台>极致单项版.docx`
   - 影分身模式：`<任务名>_<平台>极致影分身十版本.docx`（超阈值自动追加 `_分卷N`）
6. **送检后收割**（仅影分身）：把测试稿送检，拿到回传报告后拖进任务右侧「送检后收割」，即得 `<任务名>_<平台>十保一收割终稿.docx` 与 `收割统计.json`。

所有原稿副本、中间结果、导出文件都保存在本机数据目录（Windows：`%APPDATA%\AIGCkillerDesktop\data\tasks\<任务编号>\`，macOS：`~/Library/Application Support/AIGCkillerDesktop/data/`，Linux：`~/.config/AIGCkillerDesktop/data/`），任务详情页可一键打开。

## 设置说明

| 项 | 大白话说明 |
| --- | --- |
| 服务商 / API 地址 / API Key / 模型 | 选一家大模型服务并填入它的访问密钥；默认推荐 DeepSeek |
| 改写灵活度（温度） | 0–1.2，默认 0.70。越高写法越不拘一格，越低越稳 |
| 单次最多写多少 | 单次请求的 `max_tokens`，默认 8192；影分身要写 10 个版本，建议不低于 8192 |
| 同时改几批 | 并发数，默认 3；接口限流时调低 |
| 被打回后最多重改几次 | 每批被校验器退回后最多带错误重写几轮，默认 2；仍失败自动拆小批次 |
| 等 AI 回复最多等多久 | 默认 180 秒，超时自动重试，最多 3 次 |
| Python 位置 | 留空时自动探测 `python`、`py -3`、`python3` 并优先选依赖齐全的那个；手动指定后固定使用该解释器（缺少的依赖由一键安装补齐） |

API Key 只写入本机设置文件，界面以密码框保护，也不会发送到除你配置的模型接口以外的任何地方；对外 Agent 接口（`get_settings`）读取设置时会自动将 API Key 置空隐藏。

## 让 AI 助手接入（MCP 与本地 API）

软件内置了对外接口，允许外部 AI 助手（Agent，例如 Claude Code、WorkBuddy、Cursor、dsh，或自己写的脚本）直接在你的电脑上完成「查环境 → 测模型 → 建任务 → 解析 → 改写 → 写回 Word → 十保一收割 → 查日志与进度」的全部操作，同时保持软件界面实时同步进度。

**单一执行体设计**：所有外部请求最终都交给正在运行的桌面软件主进程中的同一个 `Pipeline` 处理，不会在后台另起一个进程各自改同一批文件。因此在界面上能实时看到 Agent 创建的任务和进度，Agent 与人工操作也不会互相抢跑或覆盖状态。

### 如何开启（默认关闭，需手动打开）

1. 打开 AIGCkiller 桌面软件，进入侧栏「设置」，找到「Agent 接入」卡片（在「运行环境」下方）。
2. 打开「允许 Agent 接入本软件」开关（卡片中的专业词旁都有 `?` 气泡说明）。开启后请在使用期间保持软件运行；关闭软件会自动停止接口。
3. 按你的 AI 助手支持的类型任选一种接入方式：

- **方式一：MCP（推荐，支持 MCP 的 AI 助手直接用）**
  点击界面里的「复制 MCP 配置」，粘贴到 AI 助手的 MCP 配置文件或设置面板中，重启该 AI 助手即可。配置内容形如（路径以界面实际生成或安装位置为准）：

  ```json
  {
    "mcpServers": {
      "aigckiller": {
        "command": "node",
        "args": ["<项目目录>/dist-electron/mcp-server.cjs"]
      }
    }
  }
  ```

  - 上面示例里的 `<项目目录>` 请替换为你本机的实际路径（JSON 中用 `/` 或 `\\` 分隔均可），最省事的方式是直接在软件「设置 → Agent 接入」点「复制 MCP 配置」，复制出的就是本机真实完整路径。源码开发时入口是 `<项目目录>/dist-electron/mcp-server.cjs`（先跑过 `npm run build`）；打包安装版入口是 `<应用目录>/resources/app/dist-electron/mcp-server.cjs`（Windows 免安装目录即 `AIGCkiller-win32-x64/resources/app/dist-electron/mcp-server.cjs`）。
  - 电脑需装有 Node.js（命令行执行 `node -v` 能显示版本号）。MCP 入口是纯 Node 程序，不需要 Electron 环境。
  - 配置里不含任何密钥：MCP 进程每次调用工具时会自动读取本机数据目录下的连接文件 `local-api.json`，因此**软件重启换了端口、或你重置了访问令牌，MCP 配置都不需要改**，重新发起调用即可自动连上。

- **方式二：本地 HTTP API（适合支持自定义 HTTP 工具或会写脚本的 Agent）**
  - 服务地址（Base URL）：在设置页复制，形如 `http://127.0.0.1:<端口>`（端口每次启动自动分配空闲端口，避免冲突）。
  - 鉴权请求头：所有请求都必须带 `Authorization: Bearer <访问令牌>`，令牌可在设置页查看并复制（接口返回中永不回传令牌）。
  - 接口端点：
    - `GET /health`：健康检查。
    - `GET /api/tools`：获取全部工具的名称、中文说明与参数 JSON Schema（供 Agent 自动发现）。
    - `POST /api/tools/call`：调用工具，`Content-Type: application/json`，请求体为 `{"name": "工具名", "arguments": { ...参数 }}`；成功返回 `{"ok": true, "data": ...}`，参数或业务失败返回 HTTP 400 与 `{"ok": false, "error": "中文错误原因"}`。
    - `GET /api/events`：SSE（服务器推送事件）流，实时推送任务摘要更新（`data: {...}`）。
  - 本机连接文件：`<用户数据目录>/local-api.json` 会自动写入 `{ url, port, token, pid, startedAt, appVersion }`，外部脚本或 MCP 进程可直接读取它获得当前端口与令牌（软件正常退出时自动删除该文件）。

### 开放的 16 个工具

| 分组 | 工具名称 | 作用 |
| --- | --- | --- |
| 环境自检 | `check_environment` | 查 Python 与 4 个依赖是否就绪、模型接口是否已填写、应用版本与平台 |
| 环境自检 | `install_python_deps` | 为当前解释器一键安装缺失依赖（自动防并发重复安装）并复查 |
| 模型与设置 | `test_llm_connection` | 测模型接口连通性（可临时传入 baseUrl / apiKey / model 测试，不自动保存） |
| 模型与设置 | `get_settings` | 读设置（API Key 自动置空隐藏，另附 `hasApiKey` 表示是否已填） |
| 模型与设置 | `update_settings` | 改白名单设置（主题、Python 路径、拆卷开关、`llm` 下的接口与参数） |
| 任务流程 | `create_task` | 建任务（`paperPath`、`reportPath`、`platform`：`cnki`/`cqvip`、`mode`：`single`/`clone10` 等）并自动解析报告 |
| 任务流程 | `start_rewrite` | 开始改写 / 继续改写剩余部分 / 重试未通过校验的段落（含自动回炉修复） |
| 任务流程 | `start_apply` | 把通过校验的结果写回 Word（保留排版、角标；影分身模式标黄加批注） |
| 任务流程 | `start_harvest` | 影分身十保一收割（传回传报告路径 `reportPath`，输出全黑终稿） |
| 进度查询 | `list_tasks` | 列任务摘要（默认最多 50 条，不带论文全文以节省模型上下文） |
| 进度查询 | `get_task` | 查任务详情、分块状态、输出文件路径与最近 50 条日志（设 `includeRewrites: true` 才附原文与改写对照） |
| 进度查询 | `get_task_logs` | 分页读取最近任务日志（查报错与校验回炉原因） |
| 进度查询 | `wait_task` | 阻塞等待当前步骤结束（`timeoutSec` 默认 600、最大 3600），完成后一次返回结果与输出路径 |
| 任务控制 | `cancel_task` | 安全取消正在运行的任务（终止子进程并保留已完成部分） |
| 规则库 | `list_rules` | 列出内置规则库文档目录（7 篇） |
| 规则库 | `read_rule` | 按 `id` 读取指定规则文档全文（Markdown） |

**Agent 标准调用顺序**：`create_task` → `wait_task`（到 `extracted`）→ `start_rewrite` → `wait_task`（到 `rewritten`）→ `start_apply` → `wait_task`（到 `done`，拿到 `outputs` 中的 Word 路径）。影分身模式在送检后拿到回传报告，再调 `start_harvest` → `wait_task` 得到终稿。

### 安全边界（内置强制）

- **默认关闭、只绑本机回环**：仅在用户手动打开开关时监听 `127.0.0.1`，局域网和外网地址无法连接；关闭开关或退出软件立即停止监听并删除连接文件。
- **令牌与浏览器防护**：强制校验 `Authorization: Bearer`（常量时间比较）；校验 `Host` 头必须是 `127.0.0.1:<端口>` 或 `localhost:<端口>` 以防 DNS 重绑定攻击；不返回任何 CORS 允许头，网页脚本跨域调用会被浏览器拦截；POST 强制 `Content-Type: application/json` 且请求体上限 2 MB。
- **密钥与开关保护**：`get_settings` 返回的设置不含 API Key 明文；`update_settings` 严格走白名单校验，外部工具无法通过它开启或关闭 `apiEnabled` 开关（会被忽略并写入 `ignoredFields`）；界面支持一键重置令牌（旧令牌立即失效，`local-api.json` 同步更新）。
- **最小权限**：对外工具不提供删除任务、执行任意系统命令或任意读写文件的接口；文件扩展名与任务编号沿用主程序白名单校验。删除任务仍需本人在软件界面确认操作。

## 项目结构

```
├── electron/                主进程（TypeScript，esbuild 打包为 dist-electron/*.cjs）
│   ├── main.ts              窗口、IPC、原生对话框、规则文档读取
│   ├── preload.ts           contextBridge 暴露类型化 API
│   ├── pipeline.ts          解析 → 改写 → 写入 → 收割 的任务编排（可取消、可续跑）
│   ├── llm.ts               OpenAI 兼容 Chat Completions 客户端（重试、超时、错误中文化）
│   ├── prompts.ts           把上游规则文档组装为系统提示词与修复提示词
│   ├── py.ts                Python 探测、依赖检查、子进程运行与错误翻译
│   ├── rules.ts             内置规则库文档清单与读取（界面与外部接口共用）
│   ├── local-api.ts         本机 HTTP API 服务与 16 个 Agent 工具分发（鉴权、Host 校验、脱敏）
│   ├── mcp-server.ts        MCP stdio 入口（纯 Node 独立运行，将工具调用转发给运行中的桌面版）
│   └── store.ts             设置与任务数据的本地持久化（原子写入）
├── shared/types.ts          主进程与渲染进程共用的类型
├── shared/tools.ts          对外 Agent 工具定义清单（HTTP API 与 MCP 共用）
├── src/                     React 渲染层（Vite 构建到 dist/）
│   ├── pages/               首页、任务记录、新建任务、任务详情、使用指南、规则库、设置
│   ├── components/          标题栏、侧栏、拖放区、新手指引弹窗、术语注解气泡、Markdown 渲染
│   └── styles/              设计令牌与浅色 / 深色主题样式
├── vendor/AIGCkiller/       上游仓库原样副本（规则文档、脚本、许可）
├── resources/               应用图标（png / ico / icns）
├── legal/                   随包分发的纯文本许可、版权、免责声明、验签说明与公开验签公钥
├── electron-builder.yml     Windows NSIS 安装向导（Setup.exe）打包配置（自动桌面/开始菜单快捷方式与卸载）
├── scripts/                 构建、启动、打包（含 macOS / Linux 交叉打包与许可文件注入）、生成图标
├── tests/                   合成夹具、Mock 模型服务、端到端与界面自动化脚本
└── docs/screenshots/        README 截图
```

## 测试

仓库自带三套自动化验证，均不需要真实 API Key。先把环境变量 `ACG_PYTHON` 设为带依赖的 `python.exe` 路径：

```bash
# 1. 后端全链路（37 项）：需先在另一个终端启动 Mock 模型（127.0.0.1:8799）
node tests/mock-llm-server.mjs &
npm run test:backend

# 2. 对外 HTTP API 与 MCP 接入测试（37 项）：全自动自包含，自己拉起 Mock、应用和 MCP 子进程，测完自动关闭清理
npm run test:api

# 3. Windows 安装向导实测（需先执行 npm run package:win 生成 Setup.exe）：
#    真机静默安装 → 校验桌面与开始菜单快捷方式指向 → 安装目录许可文件检查 → 在已安装程序上跑 37 项 API/MCP → 卸载并验证清理
npm run test:installer

# 如需测试打包后的安装版 API/MCP（传安装版 exe 路径）：
ACG_TEST_EXE="<解压目录>/AIGCkiller-win32-x64/AIGCkiller.exe" npm run test:api
```

若 `tests/fixtures/` 下缺少合成测试夹具，先执行一次 `python tests/make_fixtures.py` 生成。

`test:backend` 覆盖：维普/知网 HTML 与 PDF 报告解析、单项与十保一改写、官方校验器拦截与自动修复、Word 写回（段落、`[n]` 上标、标黄、原生批注数量）、十保一收割（全黑统计、清除批注与标黄）、取消与断点续跑、重新解析清空旧输出，以及回归项（子进程输出与错误日志分行、任务删除路径安全与平台模式白名单、显式解释器优先、重试后完成段数统计、中途退出后重启恢复续跑、关闭退出前取消收尾与状态落盘）。

`test:installer`（15 项）：在 Windows 上真实运行 `AIGCkiller-Setup-<版本>.exe` 静默安装（若检测到本机已有同名安装或桌面快捷方式会自动中止，绝不覆盖用户已有环境），核对桌面与开始菜单 `AIGCkiller.lnk` 的目标与图标、HKCU 卸载注册表项、安装目录里 Electron 自带许可与 7 个本软件许可文件无覆盖、应用版本号与 MCP 入口齐全；随后**在已安装的主程序上完整跑一遍 37 项 API/MCP 测试**，最后执行官方卸载并断言注册表项、桌面图标与开始菜单图标全部自动清除。所有测试数据目录均隔离在临时目录，不触碰你的日常任务数据。

`test:api`（37 项）覆盖：默认关闭不监听、界面点击开关启动本地接口、无令牌/错令牌 401、伪造 Host 403（防 DNS 重绑定）、跨域预检拦截、非 JSON 请求 415、密钥脱敏、设置白名单与外部禁改 `apiEnabled`、令牌轮换后旧令牌失效且连接文件同步、HTTP 全流程改写与写回、界面 IPC 同步看到同一任务（单一执行体）、SSE 事件推送、未知工具 404、独立 MCP stdio 子进程握手与全流程、开关关闭/重开后的中文提示与免重启重连、stdout 零非协议行、官方 `@modelcontextprotocol/sdk` 客户端交叉验证握手与工具调用、测试后项目根 `package.json` 零依赖污染、退出后端口关闭且连接文件删除。（官方 SDK 仅首次测试时自动安装在 `tests/.tmp/mcp-sdk-isolated` 独立目录，带独立 `package.json` 与 `--prefix` 隔离，不写入项目依赖。）

界面自动化（55 项）：先以 `--remote-debugging-port=9222` 启动应用，再运行 `npm run test:ui`（脚本会连接运行中的 Mock 模型服务，先确认 8799 端口已启动）。脚本通过 CDP 驱动真实窗口，覆盖首次启动新手指引翻页、首页、新建任务两步、解析/改写/写入/收割、任务记录、使用指南（含常见问题展开、重看指引、许可版权与免责章节、许可全文弹窗标签切换与 Esc 关闭、侧栏版权按钮）、规则库、设置（测试连接、术语注解气泡、Agent 接入卡片、专有许可与版权署名展示、官方外链白名单拒绝任意 URL）、深色主题、删除确认、最小窗口 1000×680 下的横向溢出与文本裁切检查。巡检截图输出到 `tests/.tmp/ui/shots/`，不会改动 `docs/screenshots/` 中的说明截图。

依赖漏洞检查请使用 npm 官方源（国内镜像源不支持安全审计接口）：

```bash
npm audit --registry=https://registry.npmjs.org
```

## 打包

```bash
npm run package          # 一次打包全部平台（也可用 package:win / package:mac / package:linux 只打一个）
```

| 产物 | 说明 |
| --- | --- |
| `release/AIGCkiller-Setup-<版本>.exe` | Windows NSIS 安装向导程序（由 `electron-builder.yml` 定义：安装时默认自动创建桌面与开始菜单快捷方式、写入 AppUserModelID `com.aigckiller.desktop`，并在系统应用列表注册卸载程序；卸载时默认保留用户数据目录） |
| `release/AIGCkiller-win32-x64/` + `.zip` | Windows 免安装目录（Electron Packager） |
| `release/AIGCkiller-linux-x64/` + `.tar.gz` | Linux 目录；压缩包由 `scripts/package-linux-tar.py` 写入 0755 / 4755 / 0644 权限位 |
| `release/AIGCkiller-darwin-x64-v1.0.1.zip`、`...-darwin-arm64-v1.0.1.zip` | macOS 应用包；在非 macOS 主机上由 `scripts/package-macos.py` 直接对官方 darwin 运行时 zip 做改名、改写 Info.plist、替换图标、注入应用文件，完整保留符号链接与可执行权限（Windows 无符号链接权限也能打） |

说明：本仓库的 macOS / Linux 产物是在 Windows 上交叉打包的，已通过 zip 结构、Info.plist、符号链接、权限位以及 Mach-O 二进制与官方运行时逐字节一致性和 ad-hoc 代码页签名校验（macOS zip 内另附带一键去隔离启动脚本 `Open-AIGCkiller-first-time.command`），但未在真实 macOS / Linux 设备上启动验证；macOS 包未做 Developer ID 付费签名与苹果公证。压缩包生成完毕后会自动调用 `scripts/sign-release.py` 对当前版本的全部发布文件（Windows Setup 安装器与四个平台压缩包）生成 GPG 分离签名与 `SHA256SUMS.txt` 并完成自检（如需只打包不重签，可手动执行 `node scripts/package.mjs` 后再单独运行签名脚本）。

## 支持作者与官方身份说明

作者本人的官方爱发电主页：**https://afdian.com/a/prototype-wwzh**

- **完全自愿，不影响任何免费权利**：本软件对个人与团体内部使用免费。爱发电上的发电与赞助只是用户自愿表达对作者的支持，**不作为获取软件、下载安装包、解锁功能或接收后续版本的条件**。不赞助的用户与赞助的用户拥有完全相同的使用权利和全部功能。
- **禁止第三方拿赞助名义卖软件**：任何个人或组织不得打着「替作者在爱发电代收」「赞助作者才能下载」的旗号出售或收费分享本软件——这类行为既未经授权，也直接违反本许可证第 4.2 条禁止变相收费的条款。正版安装包只在下方 GitHub Releases 免费提供。
- **作者本人公开身份页（用于防冒名）**：作者公开的官方页面目前为 GitHub 仓库（https://github.com/prototype-wwzh/aigckiller-desktop ）与上述爱发电主页。其他声称「作者本人」「官方直营」并在闲鱼、淘宝、付费群、网盘群售卖本软件的账号，均非本软件授权销售渠道。
- **联系分工**：商业授权、修改或收费分发的书面许可仍统一通过 GitHub Issues（https://github.com/prototype-wwzh/aigckiller-desktop/issues ）办理（须有明确文字授权）；爱发电主页用于了解作者、自愿支持与核对作者公开身份。

---

## 许可证与使用限制（专有免费许可，非 OSI 开源协议）

**一句话说明**：本软件桌面版自研代码采用 **AIGCkiller Desktop Free Use License 1.0**（完整中英双语法律文本见根目录 `LICENSE`，中文文本优先）。这是「源码可见的专有免费软件许可」，**不是 OSI 认定的开源（Open Source）许可证**：个人与团体内部免费使用，但**禁止销售、变相收费与修改软件**。

你可以做的：

- **个人与团体免费内部使用**：个人用户以及公司、学校、科研机构、工作室等团体均可免费下载、安装并在内部运行**原版**软件，无需支付软件许可费。
- **原样免费转发**：可以把从官方 Releases 下载的、**未经任何修改**的安装包或源码压缩包免费转发给别人，前提是：
  1. 不收取任何直接、间接或变相费用；
  2. 完整附带 `LICENSE`（或 `AIGCkiller-LICENSE.txt`）、包含全部 `Required Notice:` 行的版权声明文件以及 `THIRD-PARTY-NOTICES` 文件；
  3. 标明官方发布地址 `https://github.com/prototype-wwzh/aigckiller-desktop/releases`，不冒充官方、不暗示官方背书；
  4. 不增删、不替换压缩包内任何文件。

你不可以做的（未经著作权人 prototype-wwzh 事先书面明确授权）：

- **禁止销售、出售与转售**：不得以任何形式售卖本软件（含原版、安装包、源码或其任何部分），也不得打着「正版」「官方授权」「渠道版」等旗号收费分发。
- **禁止一切变相收费**：禁止设置下载费、云盘提取码费、会员费、VIP 费、群费或付费入群门槛、赞助/打赏解锁下载、付费课程或资料捆绑附送、装机预装收费、「远程安装费 / 技术服务费 / 辛苦费」等名义收费；禁止将本软件作为吸引付费购买的赠品或引流噱头。
- **禁止对外收费托管同类服务**：禁止将本软件部署为面向外部用户提供同类改写功能的在线服务（SaaS / 网页版 / API 服务）并直接或间接收费（团体内部局域网仅供本单位员工自用、不对外收费的除外）。
- **禁止修改与二次封装**：禁止修改源码、编译后代码、界面文字与布局、图标、配置、提示词编排逻辑或许可证文件；禁止反编译/逆向（法律强制不可排除的最低限度除外）；禁止改壳、换皮、二次打包、补丁或破解；禁止把专有代码、界面设计或编排逻辑抽取另做软件发布（免费发布也禁止）。
- **禁止去除版权与许可声明**：不得删除、遮挡、篡改软件或文件内的版权信息、`Required Notice:` 行、许可声明、官方渠道声明或第三方许可声明。
- **违约后果**：一旦违反上述条款，全部许可授权**立即自动终止**（无需另行通知，不设整改宽限期）；违规者须立即停止使用、删除全部副本与网盘分享、下架所有发布或售卖链接，并依法赔偿损失及合理维权开支（律师费、公证费、诉讼费等）。
- **免责与责任限制**：软件按「现状」（AS IS）提供，不保证降低 AI 检测率或任何通过率，不保证改写完全符合原意。在法律允许的最大范围内，著作权人不承担论文被拒、学位/答辩受影响、账号封禁、数据丢失、接口扣费等直接或间接损害赔偿责任，累计赔偿责任上限为你向作者实际支付的软件许可费（免费获取即为人民币 0 元）。依法不得预先排除或限制的责任（如适用法律规定对故意或重大过失造成人身/财产损害不得免责的情形）不受此限。
- **学术规范与商标边界**：使用者须自行遵守学校、期刊、用人单位与检测平台的学术诚信和工具使用规定。本软件与知网、维普、DeepSeek、OpenAI 等机构无任何官方隶属或合作背书关系。

如需商业授权（例如获得书面的收费分发或二次开发许可），请通过官方仓库的 **Issues**（https://github.com/prototype-wwzh/aigckiller-desktop/issues ）与著作权人联系。未收到官方渠道明确文字授权即视为未授权。作者本人的爱发电公开主页（https://afdian.com/a/prototype-wwzh ）可用于核对作者身份与自愿支持作者，但商业授权条款仍以 GitHub Issues 明确写出的文字确认为准。

> 历史许可说明：本仓库最早期的初始源码提交（`8d1c0afe`）曾短暂以 PolyForm Shield 1.0.0 发布；该历史提交快照按其当时公开文本处理。**自 v1.0.0 正式发行版与后续提交起，桌面版自研部分统一以当前 `LICENSE`（AIGCkiller Desktop Free Use License 1.0）为准**，官方 Releases 中的所有安装包均只附带并适用本专有免费许可。

### 上游代码与第三方组件许可

- 上游规则文档与四段 Python 脚本来自 [FuChuanPro/AIGCkiller](https://github.com/FuChuanPro/AIGCkiller)（提交 `836cdc0`，**MIT License**），作为原样副本位于 `vendor/AIGCkiller/`（详见 `vendor/UPSTREAM.md`）。上游文件的 `vendor/AIGCkiller/LICENSE` 与版权 `Copyright (c) 2026 FuChuanPro` 已完整保留，上游文件本身仍按上游 MIT 许可授权（本仓库许可证不改变上游原件的许可属性）。
- Electron、Chromium、React、前端依赖以及运行时由用户自装的 Python 依赖包各自遵循其原始许可（注意 PyMuPDF 为 AGPL-3.0 或商业双许可），详见 `THIRD_PARTY_NOTICES.md` 与安装包内附带完整原文的 `THIRD-PARTY-NOTICES.txt`。

## 合规声明

本工具用于通过深度句法重构、段落去模板化与自然书面表达提升论文写作质量，不篡改专业术语、研究数据与参考文献，不提供伪造第三方检测报告或修改文件时间戳的功能，也不对任何第三方检测平台的分值或通过率作承诺。提交定稿前请通读改动段落，核对数据、引文、术语与段落衔接，并自行确认使用方式符合所在学校、期刊或用人单位的学术规范与披露要求。
