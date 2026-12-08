import type { EditingPlan, EditSegment } from '../types/editor';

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

export function recalculateSegmentTimeline(rawSegments: EditSegment[]): {
  segments: EditSegment[];
  totalDuration: number;
} {
  let cursor = 0;
  const segments = rawSegments.map((seg, index) => {
    const safeDuration = Number(
      Math.min(10, Math.max(1, Number.isFinite(seg.duration) ? seg.duration : 3)).toFixed(2)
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
