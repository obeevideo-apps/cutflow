import type { CaptionTextCase, EditingPlan } from '../types/editor';
import {
  alignWordsToAudioPcm,
  normalizeWordTimings,
  shiftWordTimings,
  type WordTiming,
} from './wordTimingAlign';

export type NarratorProviderId = 'gemini' | 'edge' | 'elevenlabs';

export type GeminiNarratorVoiceId = 'arya' | 'nadia' | 'bima' | 'siti' | 'raka' | 'laras';
export type EdgeNarratorVoiceId = 'edge_ardi' | 'edge_gadis';
export type ElevenLabsNarratorVoiceId =
  | 'el_rachel'
  | 'el_adam'
  | 'el_sarah'
  | 'el_liam'
  | 'el_aria'
  | 'el_george';

export type NarratorVoiceId =
  | GeminiNarratorVoiceId
  | EdgeNarratorVoiceId
  | ElevenLabsNarratorVoiceId;

export interface NarratorProviderOption {
  id: NarratorProviderId;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
}

export interface NarratorVoiceOption {
  id: NarratorVoiceId;
  provider: NarratorProviderId;
  label: string;
  voiceName: string;
  hint: string;
}

export interface NarratorProviderStatusMap {
  gemini: boolean;
  edge: boolean;
  elevenlabs: boolean;
}

export const NARRATOR_PROVIDERS: NarratorProviderOption[] = [
  {
    id: 'gemini',
    label: 'Gemini TTS — Resmi & Stabil',
    shortLabel: 'Gemini TTS',
    badge: 'Default',
    description: '6 persona suara Indonesia natural via server GEMINI_API_KEY.',
  },
  {
    id: 'edge',
    label: 'Edge Neural TTS — Gratis Tanpa Key',
    shortLabel: 'Edge Neural',
    badge: 'Gratis',
    description: 'Suara Ardi & Gadis (id-ID Neural) + atur kecepatan & pitch.',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs — Ekspresif (Free Tier)',
    shortLabel: 'ElevenLabs',
    badge: 'API Key',
    description: 'Intonasi paling natural via ELEVENLABS_API_KEY di server/Vercel.',
  },
];

export const NARRATOR_VOICES: NarratorVoiceOption[] = [
  {
    id: 'arya',
    provider: 'gemini',
    label: 'Arya — Energik & Ramah',
    voiceName: 'Puck',
    hint: 'Reels & promo cepat',
  },
  {
    id: 'nadia',
    provider: 'gemini',
    label: 'Nadia — Profesional & Jelas',
    voiceName: 'Kore',
    hint: 'Edukasi & bisnis',
  },
  {
    id: 'bima',
    provider: 'gemini',
    label: 'Bima — Berat & Elegan',
    voiceName: 'Charon',
    hint: 'Brand premium',
  },
  {
    id: 'siti',
    provider: 'gemini',
    label: 'Siti — Santai & Hangat',
    voiceName: 'Zephyr',
    hint: 'Storytelling produk',
  },
  {
    id: 'raka',
    provider: 'gemini',
    label: 'Raka — Tegas & Informatif',
    voiceName: 'Fenrir',
    hint: 'Review & penjelasan',
  },
  {
    id: 'laras',
    provider: 'gemini',
    label: 'Laras — Lembut & Persuasif',
    voiceName: 'Aoede',
    hint: 'Skincare, herbal & lifestyle',
  },
];

export const EDGE_NARRATOR_VOICES: NarratorVoiceOption[] = [
  {
    id: 'edge_ardi',
    provider: 'edge',
    label: 'Ardi Neural — Pria Jernih',
    voiceName: 'id-ID-ArdiNeural',
    hint: 'Edukasi, review & bisnis',
  },
  {
    id: 'edge_gadis',
    provider: 'edge',
    label: 'Gadis Neural — Wanita Natural',
    voiceName: 'id-ID-GadisNeural',
    hint: 'Storytelling, promo & lifestyle',
  },
];

