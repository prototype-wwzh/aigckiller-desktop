import { useEffect, useRef, useState } from 'react';
import type { ApiServerInfo, LlmSettings, LlmTestResult, ThemeMode } from '../../shared/types';
import { api } from '../lib/api';
import { useApp } from '../lib/app-context';
import { Icon } from '../components/Icons';
import { Banner, Button, Field, InfoTip, Segmented, Switch, useToast } from '../components/ui';
import { LegalModal } from '../components/LegalModal';

const PRESETS: { id: string; name: string; baseUrl: string; model: string; hint?: string }[] = [
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', hint: '推荐新手选它：中文改写稳、价格低，直接就能用' },
  { id: 'dashscope', name: '通义千问（阿里云百炼）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { id: 'zhipu', name: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-plus' },
  { id: 'moonshot', name: '月之暗面 Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: '' },
  { id: 'siliconflow', name: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: '' },
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: '' },
  { id: 'custom', name: '自定义（OpenAI 兼容接口）', baseUrl: '', model: '' },
];

const DEP_LABEL: { key: 'docx' | 'lxml' | 'bs4' | 'pymupdf'; name: string }[] = [
  { key: 'docx', name: 'python-docx' },
  { key: 'lxml', name: 'lxml' },
  { key: 'bs4', name: 'beautifulsoup4' },
  { key: 'pymupdf', name: 'PyMuPDF' },
];

