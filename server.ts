import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import {
  FAST_MODEL,
  PRO_MODEL,
  type ExternalRequestConfig,
  type ModelProvider,
  type OpenAiApiMode,
} from './src/config/models.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const MODEL_ID_REGEX = /^[a-zA-Z0-9._:/@+()-]{1,160}$/;

function parseProvider(raw: unknown): ModelProvider {
  return raw === 'external' ? 'external' : 'builtin';
}

function parseApiMode(raw: unknown): OpenAiApiMode {
  return raw === 'completions' ? 'completions' : 'chat_completions';
}

function parseExternalConfig(raw: unknown): ExternalRequestConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const serviceType = obj.serviceType === 'server_env' ? 'server_env' : 'openai_compatible';
  const apiMode = parseApiMode(obj.apiMode);
  const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : undefined;
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : undefined;
  return { serviceType, apiMode, baseUrl, apiKey };
}

function sanitizeModelId(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !MODEL_ID_REGEX.test(trimmed)) return fallback;
  return trimmed;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipType = net.isIP(host);
  if (ipType === 4) {
    const parts = host.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (ipType === 6) {
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) return true;
    if (host.startsWith('::ffff:')) {
      return isPrivateOrBlockedHost(host.slice('::ffff:'.length));
    }
    return false;
  }

  return false;
}

interface ParsedExternalBaseUrl {
  origin: string;
  basePath: string;
  host: string;
}

function parseExternalBaseUrlSyntax(
  rawBaseUrl: string,
): { ok: true; value: ParsedExternalBaseUrl } | { ok: false; error: string } {
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) {
    return { ok: false, error: '请填写有效的接口地址（例如 https://api.openai.com/v1）。' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: '接口地址格式无效，请输入完整的 https:// 地址。' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: '为保障 API Key 传输安全，外部接口地址仅支持 https:// 协议。' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: '接口地址中不能包含嵌入式账号密码。' };
  }

  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { ok: false, error: '不允许将外部接口指向本机、内网或云元数据地址。' };
  }

  const strippedPath = parsed.pathname
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/completions$/i, '')
    .replace(/\/models$/i, '');

  return {
    ok: true,
    value: {
      origin: parsed.origin,
      basePath: strippedPath,
      host: parsed.hostname,
    },
  };
}

async function validateExternalBaseUrlSafe(
  rawBaseUrl: string,
): Promise<{ ok: true; value: ParsedExternalBaseUrl } | { ok: false; error: string }> {
  const syntax = parseExternalBaseUrlSyntax(rawBaseUrl);
  if (!syntax.ok) return syntax;

  const { host } = syntax.value;
  if (net.isIP(host) === 0) {
    try {
      const records = await dns.lookup(host, { all: true });
      if (!records || records.length === 0) {
        return { ok: false, error: `无法解析外部接口域名：${host}` };
      }
      for (const rec of records) {
        if (isPrivateOrBlockedHost(rec.address)) {
          return {
            ok: false,
            error: '安全校验未通过：目标域名解析到了受限的本机或内网 IP 地址。',
          };
        }
      }
    } catch {
      return { ok: false, error: `域名解析失败，请检查接口地址是否正确：${host}` };
    }
  }

  return syntax;
}

function buildOpenAiEndpoints(
  parsed: ParsedExternalBaseUrl,
  kind: 'chat_completions' | 'completions' | 'models',
): string[] {
  const suffix =
    kind === 'models'
      ? '/models'
      : kind === 'completions'
        ? '/completions'
        : '/chat/completions';

  if (!parsed.basePath) {
    return [`${parsed.origin}/v1${suffix}`, `${parsed.origin}${suffix}`];
  }

  const primary = `${parsed.origin}${parsed.basePath}${suffix}`;
  if (kind === 'models' && !parsed.basePath.endsWith('/v1')) {
    return [primary, `${parsed.origin}${parsed.basePath}/v1${suffix}`];
  }
  return [primary];
}

function resolveEnvExternalProviderStatus(): {
  configured: boolean;
  baseUrl: string | null;
  baseUrlHost: string | null;
  apiKey: string | null;
  defaultModel: string | null;
  configError?: string;
} {
  const rawBaseUrl = (process.env.EXTERNAL_LLM_BASE_URL ?? '').trim();
  const apiKey = (process.env.EXTERNAL_LLM_API_KEY ?? '').trim();
  const defaultModel = sanitizeModelId(process.env.EXTERNAL_LLM_MODEL, '') || null;

  if (!rawBaseUrl && !apiKey) {
    return {
      configured: false,
      baseUrl: null,
      baseUrlHost: null,
      apiKey: null,
      defaultModel,
    };
  }

  if (!rawBaseUrl || !apiKey) {
    return {
      configured: false,
      baseUrl: null,
      baseUrlHost: null,
      apiKey: null,
      defaultModel,
      configError: '需同时配置 EXTERNAL_LLM_BASE_URL 与 EXTERNAL_LLM_API_KEY 两个服务端环境变量。',
    };
  }

  const syntax = parseExternalBaseUrlSyntax(rawBaseUrl);
  if (!syntax.ok) {
    return {
      configured: false,
      baseUrl: null,
      baseUrlHost: null,
      apiKey: null,
      defaultModel,
      configError: syntax.error,
    };
  }

  return {
    configured: true,
    baseUrl: rawBaseUrl,
    baseUrlHost: syntax.value.host,
    apiKey,
    defaultModel,
  };
}

