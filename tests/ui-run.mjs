// 界面自动化巡检：驱动真实 Electron 窗口走完 首页 → 新建任务 → 解析 → 改写 → 写入 → 收割 → 规则库 → 设置 → 深色主题 全流程，
// 同时做横向溢出 / 文本裁切检查并输出截图。使用方式见文件末尾注释。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { connect, sleep } from './ui-driver.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, 'tests', '.tmp', 'ui');
const SHOTS = path.join(TMP, 'shots');
const FIX = path.join(ROOT, 'tests', 'fixtures');
const PY = process.env.ACG_PYTHON || 'python';
const PORT = Number(process.env.CDP_PORT || 9222);
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) pass++;
  else fail++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${String(detail).slice(0, 300)})` : ''}`);
};

const drv = await connect(PORT);
const ev = (expr) => drv.evaluate(expr);
const J = (v) => JSON.stringify(v);

async function waitFor(expr, timeoutMs = 60000, label = '') {
  const t0 = Date.now();
  for (;;) {
    let v = null;
    try {
      v = await ev(expr);
    } catch {
      v = null;
    }
    if (v) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error(`waitFor 超时: ${label || expr}`);
    await sleep(120);
  }
}
async function shot(name) {
  await sleep(260);
  await drv.screenshot(path.join(SHOTS, `${name}.png`));
}
async function go(hash) {
  await ev(`location.hash = ${J(hash)}`);
  await sleep(160);
}
async function layoutCheck(name) {
  const res = await ev(`(() => {
    const vw = window.innerWidth; const bad = []; const clip = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest('.md pre, .md table')) continue;
      if (r.right > vw + 0.6 || r.left < -0.6) bad.push(el.tagName + '.' + String(el.className).slice(0, 36) + ' [' + Math.round(r.left) + ',' + Math.round(r.right) + '] ' + (el.textContent || '').trim().slice(0, 12));
    }
    for (const el of document.querySelectorAll('.btn, .badge, .status-pill, .chip, .nav-item, .segmented button, .variant-tab, .card-title, .field-label, .step-title, .wstep, .mini-tag, .task-stat, .count-pill, .platform-tag')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none') continue;
      if (el.scrollWidth > el.clientWidth + 1) clip.push(String(el.className).slice(0, 34) + ' sw=' + el.scrollWidth + ' cw=' + el.clientWidth + ' ' + (el.textContent || '').trim().slice(0, 16));
    }
    const ps = document.querySelector('.page-scroll');
    const hOverflow = ps ? ps.scrollWidth > ps.clientWidth + 1 : false;
    return { bad: bad.slice(0, 10), clip: clip.slice(0, 10), hOverflow, vw };
  })()`);
  check(`布局检查 · ${name}`, res.bad.length === 0 && res.clip.length === 0 && !res.hOverflow, JSON.stringify(res));
}

