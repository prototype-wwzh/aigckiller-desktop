import fs from 'node:fs';
import path from 'node:path';
import type { Platform, RedParagraph, RewriteMode } from '../shared/types';
import { vendorDir } from './py';

export function platformInfo(platform: Platform): { key: Platform; cn: string; system: string; prefix: string } {
  return platform === 'cnki'
    ? { key: 'cnki', cn: '知网', system: '中国知网 AIGC 检测系统（本科 / 硕博 / 期刊版）', prefix: 'K' }
    : { key: 'cqvip', cn: '维普', system: '维普论文检测系统（VPCS / R729 大学生版与期刊版）', prefix: 'C' };
}

export function modeInfo(mode: RewriteMode): { key: RewriteMode; cn: string; short: string } {
  return mode === 'single'
    ? { key: 'single', cn: '极致单项修改', short: '单项' }
    : { key: 'clone10', cn: '极致影分身（十保一）', short: '影分身' };
}

function readDoc(root: string, rel: string): string {
  return fs.readFileSync(path.join(vendorDir(root), rel), 'utf8');
}

/** 读取某平台分支需要注入提示词的全部规则文档（原样取自上游仓库） */
export function loadRuleDocs(root: string, platform: Platform): { rel: string; title: string; content: string }[] {
  const base = `platforms/${platform}`;
  const files =
    platform === 'cnki'
      ? [
          { rel: `${base}/SUBSKILL.md`, title: '知网分支子技能 · 25 条核心规则与 24 项检查清单' },
          { rel: `${base}/clone_matrix.md`, title: '知网 · 极致单项与 K01–K10 影分身矩阵' },
          { rel: `${base}/samples_abc_costing.md`, title: '知网 · 24 组作业成本法对比例句库' },
        ]
      : [
          { rel: `${base}/SUBSKILL.md`, title: '维普分支子技能 · R729 实证规律与硬性禁区' },
          { rel: `${base}/clone_matrix.md`, title: '维普 · 极致单项与 C01–C10 影分身矩阵' },
        ];
  return files.map((f) => ({ ...f, content: readDoc(root, f.rel) }));
}

const VALIDATOR_BRIEF = `【自动校验器的硬性检查项（任何一条不满足都会被退回重写）】
1. 每个段落都必须有输出，键名与输入 idx 一一对应，不得多、漏、改名。
2. 每个改写文本长度不得少于 35 个字符。
3. 原文中的 [n] 引文标记必须原样保留（个数与数字完全一致）；原文中所有小数、百分比、三位及以上的整数必须原样出现在改写中。
4. 维普分支禁用：赋能、不过、不是……而是……、并非……而是……、此外、综上所述、总而言之、显而易见、值得注意的是、不可或缺、具有重要、提供有力支撑、基于……视角、首先、其次、再次、再者、值得一提的是、其一、其二、一方面、另一方面、研究者、破折号（—— 或 —）、问号（？）。
   维普禁用行业黑话：痛点、闭环、锚点、链路、断层、梗阻、脉冲、基本盘、增长极、破冰、心智、护城河、打法、裂变、种草（原文以引号自带的除外）。
   维普严格无冒号/分号的范围：极致单项的全部中文段，以及影分身的 C01、C02、C03、C04、C05、C07、C09 —— 这些文本中不得出现「：」与「；」。
   维普英文段禁用 em-dash（— / –）以及 underscore、delve、pivotal、lopsided、deadlock、holistic、foster、leverage。
5. 知网分支禁用：赋能、不过、不是……而是……、首先、其次、再次、再者、值得一提的是、研究者。
   知网句法校验：以句号或叹号结尾的句子，若去掉标点后不足 18 字且不含逗号/分号/冒号/顿号，即判为「落单句」；单个句子逗号数不得达到 6 个、长度不得超过 165 字；同一段中「其 / 该 / 它」三个字合计不得超过 4 次。
6. 影分身模式：每段必须恰好 10 个版本；任意两版之间的文本相似度（difflib.SequenceMatcher）必须小于 0.78；数组顺序对应矩阵编号顺序。`;

const OUTPUT_RULES_SINGLE = `【输出格式（硬性）】
- 只输出一个合法的 JSON 对象：不要 Markdown 代码块、不要注释、不要任何解释文字。
- 键为段落 idx 的十进制字符串，例如 "12"。
- 每个值为对象：{"style": "<风格标签>", "text": "<改写后的正文>"}。
- text 只写改写后的正文本身：不含序号、不含原文、不含换行符；[n] 引文标记保留在正文对应位置。`;

