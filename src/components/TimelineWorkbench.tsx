import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Volume2,
  Film,
  Move,
  Type as TypeIcon,
  Layers,
  Upload,
  X,
  Plus,
  Copy,
  Trash2,
  Scissors,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Music,
  Palette,
  SlidersHorizontal,
  Maximize2,
  PictureInPicture2,
  RotateCcw,
  Pencil,
  Play,
  Pause,
  Captions,
  Loader2,
  Eye,
  EyeOff,
  Video,
  VolumeX,
  BoxSelect,
  CheckSquare,
  Search,
  Mic,
  Download,
  Sparkles,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import {
  buildMasterNarrationScript,
  MASTER_NARRATOR_SEGMENT_ID,
} from '../utils/narratorAudio';
import { UnifiedScriptModal } from './UnifiedScriptModal';
import {
  CAPTION_COLOR_PALETTES,
  COLOR_FILTER_PRESETS,
  DEFAULT_CAPTION_FONT_SCALE,
  DEFAULT_TRACK_VISIBILITY,
  getAutoSyncSfxForTransition,
  STYLE_THEME_PACKS,
  type AudioMixConfig,
  type BgmTimingConfig,
  type BRollMotionGraphic,
  type BRollOverlayConfig,
  type BRollOverlayPosition,
  type CameraMotionType,
  type CaptionAnimation,
  type CaptionBoxStyle,
  type CaptionPosition,
  type CaptionTextCase,
  type ChartDirection,
  type ColorFilterConfig,
  type ColorFilterPreset,
  type EditingPlan,
  type EditSegment,
  type FootageMediaAsset,
  type MotionGraphicTemplate,
  type SfxSyncPoint,
  type SfxType,
  type SpeedCurvePreset,
  type StyleThemePackId,
  type ToggleableTrackKey,
  type TrackVisibilityMap,
  type TransitionType,
  type VideoClip,
} from '../types/editor';
import {
  computePlanTotalDuration,
  countWords,
  findActiveTrackSegmentAtTime,
  formatTimecode,
  getClipsForLayer,
  getEffectiveFootageLayers,
  getEffectiveVideoClips,
  MIN_TRACK_ITEM_DURATION,
  resolveGlobalTrackRange,
} from '../utils/formatters';
import { playSfxCue } from '../utils/sfxEngine';
import { playbackBus } from '../utils/playbackBus';
import { hasActiveMotionGraphic } from '../utils/brollMotionGraphics';
import {
  buildSpeedCurveSvgPath,
  clampPlaybackRate,
  computeClipDurationForSpeed,
  getSpeedCurveDef,
  MAX_PLAYBACK_RATE,
  MIN_PLAYBACK_RATE,
  SPEED_CURVE_PRESETS,
  SPEED_QUICK_PRESETS,
} from '../utils/speedCurve';
import type { BRollAsset } from '../utils/videoRenderer';
import {
  CHART_DIRECTIONS,
  ensureMotionGraphic,
  ensureOverlayConfig,
  MOTION_GRAPHIC_OPTIONS,
  OVERLAY_POSITIONS,
} from './BRollEditModal';
import {
  BROLL_DRAG_MIME,
  BROLL_PRESET_CARDS,
  BRollPresetGallery,
  mergePresetWithSegment,
  type BRollPresetMeta,
} from './BRollPresetGallery';
import { StockBRollSearchPanel } from './StockBRollSearchPanel';
import {
  CAPTION_TEXT_CASE_OPTIONS,
  DEFAULT_NARRATOR_PROVIDER_ID,
  DEFAULT_NARRATOR_VOICE_ID,
  getVoicesForProvider,
  NARRATOR_PROVIDERS,
  resolveVoiceForProvider,
  type NarratorClip,
  type NarratorProviderId,
  type NarratorProviderStatusMap,
  type NarratorVoiceId,
} from '../utils/narratorAudio';

export type TimelineTrackType =
  | 'footage'
  | 'segment'
  | 'caption'
  | 'motion'
  | 'broll'
  | 'sfx'
  | 'bgm';

export interface TimelineSelectionItem {
  track: TimelineTrackType;
  id: number;
}

export function makeSelectionKey(track: TimelineTrackType, id: number): string {
  return `${track}:${id}`;
}

interface TimelineWorkbenchProps {
  plan: EditingPlan;
  selectedSegmentId: number | null;
  onSelectSegment: (segmentId: number, seekTime?: number) => void;
  onUpdateSegment: (
    segmentId: number,
    updater: (seg: EditSegment) => EditSegment,
    recordHistory?: boolean
  ) => void;
  onChangeSegmentDuration: (segmentId: number, duration: number) => void;
  onResizeSegmentEdge: (
    segmentId: number,
    edge: 'left' | 'right',
    nextDuration: number,
    recordHistory?: boolean
  ) => void;
  onMoveSegment?: (segmentId: number, nextStart: number, recordHistory?: boolean) => void;
  onResizeSegmentIndependent?: (
    segmentId: number,
    edge: 'left' | 'right',
    nextStart: number,
    nextDuration: number,
    recordHistory?: boolean
  ) => void;
  onUpdateSubTrackGlobal?: (
    segmentId: number,
    track: 'caption' | 'motion' | 'broll' | 'sfx',
    nextStart: number,
    nextDuration: number,
    recordHistory?: boolean
  ) => void;
  onUpdateBgmTiming?: (nextTiming: BgmTimingConfig | undefined, recordHistory?: boolean) => void;
  onScrubTime?: (time: number) => void;
  videoDuration?: number | null;
  selectedClipId?: number | null;
  onSelectClip?: (clipId: number | null, seekTime?: number) => void;
  onUpdateVideoClips?: (clips: VideoClip[], recordHistory?: boolean) => void;
  onDeleteVideoClip?: (clipId: number) => void;
  onDuplicateVideoClip?: (clipId: number) => void;
  onResetVideoClips?: () => void;
  footageMediaAssets?: Record<string, FootageMediaAsset>;
  onAddFootageLayer?: () => void;
  onRemoveFootageLayer?: (layer: number) => void;
  onToggleFootageLayerVisibility?: (layer: number) => void;
  onUploadFootageVideo?: (layer: number, file: File, targetClipId?: number) => void;
  onBeginTimelineDrag?: () => void;
  onInsertSegmentAfter: (segmentId: number) => void;
  onDuplicateSegment: (segmentId: number) => void;
  onDeleteSegment: (segmentId: number) => void;
  activeTrack: TimelineTrackType;
  onActiveTrackChange: (track: TimelineTrackType) => void;
  onSplitAtPlayhead: (track?: TimelineTrackType) => void;
  onOpenBrollModal: (segmentId: number) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onApplyCaptionPositionToAll: (position: CaptionPosition) => void;
  onApplyCaptionStyleToAll?: (
    caption: Pick<
      EditSegment['caption'],
      'position' | 'box_style' | 'animation' | 'font_scale' | 'text_color' | 'highlight_color'
    >
  ) => void;
  onAlignAllCaptions?: () => void;
  onApplyTransitionToAll?: (transition: TransitionType, syncSfx?: boolean) => void;
  onApplyBrollModeToAll?: (mode: 'fullscreen' | 'overlay') => void;
  brollAssets: Record<number, BRollAsset>;
  onAttachBroll: (segmentId: number, file: File | null) => void;
  bgmName?: string | null;
  onSelectBgm: (file: File | null) => void;
  audioMix: AudioMixConfig;
  onAudioMixChange: (next: AudioMixConfig) => void;
  onUpdateColorFilter: (next: ColorFilterConfig) => void;
  section?: 'all' | 'tracks' | 'inspector';
  showStudioExtras?: boolean;
  onToggleStudioExtras?: (next?: boolean) => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  hasVideoFootage?: boolean;
  isExtractingCaptions?: boolean;
  onExtractCaptionsToTimeline?: () => void;
  onClearTrackItem?: (segmentId: number, track: TimelineTrackType) => void;
  selectedItems?: TimelineSelectionItem[];
  onSelectedItemsChange?: (items: TimelineSelectionItem[]) => void;
  onDeleteSelectedItems?: (items: TimelineSelectionItem[]) => void;
  trackVisibility?: TrackVisibilityMap;
  onToggleTrackVisibility?: (track: ToggleableTrackKey) => void;
  onShowAllTracks?: () => void;
  onApplyThemePack?: (packId: StyleThemePackId) => void;
  defaultAspectMode?: '16:9' | '9:16';
  narratorClips?: Record<number, NarratorClip>;
  narratorProvider?: NarratorProviderId;
  onNarratorProviderChange?: (provider: NarratorProviderId) => void;
  narratorProviderStatus?: NarratorProviderStatusMap | null;
  narratorVoiceId?: NarratorVoiceId;
  onNarratorVoiceChange?: (voiceId: NarratorVoiceId) => void;
  narratorRatePercent?: number;
  onNarratorRateChange?: (ratePercent: number) => void;
  narratorPitchPercent?: number;
  onNarratorPitchChange?: (pitchPercent: number) => void;
  narratorCustomVoiceId?: string;
  onNarratorCustomVoiceIdChange?: (voiceId: string) => void;
  isGeneratingNarrator?: boolean;
  narratorProgress?: string;
  narratorError?: string | null;
  syncDurationToNarrator?: boolean;
  onSyncDurationToNarratorChange?: (next: boolean) => void;
  audioLock?: boolean;
  onGenerateNarratorSegment?: (segmentId: number) => void;
  onGenerateNarratorAll?: () => void;
  onPreviewNarrator?: (segmentId?: number) => void;
  onDownloadNarratorWav?: () => void;
  onClearNarrator?: () => void;
  onOpenMarketeamQc?: () => void;
  onSaveUnifiedScript?: (fullScript: string, regenerateMasterVo: boolean) => void;
}

const CAMERA_MOTIONS: CameraMotionType[] = ['zoom_in', 'zoom_out', 'shake', 'glitch', 'static'];
const TRANSITIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'Potong Langsung (none)' },
  { value: 'fade_flash', label: 'Fade Flash (fade_flash)' },
  { value: 'whip_pan_left', label: 'Whip Pan Left (whip_pan_left)' },
  { value: 'zoom_blur', label: 'Zoom Blur (zoom_blur)' },
  { value: 'slide_up', label: 'Slide Up (slide_up)' },
  { value: 'glitch_cut', label: 'Glitch Cut (glitch_cut)' },
  { value: 'crossfade', label: 'Crossfade (Legacy)' },
  { value: 'whip_slide', label: 'Whip Slide (Legacy)' },
  { value: 'flash_white', label: 'Flash Putih (Legacy)' },
];
const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
const SFX_TYPES: SfxType[] = ['whoosh', 'pop', 'bass_drop', 'riser', 'none'];
const SFX_SYNC_POINTS: SfxSyncPoint[] = ['start', 'caption_in', 'peak', 'transition'];
const CAPTION_ANIMATIONS: CaptionAnimation[] = [
  'pop_scale',
  'slide_up',
  'glitch_reveal',
  'fade_clean',
  'punch_impact',
];
const CAPTION_POSITIONS: CaptionPosition[] = ['center', 'lower_third', 'upper_center'];
const CAPTION_BOX_STYLES: Array<{ value: CaptionBoxStyle; label: string }> = [
  { value: 'none', label: 'Teks + Outline' },
  { value: 'outline_thick', label: 'Stroke Tebal 3D' },
  { value: 'dark_box', label: 'Kotak Gelap' },
  { value: 'accent_box', label: 'Kotak Aksen' },
  { value: 'white_box', label: 'Kotak Putih' },
  { value: 'neon_glow', label: 'Glow Neon' },
  { value: 'highlight_pill', label: 'Strip Sorot' },
];

const TRACK_SPLIT_LABELS: Record<TimelineTrackType, string> = {
  footage: 'Split Footage',
  segment: 'Split Segmen',
  caption: 'Split Caption',
  motion: 'Split Motion',
  broll: 'Split B-Roll',
  sfx: 'Split SFX',
  bgm: 'Split BGM',
};

function motionAccentText(type: CameraMotionType): string {
  switch (type) {
    case 'zoom_in':
      return 'text-[#38BDF8]';
    case 'zoom_out':
      return 'text-[#818CF8]';
    case 'shake':
      return 'text-[#FB7185]';
    case 'glitch':
      return 'text-[#F59E0B]';
    default:
      return 'text-[#94A3B8]';
  }
}

