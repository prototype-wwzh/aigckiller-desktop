import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { LlmSettings, NewTaskInput, Settings, Task, ThemeMode } from '../shared/types';
import { TOOL_DEFS } from '../shared/tools';
import { Store, toSummary } from './store';
import { Pipeline } from './pipeline';
import { detectPython, ensureDependenciesInstalled } from './py';
import { testLlmConnection } from './llm';
import { listRules, readRule } from './rules';
import { errorMessage, writeJsonAtomic } from './util';

export interface ToolContext {
  store: Store;
  pipeline: Pipeline;
  root: string;
  appVersion: string;
}

function mustStr(v: unknown, name: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`参数 ${name} 不能为空`);
  return v.trim();
}

function mustTask(ctx: ToolContext, id: unknown): Task {
  const taskId = mustStr(id, 'taskId');
  if (!/^[a-zA-Z0-9-]+$/.test(taskId)) throw new Error('任务编号格式不正确');
  const t = ctx.store.readTask(taskId);
  if (!t) throw new Error(`任务不存在：${taskId}`);
  return t;
}

/** 返回给外部工具的设置：隐藏 API Key 明文 */
export function sanitizeSettings(s: Settings): Record<string, unknown> {
  const { apiKey, ...llmRest } = s.llm;
  return {
    ...s,
    llm: { ...llmRest, apiKey: '' },
    hasApiKey: Boolean(apiKey && apiKey.trim()),
  };
}

/** 白名单方式修改设置：禁止外部工具自行开关 API 服务或改动引导标记 */
function applySettingsPatch(store: Store, rawPatch: unknown): { settings: Record<string, unknown>; ignoredFields: string[] } {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) throw new Error('patch 必须是 JSON 对象');
  const src = rawPatch as Record<string, unknown>;
  const clean: Partial<Settings> = {};
  const ignored: string[] = [];
  const llmPatch: Partial<LlmSettings> = {};

  for (const [k, v] of Object.entries(src)) {
    if (k === 'theme') {
      if (v !== 'system' && v !== 'light' && v !== 'dark') throw new Error('theme 只能是 system、light 或 dark');
      clean.theme = v as ThemeMode;
    } else if (k === 'pythonPath') {
      if (typeof v !== 'string') throw new Error('pythonPath 必须是字符串');
      clean.pythonPath = v.trim();
    } else if (k === 'splitEnabled') {
      if (typeof v !== 'boolean') throw new Error('splitEnabled 必须是布尔值');
      clean.splitEnabled = v;
    } else if (k === 'llm') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('llm 必须是 JSON 对象');
      const L = v as Record<string, unknown>;
      for (const [lk, lv] of Object.entries(L)) {
        if (['provider', 'baseUrl', 'apiKey', 'model'].includes(lk)) {
          if (typeof lv !== 'string') throw new Error(`llm.${lk} 必须是字符串`);
          llmPatch[lk as 'provider' | 'baseUrl' | 'apiKey' | 'model'] = lv.trim();
        } else if (lk === 'temperature') {
          if (typeof lv !== 'number' || lv < 0 || lv > 1.2) throw new Error('llm.temperature 应在 0 到 1.2 之间');
          llmPatch.temperature = lv;
        } else if (lk === 'maxTokens') {
          if (!Number.isInteger(lv) || (lv as number) < 256 || (lv as number) > 65536) throw new Error('llm.maxTokens 应为 256–65536 的整数');
          llmPatch.maxTokens = lv as number;
        } else if (lk === 'concurrency') {
          if (!Number.isInteger(lv) || (lv as number) < 1 || (lv as number) > 8) throw new Error('llm.concurrency 应为 1–8 的整数');
          llmPatch.concurrency = lv as number;
        } else if (lk === 'repairRounds') {
          if (!Number.isInteger(lv) || (lv as number) < 0 || (lv as number) > 10) throw new Error('llm.repairRounds 应为 0–10 的整数');
          llmPatch.repairRounds = lv as number;
        } else if (lk === 'timeoutSec') {
          if (!Number.isInteger(lv) || (lv as number) < 10 || (lv as number) > 1800) throw new Error('llm.timeoutSec 应为 10–1800 的整数');
          llmPatch.timeoutSec = lv as number;
        } else {
          ignored.push(`llm.${lk}`);
        }
      }
    } else {
      ignored.push(k);
    }
  }
  if (Object.keys(llmPatch).length > 0) clean.llm = { ...store.getSettings().llm, ...llmPatch };
  const next = store.updateSettings(clean);
  return { settings: sanitizeSettings(next), ignoredFields: ignored };
}

