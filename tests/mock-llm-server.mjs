// 测试专用：本地 OpenAI 兼容 Mock 服务，用于端到端验证不改写质量、只验证协议与流程。
// 启动：node tests/mock-llm-server.mjs [port]
// 说明：返回的“改写”只是把原段落的逗号分句做确定性重排，刚好能通过官方校验脚本的硬性校验，
//      用于在没有人 API Key 的环境下自动化验证 解析 → 改写 → 校验 → 写入 → 收割 全链路。
import http from 'node:http';

const PORT = Number(process.argv[2] || process.env.MOCK_PORT || 8799);
const API_KEY = process.env.MOCK_API_KEY || 'test-key';
const FLAKY_ONCE = process.env.MOCK_FLAKY_ONCE === '1';

const CQVIP_STYLES = [
  'C01-本科朴素直叙', 'C02-现场现象倒推', 'C03-极简白描短句', 'C04-数据事实先行', 'C05-自然口语书面',
  'C06-倒推数据双驱动', 'C07-真实主体动作叙事', 'C08-论点后置白描', 'C09-分项平铺对照', 'C10-实操细节具象平叙',
];
const CNKI_STYLES = [
  'K01-拆串换序主干重构', 'K02-工作动作具象展开', 'K03-条件情境触发重构', 'K04-正反对照与先分后述', 'K05-多视角主干交错',
  'K06-因果理由风险具体化', 'K07-自然通俗有据扩充', 'K08-数据重排案例引出', 'K09-问题式拆解推进', 'K10-归并去重紧缩主干',
];

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 把中文段落按逗号拆成小句后整体重排，得到字数、数字、引文完全一致但语序差异足够大的 10 个变体 */
function permuteVariant(text, seed, k) {
  if (k === 0) return text;
  const sentences = text.match(/[^。！？]*[。！？]?/g).filter((s) => s && s.trim());
  const rnd = mulberry32(seed * 131 + k * 17 + 7);
  const out = [];
  for (const sent of sentences) {
    const m = sent.match(/^([\s\S]*?)([。！？]?)$/);
    const body = m[1];
    const end = m[2];
    const clauses = body.split('，').filter((c) => c.trim());
    if (clauses.length < 4) {
      out.push(sent);
      continue;
    }
    out.push(shuffle(clauses, rnd).join('，') + end);
  }
  return out.join('');
}

let flakyUsed = false;

/** 与 Python difflib.SequenceMatcher.ratio 等价的相似度（匹配块总长 × 2 / 两串总长），用于保证 Mock 变体彼此足够不同 */
function longestBlock(a, b, alo, ahi, blo, bhi) {
  const n = ahi - alo;
  const m = bhi - blo;
  let prev = new Array(m + 1).fill(0);
  let best = 0;
  let bi = alo;
  let bj = blo;
  for (let i = 1; i <= n; i++) {
    const cur = new Array(m + 1).fill(0);
    for (let j = 1; j <= m; j++) {
      if (a[alo + i - 1] === b[blo + j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) {
          best = cur[j];
          bi = alo + i - best;
          bj = blo + j - best;
        }
      }
    }
    prev = cur;
  }
  return [bi, bj, best];
}

function matchingSum(a, b, alo, ahi, blo, bhi) {
  if (alo >= ahi || blo >= bhi) return 0;
  const [i, j, size] = longestBlock(a, b, alo, ahi, blo, bhi);
  if (size === 0) return 0;
  return size + matchingSum(a, b, alo, i, blo, j) + matchingSum(a, b, i + size, ahi, j + size, bhi);
}

function seqRatio(a, b) {
  return (2 * matchingSum(a, b, 0, a.length, 0, b.length)) / (a.length + b.length);
}

function makeCloneVariants(text, seed) {
  const base = k0(text) !== text ? k0(text) : text;
  const accepted = [base];
  for (let k = 1; k < 10; k++) {
    let pick = null;
    for (let attempt = 0; attempt < 300; attempt++) {
      const cand = permuteVariant(text, seed + k * 7, k + 1 + attempt * 3);
      if (cand !== text && accepted.every((x) => seqRatio(cand, x) < 0.72)) {
        pick = cand;
        break;
      }
    }
    accepted.push(pick ?? permuteVariant(text, seed + k * 7, k + 1));
  }
  return accepted;
}

function makeReply(system, records) {
  const isCqvip = system.includes('维普');
  const isClone = /执行模式：极致影分身/.test(system);
  const styles = isCqvip ? CQVIP_STYLES : CNKI_STYLES;
  const out = {};
  for (const r of records) {
    const text = String(r.orig_text || '').trim();
    if (!isClone) {
      out[String(r.idx)] = { style: '极致单项', text: k0(text) };
    } else {
      const variants = makeCloneVariants(text, Number(r.idx) + 1);
      out[String(r.idx)] = variants.map((v, i) => ({ style: styles[i], text: v }));
    }
  }
  return JSON.stringify(out);
}

function k0(text) {
  // 单项模式：做一个安全的语序微调（把开头的状语分句挪到第一句末尾），保证能过校验
  const m = text.match(/^([^，]+)，([\s\S]+)$/);
  if (!m) return text;
  const first = m[1];
  const rest = m[2];
  const idx = rest.indexOf('。');
  if (idx < 0) return text;
  return rest.slice(0, idx) + '，' + first + rest.slice(idx);
}

function findRecords(messages) {
  for (const m of messages) {
    if (m.role !== 'user') continue;
    const marker = '待改写段落（JSON 数组）：';
    const i = m.content.indexOf(marker);
    if (i < 0) continue;
    const start = m.content.indexOf('[', i);
    const end = m.content.indexOf('\n\n输出要求', start);
    if (start < 0 || end < 0) continue;
    try {
      return JSON.parse(m.content.slice(start, end));
    } catch {
      /* 试下一个 */
    }
  }
  return null;
}

const server = http.createServer((req, res) => {
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  };
  if (req.method === 'GET' && req.url.startsWith('/v1/models')) {
    if (req.headers.authorization !== `Bearer ${API_KEY}`) return send(401, { error: { message: 'invalid api key' } });
    return send(200, { object: 'list', data: [{ id: 'mock-rewriter', object: 'model' }] });
  }
  if (req.method === 'POST' && req.url.startsWith('/v1/chat/completions')) {
    if (req.headers.authorization !== `Bearer ${API_KEY}`) return send(401, { error: { message: 'invalid api key' } });
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return send(400, { error: { message: 'bad json' } });
      }
      const messages = body.messages || [];
      const system = messages.find((m) => m.role === 'system')?.content || '';
      const records = findRecords(messages);
      const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      const isRepair = lastUser.includes('自动校验器未通过');

      if (FLAKY_ONCE && !flakyUsed && !isRepair && records) {
        flakyUsed = true;
        return send(200, {
          choices: [{ message: { role: 'assistant', content: '好的，我这就开始改写（这里故意返回非 JSON 以验证修复流程）' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        });
      }
      if (!records) {
        // ping / 连接测试
        return send(200, { choices: [{ message: { content: 'pong' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 1 } });
      }
      const text = makeReply(system, records);
      return send(200, {
        id: 'mock',
        choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 100 + text.length, completion_tokens: Math.ceil(text.length / 2) },
      });
    });
    return;
  }
  send(404, { error: 'not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-llm] listening on http://127.0.0.1:${PORT}/v1  (key=${API_KEY}${FLAKY_ONCE ? ', flaky-once' : ''})`);
});
