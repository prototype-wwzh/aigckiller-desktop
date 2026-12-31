import { useState } from 'react';
import { useApp } from '../lib/app-context';
import { navigate, type Route } from '../lib/router';
import { Icon, type IconName } from './Icons';
import { LegalModal } from './LegalModal';

interface NavDef {
  key: Route['name'];
  label: string;
  icon: IconName;
  path: string;
  match: (r: Route) => boolean;
}

const NAV: NavDef[] = [
  { key: 'home', label: '首页', icon: 'home', path: '/', match: (r) => r.name === 'home' },
  { key: 'tasks', label: '任务记录', icon: 'layers', path: '/tasks', match: (r) => r.name === 'tasks' || r.name === 'task' },
  { key: 'guide', label: '使用指南', icon: 'bookOpen', path: '/guide', match: (r) => r.name === 'guide' },
  { key: 'rules', label: '规则库', icon: 'book', path: '/rules', match: (r) => r.name === 'rules' },
  { key: 'settings', label: '设置', icon: 'settings', path: '/settings', match: (r) => r.name === 'settings' },
];

export function Sidebar({ route }: { route: Route }) {
  const { info, settings, python, tasks, openGuide } = useApp();
  const [legalOpen, setLegalOpen] = useState(false);

  let pyText = '正在检测运行环境…';
  let pyTone = '';
  if (python) {
    if (python.ok && python.missing.length === 0) {
      pyText = `Python ${python.version} · 已就绪`;
      pyTone = 'ok';
    } else if (python.ok) {
      pyText = `还差 ${python.missing.length} 个 Python 工具包`;
      pyTone = 'warn';
    } else {
      pyText = '还没找到 Python';
      pyTone = 'warn';
    }
  }

  const llmReady = !!(settings?.llm.apiKey && settings?.llm.model);
  const llmText = llmReady ? `模型 ${settings?.llm.model}` : '还没填模型接口';

  return (
    <aside className="sidebar">
      <button type="button" className="sidebar-new" onClick={() => navigate('/new')}>
        <Icon name="plus" size={16} stroke={2.2} />
        新建任务
      </button>
      <div className="sidebar-label">工作区</div>
      <nav className="nav" aria-label="主导航">
        {NAV.map((n) => (
          <button key={n.key} type="button" className={`nav-item ${n.match(route) ? 'active' : ''}`} aria-current={n.match(route) ? 'page' : undefined} onClick={() => navigate(n.path)}>
            <Icon name={n.icon} size={17} />
            <span>{n.label}</span>
            {n.key === 'tasks' && tasks.length > 0 ? <span className="nav-count">{tasks.length}</span> : null}
          </button>
        ))}
      </nav>
      <div className="sidebar-foot">
        <button type="button" className="sidebar-guide" onClick={openGuide}>
          <Icon name="help" size={15} />
          <span>新手指引</span>
          <span className="sidebar-guide-sub">1 分钟看懂</span>
        </button>
        <button type="button" className="env-row env-btn" title="运行环境" onClick={() => navigate('/settings')}>
          <span className={`env-dot ${pyTone}`} />
          <span className="truncate">{pyText}</span>
        </button>
        <button type="button" className="env-row env-btn" title="模型服务" onClick={() => navigate('/settings')}>
          <span className={`env-dot ${llmReady ? 'ok' : 'warn'}`} />
          <span className="truncate">{llmText}</span>
        </button>
        <button
          type="button"
          className="sidebar-ver sidebar-ver-btn"
          title="点击查看许可、版权与免责声明（个人与团体免费 · 禁售禁改）"
          onClick={() => setLegalOpen(true)}
        >
          版本 {info?.version ?? '—'} · © prototype-wwzh
        </button>
      </div>
      <LegalModal open={legalOpen} onClose={() => setLegalOpen(false)} />
    </aside>
  );
}
