import type { BaselineMetricKey, StyleIntensity } from '../types/stylometry';

export type RhetoricCategory =
  | 'narrative'
  | 'rhetoric'
  | 'syntax'
  | 'dialogue'
  | 'antiPattern';

export interface RhetoricTechniqueCard {
  id: string;
  category: RhetoricCategory;
  title: string;
  shortDesc: string;
  directive: string;
  isCustom?: boolean;
}

export const RHETORIC_CATEGORY_META: Record<
  RhetoricCategory,
  { label: string; subtitle: string }
> = {
  narrative: {
    label: '叙事距离与视角',
    subtitle: '决定叙述者站位、情绪克制度与信息揭示节奏',
  },
  rhetoric: {
    label: '白描、意象与修辞',
    subtitle: '控制感官描写方式、隐喻策略与动词/名词质感',
  },
  syntax: {
    label: '句法与韵律节奏',
    subtitle: '塑造中文意合分句、主语省略与呼吸停顿',
  },
  dialogue: {
    label: '对白与人物声口',
    subtitle: '打磨台词潜台词、提示语白描与口语真实感',
  },
  antiPattern: {
    label: '反套路与写作禁忌',
    subtitle: '显式封杀常见 AI 腔、情绪标签与翻译腔病句',
  },
};

export const RHETORIC_CATEGORY_ORDER: RhetoricCategory[] = [
  'narrative',
  'rhetoric',
  'syntax',
  'dialogue',
  'antiPattern',
];

