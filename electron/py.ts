import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { PythonDetectResult } from '../shared/types';

export interface PyEnv {
  cmd: string;
  prefix: string[];
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function vendorDir(root: string): string {
  return path.join(root, 'vendor', 'AIGCkiller');
}

export function resolveEnv(pythonPath: string): PyEnv {
  const raw = (pythonPath || '').trim().replace(/^"|"$/g, '');
  if (!raw || raw === 'python') return { cmd: 'python', prefix: [] };
  if (raw === 'py') return { cmd: 'py', prefix: ['-3'] };
  return { cmd: raw, prefix: [] };
}

function pyEnvVars(): NodeJS.ProcessEnv {
  return { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' };
}

/** 运行一段 Python 内联代码，用于探测解释器与依赖 */
function probe(env: PyEnv, code: string, timeoutMs = 10000): Promise<{ ok: boolean; out: string; err: string }> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    let child: ChildProcess;
    try {
      child = spawn(env.cmd, [...env.prefix, '-c', code], { windowsHide: true, env: pyEnvVars() });
    } catch (e) {
      resolve({ ok: false, out: '', err: String(e) });
      return;
    }
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        try {
          child.kill();
        } catch {
          /* 忽略 */
        }
        resolve({ ok: false, out, err: 'timeout' });
      }
    }, timeoutMs);
    child.stdout?.on('data', (d: Buffer) => (out += d.toString('utf8')));
    child.stderr?.on('data', (d: Buffer) => (err += d.toString('utf8')));
    child.on('error', (e) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: false, out, err: e.message });
    });
    child.on('close', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, out, err });
    });
  });
}

const PROBE_DEPS = `
import importlib.util as u, json
def has(*names):
    return any(u.find_spec(n) is not None for n in names)
print(json.dumps({
  "docx": has("docx"),
  "lxml": has("lxml"),
  "bs4": has("bs4"),
  "pymupdf": has("pymupdf", "fitz")
}))
`;

async function probeDeps(env: PyEnv): Promise<{ docx: boolean; lxml: boolean; bs4: boolean; pymupdf: boolean }> {
  const depProbe = await probe(env, PROBE_DEPS);
  try {
    const parsed = JSON.parse(depProbe.out.trim().split(/\r?\n/).pop() || '{}');
    return { docx: !!parsed.docx, lxml: !!parsed.lxml, bs4: !!parsed.bs4, pymupdf: !!parsed.pymupdf };
  } catch {
    return { docx: false, lxml: false, bs4: false, pymupdf: false };
  }
}

const PROBE_VERSION = 'import sys;assert sys.version_info[0]==3;print(sys.version.split()[0])';

export async function detectPython(pythonPath: string): Promise<PythonDetectResult> {
  // 用户显式指定了路径时固定使用该解释器（即使缺少依赖也由一键安装补齐，不偷偷换成系统 Python）
  if (pythonPath && pythonPath.trim()) {
    const env = resolveEnv(pythonPath);
    const r = await probe(env, PROBE_VERSION);
    if (!r.ok || !r.out.trim()) {
      return {
        ok: false,
        path: '',
        version: '',
        deps: { docx: false, lxml: false, bs4: false, pymupdf: false },
        missing: ['python-docx', 'lxml', 'beautifulsoup4', 'PyMuPDF'],
        error: `无法运行所配置的 Python（${pythonPath}），请确认它是 Python 3 且路径正确`,
      };
    }
    const version = r.out.trim().split(/\r?\n/)[0];
    const deps = await probeDeps(env);
    return finish(env, version, deps);
  }

  const candidates: PyEnv[] = [{ cmd: 'python', prefix: [] }, { cmd: 'py', prefix: ['-3'] }, { cmd: 'python3', prefix: [] }];
  const tried = new Set<string>();
  const working: PythonInstall[] = [];
  for (const env of candidates) {
    const key = `${env.cmd}|${env.prefix.join(' ')}`;
    if (tried.has(key)) continue;
    tried.add(key);
    const r = await probe(env, PROBE_VERSION);
    if (r.ok && r.out.trim()) {
      const version = r.out.trim().split(/\r?\n/)[0];
      const deps = await probeDeps(env);
      // 只要有一个解释器依赖齐全就直接采用；否则继续探测其它候选，最后选依赖最全的那个
      if (deps.docx && deps.lxml && deps.bs4 && deps.pymupdf) {
        return finish(env, version, deps);
      }
      working.push({ env, version, deps });
    }
  }

  if (working.length === 0) {
    return {
      ok: false,
      path: '',
      version: '',
      deps: { docx: false, lxml: false, bs4: false, pymupdf: false },
      missing: ['python-docx', 'lxml', 'beautifulsoup4', 'PyMuPDF'],
      error: '未在本机找到可用的 Python 3（请安装或在设置中指定解释器路径）',
    };
  }
  const score = (d: PythonInstall) => Number(d.deps.docx) + Number(d.deps.lxml) + Number(d.deps.bs4) + Number(d.deps.pymupdf);
  working.sort((a, b) => score(b) - score(a));
  return finish(working[0].env, working[0].version, working[0].deps);
}

type PythonInstall = { env: PyEnv; version: string; deps: PythonDetectResult['deps'] };

