import { BASELINE_KEYS, CORE_FUNCTION_WORDS } from '../config/baseline';
import {
  BUILTIN_RHETORIC_CARDS,
  DIMENSION_SLIDER_SPECS,
  type RhetoricCategory,
  type RhetoricTechniqueCard,
} from '../config/rhetoricLibrary';
import { getActiveBaseline, getActiveBaselineName } from './baselineService';
import type {
  BaselineMetricKey,
  QuantitativeMetrics,
  SceneExemplar,
  StyleIntensity,
  StyleProfile,
} from '../types/stylometry';

const CUSTOM_RHETORIC_STORAGE_KEY = 'mowen_custom_rhetoric_cards_v1';

export function getCustomRhetoricCards(): RhetoricTechniqueCard[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_RHETORIC_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is RhetoricTechniqueCard =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              typeof item.title === 'string' &&
              typeof item.directive === 'string',
          ),
      )
      .map((item) => ({
        id: item.id,
        category: isValidCategory(item.category) ? item.category : 'rhetoric',
        title: item.title.trim(),
        shortDesc: (item.shortDesc || '').trim() || item.directive.trim().slice(0, 32),
        directive: item.directive.trim(),
        isCustom: true,
      }));
  } catch {
    return [];
  }
}

export function saveCustomRhetoricCard(input: {
  category: RhetoricCategory;
  title: string;
  shortDesc: string;
  directive: string;
}): { card: RhetoricTechniqueCard; allCustom: RhetoricTechniqueCard[] } {
  const existing = getCustomRhetoricCards();
  const card: RhetoricTechniqueCard = {
    id: `custom-rhe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    category: input.category,
    title: input.title.trim(),
    shortDesc: input.shortDesc.trim() || input.directive.trim().slice(0, 32),
    directive: input.directive.trim(),
    isCustom: true,
  };
  const next = [card, ...existing];
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(CUSTOM_RHETORIC_STORAGE_KEY, JSON.stringify(next));
  }
  return { card, allCustom: next };
}

export function deleteCustomRhetoricCard(id: string): RhetoricTechniqueCard[] {
  const existing = getCustomRhetoricCards();
  const next = existing.filter((c) => c.id !== id);
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(CUSTOM_RHETORIC_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

function isValidCategory(val: unknown): val is RhetoricCategory {
  return (
    val === 'narrative' ||
    val === 'rhetoric' ||
    val === 'syntax' ||
    val === 'dialogue' ||
    val === 'antiPattern'
  );
}

export function clampSliderValue(key: BaselineMetricKey, value: number): number {
  const spec = DIMENSION_SLIDER_SPECS.find((s) => s.key === key);
  if (!spec) return value;
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  // Snap gently to precision of step
  const decimals = spec.step < 0.01 ? 3 : spec.step < 0.1 ? 2 : spec.step < 1 ? 1 : 0;
  const factor = 10 ** decimals;
  return Math.round(clamped * factor) / factor;
}

export function createNeutralSliderValues(): Record<BaselineMetricKey, number> {
  const baseline = getActiveBaseline();
  const values = {} as Record<BaselineMetricKey, number>;
  for (const key of BASELINE_KEYS) {
    values[key] = clampSliderValue(key, baseline[key].mean);
  }
  return values;
}

export function createSliderValuesFromZOffsets(
  zOffsets: Partial<Record<BaselineMetricKey, number>>,
): Record<BaselineMetricKey, number> {
  const baseline = getActiveBaseline();
  const values = {} as Record<BaselineMetricKey, number>;
  for (const key of BASELINE_KEYS) {
    const z = zOffsets[key] ?? 0;
    const raw = baseline[key].mean + z * baseline[key].std;
    values[key] = clampSliderValue(key, raw);
  }
  return values;
}

export function extractSliderValuesFromProfile(
  metrics: QuantitativeMetrics,
): Record<BaselineMetricKey, number> {
  return {
    sentenceLenMean: clampSliderValue('sentenceLenMean', metrics.sentenceLenMean),
    sentenceLenStd: clampSliderValue('sentenceLenStd', metrics.sentenceLenStd),
    clauseLenMean: clampSliderValue('clauseLenMean', metrics.clauseLenMean),
    mattr: clampSliderValue('mattr', metrics.mattr),
    dialogueRatio: clampSliderValue('dialogueRatio', metrics.dialogueRatio),
    monosyllabicWordRatio: clampSliderValue('monosyllabicWordRatio', metrics.monosyllabicWordRatio),
    fourCharIdiomPer1k: clampSliderValue('fourCharIdiomPer1k', metrics.fourCharIdiomPer1k),
    archaicWordPer1k: clampSliderValue('archaicWordPer1k', metrics.archaicWordPer1k),
    dashPer1k: clampSliderValue('dashPer1k', metrics.punctuationPer1k.dash),
    ellipsisPer1k: clampSliderValue('ellipsisPer1k', metrics.punctuationPer1k.ellipsis),
    exclamationPer1k: clampSliderValue('exclamationPer1k', metrics.punctuationPer1k.exclamation),
    questionPer1k: clampSliderValue('questionPer1k', metrics.punctuationPer1k.question),
    dePer1k: clampSliderValue('dePer1k', metrics.functionWordFreq['的'] ?? 32),
    lePer1k: clampSliderValue('lePer1k', metrics.functionWordFreq['了'] ?? 18),
  };
}

/**
 * Convert the 14 mixer slider values into a full valid QuantitativeMetrics object
 * with live Z-scores calibrated against the active default baseline.
 */
export function buildQuantitativeFromSliders(
  values: Record<BaselineMetricKey, number>,
  baseMetrics?: QuantitativeMetrics | null,
): QuantitativeMetrics {
  const baseline = getActiveBaseline();
  const zScores = {} as Record<BaselineMetricKey, number>;
  for (const key of BASELINE_KEYS) {
    const entry = baseline[key];
    const z = entry.std > 0 ? (values[key] - entry.mean) / entry.std : 0;
    zScores[key] = Math.round(z * 1000) / 1000;
  }

  const functionWordFreq: Record<string, number> = {};
  for (const w of CORE_FUNCTION_WORDS) {
    functionWordFreq[w] = baseMetrics?.functionWordFreq[w] ?? 0;
  }
  functionWordFreq['的'] = Math.round(values.dePer1k * 100) / 100;
  functionWordFreq['了'] = Math.round(values.lePer1k * 100) / 100;
  if (!functionWordFreq['地']) {
    functionWordFreq['地'] = 2.5;
  }

  const estimatedPeriod =
    values.sentenceLenMean > 0 ? Math.round((1000 / values.sentenceLenMean) * 10) / 10 : 35;
  const estimatedComma =
    values.clauseLenMean > 0
      ? Math.max(0, Math.round((1000 / values.clauseLenMean - estimatedPeriod) * 10) / 10)
      : 65;

  return {
    totalChars: baseMetrics?.totalChars ?? 0,
    sentenceCount: baseMetrics?.sentenceCount ?? 0,
    sentenceLenMean: values.sentenceLenMean,
    sentenceLenStd: values.sentenceLenStd,
    clauseLenMean: values.clauseLenMean,
    mattr: values.mattr,
    dialogueRatio: values.dialogueRatio,
    monosyllabicWordRatio: values.monosyllabicWordRatio,
    fourCharIdiomPer1k: values.fourCharIdiomPer1k,
    archaicWordPer1k: values.archaicWordPer1k,
    punctuationPer1k: {
      comma: baseMetrics?.punctuationPer1k.comma ?? estimatedComma,
      period: baseMetrics?.punctuationPer1k.period ?? estimatedPeriod,
      dash: values.dashPer1k,
      ellipsis: values.ellipsisPer1k,
      exclamation: values.exclamationPer1k,
      question: values.questionPer1k,
      semicolon: baseMetrics?.punctuationPer1k.semicolon ?? 1.2,
      colon: baseMetrics?.punctuationPer1k.colon ?? 3.5,
    },
    functionWordFreq,
    zScores,
  };
}

export interface MixerBuildProfileInput {
  existingProfileId?: string | null;
  existingCreatedAt?: string;
  baseQuantitative?: QuantitativeMetrics | null;
  name: string;
  authorHint: string;
  narrativeVoice: string;
  styleSummary: string;
  intensity: StyleIntensity;
  sliderValues: Record<BaselineMetricKey, number>;
  selectedTechniqueIds: string[];
  customCards: RhetoricTechniqueCard[];
  /** Preserved qualitative lines when starting from an imported/loaded StyleProfile */
  inheritedQualitative?: {
    rhythmAndSyntax: string[];
    imageryAndSensory: string[];
    lexiconStyle: string[];
    dialogueStyle: string[];
    antiPatterns: string[];
  } | null;
  antiAdjectiveGuard: boolean;
  empiricalPosGuard: boolean;
  enabledLexiconIds: string[];
  customDirectives: string[];
  exemplars: SceneExemplar[];
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = item.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Assemble a complete, valid StyleProfile from the Prompt Mixer state so it can be:
 * 1) Live-compiled via compileStylePrompt() in real time, AND
 * 2) Saved directly into 文风资产库 (localStorage) and run in 受控仿写工作台.
 */
export function buildStyleProfileFromMixer(input: MixerBuildProfileInput): StyleProfile {
  const allCards = [...BUILTIN_RHETORIC_CARDS, ...input.customCards];
  const cardById = new Map(allCards.map((c) => [c.id, c]));

  const selectedCards = input.selectedTechniqueIds
    .map((id) => cardById.get(id))
    .filter((c): c is RhetoricTechniqueCard => Boolean(c));

  const narrativeDirectives = selectedCards
    .filter((c) => c.category === 'narrative')
    .map((c) => `【${c.title}】${c.directive}`);
  const syntaxDirectives = selectedCards
    .filter((c) => c.category === 'syntax')
    .map((c) => `【${c.title}】${c.directive}`);
  const rhetoricDirectives = selectedCards
    .filter((c) => c.category === 'rhetoric')
    .map((c) => `【${c.title}】${c.directive}`);
  const dialogueDirectives = selectedCards
    .filter((c) => c.category === 'dialogue')
    .map((c) => `【${c.title}】${c.directive}`);
  const antiPatternDirectives = selectedCards
    .filter((c) => c.category === 'antiPattern')
    .map((c) => `【${c.title}】${c.directive}`);

  const baseVoice = input.narrativeVoice.trim();
  const combinedVoice = [baseVoice, ...narrativeDirectives].filter(Boolean).join('；');

  const quantitative = buildQuantitativeFromSliders(input.sliderValues, input.baseQuantitative);
  const now = new Date().toISOString();

  const id =
    input.existingProfileId && input.existingProfileId.trim()
      ? input.existingProfileId.trim()
      : `mixer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id,
    name: input.name.trim() || '自定义调音文风',
    authorHint: input.authorHint.trim() || undefined,
    createdAt: input.existingCreatedAt || now,
    updatedAt: now,
    calibratedBaselineName: getActiveBaselineName(),
    sourceDocNames: ['Prompt 调音台合成资产'],
    quantitative,
    qualitative: {
      narrativeVoice:
        combinedVoice || '保持冷静克制、贴合场景呼吸的文学叙述口吻。',
      rhythmAndSyntax: dedupeStrings([
        ...syntaxDirectives,
        ...(input.inheritedQualitative?.rhythmAndSyntax ?? []),
      ]),
      imageryAndSensory: dedupeStrings([
        ...rhetoricDirectives,
        ...(input.inheritedQualitative?.imageryAndSensory ?? []),
      ]),
      lexiconStyle: dedupeStrings([
        ...(input.inheritedQualitative?.lexiconStyle ?? []),
      ]),
      dialogueStyle: dedupeStrings([
        ...dialogueDirectives,
        ...(input.inheritedQualitative?.dialogueStyle ?? []),
      ]),
      antiPatterns: dedupeStrings([
        ...antiPatternDirectives,
        ...(input.inheritedQualitative?.antiPatterns ?? []),
      ]),
      styleSummary:
        input.styleSummary.trim() ||
        '由 Prompt 调音台手工装配的中文文学文风资产，融合定量维度滑块与精选修辞法则。',
    },
    exemplars: input.exemplars,
    composerMeta: {
      selectedTechniqueIds: [...input.selectedTechniqueIds],
      intensity: input.intensity,
      antiAdjectiveGuard: input.antiAdjectiveGuard,
      empiricalPosGuard: input.empiricalPosGuard,
      enabledLexiconIds: [...input.enabledLexiconIds],
      customDirectives: input.customDirectives.map((d) => d.trim()).filter(Boolean),
    },
  };
}

export function exportPromptToMarkdown(filenameBase: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = filenameBase.replace(/[\\/:*?"<>|]/g, '_').trim() || 'mowen_style_prompt';
  a.href = url;
  a.download = `${safeName}.prompt.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
