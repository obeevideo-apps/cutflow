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
} from 'lucide-react';
import {
  CAPTION_COLOR_PALETTES,
  COLOR_FILTER_PRESETS,
  DEFAULT_CAPTION_FONT_SCALE,
  DEFAULT_TRACK_VISIBILITY,
  type AudioMixConfig,
  type BRollMotionGraphic,
  type BRollOverlayConfig,
  type BRollOverlayPosition,
  type CameraMotionType,
  type CaptionAnimation,
  type CaptionBoxStyle,
  type CaptionPosition,
  type ChartDirection,
  type ColorFilterConfig,
  type ColorFilterPreset,
  type EditingPlan,
  type EditSegment,
  type SfxSyncPoint,
  type SfxType,
  type ToggleableTrackKey,
  type TrackTimingWindow,
  type TrackVisibilityMap,
  type TransitionType,
} from '../types/editor';
import {
  clampTrackTiming,
  countWords,
  formatTimecode,
  MIN_TRACK_ITEM_DURATION,
  normalizeTrackTiming,
} from '../utils/formatters';
import { playSfxCue } from '../utils/sfxEngine';
import { playbackBus } from '../utils/playbackBus';
import { hasActiveMotionGraphic } from '../utils/brollMotionGraphics';
import type { BRollAsset } from '../utils/videoRenderer';
import {
  CHART_DIRECTIONS,
  ensureMotionGraphic,
  ensureOverlayConfig,
  OVERLAY_POSITIONS,
} from './BRollEditModal';
import {
  BROLL_DRAG_MIME,
  BROLL_PRESET_CARDS,
  BRollPresetGallery,
  mergePresetWithSegment,
  type BRollPresetMeta,
} from './BRollPresetGallery';

export type TimelineTrackType = 'segment' | 'caption' | 'motion' | 'broll' | 'sfx';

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
  onApplyTransitionToAll?: (transition: TransitionType) => void;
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
  trackVisibility?: TrackVisibilityMap;
  onToggleTrackVisibility?: (track: ToggleableTrackKey) => void;
  onShowAllTracks?: () => void;
}