function taskDetailView(ctx: ToolContext, task: Task, includeRewrites: boolean): Record<string, unknown> {
  const { paragraphs, log, ...rest } = task;
  const view: Record<string, unknown> = {
    ...rest,
    progress: task.busy ? task.progress : undefined,
    paragraphCount: paragraphs.length,
    log: log.slice(-50),
  };
  if (includeRewrites) {
    view.paragraphs = paragraphs.map((p) => ({ idx: p.idx, cat: p.cat, orig_text: p.orig_text }));
    view.rewrites = ctx.pipeline.loadRewrites(task);
  }
  return view;
}

/** 工具统一分发：本地 HTTP API 与 MCP（经 HTTP 转发）都执行这里的同一份逻辑 */
export async function callTool(ctx: ToolContext, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  switch (name) {
    case 'check_environment': {
      const s = ctx.store.getSettings();
      const py = await detectPython(s.pythonPath);
      return {
        appVersion: ctx.appVersion,
        platform: process.platform,
        python: py,
        llmConfigured: Boolean(s.llm.baseUrl && s.llm.apiKey && s.llm.model),
        llmModel: s.llm.model,
        llmBaseUrl: s.llm.baseUrl,
        note: 'llmConfigured 只表示已填写地址、密钥与模型名；实际连通请调用 test_llm_connection 验证。',
      };
    }

    case 'install_python_deps':
      return ensureDependenciesInstalled(ctx.root, ctx.store.getSettings().pythonPath);

    case 'test_llm_connection': {
      const llm: LlmSettings = { ...ctx.store.getSettings().llm };
      if (typeof args.baseUrl === 'string' && args.baseUrl.trim()) llm.baseUrl = args.baseUrl.trim();
      if (typeof args.apiKey === 'string' && args.apiKey.trim()) llm.apiKey = args.apiKey.trim();
      if (typeof args.model === 'string' && args.model.trim()) llm.model = args.model.trim();
      return testLlmConnection(llm);
    }

    case 'get_settings':
      return sanitizeSettings(ctx.store.getSettings());

    case 'update_settings':
      return applySettingsPatch(ctx.store, args.patch);

    case 'create_task': {
      const input: NewTaskInput = {
        paperPath: mustStr(args.paperPath, 'paperPath'),
        reportPath: mustStr(args.reportPath, 'reportPath'),
        platform: mustStr(args.platform, 'platform') as NewTaskInput['platform'],
        mode: mustStr(args.mode, 'mode') as NewTaskInput['mode'],
        title: typeof args.title === 'string' ? args.title : undefined,
        includeMedium: args.includeMedium === true,
        chunkCount: typeof args.chunkCount === 'number' ? args.chunkCount : 6,
        splitMaxChars: typeof args.splitMaxChars === 'number' ? args.splitMaxChars : 95000,
      };
      if (input.platform !== 'cnki' && input.platform !== 'cqvip') throw new Error('platform 只能是 cnki（知网）或 cqvip（维普）');
      if (input.mode !== 'single' && input.mode !== 'clone10') throw new Error('mode 只能是 single（极致单项）或 clone10（极致影分身）');
      input.paperPath = path.resolve(input.paperPath);
      input.reportPath = path.resolve(input.reportPath);
      const task = ctx.pipeline.createTask(input);
      void ctx.pipeline.startExtract(task.id);
      return { taskId: task.id, status: task.status, message: '任务已创建，正在自动解析报告。请调用 wait_task 等待解析结束。' };
    }

    case 'start_rewrite': {
      const task = mustTask(ctx, args.taskId);
      if (ctx.pipeline.isBusy(task.id)) throw new Error('该任务正在处理中，请先用 wait_task 等待当前步骤结束或先调用 cancel_task');
      const s = ctx.store.getSettings();
      if (!s.llm.baseUrl || !s.llm.apiKey) throw new Error('尚未配置模型服务，请先调用 update_settings 填写 llm.baseUrl 与 llm.apiKey');
      if (!s.llm.model) throw new Error('尚未配置模型名称，请先调用 update_settings 填写 llm.model');
      void ctx.pipeline.startRewrite(task.id);
      return { taskId: task.id, started: 'rewrite', message: '已开始改写，请调用 wait_task 等待完成' };
    }

    case 'start_apply': {
      const task = mustTask(ctx, args.taskId);
      if (ctx.pipeline.isBusy(task.id)) throw new Error('该任务正在处理中，请先等待当前步骤结束');
      if (!task.chunks.some((c) => c.status === 'done')) throw new Error('还没有通过校验的改写结果，请先调用 start_rewrite 完成改写');
      void ctx.pipeline.startApply(task.id);
      return { taskId: task.id, started: 'apply', message: '已开始写回 Word，请调用 wait_task 等待完成' };
    }

    case 'start_harvest': {
      const task = mustTask(ctx, args.taskId);
      if (ctx.pipeline.isBusy(task.id)) throw new Error('该任务正在处理中，请先等待当前步骤结束');
      const reportPath = path.resolve(mustStr(args.reportPath, 'reportPath'));
      if (!fs.existsSync(reportPath)) throw new Error('回传报告文件不存在：' + reportPath);
      void ctx.pipeline.startHarvest(task.id, reportPath);
      return { taskId: task.id, started: 'harvest', message: '已开始十保一收割，请调用 wait_task 等待完成' };
    }

    case 'list_tasks': {
      const raw = typeof args.limit === 'number' ? args.limit : 50;
      const limit = Math.max(1, Math.min(200, Math.round(raw)));
      return { tasks: ctx.store.listTasks().slice(0, limit).map(toSummary) };
    }

    case 'get_task': {
      const task = mustTask(ctx, args.taskId);
      return taskDetailView(ctx, task, args.includeRewrites === true);
    }

    case 'get_task_logs': {
      const task = mustTask(ctx, args.taskId);
      const raw = typeof args.limit === 'number' ? args.limit : 80;
      const limit = Math.max(1, Math.min(400, Math.round(raw)));
      return { taskId: task.id, logs: task.log.slice(-limit) };
    }

    case 'wait_task': {
      mustTask(ctx, args.taskId);
      const rawTimeout = typeof args.timeoutSec === 'number' && Number.isFinite(args.timeoutSec) ? args.timeoutSec : 600;
      const timeoutSec = Math.max(1, Math.min(3600, Math.round(rawTimeout)));
      const deadline = Date.now() + timeoutSec * 1000;
      for (;;) {
        const t = ctx.store.readTask(args.taskId as string);
        const busy = ctx.pipeline.isBusy(args.taskId as string) || Boolean(t?.busy);
        if (!t) throw new Error('任务已被删除');
        if (!busy || Date.now() >= deadline) {
          const doneParas = t.chunks.reduce((n, c) => n + (c.status === 'done' ? c.paraIdxs.length : 0), 0);
          return {
            taskId: t.id,
            finished: !busy,
            timedOut: busy,
            status: t.status,
            busy: t.busy,
            progress: t.progress,
            error: t.error || null,
            doneParas,
            totalParas: t.diagnosis?.target_count ?? 0,
            chunks: t.chunks.map((c) => ({ index: c.index, status: c.status, paraIdxs: c.paraIdxs.length, failedCount: c.failedIdxs?.length || 0, error: c.error })),
            outputs: t.outputs.map((o) => ({ name: o.name, path: o.path, kind: o.kind, size: o.size })),
            harvest: t.harvest ? { cleared: t.harvest.cleared, total: t.harvest.total, stubbornCount: t.harvest.stubborn.length } : undefined,
          };
        }
        await new Promise((r) => setTimeout(r, 400));
      }
    }

    case 'cancel_task': {
      const task = mustTask(ctx, args.taskId);
      const wasRunning = ctx.pipeline.isBusy(task.id);
      ctx.pipeline.cancel(task.id);
      return { taskId: task.id, cancelRequested: wasRunning, message: wasRunning ? '已发送取消指令，请调用 wait_task 等待完全停止' : '该任务当前没有在运行' };
    }

    case 'list_rules':
      return { rules: listRules() };

    case 'read_rule':
      return readRule(ctx.root, mustStr(args.id, 'id'));

    default:
      throw new Error(`未知工具：${name}（可用 GET /api/tools 查看全部工具清单）`);
  }
}

