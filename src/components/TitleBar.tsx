import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Icon, LogoMark } from './Icons';

export function TitleBar({ page }: { page: string }) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    return api.win.onState((s) => setMaximized(s.maximized));
  }, []);

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <LogoMark size={17} className="mark" />
        <span>AIGCkiller</span>
        <span className="sep">/</span>
        <span className="page">{page}</span>
      </div>
      <div className="titlebar-drag" />
      <div className="win-controls">
        <button type="button" className="win-btn" title="最小化" aria-label="最小化" onClick={() => api.win.minimize()}>
          <Icon name="minimize" size={16} stroke={1.6} />
        </button>
        <button type="button" className="win-btn" title={maximized ? '向下还原' : '最大化'} aria-label={maximized ? '向下还原' : '最大化'} onClick={() => api.win.toggleMax()}>
          <Icon name={maximized ? 'restore' : 'maximize'} size={15} stroke={1.5} />
        </button>
        <button type="button" className="win-btn close" title="关闭" aria-label="关闭" onClick={() => api.win.close()}>
          <Icon name="x" size={16} stroke={1.6} />
        </button>
      </div>
    </header>
  );
}
