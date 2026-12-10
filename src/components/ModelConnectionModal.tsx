import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  MODEL_PRESETS,
  type ActiveModelSelection,
  type ExternalConnectionConfig,
  type ExternalRequestConfig,
  type ExternalServiceType,
  type OpenAiApiMode,
  type ProviderStatusResponse,
} from '../config/models';
import {
  connectionToActiveSelection,
  createBlankConnection,
  deleteExternalConnection,
  loadExternalConnections,
  saveExternalConnection,
} from '../services/externalConnectionService';
import { fetchExternalModels, testExternalProvider } from '../services/geminiPipeline';

interface ModelConnectionModalProps {
  isOpen: boolean;
  modelSelection: ActiveModelSelection;
  connections: ExternalConnectionConfig[];
  providerStatus: ProviderStatusResponse | null;
  onClose: () => void;
  onSelectModel: (selection: ActiveModelSelection) => void;
  onConnectionsChange: (nextList: ExternalConnectionConfig[]) => void;
  onRefreshProviderStatus: () => Promise<void>;
}

type LeftSelection =
  | { kind: 'builtin' }
  | { kind: 'external'; id: string | 'new' };

interface ExternalDraft {
  id?: string;
  name: string;
  serviceType: ExternalServiceType;
  apiMode: OpenAiApiMode;
  baseUrl: string;
  apiKey: string;
  modelId: string;
  cachedModels: string[];
}

interface ActionNotice {
  type: 'success' | 'error' | 'info';
  message: string;
}

function toDraft(conn: ExternalConnectionConfig): ExternalDraft {
  return {
    id: conn.id,
    name: conn.name,
    serviceType: conn.serviceType,
    apiMode: conn.apiMode,
    baseUrl: conn.baseUrl,
    apiKey: conn.apiKey,
    modelId: conn.modelId,
    cachedModels: [...conn.cachedModels],
  };
}

