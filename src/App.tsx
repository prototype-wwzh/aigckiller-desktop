import { useEffect, useRef } from 'react';
import { AppProvider } from './lib/app-context';
import { useRoute, type Route } from './lib/router';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { ToastProvider } from './components/ui';
import { HomePage } from './pages/Home';
import { TasksPage } from './pages/Tasks';
import { NewTaskPage } from './pages/NewTask';
import { TaskDetailPage } from './pages/TaskDetail';
import { GuidePage } from './pages/Guide';
import { GuideModal } from './components/GuideModal';
import { RulesPage } from './pages/Rules';
import { SettingsPage } from './pages/Settings';

function pageTitle(r: Route): string {
  switch (r.name) {
    case 'home':
      return '首页';
    case 'tasks':
      return '任务记录';
    case 'task':
      return '任务详情';
    case 'new':
      return '新建任务';
    case 'guide':
      return '使用指南';
    case 'rules':
      return '规则库';
    case 'settings':
      return '设置';
  }
}

function Shell() {
  const route = useRoute();
  const scrollRef = useRef<HTMLDivElement>(null);
  const key = route.name + ('id' in route && route.id ? `:${route.id}` : '');

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [key]);

  return (
    <div className="app-shell">
      <TitleBar page={pageTitle(route)} />
      <div className="app-body">
        <Sidebar route={route} />
        <main className="main">
          <div className="page-scroll" ref={scrollRef}>
            {route.name === 'home' ? <HomePage /> : null}
            {route.name === 'tasks' ? <TasksPage /> : null}
            {route.name === 'task' ? <TaskDetailPage id={route.id} /> : null}
            {route.name === 'new' ? <NewTaskPage /> : null}
            {route.name === 'guide' ? <GuidePage /> : null}
            {route.name === 'rules' ? <RulesPage docId={route.id} /> : null}
            {route.name === 'settings' ? <SettingsPage /> : null}
          </div>
        </main>
      </div>
      <GuideModal />
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppProvider>
        <Shell />
      </AppProvider>
    </ToastProvider>
  );
}
