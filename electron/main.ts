import { app, BrowserWindow, dialog, ipcMain, Menu, shell, nativeTheme } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppInfo,
  LegalDocKey,
  LegalDocs,
  LlmSettings,
  LlmTestResult,
  NewTaskInput,
  PythonDetectResult,
  Settings,
  Task,
  TaskSummary,
} from '../shared/types';
import { Store, toSummary } from './store';
import { Pipeline } from './pipeline';
import { detectPython, ensureDependenciesInstalled } from './py';
import { listModels, testLlmConnection } from './llm';
import { listRules, readRule } from './rules';
import { LocalApiServer } from './local-api';
import { errorMessage } from './util';

// Windows 应用用户模型 ID 与安装器快捷方式（electron-builder appId）保持一致，确保任务栏图标分组与快捷方式正确关联
if (process.platform === 'win32') {
  app.setAppUserModelId('com.aigckiller.desktop');
}

// 用户数据目录固定为 ASCII 路径，避免中文路径在 Python 子进程中出问题；ACG_USERDATA 仅用于隔离测试
app.setPath('userData', process.env.ACG_USERDATA || path.join(app.getPath('appData'), 'AIGCkillerDesktop'));

let mainWindow: BrowserWindow | null = null;
let store: Store;
let pipeline: Pipeline;
let apiServer: LocalApiServer | null = null;

const ROOT = app.getAppPath();
const RENDERER_DIR = path.join(ROOT, 'dist');
const ICON = path.join(ROOT, 'resources', 'icon.png');

function createWindow(): void {
  const dark = nativeTheme.shouldUseDarkColors;
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 1000,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: dark ? '#15171C' : '#F3F4F6',
    title: 'AIGCkiller',
    icon: fs.existsSync(ICON) ? ICON : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.once('ready-to-show', () => mainWindow?.show());

  const pushState = () => mainWindow?.webContents.send('window:state', { maximized: !!mainWindow?.isMaximized() });
  mainWindow.on('maximize', pushState);
  mainWindow.on('unmaximize', pushState);
  mainWindow.on('enter-full-screen', pushState);
  mainWindow.on('leave-full-screen', pushState);

  // 打包后禁止误按刷新 / 开发者工具，保持原生桌面体验
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (app.isPackaged) {
      const key = input.key.toLowerCase();
      const reload = key === 'f5' || (input.control && key === 'r') || (input.control && input.shift && key === 'i') || key === 'f12';
      if (reload) event.preventDefault();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://') && !url.startsWith('http://localhost')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(RENDERER_DIR, 'index.html'));
}

function emitTask(task: Task): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('task:update', task);
  apiServer?.notifyTask(task);
}

