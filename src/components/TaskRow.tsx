import { formatSmartTime, modeText, platformText, statusMeta } from '../lib/format';
import { navigate } from '../lib/router';
import type { TaskSummary } from '../../shared/types';
import { Icon } from './Icons';
import { StatusPill } from './ui';

export function TaskRow({ task, showChevron = true }: { task: TaskSummary; showChevron?: boolean }) {
  const st = statusMeta(task.status);
  return (
    <button type="button" className="task-row" onClick={() => navigate(`/tasks/${task.id}`)}>
      <div className={`task-tile ${task.platform}`}>
        <Icon name={task.mode === 'clone10' ? 'layers' : 'wand'} size={18} />
      </div>
      <div className="task-main">
        <div className="task-title truncate" title={task.title}>
          {task.title}
        </div>
        <div className="task-meta">
          <span className={`platform-tag ${task.platform}`}>
            <i />
            {platformText(task.platform)}
          </span>
          <span className="dot-sep">·</span>
          <span>{modeText(task.mode)}</span>
          <span className="dot-sep">·</span>
          <span>{task.totalParas > 0 ? `要改 ${task.totalParas} 段` : '还没读报告'}</span>
          <span className="dot-sep">·</span>
          <span>{formatSmartTime(task.createdAt)}</span>
        </div>
      </div>
      <div className="task-side">
        {task.status === 'harvested' && task.harvestTotal ? (
          <span className="task-stat">
            过关 {task.cleared}/{task.harvestTotal}
          </span>
        ) : task.mode === 'clone10' && task.totalParas > 0 && (task.status === 'rewriting' || task.status === 'extracted' || task.status === 'rewritten' || task.status === 'done') ? (
          <span className="task-stat">
            已改 {task.doneParas}/{task.totalParas}
          </span>
        ) : null}
        <StatusPill label={st.label} tone={st.tone} pulse={st.pulse} />
      </div>
      {showChevron ? <Icon name="chevronRight" size={16} className="task-chevron" /> : null}
    </button>
  );
}
