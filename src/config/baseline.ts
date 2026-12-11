import type { BaselineMetricKey } from '../types/stylometry';

export interface BaselineEntry {
  mean: number;
  std: number;
  label: string;
  unit?: string;
}

export const BUILTIN_BASELINE_META = {
  name: '中文现当代文学实测基准（586.8万字）',
  description: '基于 2,027 个样本块（共 5,868,014 字真实中文现当代文学语料）统计生成的 14 维默认参考基准。',
  corpusSizeChars: 5868014,
  updatedAt: '2026-12-11T04:48:10.711Z',
} as const;

export const CHINESE_LITERARY_BASELINE: Record<BaselineMetricKey, BaselineEntry> = {
  sentenceLenMean: { mean: 28.6664, std: 7.0997, label: '整句平均字数', unit: '字' },
  sentenceLenStd: { mean: 20.6617, std: 7.9541, label: '句长波动方差', unit: '字' },
  clauseLenMean: { mean: 9.7984, std: 1.5684, label: '意合分句长度', unit: '字' },
  mattr: { mean: 0.7634, std: 0.0338, label: '词汇丰富度(MATTR)' },
  dialogueRatio: { mean: 0.3441, std: 0.2021, label: '对话篇幅占比', unit: '%' },
  monosyllabicWordRatio: { mean: 0.4407, std: 0.0394, label: '单音节词比例', unit: '%' },
  fourCharIdiomPer1k: { mean: 9.3499, std: 2.9807, label: '四字格密度(千字)', unit: '次/千字' },
  archaicWordPer1k: { mean: 3.7811, std: 1.9119, label: '文言成分密度(千字)', unit: '次/千字' },
  dashPer1k: { mean: 3.0549, std: 3.0426, label: '破折号密度(千字)', unit: '次/千字' },
  ellipsisPer1k: { mean: 1.498, std: 2.7481, label: '省略号密度(千字)', unit: '次/千字' },
  exclamationPer1k: { mean: 3.2503, std: 2.7435, label: '感叹号密度(千字)', unit: '次/千字' },
  questionPer1k: { mean: 3.9609, std: 2.5804, label: '问号密度(千字)', unit: '次/千字' },
  dePer1k: { mean: 30.8441, std: 5.7636, label: '“的”字密度(千字)', unit: '次/千字' },
  lePer1k: { mean: 15.1241, std: 3.8443, label: '“了”字密度(千字)', unit: '次/千字' },
};

export const BASELINE_KEYS = Object.keys(CHINESE_LITERARY_BASELINE) as BaselineMetricKey[];

export const FUNCTION_WORD_GROUPS = {
  structuralParticles: ['的', '地', '得', '着', '了', '过'] as const,
  conjunctionsAndAdverbs: [
    '然而',
    '却',
    '但',
    '但是',
    '不过',
    '况且',
    '并且',
    '于是',
    '便',
    '就',
    '才',
    '竟',
    '竟然',
    '倒',
    '反而',
    '似乎',
    '仿佛',
    '好像',
    '宛如',
  ] as const,
  modalParticles: ['吗', '呢', '吧', '罢', '啊', '呀', '么', '罢了'] as const,
};

export const CORE_FUNCTION_WORDS: string[] = [
  ...FUNCTION_WORD_GROUPS.structuralParticles,
  ...FUNCTION_WORD_GROUPS.conjunctionsAndAdverbs,
  ...FUNCTION_WORD_GROUPS.modalParticles,
];

export const ARCHAIC_FEATURE_WORDS: string[] = [
  '之',
  '乎',
  '者',
  '也',
  '然',
  '遂',
  '亦',
  '岂',
  '莫非',
  '颇',
  '甚',
  '极',
  '曰',
  '道',
  '言',
  '未尝',
  '何尝',
  '颇为',
];
