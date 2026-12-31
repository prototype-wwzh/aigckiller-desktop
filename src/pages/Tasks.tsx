import { useMemo, useState } from 'react';
import type { TaskStatus, TaskSummary } from '../../shared/types';
import { useApp } from '../lib/app-context';
import { navigate } from '../lib/router';
import { TaskRow } from '../components/TaskRow';
import { Button, EmptyState } from '../components/ui';
import { Icon } from '../components/Icons';

type FilterKey = 'all' | 'active' | 'todo' | 'done' | 'failed';

const GROUPS: Record<FilterKey, TaskStatus[] | null> = {
  all: null,
  active: ['created', 'extracting', 'rewriting', 'applying', 'harvesting'],
  todo: ['extracted', 'rewritten'],
  done: ['done', 'harvested'],
  failed: ['extract_failed', 'failed'],
};

const FILTER_LABEL: Record<FilterKey, string> = {
  all: '全部',
  active: '进行中',
  todo: '等你操作',
  done: '已完成',
  failed: '出了点问题',
};

export function TasksPage() {
  const { tasks, refreshTasks } = useApp();
  const [filter, setFilter] = useState<FilterKey>('all');
  const [q, setQ] = useState('');

  const counts = useMemo(() => {
    const c: Record<FilterKey, number> = { all: tasks.length, active: 0, todo: 0, done: 0, failed: 0 };
    for (const t of tasks) {
      (Object.keys(GROUPS) as FilterKey[]).forEach((k) => {
        const g = GROUPS[k];
        if (g && g.includes(t.status)) c[k] += 1;
      });
    }
    return c;
  }, [tasks]);

  const list = useMemo(() => {
    const g = GROUPS[filter];
    const kw = q.trim().toLowerCase();
    return tasks.filter((t: TaskSummary) => (!g || g.includes(t.status)) && (!kw || t.title.toLowerCase().includes(kw)));
  }, [tasks, filter, q]);

  return (
    <div className="page page-enter">
      <div className="page-head">
        <div>
          <h1>任务记录</h1>
          <div className="sub">共 {tasks.length} 个任务。点任意一行查看进度；论文副本、改好的内容和生成的 Word 都存在这台电脑上。</div>
        </div>
        <div className="page-head-actions">
          <Button variant="ghost" icon="refresh" size="icon" title="刷新列表" aria-label="刷新列表" onClick={() => void refreshTasks()} />
          <Button variant="primary" icon="plus" onClick={() => navigate('/new')}>
            新建任务
          </Button>
        </div>
      </div>

      <div className="tasks-toolbar">
        <div className="chips" role="tablist">
          {(Object.keys(FILTER_LABEL) as FilterKey[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>
              {FILTER_LABEL[k]}
              <span className="n">{counts[k]}</span>
            </button>
          ))}
        </div>
        <div className="search-box">
          <Icon name="search" size={15} />
          <input className="search-input" placeholder="按论文标题搜索" value={q} onChange={(e) => setQ(e.target.value)} aria-label="搜索任务" />
          {q ? (
            <button type="button" className="search-clear" aria-label="清空搜索" onClick={() => setQ('')}>
              <Icon name="x" size={13} />
            </button>
          ) : null}
        </div>
      </div>

      {list.length > 0 ? (
        <div className="card task-list">
          {list.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
        </div>
      ) : tasks.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="layers"
            title="还没有任务"
            desc="新建一个任务，把论文原稿与检测报告交给 AIGCkiller 处理。"
            action={
              <Button variant="primary" icon="plus" onClick={() => navigate('/new')}>
                新建任务
              </Button>
            }
          />
        </div>
      ) : (
        <div className="card">
          <EmptyState icon="search" title="没有符合条件的任务" desc="换一个筛选条件或清空搜索关键词试试。" />
        </div>
      )}
    </div>
  );
}