export function isKnownTool(name: string): boolean {
  return TOOL_DEFS.some((t) => t.name === name);
}

function tokenEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export class LocalApiServer {
  private server: http.Server | null = null;
  private port = 0;
  private token: string;
  private readonly tokenFile: string;
  private readonly connectionFile: string;
  private readonly sseClients = new Set<ServerResponse>();
  private readonly ctx: ToolContext;

  constructor(
    userDataDir: string,
    store: Store,
    pipeline: Pipeline,
    root: string,
    appVersion: string,
  ) {
    this.ctx = { store, pipeline, root, appVersion };
    this.tokenFile = path.join(userDataDir, 'api-token.txt');
    this.connectionFile = path.join(userDataDir, 'local-api.json');
    this.token = this.loadOrCreateToken();
  }

  private loadOrCreateToken(): string {
    try {
      if (fs.existsSync(this.tokenFile)) {
        const t = fs.readFileSync(this.tokenFile, 'utf8').trim();
        if (t.length >= 32) return t;
      }
    } catch {
      /* 读取失败则重新生成 */
    }
    const t = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(this.tokenFile, t + '\n', { encoding: 'utf8', mode: 0o600 });
    return t;
  }

  getInfo(): import('../shared/types').ApiServerInfo {
    const running = Boolean(this.server && this.server.listening);
    return {
      enabled: this.ctx.store.getSettings().apiEnabled,
      running,
      url: running ? `http://127.0.0.1:${this.port}` : '',
      port: running ? this.port : 0,
      token: this.token,
      connectionFile: this.connectionFile,
      mcpEntryPath: path.join(this.ctx.root, 'dist-electron', 'mcp-server.cjs'),
    };
  }

  async start(): Promise<import('../shared/types').ApiServerInfo> {
    if (this.server && this.server.listening) return this.getInfo();
    if (this.server) await this.stop();
    this.token = this.loadOrCreateToken();
    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    // 限制单请求空闲时间，避免异常挂起的连接占满句柄
    server.requestTimeout = 0;
    server.headersTimeout = 30000;
    const preferredPort = Number(process.env.ACG_API_PORT || 0);

    await new Promise<void>((resolve, reject) => {
      const onErr = (err: Error) => reject(err);
      server.once('error', onErr);
      server.listen(preferredPort, '127.0.0.1', () => {
        server.off('error', onErr);
        resolve();
      });
    });

    this.server = server;
    const addr = server.address();
    this.port = typeof addr === 'object' && addr ? addr.port : preferredPort;
    writeJsonAtomic(this.connectionFile, {
      url: `http://127.0.0.1:${this.port}`,
      port: this.port,
      token: this.token,
      pid: process.pid,
      startedAt: Date.now(),
      appVersion: this.ctx.appVersion,
    });
    return this.getInfo();
  }

  async stop(): Promise<void> {
    for (const res of this.sseClients) {
      try {
        res.end();
      } catch {
        /* 忽略已断开的连接 */
      }
    }
    this.sseClients.clear();
    const server = this.server;
    this.server = null;
    this.port = 0;
    try {
      if (fs.existsSync(this.connectionFile)) fs.rmSync(this.connectionFile, { force: true });
    } catch {
      /* 忽略清理失败 */
    }
    if (server) {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      // 立即断开所有现有连接（含 keep-alive 与 SSE），避免关闭端口时长时间挂起
      (server as http.Server & { closeAllConnections?: () => void }).closeAllConnections?.();
      await closed;
    }
  }

  async rotateToken(): Promise<import('../shared/types').ApiServerInfo> {
    this.token = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(this.tokenFile, this.token + '\n', { encoding: 'utf8', mode: 0o600 });
    if (this.server && this.server.listening) {
      writeJsonAtomic(this.connectionFile, {
        url: `http://127.0.0.1:${this.port}`,
        port: this.port,
        token: this.token,
        pid: process.pid,
        startedAt: Date.now(),
        appVersion: this.ctx.appVersion,
      });
      for (const res of this.sseClients) {
        try {
          res.end();
        } catch {
          /* 忽略 */
        }
      }
      this.sseClients.clear();
    }
    return this.getInfo();
  }

  /** 推送任务状态给订阅了 /api/events（SSE 服务器推送事件）的外部客户端 */
  notifyTask(task: Task): void {
    if (this.sseClients.size === 0) return;
    const payload = `data: ${JSON.stringify(toSummary(task))}\n\n`;
    for (const res of Array.from(this.sseClients)) {
      try {
        res.write(payload);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  private sendJson(res: ServerResponse, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(text);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      // 1. Host 白名单：只接受本机回环 Host，阻断 DNS 重绑定（DNS Rebinding）攻击
      const host = (req.headers.host || '').toLowerCase();
      const allowedHosts = new Set([`127.0.0.1:${this.port}`, `localhost:${this.port}`]);
      if (!allowedHosts.has(host)) {
        this.sendJson(res, 403, { ok: false, error: '拒绝访问：Host 请求头不属于本机回环地址' });
        return;
      }
      // 2. 预检请求直接返回 204 且绝不返回 Access-Control-Allow-Origin，浏览器跨域脚本调用会被拦截
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      // 3. Bearer 令牌校验（常量时间比较）
      const auth = req.headers.authorization || '';
      const m = /^Bearer\s+(.+)$/i.exec(auth);
      if (!m || !tokenEquals(m[1].trim(), this.token)) {
        res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8', 'WWW-Authenticate': 'Bearer' });
        res.end(JSON.stringify({ ok: false, error: '未授权：请在请求头携带 Authorization: Bearer <访问令牌>' }));
        return;
      }

      const url = new URL(req.url || '/', `http://127.0.0.1:${this.port}`);
      const pathname = url.pathname;

      if (req.method === 'GET' && pathname === '/health') {
        this.sendJson(res, 200, { ok: true, data: { name: 'aigckiller-desktop', version: this.ctx.appVersion, tools: TOOL_DEFS.length } });
        return;
      }
      if (req.method === 'GET' && pathname === '/api/tools') {
        this.sendJson(res, 200, { ok: true, data: { tools: TOOL_DEFS } });
        return;
      }
      if (req.method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
        res.write(': connected\n\n');
        this.sseClients.add(res);
        req.on('close', () => this.sseClients.delete(res));
        return;
      }
      if (req.method === 'POST' && pathname === '/api/tools/call') {
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        if (!contentType.includes('application/json')) {
          this.sendJson(res, 415, { ok: false, error: '请使用 Content-Type: application/json 提交请求' });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          const b = Buffer.from(chunk);
          size += b.length;
          if (size > 2 * 1024 * 1024) {
            this.sendJson(res, 413, { ok: false, error: '请求体过大（上限 2 MB）' });
            return;
          }
          chunks.push(b);
        }
        let parsed: { name?: unknown; arguments?: unknown };
        try {
          parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        } catch {
          this.sendJson(res, 400, { ok: false, error: '请求体不是有效的 JSON' });
          return;
        }
        const name = typeof parsed.name === 'string' ? parsed.name : '';
        if (!name || !isKnownTool(name)) {
          this.sendJson(res, 404, { ok: false, error: `未知工具：${name || '(空)'}（GET /api/tools 可查看全部可用工具）` });
          return;
        }
        const args =
          parsed.arguments && typeof parsed.arguments === 'object' && !Array.isArray(parsed.arguments)
            ? (parsed.arguments as Record<string, unknown>)
            : {};
        try {
          const data = await callTool(this.ctx, name, args);
          this.sendJson(res, 200, { ok: true, data });
        } catch (err) {
          this.sendJson(res, 400, { ok: false, error: errorMessage(err) });
        }
        return;
      }

      this.sendJson(res, 404, { ok: false, error: '接口路径不存在。可用：GET /health、GET /api/tools、POST /api/tools/call、GET /api/events' });
    } catch (err) {
      try {
        this.sendJson(res, 500, { ok: false, error: errorMessage(err) });
      } catch {
        /* 连接已断开 */
      }
    }
  }
}