export const BUILTIN_RHETORIC_CARDS: RhetoricTechniqueCard[] = [
  // 1. 叙事距离与视角
  {
    id: 'nar-iceberg',
    category: 'narrative',
    title: '冰山原则与零度冷叙事',
    shortDesc: '隐藏八分情绪，仅写可见动作与物象留白',
    directive:
      '恪守冰山原则与零度冷叙事：叙述者保持冷静客观的旁观距离，不直接解释人物内心悲喜，而通过克制的动作、停顿与物理细节让情绪自然渗透。',
  },
  {
    id: 'nar-limited-pov',
    category: 'narrative',
    title: '紧贴限知视角',
    shortDesc: '严格锁定单一人物感官与认知边界',
    directive:
      '采用紧贴单一人物的限知视角：只描写该角色此刻眼见、耳闻与切身察觉的细节，不越界切换他人心理，也不提前剧透全局因果。',
  },
  {
    id: 'nar-ironic-omniscient',
    category: 'narrative',
    title: '冷隽全知与世情评点',
    shortDesc: '钱锺书/张爱玲式偶露锋芒的冷眼旁白',
    directive:
      '保持微带抽离感的全知叙述视角，在人物自以为是或世情微妙处偶尔落下一句冷隽克制的反讽旁白，点到即止而不说教。',
  },
  {
    id: 'nar-delayed-reveal',
    category: 'narrative',
    title: '延迟揭示与克制悬念',
    shortDesc: '先写异常结果或细节，缓释前因背景',
    directive:
      '善用延迟揭示：先将反常的细节、神情或场景切片推至读者眼前，再通过后续动作与只言片语缓慢补全前因，避免开篇一口气交待背景设定。',
  },
  {
    id: 'nar-cinematic-montage',
    category: 'narrative',
    title: '镜头切片与时空留白',
    shortDesc: '以画面跳切推进叙事，省去平庸过渡句',
    directive:
      '以电影镜头感组织意群：善用场景与动作的直接跳切推进时间，删去“过了一会儿、于是他便走过去”等流水账式过渡说明。',
  },

  // 2. 白描、意象与修辞
  {
    id: 'rhe-baimiao',
    category: 'rhetoric',
    title: '传统白描勾勒',
    shortDesc: '少设色、重线条，靠精准动词与器物造像',
    directive:
      '以中国文学传统白描笔法行文：少用华丽形容词敷粉，专挑最能凸显神韵的一两个具体动作、衣饰或器物细节，寥寥数笔勾出画面骨相。',
  },
  {
    id: 'rhe-objective-correlative',
    category: 'rhetoric',
    title: '客观对应物（借景折射）',
    shortDesc: '以天气、光线、器物微变外化内心波澜',
    directive:
      '运用客观对应物手法：绝不直白宣告“他很压抑/难过”，而借屋檐滴水、茶凉生垢、灯影微晃等具象外物状态，侧面折射人物隐秘心境。',
  },
  {
    id: 'rhe-defamiliarization',
    category: 'rhetoric',
    title: '陌生化通感与奇喻',
    shortDesc: '打破陈词滥调，用出人意料的具象作比',
    directive:
      '修辞追求陌生化与精准通感：严禁使用“像针扎一样”“如坠冰窖”等陈旧比喻，从日常生活器物、质地与声响中提炼新鲜而贴切的具象比拟。',
  },
  {
    id: 'rhe-verb-driven',
    category: 'rhetoric',
    title: '强动词驱动',
    shortDesc: '用精准单/双音动词替代“副词 + 弱动词”',
    directive:
      '坚持动词驱动画面：优先选用自带力度与姿态的精准动词（如“攥、搁、瞥、倾、漫、抵”），直接替代“轻轻地拿、缓缓地看、慢慢地走”式副词弱动词组合。',
  },
  {
    id: 'rhe-understatement',
    category: 'rhetoric',
    title: '轻描淡写与反差张力',
    shortDesc: '大事轻写、惨事冷写，以克制放大余震',
    directive:
      '遭遇剧烈冲突、变故或痛楚时采用轻描淡写笔法：越是沉重或荒诞的瞬间，措辞越要平实冷静，通过语气克制与事件本身的落差产生余震。',
  },
  {
    id: 'rhe-repetition-cadence',
    category: 'rhetoric',
    title: '节拍复沓与递进',
    shortDesc: '在情绪蓄势处借短语复沓形成声律惯性',
    directive:
      '在情绪盘旋或氛围压迫处，克制使用短语复沓与结构呼应，以词句回环营造低沉的声律惯性（切忌变成空洞口号式排比）。',
  },

  // 3. 句法与韵律节奏
  {
    id: 'syn-paratactic',
    category: 'syntax',
    title: '汉语意合流水短分句',
    shortDesc: '靠语序与语义自然衔接，少用西洋连词',
    directive:
      '强化汉语传统意合句法：以逗号切分干脆利落的短分句，靠时间先后与逻辑自明自然衔接，大幅减少“因为……所以……虽然……但是……”等硬性连接词。',
  },
  {
    id: 'syn-long-short-contrast',
    category: 'syntax',
    title: '长铺陈配短断言',
    shortDesc: '绵长铺垫后骤落三五字短句，立住句眼',
    directive:
      '注重长短句节奏落差：在数个绵长铺陈分句蓄势之后，骤然收束于三至七字的极短断言句，使关键动作或判断如铁钉落木。',
  },
  {
    id: 'syn-subject-ellipsis',
    category: 'syntax',
    title: '自然承前省主语',
    shortDesc: '避免每句机械重复“他/她/它”',
    directive:
      '遵循地道中文承前省略习惯：同一人物连续动作或观察时，自然省略后续分句的“他/她”主语，杜绝每句开头机械重复人称代词。',
  },
  {
    id: 'syn-postposed-detail',
    category: 'syntax',
    title: '倒装补述与短尾收束',
    shortDesc: '先落主体动作，后用短句补写情状',
    directive:
      '将冗长的前置修饰拆解为后置补述：先把主体和核心动作稳稳写出，再以短分句补充神色、材质或环境余韵，避免头重脚轻。',
  },
  {
    id: 'syn-standalone-beat',
    category: 'syntax',
    title: '关键意象独立成句',
    shortDesc: '将核心物象或瞬间单独句号落脚，制造呼吸感',
    directive:
      '在氛围转折或视线定格处，将最具分量的单一物象、声响或瞬间独立成句乃至独立成段，借标点留白放慢读者阅读呼吸。',
  },

  // 4. 对白与人物声口
  {
    id: 'dia-subtext',
    category: 'dialogue',
    title: '潜台词与答非所问',
    shortDesc: '话不挑明，情绪藏在岔题、停顿与反问里',
    directive:
      '人物对话讲究潜台词与弦外之音：允许角色顾左右而言他、只答半句或借琐事试探，不让角色像说明书一样直白吐露全部动机与情绪。',
  },
  {
    id: 'dia-action-beat',
    category: 'dialogue',
    title: '微动作替代“某某说道”',
    shortDesc: '用端杯、抬眼、熄烟等动作切入台词',
    directive:
      '对话提示语坚持极简白描：尽量删去“他愤怒地说/她温柔地回应”等情绪副词提示语，改用倒茶、拂袖、偏头等微动作自然标明说话人与潜藏心绪。',
  },
  {
    id: 'dia-voice-distinction',
    category: 'dialogue',
    title: '人物声口与阶层分化',
    shortDesc: '依身份阅历区分用词粗细、语速与习惯语',
    directive:
      '鲜明区分不同人物的语言声口：依据年龄、阅历与当下心理位置，在句长、用词雅俗、停顿习惯与语气词上拉开差异，忌全员共用同一副书面腔。',
  },
  {
    id: 'dia-colloquial-cadence',
    category: 'dialogue',
    title: '鲜活口语与自然停顿',
    shortDesc: '贴近真实说话呼吸，拒绝播音腔与译制腔',
    directive:
      '台词符合真实中文口语呼吸：允许自然的省略、重复、语序倒置与克制的语气尾音，严禁写出“哦，我的天哪”“你必须明白”类译制片台词。',
  },

  // 5. 反套路与写作禁忌
  {
    id: 'anti-no-emotion-labels',
    category: 'antiPattern',
    title: '禁止直接贴情绪标签',
    shortDesc: '禁写“心中涌起一阵悲伤/莫名的焦躁”',
    directive:
      '严禁直接替读者贴情绪标签：禁止出现“他感到一阵莫名的悲伤/绝望涌上心头/内心五味杂陈/空气仿佛凝固了”等廉价概括句，一律改写为具体感官或微动作。',
  },
  {
    id: 'anti-no-preachy-ending',
    category: 'antiPattern',
    title: '禁止结尾强行升华说教',
    shortDesc: '严禁末段突然拔高总结人生哲理',
    directive:
      '严禁在段落或文末强行升华主题、抒发鸡汤式感慨或总结人生哲理；收尾应落在具体的画面、动作、余响或克制的留白上。',
  },
  {
    id: 'anti-no-double-adj',
    category: 'antiPattern',
    title: '禁止叠用双形容词修饰',
    shortDesc: '杜绝“苍白而阴郁的”“冰冷而锋利的”',
    directive:
      '严禁在名词前叠用“X而Y的”并列双形容词或连环定语（如“苍白而阴郁的”“沉重而压抑的”“冰冷而绝望的”）；每处修饰最多保留一个精准质感词，或直接改用动词白描。',
  },
  {
    id: 'anti-no-translationese',
    category: 'antiPattern',
    title: '禁止西洋翻译腔长定语',
    shortDesc: '拆解多层“的”字嵌套与“被”字滥用',
    directive:
      '严禁翻译腔句式：拆解超过 10 字的多层“的”字嵌套长定语，克制“被”字句与“进行/做出/给予”等公文虚动词，还原地道简洁的汉语主动语态。',
  },
  {
    id: 'anti-no-ai-cliches',
    category: 'antiPattern',
    title: '封杀 AI 高频套话',
    shortDesc: '禁“一丝/一抹/眸色/喉结滚动/指节发白”等网文 AI 梗',
    directive:
      '严禁使用高频 AI 套词与廉价生理描写套路（如“一丝、一抹、眼底闪过、眸色渐深、喉结滚动、指节发白、彻底、骤然、滚烫、死死、空气中弥漫着”）。',
  },
];

