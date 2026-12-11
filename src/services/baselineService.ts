import {
  BASELINE_KEYS,
  BUILTIN_BASELINE_META,
  CHINESE_LITERARY_BASELINE,
  type BaselineEntry,
} from '../config/baseline';
import type { BaselineMetricKey } from '../types/stylometry';

const LEGACY_CUSTOM_BASELINE_KEY = 'mowen_custom_baseline_v1';
const PRESETS_STORAGE_KEY = 'mowen_baseline_presets_v1';
const ACTIVE_BASELINE_ID_KEY = 'mowen_active_baseline_id_v1';

export const BUILTIN_BASELINE_ID = 'builtin-modern-zh';

export interface CustomBaselineMetric {
  mean: number;
  std: number;
}

export interface CustomBaselineRecord {
  name: string;
  description?: string;
  corpusSizeChars?: number;
  updatedAt: string;
  metrics: Record<BaselineMetricKey, CustomBaselineMetric>;
}

export interface BaselinePresetRecord extends CustomBaselineRecord {
  id: string;
  isBuiltin?: boolean;
}

function buildBuiltinPreset(): BaselinePresetRecord {
  const metrics = {} as Record<BaselineMetricKey, CustomBaselineMetric>;
  for (const key of BASELINE_KEYS) {
    metrics[key] = {
      mean: CHINESE_LITERARY_BASELINE[key].mean,
      std: CHINESE_LITERARY_BASELINE[key].std,
    };
  }
  return {
    id: BUILTIN_BASELINE_ID,
    isBuiltin: true,
    name: BUILTIN_BASELINE_META.name,
    description: BUILTIN_BASELINE_META.description,
    corpusSizeChars: BUILTIN_BASELINE_META.corpusSizeChars,
    updatedAt: BUILTIN_BASELINE_META.updatedAt,
    metrics,
  };
}

function generatePresetId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `baseline-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `baseline-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function readStoredUserPresets(): BaselinePresetRecord[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];

  try {
    const raw = window.localStorage.getItem(PRESETS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid: BaselinePresetRecord[] = [];
        for (const item of parsed) {
          try {
            const normalized = validateCustomBaseline(item);
            const id =
              item && typeof item.id === 'string' && item.id.trim() && item.id !== BUILTIN_BASELINE_ID
                ? item.id.trim()
                : generatePresetId();
            valid.push({ ...normalized, id, isBuiltin: false });
          } catch {
            // Skip malformed item
          }
        }
        return valid;
      }
    }

    // One-time migration from legacy single custom baseline slot
    const legacyRaw = window.localStorage.getItem(LEGACY_CUSTOM_BASELINE_KEY);
    if (legacyRaw) {
      const normalized = validateCustomBaseline(JSON.parse(legacyRaw));
      const migrated: BaselinePresetRecord = {
        ...normalized,
        id: 'custom-migrated-v1',
        isBuiltin: false,
      };
      window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify([migrated]));
      window.localStorage.setItem(ACTIVE_BASELINE_ID_KEY, migrated.id);
      window.localStorage.removeItem(LEGACY_CUSTOM_BASELINE_KEY);
      return [migrated];
    }
  } catch {
    // Ignore storage read errors
  }

  return [];
}

function writeStoredUserPresets(presets: BaselinePresetRecord[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const clean = presets
    .filter((p) => !p.isBuiltin && p.id !== BUILTIN_BASELINE_ID)
    .map(({ isBuiltin: _unused, ...rest }) => rest);
  window.localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(clean));
}

export function getAllBaselinePresets(): BaselinePresetRecord[] {
  const builtin = buildBuiltinPreset();
  const userPresets = readStoredUserPresets();
  return [builtin, ...userPresets];
}

export function getActiveBaselineId(): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    return BUILTIN_BASELINE_ID;
  }
  const all = getAllBaselinePresets();
  const savedId = window.localStorage.getItem(ACTIVE_BASELINE_ID_KEY);
  if (savedId && all.some((p) => p.id === savedId)) {
    return savedId;
  }
  return BUILTIN_BASELINE_ID;
}

export function getActiveBaselineRecord(): BaselinePresetRecord {
  const all = getAllBaselinePresets();
  const activeId = getActiveBaselineId();
  return all.find((p) => p.id === activeId) ?? all[0];
}

export function getCustomBaselineRecord(): CustomBaselineRecord | null {
  const active = getActiveBaselineRecord();
  return active.isBuiltin ? null : active;
}

export function getActiveBaseline(): Record<BaselineMetricKey, BaselineEntry> {
  const active = getActiveBaselineRecord();
  if (active.isBuiltin) return CHINESE_LITERARY_BASELINE;

  const merged = {} as Record<BaselineMetricKey, BaselineEntry>;
  for (const key of BASELINE_KEYS) {
    const base = CHINESE_LITERARY_BASELINE[key];
    const override = active.metrics[key];
    merged[key] = {
      ...base,
      mean: override.mean,
      std: override.std,
    };
  }
  return merged;
}

export function getActiveBaselineName(): string {
  return getActiveBaselineRecord().name;
}

