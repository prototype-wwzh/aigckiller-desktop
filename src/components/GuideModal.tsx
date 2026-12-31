import { useEffect, useState } from 'react';
import { useApp } from '../lib/app-context';
import { navigate } from '../lib/router';
import { Icon, LogoMark, type IconName } from './Icons';
import { Button, Modal } from './ui';

interface SlideDef {
  key: string;
  eyebrow: string;
}

const SLIDES: SlideDef[] = [
  { key: 'hello', eyebrow: '它是干什么的' },
  { key: 'prepare', eyebrow: '开始前准备两样东西' },
  { key: 'modes', eyebrow: '两种改法怎么选' },
  { key: 'safe', eyebrow: '用之前，放心三件事' },
];

const FLOW: { icon: IconName; title: string; desc: string }[] = [
  { icon: 'fileText', title: '放入材料', desc: '排好版的 Word 论文 + 平台导出的检测报告' },
  { icon: 'search', title: '挑出要改的段落', desc: '只找报告里被标红的段落，其余原文不动' },
  { icon: 'sparkles', title: '改写并自查', desc: '按知网或维普的喜好重写，再逐项核对数字和引用' },
  { icon: 'download', title: '写回 Word', desc: '排版不变；影分身还能送检后自动挑过关版本' },
];

export function GuideModal() {
  const { guideOpen, closeGuide, settings, python } = useApp();
  const [step, setStep] = useState(0);

  // 每次打开都从第一页开始
  useEffect(() => {
    if (guideOpen) setStep(0);
  }, [guideOpen]);

  if (!guideOpen) return null;

  const total = SLIDES.length;
  const cur = SLIDES[step];
  const pyOk = !!python?.ok && python.missing.length === 0;
  const pyPartial = !!python?.ok && python.missing.length > 0;
  const llmReady = !!(settings?.llm.apiKey && settings?.llm.model);
  const last = step === total - 1;

  const goSettings = () => {
    closeGuide(true);
    navigate('/settings');
  };

  return (
    <Modal open={guideOpen} onClose={() => closeGuide(true)} width={640}>
      <div className="guide">
        <div className="guide-top">
          <span className="guide-counter">
            新手指引 · 第 {step + 1} / {total} 页
          </span>
          <button type="button" className="guide-close" aria-label="关闭新手指引" title="关闭" onClick={() => closeGuide(true)}>
            <Icon name="x" size={16} />
          </button>
        </div>

        <div className="guide-eyebrow">{cur.eyebrow}</div>

        {cur.key === 'hello' ? (
          <div className="guide-slide">
            <div className="guide-hello">
              <LogoMark size={46} />
              <div>
                <h2>欢迎使用 AIGCkiller</h2>
                <p className="guide-lead">
                  一句话：检测报告说哪几段「像 AI 写的」，它就帮你把那几段换一种更自然的写法，再原样写回你的 Word 论文。
                </p>
              </div>
            </div>
            <div className="guide-flow">
              {FLOW.map((f, i) => (
                <div className="guide-flow-item" key={f.title}>
                  <div className="guide-flow-icon">
                    <Icon name={f.icon} size={18} />
                  </div>
                  <div className="guide-flow-text">
                    <div className="guide-flow-title">
                      <span className="guide-num">{i + 1}</span>
                      {f.title}
                    </div>
                    <div className="guide-flow-desc">{f.desc}</div>
                  </div>
                </div>
              ))}
            </div>
            <p className="guide-note">
              不用记步骤，后面几页用大白话告诉你开始前要准备什么、两种改法怎么选。想看完整说明，侧栏随时有「使用指南」。
            </p>
          </div>
        ) : null}

        {cur.key === 'prepare' ? (
          <div className="guide-slide">
            <h2>先检查这两样，缺哪个补哪个</h2>
            <p className="guide-lead">都准备好了才能正式改写；现在没配好也能先点「开始使用」进去逛逛。</p>
            <div className="guide-checks">
              <div className="guide-check">
                <div className={`guide-check-icon ${pyOk ? 'ok' : 'warn'}`}>
                  <Icon name="cpu" size={20} />
                </div>
                <div className="guide-check-main">
                  <div className="guide-check-title">
                    运行环境（Python）
                    <span className={`guide-status ${pyOk ? 'ok' : 'warn'}`}>
                      <Icon name={pyOk ? 'checkCircle' : 'alertCircle'} size={13} />
                      {pyOk ? `已就绪 · Python ${python?.version}` : pyPartial ? `还差 ${python?.missing.length} 个工具包` : '还没找到 Python'}
                    </span>
                  </div>
                  <div className="guide-check-desc">它负责打开 Word、读懂检测报告、把改好的内容写回去。电脑上要有 Python 3 和 4 个小工具包，在设置里点一下就能自动装。</div>
                </div>
                {!pyOk ? (
                  <Button variant="secondary" size="sm" onClick={goSettings}>
                    去设置
                  </Button>
                ) : null}
              </div>
              <div className="guide-check">
                <div className={`guide-check-icon ${llmReady ? 'ok' : 'warn'}`}>
                  <Icon name="sparkles" size={20} />
                </div>
                <div className="guide-check-main">
                  <div className="guide-check-title">
                    大模型接口
                    <span className={`guide-status ${llmReady ? 'ok' : 'warn'}`}>
                      <Icon name={llmReady ? 'checkCircle' : 'alertCircle'} size={13} />
                      {llmReady ? `已就绪 · ${settings?.llm.model}` : '还没填写'}
                    </span>
                  </div>
                  <div className="guide-check-desc">真正的改写由大模型完成，比如 DeepSeek。在设置里选服务商、填上你自己的 API Key 就能用；Key 只保存在这台电脑。</div>
                </div>
                {!llmReady ? (
                  <Button variant="secondary" size="sm" onClick={goSettings}>
                    去填写
                  </Button>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        {cur.key === 'modes' ? (
          <div className="guide-slide">
            <h2>两种改法，按需选一个</h2>
            <p className="guide-lead">区别只在「每段改几个版本」。新建任务时随时能选，下面用大白话说清楚：</p>
            <div className="guide-modes">
              <div className="guide-mode single">
                <div className="guide-mode-head">
                  <span className="badge badge-accent">新手推荐</span>
                  <h3>极致单项修改</h3>
                  <p>每段只改一版：直接给一个最稳的写法，把原文替换掉。</p>
                </div>
                <ul>
                  <li>速度快、字数基本不变，费用也更省</li>
                  <li>适合第一次送检前，或只剩零星几段标红</li>
                </ul>
              </div>
              <div className="guide-mode clone">
                <div className="guide-mode-head">
                  <span className="badge badge-violet">难改段落专用</span>
                  <h3>极致影分身（十保一）</h3>
                  <p>每段一次给 10 种不同写法（标黄放进 Word），整份送检后自动留下没被标红的那版。</p>
                </div>
                <ul>
                  <li>适合改过一轮仍被标红的结论、摘要等段落</li>
                  <li>代价：送检字数和大模型费用约为 10 倍</li>
                </ul>
              </div>
            </div>
            <p className="guide-note">拿不准就先选「极致单项」；如果还有几段没过，再对那几段用「极致影分身」。</p>
          </div>
        ) : null}

        {cur.key === 'safe' ? (
          <div className="guide-slide">
            <h2>可以放心的三件事</h2>
            <div className="guide-safety">
              <div className="guide-safe-row">
                <div className="guide-safe-icon">
                  <Icon name="fileText" size={18} />
                </div>
                <div>
                  <div className="guide-safe-title">只改该改的段落</div>
                  <div className="guide-safe-desc">没被标红的段落一个字不动；字体、行距、图表、页眉页脚和 [1] 这种引用角标都原样保留。</div>
                </div>
              </div>
              <div className="guide-safe-row">
                <div className="guide-safe-icon">
                  <Icon name="shield" size={18} />
                </div>
                <div>
                  <div className="guide-safe-title">改完有程序逐项检查</div>
                  <div className="guide-safe-desc">数字、百分比、引用编号、专业名词有没有改错，有没有用平台讨厌的词，都会有校验脚本核对，不合格自动打回重改。</div>
                </div>
              </div>
              <div className="guide-safe-row">
                <div className="guide-safe-icon">
                  <Icon name="folder" size={18} />
                </div>
                <div>
                  <div className="guide-safe-title">文件只存在你的电脑里</div>
                  <div className="guide-safe-desc">论文、报告和改好的 Word 都保存在本机；只有改写时，需要改的段落会发给你在设置里填的模型服务，不经过我们。</div>
                </div>
              </div>
            </div>
            <p className="guide-note">以后想再看：左下角「新手指引」或侧栏「使用指南」都能随时打开。</p>
            <p className="guide-note" style={{ marginTop: 10, fontSize: 12 }}>
              许可与免责：个人与团体内部使用免费（非开源许可）；禁止出售、变相收费和修改软件，允许附带许可原样免费转发。软件按现状提供，不保证检测分数与使用结果；完整条款见「使用指南 → 许可、版权与免责声明」或安装包内 AIGCkiller-LICENSE.txt。
            </p>
          </div>
        ) : null}

        <div className="guide-foot">
          <div className="guide-dots" aria-hidden="true">
            {SLIDES.map((s, i) => (
              <button key={s.key} type="button" tabIndex={-1} className={`guide-dot ${i === step ? 'on' : ''}`} onClick={() => setStep(i)} />
            ))}
          </div>
          <div className="spacer" />
          {step > 0 ? (
            <Button variant="ghost" icon="arrowLeft" onClick={() => setStep((v) => v - 1)}>
              上一页
            </Button>
          ) : null}
          {!last ? (
            <Button variant="primary" icon="arrowRight" onClick={() => setStep((v) => v + 1)}>
              下一步
            </Button>
          ) : (
            <Button variant="primary" icon="check" onClick={() => closeGuide(true)}>
              开始使用
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
