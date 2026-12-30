import {
  STYLE_PRESETS,
  type CameraMotionType,
  type EditSegment,
  type EditingPlan,
  type SfxType,
  type VideoClip,
} from '../types/editor';
import type { ClipperTranscriptCue, ViralClipCandidate } from './clipperSrt';

export const CLIPPER_AUTO_PAD_START_SEC = 0.15;
export const CLIPPER_AUTO_PAD_END_SEC = 0.25;
const STOP_WORDS = new Set([
  'dan',
  'yang',
  'di',
  'ke',
  'dari',
  'ini',
  'itu',
  'untuk',
  'dengan',
  'pada',
  'adalah',
  'atau',
  'juga',
  'bisa',
  'akan',
  'kalau',
  'karena',
  'jadi',
  'saja',
  'the',
  'and',
  'for',
  'that',
  'this',
  'with',
  'from',
  'your',
  'into',
  'have',
]);

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function pickHighlightWord(text: string): string {
  const words = text
    .replace(/[^\p{L}\p{N}\s%-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
  if (words.length === 0) return '';

  const numericWord = words.find((w) => /\d/.test(w));
  if (numericWord) return numericWord;

  const contentWords = words.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
  const pool = contentWords.length > 0 ? contentWords : words;
  return pool.reduce((best, curr) => (curr.length > best.length ? curr : best), pool[0]);
}

function toShortCaption(text: string, maxWords = 4): string {
  const words = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return '';
  return words.slice(0, maxWords).join(' ');
}

function splitTextIntoChunks(text: string, maxWords = 4): string[] {
  const words = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return [];
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords).join(' '));
  }
  return chunks;
}

interface RawWindow {
  startSec: number;
  endSec: number;
  text: string;
}

/**
 * Normalizes overlapping cues inside [paddedStart, paddedEnd] into clean 2–4s segment
 * windows shifted relative to 0, each with concise caption text (<= 4 words).
 */
function buildSegmentWindows(
  cues: ClipperTranscriptCue[],
  paddedStart: number,
  paddedEnd: number,
  duration: number
): RawWindow[] {
  const relevant = cues
    .filter((c) => c.endSec > paddedStart + 0.05 && c.startSec < paddedEnd - 0.05)
    .map((c) => ({
      startSec: Math.max(0, c.startSec - paddedStart),
      endSec: Math.min(duration, c.endSec - paddedStart),
      text: c.text.trim(),
    }))
    .filter((c) => c.endSec - c.startSec >= 0.25 && c.text.length > 0);

  if (relevant.length === 0) {
    const count = Math.max(1, Math.round(duration / 3.2));
    const step = duration / count;
    return Array.from({ length: count }, (_, idx) => ({
      startSec: round2(idx * step),
      endSec: round2(idx === count - 1 ? duration : (idx + 1) * step),
      text: '',
    }));
  }

  // Sub-split long cues (> 4.5s) by 4-word caption chunks so captions stay punchy & synced
  const splitCues: RawWindow[] = [];
  for (const c of relevant) {
    const cueDur = c.endSec - c.startSec;
    const words = c.text.split(/\s+/).filter(Boolean);
    if (cueDur > 4.5 || words.length > 8) {
      const targetChunks = Math.max(
        2,
        Math.min(
          Math.ceil(words.length / 4),
          Math.max(2, Math.floor(cueDur / 2.2))
        )
      );
      const wordsPerSlice = Math.max(1, Math.ceil(words.length / targetChunks));
      const slices: string[] = [];
      for (let i = 0; i < words.length; i += wordsPerSlice) {
        slices.push(words.slice(i, i + wordsPerSlice).join(' '));
      }
      const sliceDur = cueDur / Math.max(1, slices.length);
      slices.forEach((sliceText, idx) => {
        splitCues.push({
          startSec: c.startSec + idx * sliceDur,
          endSec: idx === slices.length - 1 ? c.endSec : c.startSec + (idx + 1) * sliceDur,
          text: sliceText,
        });
      });
    } else {
      splitCues.push(c);
    }
  }

  // Merge overly short consecutive cues (< 1.8s) into 2–4s rhythmic blocks
  const merged: RawWindow[] = [];
  for (const item of splitCues) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.endSec - prev.startSec < 1.8 &&
      item.endSec - prev.startSec <= 4.0
    ) {
      prev.endSec = item.endSec;
      prev.text = `${prev.text} ${item.text}`.trim();
    } else {
      merged.push({ ...item });
    }
  }

  // Enforce clean monotonic coverage within [0, duration]
  return merged.map((w, idx) => {
    const startSec = round2(idx === 0 ? Math.max(0, w.startSec) : Math.max(merged[idx - 1].endSec, w.startSec));
    const rawEnd = idx === merged.length - 1 ? Math.min(duration, Math.max(startSec + 0.6, w.endSec)) : w.endSec;
    const endSec = round2(Math.min(duration, Math.max(startSec + 0.5, rawEnd)));
    return { startSec, endSec, text: w.text };
  });
}

export interface BuildClipPlanInput {
  candidate: ViralClipCandidate;
  cues: ClipperTranscriptCue[];
  sourceDurationSec: number;
  cropX?: number;
  sourceVideoName?: string;
}

export interface BuildClipPlanOutput {
  plan: EditingPlan;
  transcript: string;
  targetDuration: number;
}

