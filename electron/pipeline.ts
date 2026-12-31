import fs from 'node:fs';
import path from 'node:path';
import type {
  ChunkState,
  Diagnosis,
  HarvestSummary,
  NewTaskInput,
  Platform,
  RedParagraph,
  RewriteMode,
  RewriteStats,
  RewriteVariant,
  Settings,
  Task,
} from '../shared/types';
import { Store } from './store';
import { chat, LlmError, type LlmMessage } from './llm';
import {
  buildFormatRepairPrompt,
  buildRepairPrompt,
  buildSystemPrompt,
  buildUserPrompt,
  modeInfo,
  platformInfo,
} from './prompts';
import { detectPython, humanizePythonError, resolveEnv, runUpstreamScript, type PyEnv } from './py';
import { ensureDir, errorMessage, newId, readJson, writeJsonAtomic } from './util';

interface Job {
  abort: AbortController;
  cancelled: boolean;
}

interface RewriteCtx {
  task: Task;
  job: Job;
  settings: Settings;
  pyEnv: PyEnv;
  root: string;
  systemPrompt: string;
  stats: RewriteStats;
}

class CancelledError extends Error {
  constructor() {
    super('已取消');
    this.name = 'CancelledError';
  }
}

type PayloadValue = RewriteVariant | RewriteVariant[];
type UpstreamPayload = Record<string, PayloadValue>;

interface ParsedOk {
  ok: true;
  value: UpstreamPayload;
}
interface ParsedFail {
  ok: false;
  reason: string;
}
type Parsed = ParsedOk | ParsedFail;

interface UnitResult {
  outputs: UpstreamPayload;
  failedIdxs: number[];
  errors: string[];
}

type Emit = (task: Task) => void;

const MAX_LOG = 400;

function targetIdxs(task: Task): number[] {
  return (task.paragraphs || []).map((p) => p.idx);
}

/** 把上游四段脚本编排成一条可取消、可续跑的任务流水线 */
export class Pipeline {
  private jobs = new Map<string, { job: Job; task: Task }>();

  constructor(
    private readonly store: Store,
    private readonly root: string,
    private readonly emit: Emit,
  ) {
    this.recoverInterrupted();
  }

  /** 启动时清理上次中途退出遗留的忙碌状态，保留已完成的改写结果并恢复为可继续操作的状态 */
  private recoverInterrupted(): void {
    for (const t of this.store.listTasks()) {
      if (!t.busy && !['extracting', 'rewriting', 'applying', 'harvesting'].includes(t.status)) continue;
      t.busy = null;
      t.progress = undefined;
      for (const c of t.chunks) {
        if (c.status === 'done') continue;
        const done = this.readChunkOut(t, c.index);
        if (done && c.paraIdxs.length > 0 && c.paraIdxs.every((idx) => done[String(idx)])) c.status = 'done';
        else if (c.status === 'running') c.status = 'pending';
      }
      if (t.status === 'extracting') {
        if (t.paragraphs.length > 0 && t.chunks.length > 0) t.status = 'extracted';
        else {
          t.status = 'extract_failed';
          t.error = '上次解析中途退出，没有完成；请点「重新解析」再试一次';
        }
      } else if (t.status === 'rewriting') {
        t.error = undefined;
        t.status = t.chunks.length > 0 && t.chunks.every((c) => c.status === 'done') ? 'rewritten' : 'extracted';
      } else if (t.status === 'applying') {
        t.status = t.outputs.some((o) => o.kind === 'single' || o.kind === 'clone10') ? 'done' : 'rewritten';
      } else if (t.status === 'harvesting') {
        t.status = t.harvest ? 'harvested' : t.outputs.some((o) => o.kind === 'single' || o.kind === 'clone10') ? 'done' : 'rewritten';
      }
      this.log(t, 'warn', '上次运行中途退出，已恢复为可继续状态：已完成的改写结果已保留，可直接继续操作');
      try {
        this.store.writeTask(t);
      } catch {
        /* 单个任务写入失败不影响其它任务恢复 */
      }
    }
  }

  // ───────────────────────────── 基础工具 ─────────────────────────────

  private getTask(id: string): Task {
    const t = this.store.readTask(id);
    if (!t) throw new Error('任务不存在或已被删除');
    return t;
  }

  private save(task: Task, persist = true): void {
    task.updatedAt = Date.now();
    if (persist) this.store.writeTask(task);
    this.emit(task);
  }

  private log(task: Task, level: 'info' | 'success' | 'warn' | 'error', text: string): void {
    task.log.push({ t: Date.now(), level, text });
    if (task.log.length > MAX_LOG) task.log.splice(0, task.log.length - MAX_LOG);
  }

  private ensureIdle(id: string): void {
    if (this.jobs.has(id)) throw new Error('该任务正在处理中，请等待完成或先取消');
  }

  private workDir(task: Task): string {
    return path.join(this.store.taskDir(task.id), 'work');
  }

  private outDir(task: Task): string {
    return path.join(this.store.taskDir(task.id), 'out');
  }