export type SliderGroupKey = 'rhythm' | 'lexicon' | 'punctuation';

export interface DimensionSliderSpec {
  key: BaselineMetricKey;
  group: SliderGroupKey;
  label: string;
  lowHint: string;
  highHint: string;
  min: number;
  max: number;
  step: number;
  isPercentage?: boolean;
  unit: string;
}

export const SLIDER_GROUP_META: Record<
  SliderGroupKey,
  { label: string; description: string }
> = {
  rhythm: {
    label: '句法与叙事节奏',
    description: '控制整句长短、起伏落差、分句呼吸与对话占比',
  },
  lexicon: {
    label: '词汇质感与文白比例',
    description: '调节词汇丰富度、单音节凝练度、四字格与文言色彩',
  },
  punctuation: {
    label: '虚词与标点张力',
    description: '微调“的/了”虚词密度及破折号、省略号、感叹/问号频次',
  },
};

export const DIMENSION_SLIDER_SPECS: DimensionSliderSpec[] = [
  // Rhythm
  {
    key: 'sentenceLenMean',
    group: 'rhythm',
    label: '整句平均字数',
    lowHint: '冷峻短句',
    highHint: '绵长周期句',
    min: 8,
    max: 55,
    step: 0.5,
    unit: '字',
  },
  {
    key: 'clauseLenMean',
    group: 'rhythm',
    label: '意合分句长度',
    lowHint: '短促意合',
    highHint: '舒展长分句',
    min: 4,
    max: 20,
    step: 0.2,
    unit: '字',
  },
  {
    key: 'sentenceLenStd',
    group: 'rhythm',
    label: '句长波动起伏',
    lowHint: '平稳匀称',
    highHint: '长短强落差',
    min: 4,
    max: 35,
    step: 0.5,
    unit: '字',
  },
  {
    key: 'dialogueRatio',
    group: 'rhythm',
    label: '对话篇幅占比',
    lowHint: '叙述主导',
    highHint: '强对话驱动',
    min: 0,
    max: 0.8,
    step: 0.02,
    isPercentage: true,
    unit: '%',
  },

  // Lexicon
  {
    key: 'archaicWordPer1k',
    group: 'lexicon',
    label: '文言成分密度',
    lowHint: '纯粹现代白话',
    highHint: '浓厚文白夹杂',
    min: 0,
    max: 45,
    step: 0.5,
    unit: '/千字',
  },
  {
    key: 'monosyllabicWordRatio',
    group: 'lexicon',
    label: '单音节词比例',
    lowHint: '现代双音书面',
    highHint: '凝练单音古雅',
    min: 0.22,
    max: 0.72,
    step: 0.01,
    isPercentage: true,
    unit: '%',
  },
  {
    key: 'fourCharIdiomPer1k',
    group: 'lexicon',
    label: '四字格密度',
    lowHint: '少用成语',
    highHint: '善用四字短语',
    min: 0,
    max: 25,
    step: 0.5,
    unit: '/千字',
  },
  {
    key: 'mattr',
    group: 'lexicon',
    label: '词汇丰富度 (MATTR)',
    lowHint: '朴素复沓',
    highHint: '精准多样',
    min: 0.55,
    max: 0.88,
    step: 0.005,
    unit: '',
  },

  // Function words & Punctuation
  {
    key: 'dePer1k',
    group: 'punctuation',
    label: '“的”字密度',
    lowHint: '极简白描去修饰',
    highHint: '细腻定语层次',
    min: 5,
    max: 68,
    step: 0.5,
    unit: '/千字',
  },
  {
    key: 'lePer1k',
    group: 'punctuation',
    label: '“了”字密度',
    lowHint: '克制书面衔接',
    highHint: '自然白话流势',
    min: 2,
    max: 45,
    step: 0.5,
    unit: '/千字',
  },
  {
    key: 'dashPer1k',
    group: 'punctuation',
    label: '破折号密度',
    lowHint: '极少使用',
    highHint: '插叙与张力停顿',
    min: 0,
    max: 10,
    step: 0.2,
    unit: '/千字',
  },
  {
    key: 'ellipsisPer1k',
    group: 'punctuation',
    label: '省略号密度',
    lowHint: '清晰利落',
    highHint: '欲言又止留白',
    min: 0,
    max: 12,
    step: 0.2,
    unit: '/千字',
  },
  {
    key: 'exclamationPer1k',
    group: 'punctuation',
    label: '感叹号密度',
    lowHint: '冷静克制',
    highHint: '外放情绪张力',
    min: 0,
    max: 16,
    step: 0.2,
    unit: '/千字',
  },
  {
    key: 'questionPer1k',
    group: 'punctuation',
    label: '问号密度',
    lowHint: '陈述推进',
    highHint: '多设问与反诘',
    min: 0,
    max: 14,
    step: 0.2,
    unit: '/千字',
  },
];

