import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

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

export interface NarratorVoiceConfig {
  id: GeminiNarratorVoiceId;
  label: string;
  voiceName: 'Puck' | 'Kore' | 'Charon' | 'Zephyr' | 'Fenrir' | 'Aoede';
  hint: string;
  styleInstruction: string;
}

export const NARRATOR_VOICE_MAP: Record<GeminiNarratorVoiceId, NarratorVoiceConfig> = {
  arya: {
    id: 'arya',
    label: 'Arya — Energik & Ramah',
    voiceName: 'Puck',
    hint: 'Reels & promo cepat',
    styleInstruction:
      'energik, ramah, antusias, tempo agak cepat dan dinamis cocok untuk Reels dan promo singkat',
  },
  nadia: {
    id: 'nadia',
    label: 'Nadia — Profesional & Jelas',
    voiceName: 'Kore',
    hint: 'Edukasi & bisnis',
    styleInstruction:
      'profesional, artikulasi sangat jelas, tenang dan meyakinkan cocok untuk konten edukasi dan bisnis',
  },
  bima: {
    id: 'bima',
    label: 'Bima — Berat & Elegan',
    voiceName: 'Charon',
    hint: 'Brand premium',
    styleInstruction:
      'suara berat, berwibawa, elegan, artikulasi mantap cocok untuk narasi brand premium',
  },
  siti: {
    id: 'siti',
    label: 'Siti — Santai & Hangat',
    voiceName: 'Zephyr',
    hint: 'Storytelling produk',
    styleInstruction:
      'santai, hangat, akrab seperti bercerita ke teman dekat, cocok untuk storytelling produk',
  },
  raka: {
    id: 'raka',
    label: 'Raka — Tegas & Informatif',
    voiceName: 'Fenrir',
    hint: 'Review & penjelasan',
    styleInstruction:
      'tegas, lugas, informatif, penuh percaya diri cocok untuk review dan penjelasan poin penting',
  },
  laras: {
    id: 'laras',
    label: 'Laras — Lembut & Persuasif',
    voiceName: 'Aoede',
    hint: 'Skincare, herbal & lifestyle',
    styleInstruction:
      'lembut, menenangkan, elegan dan persuasif cocok untuk konten skincare, herbal, dan lifestyle',
  },
};

export interface EdgeVoiceConfig {
  id: EdgeNarratorVoiceId;
  shortName: 'id-ID-ArdiNeural' | 'id-ID-GadisNeural';
  label: string;
  hint: string;
}

export const EDGE_VOICE_MAP: Record<EdgeNarratorVoiceId, EdgeVoiceConfig> = {
  edge_ardi: {
    id: 'edge_ardi',
    shortName: 'id-ID-ArdiNeural',
    label: 'Ardi Neural — Pria Jernih',
    hint: 'Edukasi, review & bisnis',
  },
  edge_gadis: {
    id: 'edge_gadis',
    shortName: 'id-ID-GadisNeural',
    label: 'Gadis Neural — Wanita Natural',
    hint: 'Storytelling, promo & lifestyle',
  },
};

export interface ElevenLabsVoiceConfig {
  id: ElevenLabsNarratorVoiceId;
  voiceId: string;
  label: string;
  hint: string;
}

export const ELEVENLABS_VOICE_MAP: Record<ElevenLabsNarratorVoiceId, ElevenLabsVoiceConfig> = {
  el_rachel: {
    id: 'el_rachel',
    voiceId: '21m00Tcm4TlvDq8ikWAM',
    label: 'Rachel — Lembut & Storytelling',
    hint: 'Narasi hangat & produk',
  },
  el_adam: {
    id: 'el_adam',
    voiceId: 'pNInz6obpgDQGcFmaJgB',
    label: 'Adam — Berat & Dokumenter',
    hint: 'Brand premium & edukasi',
  },
  el_sarah: {
    id: 'el_sarah',
    voiceId: 'EXAVITQu4vr4xnSDxMaL',
    label: 'Sarah — Hangat & Profesional',
    hint: 'Presentasi & bisnis',
  },
  el_liam: {
    id: 'el_liam',
    voiceId: 'TX3LPaxmHKxFdv7VOQHJ',
    label: 'Liam — Muda & Energik',
    hint: 'Reels & TikTok cepat',
  },
  el_aria: {
    id: 'el_aria',
    voiceId: '9BWtsMINqrJLrRacOk9x',
    label: 'Aria — Ekspresif & Dinamis',
    hint: 'Sosial media & iklan',
  },
  el_george: {
    id: 'el_george',
    voiceId: 'JBFqnCBsd6RMkjVDRZzb',
    label: 'George — Tenang & Elegan',
    hint: 'Voice-over editorial',
  },
};