  private async pythonEnv(): Promise<{ pyEnv: PyEnv; version: string }> {
    const settings = this.store.getSettings();
    const info = await detectPython(settings.pythonPath);
    if (!info.ok) throw new Error(info.error || '未找到可用的 Python 3');
    if (info.missing.length > 0) {
      throw new Error(`Python 缺少依赖：${info.missing.join('、')}。请到「设置 → 运行环境」一键安装`);
    }
    return { pyEnv: resolveEnv(info.path), version: info.version };
  }

  // ───────────────────────────── 创建任务 ─────────────────────────────

  createTask(input: NewTaskInput): Task {
    if (input.platform !== 'cnki' && input.platform !== 'cqvip') throw new Error('请选择知网或维普平台');
    if (input.mode !== 'single' && input.mode !== 'clone10') throw new Error('请选择极致单项或极致影分身模式');
    const paper = input.paperPath;
    const report = input.reportPath;
    if (!paper || !fs.existsSync(paper)) throw new Error('论文原稿不存在，请重新选择 .docx 文件');
    if (!report || !fs.existsSync(report)) throw new Error('检测报告不存在，请重新选择报告文件');
    if (path.extname(paper).toLowerCase() !== '.docx') throw new Error('论文原稿仅支持 .docx 格式（旧版 .doc 请先在 Word / WPS 中另存为 .docx）');
    if (!['.zip', '.html', '.htm', '.pdf'].includes(path.extname(report).toLowerCase())) {
      throw new Error('检测报告仅支持 .zip / .html / .pdf 格式');
    }

    const id = newId('task');
    const dir = this.store.taskDir(id);
    const sourceDir = path.join(dir, 'source');
    ensureDir(sourceDir);
    ensureDir(path.join(dir, 'work'));
    ensureDir(path.join(dir, 'out'));

    const paperName = path.basename(paper);
    const reportName = path.basename(report);
    const paperCopy = path.join(sourceDir, paperName);
    const reportCopy = path.join(sourceDir, reportName);
    fs.copyFileSync(paper, paperCopy);
    fs.copyFileSync(report, reportCopy);

    const now = Date.now();
    const title = (input.title || '').trim() || path.parse(paperName).name;
    const task: Task = {
      id,
      title,
      createdAt: now,
      updatedAt: now,
      platform: input.platform,
      mode: input.mode,
      includeMedium: !!input.includeMedium,
      chunkCount: Math.max(1, Math.min(20, Math.round(input.chunkCount || 6))),
      splitMaxChars: Math.max(0, Math.round(input.splitMaxChars || 0)),
      paperName,
      reportName,
      paperPath: paperCopy,
      reportPath: reportCopy,
      status: 'created',
      busy: null,
      paragraphs: [],
      chunks: [],
      log: [],
      outputs: [],
    };
    const p = platformInfo(task.platform);
    const m = modeInfo(task.mode);
    this.log(task, 'info', `已创建任务「${title}」：${p.cn} · ${m.cn}`);
    this.log(task, 'info', `原稿：${paperName}`);
    this.log(task, 'info', `报告：${reportName}`);
    this.save(task);
    return task;
  }

  // ───────────────────────────── 第一步：解析报告 ─────────────────────────────

  async startExtract(id: string, includeMedium?: boolean): Promise<void> {
    this.ensureIdle(id);
    const task = this.getTask(id);
    if (typeof includeMedium === 'boolean') task.includeMedium = includeMedium;

    this.jobs.set(id, { job: { abort: new AbortController(), cancelled: false }, task });
    const { job } = this.jobs.get(id)!;
    const startedAt = Date.now();
    try {
      task.busy = 'extract';
      task.status = 'extracting';
      task.error = undefined;
      task.progress = { label: '正在解析检测报告并定位标红段落…', done: 0, total: 1 };
      task.paragraphs = [];
      task.chunks = [];
      task.outputs = [];
      task.harvest = undefined;
      task.harvestReportName = undefined;
      task.rewriteStats = undefined;
      this.save(task);

      const { pyEnv, version } = await this.pythonEnv();
      const work = this.workDir(task);
      if (fs.existsSync(work)) fs.rmSync(work, { recursive: true, force: true });
      ensureDir(work);
      const out = this.outDir(task);
      if (fs.existsSync(out)) {
        for (const f of fs.readdirSync(out)) fs.rmSync(path.join(out, f), { recursive: true, force: true });
      }

      const args = [
        '--platform', task.platform,
        '--docx', task.paperPath,
        '--report', task.reportPath,
        '--out-dir', work,
        '--chunks', String(task.chunkCount),
      ];
      if (task.includeMedium) args.push('--include-medium');

      this.log(task, 'info', `调用 extract_report_red.py（Python ${version}，分块 ${task.chunkCount}${task.includeMedium ? '，包含标橙' : ''}）`);
      const r = await runUpstreamScript(this.root, pyEnv, 'extract_report_red.py', args, {
        timeoutMs: 180000,
        signal: job.abort.signal,
        onLine: (line) => this.log(task, 'info', `[解析] ${line}`),
      });

      if (job.cancelled) throw new CancelledError();
      if (r.code !== 0) throw new Error(humanizePythonError(r));

      const diagFile = path.join(work, 'diagnosis.json');
      const parasFile = path.join(work, 'red_paragraphs.json');
      if (!fs.existsSync(diagFile)) throw new Error('解析脚本没有生成 diagnosis.json，请确认报告与论文是否匹配');
      const diagnosis = readJson<Diagnosis | null>(diagFile, null);
      if (!diagnosis) throw new Error('无法读取解析结果 diagnosis.json');
      const paragraphs = readJson<RedParagraph[]>(parasFile, []);
      task.diagnosis = diagnosis;
      task.paragraphs = Array.isArray(paragraphs) ? paragraphs : [];
      task.chunks = this.buildChunksFromWork(task);

      if (diagnosis.target_count === 0) {
        task.status = 'extracted';
        this.log(task, 'warn', '报告中没有识别到需要处理的标红段落（或报告与论文不匹配），请核对材料后重试');
      } else {
        task.status = 'extracted';
        this.log(
          task,
          'success',
          `解析完成：标红 ${diagnosis.red_count} 段，标橙 ${diagnosis.medium_count} 段，其余黑色 ${diagnosis.black_count} 段；本次目标 ${diagnosis.target_count} 段（约 ${diagnosis.target_chars} 字）`,
        );
        if (diagnosis.medium_count > 0 && !task.includeMedium) {
          this.log(task, 'info', `提示：报告里还有 ${diagnosis.medium_count} 段标橙（中度疑似）未纳入，可在页面上一并处理`);
        }
      }
      task.busy = null;
      task.progress = undefined;
      this.log(task, 'info', `解析耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)} 秒`);
      this.save(task);
    } catch (err) {
      await this.finishFailure(task, err, 'extract');
    } finally {
      this.jobs.delete(id);
    }
  }