function finish(env: PyEnv, version: string, deps: PythonDetectResult['deps']): PythonDetectResult {
  const missing: string[] = [];
  if (!deps.docx) missing.push('python-docx');
  if (!deps.lxml) missing.push('lxml');
  if (!deps.bs4) missing.push('beautifulsoup4');
  if (!deps.pymupdf) missing.push('PyMuPDF');
  return { ok: true, path: env.cmd, version, deps, missing };
}

export interface RunOptions {
  cwd: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onLine?: (line: string) => void;
}

/** 启动一个子进程并收集输出；支持取消与超时 */
export function runProcess(cmd: string, args: string[], opts: RunOptions): Promise<RunResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    // stdout 与 stderr 分行缓冲，避免两路半行互相拼接成错行日志
    let outBuf = '';
    let errBuf = '';

    let child: ChildProcess;
    try {
      child = spawn(cmd, args, {
        cwd: opts.cwd,
        windowsHide: true,
        env: pyEnvVars(),
      });
    } catch (e) {
      resolve({ code: -1, stdout: '', stderr: String(e), timedOut: false });
      return;
    }

    const feed = (which: 'out' | 'err', s: string, flush = false): void => {
      if (which === 'out') stdout += s;
      else stderr += s;
      if (!opts.onLine) return;
      const lines = ((which === 'out' ? outBuf : errBuf) + s).split(/\r?\n/);
      let rest = lines.pop() ?? '';
      for (const p of lines) if (p.trim()) opts.onLine(p.trim());
      if (flush) {
        if (rest.trim()) opts.onLine(rest.trim());
        rest = '';
      }
      if (which === 'out') outBuf = rest;
      else errBuf = rest;
    };

    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      feed('out', '', true);
      feed('err', '', true);
      resolve({ code, stdout, stderr, timedOut });
    };

    const onAbort = () => {
      try {
        child.kill();
      } catch {
        /* 忽略 */
      }
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try {
            child.kill();
          } catch {
            /* 忽略 */
          }
        }, opts.timeoutMs)
      : null;

    child.stdout?.on('data', (d: Buffer) => feed('out', d.toString('utf8')));
    child.stderr?.on('data', (d: Buffer) => feed('err', d.toString('utf8')));
    child.on('error', (e) => {
      stderr += e.message;
      finish(-1);
    });
    child.on('close', (code) => finish(code ?? -1));
  });
}

/** 运行上游仓库 scripts/ 目录下的脚本 */
export function runUpstreamScript(root: string, env: PyEnv, script: string, args: string[], opts: Omit<RunOptions, 'cwd'>): Promise<RunResult> {
  const vendor = vendorDir(root);
  const scriptPath = path.join(vendor, 'scripts', script);
  return runProcess(env.cmd, [...env.prefix, '-u', scriptPath, ...args], { ...opts, cwd: vendor });
}

/** 在解释器所在环境中安装上游依赖 */
export function installDependencies(root: string, pythonPath: string, onLine: (line: string) => void, signal?: AbortSignal): Promise<RunResult> {
  const env = resolveEnv(pythonPath);
  const reqFile = path.join(vendorDir(root), 'requirements.txt');
  return runProcess(env.cmd, [...env.prefix, '-m', 'pip', 'install', '-r', reqFile], {
    cwd: vendorDir(root),
    timeoutMs: 15 * 60 * 1000,
    onLine,
    signal,
  });
}

let installingPromise: Promise<PythonDetectResult> | null = null;

/** 一键安装当前解释器缺失的上游依赖（全局防并发重复安装） */
export function ensureDependenciesInstalled(root: string, pythonPath: string, onLine?: (line: string) => void): Promise<PythonDetectResult> {
  if (installingPromise) return installingPromise;
  installingPromise = (async () => {
    const info = await detectPython(pythonPath);
    if (!info.ok) throw new Error(info.error || '未找到可用的 Python 3，请先安装 Python 或在设置中指定解释器');
    if (info.missing.length === 0) return info;
    const r = await installDependencies(root, info.path, (line) => onLine?.(line));
    if (r.code !== 0) {
      throw new Error(`依赖安装失败：${(r.stderr || r.stdout).trim().split(/\r?\n/).slice(-2).join(' ｜ ') || '请检查网络后重试'}`);
    }
    return detectPython(pythonPath);
  })().finally(() => {
    installingPromise = null;
  });
  return installingPromise;
}

/** 解析 Python 脚本报错，转成用户可读的中文提示 */
export function humanizePythonError(r: RunResult): string {
  if (r.timedOut) return '处理超时，请检查文件是否过大或稍后重试';
  const text = `${r.stderr}\n${r.stdout}`;
  if (/No module named ['"]?(docx|lxml|bs4|pymupdf|fitz|bs4)/i.test(text)) {
    return 'Python 缺少上游脚本依赖，请在「设置 → 运行环境」中点击安装依赖';
  }
  if (/Password required|not a valid|Package not found|BadZipFile|File is not a zip file/i.test(text)) {
    return '文件无法读取，可能已损坏或不是受支持的格式';
  }
  if (/Unsupported report file type/i.test(text)) return '不支持的检测报告格式（仅支持 .zip / .html / .pdf）';
  if (/No supported HTML or PDF report found/i.test(text)) return '压缩包内没有找到可解析的 HTML 或 PDF 报告';
  if (/No such file or directory|找不到|does not exist/i.test(text)) return '找不到所需文件，可能已被移动或删除';
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const tail = lines.slice(-3).join(' ｜ ');
  return tail || `脚本执行失败（退出码 ${r.code}）`;
}
