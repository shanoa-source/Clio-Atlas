import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { resolveTerritoriesInBundle } from './resolve-osm-ids';
import { ImportMode, ImportTarget } from '../src/shared/dataValidator';
import {
  buildAutoCommitMessage,
  commitLocalImportPlan,
  createAnsiStyler,
  executeGitCommitForImport,
  executeRemoteHotReload,
  formatUpsertPlanReport,
  formatValidationErrorReport,
  parseAndCleanImportJson,
  prepareLocalImportPlan,
} from '../src/server/localImportPipeline';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_BASE_DIR = path.resolve(__dirname, '..');

export interface ImportCliOptions {
  inputPath: string;
  baseDir: string;
  target: ImportTarget;
  mode: ImportMode;
  datasetId?: string;
  yes: boolean;
  dryRun: boolean;
  resolveOsm: boolean;
  gitCommit: boolean;
  gitMessage?: string;
  hotReloadUrl?: string;
  apiToken?: string;
  color: boolean;
  help: boolean;
}

export function parseImportCliArgs(
  argv: string[],
  env: NodeJS.ProcessEnv = process.env,
  defaultBaseDir = DEFAULT_BASE_DIR,
): { ok: true; options: ImportCliOptions } | { ok: false; error: string } {
  const options: ImportCliOptions = {
    inputPath: '',
    baseDir: defaultBaseDir,
    target: 'bundle',
    mode: 'merge',
    yes: false,
    dryRun: false,
    resolveOsm: false,
    gitCommit: false,
    color: !('NO_COLOR' in env),
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--yes' || arg === '-y') {
      options.yes = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--resolve-osm') {
      options.resolveOsm = true;
    } else if (arg === '--no-color') {
      options.color = false;
    } else if (arg === '--git-commit' || arg === '--commit') {
      options.gitCommit = true;
    } else if ((arg === '--git-message' || arg === '-m') && argv[i + 1]) {
      options.gitMessage = argv[++i];
      options.gitCommit = true;
    } else if ((arg === '--file' || arg === '-f') && argv[i + 1]) {
      options.inputPath = argv[++i];
    } else if (arg === '--base-dir' && argv[i + 1]) {
      options.baseDir = path.resolve(argv[++i]);
    } else if (arg === '--target' && argv[i + 1]) {
      const rawTarget = argv[++i];
      if (
        rawTarget !== 'bundle' &&
        rawTarget !== 'events' &&
        rawTarget !== 'books' &&
        rawTarget !== 'prompts'
      ) {
        return {
          ok: false,
          error: `不支持的 --target "${rawTarget}"，可选值: bundle | events | books | prompts`,
        };
      }
      options.target = rawTarget;
    } else if ((arg === '--dataset' || arg === '-d') && argv[i + 1]) {
      options.datasetId = argv[++i].trim();
    } else if (arg.startsWith('--dataset=')) {
      options.datasetId = arg.slice('--dataset='.length).trim();
    } else if (arg === '--mode' && argv[i + 1]) {
      const rawMode = argv[++i];
      if (rawMode !== 'merge' && rawMode !== 'replace') {
        return {
          ok: false,
          error: `不支持的 --mode "${rawMode}"，可选值: merge (默认 ID Upsert) | replace`,
        };
      }
      options.mode = rawMode;
    } else if (arg === '--remote' || arg === '--hot-reload') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        options.hotReloadUrl = argv[++i];
      } else {
        options.hotReloadUrl =
          env.ATLAS_REMOTE_URL || env.APP_URL || 'http://localhost:3000';
      }
    } else if (arg.startsWith('--remote=') || arg.startsWith('--hot-reload=')) {
      const val = arg.slice(arg.indexOf('=') + 1).trim();
      options.hotReloadUrl =
        val || env.ATLAS_REMOTE_URL || env.APP_URL || 'http://localhost:3000';
    } else if (arg === '--token' && argv[i + 1]) {
      options.apiToken = argv[++i];
    } else if (arg.startsWith('-')) {
      return { ok: false, error: `未知命令行参数 "${arg}"（使用 --help 查看帮助）` };
    } else if (!options.inputPath) {
      options.inputPath = arg;
    } else {
      return {
        ok: false,
        error: `多余的位置参数 "${arg}"（每次运行请指定一个输入 JSON 文件）`,
      };
    }
  }

  if (!options.apiToken && env.ATLAS_IMPORT_TOKEN) {
    options.apiToken = env.ATLAS_IMPORT_TOKEN;
  }

  if (options.datasetId !== undefined && options.target !== 'bundle') {
    return {
      ok: false,
      error: '--dataset <id> 只能用于合入专题数据集（target=bundle），不可与 --target books|events|prompts 混用',
    };
  }

  if (!options.help && !options.inputPath) {
    return {
      ok: false,
      error: '缺少输入 JSON 文件路径。用法: npm run data:import -- <input.json> [options]',
    };
  }

  return { ok: true, options };
}

