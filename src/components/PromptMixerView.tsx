import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  FileText,
  Layers,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import {
  BUILTIN_RHETORIC_CARDS,
  DIMENSION_SLIDER_SPECS,
  MIXER_PRESET_RECIPES,
  RHETORIC_CATEGORY_META,
  RHETORIC_CATEGORY_ORDER,
  SLIDER_GROUP_META,
  type MixerPresetRecipe,
  type RhetoricCategory,
  type RhetoricTechniqueCard,
  type SliderGroupKey,
} from '../config/rhetoricLibrary';
import { compileStylePrompt } from '../engine/promptCompiler';
import { getActiveBaseline, getActiveBaselineName } from '../services/baselineService';
import { getMetricsConfig } from '../services/metricsConfigService';
import {
  buildStyleProfileFromMixer,
  createNeutralSliderValues,
  createSliderValuesFromZOffsets,
  deleteCustomRhetoricCard,
  exportPromptToMarkdown,
  extractSliderValuesFromProfile,
  getCustomRhetoricCards,
  saveCustomRhetoricCard,
} from '../services/promptMixerService';
import { exportProfileToJson } from '../services/storageService';
import type {
  BaselineMetricKey,
  QuantitativeMetrics,
  SceneExemplar,
  SceneType,
  StyleIntensity,
  StyleProfile,
} from '../types/stylometry';
import { StyleRadarChart } from './StyleRadarChart';

interface PromptMixerViewProps {
  profiles: StyleProfile[];
  initialProfileToLoad: StyleProfile | null;
  baselineVersion: number;
  onClearInitialProfile: () => void;
  onSaveProfile: (profile: StyleProfile) => void;
  onSaveAndGoStudio: (profile: StyleProfile) => void;
  onOpenBaselineModal: () => void;
}

type LeftPanelTab = 'sliders' | 'rhetoric' | 'guards' | 'identity';
type RightPreviewTab = 'prompt' | 'radar' | 'summary';

const SCENE_OPTIONS: { value: SceneType; label: string }[] = [
  { value: 'narration', label: '叙述推进' },
  { value: 'dialogue', label: '人物对话' },
  { value: 'scenery', label: '景物环境' },
  { value: 'psychology', label: '心理活动' },
  { value: 'action', label: '动作描写' },
];

const INTENSITY_OPTIONS: { value: StyleIntensity; label: string; desc: string }[] = [
  { value: 'light', label: '轻度润色', desc: '保留骨架，微调声腔与虚词' },
  { value: 'standard', label: '标准迁移', desc: '意群级句法与节奏重构' },
  { value: 'deep', label: '深度仿写', desc: '全意群重塑与感官重写' },
];

const SLIDER_GROUPS: SliderGroupKey[] = ['rhythm', 'lexicon', 'punctuation'];

