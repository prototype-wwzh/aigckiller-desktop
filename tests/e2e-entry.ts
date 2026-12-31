/**
 * 后端全链路自动化验证（不启动界面）：真实调用上游 Python 脚本 + 本地 Mock 模型服务。
 * 构建运行：npx esbuild tests/e2e-entry.ts --bundle --platform=node --format=cjs --outfile=tests/.tmp/e2e.cjs --external:electron && node tests/.tmp/e2e.cjs
 * 环境变量：ACG_PYTHON（Python 解释器）、MOCK_PORT（默认 8799）
 */
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import { Store } from '../electron/store';
import { Pipeline } from '../electron/pipeline';
import { detectPython, runProcess } from '../electron/py';

const ROOT = path.resolve(__dirname, '..', '..');
const PY = process.env.ACG_PYTHON || 'python';
const PORT = Number(process.env.MOCK_PORT || 8799);
const FIX = path.join(ROOT, 'tests', 'fixtures');
const TMP = path.join(ROOT, 'tests', '.tmp');
fs.mkdirSync(TMP, { recursive: true });

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) {
    passed++;
    console.log(`  PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? `  (${detail})` : ''}`);
  }
}

async function main(): Promise<void> {
  const userData = path.join(TMP, `userdata-${Date.now()}`);
  const store = new Store(userData);
  store.updateSettings({
    pythonPath: PY,
    llm: {
      provider: 'mock',
      baseUrl: `http://127.0.0.1:${PORT}/v1`,
      apiKey: 'test-key',
      model: 'mock-rewriter',
      temperature: 0.7,
      maxTokens: 8192,
      concurrency: 2,
      repairRounds: 2,
      timeoutSec: 60,
    },
  });
  const pipeline = new Pipeline(store, ROOT, () => undefined);

  /* ───────── 场景 A：维普 · 极致单项（HTML 报告） ───────── */
  console.log('\n[场景 A] 维普 · 极致单项 · HTML 报告');
  const a = pipeline.createTask({
    platform: 'cqvip',
    mode: 'single',
    includeMedium: false,
    chunkCount: 2,
    splitMaxChars: 0,
    paperPath: path.join(FIX, 'paper_cqvip.docx'),
    reportPath: path.join(FIX, 'report_cqvip.html'),
  });
  await pipeline.startExtract(a.id);
  let ta = store.readTask(a.id)!;
  check('解析状态为 extracted', ta.status === 'extracted', ta.status + ' / ' + (ta.error ?? ''));
  check('标红 3 段 / 标橙 1 段 / 目标 3 段', ta.diagnosis?.red_count === 3 && ta.diagnosis?.medium_count === 1 && ta.diagnosis?.target_count === 3, JSON.stringify({ red: ta.diagnosis?.red_count, med: ta.diagnosis?.medium_count, tgt: ta.diagnosis?.target_count }));
  check('分块为 2 块', ta.chunks.length === 2, ta.chunks.map((c) => c.paraIdxs.length).join('+'));
  await pipeline.startRewrite(a.id);
  ta = store.readTask(a.id)!;
  check('改写状态为 rewritten', ta.status === 'rewritten', ta.status + ' / ' + (ta.error ?? ''));
  check('3 段全部通过校验', Object.keys(pipeline.loadRewrites(ta)).length === 3, Object.keys(pipeline.loadRewrites(ta)).join(','));
  await pipeline.startApply(a.id);
  ta = store.readTask(a.id)!;
  check('写入状态为 done', ta.status === 'done', ta.status + ' / ' + (ta.error ?? ''));
  check('生成 1 个单项 Word 文件', ta.outputs.filter((o) => o.kind === 'single').length === 1, ta.outputs.map((o) => o.name).join(','));
  const aDocx = ta.outputs.find((o) => o.kind === 'single')!.path;
  let v = spawnSync(PY, [path.join(ROOT, 'tests', 'verify_docx.py'), '--docx', aDocx, '--src', path.join(FIX, 'paper_cqvip.docx'), '--mode', 'single', '--targets', '5,6,8', '--rewrites', path.join(store.taskDir(a.id), 'work', 'single_rewrites.json')], { encoding: 'utf8' });
  check('单项版 Word 内容校验', v.status === 0, (v.stdout + v.stderr).trim().split(/\r?\n/).pop());

  /* ───────── 场景 B：维普 · 极致影分身（含标橙）+ 收割 ───────── */
  console.log('\n[场景 B] 维普 · 极致影分身（十保一）· 含标橙 · 收割');
  const b = pipeline.createTask({
    platform: 'cqvip',
    mode: 'clone10',
    includeMedium: true,
    chunkCount: 2,
    splitMaxChars: 95000,
    paperPath: path.join(FIX, 'paper_cqvip.docx'),
    reportPath: path.join(FIX, 'report_cqvip.html'),
  });
  await pipeline.startExtract(b.id);
  let tb = store.readTask(b.id)!;
  check('含标橙：目标 4 段', tb.diagnosis?.target_count === 4, `${tb.diagnosis?.target_count}`);
  await pipeline.startRewrite(b.id);
  tb = store.readTask(b.id)!;
  const rb = pipeline.loadRewrites(tb);
  check('影分身改写完成', tb.status === 'rewritten', tb.status + ' / ' + (tb.error ?? ''));
  check('4 段 × 10 版 = 40 个候选', Object.keys(rb).length === 4 && Object.values(rb).every((x) => x.length === 10), Object.keys(rb).map((k) => `${k}:${rb[k]?.length}`).join(' '));
  await pipeline.startApply(b.id);
  tb = store.readTask(b.id)!;
  check('写入影分身测试稿完成', tb.status === 'done', tb.status + ' / ' + (tb.error ?? ''));
  const bDocx = tb.outputs.find((o) => o.kind === 'clone10')!.path;
  v = spawnSync(PY, [path.join(ROOT, 'tests', 'verify_docx.py'), '--docx', bDocx, '--src', path.join(FIX, 'paper_cqvip.docx'), '--mode', 'clone10', '--targets', '5,6,8,9', '--comments', '40'], { encoding: 'utf8' });
  check('测试稿 Word 内容与批注校验', v.status === 0, (v.stdout + v.stderr).trim().split(/\r?\n/).pop());

  const returned = path.join(TMP, 'returned_cqvip.html');
  v = spawnSync(PY, [path.join(ROOT, 'tests', 'make_returned_report.py'), '--work', path.join(store.taskDir(b.id), 'work'), '--out', returned], { encoding: 'utf8' });
  check('生成合成回传报告', v.status === 0, (v.stdout + v.stderr).trim());
  await pipeline.startHarvest(b.id, returned);
  tb = store.readTask(b.id)!;
  check('收割状态为 harvested', tb.status === 'harvested', tb.status + ' / ' + (tb.error ?? ''));
  check('4/4 段全黑通过', tb.harvest?.cleared === 4 && tb.harvest?.total === 4, `${tb.harvest?.cleared}/${tb.harvest?.total}`);
  const hDocx = tb.outputs.find((o) => o.kind === 'harvest')!.path;
  v = spawnSync(PY, [path.join(ROOT, 'tests', 'verify_docx.py'), '--docx', hDocx, '--src', path.join(FIX, 'paper_cqvip.docx'), '--mode', 'clone10', '--targets', '5,6,8,9', '--expect-clean'], { encoding: 'utf8' });
  check('收割终稿无标黄无批注', v.status === 0, (v.stdout + v.stderr).trim().split(/\r?\n/).pop());

  /* ───────── 场景 C：知网 · 极致单项（HTML 报告） ───────── */
  console.log('\n[场景 C] 知网 · 极致单项 · HTML 报告');
  const c = pipeline.createTask({
    platform: 'cnki',
    mode: 'single',
    includeMedium: false,
    chunkCount: 3,
    splitMaxChars: 0,
    paperPath: path.join(FIX, 'paper_cnki.docx'),
    reportPath: path.join(FIX, 'report_cnki.html'),
  });
  await pipeline.startExtract(c.id);
  let tc = store.readTask(c.id)!;
  check('知网解析 3 段标红', tc.status === 'extracted' && tc.diagnosis?.target_count === 3, `${tc.diagnosis?.target_count} / ${tc.error ?? ''}`);
  await pipeline.startRewrite(c.id);
  tc = store.readTask(c.id)!;
  check('知网单项改写完成', tc.status === 'rewritten', tc.status + ' / ' + (tc.error ?? ''));
  await pipeline.startApply(c.id);
  tc = store.readTask(c.id)!;
  check('知网单项写入完成', tc.status === 'done', tc.status + ' / ' + (tc.error ?? ''));

  /* ───────── 场景 D：维普 · 极致单项（PDF 报告，验证 PyMuPDF 路径） ───────── */
  console.log('\n[场景 D] 维普 · 极致单项 · PDF 报告');
  const d = pipeline.createTask({
    platform: 'cqvip',
    mode: 'single',
    includeMedium: false,
    chunkCount: 3,
    splitMaxChars: 0,
    paperPath: path.join(FIX, 'paper_cqvip.docx'),
    reportPath: path.join(FIX, 'report_cqvip.pdf'),
  });
  await pipeline.startExtract(d.id);
  const td = store.readTask(d.id)!;
  check('PDF 报告解析：3 段标红', td.status === 'extracted' && td.diagnosis?.target_count === 3 && td.diagnosis?.report_mode === 'pdf', `${td.diagnosis?.target_count} / ${td.diagnosis?.report_mode} / ${td.error ?? ''}`);

  /* ───────── 场景 E：取消后继续改写 + 重新解析并入标橙 ───────── */
  console.log('\n[场景 E] 取消保护 / 断点续跑 / 重新解析');
  const e = pipeline.createTask({
    platform: 'cqvip',
    mode: 'clone10',
    includeMedium: false,
    chunkCount: 3,
    splitMaxChars: 0,
    paperPath: path.join(FIX, 'paper_cqvip.docx'),
    reportPath: path.join(FIX, 'report_cqvip.html'),
  });
  await pipeline.startExtract(e.id);
  const running = pipeline.startRewrite(e.id);
  pipeline.cancel(e.id);
  check('改写启动后同步占位（未完成前即不可重复启动）', pipeline.isBusy(e.id));
  await running;
  let te = store.readTask(e.id)!;
  check('取消后回到可继续状态且无残留忙碌标记', te.busy === null && (te.status === 'extracted' || te.status === 'rewritten'), `${te.status} / ${te.error ?? ''}`);
  await pipeline.startRewrite(e.id);
  te = store.readTask(e.id)!;
  const re = pipeline.loadRewrites(te);
  check('取消后可继续改写直至全部完成', te.status === 'rewritten' && Object.keys(re).length === 3 && Object.values(re).every((v) => v.length === 10), `${te.status} / ${Object.keys(re).length} 段 / ${te.error ?? ''}`);
  await pipeline.startApply(e.id);
  te = store.readTask(e.id)!;
  check('取消续跑后可正常写入 Word', te.status === 'done' && te.outputs.some((o) => o.kind === 'clone10'), te.status);
  await pipeline.startExtract(e.id, true);
  te = store.readTask(e.id)!;
  check('重新解析（并入标橙）会清空旧输出并更新目标', te.status === 'extracted' && te.diagnosis?.target_count === 4 && te.outputs.length === 0 && te.chunks.every((c) => c.status === 'pending'), `${te.status} / 目标 ${te.diagnosis?.target_count} / 输出 ${te.outputs.length}`);

  /* ───────── 场景 F：本轮修复的回归测试 ───────── */
  console.log('\n[场景 F] 回归测试：日志分行 / 路径安全 / 解释器优先 / 统计口径 / 中断恢复 / 退出收尾');

  // F1. stdout 与 stderr 半行交错时不得拼成错行日志
  const pyScript = [
    'import sys,time',
    'sys.stdout.write("OUT-A");sys.stdout.flush();time.sleep(0.2)',
    'sys.stderr.write("ERR-1\\n");sys.stderr.flush();time.sleep(0.2)',
    'sys.stdout.write("B-END\\n");sys.stdout.flush();time.sleep(0.2)',
    'sys.stderr.write("ERR-2");sys.stderr.flush()',
  ].join(';');
  const lines: string[] = [];
  const rp = await runProcess(PY, ['-u', '-c', pyScript], { cwd: TMP, timeoutMs: 15000, onLine: (l) => lines.push(l) });
  check('子进程标准输出与错误输出分行缓冲不串流', rp.code === 0 && JSON.stringify(lines) === JSON.stringify(['ERR-1', 'OUT-AB-END', 'ERR-2']), JSON.stringify(lines));

  // F2. removeTask / writeTask 编号校验与 createTask 平台模式白名单
  {
    const s = new Store(path.join(TMP, `sec-${Date.now()}`));
    const sentinel = path.join(s.dataDir, 'sentinel_keep');
    fs.mkdirSync(sentinel, { recursive: true });
    fs.writeFileSync(path.join(sentinel, 'keep.txt'), 'precious');
    let threwRemove = false;
    try { s.removeTask('../sentinel_keep'); } catch { threwRemove = true; }
    check('删除任务拒绝路径穿越编号且不误删相邻目录', threwRemove && fs.existsSync(path.join(sentinel, 'keep.txt')));

    const pf = new Pipeline(s, ROOT, () => undefined);
    const baseInput = {
      platform: 'cnki' as const, mode: 'single' as const, includeMedium: false, chunkCount: 2, splitMaxChars: 0,
      paperPath: path.join(FIX, 'paper_cnki.docx'), reportPath: path.join(FIX, 'report_cnki.html'),
    };
    let badPlatform = false;
    try { pf.createTask({ ...baseInput, platform: 'other' as never }); } catch { badPlatform = true; }
    let badMode = false;
    try { pf.createTask({ ...baseInput, mode: 'bad' as never }); } catch { badMode = true; }
    check('新建任务校验平台与模式白名单', badPlatform && badMode);
  }

  // F3. 显式指定缺依赖的虚拟环境时优先使用它，不偷换系统 Python
  {
    const venvDir = path.join(TMP, `venv-nodeps-${Date.now()}`);
    const v = spawnSync(PY, ['-m', 'venv', '--without-pip', venvDir], { encoding: 'utf8', timeout: 90000 });
    const venvPy = process.platform === 'win32' ? path.join(venvDir, 'Scripts', 'python.exe') : path.join(venvDir, 'bin', 'python');
    const info = await detectPython(venvPy);
    check(
      '用户指定解释器路径时优先采用并如实报告缺失依赖',
      v.status === 0 && info.ok && path.resolve(info.path) === path.resolve(venvPy) && info.missing.length === 4,
      `venv退出码=${v.status} 返回路径=${info.path} 缺失=${info.missing.join(',')}`,
    );
    const badInfo = await detectPython(path.join(venvDir, 'not-exist-python.exe'));
    check('显式指定无效解释器路径时明确报错', !badInfo.ok && !!badInfo.error);
  }

  // F4. 部分失败重试全部通过后 doneParas 等于实际完成段数
  {
    let forceFail = true;
    const srv = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw) as { messages?: { role: string; content: string }[] };
        const lastUser = [...(body.messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
        const i = lastUser.indexOf('待改写段落（JSON 数组）：');
        const start = lastUser.indexOf('[', i);
        const end = lastUser.indexOf('\n\n输出要求', start);
        const records = JSON.parse(lastUser.slice(start, end)) as { idx: number; orig_text: string }[];
        const out: Record<string, unknown> = {};
        for (const r of records) {
          if (forceFail && Number(r.idx) === 5) {
            out[String(r.idx)] = { style: '极致单项', text: '今天天气很好。' };
          } else {
            const text = String(r.orig_text || '').trim();
            const m = text.match(/^([^，]+)，([\s\S]+)$/);
            let t = text;
            if (m) {
              const idx = m[2].indexOf('。');
              if (idx >= 0) t = `${m[2].slice(0, idx)}，${m[1]}${m[2].slice(idx)}`;
            }
            out[String(r.idx)] = { style: '极致单项', text: t };
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 10 } }));
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    try {
      const port = (srv.address() as { port: number }).port;
      const s = new Store(path.join(TMP, `retry-${Date.now()}`));
      s.updateSettings({
        pythonPath: PY,
        llm: { provider: 'mock', baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key', model: 'm', temperature: 0.7, maxTokens: 8192, concurrency: 1, repairRounds: 0, timeoutSec: 30 },
      });
      const p = new Pipeline(s, ROOT, () => undefined);
      const t = p.createTask({
        platform: 'cqvip', mode: 'single', includeMedium: false, chunkCount: 1, splitMaxChars: 0,
        paperPath: path.join(FIX, 'paper_cqvip.docx'), reportPath: path.join(FIX, 'report_cqvip.html'),
      });
      await p.startExtract(t.id);
      await p.startRewrite(t.id);
      const t1 = s.readTask(t.id)!;
      const firstKeys = Object.keys(p.loadRewrites(t1)).length;
      const firstFailed = t1.chunks.some((c) => (c.failedIdxs?.length ?? 0) > 0);
      forceFail = false;
      await p.startRewrite(t.id);
      const t2 = s.readTask(t.id)!;
      check('首轮部分失败后可重试成功', firstKeys === 2 && firstFailed, `首轮结果段数=${firstKeys}`);
      check('重试全部通过后 doneParas 与实际完成段数一致', t2.status === 'rewritten' && t2.rewriteStats?.doneParas === 3 && t2.rewriteStats?.totalParas === 3 && t2.rewriteStats?.failedParas === 0, `doneParas=${t2.rewriteStats?.doneParas}/${t2.rewriteStats?.totalParas} failed=${t2.rewriteStats?.failedParas}`);
    } finally {
      srv.close();
    }
  }

  // F5. 模拟进程中途退出后重启：自动清理残留忙碌标记并可继续改写完成
  {
    const ud = path.join(TMP, `recover-${Date.now()}`);
    const s1 = new Store(ud);
    s1.updateSettings({
      pythonPath: PY,
      llm: { provider: 'mock', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: 'test-key', model: 'mock-rewriter', temperature: 0.7, maxTokens: 8192, concurrency: 2, repairRounds: 2, timeoutSec: 60 },
    });
    const p1 = new Pipeline(s1, ROOT, () => undefined);
    const task = p1.createTask({
      platform: 'cnki', mode: 'single', includeMedium: false, chunkCount: 2, splitMaxChars: 0,
      paperPath: path.join(FIX, 'paper_cnki.docx'), reportPath: path.join(FIX, 'report_cnki.html'),
    });
    await p1.startExtract(task.id);
    const stale = s1.readTask(task.id)!;
    stale.busy = 'rewrite';
    stale.status = 'rewriting';
    stale.progress = { label: '正在改写', done: 0, total: 3 };
    stale.chunks[0].status = 'running';
    s1.writeTask(stale);

    // 模拟重启：同一数据目录新建 Store 与 Pipeline
    const s2 = new Store(ud);
    const p2 = new Pipeline(s2, ROOT, () => undefined);
    const rec = s2.readTask(task.id)!;
    p2.cancel(task.id);
    check(
      '重启后自动清理残留忙碌标记与运行中分块',
      rec.busy === null && rec.progress === undefined && rec.status === 'extracted' && rec.chunks.every((c) => c.status !== 'running') && !p2.isBusy(task.id),
      `busy=${rec.busy} status=${rec.status} chunks=${rec.chunks.map((c) => c.status).join(',')}`,
    );
    await p2.startRewrite(task.id);
    const afterRe = s2.readTask(task.id)!;
    check('中断恢复后可一键继续改写并全部完成', afterRe.status === 'rewritten' && Object.keys(p2.loadRewrites(afterRe)).length === 3, `${afterRe.status} / ${Object.keys(p2.loadRewrites(afterRe)).length} 段`);
  }

  // F6. shutdown（关窗前调用）：立即中断进行中的模型请求、终止子进程并落盘取消日志
  {
    const srv = http.createServer((req, res) => {
      req.on('data', () => undefined);
      req.on('end', () => {
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ choices: [{ message: { content: '{}' }, finish_reason: 'stop' }], usage: {} }));
        }, 5000);
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    try {
      const port = (srv.address() as { port: number }).port;
      const s = new Store(path.join(TMP, `shutdown-${Date.now()}`));
      s.updateSettings({
        pythonPath: PY,
        llm: { provider: 'mock', baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'test-key', model: 'm', temperature: 0.7, maxTokens: 8192, concurrency: 1, repairRounds: 0, timeoutSec: 60 },
      });
      const p = new Pipeline(s, ROOT, () => undefined);
      const t = p.createTask({
        platform: 'cqvip', mode: 'single', includeMedium: false, chunkCount: 1, splitMaxChars: 0,
        paperPath: path.join(FIX, 'paper_cqvip.docx'), reportPath: path.join(FIX, 'report_cqvip.html'),
      });
      await p.startExtract(t.id);
      const running = p.startRewrite(t.id);
      await new Promise((r) => setTimeout(r, 300));
      const t0 = Date.now();
      await p.shutdown();
      const elapsed = Date.now() - t0;
      await running;
      const after = s.readTask(t.id)!;
      check('退出收尾快速取消在途任务且无需等待请求超时', elapsed < 2000 && !p.isBusy(t.id), `耗时 ${elapsed}ms`);
      check('退出收尾后任务忙碌标记已清空且取消日志已落盘', after.busy === null && after.log.some((l) => l.text.includes('已请求取消')), `busy=${after.busy} status=${after.status}`);
    } finally {
      srv.close();
    }
  }

  console.log(`\n==== 后端全链路结果：${passed} 通过，${failed} 失败 ====`);
  console.log(`临时数据目录：${userData}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error('E2E 运行异常：', e);
  process.exitCode = 1;
});
