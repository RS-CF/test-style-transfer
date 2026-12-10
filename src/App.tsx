import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  Database,
  Globe,
  SlidersHorizontal,
} from 'lucide-react';
import {
  DEFAULT_MODEL_SELECTION,
  MODEL_PRESETS,
  RETIRED_MODELS,
  type ActiveModelSelection,
  type ExternalConnectionConfig,
  type ModelProvider,
  type ProviderStatusResponse,
} from './config/models';
import { BaselineConfigModal } from './components/BaselineConfigModal';
import { ModelConnectionModal } from './components/ModelConnectionModal';
import { ProfileLibraryView } from './components/ProfileLibraryView';
import { ProfilerView } from './components/ProfilerView';
import { PromptMixerView } from './components/PromptMixerView';
import { TransferStudioView } from './components/TransferStudioView';
import { getActiveBaselineName } from './services/baselineService';
import {
  connectionToActiveSelection,
  loadExternalConnections,
} from './services/externalConnectionService';
import { fetchProviderStatus } from './services/geminiPipeline';
import {
  deleteProfile,
  getProfiles,
  recalibrateAllProfiles,
  recalibrateProfile,
  saveProfile,
} from './services/storageService';
import type { StyleProfile } from './types/stylometry';

type WorkspaceTab = 'profiler' | 'mixer' | 'studio' | 'library';

const MODEL_STORAGE_KEY = 'mowen_model_selection_v1';
const ACTIVE_PROFILE_KEY = 'mowen_active_profile_id_v1';

