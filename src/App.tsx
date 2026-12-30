import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  AlertCircle,
  Film,
  Sliders,
  FileCode2,
  ArrowRight,
  Columns3,
  PanelRight,
  Save,
  Check,
  Cloud,
  Plus,
  Sparkles,
  Loader2,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  DEFAULT_TRACK_VISIBILITY,
  getAutoSyncSfxForTransition,
  SAMPLE_BRIEFS,
  type AudioMixConfig,
  type BgmTimingConfig,
  type CaptionPosition,
  type ColorFilterConfig,
  type EditingPlan,
  type EditSegment,
  type FootageMediaAsset,
  type FootageTrackMeta,
  type StyleThemePackId,
  type ToggleableTrackKey,
  type TrackVisibilityMap,
  type TransitionType,
  type VideoClip,
  type VideoRotation,
} from './types/editor';
import { StudioSidebar, type InputMode } from './components/StudioSidebar';
import { PreviewMonitor, type SeekRequest } from './components/PreviewMonitor';
import {
  TimelineWorkbench,
  type TimelineSelectionItem,
  type TimelineTrackType,
} from './components/TimelineWorkbench';
import { BRollEditModal } from './components/BRollEditModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { JsonOutputPanel } from './components/JsonOutputPanel';
import { CloudWorkspaceModal } from './components/CloudWorkspaceModal';
import { ProjectsGallery, type CloudGalleryItem } from './components/ProjectsGallery';
import { MarketeamImportBanner } from './components/MarketeamImportBanner';
import { MarketeamQcModal } from './components/MarketeamQcModal';
import { CharacterLibraryModal } from './components/CharacterLibraryModal';
import { AiClipperWorkspace } from './components/AiClipperWorkspace';
import {
  findMatchingCharacterForPlan,
  loadCharacterProfiles,
  saveCharacterProfiles,
  toCharacterAnchorRef,
  type CharacterProfile,
} from './utils/characterLibrary';
import {
  buildInstantPlanFromMarketeam,
  buildStudioFormFieldsFromMarketeam,
  clearMarketeamItemsFromSession,
  isVerticalMarketeamFormat,
  loadMarketeamItemsFromSession,
  MAX_MARKETEAM_JSON_BYTES,
  parseMarketeamDeepLink,
  parseMarketeamQueueJson,
  saveMarketeamItemsToSession,
  type MarketeamQueueItem,
} from './lib/marketeamBridge';
import { auth, googleProvider, testConnection } from './lib/firebase';
import {
  CloudVersionConflictError,
  ensureUserProfile,
  listProjects,
  listUserMemberships,
  loadCloudProject,
  saveCloudProjectUpdate,
  type ActiveCloudRef,
  type CloudProjectLoaded,
  type CloudProjectSnapshot,
} from './services/cloudWorkspaceService';
import {
  applyStylePresetToPlan,
  applyStyleThemePackToPlan,
  clampTrackTiming,
  computePlanTotalDuration,
  freezeSubTrackGlobalTiming,
  getDefaultFootageLayerName,
  getEffectiveFootageLayers,
  getEffectiveVideoClips,
  normalizeTrackTiming,
  recalculateSegmentTimeline,
  resolveGlobalTrackRange,
  serializePureJson,
  validateEditingPlan,
} from './utils/formatters';
import { generateSrtContent, type BRollAsset } from './utils/videoRenderer';
import {
  buildMasterNarrationScript,
  computeProportionalSegmentDurations,
  concatAudioBlobsToWav,
  DEFAULT_NARRATOR_PROVIDER_ID,
  DEFAULT_NARRATOR_VOICE_ID,
  fetchNarratorProviderStatus,
  getDefaultVoiceForProvider,
  hashNarrationText,
  MASTER_NARRATOR_SEGMENT_ID,
  resolveVoiceForProvider,
  splitTextForMasterTts,
  stitchNarratorClipsToWav,
  synthesizeNarratorSegment,
  synthesizeNarratorSegmentResilient,
  type NarratorClip,
  type NarratorProviderId,
  type NarratorProviderStatusMap,
  type NarratorVoiceId,
} from './utils/narratorAudio';
import {
  computeSegmentDurationsFromWordTimings,
  shiftWordTimings,
  type WordTiming,
} from './utils/wordTimingAlign';
import { extractCompactSpeechAudio } from './utils/audioExtractor';
import { createManualEditingPlan } from './utils/manualStarterPlan';
import { playbackBus } from './utils/playbackBus';
import {
  generateFcpxml,
  generateMarkerJson,
  generatePremiereXml,
} from './utils/projectExporter';
import {
  deleteMediaFile,
  deleteProjectNarratorClipsFromDb,
  getAllProjectMediaSizes,
  getProjectMediaSizeBytes,
  loadMediaFile,
  loadProjectBrollFiles,
  loadProjectNarratorClipsFromDb,
  projectBgmKey,
  projectBrollKey,
  projectMainVideoKey,
  replaceProjectBrollFiles,
  saveMediaFile,
  saveNarratorClipToDb,
} from './utils/mediaStorage';
import {
  createLibraryProject,
  duplicateLibraryProject,
  emptyTrashProjects,
  ensureLibraryMigrated,
  listLibraryProjects,
  loadProjectSnapshot,
  moveProjectToTrash,
  permanentlyDeleteProject,
  renameLibraryProject,
  restoreProjectFromTrash,
  saveProjectSnapshot,
  setActiveProjectId as persistActiveProjectId,
  syncAllProjectMediaSizes,
  updateProjectCloudRef,
  updateProjectMediaSize,
  updateProjectThumbnail,
  waitForLegacyMigration,
  type LocalProjectMeta,
  type StoredProjectSnapshot,
} from './utils/projectLibrary';
import { captureVideoThumbnail } from './utils/thumbnailGenerator';

const AUTO_VO_PREF_STORAGE_KEY = 'cutflow_auto_vo_marketeam_v1';
const MARKETEAM_AUTOVO_DONE_STORAGE_KEY = 'cutflow_marketeam_autovo_done_v1';

interface NarratorBatchState {
  visible: boolean;
  running: boolean;
  completed: number;
  total: number;
  currentSegmentId: number | null;
  failedSegmentIds: number[];
  fallbackCount: number;
  cancelled: boolean;
  message: string;
  error?: string;
}

const INITIAL_NARRATOR_BATCH_STATE: NarratorBatchState = {
  visible: false,
  running: false,
  completed: 0,
  total: 0,
  currentSegmentId: null,
  failedSegmentIds: [],
  fallbackCount: 0,
  cancelled: false,
  message: '',
};

function readAutoVoPref(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_VO_PREF_STORAGE_KEY);
    if (raw === null) return true;
    return raw === 'true' || raw === '1';
  } catch {
    return true;
  }
}

function readMarketeamAutoVoDoneMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(MARKETEAM_AUTOVO_DONE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function markMarketeamAutoVoDone(packageKey: string, projectId: string): void {
  try {
    const current = readMarketeamAutoVoDoneMap();
    current[packageKey] = projectId;
    const keys = Object.keys(current);
    if (keys.length > 60) {
      for (const oldKey of keys.slice(0, keys.length - 60)) {
        delete current[oldKey];
      }
    }
    window.localStorage.setItem(MARKETEAM_AUTOVO_DONE_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage errors
  }
}

function buildMarketeamPackageKey(item: MarketeamQueueItem): string {
  const sig = hashNarrationText(`${item.title}|${item.script}|${item.cta}`);
  return `${item.id || 'item'}::${sig}`;
}

type WorkspaceTab = 'projects' | 'studio' | 'timeline' | 'json';
type WorkspaceLayoutPreset = 'default' | 'vertical';

interface PaneSizes {
  mediaWidth: number;
  detailWidth: number;
  topHeight: number;
  verticalPreviewWidth: number;
}

const LAYOUT_PRESET_STORAGE_KEY = 'cutflow_workspace_layout_v1';
const PANE_SIZES_STORAGE_KEY = 'cutflow_workspace_pane_sizes_v1';

const DEFAULT_PANE_SIZES: PaneSizes = {
  mediaWidth: 280,
  detailWidth: 320,
  topHeight: 400,
  verticalPreviewWidth: 390,
};

type StoredDraft = StoredProjectSnapshot;

function formatClockTime(date: Date): string {
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

interface HistorySnapshot {
  plan: EditingPlan;
  selectedSegmentId: number | null;
}

const DEFAULT_AUDIO_MIX: AudioMixConfig = {
  voiceVolume: 1,
  bgmVolume: 0.28,
  sfxVolume: 0.85,
  autoDucking: true,
  narratorVolume: 1,
  narratorProvider: DEFAULT_NARRATOR_PROVIDER_ID,
  narratorVoiceId: DEFAULT_NARRATOR_VOICE_ID,
  narratorCustomVoiceId: '',
  narratorRatePercent: 0,
  narratorPitchPercent: 0,
  narratorDucking: true,
};

const MAX_HISTORY = 40;
const NOOP_ACTIVE_SEGMENT_CHANGE = (_segmentId: number) => {};

export default function App() {
  const initialLibrary = useMemo(() => ensureLibraryMigrated(), []);
  const initialDraft = useMemo(
    () => loadProjectSnapshot(initialLibrary.activeProjectId),
    [initialLibrary.activeProjectId]
  );
  const initialActiveMeta = useMemo(
    () => initialLibrary.projects.find((p) => p.id === initialLibrary.activeProjectId) ?? null,
    [initialLibrary]
  );

  const [activeProjectId, setActiveProjectId] = useState<string>(initialLibrary.activeProjectId);
  const activeProjectIdRef = useRef<string>(activeProjectId);
  activeProjectIdRef.current = activeProjectId;
  const [libraryProjects, setLibraryProjects] = useState<LocalProjectMeta[]>(initialLibrary.projects);
  const [characterProfiles, setCharacterProfiles] = useState<CharacterProfile[]>(() =>
    loadCharacterProfiles()
  );
  const [characterModalOpen, setCharacterModalOpen] = useState(false);
  const [aiClipperOpen, setAiClipperOpen] = useState(false);
  const [characterRefPhotoVersion, setCharacterRefPhotoVersion] = useState(0);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(() =>
    initialDraft.activeTab === 'projects' ||
    initialDraft.activeTab === 'timeline' ||
    initialDraft.activeTab === 'json'
      ? initialDraft.activeTab
      : 'studio'
  );
  const [inputMode, setInputMode] = useState<InputMode>('video');
  const [aspectMode, setAspectMode] = useState<'16:9' | '9:16'>(
    () => initialDraft.aspectMode ?? initialDraft.plan?.aspect_mode ?? '16:9'
  );
  const [hasExplicitAspectMode, setHasExplicitAspectMode] = useState<boolean>(
    () => Boolean(initialDraft.aspectMode || initialDraft.plan?.aspect_mode)
  );
  const [videoRotation, setVideoRotation] = useState<VideoRotation>(
    () => initialDraft.videoRotation ?? initialDraft.plan?.video_rotation ?? 0
  );

  // Video upload state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [proxyFileForAnalysis, setProxyFileForAnalysis] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);

  // Transcript / brief state (restored from draft or first Indonesian sample brief)
  const [transcript, setTranscript] = useState<string>(
    initialDraft.transcript || SAMPLE_BRIEFS[0].transcript
  );
  const [visualContext, setVisualContext] = useState<string>(
    initialDraft.visualContext || SAMPLE_BRIEFS[0].visualContext
  );
  const [targetDuration, setTargetDuration] = useState<number>(
    typeof initialDraft.targetDuration === 'number'
      ? initialDraft.targetDuration
      : SAMPLE_BRIEFS[0].durationSec
  );

  // Editing parameters
  const [selectedStyle, setSelectedStyle] = useState<string>(
    initialDraft.selectedStyle || 'viral_retention'
  );
  const [directorNotes, setDirectorNotes] = useState<string>(initialDraft.directorNotes || '');
  const [audioLock, setAudioLock] = useState<boolean>(true);

  // Analysis & Playback state
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisStatus, setAnalysisStatus] = useState<string>('');
  const [isExtractingCaptions, setIsExtractingCaptions] = useState<boolean>(false);
  const [extractCaptionStatus, setExtractCaptionStatus] = useState<string>('');
  const [extractedFootageCaptions, setExtractedFootageCaptions] = useState<{
    fullTranscript: string;
    segments: Array<{
      segment_id: number;
      start_time: number;
      end_time: number;
      transcript_excerpt: string;
      caption_text: string;
      highlight_word: string;
    }>;
  } | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(() => {
    if (!initialDraft.savedAt) return null;
    const d = new Date(initialDraft.savedAt);
    return Number.isNaN(d.getTime()) ? null : formatClockTime(d);
  });
  const [justSaved, setJustSaved] = useState<boolean>(false);
  const saveFeedbackTimerRef = useRef<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [plan, setPlan] = useState<EditingPlan | null>(initialDraft.plan ?? null);
  const [incomingMarketeamItems, setIncomingMarketeamItems] = useState<MarketeamQueueItem[]>([]);
  const [activeMarketeamIndex, setActiveMarketeamIndex] = useState<number>(0);
  const marketeamFileInputRef = useRef<HTMLInputElement | null>(null);
  const [marketeamQcOpen, setMarketeamQcOpen] = useState<boolean>(false);

  // Cloud & Team Workspace state
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudModalOpen, setCloudModalOpen] = useState<boolean>(false);
  const [activeCloudRef, setActiveCloudRef] = useState<ActiveCloudRef | null>(
    () => initialActiveMeta?.cloudRef ?? null
  );
  const [galleryCloudProjects, setGalleryCloudProjects] = useState<CloudGalleryItem[]>([]);
  const [galleryCloudLoading, setGalleryCloudLoading] = useState<boolean>(false);
  const [galleryCloudError, setGalleryCloudError] = useState<string | null>(null);
  const [galleryBusyId, setGalleryBusyId] = useState<string | null>(null);
  const [cloudBanner, setCloudBanner] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState<boolean>(false);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedSegmentId, setSelectedSegmentId] = useState<number | null>(
    initialDraft.selectedSegmentId ?? initialDraft.plan?.segments?.[0]?.segment_id ?? null
  );
  const [selectedClipId, setSelectedClipId] = useState<number | null>(
    initialDraft.selectedClipId ?? initialDraft.plan?.video_clips?.[0]?.clip_id ?? 1
  );
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const seekSeqRef = useRef<number>(0);
  const [brollAssets, setBrollAssets] = useState<Record<number, BRollAsset>>({});
  const brollAssetsRef = useRef<Record<number, BRollAsset>>({});
  brollAssetsRef.current = brollAssets;
  const [footageMediaAssets, setFootageMediaAssets] = useState<Record<string, FootageMediaAsset>>({});
  const footageMediaAssetsRef = useRef<Record<string, FootageMediaAsset>>({});
  footageMediaAssetsRef.current = footageMediaAssets;

  useEffect(() => {
    return () => {
      Object.values(footageMediaAssetsRef.current).forEach((asset) => {
        try {
          URL.revokeObjectURL(asset.url);
        } catch {
          // ignore
        }
      });
    };
  }, []);

  // BGM & Audio Mixer state
  const [bgmFile, setBgmFile] = useState<File | null>(null);
  const [bgmUrl, setBgmUrl] = useState<string | null>(null);
  const [audioMix, setAudioMix] = useState<AudioMixConfig>(() => ({
    voiceVolume: initialDraft.audioMix?.voiceVolume ?? DEFAULT_AUDIO_MIX.voiceVolume,
    bgmVolume: initialDraft.audioMix?.bgmVolume ?? DEFAULT_AUDIO_MIX.bgmVolume,
    sfxVolume: initialDraft.audioMix?.sfxVolume ?? DEFAULT_AUDIO_MIX.sfxVolume,
    autoDucking: initialDraft.audioMix?.autoDucking ?? DEFAULT_AUDIO_MIX.autoDucking,
    narratorVolume: initialDraft.audioMix?.narratorVolume ?? DEFAULT_AUDIO_MIX.narratorVolume,
    narratorProvider:
      (initialDraft.audioMix?.narratorProvider as NarratorProviderId | undefined) ??
      DEFAULT_NARRATOR_PROVIDER_ID,
    narratorVoiceId:
      initialDraft.audioMix?.narratorVoiceId ?? DEFAULT_NARRATOR_VOICE_ID,
    narratorCustomVoiceId: initialDraft.audioMix?.narratorCustomVoiceId ?? '',
    narratorRatePercent: initialDraft.audioMix?.narratorRatePercent ?? 0,
    narratorPitchPercent: initialDraft.audioMix?.narratorPitchPercent ?? 0,
    narratorDucking: initialDraft.audioMix?.narratorDucking ?? true,
    bgmTiming: initialDraft.audioMix?.bgmTiming,
  }));

  // AI Narrator (TTS) per-segment clips & status
  const [narratorClips, setNarratorClips] = useState<Record<number, NarratorClip>>({});
  const narratorClipsRef = useRef<Record<number, NarratorClip>>({});
  narratorClipsRef.current = narratorClips;
  const narratorProvider: NarratorProviderId =
    (audioMix.narratorProvider as NarratorProviderId | undefined) ?? DEFAULT_NARRATOR_PROVIDER_ID;
  const narratorVoiceId: NarratorVoiceId = resolveVoiceForProvider(
    narratorProvider,
    audioMix.narratorVoiceId
  );
  const narratorRatePercent = audioMix.narratorRatePercent ?? 0;
  const narratorPitchPercent = audioMix.narratorPitchPercent ?? 0;
  const narratorCustomVoiceId = audioMix.narratorCustomVoiceId ?? '';
  const [narratorProviderStatus, setNarratorProviderStatus] =
    useState<NarratorProviderStatusMap | null>(null);
  const [isGeneratingNarrator, setIsGeneratingNarrator] = useState<boolean>(false);
  const [narratorProgress, setNarratorProgress] = useState<string>('');
  const [narratorError, setNarratorError] = useState<string | null>(null);
  const [syncDurationToNarrator, setSyncDurationToNarrator] = useState<boolean>(false);
  const [autoVoEnabled, setAutoVoEnabled] = useState<boolean>(() => readAutoVoPref());
  const [narratorBatchState, setNarratorBatchState] = useState<NarratorBatchState>(
    INITIAL_NARRATOR_BATCH_STATE
  );
  const narratorAbortRef = useRef<AbortController | null>(null);
  const narratorPreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoFileRef = useRef<File | null>(videoFile);
  videoFileRef.current = videoFile;

  const handleAutoVoEnabledChange = useCallback((enabled: boolean) => {
    setAutoVoEnabled(enabled);
    try {
      window.localStorage.setItem(AUTO_VO_PREF_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchNarratorProviderStatus().then((status) => {
      if (active && status) {
        setNarratorProviderStatus(status);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (narratorAbortRef.current) {
        narratorAbortRef.current.abort();
        narratorAbortRef.current = null;
      }
      if (narratorPreviewAudioRef.current) {
        narratorPreviewAudioRef.current.pause();
        narratorPreviewAudioRef.current = null;
      }
      Object.values(narratorClipsRef.current).forEach((clip) => {
        try {
          URL.revokeObjectURL(clip.url);
        } catch {
          // Ignore revoke errors
        }
      });
    };
  }, []);

  // Undo / Redo history stacks
  const planRef = useRef<EditingPlan | null>(plan);
  planRef.current = plan;
  const selectedSegmentIdRef = useRef<number | null>(selectedSegmentId);
  selectedSegmentIdRef.current = selectedSegmentId;
  const selectedClipIdRef = useRef<number | null>(selectedClipId);
  selectedClipIdRef.current = selectedClipId;
  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const [historyCounts, setHistoryCounts] = useState<{ undo: number; redo: number }>({
    undo: 0,
    redo: 0,
  });

  // Responsive desktop breakpoint watcher (ensures only one PreviewMonitor mounts at a time)
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // CapCut-inspired workspace layout preset ('default' = 3 top + bottom timeline, 'vertical' = right full-height preview)
  const [layoutPreset, setLayoutPreset] = useState<WorkspaceLayoutPreset>(() => {
    try {
      const saved = window.localStorage.getItem(LAYOUT_PRESET_STORAGE_KEY);
      if (saved === 'default' || saved === 'vertical') return saved;
    } catch {
      // ignore
    }
    return 'default';
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_PRESET_STORAGE_KEY, layoutPreset);
    } catch {
      // ignore
    }
  }, [layoutPreset]);

  const [showStudioExtras, setShowStudioExtras] = useState<boolean>(false);
  const [activeTrack, setActiveTrack] = useState<TimelineTrackType>('segment');
  const [selectedTimelineItems, setSelectedTimelineItems] = useState<TimelineSelectionItem[]>([]);
  const [trackVisibility, setTrackVisibility] = useState<TrackVisibilityMap>(() => ({
    ...DEFAULT_TRACK_VISIBILITY,
    ...(initialDraft.trackVisibility ?? {}),
  }));
  const [brollModalSegmentId, setBrollModalSegmentId] = useState<number | null>(null);

  const activeTabRef = useRef<WorkspaceTab>(activeTab);
  activeTabRef.current = activeTab;
  const activeTrackRef = useRef<TimelineTrackType>(activeTrack);
  activeTrackRef.current = activeTrack;
  const selectedTimelineItemsRef = useRef<TimelineSelectionItem[]>(selectedTimelineItems);
  selectedTimelineItemsRef.current = selectedTimelineItems;
  const trackVisibilityRef = useRef<TrackVisibilityMap>(trackVisibility);
  trackVisibilityRef.current = trackVisibility;
  const brollModalSegmentIdRef = useRef<number | null>(brollModalSegmentId);
  brollModalSegmentIdRef.current = brollModalSegmentId;
  const videoUrlRef = useRef<string | null>(videoUrl);
  videoUrlRef.current = videoUrl;

  // Resizable multi-pane dimensions (persisted cleanly)
  const splitWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const [paneSizes, setPaneSizes] = useState<PaneSizes>(() => {
    try {
      const raw = window.localStorage.getItem(PANE_SIZES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PaneSizes>;
        return {
          mediaWidth:
            typeof parsed.mediaWidth === 'number'
              ? Math.min(460, Math.max(240, parsed.mediaWidth))
              : DEFAULT_PANE_SIZES.mediaWidth,
          detailWidth:
            typeof parsed.detailWidth === 'number'
              ? Math.min(560, Math.max(260, parsed.detailWidth))
              : DEFAULT_PANE_SIZES.detailWidth,
          topHeight:
            typeof parsed.topHeight === 'number'
              ? Math.min(680, Math.max(280, parsed.topHeight))
              : DEFAULT_PANE_SIZES.topHeight,
          verticalPreviewWidth:
            typeof parsed.verticalPreviewWidth === 'number'
              ? Math.min(760, Math.max(280, parsed.verticalPreviewWidth))
              : DEFAULT_PANE_SIZES.verticalPreviewWidth,
        };
      }
    } catch {
      // ignore
    }
    return DEFAULT_PANE_SIZES;
  });
  const [activeResizeKey, setActiveResizeKey] = useState<keyof PaneSizes | null>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(PANE_SIZES_STORAGE_KEY, JSON.stringify(paneSizes));
    } catch {
      // ignore
    }
  }, [paneSizes]);

  const startPaneDrag = useCallback(
    (
      key: keyof PaneSizes,
      axis: 'x' | 'y',
      min: number,
      max: number,
      invertDelta = false
    ) =>
      (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startCoord = axis === 'x' ? e.clientX : e.clientY;
        const startVal = paneSizes[key];
        setActiveResizeKey(key);

        const prevCursor = document.body.style.cursor;
        const prevSelect = document.body.style.userSelect;
        document.body.style.cursor = axis === 'x' ? 'col-resize' : 'row-resize';
        document.body.style.userSelect = 'none';

        const containerRect = splitWorkspaceRef.current?.getBoundingClientRect();
        const dynamicMax =
          key === 'topHeight' && containerRect
            ? Math.min(max, Math.max(min, Math.round(containerRect.height - 190)))
            : key === 'verticalPreviewWidth' && containerRect
            ? Math.min(max, Math.max(min, Math.round(containerRect.width - 380)))
            : max;

        const onPointerMove = (moveEvent: PointerEvent) => {
          const currentCoord = axis === 'x' ? moveEvent.clientX : moveEvent.clientY;
          const rawDelta = currentCoord - startCoord;
          const delta = invertDelta ? -rawDelta : rawDelta;
          const nextVal = Math.round(Math.min(dynamicMax, Math.max(min, startVal + delta)));
          setPaneSizes((prev) => ({ ...prev, [key]: nextVal }));
        };

        const onPointerUp = () => {
          setActiveResizeKey(null);
          document.body.style.cursor = prevCursor;
          document.body.style.userSelect = prevSelect;
          window.removeEventListener('pointermove', onPointerMove);
          window.removeEventListener('pointerup', onPointerUp);
          window.removeEventListener('pointercancel', onPointerUp);
        };

        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', onPointerUp);
        window.addEventListener('pointercancel', onPointerUp);
      },
    [paneSizes]
  );

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  }, []);

  const clearHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncHistoryCounts();
  }, [syncHistoryCounts]);

  const commitPlan = useCallback(
    (updater: EditingPlan | ((prev: EditingPlan) => EditingPlan), recordHistory = true) => {
      const current = planRef.current;
      const nextPlan =
        typeof updater === 'function'
          ? current
            ? updater(current)
            : null
          : updater;
      if (!nextPlan) return;

      if (recordHistory && current) {
        const snapshot: HistorySnapshot = {
          plan: JSON.parse(JSON.stringify(current)) as EditingPlan,
          selectedSegmentId: selectedSegmentIdRef.current,
        };
        undoStackRef.current = [...undoStackRef.current.slice(-(MAX_HISTORY - 1)), snapshot];
        redoStackRef.current = [];
        syncHistoryCounts();
      }
      setPlan(nextPlan);
    },
    [syncHistoryCounts]
  );

  const latestDraftRef = useRef<Omit<StoredDraft, 'savedAt'>>({
    plan,
    activeTab,
    aspectMode,
    videoRotation,
    selectedStyle,
    transcript,
    visualContext,
    targetDuration,
    directorNotes,
    selectedSegmentId,
    selectedClipId,
    audioMix,
    trackVisibility,
    sourceVideoName: videoFile?.name || initialActiveMeta?.sourceVideoName || '',
  });
  latestDraftRef.current = {
    plan,
    activeTab,
    aspectMode,
    videoRotation,
    selectedStyle,
    transcript,
    visualContext,
    targetDuration,
    directorNotes,
    selectedSegmentId,
    selectedClipId,
    audioMix: {
      voiceVolume: audioMix.voiceVolume,
      bgmVolume: audioMix.bgmVolume,
      sfxVolume: audioMix.sfxVolume,
      autoDucking: audioMix.autoDucking,
      narratorVolume: audioMix.narratorVolume ?? 1,
      narratorProvider: audioMix.narratorProvider ?? DEFAULT_NARRATOR_PROVIDER_ID,
      narratorVoiceId: audioMix.narratorVoiceId ?? DEFAULT_NARRATOR_VOICE_ID,
      narratorCustomVoiceId: audioMix.narratorCustomVoiceId ?? '',
      narratorRatePercent: audioMix.narratorRatePercent ?? 0,
      narratorPitchPercent: audioMix.narratorPitchPercent ?? 0,
      narratorDucking: audioMix.narratorDucking ?? true,
      bgmTiming: audioMix.bgmTiming,
      bgmName: audioMix.bgmName,
    },
    trackVisibility,
    sourceVideoName:
      videoFile?.name ||
      libraryProjects.find((p) => p.id === activeProjectId)?.sourceVideoName ||
      '',
  };

  const writeDraftSnapshotSync = useCallback((): Date | null => {
    try {
      const now = new Date();
      const targetId = activeProjectIdRef.current;
      if (!targetId) return null;
      const snap = latestDraftRef.current;
      const payload: StoredDraft = {
        ...snap,
        selectedSegmentId: selectedSegmentIdRef.current,
        selectedClipId: selectedClipIdRef.current,
        savedAt: now.toISOString(),
      };
      const updated = saveProjectSnapshot(targetId, payload);
      if (updated) {
        setLibraryProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      }
      return now;
    } catch {
      return null;
    }
  }, []);

  const saveDraftNow = useCallback(
    (showFeedback = false) => {
      const now = writeDraftSnapshotSync();
      if (!now) return;
      const nextClock = formatClockTime(now);
      setLastSavedAt((prev) => (prev === nextClock ? prev : nextClock));
      if (showFeedback) {
        setJustSaved(true);
        if (saveFeedbackTimerRef.current !== null) {
          window.clearTimeout(saveFeedbackTimerRef.current);
        }
        saveFeedbackTimerRef.current = window.setTimeout(() => {
          setJustSaved(false);
        }, 2200);
      }
    },
    [writeDraftSnapshotSync]
  );

  // Boot Firebase connectivity check & auth listener
  useEffect(() => {
    testConnection();
    const unsub = onAuthStateChanged(auth, (u) => {
      setCloudUser(u);
      setAuthReady(true);
      if (u && u.emailVerified) {
        ensureUserProfile(u).catch(() => {});
      }
    });
    return unsub;
  }, []);

  const handleCloudSignIn = useCallback(async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError(
          'Popup login diblokir oleh browser. Izinkan popup untuk situs ini atau buka CutFlow di tab browser sendiri.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'domain ini';
        setAuthError(
          `Domain "${host}" belum diizinkan di Firebase Authentication. Tambahkan "${host}" di Firebase Console → Authentication → Settings → Authorized domains, lalu coba masuk lagi.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'Google Sign-In belum diaktifkan di Firebase Console → Authentication → Sign-in method.'
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleCloudSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      setActiveCloudRef(null);
      setGalleryCloudProjects([]);
      setGalleryCloudError(null);
      setCloudBanner({ tone: 'info', text: 'Anda keluar dari akun cloud. Semua proyek lokal tetap aman.' });
    } catch {
      // Ignore sign-out errors
    }
  }, []);

  const refreshGalleryCloud = useCallback(async () => {
    if (!cloudUser) {
      setGalleryCloudProjects([]);
      setGalleryCloudError(null);
      return;
    }
    setGalleryCloudLoading(true);
    setGalleryCloudError(null);
    try {
      const [personal, memberships] = await Promise.all([
        listProjects(cloudUser.uid, 'personal'),
        listUserMemberships(cloudUser.uid),
      ]);
      const items: CloudGalleryItem[] = personal.map((p) => ({ ...p }));
      if (memberships.length > 0) {
        const teamLists = await Promise.all(
          memberships.map(async (m) => {
            try {
              const projs = await listProjects(cloudUser.uid, 'team', m.teamId);
              return projs.map((p) => ({ ...p, teamName: m.teamName }));
            } catch {
              return [] as CloudGalleryItem[];
            }
          })
        );
        for (const list of teamLists) {
          items.push(...list);
        }
      }
      setGalleryCloudProjects(items);
    } catch (err) {
      setGalleryCloudError(
        err instanceof Error ? err.message : 'Tidak dapat memuat daftar proyek cloud.'
      );
    } finally {
      setGalleryCloudLoading(false);
    }
  }, [cloudUser]);

  useEffect(() => {
    if (cloudUser && activeTab === 'projects') {
      void refreshGalleryCloud();
    }
  }, [cloudUser, activeTab, refreshGalleryCloud]);

  const loadProjectMediaIntoState = useCallback(async (projectId: string) => {
    await waitForLegacyMigration();
    const [restoredVideoRaw, restoredBgm, restoredBrolls, restoredNarrator] = await Promise.all([
      loadMediaFile(projectMainVideoKey(projectId)),
      loadMediaFile(projectBgmKey(projectId)),
      loadProjectBrollFiles(projectId),
      loadProjectNarratorClipsFromDb(projectId),
    ]);
    let restoredVideo = restoredVideoRaw;
    if (!restoredVideo) {
      const snap = loadProjectSnapshot(projectId);
      if (snap.sharedVideoKey) {
        restoredVideo = await loadMediaFile(snap.sharedVideoKey);
      }
    }
    if (activeProjectIdRef.current !== projectId) return;

    setVideoFile(restoredVideo ?? null);
    setBgmFile(restoredBgm ?? null);
    if (restoredBgm) {
      setAudioMix((prev) =>
        prev.bgmName ? prev : { ...prev, bgmName: restoredBgm.name }
      );
    }
    setBrollAssets((prev) => {
      Object.values(prev).forEach((asset) => URL.revokeObjectURL(asset.url));
      const next: Record<number, BRollAsset> = {};
      Object.entries(restoredBrolls).forEach(([segIdStr, file]) => {
        const segId = Number(segIdStr);
        const kind = file.type.startsWith('image/') ? 'image' : 'video';
        next[segId] = {
          file,
          url: URL.createObjectURL(file),
          kind,
        };
      });
      return next;
    });
    setNarratorClips((prev) => {
      Object.values(prev).forEach((clip) => {
        try {
          URL.revokeObjectURL(clip.url);
        } catch {
          // Ignore
        }
      });
      const next: Record<number, NarratorClip> = {};
      for (const rec of restoredNarrator) {
        next[rec.segmentId] = {
          segmentId: rec.segmentId,
          blob: rec.blob,
          url: URL.createObjectURL(rec.blob),
          durationSec: rec.durationSec,
          provider: rec.provider,
          voiceId: rec.voiceId,
          text: rec.text,
          textHash: rec.textHash,
          wordTimings: rec.wordTimings,
          timingSource: rec.timingSource,
        };
      }
      return next;
    });

    // Ensure thumbnail exists for local video if missing
    if (restoredVideo) {
      const currentMeta = listLibraryProjects().find((p) => p.id === projectId);
      if (currentMeta && !currentMeta.thumbnailDataUrl) {
        void captureVideoThumbnail(restoredVideo).then((thumb) => {
          if (thumb) {
            setLibraryProjects(updateProjectThumbnail(projectId, thumb));
          }
        });
      }
      void getProjectMediaSizeBytes(projectId).then((bytes) => {
        setLibraryProjects(updateProjectMediaSize(projectId, bytes));
      });
    }
  }, []);

  const resetInMemoryMedia = useCallback(() => {
    if (narratorAbortRef.current) {
      narratorAbortRef.current.abort();
      narratorAbortRef.current = null;
    }
    if (narratorPreviewAudioRef.current) {
      narratorPreviewAudioRef.current.pause();
      narratorPreviewAudioRef.current = null;
    }
    setNarratorClips((prev) => {
      Object.values(prev).forEach((clip) => {
        try {
          URL.revokeObjectURL(clip.url);
        } catch {
          // Ignore
        }
      });
      return {};
    });
    setIsGeneratingNarrator(false);
    setNarratorProgress('');
    setNarratorError(null);
    setNarratorBatchState(INITIAL_NARRATOR_BATCH_STATE);
    setBrollAssets((prev) => {
      Object.values(prev).forEach((asset) => URL.revokeObjectURL(asset.url));
      return {};
    });
    setBgmFile(null);
    setVideoFile(null);
    setVideoDuration(null);
    setExtractedFootageCaptions(null);
  }, []);

  const applySnapshotToState = useCallback(
    (snap: StoredDraft, fallbackCloudRef: ActiveCloudRef | null) => {
      setIsPlaying(false);
      undoStackRef.current = [];
      redoStackRef.current = [];
      setHistoryCounts({ undo: 0, redo: 0 });
      setPlan(snap.plan ?? null);
      setAspectMode(snap.aspectMode ?? snap.plan?.aspect_mode ?? '16:9');
      setHasExplicitAspectMode(Boolean(snap.aspectMode || snap.plan?.aspect_mode));
      setVideoRotation(snap.videoRotation ?? snap.plan?.video_rotation ?? 0);
      setSelectedStyle(snap.selectedStyle || 'viral_retention');
      setTranscript(snap.transcript || SAMPLE_BRIEFS[0].transcript);
      setVisualContext(snap.visualContext || SAMPLE_BRIEFS[0].visualContext);
      setDirectorNotes(snap.directorNotes || '');
      setTargetDuration(
        typeof snap.targetDuration === 'number'
          ? snap.targetDuration
          : SAMPLE_BRIEFS[0].durationSec
      );
      setAudioMix({
        voiceVolume: snap.audioMix?.voiceVolume ?? DEFAULT_AUDIO_MIX.voiceVolume,
        bgmVolume: snap.audioMix?.bgmVolume ?? DEFAULT_AUDIO_MIX.bgmVolume,
        sfxVolume: snap.audioMix?.sfxVolume ?? DEFAULT_AUDIO_MIX.sfxVolume,
        autoDucking: snap.audioMix?.autoDucking ?? DEFAULT_AUDIO_MIX.autoDucking,
        narratorVolume: snap.audioMix?.narratorVolume ?? DEFAULT_AUDIO_MIX.narratorVolume,
        narratorProvider:
          (snap.audioMix?.narratorProvider as NarratorProviderId | undefined) ??
          DEFAULT_NARRATOR_PROVIDER_ID,
        narratorVoiceId:
          snap.audioMix?.narratorVoiceId ?? DEFAULT_NARRATOR_VOICE_ID,
        narratorCustomVoiceId: snap.audioMix?.narratorCustomVoiceId ?? '',
        narratorRatePercent: snap.audioMix?.narratorRatePercent ?? 0,
        narratorPitchPercent: snap.audioMix?.narratorPitchPercent ?? 0,
        narratorDucking: snap.audioMix?.narratorDucking ?? true,
        bgmTiming: snap.audioMix?.bgmTiming,
        bgmName: snap.audioMix?.bgmName,
      });
      setTrackVisibility({
        ...DEFAULT_TRACK_VISIBILITY,
        ...(snap.trackVisibility ?? {}),
      });
      setSelectedSegmentId(
        snap.selectedSegmentId ?? snap.plan?.segments?.[0]?.segment_id ?? null
      );
      setSelectedClipId(
        snap.selectedClipId ?? snap.plan?.video_clips?.[0]?.clip_id ?? 1
      );
      setSelectedTimelineItems([]);
      setErrorMsg(null);
      setActiveCloudRef(fallbackCloudRef);
      if (snap.savedAt) {
        const d = new Date(snap.savedAt);
        setLastSavedAt(Number.isNaN(d.getTime()) ? null : formatClockTime(d));
      } else {
        setLastSavedAt(null);
      }
    },
    []
  );

  const getCurrentCloudSnapshot = useCallback((): CloudProjectSnapshot => {
    const snap = latestDraftRef.current;
    return {
      plan: snap.plan ?? null,
      aspectMode: snap.aspectMode ?? '9:16',
      videoRotation: snap.videoRotation ?? 0,
      selectedStyle: snap.selectedStyle || 'viral_retention',
      transcript: snap.transcript || '',
      visualContext: snap.visualContext || '',
      directorNotes: snap.directorNotes || '',
      targetDuration: snap.targetDuration || 45,
      audioMix: snap.audioMix || DEFAULT_AUDIO_MIX,
      trackVisibility: { ...DEFAULT_TRACK_VISIBILITY, ...(snap.trackVisibility ?? {}) },
      sourceVideoName: videoFile?.name || snap.sourceVideoName || '',
      bgmName: bgmFile?.name || snap.audioMix?.bgmName || '',
    };
  }, [videoFile?.name, bgmFile?.name]);

  const handleLinkActiveCloudRef = useCallback((next: ActiveCloudRef | null) => {
    setActiveCloudRef(next);
    const id = activeProjectIdRef.current;
    if (id) {
      setLibraryProjects(updateProjectCloudRef(id, next));
    }
  }, []);

  const handleCloudProjectLoaded = useCallback(
    (loaded: CloudProjectLoaded, teamName?: string) => {
      const { meta, snapshot } = loaded;
      // Save current local project before switching
      writeDraftSnapshotSync();

      const cloudRef: ActiveCloudRef = {
        scope: meta.scope,
        projectId: meta.projectId,
        teamId: meta.teamId,
        teamName,
        title: meta.title,
        version: meta.version,
      };

      // Reuse existing linked local project if present; otherwise create a brand-new local project
      // so loading from Cloud NEVER overwrites an unrelated local project.
      const existingLinked = listLibraryProjects().find(
        (p) =>
          !p.trashedAt &&
          p.cloudRef &&
          p.cloudRef.scope === meta.scope &&
          p.cloudRef.projectId === meta.projectId &&
          (p.cloudRef.teamId || '') === (meta.teamId || '')
      );

      const snapshotPayload: StoredDraft = {
        plan: snapshot.plan,
        aspectMode: snapshot.aspectMode,
        videoRotation: snapshot.videoRotation,
        selectedStyle: snapshot.selectedStyle,
        transcript: snapshot.transcript,
        visualContext: snapshot.visualContext,
        directorNotes: snapshot.directorNotes,
        targetDuration: snapshot.targetDuration,
        audioMix: snapshot.audioMix,
        trackVisibility: snapshot.trackVisibility,
        sourceVideoName: snapshot.sourceVideoName,
        selectedSegmentId: snapshot.plan?.segments?.[0]?.segment_id ?? null,
        selectedClipId: snapshot.plan?.video_clips?.[0]?.clip_id ?? 1,
        activeTab: snapshot.plan ? 'timeline' : 'studio',
      };

      let targetProjectId: string;
      if (existingLinked) {
        targetProjectId = existingLinked.id;
        persistActiveProjectId(targetProjectId);
        saveProjectSnapshot(targetProjectId, snapshotPayload, {
          title: meta.title,
          cloudRef,
          sourceVideoName: snapshot.sourceVideoName,
        });
        setLibraryProjects(listLibraryProjects());
      } else {
        const created = createLibraryProject(meta.title, snapshotPayload, cloudRef);
        targetProjectId = created.meta.id;
        setLibraryProjects(created.projects);
      }

      activeProjectIdRef.current = targetProjectId;
      setActiveProjectId(targetProjectId);
      applySnapshotToState(snapshotPayload, cloudRef);
      setActiveTab(snapshot.plan ? 'timeline' : 'studio');
      void loadProjectMediaIntoState(targetProjectId);

      const localMeta = listLibraryProjects().find((p) => p.id === targetProjectId);
      const needsFootage = Boolean(
        snapshot.sourceVideoName &&
          (!localMeta || localMeta.mediaSizeBytes === 0 || localMeta.sourceVideoName !== snapshot.sourceVideoName)
      );
      setCloudBanner({
        tone: needsFootage ? 'info' : 'success',
        text: needsFootage
          ? `Proyek "${meta.title}" (v${meta.version}) dibuka di slot proyek terpisah. Hubungkan file footage lokal "${snapshot.sourceVideoName}" untuk pratinjau/render.`
          : `Proyek "${meta.title}" (v${meta.version}) berhasil dimuat dari cloud.`,
      });
    },
    [writeDraftSnapshotSync, applySnapshotToState, loadProjectMediaIntoState]
  );

  const handleSyncActiveCloud = useCallback(async () => {
    if (!cloudUser || !activeCloudRef) return;
    setCloudSyncing(true);
    try {
      const updated = await saveCloudProjectUpdate(
        cloudUser,
        activeCloudRef,
        getCurrentCloudSnapshot()
      );
      const nextRef: ActiveCloudRef = {
        ...activeCloudRef,
        title: updated.title,
        version: updated.version,
      };
      setActiveCloudRef(nextRef);
      if (activeProjectIdRef.current) {
        setLibraryProjects(updateProjectCloudRef(activeProjectIdRef.current, nextRef));
      }
      setCloudBanner({
        tone: 'success',
        text: `Tersinkron ke cloud: "${updated.title}" (v${updated.version}).`,
      });
    } catch (err) {
      if (err instanceof CloudVersionConflictError) {
        setCloudBanner({ tone: 'warning', text: err.message });
        setCloudModalOpen(true);
      } else {
        setCloudBanner({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Gagal menyinkronkan ke cloud.',
        });
      }
    } finally {
      setCloudSyncing(false);
    }
  }, [cloudUser, activeCloudRef, getCurrentCloudSnapshot]);

  const handleSaveLocalAndCloud = useCallback(() => {
    saveDraftNow(true);
    if (cloudUser && activeCloudRef) {
      handleSyncActiveCloud();
    }
  }, [saveDraftNow, cloudUser, activeCloudRef, handleSyncActiveCloud]);

  // Persist editing plan and brief draft locally (fast debounce so rapid edits are captured immediately)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveDraftNow(false);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [
    activeProjectId,
    plan,
    activeTab,
    aspectMode,
    videoRotation,
    selectedStyle,
    transcript,
    visualContext,
    targetDuration,
    directorNotes,
    selectedSegmentId,
    selectedClipId,
    audioMix,
    trackVisibility,
    saveDraftNow,
  ]);

  // Guarantee synchronous flush on hard refresh / tab close / hide so the very last edit is never lost
  useEffect(() => {
    const flushNow = () => {
      writeDraftSnapshotSync();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [writeDraftSnapshotSync]);

  // Restore persisted video footage, BGM, B-Roll files & media sizes for active project on boot
  useEffect(() => {
    const bootProjectId = activeProjectIdRef.current;
    void loadProjectMediaIntoState(bootProjectId);
    void getAllProjectMediaSizes().then((sizes) => {
      setLibraryProjects(syncAllProjectMediaSizes(sizes));
    });
  }, [loadProjectMediaIntoState]);

  useEffect(() => {
    return () => {
      if (saveFeedbackTimerRef.current !== null) {
        window.clearTimeout(saveFeedbackTimerRef.current);
      }
    };
  }, []);

  // Manage Object URL lifecycle cleanly
  useEffect(() => {
    if (!videoFile) {
      setVideoUrl(null);
      setVideoDuration(null);
      return;
    }
    const url = URL.createObjectURL(videoFile);
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [videoFile]);

  // Manage BGM Object URL lifecycle cleanly
  useEffect(() => {
    if (!bgmFile) {
      setBgmUrl(null);
      return;
    }
    const url = URL.createObjectURL(bgmFile);
    setBgmUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [bgmFile]);

  // Revoke any attached B-Roll URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(brollAssetsRef.current).forEach((asset) => {
        URL.revokeObjectURL(asset.url);
      });
    };
  }, []);

  const activeSegment: EditSegment | null = useMemo(() => {
    if (!plan || plan.segments.length === 0) return null;
    if (selectedSegmentId !== null) {
      const matched = plan.segments.find((s) => s.segment_id === selectedSegmentId);
      if (matched) return matched;
    }
    return plan.segments[0];
  }, [plan, selectedSegmentId]);

  const handleProxyFileReady = useCallback((file: File | null) => {
    setProxyFileForAnalysis(file);
  }, []);

  const handleVideoDurationDetected = useCallback((dur: number) => {
    setVideoDuration(dur);
  }, []);

  const handleDoubleClickBroll = useCallback((segmentId: number) => {
    setSelectedSegmentId(segmentId);
    setBrollModalSegmentId(segmentId);
  }, []);

  const handleRequestSeek = useCallback((time: number, segmentId?: number) => {
    seekSeqRef.current += 1;
    setSeekRequest({ time, seq: seekSeqRef.current });
    if (typeof segmentId === 'number') {
      setSelectedSegmentId(segmentId);
    }
  }, []);

  const handleScrubTime = useCallback(
    (time: number) => {
      handleRequestSeek(time);
    },
    [handleRequestSeek]
  );

  const handleLoadSampleBrief = (briefId: string) => {
    const brief = SAMPLE_BRIEFS.find((b) => b.id === briefId);
    if (!brief) return;
    setInputMode('transcript');
    setTranscript(brief.transcript);
    setVisualContext(brief.visualContext);
    setTargetDuration(brief.durationSec);
    setSelectedStyle(brief.recommendedStyle);
    setErrorMsg(null);
  };

  const blobToBase64 = async (blob: Blob): Promise<string> => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const step = 0x8000;
    const parts: string[] = [];
    for (let i = 0; i < bytes.length; i += step) {
      parts.push(String.fromCharCode(...bytes.subarray(i, i + step)));
    }
    return btoa(parts.join(''));
  };

  const extractApiErrorMessage = (data: Record<string, unknown>, fallback: string): string => {
    const raw = data?.error;
    if (typeof raw === 'string' && raw.trim()) return raw;
    if (raw && typeof raw === 'object') {
      const errObj = raw as { message?: unknown; code?: unknown; error?: unknown };
      if (typeof errObj.message === 'string' && errObj.message.trim()) return errObj.message;
      if (errObj.error && typeof errObj.error === 'object') {
        const nested = (errObj.error as { message?: unknown }).message;
        if (typeof nested === 'string' && nested.trim()) return nested;
      }
      try {
        return JSON.stringify(raw);
      } catch {
        return fallback;
      }
    }
    if (typeof data?.message === 'string' && data.message.trim()) return data.message;
    return fallback;
  };

  const fetchApiJson = async (
    url: string,
    payload: Record<string, unknown>,
    stepLabel: string,
    maxRetries = 2
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> => {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }

      const response = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const text = await response.text();
      try {
        const data = JSON.parse(text) as Record<string, unknown>;
        return { ok: response.ok, status: response.status, data };
      } catch {
        const isHtml = /^\s*</.test(text);
        if (response.status === 413) {
          throw new Error('Ukuran payload melebihi batas server (413). Gunakan video maksimal 150 MB.');
        }
        // Retry automatically if reverse proxy returned a transient HTML wake-up page (HTTP 200) or 502/503
        if ((response.status === 200 || response.status === 502 || response.status === 503) && attempt < maxRetries) {
          lastError = new Error(
            isHtml
              ? `Preview server sedang memuat ulang saat ${stepLabel} (HTTP ${response.status}). Muat ulang halaman lalu coba lagi.`
              : `Respons server tidak valid saat ${stepLabel} (HTTP ${response.status}). Silakan coba lagi.`
          );
          continue;
        }
        if (response.status === 504 || response.status === 502 || response.status === 503) {
          throw new Error(
            `Server sedang sibuk atau waktu pemrosesan habis (${response.status}). Coba ulangi atau kompres video ke 360p Ringan terlebih dahulu.`
          );
        }
        throw (
          lastError ||
          new Error(
            isHtml
              ? `Koneksi sesi preview terputus saat ${stepLabel} (menerima halaman HTML HTTP ${response.status}). Muat ulang tab Preview lalu coba lagi.`
              : `Server mengembalikan respons tak terduga saat ${stepLabel} (HTTP ${response.status}). Silakan coba lagi.`
          )
        );
      }
    }

    throw lastError || new Error(`Gagal menghubungi server saat ${stepLabel}.`);
  };

  const uploadVideoToGeminiResumable = async (
    file: File,
    onStatus?: (msg: string) => void
  ): Promise<{ fileName: string; fileUri: string; mimeType: string }> => {
    const reportStatus = onStatus ?? setAnalysisStatus;
    const maxBytes = 150 * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new Error('Ukuran file melebihi batas maksimum 150 MB.');
    }

    const normalizedMime =
      (file.type || 'video/mp4').split(';')[0].trim().toLowerCase() || 'video/mp4';

    const startUploadSession = async () => {
      reportStatus('Menyiapkan sesi unggahan video...');
      const initRes = await fetchApiJson(
        '/api/gemini-upload-init',
        {
          file_name: file.name,
          mime_type: normalizedMime,
          total_size: file.size,
        },
        'inisialisasi unggahan'
      );
      if (!initRes.ok || typeof initRes.data.uploadToken !== 'string') {
        throw new Error(extractApiErrorMessage(initRes.data, 'Gagal memulai unggahan video.'));
      }
      return {
        uploadToken: initRes.data.uploadToken,
        uploadUrl: typeof initRes.data.uploadUrl === 'string' ? initRes.data.uploadUrl : '',
        chunkGranularity: Number(initRes.data.chunkGranularity) || 8 * 1024 * 1024,
      };
    };

    const session = await startUploadSession();
    let finalFileName = '';
    let finalFileUri = '';
    let finalMimeType = normalizedMime;
    let finalState = 'PROCESSING';

    const EIGHT_MIB = 8 * 1024 * 1024;
    const directChunkSize = session.chunkGranularity >= EIGHT_MIB ? session.chunkGranularity : EIGHT_MIB;
    let usedDirectUpload = false;

    if (session.uploadUrl) {
      let directHttpError: string | null = null;
      try {
        let offset = 0;

        while (offset < file.size) {
          const end = Math.min(file.size, offset + directChunkSize);
          const isFinal = end >= file.size;
          const slice = file.slice(offset, end);

          const directRes = await fetch(session.uploadUrl, {
            method: 'POST',
            headers: {
              'X-Goog-Upload-Offset': String(offset),
              'X-Goog-Upload-Command': isFinal ? 'upload, finalize' : 'upload',
            },
            body: slice,
          });

          if (!directRes.ok) {
            const errText = await directRes.text().catch(() => '');
            directHttpError = errText || `Unggahan ke Gemini ditolak (${directRes.status}).`;
            throw new Error(directHttpError);
          }

          offset = end;
          const pct = Math.round((offset / file.size) * 100);
          reportStatus(`Mengunggah video ${pct}%...`);

          if (isFinal) {
            const bodyData = (await directRes.json().catch(() => null)) as {
              file?: { name?: string; uri?: string; mimeType?: string; state?: string };
            } | null;

            if (bodyData?.file?.name && bodyData?.file?.uri) {
              finalFileName = bodyData.file.name;
              finalFileUri = bodyData.file.uri;
              finalMimeType = bodyData.file.mimeType || finalMimeType;
              finalState = bodyData.file.state || 'PROCESSING';
            } else {
              reportStatus('Menyelesaikan sesi unggahan video...');
              const resolveRes = await fetchApiJson(
                '/api/gemini-upload-chunk',
                {
                  upload_token: session.uploadToken,
                  offset: file.size,
                  is_final: true,
                  resolve_only: true,
                },
                'finalisasi unggahan video'
              );
              if (!resolveRes.ok) {
                throw new Error(
                  extractApiErrorMessage(resolveRes.data, 'Gagal memfinalisasi unggahan video.')
                );
              }
              finalFileName = String(resolveRes.data.fileName || '');
              finalFileUri = String(resolveRes.data.fileUri || '');
              finalMimeType = String(resolveRes.data.mimeType || finalMimeType);
              finalState = String(resolveRes.data.state || 'PROCESSING');
            }
          }
        }

        usedDirectUpload = true;
      } catch (err) {
        if (directHttpError) {
          throw err;
        }
        console.warn('Direct 8 MiB resumable upload failed:', err);
      }
    }

    if (!usedDirectUpload) {
      const fallbackSession = await startUploadSession();
      let binarySupported = true;
      let offset = 0;

      while (offset < file.size) {
        const end = Math.min(file.size, offset + directChunkSize);
        const isFinal = end >= file.size;
        const slice = file.slice(offset, end);

        let binRes: Response | null = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, 1200));
          }
          binRes = await fetch('/api/gemini-upload-binary', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/octet-stream',
              Accept: 'application/json',
              'X-Upload-Token': fallbackSession.uploadToken,
              'X-Upload-Offset': String(offset),
              'X-Upload-Final': isFinal ? 'true' : 'false',
            },
            body: slice,
          });
          if (binRes.status !== 502 && binRes.status !== 503) {
            break;
          }
        }
        if (!binRes) {
          throw new Error('Gagal mengunggah potongan media ke server.');
        }

        if (offset === 0 && (binRes.status === 404 || binRes.status === 405)) {
          binarySupported = false;
          break;
        }

        const binText = await binRes.text();
        let binData: Record<string, unknown> = {};
        try {
          binData = JSON.parse(binText) as Record<string, unknown>;
        } catch {
          throw new Error(
            binRes.status === 413
              ? 'Potongan unggahan melebihi batas proxy server. Kompres video ke 360p Ringan terlebih dahulu.'
              : `Server mengembalikan respons tidak valid saat mengunggah video (HTTP ${binRes.status}).`
          );
        }

        if (!binRes.ok) {
          throw new Error(extractApiErrorMessage(binData, 'Gagal mengunggah video.'));
        }

        offset = end;
        const pct = Math.round((offset / file.size) * 100);
        reportStatus(`Mengunggah video ${pct}%...`);

        if (isFinal) {
          finalFileName = String(binData.fileName || '');
          finalFileUri = String(binData.fileUri || '');
          finalMimeType = String(binData.mimeType || finalMimeType);
          finalState = String(binData.state || 'PROCESSING');
        }
      }

      if (!binarySupported) {
        if (file.size > 3 * 1024 * 1024) {
          throw new Error(
            'Browser gagal mengunggah langsung potongan 8 MiB ke server Gemini (periksa pemblokir iklan/ekstensi browser, atau kompres video ke 360p Ringan terlebih dahulu).'
          );
        }
        const chunkBase64 = await blobToBase64(file);
        const chunkRes = await fetchApiJson(
          '/api/gemini-upload-chunk',
          {
            upload_token: fallbackSession.uploadToken,
            offset: 0,
            is_final: true,
            chunk_base64: chunkBase64,
          },
          'mengunggah video'
        );
        if (!chunkRes.ok) {
          throw new Error(extractApiErrorMessage(chunkRes.data, 'Gagal mengunggah video.'));
        }
        reportStatus('Mengunggah video 100%...');
        finalFileName = String(chunkRes.data.fileName || '');
        finalFileUri = String(chunkRes.data.fileUri || '');
        finalMimeType = String(chunkRes.data.mimeType || finalMimeType);
        finalState = String(chunkRes.data.state || 'PROCESSING');
      }
    }

    if (!finalFileName || !finalFileUri) {
      throw new Error('Referensi file tidak diterima setelah unggahan selesai.');
    }

    // Poll stateless Gemini file readiness so Vercel serverless never wastes execution time waiting
    const deadline = Date.now() + 120_000;
    while (finalState !== 'ACTIVE') {
      if (finalState === 'FAILED') {
        throw new Error('Pemrosesan video di server Gemini gagal. Coba kompres video ke 360p/540p.');
      }
      if (Date.now() > deadline) {
        throw new Error('Waktu tunggu pemrosesan video habis. Coba gunakan video yang lebih ringkas.');
      }
      reportStatus('Memproses video & audio di server Gemini...');
      await new Promise((r) => setTimeout(r, 2000));
      const statusRes = await fetchApiJson(
        '/api/gemini-file-status',
        { file_name: finalFileName },
        'memeriksa status pemrosesan video',
        2
      );
      if (!statusRes.ok) {
        throw new Error(
          extractApiErrorMessage(statusRes.data, 'Gagal memeriksa status pemrosesan video.')
        );
      }
      finalState = String(statusRes.data.state || 'PROCESSING');
      if (typeof statusRes.data.uri === 'string' && statusRes.data.uri) {
        finalFileUri = statusRes.data.uri;
      }
    }

    return {
      fileName: finalFileName,
      fileUri: finalFileUri,
      mimeType: finalMimeType,
    };
  };

  const handleAnalyze = async (modeOverride?: InputMode) => {
    const activeMode = modeOverride ?? inputMode;
    const currentPlan = planRef.current;
    const shouldAudioLock = Boolean(currentPlan && audioLock);
    const lockedSegmentsPayload =
      shouldAudioLock && currentPlan
        ? currentPlan.segments.map((s) => ({
            segment_id: s.segment_id,
            start_time: s.start_time,
            end_time: s.end_time,
            duration: s.duration,
            transcript_excerpt: s.transcript_excerpt,
          }))
        : undefined;

    setErrorMsg(null);
    setIsAnalyzing(true);
    setIsPlaying(false);
    setAnalysisStatus(
      shouldAudioLock
        ? 'Menyusun ulang visual dengan Kunci Audio & Timing...'
        : 'Memulai analisis...'
    );

    try {
      let result: { ok: boolean; status: number; data: Record<string, unknown> };

      if (activeMode === 'video' && videoFile) {
        const fileToAnalyze = proxyFileForAnalysis || videoFile;
        const uploaded = await uploadVideoToGeminiResumable(fileToAnalyze);
        setAnalysisStatus(
          shouldAudioLock
            ? 'Menyelaraskan gaya visual baru tanpa mengubah timing audio...'
            : 'Menyusun rencana editing, caption & B-Roll dengan AI...'
        );
        result = await fetchApiJson(
          '/api/analyze-video',
          {
            file_uri: uploaded.fileUri,
            file_name: uploaded.fileName,
            mime_type: uploaded.mimeType,
            selected_style: selectedStyle,
            duration_sec: videoDuration ?? undefined,
            director_notes: directorNotes.trim(),
            audio_lock: shouldAudioLock,
            locked_segments: lockedSegmentsPayload,
          },
          'analisis video AI',
          1
        );
      } else {
        setAnalysisStatus(
          shouldAudioLock
            ? 'Menyelaraskan gaya visual baru tanpa mengubah timing segmen...'
            : 'Menganalisis transkrip & konteks visual...'
        );
        result = await fetchApiJson(
          '/api/analyze-video',
          {
            transcript,
            visual_context: visualContext,
            duration_sec: targetDuration,
            selected_style: selectedStyle,
            director_notes: directorNotes.trim(),
            audio_lock: shouldAudioLock,
            locked_segments: lockedSegmentsPayload,
          },
          'analisis transkrip AI',
          1
        );
      }

      if (!result.ok || !result.data.plan) {
        throw new Error(extractApiErrorMessage(result.data, 'Gagal menganalisis video.'));
      }

      const nextPlan = result.data.plan as EditingPlan;
      if (shouldAudioLock && currentPlan) {
        commitPlan(nextPlan, true);
      } else {
        clearHistory();
        setPlan(nextPlan);
      }
      const firstId = nextPlan.segments[0]?.segment_id ?? null;
      setSelectedSegmentId(firstId);
      handleRequestSeek(0, firstId ?? undefined);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan jaringan saat menghubungi server.';
      setErrorMsg(message);
    } finally {
      setIsAnalyzing(false);
      setAnalysisStatus('');
    }
  };

  const handleApplyStyleInstant = () => {
    if (!plan) return;
    const styled = applyStylePresetToPlan(plan, selectedStyle);
    commitPlan(styled, true);
  };

  const handleApplyThemePack = useCallback(
    (packId: StyleThemePackId) => {
      setSelectedStyle(packId);
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      commitPlan(applyStyleThemePackToPlan(currentPlan, packId), true);
    },
    [commitPlan]
  );

  const handleApplyExtractedCaptions = useCallback(
    (
      extracted: {
        fullTranscript: string;
        segments: Array<{
          segment_id: number;
          start_time: number;
          end_time: number;
          transcript_excerpt: string;
          caption_text: string;
          highlight_word: string;
        }>;
      },
      createIfMissing = true
    ) => {
      const currentPlan = planRef.current;
      if (currentPlan) {
        commitPlan((prev) => ({
          ...prev,
          segments: prev.segments.map((seg, idx) => {
            const match =
              extracted.segments.find((s) => s.segment_id === seg.segment_id) ||
              extracted.segments[idx];
            if (!match) return seg;
            return {
              ...seg,
              transcript_excerpt: match.transcript_excerpt || seg.transcript_excerpt,
              caption: {
                ...seg.caption,
                text: match.caption_text || seg.caption.text,
                highlight_word: match.highlight_word || seg.caption.highlight_word,
              },
            };
          }),
        }));
        return;
      }

      if (!createIfMissing) return;
      const dur =
        videoDuration && videoDuration > 0
          ? videoDuration
          : extracted.segments.length > 0
          ? extracted.segments[extracted.segments.length - 1].end_time
          : targetDuration || 18;
      const basePlan = createManualEditingPlan(dur, selectedStyle);
      const updatedSegments = basePlan.segments.map((seg, idx) => {
        const match = extracted.segments[idx];
        if (!match) return seg;
        return {
          ...seg,
          transcript_excerpt: match.transcript_excerpt || seg.transcript_excerpt,
          caption: {
            ...seg.caption,
            text: match.caption_text || seg.caption.text,
            highlight_word: match.highlight_word || seg.caption.highlight_word,
          },
        };
      });
      const { segments: synced, totalDuration } = recalculateSegmentTimeline(updatedSegments);
      const finalPlan: EditingPlan = {
        ...basePlan,
        total_duration_sec: totalDuration,
        segments: synced,
      };
      clearHistory();
      setPlan(finalPlan);
      const firstId = finalPlan.segments[0]?.segment_id ?? null;
      setSelectedSegmentId(firstId);
      handleRequestSeek(0, firstId ?? undefined);
    },
    [commitPlan, videoDuration, targetDuration, selectedStyle, clearHistory, handleRequestSeek]
  );

  const handleExtractCaptionsFromFootage = async (target: 'sidebar' | 'timeline') => {
    if (!videoFile) {
      setErrorMsg('Unggah file video atau audio mentah terlebih dahulu di panel Media untuk mengekstrak caption.');
      return;
    }

    setErrorMsg(null);
    setIsExtractingCaptions(true);
    setExtractCaptionStatus('Mengekstrak track audio...');

    try {
      const currentPlan = planRef.current;
      const existingSegmentsPayload =
        target === 'timeline' && currentPlan
          ? currentPlan.segments.map((s) => ({
              segment_id: s.segment_id,
              start_time: s.start_time,
              end_time: s.end_time,
              duration: s.duration,
            }))
          : undefined;

      const speechAudio = await extractCompactSpeechAudio(videoFile);
      let extractBody: Record<string, unknown>;

      if (speechAudio && speechAudio.canInline) {
        setExtractCaptionStatus('Mengunggah audio ringkas...');
        const audioBase64 = await blobToBase64(speechAudio.file);
        setExtractCaptionStatus('Mengekstrak ucapan...');
        extractBody = {
          audio_base64: audioBase64,
          mime_type: speechAudio.mimeType,
          duration_sec: videoDuration ?? (speechAudio.durationSec || undefined),
          existing_segments: existingSegmentsPayload,
        };
      } else {
        const mediaToUpload = speechAudio?.file || proxyFileForAnalysis || videoFile;
        const uploaded = await uploadVideoToGeminiResumable(mediaToUpload, setExtractCaptionStatus);
        setExtractCaptionStatus('Mengekstrak ucapan...');
        extractBody = {
          file_uri: uploaded.fileUri,
          file_name: uploaded.fileName,
          mime_type: uploaded.mimeType,
          duration_sec: videoDuration ?? (speechAudio?.durationSec || undefined),
          existing_segments: existingSegmentsPayload,
        };
      }

      const res = await fetchApiJson(
        '/api/extract-captions',
        extractBody,
        'ekstraksi caption dari footage',
        1
      );

      if (!res.ok) {
        throw new Error(extractApiErrorMessage(res.data, 'Gagal mengekstrak caption dari footage.'));
      }

      const fullTranscript = String(res.data.full_transcript || '').trim();
      const rawSegs = Array.isArray(res.data.segments) ? res.data.segments : [];
      const extractedSegments = rawSegs.map((item, idx) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        return {
          segment_id: Number(obj.segment_id ?? idx + 1),
          start_time: Number(obj.start_time ?? idx * 3),
          end_time: Number(obj.end_time ?? idx * 3 + 3),
          transcript_excerpt: String(obj.transcript_excerpt || ''),
          caption_text: String(obj.caption_text || ''),
          highlight_word: String(obj.highlight_word || ''),
        };
      });

      const payload = {
        fullTranscript,
        segments: extractedSegments,
      };
      setExtractedFootageCaptions(payload);
      if (fullTranscript) {
        setTranscript(fullTranscript);
      }

      if (target === 'timeline' && currentPlan) {
        handleApplyExtractedCaptions(payload, false);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Gagal mengekstrak caption dari footage.';
      setErrorMsg(message);
    } finally {
      setIsExtractingCaptions(false);
      setExtractCaptionStatus('');
    }
  };

  const handleCreateManualTimeline = () => {
    const dur =
      inputMode === 'video' && videoDuration && videoDuration > 0
        ? videoDuration
        : targetDuration || 18;
    const manualPlan = createManualEditingPlan(dur, selectedStyle);
    setErrorMsg(null);
    clearHistory();
    setPlan(manualPlan);
    const firstId = manualPlan.segments[0]?.segment_id ?? null;
    setSelectedSegmentId(firstId);
    handleRequestSeek(0, firstId ?? undefined);
  };

  const handleBeginTimelineDrag = useCallback(() => {
    const current = planRef.current;
    if (!current) return;
    const snapshot: HistorySnapshot = {
      plan: JSON.parse(JSON.stringify(current)) as EditingPlan,
      selectedSegmentId: selectedSegmentIdRef.current,
    };
    undoStackRef.current = [...undoStackRef.current.slice(-(MAX_HISTORY - 1)), snapshot];
    redoStackRef.current = [];
    syncHistoryCounts();
  }, [syncHistoryCounts]);

  const handleUpdateSegment = useCallback(
    (
      segmentId: number,
      updater: (seg: EditSegment) => EditSegment,
      recordHistory = true
    ) => {
      commitPlan(
        (prev) => ({
          ...prev,
          segments: prev.segments.map((seg) =>
            seg.segment_id === segmentId ? updater(seg) : seg
          ),
        }),
        recordHistory
      );
    },
    [commitPlan]
  );

  const remapBrollAssetsByOldIds = (oldIdsInNewOrder: Array<number | null>) => {
    setBrollAssets((prev) => {
      const next: Record<number, BRollAsset> = {};
      const nextFiles: Record<number, File> = {};
      const keptOldIds = new Set<number>();
      oldIdsInNewOrder.forEach((oldId, idx) => {
        if (oldId !== null && prev[oldId]) {
          next[idx + 1] = prev[oldId];
          nextFiles[idx + 1] = prev[oldId].file;
          keptOldIds.add(oldId);
        }
      });
      Object.entries(prev).forEach(([idStr, asset]) => {
        if (!keptOldIds.has(Number(idStr))) {
          URL.revokeObjectURL(asset.url);
        }
      });
      void replaceProjectBrollFiles(activeProjectIdRef.current, nextFiles);
      return next;
    });
  };

  const handleChangeSegmentDuration = (segmentId: number, nextDuration: number) => {
    commitPlan((prev) => {
      const updated = prev.segments.map((seg) => {
        if (seg.segment_id !== segmentId) return seg;
        const dur = Number(Math.max(0.2, Math.min(12, nextDuration)).toFixed(2));
        return {
          ...seg,
          duration: dur,
          end_time: Number((seg.start_time + dur).toFixed(2)),
          caption: {
            ...seg.caption,
            timing:
              typeof seg.caption.timing?.timeline_start_sec === 'number'
                ? freezeSubTrackGlobalTiming(seg, seg.caption.timing)
                : seg.caption.timing,
          },
          camera_motion: {
            ...seg.camera_motion,
            timing:
              typeof seg.camera_motion.timing?.timeline_start_sec === 'number'
                ? freezeSubTrackGlobalTiming(seg, seg.camera_motion.timing)
                : seg.camera_motion.timing,
          },
          b_roll: {
            ...seg.b_roll,
            timing:
              typeof seg.b_roll.timing?.timeline_start_sec === 'number'
                ? freezeSubTrackGlobalTiming(seg, seg.b_roll.timing)
                : seg.b_roll.timing,
          },
          sfx: {
            ...seg.sfx,
            timing:
              typeof seg.sfx.timing?.timeline_start_sec === 'number'
                ? freezeSubTrackGlobalTiming(seg, seg.sfx.timing)
                : seg.sfx.timing,
          },
        };
      });
      return {
        ...prev,
        total_duration_sec: computePlanTotalDuration({ ...prev, segments: updated }),
        segments: updated,
      };
    });
  };

  const handleMoveSegment = useCallback(
    (segmentId: number, nextStart: number, recordHistory = false) => {
      commitPlan((prev) => {
        const clampedStart = Number(Math.max(0, nextStart).toFixed(2));
        const segments = prev.segments.map((seg) => {
          if (seg.segment_id !== segmentId) return seg;
          return {
            ...seg,
            start_time: clampedStart,
            end_time: Number((clampedStart + seg.duration).toFixed(2)),
            caption: {
              ...seg.caption,
              timing:
                typeof seg.caption.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.caption.timing)
                  : seg.caption.timing,
            },
            camera_motion: {
              ...seg.camera_motion,
              timing:
                typeof seg.camera_motion.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.camera_motion.timing)
                  : seg.camera_motion.timing,
            },
            b_roll: {
              ...seg.b_roll,
              timing:
                typeof seg.b_roll.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.b_roll.timing)
                  : seg.b_roll.timing,
            },
            sfx: {
              ...seg.sfx,
              timing:
                typeof seg.sfx.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.sfx.timing)
                  : seg.sfx.timing,
            },
          };
        });
        const nextPlan = { ...prev, segments };
        return {
          ...nextPlan,
          total_duration_sec: computePlanTotalDuration(nextPlan),
        };
      }, recordHistory);
    },
    [commitPlan]
  );

  const handleResizeSegmentIndependent = useCallback(
    (
      segmentId: number,
      _edge: 'left' | 'right',
      nextStart: number,
      nextDuration: number,
      recordHistory = false
    ) => {
      commitPlan((prev) => {
        const start = Number(Math.max(0, nextStart).toFixed(2));
        const dur = Number(Math.min(12, Math.max(0.2, nextDuration)).toFixed(2));
        const segments = prev.segments.map((seg) => {
          if (seg.segment_id !== segmentId) return seg;
          return {
            ...seg,
            start_time: start,
            duration: dur,
            end_time: Number((start + dur).toFixed(2)),
            caption: {
              ...seg.caption,
              timing:
                typeof seg.caption.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.caption.timing)
                  : seg.caption.timing,
            },
            camera_motion: {
              ...seg.camera_motion,
              timing:
                typeof seg.camera_motion.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.camera_motion.timing)
                  : seg.camera_motion.timing,
            },
            b_roll: {
              ...seg.b_roll,
              timing:
                typeof seg.b_roll.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.b_roll.timing)
                  : seg.b_roll.timing,
            },
            sfx: {
              ...seg.sfx,
              timing:
                typeof seg.sfx.timing?.timeline_start_sec === 'number'
                  ? freezeSubTrackGlobalTiming(seg, seg.sfx.timing)
                  : seg.sfx.timing,
            },
          };
        });
        const nextPlan = { ...prev, segments };
        return {
          ...nextPlan,
          total_duration_sec: computePlanTotalDuration(nextPlan),
        };
      }, recordHistory);
    },
    [commitPlan]
  );

  const handleUpdateSubTrackGlobal = useCallback(
    (
      segmentId: number,
      track: 'caption' | 'motion' | 'broll' | 'sfx',
      nextStart: number,
      nextDuration: number,
      recordHistory = false
    ) => {
      const start = Number(Math.max(0, nextStart).toFixed(2));
      const dur = Number(Math.max(0.25, nextDuration).toFixed(2));
      const nextTiming = {
        offset_sec: 0,
        duration_sec: dur,
        timeline_start_sec: start,
      };
      commitPlan((prev) => {
        const segments = prev.segments.map((seg) => {
          if (seg.segment_id !== segmentId) return seg;
          switch (track) {
            case 'caption':
              return { ...seg, caption: { ...seg.caption, timing: nextTiming } };
            case 'motion':
              return { ...seg, camera_motion: { ...seg.camera_motion, timing: nextTiming } };
            case 'broll':
              return { ...seg, b_roll: { ...seg.b_roll, timing: nextTiming } };
            case 'sfx':
              return { ...seg, sfx: { ...seg.sfx, timing: nextTiming } };
          }
        });
        const nextPlan = { ...prev, segments };
        return {
          ...nextPlan,
          total_duration_sec: computePlanTotalDuration(nextPlan),
        };
      }, recordHistory);
    },
    [commitPlan]
  );

  const handleUpdateBgmTiming = useCallback(
    (nextTiming: BgmTimingConfig | undefined, recordHistory = false) => {
      setAudioMix((prev) => ({
        ...prev,
        bgmTiming: nextTiming,
      }));
      if (recordHistory && planRef.current) {
        commitPlan(
          (prev) => ({
            ...prev,
            audio_mix: {
              ...(prev.audio_mix ?? audioMix),
              bgmTiming: nextTiming,
            },
          }),
          true
        );
      }
    },
    [audioMix, commitPlan]
  );

  const handleUpdateVideoClips = useCallback(
    (nextClips: VideoClip[], recordHistory = true) => {
      const sorted = [...nextClips].sort(
        (a, b) => (a.layer ?? 0) - (b.layer ?? 0) || a.timeline_start - b.timeline_start
      );
      commitPlan((prev) => {
        const nextPlan: EditingPlan = { ...prev, video_clips: sorted };
        return {
          ...nextPlan,
          total_duration_sec: computePlanTotalDuration(nextPlan, sorted),
        };
      }, recordHistory);
    },
    [commitPlan]
  );

  const handleAddFootageLayer = useCallback(() => {
    const currentPlan = planRef.current;
    if (!currentPlan) return;
    const clips = getEffectiveVideoClips(
      currentPlan,
      videoDuration && videoDuration > 0 ? videoDuration : currentPlan.total_duration_sec
    );
    const layers = getEffectiveFootageLayers(currentPlan, clips);
    if (layers.length >= 5) {
      setCloudBanner({
        tone: 'warning',
        text: 'Maksimal 5 layer footage agar timeline tetap rapi & ringan.',
      });
      return;
    }
    const maxLayer = layers.reduce((m, l) => Math.max(m, l.layer), 0);
    const nextLayerIdx = maxLayer + 1;
    const nextLayers: FootageTrackMeta[] = [
      ...layers.map((l) => ({ ...l })),
      {
        layer: nextLayerIdx,
        name: getDefaultFootageLayerName(nextLayerIdx),
        visible: true,
        muted: false,
      },
    ].sort((a, b) => a.layer - b.layer);
    commitPlan(
      {
        ...currentPlan,
        footage_layers: nextLayers,
      },
      true
    );
    setActiveTrack('footage');
    setCloudBanner({
      tone: 'success',
      text: `Track ${getDefaultFootageLayerName(nextLayerIdx)} ditambahkan. Klik "+ Video" pada track tersebut untuk mengunggah file video.`,
    });
  }, [commitPlan, videoDuration]);

  const handleRemoveFootageLayer = useCallback(
    (layer: number) => {
      if (layer <= 0) return;
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      const clips = getEffectiveVideoClips(
        currentPlan,
        videoDuration && videoDuration > 0 ? videoDuration : currentPlan.total_duration_sec
      );
      const layers = getEffectiveFootageLayers(currentPlan, clips);
      const nextLayers = layers
        .filter((l) => l.layer !== layer)
        .sort((a, b) => a.layer - b.layer);
      const remainingClips = clips.filter((c) => (c.layer ?? 0) !== layer);
      commitPlan(
        {
          ...currentPlan,
          footage_layers: nextLayers,
          video_clips: remainingClips,
          total_duration_sec: computePlanTotalDuration(currentPlan, remainingClips),
        },
        true
      );
      if (selectedClipIdRef.current !== null && !remainingClips.some((c) => c.clip_id === selectedClipIdRef.current)) {
        setSelectedClipId(remainingClips[0]?.clip_id ?? null);
      }
    },
    [commitPlan, videoDuration]
  );

  const handleToggleFootageLayerVisibility = useCallback(
    (layer: number) => {
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      const clips = getEffectiveVideoClips(
        currentPlan,
        videoDuration && videoDuration > 0 ? videoDuration : currentPlan.total_duration_sec
      );
      const layers = getEffectiveFootageLayers(currentPlan, clips);
      const nextLayers = layers
        .map((l) => (l.layer === layer ? { ...l, visible: l.visible === false ? true : false } : { ...l }))
        .sort((a, b) => a.layer - b.layer);
      commitPlan(
        {
          ...currentPlan,
          footage_layers: nextLayers,
        },
        true
      );
    },
    [commitPlan, videoDuration]
  );

  const handleUploadFootageVideo = useCallback(
    async (layer: number, file: File, targetClipId?: number) => {
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      if (!file.type.startsWith('video/')) {
        setCloudBanner({
          tone: 'error',
          text: 'File harus berupa video (MP4, WebM, MOV).',
        });
        return;
      }

      const url = URL.createObjectURL(file);
      const detectedDur = await new Promise<number>((resolve) => {
        const probe = document.createElement('video');
        probe.preload = 'metadata';
        probe.muted = true;
        const done = (val: number) => {
          probe.onloadedmetadata = null;
          probe.onerror = null;
          probe.src = '';
          resolve(Number.isFinite(val) && val > 0.2 ? Number(val.toFixed(2)) : 6);
        };
        probe.onloadedmetadata = () => done(probe.duration);
        probe.onerror = () => done(6);
        probe.src = url;
      });

      const mediaId = `fvid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const asset: FootageMediaAsset = {
        id: mediaId,
        file,
        url,
        name: file.name,
        duration: detectedDur,
      };
      setFootageMediaAssets((prev) => ({ ...prev, [mediaId]: asset }));

      const latestPlan = planRef.current;
      if (!latestPlan) return;
      const clips = getEffectiveVideoClips(
        latestPlan,
        videoDuration && videoDuration > 0 ? videoDuration : latestPlan.total_duration_sec
      );
      const layers = getEffectiveFootageLayers(latestPlan, clips);
      const ensuredLayers = layers.some((l) => l.layer === layer)
        ? layers
        : [
            ...layers,
            { layer, name: getDefaultFootageLayerName(layer), visible: true, muted: false },
          ];
      const sortedLayers = [...ensuredLayers].sort((a, b) => a.layer - b.layer);

      if (typeof targetClipId === 'number') {
        const nextClips = clips.map((c) => {
          if (c.clip_id !== targetClipId) return c;
          const rate = Math.min(4, Math.max(0.25, c.playback_rate ?? 1));
          const nextDur = Number(Math.max(0.4, Math.min(detectedDur / rate, c.duration)).toFixed(2));
          return {
            ...c,
            media_id: mediaId,
            media_name: file.name,
            source_start: 0,
            source_end: Number(Math.min(detectedDur, nextDur * rate).toFixed(2)),
            duration: nextDur,
          };
        });
        commitPlan(
          {
            ...latestPlan,
            footage_layers: sortedLayers,
            video_clips: nextClips,
            total_duration_sec: computePlanTotalDuration(latestPlan, nextClips),
          },
          true
        );
        setSelectedClipId(targetClipId);
      } else {
        const layerClips = clips
          .filter((c) => (c.layer ?? 0) === layer)
          .sort((a, b) => a.timeline_start - b.timeline_start);
        const playhead = playbackBus.getTime();
        const maxLayerEnd = layerClips.reduce(
          (m, c) => Math.max(m, c.timeline_start + c.duration),
          0
        );
        const overlapsPlayhead = layerClips.some(
          (c) => playhead >= c.timeline_start - 0.05 && playhead < c.timeline_start + c.duration + 0.05
        );
        const startAt = Number(
          (layerClips.length === 0 ? Math.max(0, playhead) : overlapsPlayhead ? maxLayerEnd : Math.max(0, playhead)).toFixed(2)
        );
        const maxId = clips.reduce((acc, c) => Math.max(acc, c.clip_id), 0);
        const newId = maxId + 1;
        const shortName = file.name.replace(/\.[^/.]+$/, '').slice(0, 22);
        const newClip: VideoClip = {
          clip_id: newId,
          timeline_start: startAt,
          duration: detectedDur,
          source_start: 0,
          source_end: detectedDur,
          playback_rate: 1,
          muted: layer > 0,
          label: shortName || `Footage #${newId}`,
          layer,
          media_id: mediaId,
          media_name: file.name,
        };
        const nextClips = [...clips, newClip].sort(
          (a, b) => (a.layer ?? 0) - (b.layer ?? 0) || a.timeline_start - b.timeline_start
        );
        commitPlan(
          {
            ...latestPlan,
            footage_layers: sortedLayers,
            video_clips: nextClips,
            total_duration_sec: computePlanTotalDuration(latestPlan, nextClips),
          },
          true
        );
        setSelectedClipId(newId);
        handleRequestSeek(startAt + 0.01);
      }

      setActiveTrack('footage');
      setCloudBanner({
        tone: 'success',
        text: `Video "${file.name}" (${detectedDur.toFixed(1)}s) ditambahkan ke ${getDefaultFootageLayerName(layer)}.`,
      });
    },
    [commitPlan, handleRequestSeek, videoDuration]
  );

  const handleDeleteVideoClip = useCallback(
    (clipId: number) => {
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      const clips = getEffectiveVideoClips(
        currentPlan,
        videoDuration && videoDuration > 0 ? videoDuration : currentPlan.total_duration_sec
      );
      const idx = clips.findIndex((c) => c.clip_id === clipId);
      if (idx < 0) return;
      const remaining = clips.filter((c) => c.clip_id !== clipId);
      commitPlan(
        {
          ...currentPlan,
          video_clips: remaining,
          total_duration_sec: computePlanTotalDuration(currentPlan, remaining),
        },
        true
      );
      const fallback = remaining[Math.min(idx, remaining.length - 1)] || remaining[0] || null;
      setSelectedClipId(fallback ? fallback.clip_id : null);
    },
    [commitPlan, videoDuration]
  );

  const handleDuplicateVideoClip = useCallback(
    (clipId: number) => {
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      const clips = getEffectiveVideoClips(
        currentPlan,
        videoDuration && videoDuration > 0 ? videoDuration : currentPlan.total_duration_sec
      );
      const src = clips.find((c) => c.clip_id === clipId);
      if (!src) return;
      const srcLayer = src.layer ?? 0;
      const sameLayerClips = clips.filter((c) => (c.layer ?? 0) === srcLayer);
      const maxId = clips.reduce((acc, c) => Math.max(acc, c.clip_id), 0);
      const maxLayerEnd = sameLayerClips.reduce(
        (acc, c) => Math.max(acc, c.timeline_start + c.duration),
        0
      );
      const desiredStart = Number((src.timeline_start + src.duration).toFixed(2));
      const hasOverlap = sameLayerClips.some(
        (c) =>
          c.clip_id !== src.clip_id &&
          c.timeline_start < desiredStart + src.duration - 0.01 &&
          c.timeline_start + c.duration > desiredStart + 0.01
      );
      const nextStart = hasOverlap ? Number(maxLayerEnd.toFixed(2)) : desiredStart;
      const newId = maxId + 1;
      const clone: VideoClip = {
        ...src,
        clip_id: newId,
        timeline_start: nextStart,
        label: `${src.label || `Footage #${newId}`} (Salinan)`,
        layer: srcLayer,
      };
      const nextClips = [...clips, clone].sort(
        (a, b) => (a.layer ?? 0) - (b.layer ?? 0) || a.timeline_start - b.timeline_start
      );
      commitPlan(
        {
          ...currentPlan,
          video_clips: nextClips,
          total_duration_sec: computePlanTotalDuration(currentPlan, nextClips),
        },
        true
      );
      setSelectedClipId(newId);
      handleRequestSeek(nextStart + 0.01);
    },
    [commitPlan, handleRequestSeek, videoDuration]
  );

  const handleResetVideoClips = useCallback(() => {
    const currentPlan = planRef.current;
    if (!currentPlan) return;
    const nextPlan: EditingPlan = { ...currentPlan };
    delete nextPlan.video_clips;
    delete nextPlan.footage_layers;
    nextPlan.total_duration_sec = computePlanTotalDuration(nextPlan);
    commitPlan(nextPlan, true);
    setSelectedClipId(1);
    handleRequestSeek(0);
  }, [commitPlan, handleRequestSeek]);

  const handleResizeSegmentEdge = useCallback(
    (
      segmentId: number,
      edge: 'left' | 'right',
      nextDuration: number,
      recordHistory = false
    ) => {
      commitPlan((prev) => {
        const idx = prev.segments.findIndex((s) => s.segment_id === segmentId);
        if (idx < 0) return prev;

        const updated = prev.segments.map((s) => ({ ...s }));
        if (edge === 'right' || idx === 0) {
          updated[idx] = { ...updated[idx], duration: nextDuration };
        } else {
          const prevSeg = updated[idx - 1];
          const currSeg = updated[idx];
          const pairTotal = prevSeg.duration + currSeg.duration;
          const minCurr = Math.max(0.5, pairTotal - 12);
          const maxCurr = Math.min(12, pairTotal - 0.5);
          const clampedCurr = Number(
            Math.min(maxCurr, Math.max(minCurr, nextDuration)).toFixed(2)
          );
          const clampedPrev = Number((pairTotal - clampedCurr).toFixed(2));
          updated[idx - 1] = { ...prevSeg, duration: clampedPrev };
          updated[idx] = { ...currSeg, duration: clampedCurr };
        }

        const { segments, totalDuration } = recalculateSegmentTimeline(updated);
        return {
          ...prev,
          total_duration_sec: totalDuration,
          segments,
        };
      }, recordHistory);
    },
    [commitPlan]
  );

  const handleInsertSegmentAfter = (segmentId: number) => {
    if (!plan) return;
    const idx = plan.segments.findIndex((s) => s.segment_id === segmentId);
    if (idx < 0) return;

    const newSeg: EditSegment = {
      segment_id: 0,
      start_time: 0,
      end_time: 3,
      duration: 3,
      transcript_excerpt: 'Segmen tambahan — sunting teks ucapan dan caption di Inspektor.',
      intonation_mood: 'transisi',
      transition: 'none',
      playback_rate: 1,
      caption: {
        text: 'POIN BARU INI',
        highlight_word: 'BARU',
        animation: 'pop_scale',
        position: plan.segments[idx].caption.position,
        box_style: plan.segments[idx].caption.box_style ?? 'none',
        font_scale: plan.segments[idx].caption.font_scale ?? 1,
      },
      camera_motion: {
        type: 'zoom_in',
        intensity: 0.6,
        trigger_reason: 'Segmen sisipan manual.',
      },
      b_roll: {
        needed: false,
        stock_search_query_en: '',
        visual_note: 'Kamera pembicara utama.',
        motion_graphic: {
          template: 'none',
          kicker: '',
          title: '',
          highlight_text: '',
          metric_value: '',
          metric_label: '',
          chart_direction: 'up',
          compare_left: '',
          compare_right: '',
        },
      },
      sfx: {
        type: 'whoosh',
        sync_point: 'start',
        volume_db: -8,
      },
    };

    const rawNext = [
      ...plan.segments.slice(0, idx + 1),
      newSeg,
      ...plan.segments.slice(idx + 1),
    ];
    const oldIdsInNewOrder: Array<number | null> = [
      ...plan.segments.slice(0, idx + 1).map((s) => s.segment_id),
      null,
      ...plan.segments.slice(idx + 1).map((s) => s.segment_id),
    ];
    const { segments, totalDuration } = recalculateSegmentTimeline(rawNext);
    remapBrollAssetsByOldIds(oldIdsInNewOrder);
    commitPlan({ ...plan, total_duration_sec: totalDuration, segments });
    const inserted = segments[idx + 1];
    if (inserted) {
      setSelectedSegmentId(inserted.segment_id);
      handleRequestSeek(inserted.start_time + 0.01, inserted.segment_id);
    }
  };

  const handleDuplicateSegment = (segmentId: number) => {
    if (!plan) return;
    const idx = plan.segments.findIndex((s) => s.segment_id === segmentId);
    if (idx < 0) return;

    const source = plan.segments[idx];
    const copySeg: EditSegment = JSON.parse(JSON.stringify(source)) as EditSegment;
    const rawNext = [
      ...plan.segments.slice(0, idx + 1),
      copySeg,
      ...plan.segments.slice(idx + 1),
    ];
    const oldIdsInNewOrder: Array<number | null> = [
      ...plan.segments.slice(0, idx + 1).map((s) => s.segment_id),
      null,
      ...plan.segments.slice(idx + 1).map((s) => s.segment_id),
    ];
    const { segments, totalDuration } = recalculateSegmentTimeline(rawNext);
    remapBrollAssetsByOldIds(oldIdsInNewOrder);
    commitPlan({ ...plan, total_duration_sec: totalDuration, segments });
    const duplicated = segments[idx + 1];
    if (duplicated) {
      setSelectedSegmentId(duplicated.segment_id);
      handleRequestSeek(duplicated.start_time + 0.01, duplicated.segment_id);
    }
  };

  const handleDeleteSegment = (segmentId: number) => {
    if (!plan || plan.segments.length <= 1) return;
    const idx = plan.segments.findIndex((s) => s.segment_id === segmentId);
    if (idx < 0) return;

    const remaining = plan.segments.filter((s) => s.segment_id !== segmentId);
    const oldIdsInNewOrder = remaining.map((s) => s.segment_id);
    const { segments, totalDuration } = recalculateSegmentTimeline(remaining);
    remapBrollAssetsByOldIds(oldIdsInNewOrder);
    commitPlan({ ...plan, total_duration_sec: totalDuration, segments });
    const nextFocus = segments[Math.min(idx, segments.length - 1)];
    if (nextFocus) {
      setSelectedSegmentId(nextFocus.segment_id);
      handleRequestSeek(nextFocus.start_time + 0.01, nextFocus.segment_id);
    }
  };

  const handleSplitAtPlayhead = useCallback(
    (trackOverride?: TimelineTrackType) => {
      const track = trackOverride ?? activeTrack;
      const currentPlan = planRef.current;
      if (!currentPlan) return;

      const cursorTime = playbackBus.getTime();

      if (track === 'footage') {
        const clips = getEffectiveVideoClips(
          currentPlan,
          videoDuration && videoDuration > 0 ? videoDuration : currentPlan.total_duration_sec
        );
        if (clips.length === 0) return;
        const selClipId = selectedClipIdRef.current;
        const selectedCandidate = clips.find((c) => c.clip_id === selClipId);
        let targetClip =
          selectedCandidate &&
          cursorTime >= selectedCandidate.timeline_start &&
          cursorTime < selectedCandidate.timeline_start + selectedCandidate.duration
            ? selectedCandidate
            : [...clips]
                .sort((a, b) => (b.layer ?? 0) - (a.layer ?? 0))
                .find((c) => cursorTime >= c.timeline_start && cursorTime < c.timeline_start + c.duration);
        if (!targetClip) {
          targetClip = selectedCandidate || clips[0];
        }
        if (!targetClip) return;
        if (targetClip.duration < 0.4) {
          setCloudBanner({
            tone: 'warning',
            text: 'Durasi klip footage minimal 0.4 detik untuk dipotong (Split).',
          });
          return;
        }
        const rawOffset = cursorTime - targetClip.timeline_start;
        const splitOffset =
          rawOffset >= 0.2 && rawOffset <= targetClip.duration - 0.2
            ? rawOffset
            : targetClip.duration / 2;
        const durA = Number(splitOffset.toFixed(2));
        const durB = Number((targetClip.duration - durA).toFixed(2));
        const rate = Math.min(4, Math.max(0.25, targetClip.playback_rate ?? 1));
        const splitSource = Number(
          Math.min(targetClip.source_end - 0.1, targetClip.source_start + durA * rate).toFixed(2)
        );
        const maxId = clips.reduce((acc, c) => Math.max(acc, c.clip_id), 0);
        const newId = maxId + 1;
        const clipA: VideoClip = {
          ...targetClip,
          duration: durA,
          source_end: splitSource,
        };
        const clipB: VideoClip = {
          ...targetClip,
          clip_id: newId,
          timeline_start: Number((targetClip.timeline_start + durA).toFixed(2)),
          duration: durB,
          source_start: splitSource,
          label: targetClip.media_name
            ? `${targetClip.media_name.replace(/\.[^/.]+$/, '').slice(0, 18)} #${newId}`
            : `Footage #${newId}`,
        };
        const nextClips = clips
          .flatMap((c) => (c.clip_id === targetClip.clip_id ? [clipA, clipB] : [c]))
          .sort((a, b) => (a.layer ?? 0) - (b.layer ?? 0) || a.timeline_start - b.timeline_start);
        commitPlan(
          {
            ...currentPlan,
            video_clips: nextClips,
            total_duration_sec: computePlanTotalDuration(currentPlan, nextClips),
          },
          true
        );
        setSelectedClipId(newId);
        handleRequestSeek(clipB.timeline_start + 0.01);
        return;
      }

      if (track === 'bgm' || currentPlan.segments.length === 0) return;

      let idx = currentPlan.segments.findIndex(
        (s) => cursorTime >= s.start_time && cursorTime < s.end_time
      );
      if (idx < 0) {
        const selId = selectedSegmentIdRef.current;
        idx = selId
          ? currentPlan.segments.findIndex((s) => s.segment_id === selId)
          : 0;
      }
      if (idx < 0) idx = 0;

      const targetSeg = currentPlan.segments[idx];
      if (!targetSeg) return;

      if (targetSeg.duration < 0.4) {
        setCloudBanner({
          tone: 'warning',
          text: 'Durasi segmen minimal 0.4 detik agar bisa dipotong (Split).',
        });
        return;
      }

      const rawOffset = cursorTime - targetSeg.start_time;
      // If playhead sits right on segment start/end edge, split cleanly in the middle
      const splitOffset =
        rawOffset >= 0.2 && rawOffset <= targetSeg.duration - 0.2
          ? Math.min(targetSeg.duration - 0.2, Math.max(0.2, rawOffset))
          : targetSeg.duration / 2;

      const durA = Number(splitOffset.toFixed(2));
      const durB = Number((targetSeg.duration - durA).toFixed(2));

      const words = targetSeg.caption.text.trim().split(/\s+/).filter(Boolean);
      const midWord = Math.ceil(words.length / 2);
      const shouldSplitCaptionWords = track === 'segment' || track === 'caption';
      const captionA =
        shouldSplitCaptionWords && words.length >= 2
          ? words.slice(0, midWord).join(' ')
          : targetSeg.caption.text;
      const captionB =
        shouldSplitCaptionWords && words.length >= 2
          ? words.slice(midWord).join(' ')
          : targetSeg.caption.text;

      const splitTimingWindow = (
        rawTiming: EditSegment['caption']['timing']
      ): { a: EditSegment['caption']['timing']; b: EditSegment['caption']['timing'] } => {
        if (!rawTiming) return { a: undefined, b: undefined };
        if (typeof rawTiming.timeline_start_sec === 'number') {
          const g = resolveGlobalTrackRange(targetSeg, rawTiming);
          const splitAt = targetSeg.start_time + durA;
          if (splitAt > g.start + 0.25 && splitAt < g.end - 0.25) {
            return {
              a: {
                offset_sec: 0,
                duration_sec: Number((splitAt - g.start).toFixed(2)),
                timeline_start_sec: g.start,
              },
              b: {
                offset_sec: 0,
                duration_sec: Number((g.end - splitAt).toFixed(2)),
                timeline_start_sec: Number(splitAt.toFixed(2)),
              },
            };
          }
          return { a: rawTiming, b: undefined };
        }
        const win = clampTrackTiming(rawTiming, targetSeg.duration);
        const aEnd = Math.min(durA, win.end);
        const aTiming =
          win.offset < durA && aEnd - win.offset >= 0.15
            ? normalizeTrackTiming(
                { offset_sec: win.offset, duration_sec: aEnd - win.offset },
                durA
              )
            : undefined;
        const bStart = Math.max(0, win.offset - durA);
        const bEnd = Math.max(0, win.end - durA);
        const bTiming =
          bEnd - bStart >= 0.15
            ? normalizeTrackTiming({ offset_sec: bStart, duration_sec: bEnd - bStart }, durB)
            : undefined;
        return { a: aTiming, b: bTiming };
      };

      const capTimings = splitTimingWindow(targetSeg.caption.timing);
      const motionTimings = splitTimingWindow(targetSeg.camera_motion.timing);
      const brollTimings = splitTimingWindow(targetSeg.b_roll.timing);
      const sfxTimings = splitTimingWindow(targetSeg.sfx.timing);

      const segA: EditSegment = {
        ...(JSON.parse(JSON.stringify(targetSeg)) as EditSegment),
        duration: durA,
        end_time: Number((targetSeg.start_time + durA).toFixed(2)),
        caption: {
          ...targetSeg.caption,
          text: captionA,
          timing: capTimings.a,
        },
        camera_motion: {
          ...targetSeg.camera_motion,
          timing: motionTimings.a,
        },
        b_roll: {
          ...JSON.parse(JSON.stringify(targetSeg.b_roll)),
          timing: brollTimings.a,
        },
        sfx: {
          ...targetSeg.sfx,
          timing: sfxTimings.a,
        },
      };

      const segB: EditSegment = {
        ...(JSON.parse(JSON.stringify(targetSeg)) as EditSegment),
        start_time: Number((targetSeg.start_time + durA).toFixed(2)),
        duration: durB,
        end_time: Number((targetSeg.start_time + durA + durB).toFixed(2)),
        caption: {
          ...targetSeg.caption,
          text: captionB,
          timing: capTimings.b,
        },
        camera_motion: {
          ...targetSeg.camera_motion,
          timing: motionTimings.b,
        },
        b_roll: {
          ...JSON.parse(JSON.stringify(targetSeg.b_roll)),
          needed: track === 'broll' ? true : targetSeg.b_roll.needed,
          timing: brollTimings.b,
        },
        sfx: {
          ...targetSeg.sfx,
          type: track === 'sfx' ? targetSeg.sfx.type : 'none',
          timing: track === 'sfx' ? sfxTimings.b : undefined,
        },
      };

      const rawNext = [
        ...currentPlan.segments.slice(0, idx),
        segA,
        segB,
        ...currentPlan.segments.slice(idx + 1),
      ];
      const oldIdsInNewOrder: Array<number | null> = [
        ...currentPlan.segments.slice(0, idx + 1).map((s) => s.segment_id),
        null,
        ...currentPlan.segments.slice(idx + 1).map((s) => s.segment_id),
      ];

      const { segments } = recalculateSegmentTimeline(rawNext, { preserveStartTimes: true });
      const existingBrollAsset = brollAssetsRef.current[targetSeg.segment_id];
      remapBrollAssetsByOldIds(oldIdsInNewOrder);
      if (track === 'broll' && existingBrollAsset) {
        const clonedUrl = URL.createObjectURL(existingBrollAsset.file);
        setBrollAssets((prev) => ({
          ...prev,
          [idx + 2]: {
            file: existingBrollAsset.file,
            url: clonedUrl,
            kind: existingBrollAsset.kind,
          },
        }));
      }
      const nextPlan: EditingPlan = { ...currentPlan, segments };
      commitPlan(
        {
          ...nextPlan,
          total_duration_sec: computePlanTotalDuration(nextPlan),
        },
        true
      );

      const createdSecond = segments[idx + 1];
      if (createdSecond) {
        setSelectedSegmentId(createdSecond.segment_id);
        handleRequestSeek(createdSecond.start_time + 0.01, createdSecond.segment_id);
      }
    },
    [activeTrack, commitPlan, handleRequestSeek, videoDuration]
  );

  const handleUndo = useCallback(() => {
    const current = planRef.current;
    if (!current || undoStackRef.current.length === 0) return;

    const prevSnapshot = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [
      ...redoStackRef.current.slice(-(MAX_HISTORY - 1)),
      {
        plan: JSON.parse(JSON.stringify(current)) as EditingPlan,
        selectedSegmentId: selectedSegmentIdRef.current,
      },
    ];
    syncHistoryCounts();
    setPlan(prevSnapshot.plan);
    setSelectedSegmentId(prevSnapshot.selectedSegmentId);
  }, [syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    const current = planRef.current;
    if (!current || redoStackRef.current.length === 0) return;

    const nextSnapshot = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(MAX_HISTORY - 1)),
      {
        plan: JSON.parse(JSON.stringify(current)) as EditingPlan,
        selectedSegmentId: selectedSegmentIdRef.current,
      },
    ];
    syncHistoryCounts();
    setPlan(nextSnapshot.plan);
    setSelectedSegmentId(nextSnapshot.selectedSegmentId);
  }, [syncHistoryCounts]);

  const handleUpdateColorFilter = useCallback(
    (nextFilter: ColorFilterConfig) => {
      commitPlan((prev) => ({
        ...prev,
        color_filter: nextFilter,
      }));
    },
    [commitPlan]
  );

  const handleSelectBgm = useCallback((file: File | null) => {
    setBgmFile(file);
    setAudioMix((prev) => ({
      ...prev,
      bgmName: file ? file.name : undefined,
    }));
    const projId = activeProjectIdRef.current;
    if (file) {
      void saveMediaFile(projectBgmKey(projId), file).then(() => {
        void getProjectMediaSizeBytes(projId).then((bytes) => {
          setLibraryProjects(updateProjectMediaSize(projId, bytes));
        });
      });
    } else {
      void deleteMediaFile(projectBgmKey(projId)).then(() => {
        void getProjectMediaSizeBytes(projId).then((bytes) => {
          setLibraryProjects(updateProjectMediaSize(projId, bytes));
        });
      });
    }
  }, []);

  const handleNarratorProviderChange = useCallback((nextProvider: NarratorProviderId) => {
    setAudioMix((prev) => ({
      ...prev,
      narratorProvider: nextProvider,
      narratorVoiceId: resolveVoiceForProvider(
        nextProvider,
        prev.narratorProvider === nextProvider ? prev.narratorVoiceId : getDefaultVoiceForProvider(nextProvider)
      ),
    }));
    setNarratorError(null);
  }, []);

  const handleNarratorVoiceChange = useCallback((nextVoiceId: NarratorVoiceId) => {
    setAudioMix((prev) => ({
      ...prev,
      narratorVoiceId: nextVoiceId,
    }));
  }, []);

  const handleNarratorRateChange = useCallback((ratePercent: number) => {
    setAudioMix((prev) => ({
      ...prev,
      narratorRatePercent: ratePercent,
    }));
  }, []);

  const handleNarratorPitchChange = useCallback((pitchPercent: number) => {
    setAudioMix((prev) => ({
      ...prev,
      narratorPitchPercent: pitchPercent,
    }));
  }, []);

  const handleNarratorCustomVoiceIdChange = useCallback((voiceId: string) => {
    setAudioMix((prev) => ({
      ...prev,
      narratorCustomVoiceId: voiceId,
    }));
  }, []);

  const handleCancelNarratorBatch = useCallback(() => {
    if (narratorAbortRef.current) {
      narratorAbortRef.current.abort();
      narratorAbortRef.current = null;
    }
  }, []);

  const handleClearNarrator = useCallback(() => {
    if (narratorAbortRef.current) {
      narratorAbortRef.current.abort();
      narratorAbortRef.current = null;
    }
    if (narratorPreviewAudioRef.current) {
      narratorPreviewAudioRef.current.pause();
      narratorPreviewAudioRef.current = null;
    }
    setNarratorClips((prev) => {
      Object.values(prev).forEach((clip) => {
        try {
          URL.revokeObjectURL(clip.url);
        } catch {
          // Ignore revoke errors
        }
      });
      return {};
    });
    void deleteProjectNarratorClipsFromDb(activeProjectIdRef.current);
    setIsGeneratingNarrator(false);
    setNarratorError(null);
    setNarratorProgress('');
    setNarratorBatchState(INITIAL_NARRATOR_BATCH_STATE);
  }, []);

  const handlePreviewNarrator = useCallback(
    (segmentId?: number) => {
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      if (typeof segmentId === 'number') {
        const seg = currentPlan.segments.find((s) => s.segment_id === segmentId);
        if (seg) {
          setSelectedSegmentId(seg.segment_id);
          handleRequestSeek(seg.start_time, seg.segment_id);
        }
      } else if (narratorClipsRef.current[MASTER_NARRATOR_SEGMENT_ID]) {
        const firstSegId = currentPlan.segments[0]?.segment_id ?? null;
        if (firstSegId !== null) setSelectedSegmentId(firstSegId);
        handleRequestSeek(0, firstSegId ?? undefined);
      } else {
        const firstWithClip = currentPlan.segments.find(
          (s) => Boolean(narratorClipsRef.current[s.segment_id])
        );
        if (firstWithClip) {
          setSelectedSegmentId(firstWithClip.segment_id);
          handleRequestSeek(firstWithClip.start_time, firstWithClip.segment_id);
        }
      }
      setIsPlaying(true);
    },
    [handleRequestSeek]
  );

  const handleGenerateNarratorSegment = useCallback(
    async (segmentId: number) => {
      const currentPlan = planRef.current;
      if (!currentPlan) return;
      const seg = currentPlan.segments.find((s) => s.segment_id === segmentId);
      if (!seg) return;
      const spokenText = (seg.caption?.text || seg.transcript_excerpt || '').trim();
      if (!spokenText) {
        setNarratorError('Teks caption segmen ini masih kosong.');
        return;
      }

      setIsGeneratingNarrator(true);
      setNarratorError(null);
      setNarratorProgress(`Membuat segmen #${segmentId}...`);

      const targetProjectId = activeProjectIdRef.current;
      try {
        const clip = await synthesizeNarratorSegment(segmentId, spokenText, narratorVoiceId, {
          provider: narratorProvider,
          ratePercent: narratorRatePercent,
          pitchPercent: narratorPitchPercent,
          customVoiceId: narratorCustomVoiceId,
        });
        if (activeProjectIdRef.current !== targetProjectId) {
          try {
            URL.revokeObjectURL(clip.url);
          } catch {
            // Ignore
          }
          return;
        }
        setNarratorClips((prev) => {
          const old = prev[segmentId];
          if (old) {
            try {
              URL.revokeObjectURL(old.url);
            } catch {
              // Ignore
            }
          }
          return { ...prev, [segmentId]: clip };
        });

        void saveNarratorClipToDb(targetProjectId, {
          segmentId: clip.segmentId,
          blob: clip.blob,
          provider: clip.provider,
          voiceId: clip.voiceId,
          durationSec: clip.durationSec,
          text: clip.text,
          textHash: clip.textHash || hashNarrationText(clip.text),
        });

        const shouldTightenDuration = !videoFile || (syncDurationToNarrator && !audioLock);
        if (shouldTightenDuration) {
          const nextDur = Math.max(0.4, Number((clip.durationSec + 0.16).toFixed(2)));
          commitPlan((prev) => {
            const updated = prev.segments.map((item) =>
              item.segment_id === segmentId ? { ...item, duration: nextDur } : item
            );
            const { segments: synced, totalDuration } = recalculateSegmentTimeline(updated);
            return { ...prev, segments: synced, total_duration_sec: totalDuration };
          }, true);
        }

        if (narratorPreviewAudioRef.current) {
          narratorPreviewAudioRef.current.pause();
        }
        const previewAudio = new Audio(clip.url);
        previewAudio.volume = Math.max(0, Math.min(1, audioMix.narratorVolume ?? 1));
        narratorPreviewAudioRef.current = previewAudio;
        previewAudio.play().catch(() => {});

        const pLabel =
          clip.provider === 'edge'
            ? 'Edge Neural'
            : clip.provider === 'elevenlabs'
            ? 'ElevenLabs'
            : 'Gemini';
        setCloudBanner({
          tone: 'success',
          text: `Narator ${pLabel} segmen #${segmentId} siap (${clip.durationSec.toFixed(1)}s).`,
        });
      } catch (err) {
        setNarratorError(err instanceof Error ? err.message : 'Gagal membuat suara narator AI.');
      } finally {
        setIsGeneratingNarrator(false);
        setNarratorProgress('');
      }
    },
    [
      audioLock,
      audioMix.narratorVolume,
      commitPlan,
      narratorCustomVoiceId,
      narratorPitchPercent,
      narratorProvider,
      narratorRatePercent,
      narratorVoiceId,
      syncDurationToNarrator,
      videoFile,
    ]
  );

  const runNarratorBatch = useCallback(
    async (opts?: {
      planSnapshot?: EditingPlan;
      onlyMissing?: boolean;
      targetSegmentIds?: number[];
      isAutoMarketeam?: boolean;
    }) => {
      const targetProjectId = activeProjectIdRef.current;
      const sourcePlan = opts?.planSnapshot ?? planRef.current;
      if (!sourcePlan || sourcePlan.segments.length === 0) return;

      // Primary path (KinetikFlow-style): Single continuous Master VO track covering the full script
      // Decoupled from segment cuts so narration NEVER gets chopped, overlapped, or rate-limited mid-video.
      if (!opts?.targetSegmentIds) {
        const masterScript = buildMasterNarrationScript(sourcePlan);
        if (!masterScript) {
          if (!opts?.isAutoMarketeam) {
            setNarratorError('Tidak ada teks narasi yang bisa dibacakan.');
          }
          return;
        }
        const scriptHash = hashNarrationText(masterScript);
        if (opts?.onlyMissing) {
          const existingMaster = narratorClipsRef.current[MASTER_NARRATOR_SEGMENT_ID];
          if (existingMaster) {
            const matches = existingMaster.textHash
              ? existingMaster.textHash === scriptHash
              : existingMaster.text.trim() === masterScript;
            if (matches) return;
          }
        }

        if (narratorAbortRef.current) {
          narratorAbortRef.current.abort();
        }
        const controller = new AbortController();
        narratorAbortRef.current = controller;

        const textParts = splitTextForMasterTts(masterScript, 3200);
        setIsGeneratingNarrator(true);
        setNarratorError(null);
        setNarratorProgress(
          textParts.length > 1
            ? `Master VO 1/${textParts.length}...`
            : 'Membuat Master VO utuh...'
        );
        setNarratorBatchState({
          visible: true,
          running: true,
          completed: 0,
          total: textParts.length,
          currentSegmentId: MASTER_NARRATOR_SEGMENT_ID,
          failedSegmentIds: [],
          fallbackCount: 0,
          cancelled: false,
          message:
            textParts.length > 1
              ? `Membuat Master VO utuh (bagian 1/${textParts.length})...`
              : 'Membuat Master VO utuh (1 audio tanpa potongan)...',
        });

        let fallbackCount = 0;
        let usedProvider: NarratorProviderId = narratorProvider;
        let usedVoiceId: string = narratorVoiceId;

        try {
          const partClips: NarratorClip[] = [];
          for (let i = 0; i < textParts.length; i++) {
            if (controller.signal.aborted || activeProjectIdRef.current !== targetProjectId) {
              throw new DOMException('Dibatalkan', 'AbortError');
            }
            if (textParts.length > 1) {
              setNarratorBatchState((prev) => ({
                ...prev,
                completed: i,
                message: `Membuat Master VO utuh (bagian ${i + 1}/${textParts.length})...`,
              }));
            }
            const res = await synthesizeNarratorSegmentResilient(
              MASTER_NARRATOR_SEGMENT_ID,
              textParts[i],
              narratorVoiceId,
              {
                provider: narratorProvider,
                ratePercent: narratorRatePercent,
                pitchPercent: narratorPitchPercent,
                customVoiceId: narratorCustomVoiceId,
                signal: controller.signal,
                timeoutMs: 60000,
              }
            );
            if (res.usedFallback) fallbackCount += 1;
            usedProvider = res.clip.provider;
            usedVoiceId = res.clip.voiceId;
            partClips.push(res.clip);
          }

          if (controller.signal.aborted || activeProjectIdRef.current !== targetProjectId) {
            partClips.forEach((c) => {
              try {
                URL.revokeObjectURL(c.url);
              } catch {
                // Ignore
              }
            });
            throw new DOMException('Dibatalkan', 'AbortError');
          }

          let finalMasterClip: NarratorClip;
          if (partClips.length === 1) {
            finalMasterClip = {
              ...partClips[0],
              segmentId: MASTER_NARRATOR_SEGMENT_ID,
              text: masterScript,
              textHash: scriptHash,
            };
          } else {
            const merged = await concatAudioBlobsToWav(partClips.map((c) => c.blob));
            let offsetSec = 0;
            const mergedTimings: WordTiming[] = [];
            for (const pc of partClips) {
              if (pc.wordTimings && pc.wordTimings.length > 0) {
                mergedTimings.push(
                  ...shiftWordTimings(pc.wordTimings, offsetSec, offsetSec + pc.durationSec + 0.5)
                );
              }
              offsetSec += pc.durationSec;
            }
            const firstTimingSource = partClips.find((pc) => pc.timingSource)?.timingSource;
            partClips.forEach((c) => {
              try {
                URL.revokeObjectURL(c.url);
              } catch {
                // Ignore
              }
            });
            if (!merged) {
              throw new Error('Gagal menggabungkan bagian audio Master VO.');
            }
            finalMasterClip = {
              segmentId: MASTER_NARRATOR_SEGMENT_ID,
              blob: merged.blob,
              url: URL.createObjectURL(merged.blob),
              durationSec: merged.durationSec,
              provider: usedProvider,
              voiceId: usedVoiceId,
              text: masterScript,
              textHash: scriptHash,
              wordTimings: mergedTimings.length > 0 ? mergedTimings : undefined,
              timingSource: mergedTimings.length > 0 ? firstTimingSource : undefined,
            };
          }

          // Replace any previous per-segment clips so nothing ever double-plays over Master VO
          setNarratorClips((prev) => {
            Object.values(prev).forEach((old) => {
              try {
                URL.revokeObjectURL(old.url);
              } catch {
                // Ignore
              }
            });
            return { [MASTER_NARRATOR_SEGMENT_ID]: finalMasterClip };
          });

          await deleteProjectNarratorClipsFromDb(targetProjectId);
          void saveNarratorClipToDb(targetProjectId, {
            segmentId: MASTER_NARRATOR_SEGMENT_ID,
            blob: finalMasterClip.blob,
            provider: finalMasterClip.provider,
            voiceId: finalMasterClip.voiceId,
            durationSec: finalMasterClip.durationSec,
            text: finalMasterClip.text,
            textHash: scriptHash,
            wordTimings: finalMasterClip.wordTimings,
            timingSource: finalMasterClip.timingSource,
          });

          // Fit caption segments to the REAL continuous Master VO duration
          // (preferring exact word timestamps when available, falling back to weighted proportion)
          const shouldSyncSegments =
            Boolean(opts?.isAutoMarketeam) ||
            !videoFileRef.current ||
            (syncDurationToNarrator && !audioLock);
          if (shouldSyncSegments && activeProjectIdRef.current === targetProjectId) {
            commitPlan((prev) => {
              const durMap =
                finalMasterClip.wordTimings && finalMasterClip.wordTimings.length > 0
                  ? computeSegmentDurationsFromWordTimings(
                      prev.segments,
                      finalMasterClip.wordTimings,
                      finalMasterClip.durationSec
                    )
                  : computeProportionalSegmentDurations(
                      prev.segments,
                      finalMasterClip.durationSec
                    );
              const updated = prev.segments.map((seg) =>
                durMap[seg.segment_id] ? { ...seg, duration: durMap[seg.segment_id] } : seg
              );
              const { segments: synced, totalDuration } = recalculateSegmentTimeline(updated);
              return { ...prev, segments: synced, total_duration_sec: totalDuration };
            }, false);
          }

          const pLabel =
            finalMasterClip.provider === 'edge'
              ? 'Edge Neural'
              : finalMasterClip.provider === 'elevenlabs'
              ? 'ElevenLabs'
              : 'Gemini';
          const fallbackNote =
            fallbackCount > 0 ? ' (fallback Edge Neural otomatis)' : '';
          const summary = `Master VO ${pLabel} utuh siap (${finalMasterClip.durationSec.toFixed(1)}s · tanpa potongan)${
            shouldSyncSegments ? ' & caption tersinkron' : ''
          }${fallbackNote}.`;

          setNarratorBatchState({
            visible: true,
            running: false,
            completed: textParts.length,
            total: textParts.length,
            currentSegmentId: null,
            failedSegmentIds: [],
            fallbackCount,
            cancelled: false,
            message: summary,
          });
        } catch (err) {
          if (controller.signal.aborted) {
            if (activeProjectIdRef.current === targetProjectId) {
              setNarratorBatchState({
                visible: true,
                running: false,
                completed: 0,
                total: textParts.length,
                currentSegmentId: null,
                failedSegmentIds: [],
                fallbackCount,
                cancelled: true,
                message: 'Pembuatan Master VO dibatalkan.',
              });
            }
          } else if (activeProjectIdRef.current === targetProjectId) {
            const msg = err instanceof Error ? err.message : 'Gagal membuat Master VO utuh.';
            setNarratorError(msg);
            setNarratorBatchState({
              visible: true,
              running: false,
              completed: 0,
              total: textParts.length,
              currentSegmentId: null,
              failedSegmentIds: [MASTER_NARRATOR_SEGMENT_ID],
              fallbackCount,
              cancelled: false,
              message: `Gagal membuat Master VO: ${msg}`,
              error: msg,
            });
          }
        } finally {
          if (narratorAbortRef.current === controller) {
            narratorAbortRef.current = null;
          }
          if (activeProjectIdRef.current === targetProjectId) {
            setIsGeneratingNarrator(false);
            setNarratorProgress('');
          }
        }
        return;
      }

      const targetIdSet = opts?.targetSegmentIds ? new Set(opts.targetSegmentIds) : null;
      const eligible = sourcePlan.segments.filter((s) => {
        const spoken = (s.caption?.text || s.transcript_excerpt || '').trim();
        if (!spoken) return false;
        if (targetIdSet && !targetIdSet.has(s.segment_id)) return false;
        if (opts?.onlyMissing) {
          const existing = narratorClipsRef.current[s.segment_id];
          if (existing) {
            const spokenHash = hashNarrationText(spoken);
            const matchesText = existing.textHash
              ? existing.textHash === spokenHash
              : existing.text.trim() === spoken;
            if (matchesText) return false;
          }
        }
        return true;
      });

      if (eligible.length === 0) {
        if (!opts?.isAutoMarketeam) {
          setNarratorError('Tidak ada segmen caption yang perlu dibuat ulang.');
        }
        return;
      }

      // Cancel any previous running batch before starting a new one
      if (narratorAbortRef.current) {
        narratorAbortRef.current.abort();
      }
      const controller = new AbortController();
      narratorAbortRef.current = controller;

      setIsGeneratingNarrator(true);
      setNarratorError(null);
      setNarratorProgress(`0/${eligible.length}`);
      setNarratorBatchState({
        visible: true,
        running: true,
        completed: 0,
        total: eligible.length,
        currentSegmentId: eligible[0]?.segment_id ?? null,
        failedSegmentIds: [],
        fallbackCount: 0,
        cancelled: false,
        message: `Membuat VO 0/${eligible.length}...`,
      });

      let completedCount = 0;
      let fallbackCount = 0;
      const failedSegmentIds: number[] = [];
      let lastErrorMsg = '';
      let wasCancelled = false;

      const shouldTightenDuration =
        !videoFileRef.current || (syncDurationToNarrator && !audioLock);

      try {
        for (let i = 0; i < eligible.length; i++) {
          if (controller.signal.aborted || activeProjectIdRef.current !== targetProjectId) {
            wasCancelled = true;
            break;
          }

          const seg = eligible[i];
          const spokenText = (seg.transcript_excerpt || seg.caption?.text || '').trim();
          const stepLabel = `Membuat VO ${i + 1}/${eligible.length}...`;
          setNarratorProgress(`${i + 1}/${eligible.length} · Segmen #${seg.segment_id}`);
          setNarratorBatchState((prev) => ({
            ...prev,
            running: true,
            completed: completedCount,
            total: eligible.length,
            currentSegmentId: seg.segment_id,
            fallbackCount,
            failedSegmentIds: [...failedSegmentIds],
            message: stepLabel,
          }));

          try {
            const result = await synthesizeNarratorSegmentResilient(
              seg.segment_id,
              spokenText,
              narratorVoiceId,
              {
                provider: narratorProvider,
                ratePercent: narratorRatePercent,
                pitchPercent: narratorPitchPercent,
                customVoiceId: narratorCustomVoiceId,
                signal: controller.signal,
                timeoutMs: 28000,
              }
            );

            if (controller.signal.aborted || activeProjectIdRef.current !== targetProjectId) {
              try {
                URL.revokeObjectURL(result.clip.url);
              } catch {
                // Ignore
              }
              wasCancelled = true;
              break;
            }

            const clip = result.clip;
            if (result.usedFallback) {
              fallbackCount += 1;
            }
            completedCount += 1;

            // Update clip immediately so user can preview finished segments while rest generate
            setNarratorClips((prev) => {
              const old = prev[seg.segment_id];
              if (old) {
                try {
                  URL.revokeObjectURL(old.url);
                } catch {
                  // Ignore
                }
              }
              return { ...prev, [seg.segment_id]: clip };
            });

            // Persist permanently in local IndexedDB (never synced to Firestore)
            void saveNarratorClipToDb(targetProjectId, {
              segmentId: clip.segmentId,
              blob: clip.blob,
              provider: clip.provider,
              voiceId: clip.voiceId,
              durationSec: clip.durationSec,
              text: clip.text,
              textHash: clip.textHash || hashNarrationText(clip.text),
            });

            // Sync duration tightly ONLY in faceless/no-main-video mode (or when explicitly unlocked)
            if (shouldTightenDuration && activeProjectIdRef.current === targetProjectId) {
              const nextDur = Math.max(0.4, Number((clip.durationSec + 0.16).toFixed(2)));
              commitPlan((prev) => {
                const updated = prev.segments.map((item) =>
                  item.segment_id === seg.segment_id ? { ...item, duration: nextDur } : item
                );
                const { segments: synced, totalDuration } = recalculateSegmentTimeline(updated);
                return { ...prev, segments: synced, total_duration_sec: totalDuration };
              }, false);
            }
          } catch (err) {
            if (controller.signal.aborted) {
              wasCancelled = true;
              break;
            }
            failedSegmentIds.push(seg.segment_id);
            lastErrorMsg = err instanceof Error ? err.message : 'Gagal membuat suara segmen.';
          }
        }
      } finally {
        if (narratorAbortRef.current === controller) {
          narratorAbortRef.current = null;
        }
        if (activeProjectIdRef.current === targetProjectId) {
          setIsGeneratingNarrator(false);
          setNarratorProgress('');

          const fallbackNote =
            fallbackCount > 0 ? ` (${fallbackCount} pakai fallback Edge Neural)` : '';

          if (wasCancelled) {
            setNarratorBatchState({
              visible: true,
              running: false,
              completed: completedCount,
              total: eligible.length,
              currentSegmentId: null,
              failedSegmentIds,
              fallbackCount,
              cancelled: true,
              message: `Pembuatan VO dibatalkan (${completedCount}/${eligible.length} siap).`,
            });
          } else if (failedSegmentIds.length > 0) {
            const summary = `${completedCount}/${eligible.length} segmen siap, ${failedSegmentIds.length} gagal — klik Ulangi${fallbackNote}`;
            setNarratorError(lastErrorMsg || summary);
            setNarratorBatchState({
              visible: true,
              running: false,
              completed: completedCount,
              total: eligible.length,
              currentSegmentId: null,
              failedSegmentIds,
              fallbackCount,
              cancelled: false,
              message: summary,
              error: lastErrorMsg,
            });
          } else {
            const summary = `VO siap untuk ${completedCount}/${eligible.length} segmen${
              shouldTightenDuration ? ' & durasi tersinkron' : ''
            }${fallbackNote}.`;
            setNarratorBatchState({
              visible: true,
              running: false,
              completed: completedCount,
              total: eligible.length,
              currentSegmentId: null,
              failedSegmentIds: [],
              fallbackCount,
              cancelled: false,
              message: summary,
            });
            setCloudBanner({
              tone: 'success',
              text: summary,
            });
          }
        }
      }
    },
    [
      audioLock,
      commitPlan,
      narratorCustomVoiceId,
      narratorPitchPercent,
      narratorProvider,
      narratorRatePercent,
      narratorVoiceId,
      syncDurationToNarrator,
    ]
  );

  const handleGenerateNarratorAll = useCallback(async () => {
    await runNarratorBatch({ onlyMissing: false });
  }, [runNarratorBatch]);

  const handleSaveUnifiedScript = useCallback(
    (fullScript: string, regenerateMasterVo: boolean) => {
      const currentPlan = planRef.current;
      if (!currentPlan || currentPlan.segments.length === 0) return;
      const cleaned = fullScript.replace(/\r\n?/g, '\n').trim();
      if (!cleaned) return;

      // Split unified script into natural spoken sentences while keeping MARKETEAM segment structure intact
      const rawLines = cleaned
        .split(/\n+/)
        .flatMap((line) => line.trim().split(/(?<=[.!?])\s+/))
        .map((s) => s.trim())
        .filter(Boolean);
      const sentences = rawLines.length > 0 ? rawLines : [cleaned];

      const existing = currentPlan.segments;
      const nextSegments = (() => {
        if (sentences.length === existing.length) {
          return existing.map((seg, i) => ({
            ...seg,
            transcript_excerpt: sentences[i],
            caption: { ...seg.caption, text: sentences[i] },
          }));
        }
        // Redistribute sentences evenly into existing segments when count differs so B-Roll/Motion/SFX stay attached
        const out = existing.map((seg) => ({
          ...seg,
          transcript_excerpt: '',
          caption: { ...seg.caption },
        }));
        if (sentences.length > existing.length) {
          sentences.forEach((sentence, idx) => {
            const bucket = Math.min(
              existing.length - 1,
              Math.floor((idx * existing.length) / sentences.length)
            );
            const prevText = out[bucket].transcript_excerpt;
            const joined = prevText ? `${prevText} ${sentence}` : sentence;
            out[bucket].transcript_excerpt = joined;
            out[bucket].caption = { ...out[bucket].caption, text: joined };
          });
          return out;
        }
        // Fewer sentences than existing segments: keep first N populated, preserve last trailing segment safely
        const kept = existing.slice(0, sentences.length).map((seg, i) => ({
          ...seg,
          transcript_excerpt: sentences[i],
          caption: { ...seg.caption, text: sentences[i] },
        }));
        return kept;
      })();

      const { segments: recalculated, totalDuration } = recalculateSegmentTimeline(nextSegments);
      const updatedPlan: EditingPlan = {
        ...currentPlan,
        segments: recalculated,
        total_duration_sec: totalDuration,
      };
      commitPlan(() => updatedPlan, true);

      if (regenerateMasterVo) {
        void runNarratorBatch({
          planSnapshot: updatedPlan,
          onlyMissing: false,
          isAutoMarketeam: true,
        });
      } else {
        setCloudBanner({
          tone: 'success',
          text: 'Naskah utuh tersimpan & tersinkron ke timeline.',
        });
      }
    },
    [commitPlan, runNarratorBatch]
  );

  const handleRetryFailedNarratorSegments = useCallback(async () => {
    if (narratorBatchState.failedSegmentIds.length === 0) return;
    if (narratorBatchState.failedSegmentIds.includes(MASTER_NARRATOR_SEGMENT_ID)) {
      await runNarratorBatch({ onlyMissing: false });
      return;
    }
    await runNarratorBatch({
      onlyMissing: false,
      targetSegmentIds: narratorBatchState.failedSegmentIds,
    });
  }, [narratorBatchState.failedSegmentIds, runNarratorBatch]);

  const handleDownloadNarratorWav = useCallback(async () => {
    const currentPlan = planRef.current;
    if (!currentPlan) return;
    try {
      const merged = await stitchNarratorClipsToWav(currentPlan, narratorClipsRef.current);
      if (!merged) {
        setNarratorError('Belum ada audio narator yang siap diunduh.');
        return;
      }
      const url = URL.createObjectURL(merged.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cutflow-narator-${Date.now()}.wav`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      setNarratorError(err instanceof Error ? err.message : 'Gagal menggabungkan file WAV.');
    }
  }, []);

  const handleAspectModeChange = useCallback(
    (nextMode: '16:9' | '9:16') => {
      setAspectMode(nextMode);
      setHasExplicitAspectMode(true);
      if (planRef.current) {
        commitPlan((prev) => ({ ...prev, aspect_mode: nextMode }), false);
      }
    },
    [commitPlan]
  );

  const handleRotateVideo = useCallback(
    (nextRotation: VideoRotation, autoSwapAspect = true) => {
      const prevQuarter = videoRotation === 90 || videoRotation === 270;
      const nextQuarter = nextRotation === 90 || nextRotation === 270;
      const nextAspect: '16:9' | '9:16' =
        autoSwapAspect && prevQuarter !== nextQuarter
          ? aspectMode === '16:9'
            ? '9:16'
            : '16:9'
          : aspectMode;
      setVideoRotation(nextRotation);
      if (autoSwapAspect && prevQuarter !== nextQuarter) {
        setAspectMode(nextAspect);
        setHasExplicitAspectMode(true);
      }
      if (planRef.current) {
        commitPlan(
          (prev) => ({
            ...prev,
            video_rotation: nextRotation,
            aspect_mode: nextAspect,
          }),
          true
        );
      }
    },
    [aspectMode, commitPlan, videoRotation]
  );

  const handleApplyCaptionPositionToAll = (position: CaptionPosition) => {
    commitPlan((prev) => ({
      ...prev,
      segments: prev.segments.map((seg) => ({
        ...seg,
        caption: { ...seg.caption, position },
      })),
    }));
  };

  const handleApplyCaptionStyleToAll = (
    captionStyle: Pick<
      EditSegment['caption'],
      'position' | 'box_style' | 'animation' | 'font_scale' | 'text_color' | 'highlight_color'
    >
  ) => {
    commitPlan((prev) => ({
      ...prev,
      segments: prev.segments.map((seg) => ({
        ...seg,
        caption: {
          ...seg.caption,
          position: captionStyle.position,
          box_style: captionStyle.box_style,
          animation: captionStyle.animation,
          font_scale: captionStyle.font_scale,
          text_color: captionStyle.text_color,
          highlight_color: captionStyle.highlight_color,
        },
      })),
    }));
  };

  const handleApplyTransitionToAll = (transition: TransitionType, syncSfx = false) => {
    const suggestion = syncSfx ? getAutoSyncSfxForTransition(transition) : null;
    commitPlan((prev) => ({
      ...prev,
      segments: prev.segments.map((seg) => ({
        ...seg,
        transition,
        ...(suggestion
          ? {
              sfx: {
                ...seg.sfx,
                type: suggestion.sfxType,
                sync_point: suggestion.syncPoint,
              },
            }
          : {}),
      })),
    }));
  };

  const handleApplyBrollModeToAll = (mode: 'fullscreen' | 'overlay') => {
    commitPlan((prev) => ({
      ...prev,
      segments: prev.segments.map((seg) => {
        if (!seg.b_roll.needed) return seg;
        const baseOverlay = seg.b_roll.overlay ?? {
          mode: 'overlay',
          position: 'top_right' as const,
          scale: 0.44,
          opacity: 0.94,
        };
        return {
          ...seg,
          b_roll: {
            ...seg.b_roll,
            overlay: { ...baseOverlay, mode },
          },
        };
      }),
    }));
  };

  const handleClearTrackItem = useCallback(
    (segmentId: number, track: TimelineTrackType) => {
      const currentPlan = planRef.current;
      if (!currentPlan) return;

      if (track === 'footage') {
        if (selectedClipIdRef.current !== null) {
          handleDeleteVideoClip(selectedClipIdRef.current);
        }
        return;
      }

      if (track === 'bgm') {
        handleSelectBgm(null);
        return;
      }

      if (track === 'segment') {
        if (currentPlan.segments.length <= 1) return;
        const idx = currentPlan.segments.findIndex((s) => s.segment_id === segmentId);
        if (idx < 0) return;
        const remaining = currentPlan.segments.filter((s) => s.segment_id !== segmentId);
        const { segments } = recalculateSegmentTimeline(remaining, { preserveStartTimes: true });
        remapBrollAssetsByOldIds(remaining.map((s) => s.segment_id));
        const nextPlan: EditingPlan = { ...currentPlan, segments };
        commitPlan({
          ...nextPlan,
          total_duration_sec: computePlanTotalDuration(nextPlan),
        });
        const fallback = segments[Math.min(idx, segments.length - 1)] || segments[0];
        setSelectedSegmentId(fallback?.segment_id ?? null);
        return;
      }

      commitPlan((prev) => ({
        ...prev,
        segments: prev.segments.map((seg) => {
          if (seg.segment_id !== segmentId) return seg;
          if (track === 'caption') {
            return {
              ...seg,
              caption: {
                ...seg.caption,
                text: '',
                highlight_word: '',
                timing: undefined,
              },
            };
          }
          if (track === 'motion') {
            return {
              ...seg,
              camera_motion: {
                ...seg.camera_motion,
                type: 'static',
                timing: undefined,
              },
            };
          }
          if (track === 'broll') {
            return {
              ...seg,
              b_roll: {
                ...seg.b_roll,
                needed: false,
                timing: undefined,
              },
            };
          }
          return {
            ...seg,
            sfx: {
              ...seg.sfx,
              type: 'none',
              timing: undefined,
            },
          };
        }),
      }));
    },
    [commitPlan, handleDeleteVideoClip, handleSelectBgm]
  );

  const handleDeleteSelectedItems = useCallback(
    (items: TimelineSelectionItem[]) => {
      const currentPlan = planRef.current;
      if (!currentPlan || items.length === 0) return;

      const footageIds = new Set<number>();
      const segmentIds = new Set<number>();
      const captionIds = new Set<number>();
      const motionIds = new Set<number>();
      const brollIds = new Set<number>();
      const sfxIds = new Set<number>();
      let deleteBgm = false;

      items.forEach((it) => {
        if (it.track === 'footage') footageIds.add(it.id);
        else if (it.track === 'segment') segmentIds.add(it.id);
        else if (it.track === 'caption') captionIds.add(it.id);
        else if (it.track === 'motion') motionIds.add(it.id);
        else if (it.track === 'broll') brollIds.add(it.id);
        else if (it.track === 'sfx') sfxIds.add(it.id);
        else if (it.track === 'bgm') deleteBgm = true;
      });

      if (deleteBgm) {
        handleSelectBgm(null);
      }

      let nextVideoClips = currentPlan.video_clips;
      if (footageIds.size > 0) {
        const effClips = getEffectiveVideoClips(
          currentPlan,
          videoDuration && videoDuration > 0 ? videoDuration : currentPlan.total_duration_sec
        );
        const remainingClips = effClips.filter((c) => !footageIds.has(c.clip_id));
        nextVideoClips = remainingClips;
        setSelectedClipId(remainingClips[0]?.clip_id ?? null);
      }

      // First clear sub-track items on segments
      let nextSegments = currentPlan.segments.map((seg) => {
        const clearCap = captionIds.has(seg.segment_id);
        const clearMot = motionIds.has(seg.segment_id);
        const clearBr = brollIds.has(seg.segment_id);
        const clearSfx = sfxIds.has(seg.segment_id);
        if (!clearCap && !clearMot && !clearBr && !clearSfx) return seg;
        return {
          ...seg,
          ...(clearCap
            ? {
                caption: {
                  ...seg.caption,
                  text: '',
                  highlight_word: '',
                  timing: undefined,
                },
              }
            : {}),
          ...(clearMot
            ? {
                camera_motion: {
                  ...seg.camera_motion,
                  type: 'static' as const,
                  timing: undefined,
                },
              }
            : {}),
          ...(clearBr
            ? {
                b_roll: {
                  ...seg.b_roll,
                  needed: false,
                  timing: undefined,
                },
              }
            : {}),
          ...(clearSfx
            ? {
                sfx: {
                  ...seg.sfx,
                  type: 'none' as const,
                  timing: undefined,
                },
              }
            : {}),
        };
      });

      // Then delete whole segments (always keep at least 1 segment so the timeline stays valid)
      let deletedAnySegment = false;
      if (segmentIds.size > 0 && nextSegments.length > 1) {
        const remainingSegs = nextSegments.filter((s) => !segmentIds.has(s.segment_id));
        const keptSegs = remainingSegs.length > 0 ? remainingSegs : [nextSegments[0]];
        if (keptSegs.length < nextSegments.length) {
          deletedAnySegment = true;
          const recalc = recalculateSegmentTimeline(keptSegs, { preserveStartTimes: true });
          remapBrollAssetsByOldIds(keptSegs.map((s) => s.segment_id));
          nextSegments = recalc.segments;
          setSelectedSegmentId(nextSegments[0]?.segment_id ?? null);
        }
      }

      const modifiedPlan =
        footageIds.size > 0 ||
        deletedAnySegment ||
        captionIds.size > 0 ||
        motionIds.size > 0 ||
        brollIds.size > 0 ||
        sfxIds.size > 0;

      if (modifiedPlan) {
        const nextPlan: EditingPlan = {
          ...currentPlan,
          segments: nextSegments,
          ...(footageIds.size > 0 ? { video_clips: nextVideoClips } : {}),
        };
        commitPlan(
          {
            ...nextPlan,
            total_duration_sec: computePlanTotalDuration(nextPlan, nextVideoClips),
          },
          true
        );
      }

      setSelectedTimelineItems([]);
    },
    [commitPlan, handleSelectBgm, videoDuration]
  );

  const handleImportPlan = (importedPlan: EditingPlan) => {
    setIsPlaying(false);
    Object.values(brollAssetsRef.current).forEach((asset) => {
      URL.revokeObjectURL(asset.url);
    });
    setBrollAssets({});
    clearHistory();
    setPlan(importedPlan);
    if (importedPlan.selected_style) {
      setSelectedStyle(importedPlan.selected_style);
    }
    const firstId = importedPlan.segments[0]?.segment_id ?? null;
    setSelectedSegmentId(firstId);
    setSelectedClipId(importedPlan.video_clips?.[0]?.clip_id ?? 1);
    setSelectedTimelineItems([]);
    if (importedPlan.aspect_mode) {
      setAspectMode(importedPlan.aspect_mode);
      setHasExplicitAspectMode(true);
    }
    if (typeof importedPlan.video_rotation === 'number') {
      setVideoRotation(importedPlan.video_rotation);
    }
    void replaceProjectBrollFiles(activeProjectIdRef.current, {});
    setAudioMix((prev) => ({
      ...prev,
      bgmTiming: importedPlan.audio_mix?.bgmTiming,
    }));
    setErrorMsg(null);
    setActiveTab('timeline');
    handleRequestSeek(0, firstId ?? undefined);
  };

  // MARKETEAM Bridge: receive deep-link (?source=marketeam) once on mount & restore session queue
  useEffect(() => {
    const deepLinkItem = parseMarketeamDeepLink(window.location.search);
    if (deepLinkItem) {
      const nextItems = [deepLinkItem];
      setIncomingMarketeamItems(nextItems);
      setActiveMarketeamIndex(0);
      saveMarketeamItemsToSession(nextItems);
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {
        // Ignore history restrictions
      }
      return;
    }
    const stored = loadMarketeamItemsFromSession();
    if (stored.length > 0) {
      setIncomingMarketeamItems(stored);
      setActiveMarketeamIndex(0);
    }
  }, []);

  const handleLoadMarketeamItems = useCallback((items: MarketeamQueueItem[], sourceLabel?: string) => {
    setIncomingMarketeamItems(items);
    setActiveMarketeamIndex(0);
    saveMarketeamItemsToSession(items);
    setCloudBanner({
      tone: 'success',
      text: `${items.length} naskah MARKETEAM dimuat${sourceLabel ? ` dari ${sourceLabel}` : ''}. Pilih aksi di banner atas (tidak menimpa proyek aktif).`,
    });
  }, []);

  const handleMarketeamFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > MAX_MARKETEAM_JSON_BYTES) {
        setCloudBanner({
          tone: 'error',
          text: 'Ukuran file JSON MARKETEAM melebihi batas maksimal 5 MB.',
        });
        return;
      }
      try {
        const text = await file.text();
        const items = parseMarketeamQueueJson(text);
        handleLoadMarketeamItems(items, file.name);
      } catch (err: unknown) {
        setCloudBanner({
          tone: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal membaca file JSON MARKETEAM.',
        });
      }
    },
    [handleLoadMarketeamItems]
  );

  const handleFillStudioFromMarketeam = useCallback(
    (item: MarketeamQueueItem) => {
      const fields = buildStudioFormFieldsFromMarketeam(item);
      // Preserve active video footage & mode if user has already uploaded a video
      if (!videoFile) {
        setInputMode('transcript');
      }
      setTranscript(fields.transcript);
      setVisualContext(fields.visualContext);
      setDirectorNotes(fields.directorNotes);
      setTargetDuration(fields.durationSec);
      if (isVerticalMarketeamFormat(item)) {
        setAspectMode('9:16');
        setHasExplicitAspectMode(true);
      }
      setErrorMsg(null);
      setActiveTab('studio');
      setCloudBanner({
        tone: 'success',
        text: videoFile
          ? 'Form analisis Studio diisi dari MARKETEAM. Video aktif tetap dipertahankan.'
          : 'Form analisis Studio diisi dari MARKETEAM. Siap klik Analisis atau unggah video.',
      });
    },
    [videoFile]
  );

  const handleCreateDraftFromMarketeam = useCallback(
    (item: MarketeamQueueItem) => {
      const hadExistingPlan = Boolean(plan);
      const draftPlan = buildInstantPlanFromMarketeam(item);
      setIsPlaying(false);
      // Save undo history when replacing an existing plan so user can Ctrl+Z safely
      commitPlan(draftPlan, hadExistingPlan);
      setSelectedStyle(draftPlan.selected_style);
      const firstId = draftPlan.segments[0]?.segment_id ?? null;
      setSelectedSegmentId(firstId);
      setSelectedClipId(draftPlan.video_clips?.[0]?.clip_id ?? 1);
      setSelectedTimelineItems([]);
      if (draftPlan.aspect_mode) {
        setAspectMode(draftPlan.aspect_mode);
        setHasExplicitAspectMode(true);
      }
      setErrorMsg(null);
      setActiveTab('timeline');
      handleRequestSeek(0, firstId ?? undefined);

      // Idempotent non-blocking Auto-VO trigger for new MARKETEAM packages
      const pkgKey = buildMarketeamPackageKey(item);
      const doneMap = readMarketeamAutoVoDoneMap();
      const alreadyTriggered = Boolean(doneMap[pkgKey]);

      if (autoVoEnabled && !alreadyTriggered) {
        markMarketeamAutoVoDone(pkgKey, activeProjectIdRef.current);
        setCloudBanner({
          tone: 'success',
          text: 'Draft Timeline MARKETEAM dibuat. Membuat suara VO otomatis di latar belakang...',
        });
        window.setTimeout(() => {
          void runNarratorBatch({
            planSnapshot: draftPlan,
            onlyMissing: true,
            isAutoMarketeam: true,
          });
        }, 50);
      } else {
        setCloudBanner({
          tone: 'success',
          text: hadExistingPlan
            ? 'Draft Timeline MARKETEAM dibuat. Tekan Undo (Ctrl+Z) untuk kembali ke rencana sebelumnya.'
            : 'Draft Timeline MARKETEAM siap dipratinjau & diedit. Unggah footage kapan saja.',
        });
      }
    },
    [autoVoEnabled, commitPlan, handleRequestSeek, plan, runNarratorBatch]
  );

  const handleApplyMarketeamQcRevision = useCallback(
    (
      beforeSnippet: string,
      afterSnippet: string,
      fieldHint?: string
    ): { applied: boolean; message: string } => {
      const currentPlan = planRef.current;
      if (!currentPlan || currentPlan.segments.length === 0) {
        return { applied: false, message: 'Belum ada rencana editing aktif.' };
      }

      const needle = beforeSnippet.trim();
      const replacement = afterSnippet.trim();
      if (!needle || !replacement) {
        return { applied: false, message: 'Teks revisi belum lengkap.' };
      }

      const replaceCaseInsensitive = (source: string): string | null => {
        if (!source) return null;
        if (source.includes(needle)) {
          return source.replace(needle, replacement);
        }
        const idx = source.toLowerCase().indexOf(needle.toLowerCase());
        if (idx === -1) return null;
        return source.slice(0, idx) + replacement + source.slice(idx + needle.length);
      };

      const preferCaption = /headline|caption|teks|layar/i.test(fieldHint || '');
      let matchedSegId: number | null = null;
      let matchedTarget: 'caption' | 'transcript' | null = null;

      const updatedSegments = currentPlan.segments.map((seg) => {
        if (matchedSegId !== null) return seg;

        const tryCaption = () => {
          const nextCap = replaceCaseInsensitive(seg.caption?.text || '');
          if (nextCap !== null) {
            matchedSegId = seg.segment_id;
            matchedTarget = 'caption';
            return {
              ...seg,
              caption: {
                ...seg.caption,
                text: nextCap,
              },
            };
          }
          return null;
        };

        const tryTranscript = () => {
          const nextTr = replaceCaseInsensitive(seg.transcript_excerpt || '');
          if (nextTr !== null) {
            matchedSegId = seg.segment_id;
            matchedTarget = 'transcript';
            return {
              ...seg,
              transcript_excerpt: nextTr,
            };
          }
          return null;
        };

        const first = preferCaption ? tryCaption() : tryTranscript();
        if (first) return first;
        const second = preferCaption ? tryTranscript() : tryCaption();
        if (second) return second;
        return seg;
      });

      if (matchedSegId === null) {
        return {
          applied: false,
          message:
            'Potongan teks tidak ditemukan persis di segmen aktif. Gunakan tombol "Salin Revisi" untuk menempel manual.',
        };
      }

      commitPlan(
        (prev) => ({
          ...prev,
          segments: updatedSegments,
        }),
        true
      );
      setSelectedSegmentId(matchedSegId);
      setCloudBanner({
        tone: 'success',
        text: `Revisi MARKETEAM QC diterapkan ke Segmen #${matchedSegId} (${
          matchedTarget === 'caption' ? 'Teks Layar' : 'Ucapan'
        }). Timing segmen tetap utuh.`,
      });
      return {
        applied: true,
        message: `Diterapkan ke Segmen #${matchedSegId} (${
          matchedTarget === 'caption' ? 'Teks Layar' : 'Ucapan'
        }). Tekan Undo untuk membatalkan.`,
      };
    },
    [commitPlan]
  );

  const handleDismissMarketeam = useCallback(() => {
    setIncomingMarketeamItems([]);
    setActiveMarketeamIndex(0);
    clearMarketeamItemsFromSession();
  }, []);

  const handleToggleTrackVisibility = useCallback((track: ToggleableTrackKey) => {
    setTrackVisibility((prev) => ({
      ...prev,
      [track]: !prev[track],
    }));
  }, []);

  const handleShowAllTracks = useCallback(() => {
    setTrackVisibility(DEFAULT_TRACK_VISIBILITY);
  }, []);

  const handleCreateNewProject = useCallback(() => {
    // Always flush the current project safely BEFORE switching to a new project ID
    writeDraftSnapshotSync();
    const { meta, projects } = createLibraryProject('Proyek Baru', {
      aspectMode: '16:9',
      videoRotation: 0,
      selectedStyle: 'viral_retention',
      transcript: '',
      visualContext: '',
      directorNotes: '',
      targetDuration: 45,
      plan: null,
      audioMix: { ...DEFAULT_AUDIO_MIX },
      trackVisibility: DEFAULT_TRACK_VISIBILITY,
      sourceVideoName: '',
    });
    activeProjectIdRef.current = meta.id;
    setActiveProjectId(meta.id);
    setLibraryProjects(projects);
    resetInMemoryMedia();
    applySnapshotToState(
      {
        aspectMode: '16:9',
        selectedStyle: 'viral_retention',
        transcript: '',
        visualContext: '',
        directorNotes: '',
        targetDuration: 45,
        plan: null,
        audioMix: { ...DEFAULT_AUDIO_MIX },
        trackVisibility: DEFAULT_TRACK_VISIBILITY,
      },
      null
    );
    setActiveTab('studio');
    setCloudBanner({
      tone: 'success',
      text: 'Proyek baru dibuat. Proyek sebelumnya tetap tersimpan aman di galeri Projects.',
    });
  }, [writeDraftSnapshotSync, resetInMemoryMedia, applySnapshotToState]);

  const handleOpenLocalProject = useCallback(
    (targetProjectId: string) => {
      if (targetProjectId === activeProjectIdRef.current) {
        const currentMeta = listLibraryProjects().find((p) => p.id === targetProjectId);
        setActiveTab(currentMeta?.hasPlan ? 'timeline' : 'studio');
        return;
      }
      writeDraftSnapshotSync();
      const targetMeta = listLibraryProjects().find((p) => p.id === targetProjectId);
      if (!targetMeta || targetMeta.trashedAt) return;
      const snap = loadProjectSnapshot(targetProjectId);
      persistActiveProjectId(targetProjectId);
      activeProjectIdRef.current = targetProjectId;
      setActiveProjectId(targetProjectId);
      resetInMemoryMedia();
      applySnapshotToState(snap, targetMeta.cloudRef ?? null);
      setActiveTab(snap.plan ? 'timeline' : 'studio');
      void loadProjectMediaIntoState(targetProjectId);
      if (targetMeta.sourceVideoName && targetMeta.mediaSizeBytes === 0 && !targetMeta.sharedVideoKey) {
        setCloudBanner({
          tone: 'info',
          text: `Proyek "${targetMeta.title}" dibuka. Hubungkan file footage lokal "${targetMeta.sourceVideoName}" untuk pratinjau/render.`,
        });
      }
    },
    [writeDraftSnapshotSync, resetInMemoryMedia, applySnapshotToState, loadProjectMediaIntoState]
  );

  const handleDuplicateLocalProject = useCallback(
    async (sourceId: string) => {
      if (sourceId === activeProjectIdRef.current) {
        writeDraftSnapshotSync();
      }
      setGalleryBusyId(sourceId);
      try {
        const result = await duplicateLibraryProject(sourceId);
        if (result) {
          setLibraryProjects(result.projects);
          setCloudBanner({
            tone: 'success',
            text: `Salinan "${result.copyMeta.title}" berhasil dibuat tanpa mengubah proyek asli.`,
          });
        }
      } finally {
        setGalleryBusyId(null);
      }
    },
    [writeDraftSnapshotSync]
  );

  const handleRenameLocalProject = useCallback((projectId: string, nextTitle: string) => {
    const updated = renameLibraryProject(projectId, nextTitle);
    setLibraryProjects(updated);
    if (projectId === activeProjectIdRef.current) {
      setActiveCloudRef((prev) => (prev ? { ...prev, title: nextTitle.trim() } : prev));
    }
  }, []);

  const handleMoveProjectToTrash = useCallback(
    (projectId: string) => {
      if (projectId === activeProjectIdRef.current) {
        writeDraftSnapshotSync();
      }
      const nextList = moveProjectToTrash(projectId);
      setLibraryProjects(nextList);

      if (projectId === activeProjectIdRef.current) {
        const fallback = nextList.find((p) => !p.trashedAt);
        if (fallback) {
          persistActiveProjectId(fallback.id);
          activeProjectIdRef.current = fallback.id;
          setActiveProjectId(fallback.id);
          const snap = loadProjectSnapshot(fallback.id);
          resetInMemoryMedia();
          applySnapshotToState(snap, fallback.cloudRef ?? null);
          void loadProjectMediaIntoState(fallback.id);
        } else {
          const { meta, projects } = createLibraryProject('Proyek Baru');
          activeProjectIdRef.current = meta.id;
          setActiveProjectId(meta.id);
          setLibraryProjects(projects);
          resetInMemoryMedia();
          applySnapshotToState({ aspectMode: '16:9', selectedStyle: 'viral_retention' }, null);
        }
      }
      setCloudBanner({
        tone: 'info',
        text: 'Proyek dipindahkan ke Trash. Anda dapat memulihkannya kapan saja dari menu Trash.',
      });
    },
    [writeDraftSnapshotSync, resetInMemoryMedia, applySnapshotToState, loadProjectMediaIntoState]
  );

  const handleRestoreProjectFromTrash = useCallback((projectId: string) => {
    const nextList = restoreProjectFromTrash(projectId);
    setLibraryProjects(nextList);
    setCloudBanner({ tone: 'success', text: 'Proyek berhasil dipulihkan dari Trash.' });
  }, []);

  const handlePermanentDeleteProject = useCallback(async (projectId: string) => {
    const nextList = await permanentlyDeleteProject(projectId);
    setLibraryProjects(nextList);
    setCloudBanner({
      tone: 'info',
      text: 'Proyek dan media lokal terkait telah dihapus permanen dari perangkat ini.',
    });
  }, []);

  const handleEmptyTrash = useCallback(async () => {
    const nextList = await emptyTrashProjects();
    setLibraryProjects(nextList);
    setCloudBanner({
      tone: 'info',
      text: 'Trash telah dikosongkan dan ruang media lokal telah dibersihkan.',
    });
  }, []);

  const handleOpenCloudFromGallery = useCallback(
    async (item: CloudGalleryItem) => {
      if (!cloudUser) return;
      const busyKey = `${item.scope}:${item.teamId || ''}:${item.projectId}`;
      setGalleryBusyId(busyKey);
      try {
        const loaded = await loadCloudProject(
          cloudUser.uid,
          item.scope,
          item.projectId,
          item.teamId
        );
        handleCloudProjectLoaded(loaded, item.teamName);
      } catch (err) {
        setCloudBanner({
          tone: 'error',
          text: err instanceof Error ? err.message : 'Gagal membuka proyek dari cloud.',
        });
      } finally {
        setGalleryBusyId(null);
      }
    },
    [cloudUser, handleCloudProjectLoaded]
  );

  const handleResetDraft = handleCreateNewProject;

  // Studio keyboard shortcuts: Ctrl/Cmd+S (Save), Space (Play/Pause), ArrowLeft/Right (Step), Ctrl/Cmd+Z/Y (Undo/Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveLocalAndCloud();
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      const currentTab = activeTabRef.current;
      const currentPlan = planRef.current;
      const currentSelectedId = selectedSegmentIdRef.current;

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'a' &&
        brollModalSegmentIdRef.current === null &&
        currentTab !== 'json' &&
        currentPlan
      ) {
        e.preventDefault();
        const active = activeTrackRef.current;
        const vis = trackVisibilityRef.current;
        const getTrackItems = (tr: TimelineTrackType): TimelineSelectionItem[] => {
          if (tr === 'footage') {
            return getEffectiveVideoClips(currentPlan, currentPlan.total_duration_sec).map(
              (c) => ({ track: 'footage' as const, id: c.clip_id })
            );
          }
          if (tr === 'bgm') return bgmFile ? [{ track: 'bgm', id: 0 }] : [];
          if (tr === 'caption') {
            return currentPlan.segments
              .filter((s) => s.caption.text.trim().length > 0)
              .map((s) => ({ track: 'caption' as const, id: s.segment_id }));
          }
          if (tr === 'motion') {
            return currentPlan.segments
              .filter((s) => s.camera_motion.type !== 'static')
              .map((s) => ({ track: 'motion' as const, id: s.segment_id }));
          }
          if (tr === 'broll') {
            return currentPlan.segments
              .filter((s) => s.b_roll.needed)
              .map((s) => ({ track: 'broll' as const, id: s.segment_id }));
          }
          if (tr === 'sfx') {
            return currentPlan.segments
              .filter((s) => s.sfx.type !== 'none')
              .map((s) => ({ track: 'sfx' as const, id: s.segment_id }));
          }
          return currentPlan.segments.map((s) => ({ track: 'segment' as const, id: s.segment_id }));
        };

        const trackItems = getTrackItems(active);
        const currSel = selectedTimelineItemsRef.current;
        const allActiveAlreadySelected =
          trackItems.length > 0 &&
          trackItems.every((ti) =>
            currSel.some((ci) => ci.track === ti.track && ci.id === ti.id)
          );

        if (allActiveAlreadySelected) {
          const allItems: TimelineSelectionItem[] = [];
          if (vis.footage) allItems.push(...getTrackItems('footage'));
          allItems.push(...getTrackItems('segment'));
          if (vis.caption) allItems.push(...getTrackItems('caption'));
          if (vis.motion) allItems.push(...getTrackItems('motion'));
          if (vis.broll) allItems.push(...getTrackItems('broll'));
          if (vis.sfx) allItems.push(...getTrackItems('sfx'));
          if (vis.bgm) allItems.push(...getTrackItems('bgm'));
          setSelectedTimelineItems(allItems);
        } else {
          setSelectedTimelineItems(trackItems);
        }
        return;
      }

      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        brollModalSegmentIdRef.current === null &&
        currentTab !== 'json' &&
        currentPlan
      ) {
        if (selectedTimelineItemsRef.current.length > 0) {
          e.preventDefault();
          handleDeleteSelectedItems(selectedTimelineItemsRef.current);
          return;
        }
        if (activeTrackRef.current === 'footage' && selectedClipIdRef.current !== null) {
          e.preventDefault();
          handleDeleteVideoClip(selectedClipIdRef.current);
          return;
        }
        if (currentSelectedId !== null) {
          e.preventDefault();
          handleClearTrackItem(currentSelectedId, activeTrackRef.current);
          return;
        }
      }

      if (
        e.code === 'Space' &&
        tag !== 'BUTTON' &&
        currentTab !== 'json' &&
        (currentPlan || videoUrlRef.current)
      ) {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if (
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        currentPlan &&
        currentPlan.segments.length > 0
      ) {
        e.preventDefault();
        const dir = e.key === 'ArrowLeft' ? -1 : 1;
        const currIdx = currentSelectedId
          ? currentPlan.segments.findIndex((s) => s.segment_id === currentSelectedId)
          : 0;
        const nextIdx = Math.max(0, Math.min(currentPlan.segments.length - 1, currIdx + dir));
        const nextSeg = currentPlan.segments[nextIdx];
        if (nextSeg) {
          handleRequestSeek(nextSeg.start_time + 0.01, nextSeg.segment_id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleRequestSeek,
    handleUndo,
    handleRedo,
    handleSaveLocalAndCloud,
    handleClearTrackItem,
    handleDeleteVideoClip,
    handleDeleteSelectedItems,
    bgmFile,
  ]);

  const handleAttachBroll = (segmentId: number, file: File | null) => {
    setBrollAssets((prev) => {
      const next = { ...prev };
      if (next[segmentId]) {
        URL.revokeObjectURL(next[segmentId].url);
        delete next[segmentId];
      }
      if (file) {
        const kind = file.type.startsWith('image/') ? 'image' : 'video';
        next[segmentId] = {
          file,
          url: URL.createObjectURL(file),
          kind,
        };
        const projId = activeProjectIdRef.current;
        void saveMediaFile(projectBrollKey(projId, segmentId), file).then(() => {
          void getProjectMediaSizeBytes(projId).then((bytes) => {
            setLibraryProjects(updateProjectMediaSize(projId, bytes));
          });
        });
      } else {
        const projId = activeProjectIdRef.current;
        void deleteMediaFile(projectBrollKey(projId, segmentId)).then(() => {
          void getProjectMediaSizeBytes(projId).then((bytes) => {
            setLibraryProjects(updateProjectMediaSize(projId, bytes));
          });
        });
      }
      return next;
    });
  };

  const triggerBlobDownload = (content: string, filename: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadJson = () => {
    if (!plan) return;
    const pureJson = serializePureJson(plan, false);
    triggerBlobDownload(
      pureJson,
      `cutflow-${plan.selected_style || 'plan'}.json`,
      'application/json;charset=utf-8'
    );
  };

  const handleDownloadSrt = () => {
    if (!plan) return;
    const srtContent = generateSrtContent(plan);
    triggerBlobDownload(
      srtContent,
      `cutflow-${plan.selected_style || 'captions'}.srt`,
      'text/plain;charset=utf-8'
    );
  };

  const handleDownloadFcpxml = () => {
    if (!plan) return;
    const xml = generateFcpxml(plan);
    triggerBlobDownload(
      xml,
      `cutflow-${plan.selected_style || 'timeline'}.fcpxml`,
      'application/xml;charset=utf-8'
    );
  };

  const handleDownloadPremiereXml = () => {
    if (!plan) return;
    const xml = generatePremiereXml(plan);
    triggerBlobDownload(
      xml,
      `cutflow-${plan.selected_style || 'timeline'}-premiere.xml`,
      'application/xml;charset=utf-8'
    );
  };

  const handleDownloadSrtMarkerBundle = () => {
    if (!plan) return;
    const baseName = `cutflow-${plan.selected_style || 'project'}`;
    const srtContent = generateSrtContent(plan);
    const markerJson = generateMarkerJson(plan);
    triggerBlobDownload(srtContent, `${baseName}.srt`, 'text/plain;charset=utf-8');
    setTimeout(() => {
      triggerBlobDownload(
        markerJson,
        `${baseName}.markers.json`,
        'application/json;charset=utf-8'
      );
    }, 180);
  };

  const validation = useMemo(() => (plan ? validateEditingPlan(plan) : null), [plan]);
  const isSplitDesktopWorkspace = Boolean(
    isDesktop && !isAnalyzing && plan && (activeTab === 'studio' || activeTab === 'timeline')
  );
  const showMediaSidebar = activeTab === 'studio' || !plan;

  const sidebarElement = (embeddedInSplit: boolean) => (
    <StudioSidebar
      inputMode={inputMode}
      onInputModeChange={setInputMode}
      videoFile={videoFile}
      videoDuration={videoDuration}
      onSelectVideo={(file) => {
        setVideoFile(file);
        setExtractedFootageCaptions(null);
        setErrorMsg(null);
        setIsPlaying(false);
        const projId = activeProjectIdRef.current;
        if (file) {
          setVideoRotation(0);
          setHasExplicitAspectMode(false);
          saveProjectSnapshot(projId, { ...latestDraftRef.current, sourceVideoName: file.name }, { sourceVideoName: file.name });
          void saveMediaFile(projectMainVideoKey(projId), file).then(() => {
            void getProjectMediaSizeBytes(projId).then((bytes) => {
              setLibraryProjects(updateProjectMediaSize(projId, bytes));
            });
          });
          void captureVideoThumbnail(file).then((thumb) => {
            if (thumb) {
              setLibraryProjects(updateProjectThumbnail(projId, thumb));
            }
          });
        } else {
          saveProjectSnapshot(projId, { ...latestDraftRef.current, sourceVideoName: '' }, { sourceVideoName: '' });
          void deleteMediaFile(projectMainVideoKey(projId)).then(() => {
            void getProjectMediaSizeBytes(projId).then((bytes) => {
              setLibraryProjects(updateProjectMediaSize(projId, bytes));
            });
          });
        }
        handleRequestSeek(0);
      }}
      transcript={transcript}
      onTranscriptChange={setTranscript}
      visualContext={visualContext}
      onVisualContextChange={setVisualContext}
      targetDuration={targetDuration}
      onTargetDurationChange={setTargetDuration}
      selectedStyle={selectedStyle}
      onSelectedStyleChange={setSelectedStyle}
      directorNotes={directorNotes}
      onDirectorNotesChange={setDirectorNotes}
      isAnalyzing={isAnalyzing}
      analysisStatus={analysisStatus}
      onAnalyze={() => handleAnalyze()}
      onLoadSampleBrief={handleLoadSampleBrief}
      hasPlan={Boolean(plan)}
      audioLock={audioLock}
      onAudioLockChange={setAudioLock}
      onApplyStyleInstant={handleApplyStyleInstant}
      activeThemePack={plan?.style_profile?.theme_pack}
      onApplyThemePack={handleApplyThemePack}
      isExtractingCaptions={isExtractingCaptions}
      extractCaptionStatus={extractCaptionStatus}
      onExtractCaptions={() => handleExtractCaptionsFromFootage('sidebar')}
      hasExtractedFromFootage={Boolean(extractedFootageCaptions)}
      onApplyExtractedToTimeline={() => {
        if (extractedFootageCaptions) {
          handleApplyExtractedCaptions(extractedFootageCaptions, true);
        }
      }}
      hiddenInWorkspace={Boolean(plan && activeTab === 'timeline')}
      embeddedInSplit={embeddedInSplit}
    />
  );

  const previewElement = (compactMode: boolean, fillHeightMode: boolean) => (
    <PreviewMonitor
      videoUrl={videoUrl}
      videoFileSize={videoFile?.size ?? null}
      bgmUrl={bgmUrl}
      audioMix={audioMix}
      plan={plan}
      isPlaying={isPlaying}
      seekRequest={seekRequest}
      onPlayStateChange={setIsPlaying}
      onVideoDurationDetected={handleVideoDurationDetected}
      activeSegment={activeSegment}
      onActiveSegmentChange={setSelectedSegmentId}
      onRequestSeek={handleRequestSeek}
      brollAssets={brollAssets}
      footageMediaAssets={footageMediaAssets}
      narratorClips={narratorClips}
      onDownloadSrt={handleDownloadSrt}
      onProxyFileReady={handleProxyFileReady}
      onDoubleClickBroll={handleDoubleClickBroll}
      aspectMode={aspectMode}
      onAspectModeChange={handleAspectModeChange}
      hasExplicitAspectMode={hasExplicitAspectMode}
      videoRotation={videoRotation}
      onRotateVideo={handleRotateVideo}
      trackVisibility={trackVisibility}
      compact={compactMode}
      fillHeight={fillHeightMode}
    />
  );

  const renderTimelineWorkbench = (section: 'all' | 'tracks' | 'inspector') =>
    plan ? (
      <TimelineWorkbench
        plan={plan}
        defaultAspectMode={aspectMode}
        selectedSegmentId={selectedSegmentId}
        onSelectSegment={(id, seekTime) => {
          setSelectedSegmentId(id);
          if (typeof seekTime === 'number') {
            handleRequestSeek(seekTime, id);
          }
        }}
        onUpdateSegment={handleUpdateSegment}
        onChangeSegmentDuration={handleChangeSegmentDuration}
        onResizeSegmentEdge={handleResizeSegmentEdge}
        onMoveSegment={handleMoveSegment}
        onResizeSegmentIndependent={handleResizeSegmentIndependent}
        onUpdateSubTrackGlobal={handleUpdateSubTrackGlobal}
        onUpdateBgmTiming={handleUpdateBgmTiming}
        onScrubTime={handleScrubTime}
        videoDuration={videoDuration}
        selectedClipId={selectedClipId}
        onSelectClip={(clipId, seekTime) => {
          setSelectedClipId(clipId);
          if (typeof seekTime === 'number') {
            handleRequestSeek(seekTime);
          }
        }}
        onUpdateVideoClips={handleUpdateVideoClips}
        onDeleteVideoClip={handleDeleteVideoClip}
        onDuplicateVideoClip={handleDuplicateVideoClip}
        onResetVideoClips={handleResetVideoClips}
        footageMediaAssets={footageMediaAssets}
        onAddFootageLayer={handleAddFootageLayer}
        onRemoveFootageLayer={handleRemoveFootageLayer}
        onToggleFootageLayerVisibility={handleToggleFootageLayerVisibility}
        onUploadFootageVideo={handleUploadFootageVideo}
        onBeginTimelineDrag={handleBeginTimelineDrag}
        onInsertSegmentAfter={handleInsertSegmentAfter}
        onDuplicateSegment={handleDuplicateSegment}
        onDeleteSegment={handleDeleteSegment}
        activeTrack={activeTrack}
        onActiveTrackChange={setActiveTrack}
        onSplitAtPlayhead={handleSplitAtPlayhead}
        onOpenBrollModal={(segmentId) => {
          setSelectedSegmentId(segmentId);
          setBrollModalSegmentId(segmentId);
        }}
        canUndo={historyCounts.undo > 0}
        canRedo={historyCounts.redo > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onApplyCaptionPositionToAll={handleApplyCaptionPositionToAll}
        onApplyCaptionStyleToAll={handleApplyCaptionStyleToAll}
        onAlignAllCaptions={() => {
          commitPlan(
            (prev) => ({
              ...prev,
              segments: prev.segments.map((seg) => ({
                ...seg,
                caption: { ...seg.caption, timing: undefined },
              })),
            }),
            true
          );
          setCloudBanner({
            tone: 'success',
            text: 'Semua caption disejajarkan kembali ke segmen masing-masing.',
          });
        }}
        onApplyTransitionToAll={handleApplyTransitionToAll}
        onApplyBrollModeToAll={handleApplyBrollModeToAll}
        brollAssets={brollAssets}
        onAttachBroll={handleAttachBroll}
        bgmName={bgmFile?.name ?? null}
        onSelectBgm={handleSelectBgm}
        audioMix={audioMix}
        onAudioMixChange={setAudioMix}
        onUpdateColorFilter={handleUpdateColorFilter}
        section={section}
        showStudioExtras={showStudioExtras}
        onToggleStudioExtras={(next) =>
          setShowStudioExtras((prev) => (typeof next === 'boolean' ? next : !prev))
        }
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((prev) => !prev)}
        hasVideoFootage={Boolean(videoFile)}
        isExtractingCaptions={isExtractingCaptions}
        onExtractCaptionsToTimeline={() => handleExtractCaptionsFromFootage('timeline')}
        onClearTrackItem={handleClearTrackItem}
        selectedItems={selectedTimelineItems}
        onSelectedItemsChange={setSelectedTimelineItems}
        onDeleteSelectedItems={handleDeleteSelectedItems}
        trackVisibility={trackVisibility}
        onToggleTrackVisibility={handleToggleTrackVisibility}
        onApplyThemePack={handleApplyThemePack}
        onShowAllTracks={handleShowAllTracks}
        narratorClips={narratorClips}
        narratorProvider={narratorProvider}
        onNarratorProviderChange={handleNarratorProviderChange}
        narratorProviderStatus={narratorProviderStatus}
        narratorVoiceId={narratorVoiceId}
        onNarratorVoiceChange={handleNarratorVoiceChange}
        narratorRatePercent={narratorRatePercent}
        onNarratorRateChange={handleNarratorRateChange}
        narratorPitchPercent={narratorPitchPercent}
        onNarratorPitchChange={handleNarratorPitchChange}
        narratorCustomVoiceId={narratorCustomVoiceId}
        onNarratorCustomVoiceIdChange={handleNarratorCustomVoiceIdChange}
        isGeneratingNarrator={isGeneratingNarrator}
        narratorProgress={narratorProgress}
        narratorError={narratorError}
        syncDurationToNarrator={syncDurationToNarrator}
        onSyncDurationToNarratorChange={setSyncDurationToNarrator}
        audioLock={audioLock}
        onGenerateNarratorSegment={handleGenerateNarratorSegment}
        onGenerateNarratorAll={handleGenerateNarratorAll}
        onPreviewNarrator={handlePreviewNarrator}
        onDownloadNarratorWav={handleDownloadNarratorWav}
        onClearNarrator={handleClearNarrator}
        onOpenMarketeamQc={() => setMarketeamQcOpen(true)}
        onSaveUnifiedScript={handleSaveUnifiedScript}
      />
    ) : null;

  const brollModalSegment = useMemo(() => {
    if (!plan || brollModalSegmentId === null) return null;
    return plan.segments.find((s) => s.segment_id === brollModalSegmentId) || null;
  }, [plan, brollModalSegmentId]);

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-hidden flex flex-col bg-[#0B0E14] text-[#F1F5F9] ${
        isSplitDesktopWorkspace ? 'lg:h-screen lg:overflow-hidden' : ''
      }`}
    >
      {/* Sleek Single-Row 3-Zone Top Bar */}
      <header className="w-full px-3.5 sm:px-5 border-b border-[#1F2735] bg-[#0B0E14] flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 sm:gap-x-6 shrink-0">
        {/* Zone 1: Wordmark + Layout Switcher (when plan active on desktop) */}
        <div className="h-11 sm:h-12 flex items-center gap-3 shrink-0">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('projects');
            }}
            title="CutFlow Studio — Buka Galeri Projects"
            className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            CutFlow Studio
          </a>

          {!isAnalyzing && plan && activeTab !== 'json' && activeTab !== 'projects' && (
            <div
              className="hidden lg:flex items-center p-0.5 rounded-md bg-[#11161F] border border-[#1F2735]"
              aria-label="Pilih tata letak studio"
            >
              <button
                type="button"
                onClick={() => setLayoutPreset('default')}
                title="Tata letak Default: Media, Pratinjau, Detail di atas · Timeline penuh di bawah"
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  layoutPreset === 'default'
                    ? 'bg-[#1D2534] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Columns3 className="w-3 h-3" />
                Default
              </button>
              <button
                type="button"
                onClick={() => setLayoutPreset('vertical')}
                title="Tata letak Vertikal: Media & Detail di atas Timeline · Pratinjau tinggi penuh di kanan"
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  layoutPreset === 'vertical'
                    ? 'bg-[#1D2534] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <PanelRight className="w-3 h-3" />
                Vertikal
              </button>
            </div>
          )}
        </div>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav className="order-3 sm:order-none w-full sm:w-auto border-t border-[#1F2735] sm:border-t-0 grid grid-cols-4 sm:flex items-center sm:gap-6 text-xs sm:text-sm font-medium">
          {(
            [
              { id: 'projects', label: 'Projects' },
              { id: 'studio', label: 'Studio' },
              { id: 'timeline', label: 'Timeline' },
              { id: 'json', label: 'Output JSON' },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-2 sm:py-3 text-center border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#EA580C] text-white'
                    : 'border-transparent text-[#94A3B8] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Save, Reset, Install App & Primary Action */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 min-w-0 max-w-full">
          <button
            type="button"
            onClick={handleSaveLocalAndCloud}
            title={
              activeCloudRef
                ? `Simpan lokal & sinkronkan "${activeCloudRef.title}" (v${activeCloudRef.version})`
                : lastSavedAt
                ? `Auto-save aktif · Terakhir disimpan ${lastSavedAt} · Klik atau Ctrl+S`
                : 'Simpan draf proyek di browser (Ctrl+S)'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              justSaved
                ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC]'
                : 'border-[#1F2735] bg-[#11161F] hover:border-[#EA580C] text-[#CBD5E1] hover:text-white'
            }`}
          >
            {justSaved ? <Check className="w-3.5 h-3.5 text-[#4ADE80]" /> : <Save className="w-3.5 h-3.5" />}
            <span>{cloudSyncing ? 'Sync...' : justSaved ? 'Tersimpan' : 'Simpan'}</span>
            {!justSaved && !cloudSyncing && lastSavedAt && (
              <span className="hidden xl:inline text-[10px] font-mono text-[#64748B]">
                {lastSavedAt}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCloudModalOpen(true)}
            title={
              cloudUser
                ? activeCloudRef
                  ? `Cloud aktif: ${activeCloudRef.title} (v${activeCloudRef.version})`
                  : 'Kelola proyek cloud & ruang tim'
                : 'Masuk untuk sinkronisasi cloud & ruang tim'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              cloudUser
                ? activeCloudRef
                  ? 'border-[#EA580C]/60 bg-[#EA580C]/10 text-[#FDBA74] hover:bg-[#EA580C]/20'
                  : 'border-[#166534]/70 bg-[#0B2416]/60 text-[#86EFAC] hover:border-[#22C55E]'
                : 'border-[#1F2735] bg-[#11161F] hover:border-[#475569] text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Cloud className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline max-w-[100px] truncate">
              {activeCloudRef
                ? activeCloudRef.scope === 'team'
                  ? activeCloudRef.teamName || 'Tim'
                  : 'Cloud'
                : cloudUser
                ? 'Cloud & Tim'
                : 'Cloud'}
            </span>
          </button>
          {plan && activeTab !== 'json' && activeTab !== 'projects' && (
            <button
              type="button"
              onClick={handleDownloadJson}
              title="Ekspor JSON (juga tersedia di tab Output JSON)"
              aria-label="Ekspor JSON"
              className="inline-flex items-center justify-center p-1.5 rounded-md border border-[#1F2735] bg-transparent hover:bg-[#11161F] hover:border-[#334155] text-[#64748B] hover:text-[#CBD5E1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          )}
          <input
            ref={marketeamFileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleMarketeamFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => marketeamFileInputRef.current?.click()}
            title="Impor file antrean naskah MARKETEAM (.json, maks. 5 MB)"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#EA580C] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
            <span className="hidden lg:inline">MARKETEAM (.json)</span>
            <span className="lg:hidden">MT</span>
          </button>
          <button
            type="button"
            onClick={handleResetDraft}
            title="Buat proyek baru tanpa menimpa proyek sebelumnya"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#1F2735] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Baru</span>
          </button>
          <PWAInstallButton />
          {!plan && (
            <button
              type="button"
              onClick={() => {
                if (inputMode === 'video' && videoFile) {
                  handleAnalyze('video');
                } else {
                  setInputMode('transcript');
                  handleAnalyze('transcript');
                }
              }}
              disabled={isAnalyzing}
              className="flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Analisis Cepat
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Non-intrusive MARKETEAM Script Bridge Banner */}
      {incomingMarketeamItems.length > 0 && (
        <MarketeamImportBanner
          items={incomingMarketeamItems}
          activeIndex={activeMarketeamIndex}
          hasActivePlan={Boolean(plan)}
          onSelectIndex={setActiveMarketeamIndex}
          onFillStudioForm={handleFillStudioFromMarketeam}
          onCreateInstantDraft={handleCreateDraftFromMarketeam}
          onDismiss={handleDismissMarketeam}
          autoVoEnabled={autoVoEnabled}
          onAutoVoEnabledChange={handleAutoVoEnabledChange}
          narratorProvider={narratorProvider}
          onNarratorProviderChange={handleNarratorProviderChange}
          narratorVoiceId={narratorVoiceId}
          onNarratorVoiceChange={handleNarratorVoiceChange}
          narratorProviderStatus={narratorProviderStatus}
        />
      )}

      {/* Compact Non-Blocking Auto-VO / Batch TTS Progress Bar */}
      {narratorBatchState.visible && (
        <div
          role="status"
          aria-live="polite"
          className={`mx-3 sm:mx-4 mt-2 px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs shrink-0 min-w-0 ${
            narratorBatchState.failedSegmentIds.length > 0
              ? 'border-[#B45309]/60 bg-[#1C1610] text-[#FDE68A]'
              : narratorBatchState.running
              ? 'border-[#EA580C]/50 bg-[#11161F] text-[#F8FAFC]'
              : narratorBatchState.cancelled
              ? 'border-[#334155] bg-[#11161F] text-[#CBD5E1]'
              : 'border-[#166534]/60 bg-[#0D1A13] text-[#BBF7D0]'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
            {narratorBatchState.running ? (
              <Loader2 className="w-3.5 h-3.5 text-[#EA580C] animate-spin shrink-0 mt-0.5 sm:mt-0" />
            ) : narratorBatchState.failedSegmentIds.length > 0 ? (
              <AlertCircle className="w-3.5 h-3.5 text-[#FBBF24] shrink-0 mt-0.5 sm:mt-0" />
            ) : (
              <Volume2 className="w-3.5 h-3.5 text-[#4ADE80] shrink-0 mt-0.5 sm:mt-0" />
            )}
            <span className="font-medium leading-snug break-words min-w-0">
              {narratorBatchState.message}
              {narratorBatchState.running && narratorBatchState.fallbackCount > 0
                ? ` · ${narratorBatchState.fallbackCount} fallback Edge`
                : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {narratorBatchState.running ? (
              <button
                type="button"
                onClick={handleCancelNarratorBatch}
                className="px-2.5 py-1 rounded border border-[#334155] bg-[#0B0E14] hover:border-[#F87171] hover:text-[#FCA5A5] text-[11px] font-medium text-[#E2E8F0] transition-colors cursor-pointer"
              >
                Batal
              </button>
            ) : (
              <>
                {narratorBatchState.failedSegmentIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleRetryFailedNarratorSegments()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#EA580C] hover:bg-[#F97316] text-[11px] font-semibold text-white transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Ulangi Gagal ({narratorBatchState.failedSegmentIds.length})
                  </button>
                )}
                {narratorBatchState.cancelled && (
                  <button
                    type="button"
                    onClick={() => void runNarratorBatch({ onlyMissing: true })}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#EA580C] hover:bg-[#F97316] text-[11px] font-semibold text-white transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Lanjutkan
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNarratorBatchState(INITIAL_NARRATOR_BATCH_STATE)}
                  aria-label="Tutup status VO"
                  className="p-1 rounded text-[#94A3B8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Main Studio Workspace OR Full-Width Projects Gallery */}
      {activeTab === 'projects' ? (
        <ProjectsGallery
          localProjects={libraryProjects}
          activeProjectId={activeProjectId}
          cloudUser={cloudUser}
          cloudProjects={galleryCloudProjects}
          cloudLoading={galleryCloudLoading}
          cloudError={galleryCloudError}
          onRefreshCloud={refreshGalleryCloud}
          onOpenCloudModal={() => setCloudModalOpen(true)}
          onCreateNewProject={handleCreateNewProject}
          onOpenLocalProject={handleOpenLocalProject}
          onDuplicateLocalProject={handleDuplicateLocalProject}
          onRenameLocalProject={handleRenameLocalProject}
          onMoveToTrash={handleMoveProjectToTrash}
          onRestoreFromTrash={handleRestoreProjectFromTrash}
          onPermanentDelete={handlePermanentDeleteProject}
          onEmptyTrash={handleEmptyTrash}
          onOpenCloudProject={handleOpenCloudFromGallery}
          onOpenCharacters={() => setCharacterModalOpen(true)}
          onOpenAiClipper={() => setAiClipperOpen(true)}
          characterCount={characterProfiles.length}
          busyProjectId={galleryBusyId}
        />
      ) : (
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 w-full min-w-0">
        {!isSplitDesktopWorkspace && sidebarElement(false)}

        {/* Right Main Viewport */}
        <main
          className={`flex-1 flex flex-col min-w-0 min-h-0 ${
            isSplitDesktopWorkspace ? 'lg:overflow-hidden' : 'overflow-y-auto'
          }`}
        >
          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="mx-3.5 sm:mx-5 mt-4 px-3.5 sm:px-4 py-3 rounded-lg border border-[#7F1D1D] bg-[#450A0A]/60 flex items-start gap-2.5 text-xs text-[#FECACA]"
            >
              <AlertCircle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-white">Analisis Gagal</p>
                <p className="mt-0.5 leading-relaxed break-words">{errorMsg}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateManualTimeline}
                    className="px-3 py-1.5 rounded-md border border-[#F59E0B]/50 bg-[#1C1608] hover:bg-[#2B220B] text-xs font-medium text-[#FDE047] transition-colors cursor-pointer"
                  >
                    Susun Timeline Manual (Tanpa AI)
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-[#FCA5A5] hover:text-white text-xs font-medium cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Loading Skeleton State */}
          {isAnalyzing && (
            <div className="p-4 sm:p-6 space-y-5">
              <div className="rounded-lg border border-[#1F2735] bg-[#11161F] p-4 sm:p-5">
                <p className="text-sm font-semibold text-white">
                  {analysisStatus || 'Menganalisis ucapan, intonasi, jeda, dan konteks visual...'}
                </p>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Menyusun segmentasi 2–4 detik, caption &le;4 kata, gerakan kamera, kata kunci B-Roll Inggris, dan penanda SFX sesuai gaya{' '}
                  <span className="font-mono text-[#E2E8F0]">{selectedStyle}</span>.
                </p>
                <div className="mt-5 space-y-3">
                  <div className="h-40 rounded-md bg-[#161C27] animate-pulse" />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Empty State Before First Analysis */}
          {!isAnalyzing && !plan && activeTab === 'json' && (
            <JsonOutputPanel
              plan={null}
              onDownloadJson={handleDownloadJson}
              onDownloadSrt={handleDownloadSrt}
              onDownloadFcpxml={handleDownloadFcpxml}
              onDownloadPremiereXml={handleDownloadPremiereXml}
              onDownloadSrtMarkerBundle={handleDownloadSrtMarkerBundle}
              onImportPlan={handleImportPlan}
              onDetectMarketeamItems={(items) => handleLoadMarketeamItems(items, 'Impor JSON')}
            />
          )}

          {!isAnalyzing && !plan && activeTab !== 'json' && (
            <div className="flex-1 flex flex-col">
              <PreviewMonitor
                videoUrl={videoUrl}
                videoFileSize={videoFile?.size ?? null}
                bgmUrl={bgmUrl}
                audioMix={audioMix}
                plan={null}
                isPlaying={isPlaying}
                seekRequest={seekRequest}
                onPlayStateChange={setIsPlaying}
                onVideoDurationDetected={handleVideoDurationDetected}
                activeSegment={null}
                onActiveSegmentChange={NOOP_ACTIVE_SEGMENT_CHANGE}
                onRequestSeek={handleRequestSeek}
                brollAssets={brollAssets}
                footageMediaAssets={footageMediaAssets}
                narratorClips={narratorClips}
                onDownloadSrt={handleDownloadSrt}
                onProxyFileReady={handleProxyFileReady}
                aspectMode={aspectMode}
                onAspectModeChange={handleAspectModeChange}
                hasExplicitAspectMode={hasExplicitAspectMode}
                videoRotation={videoRotation}
                onRotateVideo={handleRotateVideo}
              />

              <div className="p-4 sm:p-6 max-w-4xl">
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Ubah video mentah menjadi rencana editing JSON murni
                </h1>
                <p className="text-sm text-[#94A3B8] mt-2 leading-relaxed max-w-2xl">
                  Unggah rekaman mentah atau gunakan mode Transkrip &amp; Brief di panel kiri, pilih parameter{' '}
                  <span className="font-mono text-[#E2E8F0]">selected_style</span>, lalu jalankan analisis otomatis.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
                  <div className="p-4 rounded-lg border border-[#1F2735] bg-[#11161F]">
                    <Film className="w-4 h-4 text-[#EA580C] mb-2.5" />
                    <h2 className="text-sm font-semibold text-white">Potongan 2–4 Detik &amp; Motion</h2>
                    <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                      Segmentasi rapat dengan variasi zoom_in, zoom_out, shake, glitch, dan static pada titik emosi.
                    </p>
                  </div>
                  <div className="p-4 rounded-lg border border-[#1F2735] bg-[#11161F]">
                    <Sliders className="w-4 h-4 text-[#EA580C] mb-2.5" />
                    <h2 className="text-sm font-semibold text-white">Caption &le;4 Kata &amp; B-Roll EN</h2>
                    <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                      Ekstraksi kata kunci berdampak tinggi, kueri video stok berbahasa Inggris, serta sinkronisasi SFX.
                    </p>
                  </div>
                  <div className="p-4 rounded-lg border border-[#1F2735] bg-[#11161F]">
                    <FileCode2 className="w-4 h-4 text-[#EA580C] mb-2.5" />
                    <h2 className="text-sm font-semibold text-white">Siap Pakai JSON Murni</h2>
                    <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                      Format JSON bersih tanpa teks pengantar, siap disalin ke pipeline rendering atau NLE otomatis.
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('transcript');
                      handleAnalyze('transcript');
                    }}
                    className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    Coba Analisis Contoh Video
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateManualTimeline}
                    className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-lg border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer"
                  >
                    Susun Timeline Manual (Tanpa AI)
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Populated Workspace Views */}
          {!isAnalyzing && plan && (
            <>
              {(activeTab === 'studio' || activeTab === 'timeline') && (
                <>
                  {/* MOBILE WORKSPACE (< 1024px): Preview on Top, Timeline + Inspector below */}
                  {!isDesktop && (
                    <div className="flex flex-col flex-1 min-w-0">
                      {previewElement(activeTab === 'timeline', false)}
                      {renderTimelineWorkbench('all')}
                    </div>
                  )}

                  {/* DESKTOP CAPCUT WORKSPACE (>= 1024px) */}
                  {isDesktop && layoutPreset === 'default' && (
                    <div
                      ref={splitWorkspaceRef}
                      className="flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden"
                    >
                      {/* Top 3-Pane Row: [Media] <-> [Preview] <-> [Detail] */}
                      <div
                        style={{ height: `${paneSizes.topHeight}px`, maxHeight: 'calc(100% - 190px)' }}
                        className="flex flex-row items-stretch shrink-0 min-h-[260px] min-w-0"
                      >
                        {showMediaSidebar && (
                          <>
                            <div
                              style={{ width: `${paneSizes.mediaWidth}px` }}
                              className="shrink-0 h-full min-w-0 overflow-hidden"
                            >
                              {sidebarElement(true)}
                            </div>
                            <div
                              role="separator"
                              aria-orientation="vertical"
                              aria-label="Geser lebar panel Media"
                              title="Geser untuk ubah lebar Media (klik ganda untuk reset)"
                              onPointerDown={startPaneDrag('mediaWidth', 'x', 240, 460)}
                              onDoubleClick={() =>
                                setPaneSizes((p) => ({
                                  ...p,
                                  mediaWidth: DEFAULT_PANE_SIZES.mediaWidth,
                                }))
                              }
                              className="w-2 shrink-0 cursor-col-resize group relative bg-[#0B0E14] select-none"
                            >
                              <div
                                className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-px transition-colors ${
                                  activeResizeKey === 'mediaWidth'
                                    ? 'bg-[#EA580C]'
                                    : 'bg-[#1F2735] group-hover:bg-[#EA580C]/80'
                                }`}
                              />
                              <div
                                className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-8 rounded-full transition-colors ${
                                  activeResizeKey === 'mediaWidth'
                                    ? 'bg-[#EA580C]'
                                    : 'bg-[#334155] group-hover:bg-[#EA580C]'
                                }`}
                              />
                            </div>
                          </>
                        )}

                        {/* Center Preview Monitor */}
                        <div className="flex-1 min-w-[260px] h-full overflow-hidden">
                          {previewElement(true, true)}
                        </div>

                        {/* Splitter between Preview and Detail */}
                        <div
                          role="separator"
                          aria-orientation="vertical"
                          aria-label="Geser lebar panel Detail"
                          title="Geser untuk ubah lebar Detail (klik ganda untuk reset)"
                          onPointerDown={startPaneDrag('detailWidth', 'x', 260, 720, true)}
                          onDoubleClick={() =>
                            setPaneSizes((p) => ({
                              ...p,
                              detailWidth: DEFAULT_PANE_SIZES.detailWidth,
                            }))
                          }
                          className="w-2 shrink-0 cursor-col-resize group relative bg-[#0B0E14] select-none"
                        >
                          <div
                            className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-px transition-colors ${
                              activeResizeKey === 'detailWidth'
                                ? 'bg-[#EA580C]'
                                : 'bg-[#1F2735] group-hover:bg-[#EA580C]/80'
                            }`}
                          />
                          <div
                            className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-8 rounded-full transition-colors ${
                              activeResizeKey === 'detailWidth'
                                ? 'bg-[#EA580C]'
                                : 'bg-[#334155] group-hover:bg-[#EA580C]'
                            }`}
                          />
                        </div>

                        {/* Right Detail Inspector Pane */}
                        <div
                          style={{ width: `${paneSizes.detailWidth}px` }}
                          className="shrink-0 h-full min-w-0 overflow-hidden"
                        >
                          {renderTimelineWorkbench('inspector')}
                        </div>
                      </div>

                      {/* Horizontal Splitter between Top Row and Bottom Timeline */}
                      <div
                        role="separator"
                        aria-orientation="horizontal"
                        aria-label="Geser tinggi area pratinjau dan timeline"
                        title="Geser atas/bawah untuk ubah tinggi Timeline (klik ganda untuk reset)"
                        onPointerDown={startPaneDrag('topHeight', 'y', 280, 680)}
                        onDoubleClick={() =>
                          setPaneSizes((p) => ({ ...p, topHeight: DEFAULT_PANE_SIZES.topHeight }))
                        }
                        className="h-2 shrink-0 cursor-row-resize group relative bg-[#0B0E14] select-none"
                      >
                        <div
                          className={`absolute inset-x-0 top-1/2 -translate-y-1/2 h-px transition-colors ${
                            activeResizeKey === 'topHeight'
                              ? 'bg-[#EA580C]'
                              : 'bg-[#1F2735] group-hover:bg-[#EA580C]/80'
                          }`}
                        />
                        <div
                          className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-1 w-10 rounded-full transition-colors ${
                            activeResizeKey === 'topHeight'
                              ? 'bg-[#EA580C]'
                              : 'bg-[#334155] group-hover:bg-[#EA580C]'
                          }`}
                        />
                      </div>

                      {/* Bottom Full-Width Multi-Track Timeline */}
                      <div className="flex-1 min-h-[180px] min-w-0 overflow-hidden flex flex-col">
                        {renderTimelineWorkbench('tracks')}
                      </div>
                    </div>
                  )}

                  {isDesktop && layoutPreset === 'vertical' && (
                    <div
                      ref={splitWorkspaceRef}
                      className="flex flex-row flex-1 min-h-0 min-w-0 overflow-hidden"
                    >
                      {/* Left Column: Top [Media <-> Detail] + Bottom [Timeline] */}
                      <div className="flex-1 min-w-[360px] flex flex-col min-h-0 overflow-hidden">
                        {/* Top-Left Row */}
                        <div
                          style={{ height: `${paneSizes.topHeight}px`, maxHeight: 'calc(100% - 190px)' }}
                          className="flex flex-row items-stretch shrink-0 min-h-[240px] min-w-0"
                        >
                          {showMediaSidebar && (
                            <>
                              <div
                                style={{ width: `${paneSizes.mediaWidth}px` }}
                                className="shrink-0 h-full min-w-0 overflow-hidden"
                              >
                                {sidebarElement(true)}
                              </div>
                              <div
                                role="separator"
                                aria-orientation="vertical"
                                aria-label="Geser lebar panel Media"
                                title="Geser untuk ubah lebar Media (klik ganda untuk reset)"
                                onPointerDown={startPaneDrag('mediaWidth', 'x', 240, 460)}
                                onDoubleClick={() =>
                                  setPaneSizes((p) => ({
                                    ...p,
                                    mediaWidth: DEFAULT_PANE_SIZES.mediaWidth,
                                  }))
                                }
                                className="w-2 shrink-0 cursor-col-resize group relative bg-[#0B0E14] select-none"
                              >
                                <div
                                  className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-px transition-colors ${
                                    activeResizeKey === 'mediaWidth'
                                      ? 'bg-[#EA580C]'
                                      : 'bg-[#1F2735] group-hover:bg-[#EA580C]/80'
                                  }`}
                                />
                                <div
                                  className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-8 rounded-full transition-colors ${
                                    activeResizeKey === 'mediaWidth'
                                      ? 'bg-[#EA580C]'
                                      : 'bg-[#334155] group-hover:bg-[#EA580C]'
                                  }`}
                                />
                              </div>
                            </>
                          )}

                          {/* Top-Middle Detail Inspector Pane */}
                          <div className="flex-1 min-w-[260px] h-full overflow-hidden">
                            {renderTimelineWorkbench('inspector')}
                          </div>
                        </div>

                        {/* Horizontal Splitter between Top-Left and Timeline */}
                        <div
                          role="separator"
                          aria-orientation="horizontal"
                          aria-label="Geser tinggi area Detail dan Timeline"
                          title="Geser atas/bawah untuk ubah tinggi Timeline (klik ganda untuk reset)"
                          onPointerDown={startPaneDrag('topHeight', 'y', 240, 640)}
                          onDoubleClick={() =>
                            setPaneSizes((p) => ({ ...p, topHeight: DEFAULT_PANE_SIZES.topHeight }))
                          }
                          className="h-2 shrink-0 cursor-row-resize group relative bg-[#0B0E14] select-none"
                        >
                          <div
                            className={`absolute inset-x-0 top-1/2 -translate-y-1/2 h-px transition-colors ${
                              activeResizeKey === 'topHeight'
                                ? 'bg-[#EA580C]'
                                : 'bg-[#1F2735] group-hover:bg-[#EA580C]/80'
                            }`}
                          />
                          <div
                            className={`absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-1 w-10 rounded-full transition-colors ${
                              activeResizeKey === 'topHeight'
                                ? 'bg-[#EA580C]'
                                : 'bg-[#334155] group-hover:bg-[#EA580C]'
                            }`}
                          />
                        </div>

                        {/* Bottom-Left Multi-Track Timeline */}
                        <div className="flex-1 min-h-[180px] min-w-0 overflow-hidden flex flex-col">
                          {renderTimelineWorkbench('tracks')}
                        </div>
                      </div>

                      {/* Vertical Splitter between Left Workspace and Right Full-Height Preview */}
                      <div
                        role="separator"
                        aria-orientation="vertical"
                        aria-label="Geser untuk mengatur lebar panel Pratinjau"
                        title="Geser kiri/kanan untuk perbesar/perkecil Pratinjau (klik ganda untuk reset)"
                        onPointerDown={startPaneDrag('verticalPreviewWidth', 'x', 280, 760, true)}
                        onDoubleClick={() =>
                          setPaneSizes((p) => ({
                            ...p,
                            verticalPreviewWidth: DEFAULT_PANE_SIZES.verticalPreviewWidth,
                          }))
                        }
                        className="w-2.5 shrink-0 cursor-col-resize group relative bg-[#0B0E14] select-none"
                      >
                        <div
                          className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-px transition-colors ${
                            activeResizeKey === 'verticalPreviewWidth'
                              ? 'bg-[#EA580C]'
                              : 'bg-[#1F2735] group-hover:bg-[#EA580C]/80'
                          }`}
                        />
                        <div
                          className={`absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-12 rounded-full transition-colors ${
                            activeResizeKey === 'verticalPreviewWidth'
                              ? 'bg-[#EA580C]'
                              : 'bg-[#334155] group-hover:bg-[#EA580C]'
                          }`}
                        />
                      </div>

                      {/* Right Full-Height Preview Monitor */}
                      <div
                        style={{ width: `${paneSizes.verticalPreviewWidth}px` }}
                        className="shrink-0 h-full min-w-0 overflow-hidden"
                      >
                        {previewElement(true, true)}
                      </div>
                    </div>
                  )}
                </>
              )}

              {activeTab === 'json' && (
                <JsonOutputPanel
                  plan={plan}
                  onDownloadJson={handleDownloadJson}
                  onDownloadSrt={handleDownloadSrt}
                  onDownloadFcpxml={handleDownloadFcpxml}
                  onDownloadPremiereXml={handleDownloadPremiereXml}
                  onDownloadSrtMarkerBundle={handleDownloadSrtMarkerBundle}
                  onImportPlan={handleImportPlan}
                  onDetectMarketeamItems={(items) => handleLoadMarketeamItems(items, 'Impor JSON')}
                />
              )}
            </>
          )}
        </main>
      </div>

      )}

      {/* Double-Click B-Roll Quick Pop-up Editor Modal */}
      <BRollEditModal
        segment={brollModalSegment}
        attachedAsset={brollModalSegment ? brollAssets[brollModalSegment.segment_id] : undefined}
        highlightColor={plan?.style_profile?.highlight_color || '#FACC15'}
        selectedStyle={plan?.selected_style}
        styleProfile={plan?.style_profile}
        defaultAspectMode={aspectMode}
        videoUrl={videoUrl}
        characterProfiles={characterProfiles}
        planCharacter={plan?.character_profile ?? null}
        suggestedCharacter={
          !plan?.character_profile ? findMatchingCharacterForPlan(plan, characterProfiles) : null
        }
        characterRefPhotoVersion={characterRefPhotoVersion}
        onSelectPlanCharacter={(profile) => {
          setPlan((prev) => {
            if (!prev) return prev;
            if (!profile) {
              const { character_profile: _removed, ...rest } = prev;
              return rest;
            }
            return { ...prev, character_profile: toCharacterAnchorRef(profile) };
          });
        }}
        onOpenCharacterLibrary={() => setCharacterModalOpen(true)}
        onClose={() => setBrollModalSegmentId(null)}
        onUpdateSegment={(segId, updater) => handleUpdateSegment(segId, updater, true)}
        onAttachBroll={handleAttachBroll}
      />

      <CharacterLibraryModal
        open={characterModalOpen}
        onClose={() => setCharacterModalOpen(false)}
        profiles={characterProfiles}
        activeCharacterId={plan?.character_profile?.id ?? null}
        onRefPhotosChanged={() => setCharacterRefPhotoVersion((v) => v + 1)}
        onSaveProfiles={(next) => {
          setCharacterProfiles(next);
          saveCharacterProfiles(next);
        }}
        onSelectActiveCharacter={
          plan
            ? (profile) => {
                setPlan((prev) => {
                  if (!prev) return prev;
                  if (!profile) {
                    const { character_profile: _removed, ...rest } = prev;
                    return rest;
                  }
                  return { ...prev, character_profile: toCharacterAnchorRef(profile) };
                });
              }
            : undefined
        }
      />

      <AiClipperWorkspace
        open={aiClipperOpen}
        onClose={() => setAiClipperOpen(false)}
        onClipsCreated={(projects, openProjectId) => {
          setLibraryProjects(projects);
          if (openProjectId) {
            handleOpenLocalProject(openProjectId);
          } else {
            setCloudBanner({
              tone: 'success',
              text: 'Draf klip vertikal 9:16 berhasil ditambahkan ke daftar Projects.',
            });
          }
        }}
      />

      {/* Cloud & Team Workspace Modal */}
      <CloudWorkspaceModal
        open={cloudModalOpen}
        onClose={() => setCloudModalOpen(false)}
        user={cloudUser}
        authReady={authReady}
        authBusy={authBusy}
        authError={authError}
        onSignIn={handleCloudSignIn}
        onSignOut={handleCloudSignOut}
        activeCloudRef={activeCloudRef}
        getCurrentSnapshot={getCurrentCloudSnapshot}
        onProjectLoaded={handleCloudProjectLoaded}
        onActiveRefChange={handleLinkActiveCloudRef}
        defaultProjectTitle={
          plan?.video_summary?.slice(0, 60) ||
          videoFile?.name?.replace(/\.[^/.]+$/, '') ||
          'Proyek CutFlow'
        }
      />

      {plan && (
        <MarketeamQcModal
          open={marketeamQcOpen}
          onClose={() => setMarketeamQcOpen(false)}
          plan={plan}
          projectTitle={
            libraryProjects.find((p) => p.id === activeProjectId)?.title ||
            plan.video_summary?.slice(0, 60) ||
            videoFile?.name?.replace(/\.[^/.]+$/, '') ||
            'Proyek CutFlow Studio'
          }
          initialBrandName={incomingMarketeamItems[activeMarketeamIndex]?.brand || undefined}
          onApplyRevision={handleApplyMarketeamQcRevision}
        />
      )}

      {cloudBanner && (
        <div
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-lg w-[calc(100%-24px)] rounded-lg border px-3.5 py-2.5 shadow-2xl flex items-center justify-between gap-3 text-xs ${
            cloudBanner.tone === 'success'
              ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC]'
              : cloudBanner.tone === 'warning'
              ? 'border-[#B45309] bg-[#2D1B06] text-[#FCD34D]'
              : cloudBanner.tone === 'error'
              ? 'border-[#7F1D1D] bg-[#2A0E0E] text-[#FCA5A5]'
              : 'border-[#334155] bg-[#11161F] text-[#E2E8F0]'
          }`}
        >
          <span>{cloudBanner.text}</span>
          <button
            type="button"
            onClick={() => setCloudBanner(null)}
            className="text-current/80 hover:text-current font-semibold shrink-0 cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