export const ELEVENLABS_NARRATOR_VOICES: NarratorVoiceOption[] = [
  {
    id: 'el_rachel',
    provider: 'elevenlabs',
    label: 'Rachel — Lembut & Storytelling',
    voiceName: '21m00Tcm4TlvDq8ikWAM',
    hint: 'Narasi hangat & produk',
  },
  {
    id: 'el_adam',
    provider: 'elevenlabs',
    label: 'Adam — Berat & Dokumenter',
    voiceName: 'pNInz6obpgDQGcFmaJgB',
    hint: 'Brand premium & edukasi',
  },
  {
    id: 'el_sarah',
    provider: 'elevenlabs',
    label: 'Sarah — Hangat & Profesional',
    voiceName: 'EXAVITQu4vr4xnSDxMaL',
    hint: 'Presentasi & bisnis',
  },
  {
    id: 'el_liam',
    provider: 'elevenlabs',
    label: 'Liam — Muda & Energik',
    voiceName: 'TX3LPaxmHKxFdv7VOQHJ',
    hint: 'Reels & TikTok cepat',
  },
  {
    id: 'el_aria',
    provider: 'elevenlabs',
    label: 'Aria — Ekspresif & Dinamis',
    voiceName: '9BWtsMINqrJLrRacOk9x',
    hint: 'Sosial media & iklan',
  },
  {
    id: 'el_george',
    provider: 'elevenlabs',
    label: 'George — Tenang & Elegan',
    voiceName: 'JBFqnCBsd6RMkjVDRZzb',
    hint: 'Voice-over editorial',
  },
];

export const ALL_NARRATOR_VOICES_BY_PROVIDER: Record<NarratorProviderId, NarratorVoiceOption[]> = {
  gemini: NARRATOR_VOICES,
  edge: EDGE_NARRATOR_VOICES,
  elevenlabs: ELEVENLABS_NARRATOR_VOICES,
};

export function getVoicesForProvider(provider: NarratorProviderId): NarratorVoiceOption[] {
  return ALL_NARRATOR_VOICES_BY_PROVIDER[provider] ?? NARRATOR_VOICES;
}

export function getDefaultVoiceForProvider(provider: NarratorProviderId): NarratorVoiceId {
  switch (provider) {
    case 'edge':
      return 'edge_gadis';
    case 'elevenlabs':
      return 'el_rachel';
    case 'gemini':
    default:
      return 'nadia';
  }
}

export function resolveVoiceForProvider(
  provider: NarratorProviderId,
  voiceId?: string
): NarratorVoiceId {
  const list = getVoicesForProvider(provider);
  const found = list.find((v) => v.id === voiceId);
  return found ? found.id : getDefaultVoiceForProvider(provider);
}

export const DEFAULT_NARRATOR_PROVIDER_ID: NarratorProviderId = 'gemini';
export const DEFAULT_NARRATOR_VOICE_ID: NarratorVoiceId = 'nadia';

/**
 * Segment ID reserved for a single continuous Master VO audio track covering
 * the entire script without mid-sentence cuts or overlapping clip boundaries.
 */
export const MASTER_NARRATOR_SEGMENT_ID = 0;

/** Exact -10 dB multiplier (10^(-10/20)) for Auto-Ducking BGM while narrator speaks */
export const NARRATOR_DUCK_FACTOR = Math.pow(10, -10 / 20);

export interface NarratorClip {
  segmentId: number;
  blob: Blob;
  url: string;
  durationSec: number;
  provider: NarratorProviderId;
  voiceId: string;
  text: string;
  textHash?: string;
  wordTimings?: WordTiming[];
  timingSource?: string;
}

