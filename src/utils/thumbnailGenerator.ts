const MAX_THUMBNAIL_WIDTH = 420;
const THUMBNAIL_JPEG_QUALITY = 0.72;
const SEEK_TIMEOUT_MS = 3500;

function isCanvasMostlyBlack(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const sampleW = Math.min(32, width);
    const sampleH = Math.min(32, height);
    const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
    let totalLum = 0;
    const pixels = sampleW * sampleH;
    for (let i = 0; i < data.length; i += 4) {
      totalLum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return totalLum / pixels < 10;
  } catch {
    return false;
  }
}

function seekVideoOnce(video: HTMLVideoElement, targetSec: number): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      window.clearTimeout(timer);
      resolve();
    };
    const onSeeked = () => finish();
    const onError = () => finish();
    const timer = window.setTimeout(finish, SEEK_TIMEOUT_MS);

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    try {
      video.currentTime = Math.max(0, targetSec);
    } catch {
      finish();
    }
  });
}

function loadVideoMetadata(video: HTMLVideoElement): Promise<boolean> {
  return new Promise((resolve) => {
    if (video.readyState >= 1 && video.videoWidth > 0) {
      resolve(true);
      return;
    }
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('loadeddata', onData);
      video.removeEventListener('error', onError);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const onMeta = () => {
      if (video.videoWidth > 0) finish(true);
    };
    const onData = () => finish(video.videoWidth > 0);
    const onError = () => finish(false);
    const timer = window.setTimeout(() => finish(video.videoWidth > 0), SEEK_TIMEOUT_MS);

    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('loadeddata', onData);
    video.addEventListener('error', onError);
  });
}

/**
 * Generates a lightweight compressed JPEG thumbnail data URL from a local video file.
 * Automatically retries a later timestamp if the initial frame is nearly black.
 */
export async function captureVideoThumbnail(file: File): Promise<string | null> {
  if (typeof document === 'undefined' || !file || !file.type.startsWith('video/')) {
    return null;
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.src = objectUrl;

  try {
    const loaded = await loadVideoMetadata(video);
    if (!loaded || !video.videoWidth || !video.videoHeight) {
      return null;
    }

    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const initialTime = dur > 0 ? Math.min(1.0, dur * 0.2) : 0;

    const scale = Math.min(1, MAX_THUMBNAIL_WIDTH / video.videoWidth);
    const outW = Math.max(64, Math.round(video.videoWidth * scale));
    const outH = Math.max(64, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    await seekVideoOnce(video, initialTime);
    ctx.drawImage(video, 0, 0, outW, outH);

    // Avoid pure black intro frames (common fade-in shots)
    if (dur > 2 && isCanvasMostlyBlack(ctx, outW, outH)) {
      const retryTime = Math.min(dur * 0.45, Math.max(initialTime + 1.5, 3.0));
      await seekVideoOnce(video, retryTime);
      ctx.drawImage(video, 0, 0, outW, outH);
    }

    const dataUrl = canvas.toDataURL('image/jpeg', THUMBNAIL_JPEG_QUALITY);
    if (!dataUrl || !dataUrl.startsWith('data:image/jpeg')) {
      return null;
    }
    return dataUrl;
  } catch {
    return null;
  } finally {
    try {
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {
      // ignore cleanup errors
    }
    URL.revokeObjectURL(objectUrl);
  }
}
