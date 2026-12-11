import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Database,
  Download,
  FileText,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { BASELINE_KEYS, CHINESE_LITERARY_BASELINE } from '../config/baseline';
import {
  BUILTIN_BASELINE_ID,
  deleteBaselinePreset,
  exportBaselineToJson,
  getActiveBaselineId,
  getAllBaselinePresets,
  importBaselineFromJson,
  setDefaultBaselineId,
  upsertBaselinePreset,
  type BaselinePresetRecord,
  type CustomBaselineMetric,
} from '../services/baselineService';
import {
  calibrateBaselineFromTexts,
  mineNegativeStyleCandidates,
  type NegativeStyleCandidate,
} from '../engine/stylometryEngine';
import {
  createDefaultDimensionWeights,
  createShortTextDimensionWeights,
  exportLexiconTrackerToJson,
  getMetricsConfig,
  importLexiconTrackersFromJson,
  resetMetricsConfig,
  saveMetricsConfig,
  type CustomLexiconTracker,
  type MetricsConfig,
} from '../services/metricsConfigService';
import type { BaselineMetricKey } from '../types/stylometry';

interface BaselineConfigModalProps {
  isOpen: boolean;
  savedProfileCount: number;
  onClose: () => void;
  onBaselineChanged: (syncLibrary: boolean) => void;
}

type ModalTab = 'baseline' | 'dimensions';

const WEIGHT_OPTIONS = [
  { value: 0.5, label: '0.5× 轻' },
  { value: 1, label: '1.0× 标准' },
  { value: 1.5, label: '1.5× 重点' },
  { value: 2, label: '2.0× 核心' },
];

function formatBaselineVal(key: BaselineMetricKey, val: number): string {
  if (key === 'dialogueRatio' || key === 'monosyllabicWordRatio') {
    return `${(val * 100).toFixed(1)}%`;
  }
  if (key === 'mattr') {
    return val.toFixed(3);
  }
  return val.toFixed(2);
}

type DraftMetricsMap = Record<BaselineMetricKey, { mean: string; std: string }>;

function presetToDraftMetrics(preset: BaselinePresetRecord): DraftMetricsMap {
  const map = {} as DraftMetricsMap;
  for (const key of BASELINE_KEYS) {
    map[key] = {
      mean: String(preset.metrics[key].mean),
      std: String(preset.metrics[key].std),
    };
  }
  return map;
}

function parseWordList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,，、;；\n]+/)
        .map((w) => w.trim())
        .filter(Boolean),
    ),
  );
}