export interface SynthesizeNarratorOptions {
  provider?: NarratorProviderId;
  ratePercent?: number;
  pitchPercent?: number;
  customVoiceId?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ResilientSynthesizeResult {
  clip: NarratorClip;
  usedFallback: boolean;
  fallbackFromProvider?: NarratorProviderId;
  retried: boolean;
}

const FEMALE_VOICE_IDS = new Set([
  'nadia',
  'siti',
  'laras',
  'el_rachel',
  'el_sarah',
  'el_aria',
  'edge_gadis',
]);

export function resolveEdgeFallbackVoice(voiceId?: string): EdgeNarratorVoiceId {
  if (voiceId && FEMALE_VOICE_IDS.has(voiceId)) {
    return 'edge_gadis';
  }
  return 'edge_ardi';
}

export function hashNarrationText(text: string): string {
  const normalized = text.trim().replace(/\s+/g, ' ');
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Joins all active segment narration lines into a single fluent Indonesian script
 * for one-take continuous Master VO synthesis.
 */
export function buildMasterNarrationScript(plan: EditingPlan): string {
  const lines: string[] = [];
  for (const seg of plan.segments) {
    const raw = (seg.transcript_excerpt || seg.caption?.text || '').trim().replace(/\s+/g, ' ');
    if (!raw) continue;
    lines.push(raw);
  }
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Only splits ultra-long scripts (> maxChars) at safe sentence boundaries so
 * standard 15–90s reels stay in ONE single continuous TTS call.
 */
export function splitTextForMasterTts(text: string, maxChars = 3200): string[] {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const sentence of sentences) {
    if (!buf) {
      buf = sentence;
    } else if (buf.length + 1 + sentence.length <= maxChars) {
      buf = `${buf} ${sentence}`;
    } else {
      chunks.push(buf);
      buf = sentence;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.length > 0 ? chunks : [clean];
}

/**
 * Distributes the actual continuous Master VO duration proportionally across
 * all caption segments (weighted by spoken words + punctuation pause weight)
 * so captions follow the voice smoothly without ever cutting the audio track.
 */
export function computeProportionalSegmentDurations(
  segments: EditingPlan['segments'],
  masterDurationSec: number
): Record<number, number> {
  const result: Record<number, number> = {};
  if (!segments.length || !Number.isFinite(masterDurationSec) || masterDurationSec <= 0) {
    return result;
  }

  const weights = segments.map((seg) => {
    const text = (seg.transcript_excerpt || seg.caption?.text || '').trim();
    if (!text) return 0.5;
    const words = text.split(/\s+/).filter(Boolean);
    let score = 0;
    for (const w of words) {
      const cleanLen = Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length);
      score += 0.65 + cleanLen * 0.14;
      if (/[.!?]["”']?$/.test(w)) score += 0.9;
      else if (/[,;:—–]["”']?$/.test(w)) score += 0.55;
    }
    return Math.max(0.5, score);
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0) || segments.length;
  const targetTotal = Math.max(segments.length * 0.4, masterDurationSec);
  let assigned = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (i === segments.length - 1) {
      result[seg.segment_id] = Math.max(0.4, Number((targetTotal - assigned).toFixed(2)));
    } else {
      const share = Math.max(0.4, Number(((weights[i] / totalWeight) * targetTotal).toFixed(2)));
      result[seg.segment_id] = share;
      assigned += share;
    }
  }
  return result;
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
        .replace(
          /(^|\s+)([a-zà-öø-ÿ])/g,
          (_all, space: string, ch: string) => `${space}${ch.toUpperCase()}`
        );
    case 'original':
    default:
      return text;
  }
}

export async function fetchNarratorProviderStatus(): Promise<NarratorProviderStatusMap | null> {
  try {
    const res = await fetch('/api/tts-narrator-status', { method: 'GET' });
    if (!res.ok) return null;
    const data = (await res.json()) as { providers?: Partial<NarratorProviderStatusMap> };
    if (!data.providers) return null;
    return {
      gemini: Boolean(data.providers.gemini),
      edge: data.providers.edge !== false,
      elevenlabs: Boolean(data.providers.elevenlabs),
    };
  } catch {
    return null;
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

async function decodeAudioDurationFromBlob(blob: Blob): Promise<number | null> {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    const ctx = new AudioContextClass();
    try {
      const arr = await blob.arrayBuffer();
      const buffer = await ctx.decodeAudioData(arr.slice(0));
      return Number.isFinite(buffer.duration) && buffer.duration > 0
        ? Number(buffer.duration.toFixed(3))
        : null;
    } finally {
      ctx.close().catch(() => {});
    }
  } catch {
    return null;
  }
}

function encodeMonoInt16Wav(pcm: Int16Array, sampleRate: number): Blob {
  const dataByteLen = pcm.length * 2;
  const wav = new ArrayBuffer(44 + dataByteLen);
  const view = new DataView(wav);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLen, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLen, true);
  const pcmOut = new Int16Array(wav, 44, pcm.length);
  pcmOut.set(pcm);
  return new Blob([wav], { type: 'audio/wav' });
}

/**
 * Gently trims leading & trailing dead silence from a generated TTS clip so short
 * segments flow tightly (~0.1–0.2s pauses) without clipping soft trailing consonants.
 */
async function trimSilenceToWavBlob(
  rawBlob: Blob,
  fallbackDurationSec: number,
  alignText?: string,
  hasProviderTimings = false
): Promise<{
  blob: Blob;
  durationSec: number;
  leadingTrimSec: number;
  alignedWordTimings?: WordTiming[];
}> {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) {
      return { blob: rawBlob, durationSec: fallbackDurationSec, leadingTrimSec: 0 };
    }
    const ctx = new AudioContextClass();
    try {
      const arr = await rawBlob.arrayBuffer();
      const buffer = await ctx.decodeAudioData(arr.slice(0));
      const len = buffer.length;
      const sampleRate = buffer.sampleRate;
      if (!len || !sampleRate) {
        return { blob: rawBlob, durationSec: fallbackDurationSec, leadingTrimSec: 0 };
      }

      // Mix to mono float32
      const mono = new Float32Array(len);
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const ch = buffer.getChannelData(c);
        const weight = 1 / buffer.numberOfChannels;
        for (let i = 0; i < len; i++) {
          mono[i] += ch[i] * weight;
        }
      }

      // Gentle amplitude threshold (~ -42 dB) so soft consonant tails remain intact
      const threshold = 0.008;
      let startIdx = -1;
      for (let i = 0; i < len; i++) {
        if (Math.abs(mono[i]) >= threshold) {
          startIdx = i;
          break;
        }
      }
      if (startIdx < 0) {
        const fullDur = Number(buffer.duration.toFixed(3));
        return { blob: rawBlob, durationSec: fullDur, leadingTrimSec: 0 };
      }
      let endIdx = startIdx;
      for (let i = len - 1; i >= startIdx; i--) {
        if (Math.abs(mono[i]) >= threshold) {
          endIdx = i;
          break;
        }
      }

      const padStartSamples = Math.floor(0.03 * sampleRate);
      const padEndSamples = Math.floor(0.09 * sampleRate);
      const trimStart = Math.max(0, startIdx - padStartSamples);
      const trimEnd = Math.min(len, endIdx + 1 + padEndSamples);
      const trimmedLen = trimEnd - trimStart;

      // Only re-encode if we actually save noticeable dead silence (> 0.14s)
      const savedSec = (len - trimmedLen) / sampleRate;
      if (trimmedLen < Math.floor(0.18 * sampleRate) || savedSec < 0.14) {
        const fullDur = Number(buffer.duration.toFixed(3));
        const aligned =
          !hasProviderTimings && alignText
            ? alignWordsToAudioPcm(alignText, mono, sampleRate, fullDur)
            : undefined;
        return {
          blob: rawBlob,
          durationSec: fullDur,
          leadingTrimSec: 0,
          alignedWordTimings: aligned && aligned.length > 0 ? aligned : undefined,
        };
      }

      const sliced = mono.subarray(trimStart, trimEnd);
      const pcm = resampleMonoFloatToInt16(sliced, sampleRate, sampleRate);
      const trimmedBlob = encodeMonoInt16Wav(pcm, sampleRate);
      const trimmedDur = Math.max(0.2, Number((pcm.length / sampleRate).toFixed(3)));
      const leadingTrimSec = Number((trimStart / sampleRate).toFixed(3));
      const aligned =
        !hasProviderTimings && alignText
          ? alignWordsToAudioPcm(alignText, sliced, sampleRate, trimmedDur)
          : undefined;
      return {
        blob: trimmedBlob,
        durationSec: trimmedDur,
        leadingTrimSec,
        alignedWordTimings: aligned && aligned.length > 0 ? aligned : undefined,
      };
    } finally {
      ctx.close().catch(() => {});
    }
  } catch {
    return { blob: rawBlob, durationSec: fallbackDurationSec, leadingTrimSec: 0 };
  }
}

class TtsRequestError extends Error {
  status?: number;
  retryable: boolean;

  constructor(message: string, status?: number, retryable = false) {
    super(message);
    this.name = 'TtsRequestError';
    this.status = status;
    this.retryable = retryable;
  }
}

function isUserAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return Boolean(err && typeof err === 'object' && (err as { name?: string }).name === 'AbortError' && signal?.aborted);
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Dibatalkan', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Dibatalkan', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function synthesizeNarratorSegment(
  segmentId: number,
  text: string,
  voiceId: string,
  options?: SynthesizeNarratorOptions
): Promise<NarratorClip> {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('Teks caption segmen ini masih kosong.');
  }
  if (options?.signal?.aborted) {
    throw new DOMException('Dibatalkan', 'AbortError');
  }

  const provider: NarratorProviderId = options?.provider || DEFAULT_NARRATOR_PROVIDER_ID;
  const timeoutMs = Math.max(5000, options?.timeoutMs ?? 28000);

  const attemptController = new AbortController();
  let timedOut = false;
  const onParentAbort = () => attemptController.abort();
  options?.signal?.addEventListener('abort', onParentAbort, { once: true });
  const timeoutHandle = window.setTimeout(() => {
    timedOut = true;
    attemptController.abort();
  }, timeoutMs);

  let res: Response;
  try {
    res = await fetch('/api/tts-narrator', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: attemptController.signal,
      body: JSON.stringify({
        text: cleanText,
        provider,
        voiceId,
        ratePercent: options?.ratePercent,
        pitchPercent: options?.pitchPercent,
        customVoiceId: options?.customVoiceId?.trim() || undefined,
      }),
    });
  } catch (err) {
    window.clearTimeout(timeoutHandle);
    options?.signal?.removeEventListener('abort', onParentAbort);
    if (options?.signal?.aborted) {
      throw new DOMException('Dibatalkan', 'AbortError');
    }
    if (timedOut) {
      throw new TtsRequestError('Koneksi TTS timeout. Silakan coba lagi.', 408, true);
    }
    throw new TtsRequestError(
      err instanceof Error ? err.message : 'Gagal menghubungi server TTS.',
      undefined,
      true
    );
  }

  window.clearTimeout(timeoutHandle);
  options?.signal?.removeEventListener('abort', onParentAbort);

  const data = (await res.json().catch(() => ({}))) as {
    audioBase64?: string;
    mimeType?: string;
    provider?: NarratorProviderId;
    voiceId?: string;
    durationSec?: number;
    wordTimings?: WordTiming[];
    timingSource?: string;
    error?: string;
  };

  if (!res.ok || !data.audioBase64) {
    const isRetryable = res.status === 429 || res.status === 408 || res.status >= 500;
    throw new TtsRequestError(data.error || 'Gagal membuat suara narator AI.', res.status, isRetryable);
  }

  const bytes = base64ToUint8Array(data.audioBase64);
  const mimeType = data.mimeType || 'audio/wav';
  const arrayCopy = new Uint8Array(bytes.byteLength);
  arrayCopy.set(bytes);
  const rawBlob = new Blob([arrayCopy], { type: mimeType });

  const wavDur = mimeType.includes('wav') ? readWavDurationFromBytes(bytes) : null;
  const decodedDur = wavDur ?? (await decodeAudioDurationFromBlob(rawBlob));
  const rawDurationSec = Math.max(0.2, decodedDur ?? Number(data.durationSec || 1.5));

  const providerTimings =
    Array.isArray(data.wordTimings) && data.wordTimings.length > 0
      ? normalizeWordTimings(data.wordTimings, rawDurationSec)
      : [];
  const trimmed = await trimSilenceToWavBlob(
    rawBlob,
    rawDurationSec,
    cleanText,
    providerTimings.length > 0
  );
  const finalWordTimings =
    providerTimings.length > 0
      ? shiftWordTimings(providerTimings, -trimmed.leadingTrimSec, trimmed.durationSec)
      : trimmed.alignedWordTimings;
  const finalTimingSource =
    providerTimings.length > 0
      ? data.timingSource || `${data.provider || provider}-timestamps`
      : finalWordTimings && finalWordTimings.length > 0
      ? 'acoustic-pause-align'
      : undefined;
  const url = URL.createObjectURL(trimmed.blob);

  return {
    segmentId,
    blob: trimmed.blob,
    url,
    durationSec: trimmed.durationSec,
    provider: data.provider || provider,
    voiceId: data.voiceId || voiceId,
    text: cleanText,
    textHash: hashNarrationText(cleanText),
    wordTimings: finalWordTimings,
    timingSource: finalTimingSource,
  };
}

/**
 * Resilient TTS synthesizer for batch & auto-VO:
 * - Retries 1x after a short delay on transient errors (429 / 408 / 5xx / timeout / network).
 * - Automatically falls back to free Indonesian Edge Neural TTS (matching voice gender)
 *   if a non-edge primary provider still fails.
 */
export async function synthesizeNarratorSegmentResilient(
  segmentId: number,
  text: string,
  voiceId: string,
  options?: SynthesizeNarratorOptions
): Promise<ResilientSynthesizeResult> {
  const primaryProvider: NarratorProviderId = options?.provider || DEFAULT_NARRATOR_PROVIDER_ID;
  let retried = false;
  let primaryError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (options?.signal?.aborted) {
      throw new DOMException('Dibatalkan', 'AbortError');
    }
    try {
      const clip = await synthesizeNarratorSegment(segmentId, text, voiceId, options);
      return { clip, usedFallback: false, retried };
    } catch (err) {
      if (isUserAbortError(err, options?.signal)) {
        throw err;
      }
      primaryError = err;
      const shouldRetry = attempt === 0 && (!(err instanceof TtsRequestError) || err.retryable);
      if (shouldRetry) {
        retried = true;
        await abortableSleep(850, options?.signal);
        continue;
      }
      break;
    }
  }

