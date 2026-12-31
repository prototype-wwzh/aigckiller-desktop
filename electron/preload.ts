import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { DesktopApi, Task } from '../shared/types';

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const r = (await ipcRenderer.invoke(channel, ...args)) as { ok: boolean; data?: T; error?: string };
  if (!r || !r.ok) throw new Error(r?.error || '操作失败');
  return r.data as T;
}

function on<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: unknown, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: DesktopApi = {
  app: {
    info: () => invoke('app:info'),
    legal: () => invoke('app:legal'),
    openOfficial: (key) => invoke('app:openOfficial', key),
    openLegalFolder: () => invoke('app:openLegalFolder'),
  },
  settings: {
    get: () => invoke('settings:get'),
    set: (patch) => invoke('settings:set', patch),
  },
  python: {
    check: (pythonPath) => invoke('python:check', pythonPath),
    pick: () => invoke('python:pick'),
    install: () => invoke('python:install'),
    onInstallLog: (cb) => on<string>('python:install-log', cb),
  },
  llm: {
    test: (llm) => invoke('llm:test', llm),
    models: (llm) => invoke('llm:models', llm),
  },
  dialog: { pick: (kind) => invoke('dialog:pick', kind) },
  files: {
    show: (p) => invoke('files:show', p),
    open: (p) => invoke('files:open', p),
    openTaskDir: (id) => invoke('files:openTaskDir', id),
  },
  tasks: {
    list: () => invoke('tasks:list'),
    get: (id) => invoke('tasks:get', id),
    create: (input) => invoke('tasks:create', input),
    extract: (id, includeMedium) => invoke('tasks:extract', id, includeMedium),
    rewrite: (id) => invoke('tasks:rewrite', id),
    apply: (id) => invoke('tasks:apply', id),
    harvest: (id, reportPath) => invoke('tasks:harvest', id, reportPath),
    cancel: (id) => invoke('tasks:cancel', id),
    remove: (id) => invoke('tasks:remove', id),
  },
  rules: {
    list: () => invoke('rules:list'),
    read: (id) => invoke('rules:read', id),
  },
  apiServer: {
    status: () => invoke('apiServer:status'),
    setEnabled: (enabled) => invoke('apiServer:setEnabled', enabled),
    rotateToken: () => invoke('apiServer:rotateToken'),
  },
  win: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMax: () => ipcRenderer.send('win:toggleMax'),
    close: () => ipcRenderer.send('win:close'),
    onState: (cb) => on<{ maximized: boolean }>('window:state', cb),
  },
  events: {
    onTask: (cb) => on<Task>('task:update', cb),
  },
  pathForFile: (file) => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('api', api);
