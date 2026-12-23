import type { CaptionTextCase, EditingPlan } from '../types/editor';

export type NarratorVoiceId = 'arya' | 'nadia' | 'bima' | 'siti' | 'raka' | 'laras';

export interface NarratorVoiceOption {
  id: NarratorVoiceId;
  label: string;
  voiceName: string;
  hint: string;
}

export const NARRATOR_VOICES: NarratorVoiceOption[] = [
  { id: 'arya', label: 'Arya — Energik & Ramah', voiceName: 'Puck', hint: 'Reels & promo cepat' },
  { id: 'nadia', label: 'Nadia — Profesional & Jelas', voiceName: 'Kore', hint: 'Edukasi & bisnis' },
  { id: 'bima', label: 'Bima — Berat & Elegan', voiceName: 'Charon', hint: 'Brand premium' },
  { id: 'siti', label: 'Siti — Santai & Hangat', voiceName: 'Zephyr', hint: 'Storytelling produk' },
  { id: 'raka', label: 'Raka — Tegas & Informatif', voiceName: 'Fenrir', hint: 'Review & penjelasan' },
  {
    id: 'laras',
    label: 'Laras — Lembut & Persuasif',
    voiceName: 'Aoede',
    hint: 'Skincare, herbal & lifestyle',
  },
];

export const DEFAULT_NARRATOR_VOICE_ID: NarratorVoiceId = 'nadia';

/** Exact -10 dB multiplier (10^(-10/20)) for Auto-Ducking BGM while narrator speaks */
export const NARRATOR_DUCK_FACTOR = Math.pow(10, -10 / 20);

export interface NarratorClip {
  segmentId: number;
  blob: Blob;
  url: string;
  durationSec: number;
  voiceId: NarratorVoiceId;
  text: string;
}

export const CAPTION_TEXT_CASE_OPTIONS: Array<{ value: CaptionTextCase; label: string }> = [
  { value: 'original', label: 'Sesuai ketikan' },
  { value: 'uppercase', label: 'UPPERCASE' },
  { value: 'sentence', label: 'Sentence case' },
  { value: 'capitalize', label: 'Capitalize' },
];

