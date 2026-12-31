import { useApp } from '../lib/app-context';
import { greeting } from '../lib/format';
import { navigate } from '../lib/router';
import { TaskRow } from '../components/TaskRow';
import { Icon } from '../components/Icons';
import { Button, EmptyState } from '../components/ui';

const FLOW = [
  { icon: 'fileText', title: '读报告', desc: '只挑出被标红的段落' },
  { icon: 'sparkles', title: '改写并自查', desc: '按知网或维普的喜好重写' },
  { icon: 'download', title: '写回 Word', desc: '排版、引用角标都不动' },
  { icon: 'scissors', title: '送检后挑最好的', desc: '10 个写法里选没被标红的' },
] as const;

function todayLine(): string {
  const d = new Date();
  const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${week}`;
}

export function HomePage() {
  const { tasks, settings, python, openGuide } = useApp();
  const recent = tasks.slice(0, 5);

  const pyOk = !!python?.ok && python.missing.length === 0;
  const pyText = !python ? '正在检测…' : !python.ok ? '还没找到 Python' : python.missing.length ? `已找到 Python，还差 ${python.missing.length} 个工具包` : `Python ${python.version} · 已就绪`;
  const llmReady = !!(settings?.llm.apiKey && settings?.llm.model);
  const llmText = llmReady ? `${settings?.llm.model} · 已就绪` : '还没填写 API Key 和模型';

  const rewritten = tasks.reduce((n, t) => n + (t.doneParas || 0), 0);
  const harvested = tasks.reduce((n, t) => n + (t.cleared || 0), 0);

  return (
    <div className="page page-enter">
      <section className="home-hero">
        <div className="home-date">{todayLine()}</div>
        <h1 className="home-greet">{greeting()}</h1>
        <p className="home-sub">把重复的改写交给它，判断和取舍留给自己。</p>
      </section>

      <section className="card home-cta">
        <div className="home-cta-main">
          <div className="eyebrow">三步搞定</div>
          <h2>从检测报告，到改好的 Word</h2>
          <p>
            把排好版的论文和知网 / 维普的检测报告交给它：它会找出报告里被标红的段落，按照对应平台喜欢的写法重写一遍，逐项核对数字、引用没被改错，再原样写回你的 Word 原稿。没被标红的段落，一个字都不会动。
          </p>
          <div className="home-actions">
            <Button variant="primary" size="lg" icon="plus" iconSize={17} onClick={() => navigate('/new')}>
              新建改写任务
            </Button>
            <Button variant="secondary" size="lg" icon="lightbulb" iconSize={16} onClick={openGuide}>
              第一次用？看新手指引
            </Button>
          </div>
        </div>
        <div className="flow">
          {FLOW.map((f, i) => (
            <div className="flow-step" key={f.title}>
              <div className="flow-icon">
                <Icon name={f.icon} size={17} />
              </div>
              <div className="flow-text">
                <div className="flow-title">{f.title}</div>
                <div className="flow-desc">{f.desc}</div>
              </div>
              {i < FLOW.length - 1 ? <Icon name="chevronRight" size={15} className="flow-arrow" /> : null}
            </div>
          ))}
        </div>
      </section>

      <div className="home-grid">
        <section className="card env-card">
          <div className="card-head">
            <div>
              <div className="card-title">开工前的两样准备</div>
              <div className="card-sub">都只装在本机，论文和报告不会存到别处</div>
            </div>
          </div>
          <div className="env-list">
            <div className="env-item">
              <div className={`env-ico ${pyOk ? 'ok' : 'warn'}`}>
                <Icon name="cpu" size={17} />
              </div>
              <div className="env-info">
                <div className="env-name">运行环境 · 负责读写 Word、读报告</div>
                <div className="env-val truncate" title={pyText}>
                  {pyText}
                </div>
              </div>
              {pyOk ? (
                <span className="env-check">
                  <Icon name="checkCircle" size={17} />
                </span>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => navigate('/settings')}>
                  去配置
                </Button>
              )}
            </div>
            <div className="env-item">
              <div className={`env-ico ${llmReady ? 'ok' : 'warn'}`}>
                <Icon name="sparkles" size={17} />
              </div>
              <div className="env-info">
                <div className="env-name">大模型接口 · 负责把段落重写一遍</div>
                <div className="env-val truncate" title={llmText}>
                  {llmText}
                </div>
              </div>
              {llmReady ? (
                <span className="env-check">
                  <Icon name="checkCircle" size={17} />
                </span>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => navigate('/settings')}>
                  去配置
                </Button>
              )}
            </div>
          </div>
        </section>

        <section className="card stat-card">
          <div className="stat">
            <div className="stat-num">{tasks.length}</div>
            <div className="stat-label">建过的任务</div>
          </div>
          <div className="stat-divider" />
          <div className="stat">
            <div className="stat-num">{rewritten}</div>
            <div className="stat-label">改好的段落</div>
          </div>
          <div className="stat-divider" />
          <div className="stat">
            <div className="stat-num">{harvested}</div>
            <div className="stat-label">送检后通过的段落</div>
          </div>
        </section>
      </div>

      <section className="home-recent">
        <div className="section-head">
          <h2>最近任务</h2>
          {tasks.length > 0 ? (
            <button type="button" className="link-btn" onClick={() => navigate('/tasks')}>
              查看全部 {tasks.length} 个任务 →
            </button>
          ) : null}
        </div>
        {recent.length > 0 ? (
          <div className="card task-list">
            {recent.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </div>
        ) : (
          <div className="card">
            <EmptyState
              icon="fileText"
              title="还没有任务，先看看要准备什么"
              desc="准备两样东西就行：排好版的 Word 论文（.docx），和知网或维普导出的 AIGC 检测报告。不太清楚的话，先看一分钟新手指引。"
              action={
                <div className="row" style={{ gap: 8 }}>
                  <Button variant="secondary" icon="lightbulb" onClick={openGuide}>
                    看新手指引
                  </Button>
                  <Button variant="primary" icon="plus" onClick={() => navigate('/new')}>
                    新建第一个任务
                  </Button>
                </div>
              }
            />
          </div>
        )}
      </section>
    </div>
  );
}