export interface TtsWordTiming {
  word: string;
  startSec: number;
  endSec: number;
}

export interface NarratorTtsResult {
  audioBase64: string;
  mimeType: 'audio/wav' | 'audio/mpeg';
  provider: NarratorProviderId;
  voiceId: string;
  durationSec: number;
  wordTimings?: TtsWordTiming[];
  timingSource?: 'edge-word-boundary' | 'elevenlabs-alignment';
}

export interface NarratorProviderStatus {
  gemini: boolean;
  edge: boolean;
  elevenlabs: boolean;
}

class NarratorTtsError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_TEXT_LENGTH = 3500;
const TTS_MODEL = 'gemini-2.5-flash-preview-tts';
const ELEVENLABS_MODEL_ID = 'eleven_multilingual_v2';
const ELEVENLABS_API_BASE = 'https://api.elevenlabs.io/v1/text-to-speech';
const DEFAULT_SAMPLE_RATE = 24000;
const ELEVENLABS_VOICE_ID_RE = /^[A-Za-z0-9]{10,40}$/;

let cachedTtsClient: GoogleGenAI | null = null;
let cachedApiKey = '';

export function getNarratorProviderStatus(): { providers: NarratorProviderStatus } {
  return {
    providers: {
      gemini: Boolean((process.env.GEMINI_API_KEY || '').trim()),
      edge: true,
      elevenlabs: Boolean((process.env.ELEVENLABS_API_KEY || '').trim()),
    },
  };
}

function getTtsClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new NarratorTtsError(
      500,
      'GEMINI_API_KEY belum tersedia di environment server. Anda tetap bisa memakai Edge Neural TTS (gratis tanpa key) atau atur GEMINI_API_KEY di Environment Variables.'
    );
  }
  if (!cachedTtsClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

function normalizeProvider(raw: unknown): NarratorProviderId {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'edge' || val === 'elevenlabs' || val === 'gemini') return val;
  return 'gemini';
}

function normalizeGeminiVoiceId(raw: unknown): GeminiNarratorVoiceId {
  const id = String(raw || '').trim().toLowerCase() as GeminiNarratorVoiceId;
  if (id in NARRATOR_VOICE_MAP) return id;
  return 'nadia';
}

function normalizeEdgeVoiceId(raw: unknown): EdgeNarratorVoiceId {
  const id = String(raw || '').trim().toLowerCase() as EdgeNarratorVoiceId;
  if (id in EDGE_VOICE_MAP) return id;
  return 'edge_gadis';
}