export function formatCliHelp(useColor = true): string {
  const c = createAnsiStyler(useColor);
  return [
    '',
    `${c.bold(c.cyan('Clio-Atlas 本地数据清洗、校验与 Upsert 自动化导入工具'))}`,
    '',
    `${c.bold('用法:')}`,
    `  npm run data:import -- <file.json> [options]`,
    `  npx tsx scripts/import-data.ts <file.json> [options]`,
    '',
    `${c.bold('核心流程:')}`,
    `  1. 自动清洗空白、BOM、datasetMeta 包装及合法十六进制/OSM 大小写`,
    `  2. 零容忍契约校验（严拒公元0年、手写多边形坐标、非法RGB颜色、越界经纬度等）`,
    `  3. 预览各集合（polities / territories 等）即将 新增(+) / 更新(~) 的记录统计`,
    `  4. 回车交互确认后按 ID Upsert 原子合入 data/imports/atlas_bundle.json`,
    `  5. 可选一键执行 git commit 或推送至线上 /api/data/import 接口实时热更`,
    '',
    `${c.bold('参数选项:')}`,
    `  --dataset, -d <id>      沉淀为专题数据集 data/datasets/<id>.json 并自动重建前端索引`,
    `  --target <type>         导入目标: bundle (默认 -> atlas_bundle.json) | events | books | prompts`,
    `  --mode <mode>           合并策略: merge (默认，按 ID Upsert) | replace (全量替换)`,
    `  --resolve-osm           合入前自动通过 Nominatim/Overpass 补全空的 territories[].osmIds`,
    `  --dry-run               仅执行清洗、校验与变更统计预览，不写入磁盘`,
    `  -y, --yes               跳过交互回车确认（适用于自动化流水线）`,
    `  --git-commit            合入成功后自动 git add 并提交目标数据文件`,
    `  -m, --git-message <msg> 自定义 Git 提交信息（自动开启 --git-commit）`,
    `  --hot-reload [url]      合入后调用线上/本地 /api/data/import 接口热更（默认读取 ATLAS_REMOTE_URL 或 localhost:3000）`,
    `  --remote [url]          --hot-reload 的同义参数`,
    `  --token <token>         调用远端 /api/data/import 时的可选 Bearer Token（或设置 ATLAS_IMPORT_TOKEN）`,
    `  --no-color              禁用终端 ANSI 颜色高亮`,
    `  -h, --help              显示本帮助说明`,
    '',
  ].join('\n');
}

export interface RunImportCliRuntimeDeps {
  stdin?: NodeJS.ReadableStream;
  stdout?: NodeJS.WritableStream;
  stderr?: NodeJS.WritableStream;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  defaultBaseDir?: string;
}

async function promptUserConfirmation(
  promptText: string,
  stdin: NodeJS.ReadableStream,
  stdout: NodeJS.WritableStream,
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const rl = readline.createInterface({
      input: stdin,
      output: stdout,
      terminal: Boolean((stdin as any).isTTY && (stdout as any).isTTY),
    });

    let answered = false;
    rl.question(promptText, (answer) => {
      answered = true;
      rl.close();
      const normalized = answer.trim().toLowerCase();
      // Empty string (pressing Enter directly) or 'y' / 'yes' confirms
      resolve(normalized === '' || normalized === 'y' || normalized === 'yes');
    });

    rl.on('SIGINT', () => {
      answered = true;
      rl.close();
      stdout.write('\n');
      resolve(false);
    });

    rl.on('close', () => {
      if (!answered) {
        // Non-interactive closed stream without explicit newline -> safe abort
        resolve(false);
      }
    });
  });
}

