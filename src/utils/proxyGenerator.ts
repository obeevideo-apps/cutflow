export type ProxyPreset = '360p' | '540p';

export interface ProxyResult {
  preset: ProxyPreset;
  blob: Blob;
  file: File;
  url: string;
  sizeBytes: number;
}

const PRESET_CONFIG: Record<
  ProxyPreset,
  { maxLongEdge: number; fps: number; videoBitsPerSecond: number }
> = {
  '360p': {
    maxLongEdge: 640, // 360x640 (9:16) or 640x360 (16:9) — ultra-lightweight!
    fps: 20,
    videoBitsPerSecond: 500_000, // ~0.5 Mbps (~3 MB per 45s video)
  },
  '540p': {
    maxLongEdge: 960, // 540x960 or 960x540 — sharp & smooth
    fps: 24,
    videoBitsPerSecond: 1_200_000, // ~1.2 Mbps
  },
};

/**
 * Compresses uploaded video into an ultra-lightweight local preview proxy (360p or 540p)
 * while keeping the original full-quality footage untouched for final rendering.
 */
export async function generatePreviewProxy(
  sourceUrl: string,
  preset: ProxyPreset,
  signal: AbortSignal,
  onProgress: (pct: number) => void
): Promise<ProxyResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Browser Anda tidak mendukung kompresi proxy lokal.');
  }

  const cfg = PRESET_CONFIG[preset];

  const video = document.createElement('video');
  video.src = sourceUrl;
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  video.muted = false;
  video.preload = 'auto';

  await new Promise<void>((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('Gagal membaca metadata video untuk kompresi proxy.'));
  });

  const srcW = video.videoWidth || 1280;
  const srcH = video.videoHeight || 720;
  const scale = Math.min(1, cfg.maxLongEdge / Math.max(srcW, srcH));
  const targetW = Math.max(2, Math.round((srcW * scale) / 2) * 2);
  const targetH = Math.max(2, Math.round((srcH * scale) / 2) * 2);
  const duration = Math.max(0.5, video.duration || 1);

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('Canvas 2D tidak tersedia.');
  }

  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioContextClass();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  const audioDest = audioCtx.createMediaStreamDestination();
  try {
    const srcNode = audioCtx.createMediaElementSource(video);
    srcNode.connect(audioDest);
  } catch {
    // Source might not have an audio track
  }

  const canvasStream = canvas.captureStream(cfg.fps);
  const combined = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const mimeCandidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
    'video/mp4',
  ];
  const mimeType =
    mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const recorder = new MediaRecorder(combined, {
    mimeType,
    videoBitsPerSecond: cfg.videoBitsPerSecond,
    audioBitsPerSecond: 64_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let rafId = 0;

  const cleanup = () => {
    cancelAnimationFrame(rafId);
    video.pause();
    video.src = '';
    audioCtx.close().catch(() => {});
  };

  return new Promise((resolve, reject) => {
    let settled = false;

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      cleanup();
      reject(new Error('Kompresi proxy dibatalkan.'));
    };

    if (signal.aborted) {
      handleAbort();
      return;
    }
    signal.addEventListener('abort', handleAbort, { once: true });

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Gagal merekam video proxy terkompresi.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', handleAbort);
      cleanup();
      const blob = new Blob(chunks, { type: mimeType });
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const file = new File([blob], `proxy-${preset}.${ext}`, { type: mimeType });
      resolve({
        preset,
        blob,
        file,
        url: URL.createObjectURL(blob),
        sizeBytes: blob.size,
      });
    };

    const drawLoop = () => {
      if (settled || signal.aborted) return;
      ctx.drawImage(video, 0, 0, targetW, targetH);
      onProgress(Math.min(1, video.currentTime / duration));
      if (video.ended || video.currentTime >= duration - 0.04) {
        onProgress(1);
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      rafId = requestAnimationFrame(drawLoop);
    };

    video.currentTime = 0;
    video
      .play()
      .then(() => {
        recorder.start(250);
        rafId = requestAnimationFrame(drawLoop);
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(new Error('Tidak dapat memutar video sumber untuk membuat proxy.'));
        }
      });
  });
}