export interface MixerPresetRecipe {
  id: string;
  name: string;
  authorHint: string;
  tagline: string;
  narrativeVoice: string;
  styleSummary: string;
  intensity: StyleIntensity;
  /** Target Z-score offsets applied relative to the active baseline mean/std */
  zOffsets: Partial<Record<BaselineMetricKey, number>>;
  techniqueIds: string[];
  antiAdjectiveGuard: boolean;
  empiricalPosGuard: boolean;
}

export const MIXER_PRESET_RECIPES: MixerPresetRecipe[] = [
  {
    id: 'recipe-cold-baimiao',
    name: '冷峻白描短句风',
    authorHint: '鲁迅 / 海明威式冰山冷叙事',
    tagline: '短句 + 低“的”字 + 冰山零度 + 动词驱动',
    narrativeVoice: '冷静克制的第三人称近距离旁观视角，不替人物抒情，只勾勒可见动作与物象。',
    styleSummary: '句式简劲利落、大幅压低修饰性“的”字与副词，全凭精准动词与客观细节制造冷冽余味。',
    intensity: 'standard',
    zOffsets: {
      sentenceLenMean: -1.6,
      clauseLenMean: -1.5,
      dePer1k: -1.7,
      exclamationPer1k: -1.4,
      monosyllabicWordRatio: 1.2,
      fourCharIdiomPer1k: -1.3,
    },
    techniqueIds: [
      'nar-iceberg',
      'rhe-baimiao',
      'rhe-verb-driven',
      'syn-paratactic',
      'syn-subject-ellipsis',
      'dia-action-beat',
      'anti-no-emotion-labels',
      'anti-no-double-adj',
      'anti-no-ai-cliches',
    ],
    antiAdjectiveGuard: true,
    empiricalPosGuard: true,
  },
  {
    id: 'recipe-republic-refined',
    name: '民国雅致文白风',
    authorHint: '汪曾祺 / 张爱玲 / 民国散文小说气韵',
    tagline: '适度文言单音词 + 意合短分句 + 客观对应物',
    narrativeVoice: '温和从容又带几分世情通透的叙述口吻，闲笔见骨，冷热有度。',
    styleSummary: '文白自然相融，善用凝练单音词与传统意合短句，借日常风物与微末器物折射人情世态。',
    intensity: 'standard',
    zOffsets: {
      clauseLenMean: -1.3,
      archaicWordPer1k: 1.7,
      monosyllabicWordRatio: 1.6,
      dePer1k: -1.4,
      lePer1k: -1.2,
      fourCharIdiomPer1k: 1.3,
    },
    techniqueIds: [
      'nar-ironic-omniscient',
      'rhe-baimiao',
      'rhe-objective-correlative',
      'syn-paratactic',
      'syn-postposed-detail',
      'dia-subtext',
      'anti-no-translationese',
      'anti-no-preachy-ending',
      'anti-no-ai-cliches',
    ],
    antiAdjectiveGuard: true,
    empiricalPosGuard: true,
  },
  {
    id: 'recipe-lyrical-flow',
    name: '绵长感官抒情风',
    authorHint: '长周期句 + 陌生化通感 + 情绪留白',
    tagline: '长短强起伏 + 陌生化意象 + 破折号/省略号呼吸',
    narrativeVoice: '贴身限知视角，细腻捕捉时间流逝、光线气味与记忆折返的隐秘颤动。',
    styleSummary: '以绵长舒展的周期句铺陈感官细部，偶以短句与破折号、省略号截断留白，忌廉价辞藻堆砌。',
    intensity: 'deep',
    zOffsets: {
      sentenceLenMean: 1.6,
      sentenceLenStd: 1.7,
      clauseLenMean: 1.3,
      mattr: 1.5,
      dashPer1k: 1.6,
      ellipsisPer1k: 1.5,
      dialogueRatio: -1.3,
    },
    techniqueIds: [
      'nar-limited-pov',
      'rhe-objective-correlative',
      'rhe-defamiliarization',
      'syn-long-short-contrast',
      'syn-standalone-beat',
      'anti-no-emotion-labels',
      'anti-no-preachy-ending',
      'anti-no-double-adj',
    ],
    antiAdjectiveGuard: true,
    empiricalPosGuard: false,
  },
  {
    id: 'recipe-vivid-dialogue',
    name: '鲜活市井对白风',
    authorHint: '强对话驱动 + 潜台词交锋 + 生活气息',
    tagline: '高对话占比 + 极简提示语 + 人物声口分化',
    narrativeVoice: '轻快灵动的贴地叙事，把舞台让给人物交谈与眉眼动作，绝不代人物说教总结。',
    styleSummary: '对话密集鲜活、声口各异，以微动作替代陈腐提示语，言外有意，充满烟火实感。',
    intensity: 'standard',
    zOffsets: {
      dialogueRatio: 1.8,
      sentenceLenMean: -1.3,
      archaicWordPer1k: -1.4,
      questionPer1k: 1.4,
      lePer1k: 1.2,
    },
    techniqueIds: [
      'nar-cinematic-montage',
      'rhe-verb-driven',
      'syn-paratactic',
      'dia-subtext',
      'dia-action-beat',
      'dia-voice-distinction',
      'dia-colloquial-cadence',
      'anti-no-translationese',
      'anti-no-ai-cliches',
    ],
    antiAdjectiveGuard: true,
    empiricalPosGuard: true,
  },
];
