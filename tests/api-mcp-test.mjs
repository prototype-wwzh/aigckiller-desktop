// 本地 HTTP API 与 MCP 接入全链路自动化测试（自包含：自动拉起 Mock 模型、桌面应用、MCP 子进程与官方 SDK 客户端，测完自动清理退出）。
// 用法：
//   npm run test:api                                  # 测开发版
//   ACG_TEST_EXE="<安装目录>/AIGCkiller.exe" npm run test:api  # 测打包后的安装版（传入 exe 绝对路径）
// 环境变量：ACG_PYTHON（默认自动使用系统 PATH 中的 python）
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { connect, sleep } from './ui-driver.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PY = process.env.ACG_PYTHON || 'python';
const FIX = path.join(ROOT, 'tests', 'fixtures');
const TMP = path.join(ROOT, 'tests', '.tmp');
const STAMP = Date.now();
const UD = path.join(TMP, `api-test-ud-${STAMP}`);
const MOCK_KEY = `sk-test-secret-${STAMP}`;
fs.mkdirSync(UD, { recursive: true });

let pass = 0;
let fail = 0;
function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}${detail ? `  (${String(detail).slice(0, 220)})` : ''}`);
  } else {
    fail++;
    console.log(`  FAIL  ${name}${detail ? `  (${String(detail).slice(0, 400)})` : ''}`);
  }
}

async function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

const MOCK_PORT = await freePort();
const CDP_PORT = await freePort();

// ── 1. 启动 Mock 模型服务（密钥设为特殊串以同时验证脱敏） ──
const mockProc = spawn(process.execPath, [path.join(ROOT, 'tests', 'mock-llm-server.mjs'), String(MOCK_PORT)], {
  env: { ...process.env, MOCK_API_KEY: MOCK_KEY },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let mockLog = '';
mockProc.stdout.on('data', (d) => (mockLog += d.toString()));
mockProc.stderr.on('data', (d) => (mockLog += d.toString()));

for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${MOCK_PORT}/v1/models`, { headers: { Authorization: `Bearer ${MOCK_KEY}` } });
    if (r.ok) break;
  } catch {
    /* 尚未就绪 */
  }
  await sleep(200);
}