  // Automatic fallback to Edge Neural Indonesia if primary provider wasn't already Edge
  if (primaryProvider !== 'edge' && !options?.signal?.aborted) {
    const fallbackVoice = resolveEdgeFallbackVoice(voiceId);
    try {
      const clip = await synthesizeNarratorSegment(segmentId, text, fallbackVoice, {
        provider: 'edge',
        ratePercent: options?.ratePercent,
        pitchPercent: options?.pitchPercent,
        signal: options?.signal,
        timeoutMs: options?.timeoutMs,
      });
      return {
        clip,
        usedFallback: true,
        fallbackFromProvider: primaryProvider,
        retried,
      };
    } catch (fallbackErr) {
      if (isUserAbortError(fallbackErr, options?.signal)) {
        throw fallbackErr;
      }
      // Throw the more informative combined error message
      const msgPrimary = primaryError instanceof Error ? primaryError.message : 'gagal';
      const msgFallback = fallbackErr instanceof Error ? fallbackErr.message : 'gagal';
      throw new Error(`${msgPrimary} (Fallback Edge juga gagal: ${msgFallback})`);
    }
  }

  throw primaryError instanceof Error ? primaryError : new Error('Gagal membuat suara narator AI.');
}

export function isNarratorSpeakingAtTime(
  plan: EditingPlan | null,
  clips: Record<number, NarratorClip> | undefined,
  timeSec: number
): boolean {
  return Boolean(findActiveNarratorAtTime(plan, clips, timeSec));
}

