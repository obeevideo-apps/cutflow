import { GoogleGenAI } from '@google/genai';

export type NarratorVoiceId = 'arya' | 'nadia' | 'bima' | 'siti' | 'raka' | 'laras';

export interface NarratorVoiceConfig {
  id: NarratorVoiceId;
  label: string;
  voiceName: 'Puck' | 'Kore' | 'Charon' | 'Zephyr' | 'Fenrir' | 'Aoede';
  hint: string;
  styleInstruction: string;
}

export const NARRATOR_VOICE_MAP: Record<NarratorVoiceId, NarratorVoiceConfig> = {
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

export interface NarratorTtsResult {
  audioBase64: string;
  mimeType: 'audio/wav';
  voiceId: NarratorVoiceId;
  durationSec: number;
}

class NarratorTtsError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const MAX_TEXT_LENGTH = 2000;
const TTS_MODEL = 'gemini-2.5-flash-preview-tts';
const DEFAULT_SAMPLE_RATE = 24000;

let cachedTtsClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getTtsClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new NarratorTtsError(
      500,
      'GEMINI_API_KEY belum tersedia di environment server. Pastikan sudah diatur di Environment Variables atau Settings > Secrets.'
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

function normalizeVoiceId(raw: unknown): NarratorVoiceId {
  const id = String(raw || '').trim().toLowerCase() as NarratorVoiceId;
  if (id in NARRATOR_VOICE_MAP) return id;
  return 'nadia';
}

/**
 * Strips script labels, markdown symbols, and bracketed cues so the narrator
 * reads only natural spoken Indonesian words.
 */
function sanitizeNarrationText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let text = raw.replace(/\r\n?/g, '\n');
  // Remove bracketed markers like [HOOK], [Script: BODY 1], (tertawa)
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
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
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
    // Locate 'data' chunk reliably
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

export async function generateNarratorTts(body: Record<string, unknown>): Promise<NarratorTtsResult> {
  const voiceId = normalizeVoiceId(body.voiceId);
  const voice = NARRATOR_VOICE_MAP[voiceId];
  const text = sanitizeNarrationText(body.text);

  if (!text) {
    throw new NarratorTtsError(400, 'Teks narasi kosong. Isi teks caption terlebih dahulu.');
  }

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
      'Model suara AI belum mengembalikan audio. Coba ulangi beberapa saat lagi.'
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
    voiceId,
    durationSec,
  };
}

export function mapNarratorTtsError(err: unknown): { status: number; error: string } {
  if (err instanceof NarratorTtsError) {
    return { status: err.status, error: err.message };
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(msg)) {
    return {
      status: 403,
      error: 'GEMINI_API_KEY tidak valid atau belum memiliki akses. Periksa di Settings > Secrets atau Vercel.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(msg)) {
    return {
      status: 429,
      error: 'Kuota TTS AI sedang penuh. Tunggu sebentar lalu coba lagi.',
    };
  }
  if (/NOT_FOUND|404/i.test(msg)) {
    return {
      status: 404,
      error: 'Model suara TTS tidak ditemukan pada endpoint aktif. Coba periksa konfigurasi server.',
    };
  }
  return {
    status: 500,
    error: msg || 'Gagal menghasilkan audio narator AI.',
  };
}
