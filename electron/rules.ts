import fs from 'node:fs';
import path from 'node:path';
import type { RuleDocInfo } from '../shared/types';

const RULE_DOCS: { info: RuleDocInfo; rel: string }[] = [
  {
    info: { id: 'skill', group: '总览', title: '总控路由与四步流程', desc: '平台分流、双模式与标准执行流程' },
    rel: 'SKILL.md',
  },
  {
    info: { id: 'cnki-rules', group: '知网分支', title: '25 条核心改写规则', desc: '《影分身降AI知网版》全部规则与 24 项交付前检查清单' },
    rel: 'platforms/cnki/SUBSKILL.md',
  },
  {
    info: { id: 'cnki-matrix', group: '知网分支', title: 'K01–K10 影分身矩阵', desc: '极致单项配方与 10 个变体的句法策略' },
    rel: 'platforms/cnki/clone_matrix.md',
  },
  {
    info: { id: 'cnki-samples', group: '知网分支', title: '对比例句库', desc: '24 组作业成本法改写对照与持续学习模板' },
    rel: 'platforms/cnki/samples_abc_costing.md',
  },
  {
    info: { id: 'cqvip-rules', group: '维普分支', title: '实证规律与硬性禁区', desc: '430 样本胜率统计、四大底层机制与禁用语' },
    rel: 'platforms/cqvip/SUBSKILL.md',
  },
  {
    info: { id: 'cqvip-matrix', group: '维普分支', title: 'C01–C10 影分身矩阵', desc: '极致单项配方与 10 个变体的基因组合' },
    rel: 'platforms/cqvip/clone_matrix.md',
  },
  {
    info: { id: 'readme', group: '项目说明', title: 'AIGCkiller 原始说明', desc: '上游开源项目的完整 README（已随应用内置）' },
    rel: 'README.md',
  },
];

export function listRules(): RuleDocInfo[] {
  return RULE_DOCS.map((d) => d.info);
}

export function readRule(root: string, id: string): { info: RuleDocInfo; markdown: string } {
  const doc = RULE_DOCS.find((d) => d.info.id === id);
  if (!doc) throw new Error('规则文档不存在，可先调用 list_rules 查看可用的 id');
  const file = path.join(root, 'vendor', 'AIGCkiller', doc.rel);
  return { info: doc.info, markdown: fs.readFileSync(file, 'utf8') };
}
