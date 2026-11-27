import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { generateDatasetIndex } from '../../scripts/generate-dataset-index';
import {
  AtlasRawStoreSnapshot,
  BUNDLE_COLLECTION_KEYS,
  BundleCollectionKey,
  generateDeterministicBookId,
  generateDeterministicEventId,
  ImportExecutionResult,
  ImportMode,
  ImportTarget,
  isPlainObject,
  mergeByKey,
  validateImportPayload,
  ValidateImportOptions,
  ValidationIssue,
} from '../shared/dataValidator';
import { AtlasImportBundle, BookListItem, CustomHistoricalEvent } from '../types/history';
import {
  DATASET_ID_RE,
  DatasetFileMetadata,
  discoverBackendDatasetsFromDisk,
  importDataToDisk,
  loadDatasetFileFromDisk,
  loadDiskSnapshot,
} from './dataImportService';

export interface AnsiStyler {
  bold: (s: string) => string;
  dim: (s: string) => string;
  red: (s: string) => string;
  green: (s: string) => string;
  yellow: (s: string) => string;
  cyan: (s: string) => string;
  blue: (s: string) => string;
  magenta: (s: string) => string;
  gray: (s: string) => string;
}

export function createAnsiStyler(enabled = true): AnsiStyler {
  const wrap = (open: string, close: string) => (text: string) =>
    enabled ? `\x1b[${open}m${text}\x1b[${close}m` : text;
  return {
    bold: wrap('1', '22'),
    dim: wrap('2', '22'),
    red: wrap('31', '39'),
    green: wrap('32', '39'),
    yellow: wrap('33', '39'),
    blue: wrap('34', '39'),
    magenta: wrap('35', '39'),
    cyan: wrap('36', '39'),
    gray: wrap('90', '39'),
  };
}

export const COLLECTION_LABELS_ZH: Record<BundleCollectionKey, string> = {
  polities: '政权阶段 (polities)',
  territories: '疆域政区 (territories)',
  populationNodes: '人口节点 (populationNodes)',
  nightLightNodes: '夜间光源 (nightLightNodes)',
  transportRoutes: '海陆航线 (transportRoutes)',
  speciesDiscoveries: '物种记述 (speciesDiscoveries)',
  mortalityCatastrophes: '伤亡浩劫 (mortalityCatastrophes)',
  spaceMissions: '深空任务 (spaceMissions)',
  books: '参考书目 (books)',
  customEvents: '历史事件 (customEvents)',
};

export interface JsonSyntaxDiagnostic {
  message: string;
  line?: number;
  column?: number;
  snippet?: string;
}

export interface CleanAndParseOutcome {
  ok: boolean;
  syntaxError?: JsonSyntaxDiagnostic;
  cleanedPayload?: unknown;
  extractedDatasetMeta?: Partial<DatasetFileMetadata>;
  cleanNotes: string[];
  normalizationStats: {
    trimmedStrings: number;
    uppercasedHexColors: number;
    uppercasedOsmIds: number;
    uppercasedCountryCodes: number;
    strippedDatasetMeta: boolean;
    strippedBom: boolean;
    generatedBookIds: number;
    generatedEventIds: number;
  };
}

const VALID_HEX6_LOWER_OR_MIXED_RE = /^#[0-9a-fA-F]{6}$/;
const VALID_OSM_LOWER_OR_MIXED_RE = /^[rRwW][0-9]+$/;
const VALID_COUNTRY_ALPHA2_RE = /^[a-zA-Z]{2}$/;
const COLOR_FIELD_NAMES = new Set(['representativeColor', 'borderColor']);

