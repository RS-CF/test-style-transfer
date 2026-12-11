import { BASELINE_KEYS } from '../config/baseline';
import type { BaselineMetricKey } from '../types/stylometry';

const METRICS_CONFIG_STORAGE_KEY = 'mowen_metrics_config_v1';

export interface DimensionWeightConfig {
  enabled: boolean;
  weight: number; // e.g. 0.5 | 1 | 1.5 | 2
}

export interface CustomLexiconTracker {
  id: string;
  name: string;
  description?: string;
  mode: 'avoid' | 'prefer';
  enabled: boolean;
  words: string[];
  maxPer1k?: number;
}

export interface MetricsConfig {
  dimensionWeights: Record<BaselineMetricKey, DimensionWeightConfig>;
  antiAdjectiveGuard: boolean;
  customLexicons: CustomLexiconTracker[];
}

export const DEFAULT_AI_MODIFIER_WORDS: string[] = [
  // 由 89.9 万字 AI 样本 vs 586.8 万字人类文学实测对比挖掘（已剔除小说人名与场景专词）
  '滚烫',
  '彻底',
  '死死',
  '眼底',
  '瞬间',
  '剧烈',
  '近乎',
  '微微',
  '温热',
  '指尖',
  '极轻',
  '骤然',
  '猛地',
  '掌心',
  '轻轻',
  '重重',
  '嗓音',
  '边缘',
  '像是',
  // 常见中文 AI 散文腔与过度修饰套话
  '缓缓',
  '深深',
  '静静',
  '默默',
  '隐隐',
  '淡淡',
  '一丝',
  '一抹',
  '一种',
  '仿佛',
  '似乎',
  '透着',
  '弥漫',
  '交织',
  '轮廓',
  '泛起',
  '涌上',
  '不由得',
  '沉甸甸',
];

export function createDefaultDimensionWeights(): Record<BaselineMetricKey, DimensionWeightConfig> {
  const weights = {} as Record<BaselineMetricKey, DimensionWeightConfig>;
  for (const key of BASELINE_KEYS) {
    weights[key] = { enabled: true, weight: 1 };
  }
  return weights;
}

/**
 * Short-text friendly preset: lowers weight / disables sparse punctuation and
 * dialogue ratio (which have high variance on 300-800 char excerpts) while
 * emphasizing clause rhythm and function-word discipline.
 */
export function createShortTextDimensionWeights(): Record<
  BaselineMetricKey,
  DimensionWeightConfig
> {
  const weights = createDefaultDimensionWeights();
  weights.dialogueRatio = { enabled: false, weight: 0.5 };
  weights.dashPer1k = { enabled: true, weight: 0.5 };
  weights.ellipsisPer1k = { enabled: true, weight: 0.5 };
  weights.exclamationPer1k = { enabled: true, weight: 0.5 };
  weights.questionPer1k = { enabled: true, weight: 0.5 };
  weights.clauseLenMean = { enabled: true, weight: 1.5 };
  weights.dePer1k = { enabled: true, weight: 1.5 };
  weights.lePer1k = { enabled: true, weight: 1.5 };
  weights.monosyllabicWordRatio = { enabled: true, weight: 1.5 };
  return weights;
}

export function createDefaultMetricsConfig(): MetricsConfig {
  return {
    dimensionWeights: createDefaultDimensionWeights(),
    antiAdjectiveGuard: true,
    customLexicons: [
      {
        id: 'builtin-ai-modifiers',
        name: 'AI 修饰腔与高频套话黑名单（实测版）',
        description:
          '结合 89.9 万字 AI 样本与 586.8 万字人类文学对比实测（剔除专有名词后）及常见中文 AI 散文腔汇总的 38 个严控高频词。',
        mode: 'avoid',
        enabled: true,
        words: [...DEFAULT_AI_MODIFIER_WORDS],
        maxPer1k: 3.5,
      },
      {
        id: 'builtin-di-adverbial',
        name: '“地”字状语修饰链',
        description: '控制“XX地 + 动词”流水状语密度，可按真实语料分位数调整上限。',
        mode: 'avoid',
        enabled: true,
        words: ['地'],
        maxPer1k: 6,
      },
    ],
  };
}