export const PromptMixerView: React.FC<PromptMixerViewProps> = ({
  profiles,
  initialProfileToLoad,
  baselineVersion,
  onClearInitialProfile,
  onSaveProfile,
  onSaveAndGoStudio,
  onOpenBaselineModal,
}) => {
  const [leftTab, setLeftTab] = useState<LeftPanelTab>('sliders');
  const [rightTab, setRightTab] = useState<RightPreviewTab>('prompt');
  const [rhetoricFilter, setRhetoricFilter] = useState<RhetoricCategory | 'all' | 'custom'>('all');

  // Asset identity & source tracking
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | undefined>(undefined);
  const [baseQuantitative, setBaseQuantitative] = useState<QuantitativeMetrics | null>(null);
  const [name, setName] = useState<string>('自定义调音文风');
  const [authorHint, setAuthorHint] = useState<string>('');
  const [narrativeVoice, setNarrativeVoice] = useState<string>(
    '冷静克制的第三人称观察视角，借具体动作与物象留白传递内在张力。',
  );
  const [styleSummary, setStyleSummary] = useState<string>(
    '由定量维度与文学修辞积木组合而成的受控文风配置，强调动词白描与地道中文意合节奏。',
  );
  const [intensity, setIntensity] = useState<StyleIntensity>('standard');

  // 14-dimension slider values
  const [sliderValues, setSliderValues] = useState<Record<BaselineMetricKey, number>>(() =>
    createNeutralSliderValues(),
  );

  // Selected rhetorical cards + user-created custom cards
  const [customCards, setCustomCards] = useState<RhetoricTechniqueCard[]>(() =>
    getCustomRhetoricCards(),
  );
  const [selectedTechniqueIds, setSelectedTechniqueIds] = useState<string[]>([
    'rhe-baimiao',
    'rhe-verb-driven',
    'syn-paratactic',
    'anti-no-double-adj',
    'anti-no-ai-cliches',
  ]);
  const [inheritedQualitative, setInheritedQualitative] = useState<{
    rhythmAndSyntax: string[];
    imageryAndSensory: string[];
    lexiconStyle: string[];
    dialogueStyle: string[];
    antiPatterns: string[];
  } | null>(null);

  // Guards, lexicons & freeform directives
  const [antiAdjectiveGuard, setAntiAdjectiveGuard] = useState<boolean>(true);
  const [empiricalPosGuard, setEmpiricalPosGuard] = useState<boolean>(true);
  const [enabledLexiconIds, setEnabledLexiconIds] = useState<string[]>(() =>
    getMetricsConfig()
      .customLexicons.filter((l) => l.enabled)
      .map((l) => l.id),
  );
  const [customDirectives, setCustomDirectives] = useState<string[]>([]);
  const [newDirectiveDraft, setNewDirectiveDraft] = useState<string>('');

  // Exemplars
  const [exemplars, setExemplars] = useState<SceneExemplar[]>([]);
  const [newExScene, setNewExScene] = useState<SceneType>('narration');
  const [newExText, setNewExText] = useState<string>('');
  const [newExReason, setNewExReason] = useState<string>('');
  const [pickExemplarProfileId, setPickExemplarProfileId] = useState<string>('');

  // Custom technique card form
  const [showNewCardForm, setShowNewCardForm] = useState<boolean>(false);
  const [newCardCategory, setNewCardCategory] = useState<RhetoricCategory>('rhetoric');
  const [newCardTitle, setNewCardTitle] = useState<string>('');
  const [newCardShortDesc, setNewCardShortDesc] = useState<string>('');
  const [newCardDirective, setNewCardDirective] = useState<string>('');

  // Compare reference profile on Radar preview
  const [radarCompareProfileId, setRadarCompareProfileId] = useState<string>('');

  // UI feedback
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'info'; text: string } | null>(null);

  const activeBaseline = useMemo(() => {
    void baselineVersion;
    return getActiveBaseline();
  }, [baselineVersion]);

  const activeBaselineName = useMemo(() => {
    void baselineVersion;
    return getActiveBaselineName();
  }, [baselineVersion]);

  const availableLexicons = useMemo(() => {
    void baselineVersion;
    return getMetricsConfig().customLexicons;
  }, [baselineVersion]);

  // Keep enabledLexiconIds synced with newly imported lexicons when baseline/metrics modal closes
  useEffect(() => {
    const validIds = new Set(availableLexicons.map((l) => l.id));
    setEnabledLexiconIds((prev) => {
      const kept = prev.filter((id) => validIds.has(id));
      // If user just imported a new enabled lexicon and hadn't explicitly unchecked it, don't force overwrite unless empty
      return kept;
    });
  }, [availableLexicons]);

  const loadProfileIntoMixer = (profile: StyleProfile) => {
    setEditingAssetId(profile.id);
    setEditingCreatedAt(profile.createdAt);
    setBaseQuantitative(profile.quantitative);
    setName(profile.name);
    setAuthorHint(profile.authorHint ?? '');
    setStyleSummary(profile.qualitative.styleSummary || '');
    setSliderValues(extractSliderValuesFromProfile(profile.quantitative));
    setExemplars(profile.exemplars.map((e) => ({ ...e })));

    if (profile.composerMeta) {
      setSelectedTechniqueIds([...profile.composerMeta.selectedTechniqueIds]);
      setIntensity(profile.composerMeta.intensity);
      setAntiAdjectiveGuard(profile.composerMeta.antiAdjectiveGuard);
      setEmpiricalPosGuard(profile.composerMeta.empiricalPosGuard);
      setEnabledLexiconIds([...profile.composerMeta.enabledLexiconIds]);
      setCustomDirectives([...profile.composerMeta.customDirectives]);
      // Strip auto-prefixed narrative technique directives if present so they don't duplicate
      setNarrativeVoice(
        profile.qualitative.narrativeVoice.split('；【')[0]?.trim() ||
          profile.qualitative.narrativeVoice,
      );
      setInheritedQualitative(null);
    } else {
      setSelectedTechniqueIds([]);
      setIntensity('standard');
      setNarrativeVoice(profile.qualitative.narrativeVoice || '');
      setAntiAdjectiveGuard(getMetricsConfig().antiAdjectiveGuard);
      setEmpiricalPosGuard(false);
      setEnabledLexiconIds(
        getMetricsConfig()
          .customLexicons.filter((l) => l.enabled)
          .map((l) => l.id),
      );
      setCustomDirectives([]);
      setInheritedQualitative({
        rhythmAndSyntax: [...profile.qualitative.rhythmAndSyntax],
        imageryAndSensory: [...profile.qualitative.imageryAndSensory],
        lexiconStyle: [...profile.qualitative.lexiconStyle],
        dialogueStyle: [...profile.qualitative.dialogueStyle],
        antiPatterns: [...profile.qualitative.antiPatterns],
      });
    }

    setNotice({
      type: 'info',
      text: `已载入资产「${profile.name}」至调音台，调节滑块或增删修辞积木后可覆盖更新或另存为新资产。`,
    });
  };

  // Load profile passed from ProfileLibraryView ("调音台微调")
  useEffect(() => {
    if (initialProfileToLoad) {
      loadProfileIntoMixer(initialProfileToLoad);
      onClearInitialProfile();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProfileToLoad]);

  const applyRecipe = (recipe: MixerPresetRecipe) => {
    setEditingAssetId(null);
    setEditingCreatedAt(undefined);
    setBaseQuantitative(null);
    setInheritedQualitative(null);
    setName(recipe.name);
    setAuthorHint(recipe.authorHint);
    setNarrativeVoice(recipe.narrativeVoice);
    setStyleSummary(recipe.styleSummary);
    setIntensity(recipe.intensity);
    setSliderValues(createSliderValuesFromZOffsets(recipe.zOffsets));
    setSelectedTechniqueIds([...recipe.techniqueIds]);
    setAntiAdjectiveGuard(recipe.antiAdjectiveGuard);
    setEmpiricalPosGuard(recipe.empiricalPosGuard);
    setCustomDirectives([]);
    setNotice({
      type: 'info',
      text: `已加载配方「${recipe.name}」（基于当前默认基准「${activeBaselineName}」实时换算）。`,
    });
  };

  const handleResetNeutral = () => {
    setEditingAssetId(null);
    setEditingCreatedAt(undefined);
    setBaseQuantitative(null);
    setInheritedQualitative(null);
    setName('自定义调音文风');
    setAuthorHint('');
    setNarrativeVoice('冷静克制的第三人称观察视角，借具体动作与物象留白传递内在张力。');
    setStyleSummary('基于中性汉语基准重新调音的文风配置。');
    setIntensity('standard');
    setSliderValues(createNeutralSliderValues());
    setSelectedTechniqueIds([]);
    setCustomDirectives([]);
    setExemplars([]);
    setNotice({
      type: 'info',
      text: `已重置全部 14 维滑块至「${activeBaselineName}」均值（Z = 0），并清空修辞积木。`,
    });
  };

  // Live assembled StyleProfile (zero latency)
  const assembledProfile = useMemo(() => {
    return buildStyleProfileFromMixer({
      existingProfileId: editingAssetId,
      existingCreatedAt: editingCreatedAt,
      baseQuantitative,
      name,
      authorHint,
      narrativeVoice,
      styleSummary,
      intensity,
      sliderValues,
      selectedTechniqueIds,
      customCards,
      inheritedQualitative,
      antiAdjectiveGuard,
      empiricalPosGuard,
      enabledLexiconIds,
      customDirectives,
      exemplars,
    });
  }, [
    editingAssetId,
    editingCreatedAt,
    baseQuantitative,
    name,
    authorHint,
    narrativeVoice,
    styleSummary,
    intensity,
    sliderValues,
    selectedTechniqueIds,
    customCards,
    inheritedQualitative,
    antiAdjectiveGuard,
    empiricalPosGuard,
    enabledLexiconIds,
    customDirectives,
    exemplars,
    baselineVersion,
  ]);

  // Live compiled System Prompt
  const compiled = useMemo(() => {
    return compileStylePrompt({
      profile: assembledProfile,
      sourceText: '（此处填入待改写或待生成的源文本内容）',
      intensity,
      selectedExemplars: exemplars,
      overrides: {
        antiAdjectiveGuard,
        empiricalPosGuard,
        enabledLexiconIds,
        customDirectives,
        ignoreDimensionToggles: true,
      },
    });
  }, [
    assembledProfile,
    intensity,
    exemplars,
    antiAdjectiveGuard,
    empiricalPosGuard,
    enabledLexiconIds,
    customDirectives,
  ]);

  const triggeredDimensionsCount = useMemo(() => {
    return DIMENSION_SLIDER_SPECS.filter(
      (spec) => Math.abs(assembledProfile.quantitative.zScores[spec.key]) >= 1.2,
    ).length;
  }, [assembledProfile]);

  const allRhetoricCards = useMemo(
    () => [...customCards, ...BUILTIN_RHETORIC_CARDS],
    [customCards],
  );

  const visibleRhetoricCards = useMemo(() => {
    if (rhetoricFilter === 'all') return allRhetoricCards;
    if (rhetoricFilter === 'custom') return customCards;
    return allRhetoricCards.filter((c) => c.category === rhetoricFilter);
  }, [allRhetoricCards, customCards, rhetoricFilter]);

  const toggleTechnique = (id: string) => {
    setSelectedTechniqueIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleLexicon = (id: string) => {
    setEnabledLexiconIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleAddCustomCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCardTitle.trim() || !newCardDirective.trim()) return;
    const { card, allCustom } = saveCustomRhetoricCard({
      category: newCardCategory,
      title: newCardTitle,
      shortDesc: newCardShortDesc,
      directive: newCardDirective,
    });
    setCustomCards(allCustom);
    setSelectedTechniqueIds((prev) => [...prev, card.id]);
    setNewCardTitle('');
    setNewCardShortDesc('');
    setNewCardDirective('');
    setShowNewCardForm(false);
    setNotice({
      type: 'success',
      text: `已保存并勾选自定义积木「${card.title}」，今后打开调音台均可复用。`,
    });
  };

  const handleDeleteCustomCard = (id: string) => {
    const nextCustom = deleteCustomRhetoricCard(id);
    setCustomCards(nextCustom);
    setSelectedTechniqueIds((prev) => prev.filter((item) => item !== id));
  };

  const handleAddCustomDirective = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newDirectiveDraft.trim();
    if (!clean) return;
    setCustomDirectives((prev) => [...prev, clean]);
    setNewDirectiveDraft('');
  };

  const handleAddCustomExemplar = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = newExText.trim();
    if (!cleanText) return;
    const newItem: SceneExemplar = {
      id: `ex-mixer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sceneType: newExScene,
      text: cleanText,
      whyRepresentative: newExReason.trim() || '手工精选的语感与节奏参考片段',
      keywords: [],
    };
    setExemplars((prev) => [...prev, newItem]);
    setNewExText('');
    setNewExReason('');
  };

  const handleAttachExemplarFromLibrary = (ex: SceneExemplar) => {
    if (exemplars.some((item) => item.text === ex.text)) return;
    setExemplars((prev) => [
      ...prev,
      {
        ...ex,
        id: `ex-lib-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      },
    ]);
  };

  const handleCopySystemPrompt = async () => {
    try {
      await navigator.clipboard.writeText(compiled.systemInstruction);
    } catch {
      const area = document.createElement('textarea');
      area.value = compiled.systemInstruction;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
    }
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleSaveAsset = (forceNewCopy: boolean) => {
    const finalProfile: StyleProfile = forceNewCopy
      ? {
          ...assembledProfile,
          id: `mixer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
      : assembledProfile;

    onSaveProfile(finalProfile);
    setEditingAssetId(finalProfile.id);
    setEditingCreatedAt(finalProfile.createdAt);
    setNotice({
      type: 'success',
      text: forceNewCopy
        ? `已将「${finalProfile.name}」另存为新文风资产，随时可在资产库对比或用于仿写。`
        : `已保存文风资产「${finalProfile.name}」至文风资产库。`,
    });
  };

  const handleSaveAndTransfer = () => {
    onSaveAndGoStudio(assembledProfile);
  };

  const radarCompareProfile = useMemo(
    () => profiles.find((p) => p.id === radarCompareProfileId) ?? null,
    [profiles, radarCompareProfileId],
  );

  const selectedLibraryForExemplars = useMemo(
    () => profiles.find((p) => p.id === pickExemplarProfileId) ?? null,
    [profiles, pickExemplarProfileId],
  );

  const activeGuardsCount =
    (antiAdjectiveGuard ? 1 : 0) +
    (empiricalPosGuard ? 1 : 0) +
    enabledLexiconIds.length +
    customDirectives.length;

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E7E5E4]">
        <div>
          <p className="text-xs font-medium tracking-wider text-[#78716C] mb-1.5">
            工作区二 · 自主维度调音与修辞积木工坊 · 参考基准：{activeBaselineName}
          </p>
          <h1 className="text-2xl font-serif font-semibold text-[#1C1917] tracking-tight">
            Prompt 调音台
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenBaselineModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1E3A5F] bg-white hover:bg-[#FAF8F5] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" />
            基准与词表设置
          </button>
          <button
            type="button"
            onClick={handleResetNeutral}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#57534E] bg-white hover:bg-[#FAF8F5] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            重置中性基准
          </button>
        </div>
      </div>

      {/* Quick Starter Strip: Load from Library OR One-Click Literary Recipes */}
      <section className="bg-white border border-[#E7E5E4] rounded-lg px-5 py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="mixer-load-profile"
            className="text-xs font-medium text-[#57534E] whitespace-nowrap shrink-0"
          >
            从资产库载入底稿
          </label>
          <select
            id="mixer-load-profile"
            value={editingAssetId ?? ''}
            onChange={(e) => {
              const found = profiles.find((p) => p.id === e.target.value);
              if (found) loadProfileIntoMixer(found);
            }}
            className="px-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318] max-w-[240px]"
          >
            <option value="">
              {profiles.length > 0 ? '选择已有文风资产进行微调…' : '资产库暂无已存资产'}
            </option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {editingAssetId && (
            <span className="text-[11px] text-[#78716C]">
              正在基于已有资产编辑（保存可覆盖或另存新副本）
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-[#78716C] mr-1 whitespace-nowrap">快速起步配方</span>
          {MIXER_PRESET_RECIPES.map((recipe) => (
            <button
              key={recipe.id}
              type="button"
              onClick={() => applyRecipe(recipe)}
              className="px-2.5 py-1.5 text-xs font-medium text-[#44403C] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              title={recipe.tagline}
            >
              {recipe.name}
            </button>
          ))}
        </div>
      </section>

      {/* Notice Banner */}
      {notice && (
        <div className="px-4 py-3 rounded-md border border-[#E7E5E4] bg-white text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[#15803D]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className={notice.type === 'info' ? 'text-[#44403C]' : 'text-[#15803D]'}>
              {notice.text}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[#A8A29E] hover:text-[#1C1917] cursor-pointer"
            aria-label="关闭通知"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Two-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7/12): Interactive Composer Controls */}
        <div className="lg:col-span-7 space-y-5">
          {/* Segmented Module Navigation */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F0EEEB] rounded-lg">
            <LeftTabButton
              active={leftTab === 'sliders'}
              icon={<Sliders className="w-3.5 h-3.5" />}
              label={`1. 定量维度滑块 (${triggeredDimensionsCount})`}
              onClick={() => setLeftTab('sliders')}
            />
            <LeftTabButton
              active={leftTab === 'rhetoric'}
              icon={<Layers className="w-3.5 h-3.5" />}
              label={`2. 修辞与手法 (${selectedTechniqueIds.length})`}
              onClick={() => setLeftTab('rhetoric')}
            />
            <LeftTabButton
              active={leftTab === 'guards'}
              icon={<ShieldAlert className="w-3.5 h-3.5" />}
              label={`3. 去 AI 腔与词表 (${activeGuardsCount})`}
              onClick={() => setLeftTab('guards')}
            />
            <LeftTabButton
              active={leftTab === 'identity'}
              icon={<BookOpen className="w-3.5 h-3.5" />}
              label={`4. 资产身份与范例 (${exemplars.length})`}
              onClick={() => setLeftTab('identity')}
            />
          </div>

          {/* TAB 1: 14-Dimension Quantitative Sliders */}
          {leftTab === 'sliders' && (
            <div className="space-y-5">
              <div className="bg-white border border-[#E7E5E4] rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E]">
                <span>
                  拖动任意滑块即实时换算相对「<strong className="text-[#1C1917]">{activeBaselineName}</strong>」的 Z-score；当{' '}
                  <span className="font-mono text-[#B42318]">|Z| ≥ 1.2σ</span> 时，右侧 System Prompt 自动生成对应的硬性写作指令。
                </span>
              </div>

              {SLIDER_GROUPS.map((groupKey) => {
                const groupMeta = SLIDER_GROUP_META[groupKey];
                const specs = DIMENSION_SLIDER_SPECS.filter((s) => s.group === groupKey);
                return (
                  <section
                    key={groupKey}
                    className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-5"
                  >
                    <div className="pb-3 border-b border-[#F0EEEB]">
                      <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                        {groupMeta.label}
                      </h2>
                      <p className="text-xs text-[#78716C] mt-0.5">{groupMeta.description}</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-7 gap-y-5">
                      {specs.map((spec) => {
                        const value = sliderValues[spec.key];
                        const z = assembledProfile.quantitative.zScores[spec.key] ?? 0;
                        const baselineMean = activeBaseline[spec.key].mean;
                        const isTriggered = Math.abs(z) >= 1.2;
                        const isOffset = Math.abs(z) >= 0.08;

                        const formattedVal = spec.isPercentage
                          ? `${(value * 100).toFixed(0)}%`
                          : spec.key === 'mattr'
                            ? value.toFixed(3)
                            : `${value.toFixed(1)}${spec.unit}`;

                        const formattedBaseline = spec.isPercentage
                          ? `${(baselineMean * 100).toFixed(0)}%`
                          : spec.key === 'mattr'
                            ? baselineMean.toFixed(3)
                            : `${baselineMean.toFixed(1)}${spec.unit}`;

                        return (
                          <div key={spec.key} className="space-y-2">
                            <div className="flex items-baseline justify-between gap-2">
                              <label
                                htmlFor={`slider-${spec.key}`}
                                className="text-xs font-medium text-[#1C1917]"
                              >
                                {spec.label}
                              </label>
                              <div className="flex items-center gap-2 text-xs font-mono tabular-figure">
                                <span className="font-semibold text-[#1C1917]">{formattedVal}</span>
                                <span
                                  className={
                                    isTriggered
                                      ? z > 0
                                        ? 'text-[#B42318] font-semibold'
                                        : 'text-[#1E3A5F] font-semibold'
                                      : 'text-[#78716C]'
                                  }
                                >
                                  {z >= 0 ? '+' : ''}
                                  {z.toFixed(2)}σ
                                </span>
                                {isOffset && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSliderValues((prev) => ({
                                        ...prev,
                                        [spec.key]: Math.min(
                                          spec.max,
                                          Math.max(spec.min, baselineMean),
                                        ),
                                      }))
                                    }
                                    className="font-sans text-[11px] text-[#A8A29E] hover:text-[#1C1917] cursor-pointer"
                                    title="重置回基准均值"
                                  >
                                    归零
                                  </button>
                                )}
                              </div>
                            </div>

                            <input
                              id={`slider-${spec.key}`}
                              type="range"
                              min={spec.min}
                              max={spec.max}
                              step={spec.step}
                              value={value}
                              onChange={(e) => {
                                const nextVal = Number(e.target.value);
                                setSliderValues((prev) => ({
                                  ...prev,
                                  [spec.key]: nextVal,
                                }));
                              }}
                              className="w-full h-1.5 bg-[#E7E5E4] rounded-lg appearance-none cursor-pointer accent-[#B42318]"
                            />

                            <div className="flex items-center justify-between text-[11px] text-[#78716C]">
                              <span>{spec.lowHint}</span>
                              <span className="tabular-figure">
                                {isTriggered ? (
                                  <span
                                    className={
                                      z > 0
                                        ? 'text-[#B42318] font-medium'
                                        : 'text-[#1E3A5F] font-medium'
                                    }
                                  >
                                    已触发硬约束
                                  </span>
                                ) : (
                                  `基准 ${formattedBaseline}`
                                )}
                              </span>
                              <span>{spec.highHint}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {/* TAB 2: Rhetorical & Literary Technique Blocks */}
          {leftTab === 'rhetoric' && (
            <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#F0EEEB]">
                <div>
                  <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                    修辞与文学手法积木库
                  </h2>
                  <p className="text-xs text-[#78716C] mt-0.5">
                    勾选需要的叙事视角、白描修辞、句法韵律与反套路禁忌，自动拼装进质性写作法则
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewCardForm((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] rounded-md transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showNewCardForm ? '收起新建表单' : '新建自定义积木'}
                </button>
              </div>

              {/* Inline Create Custom Technique Card Form */}
              {showNewCardForm && (
                <form
                  onSubmit={handleAddCustomCard}
                  className="bg-[#FAF8F5] border border-[#E7E5E4] rounded-md p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#1C1917]">
                      创建个人专属手法积木（永久保存于本地浏览器）
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                        所属分类
                      </label>
                      <select
                        value={newCardCategory}
                        onChange={(e) => setNewCardCategory(e.target.value as RhetoricCategory)}
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                      >
                        {RHETORIC_CATEGORY_ORDER.map((cat) => (
                          <option key={cat} value={cat}>
                            {RHETORIC_CATEGORY_META[cat].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                        积木标题
                      </label>
                      <input
                        type="text"
                        required
                        value={newCardTitle}
                        onChange={(e) => setNewCardTitle(e.target.value)}
                        placeholder="例：方言虚词点缀"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                        一句话摘要（选填）
                      </label>
                      <input
                        type="text"
                        value={newCardShortDesc}
                        onChange={(e) => setNewCardShortDesc(e.target.value)}
                        placeholder="例：对话偶带江南/北方口语虚词"
                        className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                      写入 System Prompt 的具体指令正文
                    </label>
                    <textarea
                      required
                      rows={3}
                      value={newCardDirective}
                      onChange={(e) => setNewCardDirective(e.target.value)}
                      placeholder="例：对话中可克制融入一两处自然的地方口语习惯与语气词，但叙述部分保持晓畅典雅的标准书面语，绝不堆砌难懂生僻方言字。"
                      className="w-full px-3 py-2 text-xs bg-white border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318] leading-relaxed"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewCardForm(false)}
                      className="px-3 py-1.5 text-xs text-[#57534E] hover:text-[#1C1917] cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] rounded-md transition-colors cursor-pointer"
                    >
                      保存并装配此积木
                    </button>
                  </div>
                </form>
              )}

              {/* Category Filter Bar */}
              <div className="flex flex-wrap items-center gap-1.5">
                <CategoryFilterButton
                  active={rhetoricFilter === 'all'}
                  label={`全部 (${allRhetoricCards.length})`}
                  onClick={() => setRhetoricFilter('all')}
                />
                {RHETORIC_CATEGORY_ORDER.map((cat) => (
                  <CategoryFilterButton
                    key={cat}
                    active={rhetoricFilter === cat}
                    label={RHETORIC_CATEGORY_META[cat].label}
                    onClick={() => setRhetoricFilter(cat)}
                  />
                ))}
                {customCards.length > 0 && (
                  <CategoryFilterButton
                    active={rhetoricFilter === 'custom'}
                    label={`我的自定义 (${customCards.length})`}
                    onClick={() => setRhetoricFilter('custom')}
                  />
                )}
              </div>

              {/* Technique Card Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {visibleRhetoricCards.map((card) => {
                  const isSelected = selectedTechniqueIds.includes(card.id);
                  return (
                    <div
                      key={card.id}
                      onClick={() => toggleTechnique(card.id)}
                      role="checkbox"
                      aria-checked={isSelected}
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleTechnique(card.id);
                        }
                      }}
                      className={`p-3.5 rounded-md border text-left transition-colors cursor-pointer select-none flex flex-col justify-between gap-2 ${
                        isSelected
                          ? 'border-[#B42318] bg-[#B42318]/[0.03]'
                          : 'border-[#E7E5E4] bg-white hover:border-[#D6D3D1] hover:bg-[#FAF8F5]/60'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] text-[#78716C]">
                              {RHETORIC_CATEGORY_META[card.category].label}
                              {card.isCustom ? ' · 自定义' : ''}
                            </p>
                            <h3 className="text-xs font-semibold text-[#1C1917] mt-0.5">
                              {card.title}
                            </h3>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {card.isCustom && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteCustomCard(card.id);
                                }}
                                className="p-1 text-[#A8A29E] hover:text-[#B42318] cursor-pointer"
                                title="删除此自定义积木"
                                aria-label={`删除 ${card.title}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <span
                              className={`w-4 h-4 rounded-[3px] border flex items-center justify-center ${
                                isSelected
                                  ? 'bg-[#B42318] border-[#B42318] text-white'
                                  : 'border-[#D6D3D1] bg-white'
                              }`}
                            >
                              {isSelected && <Check className="w-3 h-3" />}
                            </span>
                          </div>
                        </div>
                        <p className="text-[11px] text-[#57534E] leading-relaxed">
                          {card.shortDesc}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* TAB 3: Anti-AI Guards, Custom Lexicons & Freeform Directives */}
          {leftTab === 'guards' && (
            <div className="space-y-5">
              {/* Empirical & Anti-AI Discipline Toggles */}
              <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-4">
                <div className="pb-3 border-b border-[#F0EEEB]">
                  <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                    去 AI 修饰腔与实证词性铁律
                  </h2>
                  <p className="text-xs text-[#78716C] mt-0.5">
                    针对中文大模型仿写常见的形容词膨胀与副词套话，将约束直接编译为最高优先级规则
                  </p>
                </div>

                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={antiAdjectiveGuard}
                    onChange={(e) => setAntiAdjectiveGuard(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded border-[#D6D3D1] accent-[#B42318] shrink-0"
                  />
                  <div>
                    <p className="text-xs font-semibold text-[#1C1917]">
                      启用「去 AI 修饰腔与动词白描铁律」
                    </p>
                    <p className="text-[11px] text-[#57534E] mt-0.5 leading-relaxed">
                      禁止名词前叠用双形容词与“缓缓地/微微地/轻轻地”流水状语链，严控“的/地”密度并防止短文风格过冲。
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 cursor-pointer pt-2 border-t border-[#F0EEEB]">
                  <input
                    type="checkbox"
                    checked={empiricalPosGuard}
                    onChange={(e) => setEmpiricalPosGuard(e.target.checked)}
                    className="mt-1 w-4 h-4 rounded border-[#D6D3D1] accent-[#B42318] shrink-0"
                  />
                  <div>
                    <p className="text-xs font-semibold text-[#1C1917]">
                      嵌入「552 万字人类文学实证动形比铁律」
                    </p>
                    <p className="text-[11px] text-[#57534E] mt-0.5 leading-relaxed">
                      强制约束形容词密度 ≤ 20 次/千字、动词/形容词比 ≥ 6.0（对照 AI 反面库 35.1 次/千字与 V/A 3.27 的膨胀病灶）。
                    </p>
                  </div>
                </label>
              </section>

              {/* Custom Lexicons Picker (Avoid & Prefer) */}
              <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#F0EEEB]">
                  <div>
                    <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                      挂载禁止风格词表 / 偏好词表
                    </h2>
                    <p className="text-xs text-[#78716C] mt-0.5">
                      勾选需要写入本次 Prompt 的词表（含已导入的 Colab AI 反面黑名单）
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenBaselineModal}
                    className="text-xs text-[#1E3A5F] font-medium hover:underline cursor-pointer whitespace-nowrap"
                  >
                    管理 / 导入词表 →
                  </button>
                </div>

                {availableLexicons.length === 0 ? (
                  <p className="text-xs text-[#78716C]">
                    当前尚无自定义词表，可点击右上角「管理 / 导入词表」导入 Colab 生成的 .lexicon.json 黑名单。
                  </p>
                ) : (
                  <div className="divide-y divide-[#F0EEEB]">
                    {availableLexicons.map((lex) => {
                      const checked = enabledLexiconIds.includes(lex.id);
                      return (
                        <label
                          key={lex.id}
                          className="py-3 first:pt-0 last:pb-0 flex items-start gap-3 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleLexicon(lex.id)}
                            className="mt-0.5 w-4 h-4 rounded border-[#D6D3D1] accent-[#B42318] shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-[#1C1917]">{lex.name}</span>
                              <span
                                className={
                                  lex.mode === 'avoid' ? 'text-[#B42318]' : 'text-[#1E3A5F]'
                                }
                              >
                                {lex.mode === 'avoid' ? '避坑禁止' : '特征偏好'}
                              </span>
                              <span className="text-[#78716C] tabular-figure">
                                {lex.words.length} 词
                                {lex.mode === 'avoid' && typeof lex.maxPer1k === 'number'
                                  ? ` · 上限 ${lex.maxPer1k}/千字`
                                  : ''}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#78716C] truncate">
                              {lex.words.slice(0, 14).join('、')}
                              {lex.words.length > 14 ? '…' : ''}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Freeform Extra Directives */}
              <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-4">
                <div className="pb-3 border-b border-[#F0EEEB]">
                  <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                    自由补充自定义指令
                  </h2>
                  <p className="text-xs text-[#78716C] mt-0.5">
                    添加任意特殊要求（如时代称谓、段落篇幅、人称限定），将独立编译进 Prompt 并随资产保存
                  </p>
                </div>

                <form onSubmit={handleAddCustomDirective} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newDirectiveDraft}
                    onChange={(e) => setNewDirectiveDraft(e.target.value)}
                    placeholder="例：统一采用第一人称“我”叙述；每段控制在 120 字以内。"
                    className="flex-1 px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#B42318]"
                  />
                  <button
                    type="submit"
                    disabled={!newDirectiveDraft.trim()}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] disabled:bg-[#D6D3D1] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    添加指令
                  </button>
                </form>

                {customDirectives.length > 0 && (
                  <ul className="divide-y divide-[#F0EEEB] text-xs">
                    {customDirectives.map((line, idx) => (
                      <li
                        key={`${line}-${idx}`}
                        className="py-2 flex items-start justify-between gap-3"
                      >
                        <span className="text-[#292524] leading-relaxed">
                          <span className="font-mono text-[#A8A29E] mr-2">
                            {String(idx + 1).padStart(2, '0')}.
                          </span>
                          {line}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCustomDirectives((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-[#A8A29E] hover:text-[#B42318] cursor-pointer shrink-0"
                          aria-label="移除该指令"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: Asset Identity, Intensity & Few-Shot Exemplars */}
          {leftTab === 'identity' && (
            <div className="space-y-5">
              <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-4">
                <div className="pb-3 border-b border-[#F0EEEB]">
                  <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                    资产命名与总纲设定
                  </h2>
                  <p className="text-xs text-[#78716C] mt-0.5">
                    保存后将作为完整文风资产进入「文风资产库」，支持雷达对比与受控仿写调用
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#44403C] mb-1">
                      资产名称
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="例：冷峻白描短句 · 定制版"
                      className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#44403C] mb-1">
                      参考作家 / 风格备注（选填）
                    </label>
                    <input
                      type="text"
                      value={authorHint}
                      onChange={(e) => setAuthorHint(e.target.value)}
                      placeholder="例：鲁迅白描 + 民国短句节奏"
                      className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#44403C] mb-1.5">
                    默认改写颗粒度与强度
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {INTENSITY_OPTIONS.map((opt) => {
                      const active = intensity === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setIntensity(opt.value)}
                          className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[#B42318] bg-[#B42318]/[0.04]'
                              : 'border-[#E7E5E4] bg-[#FAF8F5] hover:bg-[#F0EEEB]'
                          }`}
                        >
                          <p className="text-xs font-semibold text-[#1C1917]">{opt.label}</p>
                          <p className="text-[11px] text-[#78716C] mt-0.5">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#44403C] mb-1">
                    核心文风总纲
                  </label>
                  <textarea
                    rows={2}
                    value={styleSummary}
                    onChange={(e) => setStyleSummary(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318] leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#44403C] mb-1">
                    基础叙事声音与视角
                  </label>
                  <textarea
                    rows={2}
                    value={narrativeVoice}
                    onChange={(e) => setNarrativeVoice(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318] leading-relaxed"
                  />
                </div>

                {inheritedQualitative && (
                  <div className="pt-3 border-t border-[#F0EEEB] flex items-center justify-between gap-3 text-xs">
                    <span className="text-[#57534E]">
                      已保留底稿资产的原有质性细则（共{' '}
                      {inheritedQualitative.rhythmAndSyntax.length +
                        inheritedQualitative.imageryAndSensory.length +
                        inheritedQualitative.lexiconStyle.length +
                        inheritedQualitative.dialogueStyle.length +
                        inheritedQualitative.antiPatterns.length}{' '}
                      条，与新勾选积木自动去重合并）
                    </span>
                    <button
                      type="button"
                      onClick={() => setInheritedQualitative(null)}
                      className="text-[#B42318] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      清空继承细则
                    </button>
                  </div>
                )}
              </section>

              {/* Few-Shot Exemplars Manager */}
              <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 space-y-4">
                <div className="pb-3 border-b border-[#F0EEEB]">
                  <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                    挂载 Few-shot 原文范例（选填）
                  </h2>
                  <p className="text-xs text-[#78716C] mt-0.5">
                    可从已有文风资产跨库挑选高质量段落，或直接粘贴 1~3 段心仪范文体悟语感
                  </p>
                </div>

                {/* Pick from existing profiles */}
                {profiles.some((p) => p.exemplars.length > 0) && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="pick-exemplar-profile"
                        className="text-xs font-medium text-[#57534E]"
                      >
                        从资产库挑选范例
                      </label>
                      <select
                        id="pick-exemplar-profile"
                        value={pickExemplarProfileId}
                        onChange={(e) => setPickExemplarProfileId(e.target.value)}
                        className="px-2.5 py-1.5 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] focus:outline-none focus:border-[#B42318]"
                      >
                        <option value="">选择来源资产…</option>
                        {profiles
                          .filter((p) => p.exemplars.length > 0)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}（{p.exemplars.length} 条）
                            </option>
                          ))}
                      </select>
                    </div>

                    {selectedLibraryForExemplars && (
                      <div className="max-h-48 overflow-y-auto border border-[#E7E5E4] rounded-md divide-y divide-[#F0EEEB] bg-[#FAF8F5]">
                        {selectedLibraryForExemplars.exemplars.map((ex) => {
                          const alreadyAdded = exemplars.some((item) => item.text === ex.text);
                          return (
                            <div
                              key={ex.id}
                              className="p-3 flex items-start justify-between gap-3 text-xs"
                            >
                              <p className="literary-prose text-[#292524] line-clamp-2 flex-1">
                                「{ex.text}」
                              </p>
                              <button
                                type="button"
                                disabled={alreadyAdded}
                                onClick={() => handleAttachExemplarFromLibrary(ex)}
                                className="px-2.5 py-1 text-[11px] font-medium rounded border border-[#E7E5E4] bg-white hover:bg-[#F0EEEB] disabled:opacity-50 text-[#1C1917] cursor-pointer whitespace-nowrap shrink-0"
                              >
                                {alreadyAdded ? '已挂载' : '+ 挂载'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Paste custom exemplar */}
                <form
                  onSubmit={handleAddCustomExemplar}
                  className="bg-[#FAF8F5] border border-[#E7E5E4] rounded-md p-3.5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-medium text-[#44403C]">粘贴自定义范例</span>
                    <select
                      value={newExScene}
                      onChange={(e) => setNewExScene(e.target.value as SceneType)}
                      className="px-2 py-1 text-xs bg-white border border-[#E7E5E4] rounded text-[#1C1917]"
                    >
                      {SCENE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={newExReason}
                      onChange={(e) => setNewExReason(e.target.value)}
                      placeholder="笔法要点备注（选填）"
                      className="flex-1 min-w-[160px] px-2.5 py-1 text-xs bg-white border border-[#E7E5E4] rounded text-[#1C1917]"
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={newExText}
                    onChange={(e) => setNewExText(e.target.value)}
                    placeholder="粘贴 80~250 字最能代表目标语感的经典段落…"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#E7E5E4] rounded-md text-[#1C1917] literary-prose focus:outline-none focus:border-[#B42318]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={!newExText.trim()}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] disabled:bg-[#D6D3D1] rounded-md cursor-pointer"
                    >
                      添加至范例列表
                    </button>
                  </div>
                </form>

                {/* Attached Exemplars List */}
                {exemplars.length > 0 && (
                  <div className="divide-y divide-[#F0EEEB] pt-1">
                    {exemplars.map((ex, idx) => (
                      <div key={ex.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-[#78716C]">
                          <span>
                            范例 #{idx + 1} ·{' '}
                            {SCENE_OPTIONS.find((s) => s.value === ex.sceneType)?.label ?? '综合'} ·{' '}
                            {ex.whyRepresentative}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setExemplars((prev) => prev.filter((item) => item.id !== ex.id))
                            }
                            className="text-[#A8A29E] hover:text-[#B42318] cursor-pointer"
                            aria-label="移除范例"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-xs literary-prose text-[#292524] line-clamp-3">
                          「{ex.text}」
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (5/12): Sticky Live Compiled Prompt & Asset Save Dock */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 bg-white border border-[#E7E5E4] rounded-lg overflow-hidden flex flex-col">
          {/* Quick Asset Name & Live Stats */}
          <div className="px-5 py-4 border-b border-[#E7E5E4] space-y-2.5 bg-[#FAF8F5]/60">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="当前文风资产名称"
                placeholder="输入资产名称…"
                className="flex-1 text-base font-serif font-semibold text-[#1C1917] bg-transparent border-b border-transparent hover:border-[#D6D3D1] focus:border-[#B42318] focus:outline-none pb-0.5"
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#78716C] tabular-figure">
              <span>{compiled.systemInstruction.length.toLocaleString()} 字符</span>
              <span aria-hidden="true">·</span>
              <span>{triggeredDimensionsCount} 维硬约束</span>
              <span aria-hidden="true">·</span>
              <span>{selectedTechniqueIds.length} 个手法积木</span>
              <span aria-hidden="true">·</span>
              <span>{exemplars.length} 条范例</span>
            </div>
          </div>

          {/* Right Preview Sub-tabs */}
          <div className="px-5 pt-3 border-b border-[#E7E5E4] flex items-center gap-5">
            <PreviewTabButton
              active={rightTab === 'prompt'}
              label="System Prompt 全文"
              onClick={() => setRightTab('prompt')}
            />
            <PreviewTabButton
              active={rightTab === 'radar'}
              label="六维雷达预览"
              onClick={() => setRightTab('radar')}
            />
            <PreviewTabButton
              active={rightTab === 'summary'}
              label="已装配清单"
              onClick={() => setRightTab('summary')}
            />
          </div>

          {/* Preview Body */}
          <div className="p-5 flex-1">
            {rightTab === 'prompt' && (
              <div className="space-y-2">
                <p className="text-[11px] text-[#78716C]">
                  以下内容随左侧滑块与积木实时编译，可直接复制为 Claude / ChatGPT / DeepSeek / Gemini 的 System Prompt：
                </p>
                <pre className="bg-[#FAF8F5] border border-[#E7E5E4] rounded-md p-4 text-xs text-[#292524] whitespace-pre-wrap break-words leading-relaxed font-mono h-[420px] overflow-y-auto">
                  {compiled.systemInstruction}
                </pre>
              </div>
            )}

            {rightTab === 'radar' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#57534E]">叠加对比资产（选填）</span>
                  <select
                    value={radarCompareProfileId}
                    onChange={(e) => setRadarCompareProfileId(e.target.value)}
                    className="px-2.5 py-1 text-xs bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] max-w-[200px]"
                  >
                    <option value="">仅预览当前调音</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        VS {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <StyleRadarChart
                  primary={{ name: assembledProfile.name, metrics: assembledProfile.quantitative }}
                  secondary={
                    radarCompareProfile
                      ? {
                          name: radarCompareProfile.name,
                          metrics: radarCompareProfile.quantitative,
                        }
                      : undefined
                  }
                  height={340}
                />

                <p className="text-[11px] text-[#78716C] text-center">
                  红色轮廓随左侧 14 维滑块实时联动，可直观对照作家资产指纹进行塑形
                </p>
              </div>
            )}

            {rightTab === 'summary' && (
              <div className="h-[440px] overflow-y-auto space-y-4 pr-1 text-xs">
                <div className="space-y-1.5">
                  <h3 className="font-semibold text-[#1C1917]">
                    已触发的定量与词表规则（{compiled.translatedRules.length}）
                  </h3>
                  <ul className="space-y-1.5 text-[#44403C] leading-relaxed">
                    {compiled.translatedRules.map((rule, i) => (
                      <li key={i} className="flex items-baseline gap-2">
                        <span className="font-mono text-[11px] text-[#A8A29E] shrink-0">
                          {String(i + 1).padStart(2, '0')}.
                        </span>
                        <span>{rule}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-3 border-t border-[#F0EEEB] space-y-1.5">
                  <h3 className="font-semibold text-[#1C1917]">
                    已装配的修辞与手法积木（{selectedTechniqueIds.length}）
                  </h3>
                  {selectedTechniqueIds.length === 0 ? (
                    <p className="text-[#78716C]">尚未勾选任何修辞积木。</p>
                  ) : (
                    <div className="divide-y divide-[#F0EEEB]">
                      {selectedTechniqueIds.map((id) => {
                        const card = allRhetoricCards.find((c) => c.id === id);
                        if (!card) return null;
                        return (
                          <div
                            key={id}
                            className="py-1.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <span className="font-medium text-[#1C1917]">{card.title}</span>
                              <span className="text-[11px] text-[#78716C] ml-2">
                                {RHETORIC_CATEGORY_META[card.category].label}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleTechnique(id)}
                              className="text-[#A8A29E] hover:text-[#B42318] cursor-pointer"
                              aria-label={`移除 ${card.title}`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Primary Save & Export Footer */}
          <div className="px-5 py-4 border-t border-[#E7E5E4] bg-[#FAF8F5] space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleSaveAsset(false)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                {editingAssetId ? '更新此资产' : '保存为文风资产'}
              </button>

              {editingAssetId && (
                <button
                  type="button"
                  onClick={() => handleSaveAsset(true)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  另存新资产
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveAndTransfer}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                保存并去仿写
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleCopySystemPrompt()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedPrompt ? (
                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#57534E]" />
                )}
                {copiedPrompt ? '已复制 Prompt' : '复制 System Prompt'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportPromptToMarkdown(assembledProfile.name, compiled.systemInstruction)
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#44403C] bg-white hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  导出 .md
                </button>
                <button
                  type="button"
                  onClick={() => exportProfileToJson(assembledProfile)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#44403C] bg-white hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出 .json
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};

interface LeftTabButtonProps {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}

const LeftTabButton: React.FC<LeftTabButtonProps> = ({ active, icon, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
      active
        ? 'bg-white text-[#1C1917] shadow-xs'
        : 'text-[#57534E] hover:text-[#1C1917]'
    }`}
  >
    {icon}
    {label}
  </button>
);

interface CategoryFilterButtonProps {
  active: boolean;
  label: string;
  onClick: () => void;
}

const CategoryFilterButton: React.FC<CategoryFilterButtonProps> = ({
  active,
  label,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
      active
        ? 'bg-[#1C1917] text-white border-[#1C1917]'
        : 'bg-[#FAF8F5] text-[#57534E] border-[#E7E5E4] hover:text-[#1C1917]'
    }`}
  >
    {label}
  </button>
);

interface PreviewTabButtonProps {
  active: boolean;
  label: string;
  onClick: () => void;
}

const PreviewTabButton: React.FC<PreviewTabButtonProps> = ({ active, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative pb-2.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
      active ? 'text-[#1C1917]' : 'text-[#78716C] hover:text-[#1C1917]'
    }`}
  >
    {label}
    {active && (
      <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#B42318]" aria-hidden="true" />
    )}
  </button>
);