function extractJsonSyntaxDiagnostic(rawText: string, err: unknown): JsonSyntaxDiagnostic {
  const msg = err instanceof Error ? err.message : String(err);
  const posMatch = /position\s+(\d+)/i.exec(msg);
  if (!posMatch) {
    return { message: msg };
  }
  const offset = Math.max(0, Math.min(rawText.length, Number(posMatch[1])));
  let line = 1;
  let column = 1;
  for (let i = 0; i < offset; i++) {
    if (rawText[i] === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  const lines = rawText.split(/\r?\n/);
  const startLine = Math.max(1, line - 1);
  const endLine = Math.min(lines.length, line + 1);
  const snippetLines: string[] = [];
  for (let ln = startLine; ln <= endLine; ln++) {
    const prefix = ln === line ? '>' : ' ';
    const num = String(ln).padStart(4, ' ');
    snippetLines.push(`${prefix} ${num} | ${lines[ln - 1] ?? ''}`);
    if (ln === line) {
      snippetLines.push(`       | ${' '.repeat(Math.max(0, column - 1))}^`);
    }
  }
  return {
    message: msg,
    line,
    column,
    snippet: snippetLines.join('\n'),
  };
}

function cleanValueRecursive(
  val: unknown,
  parentKey: string | null,
  stats: CleanAndParseOutcome['normalizationStats'],
): unknown {
  if (typeof val === 'string') {
    let next = val.trim();
    if (next !== val) {
      stats.trimmedStrings++;
    }
    if (parentKey && COLOR_FIELD_NAMES.has(parentKey) && VALID_HEX6_LOWER_OR_MIXED_RE.test(next)) {
      const upper = next.toUpperCase();
      if (upper !== next) {
        stats.uppercasedHexColors++;
        next = upper;
      }
    } else if (parentKey === 'countryCode' && VALID_COUNTRY_ALPHA2_RE.test(next)) {
      const upper = next.toUpperCase();
      if (upper !== next) {
        stats.uppercasedCountryCodes++;
        next = upper;
      }
    } else if (parentKey === 'osmIds' && VALID_OSM_LOWER_OR_MIXED_RE.test(next)) {
      const upper = next.toUpperCase();
      if (upper !== next) {
        stats.uppercasedOsmIds++;
        next = upper;
      }
    }
    return next;
  }

  if (Array.isArray(val)) {
    return val.map((item) => cleanValueRecursive(item, parentKey, stats));
  }

  if (isPlainObject(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = cleanValueRecursive(v, k, stats);
    }
    return out;
  }

  return val;
}

function ensureStableIdsOnArray(
  arr: unknown,
  kind: 'books' | 'events',
  stats: CleanAndParseOutcome['normalizationStats'],
): void {
  if (!Array.isArray(arr)) return;
  for (const item of arr) {
    if (!isPlainObject(item)) continue;
    const hasId = typeof item.id === 'string' && item.id.trim().length > 0;
    if (hasId) continue;
    if (kind === 'books') {
      item.id = generateDeterministicBookId(item);
      stats.generatedBookIds++;
    } else {
      item.id = generateDeterministicEventId(item);
      stats.generatedEventIds++;
    }
  }
}

/**
 * Step 1: Parses raw JSON text (with exact line/column pinpointing on syntax errors) and
 * performs safe, non-destructive normalization (BOM removal, optional `datasetMeta` extraction,
 * deterministic slug+hash ID generation for books/events, whitespace trimming, valid hex/OSM/ISO casing)
 * without masking invalid schema values.
 */
export function parseAndCleanImportJson(
  rawText: string,
  target: ImportTarget = 'bundle',
): CleanAndParseOutcome {
  const stats: CleanAndParseOutcome['normalizationStats'] = {
    trimmedStrings: 0,
    uppercasedHexColors: 0,
    uppercasedOsmIds: 0,
    uppercasedCountryCodes: 0,
    strippedDatasetMeta: false,
    strippedBom: false,
    generatedBookIds: 0,
    generatedEventIds: 0,
  };

  let text = rawText;
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
    stats.strippedBom = true;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      ok: false,
      syntaxError: extractJsonSyntaxDiagnostic(text, err),
      cleanNotes: [],
      normalizationStats: stats,
    };
  }

  let extractedDatasetMeta: Partial<DatasetFileMetadata> | undefined;
  if (target === 'bundle' && isPlainObject(parsed) && 'datasetMeta' in parsed) {
    const copy = { ...parsed };
    if (isPlainObject(copy.datasetMeta)) {
      extractedDatasetMeta = cleanValueRecursive(
        copy.datasetMeta,
        null,
        stats,
      ) as Partial<DatasetFileMetadata>;
    }
    delete copy.datasetMeta;
    parsed = copy;
    stats.strippedDatasetMeta = true;
  }

  const cleanedPayload = cleanValueRecursive(parsed, null, stats);

  // Deterministically backfill missing primary keys on books[] and customEvents[]
  if (target === 'books') {
    ensureStableIdsOnArray(cleanedPayload, 'books', stats);
  } else if (target === 'events') {
    ensureStableIdsOnArray(cleanedPayload, 'events', stats);
  } else if (target === 'bundle' && isPlainObject(cleanedPayload)) {
    ensureStableIdsOnArray(cleanedPayload.books, 'books', stats);
    ensureStableIdsOnArray(cleanedPayload.customEvents, 'events', stats);
  }

  const cleanNotes: string[] = [];
  if (stats.strippedBom) {
    cleanNotes.push('已自动移除文件头 UTF-8 BOM 标记');
  }
  if (stats.strippedDatasetMeta) {
    cleanNotes.push('已提取并剥离顶层 datasetMeta 元数据包装字段');
  }
  if (stats.generatedBookIds > 0) {
    cleanNotes.push(`已为 ${stats.generatedBookIds} 条参考书目自动生成确定性主键 id (slug+hash)`);
  }
  if (stats.generatedEventIds > 0) {
    cleanNotes.push(`已为 ${stats.generatedEventIds} 条历史事件自动生成确定性主键 id (slug+hash)`);
  }
  if (stats.trimmedStrings > 0) {
    cleanNotes.push(`已自动清理 ${stats.trimmedStrings} 处字符串首尾多余空白`);
  }
  if (stats.uppercasedHexColors > 0) {
    cleanNotes.push(`已将 ${stats.uppercasedHexColors} 处合法十六进制颜色归一化为大写 #RRGGBB`);
  }
  if (stats.uppercasedOsmIds > 0) {
    cleanNotes.push(`已将 ${stats.uppercasedOsmIds} 处 OSM 编号前缀归一化为大写 R/W`);
  }
  if (stats.uppercasedCountryCodes > 0) {
    cleanNotes.push(`已将 ${stats.uppercasedCountryCodes} 处国家代码归一化为大写 ISO Alpha-2`);
  }

  return {
    ok: true,
    cleanedPayload,
    ...(extractedDatasetMeta ? { extractedDatasetMeta } : {}),
    cleanNotes,
    normalizationStats: stats,
  };
}

