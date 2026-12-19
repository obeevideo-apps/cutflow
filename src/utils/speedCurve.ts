import type { SpeedCurvePreset, VideoClip } from '../types/editor';

export interface SpeedCurvePoint {
  t: number; // 0..1 normalized timeline position inside clip
  m: number; // relative speed multiplier applied to base playback_rate
}

export interface SpeedCurvePresetDef {
  id: SpeedCurvePreset;
  label: string;
  description: string;
  points: SpeedCurvePoint[];
}

export const MIN_PLAYBACK_RATE = 0.25;
export const MAX_PLAYBACK_RATE = 4;

export const SPEED_QUICK_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;

export const SPEED_CURVE_PRESETS: SpeedCurvePresetDef[] = [
  {
    id: 'normal',
    label: 'Normal',
    description: 'Kecepatan konstan dari awal sampai akhir.',
    points: [
      { t: 0, m: 1 },
      { t: 1, m: 1 },
    ],
  },
  {
    id: 'montage',
    label: 'Montage',
    description: 'Lambat di awal, cepat di tengah, melambat lagi.',
    points: [
      { t: 0, m: 0.75 },
      { t: 0.28, m: 2.2 },
      { t: 0.55, m: 0.65 },
      { t: 0.8, m: 2.1 },
      { t: 1, m: 0.8 },
    ],
  },
  {
    id: 'hero',
    label: 'Hero',
    description: 'Dramatis: cepat → slow-mo di puncak → cepat.',
    points: [
      { t: 0, m: 2.0 },
      { t: 0.35, m: 0.45 },
      { t: 0.65, m: 0.45 },
      { t: 1, m: 2.0 },
    ],
  },
  {
    id: 'bullet',
    label: 'Bullet',
    description: 'Cepat lalu melambat tajam seperti efek waktu berhenti.',
    points: [
      { t: 0, m: 2.2 },
      { t: 0.3, m: 0.55 },
      { t: 0.85, m: 0.4 },
      { t: 1, m: 0.7 },
    ],
  },
  {
    id: 'jump_cut',
    label: 'Jump Cut',
    description: 'Akselerasi berirama untuk transisi energik.',
    points: [
      { t: 0, m: 1.0 },
      { t: 0.22, m: 2.6 },
      { t: 0.45, m: 0.8 },
      { t: 0.72, m: 2.8 },
      { t: 1, m: 0.9 },
    ],
  },
  {
    id: 'flash_in',
    label: 'Flash In',
    description: 'Masuk cepat lalu melambat stabil.',
    points: [
      { t: 0, m: 3.0 },
      { t: 0.3, m: 1.0 },
      { t: 1, m: 1.0 },
    ],
  },
  {
    id: 'flash_out',
    label: 'Flash Out',
    description: 'Stabil lalu melesat cepat di akhir klip.',
    points: [
      { t: 0, m: 1.0 },
      { t: 0.7, m: 1.0 },
      { t: 1, m: 3.0 },
    ],
  },
];

export function clampPlaybackRate(rate: number | undefined | null): number {
  if (!Number.isFinite(rate)) return 1;
  return Math.max(MIN_PLAYBACK_RATE, Math.min(MAX_PLAYBACK_RATE, Number(rate)));
}

export function getSpeedCurveDef(curve?: SpeedCurvePreset | null): SpeedCurvePresetDef {
  return (
    SPEED_CURVE_PRESETS.find((p) => p.id === curve) ?? SPEED_CURVE_PRESETS[0]
  );
}

function interpolateMultiplier(points: SpeedCurvePoint[], tFrac: number): number {
  const t = Math.max(0, Math.min(1, tFrac));
  if (points.length === 0) return 1;
  if (t <= points[0].t) return points[0].m;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (t <= curr.t) {
      const span = Math.max(0.0001, curr.t - prev.t);
      const local = (t - prev.t) / span;
      // Smooth cosine easing between control points (matches CapCut curve feel)
      const smooth = 0.5 - 0.5 * Math.cos(Math.PI * local);
      return prev.m + (curr.m - prev.m) * smooth;
    }
  }
  return points[points.length - 1].m;
}

export function evaluateSpeedRateAtProgress(
  baseRate: number | undefined,
  curve: SpeedCurvePreset | undefined,
  progressFrac: number
): number {
  const base = clampPlaybackRate(baseRate);
  if (!curve || curve === 'normal') return base;
  const def = getSpeedCurveDef(curve);
  const mult = interpolateMultiplier(def.points, progressFrac);
  return clampPlaybackRate(base * mult);
}

const INTEGRATION_STEPS = 64;