export function findActiveNarratorAtTime(
  plan: EditingPlan | null,
  clips: Record<number, NarratorClip> | undefined,
  timeSec: number
): { clip: NarratorClip; offsetSec: number } | null {
  if (!clips) return null;

  // Priority 1: Single continuous Master VO track — NEVER cut by any segment boundary!
  const masterClip = clips[MASTER_NARRATOR_SEGMENT_ID];
  if (masterClip) {
    if (timeSec >= 0 && timeSec < masterClip.durationSec - 0.02) {
      return { clip: masterClip, offsetSec: timeSec };
    }
    return null;
  }

  // Fallback: Legacy per-segment clips
  if (!plan) return null;
  for (let i = 0; i < plan.segments.length; i++) {
    const seg = plan.segments[i];
    const clip = clips[seg.segment_id];
    if (!clip) continue;
    const isLast = i === plan.segments.length - 1;
    const nextSegStart = isLast ? Infinity : plan.segments[i + 1].start_time;
    const hardEnd = Math.min(seg.start_time + clip.durationSec - 0.02, nextSegStart);
    const elapsed = timeSec - seg.start_time;
    if (elapsed >= 0 && timeSec < hardEnd) {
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
        pcm[i] = view.getInt16(offset + 8 + i * 2 * channels, true);
      }
      return { pcm, sampleRate };
    }
    offset += 8 + size;
  }
  return null;
}

