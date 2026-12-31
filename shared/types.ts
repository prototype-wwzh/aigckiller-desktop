/** 渲染进程与主进程共用的数据类型定义 */

export type Platform = 'cnki' | 'cqvip';
export type RewriteMode = 'single' | 'clone10';
export type ThemeMode = 'system' | 'light' | 'dark';

export type TaskStatus =
  | 'created'
  | 'extracting'
  | 'extracted'
  | 'extract_failed'
  | 'rewriting'
  | 'rewritten'
  | 'applying'
  | 'done'
  | 'harvesting'
  | 'harvested'
  | 'failed';

export type BusyKind = 'extract' | 'rewrite' | 'apply' | 'harvest';

export interface Diagnosis {
  platform: Platform;
  report_mode: string;
  red_count: number;
  medium_count: number;
  black_count: number;
  target_count: number;
  target_chars: number;
  estimated_clone10_chars: number;
  medium_indices: number[];
  unmatched_red_spans_likely_tables: unknown[];
}

export interface RedParagraph {
  idx: number;
  sec: string;
  orig_text: string;
  cat: 'red' | 'medium' | 'black';
  ai_prob?: number | null;
  final_risk?: number | null;
  roles?: string[];
  red_pct?: number;
  medium_pct?: number;
}

export type ChunkStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped';

export interface ChunkState {
  index: number;
  paraIdxs: number[];
  status: ChunkStatus;
  attempts: number;
  error?: string;
  failedIdxs?: number[];
}

export interface LogEvent {
  t: number;
  level: 'info' | 'success' | 'warn' | 'error';
  text: string;
}

export interface OutputFile {
  name: string;
  path: string;
  kind: 'single' | 'clone10' | 'harvest' | 'summary';
  size: number;
  createdAt: number;
}

export interface RewriteVariant {
  style: string;
  text: string;
}

export interface HarvestStubborn {
  idx: number;
  best_clone: string;
  verdict: string;
  black_pct: number;
  medium_pct: number;
}

export interface HarvestSummary {
  platform: Platform;
  cleared: number;
  total: number;
  stubborn: HarvestStubborn[];
  style_winrates: Record<string, Record<string, number>>;
  selections: Record<
    string,
    {
      status: string;
      chosen_clone: string;
      chosen_style: string;
      verdict: string;
      black_pct: number;
      full_pass_clones: string[];
    }
  >;
}

export interface TaskProgress {
  label: string;
  done: number;
  total: number;
}

export interface RewriteStats {
  totalParas: number;
  doneParas: number;
  failedParas: number;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  startedAt?: number;
  finishedAt?: number;
}

export interface Task {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  platform: Platform;
  mode: RewriteMode;
  includeMedium: boolean;
  chunkCount: number;
  splitMaxChars: number;
  paperName: string;
  reportName: string;
  paperPath: string;
  reportPath: string;
  status: TaskStatus;
  busy: BusyKind | null;
  diagnosis?: Diagnosis;
  paragraphs: RedParagraph[];
  chunks: ChunkState[];
  progress?: TaskProgress;
  log: LogEvent[];
  error?: string;
  outputs: OutputFile[];
  harvest?: HarvestSummary;
  harvestReportName?: string;
  rewriteStats?: RewriteStats;
  /** 改写结果（供详情页对照查看），键为段落 idx */
  rewrites?: Record<string, RewriteVariant[]>;
}

export interface TaskSummary {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  platform: Platform;
  mode: RewriteMode;
  status: TaskStatus;
  busy: BusyKind | null;
  targetCount: number;
  redCount: number;
  mediumCount: number;
  outputCount: number;
  doneParas: number;
  totalParas: number;
  cleared?: number;
  harvestTotal?: number;
}

export interface LlmSettings {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  concurrency: number;
  repairRounds: number;
  timeoutSec: number;
}

export interface Settings {
  theme: ThemeMode;
  llm: LlmSettings;
  pythonPath: string;
  splitEnabled: boolean;
  /** 是否允许外部 Agent 通过本机 HTTP API / MCP 接入（默认关闭，仅监听 127.0.0.1） */
  apiEnabled: boolean;
  /** 是否已经看过首次启动的新手指引（看过或跳过都置为 true，可在侧栏随时重看） */
  onboarded: boolean;
}

export interface ApiServerInfo {
  enabled: boolean;
  running: boolean;
  url: string;
  port: number;
  token: string;
  connectionFile: string;
  mcpEntryPath: string;
}

export interface PythonDetectResult {
  ok: boolean;
  path: string;
  version: string;
  deps: { docx: boolean; lxml: boolean; bs4: boolean; pymupdf: boolean };
  missing: string[];
  error?: string;
}

export interface AppInfo {
  version: string;
  name: string;
  userData: string;
  dataDir: string;
  isDev: boolean;
  platform: NodeJS.Platform;
}

export interface RuleDocInfo {
  id: string;
  group: string;
  title: string;
  desc: string;
}

export interface NewTaskInput {
  platform: Platform;
  mode: RewriteMode;
  includeMedium: boolean;
  chunkCount: number;
  splitMaxChars: number;
  title?: string;
  paperPath: string;
  reportPath: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface LlmTestResult {
  ok: boolean;
  message: string;
  models: string[];
}

export type LegalDocKey = 'summary' | 'license' | 'copyright' | 'thirdParty' | 'readme' | 'verify';
export type LegalDocs = Record<LegalDocKey, string>;
export type OfficialLinkKey = 'repo' | 'releases' | 'issues' | 'upstream' | 'license';

export interface DesktopApi {
  app: {
    info(): Promise<AppInfo>;
    legal(): Promise<LegalDocs>;
    openOfficial(key: OfficialLinkKey): Promise<void>;
    openLegalFolder(): Promise<void>;
  };
  settings: { get(): Promise<Settings>; set(patch: Partial<Settings>): Promise<Settings> };
  python: {
    check(pythonPath?: string): Promise<PythonDetectResult>;
    pick(): Promise<string | null>;
    install(): Promise<PythonDetectResult>;
    onInstallLog(cb: (line: string) => void): () => void;
  };
  llm: {
    test(llm?: Partial<LlmSettings>): Promise<LlmTestResult>;
    models(llm?: Partial<LlmSettings>): Promise<{ ok: boolean; models: string[]; message: string }>;
  };
  dialog: { pick(kind: 'paper' | 'report' | 'returned'): Promise<string | null> };
  files: { show(p: string): Promise<void>; open(p: string): Promise<string>; openTaskDir(id: string): Promise<void> };
  tasks: {
    list(): Promise<TaskSummary[]>;
    get(id: string): Promise<Task>;
    create(input: NewTaskInput): Promise<Task>;
    extract(id: string, includeMedium?: boolean): Promise<boolean>;
    rewrite(id: string): Promise<boolean>;
    apply(id: string): Promise<boolean>;
    harvest(id: string, reportPath: string): Promise<boolean>;
    cancel(id: string): Promise<void>;
    remove(id: string): Promise<void>;
  };
  rules: { list(): Promise<RuleDocInfo[]>; read(id: string): Promise<{ info: RuleDocInfo; markdown: string }> };
  apiServer: {
    status(): Promise<ApiServerInfo>;
    setEnabled(enabled: boolean): Promise<ApiServerInfo>;
    rotateToken(): Promise<ApiServerInfo>;
  };
  win: { minimize(): void; toggleMax(): void; close(): void; onState(cb: (s: { maximized: boolean }) => void): () => void };
  events: { onTask(cb: (t: Task) => void): () => void };
  pathForFile(file: File): string;
}