export interface EnrichedValidationIssue {
  path: string;
  message: string;
  categoryZh: string;
  hintZh: string;
  actualPreview?: string;
}

function resolveValueAtPath(root: unknown, rawPath: string): unknown {
  if (!rawPath) return root;
  const tokens: Array<string | number> = [];
  const tokenRe = /([^.[\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(rawPath)) !== null) {
    if (m[1] !== undefined) {
      tokens.push(m[1]);
    } else if (m[2] !== undefined) {
      tokens.push(Number(m[2]));
    }
  }

  let curr: any = root;
  for (const tok of tokens) {
    if (curr === null || curr === undefined || typeof curr !== 'object') {
      return undefined;
    }
    curr = curr[tok as any];
  }
  return curr;
}

function formatValuePreview(val: unknown): string | undefined {
  if (val === undefined) return undefined;
  try {
    if (isPlainObject(val)) {
      const dangerousKey = [
        'coordinates',
        'polygon',
        'geometry',
        'geojson',
        'rings',
        'multiPolygon',
      ].find((k) => k in val);
      if (dangerousKey) {
        const sub = JSON.stringify({
          ...(typeof val.id === 'string' ? { id: val.id } : {}),
          [dangerousKey]: val[dangerousKey],
        });
        return sub.length > 96 ? `${sub.slice(0, 93)}...` : sub;
      }
    }
    const serialized = JSON.stringify(val);
    if (!serialized) return String(val);
    return serialized.length > 96 ? `${serialized.slice(0, 93)}...` : serialized;
  } catch {
    return String(val);
  }
}

function classifyIssueHint(issue: ValidationIssue): { categoryZh: string; hintZh: string } {
  const msg = issue.message;

  if (/cannot be 0|skips Year 0/i.test(msg)) {
    return {
      categoryZh: '纪年错误 · 禁止公元0年',
      hintZh:
        '历史历法不存在公元 0 年（公元前 1 年为 -1，次年直接为公元 1 年），请将 0 修改为准确的非零整数年份。',
    };
  }
  if (/Handwritten polygon|Raw GeoJSON/i.test(msg)) {
    return {
      categoryZh: '几何契约违规 · 严禁手写坐标',
      hintZh:
        '禁止手写多边形顶点坐标或直接导入原始 GeoJSON；请绑定真实 OpenStreetMap 编号（如 osmIds: ["R957707"]），或提供 modernAdminNameEn + approxBBox。',
    };
  }
  if (/#RRGGBB|hex color/i.test(msg)) {
    return {
      categoryZh: 'RGB/十六进制色彩非法',
      hintZh:
        '颜色必须为严格的 6 位十六进制字符串 #RRGGBB（例如 "#1D4ED8"），不支持 rgb(r,g,b)、#FFF 简写或英文颜色名。',
    };
  }
  if (/cannot exceed|cannot be greater than/i.test(msg)) {
    return {
      categoryZh: '起止年份倒置',
      hintZh:
        '起始年份必须小于或等于结束年份（注意公元前年份为负数，例如 -480 早于 -404）。',
    };
  }
  if (/WGS84|Longitude|Latitude|\[longitude, latitude\]|GeoBBox/i.test(msg)) {
    return {
      categoryZh: '空间经纬度越界或格式非法',
      hintZh:
        '坐标须为 [经度, 纬度] 数字二元组，经度范围 [-180, 180]，纬度范围 [-90, 90]；切勿颠倒纬经顺序。',
    };
  }
  if (/polityId is required|Foreign key violation/i.test(msg)) {
    return {
      categoryZh: '外键约束违规 · 政权归属缺失或不存在',
      hintZh:
        '每条疆域必须显式填写 polityId 且指向 polities[] 或已有数据集中真实存在的政权 ID（历史旧数据可先运行 npm run data:migrate-polity-ids 补齐）。',
    };
  }
  if (/Spatiotemporal OSM conflict/i.test(msg)) {
    return {
      categoryZh: '时空主权冲突 · OSM 政区重叠占领',
      hintZh:
        '同一 osmId 在重叠年份区间内不可同时归属两个不同政权；请切分有效年份区间，或为两条记录显式指定不同的 sovereigntyPriority (1..100) 主权优先级。',
    };
  }
  if (/Book id is required|Event id is required/i.test(msg)) {
    return {
      categoryZh: '主键规范违规 · 缺少稳定唯一 ID',
      hintZh:
        'books[] 与 customEvents[] 均须具备稳定唯一 id（通过 npm run data:import 清洗阶段可自动生成确定性 slug+hash ID）。',
    };
  }
  if (/OpenStreetMap ID|osmIds/i.test(msg)) {
    return {
      categoryZh: 'OSM 政区关系编号非法',
      hintZh:
        'osmIds 须以 R（Relation）或 W（Way）加正整数开头（如 ["R957707"]）；若暂空则必须同时填写 modernAdminNameEn 与 approxBBox。',
    };
  }
  if (/Duplicate/i.test(msg)) {
    return {
      categoryZh: '主键 ID 重复冲突',
      hintZh: '同一导入文件内出现了重复的记录 ID，请确保每条记录的 id 在所属集合内唯一。',
    };
  }
  if (/Pre-Linnaean|Fabricated ancient|Linnaeus|classicalSourceName/i.test(msg)) {
    return {
      categoryZh: '博物学原典考据违规',
      hintZh:
        '1735 年以前的物种严禁填写“未知/Unknown”或虚构古代官署，须著录现存最早原典记述者并使用 classicalSourceName。',
    };
  }
  if (/Unsupported language key/i.test(msg)) {
    return {
      categoryZh: '多语言键名不支持',
      hintZh: 'i18n 多语言字典仅允许 "zh"、"en"、"de" 三个键名。',
    };
  }
  if (/flagId|flagSvg|flagAsset/i.test(msg)) {
    return {
      categoryZh: '历史旗帜配置错误',
      hintZh:
        '政权记录至少须提供合法预设 flagId、无脚本内联 <svg> (flagSvg) 或安全图片地址 (flagAsset) 之一。',
    };
  }
  if (/must be an integer/i.test(msg)) {
    return {
      categoryZh: '整数类型错误',
      hintZh: '该字段要求填写非零整数（例如 -454 或 117），不能为小数、字符串或空值。',
    };
  }

  return {
    categoryZh: '字段契约校验失败',
    hintZh: '请对照 data/schemas/atlas_import_bundle.schema.json 修正该字段类型或必填项。',
  };
}

export function diagnoseValidationErrors(
  rawPayload: unknown,
  issues: ValidationIssue[],
): EnrichedValidationIssue[] {
  return issues.map((issue) => {
    const { categoryZh, hintZh } = classifyIssueHint(issue);
    const val = resolveValueAtPath(rawPayload, issue.path);
    return {
      path: issue.path || '<root>',
      message: issue.message,
      categoryZh,
      hintZh,
      actualPreview: formatValuePreview(val),
    };
  });
}

export function formatValidationErrorReport(
  filePath: string,
  enrichedIssues: EnrichedValidationIssue[],
  c: AnsiStyler = createAnsiStyler(true),
): string {
  const lines: string[] = [];
  lines.push('');
  lines.push(
    `${c.red(c.bold('✖ 数据契约校验未通过 — 已立即中止导入并拒绝写入脏数据'))}`,
  );
  lines.push(
    `  ${c.gray('源文件:')} ${c.bold(filePath)}  ${c.gray('|')}  ${c.red(`共发现 ${enrichedIssues.length} 处字段错误`)}`,
  );
  lines.push(c.gray('  ──────────────────────────────────────────────────────────────────────'));

  enrichedIssues.forEach((err, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    lines.push(
      `  ${c.red(c.bold(`[${num}]`))} ${c.yellow(c.bold(err.path))}  ${c.magenta(`[${err.categoryZh}]`)}`,
    );
    if (err.actualPreview !== undefined) {
      lines.push(`       ${c.gray('当前错误值:')} ${c.red(err.actualPreview)}`);
    }
    lines.push(`       ${c.gray('契约说明  :')} ${err.message}`);
    lines.push(`       ${c.cyan('修复建议  :')} ${c.cyan(err.hintZh)}`);
  });

  lines.push(c.gray('  ──────────────────────────────────────────────────────────────────────'));
  lines.push(
    `  ${c.yellow('提示:')} 目标库文件未被任何修改。请修正上述 JSON 字段后重新运行导入命令。`,
  );
  lines.push('');
  return lines.join('\n');
}

export interface CollectionUpsertDiff {
  collection: BundleCollectionKey;
  labelZh: string;
  existingCount: number;
  incomingCount: number;
  insertedCount: number;
  updatedCount: number;
  unchangedInputCount: number;
  retainedCount: number;
  removedCount: number;
  finalCount: number;
  insertedSamples: Array<{ key: string; label: string }>;
  updatedSamples: Array<{ key: string; label: string }>;
}

export interface BundleUpsertPlan {
  target: ImportTarget;
  mode: ImportMode;
  datasetId?: string;
  datasetMeta?: Partial<DatasetFileMetadata>;
  targetRelativeFile: string;
  normalizedBundle: AtlasImportBundle;
  payloadToCommit: unknown;
  collections: CollectionUpsertDiff[];
  totals: {
    incomingRecords: number;
    insertedRecords: number;
    updatedRecords: number;
    unchangedInputRecords: number;
    removedRecords: number;
    finalRecords: number;
  };
  promptsStatus: 'unchanged' | 'inserted' | 'updated';
  warnings: string[];
}

function getRecordKey(col: BundleCollectionKey, item: any, idx: number): string {
  if (col === 'books') {
    const b = item as BookListItem;
    return b.id || generateDeterministicBookId(b);
  }
  if (col === 'customEvents') {
    const ev = item as CustomHistoricalEvent;
    return ev.id || generateDeterministicEventId(ev);
  }
  return String(item.id ?? idx);
}

function getRecordDisplayLabel(col: BundleCollectionKey, item: any): string {
  if (col === 'polities') {
    return `${item.nameZh} (${item.startYear}..${item.endYear})`;
  }
  if (col === 'territories') {
    return `${item.nameZh} [${Array.isArray(item.osmIds) && item.osmIds.length > 0 ? item.osmIds.join(',') : item.modernAdminNameEn || 'pending-osm'}]`;
  }
  if (col === 'speciesDiscoveries') {
    return `${item.commonNameZh} (${item.scientificName})`;
  }
  if (col === 'books') {
    return String(item.title || item.id || 'book');
  }
  if (col === 'customEvents') {
    return String(item.nameZh || item.title || item.id || 'event');
  }
  return String(item.nameZh || item.id || col);
}

function computeSingleCollectionDiff(
  col: BundleCollectionKey,
  existingArr: any[],
  incomingArr: any[],
  mode: ImportMode,
): CollectionUpsertDiff {
  const existingByKey = new Map<string, any>();
  existingArr.forEach((item, idx) => {
    existingByKey.set(getRecordKey(col, item, idx), item);
  });

  let insertedCount = 0;
  let updatedCount = 0;
  let unchangedInputCount = 0;
  const insertedSamples: Array<{ key: string; label: string }> = [];
  const updatedSamples: Array<{ key: string; label: string }> = [];
  const touchedExistingKeys = new Set<string>();

  incomingArr.forEach((item, idx) => {
    const key = getRecordKey(col, item, existingArr.length + idx);
    const label = getRecordDisplayLabel(col, item);
    const prev = existingByKey.get(key);
    if (prev === undefined) {
      insertedCount++;
      if (insertedSamples.length < 4) {
        insertedSamples.push({ key, label });
      }
    } else {
      touchedExistingKeys.add(key);
      if (JSON.stringify(prev) === JSON.stringify(item)) {
        unchangedInputCount++;
      } else {
        updatedCount++;
        if (updatedSamples.length < 4) {
          updatedSamples.push({ key, label });
        }
      }
    }
  });

  const untouchedExisting = existingByKey.size - touchedExistingKeys.size;
  const retainedCount = mode === 'merge' ? untouchedExisting : 0;
  const removedCount = mode === 'replace' ? untouchedExisting : 0;
  const finalCount =
    mode === 'replace'
      ? incomingArr.length
      : existingByKey.size + insertedCount;

  return {
    collection: col,
    labelZh: COLLECTION_LABELS_ZH[col],
    existingCount: existingArr.length,
    incomingCount: incomingArr.length,
    insertedCount,
    updatedCount,
    unchangedInputCount,
    retainedCount,
    removedCount,
    finalCount,
    insertedSamples,
    updatedSamples,
  };
}

/**
 * Step 2 & 3: Validates cleaned payload and computes exact ID-upsert diff statistics
 * against the current local `data/imports/atlas_bundle.json` (or standalone target file).
 */
export function prepareLocalImportPlan(params: {
  baseDir: string;
  cleanedPayload: unknown;
  target?: ImportTarget;
  mode?: ImportMode;
  datasetId?: string;
  datasetMeta?: Partial<DatasetFileMetadata>;
  snapshotOverride?: AtlasRawStoreSnapshot;
}):
  | { ok: true; plan: BundleUpsertPlan }
  | { ok: false; issues: EnrichedValidationIssue[] } {
  const {
    baseDir,
    cleanedPayload,
    target = 'bundle',
    mode = 'merge',
    datasetId,
    datasetMeta,
    snapshotOverride,
  } = params;

  if (datasetId !== undefined) {
    if (target !== 'bundle') {
      return {
        ok: false,
        issues: diagnoseValidationErrors(cleanedPayload, [
          {
            path: 'datasetId',
            message: '--dataset <id> can only be used with target="bundle".',
          },
        ]),
      };
    }
    if (!DATASET_ID_RE.test(datasetId)) {
      return {
        ok: false,
        issues: diagnoseValidationErrors(cleanedPayload, [
          {
            path: 'datasetId',
            message: `Invalid dataset id "${datasetId}"; expected 1-64 alphanumeric/underscore/hyphen characters.`,
          },
        ]),
      };
    }
  }

  const snapshot = snapshotOverride ?? loadDiskSnapshot(baseDir);
  const targetDataset =
    datasetId !== undefined ? loadDatasetFileFromDisk(baseDir, datasetId) : null;
  const otherDatasets =
    datasetId !== undefined
      ? discoverBackendDatasetsFromDisk(baseDir, { excludeDatasetId: datasetId })
      : discoverBackendDatasetsFromDisk(baseDir);

  let validationOptions: ValidateImportOptions = {};
  if (target === 'bundle') {
    if (datasetId !== undefined && targetDataset) {
      validationOptions = {
        existingPolities: mergeByKey(
          otherDatasets.mergedBundle.polities,
          mergeByKey(
            snapshot.bundle.polities,
            mode === 'merge' ? targetDataset.bundle.polities : [],
            (p) => p.id,
          ),
          (p) => p.id,
        ),
        existingTerritories: mergeByKey(
          otherDatasets.mergedBundle.territories,
          mergeByKey(
            snapshot.bundle.territories,
            mode === 'merge' ? targetDataset.bundle.territories : [],
            (t) => t.id,
          ),
          (t) => t.id,
        ),
      };
    } else {
      validationOptions = {
        existingPolities: mergeByKey(
          otherDatasets.mergedBundle.polities,
          mode === 'merge' ? snapshot.bundle.polities : [],
          (p) => p.id,
        ),
        existingTerritories: mergeByKey(
          otherDatasets.mergedBundle.territories,
          mode === 'merge' ? snapshot.bundle.territories : [],
          (t) => t.id,
        ),
      };
    }
  }

  const validation = validateImportPayload(cleanedPayload, target, validationOptions);
  if (!validation.valid) {
    return {
      ok: false,
      issues: diagnoseValidationErrors(cleanedPayload, validation.errors),
    };
  }

  const norm = validation.normalized;

  const targetRelativeFile =
    datasetId !== undefined
      ? `data/datasets/${datasetId}.json`
      : target === 'books'
        ? 'data/booklists/books.json'
        : target === 'events'
          ? 'data/events/custom_events.json'
          : target === 'prompts'
            ? 'data/prompts/system_prompt.json'
            : 'data/imports/atlas_bundle.json';

  const activeCollections: BundleCollectionKey[] =
    target === 'books'
      ? ['books']
      : target === 'events'
        ? ['customEvents']
        : target === 'prompts'
          ? []
          : BUNDLE_COLLECTION_KEYS;

  const collections: CollectionUpsertDiff[] = activeCollections.map((col) => {
    const existingArr =
      datasetId !== undefined && targetDataset
        ? (targetDataset.bundle[col] as any[])
        : target === 'books'
          ? snapshot.books
          : target === 'events'
            ? snapshot.customEvents
            : (snapshot.bundle[col] as any[]);
    const incomingArr = norm[col] as any[];
    return computeSingleCollectionDiff(col, existingArr, incomingArr, mode);
  });

  const totals = collections.reduce(
    (acc, c) => {
      acc.incomingRecords += c.incomingCount;
      acc.insertedRecords += c.insertedCount;
      acc.updatedRecords += c.updatedCount;
      acc.unchangedInputRecords += c.unchangedInputCount;
      acc.removedRecords += c.removedCount;
      acc.finalRecords += c.finalCount;
      return acc;
    },
    {
      incomingRecords: 0,
      insertedRecords: 0,
      updatedRecords: 0,
      unchangedInputRecords: 0,
      removedRecords: 0,
      finalRecords: 0,
    },
  );

  let promptsStatus: BundleUpsertPlan['promptsStatus'] = 'unchanged';
  const incomingHasPrompts = Boolean(
    norm.prompts?.systemPrompt ||
      (norm.prompts?.i18n && Object.keys(norm.prompts.i18n).length > 0),
  );
  if (incomingHasPrompts) {
    const currentPrompts =
      target === 'prompts' ? snapshot.promptsJson : snapshot.bundle.prompts || {};
    const hadPrompts = Boolean(
      currentPrompts?.systemPrompt ||
        (currentPrompts?.i18n && Object.keys(currentPrompts.i18n).length > 0),
    );
    if (!hadPrompts) {
      promptsStatus = 'inserted';
    } else if (JSON.stringify(currentPrompts) !== JSON.stringify(norm.prompts)) {
      promptsStatus = 'updated';
    }
  }

  const warnings: string[] = [];
  if (target === 'bundle') {
    const emptyOsmTerrs = norm.territories.filter(
      (t) => !Array.isArray(t.osmIds) || t.osmIds.length === 0,
    );
    if (emptyOsmTerrs.length > 0) {
      warnings.push(
        `有 ${emptyOsmTerrs.length} 条疆域记录尚未绑定 osmIds（已提供 modernAdminNameEn + approxBBox）；建议附加 --resolve-osm 或运行 npm run osm:resolve 自动补全。`,
      );
    }

    const knownPolityIds = new Set<string>([
      ...snapshot.bundle.polities.map((p) => p.id),
      ...norm.polities.map((p) => p.id),
    ]);
    const orphanTerrs = norm.territories.filter(
      (t) => t.polityId && !knownPolityIds.has(t.polityId),
    );
    if (orphanTerrs.length > 0 && knownPolityIds.size > 0) {
      warnings.push(
        `有 ${orphanTerrs.length} 条疆域引用的 polityId（如 "${orphanTerrs[0].polityId}"）不在当前 atlas_bundle.json 中（若属于内置 data/datasets 政权可忽略）。`,
      );
    }
  }

  const payloadToCommit =
    target === 'books'
      ? norm.books
      : target === 'events'
        ? norm.customEvents
        : target === 'prompts'
          ? norm.prompts
          : norm;

  return {
    ok: true,
    plan: {
      target,
      mode,
      ...(datasetId !== undefined ? { datasetId } : {}),
      ...(datasetMeta ? { datasetMeta } : {}),
      targetRelativeFile,
      normalizedBundle: norm,
      payloadToCommit,
      collections,
      totals,
      promptsStatus,
      warnings,
    },
  };
}

function getTerminalDisplayWidth(str: string): number {
  let width = 0;
  for (const ch of str) {
    const code = ch.codePointAt(0) ?? 0;
    const isWide =
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff01 && code <= 0xff60);
    width += isWide ? 2 : 1;
  }
  return width;
}