const CAMERA_MOTIONS: CameraMotionType[] = ['zoom_in', 'zoom_out', 'shake', 'glitch', 'static'];
const TRANSITIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'Potong Langsung (Cut)' },
  { value: 'crossfade', label: 'Crossfade Halus' },
  { value: 'whip_slide', label: 'Whip Slide' },
  { value: 'flash_white', label: 'Flash Putih' },
  { value: 'zoom_blur', label: 'Zoom Blur Burst' },
];
const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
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
  segment: 'Split Segmen',
  caption: 'Split Caption',
  motion: 'Split Motion',
  broll: 'Split B-Roll',
  sfx: 'Split SFX',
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
  trackVisibility,
  onToggleTrackVisibility,
  onShowAllTracks,
}: TimelineWorkbenchProps) {
  const vis = trackVisibility ?? DEFAULT_TRACK_VISIBILITY;
  const hiddenTrackCount = (Object.keys(vis) as ToggleableTrackKey[]).filter((k) => !vis[k]).length;
  const brollInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const tracksLaneRef = useRef<HTMLDivElement | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [internalShowExtras, setInternalShowExtras] = useState<boolean>(false);
  const [detailSubTab, setDetailSubTab] = useState<'caption' | 'motion' | 'broll' | 'sfx'>('caption');
  const [dragOverSegId, setDragOverSegId] = useState<number | null>(null);
  const showStudioExtras =
    typeof controlledExtras === 'boolean' ? controlledExtras : internalShowExtras;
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

  useEffect(() => {
    if (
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

  const totalDuration = Math.max(plan.total_duration_sec || 1, 1);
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

  // Smooth 60fps playhead needle via direct DOM update — zero React re-renders!
  useEffect(() => {
    return playbackBus.subscribe((t) => {
      if (!playheadRef.current) return;
      const pct = Math.min(100, Math.max(0, (t / totalDuration) * 100));
      playheadRef.current.style.left = `${pct}%`;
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
    const win = clampTrackTiming(seg.b_roll.timing, seg.duration);
    onActiveTrackChange('broll');
    onSelectSegment(seg.segment_id, seg.start_time + win.offset + 0.01);
  };

  const startSegmentEdgeDrag = (
    seg: EditSegment,
    edge: 'left' | 'right',
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onActiveTrackChange('segment');

    const laneEl = tracksLaneRef.current;
    const laneWidth = laneEl ? Math.max(240, laneEl.getBoundingClientRect().width) : 740;
    const startX = e.clientX;
    const initialDur = seg.duration;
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
      const rawNext = edge === 'right' ? initialDur + secDelta : initialDur - secDelta;
      const clamped = Number(Math.min(12, Math.max(0.5, rawNext)).toFixed(2));
      onResizeSegmentEdge(seg.segment_id, edge, clamped, false);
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
    track: Exclude<TimelineTrackType, 'segment'>,
    seg: EditSegment,
    mode: 'left' | 'right' | 'move',
    initialTiming: TrackTimingWindow | undefined,
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onActiveTrackChange(track);

    const laneEl = tracksLaneRef.current;
    const laneWidth = laneEl ? Math.max(240, laneEl.getBoundingClientRect().width) : 740;
    const startX = e.clientX;
    const initWin = clampTrackTiming(initialTiming, seg.duration);
    const totalDurSnapshot = totalDuration;
    let moved = false;

    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = mode === 'move' ? 'grabbing' : 'ew-resize';
    document.body.style.userSelect = 'none';

    const applyTiming = (nextTiming: TrackTimingWindow | undefined) => {
      onUpdateSegment(
        seg.segment_id,
        (s) => {
          const norm = normalizeTrackTiming(nextTiming, s.duration);
          switch (track) {
            case 'caption':
              return { ...s, caption: { ...s.caption, timing: norm } };
            case 'motion':
              return { ...s, camera_motion: { ...s.camera_motion, timing: norm } };
            case 'broll':
              return { ...s, b_roll: { ...s.b_roll, timing: norm } };
            case 'sfx':
              return { ...s, sfx: { ...s.sfx, timing: norm } };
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
      let nextOffset = initWin.offset;
      let nextDuration = initWin.duration;

      if (mode === 'left') {
        const maxOffset = Math.max(0, initWin.end - MIN_TRACK_ITEM_DURATION);
        nextOffset = Math.min(maxOffset, Math.max(0, initWin.offset + secDelta));
        nextDuration = Math.max(MIN_TRACK_ITEM_DURATION, initWin.end - nextOffset);
      } else if (mode === 'right') {
        const maxDur = Math.max(MIN_TRACK_ITEM_DURATION, seg.duration - initWin.offset);
        nextDuration = Math.min(maxDur, Math.max(MIN_TRACK_ITEM_DURATION, initWin.duration + secDelta));
      } else {
        const maxOffset = Math.max(0, seg.duration - initWin.duration);
        nextOffset = Math.min(maxOffset, Math.max(0, initWin.offset + secDelta));
      }

      applyTiming({
        offset_sec: Number(nextOffset.toFixed(2)),
        duration_sec: Number(nextDuration.toFixed(2)),
      });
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
              title={`Belah ${activeTrack === 'segment' ? 'segmen' : `klip ${activeTrack}`} tepat di posisi jarum waktu`}
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#EA580C]/60 bg-[#EA580C]/10 hover:bg-[#EA580C]/20 text-[11px] font-medium text-[#FDBA74] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Scissors className="w-3 h-3" />
              {TRACK_SPLIT_LABELS[activeTrack]}
            </button>
            {selectedSegment && onClearTrackItem && (() => {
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
            })()}
            <div className="flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] text-[11px] text-[#94A3B8]">
              <ZoomIn className="w-3 h-3 text-[#64748B]" />
              <select
                aria-label="Zoom timeline"
                value={timelineZoom}
                onChange={(e) => setTimelineZoom(Number(e.target.value))}
                className="bg-transparent text-[11px] font-mono text-white focus:outline-none cursor-pointer"
              >
                <option value={1} className="bg-[#11161F]">
                  1x
                </option>
                <option value={1.5} className="bg-[#11161F]">
                  1.5x
                </option>
                <option value={2} className="bg-[#11161F]">
                  2x
                </option>
                <option value={3} className="bg-[#11161F]">
                  3x
                </option>
              </select>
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
          </div>
        </div>

        <div className="overflow-auto flex-1 min-h-0 w-full px-3.5 sm:px-5 py-2">
          <div style={{ minWidth: `${Math.round(740 * timelineZoom)}px` }}>
          {/* Track Ruler + Playhead Container */}
          <div className="grid grid-cols-[118px_1fr] sm:grid-cols-[144px_1fr] gap-2 sm:gap-2.5 items-stretch">
            {/* Track Labels Column (sticky left so track names + CapCut eye toggles stay visible) */}
            <div className="sticky left-0 z-10 bg-[#0E131B] pr-1.5 flex flex-col gap-1 pt-5 text-[10px] sm:text-[11px] font-medium text-[#94A3B8]">
              {(
                [
                  { id: 'segment', label: 'Segmen (2–4s)', h: 'h-9', icon: Layers },
                  { id: 'caption', label: 'Captions', h: vis.caption ? 'h-8' : 'h-5', icon: TypeIcon },
                  { id: 'motion', label: 'Motion Camera', h: vis.motion ? 'h-7' : 'h-5', icon: Move },
                  { id: 'broll', label: 'B-Roll (EN)', h: vis.broll ? 'h-7' : 'h-5', icon: Film },
                  { id: 'sfx', label: 'SFX Cues', h: vis.sfx ? 'h-7' : 'h-5', icon: Volume2 },
                ] as const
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
                      title={`Fokus track ${tr.label} untuk Split & Trim`}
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
              <div
                className={`${
                  vis.bgm ? 'h-7' : 'h-5'
                } flex items-center justify-between gap-1 pl-2 pr-1 rounded-l transition-colors ${
                  vis.bgm ? 'text-[#94A3B8]' : 'text-[#64748B] bg-[#0B0E14]/70'
                }`}
              >
                <div className={`flex items-center gap-1.5 min-w-0 ${!vis.bgm ? 'opacity-55' : ''}`}>
                  <Music
                    className={`w-3.5 h-3.5 shrink-0 ${
                      vis.bgm ? 'text-[#64748B]' : 'text-[#475569]'
                    }`}
                  />
                  <span className="truncate">Musik Latar</span>
                </div>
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

            {/* Proportional Multi-Track Lanes */}
            <div ref={tracksLaneRef} className="relative">
              {/* Time Ruler */}
              <div className="sticky top-0 z-20 bg-[#0E131B] h-4 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#64748B] border-b border-[#1F2735] mb-1">
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
                  <span key={frac}>{formatTimecode(totalDuration * frac)}</span>
                ))}
              </div>

              {/* Playhead Line */}
              <div
                ref={playheadRef}
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#EA580C] z-20 will-change-transform"
                style={{ left: '0%' }}
              >
                <div className="w-2 h-2 -ml-[3.5px] rounded-xs bg-[#EA580C]" />
              </div>

              {/* Track 1: Segments (Draggable Start/End Edges) */}
              <div className="flex h-9 gap-1 mb-1">
                {plan.segments.map((seg, idx) => {
                  const widthPct = (seg.duration / totalDuration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'segment';
                  const isDropTarget = dragOverSegId === seg.segment_id;
                  return (
                    <div
                      key={`t1-${seg.segment_id}`}
                      onDragOver={(e) => handleDragOverBrollTarget(seg.segment_id, e)}
                      onDragLeave={() => {
                        if (dragOverSegId === seg.segment_id) setDragOverSegId(null);
                      }}
                      onDrop={(e) => handleDropBrollPreset(seg, e)}
                      onClick={() => {
                        if (performance.now() < suppressClickUntilRef.current) return;
                        onActiveTrackChange('segment');
                        onSelectSegment(seg.segment_id, seg.start_time + 0.01);
                      }}
                      style={{ width: `${widthPct}%` }}
                      className={`group relative h-full px-2 py-0.5 rounded border text-left overflow-hidden transition-colors cursor-pointer select-none ${
                        isDropTarget
                          ? 'ring-2 ring-[#EA580C] border-[#EA580C] bg-[#EA580C]/25'
                          : isFocused
                          ? 'border-[#EA580C] bg-[#EA580C]/20'
                          : isSelected
                          ? 'border-[#EA580C]/70 bg-[#EA580C]/10'
                          : 'border-[#242E3F] bg-[#141A24] hover:border-[#3B4A63]'
                      }`}
                    >
                      {idx > 0 && (
                        <div
                          onPointerDown={(e) => startSegmentEdgeDrag(seg, 'left', e)}
                          title="Geser batas awal segmen"
                          className="absolute inset-y-0 left-0 w-2 cursor-ew-resize hover:bg-[#EA580C]/70 active:bg-[#EA580C] z-10 transition-colors"
                        />
                      )}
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

              {/* Track 2: Captions (Draggable Start/End/Slip Trim) */}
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
              <div className="flex h-8 gap-1 mb-1">
                {plan.segments.map((seg) => {
                  const segWidthPct = (seg.duration / totalDuration) * 100;
                  const win = clampTrackTiming(seg.caption.timing, seg.duration);
                  const leftPct = (win.offset / seg.duration) * 100;
                  const itemWidthPct = (win.duration / seg.duration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'caption';
                  const hasCaptionText = seg.caption.text.trim().length > 0;

                  if (!hasCaptionText) {
                    return (
                      <button
                        key={`t2-${seg.segment_id}`}
                        type="button"
                        onClick={() => {
                          onActiveTrackChange('caption');
                          onSelectSegment(seg.segment_id, seg.start_time + 0.01);
                        }}
                        title="Caption kosong — klik untuk menulis teks caption di Detail"
                        style={{ width: `${segWidthPct}%` }}
                        className={`h-full px-2 rounded border text-left overflow-hidden flex items-center transition-colors cursor-pointer ${
                          isFocused
                            ? 'border-[#EA580C]/70 bg-[#141A24] text-[#94A3B8]'
                            : 'border-[#171D28] bg-[#0B0E14] text-[#475569] hover:border-[#242E3F]'
                        }`}
                      >
                        <span className="text-[11px] font-mono truncate">—</span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={`t2-${seg.segment_id}`}
                      style={{ width: `${segWidthPct}%` }}
                      className="relative h-full min-w-0 rounded bg-[#080B10]/70"
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('caption', seg, 'move', seg.caption.timing, e)
                        }
                        onClick={() => {
                          if (performance.now() < suppressClickUntilRef.current) return;
                          onActiveTrackChange('caption');
                          onSelectSegment(seg.segment_id, seg.start_time + win.offset + 0.01);
                        }}
                        title={`${seg.caption.text} (${win.offset.toFixed(1)}s–${win.end.toFixed(1)}s) · Geser ujung untuk trim`}
                        style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                        className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors cursor-grab active:cursor-grabbing select-none ${
                          isFocused
                            ? 'border-[#EA580C] bg-[#1F293B]'
                            : isSelected
                            ? 'border-[#EA580C]/70 bg-[#1B2230]'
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
                          {win.isTrimmed && (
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
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 3: Camera Motion (Draggable Start/End/Slip Trim) */}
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
              <div className="flex h-7 gap-1 mb-1">
                {plan.segments.map((seg) => {
                  const segWidthPct = (seg.duration / totalDuration) * 100;
                  const win = clampTrackTiming(seg.camera_motion.timing, seg.duration);
                  const leftPct = (win.offset / seg.duration) * 100;
                  const itemWidthPct = (win.duration / seg.duration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'motion';
                  return (
                    <div
                      key={`t3-${seg.segment_id}`}
                      style={{ width: `${segWidthPct}%` }}
                      className="relative h-full min-w-0 rounded bg-[#080B10]/70"
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('motion', seg, 'move', seg.camera_motion.timing, e)
                        }
                        onClick={() => {
                          if (performance.now() < suppressClickUntilRef.current) return;
                          onActiveTrackChange('motion');
                          onSelectSegment(seg.segment_id, seg.start_time + win.offset + 0.01);
                        }}
                        title={`Motion ${seg.camera_motion.type} (${win.offset.toFixed(1)}s–${win.end.toFixed(1)}s) · Geser ujung untuk trim`}
                        style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                        className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors cursor-grab active:cursor-grabbing select-none ${
                          isFocused
                            ? 'border-[#EA580C] bg-[#1B2436]'
                            : isSelected
                            ? 'border-[#EA580C]/70 bg-[#161E2B]'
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
                            {win.isTrimmed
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
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 4: B-Roll (Draggable Trim + Double-Click Quick Edit Pop-up) */}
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
              <div className="flex h-7 gap-1 mb-1">
                {plan.segments.map((seg) => {
                  const segWidthPct = (seg.duration / totalDuration) * 100;
                  const attached = brollAssets[seg.segment_id];
                  const hasMg = !attached && hasActiveMotionGraphic(seg);
                  const hasBroll =
                    seg.b_roll.needed &&
                    (Boolean(attached) || hasMg || seg.b_roll.stock_search_query_en.trim().length > 0);
                  const win = clampTrackTiming(seg.b_roll.timing, seg.duration);
                  const leftPct = (win.offset / seg.duration) * 100;
                  const itemWidthPct = (win.duration / seg.duration) * 100;
                  const isOverlay = seg.b_roll.overlay?.mode === 'overlay';
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'broll';
                  const isDropTarget = dragOverSegId === seg.segment_id;

                  if (!seg.b_roll.needed) {
                    return (
                      <button
                        key={`t4-${seg.segment_id}`}
                        type="button"
                        onDragOver={(e) => handleDragOverBrollTarget(seg.segment_id, e)}
                        onDragLeave={() => {
                          if (dragOverSegId === seg.segment_id) setDragOverSegId(null);
                        }}
                        onDrop={(e) => handleDropBrollPreset(seg, e)}
                        onClick={() => {
                          onActiveTrackChange('broll');
                          onSelectSegment(seg.segment_id, seg.start_time + 0.01);
                        }}
                        onDoubleClick={() => {
                          onActiveTrackChange('broll');
                          onSelectSegment(seg.segment_id);
                          onOpenBrollModal(seg.segment_id);
                        }}
                        title="Seret preset B-Roll ke sini atau klik ganda untuk edit"
                        style={{ width: `${segWidthPct}%` }}
                        className={`h-full px-2 rounded border text-left overflow-hidden flex items-center transition-colors cursor-pointer ${
                          isDropTarget
                            ? 'ring-2 ring-[#EA580C] border-[#EA580C] bg-[#EA580C]/20 text-white'
                            : isFocused
                            ? 'border-[#EA580C]/70 bg-[#141A24] text-[#94A3B8]'
                            : 'border-[#171D28] bg-[#0B0E14] text-[#475569] hover:border-[#242E3F]'
                        }`}
                      >
                        <span className="text-[11px] font-mono truncate">
                          {isDropTarget ? '+ Lepas B-Roll' : '—'}
                        </span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={`t4-${seg.segment_id}`}
                      onDragOver={(e) => handleDragOverBrollTarget(seg.segment_id, e)}
                      onDragLeave={() => {
                        if (dragOverSegId === seg.segment_id) setDragOverSegId(null);
                      }}
                      onDrop={(e) => handleDropBrollPreset(seg, e)}
                      style={{ width: `${segWidthPct}%` }}
                      className={`relative h-full min-w-0 rounded bg-[#080B10]/70 ${
                        isDropTarget ? 'ring-2 ring-[#EA580C]' : ''
                      }`}
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('broll', seg, 'move', seg.b_roll.timing, e)
                        }
                        onClick={() => {
                          if (performance.now() < suppressClickUntilRef.current) return;
                          onActiveTrackChange('broll');
                          onSelectSegment(seg.segment_id, seg.start_time + win.offset + 0.01);
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          onActiveTrackChange('broll');
                          onSelectSegment(seg.segment_id);
                          onOpenBrollModal(seg.segment_id);
                        }}
                        title={`Klik ganda untuk edit B-Roll (Preview & Loop) · Seret preset untuk ganti · Geser ujung untuk trim (${win.offset.toFixed(1)}s–${win.end.toFixed(1)}s)`}
                        style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                        className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors cursor-grab active:cursor-grabbing select-none ${
                          isFocused ? 'ring-1 ring-[#EA580C] ' : ''
                        }${
                          attached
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
                          {win.isTrimmed && (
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
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 5: SFX (Draggable Timing/Duration Trim) */}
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
              <div className="flex h-7 gap-1 mb-1">
                {plan.segments.map((seg) => {
                  const segWidthPct = (seg.duration / totalDuration) * 100;
                  const hasSfx = seg.sfx.type !== 'none';
                  const win = clampTrackTiming(seg.sfx.timing, seg.duration);
                  const leftPct = (win.offset / seg.duration) * 100;
                  const itemWidthPct = (win.duration / seg.duration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  const isFocused = isSelected && activeTrack === 'sfx';

                  if (!hasSfx) {
                    return (
                      <button
                        key={`t5-${seg.segment_id}`}
                        type="button"
                        onClick={() => {
                          onActiveTrackChange('sfx');
                          onSelectSegment(seg.segment_id, seg.start_time + 0.01);
                        }}
                        style={{ width: `${segWidthPct}%` }}
                        className={`h-full px-2 rounded border text-left overflow-hidden flex items-center transition-colors cursor-pointer ${
                          isFocused
                            ? 'border-[#EA580C]/70 bg-[#141A24] text-[#94A3B8]'
                            : 'border-[#171D28] bg-[#0B0E14] text-[#475569] hover:border-[#242E3F]'
                        }`}
                      >
                        <span className="text-[11px] font-mono truncate">—</span>
                      </button>
                    );
                  }

                  return (
                    <div
                      key={`t5-${seg.segment_id}`}
                      style={{ width: `${segWidthPct}%` }}
                      className="relative h-full min-w-0 rounded bg-[#080B10]/70"
                    >
                      <div
                        onPointerDown={(e) =>
                          startSubTrackDrag('sfx', seg, 'move', seg.sfx.timing, e)
                        }
                        onClick={() => {
                          if (performance.now() < suppressClickUntilRef.current) return;
                          onActiveTrackChange('sfx');
                          onSelectSegment(seg.segment_id, seg.start_time + win.offset + 0.01);
                          playSfxCue(seg.sfx.type, seg.sfx.volume_db, audioMix.sfxVolume);
                        }}
                        title={`SFX ${seg.sfx.type} (${win.offset.toFixed(1)}s–${win.end.toFixed(1)}s) · Geser ujung untuk trim`}
                        style={{ left: `${leftPct}%`, width: `${itemWidthPct}%` }}
                        className={`group absolute inset-y-0 px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors cursor-grab active:cursor-grabbing select-none ${
                          isFocused
                            ? 'border-[#EA580C] bg-[#301E0D] text-[#FDE68A]'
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
                          {win.isTrimmed && (
                            <span className="text-[9px] font-mono tabular-nums opacity-80">
                              {win.offset.toFixed(1)}s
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
                    </div>
                  );
                })}
              </div>
              )}

              {/* Track 6: Background Music (BGM) */}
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
              ) : (
              <div className="flex h-7">
                <button
                  type="button"
                  onClick={() => setExtrasOpen(true)}
                  className={`w-full h-full px-2.5 rounded border text-left overflow-hidden flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    bgmName
                      ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC] hover:border-[#22C55E]'
                      : 'border-dashed border-[#242E3F] bg-[#0B0E14] text-[#64748B] hover:border-[#475569] hover:text-[#CBD5E1]'
                  }`}
                >
                  <span className="text-[11px] font-mono truncate">
                    {bgmName
                      ? `BGM · ${bgmName} (${Math.round(audioMix.bgmVolume * 100)}%)`
                      : '+ Klik untuk tambahkan Musik Latar (MP3 / WAV)'}
                  </span>
                </button>
              </div>
              )}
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
          </div>
          <div className="grid grid-cols-5 bg-[#0E131B] text-[11px] font-medium">
            {(
              [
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

      {/* Selected Segment Inspector (Live Editable -> Updates JSON & Preview) */}
      {showInspector && (!isDetailPane || !showStudioExtras) && selectedSegment && (
        <div
          className={`bg-[#0B0E14] min-w-0 ${
            isDetailPane ? '@container flex-1 min-h-0 overflow-y-auto p-3' : 'p-3.5 sm:p-5'
          }`}
        >
          {isDetailPane ? (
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
                <span className="text-xs font-semibold text-white">Efek Teks (Caption)</span>
                <div className="flex items-center gap-2">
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
                  {selectedSegment.caption.timing && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          caption: { ...seg.caption, timing: undefined },
                        }))
                      }
                      title="Kembalikan durasi Caption ke penuh segmen"
                      className="inline-flex items-center gap-1 text-[10px] font-mono text-[#FDBA74] hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Penuh
                    </button>
                  )}
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      countWords(selectedSegment.caption.text) > 4
                        ? 'text-[#EF4444]'
                        : 'text-[#94A3B8]'
                    }`}
                  >
                    {countWords(selectedSegment.caption.text)}/4 kata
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
                    value={selectedSegment.caption.text}
                    onChange={(e) =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        caption: { ...seg.caption, text: e.target.value },
                      }))
                    }
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Kata Sorotan</label>
                  <input
                    type="text"
                    value={selectedSegment.caption.highlight_word}
                    onChange={(e) =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        caption: { ...seg.caption, highlight_word: e.target.value },
                      }))
                    }
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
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
                      value={selectedSegment.caption.animation}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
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
                      value={selectedSegment.caption.position}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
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
                      value={selectedSegment.caption.box_style || 'none'}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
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
                        {(selectedSegment.caption.font_scale ?? DEFAULT_CAPTION_FONT_SCALE).toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={DEFAULT_CAPTION_FONT_SCALE}
                      max={1.45}
                      step={0.05}
                      value={selectedSegment.caption.font_scale ?? DEFAULT_CAPTION_FONT_SCALE}
                      onChange={(e) =>
                        onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                          ...seg,
                          caption: { ...seg.caption, font_scale: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-[#EA580C] cursor-pointer mt-1.5"
                    />
                  </div>
                </div>
              </div>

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
                          selectedSegment.caption.text_color ||
                          plan.style_profile?.primary_color ||
                          '#FFFFFF'
                        }
                        onChange={(e) =>
                          onUpdateSegment(selectedSegment.segment_id, (seg) => ({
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
                          selectedSegment.caption.highlight_color ||
                          plan.style_profile?.highlight_color ||
                          '#FACC15'
                        }
                        onChange={(e) =>
                          onUpdateSegment(selectedSegment.segment_id, (seg) => ({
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
                      selectedSegment.caption.text_color ||
                      plan.style_profile?.primary_color ||
                      '#FFFFFF'
                    ).toLowerCase();
                    const currentHl = (
                      selectedSegment.caption.highlight_color ||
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
                          onUpdateSegment(selectedSegment.segment_id, (seg) => ({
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
                  onClick={() => onApplyCaptionPositionToAll(selectedSegment.caption.position)}
                  className="text-left text-[11px] font-medium text-[#94A3B8] hover:text-[#EA580C] transition-colors cursor-pointer"
                >
                  Terapkan posisi ({selectedSegment.caption.position}) ke semua
                </button>
                {onApplyCaptionStyleToAll && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplyCaptionStyleToAll({
                        position: selectedSegment.caption.position,
                        box_style: selectedSegment.caption.box_style,
                        animation: selectedSegment.caption.animation,
                        font_scale: selectedSegment.caption.font_scale,
                        text_color: selectedSegment.caption.text_color,
                        highlight_color: selectedSegment.caption.highlight_color,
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
                    onChange={(e) =>
                      onUpdateSegment(selectedSegment.segment_id, (seg) => ({
                        ...seg,
                        transition: e.target.value as TransitionType,
                      }))
                    }
                    className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                  >
                    {TRANSITIONS.map((tr) => (
                      <option key={tr.value} value={tr.value}>
                        {tr.label}
                      </option>
                    ))}
                  </select>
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
                    onClick={() => onApplyTransitionToAll(selectedSegment.transition || 'none')}
                    className="text-left text-[11px] font-medium text-[#94A3B8] hover:text-[#EA580C] transition-colors cursor-pointer shrink-0"
                  >
                    Terapkan transisi ({selectedSegment.transition || 'none'}) ke semua segmen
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

              {/* Visual Preview Preset Gallery (Drag to Timeline or Click +) */}
              <BRollPresetGallery
                activeTemplate={selectedSegment.b_roll.motion_graphic?.template || 'none'}
                isBrollNeeded={selectedSegment.b_roll.needed}
                accentColor={plan.style_profile?.highlight_color}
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
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Kata Kunci Video Stok (Inggris)
                    </label>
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
                  const isChat = tpl === 'chat_popup';
                  const isSearch = tpl === 'search_bar';
                  const isCollage = tpl === 'photo_collage';
                  const hasHighlightInput =
                    tpl === 'headline_highlight' ||
                    tpl === 'social_proof_card' ||
                    tpl === 'kinetic_quote' ||
                    isSearch;
                  const hasMetricInput =
                    tpl === 'trend_chart' ||
                    tpl === 'big_stat' ||
                    tpl === 'social_proof_card' ||
                    tpl === 'dashboard_mockup' ||
                    isSearch;
                  const hasChartDirInput = tpl === 'trend_chart' || tpl === 'dashboard_mockup';

                  const kickerLabel =
                    tpl === 'social_proof_card'
                      ? 'Handle / Akun'
                      : tpl === 'dashboard_mockup' || isSearch
                      ? 'Domain / Sumber'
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
                      : isSearch
                      ? 'Kata Kunci Pencarian'
                      : isChat
                      ? 'Topik Percakapan'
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
                                : isSearch
                                ? 'Badge Jumlah Hasil'
                                : 'Angka / Metrik'}
                            </label>
                            <input
                              type="text"
                              value={mg.metric_value}
                              onChange={(e) => updateMg({ metric_value: e.target.value })}
                              placeholder={isSearch ? '1.4M hasil' : '+240% / 24.8K'}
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

                      {tpl === 'comparison_card' && (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">Sisi Kiri</label>
                            <input
                              type="text"
                              value={mg.compare_left}
                              onChange={(e) => updateMg({ compare_left: e.target.value })}
                              placeholder="Umum / Lama"
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">Sisi Kanan</label>
                            <input
                              type="text"
                              value={mg.compare_right}
                              onChange={(e) => updateMg({ compare_right: e.target.value })}
                              placeholder="Strategi / Baru"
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
            </div>

            {/* SFX Controls */}
            <div
              className={`space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-3.5 ${
                isDetailPane && detailSubTab !== 'sfx' ? 'hidden' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Sound Effect (SFX)</span>
                <div className="flex items-center gap-2">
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
    </div>
  );
}