function resampleMonoFloatToInt16(
  input: Float32Array,
  fromRate: number,
  toRate: number
): Int16Array {
  if (fromRate === toRate) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    }
    return out;
  }
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[Math.min(idx, input.length - 1)] || 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] || 0;
    const sample = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    out[i] = sample < 0 ? Math.round(sample * 32768) : Math.round(sample * 32767);
  }
  return out;
}

/**
 * Seamlessly concatenates multiple audio blobs end-to-end into one continuous
 * 16-bit mono WAV Blob (used only if a script exceeds single-call TTS limits).
 */
export async function concatAudioBlobsToWav(
  blobs: Blob[]
): Promise<{ blob: Blob; durationSec: number } | null> {
  if (!blobs.length) return null;
  const targetSampleRate = 24000;
  const pcmParts: Int16Array[] = [];
  let totalSamples = 0;

  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = AudioContextClass ? new AudioContextClass() : null;

  try {
    for (const b of blobs) {
      const arr = await b.arrayBuffer();
      const bytes = new Uint8Array(arr);
      let pcm: Int16Array | null = null;
      const wavParsed = extractPcmFromWav(bytes);
      if (wavParsed && wavParsed.sampleRate === targetSampleRate) {
        pcm = wavParsed.pcm;
      } else if (decodeCtx) {
        try {
          const audioBuf = await decodeCtx.decodeAudioData(arr.slice(0));
          const ch0 = audioBuf.getChannelData(0);
          let mono: Float32Array = ch0;
          if (audioBuf.numberOfChannels > 1) {
            const mixedCh = new Float32Array(audioBuf.length);
            for (let c = 0; c < audioBuf.numberOfChannels; c++) {
              const data = audioBuf.getChannelData(c);
              for (let i = 0; i < audioBuf.length; i++) {
                mixedCh[i] += data[i] / audioBuf.numberOfChannels;
              }
            }
            mono = mixedCh;
          }
          pcm = resampleMonoFloatToInt16(mono, audioBuf.sampleRate, targetSampleRate);
        } catch {
          if (wavParsed) {
            const asFloat = new Float32Array(wavParsed.pcm.length);
            for (let i = 0; i < wavParsed.pcm.length; i++) asFloat[i] = wavParsed.pcm[i] / 32768;
            pcm = resampleMonoFloatToInt16(asFloat, wavParsed.sampleRate, targetSampleRate);
          }
        }
      }
      if (!pcm) continue;
      pcmParts.push(pcm);
      totalSamples += pcm.length;
    }
  } finally {
    if (decodeCtx) decodeCtx.close().catch(() => {});
  }

  if (!pcmParts.length || totalSamples === 0) return null;
  const joined = new Int16Array(totalSamples);
  let cursor = 0;
  for (const part of pcmParts) {
    joined.set(part, cursor);
    cursor += part.length;
  }
  return {
    blob: encodeMonoInt16Wav(joined, targetSampleRate),
    durationSec: Math.max(0.2, Number((totalSamples / targetSampleRate).toFixed(3))),
  };
}