export function TimelineWorkbench({
  plan,
  selectedSegmentId,
  onSelectSegment,
  onUpdateSegment,
  onChangeSegmentDuration,
  onResizeSegmentEdge,
  onMoveSegment,
  onResizeSegmentIndependent,
  onUpdateSubTrackGlobal,
  onUpdateBgmTiming,
  onScrubTime,
  videoDuration,
  selectedClipId,
  onSelectClip,
  onUpdateVideoClips,
  onDeleteVideoClip,
  onDuplicateVideoClip,
  onResetVideoClips,
  footageMediaAssets,
  onAddFootageLayer,
  onRemoveFootageLayer,
  onToggleFootageLayerVisibility,
  onUploadFootageVideo,
  onBeginTimelineDrag,
  onInsertSegmentAfter,
  onDuplicateSegment,
  onDeleteSegment,
  activeTrack,
  onActiveTrackChange,
  onSplitAtPlayhead,
  onOpenBrollModal,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onApplyCaptionPositionToAll,
  onApplyCaptionStyleToAll,
  onAlignAllCaptions,
  onApplyTransitionToAll,
  onApplyBrollModeToAll,
  brollAssets,
  onAttachBroll,
  bgmName,
  onSelectBgm,
  audioMix,
  onAudioMixChange,
  onUpdateColorFilter,
  section = 'all',
  showStudioExtras: controlledExtras,
  onToggleStudioExtras,
  isPlaying = false,
  onTogglePlay,
  hasVideoFootage = false,
  isExtractingCaptions = false,
  onExtractCaptionsToTimeline,
  onClearTrackItem,
  selectedItems,
  onSelectedItemsChange,
  onDeleteSelectedItems,
  trackVisibility,
  onToggleTrackVisibility,
  onShowAllTracks,
  onApplyThemePack,
  defaultAspectMode = '9:16',
  narratorClips,
  narratorProvider = DEFAULT_NARRATOR_PROVIDER_ID,
  onNarratorProviderChange,
  narratorProviderStatus = null,
  narratorVoiceId = DEFAULT_NARRATOR_VOICE_ID,
  onNarratorVoiceChange,
  narratorRatePercent = 0,
  onNarratorRateChange,
  narratorPitchPercent = 0,
  onNarratorPitchChange,
  narratorCustomVoiceId = '',
  onNarratorCustomVoiceIdChange,
  isGeneratingNarrator = false,
  narratorProgress = '',
  narratorError = null,
  syncDurationToNarrator = false,
  onSyncDurationToNarratorChange,
  audioLock = false,
  onGenerateNarratorSegment,
  onGenerateNarratorAll,
  onPreviewNarrator,
  onDownloadNarratorWav,
  onClearNarrator,
  onOpenMarketeamQc,
  onSaveUnifiedScript,
}: TimelineWorkbenchProps) {
  const vis = { ...DEFAULT_TRACK_VISIBILITY, ...(trackVisibility ?? {}) };
  const hiddenTrackCount = (Object.keys(vis) as ToggleableTrackKey[]).filter((k) => !vis[k]).length;
  const brollInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const tracksLaneRef = useRef<HTMLDivElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const timelineZoomRef = useRef<number>(timelineZoom);
  timelineZoomRef.current = timelineZoom;
  const MIN_TIMELINE_ZOOM = 0.5;
  const MAX_TIMELINE_ZOOM = 12;
  const [internalShowExtras, setInternalShowExtras] = useState<boolean>(false);
  const [detailSubTab, setDetailSubTab] = useState<'footage' | 'caption' | 'motion' | 'broll' | 'sfx'>('caption');
  const [brollPanelTab, setBrollPanelTab] = useState<'presets' | 'stock'>('presets');
  const [speedTab, setSpeedTab] = useState<'normal' | 'curve'>('normal');
  const [dragOverSegId, setDragOverSegId] = useState<number | null>(null);
  const [autoSyncSfx, setAutoSyncSfx] = useState<boolean>(true);
  const [internalSelectedItems, setInternalSelectedItems] = useState<TimelineSelectionItem[]>([]);
  const [boxSelectMode, setBoxSelectMode] = useState<boolean>(false);
  const [selectMenuOpen, setSelectMenuOpen] = useState<boolean>(false);
  const [marqueeBox, setMarqueeBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const selectMenuRef = useRef<HTMLDivElement | null>(null);
  const lastClickedItemRef = useRef<TimelineSelectionItem | null>(null);
  const currentSelectedItems = selectedItems ?? internalSelectedItems;
  const selectedItemsRef = useRef<TimelineSelectionItem[]>(currentSelectedItems);
  selectedItemsRef.current = currentSelectedItems;
  const setSelectedItems = useCallback(
    (next: TimelineSelectionItem[]) => {
      if (onSelectedItemsChange) {
        onSelectedItemsChange(next);
      } else {
        setInternalSelectedItems(next);
      }
    },
    [onSelectedItemsChange]
  );
  const selectedKeySet = new Set(currentSelectedItems.map((it) => makeSelectionKey(it.track, it.id)));
  const hasMultiSelection = currentSelectedItems.length > 0;
  const isItemMultiSelected = (track: TimelineTrackType, id: number) =>
    selectedKeySet.has(makeSelectionKey(track, id));

  useEffect(() => {
    if (!selectMenuOpen) return;
    const onDocClick = (ev: MouseEvent) => {
      if (selectMenuRef.current && !selectMenuRef.current.contains(ev.target as Node)) {
        setSelectMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [selectMenuOpen]);

  useEffect(() => {
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setSelectMenuOpen(false);
        if (boxSelectMode) setBoxSelectMode(false);
        if (selectedItemsRef.current.length > 0) {
          setSelectedItems([]);
        }
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [boxSelectMode, setSelectedItems]);
  const showStudioExtras =
    typeof controlledExtras === 'boolean' ? controlledExtras : internalShowExtras;
  const [unifiedScriptOpen, setUnifiedScriptOpen] = useState(false);
  const [showRawSegmentsWithMaster, setShowRawSegmentsWithMaster] = useState(false);
  const masterVoClip = narratorClips?.[MASTER_NARRATOR_SEGMENT_ID] ?? null;
  const hasMasterVo = Boolean(masterVoClip);
  const showSegmentsTrack = !hasMasterVo || showRawSegmentsWithMaster;
  const setExtrasOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(showStudioExtras) : next;
    if (onToggleStudioExtras) {
      onToggleStudioExtras(resolved);
    } else {
      setInternalShowExtras(resolved);
    }
  };
  const showTracks = section === 'all' || section === 'tracks';
  const showInspector = section === 'all' || section === 'inspector';
  const isDetailPane = section === 'inspector';

  const applyZoomAnchored = useCallback((rawNextZoom: number, clientX?: number) => {
    const clamped = Math.max(
      MIN_TIMELINE_ZOOM,
      Math.min(MAX_TIMELINE_ZOOM, Math.round(rawNextZoom * 100) / 100)
    );
    const scrollEl = timelineScrollRef.current;
    const laneEl = tracksLaneRef.current;

    if (!scrollEl || !laneEl) {
      timelineZoomRef.current = clamped;
      setTimelineZoom(clamped);
      return;
    }

    const scrollRect = scrollEl.getBoundingClientRect();
    const laneRect = laneEl.getBoundingClientRect();
    if (laneRect.width <= 0) {
      timelineZoomRef.current = clamped;
      setTimelineZoom(clamped);
      return;
    }

    let anchorX: number;
    if (typeof clientX === 'number' && Number.isFinite(clientX)) {
      anchorX = clientX;
    } else {
      const playheadRect = playheadRef.current?.getBoundingClientRect();
      if (
        playheadRect &&
        playheadRect.left >= scrollRect.left &&
        playheadRect.left <= scrollRect.right
      ) {
        anchorX = playheadRect.left;
      } else {
        anchorX = scrollRect.left + scrollRect.width / 2;
      }
    }

    const frac = Math.max(0, Math.min(1, (anchorX - laneRect.left) / laneRect.width));
    const prevZoom = timelineZoomRef.current;
    if (Math.abs(clamped - prevZoom) < 0.001) return;

    timelineZoomRef.current = clamped;
    setTimelineZoom(clamped);

    requestAnimationFrame(() => {
      const nextScrollEl = timelineScrollRef.current;
      const nextLaneEl = tracksLaneRef.current;
      if (!nextScrollEl || !nextLaneEl) return;
      const nextLaneRect = nextLaneEl.getBoundingClientRect();
      const currentAnchorX = nextLaneRect.left + frac * nextLaneRect.width;
      nextScrollEl.scrollLeft += currentAnchorX - anchorX;
    });
  }, []);

  useEffect(() => {
    const scrollEl = timelineScrollRef.current;
    if (!scrollEl || !showTracks) return;

    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : e.deltaY > 0 ? 1 / 1.15 : 1;
        if (factor === 1) return;
        applyZoomAnchored(timelineZoomRef.current * factor, e.clientX);
        return;
      }
      if (e.shiftKey && Math.abs(e.deltaY) > 0 && Math.abs(e.deltaX) === 0) {
        e.preventDefault();
        scrollEl.scrollLeft += e.deltaY;
      }
    };

    scrollEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => scrollEl.removeEventListener('wheel', handleWheel);
  }, [applyZoomAnchored, showTracks]);

  useEffect(() => {
    if (!showTracks) return;
    const handleZoomKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd')) {
        e.preventDefault();
        applyZoomAnchored(timelineZoomRef.current * 1.25);
        return;
      }
      if (mod && (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract')) {
        e.preventDefault();
        applyZoomAnchored(timelineZoomRef.current / 1.25);
        return;
      }
      if (e.shiftKey && !mod && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        applyZoomAnchored(1);
      }
    };

    window.addEventListener('keydown', handleZoomKey);
    return () => window.removeEventListener('keydown', handleZoomKey);
  }, [applyZoomAnchored, showTracks]);

  useEffect(() => {
    if (
      activeTrack === 'footage' ||
      activeTrack === 'caption' ||
      activeTrack === 'motion' ||
      activeTrack === 'broll' ||
      activeTrack === 'sfx'
    ) {
      setDetailSubTab(activeTrack);
      if (isDetailPane && showStudioExtras) {
        if (onToggleStudioExtras) {
          onToggleStudioExtras(false);
        } else {
          setInternalShowExtras(false);
        }
      }
    }
  }, [activeTrack, isDetailPane]);

  const totalDuration = Math.max(1, computePlanTotalDuration(plan));
  const totalDurationRef = useRef(totalDuration);
  totalDurationRef.current = totalDuration;
  const effectiveVideoClips = getEffectiveVideoClips(
    plan,
    videoDuration && videoDuration > 0 ? videoDuration : totalDuration
  );
  const effectiveFootageLayers = getEffectiveFootageLayers(plan, effectiveVideoClips);
  const selectedVideoClip =
    effectiveVideoClips.find((c) => c.clip_id === selectedClipId) ||
    effectiveVideoClips[0] ||
    null;
  const selectedSegment =
    plan.segments.find((s) => s.segment_id === selectedSegmentId) || plan.segments[0] || null;
  const selectedSegIdRef = useRef<number | null>(selectedSegment?.segment_id ?? null);
  selectedSegIdRef.current = selectedSegment?.segment_id ?? null;
  const handleSelectBrollPreset = useCallback(
    (preset: BRollPresetMeta) => {
      const targetId = selectedSegIdRef.current;
      if (targetId === null) return;
      onUpdateSegment(targetId, (seg) => mergePresetWithSegment(seg, preset), true);
    },
    [onUpdateSegment]
  );
  const selectedBrollAsset = selectedSegment ? brollAssets[selectedSegment.segment_id] : undefined;
  const currentFilter: ColorFilterConfig = plan.color_filter || {
    preset: 'none',
    brightness: 100,
    contrast: 100,
    saturate: 100,
  };

  const planRef = useRef<EditingPlan>(plan);
  planRef.current = plan;
  const [playheadCaptionSegId, setPlayheadCaptionSegId] = useState<number | null>(() => {
    const match = findActiveTrackSegmentAtTime(plan, 'caption', playbackBus.getTime());
    return match?.seg.segment_id ?? null;
  });
  const playheadCaptionSegIdRef = useRef<number | null>(playheadCaptionSegId);
  playheadCaptionSegIdRef.current = playheadCaptionSegId;

  // Keep active playhead caption synced instantly when plan changes (e.g., drag or align)
  useEffect(() => {
    const match = findActiveTrackSegmentAtTime(plan, 'caption', playbackBus.getTime());
    const nextCapId = match?.seg.segment_id ?? null;
    if (nextCapId !== playheadCaptionSegIdRef.current) {
      playheadCaptionSegIdRef.current = nextCapId;
      setPlayheadCaptionSegId(nextCapId);
    }
  }, [plan]);

  const captionEditorSeg =
    (playheadCaptionSegId !== null
      ? plan.segments.find((s) => s.segment_id === playheadCaptionSegId)
      : null) || selectedSegment;
  const isCaptionShiftedFromSegment = Boolean(
    captionEditorSeg && selectedSegment && captionEditorSeg.segment_id !== selectedSegment.segment_id
  );
  const hasDetachedCaptions = plan.segments.some((s) => Boolean(s.caption.timing));

  // Smooth 60fps playhead needle via direct DOM update — only re-render React when active caption ID changes!
  useEffect(() => {
    return playbackBus.subscribe((t) => {
      if (playheadRef.current) {
        const pct = Math.min(100, Math.max(0, (t / totalDuration) * 100));
        playheadRef.current.style.left = `${pct}%`;
      }
      const capMatch = findActiveTrackSegmentAtTime(planRef.current, 'caption', t);
      const nextCapId = capMatch?.seg.segment_id ?? null;
      if (nextCapId !== playheadCaptionSegIdRef.current) {
        playheadCaptionSegIdRef.current = nextCapId;
        setPlayheadCaptionSegId(nextCapId);
      }
    });
  }, [totalDuration]);

  const handleDragOverBrollTarget = (segId: number, e: React.DragEvent) => {
    if (
      e.dataTransfer.types.includes(BROLL_DRAG_MIME) ||
      e.dataTransfer.types.includes('text/plain')
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (dragOverSegId !== segId) {
        setDragOverSegId(segId);
      }
    }
  };

  const clientXToTimelineTime = useCallback((clientX: number, durationOverride?: number): number => {
    const laneEl = tracksLaneRef.current;
    const dur = Math.max(1, durationOverride ?? totalDurationRef.current);
    if (!laneEl) return 0;
    const rect = laneEl.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((frac * dur).toFixed(2));
  }, []);

  const startPlayheadScrub = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      e.preventDefault();
      const durSnapshot = totalDurationRef.current;
      const emitTime = (cx: number) => {
        const t = clientXToTimelineTime(cx, durSnapshot);
        if (onScrubTime) {
          onScrubTime(t);
        } else {
          playbackBus.emit(t);
        }
      };

      emitTime(e.clientX);
      const prevCursor = document.body.style.cursor;
      const prevSelect = document.body.style.userSelect;
      document.body.style.cursor = 'ew-resize';
      document.body.style.userSelect = 'none';

      const onMove = (moveEvent: PointerEvent) => {
        emitTime(moveEvent.clientX);
      };

      const onUp = () => {
        suppressClickUntilRef.current = performance.now() + 90;
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [clientXToTimelineTime, onScrubTime]
  );

  const handleDropBrollPreset = (seg: EditSegment, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverSegId(null);
    const raw =
      e.dataTransfer.getData(BROLL_DRAG_MIME) || e.dataTransfer.getData('text/plain');
    const templateId = raw.trim();
    if (!templateId) return;
    const preset: BRollPresetMeta | undefined = BROLL_PRESET_CARDS.find(
      (p) => p.template === templateId
    );
    if (!preset) return;
    onUpdateSegment(seg.segment_id, (s) => mergePresetWithSegment(s, preset), true);
    const range = resolveGlobalTrackRange(seg, seg.b_roll.timing);
    onActiveTrackChange('broll');
    onSelectSegment(seg.segment_id, range.start + 0.01);
  };

  const getOrderedTrackIds = (track: TimelineTrackType): number[] => {
    if (track === 'footage') return effectiveVideoClips.map((c) => c.clip_id);
    if (track === 'bgm') return bgmName ? [0] : [];
    if (track === 'caption') {
      return plan.segments
        .filter((s) => s.caption.text.trim().length > 0)
        .map((s) => s.segment_id);
    }
    if (track === 'broll') {
      return plan.segments.filter((s) => s.b_roll.needed).map((s) => s.segment_id);
    }
    if (track === 'sfx') {
      return plan.segments.filter((s) => s.sfx.type !== 'none').map((s) => s.segment_id);
    }
    if (track === 'motion') {
      return plan.segments
        .filter((s) => s.camera_motion.type !== 'static')
        .map((s) => s.segment_id);
    }
    return plan.segments.map((s) => s.segment_id);
  };

  const selectAllOnTrack = (track: TimelineTrackType) => {
    const ids = getOrderedTrackIds(track);
    const items = ids.map((id) => ({ track, id }));
    setSelectedItems(items);
    onActiveTrackChange(track);
    setSelectMenuOpen(false);
  };

  const selectAllOnTimeline = () => {
    const items: TimelineSelectionItem[] = [];
    if (vis.footage) {
      effectiveVideoClips.forEach((c) => items.push({ track: 'footage', id: c.clip_id }));
    }
    plan.segments.forEach((s) => {
      items.push({ track: 'segment', id: s.segment_id });
      if (vis.caption && s.caption.text.trim().length > 0) {
        items.push({ track: 'caption', id: s.segment_id });
      }
      if (vis.motion && s.camera_motion.type !== 'static') {
        items.push({ track: 'motion', id: s.segment_id });
      }
      if (vis.broll && s.b_roll.needed) {
        items.push({ track: 'broll', id: s.segment_id });
      }
      if (vis.sfx && s.sfx.type !== 'none') {
        items.push({ track: 'sfx', id: s.segment_id });
      }
    });
    if (vis.bgm && bgmName) {
      items.push({ track: 'bgm', id: 0 });
    }
    setSelectedItems(items);
    setSelectMenuOpen(false);
  };

  const handleMultiSelectItemClick = (
    track: TimelineTrackType,
    id: number,
    e: React.MouseEvent
  ): boolean => {
    if (e.metaKey || e.ctrlKey) {
      const key = makeSelectionKey(track, id);
      const exists = selectedItemsRef.current.some(
        (it) => makeSelectionKey(it.track, it.id) === key
      );
      if (exists) {
        setSelectedItems(
          selectedItemsRef.current.filter((it) => makeSelectionKey(it.track, it.id) !== key)
        );
      } else {
        setSelectedItems([...selectedItemsRef.current, { track, id }]);
      }
      lastClickedItemRef.current = { track, id };
      return true;
    }
    if (e.shiftKey) {
      const ordered = getOrderedTrackIds(track);
      const anchor =
        lastClickedItemRef.current && lastClickedItemRef.current.track === track
          ? lastClickedItemRef.current.id
          : id;
      const aIdx = ordered.indexOf(anchor);
      const bIdx = ordered.indexOf(id);
      if (aIdx >= 0 && bIdx >= 0) {
        const startIdx = Math.min(aIdx, bIdx);
        const endIdx = Math.max(aIdx, bIdx);
        const rangeItems = ordered
          .slice(startIdx, endIdx + 1)
          .map((rid) => ({ track, id: rid }));
        const merged = new Map<string, TimelineSelectionItem>();
        selectedItemsRef.current.forEach((it) =>
          merged.set(makeSelectionKey(it.track, it.id), it)
        );
        rangeItems.forEach((it) => merged.set(makeSelectionKey(it.track, it.id), it));
        setSelectedItems(Array.from(merged.values()));
      } else {
        setSelectedItems([{ track, id }]);
      }
      lastClickedItemRef.current = { track, id };
      return true;
    }
    if (selectedItemsRef.current.length > 0) {
      setSelectedItems([]);
    }
    lastClickedItemRef.current = { track, id };
    return false;
  };

  const startMarqueeSelection = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const laneEl = tracksLaneRef.current;
    if (!laneEl) return;

    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('button, input, select, textarea')) return;

    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const baseItems = additive ? [...selectedItemsRef.current] : [];
    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;

    const prevSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;

    const computeIntersecting = (cx: number, cy: number): TimelineSelectionItem[] => {
      const boxLeft = Math.min(startX, cx);
      const boxRight = Math.max(startX, cx);
      const boxTop = Math.min(startY, cy);
      const boxBottom = Math.max(startY, cy);

      const laneRect = laneEl.getBoundingClientRect();
      setMarqueeBox({
        left: boxLeft - laneRect.left,
        top: boxTop - laneRect.top,
        width: Math.max(1, boxRight - boxLeft),
        height: Math.max(1, boxBottom - boxTop),
      });

      const merged = new Map<string, TimelineSelectionItem>();
      baseItems.forEach((it) => merged.set(makeSelectionKey(it.track, it.id), it));

      const nodes = laneEl.querySelectorAll<HTMLElement>('[data-tl-item="true"]');
      nodes.forEach((node) => {
        const r = node.getBoundingClientRect();
        const intersects =
          r.right >= boxLeft && r.left <= boxRight && r.bottom >= boxTop && r.top <= boxBottom;
        if (!intersects) return;
        const tr = node.dataset.tlTrack as TimelineTrackType | undefined;
        const idNum = Number(node.dataset.tlId);
        if (!tr || !Number.isFinite(idNum)) return;
        merged.set(makeSelectionKey(tr, idNum), { track: tr, id: idNum });
      });
      return Array.from(merged.values());
    };

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (!dragging) {
        if (Math.hypot(dx, dy) < 4) return;
        dragging = true;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'crosshair';
      }
      const next = computeIntersecting(moveEvent.clientX, moveEvent.clientY);
      setSelectedItems(next);
    };

    const onUp = () => {
      setMarqueeBox(null);
      document.body.style.userSelect = prevSelect;
      document.body.style.cursor = prevCursor;
      if (dragging) {
        suppressClickUntilRef.current = performance.now() + 120;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startVideoClipDrag = (
    clip: VideoClip,
    mode: 'left' | 'right' | 'move',
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (e.button !== 0) return;
    if (boxSelectMode || e.shiftKey) return;
    if (e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    onActiveTrackChange('footage');
    onSelectClip?.(clip.clip_id);

    const laneEl = tracksLaneRef.current;
    const laneWidth = laneEl ? Math.max(240, laneEl.getBoundingClientRect().width) : 740;
    const startX = e.clientX;
    const initClipsSnapshot = effectiveVideoClips.map((c) => ({ ...c }));
    const totalDurSnapshot = totalDuration;
    const rate = Math.min(4, Math.max(0.25, clip.playback_rate ?? 1));
    const clipLayer = clip.layer ?? 0;
    const clipMediaDur =
      clip.media_id && footageMediaAssets?.[clip.media_id]
        ? footageMediaAssets[clip.media_id].duration
        : videoDuration && videoDuration > 0
        ? videoDuration
        : totalDurSnapshot * 2;
    const maxSourceEnd = Math.max(clip.source_end, clipMediaDur);

    const sortedOthers = initClipsSnapshot
      .filter((c) => c.clip_id !== clip.clip_id && (c.layer ?? 0) === clipLayer)
      .sort((a, b) => a.timeline_start - b.timeline_start);
    const prevNeighbor = [...sortedOthers]
      .reverse()
      .find((c) => c.timeline_start + c.duration <= clip.timeline_start + 0.05);
    const nextNeighbor = sortedOthers.find(
      (c) => c.timeline_start >= clip.timeline_start + clip.duration - 0.05
    );

    let moved = false;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = mode === 'move' ? 'grabbing' : 'ew-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 3) return;
        moved = true;
        onBeginTimelineDrag?.();
      }
      const secDelta = (dx / laneWidth) * totalDurSnapshot;
      let nextTimelineStart = clip.timeline_start;
      let nextDuration = clip.duration;
      let nextSourceStart = clip.source_start;
      let nextSourceEnd = clip.source_end;

      if (mode === 'left') {
        const minByNeighbor = prevNeighbor
          ? prevNeighbor.timeline_start + prevNeighbor.duration
          : 0;
        const minBySource = clip.timeline_start - clip.source_start / rate;
        const minStart = Math.max(0, minByNeighbor, minBySource);
        const maxStart = clip.timeline_start + clip.duration - MIN_TRACK_ITEM_DURATION;
        nextTimelineStart = Number(
          Math.min(maxStart, Math.max(minStart, clip.timeline_start + secDelta)).toFixed(2)
        );
        const shift = nextTimelineStart - clip.timeline_start;
        nextDuration = Number(Math.max(MIN_TRACK_ITEM_DURATION, clip.duration - shift).toFixed(2));
        nextSourceStart = Number(Math.max(0, clip.source_start + shift * rate).toFixed(2));
      } else if (mode === 'right') {
        const maxDurByNeighbor = nextNeighbor
          ? Math.max(MIN_TRACK_ITEM_DURATION, nextNeighbor.timeline_start - clip.timeline_start)
          : Infinity;
        const maxDurBySource = Math.max(
          MIN_TRACK_ITEM_DURATION,
          (maxSourceEnd - clip.source_start) / rate
        );
        const maxDur = Math.min(maxDurByNeighbor, maxDurBySource);
        nextDuration = Number(
          Math.min(maxDur, Math.max(MIN_TRACK_ITEM_DURATION, clip.duration + secDelta)).toFixed(2)
        );
        nextSourceEnd = Number(
          Math.min(maxSourceEnd, clip.source_start + nextDuration * rate).toFixed(2)
        );
      } else {
        const minStart = prevNeighbor ? prevNeighbor.timeline_start + prevNeighbor.duration : 0;
        const maxStart = nextNeighbor
          ? Math.max(minStart, nextNeighbor.timeline_start - clip.duration)
          : Math.max(totalDurSnapshot + 15, clip.timeline_start + 15);
        nextTimelineStart = Number(
          Math.min(maxStart, Math.max(minStart, clip.timeline_start + secDelta)).toFixed(2)
        );
      }

      const nextClips = initClipsSnapshot.map((c) =>
        c.clip_id === clip.clip_id
          ? {
              ...c,
              timeline_start: nextTimelineStart,
              duration: nextDuration,
              source_start: nextSourceStart,
              source_end: nextSourceEnd,
            }
          : c
      );
      onUpdateVideoClips?.(nextClips, false);
    };

    const onUp = () => {
      if (moved) {
        suppressClickUntilRef.current = performance.now() + 90;
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startSegmentMoveDrag = (seg: EditSegment, e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if (boxSelectMode || e.shiftKey) return;
    if (e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    onActiveTrackChange('segment');

    const laneEl = tracksLaneRef.current;
    const laneWidth = laneEl ? Math.max(240, laneEl.getBoundingClientRect().width) : 740;
    const startX = e.clientX;
    const initStart = seg.start_time;
    const totalDurSnapshot = totalDuration;
    let moved = false;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'grabbing';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 3) return;
        moved = true;
        onBeginTimelineDrag?.();
      }
      const secDelta = (dx / laneWidth) * totalDurSnapshot;
      const nextStart = Number(Math.max(0, initStart + secDelta).toFixed(2));
      onMoveSegment?.(seg.segment_id, nextStart, false);
    };

    const onUp = () => {
      if (moved) {
        suppressClickUntilRef.current = performance.now() + 90;
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startSegmentEdgeDrag = (
    seg: EditSegment,
    edge: 'left' | 'right',
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (e.button !== 0) return;
    if (boxSelectMode || e.shiftKey) return;
    if (e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    onActiveTrackChange('segment');

    const laneEl = tracksLaneRef.current;
    const laneWidth = laneEl ? Math.max(240, laneEl.getBoundingClientRect().width) : 740;
    const startX = e.clientX;
    const initialDur = seg.duration;
    const initialStart = seg.start_time;
    const initialEnd = seg.start_time + seg.duration;
    const totalDurSnapshot = totalDuration;
    let moved = false;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 3) return;
        moved = true;
        onBeginTimelineDrag?.();
      }
      const secDelta = (dx / laneWidth) * totalDurSnapshot;
      if (onResizeSegmentIndependent) {
        if (edge === 'right') {
          const nextDur = Number(Math.min(12, Math.max(0.5, initialDur + secDelta)).toFixed(2));
          onResizeSegmentIndependent(seg.segment_id, 'right', initialStart, nextDur, false);
        } else {
          const minStart = Math.max(0, initialEnd - 12);
          const maxStart = Math.max(minStart, initialEnd - 0.5);
          const nextStart = Number(
            Math.min(maxStart, Math.max(minStart, initialStart + secDelta)).toFixed(2)
          );
          const nextDur = Number(Math.max(0.5, initialEnd - nextStart).toFixed(2));
          onResizeSegmentIndependent(seg.segment_id, 'left', nextStart, nextDur, false);
        }
      } else {
        const rawNext = edge === 'right' ? initialDur + secDelta : initialDur - secDelta;
        const clamped = Number(Math.min(12, Math.max(0.5, rawNext)).toFixed(2));
        onResizeSegmentEdge(seg.segment_id, edge, clamped, false);
      }
    };

    const onUp = () => {
      if (moved) {
        suppressClickUntilRef.current = performance.now() + 90;
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startSubTrackDrag = (
    track: 'caption' | 'motion' | 'broll' | 'sfx',
    seg: EditSegment,
    mode: 'left' | 'right' | 'move',
    initialTiming: EditSegment['caption']['timing'],
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (e.button !== 0) return;
    if (boxSelectMode || e.shiftKey) return;
    if (e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    onActiveTrackChange(track);

    const laneEl = tracksLaneRef.current;
    const laneWidth = laneEl ? Math.max(240, laneEl.getBoundingClientRect().width) : 740;
    const startX = e.clientX;
    const initRange = resolveGlobalTrackRange(seg, initialTiming);
    const totalDurSnapshot = totalDuration;
    let moved = false;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = mode === 'move' ? 'grabbing' : 'ew-resize';
    document.body.style.userSelect = 'none';

    const applyGlobal = (nextStart: number, nextDuration: number) => {
      if (onUpdateSubTrackGlobal) {
        onUpdateSubTrackGlobal(seg.segment_id, track, nextStart, nextDuration, false);
        return;
      }
      const nextTiming = {
        offset_sec: 0,
        duration_sec: nextDuration,
        timeline_start_sec: nextStart,
      };
      onUpdateSegment(
        seg.segment_id,
        (s) => {
          switch (track) {
            case 'caption':
              return { ...s, caption: { ...s.caption, timing: nextTiming } };
            case 'motion':
              return { ...s, camera_motion: { ...s.camera_motion, timing: nextTiming } };
            case 'broll':
              return { ...s, b_roll: { ...s.b_roll, timing: nextTiming } };
            case 'sfx':
              return { ...s, sfx: { ...s.sfx, timing: nextTiming } };
          }
        },
        false
      );
    };

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 3) return;
        moved = true;
        onBeginTimelineDrag?.();
      }
      const secDelta = (dx / laneWidth) * totalDurSnapshot;
      let nextStart = initRange.start;
      let nextDuration = initRange.duration;

      if (mode === 'left') {
        const maxStart = Math.max(0, initRange.end - MIN_TRACK_ITEM_DURATION);
        nextStart = Number(Math.min(maxStart, Math.max(0, initRange.start + secDelta)).toFixed(2));
        nextDuration = Number(Math.max(MIN_TRACK_ITEM_DURATION, initRange.end - nextStart).toFixed(2));
      } else if (mode === 'right') {
        nextDuration = Number(
          Math.max(MIN_TRACK_ITEM_DURATION, initRange.duration + secDelta).toFixed(2)
        );
      } else {
        nextStart = Number(Math.max(0, initRange.start + secDelta).toFixed(2));
      }

      applyGlobal(nextStart, nextDuration);
    };

    const onUp = () => {
      if (moved) {
        suppressClickUntilRef.current = performance.now() + 90;
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startBgmDrag = (mode: 'left' | 'right' | 'move', e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if (boxSelectMode || e.shiftKey) return;
    if (e.metaKey || e.ctrlKey) {
      e.stopPropagation();
      return;
    }
    e.stopPropagation();
    onActiveTrackChange('bgm');

    const laneEl = tracksLaneRef.current;
    const laneWidth = laneEl ? Math.max(240, laneEl.getBoundingClientRect().width) : 740;
    const startX = e.clientX;
    const totalDurSnapshot = totalDuration;
    const initTiming: BgmTimingConfig = audioMix.bgmTiming ?? {
      start_sec: 0,
      duration_sec: totalDurSnapshot,
      trim_start_sec: 0,
    };
    const initTrim = Math.max(0, initTiming.trim_start_sec ?? 0);
    const initEnd = initTiming.start_sec + initTiming.duration_sec;
    let moved = false;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = mode === 'move' ? 'grabbing' : 'ew-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      if (!moved) {
        if (Math.abs(dx) < 3) return;
        moved = true;
      }
      const secDelta = (dx / laneWidth) * totalDurSnapshot;
      if (mode === 'move') {
        const nextStart = Number(Math.max(0, initTiming.start_sec + secDelta).toFixed(2));
        onUpdateBgmTiming?.({ ...initTiming, start_sec: nextStart }, false);
      } else if (mode === 'left') {
        const minStartByTrim = initTiming.start_sec - initTrim;
        const minStart = Math.max(0, minStartByTrim);
        const maxStart = Math.max(minStart, initEnd - 0.5);
        const nextStart = Number(
          Math.min(maxStart, Math.max(minStart, initTiming.start_sec + secDelta)).toFixed(2)
        );
        const shift = nextStart - initTiming.start_sec;
        onUpdateBgmTiming?.(
          {
            start_sec: nextStart,
            duration_sec: Number(Math.max(0.5, initEnd - nextStart).toFixed(2)),
            trim_start_sec: Number(Math.max(0, initTrim + shift).toFixed(2)),
          },
          false
        );
      } else {
        const nextDur = Number(Math.max(0.5, initTiming.duration_sec + secDelta).toFixed(2));
        onUpdateBgmTiming?.({ ...initTiming, duration_sec: nextDur }, false);
      }
    };

    const onUp = () => {
      if (moved) {
        suppressClickUntilRef.current = performance.now() + 90;
      }
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  return (
    <div
      className={`flex flex-col flex-1 min-h-0 min-w-0 w-full ${
        section !== 'all' ? 'h-full overflow-hidden' : ''
      }`}
    >
      {/* Multi-Track Timeline Grid */}
      {showTracks && (
      <div
        className={`bg-[#0E131B] min-w-0 flex flex-col ${
          section === 'tracks' ? 'flex-1 min-h-0 overflow-hidden' : 'border-b border-[#1F2735]'
        }`}
      >
        {/* Pinned Sticky Timeline Toolbar */}
        <div className="px-3.5 sm:px-5 py-2 border-b border-[#1F2735] bg-[#0E131B] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
            {onTogglePlay && (
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? 'Jeda' : 'Putar'}
                className="flex items-center justify-center w-6 h-6 rounded bg-[#EA580C] hover:bg-[#F97316] text-white transition-colors cursor-pointer shrink-0"
              >
                {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3 ml-0.5" />}
              </button>
            )}
            <span className="font-semibold text-[#F1F5F9]">Timeline</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{plan.segments.length} segmen</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatTimecode(totalDuration)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z)"
              className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#475569] disabled:opacity-35 text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3 h-3" />
              Undo
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Shift+Z)"
              className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#475569] disabled:opacity-35 text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <Redo2 className="w-3 h-3" />
              Redo
            </button>
            <button
              type="button"
              onClick={() => onSplitAtPlayhead(activeTrack)}
              disabled={activeTrack === 'bgm'}
              title={
                activeTrack === 'bgm'
                  ? 'Gunakan geser tepi kiri/kanan pada baris Musik Latar untuk memotong panjang BGM'
                  : `Belah ${activeTrack === 'segment' ? 'segmen' : `klip ${activeTrack}`} tepat di posisi garis oranye`
              }
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#EA580C]/60 bg-[#EA580C]/10 hover:bg-[#EA580C]/20 disabled:opacity-40 text-[11px] font-medium text-[#FDBA74] transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Scissors className="w-3 h-3" />
              {TRACK_SPLIT_LABELS[activeTrack]}
            </button>
            <div className="relative" ref={selectMenuRef}>
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={() => setBoxSelectMode((prev) => !prev)}
                  title="Mode Blok/Seleksi Area (drag di mana saja di timeline untuk memilih banyak item sekaligus, atau tahan Shift+Drag)"
                  className={`flex items-center gap-1 px-2 py-1 rounded-l border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    boxSelectMode
                      ? 'border-[#EA580C] bg-[#EA580C]/20 text-[#FDBA74]'
                      : 'border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-[#CBD5E1]'
                  }`}
                >
                  <BoxSelect className="w-3 h-3" />
                  Blok
                </button>
                <button
                  type="button"
                  onClick={() => setSelectMenuOpen((prev) => !prev)}
                  title="Pilih semua item di baris aktif atau seluruh timeline (Ctrl+A)"
                  className="flex items-center gap-1 px-2 py-1 rounded-r border border-l-0 border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CheckSquare className="w-3 h-3" />
                  Pilih Semua
                </button>
              </div>
              {selectMenuOpen && (
                <div className="absolute left-0 top-full mt-1 z-50 w-52 rounded-md border border-[#242E3F] bg-[#11161F] shadow-xl py-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => selectAllOnTrack(activeTrack)}
                    className="w-full px-3 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1D2534] hover:text-white cursor-pointer flex items-center justify-between gap-2"
                  >
                    <span>Semua di baris {activeTrack}</span>
                    <span className="font-mono text-[10px] text-[#94A3B8]">
                      {getOrderedTrackIds(activeTrack).length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={selectAllOnTimeline}
                    className="w-full px-3 py-1.5 text-left text-[#E2E8F0] hover:bg-[#1D2534] hover:text-white cursor-pointer flex items-center justify-between gap-2"
                  >
                    <span>Semua elemen timeline</span>
                    <span className="font-mono text-[10px] text-[#94A3B8]">Ctrl+A</span>
                  </button>
                  {hasMultiSelection && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedItems([]);
                        setSelectMenuOpen(false);
                      }}
                      className="w-full px-3 py-1.5 text-left text-[#FDBA74] border-t border-[#1F2735] mt-1 hover:bg-[#1D2534] cursor-pointer"
                    >
                      Batalkan pilihan ({currentSelectedItems.length})
                    </button>
                  )}
                </div>
              )}
            </div>

            {hasMultiSelection ? (
              <div className="flex items-center gap-1 rounded border border-[#EA580C]/70 bg-[#EA580C]/15 px-1.5 py-0.5">
                <span className="text-[11px] font-mono tabular-nums text-[#FDBA74] px-1 whitespace-nowrap">
                  {currentSelectedItems.length} dipilih
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (onDeleteSelectedItems) {
                      onDeleteSelectedItems(currentSelectedItems);
                    } else if (onClearTrackItem) {
                      currentSelectedItems.forEach((it) => onClearTrackItem(it.id, it.track));
                      setSelectedItems([]);
                    }
                  }}
                  title="Hapus semua item yang diblok (Delete / Backspace)"
                  className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#991B1B] hover:bg-[#B91C1C] text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                  Hapus ({currentSelectedItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedItems([])}
                  title="Batalkan pilihan (Esc)"
                  className="p-0.5 rounded text-[#FDBA74] hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              (() => {
                if (activeTrack === 'footage') {
                  const canClearClip = Boolean(selectedVideoClip && onDeleteVideoClip);
                  return (
                    <button
                      type="button"
                      disabled={!canClearClip}
                      onClick={() => {
                        if (selectedVideoClip && onDeleteVideoClip) {
                          onDeleteVideoClip(selectedVideoClip.clip_id);
                        }
                      }}
                      title="Potong / Hapus klip footage video terpilih (Delete / Backspace)"
                      className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#7F1D1D] hover:text-[#FCA5A5] disabled:opacity-35 text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus Klip
                    </button>
                  );
                }
                if (activeTrack === 'bgm') {
                  return (
                    <button
                      type="button"
                      disabled={!bgmName}
                      onClick={() => onSelectBgm(null)}
                      title="Hapus musik latar (BGM)"
                      className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#7F1D1D] hover:text-[#FCA5A5] disabled:opacity-35 text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus BGM
                    </button>
                  );
                }
                if (!selectedSegment || !onClearTrackItem) return null;
                const canClear =
                  (activeTrack === 'segment' && plan.segments.length > 1) ||
                  (activeTrack === 'caption' && selectedSegment.caption.text.trim().length > 0) ||
                  (activeTrack === 'motion' && selectedSegment.camera_motion.type !== 'static') ||
                  (activeTrack === 'broll' && selectedSegment.b_roll.needed) ||
                  (activeTrack === 'sfx' && selectedSegment.sfx.type !== 'none');
                const clearLabel =
                  activeTrack === 'segment'
                    ? 'Hapus Segmen'
                    : activeTrack === 'caption'
                    ? 'Hapus Caption'
                    : activeTrack === 'motion'
                    ? 'Reset Motion'
                    : activeTrack === 'broll'
                    ? 'Hapus B-Roll'
                    : 'Hapus SFX';
                return (
                  <button
                    type="button"
                    disabled={!canClear}
                    onClick={() => onClearTrackItem(selectedSegment.segment_id, activeTrack)}
                    title={`${clearLabel} pada blok terpilih (Delete / Backspace)`}
                    className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#7F1D1D] hover:text-[#FCA5A5] disabled:opacity-35 text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    {clearLabel}
                  </button>
                );
              })()
            )}
            <div
              className="flex items-center rounded border border-[#242E3F] bg-[#11161F] text-[11px] text-[#94A3B8] overflow-hidden"
              title="Zoom horizontal (ala CapCut): Ctrl/Cmd+Scroll atau Alt+Scroll untuk zoom · Shift+Scroll untuk geser · Ctrl+/- · Shift+Z untuk fit 1x"
            >
              <button
                type="button"
                aria-label="Perkecil timeline"
                disabled={timelineZoom <= MIN_TIMELINE_ZOOM}
                onClick={() => applyZoomAnchored(timelineZoomRef.current / 1.25)}
                className="px-1.5 py-1 hover:bg-[#1B2433] hover:text-white disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <button
                type="button"
                aria-label="Reset zoom timeline ke 1x"
                onClick={() => applyZoomAnchored(1)}
                title="Klik untuk reset/fit ke 1x (Shift+Z)"
                className="min-w-[40px] px-1 py-1 text-center font-mono text-[11px] text-white hover:bg-[#1B2433] transition-colors cursor-pointer"
              >
                {Number.isInteger(timelineZoom) ? `${timelineZoom}` : timelineZoom.toFixed(1)}x
              </button>
              <button
                type="button"
                aria-label="Perbesar timeline"
                disabled={timelineZoom >= MAX_TIMELINE_ZOOM}
                onClick={() => applyZoomAnchored(timelineZoomRef.current * 1.25)}
                className="px-1.5 py-1 hover:bg-[#1B2433] hover:text-white disabled:opacity-35 transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
            </div>
            {hiddenTrackCount > 0 && onShowAllTracks && (
              <button
                type="button"
                onClick={onShowAllTracks}
                title="Tampilkan kembali semua baris timeline yang disembunyikan"
                className="flex items-center gap-1 px-2 py-1 rounded border border-[#EA580C]/60 bg-[#EA580C]/10 hover:bg-[#EA580C]/20 text-[11px] font-medium text-[#FDBA74] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Eye className="w-3 h-3" />
                <span>Tampilkan ({hiddenTrackCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setExtrasOpen((prev) => !prev)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showStudioExtras || bgmName || currentFilter.preset !== 'none'
                  ? 'border-[#334155] bg-[#161C27] text-white'
                  : 'border-[#242E3F] bg-[#11161F] text-[#CBD5E1] hover:border-[#475569]'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3 text-[#EA580C]" />
              Audio &amp; Warna
            </button>
            {hasMasterVo && (
              <button
                type="button"
                onClick={() => setShowRawSegmentsWithMaster((p) => !p)}
                title={
                  showRawSegmentsWithMaster
                    ? 'Lipat baris Segmen (2–4s) agar fokus ke Master VO & Caption'
                    : 'Tampilkan baris Segmen (2–4s) mentah di timeline'
                }
                className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  showRawSegmentsWithMaster
                    ? 'border-[#334155] bg-[#161C27] text-white'
                    : 'border-[#242E3F] bg-[#11161F] text-[#94A3B8] hover:text-white hover:border-[#475569]'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>{showRawSegmentsWithMaster ? 'Sembunyikan Segmen' : 'Segmen'}</span>
              </button>
            )}
            {onSaveUnifiedScript && (
              <button
                type="button"
                onClick={() => setUnifiedScriptOpen(true)}
                title="Buka editor Naskah Utuh (edit seluruh narasi tanpa terpotong kotak segmen)"
                className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#1E3A5F] bg-[#0F2038] hover:border-[#38BDF8] text-[11px] font-medium text-[#7DD3FC] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileText className="w-3 h-3" />
                Naskah Utuh
              </button>
            )}
            {onOpenMarketeamQc && (
              <button
                type="button"
                onClick={onOpenMarketeamQc}
                title="Audit seluruh segmen ucapan, teks layar, dan kata sorotan lewat MARKETEAM Supervisor QC sebelum render/ekspor"
                className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#EA580C]/55 bg-[#EA580C]/12 hover:bg-[#EA580C]/25 text-[11px] font-semibold text-[#FDBA74] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-3 h-3 text-[#FB923C]" />
                Cek QC MARKETEAM
              </button>
            )}
          </div>
        </div>

        <div ref={timelineScrollRef} className="overflow-auto flex-1 min-h-0 w-full px-3.5 sm:px-5 py-2">
          <div
            style={{
              width: `${Math.max(50, Math.round(timelineZoom * 100))}%`,
              minWidth: timelineZoom >= 1 ? `${Math.round(740 * timelineZoom)}px` : undefined,
            }}
          >
          {/* Track Ruler + Playhead Container */}
          <div className="grid grid-cols-[118px_1fr] sm:grid-cols-[144px_1fr] gap-2 sm:gap-2.5 items-stretch">
            {/* Track Labels Column (sticky left so track names + CapCut eye toggles stay visible) */}
            <div className="sticky left-0 z-10 bg-[#0E131B] pr-1.5 flex flex-col gap-1 pt-5 text-[10px] sm:text-[11px] font-medium text-[#94A3B8]">
              {/* Stacked Footage Track Headers (Highest layer at top -> Layer 0 Base at bottom) */}
              {effectiveFootageLayers.map((fl, flIdx) => {
                const layerVisible = vis.footage && fl.visible !== false;
                const focused = activeTrack === 'footage' && (selectedVideoClip?.layer ?? 0) === fl.layer;
                const isTopLayerRow = flIdx === 0;
                const shortLabel =
                  effectiveFootageLayers.length === 1
                    ? 'Footage Video'
                    : fl.layer === 0
                    ? 'Footage 1 ↓'
                    : `Footage ${fl.layer + 1} ↑`;
                return (
                  <div
                    key={`fl-hdr-${fl.layer}`}
                    className={`${
                      layerVisible ? 'h-9' : 'h-5'
                    } flex items-center justify-between gap-0.5 pl-1.5 pr-1 rounded-l border-l-2 transition-colors ${
                      !layerVisible
                        ? 'border-transparent text-[#64748B] bg-[#0B0E14]/70'
                        : focused
                        ? 'border-[#EA580C] text-white bg-[#141A24]/80'
                        : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onActiveTrackChange('footage');
                        const layerClips = getClipsForLayer(effectiveVideoClips, fl.layer);
                        if (layerClips[0]) onSelectClip?.(layerClips[0].clip_id);
                      }}
                      title={`Fokus ${fl.name || `Footage ${fl.layer + 1}`}`}
                      className={`flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer ${
                        !layerVisible ? 'opacity-55' : ''
                      }`}
                    >
                      <Video
                        className={`w-3.5 h-3.5 shrink-0 ${
                          !layerVisible
                            ? 'text-[#475569]'
                            : focused
                            ? 'text-[#EA580C]'
                            : fl.layer > 0
                            ? 'text-[#38BDF8]'
                            : 'text-[#64748B]'
                        }`}
                      />
                      <span className="truncate text-[10px] sm:text-[11px]">{shortLabel}</span>
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {onUploadFootageVideo && layerVisible && (
                        <label
                          title={`Unggah file video ke ${fl.name || `Footage ${fl.layer + 1}`}`}
                          className="p-0.5 rounded text-[#7DD3FC] hover:text-white hover:bg-[#1D2534] cursor-pointer transition-colors"
                        >
                          <Upload className="w-3 h-3" />
                          <input
                            type="file"
                            accept="video/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) onUploadFootageVideo(fl.layer, file);
                            }}
                          />
                        </label>
                      )}
                      {isTopLayerRow && onAddFootageLayer && effectiveFootageLayers.length < 5 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddFootageLayer();
                          }}
                          title="Tambah track footage baru di atas (layer tumpukan)"
                          aria-label="Tambah layer footage"
                          className="p-0.5 rounded text-[#FDBA74] hover:text-white hover:bg-[#EA580C]/30 cursor-pointer transition-colors"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      )}
                      {fl.layer > 0 && onToggleFootageLayerVisibility ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFootageLayerVisibility(fl.layer);
                          }}
                          title={fl.visible === false ? 'Tampilkan layer footage ini' : 'Sembunyikan layer footage ini'}
                          aria-label={fl.visible === false ? `Tampilkan ${fl.name}` : `Sembunyikan ${fl.name}`}
                          className={`p-0.5 rounded transition-colors cursor-pointer ${
                            fl.visible === false
                              ? 'text-[#F97316] bg-[#EA580C]/15'
                              : 'text-[#94A3B8] hover:text-white hover:bg-[#1D2534]'
                          }`}
                        >
                          {fl.visible === false ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                      ) : (
                        onToggleTrackVisibility && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleTrackVisibility('footage');
                            }}
                            title={
                              vis.footage
                                ? 'Sembunyikan semua baris Footage di Timeline & Pratinjau'
                                : 'Tampilkan kembali baris Footage'
                            }
                            aria-label={vis.footage ? 'Sembunyikan Footage' : 'Tampilkan Footage'}
                            aria-pressed={vis.footage}
                            className={`p-0.5 rounded transition-colors cursor-pointer ${
                              vis.footage
                                ? 'text-[#94A3B8] hover:text-white hover:bg-[#1D2534]'
                                : 'text-[#F97316] hover:text-[#FDBA74] bg-[#EA580C]/15'
                            }`}
                          >
                            {vis.footage ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          </button>
                        )
                      )}
                      {fl.layer > 0 && onRemoveFootageLayer && layerVisible && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveFootageLayer(fl.layer);
                          }}
                          title={`Hapus track ${fl.name || `Footage ${fl.layer + 1}`}`}
                          aria-label={`Hapus layer ${fl.layer + 1}`}
                          className="p-0.5 rounded text-[#64748B] hover:text-[#FCA5A5] hover:bg-[#450A0A]/50 cursor-pointer transition-colors"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {(
                [
                  ...(showSegmentsTrack
                    ? [{ id: 'segment' as const, label: 'Segmen (2–4s)', h: 'h-9', icon: Layers }]
                    : []),
                  { id: 'caption' as const, label: 'Captions', h: vis.caption ? 'h-8' : 'h-5', icon: TypeIcon },
                  { id: 'motion' as const, label: 'Motion Camera', h: vis.motion ? 'h-7' : 'h-5', icon: Move },
                  { id: 'broll' as const, label: 'B-Roll (EN)', h: vis.broll ? 'h-7' : 'h-5', icon: Film },
                  { id: 'sfx' as const, label: 'SFX Cues', h: vis.sfx ? 'h-7' : 'h-5', icon: Volume2 },
                ]
              ).map((tr) => {
                const IconComp = tr.icon;
                const focused = activeTrack === tr.id;
                const isToggleable = tr.id !== 'segment';
                const rowVisible = tr.id === 'segment' ? true : vis[tr.id];
                return (
                  <div
                    key={tr.id}
                    className={`${tr.h} flex items-center justify-between gap-1 pl-1.5 pr-1 rounded-l border-l-2 transition-colors ${
                      !rowVisible
                        ? 'border-transparent text-[#64748B] bg-[#0B0E14]/70'
                        : focused
                        ? 'border-[#EA580C] text-white bg-[#141A24]/80'
                        : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onActiveTrackChange(tr.id)}
                      title={`Fokus track ${tr.label} untuk Split, Cut & Trim`}
                      className={`flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer ${
                        !rowVisible ? 'opacity-55' : ''
                      }`}
                    >
                      <IconComp
                        className={`w-3.5 h-3.5 shrink-0 ${
                          !rowVisible
                            ? 'text-[#475569]'
                            : focused
                            ? 'text-[#EA580C]'
                            : 'text-[#64748B]'
                        }`}
                      />
                      <span className="truncate">{tr.label}</span>
                    </button>
                    {isToggleable && onToggleTrackVisibility && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleTrackVisibility(tr.id);
                        }}
                        title={
                          rowVisible
                            ? `Sembunyikan baris ${tr.label} di Timeline & Pratinjau`
                            : `Tampilkan kembali baris ${tr.label}`
                        }
                        aria-label={
                          rowVisible ? `Sembunyikan ${tr.label}` : `Tampilkan ${tr.label}`
                        }
                        aria-pressed={rowVisible}
                        className={`p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
                          rowVisible
                            ? 'text-[#94A3B8] hover:text-white hover:bg-[#1D2534]'
                            : 'text-[#F97316] hover:text-[#FDBA74] bg-[#EA580C]/15'
                        }`}
                      >
                        {rowVisible ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
              {hasMasterVo && (
                <div className="h-7 flex items-center justify-between gap-1 pl-1.5 pr-1 rounded-l border-l-2 border-[#0EA5E9] text-[#7DD3FC] bg-[#0B1B2A]/60">
                  <button
                    type="button"
                    onClick={() => onPreviewNarrator?.()}
                    title="Putar Master VO utuh dari awal"
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5 shrink-0 text-[#38BDF8]" />
                    <span className="truncate font-semibold">Master VO</span>
                  </button>
                  {onSaveUnifiedScript && (
                    <button
                      type="button"
                      onClick={() => setUnifiedScriptOpen(true)}
                      title="Edit Naskah Utuh Master VO"
                      aria-label="Edit Naskah Utuh"
                      className="p-0.5 rounded text-[#7DD3FC] hover:text-white hover:bg-[#1E3A5F] cursor-pointer shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
              <div
                className={`${
                  vis.bgm ? 'h-7' : 'h-5'
                } flex items-center justify-between gap-1 pl-1.5 pr-1 rounded-l border-l-2 transition-colors ${
                  !vis.bgm
                    ? 'border-transparent text-[#64748B] bg-[#0B0E14]/70'
                    : activeTrack === 'bgm'
                    ? 'border-[#EA580C] text-white bg-[#141A24]/80'
                    : 'border-transparent text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onActiveTrackChange('bgm')}
                  title="Fokus track Musik Latar"
                  className={`flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer ${
                    !vis.bgm ? 'opacity-55' : ''
                  }`}
                >
                  <Music
                    className={`w-3.5 h-3.5 shrink-0 ${
                      !vis.bgm
                        ? 'text-[#475569]'
                        : activeTrack === 'bgm'
                        ? 'text-[#EA580C]'
                        : 'text-[#64748B]'
                    }`}
                  />
                  <span className="truncate">Musik Latar</span>
                </button>
                {onToggleTrackVisibility && (
                  <button
                    type="button"
                    onClick={() => onToggleTrackVisibility('bgm')}
                    title={
                      vis.bgm
                        ? 'Sembunyikan baris Musik Latar & nonaktifkan audio BGM sementara'
                        : 'Tampilkan kembali baris Musik Latar'
                    }
                    aria-label={vis.bgm ? 'Sembunyikan Musik Latar' : 'Tampilkan Musik Latar'}
                    aria-pressed={vis.bgm}
                    className={`p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
                      vis.bgm
                        ? 'text-[#94A3B8] hover:text-white hover:bg-[#1D2534]'
                        : 'text-[#F97316] hover:text-[#FDBA74] bg-[#EA580C]/15'
                    }`}
                  >
                    {vis.bgm ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Proportional Multi-Track Lanes (All tracks independently movable, scrubbable & box-selectable) */}
            <div
              ref={tracksLaneRef}
              onPointerDown={startMarqueeSelection}
              className={`relative pb-6 ${boxSelectMode ? 'cursor-crosshair' : ''}`}
            >
              {/* Marquee / Rubber-Band Selection Box */}
              {marqueeBox && (
                <div
                  style={{
                    left: `${marqueeBox.left}px`,
                    top: `${marqueeBox.top}px`,
                    width: `${marqueeBox.width}px`,
                    height: `${marqueeBox.height}px`,
                  }}
                  className="pointer-events-none absolute z-40 rounded-sm border border-[#F97316] bg-[#EA580C]/20 shadow-[0_0_0_1px_rgba(249,115,22,0.35)]"
                />
              )}
              {/* Interactive Time Ruler — click or drag anywhere to move orange playhead freely */}
              <div
                onPointerDown={startPlayheadScrub}
                title="Klik atau seret bebas ke kiri/kanan untuk memindahkan garis posisi video (playhead)"
                className="sticky top-0 z-20 bg-[#0E131B] h-4 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#64748B] border-b border-[#1F2735] mb-1 cursor-ew-resize select-none"
              >
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
                  <span key={frac} className="pointer-events-none">
                    {formatTimecode(totalDuration * frac)}
                  </span>
                ))}
              </div>

              {/* Free Draggable Orange Playhead Line & Top Handle */}
              <div
                ref={playheadRef}
                className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] bg-[#EA580C] z-30 will-change-transform"
                style={{ left: '0%' }}
              >
                <div
                  onPointerDown={startPlayheadScrub}
                  title="Seret bebas garis oranye ke kiri/kanan"
                  className="pointer-events-auto cursor-ew-resize w-3.5 h-4 -ml-[6.5px] flex items-start justify-center"
                >
                  <div className="w-2.5 h-3 rounded-b-sm bg-[#EA580C] shadow-[0_0_6px_rgba(234,88,12,0.85)]" />
                </div>
              </div>

              {/* Stacked Footage Video Tracks (Highest layer at top -> Layer 0 Base at bottom) */}
              {effectiveFootageLayers.map((fl) => {
                const layerVisible = vis.footage && fl.visible !== false;
                const layerClips = getClipsForLayer(effectiveVideoClips, fl.layer);
                const isUpperLayer = fl.layer > 0;
                if (!layerVisible) {
                  return (
                    <div
                      key={`fl-lane-hidden-${fl.layer}`}
                      className="h-5 mb-1 rounded border border-dashed border-[#1A202C] bg-[#080B10]/55 px-2.5 flex items-center justify-between text-[10px] text-[#475569]"
                    >
                      <span className="truncate">{fl.name || `Footage ${fl.layer + 1}`} disembunyikan</span>
                      {fl.layer > 0 && onToggleFootageLayerVisibility ? (
                        <button
                          type="button"
                          onClick={() => onToggleFootageLayerVisibility(fl.layer)}
                          className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                        >
                          Tampilkan
                        </button>
                      ) : (
                        onToggleTrackVisibility && (
                          <button
                            type="button"
                            onClick={() => onToggleTrackVisibility('footage')}
                            className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                          >
                            Tampilkan
                          </button>
                        )
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={`fl-lane-${fl.layer}`}
                    onClick={(e) => {
                      if (performance.now() < suppressClickUntilRef.current) return;
                      onActiveTrackChange('footage');
                      onScrubTime?.(clientXToTimelineTime(e.clientX));
                    }}
                    className={`relative h-9 mb-1 rounded border overflow-hidden cursor-pointer ${
                      isUpperLayer
                        ? 'bg-[#0A1019]/90 border-[#1E3A5F]/65'
                        : 'bg-[#080B10]/85 border-[#171D28]'
                    }`}
                  >
                    {layerClips.length === 0 ? (
                      <div className="h-full flex items-center justify-center px-3">
                        {isUpperLayer && onUploadFootageVideo ? (
                          <label
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-medium text-[#7DD3FC] hover:text-white cursor-pointer"
                          >
                            <Upload className="w-3 h-3" />
                            <span>+ Unggah Video ke {fl.name || `Footage ${fl.layer + 1}`}</span>
                            <input
                              type="file"
                              accept="video/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) onUploadFootageVideo(fl.layer, file);
                              }}
                            />
                          </label>
                        ) : onResetVideoClips && fl.layer === 0 ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onResetVideoClips();
                            }}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#38BDF8] hover:text-white cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            + Kembalikan Footage Utuh
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#475569]">Tidak ada klip footage</span>
                        )}
                      </div>
                    ) : (
                      layerClips.map((clip) => {
                        const leftPct = (clip.timeline_start / totalDuration) * 100;
                        const widthPct = (clip.duration / totalDuration) * 100;
                        const isSelectedClip = selectedVideoClip?.clip_id === clip.clip_id;
                        const isFocused = isSelectedClip && activeTrack === 'footage';
                        const rate = clip.playback_rate ?? 1;
                        const isMultiSelected = isItemMultiSelected('footage', clip.clip_id);
                        const isMissingMedia = Boolean(
                          clip.media_id && !footageMediaAssets?.[clip.media_id]
                        );
                        const isOverlayPip = clip.overlay?.mode === 'overlay';
                        return (
                          <div
                            key={`tf-${clip.clip_id}`}
                            data-tl-item="true"
                            data-tl-track="footage"
                            data-tl-id={clip.clip_id}
                            onPointerDown={(e) => startVideoClipDrag(clip, 'move', e)}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (performance.now() < suppressClickUntilRef.current) return;
                              onActiveTrackChange('footage');
                              if (handleMultiSelectItemClick('footage', clip.clip_id, e)) return;
                              onSelectClip?.(clip.clip_id, clientXToTimelineTime(e.clientX));
                            }}
                            title={`${clip.label || `Footage #${clip.clip_id}`}${
                              clip.media_name ? ` (${clip.media_name})` : ''
                            } · ${isUpperLayer ? `Layer ${fl.layer + 1} Atas` : 'Layer 1 Bawah'} · Sumber ${formatTimecode(
                              clip.source_start
                            )}–${formatTimecode(clip.source_end)} · Seret geser posisi atau ujung untuk trim/cut`}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            className={`group absolute inset-y-0 px-2 py-0.5 rounded border text-left overflow-hidden flex flex-col justify-center transition-colors select-none ${
                              boxSelectMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                            } ${
                              isMultiSelected
                                ? 'ring-2 ring-[#F97316] ring-inset border-[#F97316] bg-[#EA580C]/25 text-white z-[4]'
                                : isFocused
                                ? 'border-[#EA580C] bg-[#0E2B42] text-white z-[2]'
                                : isSelectedClip
                                ? 'border-[#38BDF8]/80 bg-[#0B2235] text-[#E0F2FE] z-[1]'
                                : isUpperLayer
                                ? 'border-[#0E7490] bg-[#0A2530] text-[#CFFAFE] hover:border-[#22D3EE]'
                                : 'border-[#075985] bg-[#081A2B] text-[#BAE6FD] hover:border-[#38BDF8]'
                            }`}
                          >
                            <div
                              onPointerDown={(e) => startVideoClipDrag(clip, 'left', e)}
                              title="Potong / trim awal klip footage"
                              className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#38BDF8]/80 active:bg-[#38BDF8] z-10 transition-colors"
                            />
                            <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums leading-tight">
                              <span className="truncate font-semibold flex items-center gap-1">
                                {clip.muted && <VolumeX className="w-2.5 h-2.5 text-[#FCA5A5] shrink-0" />}
                                {isOverlayPip && <PictureInPicture2 className="w-2.5 h-2.5 text-[#22D3EE] shrink-0" />}
                                <span className="truncate">
                                  {clip.label || `Footage #${clip.clip_id}`}
                                </span>
                              </span>
                              <div className="flex items-center gap-1 shrink-0 relative z-20">
                                {(rate !== 1 || (clip.speed_curve && clip.speed_curve !== 'normal')) && (
                                  <span className="text-[9px] text-[#FDBA74]">
                                    {rate !== 1 ? `${Number(rate.toFixed(2))}x` : ''}
                                    {rate !== 1 && clip.speed_curve && clip.speed_curve !== 'normal' ? ' · ' : ''}
                                    {clip.speed_curve && clip.speed_curve !== 'normal'
                                      ? getSpeedCurveDef(clip.speed_curve).label
                                      : ''}
                                  </span>
                                )}
                                <span>{clip.duration.toFixed(1)}s</span>
                                {onDeleteVideoClip && (
                                  <button
                                    type="button"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDeleteVideoClip(clip.clip_id);
                                    }}
                                    title="Potong / Hapus klip footage ini"
                                    aria-label={`Hapus klip footage ${clip.clip_id}`}
                                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded bg-[#0B0E14]/90 text-[#94A3B8] hover:text-[#FCA5A5] transition-opacity cursor-pointer"
                                  >
                                    <X className="w-2.5 h-2.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className={`text-[9px] font-mono truncate leading-tight ${isMissingMedia ? 'text-[#FCA5A5]' : 'text-[#7DD3FC]/80'}`}>
                              {isMissingMedia
                                ? 'File video perlu diunggah ulang'
                                : clip.media_name
                                ? `${clip.media_name} · ${formatTimecode(clip.source_start)}–${formatTimecode(clip.source_end)}`
                                : `src ${formatTimecode(clip.source_start)}–${formatTimecode(clip.source_end)}`}
                            </p>
                            <div
                              onPointerDown={(e) => startVideoClipDrag(clip, 'right', e)}
                              title="Potong / trim akhir klip footage"
                              className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#38BDF8]/80 active:bg-[#38BDF8] z-10 transition-colors"
                            />
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })}

              {/* Track 1: Segments (Auto-folded when continuous Master VO is active; toggleable anytime) */}
              {showSegmentsTrack && (
              <div
                onClick={(e) => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onActiveTrackChange('segment');
                  onScrubTime?.(clientXToTimelineTime(e.clientX));
                }}
                className="relative h-9 mb-1 rounded bg-[#080B10]/70 overflow-hidden cursor-pointer"
              >
                {plan.segments.map((seg) => {
                  const leftPct = (seg.start_time / totalDuration) * 100;
                  const widthPct = (seg.duration / totalDuration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'segment';
                  const isDropTarget = dragOverSegId === seg.segment_id;
                  const isMultiSelected = isItemMultiSelected('segment', seg.segment_id);
                  return (
                    <div
                      key={`t1-${seg.segment_id}`}
                      data-tl-item="true"
                      data-tl-track="segment"
                      data-tl-id={seg.segment_id}
                      onPointerDown={(e) => startSegmentMoveDrag(seg, e)}
                      onDragOver={(e) => handleDragOverBrollTarget(seg.segment_id, e)}
                      onDragLeave={() => {
                        if (dragOverSegId === seg.segment_id) setDragOverSegId(null);
                      }}
                      onDrop={(e) => handleDropBrollPreset(seg, e)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (performance.now() < suppressClickUntilRef.current) return;
                        onActiveTrackChange('segment');
                        if (handleMultiSelectItemClick('segment', seg.segment_id, e)) return;
                        onSelectSegment(seg.segment_id, clientXToTimelineTime(e.clientX));
                      }}
                      title={`Segmen #${seg.segment_id} (${formatTimecode(seg.start_time)}–${formatTimecode(
                        seg.end_time
                      )}) · Seret blok ke kiri/kanan secara bebas`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`group absolute inset-y-0 px-2 py-0.5 rounded border text-left overflow-hidden transition-colors select-none ${
                        boxSelectMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                      } ${
                        isDropTarget
                          ? 'ring-2 ring-[#EA580C] border-[#EA580C] bg-[#EA580C]/25 z-[3]'
                          : isMultiSelected
                          ? 'ring-2 ring-[#F97316] ring-inset border-[#F97316] bg-[#EA580C]/30 z-[4]'
                          : isFocused
                          ? 'border-[#EA580C] bg-[#EA580C]/20 z-[2]'
                          : isSelected
                          ? 'border-[#EA580C]/70 bg-[#EA580C]/10 z-[1]'
                          : 'border-[#242E3F] bg-[#141A24] hover:border-[#3B4A63]'
                      }`}
                    >
                      <div
                        onPointerDown={(e) => startSegmentEdgeDrag(seg, 'left', e)}
                        title="Geser batas awal segmen"
                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#EA580C]/70 active:bg-[#EA580C] z-10 transition-colors"
                      />
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-[#CBD5E1] leading-tight">
                        <span>#{seg.segment_id}</span>
                        <div className="flex items-center gap-1">
                          <span>{seg.duration.toFixed(1)}s</span>
                          {plan.segments.length > 1 && onClearTrackItem && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onClearTrackItem(seg.segment_id, 'segment');
                              }}
                              title="Hapus segmen ini"
                              aria-label={`Hapus segmen ${seg.segment_id}`}
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded bg-[#0B0E14]/85 text-[#94A3B8] hover:text-[#FCA5A5] transition-opacity cursor-pointer relative z-20"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-[10px] text-[#94A3B8] truncate leading-tight">
                        {seg.intonation_mood}
                      </p>
                      <div
                        onPointerDown={(e) => startSegmentEdgeDrag(seg, 'right', e)}
                        title="Geser ujung kanan untuk perpanjang/perpendek durasi segmen"
                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#EA580C]/70 active:bg-[#EA580C] z-10 transition-colors"
                      />
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 2: Captions (Independently Movable & Trimmable Anywhere on Timeline) */}
              {!vis.caption ? (
                <div className="h-5 mb-1 rounded border border-dashed border-[#1A202C] bg-[#080B10]/55 px-2.5 flex items-center justify-between text-[10px] text-[#475569]">
                  <span className="truncate">Baris Captions disembunyikan</span>
                  {onToggleTrackVisibility && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackVisibility('caption')}
                      className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                    >
                      Tampilkan
                    </button>
                  )}
                </div>
              ) : (
              <div
                onClick={(e) => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onActiveTrackChange('caption');
                  onScrubTime?.(clientXToTimelineTime(e.clientX));
                }}
                className="relative h-8 mb-1 rounded bg-[#080B10]/70 overflow-hidden cursor-pointer"
              >
                {plan.segments.map((seg) => {
                  if (seg.caption.text.trim().length === 0) return null;
                  const win = resolveGlobalTrackRange(seg, seg.caption.timing);
                  const leftPct = (win.start / totalDuration) * 100;
                  const itemWidthPct = (win.duration / totalDuration) * 100;
                  const isSelected =
                    (captionEditorSeg?.segment_id ?? selectedSegment?.segment_id) === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'caption';
                  const isMultiSelected = isItemMultiSelected('caption', seg.segment_id);
                  return (
                    <div
                      key={`t2-${seg.segment_id}`}
                      data-tl-item="true"
                      data-tl-track="caption"
                      data-tl-id={seg.segment_id}
                      onPointerDown={(e) =>
                        startSubTrackDrag('caption', seg, 'move', seg.caption.timing, e)
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (performance.now() < suppressClickUntilRef.current) return;
                        onActiveTrackChange('caption');
                        if (handleMultiSelectItemClick('caption', seg.segment_id, e)) return;
                        onSelectSegment(seg.segment_id, clientXToTimelineTime(e.clientX));
                      }}
                      title={`${seg.caption.text} (${formatTimecode(win.start)}–${formatTimecode(
                        win.end
                      )}) · Seret bebas ke kiri/kanan atau geser ujung untuk trim`}
                      style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                      className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors select-none ${
                        boxSelectMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                      } ${
                        isMultiSelected
                          ? 'ring-2 ring-[#F97316] ring-inset border-[#F97316] bg-[#EA580C]/30 z-[4]'
                          : isFocused
                          ? 'border-[#EA580C] bg-[#1F293B] z-[2]'
                          : isSelected
                          ? 'border-[#EA580C]/70 bg-[#1B2230] z-[1]'
                          : 'border-[#1F2735] bg-[#11161F] hover:border-[#334155]'
                      }`}
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('caption', seg, 'left', seg.caption.timing, e)
                        }
                        title="Geser awal Caption"
                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#EA580C]/75 z-10"
                      />
                      <span className="text-[11px] font-semibold text-[#F8FAFC] truncate">
                        {seg.caption.text}
                      </span>
                      <div className="flex items-center gap-1 shrink-0 relative z-20">
                        {(win.isTrimmed || win.isDetached) && (
                          <span className="text-[9px] font-mono tabular-nums text-[#94A3B8]">
                            {win.duration.toFixed(1)}s
                          </span>
                        )}
                        {onClearTrackItem && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onClearTrackItem(seg.segment_id, 'caption');
                            }}
                            title="Hapus caption segmen ini"
                            aria-label={`Hapus caption segmen ${seg.segment_id}`}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded bg-[#0B0E14]/90 text-[#94A3B8] hover:text-[#FCA5A5] transition-opacity cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('caption', seg, 'right', seg.caption.timing, e)
                        }
                        title="Geser akhir Caption"
                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#EA580C]/75 z-10"
                      />
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 3: Camera Motion (Independently Movable & Trimmable Anywhere) */}
              {!vis.motion ? (
                <div className="h-5 mb-1 rounded border border-dashed border-[#1A202C] bg-[#080B10]/55 px-2.5 flex items-center justify-between text-[10px] text-[#475569]">
                  <span className="truncate">Baris Motion Camera disembunyikan</span>
                  {onToggleTrackVisibility && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackVisibility('motion')}
                      className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                    >
                      Tampilkan
                    </button>
                  )}
                </div>
              ) : (
              <div
                onClick={(e) => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onActiveTrackChange('motion');
                  onScrubTime?.(clientXToTimelineTime(e.clientX));
                }}
                className="relative h-7 mb-1 rounded bg-[#080B10]/70 overflow-hidden cursor-pointer"
              >
                {plan.segments.map((seg) => {
                  const win = resolveGlobalTrackRange(seg, seg.camera_motion.timing);
                  const leftPct = (win.start / totalDuration) * 100;
                  const itemWidthPct = (win.duration / totalDuration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'motion';
                  const isMultiSelected = isItemMultiSelected('motion', seg.segment_id);
                  return (
                    <div
                      key={`t3-${seg.segment_id}`}
                      data-tl-item="true"
                      data-tl-track="motion"
                      data-tl-id={seg.segment_id}
                      onPointerDown={(e) =>
                        startSubTrackDrag('motion', seg, 'move', seg.camera_motion.timing, e)
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (performance.now() < suppressClickUntilRef.current) return;
                        onActiveTrackChange('motion');
                        if (handleMultiSelectItemClick('motion', seg.segment_id, e)) return;
                        onSelectSegment(seg.segment_id, clientXToTimelineTime(e.clientX));
                      }}
                      title={`Motion ${seg.camera_motion.type} (${formatTimecode(
                        win.start
                      )}–${formatTimecode(win.end)}) · Seret bebas ke kiri/kanan atau geser ujung untuk trim`}
                      style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                      className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors select-none ${
                        boxSelectMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                      } ${
                        isMultiSelected
                          ? 'ring-2 ring-[#F97316] ring-inset border-[#F97316] bg-[#EA580C]/30 z-[4]'
                          : isFocused
                          ? 'border-[#EA580C] bg-[#1B2436] z-[2]'
                          : isSelected
                          ? 'border-[#EA580C]/70 bg-[#161E2B] z-[1]'
                          : 'border-[#1F2735] bg-[#0B0E14] hover:border-[#334155]'
                      }`}
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('motion', seg, 'left', seg.camera_motion.timing, e)
                        }
                        title="Geser awal Motion Camera"
                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#38BDF8]/75 z-10"
                      />
                      <span
                        className={`text-[11px] font-mono truncate ${motionAccentText(
                          seg.camera_motion.type
                        )}`}
                      >
                        {seg.camera_motion.type}
                      </span>
                      <div className="flex items-center gap-1 shrink-0 relative z-20">
                        <span className="text-[10px] font-mono tabular-nums text-[#64748B]">
                          {win.isTrimmed || win.isDetached
                            ? `${win.duration.toFixed(1)}s`
                            : `${Math.round(seg.camera_motion.intensity * 100)}%`}
                        </span>
                        {seg.camera_motion.type !== 'static' && onClearTrackItem && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onClearTrackItem(seg.segment_id, 'motion');
                            }}
                            title="Nonaktifkan Motion Camera (ubah ke static)"
                            aria-label={`Reset motion segmen ${seg.segment_id}`}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded bg-[#0B0E14]/90 text-[#94A3B8] hover:text-[#FCA5A5] transition-opacity cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('motion', seg, 'right', seg.camera_motion.timing, e)
                        }
                        title="Geser akhir Motion Camera"
                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#38BDF8]/75 z-10"
                      />
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 4: B-Roll (Independently Movable + Trim + Double-Click Quick Edit Pop-up) */}
              {!vis.broll ? (
                <div className="h-5 mb-1 rounded border border-dashed border-[#1A202C] bg-[#080B10]/55 px-2.5 flex items-center justify-between text-[10px] text-[#475569]">
                  <span className="truncate">Baris B-Roll (EN) disembunyikan</span>
                  {onToggleTrackVisibility && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackVisibility('broll')}
                      className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                    >
                      Tampilkan
                    </button>
                  )}
                </div>
              ) : (
              <div
                onDragOver={(e) => {
                  const targetSeg = selectedSegment || plan.segments[0];
                  if (targetSeg) handleDragOverBrollTarget(targetSeg.segment_id, e);
                }}
                onDragLeave={() => setDragOverSegId(null)}
                onDrop={(e) => {
                  const dropT = clientXToTimelineTime(e.clientX);
                  const hit =
                    plan.segments.find((s) => dropT >= s.start_time && dropT < s.end_time) ||
                    selectedSegment ||
                    plan.segments[0];
                  if (hit) handleDropBrollPreset(hit, e);
                }}
                onClick={(e) => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onActiveTrackChange('broll');
                  onScrubTime?.(clientXToTimelineTime(e.clientX));
                }}
                className="relative h-7 mb-1 rounded bg-[#080B10]/70 overflow-hidden cursor-pointer"
              >
                {plan.segments.map((seg) => {
                  if (!seg.b_roll.needed) return null;
                  const attached = brollAssets[seg.segment_id];
                  const hasMg = !attached && hasActiveMotionGraphic(seg);
                  const hasBroll =
                    seg.b_roll.needed &&
                    (Boolean(attached) || hasMg || seg.b_roll.stock_search_query_en.trim().length > 0);
                  const win = resolveGlobalTrackRange(seg, seg.b_roll.timing);
                  const leftPct = (win.start / totalDuration) * 100;
                  const itemWidthPct = (win.duration / totalDuration) * 100;
                  const isOverlay = seg.b_roll.overlay?.mode === 'overlay';
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'broll';
                  const isDropTarget = dragOverSegId === seg.segment_id;

                  const isMultiSelected = isItemMultiSelected('broll', seg.segment_id);
                  return (
                    <div
                      key={`t4-${seg.segment_id}`}
                      data-tl-item="true"
                      data-tl-track="broll"
                      data-tl-id={seg.segment_id}
                      onDragOver={(e) => handleDragOverBrollTarget(seg.segment_id, e)}
                      onDragLeave={() => {
                        if (dragOverSegId === seg.segment_id) setDragOverSegId(null);
                      }}
                      onDrop={(e) => handleDropBrollPreset(seg, e)}
                      onPointerDown={(e) =>
                        startSubTrackDrag('broll', seg, 'move', seg.b_roll.timing, e)
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (performance.now() < suppressClickUntilRef.current) return;
                        onActiveTrackChange('broll');
                        if (handleMultiSelectItemClick('broll', seg.segment_id, e)) return;
                        onSelectSegment(seg.segment_id, clientXToTimelineTime(e.clientX));
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        onActiveTrackChange('broll');
                        onSelectSegment(seg.segment_id);
                        onOpenBrollModal(seg.segment_id);
                      }}
                      title={`Klik ganda edit B-Roll · Seret bebas ke kiri/kanan atau geser ujung untuk trim (${formatTimecode(
                        win.start
                      )}–${formatTimecode(win.end)})`}
                      style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                      className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors select-none ${
                        boxSelectMode ? 'cursor-crosshair ' : 'cursor-grab active:cursor-grabbing '
                      }${
                        isDropTarget
                          ? 'ring-2 ring-[#EA580C] z-[3] '
                          : isMultiSelected
                          ? 'ring-2 ring-[#F97316] ring-inset z-[4] '
                          : isFocused
                          ? 'ring-1 ring-[#EA580C] z-[2] '
                          : isSelected
                          ? 'z-[1] '
                          : ''
                      }${
                        isMultiSelected
                          ? 'border-[#F97316] bg-[#EA580C]/30 text-white'
                          : attached
                          ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC] hover:border-[#22C55E]'
                          : hasMg
                          ? 'border-[#854D0E] bg-[#241B08] text-[#FDE047] hover:border-[#EAB308]'
                          : hasBroll
                          ? 'border-[#1E3A5F] bg-[#0F2038] text-[#93C5FD] hover:border-[#3B82F6]'
                          : 'border-[#242E3F] bg-[#141A24] text-[#CBD5E1]'
                      }`}
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('broll', seg, 'left', seg.b_roll.timing, e)
                        }
                        title="Geser awal B-Roll"
                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#FACC15]/75 z-10"
                      />
                      <span className="text-[11px] font-mono truncate">
                        {isOverlay ? '[PIP] ' : ''}
                        {attached
                          ? attached.file.name
                          : hasMg
                          ? `MG · ${seg.b_roll.motion_graphic?.template}`
                          : hasBroll
                          ? seg.b_roll.stock_search_query_en
                          : 'B-Roll'}
                      </span>
                      <div className="flex items-center gap-1 shrink-0 relative z-20">
                        {(win.isTrimmed || win.isDetached) && (
                          <span className="text-[9px] font-mono tabular-nums opacity-80">
                            {win.duration.toFixed(1)}s
                          </span>
                        )}
                        {onClearTrackItem && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onClearTrackItem(seg.segment_id, 'broll');
                            }}
                            title="Hapus / matikan B-Roll segmen ini"
                            aria-label={`Hapus B-Roll segmen ${seg.segment_id}`}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded bg-[#0B0E14]/90 text-[#94A3B8] hover:text-[#FCA5A5] transition-opacity cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('broll', seg, 'right', seg.b_roll.timing, e)
                        }
                        title="Geser akhir B-Roll"
                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#FACC15]/75 z-10"
                      />
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 5: SFX (Independently Movable & Trimmable Anywhere) */}
              {!vis.sfx ? (
                <div className="h-5 mb-1 rounded border border-dashed border-[#1A202C] bg-[#080B10]/55 px-2.5 flex items-center justify-between text-[10px] text-[#475569]">
                  <span className="truncate">Baris SFX Cues disembunyikan</span>
                  {onToggleTrackVisibility && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackVisibility('sfx')}
                      className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                    >
                      Tampilkan
                    </button>
                  )}
                </div>
              ) : (
              <div
                onClick={(e) => {
                  if (performance.now() < suppressClickUntilRef.current) return;
                  onActiveTrackChange('sfx');
                  onScrubTime?.(clientXToTimelineTime(e.clientX));
                }}
                className="relative h-7 mb-1 rounded bg-[#080B10]/70 overflow-hidden cursor-pointer"
              >
                {plan.segments.map((seg) => {
                  if (seg.sfx.type === 'none') return null;
                  const win = resolveGlobalTrackRange(seg, seg.sfx.timing);
                  const leftPct = (win.start / totalDuration) * 100;
                  const itemWidthPct = (win.duration / totalDuration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'sfx';

                  const isMultiSelected = isItemMultiSelected('sfx', seg.segment_id);
                  return (
                    <div
                      key={`t5-${seg.segment_id}`}
                      data-tl-item="true"
                      data-tl-track="sfx"
                      data-tl-id={seg.segment_id}
                      onPointerDown={(e) =>
                        startSubTrackDrag('sfx', seg, 'move', seg.sfx.timing, e)
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        if (performance.now() < suppressClickUntilRef.current) return;
                        onActiveTrackChange('sfx');
                        if (handleMultiSelectItemClick('sfx', seg.segment_id, e)) return;
                        onSelectSegment(seg.segment_id, clientXToTimelineTime(e.clientX));
                        playSfxCue(seg.sfx.type, seg.sfx.volume_db, audioMix.sfxVolume);
                      }}
                      title={`SFX ${seg.sfx.type} (${formatTimecode(win.start)}–${formatTimecode(
                        win.end
                      )}) · Seret bebas ke kiri/kanan atau geser ujung untuk trim`}
                      style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                      className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors select-none ${
                        boxSelectMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                      } ${
                        isMultiSelected
                          ? 'ring-2 ring-[#F97316] ring-inset border-[#F97316] bg-[#EA580C]/35 text-white z-[4]'
                          : isFocused
                          ? 'border-[#EA580C] bg-[#301E0D] text-[#FDE68A] z-[2]'
                          : isSelected
                          ? 'border-[#D97706] bg-[#28190C] text-[#FDE68A] z-[1]'
                          : 'border-[#452C14] bg-[#21160B] text-[#FBBF24] hover:border-[#D97706]'
                      }`}
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('sfx', seg, 'left', seg.sfx.timing, e)
                        }
                        title="Geser waktu mulai SFX"
                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#F59E0B]/80 z-10"
                      />
                      <span className="text-[11px] font-mono truncate">{seg.sfx.type}</span>
                      <div className="flex items-center gap-1 shrink-0 relative z-20">
                        {(win.isTrimmed || win.isDetached) && (
                          <span className="text-[9px] font-mono tabular-nums opacity-80">
                            {win.duration.toFixed(1)}s
                          </span>
                        )}
                        {onClearTrackItem && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onClearTrackItem(seg.segment_id, 'sfx');
                            }}
                            title="Hapus / matikan SFX segmen ini"
                            aria-label={`Hapus SFX segmen ${seg.segment_id}`}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded bg-[#0B0E14]/90 text-[#94A3B8] hover:text-[#FCA5A5] transition-opacity cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('sfx', seg, 'right', seg.sfx.timing, e)
                        }
                        title="Geser durasi blok SFX"
                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#F59E0B]/80 z-10"
                      />
                    </div>
                  );
                })}
              </div>
              )}

              {/* Dedicated Continuous Master VO Track (Unbroken, immune to segment cuts) */}
              {hasMasterVo && masterVoClip && (() => {
                const voWidthPct = Math.min(
                  100,
                  Math.max(4, (masterVoClip.durationSec / Math.max(1, totalDuration)) * 100)
                );
                const pName =
                  masterVoClip.provider === 'edge'
                    ? 'Edge Neural'
                    : masterVoClip.provider === 'elevenlabs'
                    ? 'ElevenLabs'
                    : 'Gemini';
                const syncBadge =
                  masterVoClip.timingSource === 'edge-word-boundary' ||
                  masterVoClip.timingSource === 'elevenlabs-alignment'
                    ? 'Timestamp Asli'
                    : masterVoClip.timingSource === 'acoustic-pause-align'
                    ? 'Auto-Sync Jeda'
                    : 'Utuh';
                return (
                  <div className="relative h-7 mb-1 rounded bg-[#080B10]/70 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => (onSaveUnifiedScript ? setUnifiedScriptOpen(true) : onPreviewNarrator?.())}
                      style={{ width: `${voWidthPct}%` }}
                      title={`Master VO ${pName} (${masterVoClip.durationSec.toFixed(1)}s · ${syncBadge}) — Klik untuk membuka editor Naskah Utuh`}
                      className="absolute inset-y-0.5 left-0 rounded border border-[#0284C7]/70 bg-gradient-to-r from-[#0C2D48] via-[#0B3B5A] to-[#0C2D48] hover:border-[#38BDF8] px-2.5 flex items-center justify-between gap-2 text-[10px] font-medium text-[#BAE6FD] transition-colors cursor-pointer overflow-hidden"
                    >
                      <span className="truncate flex items-center gap-1.5">
                        <Mic className="w-3 h-3 text-[#38BDF8] shrink-0" />
                        <span>
                          Master VO · {pName} ({masterVoClip.durationSec.toFixed(1)}s)
                        </span>
                      </span>
                      <span className="hidden sm:inline shrink-0 px-1.5 py-0.5 rounded bg-[#082032] border border-[#0369A1]/60 text-[9px] text-[#7DD3FC]">
                        {syncBadge}
                      </span>
                    </button>
                  </div>
                );
              })()}

              {/* Track 6: Background Music (BGM — Independently Movable & Edge-Trimmable) */}
              {!vis.bgm ? (
                <div className="h-5 rounded border border-dashed border-[#1A202C] bg-[#080B10]/55 px-2.5 flex items-center justify-between text-[10px] text-[#475569]">
                  <span className="truncate">Baris Musik Latar disembunyikan</span>
                  {onToggleTrackVisibility && (
                    <button
                      type="button"
                      onClick={() => onToggleTrackVisibility('bgm')}
                      className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer shrink-0"
                    >
                      Tampilkan
                    </button>
                  )}
                </div>
              ) : !bgmName ? (
              <div className="flex h-7">
                <button
                  type="button"
                  onClick={() => {
                    onActiveTrackChange('bgm');
                    setExtrasOpen(true);
                  }}
                  className="w-full h-full px-2.5 rounded border border-dashed border-[#242E3F] bg-[#0B0E14] text-[#64748B] hover:border-[#475569] hover:text-[#CBD5E1] text-left overflow-hidden flex items-center justify-between gap-2 transition-colors cursor-pointer"
                >
                  <span className="text-[11px] font-mono truncate">
                    + Klik untuk tambahkan Musik Latar (MP3 / WAV)
                  </span>
                </button>
              </div>
              ) : (() => {
                const bgmWin = audioMix.bgmTiming ?? {
                  start_sec: 0,
                  duration_sec: totalDuration,
                  trim_start_sec: 0,
                };
                const bgmLeftPct = Math.min(100, Math.max(0, (bgmWin.start_sec / totalDuration) * 100));
                const bgmWidthPct = Math.min(
                  100 - bgmLeftPct,
                  Math.max(0.5, (bgmWin.duration_sec / totalDuration) * 100)
                );
                const isBgmFocused = activeTrack === 'bgm';
                return (
                  <div
                    onClick={(e) => {
                      if (performance.now() < suppressClickUntilRef.current) return;
                      onActiveTrackChange('bgm');
                      onScrubTime?.(clientXToTimelineTime(e.clientX));
                    }}
                    className="relative h-7 rounded bg-[#080B10]/70 overflow-hidden cursor-pointer"
                  >
                    <div
                      data-tl-item="true"
                      data-tl-track="bgm"
                      data-tl-id={0}
                      onPointerDown={(e) => startBgmDrag('move', e)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (performance.now() < suppressClickUntilRef.current) return;
                        onActiveTrackChange('bgm');
                        if (handleMultiSelectItemClick('bgm', 0, e)) return;
                        onScrubTime?.(clientXToTimelineTime(e.clientX));
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        setExtrasOpen(true);
                      }}
                      title={`BGM ${bgmName} (${formatTimecode(bgmWin.start_sec)}–${formatTimecode(
                        bgmWin.start_sec + bgmWin.duration_sec
                      )}) · Seret bebas ke kiri/kanan, geser ujung untuk trim, atau klik ganda buka Mixer`}
                      style={{ left: `${bgmLeftPct}%`, width: `${bgmWidthPct}%` }}
                      className={`group absolute inset-y-0 px-2.5 rounded border text-left overflow-hidden flex items-center justify-between gap-2 transition-colors select-none ${
                        boxSelectMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
                      } ${
                        isItemMultiSelected('bgm', 0)
                          ? 'ring-2 ring-[#F97316] ring-inset border-[#F97316] bg-[#EA580C]/30 text-white z-[4]'
                          : isBgmFocused
                          ? 'border-[#EA580C] bg-[#0F331E] text-[#BBF7D0]'
                          : 'border-[#166534] bg-[#0B2416] text-[#86EFAC] hover:border-[#22C55E]'
                      }`}
                    >
                      <div
                        onPointerDown={(e) => startBgmDrag('left', e)}
                        title="Geser awal Musik Latar"
                        className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#4ADE80]/80 z-10"
                      />
                      <span className="text-[11px] font-mono truncate">
                        BGM · {bgmName} ({Math.round(audioMix.bgmVolume * 100)}%)
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0 relative z-20">
                        <span className="text-[9px] font-mono tabular-nums opacity-80">
                          {bgmWin.duration_sec.toFixed(1)}s
                        </span>
                        {audioMix.bgmTiming && onUpdateBgmTiming && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateBgmTiming(undefined, true);
                            }}
                            title="Kembalikan posisi BGM ke penuh timeline"
                            className="opacity-0 group-hover:opacity-100 p-0.5 rounded bg-[#0B0E14]/90 text-[#94A3B8] hover:text-white cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                      <div
                        onPointerDown={(e) => startBgmDrag('right', e)}
                        title="Geser akhir Musik Latar"
                        className="absolute inset-y-0 right-0 w-2 cursor-ew-resize hover:bg-[#4ADE80]/80 z-10"
                      />
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
          </div>
        </div>
      </div>
      )}

      {/* Compact Sub-Tabbed Detail Header when docked in Desktop CapCut Inspector Pane */}
      {isDetailPane && (
        <div className="border-b border-[#1F2735] bg-[#11161F] shrink-0">
          <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-[#1F2735]/80">
            {detailSubTab === 'footage' && !showStudioExtras ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-white truncate">
                    {selectedVideoClip
                      ? selectedVideoClip.label || `Footage #${selectedVideoClip.clip_id}`
                      : 'Footage Video'}
                  </span>
                  {selectedVideoClip && (
                    <span className="text-[11px] font-mono tabular-nums text-[#7DD3FC] shrink-0">
                      {selectedVideoClip.duration.toFixed(1)}s
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!selectedVideoClip}
                    onClick={() => onSplitAtPlayhead('footage')}
                    title="Split klip footage di posisi garis oranye"
                    className="p-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#EA580C] disabled:opacity-35 text-[#CBD5E1] cursor-pointer"
                  >
                    <Scissors className="w-3 h-3" />
                  </button>
                  {selectedVideoClip && onDuplicateVideoClip && (
                    <button
                      type="button"
                      onClick={() => onDuplicateVideoClip(selectedVideoClip.clip_id)}
                      title="Duplikat klip footage ini"
                      className="p-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[#CBD5E1] cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                  )}
                  {selectedVideoClip && onDeleteVideoClip && (
                    <button
                      type="button"
                      onClick={() => onDeleteVideoClip(selectedVideoClip.clip_id)}
                      title="Potong / Hapus klip footage ini"
                      className="p-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#7F1D1D] hover:text-[#FCA5A5] text-[#94A3B8] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-white truncate">
                    Segmen #{selectedSegment?.segment_id ?? 1}
                  </span>
                  {selectedSegment && (
                    <span className="text-[11px] font-mono tabular-nums text-[#94A3B8] shrink-0">
                      {selectedSegment.duration.toFixed(1)}s
                    </span>
                  )}
                </div>
                {selectedSegment && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInsertSegmentAfter(selectedSegment.segment_id)}
                      title="Sisipkan segmen baru setelah ini"
                      className="p-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[#CBD5E1] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateSegment(selectedSegment.segment_id)}
                      title="Duplikat segmen ini"
                      className="p-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[#CBD5E1] cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={plan.segments.length <= 1}
                      onClick={() => onDeleteSegment(selectedSegment.segment_id)}
                      title="Hapus segmen ini"
                      className="p-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#7F1D1D] hover:text-[#FCA5A5] disabled:opacity-35 text-[#94A3B8] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
          <div className="grid grid-cols-6 bg-[#0E131B] text-[11px] font-medium">
            {(
              [
                { id: 'footage', label: 'Footage' },
                { id: 'caption', label: 'Caption' },
                { id: 'motion', label: 'Motion' },
                { id: 'broll', label: 'B-Roll' },
                { id: 'sfx', label: 'SFX' },
              ] as const
            ).map((tab) => {
              const active = !showStudioExtras && detailSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setExtrasOpen(false);
                    setDetailSubTab(tab.id);
                    onActiveTrackChange(tab.id);
                  }}
                  className={`py-2 text-center border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#EA580C] text-white bg-[#11161F]'
                      : 'border-transparent text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setExtrasOpen(true)}
              className={`py-2 text-center border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                showStudioExtras
                  ? 'border-[#EA580C] text-white bg-[#11161F]'
                  : 'border-transparent text-[#94A3B8] hover:text-white'
              }`}
            >
              Audio
            </button>
          </div>
        </div>
      )}

      {/* Audio Mixer (BGM) & Color Grading Drawer */}
      {showInspector && showStudioExtras && (
        <div
          className={`bg-[#11161F] min-w-0 ${
            isDetailPane
              ? '@container flex-1 min-h-0 overflow-y-auto p-3.5'
              : 'border-b border-[#1F2735] px-3.5 sm:px-5 py-4'
          }`}
        >
          {!isDetailPane && (
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-semibold text-white">
                Mixer Audio (BGM) &amp; Filter Warna
              </span>
              <button
                type="button"
                onClick={() => setExtrasOpen(false)}
                className="text-xs text-[#94A3B8] hover:text-white cursor-pointer"
              >
                Tutup
              </button>
            </div>
          )}

          <div
            className={`grid gap-3.5 ${
              isDetailPane ? 'grid-cols-1 @lg:grid-cols-2' : 'grid-cols-1 lg:grid-cols-2'
            }`}
          >
            {/* BGM & Audio Mixer Card */}
            <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Music className="w-3.5 h-3.5 text-[#22C55E]" />
                  Musik Latar &amp; Mixer Audio
                </div>
                <input
                  ref={bgmInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    if (file) onSelectBgm(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                {bgmName ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-mono text-[11px] text-[#86EFAC] truncate max-w-[160px]">
                      {bgmName}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectBgm(null)}
                      className="text-[#94A3B8] hover:text-[#FCA5A5] cursor-pointer"
                      aria-label="Hapus BGM"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => bgmInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-[11px] font-medium text-white cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    Unggah MP3 / WAV
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Suara Asli</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round(audioMix.voiceVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioMix.voiceVolume}
                    onChange={(e) =>
                      onAudioMixChange({ ...audioMix, voiceVolume: Number(e.target.value) })
                    }
                    className="w-full accent-[#EA580C] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Musik Latar</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round(audioMix.bgmVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioMix.bgmVolume}
                    onChange={(e) =>
                      onAudioMixChange({ ...audioMix, bgmVolume: Number(e.target.value) })
                    }
                    className="w-full accent-[#22C55E] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Volume SFX</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round(audioMix.sfxVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audioMix.sfxVolume}
                    onChange={(e) =>
                      onAudioMixChange({ ...audioMix, sfxVolume: Number(e.target.value) })
                    }
                    className="w-full accent-[#F59E0B] cursor-pointer"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between gap-2 pt-2 border-t border-[#1F2735] text-[11px] text-[#CBD5E1] cursor-pointer">
                <span>Auto-Ducking BGM (kecilkan musik otomatis saat pembicara bicara)</span>
                <input
                  type="checkbox"
                  checked={Boolean(audioMix.autoDucking)}
                  onChange={(e) =>
                    onAudioMixChange({ ...audioMix, autoDucking: e.target.checked })
                  }
                  className="accent-[#22C55E] cursor-pointer shrink-0"
                />
              </label>

              {/* Audio Narator AI (TTS) Status & Mixer */}
              {(() => {
                const clipList = narratorClips ? Object.values(narratorClips) : [];
                const masterClip = narratorClips?.[0];
                const narratorReady = clipList.length > 0;
                const narratorTotalDur = masterClip
                  ? masterClip.durationSec
                  : clipList.reduce((acc, c) => acc + (c.durationSec || 0), 0);
                const narratorVol = audioMix.narratorVolume ?? 1;
                const narratorDuck = audioMix.narratorDucking !== false;
                const providerSet = new Set(
                  (masterClip ? [masterClip] : clipList).map((c) => c.provider || 'gemini')
                );
                const providerTag =
                  providerSet.size === 0
                    ? ''
                    : providerSet.size > 1
                    ? 'Campuran'
                    : providerSet.has('edge')
                    ? 'Edge Neural'
                    : providerSet.has('elevenlabs')
                    ? 'ElevenLabs'
                    : 'Gemini';
                return (
                  <div className="pt-2.5 border-t border-[#1F2735] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Mic className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>Audio Narator AI (TTS)</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-medium ${
                          narratorReady
                            ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC]'
                            : 'border-[#242E3F] bg-[#11161F] text-[#94A3B8]'
                        }`}
                      >
                        {narratorReady
                          ? masterClip
                            ? `${providerTag} · Master VO utuh (${narratorTotalDur.toFixed(1)}s)`
                            : `${providerTag} · ${clipList.length}/${plan.segments.length} seg (${narratorTotalDur.toFixed(1)}s)`
                          : 'Belum dibuat'}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                        <span>Volume Narator AI</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(narratorVol * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={narratorVol}
                        onChange={(e) =>
                          onAudioMixChange({ ...audioMix, narratorVolume: Number(e.target.value) })
                        }
                        className="w-full accent-[#38BDF8] cursor-pointer"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!narratorReady || !onPreviewNarrator}
                        onClick={() => onPreviewNarrator?.()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#38BDF8] disabled:opacity-45 text-[11px] font-medium text-[#E2E8F0] transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Play className="w-3 h-3 text-[#38BDF8]" />
                        Putar Pratinjau
                      </button>
                      <button
                        type="button"
                        disabled={!narratorReady || !onDownloadNarratorWav}
                        onClick={() => onDownloadNarratorWav?.()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#475569] disabled:opacity-45 text-[11px] font-medium text-[#CBD5E1] transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Download className="w-3 h-3" />
                        Unduh .WAV
                      </button>
                      {narratorReady && onClearNarrator && (
                        <button
                          type="button"
                          onClick={onClearNarrator}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#7F1D1D]/70 bg-[#2B0F12]/70 hover:bg-[#7F1D1D] text-[11px] font-medium text-[#FCA5A5] hover:text-white transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus Narator
                        </button>
                      )}
                    </div>

                    <label className="flex items-center justify-between gap-2 text-[11px] text-[#CBD5E1] cursor-pointer">
                      <span>Auto-Ducking BGM (-10 dB saat narator bicara)</span>
                      <input
                        type="checkbox"
                        checked={narratorDuck}
                        onChange={(e) =>
                          onAudioMixChange({ ...audioMix, narratorDucking: e.target.checked })
                        }
                        className="accent-[#38BDF8] cursor-pointer shrink-0"
                      />
                    </label>
                  </div>
                );
              })()}
            </div>

            {/* Color Filter & Grading Card */}
            <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Palette className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Filter Warna (Color Grading)
                </div>
                <select
                  aria-label="Preset filter warna"
                  value={currentFilter.preset}
                  onChange={(e) => {
                    const presetId = e.target.value as ColorFilterPreset;
                    const found = COLOR_FILTER_PRESETS.find((p) => p.id === presetId);
                    if (found) {
                      onUpdateColorFilter({
                        preset: found.id,
                        brightness: found.brightness,
                        contrast: found.contrast,
                        saturate: found.saturate,
                      });
                    }
                  }}
                  className="rounded border border-[#242E3F] bg-[#161C27] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                >
                  {COLOR_FILTER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Kecerahan</span>
                    <span className="font-mono tabular-nums text-white">
                      {currentFilter.brightness}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={130}
                    step={2}
                    value={currentFilter.brightness}
                    onChange={(e) =>
                      onUpdateColorFilter({
                        ...currentFilter,
                        brightness: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#38BDF8] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Kontras</span>
                    <span className="font-mono tabular-nums text-white">
                      {currentFilter.contrast}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={140}
                    step={2}
                    value={currentFilter.contrast}
                    onChange={(e) =>
                      onUpdateColorFilter({
                        ...currentFilter,
                        contrast: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#38BDF8] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Saturasi</span>
                    <span className="font-mono tabular-nums text-white">
                      {currentFilter.saturate}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={160}
                    step={5}
                    value={currentFilter.saturate}
                    onChange={(e) =>
                      onUpdateColorFilter({
                        ...currentFilter,
                        saturate: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#38BDF8] cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Selected Segment & Footage Inspector (Live Editable -> Updates JSON & Preview) */}
      {showInspector && (!isDetailPane || !showStudioExtras) && selectedSegment && (
        <div
          className={`bg-[#0B0E14] min-w-0 ${
            isDetailPane ? '@container flex-1 min-h-0 overflow-y-auto p-3' : 'p-3.5 sm:p-5'
          }`}
        >
          {((isDetailPane && detailSubTab === 'footage') ||
            (!isDetailPane && activeTrack === 'footage')) && (
            <div className="mb-4 rounded-lg border border-[#075985]/70 bg-[#0B1622] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span className="text-xs font-semibold text-white">
                    Inspektor Footage Video
                  </span>
                  <span className="text-[10px] font-mono text-[#7DD3FC]">
                    {effectiveFootageLayers.length} layer · {effectiveVideoClips.length} klip
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {onAddFootageLayer && effectiveFootageLayers.length < 5 && (
                    <button
                      type="button"
                      onClick={onAddFootageLayer}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#EA580C]/60 bg-[#EA580C]/15 hover:bg-[#EA580C]/25 text-[10px] font-semibold text-[#FDBA74] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      Tambah Layer Atas
                    </button>
                  )}
                  {onResetVideoClips && (
                    <button
                      type="button"
                      onClick={onResetVideoClips}
                      title="Kembalikan satu klip footage utuh tanpa potongan"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[#7DD3FC] hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Reset Utuh
                    </button>
                  )}
                </div>
              </div>

              {effectiveVideoClips.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {effectiveVideoClips.map((c) => {
                    const activeClip = selectedVideoClip?.clip_id === c.clip_id;
                    return (
                      <button
                        key={`fc-pill-${c.clip_id}`}
                        type="button"
                        onClick={() => {
                          onActiveTrackChange('footage');
                          onSelectClip?.(c.clip_id, c.timeline_start + 0.01);
                        }}
                        className={`px-2 py-1 rounded border text-[10px] font-mono cursor-pointer transition-colors ${
                          activeClip
                            ? 'border-[#EA580C] bg-[#0E2B42] text-white'
                            : 'border-[#1E3A5F] bg-[#08131E] text-[#93C5FD] hover:border-[#38BDF8]'
                        }`}
                      >
                        {c.label || `#${c.clip_id}`} ({c.duration.toFixed(1)}s)
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedVideoClip ? (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">Posisi Awal (s)</label>
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        value={selectedVideoClip.timeline_start}
                        onChange={(e) => {
                          const val = Math.max(0, Number(e.target.value));
                          if (!Number.isFinite(val) || !onUpdateVideoClips) return;
                          onUpdateVideoClips(
                            effectiveVideoClips.map((c) =>
                              c.clip_id === selectedVideoClip.clip_id
                                ? { ...c, timeline_start: Number(val.toFixed(2)) }
                                : c
                            )
                          );
                        }}
                        className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">Durasi Klip (s)</label>
                      <input
                        type="number"
                        min={MIN_TRACK_ITEM_DURATION}
                        step={0.1}
                        value={selectedVideoClip.duration}
                        onChange={(e) => {
                          const rawVal = Number(e.target.value);
                          if (!Number.isFinite(rawVal) || rawVal < MIN_TRACK_ITEM_DURATION || !onUpdateVideoClips) {
                            return;
                          }
                          const rate = Math.min(4, Math.max(0.25, selectedVideoClip.playback_rate ?? 1));
                          const maxSrc =
                            videoDuration && videoDuration > 0
                              ? videoDuration
                              : Math.max(selectedVideoClip.source_end, totalDuration * 2);
                          const maxDur = Math.max(
                            MIN_TRACK_ITEM_DURATION,
                            (maxSrc - selectedVideoClip.source_start) / rate
                          );
                          const nextDur = Number(Math.min(maxDur, rawVal).toFixed(2));
                          const nextSrcEnd = Number(
                            Math.min(maxSrc, selectedVideoClip.source_start + nextDur * rate).toFixed(2)
                          );
                          onUpdateVideoClips(
                            effectiveVideoClips.map((c) =>
                              c.clip_id === selectedVideoClip.clip_id
                                ? { ...c, duration: nextDur, source_end: nextSrcEnd }
                                : c
                            )
                          );
                        }}
                        className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">Nada &amp; Audio</label>
                      <button
                        type="button"
                        onClick={() => {
                          if (!onUpdateVideoClips) return;
                          onUpdateVideoClips(
                            effectiveVideoClips.map((c) =>
                              c.clip_id === selectedVideoClip.clip_id
                                ? { ...c, muted: !c.muted }
                                : c
                            )
                          );
                        }}
                        className={`w-full flex items-center justify-center gap-1.5 rounded border px-2 py-1 text-xs font-medium cursor-pointer transition-colors ${
                          selectedVideoClip.muted
                            ? 'border-[#7F1D1D] bg-[#450A0A]/60 text-[#FCA5A5]'
                            : 'border-[#242E3F] bg-[#0B0E14] text-[#CBD5E1] hover:border-[#475569]'
                        }`}
                      >
                        {selectedVideoClip.muted ? (
                          <VolumeX className="w-3.5 h-3.5" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-[#38BDF8]" />
                        )}
                        <span>{selectedVideoClip.muted ? 'Audio Mati' : 'Audio Aktif'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Multi-Layer Stack & Video Source Controls */}
                  <div className="rounded-md border border-[#1E3A5F]/80 bg-[#0B0E14]/90 p-2.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#7DD3FC]">
                          Sumber Video Klip
                        </div>
                        <p className="text-[11px] font-mono text-[#E2E8F0] truncate">
                          {selectedVideoClip.media_name
                            ? `${selectedVideoClip.media_name}${
                                selectedVideoClip.media_id &&
                                !footageMediaAssets?.[selectedVideoClip.media_id]
                                  ? ' (unggah ulang file)'
                                  : ''
                              }`
                            : 'Video Utama'}
                        </p>
                      </div>
                      {onUploadFootageVideo && (
                        <div className="flex items-center gap-1.5">
                          <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0284C7] bg-[#0C4A6E]/35 hover:bg-[#0C4A6E]/60 text-[11px] font-medium text-[#BAE6FD] hover:text-white cursor-pointer transition-colors">
                            <Upload className="w-3 h-3" />
                            <span>{selectedVideoClip.media_id ? 'Ganti Video' : 'Upload Video'}</span>
                            <input
                              type="file"
                              accept="video/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) {
                                  onUploadFootageVideo(
                                    selectedVideoClip.layer ?? 0,
                                    file,
                                    selectedVideoClip.clip_id
                                  );
                                }
                              }}
                            />
                          </label>
                          <label className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#38BDF8] text-[11px] text-[#CBD5E1] cursor-pointer">
                            <Plus className="w-3 h-3" />
                            <span>Tambah Baru</span>
                            <input
                              type="file"
                              accept="video/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                e.target.value = '';
                                if (file) {
                                  onUploadFootageVideo(selectedVideoClip.layer ?? 0, file);
                                }
                              }}
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-[#1F2735]">
                      <div>
                        <label className="block text-[10px] text-[#94A3B8] mb-1">
                          Posisi Layer (Tumpukan)
                        </label>
                        <select
                          aria-label="Pilih layer footage"
                          value={selectedVideoClip.layer ?? 0}
                          onChange={(e) => {
                            if (!onUpdateVideoClips) return;
                            const nextLayer = Number(e.target.value);
                            onUpdateVideoClips(
                              effectiveVideoClips.map((c) =>
                                c.clip_id === selectedVideoClip.clip_id
                                  ? { ...c, layer: nextLayer }
                                  : c
                              )
                            );
                          }}
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                        >
                          {[...effectiveFootageLayers]
                            .sort((a, b) => a.layer - b.layer)
                            .map((fl) => (
                              <option key={`sel-fl-${fl.layer}`} value={fl.layer}>
                                {fl.name || `Footage ${fl.layer + 1}`}
                              </option>
                            ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] text-[#94A3B8] mb-1">
                          Mode Tampilan Layer
                        </label>
                        <div className="flex rounded border border-[#242E3F] bg-[#11161F] p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              if (!onUpdateVideoClips) return;
                              onUpdateVideoClips(
                                effectiveVideoClips.map((c) =>
                                  c.clip_id === selectedVideoClip.clip_id
                                    ? {
                                        ...c,
                                        overlay: {
                                          mode: 'fullscreen',
                                          position: c.overlay?.position ?? 'top_center',
                                          scale: c.overlay?.scale ?? 0.56,
                                          opacity: c.overlay?.opacity ?? 1,
                                        },
                                      }
                                    : c
                                )
                              );
                            }}
                            className={`flex-1 flex items-center justify-center gap-1 py-0.5 rounded cursor-pointer transition-colors ${
                              (selectedVideoClip.overlay?.mode ?? 'fullscreen') === 'fullscreen'
                                ? 'bg-[#EA580C] text-white'
                                : 'text-[#94A3B8] hover:text-white'
                            }`}
                          >
                            <Maximize2 className="w-3 h-3" />
                            <span>Penuh</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!onUpdateVideoClips) return;
                              onUpdateVideoClips(
                                effectiveVideoClips.map((c) =>
                                  c.clip_id === selectedVideoClip.clip_id
                                    ? {
                                        ...c,
                                        overlay: {
                                          mode: 'overlay',
                                          position: c.overlay?.position ?? 'top_right',
                                          scale: c.overlay?.scale ?? 0.48,
                                          opacity: c.overlay?.opacity ?? 1,
                                        },
                                      }
                                    : c
                                )
                              );
                            }}
                            className={`flex-1 flex items-center justify-center gap-1 py-0.5 rounded cursor-pointer transition-colors ${
                              selectedVideoClip.overlay?.mode === 'overlay'
                                ? 'bg-[#0284C7] text-white'
                                : 'text-[#94A3B8] hover:text-white'
                            }`}
                          >
                            <PictureInPicture2 className="w-3 h-3" />
                            <span>Overlay PIP</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {selectedVideoClip.overlay?.mode === 'overlay' && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1.5 border-t border-[#1F2735]">
                        <div>
                          <label className="block text-[10px] text-[#94A3B8] mb-1">Posisi PIP</label>
                          <select
                            aria-label="Posisi overlay footage"
                            value={selectedVideoClip.overlay.position}
                            onChange={(e) => {
                              if (!onUpdateVideoClips) return;
                              const nextPos = e.target.value as BRollOverlayPosition;
                              onUpdateVideoClips(
                                effectiveVideoClips.map((c) =>
                                  c.clip_id === selectedVideoClip.clip_id && c.overlay
                                    ? { ...c, overlay: { ...c.overlay, position: nextPos } }
                                    : c
                                )
                              );
                            }}
                            className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2 py-1 text-[11px] text-white focus:outline-none focus:border-[#0284C7]"
                          >
                            {OVERLAY_POSITIONS.map((p) => (
                              <option key={p.value} value={p.value}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-[#94A3B8] mb-1">
                            Ukuran ({Math.round((selectedVideoClip.overlay.scale ?? 0.48) * 100)}%)
                          </label>
                          <input
                            type="range"
                            min={0.35}
                            max={0.85}
                            step={0.02}
                            value={selectedVideoClip.overlay.scale ?? 0.48}
                            onChange={(e) => {
                              if (!onUpdateVideoClips) return;
                              const nextScale = Number(e.target.value);
                              onUpdateVideoClips(
                                effectiveVideoClips.map((c) =>
                                  c.clip_id === selectedVideoClip.clip_id && c.overlay
                                    ? { ...c, overlay: { ...c.overlay, scale: nextScale } }
                                    : c
                                )
                              );
                            }}
                            className="w-full accent-[#0284C7] cursor-pointer"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-[#94A3B8] mb-1">
                            Opasitas ({Math.round((selectedVideoClip.overlay.opacity ?? 1) * 100)}%)
                          </label>
                          <input
                            type="range"
                            min={0.3}
                            max={1}
                            step={0.05}
                            value={selectedVideoClip.overlay.opacity ?? 1}
                            onChange={(e) => {
                              if (!onUpdateVideoClips) return;
                              const nextOp = Number(e.target.value);
                              onUpdateVideoClips(
                                effectiveVideoClips.map((c) =>
                                  c.clip_id === selectedVideoClip.clip_id && c.overlay
                                    ? { ...c, overlay: { ...c.overlay, opacity: nextOp } }
                                    : c
                                )
                              );
                            }}
                            className="w-full accent-[#0284C7] cursor-pointer"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* CapCut-style Speed Control (Normal Slider + Presets + Visual Curve Ramp) */}
                  {(() => {
                    const clipRate = clampPlaybackRate(selectedVideoClip.playback_rate);
                    const clipCurve: SpeedCurvePreset = selectedVideoClip.speed_curve ?? 'normal';
                    const keepPitch = selectedVideoClip.preserve_pitch !== false;
                    const srcSpan = Math.max(
                      0.2,
                      selectedVideoClip.source_end - selectedVideoClip.source_start
                    );
                    const applyClipSpeed = (nextRate: number, nextCurve: SpeedCurvePreset) => {
                      if (!onUpdateVideoClips) return;
                      const safeRate = Number(clampPlaybackRate(nextRate).toFixed(2));
                      const nextDur = computeClipDurationForSpeed(
                        srcSpan,
                        safeRate,
                        nextCurve,
                        MIN_TRACK_ITEM_DURATION
                      );
                      onUpdateVideoClips(
                        effectiveVideoClips.map((c) =>
                          c.clip_id === selectedVideoClip.clip_id
                            ? {
                                ...c,
                                playback_rate: safeRate,
                                speed_curve: nextCurve,
                                duration: nextDur,
                              }
                            : c
                        )
                      );
                    };
                    const activeCurveDef = getSpeedCurveDef(clipCurve);

                    return (
                      <div className="rounded-md border border-[#1E3A5F]/80 bg-[#0B0E14]/90 p-2.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1 rounded bg-[#11161F] border border-[#1F2735] p-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={() => setSpeedTab('normal')}
                              className={`px-2.5 py-0.5 rounded font-medium cursor-pointer transition-colors ${
                                speedTab === 'normal'
                                  ? 'bg-[#EA580C] text-white'
                                  : 'text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              Kecepatan Normal
                            </button>
                            <button
                              type="button"
                              onClick={() => setSpeedTab('curve')}
                              className={`px-2.5 py-0.5 rounded font-medium cursor-pointer transition-colors ${
                                speedTab === 'curve'
                                  ? 'bg-[#EA580C] text-white'
                                  : 'text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              Kurva ({activeCurveDef.label})
                            </button>
                          </div>

                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="font-mono tabular-nums text-[#FDBA74] font-semibold">
                              {clipRate.toFixed(2)}x
                            </span>
                            {(clipRate !== 1 || clipCurve !== 'normal') && (
                              <button
                                type="button"
                                onClick={() => applyClipSpeed(1, 'normal')}
                                className="text-[10px] text-[#94A3B8] hover:text-white cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>

                        {speedTab === 'normal' ? (
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <span className="text-[10px] font-mono text-[#64748B]">0.25x</span>
                              <input
                                type="range"
                                aria-label="Slider kecepatan klip footage"
                                min={MIN_PLAYBACK_RATE}
                                max={MAX_PLAYBACK_RATE}
                                step={0.05}
                                value={clipRate}
                                onChange={(e) => applyClipSpeed(Number(e.target.value), clipCurve)}
                                className="flex-1 accent-[#EA580C] cursor-pointer"
                              />
                              <input
                                type="number"
                                aria-label="Nilai kecepatan klip"
                                min={MIN_PLAYBACK_RATE}
                                max={MAX_PLAYBACK_RATE}
                                step={0.05}
                                value={clipRate}
                                onChange={(e) => {
                                  const v = Number(e.target.value);
                                  if (Number.isFinite(v)) applyClipSpeed(v, clipCurve);
                                }}
                                className="w-16 rounded border border-[#242E3F] bg-[#11161F] px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-white text-right focus:outline-none focus:border-[#EA580C]"
                              />
                            </div>

                            <div className="flex flex-wrap gap-1">
                              {SPEED_QUICK_PRESETS.map((p) => {
                                const active = Math.abs(clipRate - p) < 0.01;
                                return (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => applyClipSpeed(p, clipCurve)}
                                    className={`px-2 py-0.5 rounded border text-[10px] font-mono tabular-nums cursor-pointer transition-colors ${
                                      active
                                        ? 'border-[#EA580C] bg-[#EA580C]/20 text-[#FDBA74]'
                                        : 'border-[#1F2735] bg-[#11161F] text-[#CBD5E1] hover:border-[#475569]'
                                    }`}
                                  >
                                    {p}x
                                  </button>
                                );
                              })}
                            </div>

                            <label className="flex items-center gap-2 text-[11px] text-[#CBD5E1] cursor-pointer select-none pt-0.5">
                              <input
                                type="checkbox"
                                checked={keepPitch}
                                onChange={(e) => {
                                  if (!onUpdateVideoClips) return;
                                  onUpdateVideoClips(
                                    effectiveVideoClips.map((c) =>
                                      c.clip_id === selectedVideoClip.clip_id
                                        ? { ...c, preserve_pitch: e.target.checked }
                                        : c
                                    )
                                  );
                                }}
                                className="accent-[#EA580C] rounded cursor-pointer"
                              />
                              <span>Pertahankan nada suara (Keep Pitch)</span>
                            </label>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                              {SPEED_CURVE_PRESETS.map((preset) => {
                                const selected = clipCurve === preset.id;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    onClick={() => applyClipSpeed(clipRate, preset.id)}
                                    title={preset.description}
                                    className={`rounded-md border p-1.5 text-left transition-colors cursor-pointer ${
                                      selected
                                        ? 'border-[#EA580C] bg-[#EA580C]/15 text-white'
                                        : 'border-[#1F2735] bg-[#11161F] text-[#CBD5E1] hover:border-[#475569]'
                                    }`}
                                  >
                                    <svg
                                      viewBox="0 0 72 28"
                                      className="w-full h-7 mb-1 rounded bg-[#0B0E14] border border-[#1F2735]/80"
                                      aria-hidden="true"
                                    >
                                      <line
                                        x1="2"
                                        y1="19"
                                        x2="70"
                                        y2="19"
                                        stroke="#242E3F"
                                        strokeDasharray="2 2"
                                        strokeWidth="1"
                                      />
                                      <path
                                        d={buildSpeedCurveSvgPath(preset.points, 72, 28, 3)}
                                        fill="none"
                                        stroke={selected ? '#F97316' : '#38BDF8'}
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                      />
                                    </svg>
                                    <div className="text-[10px] font-medium truncate">
                                      {preset.label}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                            <p className="text-[10px] text-[#94A3B8]">
                              {activeCurveDef.description} · Durasi klip otomatis menyesuaikan.
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1E3A5F]/60">
                    <span className="text-[11px] font-mono text-[#94A3B8]">
                      Sumber: {formatTimecode(selectedVideoClip.source_start)} –{' '}
                      {formatTimecode(selectedVideoClip.source_end)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSplitAtPlayhead('footage')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#EA580C]/60 bg-[#EA580C]/15 hover:bg-[#EA580C]/25 text-[11px] font-medium text-[#FDBA74] cursor-pointer"
                      >
                        <Scissors className="w-3 h-3" />
                        Split
                      </button>
                      {onDuplicateVideoClip && (
                        <button
                          type="button"
                          onClick={() => onDuplicateVideoClip(selectedVideoClip.clip_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[11px] font-medium text-[#CBD5E1] cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Duplikat
                        </button>
                      )}
                      {onDeleteVideoClip && (
                        <button
                          type="button"
                          onClick={() => onDeleteVideoClip(selectedVideoClip.clip_id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#7F1D1D] hover:text-[#FCA5A5] text-[11px] font-medium text-[#94A3B8] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Hapus Klip (Cut)
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 py-2 text-xs text-[#94A3B8]">
                  <span>Semua klip footage dihapus (layar kosong).</span>
                  {onResetVideoClips && (
                    <button
                      type="button"
                      onClick={onResetVideoClips}
                      className="px-2.5 py-1 rounded border border-[#38BDF8]/50 bg-[#0B2235] text-[#7DD3FC] hover:text-white cursor-pointer"
                    >
                      Kembalikan Footage Utuh
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {isDetailPane ? (
            detailSubTab !== 'footage' ? (
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-[#1F2735]">
              <div className="flex items-center gap-1.5 shrink-0">
                <label className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] text-[11px] text-[#94A3B8]">
                  <span>Dur</span>
                  <input
                    type="number"
                    min={0.5}
                    max={12}
                    step={0.25}
                    value={selectedSegment.duration}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0.5) {
                        onChangeSegmentDuration(selectedSegment.segment_id, val);
                      }
                    }}
                    className="w-12 bg-[#0B0E14] border border-[#242E3F] rounded px-1 py-0.5 text-[11px] font-mono tabular-nums text-white focus:outline-none focus:border-[#EA580C]"
                  />
                  <span>s</span>
                </label>
                <label className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] text-[11px] text-[#94A3B8]">
                  <span>Speed</span>
                  <select
                    aria-label="Kecepatan segmen"
                    value={selectedSegment.playback_rate ?? 1}
                    onChange={(e) => {
                      const rate = Number(e.target.value);
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        playback_rate: rate,
                      }));
                    }}
                    className="bg-[#0B0E14] border border-[#242E3F] rounded px-1 py-0.5 text-[11px] font-mono tabular-nums text-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {PLAYBACK_RATES.map((r) => (
                      <option key={r} value={r}>
                        {r}x
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {selectedSegment.transcript_excerpt && (
                <p
                  title={selectedSegment.transcript_excerpt}
                  className="hidden @md:flex flex-1 min-w-0 items-center gap-1.5 px-2.5 py-1 rounded border border-[#1F2735] bg-[#11161F] text-[11px] text-[#CBD5E1]"
                >
                  <span className="text-[#64748B] shrink-0">Ucapan:</span>
                  <span className="truncate">&ldquo;{selectedSegment.transcript_excerpt}&rdquo;</span>
                </p>
              )}
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="hidden @lg:inline font-mono tabular-nums text-[10px] text-[#94A3B8] px-2 py-1 rounded border border-[#1F2735] bg-[#11161F]">
                  {formatTimecode(selectedSegment.start_time)} – {formatTimecode(selectedSegment.end_time)}
                </span>
                {selectedSegment.sfx.type !== 'none' && (
                  <button
                    type="button"
                    onClick={() =>
                      playSfxCue(
                        selectedSegment.sfx.type,
                        selectedSegment.sfx.volume_db,
                        audioMix.sfxVolume
                      )
                    }
                    className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#EA580C] text-[11px] font-medium text-[#F1F5F9] cursor-pointer whitespace-nowrap"
                  >
                    <Volume2 className="w-3 h-3 text-[#F59E0B]" />
                    <span>{selectedSegment.sfx.type}</span>
                  </button>
                )}
              </div>
            </div>
            ) : null
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Inspektor Segmen {selectedSegment.segment_id}
                  </h3>
                  <p className="text-xs text-[#94A3B8] font-mono tabular-nums mt-0.5">
                    {formatTimecode(selectedSegment.start_time)} – {formatTimecode(selectedSegment.end_time)} ·{' '}
                    {selectedSegment.duration.toFixed(2)}s · {selectedSegment.intonation_mood}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#242E3F] bg-[#11161F] text-xs text-[#94A3B8]">
                    <span>Durasi</span>
                    <input
                      type="number"
                      min={0.5}
                      max={12}
                      step={0.25}
                      value={selectedSegment.duration}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val) && val >= 0.5) {
                          onChangeSegmentDuration(selectedSegment.segment_id, val);
                        }
                      }}
                      className="w-14 bg-[#0B0E14] border border-[#242E3F] rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#EA580C]"
                    />
                    <span>s</span>
                  </label>
                  <label className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#242E3F] bg-[#11161F] text-xs text-[#94A3B8]">
                    <span>Speed</span>
                    <select
                      aria-label="Kecepatan segmen"
                      value={selectedSegment.playback_rate ?? 1}
                      onChange={(e) => {
                        const rate = Number(e.target.value);
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          playback_rate: rate,
                        }));
                      }}
                      className="bg-[#0B0E14] border border-[#242E3F] rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {PLAYBACK_RATES.map((r) => (
                        <option key={r} value={r}>
                          {r}x
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => onInsertSegmentAfter(selectedSegment.segment_id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Sisipkan
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateSegment(selectedSegment.segment_id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Duplikat
                  </button>
                  <button
                    type="button"
                    disabled={plan.segments.length <= 1}
                    onClick={() => onDeleteSegment(selectedSegment.segment_id)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#7F1D1D] hover:text-[#FCA5A5] disabled:opacity-40 text-xs font-medium text-[#94A3B8] transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                  {selectedSegment.sfx.type !== 'none' && (
                    <button
                      type="button"
                      onClick={() =>
                        playSfxCue(
                          selectedSegment.sfx.type,
                          selectedSegment.sfx.volume_db,
                          audioMix.sfxVolume
                        )
                      }
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#242E3F] bg-[#11161F] hover:border-[#EA580C] text-xs font-medium text-[#F1F5F9] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[#F59E0B]" />
                      Putar SFX ({selectedSegment.sfx.type})
                    </button>
                  )}
                </div>
              </div>

              {selectedSegment.transcript_excerpt && (
                <p className="text-xs text-[#CBD5E1] bg-[#11161F] border border-[#1F2735] rounded-md px-3.5 py-2.5 mb-5 leading-relaxed">
                  <span className="text-[#64748B] mr-2">Ucapan:</span>
                  &ldquo;{selectedSegment.transcript_excerpt}&rdquo;
                </p>
              )}
            </>
          )}

          <div
            className={`grid gap-3.5 ${
              isDetailPane ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
            }`}
          >
            {/* Caption Controls */}
            <div
              className={`space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-3.5 ${
                isDetailPane && detailSubTab !== 'caption' ? 'hidden' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-white">Efek Teks (Caption)</span>
                  {isCaptionShiftedFromSegment && captionEditorSeg && (
                    <span
                      title="Caption yang sedang tampil di video pada posisi garis waktu ini berasal dari segmen yang tergeser"
                      className="text-[10px] font-mono text-[#FDBA74] truncate"
                    >
                      · Segmen #{captionEditorSeg.segment_id}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onExtractCaptionsToTimeline && (
                    <button
                      type="button"
                      onClick={onExtractCaptionsToTimeline}
                      disabled={isExtractingCaptions}
                      title={
                        hasVideoFootage
                          ? 'Ekstrak otomatis naskah & caption dari footage ke semua segmen tanpa mengubah B-Roll atau durasi'
                          : 'Unggah video/audio di panel Media terlebih dahulu untuk mengekstrak caption'
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#38BDF8]/45 bg-[#38BDF8]/10 hover:bg-[#0284C7] disabled:opacity-50 text-[10px] font-semibold text-[#7DD3FC] hover:text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isExtractingCaptions ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      ) : (
                        <Captions className="w-2.5 h-2.5" />
                      )}
                      {isExtractingCaptions ? 'Mengekstrak...' : 'Extract Caption'}
                    </button>
                  )}
                  {hasDetachedCaptions && onAlignAllCaptions && (
                    <button
                      type="button"
                      onClick={onAlignAllCaptions}
                      title="Sejajarkan kembali semua caption yang tergeser agar tepat berada di bawah segmen aslinya"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#EA580C]/45 bg-[#EA580C]/10 hover:bg-[#EA580C] text-[10px] font-medium text-[#FDBA74] hover:text-white transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Sejajarkan Semua
                    </button>
                  )}
                  {captionEditorSeg.caption.timing && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                          ...seg,
                          caption: { ...seg.caption, timing: undefined },
                        }))
                      }
                      title="Kembalikan posisi & durasi Caption ini tepat ke segmen aslinya"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[#FDBA74] hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Penuh
                    </button>
                  )}
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      countWords(captionEditorSeg.caption.text) > 4
                        ? 'text-[#EF4444]'
                        : 'text-[#94A3B8]'
                    }`}
                  >
                    {countWords(captionEditorSeg.caption.text)}/4 kata
                  </span>
                </div>
              </div>

              <div
                className={
                  isDetailPane
                    ? 'grid grid-cols-1 @md:grid-cols-2 @xl:grid-cols-3 gap-3'
                    : 'space-y-3'
                }
              >
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Teks Layar</label>
                  <input
                    type="text"
                    value={captionEditorSeg.caption.text}
                    onChange={(e) =>
                      onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                        ...seg,
                        caption: { ...seg.caption, text: e.target.value },
                      }))
                    }
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] text-[#94A3B8]">Kata Sorotan</label>
                    <span className="text-[10px] text-[#64748B]">Bisa &gt;1 kata / pisah koma</span>
                  </div>
                  <input
                    type="text"
                    value={captionEditorSeg.caption.highlight_word}
                    placeholder="contoh: POIN PENTING atau kata1, kata2"
                    title="Mendukung satu kata, beberapa kata/frasa, atau dipisahkan koma (misal: POIN, INI)"
                    onChange={(e) =>
                      onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                        ...seg,
                        caption: { ...seg.caption, highlight_word: e.target.value },
                      }))
                    }
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white placeholder:text-[#475569] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div
                  className={
                    isDetailPane ? 'grid grid-cols-2 gap-2 @xl:contents' : 'grid grid-cols-2 gap-2'
                  }
                >
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Animasi</label>
                    <select
                      value={captionEditorSeg.caption.animation}
                      onChange={(e) =>
                        onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                          ...seg,
                          caption: { ...seg.caption, animation: e.target.value as CaptionAnimation },
                        }))
                      }
                      className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {CAPTION_ANIMATIONS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Posisi</label>
                    <select
                      value={captionEditorSeg.caption.position}
                      onChange={(e) =>
                        onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                          ...seg,
                          caption: { ...seg.caption, position: e.target.value as CaptionPosition },
                        }))
                      }
                      className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {CAPTION_POSITIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div
                  className={
                    isDetailPane ? 'grid grid-cols-2 gap-2 @xl:contents' : 'grid grid-cols-2 gap-2'
                  }
                >
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Gaya Latar</label>
                    <select
                      value={captionEditorSeg.caption.box_style || 'none'}
                      onChange={(e) =>
                        onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                          ...seg,
                          caption: { ...seg.caption, box_style: e.target.value as CaptionBoxStyle },
                        }))
                      }
                      className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {CAPTION_BOX_STYLES.map((b) => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                      <span>Ukuran</span>
                      <span className="font-mono tabular-nums text-white">
                        {(captionEditorSeg.caption.font_scale ?? DEFAULT_CAPTION_FONT_SCALE).toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={DEFAULT_CAPTION_FONT_SCALE}
                      max={1.45}
                      step={0.05}
                      value={captionEditorSeg.caption.font_scale ?? DEFAULT_CAPTION_FONT_SCALE}
                      onChange={(e) =>
                        onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                          ...seg,
                          caption: { ...seg.caption, font_scale: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-[#EA580C] cursor-pointer mt-1.5"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Gaya Huruf</label>
                    <select
                      aria-label="Gaya huruf caption"
                      value={captionEditorSeg.caption.text_case || 'original'}
                      onChange={(e) =>
                        onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                          ...seg,
                          caption: {
                            ...seg.caption,
                            text_case: e.target.value as CaptionTextCase,
                          },
                        }))
                      }
                      className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {CAPTION_TEXT_CASE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Suara Narator AI (TTS) — Multi-Provider (Gemini / Edge Neural / ElevenLabs) */}
              {(onGenerateNarratorSegment || onGenerateNarratorAll) && (() => {
                const providerVoices = getVoicesForProvider(narratorProvider);
                const resolvedVoice = resolveVoiceForProvider(narratorProvider, narratorVoiceId);
                const activeProviderMeta =
                  NARRATOR_PROVIDERS.find((p) => p.id === narratorProvider) ?? NARRATOR_PROVIDERS[0];
                const elevenReady = narratorProviderStatus?.elevenlabs;
                const geminiReady = narratorProviderStatus?.gemini;
                const segClip = narratorClips?.[captionEditorSeg.segment_id];
                return (
                <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Mic className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Suara Narator AI (TTS)</span>
                    </div>
                    {segClip && (
                      <span className="px-1.5 py-0.5 rounded border border-[#166534] bg-[#0B2416] text-[10px] font-mono text-[#86EFAC]">
                        Siap ({segClip.provider === 'edge' ? 'Edge' : segClip.provider === 'elevenlabs' ? '11L' : 'Gemini'}) · {segClip.durationSec.toFixed(1)}s
                      </span>
                    )}
                  </div>

                  {/* Provider Switcher */}
                  <div className="space-y-1">
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md border border-[#1F2735] bg-[#11161F]">
                      {NARRATOR_PROVIDERS.map((prov) => {
                        const active = narratorProvider === prov.id;
                        const statusReady =
                          prov.id === 'edge'
                            ? true
                            : prov.id === 'elevenlabs'
                            ? elevenReady
                            : geminiReady;
                        return (
                          <button
                            key={prov.id}
                            type="button"
                            disabled={isGeneratingNarrator}
                            onClick={() => onNarratorProviderChange?.(prov.id)}
                            title={prov.description}
                            className={`flex flex-col items-center justify-center rounded px-1.5 py-1 text-[10px] leading-tight transition-colors cursor-pointer disabled:opacity-50 ${
                              active
                                ? 'bg-[#1D2534] text-white border border-[#38BDF8]/50 font-semibold'
                                : 'text-[#94A3B8] hover:text-white border border-transparent'
                            }`}
                          >
                            <span className="truncate max-w-full">{prov.shortLabel}</span>
                            <span
                              className={`text-[9px] font-normal ${
                                prov.id === 'edge'
                                  ? 'text-[#86EFAC]'
                                  : statusReady === false
                                  ? 'text-[#FCD34D]'
                                  : 'text-[#64748B]'
                              }`}
                            >
                              {prov.id === 'edge'
                                ? 'Gratis'
                                : statusReady === false
                                ? 'Perlu Key'
                                : statusReady === true
                                ? 'Siap'
                                : prov.badge}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-[#64748B] leading-snug">
                      {activeProviderMeta.description}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 @md:grid-cols-[1fr_auto] gap-2 items-end">
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">
                        {narratorProvider === 'edge'
                          ? 'Suara Edge Neural (Indonesia)'
                          : narratorProvider === 'elevenlabs'
                          ? 'Voice ElevenLabs (Multilingual)'
                          : 'Persona Suara Narator'}
                      </label>
                      <select
                        aria-label="Persona suara narator AI"
                        value={resolvedVoice}
                        disabled={isGeneratingNarrator}
                        onChange={(e) => onNarratorVoiceChange?.(e.target.value as NarratorVoiceId)}
                        className="w-full rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#38BDF8] disabled:opacity-50"
                      >
                        {providerVoices.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} ({v.hint})
                          </option>
                        ))}
                      </select>
                    </div>
                    {onGenerateNarratorSegment && (
                      <button
                        type="button"
                        disabled={isGeneratingNarrator || !captionEditorSeg.caption.text.trim()}
                        onClick={() => onGenerateNarratorSegment(captionEditorSeg.segment_id)}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#38BDF8]/50 bg-[#38BDF8]/10 hover:bg-[#0284C7] disabled:opacity-45 text-[11px] font-medium text-[#7DD3FC] hover:text-white transition-colors cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                      >
                        {isGeneratingNarrator ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        Bacakan Segmen Ini (Narator AI)
                      </button>
                    )}
                  </div>

                  {/* Edge Neural TTS Speed & Pitch controls */}
                  {narratorProvider === 'edge' && (
                    <div className="grid grid-cols-2 gap-3 pt-1.5 border-t border-[#1F2735]/80">
                      <div>
                        <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-0.5">
                          <span>Kecepatan</span>
                          <span className="font-mono text-white">
                            {narratorRatePercent >= 0 ? `+${narratorRatePercent}%` : `${narratorRatePercent}%`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-30}
                          max={40}
                          step={5}
                          value={narratorRatePercent}
                          disabled={isGeneratingNarrator}
                          onChange={(e) => onNarratorRateChange?.(Number(e.target.value))}
                          className="w-full accent-[#38BDF8] cursor-pointer"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-0.5">
                          <span>Pitch Nada</span>
                          <span className="font-mono text-white">
                            {narratorPitchPercent >= 0 ? `+${narratorPitchPercent}%` : `${narratorPitchPercent}%`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-15}
                          max={15}
                          step={1}
                          value={narratorPitchPercent}
                          disabled={isGeneratingNarrator}
                          onChange={(e) => onNarratorPitchChange?.(Number(e.target.value))}
                          className="w-full accent-[#38BDF8] cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  {/* ElevenLabs optional Custom Voice ID & setup status note */}
                  {narratorProvider === 'elevenlabs' && (
                    <div className="space-y-1.5 pt-1.5 border-t border-[#1F2735]/80">
                      <div>
                        <label className="block text-[10px] text-[#94A3B8] mb-0.5">
                          Custom Voice ID ElevenLabs (opsional — kosongkan untuk pakai suara pilihan)
                        </label>
                        <input
                          type="text"
                          value={narratorCustomVoiceId}
                          disabled={isGeneratingNarrator}
                          onChange={(e) => onNarratorCustomVoiceIdChange?.(e.target.value)}
                          placeholder="Contoh: 21m00Tcm4TlvDq8ikWAM"
                          className="w-full rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-1 text-[11px] font-mono text-white placeholder-[#475569] focus:outline-none focus:border-[#38BDF8]"
                        />
                      </div>
                      {elevenReady === false && (
                        <p className="text-[10px] text-[#FCD34D] bg-[#451A03]/40 border border-[#78350F] rounded px-2 py-1 leading-snug">
                          Tambahkan <span className="font-mono">ELEVENLABS_API_KEY</span> di Environment Variables server/Vercel untuk mengaktifkan ElevenLabs.
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      className={`inline-flex items-center gap-1.5 text-[11px] ${
                        audioLock ? 'text-[#64748B]' : 'text-[#CBD5E1] cursor-pointer'
                      }`}
                      title={
                        audioLock
                          ? 'Kunci Audio aktif — matikan Kunci Audio di Studio untuk menyelaraskan durasi segmen otomatis'
                          : 'Sesuaikan durasi segmen dengan panjang audio suara narator (Undo tersedia)'
                      }
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(syncDurationToNarrator) && !audioLock}
                        disabled={audioLock || isGeneratingNarrator}
                        onChange={(e) => onSyncDurationToNarratorChange?.(e.target.checked)}
                        className="accent-[#38BDF8] cursor-pointer disabled:cursor-not-allowed"
                      />
                      <span>
                        Selaraskan durasi segmen dengan durasi suara narator
                        {audioLock ? ' (Kunci Audio aktif)' : ''}
                      </span>
                    </label>

                    {onGenerateNarratorAll && (
                      <button
                        type="button"
                        disabled={isGeneratingNarrator || plan.segments.length === 0}
                        onClick={onGenerateNarratorAll}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap disabled:cursor-not-allowed"
                      >
                        {isGeneratingNarrator ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>{narratorProgress || 'Membuat Narator...'}</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Generate Narator Semua Segmen (1-Klik)</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {narratorError && (
                    <p className="text-[11px] text-[#FCA5A5] bg-[#450A0A]/50 border border-[#7F1D1D] rounded px-2.5 py-1.5">
                      {narratorError}
                    </p>
                  )}
                </div>
                );
              })()}

              {/* 1-Click Style Profile Theme Packs (Global Style + Caption + B-Roll Theme) */}
              {onApplyThemePack && (
                <div className="space-y-1.5 pt-2 border-t border-[#1F2735]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#CBD5E1]">
                      1-Click Style Preset (Theme Pack)
                    </span>
                    <span className="text-[10px] font-mono text-[#38BDF8]">
                      Terapkan Global
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {STYLE_THEME_PACKS.map((pack) => {
                      const active =
                        plan.style_profile?.theme_pack === pack.id ||
                        plan.selected_style === pack.id;
                      return (
                        <button
                          key={pack.id}
                          type="button"
                          onClick={() => onApplyThemePack(pack.id)}
                          title={pack.tagline}
                          className={`flex items-center gap-1.5 px-2 py-1.5 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-[#38BDF8] bg-[#38BDF8]/15 text-white'
                              : 'border-[#242E3F] bg-[#0B0E14] text-[#CBD5E1] hover:border-[#475569]'
                          }`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                            style={{ backgroundColor: pack.style_profile.highlight_color }}
                          />
                          <span className="truncate">{pack.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Caption Color Palettes + Custom Text/Highlight Colors */}
              <div className="space-y-2 pt-2 border-t border-[#1F2735]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[#94A3B8]">Variasi Warna Caption</span>
                  <div className="flex items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-[10px] text-[#94A3B8] cursor-pointer">
                      <span>Teks</span>
                      <input
                        type="color"
                        value={
                          captionEditorSeg.caption.text_color ||
                          plan.style_profile?.primary_color ||
                          '#FFFFFF'
                        }
                        onChange={(e) =>
                          onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                            ...seg,
                            caption: { ...seg.caption, text_color: e.target.value },
                          }))
                        }
                        className="w-5 h-5 rounded border border-[#242E3F] bg-transparent cursor-pointer"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[10px] text-[#94A3B8] cursor-pointer">
                      <span>Sorot</span>
                      <input
                        type="color"
                        value={
                          captionEditorSeg.caption.highlight_color ||
                          plan.style_profile?.highlight_color ||
                          '#FACC15'
                        }
                        onChange={(e) =>
                          onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                            ...seg,
                            caption: { ...seg.caption, highlight_color: e.target.value },
                          }))
                        }
                        className="w-5 h-5 rounded border border-[#242E3F] bg-transparent cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {CAPTION_COLOR_PALETTES.map((pal) => {
                    const currentText = (
                      captionEditorSeg.caption.text_color ||
                      plan.style_profile?.primary_color ||
                      '#FFFFFF'
                    ).toLowerCase();
                    const currentHl = (
                      captionEditorSeg.caption.highlight_color ||
                      plan.style_profile?.highlight_color ||
                      '#FACC15'
                    ).toLowerCase();
                    const active =
                      currentText === pal.textColor.toLowerCase() &&
                      currentHl === pal.highlightColor.toLowerCase();
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        onClick={() =>
                          onUpdateSegment(captionEditorSeg.segment_id, (seg) => ({
                            ...seg,
                            caption: {
                              ...seg.caption,
                              text_color: pal.textColor,
                              highlight_color: pal.highlightColor,
                            },
                          }))
                        }
                        title={`${pal.label} (${pal.textColor} / ${pal.highlightColor})`}
                        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-[#EA580C] bg-[#EA580C]/15 text-white'
                            : 'border-[#242E3F] bg-[#0B0E14] text-[#CBD5E1] hover:border-[#475569]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/20"
                          style={{ backgroundColor: pal.textColor }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/20 -ml-1"
                          style={{ backgroundColor: pal.highlightColor }}
                        />
                        <span>{pal.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 pt-2 border-t border-[#1F2735]">
                <button
                  type="button"
                  onClick={() => onApplyCaptionPositionToAll(captionEditorSeg.caption.position)}
                  className="text-left text-[11px] font-medium text-[#94A3B8] hover:text-[#EA580C] transition-colors cursor-pointer"
                >
                  Terapkan posisi ({captionEditorSeg.caption.position}) ke semua
                </button>
                {onApplyCaptionStyleToAll && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplyCaptionStyleToAll({
                        position: captionEditorSeg.caption.position,
                        box_style: captionEditorSeg.caption.box_style,
                        animation: captionEditorSeg.caption.animation,
                        font_scale: captionEditorSeg.caption.font_scale,
                        text_color: captionEditorSeg.caption.text_color,
                        highlight_color: captionEditorSeg.caption.highlight_color,
                      })
                    }
                    className="text-left text-[11px] font-medium text-[#FDBA74] hover:text-white transition-colors cursor-pointer"
                  >
                    Terapkan gaya penuh ke semua
                  </button>
                )}
              </div>
            </div>

            {/* Camera Motion & Transition Controls */}
            <div
              className={`space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-3.5 ${
                isDetailPane && detailSubTab !== 'motion' ? 'hidden' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Motion &amp; Transisi</span>
                {selectedSegment.camera_motion.timing && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        camera_motion: { ...seg.camera_motion, timing: undefined },
                      }))
                    }
                    title="Kembalikan durasi Motion ke penuh segmen"
                    className="inline-flex items-center gap-1 text-[10px] font-mono text-[#38BDF8] hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    Penuh
                  </button>
                )}
              </div>
              <div
                className={
                  isDetailPane
                    ? 'grid grid-cols-1 @md:grid-cols-3 gap-3 items-start'
                    : 'space-y-3'
                }
              >
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Gerakan Kamera</label>
                  <select
                    value={selectedSegment.camera_motion.type}
                    onChange={(e) =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        camera_motion: {
                          ...seg.camera_motion,
                          type: e.target.value as CameraMotionType,
                        },
                      }))
                    }
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {CAMERA_MOTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Transisi Masuk</label>
                  <select
                    value={selectedSegment.transition || 'none'}
                    onChange={(e) => {
                      const nextTr = e.target.value as TransitionType;
                      const suggestion = autoSyncSfx ? getAutoSyncSfxForTransition(nextTr) : null;
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        transition: nextTr,
                        ...(suggestion
                          ? {
                              sfx: {
                                ...seg.sfx,
                                type: suggestion.sfxType,
                                sync_point: suggestion.syncPoint,
                              },
                            }
                          : {}),
                      }));
                      if (suggestion && suggestion.sfxType !== 'none') {
                        playSfxCue(
                          suggestion.sfxType,
                          selectedSegment.sfx.volume_db,
                          audioMix.sfxVolume
                        );
                      }
                    }}
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {TRANSITIONS.map((tr) => (
                      <option key={tr.value} value={tr.value}>
                        {tr.label}
                      </option>
                    ))}
                  </select>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-[10px] text-[#CBD5E1] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoSyncSfx}
                        onChange={(e) => setAutoSyncSfx(e.target.checked)}
                        className="accent-[#EA580C] rounded cursor-pointer"
                      />
                      <span>Auto-Sync SFX</span>
                    </label>
                    <span className="text-[10px] font-mono text-[#FBBF24] truncate">
                      {getAutoSyncSfxForTransition(selectedSegment.transition || 'none').label}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Intensitas Motion</span>
                    <span className="font-mono tabular-nums text-white">
                      {selectedSegment.camera_motion.intensity.toFixed(1)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.1}
                    value={selectedSegment.camera_motion.intensity}
                    onChange={(e) =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        camera_motion: {
                          ...seg.camera_motion,
                          intensity: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full accent-[#EA580C] cursor-pointer mt-2"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1F2735]">
                <p className="text-[11px] text-[#94A3B8] leading-snug">
                  {selectedSegment.camera_motion.trigger_reason}
                </p>
                {onApplyTransitionToAll && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplyTransitionToAll(selectedSegment.transition || 'none', autoSyncSfx)
                    }
                    className="text-left text-[11px] font-medium text-[#94A3B8] hover:text-[#EA580C] transition-colors cursor-pointer shrink-0"
                  >
                    Terapkan transisi ({selectedSegment.transition || 'none'}
                    {autoSyncSfx ? ' + SFX' : ''}) ke semua segmen
                  </button>
                )}
              </div>
            </div>

            {/* B-Roll & Motion Graphic Controls (Double-click for Quick Pop-up Editor) */}
            <div
              onDoubleClick={() => onOpenBrollModal(selectedSegment.segment_id)}
              title="Klik ganda untuk buka Pop-up Editor Teks & Overlay B-Roll"
              className={`space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-3.5 ${
                isDetailPane && detailSubTab !== 'broll' ? 'hidden' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-semibold text-white truncate">
                    B-Roll &amp; Motion Graphic
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenBrollModal(selectedSegment.segment_id)}
                    title="Buka pop-up editor teks B-Roll"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#EA580C] text-[10px] font-medium text-[#CBD5E1] hover:text-white transition-colors cursor-pointer shrink-0"
                  >
                    <Pencil className="w-2.5 h-2.5 text-[#EA580C]" />
                    Pop-up
                  </button>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {selectedSegment.b_roll.timing && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          b_roll: { ...seg.b_roll, timing: undefined },
                        }))
                      }
                      title="Kembalikan durasi B-Roll ke penuh segmen"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[#FACC15] hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Penuh
                    </button>
                  )}
                  <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedSegment.b_roll.needed}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          b_roll: {
                            ...seg.b_roll,
                            needed: e.target.checked,
                          },
                        }))
                      }
                      className="accent-[#EA580C] cursor-pointer"
                    />
                    Aktif
                  </label>
                </div>
              </div>

              {/* Switcher: Preset Motion vs Cari Stok (Pexels / Pixabay / Unsplash) */}
              <div
                onDoubleClick={(e) => e.stopPropagation()}
                className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1F2735]"
              >
                <button
                  type="button"
                  onClick={() => setBrollPanelTab('presets')}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    brollPanelTab === 'presets'
                      ? 'bg-[#1D2534] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5 text-[#EA580C]" />
                  Preset Motion
                </button>
                <button
                  type="button"
                  onClick={() => setBrollPanelTab('stock')}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    brollPanelTab === 'stock'
                      ? 'bg-[#1D2534] text-white'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Search className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Cari Stok (Pexels / Pixabay)
                </button>
              </div>

              {brollPanelTab === 'stock' ? (
                <div onDoubleClick={(e) => e.stopPropagation()} className="space-y-2.5">
                  <StockBRollSearchPanel
                    initialQuery={
                      selectedSegment.b_roll.stock_search_query_en ||
                      selectedSegment.caption.text ||
                      ''
                    }
                    defaultAspectMode={defaultAspectMode}
                    onQueryChange={(nextQuery) =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        b_roll: {
                          ...seg.b_roll,
                          stock_search_query_en: nextQuery,
                        },
                      }))
                    }
                    onAttachBrollFile={(file, usedQuery) => {
                      onAttachBroll(selectedSegment.segment_id, file);
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        b_roll: {
                          ...seg.b_roll,
                          needed: true,
                          stock_search_query_en: usedQuery,
                        },
                      }));
                    }}
                  />
                </div>
              ) : (
                <>
              {/* Dropdown Template Motion Graphic di Inspektor Segmen */}
              <div className="rounded-md border border-[#1F2735] bg-[#0B0E14] p-2.5 space-y-1.5">
                <label className="block text-[10px] font-medium text-[#94A3B8]">
                  Template B-Roll / Motion Graphic
                </label>
                <select
                  value={selectedSegment.b_roll.motion_graphic?.template || 'none'}
                  onChange={(e) => {
                    const nextTpl = e.target.value as MotionGraphicTemplate;
                    const matchedPreset = BROLL_PRESET_CARDS.find((p) => p.template === nextTpl);
                    if (matchedPreset) {
                      handleSelectBrollPreset(matchedPreset);
                    } else {
                      onUpdateSegment(
                        selectedSegment.segment_id,
                        (seg) => ({
                          ...seg,
                          b_roll: {
                            ...seg.b_roll,
                            needed: nextTpl !== 'none' ? true : seg.b_roll.needed,
                            motion_graphic: {
                              ...ensureMotionGraphic(seg),
                              template: nextTpl,
                            },
                          },
                        }),
                        true
                      );
                    }
                  }}
                  className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                >
                  {MOTION_GRAPHIC_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Visual Preview Preset Gallery (Drag to Timeline or Click +) */}
              <BRollPresetGallery
                activeTemplate={selectedSegment.b_roll.motion_graphic?.template || 'none'}
                isBrollNeeded={selectedSegment.b_roll.needed}
                accentColor={plan.style_profile?.highlight_color}
                styleProfile={plan.style_profile}
                onSelectPreset={handleSelectBrollPreset}
              />

              <div
                className={
                  isDetailPane
                    ? 'grid grid-cols-1 @lg:grid-cols-2 gap-3.5 items-start pt-1 border-t border-[#1F2735]'
                    : 'space-y-3 pt-1 border-t border-[#1F2735]'
                }
              >
                <div className="space-y-3">
                  {/* B-Roll Display Mode: Layar Penuh vs Overlay Mengambang */}
                  {selectedSegment.b_roll.needed && (() => {
                    const overlay = ensureOverlayConfig(selectedSegment);
                    const updateOverlay = (patch: Partial<BRollOverlayConfig>) =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        b_roll: {
                          ...seg.b_roll,
                          overlay: {
                            ...ensureOverlayConfig(seg),
                            ...patch,
                          },
                        },
                      }));
                    return (
                      <div className="space-y-2 rounded-md border border-[#1F2735] bg-[#0B0E14] p-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-medium text-[#94A3B8]">
                            Mode Tampilan
                          </span>
                          <div className="flex items-center p-0.5 rounded bg-[#11161F] border border-[#242E3F]">
                            <button
                              type="button"
                              onClick={() => updateOverlay({ mode: 'fullscreen' })}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                                overlay.mode === 'fullscreen'
                                  ? 'bg-[#1D2534] text-white'
                                  : 'text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              <Maximize2 className="w-2.5 h-2.5" />
                              Penuh
                            </button>
                            <button
                              type="button"
                              onClick={() => updateOverlay({ mode: 'overlay' })}
                              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                                overlay.mode === 'overlay'
                                  ? 'bg-[#EA580C] text-white'
                                  : 'text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              <PictureInPicture2 className="w-2.5 h-2.5" />
                              Overlay
                            </button>
                          </div>
                        </div>

                        {onApplyBrollModeToAll && (
                          <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-[#1F2735]">
                            <button
                              type="button"
                              onClick={() => onApplyBrollModeToAll('overlay')}
                              className="text-[10px] font-medium text-[#94A3B8] hover:text-[#EA580C] transition-colors cursor-pointer"
                            >
                              Semua B-Roll: Overlay
                            </button>
                            <span className="text-[#334155]" aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => onApplyBrollModeToAll('fullscreen')}
                              className="text-[10px] font-medium text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
                            >
                              Semua B-Roll: Penuh
                            </button>
                          </div>
                        )}

                        {overlay.mode === 'overlay' && (
                          <div className="space-y-2 pt-1.5 border-t border-[#1F2735]">
                            <div>
                              <label className="block text-[10px] text-[#94A3B8] mb-1">
                                Posisi Overlay
                              </label>
                              <select
                                value={overlay.position}
                                onChange={(e) =>
                                  updateOverlay({
                                    position: e.target.value as BRollOverlayPosition,
                                  })
                                }
                                className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                              >
                                {OVERLAY_POSITIONS.map((p) => (
                                  <option key={p.value} value={p.value}>
                                    {p.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-0.5">
                                  <span>Ukuran</span>
                                  <span className="font-mono tabular-nums text-white">
                                    {Math.round(overlay.scale * 100)}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0.35}
                                  max={0.88}
                                  step={0.02}
                                  value={overlay.scale}
                                  onChange={(e) => updateOverlay({ scale: Number(e.target.value) })}
                                  className="w-full accent-[#EA580C] cursor-pointer"
                                />
                              </div>
                              <div>
                                <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-0.5">
                                  <span>Opasitas</span>
                                  <span className="font-mono tabular-nums text-white">
                                    {Math.round(overlay.opacity * 100)}%
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0.25}
                                  max={1}
                                  step={0.05}
                                  value={overlay.opacity}
                                  onChange={(e) => updateOverlay({ opacity: Number(e.target.value) })}
                                  className="w-full accent-[#38BDF8] cursor-pointer"
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] text-[#94A3B8]">
                        Kata Kunci Video Stok (Inggris)
                      </label>
                      <button
                        type="button"
                        onClick={() => setBrollPanelTab('stock')}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-[#38BDF8] hover:text-white transition-colors cursor-pointer"
                      >
                        <Search className="w-2.5 h-2.5" />
                        Cari Stok
                      </button>
                    </div>
                    <input
                      type="text"
                      disabled={!selectedSegment.b_roll.needed}
                      value={selectedSegment.b_roll.stock_search_query_en}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          b_roll: {
                            ...seg.b_roll,
                            stock_search_query_en: e.target.value,
                          },
                        }))
                      }
                      placeholder="Contoh: close up smartphone screen night"
                      className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white disabled:opacity-45 focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Sisipkan Klip B-Roll (Opsional untuk Render)
                    </label>
                    <input
                      ref={brollInputRef}
                      type="file"
                      accept="video/*,image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        if (file) {
                          onAttachBroll(selectedSegment.segment_id, file);
                          if (!selectedSegment.b_roll.needed) {
                            onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                              ...seg,
                              b_roll: { ...seg.b_roll, needed: true },
                            }));
                          }
                        }
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    {selectedBrollAsset ? (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-[#166534] bg-[#0B2416] text-xs text-[#86EFAC]">
                        <span className="truncate font-mono text-[11px]">
                          {selectedBrollAsset.file.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAttachBroll(selectedSegment.segment_id, null)}
                          aria-label="Hapus klip B-Roll"
                          className="text-[#86EFAC] hover:text-white cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!selectedSegment.b_roll.needed}
                        onClick={() => brollInputRef.current?.click()}
                        className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md border border-dashed border-[#2A3548] hover:border-[#475569] disabled:opacity-40 bg-[#0B0E14] text-xs text-[#CBD5E1] transition-colors cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        Unggah Video / Foto B-Roll
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 rounded-md border border-[#1F2735] bg-[#0B0E14] px-2.5 py-2">
                    <span className="text-[11px] text-[#94A3B8]">
                      Klik ganda blok B-Roll di Timeline untuk editor, Loop &amp; Prompt Flow/Gemini
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenBrollModal(selectedSegment.segment_id)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#EA580C] hover:bg-[#F97316] text-[10px] font-semibold text-white shrink-0 cursor-pointer"
                    >
                      <Play className="w-2.5 h-2.5" />
                      Preview &amp; Prompt AI
                    </button>
                  </div>

              {/* Contextual Motion Graphic Fields */}
              {selectedSegment.b_roll.needed &&
                selectedSegment.b_roll.motion_graphic &&
                selectedSegment.b_roll.motion_graphic.template !== 'none' && (() => {
                  const mg = selectedSegment.b_roll.motion_graphic;
                  const tpl = mg.template;
                  const isThreeStep =
                    tpl === 'checklist_steps' ||
                    tpl === 'roadmap_timeline' ||
                    tpl === 'photo_collage';
                  const isChat = tpl === 'chat_popup' || tpl === 'chat_bubble_exchange';
                  const isSearch = tpl === 'search_bar';
                  const isCollage = tpl === 'photo_collage';
                  const isComparison = tpl === 'comparison_card' || tpl === 'split_pros_cons';
                  const hasHighlightInput =
                    tpl === 'headline_highlight' ||
                    tpl === 'news_article_clip' ||
                    tpl === 'social_proof_card' ||
                    tpl === 'notification_pop' ||
                    tpl === 'browser_frame_scroll' ||
                    tpl === 'donut_progress_metric' ||
                    tpl === 'definition_card' ||
                    tpl === 'step_progress_bar' ||
                    tpl === 'kinetic_quote' ||
                    isSearch;
                  const hasMetricInput =
                    tpl === 'trend_chart' ||
                    tpl === 'big_stat' ||
                    tpl === 'social_proof_card' ||
                    tpl === 'dashboard_mockup' ||
                    tpl === 'news_article_clip' ||
                    tpl === 'notification_pop' ||
                    tpl === 'browser_frame_scroll' ||
                    tpl === 'donut_progress_metric' ||
                    tpl === 'definition_card' ||
                    tpl === 'step_progress_bar' ||
                    isSearch;
                  const hasChartDirInput = tpl === 'trend_chart' || tpl === 'dashboard_mockup';

                  const kickerLabel =
                    tpl === 'social_proof_card'
                      ? 'Handle / Akun'
                      : tpl === 'dashboard_mockup' || tpl === 'browser_frame_scroll' || isSearch
                      ? 'Domain / URL / Sumber'
                      : tpl === 'news_article_clip'
                      ? 'Nama Media'
                      : tpl === 'notification_pop'
                      ? 'Nama Aplikasi / Pengirim'
                      : tpl === 'definition_card'
                      ? 'Kategori / Jenis Kata'
                      : isChat
                      ? 'Nama Kontak Chat'
                      : isCollage
                      ? 'Label Arsip'
                      : 'Kicker';
                  const titleLabel =
                    tpl === 'social_proof_card'
                      ? 'Isi Postingan'
                      : tpl === 'kinetic_quote'
                      ? 'Kalimat Kutipan'
                      : tpl === 'definition_card'
                      ? 'Kata / Istilah Utama'
                      : tpl === 'step_progress_bar'
                      ? 'Judul Langkah Aktif'
                      : isSearch
                      ? 'Kata Kunci Pencarian'
                      : isChat
                      ? 'Topik / Balasan Penutup'
                      : 'Judul Kartu';

                  const updateMg = (patch: Partial<BRollMotionGraphic>) =>
                    onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                      ...seg,
                      b_roll: {
                        ...seg.b_roll,
                        motion_graphic: {
                          ...ensureMotionGraphic(seg),
                          ...patch,
                        },
                      },
                    }));

                  return (
                    <div className="space-y-2 pt-2 border-t border-[#1F2735]">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-[#94A3B8] mb-1">
                            {kickerLabel}
                          </label>
                          <input
                            type="text"
                            value={mg.kicker}
                            onChange={(e) => updateMg({ kicker: e.target.value })}
                            placeholder={
                              tpl === 'social_proof_card'
                                ? '@creator.id'
                                : tpl === 'dashboard_mockup'
                                ? 'analytics.app'
                                : isSearch
                                ? 'google.com/search'
                                : isChat
                                ? 'Klien Bisnis'
                                : 'DATA PASAR'
                            }
                            className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-[#94A3B8] mb-1">
                            {titleLabel}
                          </label>
                          <input
                            type="text"
                            value={mg.title}
                            onChange={(e) => updateMg({ title: e.target.value })}
                            placeholder="Teks singkat..."
                            className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      </div>

                      {hasHighlightInput && (
                        <div>
                          <label className="block text-[10px] text-[#94A3B8] mb-1">
                            {tpl === 'kinetic_quote'
                              ? 'Frasa Blok Highlight'
                              : tpl === 'definition_card'
                              ? 'Arti / Definisi Singkat'
                              : tpl === 'notification_pop'
                              ? 'Isi Pesan Notifikasi'
                              : tpl === 'browser_frame_scroll'
                              ? 'Kutipan Callout Halaman'
                              : tpl === 'step_progress_bar'
                              ? 'Catatan Langkah Berikutnya'
                              : isSearch
                              ? 'Hasil Teratas / Jawaban'
                              : 'Teks Sorotan / Stabilo'}
                          </label>
                          <input
                            type="text"
                            value={mg.highlight_text}
                            onChange={(e) => updateMg({ highlight_text: e.target.value })}
                            placeholder="Frasa yang disorot..."
                            className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      )}

                      {hasMetricInput && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {tpl === 'social_proof_card'
                                ? 'Angka Viral'
                                : tpl === 'donut_progress_metric'
                                ? 'Persentase (mis. 84%)'
                                : tpl === 'step_progress_bar'
                                ? 'Posisi (mis. 2/4)'
                                : tpl === 'definition_card'
                                ? 'Cara Baca / Fonetik'
                                : tpl === 'news_article_clip'
                                ? 'Edisi / Tanggal'
                                : isSearch
                                ? 'Badge Jumlah Hasil'
                                : 'Angka / Metrik'}
                            </label>
                            <input
                              type="text"
                              value={mg.metric_value}
                              onChange={(e) => updateMg({ metric_value: e.target.value })}
                              placeholder={
                                tpl === 'donut_progress_metric'
                                  ? '84%'
                                  : tpl === 'step_progress_bar'
                                  ? '2/4'
                                  : tpl === 'definition_card'
                                  ? '/re·ten·si/'
                                  : isSearch
                                  ? '1.4M hasil'
                                  : '+240% / 24.8K'
                              }
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {isSearch ? 'Cuplikan Deskripsi' : 'Keterangan Metrik'}
                            </label>
                            <input
                              type="text"
                              value={mg.metric_label}
                              onChange={(e) => updateMg({ metric_label: e.target.value })}
                              placeholder="Dalam 6 bulan"
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                        </div>
                      )}

                      {hasChartDirInput && (
                        <div>
                          <label className="block text-[10px] text-[#94A3B8] mb-1">Arah Grafik</label>
                          <select
                            value={mg.chart_direction}
                            onChange={(e) =>
                              updateMg({ chart_direction: e.target.value as ChartDirection })
                            }
                            className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                          >
                            {CHART_DIRECTIONS.map((d) => (
                              <option key={d.value} value={d.value}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {isComparison && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {tpl === 'split_pros_cons'
                                ? 'Kolom Kontra / Mitos (|)'
                                : 'Sisi Kiri'}
                            </label>
                            <input
                              type="text"
                              value={mg.compare_left}
                              onChange={(e) => updateMg({ compare_left: e.target.value })}
                              placeholder={
                                tpl === 'split_pros_cons'
                                  ? 'Visual datar | Tanpa hook'
                                  : 'Umum / Lama'
                              }
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {tpl === 'split_pros_cons'
                                ? 'Kolom Pro / Fakta (|)'
                                : 'Sisi Kanan'}
                            </label>
                            <input
                              type="text"
                              value={mg.compare_right}
                              onChange={(e) => updateMg({ compare_right: e.target.value })}
                              placeholder={
                                tpl === 'split_pros_cons'
                                  ? 'Hook kuat | B-Roll dinamis'
                                  : 'Strategi / Baru'
                              }
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                        </div>
                      )}

                      {isChat && (
                        <div className="space-y-2">
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              Pesan Masuk (Balon Kiri)
                            </label>
                            <input
                              type="text"
                              value={mg.compare_left}
                              onChange={(e) => updateMg({ compare_left: e.target.value })}
                              placeholder="Pertanyaan klien..."
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              Balasan Utama (Balon Kanan · Sorot)
                            </label>
                            <input
                              type="text"
                              value={mg.highlight_text}
                              onChange={(e) => updateMg({ highlight_text: e.target.value })}
                              placeholder="Jawaban utama..."
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              Balasan Penutup (Opsional)
                            </label>
                            <input
                              type="text"
                              value={mg.compare_right}
                              onChange={(e) => updateMg({ compare_right: e.target.value })}
                              placeholder="Respons lanjutan..."
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                        </div>
                      )}

                      {isThreeStep && (
                        <div className="space-y-2">
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {tpl === 'roadmap_timeline'
                                ? 'Tahap 01'
                                : isCollage
                                ? 'Label Foto Kiri'
                                : 'Poin 1'}
                            </label>
                            <input
                              type="text"
                              value={mg.compare_left}
                              onChange={(e) => updateMg({ compare_left: e.target.value })}
                              placeholder="Langkah pertama..."
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {tpl === 'roadmap_timeline'
                                ? 'Tahap 02 (Sorotan)'
                                : isCollage
                                ? 'Label Foto Utama'
                                : 'Poin 2 (Sorotan)'}
                            </label>
                            <input
                              type="text"
                              value={mg.highlight_text}
                              onChange={(e) => updateMg({ highlight_text: e.target.value })}
                              placeholder="Langkah kedua..."
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {tpl === 'roadmap_timeline'
                                ? 'Tahap 03'
                                : isCollage
                                ? 'Label Foto Kanan'
                                : 'Poin 3'}
                            </label>
                            <input
                              type="text"
                              value={mg.compare_right}
                              onChange={(e) => updateMg({ compare_right: e.target.value })}
                              placeholder="Langkah ketiga..."
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          {isCollage && (
                            <div>
                              <label className="block text-[10px] text-[#94A3B8] mb-1">
                                Teks Stempel Bukti
                              </label>
                              <input
                                type="text"
                                value={mg.metric_value}
                                onChange={(e) => updateMg({ metric_value: e.target.value })}
                                placeholder="TERBUKTI"
                                className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs font-mono text-[#FCA5A5] focus:outline-none focus:border-[#EA580C]"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                  <p className="text-[11px] text-[#94A3B8] leading-snug">
                    {selectedSegment.b_roll.visual_note || 'Pertahankan sudut kamera pembicara utama.'}
                  </p>
                </div>
              </div>
                </>
              )}
            </div>

            {/* SFX Controls */}
            <div
              className={`space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-3.5 ${
                isDetailPane && detailSubTab !== 'sfx' ? 'hidden' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Sound Effect (SFX)</span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const suggestion = getAutoSyncSfxForTransition(
                        selectedSegment.transition || 'none'
                      );
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        sfx: {
                          ...seg.sfx,
                          type: suggestion.sfxType,
                          sync_point: suggestion.syncPoint,
                        },
                      }));
                      if (suggestion.sfxType !== 'none') {
                        playSfxCue(
                          suggestion.sfxType,
                          selectedSegment.sfx.volume_db,
                          audioMix.sfxVolume
                        );
                      }
                    }}
                    title={`Saran SFX untuk transisi ${selectedSegment.transition || 'none'}: ${getAutoSyncSfxForTransition(selectedSegment.transition || 'none').label}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#38BDF8] text-[10px] font-medium text-[#38BDF8] cursor-pointer"
                  >
                    Sync Transisi ({selectedSegment.transition || 'none'})
                  </button>
                  {selectedSegment.sfx.type !== 'none' && (
                    <button
                      type="button"
                      onClick={() =>
                        playSfxCue(
                          selectedSegment.sfx.type,
                          selectedSegment.sfx.volume_db,
                          audioMix.sfxVolume
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#F59E0B] text-[10px] font-medium text-[#F1F5F9] cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3 text-[#F59E0B]" />
                      Tes Suara
                    </button>
                  )}
                  {selectedSegment.sfx.timing && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          sfx: { ...seg.sfx, timing: undefined },
                        }))
                      }
                      title="Kembalikan timing SFX ke awal segmen"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[#FBBF24] hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Penuh
                    </button>
                  )}
                </div>
              </div>
              <div
                className={
                  isDetailPane ? 'grid grid-cols-1 @md:grid-cols-3 gap-3' : 'space-y-3'
                }
              >
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Efek Suara</label>
                  <select
                    value={selectedSegment.sfx.type}
                    onChange={(e) => {
                      const nextType = e.target.value as SfxType;
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        sfx: { ...seg.sfx, type: nextType },
                      }));
                      if (nextType !== 'none') {
                        playSfxCue(nextType, selectedSegment.sfx.volume_db, audioMix.sfxVolume);
                      }
                    }}
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {SFX_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className={isDetailPane ? 'grid grid-cols-2 gap-3 @md:contents' : 'grid grid-cols-2 gap-2'}>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Titik Sinkron</label>
                    <select
                      value={selectedSegment.sfx.sync_point}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          sfx: { ...seg.sfx, sync_point: e.target.value as SfxSyncPoint },
                        }))
                      }
                      className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {SFX_SYNC_POINTS.map((sp) => (
                        <option key={sp} value={sp}>
                          {sp}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Volume (dB)</label>
                    <input
                      type="number"
                      min={-24}
                      max={0}
                      value={selectedSegment.sfx.volume_db}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          sfx: { ...seg.sfx, volume_db: Number(e.target.value) },
                        }))
                      }
                      className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2 py-1.5 text-xs font-mono tabular-nums text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {onSaveUnifiedScript && (
        <UnifiedScriptModal
          open={unifiedScriptOpen}
          onClose={() => setUnifiedScriptOpen(false)}
          initialScript={buildMasterNarrationScript(plan)}
          hasMasterVo={hasMasterVo}
          masterVoDurationSec={masterVoClip?.durationSec}
          timingSource={masterVoClip?.timingSource}
          isGenerating={Boolean(isGeneratingNarrator)}
          onSave={onSaveUnifiedScript}
        />
      )}
    </div>
  );
}
