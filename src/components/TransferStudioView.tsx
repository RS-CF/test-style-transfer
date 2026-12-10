import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  Database,
  Download,
  Eye,
  Feather,
  FileDiff,
  FileSpreadsheet,
  FileText,
  Loader2,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Upload,
  Wand2,
} from 'lucide-react';
import type { ActiveModelSelection } from '../config/models';
import { retrieveExemplars } from '../engine/exemplarRetriever';
import { compileStylePrompt } from '../engine/promptCompiler';
import { getActiveBaselineName } from '../services/baselineService';
import {
  clearExperimentRecords,
  deleteExperimentRecord,
  exportRecordsToJsonl,
  getExperimentRecords,
  upsertExperimentRecord,
  type ExperimentRecord,
  type ExperimentRoundRecord,
} from '../services/experimentService';
import {
  evaluateLocalAuditOnly,
  evaluateTransferQuality,
  generateStyledText,
  refineStyledText,
  reviseWithHumanFeedback,
  type LocalAuditSummary,
  type LongTextMode,
} from '../services/geminiPipeline';
import type {
  CritiqueReport,
  MetricGap,
  SceneExemplar,
  SceneType,
  StyleIntensity,
  StyleProfile,
} from '../types/stylometry';
import { ExperimentHistoryModal } from './ExperimentHistoryModal';
import { PromptPreviewModal } from './PromptPreviewModal';

interface TransferStudioViewProps {
  profiles: StyleProfile[];
  activeProfileId: string | null;
  baselineVersion: number;
  onSelectProfile: (id: string) => void;
  onRecalibrateProfile: (id: string) => void;
  onEditProfile: (profile: StyleProfile) => void;
  onOpenBaselineModal: () => void;
  modelSelection: ActiveModelSelection;
  onGoProfiler: () => void;
  onGoLibrary: () => void;
}

interface TransferRound {
  roundIndex: number; // 0 = 初稿, 1+ = 人工修正 / 自动精修轮次
  label: string;
  text: string;
  critique: CritiqueReport | null;
  localAudit?: LocalAuditSummary;
  humanFeedbackUsed?: string;
}

type CompareViewMode = 'clean' | 'sense-group' | 'inline-diff';

const QUICK_FEEDBACK_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: '收紧句长·去水词',
    text: '整体收紧句长，删掉多余的形容词、副词和解释性水词，让叙述更利落克制。',
  },
  {
    label: '去 AI 修饰腔',
    text: '彻底清理“微微/缓缓/轻轻/深深/仿佛/不禁”等 AI 习惯修饰词，改用干净精准的动词和具体物件白描。',
  },
  {
    label: '对话更自然克制',
    text: '重写人物对话，去掉书面说教感和多余提示语，多用生活化停顿与潜台词。',
  },
  {
    label: '结尾落到实景',
    text: '删掉结尾处的抒情拔高或主题总结，把最后一两段落在具体动作或冷峻画面上戛然而止。',
  },
];

const PLAIN_TEST_PASSAGE = `那天下午下着小雨，我提前半小时到了城东的老火车站。候车室里人不多，空气里有一股潮湿的灰尘味，角落里的暖气片发出轻微的响声。我找了个靠窗的木头长椅坐下，看着外面的站台和生锈的铁轨，心里忽然觉得有点空落落的，不太确定自己这一趟到底该不该回去。

大概过了十几分钟，检票口那边传来一阵吵闹声。一个穿着旧棉袄的中年男人拎着两个鼓鼓囊囊的蛇皮袋，正在跟工作人员争执，说自己的车票明明没有过期，怎么就不让进站。工作人员耐着性子把车票翻过来指给他看，说这是昨天晚上的车次，必须去窗口改签。男人愣了一下，脸涨得通红，嘴里嘟囔着什么，最后还是低着头把袋子重新扛到肩上，慢慢往售票厅的方向走了。

我看着他的背影消失在人群里，忍不住摸了摸口袋里那张折得发皱的车票。广播里开始通知检票了，我站起身拍了拍裤腿上的灰，跟着前面稀稀拉拉的旅客往站台走去。风从通道口灌进来，吹得人直缩脖子，我心想，既然已经买了票，就先上车再说吧。`;

const LONG_TEST_PASSAGE = `${PLAIN_TEST_PASSAGE}

车厢里的灯光有些发黄，过道上堆着几个大大小小的行李箱。我顺着座位号找到靠窗的位置，把随身背着的旧帆布包放到行李架上，坐下来时发现对面的座位已经坐了一位头发花白的老太太。她面前的小桌板上放着一个掉漆的保温杯和一包用牛皮纸包着的点心。火车还没开动，窗外的雨点顺着玻璃慢慢往下滑，把站台上昏暗的路灯拉成一道道模糊的光影。

“小伙子，你也是回南边老家的吗？”老太太看我一直盯着窗外发呆，主动开口问了一句。

我回过神来，点点头说：“嗯，回去看看家里老人，顺便把老房子里的旧东西整理一下。”

“现在年轻人忙，平时很少有空回来，”她拧开保温杯喝了一口热水，叹了口气说道，“我儿子也在省城工作，一年到头也就过年那几天能见着面。这次还是家里屋顶漏雨，他实在抽不开身，我才自己坐车回去找人修的。”

火车发出一声低沉的汽笛，车身轻轻震动了一下，缓缓驶出了站台。窗外的老厂房、电线杆和低矮的居民楼一点点向后退去，很快变成了一片片灰蒙蒙的农田和光秃秃的树林。车厢里渐渐安静下来，旁边几个年轻人戴上了耳机低头刷手机，只有车轮撞击铁轨的声音有节奏地响着。

我靠在椅背上闭了一会儿眼睛，却怎么也睡不着。脑子里翻来覆去想的都是离开家这五年里发生的事情：刚开始在城里租着十几平方米的隔断间，每天挤一个多小时的地铁上下班，后来好不容易攒了点钱换了个离公司近点的地方，却发现自己越来越少往家里打电话了。每次母亲在电话里问我什么时候回去，我总说项目忙、走不开，其实很多时候只是不知道回去以后该说些什么。

天色完全暗下来的时候，列车停靠在一个小站。站台上的风更大了，雨丝斜斜地飘进雨棚底下。有两个提着塑料桶的农民工急匆匆地跑上车，浑身湿漉漉的，在车厢连接处跺了跺脚上的泥水。对面老太太把桌板上的纸包打开，递给我一块桃酥，说路还长，垫垫肚子。我道了谢接过来，咬了一口，干酥酥的甜味在嘴里化开，忽然觉得心里的那点焦虑稍微散去了一些。`;

const INTENSITY_OPTIONS: Array<{ value: StyleIntensity; label: string; desc: string }> = [
  { value: 'light', label: '轻度润色', desc: '保留骨架，微调虚词与声腔' },
  { value: 'standard', label: '标准迁移', desc: '意群级重构句法与意象，保真因果' },
  { value: 'deep', label: '深度仿写', desc: '彻底重塑作家视角与感官氛围' },
];

// ============================================================================
// Sense-Group Alignment & Inline Diff Utilities
// ============================================================================

interface SenseGroupPair {
  index: number;
  source: string;
  target: string;
}

function splitToSenseUnits(text: string): string[] {
  const paras = text
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paras.length >= 2) return paras;
  if (paras.length === 0) return [];

  // Single paragraph: group sentences into coherent sense-groups (~100-180 chars each)
  const sentences = paras[0].match(/[^。！？!?]+[。！？!?]+["”」』]?|[^。！？!?]+$/g) ?? [paras[0]];
  if (sentences.length <= 2) return [paras[0]];

  const groups: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf.length > 0 && buf.length + s.length > 160) {
      groups.push(buf.trim());
      buf = s;
    } else {
      buf += s;
    }
  }
  if (buf.trim()) groups.push(buf.trim());
  return groups;
}

function partitionUnitsProportionally(units: string[], bucketCount: number): string[] {
  if (units.length <= bucketCount) return units;
  const totalChars = units.reduce((acc, u) => acc + u.length, 0) || 1;
  const buckets: string[][] = Array.from({ length: bucketCount }, () => []);
  let acc = 0;

  for (const u of units) {
    const centerRatio = (acc + u.length / 2) / totalChars;
    const bucketIdx = Math.min(bucketCount - 1, Math.floor(centerRatio * bucketCount));
    buckets[bucketIdx].push(u);
    acc += u.length;
  }

  return buckets.map((b) => b.join('\n\n'));
}

