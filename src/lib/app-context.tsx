import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { AppInfo, PythonDetectResult, Settings, Task, TaskSummary } from '../../shared/types';
import { api } from './api';
import { summarize } from './format';

interface AppContextValue {
  info: AppInfo | null;
  settings: Settings | null;
  tasks: TaskSummary[];
  python: PythonDetectResult | null;
  theme: 'light' | 'dark';
  guideOpen: boolean;
  openGuide: () => void;
  closeGuide: (markOnboarded?: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => Promise<Settings>;
  refreshTasks: () => Promise<void>;
  refreshPython: (pythonPath?: string) => Promise<PythonDetectResult | null>;
  setPython: (p: PythonDetectResult | null) => void;
}

const AppCtx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppCtx);
  if (!ctx) throw new Error('AppContext 未初始化');
  return ctx;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [python, setPython] = useState<PythonDetectResult | null>(null);
  const [systemDark, setSystemDark] = useState<boolean>(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [guideOpen, setGuideOpen] = useState(false);
  const [autoGuideChecked, setAutoGuideChecked] = useState(false);

  const refreshTasks = useCallback(async () => {
    try {
      setTasks(await api.tasks.list());
    } catch {
      /* 忽略瞬时读取失败，事件通道会继续更新 */
    }
  }, []);

  const refreshPython = useCallback(async (pythonPath?: string) => {
    try {
      const r = await api.python.check(pythonPath);
      setPython(r);
      return r;
    } catch (e) {
      const r: PythonDetectResult = {
        ok: false,
        path: '',
        version: '',
        deps: { docx: false, lxml: false, bs4: false, pymupdf: false },
        missing: ['python-docx', 'lxml', 'beautifulsoup4', 'PyMuPDF'],
        error: (e as Error).message,
      };
      setPython(r);
      return r;
    }
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const next = await api.settings.set(patch);
    setSettings(next);
    return next;
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [i, s] = await Promise.all([api.app.info(), api.settings.get()]);
        if (!alive) return;
        setInfo(i);
        setSettings(s);
        await Promise.all([refreshTasks(), refreshPython(s.pythonPath)]);
      } catch {
        /* 首屏读取失败时页面会显示占位状态 */
      }
    })();
    const off = api.events.onTask((t: Task) => {
      const s = summarize(t);
      setTasks((prev) => {
        const exists = prev.some((x) => x.id === s.id);
        const next = exists ? prev.map((x) => (x.id === s.id ? s : x)) : [s, ...prev];
        return next.sort((a, b) => b.createdAt - a.createdAt);
      });
    });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMq = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onMq);
    return () => {
      alive = false;
      off();
      mq.removeEventListener('change', onMq);
    };
  }, [refreshPython, refreshTasks]);

  const theme: 'light' | 'dark' = settings?.theme === 'light' ? 'light' : settings?.theme === 'dark' ? 'dark' : systemDark ? 'dark' : 'light';

  // 首次启动自动弹出新手指引（设置读取完成后只判断一次）
  useEffect(() => {
    if (!settings || autoGuideChecked) return;
    setAutoGuideChecked(true);
    if (!settings.onboarded) setGuideOpen(true);
  }, [settings, autoGuideChecked]);

  const openGuide = useCallback(() => setGuideOpen(true), []);
  const closeGuide = useCallback(
    (markOnboarded = true) => {
      setGuideOpen(false);
      if (markOnboarded) {
        void updateSettings({ onboarded: true }).catch(() => undefined);
      }
    },
    [updateSettings],
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const value = useMemo<AppContextValue>(
    () => ({ info, settings, tasks, python, theme, guideOpen, openGuide, closeGuide, updateSettings, refreshTasks, refreshPython, setPython }),
    [info, settings, tasks, python, theme, guideOpen, openGuide, closeGuide, updateSettings, refreshTasks, refreshPython],
  );

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
