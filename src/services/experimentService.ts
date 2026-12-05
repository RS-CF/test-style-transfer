import type { MetricGap, SceneType, StyleIntensity } from '../types/stylometry';

const EXPERIMENT_STORAGE_KEY = 'mowen_experiment_records_v1';
const MAX_STORED_RECORDS = 100;

export interface ExperimentRoundRecord {
  roundIndex: number;
  label: string;
  outputText: string;
  outputChars: number;
  beforeDelta: number | null;
  afterDelta: number | null;
  deltaImprovementPct: number | null;
  semanticFidelityScore: number | null;
  fluencyScore: number | null;
  violatedAntiPatterns: string[];
  actionableFeedback: string[];
  passed: boolean | null;
  metricGaps: MetricGap[];
}

export interface ExperimentRecord {
  id: string;
  timestamp: string;
  baselineName: string;
  profileId: string;
  profileName: string;
  authorHint?: string;
  modelId: string;
  intensity: StyleIntensity;
  autoRefine: boolean;
  detectedScene: SceneType;
  sourceText: string;
  sourceChars: number;
  translatedRules: string[];
  usedExemplarIds: string[];
  compiledPrompt: string;
  rounds: ExperimentRoundRecord[];
}

export function getExperimentRecords(): ExperimentRecord[] {
  try {
    const raw = window.localStorage.getItem(EXPERIMENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ExperimentRecord =>
        Boolean(r && typeof r === 'object' && typeof r.id === 'string' && Array.isArray(r.rounds)),
    );
  } catch {
    return [];
  }
}

export function upsertExperimentRecord(record: ExperimentRecord): ExperimentRecord[] {
  const existing = getExperimentRecords();
  const idx = existing.findIndex((r) => r.id === record.id);

  let next: ExperimentRecord[];
  if (idx >= 0) {
    next = [...existing];
    next[idx] = record;
  } else {
    next = [record, ...existing].slice(0, MAX_STORED_RECORDS);
  }

  try {
    window.localStorage.setItem(EXPERIMENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // If localStorage is tight, trim oldest half and retry once
    const trimmed = next.slice(0, Math.max(10, Math.floor(next.length / 2)));
    try {
      window.localStorage.setItem(EXPERIMENT_STORAGE_KEY, JSON.stringify(trimmed));
      return trimmed;
    } catch {
      // ignore overflow
    }
  }
  return next;
}

export function deleteExperimentRecord(id: string): ExperimentRecord[] {
  const next = getExperimentRecords().filter((r) => r.id !== id);
  window.localStorage.setItem(EXPERIMENT_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearExperimentRecords(): ExperimentRecord[] {
  window.localStorage.removeItem(EXPERIMENT_STORAGE_KEY);
  return [];
}

/**
 * Export one or more experiment runs as standard UTF-8 JSONL
 * (one JSON object per line, directly readable via pandas.read_json(..., lines=True)).
 */
export function exportRecordsToJsonl(records: ExperimentRecord[], filenamePrefix?: string): void {
  if (records.length === 0) return;

  const lines = records.map((rec) => JSON.stringify(rec));
  const content = `${lines.join('\n')}\n`;
  const blob = new Blob([content], { type: 'application/x-ndjson;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateStamp = new Date().toISOString().slice(0, 10);
  const safePrefix = (filenamePrefix || 'mowen_eval_batch')
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim();
  a.href = url;
  a.download = `${safePrefix}_${dateStamp}.jsonl`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
