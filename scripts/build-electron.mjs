// 使用 esbuild 把主进程与预加载脚本打包为 CommonJS（dist-electron/*.cjs）
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outdir = path.join(root, 'dist-electron');
fs.rmSync(outdir, { recursive: true, force: true });

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  sourcemap: false,
  logLevel: 'warning',
  outExtension: { '.js': '.cjs' },
};

await build({ ...common, entryPoints: [path.join(root, 'electron/main.ts')], outfile: path.join(outdir, 'main.cjs') });
await build({ ...common, entryPoints: [path.join(root, 'electron/preload.ts')], outfile: path.join(outdir, 'preload.cjs') });
// MCP stdio 入口单独打包为纯 Node 可执行的 CJS（不引用 electron 模块，供外部 Agent 客户端直接用 node 拉起）
await build({ ...common, entryPoints: [path.join(root, 'electron/mcp-server.ts')], outfile: path.join(outdir, 'mcp-server.cjs') });
console.log('[build-electron] dist-electron/main.cjs, preload.cjs, mcp-server.cjs 已生成');