export const BaselineConfigModal: React.FC<BaselineConfigModalProps> = ({
  isOpen,
  savedProfileCount,
  onClose,
  onBaselineChanged,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('baseline');
  const [presets, setPresets] = useState<BaselinePresetRecord[]>([]);
  const [activeDefaultId, setActiveDefaultId] = useState<string>(BUILTIN_BASELINE_ID);
  const [viewingId, setViewingId] = useState<string>(BUILTIN_BASELINE_ID);
  const [syncLibraryOnChange, setSyncLibraryOnChange] = useState<boolean>(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Tab 1 manual editing state
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editingPresetId, setEditingPresetId] = useState<string | undefined>(undefined);
  const [draftName, setDraftName] = useState<string>('');
  const [draftDesc, setDraftDesc] = useState<string>('');
  const [draftMetrics, setDraftMetrics] = useState<DraftMetricsMap | null>(null);

  // Tab 2 dimension weights & custom lexicons state
  const [metricsConfig, setMetricsConfig] = useState<MetricsConfig>(() => getMetricsConfig());
  const [newLexName, setNewLexName] = useState<string>('');
  const [newLexMode, setNewLexMode] = useState<'avoid' | 'prefer'>('avoid');
  const [newLexMaxPer1k, setNewLexMaxPer1k] = useState<string>('4');
  const [newLexWords, setNewLexWords] = useState<string>('');
  const [editingLexId, setEditingLexId] = useState<string | null>(null);
  const [editingLexWordsText, setEditingLexWordsText] = useState<string>('');

  // Negative AI Style Corpus Mining state
  const [showNegMiner, setShowNegMiner] = useState<boolean>(false);
  const [negCorpusText, setNegCorpusText] = useState<string>('');
  const [negCorpusName, setNegCorpusName] = useState<string>('AI 禁止风格库高频无效词');
  const [negCorpusFilesCount, setNegCorpusFilesCount] = useState<number>(0);
  const [minedCandidates, setMinedCandidates] = useState<NegativeStyleCandidate[]>([]);
  const [selectedMinedWords, setSelectedMinedWords] = useState<Set<string>>(new Set());
  const [minedTotalChars, setMinedTotalChars] = useState<number>(0);

  const [calibratingCorpus, setCalibratingCorpus] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const corpusCalibrateInputRef = useRef<HTMLInputElement | null>(null);
  const lexiconJsonInputRef = useRef<HTMLInputElement | null>(null);
  const negCorpusFileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshPresets = (preferViewingId?: string) => {
    const all = getAllBaselinePresets();
    const curDefaultId = getActiveBaselineId();
    setPresets(all);
    setActiveDefaultId(curDefaultId);
    if (preferViewingId && all.some((p) => p.id === preferViewingId)) {
      setViewingId(preferViewingId);
    } else if (!all.some((p) => p.id === viewingId)) {
      setViewingId(curDefaultId);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const all = getAllBaselinePresets();
    const curDefaultId = getActiveBaselineId();
    setPresets(all);
    setActiveDefaultId(curDefaultId);
    setViewingId(curDefaultId);
    setMetricsConfig(getMetricsConfig());
    setIsEditing(false);
    setEditingLexId(null);
    setConfirmDeleteId(null);
    setNotice(null);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const viewingPreset = presets.find((p) => p.id === viewingId) ?? presets[0];
  if (!viewingPreset) return null;

  const isViewingDefault = viewingPreset.id === activeDefaultId;

  const persistMetricsConfig = (next: MetricsConfig, msg?: string) => {
    const saved = saveMetricsConfig(next);
    setMetricsConfig(saved);
    onBaselineChanged(false);
    if (msg) {
      setNotice({ type: 'success', text: msg });
    }
  };

  // --- Tab 1 handlers ---
  const handleSetAsDefault = (preset: BaselinePresetRecord) => {
    try {
      setDefaultBaselineId(preset.id);
      refreshPresets(preset.id);
      onBaselineChanged(syncLibraryOnChange);
      setNotice({
        type: 'success',
        text:
          syncLibraryOnChange && savedProfileCount > 0
            ? `已将「${preset.name}」设为默认基准，并同步重算了资产库全部 ${savedProfileCount} 份画像的 Z-score。`
            : `已将「${preset.name}」设为全局默认基准。`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '设置默认基准失败。',
      });
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = importBaselineFromJson(text);
      const saved = upsertBaselinePreset(parsed, true);
      setIsEditing(false);
      refreshPresets(saved.id);
      onBaselineChanged(syncLibraryOnChange);
      setNotice({
        type: 'success',
        text:
          syncLibraryOnChange && savedProfileCount > 0
            ? `已导入「${saved.name}」并设为默认基准，同时刷新了资产库全部 ${savedProfileCount} 份画像的 Z-score。`
            : `已导入「${saved.name}」并设为全局默认基准。`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '导入基准文件失败。',
      });
    }
  };

  const handleCalibrateFromCorpusFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    setCalibratingCorpus(true);
    setNotice(null);
    try {
      const texts: string[] = [];
      for (const f of files) {
        const buf = await f.arrayBuffer();
        let decoded = new TextDecoder('utf-8', { fatal: false }).decode(buf);
        // Auto-fallback to GB18030 if UTF-8 decoding produced replacement glyphs
        if (decoded.includes('\uFFFD')) {
          try {
            decoded = new TextDecoder('gb18030').decode(buf);
          } catch {
            // keep utf-8 fallback
          }
        }
        if (decoded.trim()) texts.push(decoded);
      }

      const result = calibrateBaselineFromTexts(texts, 3000);
      const wanChars = (result.totalChars / 10000).toFixed(1);
      const saved = upsertBaselinePreset(
        {
          name: `本地语料实测基准（${wanChars}万字）`,
          description: `在浏览器本地基于 ${files.length} 个语料文件、${result.chunkCount} 个样本块（共 ${result.totalChars.toLocaleString()} 字）实时测算生成。`,
          corpusSizeChars: result.totalChars,
          metrics: result.metrics,
        },
        true,
      );
      setIsEditing(false);
      refreshPresets(saved.id);
      onBaselineChanged(syncLibraryOnChange);
      setNotice({
        type: 'success',
        text:
          syncLibraryOnChange && savedProfileCount > 0
            ? `已完成本地测算（${files.length} 个文件 / ${result.chunkCount} 块 / ${wanChars} 万字），设为默认基准并重算了资产库 ${savedProfileCount} 份画像。`
            : `已完成本地测算（${files.length} 个文件 / ${result.chunkCount} 块 / ${wanChars} 万字），并已设为全局默认基准。`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '本地测算基准失败，请检查所选语料文件。',
      });
    } finally {
      setCalibratingCorpus(false);
    }
  };

  const handleStartEdit = (asNewCopy: boolean) => {
    setNotice(null);
    setConfirmDeleteId(null);
    const shouldCreateNew = asNewCopy || Boolean(viewingPreset.isBuiltin);
    setEditingPresetId(shouldCreateNew ? undefined : viewingPreset.id);
    setDraftName(
      shouldCreateNew
        ? viewingPreset.isBuiltin
          ? '我的自定义中文基准'
          : `${viewingPreset.name}（副本）`
        : viewingPreset.name,
    );
    setDraftDesc(viewingPreset.description ?? '');
    setDraftMetrics(presetToDraftMetrics(viewingPreset));
    setIsEditing(true);
  };

  const handleDraftMetricChange = (
    key: BaselineMetricKey,
    field: 'mean' | 'std',
    value: string,
  ) => {
    setDraftMetrics((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        [key]: {
          ...prev[key],
          [field]: value,
        },
      };
    });
  };

  const handleSaveManualBaseline = (setAsDefault: boolean) => {
    if (!draftMetrics) return;
    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setNotice({ type: 'error', text: '请先为自定义基准填写名称。' });
      return;
    }

    const metrics = {} as Record<BaselineMetricKey, CustomBaselineMetric>;
    for (const key of BASELINE_KEYS) {
      const meanNum = Number(draftMetrics[key].mean);
      const stdNum = Number(draftMetrics[key].std);
      if (!Number.isFinite(meanNum)) {
        setNotice({
          type: 'error',
          text: `「${CHINESE_LITERARY_BASELINE[key].label}」的均值（mean）必须为有效数字。`,
        });
        return;
      }
      if (!Number.isFinite(stdNum) || stdNum <= 0) {
        setNotice({
          type: 'error',
          text: `「${CHINESE_LITERARY_BASELINE[key].label}」的标准差（std）必须大于 0。`,
        });
        return;
      }
      metrics[key] = { mean: meanNum, std: stdNum };
    }

    try {
      const saved = upsertBaselinePreset(
        {
          id: editingPresetId,
          name: trimmedName,
          description: draftDesc.trim() || undefined,
          corpusSizeChars:
            editingPresetId && !viewingPreset.isBuiltin ? viewingPreset.corpusSizeChars : undefined,
          metrics,
        },
        setAsDefault,
      );
      setIsEditing(false);
      refreshPresets(saved.id);
      if (setAsDefault || saved.id === activeDefaultId) {
        onBaselineChanged(syncLibraryOnChange);
      }
      setNotice({
        type: 'success',
        text: setAsDefault
          ? syncLibraryOnChange && savedProfileCount > 0
            ? `已保存「${saved.name}」并设为默认基准，同步更新了资产库 ${savedProfileCount} 份画像的 Z-score。`
            : `已保存「${saved.name}」并设为全局默认基准。`
          : `已保存自定义基准「${saved.name}」。`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '保存自定义基准失败。',
      });
    }
  };

  const handleDeletePreset = (id: string) => {
    const wasDefault = id === activeDefaultId;
    deleteBaselinePreset(id);
    setConfirmDeleteId(null);
    setIsEditing(false);
    refreshPresets(BUILTIN_BASELINE_ID);
    if (wasDefault) {
      onBaselineChanged(syncLibraryOnChange);
    }
    setNotice({
      type: 'success',
      text: wasDefault
        ? '已删除该基准预设，默认基准已回退为「内置现代汉语默认基准」。'
        : '已删除该自定义基准预设。',
    });
  };

  // --- Tab 2 handlers ---
  const handleToggleDimension = (key: BaselineMetricKey) => {
    const current = metricsConfig.dimensionWeights[key];
    const next: MetricsConfig = {
      ...metricsConfig,
      dimensionWeights: {
        ...metricsConfig.dimensionWeights,
        [key]: { ...current, enabled: !current.enabled },
      },
    };
    persistMetricsConfig(next);
  };

  const handleWeightChange = (key: BaselineMetricKey, weight: number) => {
    const current = metricsConfig.dimensionWeights[key];
    const next: MetricsConfig = {
      ...metricsConfig,
      dimensionWeights: {
        ...metricsConfig.dimensionWeights,
        [key]: { ...current, weight },
      },
    };
    persistMetricsConfig(next);
  };

  const handleAddCustomLexicon = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newLexName.trim();
    const words = parseWordList(newLexWords);
    if (!name) {
      setNotice({ type: 'error', text: '请填写自定义词表名称。' });
      return;
    }
    if (words.length === 0) {
      setNotice({ type: 'error', text: '请至少输入 1 个要追踪的词或字（可用逗号、顿号或空格分隔）。' });
      return;
    }
    const maxCap = Number(newLexMaxPer1k);
    const tracker: CustomLexiconTracker = {
      id: `lex-${Date.now().toString(36)}`,
      name,
      mode: newLexMode,
      enabled: true,
      words,
      maxPer1k:
        newLexMode === 'avoid' && Number.isFinite(maxCap) && maxCap >= 0 ? maxCap : undefined,
    };
    const next: MetricsConfig = {
      ...metricsConfig,
      customLexicons: [...metricsConfig.customLexicons, tracker],
    };
    persistMetricsConfig(next, `已新增自定义词表维度「${name}」（共 ${words.length} 词），将在仿写与质检中即时生效。`);
    setNewLexName('');
    setNewLexWords('');
  };

  const handleToggleLexicon = (id: string) => {
    const next: MetricsConfig = {
      ...metricsConfig,
      customLexicons: metricsConfig.customLexicons.map((t) =>
        t.id === id ? { ...t, enabled: !t.enabled } : t,
      ),
    };
    persistMetricsConfig(next);
  };

  const handleUpdateLexiconCap = (id: string, capStr: string) => {
    const parsed = Number(capStr);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const next: MetricsConfig = {
      ...metricsConfig,
      customLexicons: metricsConfig.customLexicons.map((t) =>
        t.id === id ? { ...t, maxPer1k: parsed } : t,
      ),
    };
    persistMetricsConfig(next);
  };

  const handleSaveEditedLexiconWords = (id: string) => {
    const words = parseWordList(editingLexWordsText);
    if (words.length === 0) {
      setNotice({ type: 'error', text: '词表不能为空，请保留至少 1 个词或直接删除该词表。' });
      return;
    }
    const next: MetricsConfig = {
      ...metricsConfig,
      customLexicons: metricsConfig.customLexicons.map((t) =>
        t.id === id ? { ...t, words } : t,
      ),
    };
    setEditingLexId(null);
    persistMetricsConfig(next, `已更新词表（共 ${words.length} 词）。`);
  };

  const handleDeleteLexicon = (id: string) => {
    const next: MetricsConfig = {
      ...metricsConfig,
      customLexicons: metricsConfig.customLexicons.filter((t) => t.id !== id),
    };
    if (editingLexId === id) setEditingLexId(null);
    persistMetricsConfig(next, '已删除该自定义词表维度。');
  };

  const handleImportLexiconJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = importLexiconTrackersFromJson(text);
      const next: MetricsConfig = {
        ...metricsConfig,
        customLexicons: [...imported, ...metricsConfig.customLexicons],
      };
      persistMetricsConfig(
        next,
        `已导入 ${imported.length} 份词表维度（如「${imported[0].name}」，共 ${imported[0].words.length} 词），已即时启用。`,
      );
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : '导入词表 JSON 失败。',
      });
    }
  };

  const handleUploadNegCorpusFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    const parts: string[] = [];
    for (const f of files) {
      try {
        const content = await f.text();
        if (content.trim()) parts.push(content.trim());
      } catch {
        // skip unreadable file
      }
    }
    const merged = [negCorpusText.trim(), ...parts].filter(Boolean).join('\n\n');
    setNegCorpusText(merged);
    setNegCorpusFilesCount((c) => c + parts.length);
    const { totalChars, candidates } = mineNegativeStyleCandidates(merged, 45);
    setMinedTotalChars(totalChars);
    setMinedCandidates(candidates);
    setSelectedMinedWords(
      new Set(
        candidates
          .filter((item) => item.isReduplicatedOrModifier || item.per1k >= 1.2)
          .slice(0, 28)
          .map((item) => item.word),
      ),
    );
  };

  const handleRunLocalNegMine = () => {
    const { totalChars, candidates } = mineNegativeStyleCandidates(negCorpusText, 45);
    setMinedTotalChars(totalChars);
    setMinedCandidates(candidates);
    if (candidates.length === 0) {
      setNotice({
        type: 'error',
        text: '反面文稿字数过少或未发现重复高频词，请粘贴或上传更多 AI 生成文本（建议 ≥ 1000 字）。',
      });
      return;
    }
    setSelectedMinedWords(
      new Set(
        candidates
          .filter((item) => item.isReduplicatedOrModifier || item.per1k >= 1.2)
          .slice(0, 28)
          .map((item) => item.word),
      ),
    );
    setNotice(null);
  };

  const handleToggleMinedWord = (word: string) => {
    setSelectedMinedWords((prev) => {
      const next = new Set(prev);
      if (next.has(word)) next.delete(word);
      else next.add(word);
      return next;
    });
  };

  const handleSaveMinedNegativeTracker = () => {
    const words = Array.from(selectedMinedWords);
    if (words.length === 0) {
      setNotice({ type: 'error', text: '请至少勾选 1 个要剔除的高频词。' });
      return;
    }
    const tracker: CustomLexiconTracker = {
      id: `lex-neg-${Date.now().toString(36)}`,
      name: negCorpusName.trim() || 'AI 禁止风格库高频无效词',
      description: `从 ${minedTotalChars.toLocaleString()} 字 AI 反面文稿样本中提取（含 ${words.length} 个高频剔除词）。`,
      mode: 'avoid',
      enabled: true,
      words,
      maxPer1k: 3,
    };
    const next: MetricsConfig = {
      ...metricsConfig,
      customLexicons: [tracker, ...metricsConfig.customLexicons],
    };
    setShowNegMiner(false);
    setNegCorpusText('');
    setNegCorpusFilesCount(0);
    setMinedCandidates([]);
    setSelectedMinedWords(new Set());
    persistMetricsConfig(
      next,
      `已创建禁止风格词表「${tracker.name}」（共 ${words.length} 词，上限 3 次/千字），将在仿写与质检中自动拦截。`,
    );
  };

  const enabledDimCount = BASELINE_KEYS.filter(
    (k) => metricsConfig.dimensionWeights[k]?.enabled ?? true,
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 backdrop-blur-[2px] p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="baseline-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-[#FAF8F5] border border-[#E7E5E4] rounded-lg shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Two-Tab Bar */}
        <div className="bg-white px-6 pt-4 border-b border-[#E7E5E4] shrink-0">
          <div className="flex items-start justify-between gap-4 pb-3">
            <div>
              <h2
                id="baseline-modal-title"
                className="text-base font-serif font-semibold text-[#1C1917] flex items-center gap-2"
              >
                <Database className="w-4 h-4 text-[#1E3A5F]" />
                基准库、维度权重与反修饰腔词表设置
              </h2>
              <p className="text-xs text-[#78716C] mt-0.5">
                当前默认基准：
                <strong className="text-[#B42318] font-medium ml-1">
                  {presets.find((p) => p.id === activeDefaultId)?.name ?? '内置现代汉语默认基准'}
                </strong>
                <span className="ml-2 text-[#A8A29E] tabular-figure">
                  · 已启用 {enabledDimCount}/14 维 · 去形容词堆砌铁律：
                  {metricsConfig.antiAdjectiveGuard ? '已开启' : '已关闭'}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-[#78716C] hover:text-[#1C1917] cursor-pointer"
              aria-label="关闭弹窗"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-6 -mb-[1px]">
            <button
              type="button"
              onClick={() => {
                setActiveTab('baseline');
                setNotice(null);
              }}
              className={`pb-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'baseline'
                  ? 'border-[#B42318] text-[#1C1917]'
                  : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              14 维基准数值与默认预设
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('dimensions');
                setNotice(null);
              }}
              className={`pb-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'dimensions'
                  ? 'border-[#B42318] text-[#1C1917]'
                  : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              自定义维度权重与词表（去形容词堆砌）
            </button>
          </div>
        </div>

        {activeTab === 'baseline' ? (
          <>
            {/* Tab 1 Top Action & Sync Strip */}
            <div className="px-6 py-3 bg-white border-b border-[#F0EEEB] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  ref={corpusCalibrateInputRef}
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleCalibrateFromCorpusFiles(e)}
                />
                <button
                  type="button"
                  disabled={calibratingCorpus}
                  onClick={() => corpusCalibrateInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {calibratingCorpus ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  {calibratingCorpus ? '正在本地测算…' : '从本地语料测算基准 (.txt/.md)'}
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => void handleImport(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  导入基准 JSON
                </button>

                <button
                  type="button"
                  onClick={() => handleStartEdit(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  手动新建
                </button>

                <button
                  type="button"
                  onClick={() => exportBaselineToJson(viewingPreset)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] bg-white hover:bg-[#FAF8F5] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出所选 (.json)
                </button>
              </div>

              {savedProfileCount > 0 && (
                <label className="inline-flex items-center gap-2 text-xs text-[#44403C] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={syncLibraryOnChange}
                    onChange={(e) => setSyncLibraryOnChange(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-[#D6D3D1] accent-[#B42318] cursor-pointer"
                  />
                  <span>
                    切换默认基准时，同步重算资产库 <strong className="font-mono">{savedProfileCount}</strong> 份画像 Z-score
                  </span>
                </label>
              )}
            </div>

            {/* Tab 1 Body */}
            <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
              <aside className="w-full md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-[#E7E5E4] bg-white overflow-y-auto p-4 space-y-2">
                <p className="text-[11px] font-medium tracking-wider text-[#78716C] px-1 mb-1">
                  已存基准预设（{presets.length}）
                </p>
                {presets.map((preset) => {
                  const isSelected = preset.id === viewingPreset.id;
                  const isDefault = preset.id === activeDefaultId;
                  return (
                    <div
                      key={preset.id}
                      onClick={() => {
                        setViewingId(preset.id);
                        setIsEditing(false);
                        setConfirmDeleteId(null);
                      }}
                      className={`p-3 rounded-md border transition-colors cursor-pointer space-y-1 ${
                        isSelected
                          ? 'border-[#1E3A5F] bg-[#FAF8F5]'
                          : 'border-[#E7E5E4] bg-white hover:bg-[#FAF8F5]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-medium text-[#1C1917] leading-snug break-words">
                          {preset.name}
                        </span>
                        {isDefault && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#B42318] shrink-0 whitespace-nowrap">
                            <Star className="w-3 h-3 fill-[#B42318]" />
                            默认
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#78716C] tabular-figure flex items-center justify-between gap-2">
                        <span>
                          {preset.isBuiltin
                            ? '系统内置'
                            : preset.corpusSizeChars
                              ? `${(preset.corpusSizeChars / 10000).toFixed(1)} 万字`
                              : '自定义数值'}
                        </span>
                        {!preset.isBuiltin && (
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {confirmDeleteId === preset.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleDeletePreset(preset.id)}
                                  className="text-[#B42318] font-medium hover:underline cursor-pointer"
                                >
                                  删
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-[#78716C] hover:text-[#1C1917] cursor-pointer"
                                >
                                  取消
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(preset.id)}
                                className="p-0.5 text-[#A8A29E] hover:text-[#B42318] cursor-pointer"
                                aria-label={`删除 ${preset.name}`}
                                title="删除此基准"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </aside>

              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {notice && (
                  <div
                    className={`px-3.5 py-2.5 rounded-md border text-xs flex items-center gap-2 bg-white ${
                      notice.type === 'error'
                        ? 'border-[#B42318]/40 text-[#B42318]'
                        : 'border-[#E7E5E4] text-[#15803D]'
                    }`}
                  >
                    {notice.type === 'error' ? (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    )}
                    <span>{notice.text}</span>
                  </div>
                )}

                {isEditing ? (
                  <div className="bg-white border border-[#E7E5E4] rounded-lg p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1C1917]">
                        {editingPresetId ? '编辑自定义基准参数' : '创建新自定义基准'}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsEditing(false)}
                          className="px-2.5 py-1 text-xs text-[#78716C] hover:text-[#1C1917] cursor-pointer"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveManualBaseline(false)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          仅保存
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveManualBaseline(true)}
                          className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] rounded-md cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          保存并设为默认基准
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                          基准名称
                        </label>
                        <input
                          type="text"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          placeholder="例：现当代长篇小说基准（552万字）"
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                          备注说明（可选）
                        </label>
                        <input
                          type="text"
                          value={draftDesc}
                          onChange={(e) => setDraftDesc(e.target.value)}
                          placeholder="记录语料来源或适用题材"
                          className="w-full px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white border border-[#E7E5E4] rounded-lg px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-serif font-semibold text-[#1C1917]">
                          {viewingPreset.name}
                        </h3>
                        {isViewingDefault && (
                          <span className="text-[11px] font-medium text-[#B42318]">
                            当前全局默认生效中
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#78716C] mt-0.5 leading-relaxed">
                        {viewingPreset.description || '14 维现代汉语文学统计参考分布。'}
                        {viewingPreset.corpusSizeChars && (
                          <span className="ml-2 font-mono tabular-figure text-[#57534E]">
                            · 语料规模 {viewingPreset.corpusSizeChars.toLocaleString()} 字
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#44403C] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {viewingPreset.isBuiltin ? '基于此项自定义' : '手动微调数值'}
                      </button>

                      {!isViewingDefault && (
                        <button
                          type="button"
                          onClick={() => handleSetAsDefault(viewingPreset)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Star className="w-3.5 h-3.5" />
                          设为默认基准
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="bg-white border border-[#E7E5E4] rounded-lg overflow-hidden">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#FAF8F5] border-b border-[#E7E5E4] text-[#78716C]">
                        <th className="py-2.5 px-4 text-left font-medium">文体维度</th>
                        <th className="py-2.5 px-3 text-left font-mono font-medium">字段键名</th>
                        <th className="py-2.5 px-3 text-right font-medium">均值 (mean)</th>
                        <th className="py-2.5 px-3 text-right font-medium">标准差 (std)</th>
                        <th className="py-2.5 px-4 text-right font-medium">内置默认参考</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EEEB] tabular-figure">
                      {BASELINE_KEYS.map((key) => {
                        const cur = viewingPreset.metrics[key];
                        const def = CHINESE_LITERARY_BASELINE[key];
                        const changed = cur.mean !== def.mean || cur.std !== def.std;
                        return (
                          <tr key={key} className="hover:bg-[#FAF8F5]/60">
                            <td className="py-2 px-4 font-medium text-[#1C1917]">{def.label}</td>
                            <td className="py-2 px-3 font-mono text-[11px] text-[#78716C]">{key}</td>

                            {isEditing && draftMetrics ? (
                              <>
                                <td className="py-1.5 px-3 text-right">
                                  <input
                                    type="number"
                                    step="any"
                                    value={draftMetrics[key].mean}
                                    onChange={(e) =>
                                      handleDraftMetricChange(key, 'mean', e.target.value)
                                    }
                                    className="w-24 px-2 py-1 text-right font-mono text-xs bg-[#FAF8F5] border border-[#D6D3D1] rounded focus:outline-none focus:border-[#B42318]"
                                  />
                                </td>
                                <td className="py-1.5 px-3 text-right">
                                  <input
                                    type="number"
                                    step="any"
                                    min="0.0001"
                                    value={draftMetrics[key].std}
                                    onChange={(e) =>
                                      handleDraftMetricChange(key, 'std', e.target.value)
                                    }
                                    className="w-24 px-2 py-1 text-right font-mono text-xs bg-[#FAF8F5] border border-[#D6D3D1] rounded focus:outline-none focus:border-[#B42318]"
                                  />
                                </td>
                              </>
                            ) : (
                              <>
                                <td
                                  className={`py-2 px-3 text-right font-mono ${
                                    changed ? 'text-[#B42318] font-semibold' : 'text-[#1C1917]'
                                  }`}
                                >
                                  {formatBaselineVal(key, cur.mean)}
                                </td>
                                <td
                                  className={`py-2 px-3 text-right font-mono ${
                                    changed ? 'text-[#B42318] font-semibold' : 'text-[#57534E]'
                                  }`}
                                >
                                  ± {formatBaselineVal(key, cur.std)}
                                </td>
                              </>
                            )}

                            <td className="py-2 px-4 text-right font-mono text-[#A8A29E]">
                              {formatBaselineVal(key, def.mean)} ± {formatBaselineVal(key, def.std)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        ) : (
          /* Tab 2: Custom Dimension Weights + Anti-Adjective Guard + Custom Lexicon Trackers */
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {notice && (
              <div
                className={`px-3.5 py-2.5 rounded-md border text-xs flex items-center gap-2 bg-white ${
                  notice.type === 'error'
                    ? 'border-[#B42318]/40 text-[#B42318]'
                    : 'border-[#E7E5E4] text-[#15803D]'
                }`}
              >
                {notice.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{notice.text}</span>
              </div>
            )}

            {/* Section A: Anti-Adjective Bloat Guard */}
            <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <h3 className="text-sm font-serif font-semibold text-[#1C1917] flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-[#B42318]" />
                    去 AI 形容词堆砌 &amp; 动词白描铁律
                  </h3>
                  <p className="text-xs text-[#57534E] leading-relaxed">
                    开启后，仿写 Prompt 会强制优先使用精准动词与具体名词白描，禁止名词前叠用双形容词和流水状语（如“缓缓地/微微地/一丝/一抹/苍白而阴郁的”），同时 Critic 质检会对 AI 散文腔严格扣分并触发精修减脂。
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1C1917] cursor-pointer select-none shrink-0 pt-0.5">
                  <input
                    type="checkbox"
                    checked={metricsConfig.antiAdjectiveGuard}
                    onChange={(e) =>
                      persistMetricsConfig(
                        { ...metricsConfig, antiAdjectiveGuard: e.target.checked },
                        e.target.checked
                          ? '已开启「去形容词堆砌 & 动词白描铁律」，下次仿写与质检即时生效。'
                          : '已关闭「去形容词堆砌铁律」。',
                      )
                    }
                    className="w-4 h-4 rounded border-[#D6D3D1] accent-[#B42318] cursor-pointer"
                  />
                  <span>{metricsConfig.antiAdjectiveGuard ? '已开启保护' : '已关闭'}</span>
                </label>
              </div>
            </section>

            {/* Section B: 14-Dim Toggle & Weight Control */}
            <section className="bg-white border border-[#E7E5E4] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E7E5E4] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-serif font-semibold text-[#1C1917]">
                    14 维统计开关与 Burrows&apos; Delta 权重
                  </h3>
                  <p className="text-xs text-[#78716C] mt-0.5">
                    关闭的维度不再参与 Burrows&apos; Delta 计算，也不再写入仿写 Prompt；短文本仿写推荐开启「短文精测预设」。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      persistMetricsConfig(
                        {
                          ...metricsConfig,
                          dimensionWeights: createShortTextDimensionWeights(),
                        },
                        '已切换为「短文精测权重」：关闭对话占比、降低稀松标点权重，强化分句与“的/了”虚词权重。',
                      )
                    }
                    className="px-3 py-1.5 text-xs font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    一键短文精测预设
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      persistMetricsConfig(
                        {
                          ...metricsConfig,
                          dimensionWeights: createDefaultDimensionWeights(),
                        },
                        '已恢复全部 14 维等权（1.0×）启用。',
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#57534E] hover:text-[#1C1917] bg-[#FAF8F5] border border-[#E7E5E4] rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    恢复等权
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-[#F0EEEB]">
                {BASELINE_KEYS.map((key) => {
                  const cfg = metricsConfig.dimensionWeights[key] ?? { enabled: true, weight: 1 };
                  const def = CHINESE_LITERARY_BASELINE[key];
                  return (
                    <div
                      key={key}
                      className={`px-4 py-2.5 bg-white flex items-center justify-between gap-3 ${
                        cfg.enabled ? '' : 'opacity-55'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={cfg.enabled}
                          onChange={() => handleToggleDimension(key)}
                          className="w-3.5 h-3.5 rounded border-[#D6D3D1] accent-[#1E3A5F] cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#1C1917] truncate">
                            {def.label}
                          </div>
                          <div className="text-[11px] font-mono text-[#A8A29E]">{key}</div>
                        </div>
                      </label>

                      <select
                        value={cfg.weight}
                        disabled={!cfg.enabled}
                        onChange={(e) => handleWeightChange(key, Number(e.target.value))}
                        className="px-2 py-1 text-xs font-mono bg-[#FAF8F5] border border-[#E7E5E4] rounded text-[#1C1917] focus:outline-none focus:border-[#1E3A5F] disabled:opacity-50"
                        aria-label={`${def.label} 权重`}
                      >
                        {WEIGHT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section C: Custom Lexicon Dimensions & Negative AI Style Library */}
            <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#F0EEEB]">
                <div>
                  <h3 className="text-sm font-serif font-semibold text-[#1C1917]">
                    禁止风格词表 &amp; 自定义词表维度（质检实时扫描 + 注入仿写指令）
                  </h3>
                  <p className="text-xs text-[#78716C] mt-0.5">
                    支持导入 Colab 正反语料对比挖出的 <span className="font-mono">.lexicon.json</span>，或直接上传 AI 生成文稿作为反面例子本地提取高频无效词。
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    ref={lexiconJsonInputRef}
                    type="file"
                    accept=".json,application/json"
                    className="hidden"
                    onChange={(e) => void handleImportLexiconJson(e)}
                  />
                  <button
                    type="button"
                    onClick={() => lexiconJsonInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    导入 Colab 禁止词表 (.json)
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowNegMiner((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B42318] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#B42318]/35 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {showNegMiner ? '收起反面文稿提取器' : '从 AI 反面文稿提取'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const reset = resetMetricsConfig();
                      setMetricsConfig(reset);
                      onBaselineChanged(false);
                      setNotice({ type: 'success', text: '已重置全部维度权重与默认词表配置。' });
                    }}
                    className="inline-flex items-center gap-1 text-xs text-[#78716C] hover:text-[#B42318] cursor-pointer ml-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    重置
                  </button>
                </div>
              </div>

              {/* Inline Local Negative AI Corpus Miner */}
              {showNegMiner && (
                <div className="p-4 rounded-md border border-[#B42318]/30 bg-[#FAF8F5] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[#1C1917]">
                        禁止风格库（AI 反面样本文稿）本地高频词提取器
                      </p>
                      <p className="text-[11px] text-[#78716C] mt-0.5">
                        上传多篇 AI 生成的“反面例稿”（.txt/.md）或直接粘贴文本，系统会自动优先筛出高频叠加词、叠字副词与无效修饰词，勾选后一键保存为严控词表。
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        ref={negCorpusFileInputRef}
                        type="file"
                        accept=".txt,.md,text/plain,text/markdown"
                        multiple
                        className="hidden"
                        onChange={(e) => void handleUploadNegCorpusFiles(e)}
                      />
                      <button
                        type="button"
                        onClick={() => negCorpusFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        批量上传 AI 反面文稿 (.txt/.md)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                    <input
                      type="text"
                      value={negCorpusName}
                      onChange={(e) => setNegCorpusName(e.target.value)}
                      placeholder="禁止词表名称"
                      className="sm:col-span-6 px-2.5 py-1.5 text-xs bg-white border border-[#E7E5E4] rounded-md text-[#1C1917]"
                    />
                    <div className="sm:col-span-6 text-[11px] text-[#78716C] tabular-figure flex items-center justify-end gap-3">
                      {negCorpusFilesCount > 0 && <span>已载入 {negCorpusFilesCount} 个文件</span>}
                      <span>
                        当前反面语料 {negCorpusText.replace(/\s+/g, '').length.toLocaleString()} 字
                      </span>
                    </div>
                  </div>

                  <textarea
                    rows={4}
                    value={negCorpusText}
                    onChange={(e) => setNegCorpusText(e.target.value)}
                    placeholder="直接粘贴几段充满“AI 腔 / 形容词堆砌”的反面样本文稿，或点击上方按钮批量上传 .txt / .md……"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E7E5E4] rounded-md text-[#1C1917] leading-relaxed focus:outline-none focus:border-[#B42318]"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={handleRunLocalNegMine}
                      disabled={!negCorpusText.trim()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] disabled:bg-[#D6D3D1] rounded-md cursor-pointer"
                    >
                      开始提取高频无效词
                    </button>
                    {minedCandidates.length > 0 && (
                      <span className="text-[11px] text-[#57534E] tabular-figure">
                        已筛出 {minedCandidates.length} 个候选词，当前勾选{' '}
                        <strong className="text-[#B42318]">{selectedMinedWords.size}</strong> 词（点击可取消剧情人名/普通名词）
                      </span>
                    )}
                  </div>

                  {minedCandidates.length > 0 && (
                    <div className="pt-2 border-t border-[#E7E5E4] space-y-3">
                      <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto py-1">
                        {minedCandidates.map((cand) => {
                          const checked = selectedMinedWords.has(cand.word);
                          return (
                            <button
                              key={cand.word}
                              type="button"
                              onClick={() => handleToggleMinedWord(cand.word)}
                              className={`px-2 py-1 text-xs rounded border transition-colors cursor-pointer tabular-figure ${
                                checked
                                  ? 'bg-[#B42318] text-white border-[#B42318]'
                                  : 'bg-white text-[#57534E] border-[#E7E5E4] hover:border-[#D6D3D1]'
                              }`}
                              title={`出现 ${cand.count} 次（${cand.per1k} 次/千字）`}
                            >
                              {cand.word}
                              <span
                                className={`ml-1 font-mono text-[10px] ${
                                  checked ? 'text-white/80' : 'text-[#A8A29E]'
                                }`}
                              >
                                ×{cand.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedMinedWords(new Set())}
                          className="px-2.5 py-1 text-xs text-[#78716C] hover:text-[#1C1917] cursor-pointer"
                        >
                          全不选
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveMinedNegativeTracker}
                          disabled={selectedMinedWords.size === 0}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] disabled:bg-[#D6D3D1] rounded-md cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          保存为禁止风格词表（{selectedMinedWords.size} 词）
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Existing Trackers */}
              <div className="space-y-3">
                {metricsConfig.customLexicons.map((tracker) => {
                  const isEditingThis = editingLexId === tracker.id;
                  return (
                    <div
                      key={tracker.id}
                      className="p-3.5 rounded-md border border-[#E7E5E4] bg-[#FAF8F5]/50 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={tracker.enabled}
                            onChange={() => handleToggleLexicon(tracker.id)}
                            className="w-3.5 h-3.5 rounded border-[#D6D3D1] accent-[#B42318] cursor-pointer"
                          />
                          <span className="text-xs font-semibold text-[#1C1917]">
                            {tracker.name}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              tracker.mode === 'avoid' ? 'text-[#B42318]' : 'text-[#1E3A5F]'
                            }`}
                          >
                            · {tracker.mode === 'avoid' ? '严控避坑' : '偏好融入'}（{tracker.words.length} 词）
                          </span>
                        </label>

                        <div className="flex items-center gap-3 text-xs">
                          {tracker.mode === 'avoid' && (
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#57534E]">
                              <span>上限</span>
                              <input
                                type="number"
                                min="0"
                                step="1"
                                value={tracker.maxPer1k ?? 5}
                                onChange={(e) => handleUpdateLexiconCap(tracker.id, e.target.value)}
                                className="w-14 px-1.5 py-0.5 text-right font-mono bg-white border border-[#E7E5E4] rounded text-[#1C1917]"
                              />
                              <span>次/千字</span>
                            </label>
                          )}

                          <button
                            type="button"
                            onClick={() => exportLexiconTrackerToJson(tracker)}
                            className="text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                            title="导出词表 .json"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (isEditingThis) {
                                setEditingLexId(null);
                              } else {
                                setEditingLexId(tracker.id);
                                setEditingLexWordsText(tracker.words.join('、'));
                              }
                            }}
                            className="text-[#1E3A5F] hover:underline cursor-pointer"
                          >
                            {isEditingThis ? '取消编辑' : '编辑词表'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteLexicon(tracker.id)}
                            className="text-[#78716C] hover:text-[#B42318] cursor-pointer"
                            title="删除词表"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {tracker.description && (
                        <p className="text-[11px] text-[#78716C]">{tracker.description}</p>
                      )}

                      {isEditingThis ? (
                        <div className="space-y-2 pt-1">
                          <textarea
                            rows={2}
                            value={editingLexWordsText}
                            onChange={(e) => setEditingLexWordsText(e.target.value)}
                            placeholder="用顿号、逗号或空格分隔词汇"
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#D6D3D1] rounded focus:outline-none focus:border-[#B42318]"
                          />
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleSaveEditedLexiconWords(tracker.id)}
                              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] rounded cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              保存词表
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#57534E] leading-relaxed font-serif">
                          {tracker.words.join(' · ')}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add New Custom Lexicon Form */}
              <form
                onSubmit={handleAddCustomLexicon}
                className="pt-3 border-t border-[#F0EEEB] space-y-3"
              >
                <p className="text-xs font-semibold text-[#1C1917]">新增自定义词表维度</p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    value={newLexName}
                    onChange={(e) => setNewLexName(e.target.value)}
                    placeholder="维度名称（例：翻译腔高频词 / 鲁迅口吻词）"
                    className="sm:col-span-5 px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                  />
                  <select
                    value={newLexMode}
                    onChange={(e) => setNewLexMode(e.target.value as 'avoid' | 'prefer')}
                    className="sm:col-span-4 px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917]"
                  >
                    <option value="avoid">严控避坑（超标自动报警）</option>
                    <option value="prefer">特色偏好（注入仿写参考）</option>
                  </select>
                  {newLexMode === 'avoid' ? (
                    <div className="sm:col-span-3 flex items-center gap-1.5 text-xs text-[#57534E]">
                      <span className="whitespace-nowrap">上限</span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={newLexMaxPer1k}
                        onChange={(e) => setNewLexMaxPer1k(e.target.value)}
                        className="w-full px-2 py-1.5 text-xs font-mono bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917]"
                      />
                      <span className="whitespace-nowrap">/千字</span>
                    </div>
                  ) : (
                    <div className="sm:col-span-3 text-[11px] text-[#78716C] flex items-center">
                      无上限限制
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    value={newLexWords}
                    onChange={(e) => setNewLexWords(e.target.value)}
                    placeholder="输入追踪词汇，用顿号、逗号或空格分隔（例：苍白、阴郁、斑驳、死寂、不由自主）"
                    className="flex-1 px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    添加维度
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
