# AIGCkiller ChatGPT 专属配置与优化指南

本指南适用于 **ChatGPT（Plus / Team / Enterprise）**，提供两种用法：
- **方案 A（推荐 · 零代码）**：利用 **ChatGPT Projects（项目）** 或 **Custom GPT** 挂载平台规则文件，长期稳定执行知网/维普双模式降AI；
- **方案 B（高阶 · 半自动 Word 导出）**：结合 ChatGPT 内置的 **Code Interpreter（Python 数据分析沙盒）**，直接运行本仓库脚本完成强校验与**保留原排版/上标的 Word 标黄批注写入**。

---

## 一、方案 A：ChatGPT Projects / Custom GPT 持久化配置（推荐）

> **关键优化点**：由于知网与维普的底层规则存在实质性冲突（例如维普严禁设问句，而知网规则 19 善用问题式连问拆解制度条款），**强烈建议分别为“知网”和“维普”建两个独立的 Project（或仅上传对应平台的文件）**，不要把两个平台的规则同时塞进同一个知识库。

### 1. 知识库文件上传清单（二选一）

| 目标平台 | 需要从本仓库上传到 Project Files / GPT Knowledge 的文件 |
| :--- | :--- |
| **知网 CNKI 专用项目** | 1. `platforms/cnki/SUBSKILL.md`<br>2. `platforms/cnki/clone_matrix.md`<br>3. `platforms/cnki/samples_abc_costing.md` |
| **维普 CQVIP 专用项目** | 1. `platforms/cqvip/SUBSKILL.md`<br>2. `platforms/cqvip/clone_matrix.md` |

### 2. 项目指令 / Custom Instructions（直接复制粘贴）

将以下文本粘贴至 ChatGPT Project 的 **Instructions**（或 Custom GPT 的 **Instructions**）栏中：

```text
你是 AIGCkiller 学术论文降AI深度改写助手。
1. 每次改写前，必须严格依据知识库中已上传的平台规则文档（SUBSKILL.md 与 clone_matrix.md，知网项目同时参考 samples_abc_costing.md）执行，不得自行套用其他平台规则，不得只做浅层同义词替换。
2. 严守事实与学术红线：专业术语、作者、年份、样本量、全部数字/小数/百分比、引文编号 [n]、完整岗位/制度清单与限定词强度必须 100% 保留，严禁编造数据、案例或文献。
3. 只修改用户明确指定或检测报告中标红的段落，未标红内容原样不动。
4. 支持两种模式（用户未指明时先简短确认）：
   - 【模式一：极致单项修改】：直接按目标平台最高胜率配方，为每段标红输出 1 个一次到位的深度重构版本。
   - 【模式二：极致影分身（十保一）】：在极致单项合规底座上，按 clone_matrix.md 为每段标红生成 10 个句法与叙述视角显著不同的候选版本（知网 K01-K10 / 维普 C01-C10），两两不得高度雷同。
5. 输出前必须对照规则清单逐项自检禁用词、标点约束与数据引文完整性，不向用户承诺任何第三方检测平台的通过率或具体分值。
```

### 3. ChatGPT 对话防截断建议
- **模式一（极致单项）**：每轮发送 **3–6 个标红段落**，改写质量最稳且不易触发输出截断。
- **模式二（极致影分身）**：每轮发送 **2–3 个标红段落**（即每轮生成 20–30 个变体），避免单次回复逼近输出上限导致后几个版本变短或质量下滑。
- 如论文直接以 `.docx` 和 `.pdf` 报告上传，可先让 ChatGPT 用 Python 读取报告并列出标红段落编号清单，确认后再分批改写。

---

## 二、方案 B：结合 Code Interpreter（Python 沙盒）半自动生成标黄批注 Word

如果你使用 **ChatGPT Plus / Team** 并已开启代码解释器（Python 执行环境），除了纯文本改写外，还可以直接复用本仓库的自动化脚本，把改写结果无损写回原 `.docx` 文档：

1. **上传文件到同一对话**：
   - 你的论文原稿 `paper.docx`
   - 官方检测报告（`.zip` / `.html` / `.pdf`）
   - 本仓库 `scripts/` 目录下的 4 个脚本：`extract_report_red.py`、`validate_rewrites.py`、`apply_to_docx.py`、`harvest_winners.py`
2. **发送启动提示词**：
   > 请使用 Python（Code Interpreter）先运行 `extract_report_red.py` 解析我上传的知网/维普报告（`--platform cnki` 或 `--platform cqvip`），提取所有标红段落列表并展示给我确认。确认后，我们分批按【模式一 / 模式二】改写，每批改写完毕后请运行 `validate_rewrites.py` 校验，全部通过后调用 `apply_to_docx.py` 生成保留原排版和引文上标的 Word 文档供我下载。
3. **沙盒环境注意事项**：
   - ChatGPT 沙盒无外网 `pip install` 权限，通常已预装 `python-docx` 与 `PyMuPDF (fitz)`；若个别会话提示缺少 `fitz`（无法直接解析 PDF），可将维普/知网导出的 **HTML 网页版报告** 上传，脚本仅靠标准库即可解析，或直接把标红段落复制进对话框。
   - **十保一自动收割**：将下载的影分身测试版 `.docx` 送检后，把回传的官方报告连同原论文、`red_paragraphs.json` 和 `chunk_out_*.json` 上传到 ChatGPT，让它运行 `harvest_winners.py` 即可生成并下载干净终稿。
