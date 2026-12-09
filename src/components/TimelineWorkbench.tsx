import React, { useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import {
  COLOR_FILTER_PRESETS,
  type AudioMixConfig,
  type BRollMotionGraphic,
  type CameraMotionType,
  type CaptionAnimation,
  type CaptionBoxStyle,
  type CaptionPosition,
  type ChartDirection,
  type ColorFilterConfig,
  type ColorFilterPreset,
  type EditingPlan,
  type EditSegment,
  type MotionGraphicTemplate,
  type SfxSyncPoint,
  type SfxType,
  type TransitionType,
} from '../types/editor';
import { countWords, formatTimecode } from '../utils/formatters';
import { playSfxCue } from '../utils/sfxEngine';
import { playbackBus } from '../utils/playbackBus';
import { hasActiveMotionGraphic } from '../utils/brollMotionGraphics';
import type { BRollAsset } from '../utils/videoRenderer';

interface TimelineWorkbenchProps {
  plan: EditingPlan;
  selectedSegmentId: number | null;
  onSelectSegment: (segmentId: number, seekTime?: number) => void;
  onUpdateSegment: (segmentId: number, updater: (seg: EditSegment) => EditSegment) => void;
  onChangeSegmentDuration: (segmentId: number, duration: number) => void;
  onInsertSegmentAfter: (segmentId: number) => void;
  onDuplicateSegment: (segmentId: number) => void;
  onDeleteSegment: (segmentId: number) => void;
  onSplitAtPlayhead: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onApplyCaptionPositionToAll: (position: CaptionPosition) => void;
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
  { value: 'none', label: 'Tanpa Kotak' },
  { value: 'dark_box', label: 'Kotak Gelap' },
  { value: 'accent_box', label: 'Kotak Aksen' },
];

const MOTION_GRAPHIC_OPTIONS: Array<{ value: MotionGraphicTemplate; label: string }> = [
  { value: 'none', label: 'Tidak ada (Kamera / Stok)' },
  { value: 'headline_highlight', label: 'Sorotan Berita (Stabilo)' },
  { value: 'social_proof_card', label: 'Kartu Viral / Notifikasi Sosial (Trending)' },
  { value: 'checklist_steps', label: 'Checklist 3 Poin Progresif (Trending)' },
  { value: 'kinetic_quote', label: 'Tipografi Kinetik / Kutipan (Trending)' },
  { value: 'roadmap_timeline', label: 'Timeline Alur 3 Tahap (Trending)' },
  { value: 'dashboard_mockup', label: 'Mockup Dashboard Analitik UI (Trending)' },
  { value: 'trend_chart', label: 'Grafik Tren Data' },
  { value: 'big_stat', label: 'Statistik Angka Besar' },
  { value: 'comparison_card', label: 'Kartu Perbandingan A vs B' },
];

const CHART_DIRECTIONS: Array<{ value: ChartDirection; label: string }> = [
  { value: 'up', label: 'Naik (Hijau)' },
  { value: 'down', label: 'Turun (Merah)' },
  { value: 'volatile', label: 'Fluktuatif (Kuning)' },
];

function ensureMotionGraphic(seg: EditSegment): BRollMotionGraphic {
  return (
    seg.b_roll.motion_graphic || {
      template: 'none',
      kicker: 'ANALISIS DATA',
      title: seg.caption.text || 'Fakta Penting Pasar',
      highlight_text: seg.caption.highlight_word || seg.caption.text || 'Poin Utama',
      metric_value: '80%',
      metric_label: 'Pertumbuhan dalam 12 bulan',
      chart_direction: 'up',
      compare_left: 'Tahap / Poin Pertama',
      compare_right: 'Tahap / Poin Ketiga',
    }
  );
}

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
  onInsertSegmentAfter,
  onDuplicateSegment,
  onDeleteSegment,
  onSplitAtPlayhead,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onApplyCaptionPositionToAll,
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
}: TimelineWorkbenchProps) {
  const brollInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);
  const playheadRef = useRef<HTMLDivElement | null>(null);
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [internalShowExtras, setInternalShowExtras] = useState<boolean>(false);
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

  const totalDuration = Math.max(plan.total_duration_sec || 1, 1);
  const selectedSegment =
    plan.segments.find((s) => s.segment_id === selectedSegmentId) || plan.segments[0] || null;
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

  return (
    <div
      className={`flex flex-col flex-1 min-h-0 min-w-0 w-full ${
        section !== 'all' ? 'h-full overflow-hidden' : ''
      }`}
    >
      {/* Multi-Track Timeline Grid */}
      {showTracks && (
      <div
        className={`bg-[#0E131B] px-3.5 sm:px-5 py-3.5 min-w-0 ${
          section === 'tracks' ? 'flex-1 overflow-y-auto' : 'border-b border-[#1F2735]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
            <span className="font-semibold text-[#F1F5F9]">Timeline Multi-Track</span>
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
              onClick={onSplitAtPlayhead}
              title="Belah segmen tepat di posisi jarum waktu"
              className="flex items-center gap-1 px-2.5 py-1 rounded border border-[#EA580C]/60 bg-[#EA580C]/10 hover:bg-[#EA580C]/20 text-[11px] font-medium text-[#FDBA74] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Scissors className="w-3 h-3" />
              Split
            </button>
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

        <div className="overflow-x-auto w-full">
          <div style={{ minWidth: `${Math.round(740 * timelineZoom)}px` }}>
          {/* Track Ruler + Playhead Container */}
          <div className="grid grid-cols-[96px_1fr] sm:grid-cols-[120px_1fr] gap-2 sm:gap-3 items-stretch">
            {/* Track Labels Column (sticky left so track names stay visible when zoomed/scrolled) */}
            <div className="sticky left-0 z-10 bg-[#0E131B] pr-1.5 flex flex-col gap-1.5 pt-5 text-[10px] sm:text-[11px] font-medium text-[#94A3B8]">
              <div className="h-11 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                <span className="truncate">Segmen (2–4s)</span>
              </div>
              <div className="h-10 flex items-center gap-1.5">
                <TypeIcon className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                <span className="truncate">Captions</span>
              </div>
              <div className="h-9 flex items-center gap-1.5">
                <Move className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                <span className="truncate">Motion Camera</span>
              </div>
              <div className="h-9 flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                <span className="truncate">B-Roll (EN)</span>
              </div>
              <div className="h-9 flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                <span className="truncate">SFX Cues</span>
              </div>
              <div className="h-8 flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                <span className="truncate">Musik Latar</span>
              </div>
            </div>

            {/* Proportional Multi-Track Lanes */}
            <div className="relative">
              {/* Time Ruler */}
              <div className="h-5 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#64748B] border-b border-[#1F2735] mb-1.5">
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

              {/* Track 1: Segments */}
              <div className="flex h-11 gap-1 mb-1.5">
                {plan.segments.map((seg) => {
                  const widthPct = (seg.duration / totalDuration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  return (
                    <button
                      key={`t1-${seg.segment_id}`}
                      type="button"
                      onClick={() => onSelectSegment(seg.segment_id, seg.start_time + 0.01)}
                      style={{ width: `${widthPct}%` }}
                      className={`h-full px-2 py-1 rounded border text-left overflow-hidden transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#EA580C] bg-[#EA580C]/15'
                          : 'border-[#242E3F] bg-[#141A24] hover:border-[#3B4A63]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-[#CBD5E1]">
                        <span>#{seg.segment_id}</span>
                        <span>{seg.duration.toFixed(1)}s</span>
                      </div>
                      <p className="text-[11px] text-[#94A3B8] truncate mt-0.5">
                        {seg.intonation_mood}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Track 2: Captions */}
              <div className="flex h-10 gap-1 mb-1.5">
                {plan.segments.map((seg) => {
                  const widthPct = (seg.duration / totalDuration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  return (
                    <button
                      key={`t2-${seg.segment_id}`}
                      type="button"
                      onClick={() => onSelectSegment(seg.segment_id, seg.start_time + 0.01)}
                      style={{ width: `${widthPct}%` }}
                      className={`h-full px-2 rounded border text-left overflow-hidden flex items-center transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#EA580C]/80 bg-[#1B2230]'
                          : 'border-[#1F2735] bg-[#11161F] hover:border-[#334155]'
                      }`}
                    >
                      <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                        {seg.caption.text}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Track 3: Camera Motion */}
              <div className="flex h-9 gap-1 mb-1.5">
                {plan.segments.map((seg) => {
                  const widthPct = (seg.duration / totalDuration) * 100;
                  const isSelected = selectedSegment?.segment_id === seg.segment_id;
                  return (
                    <button
                      key={`t3-${seg.segment_id}`}
                      type="button"
                      onClick={() => onSelectSegment(seg.segment_id, seg.start_time + 0.01)}
                      style={{ width: `${widthPct}%` }}
                      className={`h-full px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-[#EA580C]/70 bg-[#161E2B]'
                          : 'border-[#1F2735] bg-[#0B0E14] hover:border-[#334155]'
                      }`}
                    >
                      <span className={`text-[11px] font-mono truncate ${motionAccentText(seg.camera_motion.type)}`}>
                        {seg.camera_motion.type}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-[#64748B] shrink-0">
                        {Math.round(seg.camera_motion.intensity * 100)}%
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Track 4: B-Roll */}
              <div className="flex h-9 gap-1 mb-1.5">
                {plan.segments.map((seg) => {
                  const widthPct = (seg.duration / totalDuration) * 100;
                  const attached = brollAssets[seg.segment_id];
                  const hasMg = !attached && hasActiveMotionGraphic(seg);
                  const hasBroll =
                    seg.b_roll.needed &&
                    (Boolean(attached) || hasMg || seg.b_roll.stock_search_query_en.trim().length > 0);
                  return (
                    <button
                      key={`t4-${seg.segment_id}`}
                      type="button"
                      onClick={() => onSelectSegment(seg.segment_id, seg.start_time + 0.01)}
                      style={{ width: `${widthPct}%` }}
                      className={`h-full px-2 rounded border text-left overflow-hidden flex items-center transition-colors cursor-pointer ${
                        attached && seg.b_roll.needed
                          ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC] hover:border-[#22C55E]'
                          : hasMg
                          ? 'border-[#854D0E] bg-[#241B08] text-[#FDE047] hover:border-[#EAB308]'
                          : hasBroll
                          ? 'border-[#1E3A5F] bg-[#0F2038] text-[#93C5FD] hover:border-[#3B82F6]'
                          : 'border-[#171D28] bg-[#0B0E14] text-[#475569]'
                      }`}
                    >
                      <span className="text-[11px] font-mono truncate">
                        {attached && seg.b_roll.needed
                          ? attached.file.name
                          : hasMg
                          ? `MG · ${seg.b_roll.motion_graphic?.template}`
                          : hasBroll
                          ? seg.b_roll.stock_search_query_en
                          : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Track 5: SFX */}
              <div className="flex h-9 gap-1 mb-1.5">
                {plan.segments.map((seg) => {
                  const widthPct = (seg.duration / totalDuration) * 100;
                  const hasSfx = seg.sfx.type !== 'none';
                  return (
                    <button
                      key={`t5-${seg.segment_id}`}
                      type="button"
                      onClick={() => {
                        onSelectSegment(seg.segment_id, seg.start_time + 0.01);
                        if (hasSfx) playSfxCue(seg.sfx.type, seg.sfx.volume_db, audioMix.sfxVolume);
                      }}
                      style={{ width: `${widthPct}%` }}
                      className={`h-full px-2 rounded border text-left overflow-hidden flex items-center justify-between gap-1 transition-colors cursor-pointer ${
                        hasSfx
                          ? 'border-[#452C14] bg-[#21160B] text-[#FBBF24] hover:border-[#D97706]'
                          : 'border-[#171D28] bg-[#0B0E14] text-[#475569]'
                      }`}
                    >
                      <span className="text-[11px] font-mono truncate">
                        {hasSfx ? seg.sfx.type : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Track 6: Background Music (BGM) */}
              <div className="flex h-8">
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
            </div>
          </div>
          </div>
        </div>
      </div>
      )}

      {/* Detail Header Tabs when docked in Desktop CapCut Inspector Pane */}
      {isDetailPane && (
        <div className="px-3.5 py-2.5 border-b border-[#1F2735] bg-[#11161F] flex items-center justify-between gap-2 shrink-0">
          <span className="text-xs font-semibold text-white">Detail</span>
          <div className="flex items-center p-0.5 rounded-md bg-[#0B0E14] border border-[#1F2735]">
            <button
              type="button"
              onClick={() => setExtrasOpen(false)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                !showStudioExtras ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Segmen #{selectedSegment?.segment_id ?? 1}
            </button>
            <button
              type="button"
              onClick={() => setExtrasOpen(true)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                showStudioExtras ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              Audio &amp; Warna
            </button>
          </div>
        </div>
      )}

      {/* Audio Mixer (BGM) & Color Grading Drawer */}
      {showInspector && showStudioExtras && (
        <div
          className={`bg-[#11161F] min-w-0 ${
            isDetailPane
              ? 'flex-1 min-h-0 overflow-y-auto p-3.5'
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

          <div className={`grid gap-4 ${isDetailPane ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'}`}>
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
            isDetailPane ? 'flex-1 min-h-0 overflow-y-auto p-3.5' : 'p-3.5 sm:p-5'
          }`}
        >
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

          <div
            className={`grid gap-4 ${
              isDetailPane ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-4'
            }`}
          >
            {/* Caption Controls */}
            <div className="space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Efek Teks (Caption)</span>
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

              <div className="grid grid-cols-2 gap-2">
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
              <div className="grid grid-cols-2 gap-2">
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
                      {(selectedSegment.caption.font_scale ?? 1).toFixed(1)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.8}
                    max={1.4}
                    step={0.1}
                    value={selectedSegment.caption.font_scale ?? 1}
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
              <button
                type="button"
                onClick={() => onApplyCaptionPositionToAll(selectedSegment.caption.position)}
                className="text-left text-[11px] font-medium text-[#94A3B8] hover:text-[#EA580C] transition-colors cursor-pointer"
              >
                Terapkan posisi ({selectedSegment.caption.position}) ke semua segmen
              </button>
            </div>

            {/* Camera Motion & Transition Controls */}
            <div className="space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-4">
              <span className="block text-xs font-semibold text-white">Motion &amp; Transisi</span>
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
                  className="w-full accent-[#EA580C] cursor-pointer"
                />
              </div>
              <p className="text-[11px] text-[#94A3B8] leading-snug">
                {selectedSegment.camera_motion.trigger_reason}
              </p>
            </div>

            {/* B-Roll & Motion Graphic Controls */}
            <div className="space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">B-Roll &amp; Motion Graphic</span>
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

              {/* Raymond Chin Motion Graphic Template Selector */}
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Template Motion Graphic (Explainer)
                </label>
                <select
                  value={selectedSegment.b_roll.motion_graphic?.template || 'none'}
                  onChange={(e) => {
                    const nextTemplate = e.target.value as MotionGraphicTemplate;
                    onUpdateSegment(selectedSegment.segment_id, (seg) => {
                      const base = ensureMotionGraphic(seg);
                      return {
                        ...seg,
                        b_roll: {
                          ...seg.b_roll,
                          needed: nextTemplate !== 'none' ? true : seg.b_roll.needed,
                          motion_graphic: {
                            ...base,
                            template: nextTemplate,
                          },
                        },
                      };
                    });
                  }}
                  className="w-full rounded-md border border-[#242E3F] bg-[#0B0E14] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                >
                  {MOTION_GRAPHIC_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Contextual Motion Graphic Fields */}
              {selectedSegment.b_roll.needed &&
                selectedSegment.b_roll.motion_graphic &&
                selectedSegment.b_roll.motion_graphic.template !== 'none' && (() => {
                  const mg = selectedSegment.b_roll.motion_graphic;
                  const tpl = mg.template;
                  const isThreeStep = tpl === 'checklist_steps' || tpl === 'roadmap_timeline';
                  const hasHighlightInput =
                    tpl === 'headline_highlight' ||
                    tpl === 'social_proof_card' ||
                    tpl === 'kinetic_quote';
                  const hasMetricInput =
                    tpl === 'trend_chart' ||
                    tpl === 'big_stat' ||
                    tpl === 'social_proof_card' ||
                    tpl === 'dashboard_mockup';
                  const hasChartDirInput = tpl === 'trend_chart' || tpl === 'dashboard_mockup';

                  const kickerLabel =
                    tpl === 'social_proof_card'
                      ? 'Handle / Akun'
                      : tpl === 'dashboard_mockup'
                      ? 'Domain / Modul'
                      : 'Kicker';
                  const titleLabel =
                    tpl === 'social_proof_card'
                      ? 'Isi Postingan'
                      : tpl === 'kinetic_quote'
                      ? 'Kalimat Kutipan'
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
                              {tpl === 'social_proof_card' ? 'Angka Viral' : 'Angka / Metrik'}
                            </label>
                            <input
                              type="text"
                              value={mg.metric_value}
                              onChange={(e) => updateMg({ metric_value: e.target.value })}
                              placeholder="+240% / 24.8K"
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              Keterangan Metrik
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

                      {isThreeStep && (
                        <div className="space-y-2">
                          <div>
                            <label className="block text-[10px] text-[#94A3B8] mb-1">
                              {tpl === 'roadmap_timeline' ? 'Tahap 01' : 'Poin 1'}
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
                              {tpl === 'roadmap_timeline' ? 'Tahap 02 (Sorotan)' : 'Poin 2 (Sorotan)'}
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
                              {tpl === 'roadmap_timeline' ? 'Tahap 03' : 'Poin 3'}
                            </label>
                            <input
                              type="text"
                              value={mg.compare_right}
                              onChange={(e) => updateMg({ compare_right: e.target.value })}
                              placeholder="Langkah ketiga..."
                              className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                            />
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
              <p className="text-[11px] text-[#94A3B8] leading-snug">
                {selectedSegment.b_roll.visual_note || 'Pertahankan sudut kamera pembicara utama.'}
              </p>
            </div>

            {/* SFX Controls */}
            <div className="space-y-3 border border-[#1F2735] rounded-lg bg-[#11161F] p-4">
              <span className="block text-xs font-semibold text-white">Sound Effect (SFX)</span>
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
                      playSfxCue(nextType, selectedSegment.sfx.volume_db);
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
              <div className="grid grid-cols-2 gap-2">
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
      )}
    </div>
  );
}