export async function runImportCli(
  argv: string[],
  deps: RunImportCliRuntimeDeps = {},
): Promise<number> {
  const stdin = deps.stdin ?? process.stdin;
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const env = deps.env ?? process.env;
  const parsedArgs = parseImportCliArgs(argv, env, deps.defaultBaseDir ?? DEFAULT_BASE_DIR);

  const writeOut = (msg: string) => stdout.write(`${msg}\n`);
  const writeErr = (msg: string) => stderr.write(`${msg}\n`);

  if (!parsedArgs.ok) {
    const c = createAnsiStyler(!('NO_COLOR' in env));
    writeErr(`${c.red(c.bold('✖ 参数错误:'))} ${parsedArgs.error}`);
    writeErr(formatCliHelp(!('NO_COLOR' in env)));
    return 1;
  }

  const opts = parsedArgs.options;
  const c = createAnsiStyler(opts.color);

  if (opts.help) {
    writeOut(formatCliHelp(opts.color));
    return 0;
  }

  const totalSteps =
    2 + (opts.dryRun ? 0 : 1) + (opts.gitCommit || opts.hotReloadUrl ? 1 : 0);
  let stepIdx = 0;
  const stepTag = (title: string) => {
    stepIdx++;
    return `${c.cyan(c.bold(`[${stepIdx}/${totalSteps}]`))} ${c.bold(title)}`;
  };

  const absInputPath = path.resolve(process.cwd(), opts.inputPath);
  writeOut('');
  writeOut(
    `${c.bold(c.cyan('◆ Clio-Atlas 本地数据自动化导入工具'))} ${c.gray(`(target=${opts.target}, mode=${opts.mode})`)}`,
  );

  // ── Step 1: Read, Parse & Clean ──────────────────────────────────────────
  writeOut(`${stepTag('读取并清洗输入 JSON')} ${c.gray(`→ ${absInputPath}`)}`);

  if (!fs.existsSync(absInputPath) || !fs.statSync(absInputPath).isFile()) {
    writeErr(`${c.red(c.bold('✖ 文件不存在或不可读:'))} ${absInputPath}`);
    return 1;
  }

  const rawText = fs.readFileSync(absInputPath, 'utf8');
  if (!rawText.trim()) {
    writeErr(`${c.red(c.bold('✖ 输入文件为空:'))} ${absInputPath}`);
    return 1;
  }

  const cleaned = parseAndCleanImportJson(rawText, opts.target);
  if (!cleaned.ok || cleaned.syntaxError) {
    const syn = cleaned.syntaxError ?? { message: 'Unknown JSON parse failure' };
    writeErr('');
    writeErr(`${c.red(c.bold('✖ JSON 语法解析失败 — 已立即停止导入'))}`);
    writeErr(
      `  ${c.gray('位置:')} ${
        syn.line !== undefined ? c.yellow(`第 ${syn.line} 行, 第 ${syn.column} 列`) : '未知偏移'
      }`,
    );
    writeErr(`  ${c.gray('原因:')} ${syn.message}`);
    if (syn.snippet) {
      writeErr(c.red(syn.snippet));
    }
    writeErr('');
    return 1;
  }

  for (const note of cleaned.cleanNotes) {
    writeOut(`  ${c.green('✓')} ${c.gray(note)}`);
  }

  // ── Step 2: Strict Validation & Upsert Plan Calculation ──────────────────
  writeOut(`${stepTag('执行严格契约校验与计算 ID Upsert 差异')}`);

  let candidatePayload = cleaned.cleanedPayload;

  // First validate strictly before optional OSM resolution so dirty data stops immediately
  let planOutcome = prepareLocalImportPlan({
    baseDir: opts.baseDir,
    cleanedPayload: candidatePayload,
    target: opts.target,
    mode: opts.mode,
    ...(opts.datasetId !== undefined ? { datasetId: opts.datasetId } : {}),
    ...(cleaned.extractedDatasetMeta ? { datasetMeta: cleaned.extractedDatasetMeta } : {}),
  });

  if (!planOutcome.ok) {
    writeErr(formatValidationErrorReport(opts.inputPath, planOutcome.issues, c));
    return 1;
  }

  if (opts.resolveOsm && opts.target === 'bundle') {
    writeOut(`  ${c.cyan('↻')} 正在通过 Nominatim / Overpass 自动解析疆域 OpenStreetMap 编号...`);
    const osmReport = await resolveTerritoriesInBundle(planOutcome.plan.normalizedBundle, {
      fetchImpl: deps.fetchImpl,
    });
    writeOut(
      `  ${c.green('✓')} OSM 编号解析完成: 新增解析 ${c.bold(String(osmReport.resolvedCount))} 条, 已有保留 ${osmReport.skippedCount} 条, 待人工复核 ${osmReport.needsReviewIds?.length ?? 0} 条, 未命中 ${osmReport.unresolvedIds.length} 条`,
    );
    candidatePayload = osmReport.bundle;
    planOutcome = prepareLocalImportPlan({
      baseDir: opts.baseDir,
      cleanedPayload: candidatePayload,
      target: opts.target,
      mode: opts.mode,
      ...(opts.datasetId !== undefined ? { datasetId: opts.datasetId } : {}),
      ...(cleaned.extractedDatasetMeta ? { datasetMeta: cleaned.extractedDatasetMeta } : {}),
    });
    if (!planOutcome.ok) {
      writeErr(formatValidationErrorReport(opts.inputPath, planOutcome.issues, c));
      return 1;
    }
  }

  const { plan } = planOutcome;
  writeOut(`  ${c.green('✓')} 契约校验全部通过（0 错误）`);
  writeOut(formatUpsertPlanReport(plan, c));

  if (opts.dryRun) {
    writeOut(
      `${c.cyan(c.bold('ℹ Dry-Run 预览模式已完成:'))} 未修改 ${plan.targetRelativeFile}。移除 --dry-run 即可正式合入。`,
    );
    return 0;
  }

  // ── Interactive Confirmation (Enter to Confirm) ──────────────────────────
  if (!opts.yes) {
    const promptMsg = `${c.bold(
      `? 确认将上述变更按 ${opts.mode === 'merge' ? 'ID Upsert' : 'Replace'} 写入 ${plan.targetRelativeFile} 吗？`,
    )} ${c.cyan('[回车确认 / y 确认 / 输入 n 取消]')}: `;

    const confirmed = await promptUserConfirmation(promptMsg, stdin, stdout);
    if (!confirmed) {
      writeOut(`${c.yellow('⊘ 已取消导入操作，本地数据文件未发生任何修改。')}`);
      return 0;
    }
  } else {
    writeOut(`  ${c.gray('已通过 --yes 自动确认写入。')}`);
  }

  // ── Step 3: Atomic Upsert Merge into `data/imports/atlas_bundle.json` ────
  writeOut(`${stepTag(`原子合入本地数据仓 (${plan.targetRelativeFile})`)}`);
  const execRes = commitLocalImportPlan({
    baseDir: opts.baseDir,
    plan,
  });

  if (!execRes.ok) {
    writeErr(`${c.red(c.bold('✖ 写入本地数据仓失败:'))} ${execRes.errors[0]?.message || '未知错误'}`);
    return 1;
  }

  const absTargetFile = path.join(opts.baseDir, plan.targetRelativeFile);
  writeOut(
    `  ${c.green(c.bold('✓ 合入成功!'))} 已原子更新 ${c.bold(absTargetFile)}`,
  );
  if (execRes.regeneratedIndexPath) {
    writeOut(
      `  ${c.green('✓')} 已自动刷新数据集索引 ${c.bold(execRes.regeneratedIndexPath)}`,
    );
  }

  // ── Step 4: Optional Git Commit & Remote `/api/data/import` Hot-Reload ───
  if (opts.gitCommit || opts.hotReloadUrl) {
    writeOut(`${stepTag('执行后置版本提交与线上热更同步')}`);

    if (opts.gitCommit) {
      const commitMessage = opts.gitMessage?.trim() || buildAutoCommitMessage(plan);
      const gitRes = executeGitCommitForImport({
        cwd: opts.baseDir,
        writtenRelativeFile: plan.targetRelativeFile,
        extraRelativeFiles: execRes.regeneratedIndexPath ? [execRes.regeneratedIndexPath] : [],
        commitMessage,
      });
      if (!gitRes.ok) {
        writeErr(`  ${c.red('✖')} ${gitRes.summary}`);
        return 1;
      }
      writeOut(
        `  ${gitRes.committed ? c.green('✓') : c.yellow('ℹ')} ${gitRes.summary}`,
      );
    }

    if (opts.hotReloadUrl) {
      writeOut(`  ${c.cyan('↻')} 正在推送至 ${c.bold(opts.hotReloadUrl)} 执行热更...`);
      const remoteRes = await executeRemoteHotReload({
        remoteUrl: opts.hotReloadUrl,
        plan,
        apiToken: opts.apiToken,
        fetchImpl: deps.fetchImpl,
      });
      if (!remoteRes.ok) {
        writeErr(`  ${c.red('✖')} ${remoteRes.summary}`);
        return 1;
      }
      writeOut(`  ${c.green('✓')} ${remoteRes.summary}`);
    }
  }

  writeOut('');
  writeOut(`${c.green(c.bold('✨ 全部数据导入流程圆满完成!'))}`);
  writeOut('');
  return 0;
}

const isMain =
  Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  runImportCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error('\x1b[31m\x1b[1m✖ 未捕获异常:\x1b[0m', err);
      process.exitCode = 1;
    });
}
