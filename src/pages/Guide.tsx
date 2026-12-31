import { useState } from 'react';
import { api } from '../lib/api';
import { useApp } from '../lib/app-context';
import { navigate } from '../lib/router';
import { Icon, type IconName } from '../components/Icons';
import { Button, useToast } from '../components/ui';
import { LegalModal } from '../components/LegalModal';

const STEPS: { n: string; icon: IconName; title: string; desc: string }[] = [
  { n: '1', icon: 'plus', title: '新建任务', desc: '先选报告是哪个平台出的（知网或维普），再选怎么改。两个选项下面都有大白话说明，拿不准就看推荐。' },
  { n: '2', icon: 'upload', title: '放入论文和报告', desc: '把排好版的 Word 论文和平台导出的检测报告拖进来。应用会自动找出被标红的段落给你确认，没标红的一律不动。' },
  { n: '3', icon: 'sparkles', title: '等它改写并自查', desc: '大模型逐段重写，每写完一批，校验程序都会检查数字、引用、术语和平台禁忌；不合格自动打回重改。' },
  { n: '4', icon: 'download', title: '拿到改好的 Word', desc: '单项模式直接下载成品；影分身模式把测试稿送检，回传报告后再回来拖进去，自动挑出过关的那一版。' },
];

const FAQ: { q: string; a: string }[] = [
  {
    q: '为什么解析完提示「没有标红段落」？',
    a: '多半是报告和论文对不上：比如报告是维普的却选了知网，或者论文改过版本而报告是旧的。核对后用同一个任务点「重新解析」即可。如果报告里确实没有标红，那就不需要改。',
  },
  {
    q: '改写失败了怎么办？',
    a: '任务页顶部会用红字写明原因，最常见的是：没填 API Key、模型名写错、账户余额不足、网络超时。按提示处理后来到任务页点「重试失败段落」，已经通过的段落不会重复消耗。',
  },
  {
    q: '选哪个大模型比较好？',
    a: '默认推荐 DeepSeek，中文改写稳定、价格低。用别的服务也行，只要兼容 OpenAI 接口：在「设置 → 模型服务」里选服务商、填 Key、选模型，点「测试连接」显示成功即可。',
  },
  {
    q: '改完会不会把排版弄乱？',
    a: '不会。程序只替换被标红段落的文字，字体、字号、行距、图表、页眉页脚和 [1] 这种引用角标都会保留。写回后建议自己快速翻一遍确认。',
  },
  {
    q: '影分身为什么还要「送检后再收割」？',
    a: '影分身会给每段写 10 种不同版本并一起送检。拿到新报告后拖回任务，程序逐段比较哪一版完全没被标红，留下它、删掉其余 9 版，并清除标黄和批注，得到干净终稿。',
  },
  {
    q: '我的论文会被传到网上吗？',
    a: '不会存在我们这里：论文、报告和成品都只保存在你电脑的文件夹里。只有改写那一步，需要改的段落会发送到你在设置里填写的模型服务商（比如 DeepSeek）。',
  },
  {
    q: '用这个要花钱吗？',
    a: '软件本身对个人和团体内部使用免费（注意：这是专有免费许可，不是开源协议；禁止出售、收费分发和修改软件）。你另需承担的是大模型接口费与平台送检费。影分身一次写 10 版，模型消耗约为单项的 10 倍，所以建议先单项、只对顽固段落用影分身。',
  },
  {
    q: 'macOS 或 Linux 能用吗？',
    a: '能。三个系统（Windows、macOS、Linux）都提供了打包好的安装目录，界面和操作方式一致；需要本机装有 Python 3 和一个可用的模型接口。',
  },
];

const GLOSSARY: { term: string; plain: string }[] = [
  { term: '标红段落', plain: '检测报告里被标成红色的段落，代表平台觉得「最像 AI 写的」，是这次要重点改的对象。' },
  { term: '标橙段落', plain: '橙色段落代表「有点像 AI」，没那么严重。默认不改，可以在创建任务时勾选一起改。' },
  { term: '标黄与批注', plain: '影分身模式里，10 个候选版本会用黄色底纹标出来，并在 Word 里附一条批注写明是第几版。收割时会自动清除。' },
  { term: '极致单项', plain: '每段只写一版最稳的改法，直接替换原文。快、便宜，适合大多数人先用它。' },
  { term: '极致影分身（十保一）', plain: '每段同时写 10 种完全不同的表达，10 个里只要有一个没被平台标红就算过，所以叫「十保一」。' },
  { term: '十保一收割', plain: '把送检后拿到的报告拖回任务，程序逐段找出没被标红的那个版本留下、删掉其余版本，并清掉标黄和批注。' },
  { term: '分块', plain: '把要改的段落分成几批交给大模型。一批叫一块。分得越多越快，但每块内容变少；默认 6 块适合大多数人。' },
  { term: '自动拆卷', plain: '影分身会让字数变成原来的好几倍，超过设定字数时自动拆成几个 Word 文件，避免检测平台限制单次上传字数。' },
  { term: '校验与打回重改', plain: '每批改写先由程序检查：数字、百分比、引用编号、专业名词不能改错，不能用平台讨厌的词，版本之间不能太像。不合格就把问题告诉大模型让它重写。' },
  { term: '回传报告', plain: '影分身测试稿送检后，从知网或维普下载回来的那份新报告。把它拖进任务右侧即可收割。' },
  { term: '模型服务商 / API Key', plain: '提供 AI 改写的公司（如 DeepSeek）和它的访问密钥。Key 相当于你的密码，只在设置里填一次，保存在本机。' },
  { term: '温度', plain: '控制大模型「发挥」的幅度：调高写法更多样，调低更保守稳定。默认 0.7，一般不用改。' },
  { term: 'Token', plain: '大模型计费和限长用的单位，中文里大约 1 个字算 1 个 token。不会影响你操作，保持默认即可。' },
  { term: '检测报告（.zip / .pdf / .html）', plain: '从知网或维普下载的那份报告文件。压缩包（.zip）最准，PDF 和网页也行；请和论文用同一版本对应的报告。' },
];