function padDisplayEnd(str: string, targetWidth: number): string {
  const w = getTerminalDisplayWidth(str);
  return w >= targetWidth ? str : `${str}${' '.repeat(targetWidth - w)}`;
}

export function formatUpsertPlanReport(
  plan: BundleUpsertPlan,
  c: AnsiStyler = createAnsiStyler(true),
): string {
  const lines: string[] = [];
  const modeLabel =
    plan.mode === 'merge'
      ? c.cyan('ID Upsert 增量合入 (merge)')
      : c.yellow('全量覆盖替换 (replace)');

  lines.push('');
  lines.push(`${c.bold('📊 即将写入的数据变更统计')}  ${c.gray('→')}  ${c.bold(plan.targetRelativeFile)}  [${modeLabel}]`);
  lines.push(c.gray('  ──────────────────────────────────────────────────────────────────────────────────'));
  lines.push(
    `  ${c.gray(padDisplayEnd('数据集合 (Collection)', 34))} ${c.gray('输入'.padStart(4))}  ${c.green('新增(+)'.padStart(6))}  ${c.yellow('更新(~)'.padStart(6))}  ${c.gray('未变(=)'.padStart(6))}  ${c.cyan('合入后总计'.padStart(6))}`,
  );
  lines.push(c.gray('  ──────────────────────────────────────────────────────────────────────────────────'));

  for (const row of plan.collections) {
    const active = row.incomingCount > 0 || row.existingCount > 0;
    const nameCol = padDisplayEnd(row.labelZh, 34);
    const inStr = String(row.incomingCount).padStart(6);
    const addStr = (row.insertedCount > 0 ? `+${row.insertedCount}` : '0').padStart(8);
    const updStr = (row.updatedCount > 0 ? `~${row.updatedCount}` : '0').padStart(8);
    const sameStr = String(row.unchangedInputCount + row.retainedCount).padStart(8);
    const finalStr = String(row.finalCount).padStart(10);

    lines.push(
      `  ${active ? c.bold(nameCol) : c.gray(nameCol)} ${active ? inStr : c.gray(inStr)}  ${
        row.insertedCount > 0 ? c.green(c.bold(addStr)) : c.gray(addStr)
      }  ${row.updatedCount > 0 ? c.yellow(c.bold(updStr)) : c.gray(updStr)}  ${c.gray(
        sameStr,
      )}  ${active ? c.cyan(c.bold(finalStr)) : c.gray(finalStr)}`,
    );

    for (const sample of row.insertedSamples) {
      lines.push(`      ${c.green('+ 新增')} ${c.bold(sample.key)} ${c.gray(`— ${sample.label}`)}`);
    }
    for (const sample of row.updatedSamples) {
      lines.push(`      ${c.yellow('~ 更新')} ${c.bold(sample.key)} ${c.gray(`— ${sample.label}`)}`);
    }
  }

  if (plan.promptsStatus !== 'unchanged') {
    lines.push(
      `  ${c.bold('系统提示词 (prompts)'.padEnd(26))} ${c.cyan(
        plan.promptsStatus === 'inserted' ? '+ 新增提示词配置' : '~ 更新提示词配置',
      )}`,
    );
  }

  lines.push(c.gray('  ──────────────────────────────────────────────────────────────────────────────'));
  lines.push(
    `  ${c.bold('汇总:')} 本次输入 ${c.bold(String(plan.totals.incomingRecords))} 条  |  ` +
      `${c.green(c.bold(`新增 +${plan.totals.insertedRecords}`))}  ` +
      `${c.yellow(c.bold(`更新 ~${plan.totals.updatedRecords}`))}  ` +
      `${c.gray(`幂等未变 ${plan.totals.unchangedInputRecords}`)}  ` +
      (plan.totals.removedRecords > 0 ? `${c.red(`移除 -${plan.totals.removedRecords}`)}  ` : '') +
      `|  库内最终共 ${c.cyan(c.bold(String(plan.totals.finalRecords)))} 条记录`,
  );

  for (const w of plan.warnings) {
    lines.push(`  ${c.yellow('⚠ 提示:')} ${w}`);
  }
  lines.push('');
  return lines.join('\n');
}