/**
 * Stitches generated narrator audio clips (single Master VO OR legacy per-segment clips)
 * onto exact timeline start times and returns a single downloadable 16-bit mono WAV Blob.
 */
export async function stitchNarratorClipsToWav(
  plan: EditingPlan,
  clips: Record<number, NarratorClip>
): Promise<{ blob: Blob; durationSec: number } | null> {
  const entries: Array<{ startSec: number; clip: NarratorClip }> = [];
  const masterClip = clips[MASTER_NARRATOR_SEGMENT_ID];
  if (masterClip) {
    entries.push({ startSec: 0, clip: masterClip });
  } else {
    for (const seg of plan.segments) {
      const clip = clips[seg.segment_id];
      if (clip) {
        entries.push({ startSec: Math.max(0, seg.start_time), clip });
      }
    }
  }
  if (!entries.length) return null;

  const targetSampleRate = 24000;
  const decoded: Array<{ startSec: number; pcm: Int16Array }> = [];
  let maxEndSec = 0;

  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const decodeCtx = AudioContextClass ? new AudioContextClass() : null;

  try {
    for (const entry of entries) {
      const arrayBuf = await entry.clip.blob.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      let pcm: Int16Array | null = null;

      // Fast path for native WAV clips matching target sample rate
      const wavParsed = extractPcmFromWav(bytes);
      if (wavParsed && wavParsed.sampleRate === targetSampleRate) {
        pcm = wavParsed.pcm;
      } else if (decodeCtx) {
        try {
          const audioBuf = await decodeCtx.decodeAudioData(arrayBuf.slice(0));
          const ch0 = audioBuf.getChannelData(0);
          let mono: Float32Array = ch0;
          if (audioBuf.numberOfChannels > 1) {
            const mixedCh = new Float32Array(audioBuf.length);
            for (let c = 0; c < audioBuf.numberOfChannels; c++) {
              const data = audioBuf.getChannelData(c);
              for (let i = 0; i < audioBuf.length; i++) {
                mixedCh[i] += data[i] / audioBuf.numberOfChannels;
              }
            }
            mono = mixedCh;
          }
          pcm = resampleMonoFloatToInt16(mono, audioBuf.sampleRate, targetSampleRate);
        } catch {
          if (wavParsed) {
            const asFloat = new Float32Array(wavParsed.pcm.length);
            for (let i = 0; i < wavParsed.pcm.length; i++) {
              asFloat[i] = wavParsed.pcm[i] / 32768;
            }
            pcm = resampleMonoFloatToInt16(asFloat, wavParsed.sampleRate, targetSampleRate);
          }
        }
      } else if (wavParsed) {
        const asFloat = new Float32Array(wavParsed.pcm.length);
        for (let i = 0; i < wavParsed.pcm.length; i++) {
          asFloat[i] = wavParsed.pcm[i] / 32768;
        }
        pcm = resampleMonoFloatToInt16(asFloat, wavParsed.sampleRate, targetSampleRate);
      }

      if (!pcm) continue;
      decoded.push({ startSec: entry.startSec, pcm });
      const endSec = entry.startSec + pcm.length / targetSampleRate;
      if (endSec > maxEndSec) maxEndSec = endSec;
    }
  } finally {
    if (decodeCtx) {
      decodeCtx.close().catch(() => {});
    }
  }

  if (!decoded.length) return null;

  const totalSec = Math.max(maxEndSec, plan.total_duration_sec || maxEndSec) + 0.6;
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