export function SettingsPage() {
  const { settings, updateSettings, python, refreshPython, setPython, info, openGuide } = useApp();
  const toast = useToast();

  const [draft, setDraft] = useState<LlmSettings | null>(null);
  const [pyDraft, setPyDraft] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testRes, setTestRes] = useState<LlmTestResult | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installLog, setInstallLog] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [apiInfo, setApiInfo] = useState<ApiServerInfo | null>(null);
  const [apiBusy, setApiBusy] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const installLogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void api.apiServer.status().then(setApiInfo).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (settings && !draft) {
      setDraft(settings.llm);
      setPyDraft(settings.pythonPath);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  useEffect(() => {
    const off = api.python.onInstallLog((line) => setInstallLog((prev) => [...prev.slice(-120), line]));
    return off;
  }, []);

  useEffect(() => {
    if (installLogRef.current) installLogRef.current.scrollTop = installLogRef.current.scrollHeight;
  }, [installLog]);

  if (!settings || !draft) {
    return (
      <div className="page page-enter">
        <div className="page-head">
          <div>
            <h1>设置</h1>
            <div className="sub">正在读取本机配置…</div>
          </div>
        </div>
      </div>
    );
  }

  const saveLlm = async (patch: Partial<LlmSettings>) => {
    const merged = { ...draft, ...patch };
    setDraft(merged);
    setTestRes(null);
    try {
      await updateSettings({ llm: merged });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const commitField = (key: keyof LlmSettings) => {
    if (draft[key] !== settings.llm[key]) void saveLlm({ [key]: draft[key] } as Partial<LlmSettings>);
  };

  const onProvider = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    const patch: Partial<LlmSettings> = { provider: id };
    if (id === 'custom') {
      patch.baseUrl = draft.baseUrl;
      patch.model = draft.model;
    } else {
      patch.baseUrl = p.baseUrl;
      patch.model = p.model || draft.model;
    }
    void saveLlm(patch);
    setModels([]);
  };

  const testConnection = async () => {
    setTesting(true);
    setTestRes(null);
    try {
      const r = await api.llm.test(draft);
      setTestRes(r);
      if (r.models.length) setModels(r.models);
    } catch (e) {
      setTestRes({ ok: false, message: (e as Error).message, models: [] });
    } finally {
      setTesting(false);
    }
  };

  const fetchModels = async () => {
    setLoadingModels(true);
    try {
      const r = await api.llm.models(draft);
      if (r.ok) {
        setModels(r.models);
        toast(`已读取 ${r.models.length} 个模型`, 'success');
      } else {
        toast(r.message, 'error');
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoadingModels(false);
    }
  };

  const recheckPython = async (path?: string) => {
    setChecking(true);
    try {
      const r = await refreshPython(path);
      if (r?.ok) toast(r.missing.length === 0 ? `已检测到 Python ${r.version}，依赖齐全` : `已检测到 Python ${r.version}，缺少 ${r.missing.length} 项依赖`, r.missing.length === 0 ? 'success' : 'warn');
      else toast(r?.error || '未检测到可用的 Python 3', 'error');
    } finally {
      setChecking(false);
    }
  };

  const pickPython = async () => {
    const p = await api.python.pick();
    if (!p) return;
    setPyDraft(p);
    const next = await updateSettings({ pythonPath: p });
    setPyDraft(next.pythonPath);
    void recheckPython(p);
  };

  const installDeps = async () => {
    setInstalling(true);
    setInstallLog([]);
    try {
      const r = await api.python.install();
      setPython(r);
      if (r.missing.length === 0) toast('依赖已全部安装完成', 'success');
      else toast(`仍有依赖未安装成功：${r.missing.join('、')}`, 'warn');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setInstalling(false);
    }
  };

  const toggleApiAccess = async (enabled: boolean) => {
    setApiBusy(true);
    try {
      const info = await api.apiServer.setEnabled(enabled);
      setApiInfo(info);
      toast(enabled ? '已开启 Agent 接入，现在可以让外部 AI 助手连接了（使用时请保持本软件开着）' : '已关闭 Agent 接入，外部工具已无法连接', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setApiBusy(false);
    }
  };

  const rotateApiToken = async () => {
    try {
      const info = await api.apiServer.rotateToken();
      setApiInfo(info);
      setShowToken(true);
      toast('已生成新令牌，旧令牌立即失效；使用旧令牌的配置需重新复制', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`${label}已复制到剪贴板`, 'success');
    } catch {
      toast(`复制失败，请选中上方文本后按 Ctrl+C 手动复制`, 'warn');
    }
  };

  const mcpConfigText = apiInfo
    ? JSON.stringify({ mcpServers: { aigckiller: { command: 'node', args: [apiInfo.mcpEntryPath] } } }, null, 2)
    : '';

  const pyOk = !!python?.ok;
  const depsOk = pyOk && python!.missing.length === 0;
  const providerKnown = PRESETS.some((p) => p.id === draft.provider);

  return (
    <div className="page page-enter">
      <div className="page-head">
        <div>
          <h1>设置</h1>
          <div className="sub">这里填两样东西：让 AI 帮你改写用的模型接口，和负责读写 Word 的 Python。想让外部 AI 助手自动接管操作，再打开下方的「Agent 接入」。</div>
        </div>
      </div>

      <div className="settings-stack">
        {/* ───────────── 模型服务 ───────────── */}
        <section className="card settings-card">
          <div className="settings-head">
            <div className="settings-ico">
              <Icon name="sparkles" size={18} />
            </div>
            <div className="settings-head-text">
              <h2>模型服务（让 AI 来改写）</h2>
              <p>改写是请大模型来做的。这里选你用的服务商（推荐 DeepSeek），填上它给你的 API Key 就行，就像给应用配一把钥匙。只有改写时，需要改的段落才会发给你填的这个服务。</p>
            </div>
          </div>

          <div className="settings-body">
            <div className="form-grid two">
              <Field label="服务商" hint={PRESETS.find((p) => p.id === draft.provider)?.hint || '选择预设会自动填好接口地址和常用模型；用别家的兼容接口就选「自定义」。'}>
                <select className="select" value={providerKnown ? draft.provider : 'custom'} onChange={(e) => onProvider(e.target.value)}>
                  {PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="接口地址" hint="选了服务商会自动填好，一般不用改；用自定义接口时填对方给的地址（通常以 /v1 结尾）。">
                <input
                  className="input mono"
                  value={draft.baseUrl}
                  spellCheck={false}
                  placeholder="https://api.deepseek.com"
                  onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value, provider: 'custom' })}
                  onBlur={() => {
                    if (draft.baseUrl !== settings.llm.baseUrl || draft.provider !== settings.llm.provider) void saveLlm({ baseUrl: draft.baseUrl, provider: draft.provider });
                  }}
                />
              </Field>
            </div>

            <div className="form-grid two">
              <Field label="API Key（访问密钥）" hint="在你选的模型服务商官网「API Keys」页面复制过来。只保存在这台电脑里，不会上传到别处。">
                <div className="input-group">
                  <input
                    className="input mono"
                    type={showKey ? 'text' : 'password'}
                    value={draft.apiKey}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="sk-..."
                    onChange={(e) => setDraft({ ...draft, apiKey: e.target.value.trim() })}
                    onBlur={() => commitField('apiKey')}
                  />
                  <button type="button" className="input-affix" title={showKey ? '隐藏' : '显示'} aria-label={showKey ? '隐藏 API Key' : '显示 API Key'} onClick={() => setShowKey((v) => !v)}>
                    <Icon name={showKey ? 'eyeOff' : 'eye'} size={16} />
                  </button>
                </div>
              </Field>
              <Field label="用哪个模型" hint={models.length > 0 ? `已读到 ${models.length} 个能用的模型，直接输入或从下拉里选一个` : '负责改写的模型名字。可以手填，也可以点右边「读取列表」从你的账号里拉取。'}>
                <div className="row">
                  <input
                    className="input mono"
                    value={draft.model}
                    list="llm-model-list"
                    spellCheck={false}
                    placeholder="deepseek-chat"
                    onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                    onBlur={() => commitField('model')}
                  />
                  <datalist id="llm-model-list">
                    {models.map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  <Button variant="secondary" icon="refresh" loading={loadingModels} onClick={() => void fetchModels()} title="从你的账号读取可用的模型">
                    读取列表
                  </Button>
                </div>
              </Field>
            </div>

            <div className="test-row">
              <Button variant="secondary" icon="shield" loading={testing} onClick={() => void testConnection()}>
                测试连接
              </Button>
              {testRes ? (
                <div className={`test-result ${testRes.ok ? 'ok' : 'fail'}`}>
                  <Icon name={testRes.ok ? 'checkCircle' : 'alertCircle'} size={15} />
                  <span>{testRes.message}</span>
                </div>
              ) : (
                <span className="muted" style={{ fontSize: 12.5 }}>
                  填好后点一下，确认地址、Key 和模型都能通
                </span>
              )}
            </div>

            <div className="divider" />

            <div className="settings-sub">
              <span className="row" style={{ gap: 6 }}>
                高级设置（一般不用改）
                <InfoTip text="下面这些是给熟手微调用的。不懂的话保持默认就好，默认值适合大多数人。" />
              </span>
            </div>
            <div className="form-grid three">
              <Field label="改写灵活度（温度）" hint={`当前 ${draft.temperature.toFixed(2)} · 越高写法越不拘一格，越低越稳；0.7 适合大多数人`}>
                <div className="slider-row">
                  <input className="slider" type="range" min={0} max={1.2} step={0.05} value={draft.temperature} onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })} onMouseUp={() => commitField('temperature')} onKeyUp={() => commitField('temperature')} />
                  <span className="slider-val mono">{draft.temperature.toFixed(2)}</span>
                </div>
              </Field>
              <Field label="单次最多写多少" hint="AI 一次回复的字数上限（单位 token，大约等于字数）。影分身要写 10 个版本，建议保持 8192 或更高。">
                <select className="select" value={draft.maxTokens} onChange={(e) => void saveLlm({ maxTokens: Number(e.target.value) })}>
                  {[2048, 4096, 8192, 16384, 32768, 65536].map((n) => (
                    <option key={n} value={n}>
                      {n.toLocaleString()} tokens
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="同时改几批" hint="一次同时改几批。数字越大越快，但有的接口会嫌太快而报错，默认 3 就好。">
                <select className="select" value={draft.concurrency} onChange={(e) => void saveLlm({ concurrency: Number(e.target.value) })}>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} 路并发
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="被打回后最多重改几次" hint="每批改写都要过程序检查，没通过就把问题告诉 AI 让它重写。默认 2 次，仍不过会自动拆小批再试。">
                <select className="select" value={draft.repairRounds} onChange={(e) => void saveLlm({ repairRounds: Number(e.target.value) })}>
                  {[0, 1, 2, 3, 4].map((n) => (
                    <option key={n} value={n}>
                      {n} 轮
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="等 AI 回复最多等多久" hint="超过这个时间还没回就自动重试，最多试 3 次。用推理慢的模型可以调大。">
                <select className="select" value={draft.timeoutSec} onChange={(e) => void saveLlm({ timeoutSec: Number(e.target.value) })}>
                  {[60, 120, 180, 300, 600].map((n) => (
                    <option key={n} value={n}>
                      {n} 秒
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="影分身太长时自动分卷" hint="10 个版本会让字数涨很多，超过检测平台一次能传的字数时，自动拆成几个 Word 文件。">
                <div className="switch-row">
                  <Switch checked={settings.splitEnabled} onChange={(v) => void updateSettings({ splitEnabled: v })} label="自动拆卷" />
                  <span>{settings.splitEnabled ? '已开启 · 阈值任务内可调' : '已关闭'}</span>
                </div>
              </Field>
            </div>
          </div>
        </section>

        {/* ───────────── 运行环境 ───────────── */}
        <section className="card settings-card">
          <div className="settings-head">
            <div className="settings-ico">
              <Icon name="cpu" size={18} />
            </div>
            <div className="settings-head-text">
              <h2>运行环境（负责读报告、读写 Word）</h2>
              <p>读报告、查数字、把改好的字写回 Word，这些活都是 Python 脚本在干。电脑上要有 Python 3 和 4 个小工具包；缺了的话点「一键安装依赖」就行。</p>
            </div>
          </div>
          <div className="settings-body">
            <div className="py-status">
              <div className={`py-status-icon ${pyOk ? (depsOk ? 'ok' : 'warn') : 'warn'}`}>
                <Icon name={pyOk && depsOk ? 'checkCircle' : 'alertCircle'} size={20} />
              </div>
              <div className="py-status-text">
                {pyOk ? (
                  <>
                    <div className="py-status-title">
                      Python {python!.version} <span className="mono py-path">{python!.path}</span>
                    </div>
                    <div className="dep-chips">
                      {DEP_LABEL.map((d) => {
                        const ok = python!.deps[d.key];
                        return (
                          <span key={d.key} className={`dep-chip ${ok ? 'ok' : 'miss'}`}>
                            <Icon name={ok ? 'check' : 'x'} size={12} stroke={2.4} />
                            {d.name}
                          </span>
                        );
                      })}
                    </div>
                    <div className="py-deps-note">这 4 个工具包分别负责：读写 Word、解析网页报告、读 PDF 报告。缺哪个都能一键补上。</div>
                  </>
                ) : (
                  <>
                    <div className="py-status-title">还没找到 Python 3</div>
                    <div className="py-status-desc">{python?.error || '到 python.org 下载安装 Python 3（安装时记得勾选 Add python.exe to PATH），装好后点「重新检测」；也可以直接在下面指定 python.exe 的位置。'}</div>
                  </>
                )}
              </div>
              <div className="py-status-actions">
                <Button variant="ghost" icon="refresh" size="sm" loading={checking} onClick={() => void recheckPython(settings.pythonPath)}>
                  重新检测
                </Button>
                {pyOk && !depsOk ? (
                  <Button variant="primary" icon="download" size="sm" loading={installing} onClick={() => void installDeps()}>
                    一键安装依赖
                  </Button>
                ) : null}
              </div>
            </div>

            <Field label="Python 位置" optional="不懂就留空，应用会自己找" hint="电脑上装了不止一个 Python 时，选那个已经装好上面 4 个工具包的 python.exe。">
              <div className="row">
                <input
                  className="input mono"
                  value={pyDraft}
                  spellCheck={false}
                  placeholder="自动检测"
                  onChange={(e) => setPyDraft(e.target.value)}
                  onBlur={() => {
                    const v = pyDraft.trim();
                    if (v !== settings.pythonPath) {
                      void updateSettings({ pythonPath: v }).then(() => recheckPython(v));
                    }
                  }}
                />
                <Button variant="secondary" icon="folder" onClick={() => void pickPython()}>
                  选择…
                </Button>
              </div>
            </Field>

            {installing || installLog.length > 0 ? (
              <div className="logbox" style={{ marginTop: 12 }}>
                <div className="logbox-head">
                  <span>{installing ? '正在安装依赖（pip install）…' : '安装日志'}</span>
                  {installing ? <span className="mono">进行中</span> : null}
                </div>
                <div className="logbox-body" ref={installLogRef} style={{ maxHeight: 160 }}>
                  {installLog.length === 0 ? <div className="log-line info"><span className="log-text">等待 pip 输出…</span></div> : installLog.map((l, i) => <div key={i} className="log-line info"><span className="log-text">{l}</span></div>)}
                </div>
              </div>
            ) : null}
          </div>
        </section>

        {/* ───────────── Agent 接入 ───────────── */}
        <section className="card settings-card api-agent-card">
          <div className="settings-head">
            <div className="settings-ico">
              <Icon name="terminal" size={18} />
            </div>
            <div className="settings-head-text">
              <h2>
                Agent 接入（让 AI 助手自动帮你改论文）{' '}
                <InfoTip
                  width={300}
                  label="查看什么是 Agent 接入"
                  text="Agent 就是 Claude Code、WorkBuddy、Cursor 这类能自己动手调工具的 AI 助手。打开这个开关后，它们可以直接在你这台电脑上帮你查环境、测模型、建任务、跑改写、写回 Word 和收割，不用你一步步点鼠标。任务进度会实时显示在软件界面里。"
                />
              </h2>
              <p>默认关闭。打开后外部助手才能连进来；只接受这台电脑本机的连接（外网连不到）。使用时请保持本软件开着。</p>
            </div>
          </div>
          <div className="settings-body">
            <div className="theme-row">
              <div>
                <div className="field-label">
                  允许 Agent 接入本软件{' '}
                  <InfoTip
                    label="查看开启后的安全规则"
                    text="开启后软件会在本机（127.0.0.1，也就是只允许你自己电脑访问的地址）启动一个内部小接口，并要求对方出示下方这枚访问令牌（Token），没有令牌一律拒绝。关闭开关后接口立即停止，外部工具就再也连不上。"
                  />
                </div>
                <div className="field-hint">
                  {apiBusy
                    ? '正在切换…'
                    : apiInfo?.running
                      ? `已开启，正在本机监听端口 ${apiInfo.port}（对外网不可见）`
                      : '当前已关闭，外部 Agent 无法连接'}
                </div>
              </div>
              <div className="api-agent-switch">
                <Switch
                  checked={Boolean(apiInfo?.running)}
                  disabled={apiBusy || !apiInfo}
                  label="允许 Agent 接入本软件"
                  onChange={(v) => void toggleApiAccess(v)}
                />
              </div>
            </div>

            {apiInfo && apiInfo.enabled && !apiInfo.running ? (
              <Banner tone="warn">开关是打开的，但本机接口暂时没在运行（可能端口被占）。可以关掉再开一次试试。</Banner>
            ) : null}

            {apiInfo?.running ? (
              <>
                <div className="divider" />
                <Field
                  label={
                    <>
                      方式一：MCP 接入配置（推荐给支持 MCP 的 AI 助手）{' '}
                      <InfoTip
                        width={300}
                        label="查看 MCP 说明"
                        text="MCP（模型上下文协议）是一种让 AI 助手自动发现并使用外部工具的通用格式。把下面的配置粘贴进你的 AI 助手（如 WorkBuddy、Claude Code、Cursor）的 MCP 设置里并重启该助手，它就会多出本软件的工具。前提是电脑装有 Node.js（命令行输入 node -v 有版本号）。"
                      />
                    </>
                  }
                  hint="配置里只写了入口路径，不含密钥；助手每次调用会自动读取本机连接文件，软件重启换了端口也能自动跟上。软件必须开着且保持上方开关开启。"
                >
                  <textarea
                    readOnly
                    className="input mono api-mcp-config"
                    style={{ width: '100%', minHeight: 118, fontSize: 12, resize: 'vertical' }}
                    value={mcpConfigText}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <div className="row" style={{ marginTop: 8 }}>
                    <Button variant="secondary" size="sm" icon="copy" onClick={() => void copyText(mcpConfigText, 'MCP 配置')}>
                      复制 MCP 配置
                    </Button>
                  </div>
                </Field>

                <div className="divider" />
                <Field
                  label={
                    <>
                      方式二：本地 HTTP 接口（给会发网络请求或写脚本的 Agent）{' '}
                      <InfoTip
                        label="查看 HTTP 接口说明"
                        text={'如果 AI 助手不支持 MCP，但能写 Python / JS 脚本或发 HTTP 请求，也可以直接调用本地接口：先用 GET 请求访问「地址 + /api/tools」（带上令牌请求头）拿到全部 16 个工具清单，再用 POST 请求调用「地址 + /api/tools/call」，正文写 {"name": "工具名", "arguments": {参数}}。'}
                      />
                    </>
                  }
                  hint="在请求头里带上 Authorization: Bearer 加上你的令牌即可调用。接口共 16 个工具，覆盖查环境、装依赖、测模型、查改设置、任务全流程与规则库。"
                >
                  <div className="row">
                    <input className="input mono" readOnly value={apiInfo.url} onFocus={(e) => e.currentTarget.select()} />
                    <Button variant="secondary" icon="copy" onClick={() => void copyText(apiInfo.url, '接口地址')}>
                      复制地址
                    </Button>
                  </div>
                </Field>

                <Field
                  label={
                    <>
                      访问令牌（Token）{' '}
                      <InfoTip
                        label="查看令牌安全说明"
                        text="令牌是外部工具连进本软件的“通行证”。别人拿到令牌才能在这台电脑上调用接口，所以不要把令牌发到公网群或截图公开。若怀疑泄露，点右侧「重置」，旧令牌会立刻失效。"
                      />
                    </>
                  }
                  hint={`令牌保存在本机数据目录的 api-token.txt 中，外部工具可通过连接文件自动获取：${apiInfo.connectionFile}`}
                >
                  <div className="row">
                    <input
                      className="input mono"
                      type={showToken ? 'text' : 'password'}
                      readOnly
                      value={apiInfo.token}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <Button variant="ghost" size="icon" icon={showToken ? 'eyeOff' : 'eye'} title={showToken ? '隐藏令牌' : '显示令牌'} aria-label={showToken ? '隐藏令牌' : '显示令牌'} onClick={() => setShowToken((v) => !v)} />
                    <Button variant="secondary" icon="copy" onClick={() => void copyText(apiInfo.token, '访问令牌')}>
                      复制令牌
                    </Button>
                    <Button variant="ghost" icon="rotateCcw" onClick={() => void rotateApiToken()} title="重新生成令牌，旧令牌立即失效">
                      重置
                    </Button>
                  </div>
                </Field>
              </>
            ) : null}
          </div>
        </section>

        {/* ───────────── 外观 ───────────── */}
        <section className="card settings-card">
          <div className="settings-head">
            <div className="settings-ico">
              <Icon name="sun" size={18} />
            </div>
            <div className="settings-head-text">
              <h2>外观</h2>
              <p>白天用浅色、晚上用深色；选「跟随系统」会跟着电脑的设置自动切换。</p>
            </div>
          </div>
          <div className="settings-body">
            <div className="theme-row">
              <span className="field-label">主题</span>
              <Segmented<ThemeMode>
                value={settings.theme}
                onChange={(v) => void updateSettings({ theme: v })}
                options={[
                  { value: 'system', label: '跟随系统', icon: 'monitor' },
                  { value: 'light', label: '浅色', icon: 'sun' },
                  { value: 'dark', label: '深色', icon: 'moon' },
                ]}
              />
            </div>
            <div className="divider" />
            <div className="theme-row">
              <div>
                <div className="field-label">新手指引</div>
                <div className="field-hint">忘了怎么用、或者想推荐给同学？里面有 4 页大白话说明，1 分钟看完。</div>
              </div>
              <Button variant="secondary" icon="lightbulb" onClick={openGuide}>
                重看新手指引
              </Button>
            </div>
          </div>
        </section>

        {/* ───────────── 数据与关于 ───────────── */}
        <section className="card settings-card">
          <div className="settings-head">
            <div className="settings-ico">
              <Icon name="shield" size={18} />
            </div>
            <div className="settings-head-text">
              <h2>数据与关于</h2>
              <p>论文、报告和改好的 Word 都存在下面这个文件夹里；除了改写时把要改的段落发给你填的模型服务，不会上传到别处。</p>
            </div>
          </div>
          <div className="settings-body">
            <Field label="论文和成品保存在这个文件夹" hint="删除任务或卸载前，记得先把需要的 Word 拷出来。">
              <div className="row">
                <input className="input mono" readOnly value={info?.dataDir ?? ''} />
                <Button variant="secondary" icon="folder" onClick={() => void api.files.open(info?.dataDir ?? '').then((err) => err && toast(err, 'error'))}>
                  打开目录
                </Button>
              </div>
            </Field>
            <div className="divider" />
            <div className="about-grid">
              <div className="about-item">
                <div className="about-k">应用版本</div>
                <div className="about-v">AIGCkiller 桌面版 v{info?.version ?? '1.0.0'}</div>
              </div>
              <div className="about-item">
                <div className="about-k">使用许可（非开源协议）</div>
                <div className="about-v">个人与团体内部免费 · 禁止出售与修改</div>
              </div>
              <div className="about-item">
                <div className="about-k">版权归属</div>
                <div className="about-v">© 2026 prototype-wwzh（保留所有权利）</div>
              </div>
              <div className="about-item">
                <div className="about-k">规则与脚本来源</div>
                <div className="about-v">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void api.app.openOfficial('upstream').catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'))}
                  >
                    FuChuanPro/AIGCkiller（上游 MIT）↗
                  </button>
                </div>
              </div>
              <div className="about-item">
                <div className="about-k">官方发布与下载</div>
                <div className="about-v">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void api.app.openOfficial('releases').catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'))}
                  >
                    GitHub Releases 官方下载页 ↗
                  </button>
                </div>
              </div>
              <div className="about-item" style={{ gridColumn: '1 / -1' }}>
                <div className="about-k">合规与免责提示</div>
                <div className="about-v">本软件按现状免费提供，不保证任何检测平台的分数；请自行备份原稿，定稿前通读改写段落核对数据与引用，并遵守学校或期刊的学术规范。</div>
              </div>
            </div>
            <div className="row" style={{ marginTop: 14, flexWrap: 'wrap' }}>
              <Button variant="secondary" size="sm" icon="fileText" onClick={() => setLegalOpen(true)}>
                查看许可与版权全文
              </Button>
              <Button
                variant="ghost"
                size="sm"
                icon="external"
                onClick={() => void api.app.openOfficial('issues').catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'))}
              >
                商业授权洽谈（官方 Issues）
              </Button>
            </div>
            <div style={{ marginTop: 12 }}>
              <Banner tone="info" icon="info">
                桌面版界面、流程编排与接入代码版权归 prototype-wwzh（专有免费许可，禁售禁改）。规则文档与四个 Python 脚本来自上游开源项目 FuChuanPro/AIGCkiller（MIT，原样内置未改动），第三方许可原文见随附 THIRD-PARTY-NOTICES.txt。
              </Banner>
            </div>
          </div>
        </section>
      </div>
      <LegalModal open={legalOpen} onClose={() => setLegalOpen(false)} />
    </div>
  );
}