export function buildAutoCommitMessage(plan: BundleUpsertPlan): string {
  const parts: string[] = [];
  for (const col of plan.collections) {
    if (col.insertedCount > 0 || col.updatedCount > 0) {
      const segs: string[] = [];
      if (col.insertedCount > 0) segs.push(`+${col.insertedCount}`);
      if (col.updatedCount > 0) segs.push(`~${col.updatedCount}`);
      parts.push(`${col.collection}(${segs.join(',')})`);
    }
  }
  if (plan.promptsStatus !== 'unchanged') {
    parts.push(`prompts(${plan.promptsStatus})`);
  }
  const detail = parts.length > 0 ? parts.join(', ') : 'idempotent sync';
  return `chore(data): upsert ${detail} into ${path.basename(plan.targetRelativeFile)}`;
}

export function commitLocalImportPlan(params: {
  baseDir: string;
  plan: BundleUpsertPlan;
}): ImportExecutionResult & { regeneratedIndexPath?: string } {
  const { baseDir, plan } = params;
  const res = importDataToDisk({
    baseDir,
    payload: plan.payloadToCommit,
    target: plan.target,
    mode: plan.mode,
    dryRun: false,
    ...(plan.datasetId !== undefined ? { datasetId: plan.datasetId } : {}),
    ...(plan.datasetMeta ? { datasetMeta: plan.datasetMeta } : {}),
  });

  if (res.ok && plan.datasetId !== undefined && fs.existsSync(path.join(baseDir, 'src', 'shared'))) {
    const idxRes = generateDatasetIndex(baseDir);
    return {
      ...res,
      regeneratedIndexPath: path.relative(baseDir, idxRes.outputPath),
    };
  }
  return res;
}