export function GuidePage() {
  const { openGuide } = useApp();
  const toast = useToast();
  const [legalOpen, setLegalOpen] = useState(false);
  return (
    <div className="page page-enter">
      <div className="page-head">
        <div>
          <h1>使用指南</h1>
          <div className="sub">第一次用？花两分钟看完这一页，就知道每一步在干什么。遇到不懂的词，往下翻有名词解释。</div>
        </div>
        <div className="page-head-actions">
          <Button variant="secondary" icon="help" onClick={openGuide}>
            重看新手指引
          </Button>
        </div>
      </div>

      <section className="guide-page-section">
        <h2 className="gp-h2">整个流程，四步就完了</h2>
        <div className="gp-steps">
          {STEPS.map((s) => (
            <div className="card gp-step" key={s.n}>
              <div className="gp-step-top">
                <span className="gp-step-n">{s.n}</span>
                <div className="gp-step-icon">
                  <Icon name={s.icon} size={18} />
                </div>
              </div>
              <div className="gp-step-title">{s.title}</div>
              <div className="gp-step-desc">{s.desc}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="guide-page-section">
        <h2 className="gp-h2">两种改法怎么选</h2>
        <div className="card gp-compare">
          <div className="gp-compare-row gp-compare-head">
            <span />
            <span>极致单项修改</span>
            <span>极致影分身（十保一）</span>
          </div>
          {[
            ['每段改几个版本', '1 个（最稳的那版）', '10 个不同写法'],
            ['怎么送检', '改完直接替换原文，拿去复检', '10 版一起标黄放进 Word，整份送检'],
            ['适合什么情况', '第一次改、时间紧、字数或预算有限', '改了一轮还被标红、摘要和结论等硬骨头'],
            ['费用与字数', '和原稿差不多，最省', '字数约为 10 倍，大模型消耗也更高'],
          ].map((row) => (
            <div className="gp-compare-row" key={row[0]}>
              <span className="gp-compare-k">{row[0]}</span>
              <span>{row[1]}</span>
              <span>{row[2]}</span>
            </div>
          ))}
          <div className="gp-compare-tip">
            <Icon name="lightbulb" size={16} />
            <span>拿不准就先用「极致单项」跑一遍；还剩几段没过，再新建一个影分身任务只针对标红的段落。</span>
          </div>
        </div>
      </section>

      <section className="guide-page-section">
        <h2 className="gp-h2">名词解释（看不懂的词来这里查）</h2>
        <dl className="card gp-glossary">
          {GLOSSARY.map((g) => (
            <div className="gp-term" key={g.term}>
              <dt>{g.term}</dt>
              <dd>{g.plain}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="guide-page-section">
        <h2 className="gp-h2">常见问题</h2>
        <div className="card gp-faq">
          {FAQ.map((f) => (
            <details key={f.q}>
              <summary>
                <span>{f.q}</span>
                <Icon name="chevronDown" size={16} />
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="guide-page-section">
        <h2 className="gp-h2">许可、版权与免责声明</h2>
        <div className="card" style={{ padding: '18px 20px', display: 'grid', gap: 10, fontSize: 13, lineHeight: 1.65, color: 'var(--text-2)' }}>
          <div><strong style={{ color: 'var(--text)' }}>著作权人：</strong>prototype-wwzh（© 2026，保留所有权利）。唯一官方仓库与下载渠道为 GitHub 上的 prototype-wwzh/aigckiller-desktop。</div>
          <div><strong style={{ color: 'var(--text)' }}>免费范围：</strong>个人与团体（含公司、学校、科研单位）内部使用免费。本软件是「专有免费软件许可」，不是 OSI 开源协议。</div>
          <div><strong style={{ color: 'var(--text)' }}>禁止红线：</strong>禁止出售、转售本软件，禁止收会员费/群费/提取码费/赞助解锁/安装费等变相收费；禁止修改代码或界面、改壳换皮、二次打包或去除版权署名。违反即自动终止授权。</div>
          <div><strong style={{ color: 'var(--text)' }}>允许转发：</strong>官方原版压缩包可以原封不动地免费转发，但必须带上包内全部许可与版权文件、不增删任何文件，并注明官方来源。</div>
          <div><strong style={{ color: 'var(--text)' }}>上游与商标说明：</strong>规则库与四个脚本来自上游 MIT 开源项目 FuChuanPro/AIGCkiller（已原样保留许可）。本软件与知网、维普、DeepSeek 等无任何官方合作或背书关系。</div>
          <div><strong style={{ color: 'var(--text)' }}>免责与合规：</strong>本软件按现状免费提供，不保证任何平台的 AI 检测分数或通过率；请自行备份原稿、核对改写内容，并遵守学校或期刊的学术规范。在法律允许范围内作者不承担使用损失赔偿责任（法定不可免责情形除外）。</div>
          <div className="row" style={{ marginTop: 4, flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" icon="fileText" onClick={() => setLegalOpen(true)}>
              查看许可与版权全文
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon="download"
              onClick={() => void api.app.openOfficial('releases').catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'))}
            >
              官方 Releases 下载页
            </Button>
          </div>
        </div>
      </section>

      <LegalModal open={legalOpen} onClose={() => setLegalOpen(false)} />
      <div className="gp-footer">
        <span>已经准备好了？</span>
        <Button variant="primary" icon="plus" onClick={() => navigate('/new')}>
          新建第一个任务
        </Button>
      </div>
    </div>
  );
}
