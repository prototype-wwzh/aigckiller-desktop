import type { Platform, RewriteMode, Task, TaskStatus, TaskSummary } from '../../shared/types';

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatClock(ts: number): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function formatSmartTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return `今天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (ts >= startOfToday - 86400000) return `昨天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.getFullYear() === now.getFullYear()) return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} 秒`;
  const m = Math.floor(s / 60);
  return `${m} 分 ${Math.round(s - m * 60)} 秒`;
}

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 13) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}

export type Tone = 'neutral' | 'accent' | 'red' | 'amber' | 'green' | 'violet';

const STATUS_META: Record<TaskStatus, { label: string; tone: Tone; pulse?: boolean }> = {
  created: { label: '准备中', tone: 'neutral' },
  extracting: { label: '正在解析报告', tone: 'accent', pulse: true },
  extracted: { label: '待改写', tone: 'neutral' },
  extract_failed: { label: '解析失败', tone: 'red' },
  rewriting: { label: '正在改写', tone: 'accent', pulse: true },
  rewritten: { label: '已改好', tone: 'green' },
  applying: { label: '正在写回 Word', tone: 'violet', pulse: true },
  done: { label: 'Word 已生成', tone: 'green' },
  harvesting: { label: '正在收割', tone: 'violet', pulse: true },
  harvested: { label: '收割完成', tone: 'green' },
  failed: { label: '失败', tone: 'red' },
};

export function statusMeta(status: TaskStatus): { label: string; tone: Tone; pulse?: boolean } {
  return STATUS_META[status] ?? { label: status, tone: 'neutral' };
}

export function platformText(p: Platform): string {
  return p === 'cnki' ? '知网' : '维普';
}

export function platformFull(p: Platform): string {
  return p === 'cnki' ? '中国知网 AIGC 检测' : '维普论文检测系统';
}

export function modeText(m: RewriteMode): string {
  return m === 'single' ? '极致单项' : '极致影分身';
}

export function modeFull(m: RewriteMode): string {
  return m === 'single' ? '极致单项修改' : '极致影分身（十保一）';
}

export function fileKind(name: string): 'docx' | 'zip' | 'pdf' | 'html' | 'other' {
  const ext = name.toLowerCase().split('.').pop() || '';
  if (ext === 'docx') return 'docx';
  if (ext === 'zip') return 'zip';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'html' || ext === 'htm') return 'html';
  return 'other';
}

export function verdictText(v: string): string {
  switch (v) {
    case 'PASS_FULL':
      return '全黑通过';
    case 'PASS_PARTIAL':
      return '部分通过';
    case 'MEDIUM':
      return '中度疑似';
    case 'RED':
      return '高疑似';
    case 'UNMATCHED':
      return '未匹配';
    default:
      return v;
  }
}

export function pct(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${Math.round(v * 100)}%`;
}

export function summarize(t: Task): TaskSummary {
  const doneParas = t.chunks.reduce((n, c) => n + (c.status === 'done' ? c.paraIdxs.length : 0), 0);
  return {
    id: t.id,
    title: t.title,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    platform: t.platform,
    mode: t.mode,
    status: t.status,
    busy: t.busy,
    targetCount: t.diagnosis?.target_count ?? t.paragraphs.length,
    redCount: t.diagnosis?.red_count ?? 0,
    mediumCount: t.diagnosis?.medium_count ?? 0,
    outputCount: t.outputs.length,
    doneParas,
    totalParas: t.diagnosis?.target_count ?? 0,
    cleared: t.harvest?.cleared,
    harvestTotal: t.harvest?.total,
  };
}
