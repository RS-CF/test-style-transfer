import type {
  ActiveModelSelection,
  ExternalConnectionConfig,
  ExternalServiceType,
  OpenAiApiMode,
} from '../config/models';

const CONNECTIONS_STORAGE_KEY = 'mowen_external_connections_v1';

function generateConnectionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `conn_${crypto.randomUUID().slice(0, 10)}`;
  }
  return `conn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function sanitizeServiceType(raw: unknown): ExternalServiceType {
  return raw === 'server_env' ? 'server_env' : 'openai_compatible';
}

function sanitizeApiMode(raw: unknown): OpenAiApiMode {
  return raw === 'completions' ? 'completions' : 'chat_completions';
}

function normalizeConnection(raw: unknown): ExternalConnectionConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : generateConnectionId();
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const serviceType = sanitizeServiceType(obj.serviceType);
  const apiMode = sanitizeApiMode(obj.apiMode);
  const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : '';
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey : '';
  const modelId = typeof obj.modelId === 'string' ? obj.modelId.trim() : '';
  const cachedModels = Array.isArray(obj.cachedModels)
    ? obj.cachedModels.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
    : [];
  const updatedAt =
    typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : new Date().toISOString();

  return {
    id,
    name: name || '未命名连接',
    serviceType,
    apiMode,
    baseUrl,
    apiKey,
    modelId,
    cachedModels,
    updatedAt,
  };
}

export function loadExternalConnections(): ExternalConnectionConfig[] {
  try {
    const raw = window.localStorage.getItem(CONNECTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeConnection)
      .filter((item): item is ExternalConnectionConfig => item !== null);
  } catch {
    return [];
  }
}

function persistConnections(list: ExternalConnectionConfig[]): void {
  try {
    window.localStorage.setItem(CONNECTIONS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function saveExternalConnection(
  input: Omit<ExternalConnectionConfig, 'id' | 'updatedAt'> & { id?: string },
): { saved: ExternalConnectionConfig; list: ExternalConnectionConfig[] } {
  const existing = loadExternalConnections();
  const now = new Date().toISOString();
  const id = input.id?.trim() || generateConnectionId();

  const saved: ExternalConnectionConfig = {
    id,
    name: input.name.trim() || '未命名外部连接',
    serviceType: sanitizeServiceType(input.serviceType),
    apiMode: sanitizeApiMode(input.apiMode),
    baseUrl: input.baseUrl.trim(),
    apiKey: input.apiKey.trim(),
    modelId: input.modelId.trim(),
    cachedModels: Array.from(
      new Set((input.cachedModels ?? []).map((m) => m.trim()).filter(Boolean)),
    ),
    updatedAt: now,
  };

  const idx = existing.findIndex((c) => c.id === id);
  const next =
    idx >= 0
      ? existing.map((c, i) => (i === idx ? saved : c))
      : [saved, ...existing];

  persistConnections(next);
  return { saved, list: next };
}

export function deleteExternalConnection(id: string): ExternalConnectionConfig[] {
  const existing = loadExternalConnections();
  const next = existing.filter((c) => c.id !== id);
  persistConnections(next);
  return next;
}

export function createBlankConnection(): Omit<ExternalConnectionConfig, 'id' | 'updatedAt'> {
  return {
    name: '',
    serviceType: 'openai_compatible',
    apiMode: 'chat_completions',
    baseUrl: '',
    apiKey: '',
    modelId: '',
    cachedModels: [],
  };
}

export function connectionToActiveSelection(
  conn: ExternalConnectionConfig,
): ActiveModelSelection {
  return {
    provider: 'external',
    mode: 'custom',
    modelId: conn.modelId.trim(),
    connectionId: conn.id,
    connectionName: conn.name.trim() || '外部连接',
    externalConfig: {
      serviceType: conn.serviceType,
      apiMode: conn.apiMode,
      baseUrl: conn.serviceType === 'openai_compatible' ? conn.baseUrl.trim() : undefined,
      apiKey: conn.serviceType === 'openai_compatible' ? conn.apiKey.trim() : undefined,
    },
  };
}
