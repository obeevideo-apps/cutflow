import {
  COLOR_FILTER_PRESETS,
  DEFAULT_CAPTION_FONT_SCALE,
  STYLE_PRESETS,
  STYLE_THEME_PACKS,
  type BRollOverlayConfig,
  type ColorFilterConfig,
  type EditingPlan,
  type EditSegment,
  type FootageTrackMeta,
  type StyleThemePackId,
  type TrackTimingWindow,
  type VideoClip,
} from '../types/editor';
import { normalizeCharacterAnchorRef } from './characterLibrary';

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function normalizeHighlightToken(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9\u00C0-\u024F]/gi, '');
}

/**
 * Returns indices of words in `words` that should be highlighted.
 * Supports:
 * - Single word: "PENTING"
 * - Multi-word phrases: "POIN PENTING"
 * - Comma-separated multiple words/phrases: "POIN, INI" or "POIN PENTING, BARU"
 * - Non-adjacent space-separated words fallback: "POIN INI" in "POIN PENTING INI"
 */
export function getHighlightedWordIndices(words: string[], highlightQuery: string): Set<number> {
  const result = new Set<number>();
  if (!words.length || !highlightQuery || !highlightQuery.trim()) return result;

  const normWords = words.map(normalizeHighlightToken);
  const rawClauses = highlightQuery
    .split(/[,;\n|]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of rawClauses) {
    const clauseTokens = clause
      .split(/\s+/)
      .map(normalizeHighlightToken)
      .filter(Boolean);
    if (clauseTokens.length === 0) continue;

    if (clauseTokens.length === 1) {
      const target = clauseTokens[0];
      normWords.forEach((w, idx) => {
        if (w && w === target) result.add(idx);
      });
      continue;
    }

    // Try exact consecutive phrase match first
    let foundPhrase = false;
    for (let i = 0; i <= normWords.length - clauseTokens.length; i++) {
      let allMatch = true;
      for (let j = 0; j < clauseTokens.length; j++) {
        if (normWords[i + j] !== clauseTokens[j]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        foundPhrase = true;
        for (let j = 0; j < clauseTokens.length; j++) {
          result.add(i + j);
        }
      }
    }

    // If phrase wasn't contiguous, match each listed word individually
    if (!foundPhrase) {
      const tokenSet = new Set(clauseTokens);
      normWords.forEach((w, idx) => {
        if (w && tokenSet.has(w)) result.add(idx);
      });
    }
  }

  return result;
}

export function serializePureJson(plan: EditingPlan, minified = false): string {
  return minified ? JSON.stringify(plan) : JSON.stringify(plan, null, 2);
}

export function buildCssFilterString(filter?: ColorFilterConfig | null): string {
  if (!filter) return 'none';
  const presetMeta = COLOR_FILTER_PRESETS.find((p) => p.id === filter.preset);
  const b = Number.isFinite(filter.brightness) ? filter.brightness : 100;
  const c = Number.isFinite(filter.contrast) ? filter.contrast : 100;
  const s = Number.isFinite(filter.saturate) ? filter.saturate : 100;
  const extra = presetMeta?.extraFilter || '';

  if (filter.preset === 'none' && b === 100 && c === 100 && s === 100 && !extra) {
    return 'none';
  }
  const parts = [`brightness(${b}%)`, `contrast(${c}%)`, `saturate(${s}%)`];
  if (extra) parts.push(extra);
  return parts.join(' ');
}

export const MIN_TRACK_ITEM_DURATION = 0.3;

export function clampTrackTiming(
  timing: TrackTimingWindow | undefined,
  segDuration: number
): { offset: number; duration: number; end: number; isTrimmed: boolean } {
  const safeSegDur = Math.max(MIN_TRACK_ITEM_DURATION, Number.isFinite(segDuration) ? segDuration : 3);
  if (!timing) {
    return {
      offset: 0,
      duration: Number(safeSegDur.toFixed(2)),
      end: Number(safeSegDur.toFixed(2)),
      isTrimmed: false,
    };
  }
  const rawOffset = Number.isFinite(timing.offset_sec) ? timing.offset_sec : 0;
  const maxOffset = Math.max(0, safeSegDur - MIN_TRACK_ITEM_DURATION);
  const offset = Number(Math.min(maxOffset, Math.max(0, rawOffset)).toFixed(2));
  const maxDur = Math.max(MIN_TRACK_ITEM_DURATION, safeSegDur - offset);
  const rawDur = Number.isFinite(timing.duration_sec) ? timing.duration_sec : maxDur;
  const duration = Number(Math.min(maxDur, Math.max(MIN_TRACK_ITEM_DURATION, rawDur)).toFixed(2));
  const end = Number(Math.min(safeSegDur, offset + duration).toFixed(2));
  const isTrimmed = offset > 0.02 || end < safeSegDur - 0.02;
  return { offset, duration, end, isTrimmed };
}

export function normalizeTrackTiming(
  timing: TrackTimingWindow | undefined,
  segDuration: number
): TrackTimingWindow | undefined {
  if (!timing) return undefined;
  if (typeof timing.timeline_start_sec === 'number' && Number.isFinite(timing.timeline_start_sec)) {
    return {
      offset_sec: Number.isFinite(timing.offset_sec) ? Number(Math.max(0, timing.offset_sec).toFixed(2)) : 0,
      duration_sec: Math.max(
        MIN_TRACK_ITEM_DURATION,
        Number((Number.isFinite(timing.duration_sec) ? timing.duration_sec : segDuration).toFixed(2))
      ),
      timeline_start_sec: Math.max(0, Number(timing.timeline_start_sec.toFixed(2))),
    };
  }
  const clamped = clampTrackTiming(timing, segDuration);
  if (!clamped.isTrimmed) return undefined;
  return { offset_sec: clamped.offset, duration_sec: clamped.duration };
}

export function resolveGlobalTrackRange(
  seg: EditSegment,
  timing: TrackTimingWindow | undefined
): { start: number; end: number; duration: number; isDetached: boolean; isTrimmed: boolean } {
  if (timing && typeof timing.timeline_start_sec === 'number' && Number.isFinite(timing.timeline_start_sec)) {
    const start = Math.max(0, Number(timing.timeline_start_sec.toFixed(2)));
    const duration = Math.max(
      MIN_TRACK_ITEM_DURATION,
      Number((Number.isFinite(timing.duration_sec) ? timing.duration_sec : seg.duration).toFixed(2))
    );
    return {
      start,
      end: Number((start + duration).toFixed(2)),
      duration,
      isDetached: true,
      isTrimmed: true,
    };
  }
  const win = clampTrackTiming(timing, seg.duration);
  const start = Number((seg.start_time + win.offset).toFixed(2));
  return {
    start,
    end: Number((start + win.duration).toFixed(2)),
    duration: win.duration,
    isDetached: false,
    isTrimmed: win.isTrimmed,
  };
}

export function freezeSubTrackGlobalTiming(
  seg: EditSegment,
  timing: TrackTimingWindow | undefined
): TrackTimingWindow {
  const g = resolveGlobalTrackRange(seg, timing);
  return {
    offset_sec: 0,
    duration_sec: g.duration,
    timeline_start_sec: g.start,
  };
}

export function getEffectiveVideoClips(
  plan: EditingPlan | null,
  fallbackDuration?: number | null
): VideoClip[] {
  if (Array.isArray(plan?.video_clips)) {
    return plan.video_clips;
  }
  const segMax =
    plan && plan.segments.length > 0
      ? Math.max(...plan.segments.map((s) => s.end_time))
      : 0;
  const dur = Math.max(
    1,
    Number(((fallbackDuration && fallbackDuration > 0 ? fallbackDuration : 0) || plan?.total_duration_sec || segMax || 18).toFixed(2))
  );
  return [
    {
      clip_id: 1,
      timeline_start: 0,
      duration: dur,
      source_start: 0,
      source_end: dur,
      playback_rate: 1,
      muted: false,
      label: 'Footage #1',
    },
  ];
}

export function getDefaultFootageLayerName(layer: number): string {
  return layer === 0 ? 'Footage 1 (Bawah)' : `Footage ${layer + 1} (Atas)`;
}

/**
 * Returns footage layers sorted top-to-bottom (highest layer first for Timeline UI).
 * Always includes base layer 0 so existing single-track plans work seamlessly.
 */
export function getEffectiveFootageLayers(
  plan: EditingPlan | null,
  clips: VideoClip[]
): FootageTrackMeta[] {
  const map = new Map<number, FootageTrackMeta>();
  map.set(0, { layer: 0, name: getDefaultFootageLayerName(0), visible: true, muted: false });

  if (Array.isArray(plan?.footage_layers)) {
    for (const meta of plan.footage_layers) {
      if (!meta || typeof meta !== 'object') continue;
      const idx = Math.max(0, Math.floor(Number(meta.layer ?? 0)));
      map.set(idx, {
        layer: idx,
        name: typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : getDefaultFootageLayerName(idx),
        visible: meta.visible !== false,
        muted: Boolean(meta.muted),
      });
    }
  }

  for (const clip of clips) {
    const idx = Math.max(0, Math.floor(Number(clip.layer ?? 0)));
    if (!map.has(idx)) {
      map.set(idx, {
        layer: idx,
        name: getDefaultFootageLayerName(idx),
        visible: true,
        muted: false,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => b.layer - a.layer);
}

export function getClipsForLayer(clips: VideoClip[], layer: number): VideoClip[] {
  return clips
    .filter((c) => Math.max(0, Math.floor(Number(c.layer ?? 0))) === layer)
    .sort((a, b) => a.timeline_start - b.timeline_start);
}

/**
 * Returns all visible footage clips active at timeline time `t`, sorted bottom-to-top
 * (layer ascending) so PreviewMonitor and videoRenderer can composite them in painter's order.
 */
export function findStackedFootageClipsAtTime(
  clips: VideoClip[],
  t: number,
  layersMeta?: FootageTrackMeta[]
): VideoClip[] {
  if (clips.length === 0) return [];
  const hiddenLayers = new Set<number>();
  if (Array.isArray(layersMeta)) {
    for (const m of layersMeta) {
      if (m && m.visible === false) {
        hiddenLayers.add(Math.max(0, Math.floor(Number(m.layer ?? 0))));
      }
    }
  }

  const byLayer = new Map<number, VideoClip>();
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const layer = Math.max(0, Math.floor(Number(c.layer ?? 0)));
    if (hiddenLayers.has(layer)) continue;
    const start = c.timeline_start;
    const end = start + c.duration;
    const matchesWindow = t >= start - 0.001 && t < end - 0.0005;
    const matchesExactEnd = Math.abs(t - end) <= 0.02 && t >= start;
    if (matchesWindow || matchesExactEnd) {
      const existing = byLayer.get(layer);
      if (!existing || c.timeline_start >= existing.timeline_start) {
        byLayer.set(layer, c);
      }
    }
  }

  return Array.from(byLayer.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, clip]) => clip);
}

export function findFootageClipAtTime(
  clips: VideoClip[],
  t: number,
  layersMeta?: FootageTrackMeta[]
): VideoClip | null {
  const stacked = findStackedFootageClipsAtTime(clips, t, layersMeta);
  if (stacked.length === 0) return null;
  // Prefer highest layer (topmost visible clip)
  return stacked[stacked.length - 1];
}

export function computePlanTotalDuration(
  plan: EditingPlan | null,
  videoClipsOverride?: VideoClip[]
): number {
  if (!plan) return 18;
  let maxEnd = 1;
  for (const seg of plan.segments) {
    if (seg.end_time > maxEnd) maxEnd = seg.end_time;
    const cap = resolveGlobalTrackRange(seg, seg.caption.timing);
    if (seg.caption.text.trim() && cap.end > maxEnd) maxEnd = cap.end;
    const mot = resolveGlobalTrackRange(seg, seg.camera_motion.timing);
    if (mot.end > maxEnd) maxEnd = mot.end;
    const br = resolveGlobalTrackRange(seg, seg.b_roll.timing);
    if (seg.b_roll.needed && br.end > maxEnd) maxEnd = br.end;
    const sf = resolveGlobalTrackRange(seg, seg.sfx.timing);
    if (seg.sfx.type !== 'none' && sf.end > maxEnd) maxEnd = sf.end;
  }
  const clips = videoClipsOverride ?? plan.video_clips ?? [];
  for (const clip of clips) {
    const end = clip.timeline_start + clip.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return Number(maxEnd.toFixed(2));
}

export function findActiveTrackSegmentAtTime(
  plan: EditingPlan | null,
  track: 'caption' | 'motion' | 'broll',
  t: number
): { seg: EditSegment; range: ReturnType<typeof resolveGlobalTrackRange> } | null {
  if (!plan || plan.segments.length === 0) return null;
  for (let i = 0; i < plan.segments.length; i++) {
    const seg = plan.segments[i];
    if (track === 'caption' && !seg.caption.text.trim()) continue;
    if (track === 'broll' && !seg.b_roll.needed) continue;
    const timing =
      track === 'caption'
        ? seg.caption.timing
        : track === 'motion'
        ? seg.camera_motion.timing
        : seg.b_roll.timing;
    const range = resolveGlobalTrackRange(seg, timing);
    if (t >= range.start - 0.001 && t <= range.end + 0.001) {
      return { seg, range };
    }
  }
  return null;
}

export function computeOverlayRectPct(
  aspectMode: '16:9' | '9:16',
  overlay?: BRollOverlayConfig
): { leftPct: number; topPct: number; widthPct: number; heightPct: number; opacity: number } {
  const scale = Math.min(0.88, Math.max(0.35, overlay?.scale ?? 0.56));
  const opacity = Math.min(1, Math.max(0.25, overlay?.opacity ?? 1));
  const pos = overlay?.position || 'top_center';

  const widthPct = scale * 100;
  // Keep crisp balanced aspect ratio for overlay PIP / card in both 9:16 and 16:9
  const heightPct =
    aspectMode === '9:16'
      ? Math.min(48, widthPct * 0.46)
      : Math.min(72, widthPct * 0.92);

  const marginX = 5;
  const marginTop = 7;
  const marginBottom = 9;

  let leftPct = (100 - widthPct) / 2;
  let topPct = marginTop;

  switch (pos) {
    case 'top_left':
      leftPct = marginX;
      topPct = marginTop;
      break;
    case 'top_right':
      leftPct = 100 - marginX - widthPct;
      topPct = marginTop;
      break;
    case 'center':
      leftPct = (100 - widthPct) / 2;
      topPct = (100 - heightPct) / 2;
      break;
    case 'bottom_left':
      leftPct = marginX;
      topPct = 100 - marginBottom - heightPct;
      break;
    case 'bottom_right':
      leftPct = 100 - marginX - widthPct;
      topPct = 100 - marginBottom - heightPct;
      break;
    default:
      leftPct = (100 - widthPct) / 2;
      topPct = marginTop;
      break;
  }

  return { leftPct, topPct, widthPct, heightPct, opacity };
}

export function recalculateSegmentTimeline(
  rawSegments: EditSegment[],
  options?: { preserveStartTimes?: boolean }
): {
  segments: EditSegment[];
  totalDuration: number;
} {
  if (options?.preserveStartTimes) {
    const sorted = [...rawSegments].sort((a, b) => a.start_time - b.start_time);
    let maxEnd = 0;
    const segments = sorted.map((seg, index) => {
      const safeDuration = Number(
        Math.min(12, Math.max(0.2, Number.isFinite(seg.duration) ? seg.duration : 3)).toFixed(2)
      );
      const startTime = Number(Math.max(0, Number.isFinite(seg.start_time) ? seg.start_time : 0).toFixed(2));
      const endTime = Number((startTime + safeDuration).toFixed(2));
      if (endTime > maxEnd) maxEnd = endTime;
      return {
        ...seg,
        segment_id: index + 1,
        start_time: startTime,
        end_time: endTime,
        duration: safeDuration,
        caption: {
          ...seg.caption,
          timing: normalizeTrackTiming(seg.caption.timing, safeDuration),
        },
        camera_motion: {
          ...seg.camera_motion,
          timing: normalizeTrackTiming(seg.camera_motion.timing, safeDuration),
        },
        b_roll: {
          ...seg.b_roll,
          timing: normalizeTrackTiming(seg.b_roll.timing, safeDuration),
        },
        sfx: {
          ...seg.sfx,
          timing: normalizeTrackTiming(seg.sfx.timing, safeDuration),
        },
      };
    });
    return {
      segments,
      totalDuration: Number(Math.max(1, maxEnd).toFixed(2)),
    };
  }

  let cursor = 0;
  const segments = rawSegments.map((seg, index) => {
    const safeDuration = Number(
      Math.min(12, Math.max(0.2, Number.isFinite(seg.duration) ? seg.duration : 3)).toFixed(2)
    );
    const startTime = Number(cursor.toFixed(2));
    const endTime = Number((startTime + safeDuration).toFixed(2));
    cursor = endTime;
    return {
      ...seg,
      segment_id: index + 1,
      start_time: startTime,
      end_time: endTime,
      duration: safeDuration,
      caption: {
        ...seg.caption,
        timing: normalizeTrackTiming(seg.caption.timing, safeDuration),
      },
      camera_motion: {
        ...seg.camera_motion,
        timing: normalizeTrackTiming(seg.camera_motion.timing, safeDuration),
      },
      b_roll: {
        ...seg.b_roll,
        timing: normalizeTrackTiming(seg.b_roll.timing, safeDuration),
      },
      sfx: {
        ...seg.sfx,
        timing: normalizeTrackTiming(seg.sfx.timing, safeDuration),
      },
    };
  });
  return {
    segments,
    totalDuration: Number(cursor.toFixed(2)),
  };
}

export interface PlanValidationSummary {
  totalSegments: number;
  avgDuration: number;
  allSegmentsInRange: boolean;
  allCaptionsWithinFourWords: boolean;
  brollCount: number;
  sfxCount: number;
}

export function validateEditingPlan(plan: EditingPlan): PlanValidationSummary {
  const segs = plan.segments;
  const totalSegments = segs.length;
  const avgDuration =
    totalSegments > 0
      ? Number((segs.reduce((sum, s) => sum + s.duration, 0) / totalSegments).toFixed(2))
      : 0;

  const allSegmentsInRange = segs.every((s) => s.duration >= 1.8 && s.duration <= 4.2);
  const allCaptionsWithinFourWords = segs.every((s) => countWords(s.caption.text) <= 4);
  const brollCount = segs.filter(
    (s) =>
      s.b_roll.needed &&
      (s.b_roll.stock_search_query_en.trim().length > 0 ||
        Boolean(s.b_roll.motion_graphic && s.b_roll.motion_graphic.template !== 'none'))
  ).length;
  const sfxCount = segs.filter((s) => s.sfx.type !== 'none').length;

  return {
    totalSegments,
    avgDuration,
    allSegmentsInRange,
    allCaptionsWithinFourWords,
    brollCount,
    sfxCount,
  };
}

export function applyStyleThemePackToPlan(
  plan: EditingPlan,
  themePackId: StyleThemePackId
): EditingPlan {
  const pack =
    STYLE_THEME_PACKS.find((p) => p.id === themePackId) || STYLE_THEME_PACKS[0];

  const segments: EditSegment[] = plan.segments.map((seg, idx) => {
    const nextCaption = {
      ...seg.caption,
      animation: pack.captionDefaults.animation,
      box_style: pack.captionDefaults.box_style,
      text_color: pack.captionDefaults.text_color,
      highlight_color: pack.captionDefaults.highlight_color,
      position: pack.captionDefaults.position,
    };

    const nextMotion = { ...seg.camera_motion };
    if (themePackId === 'apple_clean') {
      nextMotion.type = idx % 2 === 0 ? 'zoom_in' : 'static';
      nextMotion.intensity = 0.35;
    } else if (themePackId === 'documentary_editorial') {
      nextMotion.type = idx % 2 === 0 ? 'zoom_in' : 'static';
      nextMotion.intensity = 0.4;
    } else if (themePackId === 'saas_modern') {
      nextMotion.type = idx % 2 === 0 ? 'zoom_in' : 'zoom_out';
      nextMotion.intensity = 0.48;
    } else if (themePackId === 'viral_retention') {
      nextMotion.type = idx % 4 === 0 ? 'glitch' : idx % 2 === 0 ? 'zoom_in' : 'zoom_out';
      nextMotion.intensity = 0.72;
    }

    return {
      ...seg,
      caption: nextCaption,
      camera_motion: nextMotion,
    };
  });

  return {
    ...plan,
    selected_style: themePackId,
    style_profile: {
      ...pack.style_profile,
    },
    segments,
  };
}

export function applyStylePresetToPlan(plan: EditingPlan, styleId: string): EditingPlan {
  const themeMatch = STYLE_THEME_PACKS.find((p) => p.id === styleId);
  if (themeMatch) {
    return applyStyleThemePackToPlan(plan, themeMatch.id);
  }
  const preset = STYLE_PRESETS.find((p) => p.id === styleId);
  const highlightColor = preset?.accentHex || '#FACC15';
  const fontStyle =
    styleId === 'cinematic_doc' || styleId === 'storytelling_warm'
      ? 'Editorial Serif & Sans'
      : styleId === 'clean_minimal' || styleId === 'tutorial_step'
      ? 'Modern Geometric Sans'
      : styleId === 'news_breaking'
      ? 'Headline Condensed Sans'
      : 'Editorial Bold Sans';

  const segments: EditSegment[] = plan.segments.map((seg, idx) => {
    const nextCaption = { ...seg.caption };
    const nextMotion = { ...seg.camera_motion };
    const nextBroll = { ...seg.b_roll };
    let nextTransition = seg.transition ?? 'none';

    if (styleId === 'storytelling_warm') {
      nextCaption.position = 'lower_third';
      nextCaption.animation = 'fade_clean';
      nextCaption.box_style = 'none';
      nextMotion.type = idx % 2 === 0 ? 'zoom_in' : 'static';
      nextMotion.intensity = 0.4;
      nextTransition = 'crossfade';
    } else if (styleId === 'news_breaking') {
      nextCaption.position = 'lower_third';
      nextCaption.animation = 'punch_impact';
      nextCaption.box_style = idx % 3 === 0 ? 'accent_box' : 'dark_box';
      nextMotion.type = idx % 4 === 0 ? 'glitch' : idx % 2 === 0 ? 'zoom_in' : 'zoom_out';
      nextMotion.intensity = 0.7;
      nextTransition = idx % 3 === 0 ? 'whip_slide' : 'none';
    } else if (styleId === 'tutorial_step') {
      nextCaption.position = 'lower_third';
      nextCaption.animation = 'slide_up';
      nextCaption.box_style = 'dark_box';
      if (nextBroll.needed) {
        nextBroll.overlay = {
          mode: 'overlay',
          position: nextBroll.overlay?.position || 'top_center',
          scale: nextBroll.overlay?.scale ?? 0.56,
          opacity: nextBroll.overlay?.opacity ?? 1,
        };
      }
      nextTransition = 'none';
    } else if (styleId === 'finance_boardroom') {
      nextCaption.position = 'lower_third';
      nextCaption.animation = 'slide_up';
      nextCaption.box_style = 'dark_box';
      nextMotion.type = idx % 2 === 0 ? 'zoom_in' : 'zoom_out';
      nextMotion.intensity = 0.5;
      nextTransition = idx % 4 === 0 ? 'crossfade' : 'none';
    } else if (styleId === 'hormozi_kinetic') {
      nextCaption.position = 'center';
      nextCaption.animation = 'punch_impact';
      nextCaption.box_style = 'none';
      nextMotion.type = idx % 3 === 0 ? 'shake' : 'zoom_in';
      nextMotion.intensity = 0.8;
    } else if (styleId === 'cinematic_doc') {
      nextCaption.position = 'lower_third';
      nextCaption.animation = 'fade_clean';
      nextCaption.box_style = 'none';
      nextMotion.type = idx % 2 === 0 ? 'zoom_in' : 'static';
      nextMotion.intensity = 0.4;
      nextTransition = 'crossfade';
    } else if (styleId === 'clean_minimal') {
      nextCaption.position = 'lower_third';
      nextCaption.animation = 'slide_up';
      nextCaption.box_style = 'dark_box';
      nextMotion.type = idx % 2 === 0 ? 'zoom_in' : 'zoom_out';
      nextMotion.intensity = 0.4;
    } else if (styleId === 'viral_retention') {
      nextCaption.position = 'center';
      nextCaption.animation = 'pop_scale';
      nextCaption.box_style = 'none';
      nextMotion.type = idx % 4 === 0 ? 'glitch' : idx % 2 === 0 ? 'zoom_in' : 'zoom_out';
      nextMotion.intensity = 0.7;
    } else if (styleId === 'raymond_explainer') {
      nextCaption.position = 'lower_third';
      nextCaption.animation = 'pop_scale';
      nextCaption.box_style = 'dark_box';
    }

    return {
      ...seg,
      caption: nextCaption,
      camera_motion: nextMotion,
      b_roll: nextBroll,
      transition: nextTransition,
    };
  });

  return {
    ...plan,
    selected_style: styleId,
    style_profile: {
      font_style: fontStyle,
      primary_color: '#FFFFFF',
      highlight_color: highlightColor,
      pacing_rhythm: preset?.pacing || plan.style_profile.pacing_rhythm,
    },
    segments,
  };
}

export function parseImportedEditingPlan(rawText: string): EditingPlan {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const parsed = JSON.parse(cleaned) as Partial<EditingPlan>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.segments) || parsed.segments.length === 0) {
    throw new Error('Format JSON tidak valid: array "segments" harus ada dan tidak boleh kosong.');
  }

  const normalizedSegments: EditSegment[] = parsed.segments.map((rawSeg, idx) => {
    const dur = Math.min(12, Math.max(0.5, Number(rawSeg?.duration ?? 3)));
    const cap = rawSeg?.caption;
    const cam = rawSeg?.camera_motion;
    const broll = rawSeg?.b_roll;
    const sfx = rawSeg?.sfx;

    return {
      segment_id: idx + 1,
      start_time: Number(rawSeg?.start_time ?? 0),
      end_time: Number(rawSeg?.end_time ?? dur),
      duration: dur,
      transcript_excerpt: String(rawSeg?.transcript_excerpt ?? ''),
      intonation_mood: String(rawSeg?.intonation_mood ?? 'netral'),
      caption: {
        text: String(cap?.text ?? 'FOKUS SEKARANG').trim() || 'FOKUS SEKARANG',
        highlight_word: String(cap?.highlight_word ?? ''),
        animation: cap?.animation || 'pop_scale',
        position: cap?.position || 'lower_third',
        box_style: cap?.box_style || 'none',
        font_scale: typeof cap?.font_scale === 'number' ? cap.font_scale : DEFAULT_CAPTION_FONT_SCALE,
        text_color: typeof cap?.text_color === 'string' ? cap.text_color : undefined,
        highlight_color: typeof cap?.highlight_color === 'string' ? cap.highlight_color : undefined,
        timing: cap?.timing,
      },
      camera_motion: {
        type: cam?.type || 'static',
        intensity: Math.min(1, Math.max(0.1, Number(cam?.intensity ?? 0.6))),
        trigger_reason: String(cam?.trigger_reason ?? 'Penekanan visual'),
        timing: cam?.timing,
      },
      b_roll: {
        needed: Boolean(broll?.needed),
        stock_search_query_en: String(broll?.stock_search_query_en ?? ''),
        visual_note: String(broll?.visual_note ?? ''),
        motion_graphic: broll?.motion_graphic,
        overlay: broll?.overlay,
        timing: broll?.timing,
      },
      sfx: {
        type: sfx?.type || 'none',
        sync_point: sfx?.sync_point || 'start',
        volume_db: Number(sfx?.volume_db ?? -8),
        timing: sfx?.timing,
      },
      transition: rawSeg?.transition || 'none',
      playback_rate: typeof rawSeg?.playback_rate === 'number' ? rawSeg.playback_rate : 1,
    };
  });

  const hasExplicitGaps = normalizedSegments.some((s, i) => {
    if (i === 0) return s.start_time > 0.05;
    const prevEnd = Number((normalizedSegments[i - 1].start_time + normalizedSegments[i - 1].duration).toFixed(2));
    return Math.abs(s.start_time - prevEnd) > 0.05;
  });
  const { segments } = recalculateSegmentTimeline(normalizedSegments, {
    preserveStartTimes: hasExplicitGaps,
  });

  const normalizedClips: VideoClip[] | undefined = Array.isArray(parsed.video_clips)
    ? parsed.video_clips
        .filter((c) => c && typeof c === 'object')
        .map((c, idx) => {
          const sourceStart = Math.max(0, Number(c.source_start ?? 0));
          const duration = Math.max(0.3, Number(c.duration ?? 3));
          const rate = typeof c.playback_rate === 'number' && c.playback_rate > 0 ? c.playback_rate : 1;
          const sourceEnd =
            typeof c.source_end === 'number' && c.source_end > sourceStart
              ? Number(c.source_end)
              : Number((sourceStart + duration * rate).toFixed(2));
          return {
            clip_id: Number(c.clip_id ?? idx + 1),
            timeline_start: Math.max(0, Number(c.timeline_start ?? 0)),
            duration: Number(duration.toFixed(2)),
            source_start: Number(sourceStart.toFixed(2)),
            source_end: Number(sourceEnd.toFixed(2)),
            playback_rate: rate,
            speed_curve: c.speed_curve,
            preserve_pitch: c.preserve_pitch,
            muted: Boolean(c.muted),
            label: typeof c.label === 'string' ? c.label : `Footage #${idx + 1}`,
            ...(typeof c.layer === 'number' && c.layer > 0 ? { layer: Math.floor(c.layer) } : {}),
            ...(typeof c.media_id === 'string' && c.media_id ? { media_id: c.media_id } : {}),
            ...(typeof c.media_name === 'string' && c.media_name ? { media_name: c.media_name } : {}),
            ...(c.overlay && typeof c.overlay === 'object' ? { overlay: c.overlay } : {}),
            ...(typeof c.crop_x === 'number' && Number.isFinite(c.crop_x)
              ? { crop_x: Math.min(100, Math.max(0, c.crop_x)) }
              : {}),
          };
        })
    : undefined;

  const normalizedFootageLayers: FootageTrackMeta[] | undefined = Array.isArray(parsed.footage_layers)
    ? parsed.footage_layers
        .filter((l) => l && typeof l === 'object')
        .map((l) => {
          const layerIdx = Math.max(0, Math.floor(Number(l.layer ?? 0)));
          return {
            layer: layerIdx,
            name: typeof l.name === 'string' && l.name.trim() ? l.name.trim() : getDefaultFootageLayerName(layerIdx),
            visible: l.visible !== false,
            muted: Boolean(l.muted),
          };
        })
    : undefined;

  const styleId = String(parsed.selected_style || 'raymond_explainer');
  const preset = STYLE_PRESETS.find((p) => p.id === styleId);

  const draftPlan: EditingPlan = {
    selected_style: styleId,
    video_summary: String(parsed.video_summary || 'Rencana editing hasil impor JSON.'),
    total_duration_sec: Number(parsed.total_duration_sec || 1),
    style_profile: parsed.style_profile || {
      font_style: 'Editorial Bold Sans',
      primary_color: '#FFFFFF',
      highlight_color: preset?.accentHex || '#FACC15',
      pacing_rhythm: preset?.pacing || '2.5–3.5 detik / potong',
    },
    segments,
    video_clips: normalizedClips,
    ...(normalizedFootageLayers ? { footage_layers: normalizedFootageLayers } : {}),
    color_filter: parsed.color_filter,
    audio_mix: parsed.audio_mix,
    video_rotation:
      parsed.video_rotation === 90 ||
      parsed.video_rotation === 180 ||
      parsed.video_rotation === 270
        ? parsed.video_rotation
        : 0,
    aspect_mode:
      parsed.aspect_mode === '16:9' || parsed.aspect_mode === '9:16'
        ? parsed.aspect_mode
        : undefined,
    ...(normalizeCharacterAnchorRef(parsed.character_profile)
      ? { character_profile: normalizeCharacterAnchorRef(parsed.character_profile) }
      : {}),
  };

  return {
    ...draftPlan,
    total_duration_sec: computePlanTotalDuration(draftPlan),
  };
}
