# AIGCkiller DSH（DeepSeek Harness）专属配置与优化指南

**DSH（DeepSeek Harness）** 是 DeepSeek 开源的本地 AI Agent 运行框架，原生支持基于 `SKILL.md` 的技能渐进式加载、本地 Shell / Python 脚本执行，以及多模型 Provider 灵活切换。借助 DSH，你可以在本地完整运行 AIGCkiller 的**全自动报告解析、规则校验、Word 原格式标黄批注写入与十保一自动收割**流水线，且论文全程留在本地硬盘，隐私更有保障。

---

## 一、安装与技能挂载步骤

### 1. 克隆本仓库到 DSH 本地技能目录
将 `AIGCkiller` 克隆到你的项目工作区技能目录（或 DSH 指定的全局 Skills 目录）：

```bash
git clone https://github.com/FuChuanPro/AIGCkiller.git skills/yingfenshen-deai
```
*(若你的 DSH 客户端使用 `.agents/skills/` 目录，也可克隆至 `.agents/skills/yingfenshen-deai`，确保 `SKILL.md` 位于该子目录根部即可被自动识别。)*

### 2. 安装配套 Python 依赖
```bash
pip install -r skills/yingfenshen-deai/requirements.txt
```
依赖包仅包含 `python-docx`、`pymupdf` 与 `lxml`，用于无损读写 Word 排版/原生批注与解析官方 PDF 报告。

---

## 二、DSH 专属四大优化技巧

### 1. 利用 DSH 多模型切换，打造“跨模型极致影分身”（核心优势）
在执行**模式二（极致影分身·十保一）**时，单一模型连续写出 10 个版本，有时在底层用词概率分布上仍会存在隐性相似。DSH 支持无缝切换不同模型提供商（如 DeepSeek、OpenAI、Anthropic、Kimi、GLM 等），建议采用**跨模型混编策略**：
- **前半组变体（`01–05`）**：使用主模型（如 DeepSeek 系列）生成；
- **后半组变体（`06–10`）**：在 DSH 中切换另一个不同底座的模型生成；
- 最终汇总至同一 `chunk_out_*.json`，统一经过 `validate_rewrites.py` 校验（会自动核查 10 版两两相似度是否严格 `< 0.78`）并写入 Word。

这样既能完整保留本技能的平台规则，又能从模型底层概率分布上进一步拉开 10 个影分身的差异。

### 2. 分块逐批处理，防止长上下文规则稀释
当标红段落超过 10 段时，建议在启动指令中要求 DSH 严格按 `extract_report_red.py --chunks 6` 切块后**逐块改写、逐块落盘校验**：
- 每完成 1 个 `chunk_in_k.json` 就立即调用 `validate_rewrites.py` 检查退出码是否为 `0`；
- 如有报错（如混入禁用词、缺失引文 `[n]`、某两版过于相似），只针对报错项局部返工，避免整篇重来浪费 Token。

### 3. 超字数检测平台自动拆卷
若使用**模式二（极致影分身）**导致测试稿总字符数超过知网/维普单次检测上限（例如 10 万字），可在调用 `apply_to_docx.py` 时附带 `--split-max-chars 95000`，脚本会自动在安全边界将文档拆分为多卷，同时完整保留每卷的排版样式与原生批注。

### 4. 回传报告本地一键收割
将影分身测试稿送检后，把官方回传的 PDF/HTML 报告放到本地工作目录，让 DSH 运行 `harvest_winners.py`，即可自动统计每段全黑通过版、择优保留并一键清除所有标黄与批注，输出干净终稿与残余顽固段清单。

---

## 三、DSH 对话启动话术示例

- **模式一（极致单项）**：
  > 请加载 `yingfenshen-deai` 技能的【知网 / 维普】分支，读取当前目录的 `论文.docx` 与 `检测报告.zip`，按【模式一：极致单项修改】仅修改标红段落。请先运行 `extract_report_red.py` 锁定范围，改写完成后务必通过 `validate_rewrites.py` 校验，再调用 `apply_to_docx.py` 输出原格式精修版 `.docx`。

- **模式二（极致影分身·十保一）**：
  > 请加载 `yingfenshen-deai` 技能的【知网 / 维普】分支，对 `论文.docx` 和 `检测报告.zip` 执行【模式二：极致影分身】。按 `--chunks 6` 分块逐块生成 10 个差异化影分身变体并逐块跑通 `validate_rewrites.py`，全部通过后调用 `apply_to_docx.py` 生成标黄并带原生 Word 批注的测试稿（若超 95000 字自动拆卷）。

- **自动收割（Harvest）**：
  > 影分身测试稿已送检，回传报告为 `回传报告.pdf`。请调用 `harvest_winners.py` 解析色块并执行十保一自动收割，为每段保留最佳全黑通过版本，清除全部标黄和批注后输出干净终稿，并列出残余未全黑的段落。
