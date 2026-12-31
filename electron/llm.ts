import { net } from 'electron';
import type { LlmSettings, LlmTestResult } from '../shared/types';
import { errorMessage, sleep } from './util';

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  text: string;
  finishReason: string;
  promptTokens: number;
  completionTokens: number;
}

// Electron 主进程内优先用 net.fetch（Chromium 网络栈，遵循系统代理）；纯 Node 测试环境下回退到全局 fetch
function httpFetch(input: string, init?: RequestInit): Promise<Response> {
  if (net && typeof net.fetch === 'function') return net.fetch(input, init);
  return fetch(input, init);
}

export class LlmError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message);
    this.name = 'LlmError';
    this.retryable = retryable;
  }
}

function normalizeBase(baseUrl: string): string {
  return (baseUrl || '').trim().replace(/\/+$/, '');
}

export function chatUrl(baseUrl: string): string {
  const base = normalizeBase(baseUrl);
  if (/\/chat\/completions$/i.test(base)) return base;
  return `${base}/chat/completions`;
}

export function modelsUrl(baseUrl: string): string {
  const base = normalizeBase(baseUrl);
  if (/\/chat\/completions$/i.test(base)) return base.replace(/\/chat\/completions$/i, '/models');
  return `${base}/models`;
}

function httpError(status: number, detail: string): LlmError {
  const suffix = detail ? `：${detail}` : '';
  if (status === 401 || status === 403) return new LlmError(`API Key 无效或没有访问权限（${status}）${suffix}`);
  if (status === 402) return new LlmError(`模型账户余额不足（402）${suffix}`);
  if (status === 404) return new LlmError(`接口地址或模型名称不正确（404）${suffix}`);
  if (status === 429) return new LlmError(`请求过于频繁或额度受限（429）${suffix}`, true);
  if (status >= 500) return new LlmError(`模型服务暂时不可用（${status}）${suffix}`, true);
  return new LlmError(`模型服务返回错误（${status}）${suffix}`);
}

function extractErrorDetail(body: string): string {
  try {
    const j = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    if (typeof j.error === 'string') return j.error;
    if (j.error && typeof j.error === 'object' && j.error.message) return j.error.message;
    if (j.message) return j.message;
  } catch {
    /* 非 JSON 响应 */
  }
  return body.slice(0, 160).replace(/\s+/g, ' ').trim();
}

export async function chat(llm: LlmSettings, messages: LlmMessage[], opts: { signal?: AbortSignal } = {}): Promise<ChatResult> {
  if (!llm.baseUrl || !llm.apiKey) throw new LlmError('尚未配置模型服务，请先到「设置」填写 API 地址与 API Key');
  if (!llm.model) throw new LlmError('尚未填写模型名称，请先到「设置」选择模型');

  const body = {
    model: llm.model,
    messages,
    temperature: llm.temperature,
    max_tokens: llm.maxTokens,
    stream: false,
  };

  const maxAttempts = 3;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const timeout = AbortSignal.timeout(Math.max(10, llm.timeoutSec) * 1000);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    try {
      const res = await httpFetch(chatUrl(llm.baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${llm.apiKey}`,
        },
        body: JSON.stringify(body),
        signal,
      });
      const raw = await res.text();
      if (!res.ok) throw httpError(res.status, extractErrorDetail(raw));
      let data: {
        choices?: { message?: { content?: string | null; reasoning_content?: string }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      try {
        data = JSON.parse(raw);
      } catch {
        throw new LlmError('模型服务返回了无法解析的内容', true);
      }
      const choice = data.choices?.[0];
      const text = (choice?.message?.content ?? '').trim();
      const finishReason = choice?.finish_reason ?? '';
      if (!text) {
        if (choice?.message?.reasoning_content) {
          throw new LlmError('模型只返回了思考过程，没有输出正文，请尝试提高「最大输出长度」或更换模型', true);
        }
        throw new LlmError('模型返回了空内容', true);
      }
      return {
        text,
        finishReason,
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
      };
    } catch (err) {
      if (opts.signal?.aborted) throw new LlmError('已取消');
      const e = err as Error & { name?: string };
      const timeoutLike = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      const friendly: LlmError =
        err instanceof LlmError
          ? err
          : new LlmError(timeoutLike ? '模型响应超时，请检查网络或适当调高单次超时时间' : '无法连接到模型服务（请检查网络或 API 地址）', true);
      lastErr = friendly;
      if (!friendly.retryable || attempt === maxAttempts) throw friendly;
      await sleep(1500 * attempt, opts.signal);
    }
  }
  throw lastErr instanceof Error ? lastErr : new LlmError('模型调用失败');
}

/** 测试模型连接：优先读取模型列表，部分兼容服务不提供 /models 时退化为最小对话测试 */
export async function testLlmConnection(llm: LlmSettings): Promise<LlmTestResult> {
  if (!llm.baseUrl) return { ok: false, message: '请先填写 API 地址', models: [] };
  if (!llm.apiKey) return { ok: false, message: '请先填写 API Key', models: [] };
  try {
    const models = await listModels(llm.baseUrl, llm.apiKey);
    return { ok: true, message: `连接成功，读取到 ${models.length} 个可用模型`, models };
  } catch (err) {
    if (llm.model) {
      try {
        await chat({ ...llm, maxTokens: 8, temperature: 0, timeoutSec: 30 }, [{ role: 'user', content: 'ping' }]);
        return { ok: true, message: `连接成功（模型 ${llm.model} 可正常响应；该服务未提供模型列表）`, models: [] };
      } catch {
        /* 返回原始错误 */
      }
    }
    return { ok: false, message: errorMessage(err), models: [] };
  }
}

export async function listModels(baseUrl: string, apiKey: string): Promise<string[]> {
  if (!baseUrl) throw new LlmError('请先填写 API 地址');
  const res = await httpFetch(modelsUrl(baseUrl), {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(15000),
  }).catch(() => {
    throw new LlmError('无法连接到模型服务（请检查网络或 API 地址）');
  });
  const raw = await res.text();
  if (!res.ok) throw httpError(res.status, extractErrorDetail(raw));
  try {
    const data = JSON.parse(raw) as { data?: { id?: string; name?: string }[]; models?: { id?: string; name?: string }[] };
    const rawList: { id?: string; name?: string }[] = data.data ?? data.models ?? [];
    const list = rawList.map((m) => String(m.id ?? m.name ?? '')).filter(Boolean);
    return Array.from(new Set(list)).sort((a, b) => a.localeCompare(b));
  } catch {
    throw new LlmError('模型列表返回格式无法识别');
  }
}
