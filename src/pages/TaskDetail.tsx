import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RedParagraph, RewriteVariant, Task } from '../../shared/types';
import { api } from '../lib/api';
import { useApp } from '../lib/app-context';
import { formatBytes, formatClock, formatDateTime, formatDuration, platformFull, platformText, modeFull, modeText, pct, statusMeta, verdictText } from '../lib/format';
import { navigate } from '../lib/router';
import { Icon } from '../components/Icons';
import { DropZone, FileRow } from '../components/DropZone';
import { Badge, Banner, Button, ConfirmDialog, EmptyState, InfoTip, ProgressBar, StatusPill, useToast } from '../components/ui';

type ConfirmKind = 'delete' | 'reextract' | 'medium' | null;

export function TaskDetailPage({ id }: { id: string }) {
  const toast = useToast();
  const { settings } = useApp();
  const [task, setTask] = useState<Task | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [logOpen, setLogOpen] = useState(true);
  const logRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const t = await api.tasks.get(id);
      setTask(t);
      setMissing(false);
    } catch {
      setMissing(true);
    }
  }, [id]);

  useEffect(() => {
    setTask(null);
    setMissing(false);
    void load();
  }, [load]);

  useEffect(() => {
    const off = api.events.onTask((t) => {
      if (t.id !== id) return;
      setTask((prev) => (prev && prev.id === t.id ? { ...t, rewrites: prev.rewrites } : { ...t }));
    });
    return off;
  }, [id]);

  // 改写/写入/收割完成后，重新拉取一次带改写正文的完整任务
  const settledKey = task ? `${task.status}|${task.busy ?? ''}|${task.chunks.filter((c) => c.status === 'done').length}` : '';
  useEffect(() => {
    if (!task || task.busy) return;
    if (['rewritten', 'done', 'harvested'].includes(task.status) || task.chunks.some((c) => c.status === 'done')) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledKey]);

  useEffect(() => {
    if (logOpen && logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [task?.log.length, logOpen]);

  const failedChunks = useMemo(() => (task ? task.chunks.filter((c) => c.failedIdxs && c.failedIdxs.length > 0) : []), [task]);
  const failedParas = failedChunks.reduce((n, c) => n + (c.failedIdxs?.length ?? 0), 0);
  const llmReady = !!(settings?.llm.apiKey && settings?.llm.model);

  if (missing) {
    return (
      <div className="page page-enter">
        <div className="card">
          <EmptyState
            icon="alertCircle"
            title="找不到这个任务"
            desc="任务可能已经被删除，或者链接已失效。"
            action={
              <Button variant="primary" onClick={() => navigate('/tasks')}>
                返回任务记录
              </Button>
            }
          />
        </div>
      </div>
    );
  }
  if (!task) {
    return (
      <div className="page page-enter">
        <div className="card card-pad muted">正在加载任务…</div>
      </div>
    );
  }

  const st = statusMeta(task.status);
  const busy = !!task.busy;
  const diag = task.diagnosis;
  const targets = diag?.target_count ?? 0;
  const paragraphs = task.paragraphs;
  const outputsDocx = task.outputs.filter((o) => o.kind === 'single' || o.kind === 'clone10');
  const doneChunks = task.chunks.filter((c) => c.status === 'done').length;

  const call = async (p: Promise<unknown>, okMsg?: string) => {
    try {
      await p;
      if (okMsg) toast(okMsg, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const startRewrite = () => {
    if (!llmReady) {
      toast('请先在「设置 → 模型服务」中配置 API Key 与模型', 'warn');
      return;
    }
    void call(api.tasks.rewrite(task.id));
  };

  const onPickHarvest = (reportPath: string) => {
    if (busy) return;
    if (!['done', 'harvested'].includes(task.status)) {
      toast('请先完成改写并写入 Word，再把十版测试稿送检', 'warn');
      return;
    }
    void call(api.tasks.harvest(task.id, reportPath));
  };

  /* 步骤状态 */
  const step1Done = !!diag && targets > 0 && ['extracted', 'rewriting', 'rewritten', 'applying', 'done', 'harvesting', 'harvested'].includes(task.status);
  const step1Active = task.busy === 'extract' || task.status === 'created';
  const step1Failed = task.status === 'extract_failed';
  const step2Done = ['rewritten', 'applying', 'done', 'harvesting', 'harvested'].includes(task.status) && failedParas === 0;
  const step2Active = task.status === 'rewriting' || (task.status === 'rewritten' && failedParas > 0);
  const step3Done = outputsDocx.length > 0 && task.status !== 'applying';
  const step3Active = task.busy === 'apply';
  const step4Done = task.status === 'harvested';
  const step4Active = task.busy === 'harvest';

  const steps = [
    { n: 1, title: '读报告', desc: step1Done ? `找到 ${diag?.red_count ?? 0} 段标红，共 ${targets} 段要改` : '找出被标红的段落', state: step1Failed ? 'failed' : step1Done ? 'done' : step1Active ? 'active' : 'idle' },
    { n: 2, title: '改写并自查', desc: step2Done ? `${targets} 段全部通过检查` : failedParas > 0 ? `${failedParas} 段没通过，待重试` : '按平台喜好重写并核对', state: step2Done ? 'done' : step2Active ? 'error' : task.busy === 'rewrite' ? 'active' : 'idle' },
    { n: 3, title: '写回 Word', desc: step3Done ? `已生成 ${outputsDocx.length} 个 Word 文件` : '换回原稿，排版不变', state: step3Active ? 'active' : step3Done ? 'done' : 'idle' },
    ...(task.mode === 'clone10' ? [{ n: 4, title: '送检后收割', desc: task.harvest ? `${task.harvest.cleared}/${task.harvest.total} 段过关` : '回传报告里挑过关版本', state: step4Active ? 'active' : step4Done ? 'done' : 'idle' }] : []),
  ] as const;

  return (
    <div className="page page-enter">
      <button type="button" className="back-link" onClick={() => navigate('/tasks')}>
        <Icon name="arrowLeft" size={14} />
        任务记录
      </button>

      <div className="detail-head">
        <div className="detail-title-wrap">
          <h1 className="detail-title selectable" title={task.title}>
            {task.title}
          </h1>
          <div className="detail-badges">
            <span className={`platform-tag ${task.platform}`}>
              <i />
              {platformFull(task.platform)}
            </span>
            <Badge tone={task.mode === 'clone10' ? 'violet' : 'accent'}>{modeFull(task.mode)}</Badge>
            <StatusPill label={st.label} tone={st.tone} pulse={st.pulse} />
          </div>
          <div className="detail-sub">
            创建于 {formatDateTime(task.createdAt)} · 原稿 {task.paperName} · 报告 {task.reportName}
          </div>
        </div>
        <div className="detail-actions">
          {task.busy ? (
            <Button variant="danger-soft" icon="stop" onClick={() => void call(api.tasks.cancel(task.id))}>
              取消{busyLabel(task.busy)}
            </Button>
          ) : null}
          <Button variant="ghost" size="icon" icon="folder" title="打开任务文件夹" aria-label="打开任务文件夹" onClick={() => void call(api.files.openTaskDir(task.id))} />
          <Button variant="ghost" size="icon" icon="trash" title="删除任务" aria-label="删除任务" disabled={busy} onClick={() => setConfirm('delete')} />
        </div>
      </div>

      <section className="card stepper-card">
        <div className="stepper">
          {steps.map((s, i) => (
            <div key={s.n} className="step-wrap">
              <div className={`step ${s.state}`}>
                <span className="step-num">
                  {s.state === 'done' ? <Icon name="check" size={14} stroke={2.6} /> : s.state === 'failed' || s.state === 'error' ? <Icon name="x" size={14} stroke={2.6} /> : s.state === 'active' ? <span className="step-pulse" /> : s.n}
                </span>
                <div className="step-text">
                  <div className="step-title">{s.title}</div>
                  <div className="step-desc">{s.desc}</div>
                </div>
              </div>
              {i < steps.length - 1 ? <div className={`step-line ${s.state === 'done' ? 'done' : ''}`} /> : null}
            </div>
          ))}
        </div>

        {busy && task.progress ? (
          <div className="run-panel">
            <div className="run-top">
              <span className="run-label">{task.progress.label}</span>
              <span className="run-count mono">
                {task.progress.total > 0 ? `${task.progress.done} / ${task.progress.total}` : ''}
              </span>
            </div>
            <ProgressBar value={task.progress.done} max={task.progress.total || 1} tone={task.busy === 'apply' || task.busy === 'harvest' ? 'violet' : 'accent'} />
            {task.busy === 'rewrite' && task.rewriteStats ? (
              <div className="run-meta">
                模型调用 {task.rewriteStats.calls} 次 · 累计消耗 {((task.rewriteStats.promptTokens + task.rewriteStats.completionTokens) / 1000).toFixed(1)}k tokens
                {task.rewriteStats.startedAt ? ` · 已用时 ${formatDuration(Date.now() - task.rewriteStats.startedAt)}` : ''}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {task.error ? (
        <div className="detail-banner">
          <Banner
            tone="error"
            action={
              task.status === 'extract_failed' ? (
                <Button variant="secondary" size="sm" icon="refresh" onClick={() => setConfirm('reextract')}>
                  重新解析
                </Button>
              ) : failedParas > 0 && task.status === 'rewritten' ? (
                <Button variant="secondary" size="sm" icon="refresh" onClick={startRewrite}>
                  重试失败段落
                </Button>
              ) : undefined
            }
          >
            {task.error}
          </Banner>
        </div>
      ) : null}

      {diag && diag.medium_count > 0 && !task.includeMedium && !busy && targets > 0 ? (
        <div className="detail-banner">
          <Banner
            tone="info"
            action={
              <Button variant="secondary" size="sm" onClick={() => setConfirm('medium')}>
                把标橙段落也加上
              </Button>
            }
          >
            报告里还有 <strong>{diag.medium_count}</strong> 段标橙（有点像 AI，但没标红那么严重）还没算进来。想一起改的话，把它们加上重新读一遍报告。
          </Banner>
        </div>
      ) : null}

      {task.status === 'extracted' && targets === 0 && !busy ? (
        <div className="detail-banner">
          <Banner tone="warn" icon="alert">
            这份报告里没有找到需要改的标红段落。先确认报告和论文是同一篇（或报告确实没有标红），然后重新读一遍。
          </Banner>
        </div>
      ) : null}

      <ActionBar task={task} llmReady={llmReady} failedParas={failedParas} onRewrite={startRewrite} onApply={() => void call(api.tasks.apply(task.id))} onReextract={() => setConfirm('reextract')} onOpenOutputs={() => void call(api.files.openTaskDir(task.id))} />

      <div className="detail-grid">
        <div className="detail-main">
          <section className="card para-card">
            <div className="card-head">
              <div>
                <div className="card-title">
                  要改的段落
                  <span className="count-pill">{paragraphs.length}</span>
                  <InfoTip text="从检测报告里找出来的、被标红（或标橙）的段落。只有这些段落会被改写，其余段落原样不动。标红 = 平台觉得最像 AI 写的；标橙 = 有点像。" />
                </div>
                <div className="card-sub">
                  {diag ? `标红 ${diag.red_count} 段${task.includeMedium ? ` · 标橙 ${diag.medium_count} 段` : ''} · 其余 ${diag.black_count} 段原样不动 · 共 ${diag.target_chars.toLocaleString()} 字` : '读完报告后，需要改的段落会列在这里'}
                </div>
              </div>
            </div>
            {paragraphs.length === 0 ? (
              <div className="card-pad" style={{ paddingTop: 4 }}>
                <div className="muted" style={{ fontSize: 13 }}>
                  {busy ? '正在解析报告…' : '暂无目标段落。'}
                </div>
              </div>
            ) : (
              <div className="para-list">
                {paragraphs.map((p) => (
                  <ParagraphItem key={p.idx} p={p} mode={task.mode} variants={task.rewrites?.[String(p.idx)]} />
                ))}
              </div>
            )}
          </section>

          <section className="card log-card">
            <button type="button" className="log-head-btn" onClick={() => setLogOpen((v) => !v)} aria-expanded={logOpen}>
              <span className="card-title">
                <Icon name="terminal" size={16} />
                处理日志
                <span className="count-pill soft">{task.log.length}</span>
                <InfoTip text="每一步的详细记录，用来排查问题。平时不用看，不影响使用。" />
              </span>
              <Icon name={logOpen ? 'chevronDown' : 'chevronRight'} size={16} />
            </button>
            {logOpen ? (
              <div className="logbox-body" ref={logRef} style={{ maxHeight: 240 }}>
                {task.log.map((l, i) => (
                  <div key={i} className={`log-line ${l.level}`}>
                    <span className="log-time">{formatClock(l.t)}</span>
                    <span className="log-text">{l.text}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </div>

        <aside className="detail-side">
          {task.mode === 'clone10' ? <HarvestCard task={task} busy={busy} onPick={onPickHarvest} /> : null}

          <section className="card">
            <div className="card-head">
              <div className="card-title">任务信息</div>
            </div>
            <div className="info-list">
              <InfoRow k="检测平台" v={platformFull(task.platform)} />
              <InfoRow k="改写方式" v={modeFull(task.mode)} />
              <InfoRow k="要改哪些" v={task.includeMedium ? '标红 + 标橙段落' : '只改标红段落'} />
              <InfoRow k="分批" v={`${task.chunkCount} 批${doneChunks ? ` · 已完成 ${doneChunks}/${task.chunks.length}` : ''}`} />
              {diag ? <InfoRow k="报告格式" v={diag.report_mode === 'pdf' ? 'PDF 报告' : diag.report_mode === 'html' ? '网页（HTML）报告' : diag.report_mode} /> : null}
              {task.mode === 'clone10' ? <InfoRow k="字数变化" v={diag ? `原来 ${diag.target_chars.toLocaleString()} 字 → 10 个版本约 ${diag.estimated_clone10_chars.toLocaleString()} 字` : '—'} /> : null}
              <InfoRow k="论文原稿" v={task.paperName} mono />
              <InfoRow k="检测报告" v={task.reportName} mono />
            </div>
            <div className="info-foot">
              <Button variant="secondary" size="sm" icon="folder" onClick={() => void call(api.files.openTaskDir(task.id))}>
                打开任务文件夹
              </Button>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <div className="card-title">生成的文件</div>
                <div className="card-sub">{task.outputs.length > 0 ? `共 ${task.outputs.length} 个，点「打开」就能看` : '写好 Word 后出现在这里'}</div>
              </div>
            </div>
            {task.outputs.length === 0 ? (
              <div className="output-empty">改好并通过检查后，点「写回 Word 文档」，成品就会出现在这里。</div>
            ) : (
              <div className="output-list">
                {task.outputs
                  .slice()
                  .sort((a, b) => b.createdAt - a.createdAt)
                  .map((o) => (
                    <FileRow
                      key={o.path}
                      path={o.path}
                      name={o.name}
                      sub={`${formatBytes(o.size)} · ${o.kind === 'single' ? '单项版，可直接复检' : o.kind === 'clone10' ? '影分身测试稿，送检用' : o.kind === 'harvest' ? '收割终稿，可直接用' : '收割统计明细'}`}
                      kind={o.kind}
                      onOpen={() => void api.files.open(o.path).then((err) => err && toast(err, 'error'))}
                      onShow={() => void api.files.show(o.path)}
                    />
                  ))}
              </div>
            )}
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirm === 'delete'}
        title="确认删除这个任务？"
        message="任务里存的论文副本、改好的内容、处理记录和生成的 Word 都会被一并删掉，删了就找不回来了。"
        confirmText="删除任务"
        danger
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          void (async () => {
            try {
              await api.tasks.remove(task.id);
              toast('任务已删除', 'success');
              navigate('/tasks');
            } catch (e) {
              toast((e as Error).message, 'error');
            }
          })();
        }}
      />
      <ConfirmDialog
        open={confirm === 'reextract' || confirm === 'medium'}
        title={confirm === 'medium' ? '把标橙段落也加上，重新读报告？' : '重新读一遍报告？'}
        message={
          confirm === 'medium'
            ? '会把标橙段落也加入要改的范围。已经改好的内容、生成的 Word 和收割结果会被清空，需要重新改写一次。'
            : '会清空已经改好的内容、生成的 Word 和收割结果，需要重新改写一次。'
        }
        confirmText="重新读报告"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          void call(api.tasks.extract(task.id, confirm === 'medium' ? true : task.includeMedium));
        }}
      />
    </div>
  );
}

function busyLabel(b: NonNullable<Task['busy']>): string {
  return { extract: '解析', rewrite: '改写', apply: '写入', harvest: '收割' }[b];
}

/* ───────────────────────── 下一步操作条 ───────────────────────── */

function ActionBar({
  task,
  llmReady,
  failedParas,
  onRewrite,
  onApply,
  onReextract,
  onOpenOutputs,
}: {
  task: Task;
  llmReady: boolean;
  failedParas: number;
  onRewrite: () => void;
  onApply: () => void;
  onReextract: () => void;
  onOpenOutputs: () => void;
}) {
  const toast = useToast();
  if (task.busy) return null;
  const targets = task.diagnosis?.target_count ?? 0;

  if (task.status === 'extracted' && targets > 0) {
    return (
      <section className="card action-bar">
        <div className="action-text">
          <div className="action-title">报告看完了，有 {targets} 段需要改</div>
          <div className="action-sub">
            {llmReady ? (
              <>接下来它会按「{platformText(task.platform)} · {modeText(task.mode)}」的喜好把这些段落重新写一遍；每写完一批，先用程序核对数字、引用和平台禁忌，合格了才留下。</>
            ) : (
              <>
                还没填大模型接口。去「设置 → 模型服务」填上 API Key 和模型，回来就能开始。
                <button type="button" className="link-btn" onClick={() => navigate('/settings')}>
                  去填写 →
                </button>
              </>
            )}
          </div>
        </div>
        <div className="action-btns">
          <Button variant="ghost" icon="refresh" onClick={onReextract}>
            重新读一遍报告
          </Button>
          <Button variant="primary" icon="sparkles" disabled={!llmReady} onClick={onRewrite}>
            {task.chunks.some((c) => c.status === 'done') ? '继续改写剩余部分' : '开始改写'}
          </Button>
        </div>
      </section>
    );
  }

  if (task.status === 'rewritten') {
    const ready = task.chunks.some((c) => c.status === 'done');
    return (
      <section className="card action-bar">
        <div className="action-text">
          <div className="action-title">{failedParas > 0 ? `还有 ${failedParas} 段没通过检查` : `改完了，${task.diagnosis?.target_count ?? ''} 段都通过了检查`}</div>
          <div className="action-sub">
            {failedParas > 0
              ? '可以先写回已经通过的段落，没过的保持原文不动；也可以点「重试失败段落」，只补没过的那些，已经改好的不会重复消耗。'
              : task.mode === 'single'
                ? '下一步把改好的文字放回 Word 原稿：字体、行距、图表和引用角标都不会变。'
                : '下一步生成「影分身测试稿」：每段 10 个版本，标黄并写上批注。把它送去检测，拿到新报告后再回来做最后一步。'}
          </div>
        </div>
        <div className="action-btns">
          {failedParas > 0 ? (
            <Button variant="secondary" icon="refresh" onClick={onRewrite}>
              重试失败段落
            </Button>
          ) : null}
          <Button variant="primary" icon="download" disabled={!ready} onClick={onApply}>
            写回 Word 文档
          </Button>
        </div>
      </section>
    );
  }

  if (task.status === 'done' || task.status === 'harvested') {
    const harvest = task.status === 'harvested';
    return (
      <section className="card action-bar success">
        <div className="action-text">
          <div className="action-title">{harvest ? '收割完成，终稿已经生成' : 'Word 文档已经生成好了'}</div>
          <div className="action-sub">
            {harvest
              ? `已经从回传报告里给每段挑出最好的一版，标黄和批注都清掉了：${task.harvest?.cleared}/${task.harvest?.total} 段完全没被标红。`
              : task.mode === 'single'
                ? '把这份单项版重新送检就行。如果还有个别段落标红，可以新建一个任务专门改那几段。'
                : '把「影分身十版本」送去知网 / 维普检测，下载新报告，拖到右边的「送检后收割」里，它会自动挑出没被标红的版本。'}
          </div>
        </div>
        <div className="action-btns">
          <Button variant="secondary" icon="folder" onClick={onOpenOutputs}>
            打开输出文件夹
          </Button>
          <Button
            variant="ghost"
            icon="refresh"
            onClick={() => {
              if (task.chunks.some((c) => c.failedIdxs && c.failedIdxs.length > 0)) {
                toast('还有个别段落没改好，重新生成时这些段落会保留原文', 'warn');
              }
              onApply();
            }}
          >
            再生成一次
          </Button>
        </div>
      </section>
    );
  }

  return null;
}

/* ───────────────────────── 段落条目 ───────────────────────── */

function ParagraphItem({ p, mode, variants }: { p: RedParagraph; mode: Task['mode']; variants?: RewriteVariant[] }) {
  const [expanded, setExpanded] = useState(false);
  const [showRewrite, setShowRewrite] = useState(false);
  const [vi, setVi] = useState(0);
  const hasRewrite = !!variants && variants.length > 0;
  const active = hasRewrite ? variants![Math.min(vi, variants!.length - 1)] : null;
  const risk = p.final_risk ?? p.ai_prob ?? (p.red_pct !== undefined ? p.red_pct : null);
  const isRed = p.cat === 'red';

  return (
    <article className="para-item">
      <div className="para-top">
        <span className="para-idx mono">#{p.idx}</span>
        <Badge tone={isRed ? 'red' : 'amber'} dot title={isRed ? '平台觉得这段最像 AI 写的，要重点改' : '平台觉得这段有点像 AI，没那么严重'}>
          {isRed ? '标红 · 重点改' : '标橙 · 顺手改'}
        </Badge>
        {risk !== null ? (
          <span className="para-risk" title="检测平台给出的疑似 AI 比例，越高越该改">
            疑似 {pct(risk)}
          </span>
        ) : null}
        {p.sec ? (
          <span className="para-sec truncate" title={p.sec}>
            {p.sec}
          </span>
        ) : (
          <span className="spacer" />
        )}
        {hasRewrite ? (
          <button type="button" className={`para-toggle rewritten ${showRewrite ? 'on' : ''}`} onClick={() => setShowRewrite((v) => !v)}>
            <Icon name="checkCircle" size={14} />
            改好了{mode === 'clone10' ? ` · ${variants!.length} 版` : ''}
            <Icon name={showRewrite ? 'chevronDown' : 'chevronRight'} size={13} />
          </button>
        ) : (
          <span className="para-pending">还没改</span>
        )}
      </div>

      <div className={`para-text selectable ${expanded ? '' : 'clamp-3'}`}>{p.orig_text}</div>
      {p.orig_text.length > 108 ? (
        <button type="button" className="para-more" onClick={() => setExpanded((v) => !v)}>
          {expanded ? '收起原文' : '展开原文'}
        </button>
      ) : null}

      {hasRewrite && showRewrite && active ? (
        <div className="rewrite-box">
          {mode === 'clone10' && variants!.length > 1 ? (
            <div className="variant-tabs" role="tablist">
              {variants!.map((v, i) => (
                <button key={i} type="button" role="tab" aria-selected={i === vi} className={`variant-tab ${i === vi ? 'on' : ''}`} onClick={() => setVi(i)} title={v.style}>
                  {v.style.split('-')[0] || `版本 ${i + 1}`}
                </button>
              ))}
            </div>
          ) : null}
          <div className="rewrite-style">
            <Icon name="sparkles" size={13} />
            {active.style}
            <InfoTip text="这是这一版用的写法风格。编号对应 10 种不同的句式思路，比如「本科朴素直叙」就是像本科生平时写论文那样平实地说；送检时看哪种更合平台胃口。" />
            {mode === 'clone10' ? <span className="rewrite-pos">第 {Math.min(vi, variants!.length - 1) + 1} / {variants!.length} 版</span> : null}
          </div>
          <div className="rewrite-text selectable">{active.text}</div>
        </div>
      ) : null}
    </article>
  );
}

/* ───────────────────────── 收割卡片 ───────────────────────── */

function HarvestCard({ task, busy, onPick }: { task: Task; busy: boolean; onPick: (p: string) => void }) {
  const h = task.harvest;
  const ready = ['done', 'harvested'].includes(task.status) && !busy;
  const styles = useMemo(() => {
    if (!h) return [];
    return Object.entries(h.style_winrates)
      .map(([style, verdicts]) => {
        const pass = verdicts.PASS_FULL ?? 0;
        const total = Object.values(verdicts).reduce((a, b) => a + b, 0);
        return { style, pass, total };
      })
      .filter((s) => s.total > 0)
      .sort((a, b) => b.pass - a.pass || b.pass / b.total - a.pass / a.total)
      .slice(0, 5);
  }, [h]);
  const maxPass = Math.max(1, ...styles.map((s) => s.pass));

  if (h) {
    const rate = h.total > 0 ? h.cleared / h.total : 0;
    return (
      <section className="card harvest-card">
        <div className="card-head">
          <div>
            <div className="card-title">
              <Icon name="scissors" size={16} />
              收割结果（十保一）
              <InfoTip text="「十保一」就是每段给你 10 种写法一起送检，只要有一个没被标红就算过关。这里是从新报告里逐段比对后留下的结果。" />
            </div>
            <div className="card-sub truncate" title={task.harvestReportName}>
              回传报告：{task.harvestReportName}
            </div>
          </div>
        </div>
        <div className="harvest-summary">
          <div className="harvest-big">
            <span className="harvest-num">{h.cleared}</span>
            <span className="harvest-of">/ {h.total} 段</span>
          </div>
          <div className="harvest-label">段完全没被标红（过关）</div>
          <ProgressBar value={h.cleared} max={Math.max(1, h.total)} tone={rate >= 1 ? 'green' : 'violet'} />
          {h.stubborn.length > 0 ? (
            <div className="harvest-stubborn">
              <div className="hs-title">还有 {h.stubborn.length} 段被标红了（终稿里保留的是相对最好的一版，可以再单独处理它们）</div>
              {h.stubborn.slice(0, 5).map((s) => (
                <div key={s.idx} className="hs-row">
                  <span className="mono">#{s.idx}</span>
                  <span className="hs-best">保留 {s.best_clone}</span>
                  <span className="hs-verdict">{verdictText(s.verdict)}</span>
                  <span className="mono hs-pct">{Math.round(s.black_pct * 100)}% 黑</span>
                </div>
              ))}
              {h.stubborn.length > 5 ? <div className="hs-more">其余 {h.stubborn.length - 5} 段都记在「收割统计.json」里</div> : null}
            </div>
          ) : null}
          {styles.length > 0 ? (
            <div className="harvest-styles">
              <div className="hs-title">
                10 种写法各自过关的次数
                <InfoTip text="每种写法在所有段落里拿到「完全没被标红」的次数。次数越多，说明这种写法越对平台胃口。" />
              </div>
              {styles.map((s) => (
                <div key={s.style} className="style-row">
                  <span className="style-name truncate" title={s.style}>
                    {s.style}
                  </span>
                  <span className="style-bar">
                    <i style={{ width: `${Math.round((s.pass / maxPass) * 100)}%` }} />
                  </span>
                  <span className="style-num mono">{s.pass}</span>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div className="harvest-again">
          <DropZone kind="returned" compact title="换一份新报告重新挑" hint="把新报告拖到这里，或点击选择文件" onPicked={onPick} disabled={!ready} />
        </div>
      </section>
    );
  }

  return (
    <section className="card harvest-card">
      <div className="card-head">
        <div>
          <div className="card-title">
            <Icon name="scissors" size={16} />
            送检后收割（十保一）
            <InfoTip text="把影分身测试稿送去检测，拿到新报告后拖进来：它会逐段挑出「完全没被标红」的那一版留下，删掉其余版本，并清掉标黄和批注。" />
          </div>
          <div className="card-sub">把新报告拖进来，自动给每段留下没被标红的那版，并清掉标黄和批注</div>
        </div>
      </div>
      <div className="harvest-pad">
        {ready ? (
          <DropZone kind="returned" compact title="把回传的新报告拖到这里" hint="支持 .zip / .html / .pdf，放进来就自动开始收割" onPicked={onPick} />
        ) : (
          <div className="harvest-locked">
            <Icon name="info" size={15} />
            <span>{busy ? '当前这一步结束后就能收割' : '先完成「写回 Word」，把生成的测试稿送去检测；拿到新报告后，再回来把报告拖到这里。'}</span>
          </div>
        )}
      </div>
    </section>
  );
}

function InfoRow({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="info-row">
      <span className="info-k">{k}</span>
      <span className={`info-v ${mono ? 'mono' : ''}`} title={v}>
        {v}
      </span>
    </div>
  );
}
