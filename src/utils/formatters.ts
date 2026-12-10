import {
  COLOR_FILTER_PRESETS,
  DEFAULT_CAPTION_FONT_SCALE,
  STYLE_PRESETS,
  type BRollOverlayConfig,
  type ColorFilterConfig,
  type EditingPlan,
  type EditSegment,
  type TrackTimingWindow,
} from '../types/editor';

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
  const clamped = clampTrackTiming(timing, segDuration);
  if (!clamped.isTrimmed) return undefined;
  return { offset_sec: clamped.offset, duration_sec: clamped.duration };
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

export function recalculateSegmentTimeline(rawSegments: EditSegment[]): {
  segments: EditSegment[];
  totalDuration: number;
} {
  let cursor = 0;
  const segments = rawSegments.map((seg, index) => {
    const safeDuration = Number(
      Math.min(12, Math.max(0.5, Number.isFinite(seg.duration) ? seg.duration : 3)).toFixed(2)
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

export function applyStylePresetToPlan(plan: EditingPlan, styleId: string): EditingPlan {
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

  const { segments, totalDuration } = recalculateSegmentTimeline(normalizedSegments);
  const styleId = String(parsed.selected_style || 'raymond_explainer');
  const preset = STYLE_PRESETS.find((p) => p.id === styleId);

  return {
    selected_style: styleId,
    video_summary: String(parsed.video_summary || 'Rencana editing hasil impor JSON.'),
    total_duration_sec: totalDuration,
    style_profile: parsed.style_profile || {
      font_style: 'Editorial Bold Sans',
      primary_color: '#FFFFFF',
      highlight_color: preset?.accentHex || '#FACC15',
      pacing_rhythm: preset?.pacing || '2.5–3.5 detik / potong',
    },
    segments,
    color_filter: parsed.color_filter,
    audio_mix: parsed.audio_mix,
  };
}