export function setDefaultBaselineId(id: string): BaselinePresetRecord {
  const all = getAllBaselinePresets();
  const target = all.find((p) => p.id === id);
  if (!target) {
    throw new Error('未找到指定的基准预设。');
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(ACTIVE_BASELINE_ID_KEY, target.id);
  }
  return target;
}

export function upsertBaselinePreset(
  record: Omit<CustomBaselineRecord, 'updatedAt'> & { id?: string; updatedAt?: string },
  setAsDefault = true,
): BaselinePresetRecord {
  const validated = validateCustomBaseline(record);
  const existing = readStoredUserPresets();

  const candidateId =
    record.id && record.id !== BUILTIN_BASELINE_ID ? record.id : undefined;
  const idx = candidateId ? existing.findIndex((p) => p.id === candidateId) : -1;

  const saved: BaselinePresetRecord = {
    ...validated,
    id: idx >= 0 ? existing[idx].id : generatePresetId(),
    isBuiltin: false,
    updatedAt: new Date().toISOString(),
  };

  let next: BaselinePresetRecord[];
  if (idx >= 0) {
    next = [...existing];
    next[idx] = saved;
  } else {
    next = [saved, ...existing];
  }

  writeStoredUserPresets(next);
  if (setAsDefault && typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(ACTIVE_BASELINE_ID_KEY, saved.id);
  }
  return saved;
}

export function deleteBaselinePreset(id: string): BaselinePresetRecord[] {
  if (id === BUILTIN_BASELINE_ID) {
    return getAllBaselinePresets();
  }
  const existing = readStoredUserPresets();
  const next = existing.filter((p) => p.id !== id);
  writeStoredUserPresets(next);

  if (typeof window !== 'undefined' && window.localStorage) {
    const activeId = window.localStorage.getItem(ACTIVE_BASELINE_ID_KEY);
    if (activeId === id) {
      window.localStorage.setItem(ACTIVE_BASELINE_ID_KEY, BUILTIN_BASELINE_ID);
    }
  }
  return getAllBaselinePresets();
}

export function saveCustomBaseline(record: CustomBaselineRecord): BaselinePresetRecord {
  return upsertBaselinePreset(record, true);
}

export function resetCustomBaseline(): void {
  setDefaultBaselineId(BUILTIN_BASELINE_ID);
}

/**
 * Validate and normalize either a wrapped CustomBaselineRecord or a flat
 * { sentenceLenMean: { mean, std }, ... } JSON object produced by Colab.
 */
export function validateCustomBaseline(candidate: unknown): CustomBaselineRecord {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('基准文件格式错误：顶层必须为 JSON 对象。');
  }
  const obj = candidate as Record<string, unknown>;

  const rawMetrics =
    obj.metrics && typeof obj.metrics === 'object'
      ? (obj.metrics as Record<string, unknown>)
      : obj;

  const metrics = {} as Record<BaselineMetricKey, CustomBaselineMetric>;

  for (const key of BASELINE_KEYS) {
    const entry = rawMetrics[key];
    if (!entry || typeof entry !== 'object') {
      throw new Error(`基准文件缺少必要维度 "${key}"（${CHINESE_LITERARY_BASELINE[key].label}）。`);
    }
    const { mean, std } = entry as Record<string, unknown>;
    if (typeof mean !== 'number' || !Number.isFinite(mean)) {
      throw new Error(`维度 "${key}" 的 mean 必须为有效数字。`);
    }
    if (typeof std !== 'number' || !Number.isFinite(std) || std <= 0) {
      throw new Error(`维度 "${key}" 的 std 必须为大于 0 的有效数字。`);
    }
    metrics[key] = {
      mean: Math.round(mean * 10000) / 10000,
      std: Math.round(std * 10000) / 10000,
    };
  }

  return {
    name:
      typeof obj.name === 'string' && obj.name.trim()
        ? obj.name.trim()
        : '自定义校准基准库',
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : undefined,
    corpusSizeChars:
      typeof obj.corpusSizeChars === 'number' && Number.isFinite(obj.corpusSizeChars)
        ? Math.round(obj.corpusSizeChars)
        : undefined,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : new Date().toISOString(),
    metrics,
  };
}

export function importBaselineFromJson(jsonText: string): CustomBaselineRecord {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('JSON 解析失败，请检查基准文件语法是否完整。');
  }
  return validateCustomBaseline(parsed);
}

export function exportBaselineToJson(preset?: BaselinePresetRecord): void {
  const target = preset ?? getActiveBaselineRecord();

  const metrics = {} as Record<BaselineMetricKey, { mean: number; std: number; label: string }>;
  for (const key of BASELINE_KEYS) {
    metrics[key] = {
      mean: target.metrics[key].mean,
      std: target.metrics[key].std,
      label: CHINESE_LITERARY_BASELINE[key].label,
    };
  }

  const payload = {
    schemaVersion: 'mowen-baseline-v1',
    name: target.name,
    description:
      target.description ??
      '可由 Colab 批量统计真实中文语料生成同名字段替换后，再导入墨纹 MoWen。',
    corpusSizeChars: target.corpusSizeChars,
    updatedAt: target.updatedAt,
    metrics,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = payload.name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'mowen_baseline';
  a.href = url;
  a.download = `${safeName}.baseline.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