// ── 2. 启动桌面应用（默认开发版，或 ACG_TEST_EXE 指定的打包版） ──
const customExe = process.env.ACG_TEST_EXE;
if (customExe && !fs.existsSync(customExe)) {
  console.error(`ACG_TEST_EXE 指定的可执行文件不存在：${customExe}`);
  process.exit(1);
}
const electronBin = customExe || path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const appArgs = [...(customExe ? [] : ['.']), '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${CDP_PORT}`];
const env = { ...process.env, ACG_USERDATA: UD };
delete env.ELECTRON_RUN_AS_NODE;
const appProc = spawn(electronBin, appArgs, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
let appStderr = '';
let appSpawnError = '';
appProc.on('error', (err) => { appSpawnError = err instanceof Error ? err.message : String(err); });
appProc.stderr.on('data', (d) => (appStderr += d.toString()));

let drv = null;
const children = [];
try {
  for (let i = 0; i < 80 && !appSpawnError; i++) {
    try {
      drv = await connect(CDP_PORT);
      break;
    } catch {
      await sleep(250);
    }
  }
  if (appSpawnError) throw new Error('桌面应用进程启动失败：' + appSpawnError);
  if (!drv) throw new Error('无法连接到桌面应用调试端口：' + appStderr.slice(-400));
  const ev = (expr) => drv.evaluate(expr);

  console.log('\n[1] 默认状态与界面开关');
  const st0 = await ev(`window.api.apiServer.status()`);
  check('新安装默认关闭 Agent 接入且不监听端口', st0.enabled === false && st0.running === false, JSON.stringify({ enabled: st0.enabled, running: st0.running }));

  await ev(`window.api.settings.set(${JSON.stringify({
    onboarded: true,
    pythonPath: PY,
    llm: { provider: 'mock', baseUrl: `http://127.0.0.1:${MOCK_PORT}/v1`, apiKey: MOCK_KEY, model: 'mock-rewriter', temperature: 0.7, maxTokens: 8192, concurrency: 2, repairRounds: 2, timeoutSec: 60 },
  })})`);

  // 真实点击设置页开关
  await ev(`location.hash = '#/settings'`);
  await sleep(500);
  for (let i = 0; i < 30; i++) {
    const has = await ev(`!!document.querySelector('.api-agent-card .api-agent-switch button')`);
    if (has) break;
    await sleep(200);
  }
  await ev(`document.querySelector('.api-agent-card .api-agent-switch button').click(); true`);
  let st1 = st0;
  for (let i = 0; i < 30; i++) {
    st1 = await ev(`window.api.apiServer.status()`);
    if (st1.running) break;
    await sleep(200);
  }
  check('点击界面开关后 HTTP 服务在 127.0.0.1 监听并生成连接文件', st1.running === true && st1.url.startsWith('http://127.0.0.1:') && fs.existsSync(st1.connectionFile), st1.url);
  const cfgShown = await ev(`document.querySelector('.api-mcp-config')?.value || ''`);
  check('设置页展示可复制的 MCP 配置 JSON', cfgShown.includes('mcpServers') && cfgShown.includes('mcp-server.cjs'), cfgShown.replace(/\s+/g, ' ').slice(0, 120));

  const base = st1.url;
  const token = st1.token;

  console.log('\n[2] HTTP API 安全、鉴权与防护');
  const h = (t = token, extra = {}) => ({ Authorization: `Bearer ${t}`, ...extra });
  const rNoAuth = await fetch(`${base}/api/tools`);
  check('无令牌请求被拒绝（401）', rNoAuth.status === 401, `status=${rNoAuth.status}`);
  const rBadAuth = await fetch(`${base}/api/tools`, { headers: h('wrong-token-12345678901234567890') });
  check('错误令牌请求被拒绝（401）', rBadAuth.status === 401, `status=${rBadAuth.status}`);

  const rHost = await new Promise((resolve) => {
    const req = http.request(`${base}/api/tools`, { headers: { Host: 'evil.example.com', Authorization: `Bearer ${token}` } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', () => resolve(-1));
    req.end();
  });
  check('伪造 Host 头被拒绝（防 DNS 重绑定，403）', rHost === 403, `status=${rHost}`);

  const rOpt = await fetch(`${base}/api/tools/call`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' },
  });
  check('跨域预检响应不放行浏览器跨域调用（无 Access-Control-Allow-Origin）', !rOpt.headers.get('access-control-allow-origin'), `acao=${rOpt.headers.get('access-control-allow-origin')}`);

  const rCt = await fetch(`${base}/api/tools/call`, { method: 'POST', headers: h(token, { 'Content-Type': 'text/plain' }), body: '{}' });
  check('非 application/json 的 POST 被拒绝（415）', rCt.status === 415, `status=${rCt.status}`);

  const rTools = await (await fetch(`${base}/api/tools`, { headers: h() })).json();
  check('GET /api/tools 返回 16 个工具定义', rTools.ok && rTools.data.tools.length === 16, `count=${rTools.data?.tools?.length}`);

  async function httpCall(name, args = {}, tok = token) {
    const res = await fetch(`${base}/api/tools/call`, {
      method: 'POST',
      headers: h(tok, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name, arguments: args }),
    });
    const j = await res.json();
    return { status: res.status, ...j };
  }

  const sGet = await httpCall('get_settings');
  check('get_settings 对 API Key 脱敏（不泄露密钥明文）', sGet.ok && sGet.data.hasApiKey === true && !JSON.stringify(sGet.data).includes(MOCK_KEY), `hasApiKey=${sGet.data?.hasApiKey}`);

  const sUpd = await httpCall('update_settings', { patch: { apiEnabled: false, onboarded: false, llm: { temperature: 0.65, hackField: 1 } } });
  const sAfter = await ev(`window.api.apiServer.status()`);
  check(
    'update_settings 仅放行白名单且外部无法关闭 API 开关',
    sUpd.ok && sUpd.data.ignoredFields.includes('apiEnabled') && sAfter.running && sAfter.enabled,
    `ignored=${JSON.stringify(sUpd.data?.ignoredFields)} running=${sAfter.running}`,
  );
  const tempNow = (await httpCall('get_settings')).data.llm.temperature;
  check('update_settings 白名单字段正常生效', Math.abs(tempNow - 0.65) < 1e-6, `temperature=${tempNow}`);

  // 令牌轮换后旧令牌立即失效、连接文件同步更新
  const stRot = await ev(`window.api.apiServer.rotateToken()`);
  const oldAfterRot = await httpCall('check_environment', {}, token);
  const newAfterRot = await httpCall('check_environment', {}, stRot.token);
  const connFileNow = JSON.parse(fs.readFileSync(st1.connectionFile, 'utf8'));
  check('重置令牌后旧令牌立即失效（401）且连接文件同步为新令牌', oldAfterRot.status === 401 && newAfterRot.ok === true && connFileNow.token === stRot.token, `old=${oldAfterRot.status}`);
  // 后续测试使用新令牌
  const activeToken = stRot.token;
  const callApi = (name, args = {}) => httpCall(name, args, activeToken);

  console.log('\n[3] HTTP API 工具全流程 + 界面状态同步 + SSE 推送');
  // SSE 订阅验证：先订阅，再发起任务解析
  const sseReceived = [];
  const ac = new AbortController();
  const ssePromise = (async () => {
    try {
      const res = await fetch(`${base}/api/events`, { headers: { Authorization: `Bearer ${activeToken}` }, signal: ac.signal });
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (const line of buf.split('\n')) {
          if (line.startsWith('data: ')) sseReceived.push(line.slice(6));
        }
        buf = buf.includes('\n') ? buf.slice(buf.lastIndexOf('\n') + 1) : '';
      }
    } catch {
      /* abort 结束 */
    }
  })();
  await sleep(400);

  const envRes = await callApi('check_environment');
  check('check_environment 返回 Python 就绪与模型已配置', envRes.ok && envRes.data.python.ok === true && envRes.data.llmConfigured === true);

  const llmTest = await callApi('test_llm_connection');
  check('test_llm_connection 经 HTTP 调通 Mock 接口', llmTest.ok && llmTest.data.ok === true, llmTest.data?.message);

  const c1 = await callApi('create_task', { platform: 'cqvip', mode: 'clone10', includeMedium: true, chunkCount: 2, paperPath: path.join(FIX, 'paper_cqvip.docx'), reportPath: path.join(FIX, 'report_cqvip.html') });
  const tid1 = c1.data?.taskId;
  check('HTTP create_task 创建任务并开始解析', c1.ok && Boolean(tid1), JSON.stringify(c1.data || c1.error));

  const w1 = await callApi('wait_task', { taskId: tid1, timeoutSec: 60 });
  check('HTTP wait_task 等待解析完成', w1.ok && w1.data.finished && w1.data.status === 'extracted', `${w1.data?.status} ${w1.data?.error || ''}`);

  await callApi('start_rewrite', { taskId: tid1 });
  const w2 = await callApi('wait_task', { taskId: tid1, timeoutSec: 120 });
  check('HTTP start_rewrite + wait_task 全部改写通过', w2.ok && w2.data.status === 'rewritten' && !w2.data.error, `${w2.data?.status} done=${w2.data?.doneParas}`);

  await callApi('start_apply', { taskId: tid1 });
  const w3 = await callApi('wait_task', { taskId: tid1, timeoutSec: 120 });
  check('HTTP start_apply + wait_task 生成 Word 文件', w3.ok && w3.data.status === 'done' && w3.data.outputs.some((o) => o.name.endsWith('.docx') && fs.existsSync(o.path)), w3.data?.outputs?.map((o) => o.name).join(','));

  const uiTask = await ev(`window.api.tasks.get(${JSON.stringify(tid1)})`);
  check('界面通过内部 IPC 能看到 HTTP 创建并完成改写的同一任务（单一执行体同步）', uiTask.status === 'done' && uiTask.id === tid1 && uiTask.outputs.length === w3.data.outputs.length, `ui status=${uiTask.status}`);

  const gtLite = await callApi('get_task', { taskId: tid1 });
  const gtFull = await callApi('get_task', { taskId: tid1, includeRewrites: true });
  check('get_task 默认精简上下文、按需返回改写对照（含 includeMedium 参数生效）', gtLite.ok && !('paragraphs' in gtLite.data) && gtLite.data.paragraphCount === 4 && gtFull.data.paragraphs?.length === 4 && Object.keys(gtFull.data.rewrites || {}).length === 4, `liteCount=${gtLite.data?.paragraphCount} fullCount=${gtFull.data?.paragraphs?.length}`);

  const gLogs = await callApi('get_task_logs', { taskId: tid1, limit: 10 });
  const lst = await callApi('list_tasks', { limit: 5 });
  const lRules = await callApi('list_rules');
  const rRule = await callApi('read_rule', { id: 'cnki-rules' });
  const cancelIdle = await callApi('cancel_task', { taskId: tid1 });
  check('list_tasks / get_task_logs / cancel_task（空闲态）正常', lst.ok && lst.data.tasks.some((t) => t.id === tid1) && gLogs.ok && gLogs.data.logs.length > 0 && cancelIdle.ok && cancelIdle.data.cancelRequested === false);
  check('list_rules / read_rule 返回内置规则库', lRules.ok && lRules.data.rules.length >= 6 && rRule.ok && rRule.data.markdown.length > 100);

  const badTool = await callApi('nonexistent_tool', {});
  check('未知工具名返回明确错误（HTTP 404）', badTool.status === 404 && badTool.ok === false);

  ac.abort();
  await sleep(300);
  check('SSE /api/events 在任务执行期间推送了任务状态事件', sseReceived.length > 0, `events=${sseReceived.length} sample=${(sseReceived[0] || '').slice(0, 80)}`);
  void ssePromise;

  console.log('\n[4] MCP stdio 独立子进程（JSON-RPC 逐行协议）');
  const mcpScript = customExe ? path.join(path.dirname(customExe), 'resources', 'app', 'dist-electron', 'mcp-server.cjs') : path.join(ROOT, 'dist-electron', 'mcp-server.cjs');
  check('MCP 入口文件存在（打包与开发路径判定正确）', fs.existsSync(mcpScript), mcpScript);

  function spawnMcpClient() {
    const proc = spawn(process.execPath, [mcpScript], { env: { ...process.env, ACG_USERDATA: UD }, stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '';
    let seq = 0;
    const pending = new Map();
    const badLines = [];
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => {
      buf += d;
      const parts = buf.split('\n');
      buf = parts.pop() ?? '';
      for (const raw of parts) {
        const line = raw.trim();
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id !== undefined && pending.has(msg.id)) {
            const { resolve } = pending.get(msg.id);
            pending.delete(msg.id);
            resolve(msg);
          }
        } catch {
          badLines.push(line);
        }
      }
    });
    const request = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => reject(new Error(`MCP 请求超时: ${method}`)), 180000);
        pending.set(id, {
          resolve: (v) => {
            clearTimeout(timer);
            resolve(v);
          },
        });
        proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    const notify = (method, params = {}) => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
    return { proc, request, notify, badLines };
  }

  const mcp = spawnMcpClient();
  children.push(mcp.proc);
  const init = await mcp.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'acg-raw-test', version: '1.0' } });
  mcp.notify('notifications/initialized');
  check('MCP initialize 握手返回协议版本与工具能力', init.result?.protocolVersion === '2024-11-05' && init.result?.serverInfo?.name === 'aigckiller-desktop' && !!init.result?.capabilities?.tools, JSON.stringify(init.result?.serverInfo));

  const ping = await mcp.request('ping');
  const mTools = await mcp.request('tools/list');
  check('MCP ping 与 tools/list 正常（16 个工具）', JSON.stringify(ping.result) === '{}' && mTools.result?.tools?.length === 16);

  const mGetS = await mcp.request('tools/call', { name: 'get_settings', arguments: {} });
  check('MCP get_settings 同样脱敏密钥', !JSON.stringify(mGetS.result).includes(MOCK_KEY));

  // 通过 MCP 跑完整知网单项任务（与 HTTP 任务并行不冲突）
  const mc1 = await mcp.request('tools/call', { name: 'create_task', arguments: { platform: 'cnki', mode: 'single', chunkCount: 2, paperPath: path.join(FIX, 'paper_cnki.docx'), reportPath: path.join(FIX, 'report_cnki.html') } });
  const mtid = JSON.parse(mc1.result.content[0].text).taskId;
  const parseMcpJson = (r) => JSON.parse(r.result.content[0].text);
  const mw1 = parseMcpJson(await mcp.request('tools/call', { name: 'wait_task', arguments: { taskId: mtid, timeoutSec: 60 } }));
  await mcp.request('tools/call', { name: 'start_rewrite', arguments: { taskId: mtid } });
  const mw2 = parseMcpJson(await mcp.request('tools/call', { name: 'wait_task', arguments: { taskId: mtid, timeoutSec: 120 } }));
  await mcp.request('tools/call', { name: 'start_apply', arguments: { taskId: mtid } });
  const mw3 = parseMcpJson(await mcp.request('tools/call', { name: 'wait_task', arguments: { taskId: mtid, timeoutSec: 120 } }));
  check(
    '通过 MCP 独立进程驱动桌面应用跑通「建任务→改写→写回 Word」',
    mw1.status === 'extracted' && mw2.status === 'rewritten' && mw3.status === 'done' && mw3.outputs.some((o) => fs.existsSync(o.path)),
    `status=${mw1.status}->${mw2.status}->${mw3.status}`,
  );
  check('MCP stdio 输出流纯净（stdout 没有任何非 JSON 协议行）', mcp.badLines.length === 0, `badLines=${mcp.badLines.length}`);

  // 关闭开关后 MCP 给出清晰引导，重开即恢复
  await ev(`window.api.apiServer.setEnabled(false)`);
  const mOff = await mcp.request('tools/call', { name: 'check_environment', arguments: {} });
  check('关闭开关后 MCP 拒绝连接并给出中文开启指引', mOff.result?.isError === true && /Agent 接入/.test(mOff.result.content[0].text), mOff.result?.content?.[0]?.text.slice(0, 60));
  await ev(`window.api.apiServer.setEnabled(true)`);
  await sleep(500);
  const mOnAgain = await mcp.request('tools/call', { name: 'check_environment', arguments: {} });
  check('重新开启开关后原 MCP 进程无需重启即可恢复调用（动态读取新端口）', mOnAgain.result?.isError !== true);

  mcp.proc.stdin.end();
  await new Promise((r) => {
    mcp.proc.once('exit', r);
    setTimeout(r, 5000);
  });
  check('MCP 进程在 stdin 关闭后自行退出', mcp.proc.exitCode === 0, `exitCode=${mcp.proc.exitCode}`);

  console.log('\n[5] 官方 @modelcontextprotocol/sdk 客户端交叉验证');
  const rootPkgBefore = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
  const sdkDir = path.join(TMP, 'mcp-sdk-isolated');
  fs.mkdirSync(sdkDir, { recursive: true });
  // 预写独立 package.json 并显式传 --prefix，确保 npm 绝不会向上找到项目根 package.json
  const isoPkgFile = path.join(sdkDir, 'package.json');
  if (!fs.existsSync(isoPkgFile)) fs.writeFileSync(isoPkgFile, JSON.stringify({ name: 'acg-mcp-sdk-verify', version: '1.0.0', private: true }, null, 2), 'utf8');
  const sdkPkg = path.join(sdkDir, 'node_modules', '@modelcontextprotocol', 'sdk', 'package.json');
  if (!fs.existsSync(sdkPkg)) {
    console.log('  （首次运行：在 tests/.tmp 隔离目录安装官方 MCP SDK 用于交叉验证，不改动项目依赖）');
    const npmCli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    const hasNpmCli = fs.existsSync(npmCli);
    const cmd = hasNpmCli ? process.execPath : 'npm';
    const cmdArgs = [
      ...(hasNpmCli ? [npmCli] : []),
      'install',
      '@modelcontextprotocol/sdk',
      '--prefix', sdkDir,
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--registry=https://registry.npmjs.org',
    ];
    const r = spawnSync(cmd, cmdArgs, { cwd: sdkDir, env: process.env, encoding: 'utf8', timeout: 300000 });
    if (r.status !== 0 || !fs.existsSync(sdkPkg)) throw new Error('安装官方 MCP SDK 到隔离目录失败：' + (r.stderr || r.stdout).slice(-400));
  }
  const sdkRunner = path.join(sdkDir, `verify-${STAMP}.mjs`);
  fs.writeFileSync(
    sdkRunner,
    [
      "import { Client } from '@modelcontextprotocol/sdk/client/index.js';",
      "import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';",
      `const transport = new StdioClientTransport({ command: ${JSON.stringify(process.execPath)}, args: [${JSON.stringify(mcpScript)}], env: { ...process.env, ACG_USERDATA: ${JSON.stringify(UD)} } });`,
      "const client = new Client({ name: 'official-sdk-verify', version: '1.0.0' });",
      'try {',
      '  await client.connect(transport);',
      '  const t = await client.listTools();',
      '  const r1 = await client.callTool({ name: "check_environment", arguments: {} });',
      '  const r2 = await client.callTool({ name: "test_llm_connection", arguments: {} });',
      '  const e = JSON.parse(r1.content[0].text);',
      '  const l = JSON.parse(r2.content[0].text);',
      '  const out = { toolCount: t.tools.length, toolsHaveSchemas: t.tools.every(x => x.inputSchema && x.inputSchema.type === "object"), pyOk: e.python && e.python.ok, llmOk: l.ok === true, negotiatedProtocol: client.getServerVersion()?.name };',
      '  console.log("SDK_RESULT=" + JSON.stringify(out));',
      '  await client.close();',
      '} catch (err) { console.error("SDK_ERR=" + (err && err.stack || err)); process.exit(1); }',
    ].join('\n'),
    'utf8',
  );
  const sdkRun = spawnSync(process.execPath, [sdkRunner], { cwd: sdkDir, env: process.env, encoding: 'utf8', timeout: 120000 });
  const line = (sdkRun.stdout || '').split(/\r?\n/).find((l) => l.startsWith('SDK_RESULT='));
  const sdkOut = line ? JSON.parse(line.slice('SDK_RESULT='.length)) : null;
  check(
    '官方 MCP SDK 客户端能成功握手、发现工具并调用真实工具',
    sdkRun.status === 0 && sdkOut && sdkOut.toolCount === 16 && sdkOut.toolsHaveSchemas && sdkOut.pyOk === true && sdkOut.llmOk === true,
    sdkOut ? JSON.stringify(sdkOut) : (sdkRun.stderr || sdkRun.stdout || '').slice(-400),
  );

  check('官方 SDK 交叉验证后项目根 package.json 未被修改（零依赖污染）', fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8') === rootPkgBefore);

  console.log('\n[6] 关闭应用后本地服务与连接文件自动清理');
  await ev(`window.api.win.close()`);
  let portClosed = false;
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    try {
      // 401 也算端口仍在监听（旧令牌已失效）；只有连不上（ECONNREFUSED 等）才说明监听端口已关闭
      await fetch(`${base}/health`, { headers: { Authorization: `Bearer ${activeToken}` } });
    } catch {
      portClosed = true;
      break;
    }
  }
  await new Promise((r) => {
    if (appProc.exitCode !== null) return r();
    appProc.once('exit', r);
    setTimeout(r, 5000);
  });
  check('软件关闭退出后进程退出、监听端口已关闭且连接文件已删除', appProc.exitCode !== null && portClosed && !fs.existsSync(st1.connectionFile), `exitCode=${appProc.exitCode} portClosed=${portClosed} fileExists=${fs.existsSync(st1.connectionFile)}`);
} catch (err) {
  fail++;
  console.error('TEST EXCEPTION:', err);
  console.error('app stderr tail:', appStderr.slice(-1000));
} finally {
  for (const c of children) {
    try { c.kill(); } catch { /* 忽略 */ }
  }
  try { if (drv) drv.close(); } catch { /* 忽略 */ }
  try { mockProc.kill(); } catch { /* 忽略 */ }
  if (appProc.exitCode === null) {
    try { appProc.kill(); } catch { /* 忽略 */ }
  }
}

console.log(`\n==== API 与 MCP 测试结果：${pass} 通过，${fail} 失败 ====`);
process.exit(fail > 0 ? 1 : 0);