function buildSenseGroupPairs(sourceText: string, targetText: string): SenseGroupPair[] {
  const srcUnits = splitToSenseUnits(sourceText);
  const tgtUnits = splitToSenseUnits(targetText);
  if (srcUnits.length === 0 && tgtUnits.length === 0) return [];

  const targetCount = Math.max(1, Math.min(srcUnits.length || 1, tgtUnits.length || 1));
  const alignedSrc =
    srcUnits.length > targetCount
      ? partitionUnitsProportionally(srcUnits, targetCount)
      : srcUnits;
  const alignedTgt =
    tgtUnits.length > targetCount
      ? partitionUnitsProportionally(tgtUnits, targetCount)
      : tgtUnits;

  const total = Math.max(alignedSrc.length, alignedTgt.length);
  const pairs: SenseGroupPair[] = [];
  for (let i = 0; i < total; i++) {
    pairs.push({
      index: i + 1,
      source: alignedSrc[i] ?? '',
      target: alignedTgt[i] ?? '',
    });
  }
  return pairs;
}

interface DiffToken {
  type: 'same' | 'add' | 'del';
  text: string;
}

function tokenizeForDiff(text: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter('zh-CN', { granularity: 'word' });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

function computeLcsDiff(source: string, target: string): DiffToken[] {
  const a = tokenizeForDiff(source);
  const b = tokenizeForDiff(target);

  // Guard DP table size for very long texts by running per sense-group pair
  if (a.length * b.length > 350000) {
    const pairs = buildSenseGroupPairs(source, target);
    const merged: DiffToken[] = [];
    for (let i = 0; i < pairs.length; i++) {
      if (i > 0) merged.push({ type: 'same', text: '\n\n' });
      const subA = tokenizeForDiff(pairs[i].source);
      const subB = tokenizeForDiff(pairs[i].target);
      if (subA.length * subB.length <= 200000) {
        merged.push(...runDpDiff(subA, subB));
      } else {
        merged.push({ type: 'del', text: pairs[i].source });
        merged.push({ type: 'add', text: pairs[i].target });
      }
    }
    return coalesceDiffTokens(merged);
  }

  return coalesceDiffTokens(runDpDiff(a, b));
}

function runDpDiff(a: string[], b: string[]): DiffToken[] {
  const n = a.length;
  const m = b.length;
  const dp: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));

  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const tokens: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      tokens.push({ type: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      tokens.push({ type: 'del', text: a[i] });
      i++;
    } else {
      tokens.push({ type: 'add', text: b[j] });
      j++;
    }
  }
  while (i < n) {
    tokens.push({ type: 'del', text: a[i++] });
  }
  while (j < m) {
    tokens.push({ type: 'add', text: b[j++] });
  }
  return tokens;
}

function coalesceDiffTokens(tokens: DiffToken[]): DiffToken[] {
  const out: DiffToken[] = [];
  for (const t of tokens) {
    if (out.length > 0 && out[out.length - 1].type === t.type) {
      out[out.length - 1].text += t.text;
    } else {
      out.push({ ...t });
    }
  }
  return out;
}

function formatMetricCell(gap: MetricGap, val: number): string {
  if (gap.key === 'dialogueRatio') {
    return `${(val * 100).toFixed(1)}%`;
  }
  if (gap.key === 'sentenceLenMean' || gap.key === 'clauseLenMean') {
    return `${val.toFixed(1)} 字`;
  }
  return `${val.toFixed(1)} /千字`;
}

// ============================================================================
// Main Studio Component
// ============================================================================

