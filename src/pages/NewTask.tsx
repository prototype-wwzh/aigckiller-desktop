import { useMemo, useState } from 'react';
import type { Platform, RewriteMode } from '../../shared/types';
import { api } from '../lib/api';
import { useApp } from '../lib/app-context';
import { navigate } from '../lib/router';
import { DropZone } from '../components/DropZone';
import { Icon } from '../components/Icons';
import { Banner, Button, Field, InfoTip, Switch, useToast } from '../components/ui';

const PLATFORMS: { key: Platform; name: string; system: string; tags: string[]; note: string }[] = [
  { key: 'cnki', name: '中国知网', system: '知网 AIGC 检测报告 · 本科 / 硕博 / 期刊版', tags: ['知网报告专用', '可以拆成小问句'], note: '报告是知网出的就选它。知网允许把一条条制度拆成几个小问题来写。' },
  { key: 'cqvip', name: '维普论文检测', system: '维普 AIGC 检测报告 · 大学生版 / 期刊版', tags: ['维普报告专用', '不用问号和破折号'], note: '报告是维普出的就选它。维普喜欢短句，不能用问号、破折号，也尽量别用冒号。' },
];

const MODES: { key: RewriteMode; name: string; tag: string; desc: string; points: string[] }[] = [
  { key: 'single', name: '极致单项修改', tag: '新手推荐', desc: '每段只改一版：直接给一个最稳的写法替换原文，字数和原稿差不多。', points: ['最快、最省，适合第一次送检前用', '只剩几段标红时也用它收尾'] },
  { key: 'clone10', name: '极致影分身（十保一）', tag: '难改段落专用', desc: '每段给 10 种不同写法，标黄放进 Word 一起送检；回传报告后自动留下没被标红的那版。', points: ['适合改了一轮还被标红的硬骨头', '送检字数和大模型消耗约为 10 倍'] },
];