function registerIpc(): void {
  const handle = <A extends unknown[], R>(channel: string, fn: (...args: A) => R | Promise<R>) => {
    ipcMain.handle(channel, async (_e, ...args) => {
      try {
        return { ok: true, data: await fn(...(args as A)) };
      } catch (err) {
        return { ok: false, error: errorMessage(err) };
      }
    });
  };

  handle('app:info', (): AppInfo => ({
    version: app.getVersion(),
    name: 'AIGCkiller',
    userData: app.getPath('userData'),
    dataDir: store.dataDir,
    isDev: !app.isPackaged,
    platform: process.platform,
  }));

  const OFFICIAL_URLS: Record<string, string> = {
    repo: 'https://github.com/prototype-wwzh/aigckiller-desktop',
    releases: 'https://github.com/prototype-wwzh/aigckiller-desktop/releases',
    issues: 'https://github.com/prototype-wwzh/aigckiller-desktop/issues',
    upstream: 'https://github.com/FuChuanPro/AIGCkiller',
    license: 'https://github.com/prototype-wwzh/aigckiller-desktop/blob/main/LICENSE',
  };

  handle('app:legal', (): LegalDocs => {
    const map: Record<LegalDocKey, string> = {
      license: 'LICENSE',
      summary: 'legal/LICENSE-SUMMARY-ZH.txt',
      copyright: 'legal/COPYRIGHT-AND-NOTICE.txt',
      thirdParty: 'legal/THIRD-PARTY-NOTICES.txt',
      readme: 'legal/READ-ME-FIRST.txt',
      verify: 'legal/VERIFY-SIGNATURE.txt',
    };
    const out = {} as LegalDocs;
    for (const k of Object.keys(map) as LegalDocKey[]) {
      const p = path.join(ROOT, map[k]);
      if (!fs.existsSync(p)) throw new Error(`缺少随软件附带的许可或声明文件：${map[k]}`);
      out[k] = fs.readFileSync(p, 'utf8');
    }
    return out;
  });

  handle('app:openOfficial', async (_e, key: string): Promise<void> => {
    // 严格白名单：只打开官方仓库、官方下载页与上游仓库，拒绝任意传入 URL
    const url = OFFICIAL_URLS[String(key)];
    if (!url) throw new Error('不允许打开该外部链接');
    await shell.openExternal(url);
  });

  handle('app:openLegalFolder', async (): Promise<void> => {
    const dir = path.join(ROOT, 'legal');
    if (!fs.existsSync(dir)) throw new Error('未找到随软件附带的许可文件夹');
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
  });

  handle('settings:get', () => store.getSettings());
  handle('settings:set', (patch: Partial<Settings>) => store.updateSettings(patch));

  handle('python:check', (pythonPath?: string): Promise<PythonDetectResult> => detectPython(pythonPath ?? store.getSettings().pythonPath));
  handle('python:pick', async (): Promise<string | null> => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: process.platform === 'win32' ? '选择 python.exe' : '选择 Python 解释器',
      properties: ['openFile'],
      ...(process.platform === 'win32' ? { filters: [{ name: 'Python 解释器', extensions: ['exe'] }] } : {}),
    });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });
  handle('python:install', async (): Promise<PythonDetectResult> => {
    const settings = store.getSettings();
    return ensureDependenciesInstalled(ROOT, settings.pythonPath, (line) => {
      mainWindow?.webContents.send('python:install-log', line);
    });
  });

  handle('llm:test', async (override?: Partial<LlmSettings>): Promise<LlmTestResult> => {
    const llm: LlmSettings = { ...store.getSettings().llm, ...(override ?? {}) };
    return testLlmConnection(llm);
  });
  handle('llm:models', async (override?: Partial<LlmSettings>): Promise<{ ok: boolean; models: string[]; message: string }> => {
    const llm: LlmSettings = { ...store.getSettings().llm, ...(override ?? {}) };
    try {
      const models = await listModels(llm.baseUrl, llm.apiKey);
      return { ok: true, models, message: `共 ${models.length} 个模型` };
    } catch (err) {
      return { ok: false, models: [], message: errorMessage(err) };
    }
  });

  handle('dialog:pick', async (kind: 'paper' | 'report' | 'returned'): Promise<string | null> => {
    const filters =
      kind === 'paper'
        ? [{ name: 'Word 论文原稿', extensions: ['docx'] }]
        : [{ name: '检测报告（压缩包 / 网页 / PDF）', extensions: ['zip', 'html', 'htm', 'pdf'] }];
    const title = kind === 'paper' ? '选择论文原稿（.docx）' : kind === 'returned' ? '选择送检后回传的检测报告' : '选择 AIGC 检测报告';
    const r = await dialog.showOpenDialog(mainWindow!, { title, properties: ['openFile'], filters });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  });

  handle('files:show', (p: string) => {
    if (p && fs.existsSync(p)) shell.showItemInFolder(p);
  });
  handle('files:open', async (p: string): Promise<string> => {
    if (!p || !fs.existsSync(p)) throw new Error('文件不存在，可能已被移动或删除');
    return shell.openPath(p);
  });
  handle('files:openTaskDir', async (id: string) => {
    const dir = store.taskDir(id);
    if (fs.existsSync(dir)) await shell.openPath(dir);
  });

  const withRewrites = (task: Task): Task => {
    if (task.chunks.length > 0) task.rewrites = pipeline.loadRewrites(task);
    return task;
  };

  handle('tasks:list', (): TaskSummary[] => store.listTasks().map(toSummary));
  handle('tasks:get', (id: string): Task => {
    const t = store.readTask(id);
    if (!t) throw new Error('任务不存在或已被删除');
    return withRewrites(t);
  });
  handle('tasks:create', (input: NewTaskInput): Task => {
    const task = pipeline.createTask(input);
    void pipeline.startExtract(task.id);
    return task;
  });
  handle('tasks:extract', (id: string, includeMedium?: boolean): boolean => {
    if (pipeline.isBusy(id)) throw new Error('该任务正在处理中，请等待完成或先取消');
    void pipeline.startExtract(id, includeMedium);
    return true;
  });
  handle('tasks:rewrite', (id: string): boolean => {
    if (pipeline.isBusy(id)) throw new Error('该任务正在处理中，请等待完成或先取消');
    const s = store.getSettings();
    if (!s.llm.baseUrl || !s.llm.apiKey) throw new Error('尚未配置模型服务，请先到「设置」填写 API 地址与 API Key');
    if (!s.llm.model) throw new Error('尚未选择模型，请先到「设置」填写模型名称');
    void pipeline.startRewrite(id);
    return true;
  });
  handle('tasks:apply', (id: string): boolean => {
    if (pipeline.isBusy(id)) throw new Error('该任务正在处理中，请等待完成或先取消');
    const t = store.readTask(id);
    if (!t) throw new Error('任务不存在或已被删除');
    if (!t.chunks.some((c) => c.status === 'done')) throw new Error('还没有通过校验的改写结果，请先完成改写');
    void pipeline.startApply(id);
    return true;
  });
  handle('tasks:harvest', (id: string, reportPath: string): boolean => {
    if (pipeline.isBusy(id)) throw new Error('该任务正在处理中，请等待完成或先取消');
    void pipeline.startHarvest(id, reportPath);
    return true;
  });
  handle('tasks:cancel', (id: string) => pipeline.cancel(id));
  handle('tasks:remove', (id: string) => pipeline.removeTask(id));

  handle('rules:list', () => listRules());
  handle('rules:read', (id: string) => readRule(ROOT, id));

  handle('apiServer:status', () => apiServer?.getInfo());
  handle('apiServer:setEnabled', async (enabled: boolean) => {
    if (!apiServer) throw new Error('本地 API 服务尚未初始化');
    store.updateSettings({ apiEnabled: enabled === true });
    if (enabled === true) return apiServer.start();
    await apiServer.stop();
    return apiServer.getInfo();
  });
  handle('apiServer:rotateToken', async () => {
    if (!apiServer) throw new Error('本地 API 服务尚未初始化');
    return apiServer.rotateToken();
  });

  ipcMain.on('win:minimize', () => mainWindow?.minimize());
  ipcMain.on('win:toggleMax', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('win:close', () => mainWindow?.close());
}

let quitPrepared = false;
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    store = new Store(app.getPath('userData'));
    pipeline = new Pipeline(store, ROOT, emitTask);
    apiServer = new LocalApiServer(app.getPath('userData'), store, pipeline, ROOT, app.getVersion());
    if (store.getSettings().apiEnabled) {
      apiServer.start().catch((err) => console.error('[local-api] 启动失败：', errorMessage(err)));
    }
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('before-quit', (event) => {
    if (quitPrepared || !pipeline) return;
    quitPrepared = true;
    event.preventDefault();
    // 先取消正在运行的任务并终止 Python 子进程、关闭本地 API 服务，落盘干净状态后再退出
    void Promise.allSettled([pipeline.shutdown(), apiServer ? apiServer.stop() : Promise.resolve()]).finally(() => app.quit());
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