export interface GitCommitOutcome {
  ok: boolean;
  committed: boolean;
  commitHash?: string;
  commitMessage: string;
  summary: string;
}

export function executeGitCommitForImport(params: {
  cwd: string;
  writtenRelativeFile: string;
  extraRelativeFiles?: string[];
  commitMessage: string;
}): GitCommitOutcome {
  const { cwd, writtenRelativeFile, extraRelativeFiles = [], commitMessage } = params;
  const filesToStage = [
    writtenRelativeFile,
    ...extraRelativeFiles.filter((f) => f && f !== writtenRelativeFile),
  ];
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err: any) {
    return {
      ok: false,
      committed: false,
      commitMessage,
      summary: `当前目录不是有效的 Git 仓库，无法执行 git commit (${err?.message || String(err)})`,
    };
  }

  try {
    execFileSync('git', ['add', '--', ...filesToStage], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const stagedStatus = execFileSync(
      'git',
      ['status', '--porcelain', '--', ...filesToStage],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();

    if (!stagedStatus) {
      return {
        ok: true,
        committed: false,
        commitMessage,
        summary: `${filesToStage.join(', ')} 内容与当前 Git HEAD 完全一致，无需创建空提交。`,
      };
    }

    execFileSync('git', ['commit', '-m', commitMessage, '--', ...filesToStage], {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const commitHash = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();

    return {
      ok: true,
      committed: true,
      commitHash,
      commitMessage,
      summary: `已自动提交 Git 变更 [${commitHash}]: ${commitMessage}`,
    };
  } catch (err: any) {
    const stderr = err?.stderr ? String(err.stderr).trim() : err?.message || String(err);
    return {
      ok: false,
      committed: false,
      commitMessage,
      summary: `执行 git commit 失败: ${stderr}`,
    };
  }
}

export interface RemoteHotReloadOutcome {
  ok: boolean;
  status: number;
  endpoint: string;
  persistence?: string;
  counts?: Record<BundleCollectionKey, number>;
  summary: string;
}

export function resolveImportApiEndpoint(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/api/data/import')) {
    return trimmed;
  }
  return `${trimmed}/api/data/import`;
}

export async function executeRemoteHotReload(params: {
  remoteUrl: string;
  plan: BundleUpsertPlan;
  apiToken?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<RemoteHotReloadOutcome> {
  const {
    remoteUrl,
    plan,
    apiToken,
    fetchImpl = fetch,
    timeoutMs = 15_000,
  } = params;

  const endpoint = resolveImportApiEndpoint(remoteUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (apiToken && apiToken.trim()) {
      headers.Authorization = `Bearer ${apiToken.trim()}`;
    }

    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        target: plan.target,
        mode: plan.mode,
        dryRun: false,
        payload: plan.payloadToCommit,
      }),
      signal: controller.signal,
    });

    let bodyJson: any = null;
    try {
      bodyJson = await res.json();
    } catch {
      bodyJson = null;
    }

    if (!res.ok || !bodyJson?.ok) {
      const errMsg =
        bodyJson?.errors?.[0]?.message ||
        bodyJson?.error ||
        `HTTP ${res.status} ${res.statusText}`;
      return {
        ok: false,
        status: res.status,
        endpoint,
        summary: `远端热更失败 (${endpoint}): ${errMsg}`,
      };
    }

    return {
      ok: true,
      status: res.status,
      endpoint,
      persistence: bodyJson.persistence,
      counts: bodyJson.counts,
      summary: `已同步热更至 ${endpoint} (持久化层: ${bodyJson.persistence || 'remote'})`,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      endpoint,
      summary: `连接远端热更接口失败 (${endpoint}): ${err?.message || String(err)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