export const TransferStudioView: React.FC<TransferStudioViewProps> = ({
  profiles,
  activeProfileId,
  baselineVersion,
  onSelectProfile,
  onRecalibrateProfile,
  onEditProfile,
  onOpenBaselineModal,
  modelSelection,
  onGoProfiler,
  onGoLibrary,
}) => {
  const activeProfile: StyleProfile | null = useMemo(() => {
    if (profiles.length === 0) return null;
    return profiles.find((p) => p.id === activeProfileId) ?? profiles[0];
  }, [profiles, activeProfileId]);

  const activeBaselineName = useMemo(() => {
    void baselineVersion;
    return getActiveBaselineName();
  }, [baselineVersion]);

  const [sourceText, setSourceText] = useState<string>('');
  const [intensity, setIntensity] = useState<StyleIntensity>('standard');
  const [longTextMode, setLongTextMode] = useState<LongTextMode>('single-pass');
  const [autoRefine, setAutoRefine] = useState<boolean>(false);
  const [viewMode, setViewMode] = useState<CompareViewMode>('clean');

  const [rounds, setRounds] = useState<TransferRound[]>([]);
  const [selectedRoundIdx, setSelectedRoundIdx] = useState<number>(0);

  // Human-in-the-loop second-pass revision state
  const [humanFeedback, setHumanFeedback] = useState<string>('');
  const [attachLocalAudit, setAttachLocalAudit] = useState<boolean>(true);
  const [importedFileName, setImportedFileName] = useState<string | null>(null);
  const [auditExpanded, setAuditExpanded] = useState<boolean>(false);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedOutput, setCopiedOutput] = useState<boolean>(false);

  // Prompt preview & Experiment JSONL history state
  const [promptModalOpen, setPromptModalOpen] = useState<boolean>(false);
  const [historyModalOpen, setHistoryModalOpen] = useState<boolean>(false);
  const [experimentRecords, setExperimentRecords] = useState<ExperimentRecord[]>(() =>
    getExperimentRecords(),
  );
  const [currentRunId, setCurrentRunId] = useState<string | null>(null);
  const [lastCompiledMeta, setLastCompiledMeta] = useState<{
    systemPrompt: string;
    translatedRules: string[];
    usedExemplars: SceneExemplar[];
    detectedScene: SceneType;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const sourceFileInputRef = useRef<HTMLInputElement | null>(null);

  const persistRunSnapshot = (
    runId: string,
    profile: StyleProfile,
    meta: {
      systemPrompt: string;
      translatedRules: string[];
      usedExemplars: SceneExemplar[];
      detectedScene: SceneType;
    },
    roundList: TransferRound[],
  ) => {
    const serializedRounds: ExperimentRoundRecord[] = roundList.map((r) => ({
      roundIndex: r.roundIndex,
      label: r.label,
      outputText: r.text,
      outputChars: r.text.replace(/\s+/g, '').length,
      beforeDelta: r.critique?.beforeDelta ?? r.localAudit?.beforeDelta ?? null,
      afterDelta: r.critique?.afterDelta ?? r.localAudit?.afterDelta ?? null,
      deltaImprovementPct:
        r.critique?.deltaImprovementPct ?? r.localAudit?.deltaImprovementPct ?? null,
      semanticFidelityScore: r.critique?.semanticFidelityScore ?? null,
      fluencyScore: r.critique?.fluencyScore ?? null,
      violatedAntiPatterns:
        r.critique?.violatedAntiPatterns ?? r.localAudit?.lexiconViolations ?? [],
      actionableFeedback:
        r.critique?.actionableFeedback ??
        (r.humanFeedbackUsed ? [`[人工意见] ${r.humanFeedbackUsed}`] : []),
      passed: r.critique?.passed ?? null,
      metricGaps: r.critique?.metricGaps ?? r.localAudit?.metricGaps ?? [],
    }));

    const record: ExperimentRecord = {
      id: runId,
      timestamp: new Date().toISOString(),
      baselineName: getActiveBaselineName(),
      profileId: profile.id,
      profileName: profile.name,
      authorHint: profile.authorHint,
      modelId:
        modelSelection.provider === 'external'
          ? `external:${modelSelection.modelId || 'default'}`
          : modelSelection.modelId,
      intensity,
      autoRefine,
      detectedScene: meta.detectedScene,
      sourceText: sourceText.trim(),
      sourceChars: sourceText.replace(/\s+/g, '').length,
      translatedRules: meta.translatedRules,
      usedExemplarIds: meta.usedExemplars.map((ex) => ex.id),
      compiledPrompt: meta.systemPrompt,
      rounds: serializedRounds,
    };

    setExperimentRecords(upsertExperimentRecord(record));
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const sourceCharCount = useMemo(() => sourceText.replace(/\s+/g, '').length, [sourceText]);
  const willUseSlidingWindow =
    (longTextMode === 'windowed' && sourceText.trim().length > 1800) ||
    sourceText.trim().length > 5500;

  const activeRound = rounds[Math.min(selectedRoundIdx, Math.max(0, rounds.length - 1))] ?? null;

  useEffect(() => {
    setLastCompiledMeta(null);
  }, [baselineVersion]);

  // Live Prompt Preview (works before or after generation!)
  const livePromptPreview = useMemo(() => {
    void baselineVersion;
    if (!activeProfile) return null;
    const previewInput = sourceText.trim() || PLAIN_TEST_PASSAGE;
    const { detectedScene, selected } = retrieveExemplars(
      previewInput,
      activeProfile.exemplars,
      3,
    );
    const compiled = compileStylePrompt({
      profile: activeProfile,
      sourceText: previewInput,
      intensity,
      selectedExemplars: selected,
    });
    return {
      systemPrompt: compiled.systemInstruction,
      translatedRules: compiled.translatedRules,
      usedExemplars: selected,
      detectedScene,
    };
  }, [activeProfile, sourceText, intensity, baselineVersion]);

  const modalPreviewData = lastCompiledMeta ?? livePromptPreview;

  const senseGroupPairs = useMemo(() => {
    if (!activeRound || viewMode !== 'sense-group') return [];
    return buildSenseGroupPairs(sourceText, activeRound.text);
  }, [sourceText, activeRound, viewMode]);

  const inlineDiffTokens = useMemo(() => {
    if (!activeRound || viewMode !== 'inline-diff') return [];
    return computeLcsDiff(sourceText, activeRound.text);
  }, [sourceText, activeRound, viewMode]);

  const handleAbort = () => {
    abortRef.current?.abort();
  };

  const handleImportSourceFile = async (file: File | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.txt') && !lower.endsWith('.md')) {
      setErrorMessage('仅支持导入 .txt 或 .md 格式的待仿写文本文件。');
      return;
    }
    try {
      const content = await file.text();
      setSourceText(content);
      setImportedFileName(file.name);
      setLastCompiledMeta(null);
      setErrorMessage(null);
    } catch {
      setErrorMessage('读取本地文本文件失败，请确认文件为 UTF-8 编码。');
    }
  };

  const handleExportOutputTxt = () => {
    if (!activeRound || !activeProfile) return;
    const safeName = `${activeProfile.name}_${activeRound.label}`.replace(/[\\/:*?"<>|\s]+/g, '_');
    const blob = new Blob([activeRound.text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleAppendQuickFeedback = (snippet: string) => {
    setHumanFeedback((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return snippet;
      if (trimmed.includes(snippet)) return trimmed;
      return `${trimmed}\n${snippet}`;
    });
  };

  const handleRunTransfer = async () => {
    if (!activeProfile || !sourceText.trim() || isRunning) return;

    setIsRunning(true);
    setErrorMessage(null);
    setRounds([]);
    setSelectedRoundIdx(0);

    const runId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `exp_${crypto.randomUUID().slice(0, 12)}`
        : `exp_${Date.now().toString(36)}`;
    setCurrentRunId(runId);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // 1. Initial Draft Generation (supports ~4,000-5,500 chars in one coherent pass)
      setStatusMessage('正在编译提示词并检索最匹配场景范例……');
      const genResult = await generateStyledText({
        profile: activeProfile,
        sourceText,
        intensity,
        longTextMode,
        provider: modelSelection.provider,
        externalConfig: modelSelection.externalConfig,
        useProModel: modelSelection.mode === 'pro',
        modelId: modelSelection.modelId,
        signal: controller.signal,
        onProgress: (msg) => setStatusMessage(msg),
      });

      const compiledMeta = {
        systemPrompt: genResult.compiledPrompt,
        translatedRules: genResult.translatedRules,
        usedExemplars: genResult.usedExemplars,
        detectedScene: genResult.detectedScene,
      };
      setLastCompiledMeta(compiledMeta);

      // Instant zero-API local stylometric + avoid-lexicon audit
      const localAudit = evaluateLocalAuditOnly(activeProfile, sourceText, genResult.outputText);

      const draftRound: TransferRound = {
        roundIndex: 0,
        label: '初稿',
        text: genResult.outputText,
        critique: null,
        localAudit,
      };
      let history: TransferRound[] = [draftRound];
      setRounds(history);
      setSelectedRoundIdx(0);
      persistRunSnapshot(runId, activeProfile, compiledMeta, history);

      // 2. Optional AI Semantic Critique & Automatic Closed-Loop Refinement
      if (autoRefine) {
        setStatusMessage("正在执行本地 Burrows' Delta 重算与 AI 语义保真评审……");
        const draftCritique = await evaluateTransferQuality({
          profile: activeProfile,
          sourceText,
          generatedText: genResult.outputText,
          round: 1,
          provider: modelSelection.provider,
          externalConfig: modelSelection.externalConfig,
          modelId:
            modelSelection.provider === 'external' || modelSelection.mode === 'custom'
              ? modelSelection.modelId
              : undefined,
          signal: controller.signal,
        });

        history = [{ ...draftRound, critique: draftCritique }];
        setRounds(history);
        persistRunSnapshot(runId, activeProfile, compiledMeta, history);

        if (!draftCritique.passed) {
          let currentText = genResult.outputText;
          let currentCritique = draftCritique;

          for (let refinePass = 1; refinePass <= 2; refinePass++) {
            if (controller.signal.aborted) {
              throw new DOMException('任务已中止', 'AbortError');
            }
            setStatusMessage(
              `初检未完全达标，正在自动执行第 ${refinePass}/2 轮定向精修……`,
            );

            const refinedText = await refineStyledText({
              profile: activeProfile,
              sourceText,
              draftText: currentText,
              critique: currentCritique,
              intensity,
              provider: modelSelection.provider,
              externalConfig: modelSelection.externalConfig,
              useProModel: modelSelection.mode === 'pro',
              modelId: modelSelection.modelId,
              signal: controller.signal,
            });

            const nextLocalAudit = evaluateLocalAuditOnly(activeProfile, sourceText, refinedText);
            const newRoundPending: TransferRound = {
              roundIndex: refinePass,
              label: `自动精修第 ${refinePass} 轮`,
              text: refinedText,
              critique: null,
              localAudit: nextLocalAudit,
            };
            history = [...history, newRoundPending];
            setRounds(history);
            setSelectedRoundIdx(history.length - 1);

            setStatusMessage(`正在对自动精修第 ${refinePass} 轮执行质检复评……`);
            const nextCritique = await evaluateTransferQuality({
              profile: activeProfile,
              sourceText,
              generatedText: refinedText,
              round: refinePass + 1,
              provider: modelSelection.provider,
              externalConfig: modelSelection.externalConfig,
              modelId:
                modelSelection.provider === 'external' || modelSelection.mode === 'custom'
                  ? modelSelection.modelId
                  : undefined,
              signal: controller.signal,
            });

            history = history.map((r, idx) =>
              idx === history.length - 1 ? { ...r, critique: nextCritique } : r,
            );
            setRounds(history);
            persistRunSnapshot(runId, activeProfile, compiledMeta, history);

            currentText = refinedText;
            currentCritique = nextCritique;

            if (nextCritique.passed) {
              break;
            }
          }
        }
      }

      setStatusMessage('');
    } catch (err) {
      const isAborted =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      if (isAborted) {
        setErrorMessage('已手动中止仿写任务。');
      } else {
        setErrorMessage(
          err instanceof Error ? err.message : '仿写或质检流程失败，请稍后重试。',
        );
      }
      setStatusMessage('');
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleRunHumanRevision = async () => {
    if (!activeProfile || !activeRound || !humanFeedback.trim() || isRunning) return;

    setIsRunning(true);
    setErrorMessage(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const existingHumanCount = rounds.filter((r) => Boolean(r.humanFeedbackUsed)).length;
    const nextHumanPass = existingHumanCount + 1;
    const nextRoundIndex = rounds.length;
    const feedbackSnapshot = humanFeedback.trim();

    try {
      const revisedText = await reviseWithHumanFeedback({
        profile: activeProfile,
        sourceText,
        draftText: activeRound.text,
        humanFeedback: feedbackSnapshot,
        includeLocalAudit: attachLocalAudit,
        intensity,
        provider: modelSelection.provider,
        externalConfig: modelSelection.externalConfig,
        useProModel: modelSelection.mode === 'pro',
        modelId: modelSelection.modelId,
        signal: controller.signal,
        onProgress: (msg) => setStatusMessage(msg),
      });

      const localAudit = evaluateLocalAuditOnly(activeProfile, sourceText, revisedText);
      const nextRound: TransferRound = {
        roundIndex: nextRoundIndex,
        label: `人工修正第 ${nextHumanPass} 轮`,
        text: revisedText,
        critique: null,
        localAudit,
        humanFeedbackUsed: feedbackSnapshot,
      };
      const updatedRounds = [...rounds, nextRound];
      setRounds(updatedRounds);
      setSelectedRoundIdx(updatedRounds.length - 1);
      setHumanFeedback('');

      if (currentRunId && modalPreviewData) {
        persistRunSnapshot(currentRunId, activeProfile, modalPreviewData, updatedRounds);
      }
      setStatusMessage('');
    } catch (err) {
      const isAborted =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      setErrorMessage(
        isAborted
          ? '已手动中止二次修正。'
          : err instanceof Error
            ? err.message
            : '按人工意见修正失败，请重试。',
      );
      setStatusMessage('');
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleRunAiCritiqueOnActive = async () => {
    if (!activeProfile || !activeRound || isRunning) return;

    setIsRunning(true);
    setErrorMessage(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const targetIdx = Math.min(selectedRoundIdx, Math.max(0, rounds.length - 1));
    try {
      setStatusMessage(`正在对「${activeRound.label}」执行 AI 语义保真与流畅度质检……`);
      const critique = await evaluateTransferQuality({
        profile: activeProfile,
        sourceText,
        generatedText: activeRound.text,
        round: activeRound.roundIndex + 1,
        provider: modelSelection.provider,
        externalConfig: modelSelection.externalConfig,
        modelId:
          modelSelection.provider === 'external' || modelSelection.mode === 'custom'
            ? modelSelection.modelId
            : undefined,
        signal: controller.signal,
      });

      const updated = rounds.map((r, idx) => (idx === targetIdx ? { ...r, critique } : r));
      setRounds(updated);
      setAuditExpanded(true);
      if (currentRunId && modalPreviewData) {
        persistRunSnapshot(currentRunId, activeProfile, modalPreviewData, updated);
      }
      setStatusMessage('');
    } catch (err) {
      const isAborted =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      setErrorMessage(
        isAborted
          ? '已手动中止 AI 质检。'
          : err instanceof Error
            ? err.message
            : 'AI 质检失败，请稍后重试。',
      );
      setStatusMessage('');
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleManualRefine = async () => {
    if (!activeProfile || !activeRound || !activeRound.critique || isRunning) return;

    setIsRunning(true);
    setErrorMessage(null);
    const controller = new AbortController();
    abortRef.current = controller;

    const nextRefineNumber = rounds.length;
    try {
      setStatusMessage(`正在依据当前诊断单执行定向精修（第 ${nextRefineNumber} 轮）……`);
      const refinedText = await refineStyledText({
        profile: activeProfile,
        sourceText,
        draftText: activeRound.text,
        critique: activeRound.critique,
        intensity,
        provider: modelSelection.provider,
        externalConfig: modelSelection.externalConfig,
        useProModel: modelSelection.mode === 'pro',
        modelId: modelSelection.modelId,
        signal: controller.signal,
      });

      const localAudit = evaluateLocalAuditOnly(activeProfile, sourceText, refinedText);
      const pendingRound: TransferRound = {
        roundIndex: nextRefineNumber,
        label: `自动精修第 ${nextRefineNumber} 轮`,
        text: refinedText,
        critique: null,
        localAudit,
      };
      const withPending = [...rounds, pendingRound];
      setRounds(withPending);
      setSelectedRoundIdx(withPending.length - 1);

      setStatusMessage(`正在对精修第 ${nextRefineNumber} 轮执行质检复评……`);
      const critique = await evaluateTransferQuality({
        profile: activeProfile,
        sourceText,
        generatedText: refinedText,
        round: nextRefineNumber + 1,
        provider: modelSelection.provider,
        externalConfig: modelSelection.externalConfig,
        modelId:
          modelSelection.provider === 'external' || modelSelection.mode === 'custom'
            ? modelSelection.modelId
            : undefined,
        signal: controller.signal,
      });

      const updatedWithCritique = withPending.map((r, idx) =>
        idx === withPending.length - 1 ? { ...r, critique } : r,
      );
      setRounds(updatedWithCritique);

      if (currentRunId && modalPreviewData) {
        persistRunSnapshot(currentRunId, activeProfile, modalPreviewData, updatedWithCritique);
      }
      setStatusMessage('');
    } catch (err) {
      const isAborted =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      setErrorMessage(
        isAborted
          ? '已手动中止定向精修。'
          : err instanceof Error
            ? err.message
            : '定向精修失败，请重试。',
      );
      setStatusMessage('');
    } finally {
      setIsRunning(false);
      abortRef.current = null;
    }
  };

  const handleCopyOutput = async () => {
    if (!activeRound?.text) return;
    try {
      await navigator.clipboard.writeText(activeRound.text);
      setCopiedOutput(true);
      setTimeout(() => setCopiedOutput(false), 1800);
    } catch {
      const area = document.createElement('textarea');
      area.value = activeRound.text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      document.body.removeChild(area);
      setCopiedOutput(true);
      setTimeout(() => setCopiedOutput(false), 1800);
    }
  };

  // Empty guard if no saved StyleProfiles yet
  if (!activeProfile) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-16">
        <div className="bg-white border border-[#E7E5E4] rounded-lg p-10 text-center space-y-5">
          <div className="w-11 h-11 rounded-md bg-[#FAF8F5] border border-[#E7E5E4] flex items-center justify-center mx-auto">
            <Feather className="w-5 h-5 text-[#B42318]" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-serif font-semibold text-[#1C1917]">
              尚未建立目标文风资产
            </h1>
            <p className="text-sm text-[#57534E] leading-relaxed">
              受控仿写工作台需要依赖一份已编译保存的文风资产（包含 14 维定量指纹、质性写作法则与分场景原文范例）。请先前往工坊编译并保存，或从资产库导入本地{' '}
              <span className="font-mono">.json</span> 资产包。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onGoProfiler}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#B42318] hover:bg-[#912018] rounded-md transition-colors cursor-pointer"
            >
              前往文风提炼工坊创建
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onGoLibrary}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#1C1917] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer"
            >
              前往资产库导入 .json
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeCritique = activeRound?.critique ?? null;

  return (
    <div className="max-w-[1440px] mx-auto px-6 py-6 space-y-5">
      {/* Compact Editorial Header + Secondary Utilities */}
      <div className="pb-5 border-b border-[#E6E2DC] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-xl font-serif font-semibold text-[#1C1917] tracking-tight">
              章节仿写
            </h1>
            <p className="text-xs text-[#78716C]">
              以当前标准文风直出约 4,000 字整章初稿，审阅后直接提出人工意见做二次修正
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPromptModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-white hover:bg-[#F8F6F2] border border-[#E6E2DC] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              预览 Prompt
            </button>
            <button
              type="button"
              onClick={() => setHistoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#44403C] bg-white hover:bg-[#F8F6F2] border border-[#E6E2DC] rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-figure"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#B42318]" />
              历史批次 ({experimentRecords.length})
            </button>
          </div>
        </div>

        {/* Clean Single-Row Studio Control Bar */}
        <div className="bg-white border border-[#E6E2DC] rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3.5">
            {/* 3-Tier Intensity Switch */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#78716C] whitespace-nowrap">强度</span>
              <div className="flex items-center gap-1 p-0.5 bg-[#F8F6F2] border border-[#E6E2DC] rounded-md">
                {INTENSITY_OPTIONS.map((opt) => {
                  const isSelected = intensity === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={isRunning}
                      onClick={() => {
                        setIntensity(opt.value);
                        setLastCompiledMeta(null);
                      }}
                      title={opt.desc}
                      className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        isSelected
                          ? 'bg-white text-[#B42318] shadow-xs'
                          : 'text-[#57534E] hover:text-[#1C1917]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="h-4 w-[1px] bg-[#E6E2DC] hidden sm:block" aria-hidden="true" />

            {/* Single-pass (~4000-5500 chars) vs Windowed Mode */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#78716C] whitespace-nowrap">篇幅</span>
              <div className="flex items-center gap-1 p-0.5 bg-[#F8F6F2] border border-[#E6E2DC] rounded-md">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setLongTextMode('single-pass')}
                  title="推荐用于 4,000 字左右整章仿写，一次连贯输出、不切断上下文文气"
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    longTextMode === 'single-pass'
                      ? 'bg-white text-[#1E3A5F] shadow-xs'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  整篇直出 (≤5500字)
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => setLongTextMode('windowed')}
                  title="按约 1,800 字自然段窗口分段承接（上段末尾 240 字文气衔接），适合超长文本"
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    longTextMode === 'windowed'
                      ? 'bg-white text-[#1E3A5F] shadow-xs'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  分段承接 (~1800字/段)
                </button>
              </div>
            </div>
          </div>

          <label
            className="inline-flex items-center gap-2 text-xs text-[#57534E] cursor-pointer select-none whitespace-nowrap"
            title="关闭时：初稿完成即刻给出免 Token 本地指标体检，由你人工提出意见做二次修正；开启时：额外调用 AI 评审并自动精修"
          >
            <input
              type="checkbox"
              checked={autoRefine}
              disabled={isRunning}
              onChange={(e) => setAutoRefine(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-[#D6D3D1] accent-[#B42318] cursor-pointer"
            />
            <span>初稿后自动 AI 质检精修</span>
          </label>
        </div>

        {/* Baseline Out-of-Sync Reminder for Active Profile */}
        {(activeProfile.calibratedBaselineName || '内置现代汉语默认基准') !== activeBaselineName && (
          <div className="bg-white border border-[#1E3A5F]/30 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-[#44403C]">
              当前目标画像「<strong className="text-[#1C1917]">{activeProfile.name}</strong>」仍基于「
              {activeProfile.calibratedBaselineName || '内置现代汉语默认基准'}」计算 Z-score，与当前默认基准「
              <strong className="text-[#1E3A5F]">{activeBaselineName}</strong>」不一致。
            </span>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  onRecalibrateProfile(activeProfile.id);
                  setLastCompiledMeta(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:bg-[#D6D3D1] rounded cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3 h-3" />
                按新基准刷新 Z-score
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => onEditProfile(activeProfile)}
                className="inline-flex items-center gap-1 text-[#57534E] hover:text-[#1C1917] cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3 h-3" />
                载入工坊更新规则
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Progress / Error Strip */}
      {isRunning && statusMessage && (
        <div className="bg-white border border-[#E7E5E4] rounded-lg px-4 py-3 flex items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5 text-[#1C1917]">
            <Loader2 className="w-4 h-4 text-[#B42318] animate-spin shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={handleAbort}
            className="inline-flex items-center gap-1 text-[#B42318] hover:underline cursor-pointer whitespace-nowrap"
          >
            <Square className="w-3 h-3 fill-current" />
            中止
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="bg-white border border-[#B42318]/40 rounded-lg px-4 py-3 flex items-start justify-between gap-3 text-xs text-[#B42318]">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="text-[#78716C] hover:text-[#1C1917] cursor-pointer shrink-0"
          >
            关闭
          </button>
        </div>
      )}

      {/* Main Split Editor: Left Source Input vs Right Output / Comparison */}
      {viewMode === 'sense-group' && activeRound ? (
        /* Full-width Sense-Group Side-by-Side Comparison View */
        <section className="bg-white border border-[#E7E5E4] rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E7E5E4] flex flex-wrap items-center justify-between gap-3 bg-[#FAF8F5]/60">
            <div className="flex flex-wrap items-center gap-2">
              {rounds.map((r, idx) => {
                const deltaVal = r.critique?.afterDelta ?? r.localAudit?.afterDelta;
                return (
                  <button
                    key={r.roundIndex}
                    type="button"
                    onClick={() => setSelectedRoundIdx(idx)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap tabular-figure ${
                      idx === selectedRoundIdx
                        ? 'bg-[#1C1917] text-white border-[#1C1917]'
                        : 'bg-white text-[#44403C] border-[#E7E5E4] hover:border-[#D6D3D1]'
                    }`}
                  >
                    {r.label}
                    {deltaVal !== undefined ? ` · Δ${deltaVal.toFixed(2)}` : ''}
                  </button>
                );
              })}
              <span className="text-[11px] text-[#78716C] ml-1">
                以意群单元对齐 · 允许按目标节奏自由拆合句子
              </span>
            </div>

            <div className="flex items-center gap-2">
              <CompareModeSwitch mode={viewMode} onChange={setViewMode} />
              <button
                type="button"
                onClick={handleExportOutputTxt}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#FAF8F5] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                导出 .txt
              </button>
              <button
                type="button"
                onClick={() => void handleCopyOutput()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#FAF8F5] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedOutput ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedOutput ? '已复制' : '复制正文'}
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#E7E5E4]">
            <div className="grid grid-cols-1 md:grid-cols-2 text-xs font-semibold text-[#57534E] bg-[#FAF8F5]">
              <div className="px-5 py-2.5 md:border-r border-[#E7E5E4]">平实源文本（按意群划分）</div>
              <div className="px-5 py-2.5 text-[#B42318]">
                {activeProfile.name} · {activeRound.label}
              </div>
            </div>

            {senseGroupPairs.map((pair) => (
              <div key={pair.index} className="grid grid-cols-1 md:grid-cols-2">
                <div className="p-5 md:border-r border-[#E7E5E4] space-y-2 bg-[#FAF8F5]/30">
                  <div className="text-[11px] font-mono text-[#A8A29E] tabular-figure">
                    意群 {String(pair.index).padStart(2, '0')}
                  </div>
                  <div className="text-[15px] literary-prose text-[#44403C] whitespace-pre-wrap">
                    {pair.source || '（与相邻意群合并）'}
                  </div>
                </div>
                <div className="p-5 space-y-2 bg-white">
                  <div className="text-[11px] font-mono text-[#B42318]/70 tabular-figure">
                    意群 {String(pair.index).padStart(2, '0')} · 迁移重构
                  </div>
                  <div className="text-[15px] literary-prose text-[#1C1917] whitespace-pre-wrap">
                    {pair.target || '（并入相邻意群）'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        /* Standard Left-Right Split Workbench */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
          {/* LEFT: Source Text Input */}
          <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#1C1917]">待仿写源文本</h2>
                <span className="text-xs font-mono text-[#78716C] tabular-figure">
                  {sourceCharCount.toLocaleString()} 字
                </span>
                {importedFileName && (
                  <span className="text-[11px] text-[#1E3A5F] truncate max-w-[140px]">
                    ({importedFileName})
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={sourceFileInputRef}
                  type="file"
                  accept=".txt,.md,text/plain,text/markdown"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportSourceFile(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => sourceFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#1E3A5F] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  title="导入本地 .txt 或 .md 章节草稿（支持 4,000 字以上长章）"
                >
                  <Upload className="w-3 h-3" />
                  导入 .txt/.md
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setSourceText(PLAIN_TEST_PASSAGE);
                    setImportedFileName(null);
                    setLastCompiledMeta(null);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-[#44403C] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  示例白话段
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => {
                    setSourceText(LONG_TEST_PASSAGE);
                    setImportedFileName(null);
                    setLastCompiledMeta(null);
                  }}
                  className="px-2 py-1 text-xs text-[#78716C] hover:text-[#1C1917] transition-colors cursor-pointer whitespace-nowrap"
                  title="填入约 1,300 字示例文本"
                >
                  长段示例
                </button>
              </div>
            </div>

            <textarea
              value={sourceText}
              disabled={isRunning}
              onChange={(e) => {
                setSourceText(e.target.value);
                setImportedFileName(null);
                setLastCompiledMeta(null);
              }}
              rows={18}
              placeholder="在此粘贴待仿写的整章草稿（推荐 3,000–5,000 字），或点击右上角「导入 .txt/.md」直接载入本地章节……"
              className="flex-1 w-full px-4 py-4 text-[15px] literary-prose bg-[#F8F6F2] border border-[#E6E2DC] rounded-md text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#B42318] focus:bg-white transition-colors resize-y min-h-[440px]"
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <div className="text-xs text-[#78716C]">
                {willUseSlidingWindow ? (
                  <span className="text-[#1E3A5F] font-medium">
                    将采用自然段滑动窗口分段承接（每段约 1,500–2,000 字，保留上段 240 字文气衔接）
                  </span>
                ) : sourceCharCount > 0 && sourceCharCount < 200 ? (
                  <span className="text-[#9A3412]">
                    当前不足 200 字，质检时将自动放宽局部统计密度权重
                  </span>
                ) : (
                  <span>
                    整篇直出模式（支持约 4,000–5,500 字整章连贯输出），出稿后可直接写人工意见做二次修正
                  </span>
                )}
              </div>

              {!isRunning ? (
                <button
                  type="button"
                  disabled={sourceCharCount === 0}
                  onClick={() => void handleRunTransfer()}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#B42318] hover:bg-[#912018] disabled:bg-[#D6D3D1] disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-4 h-4" />
                  开始受控仿写
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleAbort}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-[#B42318] bg-[#B42318]/5 border border-[#B42318]/30 rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  中止任务
                </button>
              )}
            </div>
          </section>

          {/* RIGHT: Styled Output Panel */}
          <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Round Tabs */}
              <div className="flex flex-wrap items-center gap-1.5">
                {rounds.length === 0 ? (
                  <h2 className="text-sm font-semibold text-[#1C1917]">仿写成稿输出</h2>
                ) : (
                  rounds.map((r, idx) => {
                    const isSelected = idx === selectedRoundIdx;
                    const deltaVal = r.critique?.afterDelta ?? r.localAudit?.afterDelta;
                    return (
                      <button
                        key={r.roundIndex}
                        type="button"
                        onClick={() => setSelectedRoundIdx(idx)}
                        className={`px-3 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap tabular-figure ${
                          isSelected
                            ? 'bg-[#1C1917] text-white border-[#1C1917]'
                            : 'bg-[#FAF8F5] text-[#44403C] border-[#E7E5E4] hover:border-[#D6D3D1]'
                        }`}
                      >
                        {r.label}
                        {deltaVal !== undefined && (
                          <span className="ml-1.5 opacity-80">Δ{deltaVal.toFixed(2)}</span>
                        )}
                      </button>
                    );
                  })
                )}
              </div>

              {/* View Mode Switch + Export + Copy */}
              {activeRound && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <CompareModeSwitch mode={viewMode} onChange={setViewMode} />
                  <button
                    type="button"
                    onClick={handleExportOutputTxt}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#44403C] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                    title="下载当前轮次成稿为纯文本 .txt"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出 .txt
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyOutput()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#44403C] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {copiedOutput ? (
                      <Check className="w-3.5 h-3.5 text-[#15803D]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedOutput ? '已复制' : '复制正文'}
                  </button>
                </div>
              )}
            </div>

            {activeRound?.humanFeedbackUsed && (
              <div className="px-3.5 py-2 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-xs text-[#57534E] leading-relaxed">
                <span className="font-medium text-[#1E3A5F]">本轮人工修正依据：</span>
                {activeRound.humanFeedbackUsed}
              </div>
            )}

            {!activeRound ? (
              <div className="flex-1 min-h-[440px] bg-[#F8F6F2] border border-dashed border-[#E6E2DC] rounded-md flex flex-col items-center justify-center p-8 text-center">
                <Feather className="w-6 h-6 text-[#A8A29E] mb-3" />
                <p className="text-sm font-serif font-medium text-[#44403C]">
                  等待生成「{activeProfile.name}」风格成稿
                </p>
                <p className="text-xs text-[#78716C] mt-1.5 max-w-sm leading-relaxed">
                  支持一次投入约 4,000 字整章草稿直出成稿；出稿后可在下方直接输入你的修改意见，一键执行人工二次修正并保留每轮版本对比。
                </p>
              </div>
            ) : viewMode === 'inline-diff' ? (
              <div className="flex-1 min-h-[440px] max-h-[600px] overflow-y-auto px-4 py-4 bg-[#F8F6F2] border border-[#E6E2DC] rounded-md text-[15px] literary-prose text-[#1C1917] whitespace-pre-wrap">
                <div className="mb-3 pb-2 border-b border-[#E6E2DC] flex items-center gap-4 text-[11px] font-sans text-[#78716C]">
                  <span>行内词级差异视图</span>
                  <span className="bg-[#F3EFE9] text-[#78716C] line-through px-1 rounded">
                    原文删改
                  </span>
                  <span className="bg-[#B42318]/10 text-[#912018] px-1 rounded">仿写新增</span>
                </div>
                {inlineDiffTokens.map((tok, i) => {
                  if (tok.type === 'same') return <span key={i}>{tok.text}</span>;
                  if (tok.type === 'del') {
                    return (
                      <del
                        key={i}
                        className="bg-[#E6E2DC]/80 text-[#78716C] line-through decoration-[#A8A29E] px-0.5 rounded-xs"
                      >
                        {tok.text}
                      </del>
                    );
                  }
                  return (
                    <ins
                      key={i}
                      className="no-underline bg-[#B42318]/10 text-[#912018] px-0.5 rounded-xs"
                    >
                      {tok.text}
                    </ins>
                  );
                })}
              </div>
            ) : (
              <div className="flex-1 min-h-[440px] max-h-[600px] overflow-y-auto px-4 py-4 bg-[#F8F6F2] border border-[#E6E2DC] rounded-md text-[15px] literary-prose text-[#1C1917] whitespace-pre-wrap">
                {activeRound.text}
              </div>
            )}

            {activeRound && (
              <div className="flex items-center justify-between text-xs text-[#78716C] tabular-figure pt-1">
                <span>
                  成稿字数：{activeRound.text.replace(/\s+/g, '').length.toLocaleString()} 字
                </span>
                <span>目标文风：{activeProfile.name}</span>
              </div>
            )}
          </section>
        </div>
      )}

      {/* HUMAN-IN-THE-LOOP SECOND-PASS REVISION PANEL */}
      {activeRound && (
        <section className="bg-white border border-[#E7E5E4] rounded-lg p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3.5 border-b border-[#F0EEEB]">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <MessageSquarePlus className="w-4 h-4 text-[#B42318] shrink-0" />
                <h2 className="text-base font-serif font-semibold text-[#1C1917]">
                  人工审校与二次修正（基于「{activeRound.label}」）
                </h2>
              </div>
              <p className="text-xs text-[#78716C]">
                读完本轮成稿后，直接写出你想改的地方（如某段节奏太慢、对话发飘、删掉抒情尾声、换一种视角等），模型将以你的意见为最高优先级执行局部精修并生成新版本。
              </p>
            </div>
          </div>

          {/* Quick-insert writer revision helpers */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[#78716C] shrink-0">快捷插入常用改稿指令：</span>
            {QUICK_FEEDBACK_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={isRunning}
                onClick={() => handleAppendQuickFeedback(preset.text)}
                className="px-2.5 py-1 text-xs text-[#44403C] bg-[#FAF8F5] hover:bg-[#F0EEEB] border border-[#E7E5E4] rounded-md transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                + {preset.label}
              </button>
            ))}
          </div>

          <textarea
            value={humanFeedback}
            disabled={isRunning}
            onChange={(e) => setHumanFeedback(e.target.value)}
            rows={4}
            placeholder="例：1. 第三段心理描写太满，删掉解释句，改用人物手部动作表现紧张；2. 整体句长再收紧一点，清理“缓缓/微微”等词；3. 结尾不要点题升华，停在列车进站的汽笛声上即可。"
            className="w-full px-4 py-3 text-sm bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#B42318] focus:bg-white transition-colors resize-y leading-relaxed"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#44403C] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={attachLocalAudit}
                disabled={isRunning}
                onChange={(e) => setAttachLocalAudit(e.target.checked)}
                className="w-4 h-4 rounded border-[#D6D3D1] accent-[#B42318] cursor-pointer"
              />
              <span>附带当前本地指标偏差与禁止词表超标项一并修正</span>
            </label>

            <button
              type="button"
              disabled={isRunning || !humanFeedback.trim()}
              onClick={() => void handleRunHumanRevision()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#B42318] hover:bg-[#912018] disabled:bg-[#D6D3D1] disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              按人工意见执行二次修正
            </button>
          </div>
        </section>
      )}

      {/* BOTTOM: Collapsible Stylometric Audit & Optional AI Critic Panel */}
      {activeRound && (
        <section className="bg-white border border-[#E6E2DC] rounded-lg px-6 py-4 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-sm font-serif font-semibold text-[#1C1917]">
                  文体指标体检（{activeRound.label}）
                </h2>
                {activeCritique ? (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-semibold ${
                      activeCritique.passed ? 'text-[#15803D]' : 'text-[#9A3412]'
                    }`}
                  >
                    {activeCritique.passed ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        AI 质检通过
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        建议继续精修
                      </>
                    )}
                  </span>
                ) : (
                  <span className="text-xs text-[#78716C]">本地零 Token 体检</span>
                )}
                {(activeCritique || activeRound.localAudit) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] tabular-figure">
                    <span aria-hidden="true" className="text-[#D6D1C9]">
                      ·
                    </span>
                    <span>
                      Δ {(activeCritique?.beforeDelta ?? activeRound.localAudit!.beforeDelta).toFixed(2)} →{' '}
                      <strong className="font-mono text-[#B42318]">
                        {(activeCritique?.afterDelta ?? activeRound.localAudit!.afterDelta).toFixed(2)}
                      </strong>
                    </span>
                    <span aria-hidden="true" className="text-[#D6D1C9]">
                      ·
                    </span>
                    <span
                      className={
                        (activeCritique?.deltaImprovementPct ??
                          activeRound.localAudit!.deltaImprovementPct) >= 0
                          ? 'text-[#15803D] font-medium'
                          : 'text-[#B42318] font-medium'
                      }
                    >
                      {(activeCritique?.deltaImprovementPct ??
                        activeRound.localAudit!.deltaImprovementPct) >= 0
                        ? `贴近 +${(
                            activeCritique?.deltaImprovementPct ??
                            activeRound.localAudit!.deltaImprovementPct
                          ).toFixed(1)}%`
                        : `偏离 ${(
                            activeCritique?.deltaImprovementPct ??
                            activeRound.localAudit!.deltaImprovementPct
                          ).toFixed(1)}%`}
                    </span>
                    {!activeCritique && activeRound.localAudit && (
                      <>
                        <span aria-hidden="true" className="text-[#D6D1C9]">
                          ·
                        </span>
                        <span
                          className={
                            activeRound.localAudit.lexiconViolations.length > 0
                              ? 'text-[#B42318] font-medium'
                              : 'text-[#15803D]'
                          }
                        >
                          {activeRound.localAudit.lexiconViolations.length > 0
                            ? `${activeRound.localAudit.lexiconViolations.length} 项词表超标`
                            : '严控词表通过'}
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {currentRunId && (
                <button
                  type="button"
                  onClick={() => {
                    const rec = experimentRecords.find((r) => r.id === currentRunId);
                    if (rec) exportRecordsToJsonl([rec], `mowen_${activeProfile.name}`);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#44403C] bg-[#F8F6F2] hover:bg-[#F3EFE9] border border-[#E6E2DC] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出 JSONL
                </button>
              )}
              {!activeCritique ? (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => void handleRunAiCritiqueOnActive()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E3A5F] bg-[#F8F6F2] hover:bg-[#F3EFE9] border border-[#1E3A5F]/30 disabled:opacity-50 rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  执行 AI 语义质检
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => void handleManualRefine()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#1E3A5F] hover:bg-[#162C49] disabled:bg-[#D6D3D1] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  依据 AI 诊断单精修
                </button>
              )}
              <button
                type="button"
                onClick={() => setAuditExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917] bg-white border border-[#E6E2DC] rounded-md transition-colors cursor-pointer whitespace-nowrap"
              >
                {auditExpanded ? (
                  <>
                    收起详情
                    <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    展开指标详情
                    <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          {auditExpanded && (
            <div className="pt-4 border-t border-[#F3EFE9] space-y-5">
          {!activeCritique ? (
            activeRound.localAudit ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div className="p-4 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[#57534E]">Burrows&apos; Delta 距离变化（本地）</span>
                      <span
                        className={`font-mono font-semibold tabular-figure ${
                          activeRound.localAudit.deltaImprovementPct >= 0
                            ? 'text-[#15803D]'
                            : 'text-[#B42318]'
                        }`}
                      >
                        {activeRound.localAudit.deltaImprovementPct >= 0
                          ? `贴近 +${activeRound.localAudit.deltaImprovementPct.toFixed(1)}%`
                          : `偏离 ${activeRound.localAudit.deltaImprovementPct.toFixed(1)}%`}
                      </span>
                    </div>
                    <div className="text-xl font-mono font-semibold text-[#1C1917] tabular-figure">
                      {activeRound.localAudit.beforeDelta.toFixed(2)}{' '}
                      <span className="text-[#A8A29E] font-normal mx-1">→</span>{' '}
                      <span className="text-[#B42318]">
                        {activeRound.localAudit.afterDelta.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#78716C]">
                      数值越低表示与目标作家的 14 维统计指纹越接近
                    </p>
                  </div>

                  {activeRound.localAudit.lexiconViolations.length > 0 ? (
                    <div className="p-4 bg-[#B42318]/5 border border-[#B42318]/30 rounded-md space-y-1.5">
                      <h3 className="text-xs font-semibold text-[#B42318] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        严控词表超标（{activeRound.localAudit.lexiconViolations.length} 项）
                      </h3>
                      <ul className="space-y-1 text-xs text-[#912018] leading-relaxed">
                        {activeRound.localAudit.lexiconViolations.map((item, idx) => (
                          <li key={idx}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="p-4 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md flex items-center gap-2.5 text-xs text-[#15803D]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>严控词表检测通过：未触发 AI 修饰词或自定义禁止词上限。</span>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <h3 className="text-xs font-semibold text-[#1C1917] mb-2.5">
                    关键文体指标对照表（本地即时统计）
                  </h3>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#E7E5E4] text-[#78716C]">
                        <th className="py-2 pr-3 text-left font-medium">文体指标</th>
                        <th className="py-2 px-3 text-right font-medium">目标基准值</th>
                        <th className="py-2 px-3 text-right font-medium">改写实测值</th>
                        <th className="py-2 px-3 text-right font-medium">相对偏差</th>
                        <th className="py-2 pl-3 text-right font-medium">状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EEEB] tabular-figure">
                      {activeRound.localAudit.metricGaps.map((gap) => (
                        <tr key={gap.key}>
                          <td className="py-2.5 pr-3 font-medium text-[#44403C]">{gap.label}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#57534E]">
                            {formatMetricCell(gap, gap.targetValue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#1C1917] font-medium">
                            {formatMetricCell(gap, gap.actualValue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#57534E]">
                            {gap.deviationPct >= 0 ? '+' : ''}
                            {gap.deviationPct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap font-medium">
                            {gap.status === 'ok' && <span className="text-[#15803D]">达标</span>}
                            {gap.status === 'warn' && (
                              <span className="text-[#B45309]">轻度偏离</span>
                            )}
                            {gap.status === 'fail' && <span className="text-[#B42318]">需调整</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#57534E]">
                <Loader2 className="w-4 h-4 text-[#B42318] animate-spin" />
                <span>正在计算 Burrows&apos; Delta 距离并执行语义保真度评审……</span>
              </div>
            )
          ) : (
            <>
              {/* 3 Core Score Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* 1. Burrows' Delta */}
                <div className="p-4 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#57534E]">Burrows&apos; Delta 距离变化</span>
                    <span
                      className={`font-mono font-semibold tabular-figure ${
                        activeCritique.deltaImprovementPct >= 0
                          ? 'text-[#15803D]'
                          : 'text-[#B42318]'
                      }`}
                    >
                      {activeCritique.deltaImprovementPct >= 0
                        ? `贴近 +${activeCritique.deltaImprovementPct.toFixed(1)}%`
                        : `偏离 ${activeCritique.deltaImprovementPct.toFixed(1)}%`}
                    </span>
                  </div>
                  <div className="text-xl font-mono font-semibold text-[#1C1917] tabular-figure">
                    {activeCritique.beforeDelta.toFixed(2)}{' '}
                    <span className="text-[#A8A29E] font-normal mx-1">→</span>{' '}
                    <span className="text-[#B42318]">{activeCritique.afterDelta.toFixed(2)}</span>
                  </div>
                  <p className="text-[11px] text-[#78716C]">
                    数值越低表示与目标作家的 14 维统计指纹越接近
                  </p>
                </div>

                {/* 2. Semantic Fidelity */}
                <div className="p-4 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#57534E]">原意保真度评分</span>
                    <span
                      className={`font-medium ${
                        activeCritique.semanticFidelityScore >= 82
                          ? 'text-[#15803D]'
                          : 'text-[#B42318]'
                      }`}
                    >
                      {activeCritique.semanticFidelityScore >= 82 ? '达标 (≥82)' : '未达标 (<82)'}
                    </span>
                  </div>
                  <div className="text-xl font-mono font-semibold text-[#1C1917] tabular-figure">
                    {activeCritique.semanticFidelityScore}{' '}
                    <span className="text-xs font-normal text-[#78716C]">/ 100</span>
                  </div>
                  <p className="text-[11px] text-[#78716C]">
                    核查意群重构中事件、人物与逻辑因果是否零失真
                  </p>
                </div>

                {/* 3. Fluency Score */}
                <div className="p-4 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#57534E]">语言流畅度评分</span>
                    <span
                      className={`font-medium ${
                        activeCritique.fluencyScore >= 80 ? 'text-[#15803D]' : 'text-[#B42318]'
                      }`}
                    >
                      {activeCritique.fluencyScore >= 80 ? '达标 (≥80)' : '未达标 (<80)'}
                    </span>
                  </div>
                  <div className="text-xl font-mono font-semibold text-[#1C1917] tabular-figure">
                    {activeCritique.fluencyScore}{' '}
                    <span className="text-xs font-normal text-[#78716C]">/ 100</span>
                  </div>
                  <p className="text-[11px] text-[#78716C]">
                    核查中文叙事自然度、韵律连贯与无生硬机械感
                  </p>
                </div>
              </div>

              {/* Lower Grid: Metric Gaps Table + Anti-Patterns & Actionable Feedback */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Metric Gaps Table */}
                <div className="lg:col-span-7 overflow-x-auto">
                  <h3 className="text-xs font-semibold text-[#1C1917] mb-2.5">
                    关键文体指标对照表
                  </h3>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-[#E7E5E4] text-[#78716C]">
                        <th className="py-2 pr-3 text-left font-medium">文体指标</th>
                        <th className="py-2 px-3 text-right font-medium">目标基准值</th>
                        <th className="py-2 px-3 text-right font-medium">改写实测值</th>
                        <th className="py-2 px-3 text-right font-medium">相对偏差</th>
                        <th className="py-2 pl-3 text-right font-medium">状态</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EEEB] tabular-figure">
                      {activeCritique.metricGaps.map((gap) => (
                        <tr key={gap.key}>
                          <td className="py-2.5 pr-3 font-medium text-[#44403C]">{gap.label}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#57534E]">
                            {formatMetricCell(gap, gap.targetValue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#1C1917] font-medium">
                            {formatMetricCell(gap, gap.actualValue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-[#57534E]">
                            {gap.deviationPct >= 0 ? '+' : ''}
                            {gap.deviationPct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 pl-3 text-right whitespace-nowrap font-medium">
                            {gap.status === 'ok' && (
                              <span className="text-[#15803D]">达标</span>
                            )}
                            {gap.status === 'warn' && (
                              <span className="text-[#B45309]">轻度偏离</span>
                            )}
                            {gap.status === 'fail' && (
                              <span className="text-[#B42318]">需调整</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Anti-Patterns Alert + Feedback List */}
                <div className="lg:col-span-5 space-y-4">
                  {activeCritique.violatedAntiPatterns.length > 0 ? (
                    <div className="p-3.5 bg-[#B42318]/5 border border-[#B42318]/30 rounded-md space-y-2">
                      <h3 className="text-xs font-semibold text-[#B42318] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        触发写作禁忌项（{activeCritique.violatedAntiPatterns.length} 项）
                      </h3>
                      <ul className="space-y-1 text-xs text-[#912018] leading-relaxed">
                        {activeCritique.violatedAntiPatterns.map((item, idx) => (
                          <li key={idx}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="p-3.5 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md text-xs text-[#15803D] flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>未触犯任何已配置的写作禁忌清单。</span>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[#1C1917] flex items-center gap-1.5">
                      <RefreshCw className="w-3.5 h-3.5 text-[#1E3A5F]" />
                      定向精修诊断建议
                    </h3>
                    {activeCritique.actionableFeedback.length === 0 ? (
                      <p className="text-xs text-[#78716C]">当前成稿质量良好，无明显修改意见。</p>
                    ) : (
                      <ul className="space-y-2 text-xs text-[#44403C] leading-relaxed">
                        {activeCritique.actionableFeedback.map((fb, idx) => (
                          <li key={idx} className="flex items-baseline gap-2">
                            <span className="font-mono text-[11px] text-[#A8A29E] tabular-figure">
                              0{idx + 1}.
                            </span>
                            <span>{fb}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
            </div>
          )}
        </section>
      )}

      {/* Transparent Prompt Preview Modal */}
      {modalPreviewData && (
        <PromptPreviewModal
          isOpen={promptModalOpen}
          onClose={() => setPromptModalOpen(false)}
          profileName={activeProfile.name}
          detectedScene={modalPreviewData.detectedScene}
          intensity={intensity}
          translatedRules={modalPreviewData.translatedRules}
          usedExemplars={modalPreviewData.usedExemplars}
          systemPrompt={modalPreviewData.systemPrompt}
        />
      )}

      {/* Colab JSONL Experiment History Modal */}
      <ExperimentHistoryModal
        isOpen={historyModalOpen}
        onClose={() => setHistoryModalOpen(false)}
        records={experimentRecords}
        onDeleteRecord={(id) => setExperimentRecords(deleteExperimentRecord(id))}
        onClearAll={() => setExperimentRecords(clearExperimentRecords())}
      />
    </div>
  );
};

interface CompareModeSwitchProps {
  mode: CompareViewMode;
  onChange: (next: CompareViewMode) => void;
}

const CompareModeSwitch: React.FC<CompareModeSwitchProps> = ({ mode, onChange }) => (
  <div className="inline-flex items-center gap-0.5 p-0.5 bg-[#FAF8F5] border border-[#E7E5E4] rounded-md">
    <button
      type="button"
      onClick={() => onChange('clean')}
      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
        mode === 'clean' ? 'bg-white text-[#1C1917] shadow-xs' : 'text-[#78716C] hover:text-[#1C1917]'
      }`}
    >
      <FileText className="w-3 h-3" />
      成稿
    </button>
    <button
      type="button"
      onClick={() => onChange('sense-group')}
      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
        mode === 'sense-group'
          ? 'bg-white text-[#B42318] shadow-xs'
          : 'text-[#78716C] hover:text-[#1C1917]'
      }`}
    >
      <Columns2 className="w-3 h-3" />
      意群对照
    </button>
    <button
      type="button"
      onClick={() => onChange('inline-diff')}
      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
        mode === 'inline-diff'
          ? 'bg-white text-[#1E3A5F] shadow-xs'
          : 'text-[#78716C] hover:text-[#1C1917]'
      }`}
    >
      <FileDiff className="w-3 h-3" />
      行内差异
    </button>
  </div>
);