function loadSavedModelSelection(
  connections: ExternalConnectionConfig[],
): ActiveModelSelection {
  try {
    const raw = window.localStorage.getItem(MODEL_STORAGE_KEY);
    if (!raw) return DEFAULT_MODEL_SELECTION;
    const parsed = JSON.parse(raw) as Partial<ActiveModelSelection>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_MODEL_SELECTION;

    const provider: ModelProvider = parsed.provider === 'external' ? 'external' : 'builtin';
    const id = typeof parsed.modelId === 'string' ? parsed.modelId.trim() : '';

    if (provider === 'external') {
      if (parsed.connectionId) {
        const matched = connections.find((c) => c.id === parsed.connectionId);
        if (matched) {
          return connectionToActiveSelection(matched);
        }
      }
      return {
        provider: 'external',
        mode: 'custom',
        modelId: id,
        connectionId: parsed.connectionId,
        connectionName: parsed.connectionName,
        externalConfig: parsed.externalConfig,
      };
    }

    if (id && !RETIRED_MODELS.has(id)) {
      return {
        provider: 'builtin',
        mode: parsed.mode === 'pro' || parsed.mode === 'custom' ? parsed.mode : 'fast',
        modelId: id,
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MODEL_SELECTION;
}

function loadInitialActiveProfileId(initialProfiles: StyleProfile[]): string | null {
  try {
    const saved = window.localStorage.getItem(ACTIVE_PROFILE_KEY);
    if (saved && initialProfiles.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // ignore
  }
  return initialProfiles.length > 0 ? initialProfiles[0].id : null;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('profiler');
  const [profiles, setProfiles] = useState<StyleProfile[]>(() => getProfiles());
  const [activeProfileId, setActiveProfileId] = useState<string | null>(() =>
    loadInitialActiveProfileId(getProfiles()),
  );
  const [editingProfile, setEditingProfile] = useState<StyleProfile | null>(null);
  const [mixerProfileToLoad, setMixerProfileToLoad] = useState<StyleProfile | null>(null);
  const [previewProfileName, setPreviewProfileName] = useState<string | null>(null);
  const [baselineModalOpen, setBaselineModalOpen] = useState<boolean>(false);
  const [baselineVersion, setBaselineVersion] = useState<number>(0);

  const [externalConnections, setExternalConnections] = useState<ExternalConnectionConfig[]>(() =>
    loadExternalConnections(),
  );
  const [modelSelection, setModelSelection] = useState<ActiveModelSelection>(() =>
    loadSavedModelSelection(loadExternalConnections()),
  );
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [providerStatus, setProviderStatus] = useState<ProviderStatusResponse | null>(null);

  const activeBaselineName = useMemo(() => {
    void baselineVersion;
    return getActiveBaselineName();
  }, [baselineVersion]);

  const refreshProviderStatus = useCallback(async () => {
    try {
      const status = await fetchProviderStatus();
      setProviderStatus(status);
    } catch {
      // Keep last known status silently on transient errors
    }
  }, []);

  useEffect(() => {
    void refreshProviderStatus();
  }, [refreshProviderStatus]);

  useEffect(() => {
    try {
      window.localStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify(modelSelection));
    } catch {
      // ignore storage errors
    }
  }, [modelSelection]);

  useEffect(() => {
    try {
      if (activeProfileId) {
        window.localStorage.setItem(ACTIVE_PROFILE_KEY, activeProfileId);
      } else {
        window.localStorage.removeItem(ACTIVE_PROFILE_KEY);
      }
    } catch {
      // ignore
    }
  }, [activeProfileId]);

  // Quietly wake up the preview container when opening or returning to the tab
  useEffect(() => {
    let lastPing = 0;
    const warmUp = () => {
      const now = Date.now();
      if (now - lastPing < 30_000) return;
      lastPing = now;
      fetch('/api/health', { cache: 'no-store', credentials: 'same-origin' }).catch(() => {});
    };
    warmUp();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        warmUp();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? null;

  const currentModelShortLabel = (() => {
    if (modelSelection.provider === 'external') {
      const connPrefix = modelSelection.connectionName?.trim() || '外部';
      const extModel =
        modelSelection.modelId.trim() || providerStatus?.external.defaultModel || '默认模型';
      return `${connPrefix} · ${extModel}`;
    }
    const preset = MODEL_PRESETS.find((p) => p.id === modelSelection.modelId);
    if (preset) return preset.shortLabel;
    return modelSelection.modelId;
  })();

  // Global profile CRUD handlers synced across all workspaces
  const handleSaveProfile = (profile: StyleProfile) => {
    const updatedList = saveProfile(profile);
    setProfiles(updatedList);
    if (!activeProfileId) {
      setActiveProfileId(profile.id);
    }
    if (editingProfile?.id === profile.id) {
      setEditingProfile(profile);
    }
  };

  const handleSetActiveAndGoStudio = (profile: StyleProfile) => {
    const updatedList = saveProfile(profile);
    setProfiles(updatedList);
    setActiveProfileId(profile.id);
    setActiveTab('studio');
  };

  const handleSaveAndOpenMixer = (profile: StyleProfile) => {
    const updatedList = saveProfile(profile);
    setProfiles(updatedList);
    setActiveProfileId(profile.id);
    setMixerProfileToLoad(profile);
    setActiveTab('mixer');
  };

  const handleSelectTargetFromLibrary = (id: string) => {
    setActiveProfileId(id);
    setActiveTab('studio');
  };

  const handleImportProfile = (profile: StyleProfile) => {
    const updatedList = saveProfile(profile);
    setProfiles(updatedList);
    if (!activeProfileId) {
      setActiveProfileId(profile.id);
    }
  };

  const handleDeleteProfile = (id: string) => {
    const updatedList = deleteProfile(id);
    setProfiles(updatedList);
    if (activeProfileId === id) {
      setActiveProfileId(updatedList.length > 0 ? updatedList[0].id : null);
    }
    if (editingProfile?.id === id) {
      setEditingProfile(null);
    }
  };

  const handleEditInProfiler = (profile: StyleProfile) => {
    setEditingProfile(profile);
    setActiveTab('profiler');
  };

  const handleOpenInMixer = (profile: StyleProfile) => {
    setMixerProfileToLoad(profile);
    setActiveTab('mixer');
  };

  const handleRecalibrateAllProfiles = (): number => {
    const { profiles: refreshed, updatedCount } = recalibrateAllProfiles();
    setProfiles(refreshed);
    if (editingProfile) {
      const updatedEditing = refreshed.find((p) => p.id === editingProfile.id);
      if (updatedEditing) setEditingProfile(updatedEditing);
    }
    return updatedCount;
  };

  const handleRecalibrateSingleProfile = (id: string) => {
    const refreshed = recalibrateProfile(id);
    setProfiles(refreshed);
    if (editingProfile?.id === id) {
      const updatedEditing = refreshed.find((p) => p.id === id);
      if (updatedEditing) setEditingProfile(updatedEditing);
    }
  };

  const handleBaselineChanged = (syncLibrary: boolean) => {
    setBaselineVersion((v) => v + 1);
    if (syncLibrary) {
      handleRecalibrateAllProfiles();
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F6F2] text-[#1C1917] flex flex-col">
      {/* Top Editorial Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 bg-[#F8F6F2]/95 backdrop-blur-sm border-b border-[#E6E2DC]">
        <div className="max-w-[1440px] mx-auto px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('profiler')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="w-6 h-6 rounded-[4px] bg-[#B42318] text-[#F8F6F2] font-serif font-bold text-xs flex items-center justify-center">
              墨
            </span>
            <span className="font-serif font-semibold text-base tracking-tight text-[#1C1917]">
              墨纹
            </span>
          </button>

          {/* Zone 2: 4-Step Linear Creative Workflow Navigation */}
          <nav
            aria-label="主工作区导航"
            className="flex items-center gap-7 h-full overflow-x-auto"
          >
            <NavTabButton
              active={activeTab === 'profiler'}
              step="01"
              label="文风提炼"
              onClick={() => setActiveTab('profiler')}
            />
            <NavTabButton
              active={activeTab === 'mixer'}
              step="02"
              label="文风调音"
              onClick={() => setActiveTab('mixer')}
            />
            <NavTabButton
              active={activeTab === 'studio'}
              step="03"
              label="章节仿写"
              onClick={() => setActiveTab('studio')}
            />
            <NavTabButton
              active={activeTab === 'library'}
              step="04"
              label={`资产库 (${profiles.length})`}
              onClick={() => setActiveTab('library')}
            />
          </nav>

          {/* Zone 3: Single Primary Global Model Connection Trigger */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setModelModalOpen(true)}
              className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium bg-white border rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                modelSelection.provider === 'external'
                  ? 'text-[#1E3A5F] border-[#1E3A5F]/40 hover:border-[#1E3A5F]'
                  : 'text-[#1C1917] border-[#E6E2DC] hover:border-[#D6D1C9]'
              }`}
              aria-haspopup="dialog"
            >
              {modelSelection.provider === 'external' ? (
                <Globe className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" />
              ) : (
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#1E3A5F] shrink-0" />
              )}
              <span className="max-w-[180px] truncate">{currentModelShortLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
            </button>
          </div>
        </div>
      </header>

      {/* Unified Non-Sticky Studio Context Strip (Active Standard Style + Global Baseline) */}
      <div className="border-b border-[#E6E2DC] bg-white/70">
        <div className="max-w-[1440px] mx-auto px-6 py-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="text-[#78716C] shrink-0">当前标准文风</span>
            {profiles.length > 0 ? (
              <select
                aria-label="切换当前标准文风"
                value={activeProfile?.id ?? ''}
                onChange={(e) => setActiveProfileId(e.target.value)}
                className="px-2.5 py-1 text-xs font-medium text-[#1C1917] bg-[#F8F6F2] border border-[#E6E2DC] rounded-md focus:outline-none focus:border-[#B42318] max-w-[240px] cursor-pointer"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-[#57534E] font-medium">
                {previewProfileName ? `${previewProfileName}（未保存）` : '尚未保存文风资产'}
              </span>
            )}
            {activeProfile && activeTab !== 'mixer' && (
              <button
                type="button"
                onClick={() => handleOpenInMixer(activeProfile)}
                className="text-[#57534E] hover:text-[#1C1917] transition-colors cursor-pointer whitespace-nowrap"
              >
                调音微调
              </button>
            )}
            {activeProfile && activeTab !== 'studio' && (
              <>
                <span aria-hidden="true" className="text-[#D6D1C9]">
                  ·
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('studio')}
                  className="text-[#B42318] hover:underline font-medium cursor-pointer whitespace-nowrap"
                >
                  用它去仿写
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[#57534E]">
            <span className="truncate max-w-[220px]">
              对比基准：<strong className="font-medium text-[#1C1917]">{activeBaselineName}</strong>
            </span>
            <button
              type="button"
              onClick={() => setBaselineModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#1E3A5F] bg-[#F8F6F2] hover:bg-[#F3EFE9] border border-[#E6E2DC] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5" />
              基准与词表校准
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <main className="flex-1">
        {activeTab === 'profiler' && (
          <ProfilerView
            modelSelection={modelSelection}
            editingProfile={editingProfile}
            baselineVersion={baselineVersion}
            onOpenBaselineModal={() => setBaselineModalOpen(true)}
            onClearEditingProfile={() => setEditingProfile(null)}
            onSaveProfile={handleSaveProfile}
            onSaveAndOpenMixer={handleSaveAndOpenMixer}
            onSetActiveAndGoStudio={handleSetActiveAndGoStudio}
            onLocalProfilePreview={(name) => setPreviewProfileName(name)}
          />
        )}

        {activeTab === 'mixer' && (
          <PromptMixerView
            profiles={profiles}
            initialProfileToLoad={mixerProfileToLoad}
            baselineVersion={baselineVersion}
            onClearInitialProfile={() => setMixerProfileToLoad(null)}
            onSaveProfile={handleSaveProfile}
            onSaveAndGoStudio={handleSetActiveAndGoStudio}
            onOpenBaselineModal={() => setBaselineModalOpen(true)}
          />
        )}

        {activeTab === 'studio' && (
          <TransferStudioView
            profiles={profiles}
            activeProfileId={activeProfileId}
            baselineVersion={baselineVersion}
            onSelectProfile={(id) => setActiveProfileId(id)}
            onRecalibrateProfile={handleRecalibrateSingleProfile}
            onEditProfile={handleEditInProfiler}
            onOpenBaselineModal={() => setBaselineModalOpen(true)}
            modelSelection={modelSelection}
            onGoProfiler={() => setActiveTab('profiler')}
            onGoLibrary={() => setActiveTab('library')}
          />
        )}

        {activeTab === 'library' && (
          <ProfileLibraryView
            profiles={profiles}
            activeProfileId={activeProfileId}
            baselineVersion={baselineVersion}
            onSelectTarget={handleSelectTargetFromLibrary}
            onEditInProfiler={handleEditInProfiler}
            onOpenInMixer={handleOpenInMixer}
            onImportProfile={handleImportProfile}
            onDeleteProfile={handleDeleteProfile}
            onRecalibrateAllProfiles={handleRecalibrateAllProfiles}
            onRecalibrateProfile={handleRecalibrateSingleProfile}
            onGoProfiler={() => setActiveTab('profiler')}
            onGoMixer={() => setActiveTab('mixer')}
            onOpenBaselineModal={() => setBaselineModalOpen(true)}
          />
        )}
      </main>

      <BaselineConfigModal
        isOpen={baselineModalOpen}
        savedProfileCount={profiles.length}
        onClose={() => setBaselineModalOpen(false)}
        onBaselineChanged={handleBaselineChanged}
      />

      <ModelConnectionModal
        isOpen={modelModalOpen}
        modelSelection={modelSelection}
        connections={externalConnections}
        providerStatus={providerStatus}
        onClose={() => setModelModalOpen(false)}
        onSelectModel={(selection) => setModelSelection(selection)}
        onConnectionsChange={(nextList) => setExternalConnections(nextList)}
        onRefreshProviderStatus={refreshProviderStatus}
      />
    </div>
  );
}

interface NavTabButtonProps {
  active: boolean;
  step: string;
  label: string;
  onClick: () => void;
}

const NavTabButton: React.FC<NavTabButtonProps> = ({ active, step, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`relative h-full inline-flex items-center gap-1.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
      active ? 'text-[#1C1917]' : 'text-[#78716C] hover:text-[#1C1917]'
    }`}
  >
    <span
      className={`text-[11px] font-mono tabular-figure ${
        active ? 'text-[#B42318]' : 'text-[#A8A29E]'
      }`}
    >
      {step}
    </span>
    <span>{label}</span>
    {active && (
      <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#B42318]" aria-hidden="true" />
    )}
  </button>
);
