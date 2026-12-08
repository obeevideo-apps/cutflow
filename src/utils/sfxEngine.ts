import type { SfxType } from '../types/editor';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function dbToGain(db: number): number {
  const clamped = Math.max(-24, Math.min(0, db));
  return Math.pow(10, clamped / 20);
}

/**
 * Synthesizes a studio SFX cue into any Web Audio destination node
 * (speakers for live preview OR MediaStreamAudioDestinationNode for video export).
 */
export function triggerSfxOnNode(
  ctx: AudioContext,
  destination: AudioNode,
  type: SfxType,
  volumeDb = -8,
  sfxGainScale = 1
): void {
  if (type === 'none' || sfxGainScale <= 0) return;

  const now = ctx.currentTime;
  const masterGain = ctx.createGain();
  const safeScale = Math.max(0, Math.min(1.5, sfxGainScale));
  masterGain.gain.setValueAtTime(dbToGain(volumeDb) * 0.55 * safeScale, now);
  masterGain.connect(destination);

  if (type === 'pop') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.09);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.9, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
    return;
  }

  if (type === 'bass_drop') {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.42);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.5);
    return;
  }

  const duration = type === 'riser' ? 0.65 : 0.28;
  const bufferSize = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(type === 'riser' ? 4.5 : 2.2, now);

  const gain = ctx.createGain();

  if (type === 'whoosh') {
    filter.frequency.setValueAtTime(280, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.11);
    filter.frequency.exponentialRampToValueAtTime(340, now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.75, now + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  } else {
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.65, now + duration * 0.9);
    gain.gain.linearRampToValueAtTime(0.001, now + duration);
  }

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  noise.start(now);
  noise.stop(now + duration + 0.02);
}

/**
 * Auditions a studio SFX cue directly to the browser's audio output.
 */
export function playSfxCue(type: SfxType, volumeDb = -8, sfxGainScale = 1): void {
  if (type === 'none' || sfxGainScale <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  triggerSfxOnNode(ctx, ctx.destination, type, volumeDb, sfxGainScale);
}