export function getMetricsConfig(): MetricsConfig {
  const fallback = createDefaultMetricsConfig();
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(METRICS_CONFIG_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MetricsConfig>;

    const dimensionWeights = createDefaultDimensionWeights();
    if (parsed.dimensionWeights && typeof parsed.dimensionWeights === 'object') {
      for (const key of BASELINE_KEYS) {
        const entry = parsed.dimensionWeights[key];
        if (entry && typeof entry === 'object') {
          dimensionWeights[key] = {
            enabled: typeof entry.enabled === 'boolean' ? entry.enabled : true,
            weight:
              typeof entry.weight === 'number' && Number.isFinite(entry.weight) && entry.weight > 0
                ? Math.min(3, Math.max(0.25, entry.weight))
                : 1,
          };
        }
      }
    }

    const rawLexicons: CustomLexiconTracker[] = Array.isArray(parsed.customLexicons)
      ? parsed.customLexicons
          .filter(
            (t): t is CustomLexiconTracker =>
              Boolean(
                t &&
                  typeof t === 'object' &&
                  typeof t.id === 'string' &&
                  typeof t.name === 'string' &&
                  Array.isArray(t.words),
              ),
          )
          .map((t) => ({
            id: t.id.trim() || `lex-${Date.now().toString(36)}`,
            name: t.name.trim() || '自定义词表',
            description:
              typeof t.description === 'string' && t.description.trim()
                ? t.description.trim()
                : undefined,
            mode: t.mode === 'prefer' ? 'prefer' : 'avoid',
            enabled: typeof t.enabled === 'boolean' ? t.enabled : true,
            words: Array.from(
              new Set(t.words.map((w) => String(w).trim()).filter(Boolean)),
            ),
            maxPer1k:
              typeof t.maxPer1k === 'number' && Number.isFinite(t.maxPer1k) && t.maxPer1k >= 0
                ? t.maxPer1k
                : t.mode === 'avoid'
                  ? 5
                  : undefined,
          }))
      : fallback.customLexicons;

    // Seamlessly upgrade untouched legacy 21-word starter blacklist to the integrated 38-word empirical version
    let upgradedLegacy = false;
    const customLexicons = rawLexicons.map((t) => {
      if (
        t.id === 'builtin-ai-modifiers' &&
        t.name === 'AI 修饰/副词腔严控词表' &&
        t.words.length === 21
      ) {
        upgradedLegacy = true;
        return {
          ...fallback.customLexicons[0],
          enabled: t.enabled,
        };
      }
      return t;
    });

    const resolved: MetricsConfig = {
      dimensionWeights,
      antiAdjectiveGuard:
        typeof parsed.antiAdjectiveGuard === 'boolean'
          ? parsed.antiAdjectiveGuard
          : fallback.antiAdjectiveGuard,
      customLexicons,
    };

    if (upgradedLegacy) {
      saveMetricsConfig(resolved);
    }

    return resolved;
  } catch {
    return fallback;
  }
}

export function saveMetricsConfig(config: MetricsConfig): MetricsConfig {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(METRICS_CONFIG_STORAGE_KEY, JSON.stringify(config));
  }
  return config;
}

export function resetMetricsConfig(): MetricsConfig {
  const defaults = createDefaultMetricsConfig();
  saveMetricsConfig(defaults);
  return defaults;
}

/**
 * Parse and validate a Colab-exported or shared lexicon JSON file
 * (supports single tracker object or { trackers: [...] } array).
 */
export function importLexiconTrackersFromJson(jsonText: string): CustomLexiconTracker[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('JSON 解析失败，请检查词表文件语法是否完整。');
  }

  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as Record<string, unknown>).trackers)
      ? ((parsed as Record<string, unknown>).trackers as unknown[])
      : [parsed];

  const results: CustomLexiconTracker[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (!Array.isArray(obj.words)) {
      throw new Error('词表 JSON 缺少有效的 words 字符串数组字段。');
    }
    const words = Array.from(
      new Set(
        obj.words
          .map((w) => (typeof w === 'string' ? w.trim() : ''))
          .filter(Boolean),
      ),
    );
    if (words.length === 0) {
      throw new Error('词表中的 words 数组不能为空。');
    }
    const mode: 'avoid' | 'prefer' = obj.mode === 'prefer' ? 'prefer' : 'avoid';
    const rawCap = obj.maxPer1k;
    const maxPer1k =
      mode === 'avoid'
        ? typeof rawCap === 'number' && Number.isFinite(rawCap) && rawCap >= 0
          ? Math.round(rawCap * 100) / 100
          : 4
        : undefined;

    results.push({
      id: `lex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name:
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim()
          : mode === 'avoid'
            ? 'AI 禁止风格词表'
            : '自定义偏好词表',
      description:
        typeof obj.description === 'string' && obj.description.trim()
          ? obj.description.trim()
          : undefined,
      mode,
      enabled: true,
      words,
      maxPer1k,
    });
  }

  if (results.length === 0) {
    throw new Error('未在 JSON 文件中识别到任何有效词表。');
  }
  return results;
}

export function exportLexiconTrackerToJson(tracker: CustomLexiconTracker): void {
  const payload = {
    schemaVersion: 'mowen-lexicon-v1',
    name: tracker.name,
    description: tracker.description,
    mode: tracker.mode,
    maxPer1k: tracker.maxPer1k,
    words: tracker.words,
    exportedAt: new Date().toISOString(),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = tracker.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'mowen_lexicon';
  a.href = url;
  a.download = `${safeName}.lexicon.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