function buildIntegralTable(
  baseRate: number | undefined,
  curve: SpeedCurvePreset | undefined
): { cumulative: number[]; total: number } {
  const cumulative = new Array<number>(INTEGRATION_STEPS + 1);
  cumulative[0] = 0;
  let sum = 0;
  const step = 1 / INTEGRATION_STEPS;
  for (let i = 0; i < INTEGRATION_STEPS; i++) {
    const mid = (i + 0.5) * step;
    const r = evaluateSpeedRateAtProgress(baseRate, curve, mid);
    sum += r * step;
    cumulative[i + 1] = sum;
  }
  return { cumulative, total: Math.max(0.0001, sum) };
}

export function computeAverageSpeedRate(
  baseRate: number | undefined,
  curve: SpeedCurvePreset | undefined
): number {
  const base = clampPlaybackRate(baseRate);
  if (!curve || curve === 'normal') return base;
  return buildIntegralTable(base, curve).total;
}

export function computeClipDurationForSpeed(
  sourceSpanSec: number,
  baseRate: number | undefined,
  curve: SpeedCurvePreset | undefined,
  minDuration = 0.2
): number {
  const span = Math.max(0.1, sourceSpanSec);
  const avg = computeAverageSpeedRate(baseRate, curve);
  return Number(Math.max(minDuration, span / avg).toFixed(2));
}

export function getClipPlaybackStateAtTime(
  clip: Pick<VideoClip, 'timeline_start' | 'duration' | 'source_start' | 'source_end' | 'playback_rate' | 'speed_curve' | 'preserve_pitch'>,
  timelineTime: number
): { rate: number; sourceTime: number } {
  const baseRate = clampPlaybackRate(clip.playback_rate);
  const dur = Math.max(0.05, clip.duration);
  const elapsed = Math.max(0, Math.min(dur, timelineTime - clip.timeline_start));
  const progress = elapsed / dur;
  const curve = clip.speed_curve;

  if (!curve || curve === 'normal') {
    return {
      rate: baseRate,
      sourceTime: clip.source_start + elapsed * baseRate,
    };
  }

  const { cumulative, total } = buildIntegralTable(baseRate, curve);
  const pos = progress * INTEGRATION_STEPS;
  const idx = Math.min(INTEGRATION_STEPS - 1, Math.floor(pos));
  const frac = pos - idx;
  const integrated = cumulative[idx] + (cumulative[idx + 1] - cumulative[idx]) * frac;
  const sourceSpan = Math.max(0.05, clip.source_end - clip.source_start);
  const sourceOffset = (integrated / total) * sourceSpan;

  return {
    rate: evaluateSpeedRateAtProgress(baseRate, curve, progress),
    sourceTime: clip.source_start + sourceOffset,
  };
}

export function getClipTimelineTimeFromSource(
  clip: Pick<VideoClip, 'timeline_start' | 'duration' | 'source_start' | 'source_end' | 'playback_rate' | 'speed_curve'>,
  sourceTime: number
): number {
  const baseRate = clampPlaybackRate(clip.playback_rate);
  const curve = clip.speed_curve;
  if (!curve || curve === 'normal') {
    return clip.timeline_start + (sourceTime - clip.source_start) / baseRate;
  }

  const sourceSpan = Math.max(0.05, clip.source_end - clip.source_start);
  const relSource = Math.max(0, Math.min(1, (sourceTime - clip.source_start) / sourceSpan));
  const { cumulative, total } = buildIntegralTable(baseRate, curve);
  const target = relSource * total;

  let lo = 0;
  let hi = INTEGRATION_STEPS;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] <= target) lo = mid;
    else hi = mid;
  }
  const segSpan = Math.max(0.00001, cumulative[hi] - cumulative[lo]);
  const frac = (target - cumulative[lo]) / segSpan;
  const progress = (lo + frac) / INTEGRATION_STEPS;
  return clip.timeline_start + progress * clip.duration;
}

export function buildSpeedCurveSvgPath(
  points: SpeedCurvePoint[],
  width = 72,
  height = 28,
  pad = 3
): string {
  const minM = 0.25;
  const maxM = 3.2;
  const mapX = (t: number) => pad + t * (width - pad * 2);
  const mapY = (m: number) => {
    const norm = Math.max(0, Math.min(1, (m - minM) / (maxM - minM)));
    return height - pad - norm * (height - pad * 2);
  };
  const samples = 24;
  let d = '';
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const m = interpolateMultiplier(points, t);
    const x = mapX(t).toFixed(1);
    const y = mapY(m).toFixed(1);
    d += i === 0 ? `M ${x} ${y}` : ` L ${x} ${y}`;
  }
  return d;
}

export function applyVideoPreservesPitch(
  video: HTMLVideoElement,
  preservePitch: boolean
): void {
  const v = video as HTMLVideoElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  try {
    if ('preservesPitch' in v) v.preservesPitch = preservePitch;
    if ('mozPreservesPitch' in v) v.mozPreservesPitch = preservePitch;
    if ('webkitPreservesPitch' in v) v.webkitPreservesPitch = preservePitch;
  } catch {
    // Ignore unsupported browser flags
  }
}