/**
 * Converts a detected ViralClipCandidate into a standard, non-destructive CutFlow EditingPlan:
 * 1) Applies auto-padding (start - 0.15s, end + 0.25s) clamped to [0, sourceDurationSec].
 * 2) Uses a single trimmed VideoClip referencing the shared source video with horizontal crop_x.
 * 3) Builds clean 2–4s segments shifted relative to 0 with short captions (<= 4 words).
 * 4) Applies an automatic hook treatment on segment #1 (zoom_in + pop_scale + pop SFX).
 */
export function buildEditingPlanFromViralClip({
  candidate,
  cues,
  sourceDurationSec,
  cropX = 50,
  sourceVideoName,
}: BuildClipPlanInput): BuildClipPlanOutput {
  const safeCropX = Number.isFinite(cropX) ? Math.min(100, Math.max(0, Math.round(cropX))) : 50;
  const maxDur = Number.isFinite(sourceDurationSec) && sourceDurationSec > 0 ? sourceDurationSec : 0;

  const rawStart = Number.isFinite(candidate.start_sec) ? Math.max(0, candidate.start_sec) : 0;
  const rawEnd = Number.isFinite(candidate.end_sec) ? Math.max(rawStart + 5, candidate.end_sec) : rawStart + 35;

  const paddedStart = round2(Math.max(0, rawStart - CLIPPER_AUTO_PAD_START_SEC));
  const paddedEnd = round2(
    maxDur > 0
      ? Math.min(maxDur, Math.max(paddedStart + 2, rawEnd + CLIPPER_AUTO_PAD_END_SEC))
      : rawEnd + CLIPPER_AUTO_PAD_END_SEC
  );
  const duration = round2(Math.max(2, paddedEnd - paddedStart));

  const validStylePreset =
    STYLE_PRESETS.find((p) => p.id === candidate.suggested_style) ||
    STYLE_PRESETS.find((p) => p.id === 'podcast_clip') ||
    STYLE_PRESETS[0];

  const accentHex = validStylePreset.accentHex || '#FACC15';

  const videoClip: VideoClip = {
    clip_id: 1,
    timeline_start: 0,
    duration,
    source_start: paddedStart,
    source_end: paddedEnd,
    playback_rate: 1,
    crop_x: safeCropX,
    label: (candidate.title || 'Klip Viral').slice(0, 48),
  };

  const windows = buildSegmentWindows(cues, paddedStart, paddedEnd, duration);
  const segments: EditSegment[] = windows.map((win, idx) => {
    const segNum = idx + 1;
    const isHook = idx === 0;
    const segDur = round2(Math.max(0.5, win.endSec - win.startSec));

    const excerpt = win.text || (isHook ? candidate.hook_text || candidate.title : '');
    const captionChunks = splitTextIntoChunks(excerpt, 4);
    const captionText = toShortCaption(captionChunks[0] || candidate.title || '', 4);
    const highlightWord = pickHighlightWord(captionText);

    const motionType: CameraMotionType = isHook
      ? 'zoom_in'
      : segNum % 4 === 0
      ? 'zoom_in'
      : 'static';
    const sfxType: SfxType = isHook
      ? 'pop'
      : segNum % 5 === 0
      ? 'whoosh'
      : 'none';

    return {
      segment_id: segNum,
      start_time: round2(win.startSec),
      end_time: round2(win.endSec),
      duration: segDur,
      transcript_excerpt: excerpt,
      intonation_mood: isHook ? 'hook_tegas' : 'natural',
      caption: {
        text: captionText,
        highlight_word: highlightWord,
        animation: isHook ? 'pop_scale' : 'slide_up',
        position: 'center',
        box_style: isHook ? 'accent_box' : 'outline_thick',
        text_case: validStylePreset.captionCase === 'uppercase' ? 'uppercase' : 'original',
        text_color: '#FFFFFF',
        highlight_color: isHook ? '#FACC15' : accentHex,
      },
      camera_motion: {
        type: motionType,
        intensity: isHook ? 0.7 : motionType === 'zoom_in' ? 0.35 : 0,
        trigger_reason: isHook
          ? 'Auto-hook 3 detik pertama (AI Clipper)'
          : motionType === 'zoom_in'
          ? 'Aksen ritme retensi pembicara'
          : 'Framing tenang mengikuti ucapan',
      },
      b_roll: {
        needed: false,
        stock_search_query_en: '',
        visual_note: '',
      },
      sfx: {
        type: sfxType,
        sync_point: isHook ? 'start' : 'transition',
        volume_db: isHook ? -8 : -14,
      },
      transition: isHook ? 'none' : segNum % 4 === 0 ? 'crossfade' : 'none',
    };
  });

  const fullTranscript = windows
    .map((w) => w.text)
    .filter(Boolean)
    .join(' ')
    .trim();

  const plan: EditingPlan = {
    selected_style: validStylePreset.id,
    video_summary: `${candidate.title || 'Klip Viral'}${sourceVideoName ? ` — dari ${sourceVideoName.replace(/\.[^/.]+$/, '')}` : ''}`.slice(0, 140),
    total_duration_sec: duration,
    aspect_mode: '9:16',
    style_profile: {
      font_style: 'Editorial Bold Sans',
      primary_color: '#FFFFFF',
      highlight_color: accentHex,
      pacing_rhythm: validStylePreset.pacing || '2.5–3.5 detik / potong',
      theme_pack: validStylePreset.id === 'clean_minimal' ? 'apple_clean' : 'viral_retention',
      card_style: validStylePreset.id === 'clean_minimal' ? 'glass_clean' : 'bold_kinetic',
    },
    segments,
    video_clips: [videoClip],
  };

  return {
    plan,
    transcript: fullTranscript || candidate.excerpt_summary || candidate.hook_text || '',
    targetDuration: Math.round(duration),
  };
}
