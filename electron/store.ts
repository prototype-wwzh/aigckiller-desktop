import fs from 'node:fs';
import path from 'node:path';
import type { Settings, Task, TaskSummary } from '../shared/types';
import { ensureDir, readJson, writeJsonAtomic } from './util';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  llm: {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    apiKey: '',
    model: 'deepseek-chat',
    temperature: 0.7,
    maxTokens: 8192,
    concurrency: 3,
    repairRounds: 2,
    timeoutSec: 180,
  },
  pythonPath: '',
  splitEnabled: true,
  apiEnabled: false,
  onboarded: false,
};

export class Store {
  readonly dataDir: string;
  readonly tasksDir: string;
  private readonly settingsFile: string;
  private settings: Settings;

  constructor(userDataDir: string) {
    this.dataDir = path.join(userDataDir, 'data');
    this.tasksDir = path.join(this.dataDir, 'tasks');
    this.settingsFile = path.join(this.dataDir, 'settings.json');
    ensureDir(this.tasksDir);
    this.settings = this.loadSettings();
  }

  private loadSettings(): Settings {
    const raw = readJson<Partial<Settings>>(this.settingsFile, {});
    return {
      ...DEFAULT_SETTINGS,
      ...raw,
      llm: { ...DEFAULT_SETTINGS.llm, ...(raw.llm ?? {}) },
    };
  }

  getSettings(): Settings {
    return JSON.parse(JSON.stringify(this.settings)) as Settings;
  }

  updateSettings(patch: Partial<Settings>): Settings {
    const next: Settings = {
      ...this.settings,
      ...patch,
      llm: { ...this.settings.llm, ...(patch.llm ?? {}) },
    };
    this.settings = next;
    writeJsonAtomic(this.settingsFile, next);
    return this.getSettings();
  }

  taskDir(id: string): string {
    return path.join(this.tasksDir, id);
  }

  readTask(id: string): Task | null {
    // 任务 id 仅允许字母数字与连字符，防止路径穿越
    if (!/^[a-zA-Z0-9-]+$/.test(id)) return null;
    const file = path.join(this.taskDir(id), 'task.json');
    if (!fs.existsSync(file)) return null;
    return readJson<Task | null>(file, null);
  }

  writeTask(task: Task): void {
    if (!/^[a-zA-Z0-9-]+$/.test(task.id)) throw new Error('任务编号不正确');
    writeJsonAtomic(path.join(this.taskDir(task.id), 'task.json'), task);
  }

  listTaskIds(): string[] {
    if (!fs.existsSync(this.tasksDir)) return [];
    return fs
      .readdirSync(this.tasksDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  }

  listTasks(): Task[] {
    const tasks: Task[] = [];
    for (const id of this.listTaskIds()) {
      const t = this.readTask(id);
      if (t) tasks.push(t);
    }
    tasks.sort((a, b) => b.createdAt - a.createdAt);
    return tasks;
  }

  removeTask(id: string): void {
    if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('任务编号不正确');
    const dir = this.taskDir(id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function toSummary(t: Task): TaskSummary {
  const doneParas = t.chunks.reduce((n, c) => n + (c.status === 'done' ? c.paraIdxs.length : 0), 0);
  return {
    id: t.id,
    title: t.title,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    platform: t.platform,
    mode: t.mode,
    status: t.status,
    busy: t.busy,
    targetCount: t.diagnosis?.target_count ?? t.paragraphs.length,
    redCount: t.diagnosis?.red_count ?? 0,
    mediumCount: t.diagnosis?.medium_count ?? 0,
    outputCount: t.outputs.length,
    doneParas,
    totalParas: t.diagnosis?.target_count ?? 0,
    cleared: t.harvest?.cleared,
    harvestTotal: t.harvest?.total,
  };
}
