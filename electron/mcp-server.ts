/**
 * AIGCkiller MCP 入口（stdio 标准输入输出模式，纯 Node 运行，不依赖 Electron）。
 * 用法：由 Agent 客户端（Claude Code / WorkBuddy / Cursor 等）通过配置拉取：
 *   { "command": "node", "args": ["<应用目录>/dist-electron/mcp-server.cjs"] }
 *
 * 工作方式：只做协议转换，每次调用工具时读取桌面版写入的 <userData>/local-api.json（含本机端口与令牌），
 * 把 MCP 工具请求转发给正在运行的桌面软件主进程内的 LocalApiServer（单一执行体，与界面共用同一流水线状态）。
 *
 * 严格遵循 MCP stdio 传输规范：每条消息为单行 JSON 并以换行符分隔；绝不向 stdout 写任何非协议内容。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { TOOL_DEFS, type ToolDefinition } from '../shared/tools';

const PROTOCOL_FALLBACK = '2024-11-05';

function readVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { version?: string };
    return pkg.version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function resolveUserDataDir(): string {
  if (process.env.ACG_USERDATA && process.env.ACG_USERDATA.trim()) return process.env.ACG_USERDATA.trim();
  const home = os.homedir();
  let base: string;
  if (process.platform === 'win32') base = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  else if (process.platform === 'darwin') base = path.join(home, 'Library', 'Application Support');
  else base = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  return path.join(base, 'AIGCkillerDesktop');
}

interface ConnectionInfo {
  url: string;
  token: string;
}

function readConnection(): ConnectionInfo | null {
  const file = path.join(resolveUserDataDir(), 'local-api.json');
  try {
    if (!fs.existsSync(file)) return null;
    const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { url?: unknown; token?: unknown };
    if (typeof j.url !== 'string' || typeof j.token !== 'string') return null;
    return { url: j.url.replace(/\/+$/, ''), token: j.token };
  } catch {
    return null;
  }
}

async function callDesktopTool(name: string, args: Record<string, unknown>): Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }> {
  const conn = readConnection();
  if (!conn) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: '未检测到正在运行并已开启「Agent 接入」的 AIGCkiller 桌面版。请先打开 AIGCkiller 软件，在「设置 → Agent 接入」中打开开关并保持软件运行，然后重试本工具。',
        },
      ],
    };
  }

  let timeoutMs = 300000;
  if (name === 'install_python_deps') timeoutMs = 16 * 60 * 1000;
  else if (name === 'wait_task') {
    const sec = typeof args.timeoutSec === 'number' && Number.isFinite(args.timeoutSec) ? args.timeoutSec : 600;
    timeoutMs = Math.max(1, Math.min(3600, sec)) * 1000 + 20000;
  }

  try {
    const res = await fetch(`${conn.url}/api/tools/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${conn.token}` },
      body: JSON.stringify({ name, arguments: args || {} }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const j = (await res.json()) as { ok?: boolean; data?: unknown; error?: string };
    if (!res.ok || !j.ok) {
      return { isError: true, content: [{ type: 'text', text: j.error || `调用失败（HTTP ${res.status}）` }] };
    }
    return { content: [{ type: 'text', text: JSON.stringify(j.data, null, 2) }] };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `连接 AIGCkiller 桌面版本地服务失败（${msg}）。请确认桌面软件仍在运行，并在「设置 → Agent 接入」中保持开关打开；软件刚重启过时直接重试一次即可。`,
        },
      ],
    };
  }
}

type JsonRpcId = string | number | null;

interface RpcRequest {
  jsonrpc?: string;
  id?: JsonRpcId;
  method?: string;
  params?: Record<string, unknown>;
}

function writeMessage(obj: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

function writeResult(id: JsonRpcId, result: unknown): void {
  writeMessage({ jsonrpc: '2.0', id, result });
}

function writeError(id: JsonRpcId, code: number, message: string): void {
  writeMessage({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleRpc(msg: RpcRequest): Promise<void> {
  if (!msg || typeof msg !== 'object' || typeof msg.method !== 'string') return;
  const isNotification = msg.id === undefined;
  const id: JsonRpcId = msg.id ?? null;
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};

  try {
    switch (msg.method) {
      case 'initialize': {
        if (isNotification) return;
        const requested = typeof params.protocolVersion === 'string' && params.protocolVersion ? params.protocolVersion : PROTOCOL_FALLBACK;
        writeResult(id, {
          protocolVersion: requested,
          capabilities: { tools: {} },
          serverInfo: { name: 'aigckiller-desktop', title: 'AIGCkiller 桌面版', version: readVersion() },
        });
        return;
      }
      case 'ping':
        if (!isNotification) writeResult(id, {});
        return;
      case 'tools/list':
        if (!isNotification) writeResult(id, { tools: TOOL_DEFS as ToolDefinition[] });
        return;
      case 'tools/call': {
        if (isNotification) return;
        const name = typeof params.name === 'string' ? params.name : '';
        if (!name) {
          writeResult(id, { isError: true, content: [{ type: 'text', text: '缺少工具名称 name' }] });
          return;
        }
        const args =
          params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {};
        const out = await callDesktopTool(name, args);
        writeResult(id, out);
        return;
      }
      default:
        // 其它通知（如 notifications/initialized、notifications/cancelled）静默忽略；带 id 的请求按规范回 -32601
        if (!isNotification) writeError(id, -32601, `不支持的方法：${msg.method}`);
    }
  } catch (err) {
    if (!isNotification) {
      writeError(id, -32603, err instanceof Error ? err.message : String(err));
    }
  }
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
  buffer += chunk;
  // 防止异常客户端长时间不发送换行导致缓冲无限增长
  if (buffer.length > 8 * 1024 * 1024 && !buffer.includes('\n')) {
    buffer = '';
    writeError(null, -32600, '请求行超过大小限制');
    return;
  }
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      writeError(null, -32700, 'JSON 解析失败');
      continue;
    }
    if (Array.isArray(parsed)) {
      for (const item of parsed) void handleRpc(item as RpcRequest);
    } else {
      void handleRpc(parsed as RpcRequest);
    }
  }
});
process.stdin.on('end', () => {
  process.exit(0);
});
process.stdin.on('close', () => {
  process.exit(0);
});