try {
  await drv.setViewport(1240, 800);
  await waitFor(`!!document.querySelector('.app-shell')`, 30000, 'app shell');

  /* ── 0a. 首次启动自动弹出新手指引 ── */
  console.log('\n[0a] 首次启动的新手指引');
  await waitFor(`!!document.querySelector('.guide')`, 20000, 'onboarding modal');
  check('首次启动自动弹出新手指引', true);
  await shot('30-onboarding-1');
  for (let i = 2; i <= 4; i++) {
    const before = await ev(`document.querySelector('.guide-counter')?.textContent || 'NONE'`);
    await ev(`document.querySelector('.guide-foot .btn-primary').click(); true`);
    try {
      await waitFor(`(document.querySelector('.guide-counter')?.textContent || '').includes('第 ${i} / 4 页')`, 5000, 'guide step ' + i);
    } catch (e) {
      const after = await ev(`document.querySelector('.guide-counter')?.textContent || 'NONE'`);
      const btn = await ev(`[...document.querySelectorAll('.guide-foot .btn')].map((b) => b.textContent).join(',')`);
      throw new Error(`新手指引翻页失败（第 ${i} 页）：翻页前=${before} 翻页后=${after} 按钮=${btn}`);
    }
    await shot(`3${i - 1}-onboarding-${i}`);
  }
  await ev(`document.querySelector('.guide-foot .btn-primary').click(); true`);
  await waitFor(`!document.querySelector('.guide')`, 4000, 'guide closed');
  check('看完新手指引后自动关闭并记住', (await ev(`window.api.settings.get().then((s) => s.onboarded)`)) === true);

  /* ── 0. 写入测试配置并重载，让界面按该配置初始化 ── */
  console.log('\n[0] 初始化测试配置');
  const llm = { provider: 'mock', baseUrl: 'http://127.0.0.1:8799/v1', apiKey: 'test-key', model: 'mock-rewriter', temperature: 0.7, maxTokens: 8192, concurrency: 2, repairRounds: 2, timeoutSec: 60 };
  await ev(`window.api.settings.set(${J({ pythonPath: PY, theme: 'light', llm, onboarded: true })})`);
  await ev('location.hash = "#/"; location.reload(); true');
  await sleep(600);
  await waitFor(`!!document.querySelector('.app-shell')`, 30000, 'reload');
  await waitFor(`(document.querySelector('.sidebar')?.textContent || '').includes('已就绪')`, 20000, 'python detected');
  check('侧栏显示 Python 依赖齐全', true);

  /* ── 1. 首页（空状态） ── */
  console.log('\n[1] 首页');
  await waitFor(`!!document.querySelector('.home-cta')`);
  await waitFor(`document.querySelectorAll('.task-row').length === 0`);
  await layoutCheck('首页 · 1240×800');
  await shot('01-home-empty-light');

  /* ── 2. 新建任务向导 ── */
  console.log('\n[2] 新建任务向导');
  await go('#/new');
  await waitFor(`document.querySelectorAll('.option-card').length === 4`);
  await layoutCheck('新建任务 · 第一步');
  await shot('02-new-step1');
  await ev(`document.querySelector('.wizard-foot .btn-primary').click(); true`);
  await waitFor(`document.querySelectorAll('.dropzone').length === 2`);
  await layoutCheck('新建任务 · 第二步');
  await ev(`([...document.querySelectorAll('.wizard-foot .btn')].find(b => b.textContent.includes('开始：读报告'))).click(); true`);
  await waitFor(`!!document.querySelector('.toast')`, 5000, 'toast for missing files');
  const toastText = await ev(`document.querySelector('.toast').textContent`);
  check('未选择文件时点击开始给出提示', /论文原稿/.test(toastText), toastText);
  await shot('03-new-step2');
  await ev(`document.querySelector('.wizard-foot .btn-ghost').click(); true`);
  await sleep(200);

  /* ── 3. 创建维普 · 影分身任务（真实脚本 + Mock 模型） ── */
  console.log('\n[3] 创建并解析任务');
  const paperC = path.join(FIX, 'paper_cqvip.docx');
  const reportC = path.join(FIX, 'report_cqvip.html');
  const task = await ev(`window.api.tasks.create(${J({ platform: 'cqvip', mode: 'clone10', includeMedium: true, chunkCount: 2, splitMaxChars: 95000, title: '县域零售门店库存管理优化研究', paperPath: paperC, reportPath: reportC })})`);
  check('任务创建成功', !!(task && task.id), task?.id);
  await go(`#/tasks/${task.id}`);
  await waitFor(`window.api.tasks.get(${J(task.id)}).then(t => t.status === 'extracted' || t.status === 'extract_failed')`, 40000, 'extract done');
  await waitFor(`document.querySelectorAll('.para-item').length === 4`, 10000, 'para items');
  const actionText = await ev(`document.querySelector('.action-bar')?.textContent || ''`);
  check('解析完成并出现「开始改写」操作条', /开始改写/.test(actionText), actionText.slice(0, 40));
  await layoutCheck('任务详情 · 已解析');
  await shot('04-detail-extracted');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 240); true`);
  await shot('04b-detail-extracted-list');

  /* ── 4. 改写 → 写入 → 收割 ── */
  console.log('\n[4] 改写 / 写入 / 收割');
  await ev(`window.api.tasks.rewrite(${J(task.id)})`);
  await sleep(60);
  const rewritingShot = await ev(`!!document.querySelector('.run-panel')`);
  if (rewritingShot) await shot('05-detail-rewriting');
  await waitFor(`(async () => { const t = await window.api.tasks.get(${J(task.id)}); return (t.status === 'rewritten' && !t.busy) || (t.status === 'extracted' && !t.busy && !!t.error); })()`, 120000, 'rewrite done');
  let cur = await ev(`window.api.tasks.get(${J(task.id)})`);
  check('改写完成（全部通过校验）', cur.status === 'rewritten' && !cur.error, `${cur.status} / ${cur.error || '无错误'}`);
  await waitFor(`document.querySelectorAll('.para-toggle').length === 4`, 10000, 'rewrites loaded');
  await ev(`document.querySelector('.para-item .para-toggle').click(); true`);
  await waitFor(`!!document.querySelector('.rewrite-box')`, 5000, 'rewrite box');
  await ev(`(document.querySelectorAll('.variant-tab')[2] || {click(){}}).click(); true`);
  await sleep(200);
  await layoutCheck('任务详情 · 已改写并展开影分身');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 980); true`);
  await shot('05-detail-rewritten');

  await ev(`window.api.tasks.apply(${J(task.id)})`);
  await waitFor(`(async () => { const t = await window.api.tasks.get(${J(task.id)}); return (t.status === 'done' && !t.busy) || (t.status === 'rewritten' && !t.busy && !!t.error); })()`, 60000, 'apply done');
  cur = await ev(`window.api.tasks.get(${J(task.id)})`);
  check('写入 Word 完成', cur.status === 'done' && cur.outputs.some((o) => o.kind === 'clone10'), `${cur.status} / ${cur.outputs.map((o) => o.name).join(',')}`);
  await waitFor(`document.querySelectorAll('.output-list .file-row').length >= 1`, 10000, 'outputs listed');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 0); true`);
  await sleep(300);
  await layoutCheck('任务详情 · 已写入');
  await shot('06-detail-done');

  const info = await ev('window.api.app.info()');
  const taskDir = path.join(info.dataDir, 'tasks', task.id);
  const returned = path.join(TMP, 'returned_ui.html');
  const mk = spawnSync(PY, [path.join(ROOT, 'tests', 'make_returned_report.py'), '--work', path.join(taskDir, 'work'), '--out', returned], { encoding: 'utf8' });
  check('生成合成回传报告', mk.status === 0, (mk.stdout + mk.stderr).trim());
  await ev(`window.api.tasks.harvest(${J(task.id)}, ${J(returned)})`);
  await waitFor(`(async () => { const t = await window.api.tasks.get(${J(task.id)}); return (t.status === 'harvested' && !t.busy) || (t.status === 'done' && !t.busy && !!t.error); })()`, 60000, 'harvest done');
  cur = await ev(`window.api.tasks.get(${J(task.id)})`);
  check('收割完成 4/4 全黑', cur.status === 'harvested' && cur.harvest?.cleared === 4 && cur.harvest?.total === 4, `${cur.status} ${cur.harvest?.cleared}/${cur.harvest?.total}`);
  await waitFor(`!!document.querySelector('.harvest-num')`, 10000, 'harvest card');
  await sleep(400);
  await layoutCheck('任务详情 · 已收割');
  await shot('08-detail-harvested-top');
  await ev(`document.querySelector('.harvest-card').scrollIntoView({ block: 'start' }); true`);
  await sleep(300);
  await shot('08b-detail-harvested-side');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 0); true`);

  /* ── 5. 再建一个知网 · 单项任务并跑完，丰富任务列表 ── */
  console.log('\n[5] 知网 · 单项任务');
  const task2 = await ev(`window.api.tasks.create(${J({ platform: 'cnki', mode: 'single', includeMedium: false, chunkCount: 2, splitMaxChars: 0, title: '数字化转型对制造业企业绩效的影响', paperPath: path.join(FIX, 'paper_cnki.docx'), reportPath: path.join(FIX, 'report_cnki.html') })})`);
  await go(`#/tasks/${task2.id}`);
  await waitFor(`window.api.tasks.get(${J(task2.id)}).then(t => t.status === 'extracted' || t.status === 'extract_failed')`, 40000, 'extract2');
  await ev(`window.api.tasks.rewrite(${J(task2.id)})`);
  await waitFor(`(async () => { const t = await window.api.tasks.get(${J(task2.id)}); return (t.status === 'rewritten' && !t.busy) || (t.status === 'extracted' && !t.busy && !!t.error); })()`, 90000, 'rewrite2');
  cur = await ev(`window.api.tasks.get(${J(task2.id)})`);
  check('知网单项改写完成', cur.status === 'rewritten' && !cur.error, `${cur.status} / ${cur.error || '无错误'}`);
  await ev(`window.api.tasks.apply(${J(task2.id)})`);
  await waitFor(`(async () => { const t = await window.api.tasks.get(${J(task2.id)}); return (t.status === 'done' && !t.busy) || (t.status === 'rewritten' && !t.busy && !!t.error); })()`, 60000, 'apply2');
  cur = await ev(`window.api.tasks.get(${J(task2.id)})`);
  check('知网单项写入完成', cur.status === 'done', cur.status);
  await waitFor(`!!document.querySelector('.action-bar.success')`, 8000, 'success bar');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 0); true`);
  await shot('07-detail-single-done');

  /* ── 6. 任务记录 ── */
  console.log('\n[6] 任务记录');
  await go('#/tasks');
  await waitFor(`document.querySelectorAll('.task-row').length === 2`, 8000, 'task rows');
  await layoutCheck('任务记录');
  await shot('09-tasks-light');

  /* ── 7. 规则库 ── */
  console.log('\n[7] 规则库');
  await go('#/rules');
  await waitFor(`!!document.querySelector('.md h1')`, 10000, 'rules md');
  await layoutCheck('规则库 · 总控');
  await shot('10-rules-light');
  await go('#/rules/cqvip-matrix');
  await waitFor(`(document.querySelector('.md')?.textContent || '').includes('C01')`, 8000, 'cqvip matrix');
  await waitFor(`document.querySelectorAll('.md table').length > 0`, 5000, 'md tables');
  await ev(`document.querySelector('.rules-scroll').scrollTo(0, 260); true`);
  await shot('11-rules-matrix');

  /* ── 7b. 使用指南（大白话教程页） ── */
  console.log('\n[7b] 使用指南');
  await go('#/guide');
  await waitFor(`!!document.querySelector('.gp-steps')`, 8000, 'guide page');
  await layoutCheck('使用指南');
  await shot('12-guide-top');
  await ev(`document.querySelector('.gp-faq summary').click(); true`);
  await sleep(250);
  check('常见问题可以展开', await ev(`!!document.querySelector('.gp-faq details[open]')`));
  const guideLegalInfo = await ev(`({ hasSection: document.body.innerText.includes('许可、版权与免责声明'), noOldMitClaim: !document.body.innerText.includes('应用本身免费开源'), sidebarCopy: document.querySelector('.sidebar-ver-btn')?.textContent || '' })`);
  check('使用指南含许可版权与免责章节、无旧「免费开源」误述且侧栏显示版权', guideLegalInfo.hasSection && guideLegalInfo.noOldMitClaim && guideLegalInfo.sidebarCopy.includes('prototype-wwzh'), JSON.stringify(guideLegalInfo));

  await ev(`([...document.querySelectorAll('button')].find(b => b.textContent.trim() === '查看许可与版权全文')).click(); true`);
  await waitFor(`!!document.querySelector('.legal-pre') && document.querySelector('.legal-pre').textContent.includes('AIGCkiller')`, 5000, 'legal modal');
  const licTxt = await ev(`document.querySelector('.legal-pre').textContent`);
  check('许可弹窗默认展示中文许可要点、禁售禁改与免责条款', licTxt.includes('禁止卖钱') && licTxt.includes('禁止变相收费') && licTxt.includes('禁止修改与二次封装') && licTxt.includes('免责') && licTxt.includes('AIGCkiller Desktop Free Use License 1.0'), `长度=${licTxt.length}`);
  await ev(`([...document.querySelectorAll('.legal-tabs button')].find(b => b.textContent.includes('许可证全文'))).click(); true`);
  await sleep(200);
  const fullLicTxt = await ev(`document.querySelector('.legal-pre').textContent`);
  check('许可弹窗可切换到完整中英双语许可证全文', fullLicTxt.includes('Required Notice: Copyright (c) 2026 prototype-wwzh') && fullLicTxt.includes('PART II: ENGLISH TEXT'), `长度=${fullLicTxt.length}`);
  await ev(`([...document.querySelectorAll('.legal-tabs button')].find(b => b.textContent.includes('第三方许可'))).click(); true`);
  await sleep(200);
  const tpTxt = await ev(`document.querySelector('.legal-pre').textContent`);
  check('第三方许可页完整附带 MIT、Apache、MPL 等原文', tpTxt.length > 15000 && tpTxt.includes('Copyright (c) 2026 FuChuanPro') && tpTxt.includes('Mozilla Public License') && tpTxt.includes('Apache License'), `长度=${tpTxt.length}`);
  await layoutCheck('使用指南 · 许可全文弹窗');
  await ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); true`);
  await waitFor(`!document.querySelector('.legal-pre')`, 3000, 'legal modal closed by Esc');
  check('按 Esc 可正常关闭许可全文弹窗', true);

  await ev(`document.querySelector('.sidebar-ver-btn').click(); true`);
  await waitFor(`!!document.querySelector('.legal-pre')`, 3000, 'sidebar legal modal');
  await ev(`([...document.querySelectorAll('.modal button')].find(b => b.textContent.trim() === '关闭')).click(); true`);
  await waitFor(`!document.querySelector('.legal-pre')`, 3000, 'sidebar legal modal closed');
  check('侧栏底部版权按钮可打开并关闭许可弹窗', true);
  await ev(`document.querySelector('.gp-compare').scrollIntoView({ block: 'start' }); true`);
  await sleep(250);
  await shot('12b-guide-compare');
  await ev(`document.querySelector('.gp-glossary').scrollIntoView({ block: 'start' }); true`);
  await sleep(250);
  await shot('12c-guide-glossary');
  await ev(`([...document.querySelectorAll('.page-head-actions .btn')].find(b => b.textContent.includes('重看新手指引'))).click(); true`);
  await waitFor(`!!document.querySelector('.guide')`, 5000, 'guide reopened');
  check('使用指南页可重新打开新手指引', true);
  await ev(`document.querySelector('.guide-close').click(); true`);
  await waitFor(`!document.querySelector('.guide')`, 4000, 'guide closed again');

  /* ── 8. 设置 + 测试连接 ── */
  console.log('\n[8] 设置');
  await go('#/settings');
  await waitFor(`!!document.querySelector('.py-status')`, 8000, 'settings');
  await layoutCheck('设置');
  await ev(`document.querySelector('.settings-sub .infotip-btn').click(); true`);
  await waitFor(`!!document.querySelector('.infotip-bubble')`, 4000, 'infotip');
  const tipBox = await ev(`(() => { const r = document.querySelector('.infotip-bubble').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: window.innerWidth, vh: window.innerHeight, text: document.querySelector('.infotip-bubble').textContent.slice(0, 18) }; })()`);
  check('术语注解气泡弹出且不超出窗口', tipBox.left >= 0 && tipBox.right <= tipBox.vw && tipBox.top >= 0 && tipBox.bottom <= tipBox.vh, JSON.stringify(tipBox));
  await shot('12-settings-top');
  await ev(`document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`);
  await sleep(200);
  check('点击别处后注解气泡收起', (await ev(`!document.querySelector('.infotip-bubble')`)) === true);
  await ev(`([...document.querySelectorAll('.settings-card .btn')].find(b => b.textContent.includes('测试连接'))).click(); true`);
  await waitFor(`!!document.querySelector('.test-result')`, 15000, 'test result');
  const testTxt = await ev(`document.querySelector('.test-result')?.textContent || ''`);
  check('模型连接测试成功提示', /连接成功/.test(testTxt), testTxt);
  const settingsAbout = await ev(`({ licenseLabel: document.body.innerText.includes('使用许可（非开源协议）'), licenseVal: document.body.innerText.includes('个人与团体内部免费 · 禁止出售与修改'), copy: document.body.innerText.includes('© 2026 prototype-wwzh'), noOld: !document.body.innerText.includes('开源许可') })`);
  check('设置关于卡片展示专有免费许可与版权归属（不再显示 MIT）', settingsAbout.licenseLabel && settingsAbout.licenseVal && settingsAbout.copy && settingsAbout.noOld, JSON.stringify(settingsAbout));
  const evilUrl = await ev(`window.api.app.openOfficial('https://evil.example.com').then(() => 'OPENED', e => e.message)`);
  const localUrl = await ev(`window.api.app.openOfficial('file:///etc/passwd').then(() => 'OPENED', e => e.message)`);
  check('官方外链 IPC 白名单拒绝任意网址与本地文件协议', evilUrl.includes('不允许打开该外部链接') && localUrl.includes('不允许打开该外部链接'), `${evilUrl} | ${localUrl}`);

  // Agent 接入卡片：默认关闭、术语气泡、开启后展示 MCP 配置并保持布局不溢出
  await ev(`document.querySelector('.api-agent-card').scrollIntoView({ block: 'start' }); true`);
  await sleep(200);
  const apiInit = await ev(`(async () => { const s = await window.api.apiServer.status(); return { enabled: s.enabled, running: s.running, tips: document.querySelectorAll('.api-agent-card .infotip-btn').length }; })()`);
  check('Agent 接入卡片默认关闭且配备专业词注解气泡', apiInit.enabled === false && apiInit.running === false && apiInit.tips >= 2, JSON.stringify(apiInit));
  await ev(`document.querySelector('.api-agent-card .infotip-btn').click(); true`);
  await waitFor(`!!document.querySelector('.infotip-bubble')`, 4000, 'agent infotip');
  const apiTipInView = await ev(`(() => { const r = document.querySelector('.infotip-bubble').getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight; })()`);
  check('Agent 接入术语气泡弹出且不超出窗口', apiTipInView === true);
  await ev(`document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); true`);
  await sleep(150);
  await ev(`document.querySelector('.api-agent-card .api-agent-switch button').click(); true`);
  const apiOpened = await waitFor(`(async () => { const s = await window.api.apiServer.status(); return s.running && !!document.querySelector('.api-mcp-config')?.value.includes('mcpServers'); })()`, 10000, 'api agent enabled');
  await layoutCheck('设置 · Agent 接入已开启');
  const apiOpenDetail = await ev(`(async () => { const s = await window.api.apiServer.status(); return { port: s.port, running: s.running, tips: document.querySelectorAll('.api-agent-card .infotip-btn').length }; })()`);
  check('开启 Agent 接入开关后界面展示本地地址与 MCP 配置且布局正常', apiOpened === true && apiOpenDetail.tips >= 5, JSON.stringify(apiOpenDetail));
  await ev(`document.querySelector('.api-agent-card').scrollIntoView({ block: 'start' }); true`);
  await sleep(250);
  await shot('13d-settings-agent');
  await sleep(300);
  await shot('13-settings-connected');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 520); true`);
  await sleep(300);
  await shot('13b-settings-env');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 1300); true`);
  await sleep(300);
  await shot('13c-settings-about');
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 0); true`);

  /* ── 9. 深色主题 ── */
  console.log('\n[9] 深色主题');
  await ev(`([...document.querySelectorAll('.segmented button')].find(b => b.textContent.includes('深色'))).click(); true`);
  await waitFor(`document.documentElement.dataset.theme === 'dark'`, 5000, 'dark theme');
  check('切换到深色主题', true);
  await sleep(300);
  await layoutCheck('设置 · 深色');
  await shot('14-settings-dark');
  await go('#/');
  await waitFor(`!!document.querySelector('.home-cta')`);
  await sleep(300);
  await layoutCheck('首页 · 深色');
  await shot('15-home-dark');
  await go('#/tasks');
  await waitFor(`document.querySelectorAll('.task-row').length === 2`);
  await sleep(250);
  await shot('16-tasks-dark');
  await go(`#/tasks/${task.id}`);
  await waitFor(`document.querySelectorAll('.para-item').length === 4`, 10000);
  await ev(`document.querySelector('.para-item .para-toggle')?.click(); true`);
  await waitFor(`!!document.querySelector('.rewrite-box')`, 5000);
  await ev(`document.querySelector('.page-scroll').scrollTo(0, 620); true`);
  await sleep(300);
  await layoutCheck('任务详情 · 深色');
  await shot('17-detail-dark');
  await go('#/new');
  await waitFor(`document.querySelectorAll('.option-card').length === 4`);
  await shot('18-new-dark');

  /* ── 10. 删除确认弹窗 ── */
  console.log('\n[10] 确认弹窗');
  await go(`#/tasks/${task.id}`);
  await waitFor(`document.querySelectorAll('.para-item').length === 4`, 10000);
  await ev(`document.querySelector('.detail-actions .btn-icon[title="删除任务"]').click(); true`);
  await waitFor(`!!document.querySelector('.modal')`, 5000, 'modal');
  const modalTxt = await ev(`document.querySelector('.modal').textContent`);
  check('删除确认弹窗出现', /确认删除这个任务/.test(modalTxt), modalTxt.slice(0, 30));
  await shot('19-modal-delete-dark');
  await ev(`([...document.querySelectorAll('.modal .btn')].find(b => b.textContent.includes('取消'))).click(); true`);
  await waitFor(`!document.querySelector('.modal')`, 3000, 'modal closed');

  /* ── 11. 最小窗口尺寸布局：1000×680，浅色 ── */
  console.log('\n[11] 最小窗口 1000×680 布局巡检');
  await go('#/settings');
  await waitFor(`!!document.querySelector('.segmented')`, 8000);
  await ev(`([...document.querySelectorAll('.segmented button')].find(b => b.textContent.includes('浅色'))).click(); true`);
  await waitFor(`document.documentElement.dataset.theme === 'light'`, 5000, 'light theme');
  await drv.setViewport(1000, 680);
  for (const [name, hash, ready] of [
    ['home', '#/', `!!document.querySelector('.home-cta')`],
    ['tasks', '#/tasks', `document.querySelectorAll('.task-row').length === 2`],
    ['detail', `#/tasks/${task.id}`, `document.querySelectorAll('.para-item').length === 4`],
    ['new', '#/new', `document.querySelectorAll('.option-card').length === 4`],
    ['guide', '#/guide', `!!document.querySelector('.gp-steps')`],
    ['rules', '#/rules', `!!document.querySelector('.md h1')`],
    ['settings', '#/settings', `!!document.querySelector('.py-status')`],
  ]) {
    await go(hash);
    await waitFor(ready, 10000, `min ${name}`);
    await sleep(250);
    await layoutCheck(`1000×680 · ${name}`);
    await shot(`20-min-${name}`);
  }
  // 最小尺寸下的新建任务第二步
  await go('#/new');
  await waitFor(`document.querySelectorAll('.option-card').length === 4`);
  await ev(`document.querySelector('.wizard-foot .btn-primary').click(); true`);
  await waitFor(`document.querySelectorAll('.dropzone').length === 2`);
  await sleep(250);
  await layoutCheck('1000×680 · new-step2');
  await shot('20-min-new-step2');
  // 最小尺寸下打开新手指引弹窗
  await ev(`document.querySelector('.sidebar-guide').click(); true`);
  await waitFor(`!!document.querySelector('.guide')`, 4000, 'min guide modal');
  await sleep(250);
  await layoutCheck('1000×680 · 新手指引弹窗');
  await shot('20-min-onboarding');
  await ev(`document.querySelector('.guide-close').click(); true`);
  await waitFor(`!document.querySelector('.guide')`, 3000, 'min guide closed');

  console.log(`\n==== 界面巡检结果：${pass} 通过，${fail} 失败 ====`);
} catch (e) {
  console.error('界面巡检异常终止：', e);
  fail++;
} finally {
  drv.close();
}
if (fail > 0) process.exitCode = 1;