export const ModelConnectionModal: React.FC<ModelConnectionModalProps> = ({
  isOpen,
  modelSelection,
  connections,
  providerStatus,
  onClose,
  onSelectModel,
  onConnectionsChange,
  onRefreshProviderStatus,
}) => {
  const [panel, setPanel] = useState<LeftSelection>({ kind: 'builtin' });
  const [draft, setDraft] = useState<ExternalDraft>(() => createBlankConnection());
  const [showApiKey, setShowApiKey] = useState(false);
  const [modelFilter, setModelFilter] = useState('');
  const [customBuiltinDraft, setCustomBuiltinDraft] = useState('');

  const [fetchingModels, setFetchingModels] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  // Initialize modal state whenever opened
  useEffect(() => {
    if (!isOpen) return;
    setNotice(null);
    setShowApiKey(false);
    setModelFilter('');
    setCustomBuiltinDraft(
      modelSelection.provider === 'builtin' && modelSelection.mode === 'custom'
        ? modelSelection.modelId
        : '',
    );

    if (modelSelection.provider === 'external') {
      const matched = connections.find((c) => c.id === modelSelection.connectionId);
      if (matched) {
        setPanel({ kind: 'external', id: matched.id });
        setDraft(toDraft(matched));
      } else if (connections.length > 0) {
        setPanel({ kind: 'external', id: connections[0].id });
        setDraft(toDraft(connections[0]));
      } else {
        setPanel({ kind: 'external', id: 'new' });
        setDraft(createBlankConnection());
      }
    } else {
      setPanel({ kind: 'builtin' });
    }
    void onRefreshProviderStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return draft.cachedModels;
    return draft.cachedModels.filter((id) => id.toLowerCase().includes(q));
  }, [draft.cachedModels, modelFilter]);

  if (!isOpen) return null;

  const buildRequestConfig = (): ExternalRequestConfig => ({
    serviceType: draft.serviceType,
    apiMode: draft.apiMode,
    baseUrl: draft.serviceType === 'openai_compatible' ? draft.baseUrl.trim() : undefined,
    apiKey: draft.serviceType === 'openai_compatible' ? draft.apiKey.trim() : undefined,
  });

  const handleSelectExistingConnection = (conn: ExternalConnectionConfig) => {
    setPanel({ kind: 'external', id: conn.id });
    setDraft(toDraft(conn));
    setShowApiKey(false);
    setModelFilter('');
    setNotice(null);
  };

  const handleStartNewConnection = () => {
    setPanel({ kind: 'external', id: 'new' });
    setDraft(createBlankConnection());
    setShowApiKey(false);
    setModelFilter('');
    setNotice(null);
  };

  const handleFetchModels = async () => {
    if (fetchingModels) return;
    if (draft.serviceType === 'openai_compatible') {
      if (!draft.baseUrl.trim()) {
        setNotice({ type: 'error', message: '请先填写接口地址（例如 https://.../v1）。' });
        return;
      }
      if (!draft.apiKey.trim()) {
        setNotice({ type: 'error', message: '请先填写 API Key。' });
        return;
      }
    }

    setFetchingModels(true);
    setNotice(null);
    try {
      const result = await fetchExternalModels(buildRequestConfig());
      setDraft((prev) => ({
        ...prev,
        cachedModels: result.models,
        modelId: prev.modelId.trim() || result.models[0] || '',
      }));
      if (result.models.length === 0) {
        setNotice({
          type: 'info',
          message: '接口连接成功，但未返回可用模型列表，请在下方手动输入模型 ID。',
        });
      } else {
        setNotice({
          type: 'success',
          message: `已获取 ${result.models.length} 个可用模型，请在下方选择或检索。`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : '获取模型列表失败，请检查地址与密钥。',
      });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleSendTestMessage = async () => {
    if (testingConn) return;
    const effectiveModelId =
      draft.modelId.trim() ||
      (draft.serviceType === 'server_env' ? providerStatus?.external.defaultModel || '' : '');

    if (draft.serviceType === 'openai_compatible') {
      if (!draft.baseUrl.trim() || !draft.apiKey.trim()) {
        setNotice({ type: 'error', message: '请先填写接口地址与 API Key。' });
        return;
      }
    }
    if (!effectiveModelId) {
      setNotice({ type: 'error', message: '请先获取并选择一个模型，或手动输入模型 ID。' });
      return;
    }

    setTestingConn(true);
    setNotice(null);
    try {
      const res = await testExternalProvider({
        modelId: effectiveModelId,
        externalConfig: buildRequestConfig(),
      });
      const latencyText = typeof res.latencyMs === 'number' ? ` · 耗时 ${res.latencyMs}ms` : '';
      setNotice({
        type: 'success',
        message: `测试成功（${res.modelUsed}${latencyText}）回复：${res.reply}`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        message: err instanceof Error ? err.message : '发送测试信息失败，请检查配置。',
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveModel = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = draft.name.trim();
    const effectiveModel =
      draft.modelId.trim() ||
      (draft.serviceType === 'server_env' ? providerStatus?.external.defaultModel || '' : '');

    if (!trimmedName) {
      setNotice({ type: 'error', message: '请填写连接名称（例如 hydrogen、DeepSeek）。' });
      return;
    }
    if (draft.serviceType === 'openai_compatible') {
      if (!draft.baseUrl.trim()) {
        setNotice({ type: 'error', message: '请填写接口地址（需以 https:// 开头）。' });
        return;
      }
      if (!draft.baseUrl.trim().startsWith('https://')) {
        setNotice({ type: 'error', message: '为保障传输安全，接口地址必须以 https:// 开头。' });
        return;
      }
      if (!draft.apiKey.trim()) {
        setNotice({ type: 'error', message: '请填写 API Key。' });
        return;
      }
    } else if (!providerStatus?.external.configured) {
      setNotice({
        type: 'error',
        message: '服务端尚未配置 EXTERNAL_LLM_BASE_URL 与 EXTERNAL_LLM_API_KEY 环境变量。',
      });
      return;
    }

    if (!effectiveModel) {
      setNotice({ type: 'error', message: '请先获取并选择一个模型，或手动输入模型 ID。' });
      return;
    }

    const { saved, list } = saveExternalConnection({
      id: draft.id,
      name: trimmedName,
      serviceType: draft.serviceType,
      apiMode: draft.apiMode,
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim(),
      modelId: effectiveModel,
      cachedModels: draft.cachedModels,
    });

    onConnectionsChange(list);
    setPanel({ kind: 'external', id: saved.id });
    setDraft(toDraft(saved));
    onSelectModel(connectionToActiveSelection(saved));
    setNotice({
      type: 'success',
      message: `已保存「${saved.name}」并切换为当前使用模型（${saved.modelId}）。`,
    });
  };

  const handleDeleteCurrent = () => {
    if (!draft.id) return;
    const deletedId = draft.id;
    const deletedName = draft.name || '该连接';
    const nextList = deleteExternalConnection(deletedId);
    onConnectionsChange(nextList);

    if (modelSelection.provider === 'external' && modelSelection.connectionId === deletedId) {
      onSelectModel({
        provider: 'builtin',
        mode: MODEL_PRESETS[0].mode,
        modelId: MODEL_PRESETS[0].id,
      });
    }

    if (nextList.length > 0) {
      setPanel({ kind: 'external', id: nextList[0].id });
      setDraft(toDraft(nextList[0]));
    } else {
      setPanel({ kind: 'external', id: 'new' });
      setDraft(createBlankConnection());
    }
    setNotice({ type: 'info', message: `已删除连接「${deletedName}」。` });
  };

  const handleReloadConnections = async () => {
    setReloading(true);
    setNotice(null);
    try {
      const freshList = loadExternalConnections();
      onConnectionsChange(freshList);
      await onRefreshProviderStatus();

      if (panel.kind === 'external' && panel.id !== 'new') {
        const matched = freshList.find((c) => c.id === panel.id);
        if (matched) {
          setDraft(toDraft(matched));
        } else if (freshList.length > 0) {
          setPanel({ kind: 'external', id: freshList[0].id });
          setDraft(toDraft(freshList[0]));
        } else {
          setPanel({ kind: 'external', id: 'new' });
          setDraft(createBlankConnection());
        }
      }
      setNotice({ type: 'info', message: `已重新读取连接配置（共 ${freshList.length} 条本地连接）。` });
    } finally {
      setReloading(false);
    }
  };

  const handleApplyCustomBuiltin = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customBuiltinDraft.trim();
    if (!trimmed) return;
    onSelectModel({
      provider: 'builtin',
      mode: 'custom',
      modelId: trimmed,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="model-connection-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl max-h-[90vh] bg-[#F8F6F2] border border-[#E6E2DC] rounded-xl shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-white border-b border-[#E6E2DC] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="model-connection-modal-title"
              className="font-serif text-lg font-semibold text-[#1C1917]"
            >
              模型接口与外部连接管理
            </h2>
            <p className="text-xs text-[#78716C] mt-0.5">
              可随时切换自带 Gemini，或接入自定义 OpenAI 兼容中转与外部模型 Token（均经服务端安全代理转发）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="p-1.5 text-[#78716C] hover:text-[#1C1917] hover:bg-[#F3EFE9] rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body: Left Rail + Right Editor */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Rail */}
          <aside className="w-full md:w-[244px] shrink-0 bg-[#F3EFE9]/60 border-b md:border-b-0 md:border-r border-[#E6E2DC] p-4 overflow-y-auto space-y-5">
            {/* Built-in Gemini Section */}
            <div className="space-y-1.5">
              <div className="px-1.5 text-[11px] font-medium text-[#78716C]">自带模型（AI Studio）</div>
              <button
                type="button"
                onClick={() => {
                  setPanel({ kind: 'builtin' });
                  setNotice(null);
                }}
                className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                  panel.kind === 'builtin'
                    ? 'bg-white border-[#B42318]/40 text-[#1C1917]'
                    : 'bg-transparent border-transparent hover:bg-white/70 text-[#57534E]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-[#B42318]" />
                    自带 Gemini
                  </span>
                  {modelSelection.provider === 'builtin' && (
                    <span className="text-[10.5px] font-medium text-[#B42318]">使用中</span>
                  )}
                </div>
                <p className="text-[11px] text-[#78716C] mt-1 truncate">
                  {modelSelection.provider === 'builtin' ? modelSelection.modelId : 'Flash Lite / Hydrogen'}
                </p>
              </button>
            </div>

            {/* External Connections Section */}
            <div className="space-y-2">
              <div className="px-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#78716C]">
                  外部模型连接 ({connections.length})
                </span>
                <button
                  type="button"
                  onClick={handleStartNewConnection}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E3A5F] hover:underline cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" />
                  新建
                </button>
              </div>

              <div className="space-y-1.5">
                {connections.map((conn) => {
                  const isEditingThis = panel.kind === 'external' && panel.id === conn.id;
                  const isActiveConn =
                    modelSelection.provider === 'external' &&
                    modelSelection.connectionId === conn.id;
                  return (
                    <button
                      key={conn.id}
                      type="button"
                      onClick={() => handleSelectExistingConnection(conn)}
                      className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                        isEditingThis
                          ? 'bg-white border-[#1E3A5F]/45 text-[#1C1917]'
                          : 'bg-transparent border-transparent hover:bg-white/70 text-[#57534E]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold truncate">
                          <Globe className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" />
                          <span className="truncate">{conn.name}</span>
                        </span>
                        {isActiveConn && (
                          <span className="text-[10.5px] font-medium text-[#1E3A5F] shrink-0">
                            使用中
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-[#78716C] mt-1 truncate">
                        {conn.modelId || '未选择模型'}
                      </p>
                    </button>
                  );
                })}

                {connections.length === 0 && (
                  <button
                    type="button"
                    onClick={handleStartNewConnection}
                    className={`w-full text-left px-3 py-3 rounded-lg border border-dashed transition-colors cursor-pointer ${
                      panel.kind === 'external'
                        ? 'bg-white border-[#1E3A5F]/45 text-[#1C1917]'
                        : 'border-[#D6D1C9] text-[#78716C] hover:bg-white/60'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium text-[#1E3A5F]">
                      <Plus className="w-3.5 h-3.5" />
                      添加首个外部连接
                    </div>
                    <p className="text-[11px] text-[#78716C] mt-1 leading-relaxed">
                      支持 NewAPI、DeepSeek、OpenRouter、OpenAI 等兼容接口
                    </p>
                  </button>
                )}
              </div>
            </div>
          </aside>

          {/* Right Main Panel */}
          <div className="flex-1 min-w-0 bg-white p-6 overflow-y-auto">
            {panel.kind === 'builtin' ? (
              <div className="space-y-5 max-w-lg">
                <div>
                  <h3 className="text-sm font-semibold text-[#1C1917]">自带 Gemini 模型</h3>
                  <p className="text-xs text-[#78716C] mt-1 leading-relaxed">
                    直接使用 AI Studio 服务端托管密钥，无需填写外部 Token，开箱即用。
                  </p>
                </div>

                <div className="space-y-2.5">
                  {MODEL_PRESETS.map((preset) => {
                    const isSelected =
                      modelSelection.provider === 'builtin' &&
                      modelSelection.modelId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          onSelectModel({
                            provider: 'builtin',
                            mode: preset.mode,
                            modelId: preset.id,
                          });
                          onClose();
                        }}
                        className={`w-full text-left px-4 py-3 rounded-lg border transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#B42318] bg-[#B42318]/5'
                            : 'border-[#E6E2DC] hover:border-[#D6D1C9] hover:bg-[#F8F6F2]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-[#1C1917]">{preset.label}</span>
                          {isSelected && <Check className="w-4 h-4 text-[#B42318]" />}
                        </div>
                        <p className="text-xs text-[#78716C] mt-1 leading-relaxed">
                          {preset.description}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <form
                  onSubmit={handleApplyCustomBuiltin}
                  className="pt-4 border-t border-[#F3EFE9] space-y-2.5"
                >
                  <label
                    htmlFor="modal-custom-gemini-id"
                    className="block text-xs font-medium text-[#57534E]"
                  >
                    自定义自带 Gemini 模型 ID
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="modal-custom-gemini-id"
                      type="text"
                      value={customBuiltinDraft}
                      onChange={(e) => setCustomBuiltinDraft(e.target.value)}
                      placeholder="例：gemini-3.1-flash-lite"
                      className="flex-1 px-3 py-2 text-xs font-mono bg-[#F8F6F2] border border-[#E6E2DC] rounded-lg text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#B42318]"
                    />
                    <button
                      type="submit"
                      disabled={!customBuiltinDraft.trim()}
                      className="px-4 py-2 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] disabled:bg-[#D6D3D1] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      应用切换
                    </button>
                  </div>
                </form>
              </div>
            ) : (
              <form onSubmit={handleSaveModel} className="space-y-4 max-w-lg">
                {/* 1. Connection Name */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="ext-conn-name"
                    className="block text-xs font-medium text-[#1C1917]"
                  >
                    连接名称
                  </label>
                  <input
                    id="ext-conn-name"
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="例如：hydrogen / NewAPI 中转"
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#D6D1C9] rounded-lg text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1C1917]"
                  />
                </div>

                {/* 2. Service Type */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="ext-service-type"
                    className="block text-xs font-medium text-[#1C1917]"
                  >
                    服务类型
                  </label>
                  <select
                    id="ext-service-type"
                    value={draft.serviceType}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        serviceType: e.target.value as ExternalServiceType,
                      }))
                    }
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#D6D1C9] rounded-lg text-[#1C1917] focus:outline-none focus:border-[#1C1917] cursor-pointer"
                  >
                    <option value="openai_compatible">OpenAI兼容</option>
                    <option value="server_env">服务端环境变量（Secrets / .env）</option>
                  </select>
                </div>

                {/* 3. OpenAI Endpoint Mode */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="ext-api-mode"
                    className="block text-xs font-medium text-[#1C1917]"
                  >
                    OpenAI接口模式
                  </label>
                  <select
                    id="ext-api-mode"
                    value={draft.apiMode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        apiMode: e.target.value as OpenAiApiMode,
                      }))
                    }
                    className="w-full px-3.5 py-2 text-sm bg-white border border-[#D6D1C9] rounded-lg text-[#1C1917] focus:outline-none focus:border-[#1C1917] cursor-pointer"
                  >
                    <option value="chat_completions">聊天补全 /chat/completions</option>
                    <option value="completions">文本补全 /completions</option>
                  </select>
                  <p className="text-[11.5px] text-[#78716C] leading-relaxed">
                    文本补全须使用接受 prompt 的后端；标准对话与文学仿写推荐使用「聊天补全 /chat/completions」。
                  </p>
                </div>

                {draft.serviceType === 'openai_compatible' ? (
                  <>
                    {/* 4. Endpoint Base URL */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="ext-base-url"
                        className="block text-xs font-medium text-[#1C1917]"
                      >
                        接口地址
                      </label>
                      <input
                        id="ext-base-url"
                        type="url"
                        value={draft.baseUrl}
                        onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
                        placeholder="https://newapi.example.com/v1"
                        className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-[#D6D1C9] rounded-lg text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1C1917]"
                      />
                    </div>

                    {/* 5. API Key + Show/Hide Toggle */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="ext-api-key"
                        className="block text-xs font-medium text-[#1C1917]"
                      >
                        API Key
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="ext-api-key"
                          type={showApiKey ? 'text' : 'password'}
                          autoComplete="off"
                          spellCheck={false}
                          value={draft.apiKey}
                          onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                          placeholder="sk-..."
                          className="flex-1 px-3.5 py-2 text-sm font-mono bg-white border border-[#D6D1C9] rounded-lg text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1C1917]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#F8F6F2] border border-[#D6D1C9] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {showApiKey ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5 text-[#78716C]" />
                              隐藏
                            </>
                          ) : (
                            <>
                              <Eye className="w-3.5 h-3.5 text-[#78716C]" />
                              显示
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="p-3.5 bg-[#F8F6F2] border border-[#E6E2DC] rounded-lg text-xs text-[#57534E] space-y-1.5">
                    <div className="flex items-center gap-1.5 font-medium">
                      {providerStatus?.external.configured ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-[#15803D]" />
                          <span className="text-[#15803D]">
                            已检测到服务端配置（{providerStatus.external.baseUrlHost}）
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-4 h-4 text-[#9A3412]" />
                          <span className="text-[#9A3412]">
                            服务端尚未配置 EXTERNAL_LLM_BASE_URL / EXTERNAL_LLM_API_KEY
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-[#78716C] leading-relaxed">
                      此模式直接读取 AI Studio「Settings → Secrets」或本地 `.env` 中的外部接口密钥，网页端不保存任何 Token。
                    </p>
                  </div>
                )}

                {/* 6. Fetch Models List + Model Selector */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleFetchModels()}
                      disabled={fetchingModels}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#F8F6F2] border border-[#D6D1C9] disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${fetchingModels ? 'animate-spin' : ''}`}
                      />
                      {fetchingModels ? '正在获取模型列表…' : '获取模型列表'}
                    </button>
                    {draft.cachedModels.length > 0 && (
                      <span className="text-[11.5px] text-[#78716C] tabular-figure">
                        已拉取 {draft.cachedModels.length} 个模型
                      </span>
                    )}
                  </div>

                  {draft.cachedModels.length > 0 && (
                    <div className="p-3 bg-[#F8F6F2] border border-[#E6E2DC] rounded-lg space-y-2">
                      {draft.cachedModels.length > 10 && (
                        <input
                          type="text"
                          value={modelFilter}
                          onChange={(e) => setModelFilter(e.target.value)}
                          placeholder="输入关键词筛选已拉取的模型…"
                          className="w-full px-3 py-1.5 text-xs bg-white border border-[#E6E2DC] rounded-md text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1E3A5F]"
                        />
                      )}
                      <select
                        aria-label="从已获取列表选择模型"
                        value={
                          draft.cachedModels.includes(draft.modelId) ? draft.modelId : ''
                        }
                        onChange={(e) => {
                          if (e.target.value) {
                            setDraft((prev) => ({ ...prev, modelId: e.target.value }));
                          }
                        }}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#E6E2DC] rounded-md text-[#1C1917] focus:outline-none focus:border-[#1E3A5F] cursor-pointer"
                      >
                        <option value="">-- 从拉取结果中选择模型 ({filteredModels.length}) --</option>
                        {filteredModels.map((id) => (
                          <option key={id} value={id}>
                            {id}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label
                      htmlFor="ext-model-id"
                      className="block text-xs font-medium text-[#57534E]"
                    >
                      当前选用模型 ID（支持直接填写或从上方列表点选）
                    </label>
                    <input
                      id="ext-model-id"
                      type="text"
                      value={draft.modelId}
                      onChange={(e) => setDraft((prev) => ({ ...prev, modelId: e.target.value }))}
                      placeholder={
                        draft.serviceType === 'server_env' && providerStatus?.external.defaultModel
                          ? providerStatus.external.defaultModel
                          : '例：claude-sonnet-4-5 / deepseek-chat / gpt-4o'
                      }
                      className="w-full px-3.5 py-2 text-sm font-mono bg-[#F8F6F2] border border-[#D6D1C9] rounded-lg text-[#1C1917] placeholder:text-[#A8A29E] focus:outline-none focus:border-[#1C1917]"
                    />
                  </div>
                </div>

                {/* Status Notice */}
                {notice && (
                  <div
                    className={`px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed flex items-start gap-2 ${
                      notice.type === 'success'
                        ? 'bg-[#15803D]/5 border-[#15803D]/25 text-[#15803D]'
                        : notice.type === 'error'
                          ? 'bg-[#B42318]/5 border-[#B42318]/25 text-[#B42318]'
                          : 'bg-[#F8F6F2] border-[#E6E2DC] text-[#57534E]'
                    }`}
                  >
                    {notice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span className="break-words">{notice.message}</span>
                  </div>
                )}

                {/* 7. Primary Action Row: Send Test Message + Save Model */}
                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleSendTestMessage()}
                    disabled={testingConn}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#1C1917] bg-white hover:bg-[#F8F6F2] border border-[#D6D1C9] disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {testingConn ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5 text-[#57534E]" />
                    )}
                    发送测试信息
                  </button>

                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-medium text-white bg-[#1C1917] hover:bg-[#292524] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    保存模型
                  </button>
                </div>

                {/* 8. Secondary Action Row: Delete + Reload Connection Config */}
                <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-[#F3EFE9]">
                  <button
                    type="button"
                    onClick={handleDeleteCurrent}
                    disabled={!draft.id}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#B42318] bg-white hover:bg-[#B42318]/5 border border-[#E6E2DC] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleReloadConnections()}
                    disabled={reloading}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#57534E] bg-white hover:bg-[#F8F6F2] border border-[#E6E2DC] disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} />
                    重新读取连接配置
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
