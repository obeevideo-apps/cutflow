const MAX_INLINE_AUDIO_BYTES = 2_450_000; // ~2.34 MiB binary => ~3.12 MiB base64 JSON payload

export interface ExtractedSpeechAudio {
  file: File;
  mimeType: string;
  canInline: boolean;
  sampleRate: number;
  durationSec: number;
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function encodeMonoWav(samples: Int16Array, sampleRate: number): Blob {
  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate = sampleRate * 1 * 16/8
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // Bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(offset, samples[i], true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function pickSpeechSampleRate(durationSec: number): number {
  const candidates = [16000, 12000, 8000];
  for (const rate of candidates) {
    const estimatedBytes = 44 + Math.floor(durationSec * rate) * 2;
    if (estimatedBytes <= MAX_INLINE_AUDIO_BYTES) {
      return rate;
    }
  }
  return 8000;
}

/**
 * Extracts and downsamples ONLY the audio track from a video/audio File into a compact
 * mono PCM WAV in the browser (takes ~1s even for 100+ MB MP4s), avoiding multi-megabyte
 * video chunk uploads during caption extraction. Returns null if browser decoding fails.
 */
export async function extractCompactSpeechAudio(
  file: File
): Promise<ExtractedSpeechAudio | null> {
  const cleanMime = (file.type || '').split(';')[0].trim().toLowerCase();

  // Small audio files can already be sent directly without transcoding
  if (cleanMime.startsWith('audio/') && file.size > 0 && file.size <= MAX_INLINE_AUDIO_BYTES) {
    return {
      file,
      mimeType: cleanMime,
      canInline: true,
      sampleRate: 16000,
      durationSec: 0,
    };
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  let audioCtx: AudioContext | null = null;
  try {
    const rawBuffer = await file.arrayBuffer();
    audioCtx = new AudioCtx();
    const decoded = await audioCtx.decodeAudioData(rawBuffer);

    if (!decoded || decoded.duration <= 0 || decoded.numberOfChannels <= 0) {
      return null;
    }

    const targetRate = pickSpeechSampleRate(decoded.duration);
    const outLength = Math.max(1, Math.floor(decoded.duration * targetRate));
    const ratio = decoded.sampleRate / targetRate;
    const channelCount = decoded.numberOfChannels;
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < channelCount; ch++) {
      channels.push(decoded.getChannelData(ch));
    }

    const pcm = new Int16Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const srcStart = Math.floor(i * ratio);
      const srcEnd = Math.min(decoded.length, Math.max(srcStart + 1, Math.floor((i + 1) * ratio)));
      const count = srcEnd - srcStart;

      let sum = 0;
      for (let ch = 0; ch < channelCount; ch++) {
        const data = channels[ch];
        for (let j = srcStart; j < srcEnd; j++) {
          sum += data[j];
        }
      }

      const avg = sum / (count * channelCount);
      const clamped = avg < -1 ? -1 : avg > 1 ? 1 : avg;
      pcm[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    }

    const wavBlob = encodeMonoWav(pcm, targetRate);
    const wavFile = new File([wavBlob], 'speech-audio.wav', { type: 'audio/wav' });

    return {
      file: wavFile,
      mimeType: 'audio/wav',
      canInline: wavBlob.size <= MAX_INLINE_AUDIO_BYTES,
      sampleRate: targetRate,
      durationSec: decoded.duration,
    };
  } catch {
    return null;
  } finally {
    if (audioCtx) {
      await audioCtx.close().catch(() => {});
    }
  }
}
