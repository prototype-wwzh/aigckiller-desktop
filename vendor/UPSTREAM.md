# 上游副本说明

本目录 `vendor/AIGCkiller/` 是以下开源项目的原样副本，未修改任何文件：

- 项目：AIGCkiller｜降AISkill（知网 & 维普 AIGC 降重工具）
- 仓库：https://github.com/FuChuanPro/AIGCkiller
- 提交：`836cdc0e58fe7bdad06c41adb4d546cba76bdc45`（2026-12-25）
- 许可：MIT License（见 `vendor/AIGCkiller/LICENSE`）

桌面版只在外层做流程编排与界面封装：

- `scripts/extract_report_red.py` → 任务「解析报告」
- `scripts/validate_rewrites.py` → 每块改写的强制校验
- `scripts/apply_to_docx.py` → 任务「写入 Word」
- `scripts/harvest_winners.py` → 任务「十保一自动收割」
- `platforms/<平台>/*.md` → 按平台注入系统提示词，并在应用「规则库」页面原样展示

升级上游时，直接用上游仓库对应提交覆盖本目录即可，无需改动桌面版代码。