export function NewTaskPage() {
  const { settings, updateSettings } = useApp();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const [platform, setPlatform] = useState<Platform>('cnki');
  const [mode, setMode] = useState<RewriteMode>('single');
  const [includeMedium, setIncludeMedium] = useState(false);
  const [chunks, setChunks] = useState(6);
  const [splitMax, setSplitMax] = useState(95000);
  const [advanced, setAdvanced] = useState(false);
  const [paperPath, setPaperPath] = useState<string | null>(null);
  const [reportPath, setReportPath] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const splitEnabled = settings?.splitEnabled ?? true;
  const llmReady = !!(settings?.llm.apiKey && settings?.llm.model);

  const defaultTitle = useMemo(() => {
    if (!paperPath) return '';
    const base = paperPath.replace(/\\/g, '/').split('/').pop() || '';
    return base.replace(/\.docx$/i, '');
  }, [paperPath]);

  const platformMeta = PLATFORMS.find((p) => p.key === platform)!;

  const start = async () => {
    if (!paperPath) {
      toast('请先放入论文原稿（.docx）', 'warn');
      return;
    }
    if (!reportPath) {
      toast('请先放入检测报告（.zip / .html / .pdf）', 'warn');
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    try {
      const task = await api.tasks.create({
        platform,
        mode,
        includeMedium,
        chunkCount: chunks,
        splitMaxChars: mode === 'clone10' && splitEnabled ? splitMax : 0,
        title: title.trim() || undefined,
        paperPath,
        reportPath,
      });
      toast('任务已创建，正在解析报告…', 'success');
      navigate(`/tasks/${task.id}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page page-enter">
      <div className="page-head">
        <div>
          <h1>新建任务</h1>
          <div className="sub">跟着两步走：先选报告来自哪个平台、用哪种改法，再放入论文和报告。每个选项下面都写了大白话说明，拿不准就按推荐来。</div>
        </div>
      </div>

      <div className="wizard-steps">
        <button type="button" className={`wstep ${step === 1 ? 'on' : 'done'}`} onClick={() => setStep(1)}>
          <span className="wnum">{step > 1 ? <Icon name="check" size={13} stroke={2.6} /> : '1'}</span>
          选平台和改法
        </button>
        <div className={`wline ${step === 2 ? 'done' : ''}`} />
        <button type="button" className={`wstep ${step === 2 ? 'on' : ''}`} onClick={() => paperPath && reportPath && setStep(2)}>
          <span className="wnum">2</span>
          放入论文和报告
        </button>
      </div>

      {step === 1 ? (
        <div className="wizard-body">
          <section className="wizard-section">
            <div className="ws-head">
              <h2>你的检测报告是哪个平台出的？</h2>
              <p>两家的「喜好」不一样，所以报告是谁出的就选谁；选错就白改了。分不清就看报告封面或页眉上的名字。</p>
            </div>
            <div className="option-grid two">
              {PLATFORMS.map((p) => (
                <button key={p.key} type="button" className={`option-card ${platform === p.key ? 'on' : ''}`} onClick={() => setPlatform(p.key)} aria-pressed={platform === p.key}>
                  <div className="option-top">
                    <div className={`option-badge ${p.key}`}>{p.key === 'cnki' ? '知' : '维'}</div>
                    <div className="option-title-wrap">
                      <div className="option-title">{p.name}</div>
                      <div className="option-sub">{p.system}</div>
                    </div>
                    <span className="radio">{platform === p.key ? <Icon name="check" size={12} stroke={3} /> : null}</span>
                  </div>
                  <div className="option-tags">
                    {p.tags.map((t) => (
                      <span className="mini-tag" key={t}>
                        {t}
                      </span>
                    ))}
                  </div>
                  <div className="option-note">{p.note}</div>
                </button>
              ))}
            </div>
          </section>

          <section className="wizard-section">
            <div className="ws-head">
              <h2>想怎么改？</h2>
              <p>第一次改、想省事省钱，选「极致单项」；想一次多试几种写法、专攻难改的段落，选「极致影分身」。拿不准就先选单项，之后还能重新来。</p>
            </div>
            <div className="option-grid two">
              {MODES.map((m) => (
                <button key={m.key} type="button" className={`option-card ${mode === m.key ? 'on' : ''}`} onClick={() => setMode(m.key)} aria-pressed={mode === m.key}>
                  <div className="option-top">
                    <div className={`option-badge mode ${m.key}`}>
                      <Icon name={m.key === 'single' ? 'wand' : 'layers'} size={18} />
                    </div>
                    <div className="option-title-wrap">
                      <div className="option-title">
                        {m.name}
                        <span className="mini-tag accent">{m.tag}</span>
                      </div>
                      <div className="option-sub">{m.desc}</div>
                    </div>
                    <span className="radio">{mode === m.key ? <Icon name="check" size={12} stroke={3} /> : null}</span>
                  </div>
                  <ul className="option-points">
                    {m.points.map((pt) => (
                      <li key={pt}>
                        <Icon name="check" size={13} stroke={2.2} />
                        {pt}
                      </li>
                    ))}
                  </ul>
                </button>
              ))}
            </div>
          </section>

          <section className="card adv-card">
            <button type="button" className="adv-toggle" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced}>
              <span className="adv-title">高级选项（一般不用改）</span>
              <span className="adv-summary">
                分 {chunks} 批来改 · {includeMedium ? '标红和标橙一起改' : '只改标红段落'}
                {mode === 'clone10' && splitEnabled && splitMax > 0 ? ` · 太长时超过 ${splitMax.toLocaleString()} 字自动分卷` : ''}
              </span>
              <Icon name={advanced ? 'chevronDown' : 'chevronRight'} size={16} />
            </button>
            {advanced ? (
              <div className="adv-body">
                <Field label={<span className="row" style={{ gap: 4 }}>一次改几批 <InfoTip text="把要改的段落分成几批交给大模型，一批叫一块。批数越多速度越快；默认 6 批适合大多数人。" /></span>} hint="把要改的段落分成几批交给大模型，一批叫一块。批数越多速度越快；默认 6 批适合大多数人。">
                  <select className="select" value={chunks} onChange={(e) => setChunks(Number(e.target.value))}>
                    {[2, 3, 4, 6, 8, 10, 12].map((n) => (
                      <option key={n} value={n}>
                        {n} 批
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={<span className="row" style={{ gap: 4 }}>顺手把标橙段落也改了 <InfoTip text="检测报告里被标成橙色的段落，代表平台觉得「有点像 AI」，但没标红那么严重。想一起改就打开；读完报告后还能再决定。" /></span>} hint="报告里橙色的段落表示「有点像 AI」，没标红那么严重。想一起改就打开；读完报告后还能再决定。">
                  <div className="switch-row">
                    <Switch checked={includeMedium} onChange={setIncludeMedium} label="同时处理标橙段落" />
                    <span>{includeMedium ? '标红、标橙一起改' : '只改标红段落'}</span>
                  </div>
                </Field>
                <Field label="太长时自动分卷" hint="影分身会让字数变成原来的好几倍，超过设定的字数会自动拆成几个 Word 文件，免得检测平台传不上去。">
                  <div className="adv-inline">
                    <Switch
                      checked={splitEnabled}
                      disabled={mode !== 'clone10'}
                      onChange={(v) => void updateSettings({ splitEnabled: v })}
                      label="自动拆卷"
                    />
                    <input
                      className="input mono"
                      type="number"
                      min={20000}
                      max={200000}
                      step={1000}
                      disabled={mode !== 'clone10' || !splitEnabled}
                      value={splitMax}
                      onChange={(e) => setSplitMax(Math.max(20000, Math.min(200000, Number(e.target.value) || 95000)))}
                    />
                    <span className="adv-unit">字 / 份</span>
                  </div>
                </Field>
              </div>
            ) : null}
          </section>

          <div className="wizard-foot">
            <div className="wizard-recap">
              已选：<strong>{platformMeta.name}</strong> · <strong>{MODES.find((m) => m.key === mode)!.name}</strong>
            </div>
            <Button variant="primary" size="lg" icon="arrowRight" iconSize={16} onClick={() => setStep(2)}>
              下一步：放入论文和报告
            </Button>
          </div>
        </div>
      ) : (
        <div className="wizard-body">
          {!llmReady ? (
            <Banner tone="warn" icon="alert">
              <strong>还没填大模型接口。</strong>可以先创建任务、把报告读出来看看；真正开始改写前，需要去{' '}
              <button type="button" className="link-btn" onClick={() => navigate('/settings')}>
                设置 → 模型服务
              </button>{' '}
              填上 API 地址、API Key 和模型名称（推荐 DeepSeek）。
            </Banner>
          ) : null}

          <section className="wizard-section">
            <div className="ws-head">
              <h2>论文原稿（Word 文档）</h2>
              <p>用已经排好版的 Word 原稿（.docx）。只有被标红的段落会被换掉，字体、行距、图表、页眉页脚和 [1] 这种引用角标都原样保留。</p>
            </div>
            <DropZone kind="paper" value={paperPath} onChange={setPaperPath} title="把 Word 论文原稿拖到这里，或点击选择" hint="只支持 .docx；旧版 .doc 先在 Word 或 WPS 里另存为 .docx" icon="fileText" />
          </section>

          <section className="wizard-section">
            <div className="ws-head">
              <h2>{platformMeta.name} 检测报告</h2>
              <p>把从检测平台直接下载的报告放进来。压缩包（.zip）最准，其次是 PDF 和网页（.html）；请确认它就是「{platformMeta.name}」出的，别和另一家混用。</p>
            </div>
            <DropZone
              kind="report"
              value={reportPath}
              onChange={setReportPath}
              title="把检测报告拖到这里，或点击选择"
              hint={`支持 .zip / .html / .pdf；请确认报告是「${platformMeta.name}」出的`}
              icon="upload"
            />
          </section>

          <section className="wizard-section">
            <div className="ws-head">
              <h2>给这个任务起个名字</h2>
              <p>只是方便你自己认，也会用作导出文件名；不填就直接用论文的文件名。</p>
            </div>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={defaultTitle || '例如：数字化转型对企业绩效的影响'} maxLength={80} />
          </section>

          <div className="wizard-recap card">
            <div className="recap-row">
              <span className="recap-k">所选方案</span>
              <span className="recap-v">
                {platformMeta.name} · {MODES.find((m) => m.key === mode)!.name}
              </span>
            </div>
            <div className="recap-row">
              <span className="recap-k">要改哪些</span>
              <span className="recap-v">{includeMedium ? '标红段落 + 标橙段落' : '只改标红段落'}</span>
            </div>
            <div className="recap-row">
              <span className="recap-k">怎么改</span>
              <span className="recap-v">
                分 {chunks} 批交给 AI
                {mode === 'clone10' && splitEnabled && splitMax > 0 ? ` · 超过 ${splitMax.toLocaleString()} 字自动分卷` : ''}
              </span>
            </div>
          </div>

          <div className="wizard-foot">
            <Button variant="ghost" icon="arrowLeft" onClick={() => setStep(1)}>
              上一步
            </Button>
            <div className="spacer" />
            <Button variant="primary" size="lg" icon="sparkles" loading={submitting} onClick={() => void start()}>
              开始：读报告、找出要改的段落
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