export function applyCaptionTextCase(text: string, textCase?: CaptionTextCase): string {
  if (!text) return '';
  switch (textCase) {
    case 'uppercase':
      return text.toUpperCase();
    case 'sentence': {
      const lower = text.toLowerCase();
      return lower.replace(/(^\s*|[.!?]\s+)([a-zà-öø-ÿ])/gi, (m) => m.toUpperCase());
    }
    case 'capitalize':
      return text
        .toLowerCase()
        .replace(/(^|\s+)([a-zà-öø-ÿ])/g, (_all, space: string, ch: string) => `${space}${ch.toUpperCase()}`);
    case 'original':
    default:
      return text;
  }
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function readWavDurationFromBytes(bytes: Uint8Array): number | null {
  if (bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') return null;
  const byteRate = view.getUint32(28, true);
  if (!byteRate) return null;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const size = view.getUint32(offset + 4, true);
    if (id === 'data') {
      return Number((size / byteRate).toFixed(3));
    }
    offset += 8 + size;
  }
  return null;
}

export async function synthesizeNarratorSegment(
  segmentId: number,
  text: string,
  voiceId: NarratorVoiceId
): Promise<NarratorClip> {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('Teks caption segmen ini masih kosong.');
  }

  const res = await fetch('/api/tts-narrator', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: cleanText,
      voiceId,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    audioBase64?: string;
    mimeType?: string;
    voiceId?: NarratorVoiceId;
    durationSec?: number;
    error?: string;
  };

  if (!res.ok || !data.audioBase64) {
    throw new Error(data.error || 'Gagal membuat suara narator AI.');
  }

  const bytes = base64ToUint8Array(data.audioBase64);
  const mimeType = data.mimeType || 'audio/wav';
  const arrayCopy = new Uint8Array(bytes.byteLength);
  arrayCopy.set(bytes);
  const blob = new Blob([arrayCopy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const headerDur = readWavDurationFromBytes(bytes);
  const durationSec = Math.max(0.2, headerDur ?? Number(data.durationSec || 1.5));

  return {
    segmentId,
    blob,
    url,
    durationSec,
    voiceId: data.voiceId || voiceId,
    text: cleanText,
  };
}

export function isNarratorSpeakingAtTime(
  plan: EditingPlan | null,
  clips: Record<number, NarratorClip> | undefined,
  timeSec: number
): boolean {
  if (!plan || !clips) return false;
  for (let i = 0; i < plan.segments.length; i++) {
    const seg = plan.segments[i];
    const clip = clips[seg.segment_id];
    if (!clip) continue;
    const elapsed = timeSec - seg.start_time;
    if (elapsed >= 0 && elapsed < clip.durationSec) {
      return true;
    }
  }
  return false;
}

export function findActiveNarratorAtTime(
  plan: EditingPlan | null,
  clips: Record<number, NarratorClip> | undefined,
  timeSec: number
): { clip: NarratorClip; offsetSec: number } | null {
  if (!plan || !clips) return null;
  for (let i = 0; i < plan.segments.length; i++) {
    const seg = plan.segments[i];
    const clip = clips[seg.segment_id];
    if (!clip) continue;
    const elapsed = timeSec - seg.start_time;
    if (elapsed >= 0 && elapsed < clip.durationSec - 0.02) {
      return { clip, offsetSec: elapsed };
    }
  }
  return null;
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function extractPcmFromWav(bytes: Uint8Array): { pcm: Int16Array; sampleRate: number } | null {
  if (bytes.length < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (riff !== 'RIFF' || wave !== 'WAVE') return null;

  const sampleRate = view.getUint32(24, true) || 24000;
  const channels = view.getUint16(22, true) || 1;
  const bits = view.getUint16(34, true) || 16;
  if (bits !== 16) return null;

  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const size = view.getUint32(offset + 4, true);
    if (id === 'data') {
      const safeSize = Math.min(size, bytes.length - (offset + 8));
      const frameCount = Math.floor(safeSize / (2 * channels));
      const pcm = new Int16Array(frameCount);
      for (let i = 0; i < frameCount; i++) {
        // Take mono or left channel
        pcm[i] = view.getInt16(offset + 8 + i * 2 * channels, true);
      }
      return { pcm, sampleRate };
    }
    offset += 8 + size;
  }
  return null;
}

/**
 * Stitches all generated per-segment narrator WAV clips onto exact timeline start times
 * and returns a single valid downloadable 16-bit mono WAV Blob.
 */
export async function stitchNarratorClipsToWav(
  plan: EditingPlan,
  clips: Record<number, NarratorClip>
): Promise<{ blob: Blob; durationSec: number } | null> {
  const entries: Array<{ startSec: number; clip: NarratorClip }> = [];
  for (const seg of plan.segments) {
    const clip = clips[seg.segment_id];
    if (clip) {
      entries.push({ startSec: Math.max(0, seg.start_time), clip });
    }
  }
  if (!entries.length) return null;

  const decoded: Array<{ startSec: number; pcm: Int16Array; sampleRate: number }> = [];
  let targetSampleRate = 24000;
  let maxEndSec = 0;

  for (const entry of entries) {
    const buf = new Uint8Array(await entry.clip.blob.arrayBuffer());
    const parsed = extractPcmFromWav(buf);
    if (!parsed) continue;
    targetSampleRate = parsed.sampleRate;
    decoded.push({
      startSec: entry.startSec,
      pcm: parsed.pcm,
      sampleRate: parsed.sampleRate,
    });
    const endSec = entry.startSec + parsed.pcm.length / parsed.sampleRate;
    if (endSec > maxEndSec) maxEndSec = endSec;
  }

  if (!decoded.length) return null;

  const totalSec = Math.max(maxEndSec, plan.total_duration_sec || maxEndSec);
  const totalSamples = Math.max(1, Math.ceil(totalSec * targetSampleRate));
  const mixed = new Int16Array(totalSamples);

  for (const item of decoded) {
    const startIdx = Math.max(0, Math.floor(item.startSec * targetSampleRate));
    for (let i = 0; i < item.pcm.length; i++) {
      const dst = startIdx + i;
      if (dst >= totalSamples) break;
      const sum = mixed[dst] + item.pcm[i];
      mixed[dst] = Math.max(-32768, Math.min(32767, sum));
    }
  }

  const dataByteLen = totalSamples * 2;
  const wav = new ArrayBuffer(44 + dataByteLen);
  const view = new DataView(wav);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLen, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLen, true);

  const pcmOut = new Int16Array(wav, 44, totalSamples);
  pcmOut.set(mixed);

  return {
    blob: new Blob([wav], { type: 'audio/wav' }),
    durationSec: Number((totalSamples / targetSampleRate).toFixed(2)),
  };
}