function normalizeElevenLabsVoice(
  rawVoiceId: unknown,
  rawCustomVoiceId: unknown
): { keyId: string; apiVoiceId: string } {
  const custom = typeof rawCustomVoiceId === 'string' ? rawCustomVoiceId.trim() : '';
  if (custom) {
    if (!ELEVENLABS_VOICE_ID_RE.test(custom)) {
      throw new NarratorTtsError(
        400,
        'Custom Voice ID ElevenLabs tidak valid (gunakan 10–40 karakter huruf/angka).'
      );
    }
    return { keyId: custom, apiVoiceId: custom };
  }
  const id = String(rawVoiceId || '').trim().toLowerCase() as ElevenLabsNarratorVoiceId;
  const preset = ELEVENLABS_VOICE_MAP[id] || ELEVENLABS_VOICE_MAP.el_rachel;
  return { keyId: preset.id, apiVoiceId: preset.voiceId };
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Strips script labels, markdown symbols, and bracketed cues so the narrator
 * reads only natural spoken Indonesian words.
 */
function sanitizeNarrationText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\r\n?/g, '\n');
  // Remove bracketed markers like [HOOK], [Script: BODY 1]
  text = text.replace(/\[[^\]]*\]/g, ' ');
  // Remove leading label prefixes like "HOOK:", "CTA:", "BODY:"
  text = text.replace(/^\s*(?:hook|body(?:\s*\d+)?|isi(?:\s*\d+)?|cta|visual|narasi|vo)\s*:\s*/gim, '');
  // Strip markdown formatting characters & bullets
  text = text.replace(/[*_~`#>|]+/g, ' ');
  text = text.replace(/[•·]+/g, ', ');
  // Normalize whitespace & preserve punctuation for natural breath pauses
  text = text.replace(/\s+/g, ' ').trim();
  return text.slice(0, MAX_TEXT_LENGTH);
}

function parseSampleRateFromMime(mimeType: string): number {
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 48000) {
      return parsed;
    }
  }
  return DEFAULT_SAMPLE_RATE;
}

function isWavBuffer(buf: Buffer): boolean {
  return (
    buf.length >= 44 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

/**
 * Wraps raw 16-bit mono little-endian PCM bytes with a valid 44-byte RIFF/WAV header.
 */
export function pcmToWavBuffer(
  pcmBuffer: Buffer,
  sampleRate = DEFAULT_SAMPLE_RATE,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.byteLength;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function computeWavDurationSec(wavBuffer: Buffer, fallbackSampleRate: number): number {
  if (isWavBuffer(wavBuffer)) {
    const sampleRate = wavBuffer.readUInt32LE(24) || fallbackSampleRate;
    const channels = wavBuffer.readUInt16LE(22) || 1;
    const bitsPerSample = wavBuffer.readUInt16LE(34) || 16;
    const byteRate = wavBuffer.readUInt32LE(28) || (sampleRate * channels * bitsPerSample) / 8;
    let offset = 12;
    while (offset + 8 <= wavBuffer.length) {
      const chunkId = wavBuffer.subarray(offset, offset + 4).toString('ascii');
      const chunkSize = wavBuffer.readUInt32LE(offset + 4);
      if (chunkId === 'data' && byteRate > 0) {
        return Number((chunkSize / byteRate).toFixed(3));
      }
      offset += 8 + chunkSize;
    }
    const approxBytes = Math.max(0, wavBuffer.length - 44);
    return byteRate > 0 ? Number((approxBytes / byteRate).toFixed(3)) : 0;
  }
  const byteRate = fallbackSampleRate * 2;
  return Number((wavBuffer.byteLength / byteRate).toFixed(3));
}

function estimateMp3DurationSec(mp3Buffer: Buffer, kbps: number): number {
  const bytesPerSec = (kbps * 1000) / 8;
  if (bytesPerSec <= 0) return 1.5;
  return Math.max(0.25, Number((mp3Buffer.byteLength / bytesPerSec).toFixed(3)));
}

async function generateWithGemini(
  text: string,
  voiceId: GeminiNarratorVoiceId
): Promise<NarratorTtsResult> {
  const voice = NARRATOR_VOICE_MAP[voiceId];
  const client = getTtsClient();
  const prompt = [
    `Bacakan naskah berikut dalam bahasa Indonesia yang natural, ekspresif, tidak terdengar seperti robot.`,
    `Karakter suara: ${voice.styleInstruction}.`,
    `Beri jeda napas halus di setiap tanda koma dan titik. Jangan membacakan instruksi, label, tanda kurung, atau simbol apa pun — langsung bacakan kalimat narasinya saja:`,
    text,
  ].join('\n');

  const response = await client.models.generateContent({
    model: TTS_MODEL,
    contents: prompt,
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: voice.voiceName,
          },
        },
      },
    },
  });

  const parts = response.candidates?.[0]?.content?.parts;
  let audioData = '';
  let inlineMime = 'audio/L16;rate=24000';

  if (Array.isArray(parts)) {
    for (const part of parts) {
      const inline = part?.inlineData;
      if (inline?.data && typeof inline.data === 'string') {
        audioData = inline.data;
        if (inline.mimeType) inlineMime = inline.mimeType;
        break;
      }
    }
  }

  if (!audioData) {
    throw new NarratorTtsError(
      502,
      'Model suara Gemini TTS belum mengembalikan audio. Coba ulangi beberapa saat lagi.'
    );
  }

  const rawBuffer = Buffer.from(audioData, 'base64');
  const sampleRate = parseSampleRateFromMime(inlineMime);
  const wavBuffer = isWavBuffer(rawBuffer)
    ? rawBuffer
    : pcmToWavBuffer(rawBuffer, sampleRate, 1, 16);
  const durationSec = Math.max(0.2, computeWavDurationSec(wavBuffer, sampleRate));

  return {
    audioBase64: wavBuffer.toString('base64'),
    mimeType: 'audio/wav',
    provider: 'gemini',
    voiceId,
    durationSec,
  };
}

async function generateWithEdgeTts(
  text: string,
  voiceId: EdgeNarratorVoiceId,
  ratePercent: number,
  pitchPercent: number
): Promise<NarratorTtsResult> {
  const voice = EDGE_VOICE_MAP[voiceId];
  const safeRate = `${ratePercent >= 0 ? '+' : ''}${ratePercent}%`;
  const safePitch = `${pitchPercent >= 0 ? '+' : ''}${pitchPercent}%`;
  const escapedText = escapeXml(text);

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 15000,
    synthesisTimeoutMs: 45000,
  });

  try {
    await tts.setMetadata(voice.shortName, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
      wordBoundaryEnabled: true,
    });
    const { audioStream, metadataStream } = tts.toStream(escapedText, {
      rate: safeRate,
      pitch: safePitch,
      volume: '+0%',
    });

    const collectedTimings: TtsWordTiming[] = [];
    if (metadataStream) {
      metadataStream.on('data', (chunk: Buffer | Uint8Array) => {
        try {
          const parsed = JSON.parse(Buffer.from(chunk).toString('utf8')) as {
            Metadata?: Array<{
              Type?: string;
              Data?: {
                Offset?: number;
                Duration?: number;
                text?: { Text?: string };
              };
            }>;
          };
          if (Array.isArray(parsed.Metadata)) {
            for (const entry of parsed.Metadata) {
              if (entry?.Type !== 'WordBoundary' || !entry.Data) continue;
              const rawWord = String(entry.Data.text?.Text || '').trim();
              const offsetTicks = Number(entry.Data.Offset);
              const durTicks = Number(entry.Data.Duration);
              if (!rawWord || !Number.isFinite(offsetTicks) || !Number.isFinite(durTicks)) continue;
              // Edge TTS offsets/durations are in 100-nanosecond ticks (1e7 ticks = 1 second)
              const startSec = Number((offsetTicks / 1e7).toFixed(3));
              const endSec = Number(Math.max(startSec + 0.03, (offsetTicks + durTicks) / 1e7).toFixed(3));
              collectedTimings.push({ word: rawWord, startSec, endSec });
            }
          }
        } catch {
          // Ignore malformed metadata chunk without breaking audio synthesis
        }
      });
      metadataStream.on('error', () => {
        // Ignore metadata stream error so audio still returns cleanly
      });
    }

    const mp3Buffer = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new NarratorTtsError(504, 'Koneksi Microsoft Edge TTS melebihi batas waktu. Coba lagi atau gunakan Gemini TTS.'));
      }, 45000);

      audioStream.on('data', (chunk: Buffer | Uint8Array) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on('error', (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
      audioStream.on('end', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
      audioStream.on('close', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
    });

    if (mp3Buffer.byteLength < 100) {
      throw new NarratorTtsError(
        502,
        'Microsoft Edge TTS tidak mengembalikan data audio. Coba ulangi atau pilih Gemini TTS.'
      );
    }

    return {
      audioBase64: mp3Buffer.toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'edge',
      voiceId,
      durationSec: estimateMp3DurationSec(mp3Buffer, 96),
      wordTimings: collectedTimings.length > 0 ? collectedTimings : undefined,
      timingSource: collectedTimings.length > 0 ? 'edge-word-boundary' : undefined,
    };
  } catch (err) {
    if (err instanceof NarratorTtsError) throw err;
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/403|401|forbidden|sec-ms-gec/i.test(msg)) {
      throw new NarratorTtsError(
        503,
        'Akses Microsoft Edge Neural TTS sedang dibatasi dari server ini. Silakan coba lagi nanti atau pilih Gemini TTS / ElevenLabs.'
      );
    }
    throw new NarratorTtsError(
      502,
      `Gagal terhubung ke Microsoft Edge Neural TTS. Coba ulangi atau beralih ke Gemini TTS. (${msg.slice(0, 120)})`
    );
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore cleanup error
    }
  }
}

function buildWordTimingsFromElevenLabsAlignment(alignment: {
  characters?: string[];
  character_start_times_seconds?: number[];
  character_end_times_seconds?: number[];
} | null | undefined): TtsWordTiming[] {
  const chars = alignment?.characters;
  const starts = alignment?.character_start_times_seconds;
  const ends = alignment?.character_end_times_seconds;
  if (!Array.isArray(chars) || !Array.isArray(starts) || !Array.isArray(ends)) return [];
  const len = Math.min(chars.length, starts.length, ends.length);
  const words: TtsWordTiming[] = [];
  let buf = '';
  let wordStart = -1;
  let wordEnd = -1;

  for (let i = 0; i < len; i++) {
    const ch = String(chars[i] ?? '');
    if (/\s/.test(ch)) {
      if (buf) {
        words.push({
          word: buf,
          startSec: Number(Math.max(0, wordStart).toFixed(3)),
          endSec: Number(Math.max(wordStart + 0.03, wordEnd).toFixed(3)),
        });
        buf = '';
        wordStart = -1;
        wordEnd = -1;
      }
      continue;
    }
    const s = Number(starts[i]);
    const e = Number(ends[i]);
    if (!buf && Number.isFinite(s)) wordStart = s;
    if (Number.isFinite(e)) wordEnd = e;
    buf += ch;
  }
  if (buf && wordStart >= 0) {
    words.push({
      word: buf,
      startSec: Number(Math.max(0, wordStart).toFixed(3)),
      endSec: Number(Math.max(wordStart + 0.03, wordEnd).toFixed(3)),
    });
  }
  return words;
}

async function generateWithElevenLabs(
  text: string,
  voiceInfo: { keyId: string; apiVoiceId: string }
): Promise<NarratorTtsResult> {
  const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();
  if (!apiKey) {
    throw new NarratorTtsError(
      400,
      'ELEVENLABS_API_KEY belum diatur di environment server (.env atau Vercel Environment Variables). Sementara itu Anda bisa gunakan Edge Neural TTS (gratis tanpa key) atau Gemini TTS.'
    );
  }

  const bodyPayload = JSON.stringify({
    text,
    model_id: ELEVENLABS_MODEL_ID,
    voice_settings: {
      stability: 0.45,
      similarity_boost: 0.78,
      style: 0.35,
      use_speaker_boost: true,
    },
  });
  const tsEndpoint = `${ELEVENLABS_API_BASE}/${encodeURIComponent(voiceInfo.apiVoiceId)}/with-timestamps?output_format=mp3_44100_128`;
  const plainEndpoint = `${ELEVENLABS_API_BASE}/${encodeURIComponent(voiceInfo.apiVoiceId)}?output_format=mp3_44100_128`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);

  try {
    // Try timestamped endpoint first so captions lock precisely to spoken words
    const tsRes = await fetch(tsEndpoint, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: bodyPayload,
      signal: controller.signal,
    }).catch(() => null);

    if (tsRes && tsRes.ok) {
      const json = (await tsRes.json().catch(() => null)) as {
        audio_base64?: string;
        alignment?: {
          characters?: string[];
          character_start_times_seconds?: number[];
          character_end_times_seconds?: number[];
        };
      } | null;
      if (json?.audio_base64 && json.audio_base64.length > 120) {
        const mp3Buffer = Buffer.from(json.audio_base64, 'base64');
        const wordTimings = buildWordTimingsFromElevenLabsAlignment(json.alignment);
        return {
          audioBase64: json.audio_base64,
          mimeType: 'audio/mpeg',
          provider: 'elevenlabs',
          voiceId: voiceInfo.keyId,
          durationSec: estimateMp3DurationSec(mp3Buffer, 128),
          wordTimings: wordTimings.length > 0 ? wordTimings : undefined,
          timingSource: wordTimings.length > 0 ? 'elevenlabs-alignment' : undefined,
        };
      }
    }

    // Fallback cleanly to standard audio endpoint if /with-timestamps is unavailable
    const response = await fetch(plainEndpoint, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: bodyPayload,
      signal: controller.signal,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      let detailMsg = '';
      try {
        const parsed = JSON.parse(errBody) as {
          detail?: { status?: string; message?: string } | string;
        };
        if (typeof parsed.detail === 'string') {
          detailMsg = parsed.detail;
        } else if (parsed.detail?.message) {
          detailMsg = parsed.detail.message;
        }
      } catch {
        detailMsg = errBody.slice(0, 160);
      }

      if (response.status === 401 || response.status === 403) {
        throw new NarratorTtsError(
          403,
          'ELEVENLABS_API_KEY tidak valid atau belum memiliki izin Text-to-Speech. Periksa kembali key di server/Vercel.'
        );
      }
      if (response.status === 402 || /quota_exceeded|insufficient_credits/i.test(errBody)) {
        throw new NarratorTtsError(
          429,
          'Kuota karakter ElevenLabs Free Tier sudah habis bulan ini. Beralihlah ke Edge Neural TTS (gratis) atau Gemini TTS.'
        );
      }
      if (response.status === 404) {
        throw new NarratorTtsError(
          404,
          'Voice ID ElevenLabs tidak ditemukan. Periksa kembali pilihan suara atau Custom Voice ID Anda.'
        );
      }
      if (response.status === 429) {
        throw new NarratorTtsError(
          429,
          'Terlalu banyak permintaan ElevenLabs secara bersamaan. Tunggu sebentar lalu coba lagi.'
        );
      }
      throw new NarratorTtsError(
        502,
        detailMsg || `ElevenLabs gagal memproses suara (HTTP ${response.status}).`
      );
    }

    const arrayBuf = await response.arrayBuffer();
    const mp3Buffer = Buffer.from(arrayBuf);
    if (mp3Buffer.byteLength < 100) {
      throw new NarratorTtsError(502, 'ElevenLabs tidak mengembalikan data audio.');
    }

    return {
      audioBase64: mp3Buffer.toString('base64'),
      mimeType: 'audio/mpeg',
      provider: 'elevenlabs',
      voiceId: voiceInfo.keyId,
      durationSec: estimateMp3DurationSec(mp3Buffer, 128),
    };
  } catch (err) {
    if (err instanceof NarratorTtsError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new NarratorTtsError(504, 'Permintaan ElevenLabs melebihi batas waktu. Coba lagi.');
    }
    throw new NarratorTtsError(
      502,
      err instanceof Error ? err.message : 'Gagal menghubungi layanan ElevenLabs.'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function generateNarratorTts(body: Record<string, unknown>): Promise<NarratorTtsResult> {
  const provider = normalizeProvider(body.provider);
  const text = sanitizeNarrationText(body.text);

  if (!text) {
    throw new NarratorTtsError(400, 'Teks narasi kosong. Isi teks caption terlebih dahulu.');
  }

  if (provider === 'edge') {
    const edgeVoiceId = normalizeEdgeVoiceId(body.voiceId);
    const ratePercent = clampNumber(body.ratePercent, -40, 50, 0);
    const pitchPercent = clampNumber(body.pitchPercent, -25, 25, 0);
    return generateWithEdgeTts(text, edgeVoiceId, ratePercent, pitchPercent);
  }

  if (provider === 'elevenlabs') {
    const voiceInfo = normalizeElevenLabsVoice(body.voiceId, body.customVoiceId);
    return generateWithElevenLabs(text, voiceInfo);
  }

  const geminiVoiceId = normalizeGeminiVoiceId(body.voiceId);
  return generateWithGemini(text, geminiVoiceId);
}

export function mapNarratorTtsError(err: unknown): { status: number; error: string } {
  if (err instanceof NarratorTtsError) {
    return { status: err.status, error: err.message };
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(msg)) {
    return {
      status: 403,
      error: 'API key layanan TTS tidak valid atau belum memiliki akses. Periksa di Settings > Secrets atau Vercel.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(msg)) {
    return {
      status: 429,
      error: 'Kuota TTS sedang penuh. Coba tunggu sebentar atau beralih ke mesin suara alternatif.',
    };
  }
  if (/NOT_FOUND|404/i.test(msg)) {
    return {
      status: 404,
      error: 'Model atau voice suara TTS tidak ditemukan.',
    };
  }
  return {
    status: 500,
    error: msg || 'Gagal menghasilkan audio narator AI.',
  };
}
