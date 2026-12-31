/** 对外（本地 HTTP API 与 MCP）开放给外部 Agent 的工具定义：HTTP 与 MCP 共用同一份清单，保证行为一致 */

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
    additionalProperties: false;
  };
}

export const TOOL_DEFS: ToolDefinition[] = [
  {
    name: 'check_environment',
    description: '检查运行环境：返回应用版本、Python 是否可用与缺失依赖、模型接口是否已配置、API 服务是否在线。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'install_python_deps',
    description: '为当前配置的 Python 解释器安装缺失的上游脚本依赖（python-docx、lxml、beautifulsoup4、PyMuPDF），装完自动复查并返回结果。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'test_llm_connection',
    description: '测试当前模型接口是否能连通；可选传入 baseUrl、apiKey、model 临时覆盖当前设置进行测试（不会自动保存）。',
    inputSchema: {
      type: 'object',
      properties: {
        baseUrl: { type: 'string', description: 'OpenAI 兼容接口地址，例如 https://api.deepseek.com 或服务商提供的 /v1 地址' },
        apiKey: { type: 'string', description: '接口密钥；不填则使用软件已保存的密钥' },
        model: { type: 'string', description: '模型名称' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_settings',
    description: '读取当前软件设置。出于安全考虑，返回中的 API Key 会被隐藏（apiKey 置空，hasApiKey 表示是否已填写）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'update_settings',
    description: '修改软件设置（仅允许白名单字段：主题、Python 路径、分卷开关，以及模型接口相关参数）。API 开关本身只能由用户在界面操作，调用时会被忽略并列入 ignoredFields。',
    inputSchema: {
      type: 'object',
      properties: {
        patch: {
          type: 'object',
          description: '要修改的设置项，例如 {"llm": {"model": "..."}, "pythonPath": "..."}',
          properties: {
            theme: { type: 'string', description: '主题：system（跟随系统）、light（浅色）、dark（深色）' },
            pythonPath: { type: 'string', description: 'Python 解释器路径，留空为自动探测' },
            splitEnabled: { type: 'boolean', description: '影分身是否允许按字数自动拆卷' },
            llm: { type: 'object', description: '模型接口子设置：provider、baseUrl、apiKey、model、temperature、maxTokens、concurrency、repairRounds、timeoutSec' },
          },
        },
      },
      required: ['patch'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_task',
    description: '新建改写任务并自动开始「解析报告」（与界面新建任务一致）。返回任务 id 与初始状态；后续用 wait_task 等待解析完成，再依次调用 start_rewrite、start_apply。',
    inputSchema: {
      type: 'object',
      properties: {
        paperPath: { type: 'string', description: '论文原稿 .docx 文件的绝对路径' },
        reportPath: { type: 'string', description: '检测报告文件的绝对路径，支持 .zip / .html / .htm / .pdf' },
        platform: { type: 'string', description: '报告平台：cnki（知网）或 cqvip（维普）' },
        mode: { type: 'string', description: '改写模式：single（极致单项）或 clone10（极致影分身十保一）' },
        title: { type: 'string', description: '可选任务名称，不填默认用原稿文件名' },
        includeMedium: { type: 'boolean', description: '是否连同标橙（中度疑似）段落一起改，默认 false' },
        chunkCount: { type: 'number', description: '分批数量（1–20），默认 6' },
        splitMaxChars: { type: 'number', description: '影分身分卷字数阈值，默认 95000，填 0 表示不拆卷' },
      },
      required: ['paperPath', 'reportPath', 'platform', 'mode'],
      additionalProperties: false,
    },
  },
  {
    name: 'start_rewrite',
    description: '开始改写（或继续改写剩余部分、重试未通过校验的段落）：逐块请求模型并运行官方校验器，自动回炉修复。已完成分块不会重复消耗模型额度。调用后用 wait_task 等待结束。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号（task-...）' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'start_apply',
    description: '把已通过校验的改写结果写回 Word 原稿（保留原排版），生成成品 .docx（影分身模式生成十版本标黄批注稿，可选自动分卷）。调用后用 wait_task 等待结束。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'start_harvest',
    description: '十保一收割（仅影分身模式）：根据送检后回传的检测报告逐段挑出全黑通过版本，清除标黄与批注，输出终稿与收割统计。调用后用 wait_task 等待结束。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号' },
        reportPath: { type: 'string', description: '送检后回传的检测报告绝对路径，支持 .zip / .html / .htm / .pdf' },
      },
      required: ['taskId', 'reportPath'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_tasks',
    description: '列出最近任务摘要（编号、标题、平台、模式、状态、目标段数、已完成段数、输出数量），不返回论文全文以节省上下文。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多返回多少条，默认 50，最大 200' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_task',
    description: '查询任务详情：状态、分块进度、错误原因、输出文件路径、收割统计与最近 50 条日志。默认不附带论文全文；如需对照原文与改写文本，把 includeRewrites 设为 true。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号' },
        includeRewrites: { type: 'boolean', description: '是否附带段落原文与改写文本对照，默认 false' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_task_logs',
    description: '读取任务日志（用于排查报错与查看校验回炉详情），按时间正序返回最近的日志条目。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号' },
        limit: { type: 'number', description: '最多返回最近多少条，默认 80，最大 400' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'wait_task',
    description: '阻塞等待某个任务当前步骤结束（忙碌标记清空即返回），避免反复轮询。返回结束后的状态、进度、输出文件与错误信息；超时则返回仍在运行的提示。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号' },
        timeoutSec: { type: 'number', description: '最长等待秒数，默认 600，范围 1–3600' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'cancel_task',
    description: '请求取消正在运行的任务：中断模型请求并终止 Python 子进程，已完成的结果保留。取消是异步安全停止，可用 wait_task 等待其完全停止。',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: '任务编号' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_rules',
    description: '列出内置的上游规则库文档目录（总控说明、知网 25 条规则、影分身矩阵、对比例句、维普规则、原始 README 等）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'read_rule',
    description: '按文档 id 读取规则库文档全文（Markdown 格式）。先调用 list_rules 获取可用的 id。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '规则文档 id，例如 cnki-rules、cqvip-rules、cnki-matrix、cqvip-matrix' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
];