function outputRulesClone10(platform: Platform): string {
  const p = platformInfo(platform).prefix;
  return `【输出格式（硬性）】
- 只输出一个合法的 JSON 对象：不要 Markdown 代码块、不要注释、不要任何解释文字。
- 键为段落 idx 的十进制字符串，例如 "12"。
- 每个值为长度为 10 的数组，数组元素依次为 {"style": "<风格标签>", "text": "<改写后的正文>"}，对应矩阵编号 ${p}01 至 ${p}10 的顺序。
- style 必须逐字使用 clone_matrix.md 表格中「批注风格标签」列的文字（含编号与中文名），例如 "${p}01-${platform === 'cqvip' ? '本科朴素直叙' : '拆串换序主干重构'}"。
- 若段落为英文摘要，10 个标签改用 ${platform === 'cqvip' ? 'E01–E10' : 'KE01–KE10'} 矩阵中对应的风格名。
- text 只写改写后的正文本身：不含序号、不含原文、不含换行符；[n] 引文标记保留在正文对应位置。`;
}

export function buildSystemPrompt(root: string, platform: Platform, mode: RewriteMode): string {
  const p = platformInfo(platform);
  const m = modeInfo(mode);
  const docs = loadRuleDocs(root, platform)
    .map((d) => `\n===== 规则文档：${d.rel}（${d.title}） =====\n${d.content.trim()}`)
    .join('\n');

  return `你是一名严谨的中文学术改写引擎，正在执行开源项目 AIGCkiller 的「${p.cn}分支 · ${m.cn}」任务。你的唯一职责是：严格按照下方规则文档，对输入 JSON 中每一个标红段落做深度重构改写，并按要求只输出一个合法 JSON 对象。

【任务设定】
- 平台分支：${p.cn}（${p.system}）。不同检测平台规则互斥，本次只允许使用 ${p.cn} 分支规则，不得混用另一平台写法。
- 执行模式：${m.cn}${mode === 'single' ? '（每段只输出 1 个最稳妥的黄金版本）' : '（每段输出 10 个结构与角度实质不同的版本，供送检后十保一）'}。
- 事实红线：专业术语、作者与年份、研究对象、样本量、全部数值与单位、引文编号 [n]、限定词强度（可能/可/不低于/纳入考核等）必须与原文一致；不得编造数据、文献或机制。
- 只修改输入给出的标红段落，未给出的段落一律不动。

${docs}

${mode === 'single' ? `${OUTPUT_RULES_SINGLE}\n- single 模式的 style 统一填 "极致单项"。` : ''}
${mode === 'clone10' ? outputRulesClone10(platform) : ''}

${VALIDATOR_BRIEF}

【工作方式】
- 逐段逐句处理，不跳过难改的段落，不做浅层同义词替换。
- 输出前在内部自检上述校验项（引文、数字、禁用词、标点、句长、落单句、版本差异度），确认无误后再给出最终 JSON。
- 最终回复必须只有 JSON 本身。`;
}

export function slimRecords(records: RedParagraph[]): Pick<RedParagraph, 'idx' | 'sec' | 'cat' | 'orig_text'>[] {
  return records.map((r) => ({ idx: r.idx, sec: r.sec || '', cat: r.cat || 'red', orig_text: r.orig_text }));
}

export function buildUserPrompt(records: RedParagraph[], platform: Platform, mode: RewriteMode, chunkLabel: string): string {
  const p = platformInfo(platform);
  const m = modeInfo(mode);
  const body = JSON.stringify(slimRecords(records), null, 2);
  const count = records.length;
  const expect = mode === 'single' ? `每个 idx 对应 1 个 {"style", "text"} 对象` : `每个 idx 对应 10 个 {"style", "text"} 对象的数组`;
  return `请改写下面这一批共 ${count} 个${p.cn}标红段落（${chunkLabel}），按「${p.cn} · ${m.cn}」规则执行。

待改写段落（JSON 数组）：
${body}

输出要求：只输出一个 JSON 对象，包含以上全部 ${count} 个 idx（${records.map((r) => r.idx).join('、')}），${expect}；不要输出代码块标记或任何解释文字。`;
}

export function buildRepairPrompt(errors: string[], count: number): string {
  const list = errors.slice(0, 40).map((e) => `- ${e}`).join('\n');
  return `自动校验器未通过你上一次的输出，问题如下：
${list}
${errors.length > 40 ? `- （其余 ${errors.length - 40} 条略）` : ''}
请逐条修复以上全部问题，保持原意、数据与引文不变，并重新输出【完整的 JSON 对象】，覆盖本批全部 ${count} 个段落，格式与系统要求完全相同。只输出 JSON。`;
}

export function buildFormatRepairPrompt(reason: string, count: number, expectedIdx: number[]): string {
  return `你上一次的输出无法通过程序解析：${reason}
请重新输出【完整的 JSON 对象】，键为 ${expectedIdx.join('、')}（共 ${count} 个），格式严格遵循系统要求：不要 Markdown 代码块、不要任何解释文字，只输出 JSON 本身。`;
}
