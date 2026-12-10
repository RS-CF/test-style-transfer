export const FAST_MODEL = 'gemini-3.1-flash-lite';
export const PRO_MODEL = 'gemini-4-hydrogen';

export const RETIRED_MODELS = new Set([
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
]);

export type ModelProvider = 'builtin' | 'external';

export type ModelMode = 'fast' | 'pro' | 'custom';

export type ExternalServiceType = 'openai_compatible' | 'server_env';

export type OpenAiApiMode = 'chat_completions' | 'completions';

export interface ExternalConnectionConfig {
  id: string;
  name: string;
  serviceType: ExternalServiceType;
  apiMode: OpenAiApiMode;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  cachedModels: string[];
  updatedAt: string;
}

export interface ExternalRequestConfig {
  serviceType: ExternalServiceType;
  apiMode: OpenAiApiMode;
  baseUrl?: string;
  apiKey?: string;
}

export interface ModelPreset {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  mode: Exclude<ModelMode, 'custom'>;
}

export const MODEL_PRESETS: ModelPreset[] = [
  {
    id: FAST_MODEL,
    label: 'Flash Lite 极速模式',
    shortLabel: 'Flash Lite',
    description: '高额度高并发（gemini-3.1-flash-lite），适合 Map 批量提炼与日常编译',
    mode: 'fast',
  },
  {
    id: PRO_MODEL,
    label: 'Hydrogen 精写模式',
    shortLabel: 'Hydrogen',
    description: '高阶文学推理（gemini-4-hydrogen），用于 Reduce 全局法则合成与精细改写',
    mode: 'pro',
  },
];

export interface ActiveModelSelection {
  provider: ModelProvider;
  mode: ModelMode;
  modelId: string;
  connectionId?: string;
  connectionName?: string;
  externalConfig?: ExternalRequestConfig;
}

export interface ProviderStatusResponse {
  builtinGemini: {
    configured: boolean;
  };
  external: {
    configured: boolean;
    baseUrlHost: string | null;
    defaultModel: string | null;
    configError?: string;
  };
}

export const DEFAULT_MODEL_SELECTION: ActiveModelSelection = {
  provider: 'builtin',
  mode: 'fast',
  modelId: FAST_MODEL,
};