async function resolveEffectiveExternalCredentials(
  override?: ExternalRequestConfig,
): Promise<{
  parsedUrl: ParsedExternalBaseUrl;
  apiKey: string;
  apiMode: OpenAiApiMode;
  defaultModel: string | null;
}> {
  const useEnv =
    !override ||
    override.serviceType === 'server_env' ||
    (!override.baseUrl && !override.apiKey);

  if (useEnv) {
    const envCfg = resolveEnvExternalProviderStatus();
    if (!envCfg.configured || !envCfg.baseUrl || !envCfg.apiKey) {
      throw new Error(
        envCfg.configError ||
          '未配置外部模型连接。请在右上角模型配置中填写接口地址与 API Key，或在服务端 Secrets 配置 EXTERNAL_LLM_BASE_URL 与 EXTERNAL_LLM_API_KEY。',
      );
    }
    const verified = await validateExternalBaseUrlSafe(envCfg.baseUrl);
    if (!verified.ok) {
      throw new Error(verified.error);
    }
    return {
      parsedUrl: verified.value,
      apiKey: envCfg.apiKey,
      apiMode: override?.apiMode ?? 'chat_completions',
      defaultModel: envCfg.defaultModel,
    };
  }

  const rawBaseUrl = (override.baseUrl ?? '').trim();
  const apiKey = (override.apiKey ?? '').trim();
  if (!rawBaseUrl) {
    throw new Error('请先填写外部模型的接口地址（例如 https://.../v1）。');
  }
  if (!apiKey) {
    throw new Error('请先填写外部模型的 API Key。');
  }

  const verified = await validateExternalBaseUrlSafe(rawBaseUrl);
  if (!verified.ok) {
    throw new Error(verified.error);
  }

  return {
    parsedUrl: verified.value,
    apiKey,
    apiMode: override.apiMode ?? 'chat_completions',
    defaultModel: null,
  };
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('服务端未检测到 GEMINI_API_KEY，请在 Settings > Secrets 面板配置 API 密钥。');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatProviderError(
  err: unknown,
  provider: ModelProvider,
  secretToScrub?: string,
): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  let safeMessage = rawMessage
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, 'AIza[REDACTED]');

  if (secretToScrub && secretToScrub.length >= 6) {
    safeMessage = safeMessage.split(secretToScrub).join('[REDACTED]');
  }

  const statusMatch = safeMessage.match(/\b(400|401|402|403|404|429|500|502|503|504)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : 500;

  if (provider === 'external') {
    if (status === 401 || status === 403) {
      return {
        status,
        message: '外部模型接口鉴权失败（401/403），请检查 API Key 是否正确及是否有权调用该模型。',
      };
    }
    if (status === 402) {
      return {
        status: 402,
        message: '外部模型账户余额不足（402），请检查对应服务商或中转站余额后重试。',
      };
    }
    if (status === 404) {
      return {
        status: 404,
        message: '外部接口路径或模型 ID 不存在（404），请检查接口地址（是否含 /v1）与所选模型名称。',
      };
    }
    if (status === 429) {
      return {
        status: 429,
        message: '外部模型接口触发限流（429），请稍后重试或切换自带 Gemini 模式。',
      };
    }
    return {
      status: status >= 400 && status < 600 ? status : 502,
      message: `外部模型调用失败：${safeMessage.slice(0, 260)}`,
    };
  }

  if (status === 403 || safeMessage.includes('PERMISSION_DENIED') || safeMessage.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API 密钥无效或权限不足，请在 Settings > Secrets 面板检查配置。',
    };
  }
  if (status === 429 || safeMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        '当前自带模型配额已达上限（429）。可点击顶栏切换为「Flash Lite」或切换至外部模型接口。',
    };
  }
  if (status === 404 || safeMessage.includes('NOT_FOUND')) {
    return {
      status: 404,
      message:
        '所选模型已下线或名称无效（404）。请在顶栏切换为「gemini-3.1-flash-lite」或「gemini-4-hydrogen」。',
    };
  }
  if (
    status === 503 ||
    safeMessage.includes('UNAVAILABLE') ||
    safeMessage.includes('high demand') ||
    safeMessage.includes('overloaded')
  ) {
    return {
      status: 503,
      message:
        '上游 Gemini 模型服务当前处于高负载拥堵状态（503），请稍候 10~30 秒后重试，或切换顶栏模型/外部接口。',
    };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: safeMessage };
}