  private buildChunksFromWork(task: Task): ChunkState[] {
    const work = this.workDir(task);
    const chunks: ChunkState[] = [];
    for (let i = 1; i <= 50; i++) {
      const file = path.join(work, `chunk_in_${i}.json`);
      if (!fs.existsSync(file)) break;
      const records = readJson<RedParagraph[]>(file, []);
      if (!records.length && i > 1) break;
      chunks.push({
        index: i,
        paraIdxs: records.map((r) => r.idx),
        status: 'pending',
        attempts: 0,
      });
    }
    // 之前已经改写完成的分块：若 chunk_out_i.json 已覆盖该块全部段落，直接标为完成
    for (const c of chunks) {
      const done = this.readChunkOut(task, c.index);
      if (done && c.paraIdxs.every((idx) => done[String(idx)])) {
        c.status = 'done';
      }
    }
    return chunks;
  }

  private readChunkOut(task: Task, index: number): UpstreamPayload | null {
    const file = path.join(this.workDir(task), `chunk_out_${index}.json`);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as UpstreamPayload;
    } catch {
      return null;
    }
  }

  // ───────────────────────────── 第二步：改写 + 校验 ─────────────────────────────

  async startRewrite(id: string): Promise<void> {
    this.ensureIdle(id);
    const task = this.getTask(id);
    if (!task.diagnosis || task.diagnosis.target_count === 0) throw new Error('请先完成报告解析，且报告中有需要处理的标红段落');
    if (task.chunks.length === 0) throw new Error('没有找到分块数据，请重新解析报告');

    const settings = this.store.getSettings();
    if (!settings.llm.baseUrl || !settings.llm.apiKey) throw new Error('尚未配置模型服务，请先到「设置」填写 API 地址与 API Key');
    if (!settings.llm.model) throw new Error('尚未选择模型，请先到「设置」填写模型名称');

    const job: Job = { abort: new AbortController(), cancelled: false };
    this.jobs.set(id, { job, task });
    const startedAt = Date.now();

    const existingDone = task.chunks.filter((c) => c.status === 'done').length;
    const totalParas = task.chunks.reduce((n, c) => n + c.paraIdxs.length, 0);
    let coveredParas = 0;
    const stats: RewriteStats = {
      totalParas,
      doneParas: 0,
      failedParas: 0,
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      startedAt,
    };

    try {
      task.busy = 'rewrite';
      task.status = 'rewriting';
      task.error = undefined;
      task.progress = { label: '准备改写…', done: 0, total: totalParas };
      task.rewriteStats = stats;
      const p = platformInfo(task.platform);
      const m = modeInfo(task.mode);
      this.log(
        task,
        'info',
        existingDone > 0
          ? `继续改写：${existingDone} 个分块已有结果，本次只处理剩余部分（${p.cn} · ${m.cn} · 模型 ${settings.llm.model} · 并发 ${settings.llm.concurrency}）`
          : `开始改写：${p.cn} · ${m.cn} · 共 ${task.chunks.length} 块 / ${totalParas} 段 · 模型 ${settings.llm.model} · 并发 ${settings.llm.concurrency}`,
      );
      this.save(task);

      // 先同步进入「正在改写」状态并占位任务，再检查 Python，避免重复点击造成并发改写
      const { pyEnv } = await this.pythonEnv();

      const ctx: RewriteCtx = {
        task,
        job,
        settings,
        pyEnv,
        root: this.root,
        systemPrompt: buildSystemPrompt(this.root, task.platform, task.mode),
        stats,
      };

      for (const c of task.chunks) {
        const done = this.readChunkOut(task, c.index);
        coveredParas += c.paraIdxs.filter((idx) => done && done[String(idx)]).length;
        if (c.status !== 'done') {
          c.status = 'pending';
          c.error = undefined;
          c.failedIdxs = [];
        }
      }
      // 部分分块此前可能已有部分成功段落，按结果文件实际覆盖数统计，避免重试后少算已完成段数
      stats.doneParas = coveredParas;
      this.updateProgress(task, '正在改写…', stats.doneParas, totalParas, false);

      const pending = task.chunks.filter((c) => c.status === 'pending');
      const limit = Math.max(1, Math.min(8, settings.llm.concurrency || 1));
      await this.runPool(pending, limit, (c) => this.processChunk(ctx, c));

      if (job.cancelled) throw new CancelledError();

      stats.finishedAt = Date.now();
      task.progress = undefined;
      task.harvest = undefined;
      task.busy = null;
      const failedChunks = task.chunks.filter((c) => c.failedIdxs && c.failedIdxs.length > 0);
      if (failedChunks.length > 0) {
        const failedCount = failedChunks.reduce((n, c) => n + (c.failedIdxs?.length || 0), 0);
        task.status = 'rewritten';
        task.error = `仍有 ${failedCount} 段没有通过校验（分布在 ${failedChunks.length} 个分块），可点击「重试失败段落」继续，其他段落不受影响`;
        this.log(task, 'warn', `改写结束：成功 ${stats.doneParas} 段，失败 ${failedCount} 段；可重试失败段落`);
      } else {
        task.status = 'rewritten';
        this.log(task, 'success', `全部 ${totalParas} 段改写并通过自动校验（共调用模型 ${stats.calls} 次，耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)} 秒）`);
      }
      this.save(task);
    } catch (err) {
      await this.finishFailure(task, err, 'rewrite');
    } finally {
      this.jobs.delete(id);
    }
  }

  private updateProgress(task: Task, label: string, done: number, total: number, persist = true): void {
    task.progress = { label, done, total };
    this.save(task, persist);
  }

  private async runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
    let cursor = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (;;) {
        const i = cursor++;
        if (i >= items.length) return;
        await worker(items[i]);
      }
    });
    await Promise.all(runners);
  }

  private async processChunk(ctx: RewriteCtx, chunk: ChunkState): Promise<void> {
    const { task, job } = ctx;
    if (job.cancelled) return;
    const work = this.workDir(task);
    const inFile = path.join(work, `chunk_in_${chunk.index}.json`);
    const records = readJson<RedParagraph[]>(inFile, []);
    if (!records.length) {
      chunk.status = 'done';
      return;
    }
    const existing = this.readChunkOut(task, chunk.index) ?? {};
    const remaining = records.filter((r) => !existing[String(r.idx)]);
    if (remaining.length === 0) {
      chunk.status = 'done';
      return;
    }

    chunk.status = 'running';
    chunk.attempts += 1;
    chunk.error = undefined;
    this.save(task, false);

    try {
      const res = await this.solveUnit(ctx, remaining, chunk.index, 1);
      const merged: UpstreamPayload = { ...existing, ...res.outputs };
      const got = Object.keys(merged).length;
      if (got > 0) writeJsonAtomic(path.join(work, `chunk_out_${chunk.index}.json`), merged);

      const gotNow = Object.keys(res.outputs).length;
      ctx.stats.doneParas += gotNow;
      ctx.stats.failedParas += res.failedIdxs.length;
      if (res.failedIdxs.length > 0) {
        chunk.status = 'failed';
        chunk.failedIdxs = res.failedIdxs;
        chunk.error = res.errors[0] || '校验未通过';
        this.log(task, 'warn', `第 ${chunk.index} 块：${gotNow} 段成功，${res.failedIdxs.length} 段未通过（${chunk.error}）`);
      } else {
        chunk.status = 'done';
        chunk.failedIdxs = [];
        this.log(task, 'success', `第 ${chunk.index} 块完成：${records.length} 段全部通过校验`);
      }
    } catch (err) {
      if (err instanceof CancelledError || job.cancelled) {
        chunk.status = 'pending';
        chunk.error = undefined;
        return;
      }
      chunk.status = 'failed';
      chunk.failedIdxs = remaining.map((r) => r.idx);
      chunk.error = errorMessage(err);
      ctx.stats.failedParas += remaining.length;
      this.log(task, 'error', `第 ${chunk.index} 块失败：${chunk.error}`);
    }

    this.updateProgress(task, `正在改写：已完成 ${ctx.stats.doneParas}/${ctx.stats.totalParas} 段`, ctx.stats.doneParas, ctx.stats.totalParas);
  }

  /** 处理一个段落集合：请求模型 → 解析 JSON → 运行官方校验器 → 不通过则带错误回炉；反复失败则二分拆小重试 */
  private async solveUnit(ctx: RewriteCtx, records: RedParagraph[], chunkIndex: number, depth: number): Promise<UnitResult> {
    const { task, job, settings, stats } = ctx;
    if (job.cancelled) throw new CancelledError();

    const messages: LlmMessage[] = [
      { role: 'system', content: ctx.systemPrompt },
      { role: 'user', content: buildUserPrompt(records, task.platform, task.mode, `第 ${chunkIndex} 块${depth > 1 ? ' · 拆分重试' : ''}`) },
    ];
    const maxRounds = 1 + Math.max(0, settings.llm.repairRounds);
    let lastErrors: string[] = [];
    let truncated = false;

    for (let round = 1; round <= maxRounds; round++) {
      if (job.cancelled) throw new CancelledError();
      this.updateProgress(
        task,
        `第 ${chunkIndex} 块 · 第 ${round} 次请求（${records.length} 段）`,
        stats.doneParas,
        stats.totalParas,
        false,
      );
      stats.calls += 1;
      const res = await chat(settings.llm, messages, { signal: job.abort.signal });
      stats.promptTokens += res.promptTokens;
      stats.completionTokens += res.completionTokens;
      if (res.finishReason === 'length') truncated = true;

      const parsed = this.parseModelJson(res.text, records, task.platform, task.mode);
      if (!parsed.ok) {
        lastErrors = [parsed.reason];
        this.log(task, 'warn', `第 ${chunkIndex} 块第 ${round} 次输出格式不合格：${parsed.reason}`);
        messages.push({ role: 'assistant', content: res.text.slice(0, 12000) });
        messages.push({ role: 'user', content: buildFormatRepairPrompt(parsed.reason, records.length, records.map((r) => r.idx)) });
        if (res.finishReason === 'length' && records.length > 1) break;
        continue;
      }

      const verdict = await this.validateCandidate(ctx, records, parsed.value);
      if (job.cancelled) throw new CancelledError();
      if (verdict.ok) {
        return { outputs: parsed.value, failedIdxs: [], errors: [] };
      }
      lastErrors = verdict.errors;
      this.log(task, 'warn', `第 ${chunkIndex} 块第 ${round} 次未通过校验（${verdict.errors.length} 项）：${verdict.errors.slice(0, 2).join('；')}`);
      messages.push({ role: 'assistant', content: res.text.slice(0, 16000) });
      messages.push({ role: 'user', content: buildRepairPrompt(verdict.errors, records.length) });
    }

    // 校验/格式反复失败：拆小批次重试（每段独立更容易通过，也避免输出截断）
    if (records.length > 1 && depth <= 4) {
      const mid = Math.ceil(records.length / 2);
      const left = records.slice(0, mid);
      const right = records.slice(mid);
      this.log(task, 'info', `第 ${chunkIndex} 块拆分为 ${left.length} + ${right.length} 段分别重试`);
      const a = await this.solveUnit(ctx, left, chunkIndex, depth + 1);
      const b = await this.solveUnit(ctx, right, chunkIndex, depth + 1);
      return {
        outputs: { ...a.outputs, ...b.outputs },
        failedIdxs: [...a.failedIdxs, ...b.failedIdxs],
        errors: [...a.errors, ...b.errors],
      };
    }

    const reason = truncated
      ? '模型输出被截断（达到最大输出长度），请调高「最大输出长度」或减小分块'
      : lastErrors[0] || '多次改写均未通过校验';
    return { outputs: {}, failedIdxs: records.map((r) => r.idx), errors: [reason] };
  }

  private parseModelJson(text: string, records: RedParagraph[], platform: Platform, mode: RewriteMode): Parsed {
    const expected = records.map((r) => String(r.idx));
    let s = (text || '').trim();
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1).trim();
    // 去掉 Markdown 代码块围栏
    s = s.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
    const first = s.indexOf('{');
    const last = s.lastIndexOf('}');
    if (first === -1 || last === -1 || last <= first) return { ok: false, reason: '回复中没有找到 JSON 对象' };
    s = s.slice(first, last + 1);

    let raw: unknown;
    try {
      raw = JSON.parse(s);
    } catch (e) {
      // 常见问题：尾随逗号
      try {
        raw = JSON.parse(s.replace(/,\s*([}\]])/g, '$1'));
      } catch {
        return { ok: false, reason: `JSON 解析失败（${errorMessage(e).slice(0, 80)}）` };
      }
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, reason: '顶层必须是 JSON 对象（以 { 开始）' };

    const map = new Map<string, unknown>();
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      const key = String(k).trim().replace(/^["']|["']$/g, '').replace(/^idx\s*[:=]?\s*/i, '');
      if (/^\d+$/.test(key)) map.set(key, v);
    }
    const missing = expected.filter((k) => !map.has(k));
    if (missing.length > 0) return { ok: false, reason: `缺少这些段落的输出：${missing.join('、')}` };

    const prefix = platformInfo(platform).prefix;
    const value: UpstreamPayload = {};
    const cleanText = (t: unknown): string | null => {
      if (typeof t !== 'string') return null;
      const out = t.replace(/\r?\n+/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
      return out.length > 0 ? out : null;
    };

    for (const key of expected) {
      const v = map.get(key);
      if (mode === 'single') {
        if (typeof v === 'string') {
          const t = cleanText(v);
          if (!t) return { ok: false, reason: `段落 ${key} 的改写文本为空` };
          value[key] = { style: '极致单项', text: t };
        } else if (v && typeof v === 'object' && !Array.isArray(v)) {
          const obj = v as { text?: unknown; style?: unknown };
          const t = cleanText(obj.text);
          if (!t) return { ok: false, reason: `段落 ${key} 缺少 text 字段或文本为空` };
          value[key] = { style: typeof obj.style === 'string' && obj.style.trim() ? obj.style.trim() : '极致单项', text: t };
        } else {
          return { ok: false, reason: `段落 ${key} 应为 {"style","text"} 对象` };
        }
      } else {
        if (!Array.isArray(v)) return { ok: false, reason: `段落 ${key} 应为包含 10 个版本的数组` };
        if (v.length !== 10) return { ok: false, reason: `段落 ${key} 需要 10 个版本，实际返回 ${v.length} 个` };
        const list: RewriteVariant[] = [];
        for (let i = 0; i < v.length; i++) {
          const item = v[i] as { style?: unknown; text?: unknown } | string;
          let style = '';
          let text: string | null = null;
          if (typeof item === 'string') {
            text = cleanText(item);
          } else if (item && typeof item === 'object') {
            style = typeof item.style === 'string' ? item.style.trim() : '';
            text = cleanText(item.text);
          }
          if (!text) return { ok: false, reason: `段落 ${key} 的第 ${i + 1} 个版本缺少有效文本` };
          list.push({ style: style || `${prefix}${String(i + 1).padStart(2, '0')}`, text });
        }
        value[key] = list;
      }
    }
    return { ok: true, value };
  }

  private async validateCandidate(
    ctx: RewriteCtx,
    records: RedParagraph[],
    candidate: UpstreamPayload,
  ): Promise<{ ok: true } | { ok: false; errors: string[] }> {
    const { task, pyEnv } = ctx;
    const tmpDir = path.join(this.workDir(task), '.tmp');
    ensureDir(tmpDir);
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const inFile = path.join(tmpDir, `in_${stamp}.json`);
    const outFile = path.join(tmpDir, `out_${stamp}.json`);
    try {
      fs.writeFileSync(inFile, JSON.stringify(records), 'utf8');
      fs.writeFileSync(outFile, JSON.stringify(candidate), 'utf8');
      const r = await runUpstreamScript(
        this.root,
        pyEnv,
        'validate_rewrites.py',
        ['--platform', task.platform, '--mode', task.mode, '--input', inFile, '--output', outFile],
        { timeoutMs: 90000, signal: ctx.job.abort.signal },
      );
      if (r.code === 0) return { ok: true };
      const errors = r.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l.startsWith('- '))
        .map((l) => l.slice(2).trim());
      if (errors.length === 0) errors.push(humanizePythonError(r));
      return { ok: false, errors };
    } finally {
      for (const f of [inFile, outFile]) {
        try {
          if (fs.existsSync(f)) fs.unlinkSync(f);
        } catch {
          /* 忽略清理失败 */
        }
      }
    }
  }

  // ───────────────────────────── 第三步：写入 Word ─────────────────────────────

  async startApply(id: string): Promise<void> {
    this.ensureIdle(id);
    const task = this.getTask(id);
    if (task.chunks.length === 0) throw new Error('请先完成报告解析与改写');
    const work = this.workDir(task);
    const merged: UpstreamPayload = {};
    for (const c of task.chunks) {
      const data = this.readChunkOut(task, c.index);
      if (data) Object.assign(merged, data);
    }
    if (Object.keys(merged).length === 0) throw new Error('还没有任何通过校验的改写结果，请先完成改写');

    this.jobs.set(id, { job: { abort: new AbortController(), cancelled: false }, task });
    const { job } = this.jobs.get(id)!;
    try {
      task.busy = 'apply';
      task.status = 'applying';
      task.error = undefined;
      task.progress = { label: '正在把改写结果写回 Word 文档…', done: 0, total: 1 };
      this.save(task);

      const { pyEnv } = await this.pythonEnv();
      const targets = targetIdxs(task);
      const missing = targets.filter((idx) => !merged[String(idx)]);
      if (missing.length > 0) this.log(task, 'warn', `有 ${missing.length} 段没有改写结果，这些段落将保留原文不变`);

      const out = this.outDir(task);
      ensureDir(out);
      const p = platformInfo(task.platform);
      const stem = this.safeStem(task.title || task.paperName);
      const args = ['--platform', task.platform];
      let outName: string;

      if (task.mode === 'single') {
        const rewritesFile = path.join(work, 'single_rewrites.json');
        writeJsonAtomic(rewritesFile, merged);
        outName = `${stem}_${p.cn}极致单项版.docx`;
        args.push('--mode', 'single', '--src', task.paperPath, '--meta', path.join(work, 'red_paragraphs.json'), '--rewrites', rewritesFile, '--out', path.join(out, outName));
      } else {
        outName = `${stem}_${p.cn}极致影分身十版本.docx`;
        args.push('--mode', 'clone10', '--src', task.paperPath, '--meta', path.join(work, 'red_paragraphs.json'), '--chunks-dir', work, '--out', path.join(out, outName));
        const settings = this.store.getSettings();
        if (settings.splitEnabled && task.splitMaxChars > 0) args.push('--split-max-chars', String(task.splitMaxChars));
      }

      this.log(task, 'info', `调用 apply_to_docx.py 生成：${outName}`);
      const r = await runUpstreamScript(this.root, pyEnv, 'apply_to_docx.py', args, {
        timeoutMs: 300000,
        signal: job.abort.signal,
        onLine: (line) => this.log(task, 'info', `[写入] ${line}`),
      });
      if (job.cancelled) throw new CancelledError();
      if (r.code !== 0) throw new Error(humanizePythonError(r));

      // 收集本次生成的文件（包含自动分卷 _分卷N）
      const kind = task.mode === 'single' ? 'single' : 'clone10';
      const prefix = outName.replace(/\.docx$/i, '');
      const files = fs
        .readdirSync(out)
        .filter((f) => f.toLowerCase().endsWith('.docx') && (f === outName || f.startsWith(`${prefix}_分卷`)))
        .map((name) => {
          const full = path.join(out, name);
          const st = fs.statSync(full);
          return { name, path: full, kind: kind as 'single' | 'clone10', size: st.size, createdAt: st.mtimeMs };
        });
      task.outputs = [...task.outputs.filter((o) => o.kind !== 'single' && o.kind !== 'clone10'), ...files];
      task.status = 'done';
      task.progress = undefined;
      task.busy = null;
      this.log(task, 'success', `已生成 ${files.length} 个 Word 文件：${files.map((f) => f.name).join('、')}`);
      this.save(task);
    } catch (err) {
      await this.finishFailure(task, err, 'apply');
    } finally {
      this.jobs.delete(id);
    }
  }

  private safeStem(name: string): string {
    return (
      name
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || '论文'
    );
  }

  // ───────────────────────────── 第四步：十保一收割 ─────────────────────────────

  async startHarvest(id: string, incomingReport: string): Promise<void> {
    this.ensureIdle(id);
    const task = this.getTask(id);
    if (task.mode !== 'clone10') throw new Error('只有「极致影分身（十保一）」模式需要收割回传报告；单项模式直接使用导出的 Word 即可');
    if (task.chunks.length === 0) throw new Error('该任务还没有影分身改写结果');
    const ext = path.extname(incomingReport || '').toLowerCase();
    if (!['.zip', '.html', '.htm', '.pdf'].includes(ext)) throw new Error('回传报告仅支持 .zip / .html / .pdf');
    if (!fs.existsSync(incomingReport)) throw new Error('所选回传报告不存在');

    this.jobs.set(id, { job: { abort: new AbortController(), cancelled: false }, task });
    const { job } = this.jobs.get(id)!;
    try {
      const returnedDir = path.join(this.store.taskDir(task.id), 'returned');
      ensureDir(returnedDir);
      const copied = path.join(returnedDir, path.basename(incomingReport));
      fs.copyFileSync(incomingReport, copied);

      task.busy = 'harvest';
      task.status = 'harvesting';
      task.error = undefined;
      task.progress = { label: '正在解析回传报告并逐段挑选全黑版本…', done: 0, total: 1 };
      this.save(task);

      const { pyEnv } = await this.pythonEnv();
      const work = this.workDir(task);
      const out = this.outDir(task);
      ensureDir(out);
      const p = platformInfo(task.platform);
      const stem = this.safeStem(task.title || task.paperName);
      const outName = `${stem}_${p.cn}十保一收割终稿.docx`;
      const summaryFile = path.join(out, '收割统计.json');

      this.log(task, 'info', `调用 harvest_winners.py 解析回传报告：${path.basename(copied)}`);
      const r = await runUpstreamScript(
        this.root,
        pyEnv,
        'harvest_winners.py',
        [
          '--platform', task.platform,
          '--src-docx', task.paperPath,
          '--meta', path.join(work, 'red_paragraphs.json'),
          '--chunks-dir', work,
          '--report', copied,
          '--out', path.join(out, outName),
          '--summary-out', summaryFile,
        ],
        { timeoutMs: 300000, signal: job.abort.signal, onLine: (line) => this.log(task, 'info', `[收割] ${line}`) },
      );
      if (job.cancelled) throw new CancelledError();
      if (r.code !== 0) throw new Error(humanizePythonError(r));

      const summary = readJson<HarvestSummary | null>(summaryFile, null);
      if (!summary || typeof summary.total !== 'number') throw new Error('收割脚本没有生成有效的统计结果');
      task.harvest = summary;
      task.harvestReportName = path.basename(incomingReport);
      const docxStat = fs.existsSync(path.join(out, outName)) ? fs.statSync(path.join(out, outName)) : null;
      const sumStat = fs.statSync(summaryFile);
      task.outputs = [
        ...task.outputs.filter((o) => o.kind !== 'harvest' && o.kind !== 'summary'),
        ...(docxStat
          ? [{ name: outName, path: path.join(out, outName), kind: 'harvest' as const, size: docxStat.size, createdAt: docxStat.mtimeMs }]
          : []),
        { name: '收割统计.json', path: summaryFile, kind: 'summary' as const, size: sumStat.size, createdAt: sumStat.mtimeMs },
      ];
      task.status = 'harvested';
      task.progress = undefined;
      task.busy = null;
      this.log(task, 'success', `收割完成：${summary.cleared}/${summary.total} 段拿到全黑通过版本${summary.stubborn.length ? `，剩余 ${summary.stubborn.length} 段顽固标红` : '，全部清空'}`);
      this.save(task);
    } catch (err) {
      await this.finishFailure(task, err, 'harvest');
    } finally {
      this.jobs.delete(id);
    }
  }

  // ───────────────────────────── 取消 / 失败处理 / 查询 ─────────────────────────────

  cancel(id: string): void {
    const entry = this.jobs.get(id);
    if (!entry) return;
    entry.job.cancelled = true;
    entry.job.abort.abort();
    try {
      this.log(entry.task, 'warn', '已请求取消，正在安全停止…');
      this.save(entry.task);
    } catch {
      /* 任务可能已被删除 */
    }
  }

  cancelAll(): void {
    for (const id of Array.from(this.jobs.keys())) this.cancel(id);
  }

  /** 退出前调用：取消全部任务并等待子进程收尾退出（最多等 timeoutMs） */
  async shutdown(timeoutMs = 3000): Promise<void> {
    this.cancelAll();
    const deadline = Date.now() + timeoutMs;
    while (this.jobs.size > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  private async finishFailure(task: Task, err: unknown, kind: 'extract' | 'rewrite' | 'apply' | 'harvest'): Promise<void> {
    const cancelled = err instanceof CancelledError || (err instanceof LlmError && err.message === '已取消');
    task.busy = null;
    task.progress = undefined;
    if (task.rewriteStats && task.rewriteStats.startedAt && !task.rewriteStats.finishedAt) task.rewriteStats.finishedAt = Date.now();
    try {
      if (cancelled) {
        this.log(task, 'warn', '任务已取消');
        if (kind === 'extract') {
          task.status = 'extract_failed';
          task.error = '已取消解析';
        } else if (kind === 'rewrite') {
          const allDone = task.chunks.length > 0 && task.chunks.every((c) => c.status === 'done');
          const anyDone = task.chunks.some((c) => c.status === 'done' || (c.failedIdxs && c.failedIdxs.length > 0));
          task.status = allDone ? 'rewritten' : 'extracted';
          task.error = anyDone && !allDone ? '已取消：已完成的部分已保存，点击继续改写只会处理剩余段落' : undefined;
        } else if (kind === 'apply') {
          task.status = task.outputs.some((o) => o.kind === 'single' || o.kind === 'clone10') ? 'done' : 'rewritten';
        } else {
          task.status = task.harvest ? 'harvested' : 'done';
        }
      } else {
        const msg = errorMessage(err);
        task.error = msg;
        this.log(task, 'error', `${this.kindLabel(kind)}失败：${msg}`);
        if (kind === 'extract') task.status = 'extract_failed';
        else if (kind === 'rewrite') {
          const anyDone = task.chunks.some((c) => c.status === 'done');
          task.status = anyDone ? 'rewritten' : 'extracted';
        } else if (kind === 'apply') task.status = task.outputs.some((o) => o.kind === 'single' || o.kind === 'clone10') ? 'done' : 'rewritten';
        else task.status = task.harvest ? 'harvested' : 'done';
      }
      this.save(task);
    } catch {
      /* 任务目录可能已被删除 */
    }
  }

  private kindLabel(kind: 'extract' | 'rewrite' | 'apply' | 'harvest'): string {
    return { extract: '解析报告', rewrite: '改写', apply: '写入 Word', harvest: '收割' }[kind];
  }

  isBusy(id: string): boolean {
    return this.jobs.has(id);
  }

  /** 读取某任务的全部改写结果（用于详情页对照查看） */
  loadRewrites(task: Task): Record<string, RewriteVariant[]> {
    const merged: Record<string, RewriteVariant[]> = {};
    for (const c of task.chunks) {
      const data = this.readChunkOut(task, c.index);
      if (!data) continue;
      for (const [k, v] of Object.entries(data)) merged[k] = Array.isArray(v) ? v : [v];
    }
    return merged;
  }

  removeTask(id: string): void {
    if (this.jobs.has(id)) throw new Error('任务正在运行，请先取消后再删除');
    this.store.removeTask(id);
  }
}
