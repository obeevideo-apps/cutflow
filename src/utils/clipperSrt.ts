export interface ClipperTranscriptCue {
  id: number;
  startSec: number;
  endSec: number;
  text: string;
}

export interface ViralClipCandidate {
  id: string;
  title: string;
  hook_text: string;
  start_sec: number;
  end_sec: number;
  viral_score: number;
  reason_id: string;
  suggested_style: string;
  excerpt_summary: string;
}

export function parseTimestampToSec(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
    return Math.max(0, h * 3600 + m * 60 + s);
  }
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (!Number.isFinite(m) || !Number.isFinite(s)) return null;
    return Math.max(0, m * 60 + s);
  }
  return null;
}

function stripSubtitleMarkup(text: string): string {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\{\\[^}]+\}/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim();
}

/**
 * Pure client-side SRT / WebVTT parser.
 * Zero API cost, instant execution, resilient to blank lines, cue numbers,
 * NOTE/STYLE blocks, and both comma (SRT) and dot (VTT) millisecond separators.
 */
export function parseSrtOrVtt(rawText: string): ClipperTranscriptCue[] {
  const normalized = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: ClipperTranscriptCue[] = [];
  const timeRangeRe = /^((?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[,.]\d{1,3})/;

  for (const rawBlock of blocks) {
    const lines = rawBlock
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    // Skip WebVTT header / metadata blocks
    const firstUpper = lines[0].toUpperCase();
    if (
      firstUpper.startsWith('WEBVTT') ||
      firstUpper.startsWith('NOTE') ||
      firstUpper.startsWith('STYLE') ||
      firstUpper.startsWith('REGION')
    ) {
      continue;
    }

    const timingIdx = lines.findIndex((l) => timeRangeRe.test(l));
    if (timingIdx === -1) continue;

    const match = lines[timingIdx].match(timeRangeRe);
    if (!match) continue;

    const startSec = parseTimestampToSec(match[1]);
    const endSec = parseTimestampToSec(match[2]);
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const textLines = lines.slice(timingIdx + 1);
    const text = stripSubtitleMarkup(textLines.join(' '));
    if (!text) continue;

    cues.push({
      id: cues.length + 1,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      text,
    });
  }

  cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  return cues.map((cue, idx) => ({ ...cue, id: idx + 1 }));
}

export function formatSecShort(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, Math.round(sec)) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatCuesAsTimestampedText(cues: ClipperTranscriptCue[]): string {
  return cues
    .map(
      (c) =>
        `[${formatSecShort(c.startSec)} - ${formatSecShort(c.endSec)}] (${c.startSec.toFixed(1)}s–${c.endSec.toFixed(1)}s) ${c.text}`
    )
    .join('\n');
}

export function cuesFromExtractedSegments(
  segments: Array<{
    start_time: number;
    end_time: number;
    transcript_excerpt?: string;
    caption_text?: string;
  }>
): ClipperTranscriptCue[] {
  const cues: ClipperTranscriptCue[] = [];
  for (const seg of segments) {
    const startSec = Number(seg.start_time);
    const endSec = Number(seg.end_time);
    const text = stripSubtitleMarkup(seg.transcript_excerpt || seg.caption_text || '');
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec || !text) {
      continue;
    }
    cues.push({
      id: cues.length + 1,
      startSec: Number(Math.max(0, startSec).toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      text,
    });
  }
  cues.sort((a, b) => a.startSec - b.startSec);
  return cues.map((cue, idx) => ({ ...cue, id: idx + 1 }));
}

export function getCuesTotalDurationSec(cues: ClipperTranscriptCue[]): number {
  if (cues.length === 0) return 0;
  return cues.reduce((max, c) => Math.max(max, c.endSec), 0);
}