function parseModelJson<T>(rawText: string | undefined): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new Error('模型返回内容为空，请重试或切换模型。');
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Fallback: extract outermost JSON object if the model added brief preface/suffix text
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1)) as T;
      } catch {
        // fall through
      }
    }
    throw new Error('模型返回格式未能解析为有效 JSON，请稍后重试。');
  }
}

interface UnifiedLlmCallParams {
  provider: ModelProvider;
  modelId: string;
  externalConfig?: ExternalRequestConfig;
  systemInstruction: string;
  userPrompt: string;
  expectJson?: boolean;
  geminiResponseSchema?: unknown;
  jsonSchemaHintForExternal?: string;
  maxOutputTokens?: number;
}

async function fetchExternalModelsList(
  externalConfig?: ExternalRequestConfig,
): Promise<{ models: string[]; endpointUsed: string }> {
  const creds = await resolveEffectiveExternalCredentials(externalConfig);
  const candidateUrls = buildOpenAiEndpoints(creds.parsedUrl, 'models');

  let lastStatus = 502;
  let lastRaw = '';
  let usedUrl = candidateUrls[0];

  for (let i = 0; i < candidateUrls.length; i++) {
    usedUrl = candidateUrls[i];
    const response = await fetch(usedUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
        Accept: 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });

    lastStatus = response.status;
    lastRaw = await response.text();

    if (response.ok) {
      let data: unknown;
      try {
        data = JSON.parse(lastRaw);
      } catch {
        throw new Error('获取模型列表失败：接口返回了非 JSON 格式响应。');
      }

      const rawItems = Array.isArray(data)
        ? data
        : Array.isArray((data as { data?: unknown[] })?.data)
          ? (data as { data: unknown[] }).data
          : Array.isArray((data as { models?: unknown[] })?.models)
            ? (data as { models: unknown[] }).models
            : [];

      const modelIds = Array.from(
        new Set(
          rawItems
            .map((item) => {
              if (typeof item === 'string') return item.trim();
              if (item && typeof item === 'object') {
                const obj = item as { id?: unknown; name?: unknown };
                if (typeof obj.id === 'string') return obj.id.trim();
                if (typeof obj.name === 'string') return obj.name.trim().replace(/^models\//, '');
              }
              return '';
            })
            .filter((id) => id.length > 0 && MODEL_ID_REGEX.test(id)),
        ),
      ).sort((a, b) => a.localeCompare(b));

      return { models: modelIds, endpointUsed: usedUrl };
    }

    if (response.status !== 404 || i === candidateUrls.length - 1) {
      break;
    }
  }

  let errMsg = `HTTP ${lastStatus}`;
  try {
    const errJson = JSON.parse(lastRaw) as { error?: { message?: string } | string; message?: string };
    const detail =
      typeof errJson?.error === 'string'
        ? errJson.error
        : errJson?.error?.message || errJson?.message;
    if (detail) errMsg = `HTTP ${lastStatus}: ${detail}`;
  } catch {
    if (lastRaw.trim()) errMsg = `HTTP ${lastStatus}: ${lastRaw.trim().slice(0, 160)}`;
  }
  throw new Error(errMsg);
}

async function callExternalOpenAiCompatible(params: {
  modelId: string;
  externalConfig?: ExternalRequestConfig;
  systemInstruction: string;
  userPrompt: string;
  expectJson?: boolean;
  maxOutputTokens?: number;
}): Promise<{ text: string; modelUsed: string }> {
  const creds = await resolveEffectiveExternalCredentials(params.externalConfig);
  const targetModel = sanitizeModelId(params.modelId, creds.defaultModel || '');
  if (!targetModel) {
    throw new Error('请先获取并选择模型，或手动输入外部模型 ID。');
  }

  const candidateUrls = buildOpenAiEndpoints(creds.parsedUrl, creds.apiMode);

  const makeBody = (includeJsonFormat: boolean) => {
    if (creds.apiMode === 'completions') {
      return {
        model: targetModel,
        prompt: `${params.systemInstruction}\n\n${params.userPrompt}`,
        max_tokens: params.maxOutputTokens ?? 8192,
        stream: false,
      };
    }

    const body: Record<string, unknown> = {
      model: targetModel,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.userPrompt },
      ],
      max_tokens: params.maxOutputTokens ?? 8192,
      stream: false,
    };
    if (includeJsonFormat && params.expectJson) {
      body.response_format = { type: 'json_object' };
    }
    return body;
  };

  const execute = async (url: string, includeJsonFormat: boolean) => {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${creds.apiKey}`,
      },
      body: JSON.stringify(makeBody(includeJsonFormat)),
      redirect: 'error',
      signal: AbortSignal.timeout(180_000),
    });

    const raw = await response.text();
    return { response, raw };
  };

  let response!: globalThis.Response;
  let raw = '';

  for (let i = 0; i < candidateUrls.length; i++) {
    const url = candidateUrls[i];
    ({ response, raw } = await execute(
      url,
      Boolean(params.expectJson && creds.apiMode === 'chat_completions'),
    ));

    // Retry cleanly without response_format if the provider rejects json_object with HTTP 400
    if (
      !response.ok &&
      response.status === 400 &&
      params.expectJson &&
      creds.apiMode === 'chat_completions'
    ) {
      ({ response, raw } = await execute(url, false));
    }

    if (response.ok || response.status !== 404 || i === candidateUrls.length - 1) {
      break;
    }
  }

  if (!response.ok) {
    let errMsg = `HTTP ${response.status}`;
    try {
      const errJson = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
      const detail =
        typeof errJson?.error === 'string'
          ? errJson.error
          : errJson?.error?.message || errJson?.message;
      if (detail) errMsg = `HTTP ${response.status}: ${detail}`;
    } catch {
      if (raw.trim()) errMsg = `HTTP ${response.status}: ${raw.trim().slice(0, 180)}`;
    }
    throw new Error(errMsg);
  }

  let data: {
    choices?: Array<{
      text?: string;
      message?: { content?: string | Array<{ type?: string; text?: string }> };
    }>;
  };
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('外部模型接口返回了无法解析的非 JSON 响应。');
  }

  const firstChoice = data?.choices?.[0];
  const content = firstChoice?.message?.content;
  let text = '';
  if (typeof content === 'string') {
    text = content.trim();
  } else if (Array.isArray(content)) {
    text = content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
  } else if (typeof firstChoice?.text === 'string') {
    text = firstChoice.text.trim();
  }

  if (!text) {
    throw new Error('外部模型返回内容为空，请重试或检查模型配额。');
  }

  return { text, modelUsed: targetModel };
}

async function callUnifiedLlm(
  params: UnifiedLlmCallParams,
): Promise<{ text: string; modelUsed: string }> {
  if (params.provider === 'external') {
    const sys =
      params.expectJson && params.jsonSchemaHintForExternal
        ? `${params.systemInstruction}\n\n【严格 JSON 输出格式要求】你必须只输出一个合法 JSON 对象，不要包含任何 Markdown 说明或额外文字，字段结构必须严格满足：\n${params.jsonSchemaHintForExternal}`
        : params.systemInstruction;

    return callExternalOpenAiCompatible({
      modelId: params.modelId,
      externalConfig: params.externalConfig,
      systemInstruction: sys,
      userPrompt: params.userPrompt,
      expectJson: params.expectJson,
      maxOutputTokens: params.maxOutputTokens,
    });
  }

  const ai = createGeminiClient();
  const targetModel = sanitizeModelId(params.modelId, FAST_MODEL);
  const config: Record<string, unknown> = {
    systemInstruction: params.systemInstruction,
  };
  if (params.maxOutputTokens) {
    config.maxOutputTokens = params.maxOutputTokens;
  }
  if (params.expectJson) {
    config.responseMimeType = 'application/json';
    if (params.geminiResponseSchema) {
      config.responseSchema = params.geminiResponseSchema;
    }
  }

  const response = await ai.models.generateContent({
    model: targetModel,
    contents: params.userPrompt,
    config,
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('模型返回内容为空，请稍后重试。');
  }

  return { text, modelUsed: targetModel };
}

const MAP_CHUNK_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    sceneType: {
      type: Type.STRING,
      enum: ['narration', 'dialogue', 'scenery', 'psychology', 'action'],
      description: '该文本块最核心的文学场景类型（五选一）。',
    },
    rhythmNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2~4 条关于句长节奏、分句停顿、标点呼吸与语速推进的具体观察。',
    },
    imageryNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2~4 条关于意象选取、感官维度（视觉/听觉/触觉/嗅觉）与比喻修辞的观察。',
    },
    lexiconNotes: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2~4 条关于用词雅俗、虚词偏好、文白比例、动词/形容词使用习惯的观察。',
    },
    excerpt: {
      type: Type.STRING,
      description:
        '必须严格一字不差地从输入原文中连续截取的 250~450 字代表性精华片段，严禁改写、删字、润色或拼接。',
    },
    whyRepresentative: {
      type: Type.STRING,
      description: '1~2 句话说明为何该片段最能代表此块语料的文风特征。',
    },
    keywords: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3~6 个提炼该片段场景与笔法核心特征的中文关键词。',
    },
  },
  required: [
    'sceneType',
    'rhythmNotes',
    'imageryNotes',
    'lexiconNotes',
    'excerpt',
    'whyRepresentative',
    'keywords',
  ],
};

const MAP_CHUNK_JSON_HINT = `{
  "sceneType": "narration" | "dialogue" | "scenery" | "psychology" | "action",
  "rhythmNotes": ["2~4条句长与节奏观察"],
  "imageryNotes": ["2~4条意象与感官观察"],
  "lexiconNotes": ["2~4条用词与虚词观察"],
  "excerpt": "严格一字不差从输入原文连续截取的250~450字精华片段",
  "whyRepresentative": "1~2句话说明代表性",
  "keywords": ["3~6个中文关键词"]
}`;

const REDUCE_PROFILE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    styleSummary: {
      type: Type.STRING,
      description: '100~180 字精准凝练的作家整体文风总纲，涵盖美学气质、语体基调与辨识度来源。',
    },
    narrativeVoice: {
      type: Type.STRING,
      description: '叙述视角、叙述距离（冷峻克制/亲切介入/反讽抽离等）及叙事推进口吻的清晰界定。',
    },
    rhythmAndSyntax: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '4~6 条可直接执行的句法与节奏法则（明确句长、意群切分、长短交错与标点呼吸要求）。',
    },
    imageryAndSensory: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3~5 条意象系统、感官描写侧重与比喻/留白修辞法则。',
    },
    lexiconStyle: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '4~6 条用词特征、虚词/文言/单音词/四字格使用比例与动词/形容词控制法则。',
    },
    dialogueStyle: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3~5 条人物对话节奏、口吻特征、对话引导语及潜台词处理规则。',
    },
    antiPatterns: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '4~6 条明确的写作禁忌清单（仿写时绝不可出现的违和词句、腔调或现代网文/翻译腔套话）。',
    },
  },
  required: [
    'styleSummary',
    'narrativeVoice',
    'rhythmAndSyntax',
    'imageryAndSensory',
    'lexiconStyle',
    'dialogueStyle',
    'antiPatterns',
  ],
};

const REDUCE_PROFILE_JSON_HINT = `{
  "styleSummary": "100~180字整体文风总纲",
  "narrativeVoice": "叙事视角与声音口吻",
  "rhythmAndSyntax": ["4~6条句法与节奏法则"],
  "imageryAndSensory": ["3~5条意象与感官法则"],
  "lexiconStyle": ["4~6条用词与虚词法则"],
  "dialogueStyle": ["3~5条对话法则"],
  "antiPatterns": ["4~6条写作禁忌清单"]
}`;

const CRITIQUE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    semanticFidelityScore: {
      type: Type.NUMBER,
      description: '0~100 整数评分：衡量改写稿是否忠实保留源文本的全部事实、人物、动作与逻辑因果（不遗漏、不编造新情节）。',
    },
    fluencyScore: {
      type: Type.NUMBER,
      description: '0~100 整数评分：衡量中文表达的自然流畅度、文学质感及是否摆脱生硬翻译腔或机械拼凑感。',
    },
    violatedAntiPatterns: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '列出改写稿中实际触犯的写作禁忌项（若未触犯任何禁忌，必须返回空数组 []）。',
    },
    actionableFeedback: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2~4 条具体可执行的定向修改建议，指向具体意群、节奏或用词调整方向。',
    },
  },
  required: [
    'semanticFidelityScore',
    'fluencyScore',
    'violatedAntiPatterns',
    'actionableFeedback',
  ],
};

const CRITIQUE_JSON_HINT = `{
  "semanticFidelityScore": 90,
  "fluencyScore": 88,
  "violatedAntiPatterns": [],
  "actionableFeedback": ["2~4条具体可执行的修改建议"]
}`;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Read-only provider configuration status (never exposes secrets)
  app.get('/api/providers', (_req: Request, res: Response) => {
    const ext = resolveEnvExternalProviderStatus();
    res.json({
      data: {
        builtinGemini: {
          configured: Boolean((process.env.GEMINI_API_KEY ?? '').trim()),
        },
        external: {
          configured: ext.configured,
          baseUrlHost: ext.baseUrlHost,
          defaultModel: ext.defaultModel,
          configError: ext.configError,
        },
      },
    });
  });

  // Discover available models from an OpenAI-compatible external endpoint
  app.post('/api/providers/models', async (req: Request, res: Response) => {
    const externalConfig = parseExternalConfig((req.body ?? {}) as unknown);
    try {
      const result = await fetchExternalModelsList(externalConfig);
      res.json({ data: result });
    } catch (err) {
      const { status, message } = formatProviderError(err, 'external', externalConfig?.apiKey);
      res.status(status).json({ error: message });
    }
  });

  // Verify connectivity to an external provider with a minimal probe
  app.post('/api/providers/test', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      modelId?: string;
      externalConfig?: unknown;
      serviceType?: unknown;
      apiMode?: unknown;
      baseUrl?: unknown;
      apiKey?: unknown;
    };
    const externalConfig = parseExternalConfig(body.externalConfig ?? body);
    const startedAt = Date.now();
    try {
      const result = await callExternalOpenAiCompatible({
        modelId: typeof body.modelId === 'string' ? body.modelId : '',
        externalConfig,
        systemInstruction: '你是一个连通性测试助手。',
        userPrompt: '请仅回复 OK 两字。',
        maxOutputTokens: 32,
      });
      res.json({
        data: {
          ok: true,
          modelUsed: result.modelUsed,
          reply: result.text.slice(0, 60),
          latencyMs: Date.now() - startedAt,
        },
      });
    } catch (err) {
      const { status, message } = formatProviderError(err, 'external', externalConfig?.apiKey);
      res.status(status).json({ error: message });
    }
  });

  // Stage 2: Map phase - extract local stylistic notes & verbatim exemplar from one chunk
  app.post('/api/gemini/map-chunk', async (req: Request, res: Response) => {
    const provider = parseProvider((req.body as { provider?: unknown })?.provider);
    const externalConfig = parseExternalConfig((req.body as { externalConfig?: unknown })?.externalConfig);
    try {
      const { chunkText, chunkIndex, totalChunks, modelId } = req.body as {
        chunkText?: string;
        chunkIndex?: number;
        totalChunks?: number;
        modelId?: string;
      };

      if (!chunkText || typeof chunkText !== 'string' || !chunkText.trim()) {
        res.status(400).json({ error: '缺少有效的文本块内容。' });
        return;
      }

      const targetModel = sanitizeModelId(modelId, provider === 'builtin' ? FAST_MODEL : '');

      const systemInstruction = `你是一位严谨的现代中文文学文体学研究员。请对给定的中文文学文本块进行微观文体特征提炼，并严格输出符合 Schema 的 JSON。
关键纪律：
1. 所有分析必须基于文本事实，指出具体可复现的语言规律，避免空泛夸赞（如“文笔优美”“生动形象”）。
2. excerpt 字段必须严格一字不差地从原文中连续截取 250~450 字最具代表性的完整段落或意群片段，绝对禁止改写、删改或重新组织文字。
3. sceneType 必须根据该块（尤其是截取片段）的主导功能从 narration（叙述）、dialogue（对话）、scenery（景物）、psychology（心理）、action（动作）中五选一。`;

      const userPrompt = `请分析以下第 ${(chunkIndex ?? 0) + 1}/${totalChunks ?? 1} 个语料抽样块，并提取文体观察与原文精华片段：\n\n"""\n${chunkText}\n"""`;

      const result = await callUnifiedLlm({
        provider,
        modelId: targetModel,
        externalConfig,
        systemInstruction,
        userPrompt,
        expectJson: true,
        geminiResponseSchema: MAP_CHUNK_SCHEMA,
        jsonSchemaHintForExternal: MAP_CHUNK_JSON_HINT,
        maxOutputTokens: 4096,
      });

      const parsed = parseModelJson<Record<string, unknown>>(result.text);
      res.json({ data: parsed, modelUsed: result.modelUsed, provider });
    } catch (err) {
      const { status, message } = formatProviderError(err, provider, externalConfig?.apiKey);
      res.status(status).json({ error: message });
    }
  });

  // Stage 2: Reduce phase - synthesize global QualitativeRules from Z-scores + Map notes
  app.post('/api/gemini/reduce-profile', async (req: Request, res: Response) => {
    const provider = parseProvider((req.body as { provider?: unknown })?.provider);
    const externalConfig = parseExternalConfig((req.body as { externalConfig?: unknown })?.externalConfig);
    try {
      const { profileName, authorHint, zScoreSummary, mapObservations, useProModel, modelId } =
        req.body as {
          profileName?: string;
          authorHint?: string;
          zScoreSummary?: string;
          mapObservations?: unknown[];
          useProModel?: boolean;
          modelId?: string;
        };

      if (!zScoreSummary || !Array.isArray(mapObservations) || mapObservations.length === 0) {
        res.status(400).json({ error: '缺少定量 Z-score 摘要或 Map 阶段局部观察结果。' });
        return;
      }

      const fallbackModel = provider === 'builtin' ? (useProModel ? PRO_MODEL : FAST_MODEL) : '';
      const targetModel = sanitizeModelId(modelId, fallbackModel);

      const systemInstruction = `你是一位资深中文文学编辑部主编兼计算文体学专家。你的任务是将“本地测算的定量文体指标（Z-score 偏离摘要）”与“多个文本块的微观 Map 观察”综合归纳为一份高度可执行、透明可控的《作家质性写作法则（QualitativeRules）》。
核心原则：
1. 规则必须服务于后续“以意群为颗粒度”的高质量文学仿写：每条规则都要明确写出“该做什么、怎么做到、避免什么”，杜绝空泛的文学评语。
2. 充分对齐定量数据：例如若句长显著偏短或分句紧凑，在 rhythmAndSyntax 中应给出清晰的意群切分与节奏建议；若“的”字或文言成分偏离显著，应在 lexiconStyle 中给出具体用词策略。
3. antiPatterns（写作禁忌清单）必须尖锐、具体，精准列出一旦出现就会破坏该作家文风的典型败笔（例如现代网络流行语、过度抒情排比、机械翻译腔等）。
4. 严格输出符合 JSON Schema 的中文内容。`;

      const promptParts = [
        `【目标文风资产名称】：${profileName || '未命名文风'}`,
        authorHint ? `【作者/出处备注】：${authorHint}` : '',
        `\n【一、本地定量文体学指纹与显著 Z-score 摘要】\n${zScoreSummary}`,
        `\n【二、Map 阶段各抽样块微观观察汇总（共 ${mapObservations.length} 块）】\n${JSON.stringify(
          mapObservations,
          null,
          2,
        )}`,
        `\n请基于以上定量证据与局部观察，合成全局一致的 QualitativeRules。`,
      ]
        .filter(Boolean)
        .join('\n');

      const result = await callUnifiedLlm({
        provider,
        modelId: targetModel,
        externalConfig,
        systemInstruction,
        userPrompt: promptParts,
        expectJson: true,
        geminiResponseSchema: REDUCE_PROFILE_SCHEMA,
        jsonSchemaHintForExternal: REDUCE_PROFILE_JSON_HINT,
        maxOutputTokens: 8192,
      });

      const parsed = parseModelJson<Record<string, unknown>>(result.text);
      res.json({ data: parsed, modelUsed: result.modelUsed, provider });
    } catch (err) {
      const { status, message } = formatProviderError(err, provider, externalConfig?.apiKey);
      res.status(status).json({ error: message });
    }
  });

  // Stage 3: Controlled Style Transfer Generation (supports up to 4,000-5,000+ chars single-pass)
  app.post('/api/gemini/transfer', async (req: Request, res: Response) => {
    const provider = parseProvider((req.body as { provider?: unknown })?.provider);
    const externalConfig = parseExternalConfig((req.body as { externalConfig?: unknown })?.externalConfig);
    try {
      const { systemInstruction, userPrompt, useProModel, modelId } = req.body as {
        systemInstruction?: string;
        userPrompt?: string;
        useProModel?: boolean;
        modelId?: string;
      };

      if (!systemInstruction || !userPrompt) {
        res.status(400).json({ error: '缺少系统提示词或待仿写源文本。' });
        return;
      }

      const fallbackModel = provider === 'builtin' ? (useProModel ? PRO_MODEL : FAST_MODEL) : '';
      const targetModel = sanitizeModelId(modelId, fallbackModel);

      const result = await callUnifiedLlm({
        provider,
        modelId: targetModel,
        externalConfig,
        systemInstruction,
        userPrompt,
        maxOutputTokens: 16384,
      });

      res.json({ data: { outputText: result.text }, modelUsed: result.modelUsed, provider });
    } catch (err) {
      const { status, message } = formatProviderError(err, provider, externalConfig?.apiKey);
      res.status(status).json({ error: message });
    }
  });

  // Stage 3: Critic Semantic Fidelity & Anti-Pattern Evaluation
  app.post('/api/gemini/critique', async (req: Request, res: Response) => {
    const provider = parseProvider((req.body as { provider?: unknown })?.provider);
    const externalConfig = parseExternalConfig((req.body as { externalConfig?: unknown })?.externalConfig);
    try {
      const {
        profileName,
        styleSummary,
        antiPatterns,
        sourceText,
        generatedText,
        metricSummary,
        modelId,
      } = req.body as {
        profileName?: string;
        styleSummary?: string;
        antiPatterns?: string[];
        sourceText?: string;
        generatedText?: string;
        metricSummary?: string;
        modelId?: string;
      };

      if (!sourceText || !generatedText) {
        res.status(400).json({ error: '缺少源文本或改写文本，无法执行评审。' });
        return;
      }

      const targetModel = sanitizeModelId(modelId, provider === 'builtin' ? FAST_MODEL : '');

      const systemInstruction = `你是一位严格客观、对“AI 散文腔/形容词堆砌”零容忍的中文文学审校评审专家（Critic）。你的职责是对“受控仿写稿”进行原意保真度、中文自然度与禁忌项核查，并严格输出符合 Schema 的 JSON。
评审标准：
1. 允许并鼓励以「意群」为单位自由拆合句子、调整语序和替换修辞——不要因为句数与原文不同而扣分！
2. 仅当遗漏重要事实、扭曲人物关系/逻辑因果或凭空编造新情节时，才扣减 semanticFidelityScore。
3. **严查“AI 形容词与副词堆砌”**：华丽辞藻不等于高流畅度！若改写稿为了显文采而在名词前反复叠用空洞形容词（如“苍白而阴郁的”“死寂冰冷的”）、滥用“缓缓地/微微地/轻轻地/深深地/一丝/一抹/仿佛/透着”等 AI 修饰腔、或堆砌目标作家并不使用的浮夸四字修饰语，必须实质性扣减 fluencyScore，将其写入 violatedAntiPatterns，并在 actionableFeedback 中点名要求“砍掉多余形容词，改回动词与名词白描”。
4. 核查改写稿是否真实触犯了提供的 antiPatterns 清单或本地词表超标项；若确实未触犯且文字干净贴合目标文风，violatedAntiPatterns 返回空数组 []。
5. actionableFeedback 必须具体可执行，直接指出哪些意群、哪类冗余修饰或句长节奏需要修订，便于下一轮 Refiner 精准减脂提纯。`;

      const antiList =
        Array.isArray(antiPatterns) && antiPatterns.length > 0
          ? antiPatterns.map((a, i) => `${i + 1}. ${a}`).join('\n')
          : '（无特定禁忌项）';

      const userPrompt = `【目标文风】：${profileName || '未命名文风'}
【文风总纲】：${styleSummary || '无'}
【写作禁忌清单】：
${antiList}
${metricSummary ? `\n【本地文体指标对比参考】：\n${metricSummary}` : ''}

【源文本】：
"""
${sourceText}
"""

【待评审仿写稿】：
"""
${generatedText}
"""

请严格按照 JSON Schema 输出评分、触犯的禁忌项与具体精修建议。`;

      const result = await callUnifiedLlm({
        provider,
        modelId: targetModel,
        externalConfig,
        systemInstruction,
        userPrompt,
        expectJson: true,
        geminiResponseSchema: CRITIQUE_SCHEMA,
        jsonSchemaHintForExternal: CRITIQUE_JSON_HINT,
        maxOutputTokens: 4096,
      });

      const parsed = parseModelJson<Record<string, unknown>>(result.text);
      res.json({ data: parsed, modelUsed: result.modelUsed, provider });
    } catch (err) {
      const { status, message } = formatProviderError(err, provider, externalConfig?.apiKey);
      res.status(status).json({ error: message });
    }
  });

  // Stage 3: Targeted Refiner Pass (AI Critique or Human Revision Feedback, supports 4,000+ chars)
  app.post('/api/gemini/refine', async (req: Request, res: Response) => {
    const provider = parseProvider((req.body as { provider?: unknown })?.provider);
    const externalConfig = parseExternalConfig((req.body as { externalConfig?: unknown })?.externalConfig);
    try {
      const { systemInstruction, userPrompt, useProModel, modelId } = req.body as {
        systemInstruction?: string;
        userPrompt?: string;
        useProModel?: boolean;
        modelId?: string;
      };

      if (!systemInstruction || !userPrompt) {
        res.status(400).json({ error: '缺少精修指令或草稿正文。' });
        return;
      }

      const fallbackModel = provider === 'builtin' ? (useProModel ? PRO_MODEL : FAST_MODEL) : '';
      const targetModel = sanitizeModelId(modelId, fallbackModel);

      const result = await callUnifiedLlm({
        provider,
        modelId: targetModel,
        externalConfig,
        systemInstruction,
        userPrompt,
        maxOutputTokens: 16384,
      });

      res.json({ data: { outputText: result.text }, modelUsed: result.modelUsed, provider });
    } catch (err) {
      const { status, message } = formatProviderError(err, provider, externalConfig?.apiKey);
      res.status(status).json({ error: message });
    }
  });

  // Ensure unmatched /api/* routes never fall through to Vite SPA HTML fallback
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: '未找到对应的服务端接口路径。' });
  });

  // Ensure JSON parse / payload errors on /api/* always return JSON instead of HTML
  app.use(
    '/api',
    (
      err: unknown,
      _req: Request,
      res: Response,
      _next: express.NextFunction,
    ) => {
      const status =
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        typeof (err as { status: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 500;
      const message =
        status === 413
          ? '单次请求文本体积过大（超出 10MB 上限），请精简后重试。'
          : err instanceof Error
            ? err.message
            : '服务端处理请求时发生异常。';
      res.status(status).json({ error: message });
    },
  );

  // Frontend serving: Vite dev middleware in development, static dist in production
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MoWen server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MoWen server:', err);
  process.exit(1);
});
