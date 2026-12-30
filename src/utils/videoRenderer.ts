import type {
  AudioMixConfig,
  EditingPlan,
  EditSegment,
  FootageMediaAsset,
  TrackVisibilityMap,
  VideoRotation,
} from '../types/editor';
import { DEFAULT_CAPTION_FONT_SCALE, DEFAULT_TRACK_VISIBILITY, STYLE_PRESETS } from '../types/editor';
import { drawMotionGraphicBRoll, hasActiveMotionGraphic } from './brollMotionGraphics';
import {
  buildCssFilterString,
  computeOverlayRectPct,
  computePlanTotalDuration,
  findActiveTrackSegmentAtTime,
  findFootageClipAtTime,
  findStackedFootageClipsAtTime,
  getEffectiveVideoClips,
  getHighlightedWordIndices,
  resolveGlobalTrackRange,
} from './formatters';
import { triggerSfxOnNode } from './sfxEngine';
import {
  applyVideoPreservesPitch,
  getClipPlaybackStateAtTime,
} from './speedCurve';
import {
  applyCaptionTextCase,
  isNarratorSpeakingAtTime,
  MASTER_NARRATOR_SEGMENT_ID,
  NARRATOR_DUCK_FACTOR,
  type NarratorClip,
} from './narratorAudio';
import { getActiveSubCaptionChunk } from './captionChunks';
import { getActiveMasterCaptionChunkAtTime } from './wordTimingAlign';

export interface BRollAsset {
  file: File;
  url: string;
  kind: 'video' | 'image';
}

export interface RenderOptions {
  plan: EditingPlan;
  videoUrl: string | null;
  bgmUrl?: string | null;
  audioMix?: AudioMixConfig;
  aspectMode: '16:9' | '9:16';
  videoRotation?: VideoRotation;
  sfxEnabled: boolean;
  trackVisibility?: TrackVisibilityMap;
  brollAssets: Record<number, BRollAsset>;
  footageMediaAssets?: Record<string, FootageMediaAsset>;
  narratorClips?: Record<number, NarratorClip>;
  fallbackCreatorImageUrl: string;
  fallbackBrollImageUrl: string;
  signal: AbortSignal;
  onProgress: (progress01: number, currentSec: number, totalSec: number) => void;
}

export interface RenderResult {
  blob: Blob;
  url: string;
  extension: 'mp4' | 'webm';
  mimeType: string;
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 1000);
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function generateSrtContent(plan: EditingPlan): string {
  return [...plan.segments]
    .filter((s) => s.caption.text.trim().length > 0)
    .map((seg) => ({ seg, range: resolveGlobalTrackRange(seg, seg.caption.timing) }))
    .sort((a, b) => a.range.start - b.range.start)
    .map(({ seg, range }, index) => {
      const start = formatSrtTimestamp(range.start);
      const end = formatSrtTimestamp(range.end);
      return `${index + 1}\n${start} --> ${end}\n${seg.caption.text.trim()}\n`;
    })
    .join('\n');
}

function pickSupportedMimeType(): { mimeType: string; extension: 'mp4' | 'webm' } {
  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
    { mimeType: 'video/mp4', extension: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
    { mimeType: 'video/webm', extension: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', extension: 'webm' };
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadVideoElement(src: string, muted: boolean): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const vid = document.createElement('video');
    vid.src = src;
    vid.crossOrigin = 'anonymous';
    vid.playsInline = true;
    vid.muted = muted;
    vid.preload = 'auto';
    vid.onloadedmetadata = () => resolve(vid);
    vid.onerror = () => reject(new Error('Gagal memuat sumber video untuk proses render.'));
  });
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement,
  canvasW: number,
  canvasH: number,
  rotationDeg: VideoRotation = 0,
  cropX = 50
) {
  const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!srcW || !srcH) return;

  const isQuarterTurn = rotationDeg === 90 || rotationDeg === 270;
  const targetW = isQuarterTurn ? canvasH : canvasW;
  const targetH = isQuarterTurn ? canvasW : canvasH;

  const srcRatio = srcW / srcH;
  const dstRatio = targetW / targetH;

  let drawW = targetW;
  let drawH = targetH;

  if (srcRatio > dstRatio) {
    drawH = targetH;
    drawW = targetH * srcRatio;
  } else {
    drawW = targetW;
    drawH = targetW / srcRatio;
  }

  if (rotationDeg === 0) {
    const safeCropX = Number.isFinite(cropX) ? Math.min(100, Math.max(0, cropX)) : 50;
    const offsetX = ((canvasW - drawW) * safeCropX) / 100;
    ctx.drawImage(source, offsetX, (canvasH - drawH) / 2, drawW, drawH);
    return;
  }

  ctx.save();
  ctx.translate(canvasW / 2, canvasH / 2);
  ctx.rotate((rotationDeg * Math.PI) / 180);
  ctx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

function computeCameraTransform(
  seg: EditSegment | null,
  motionSeg: EditSegment | null,
  motionElapsed: number,
  motionDuration: number,
  segElapsed: number,
  canvasW: number,
  canvasH: number
) {
  const progress = Math.min(1, Math.max(0, motionElapsed / Math.max(motionDuration, 0.2)));
  const easeOut = 1 - Math.pow(1 - progress, 3);
  const intensity = motionSeg
    ? Math.min(1, Math.max(0.2, motionSeg.camera_motion.intensity))
    : 0.5;

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let rot = 0;
  let glitchActive = false;
  let fadeAlpha = 1;
  let flashWhiteAlpha = 0;

  if (motionSeg) {
    switch (motionSeg.camera_motion.type) {
      case 'zoom_in':
        scale = 1 + 0.16 * intensity * easeOut;
        break;
      case 'zoom_out':
        scale = 1 + 0.16 * intensity * (1 - easeOut);
        break;
      case 'shake': {
        const decay = Math.max(0, 1 - motionElapsed / 0.85);
        scale = 1.06;
        tx = Math.sin(motionElapsed * 48) * 14 * intensity * decay;
        ty = Math.cos(motionElapsed * 56) * 9 * intensity * decay;
        rot = Math.sin(motionElapsed * 42) * 0.018 * intensity * decay;
        break;
      }
      case 'glitch': {
        scale = 1.04;
        const pulse = (motionElapsed % 0.85) < 0.18;
        if (pulse) {
          glitchActive = true;
          tx = (Math.sin(motionElapsed * 120) > 0 ? 1 : -1) * 12 * intensity;
        }
        break;
      }
      default:
        scale = 1;
        break;
    }
  }

  // CapCut-style entry transitions (first 0.28s of segment)
  const trDur = 0.28;
  if (seg && seg.transition && seg.transition !== 'none' && segElapsed < trDur) {
    const tProg = Math.min(1, Math.max(0, segElapsed / trDur));
    const tEase = 1 - Math.pow(1 - tProg, 3);
    switch (seg.transition) {
      case 'fade_flash':
        fadeAlpha = 0.25 + 0.75 * tEase;
        flashWhiteAlpha = (1 - tProg) * 0.65;
        break;
      case 'whip_pan_left':
        tx += (1 - tEase) * canvasW * 0.18;
        scale *= 1 + (1 - tEase) * 0.08;
        break;
      case 'slide_up':
        ty += (1 - tEase) * canvasH * 0.14;
        fadeAlpha = 0.35 + 0.65 * tEase;
        break;
      case 'glitch_cut':
        glitchActive = true;
        tx += Math.sin(segElapsed * 140) * (1 - tProg) * 18;
        scale *= 1 + (1 - tProg) * 0.05;
        break;
      case 'crossfade':
        fadeAlpha = 0.2 + 0.8 * tEase;
        break;
      case 'whip_slide':
        tx += (1 - tEase) * canvasW * 0.14;
        break;
      case 'flash_white':
        flashWhiteAlpha = (1 - tProg) * 0.82;
        break;
      case 'zoom_blur':
        scale *= 1 + (1 - tEase) * 0.24;
        flashWhiteAlpha = (1 - tProg) * 0.22;
        break;
    }
  }

  return { scale, tx, ty, rot, glitchActive, fadeAlpha, flashWhiteAlpha };
}

function drawDynamicCaption(
  ctx: CanvasRenderingContext2D,
  seg: EditSegment,
  segElapsed: number,
  capRangeDuration: number,
  width: number,
  height: number,
  plan: EditingPlan,
  aspectMode: '16:9' | '9:16',
  masterChunkOverride?: {
    words: string[];
    chunkElapsedSec: number;
  } | null
) {
  const preset = STYLE_PRESETS.find((p) => p.id === plan.selected_style);
  const primaryColor = seg.caption.text_color || plan.style_profile?.primary_color || '#FFFFFF';
  const highlightColor =
    seg.caption.highlight_color || plan.style_profile?.highlight_color || preset?.accentHex || '#FACC15';
  const isUppercase = preset?.captionCase !== 'title';

  const hasExplicitCase = Boolean(seg.caption.text_case);
  const rawWords = masterChunkOverride
    ? masterChunkOverride.words.map((w) =>
        hasExplicitCase ? applyCaptionTextCase(w, seg.caption.text_case) : w
      )
    : (() => {
        const casedText = hasExplicitCase
          ? applyCaptionTextCase(seg.caption.text.trim(), seg.caption.text_case)
          : seg.caption.text.trim();
        const subChunk = getActiveSubCaptionChunk(casedText, Math.max(0.4, capRangeDuration), segElapsed);
        return subChunk ? subChunk.words : casedText.split(/\s+/).filter(Boolean).slice(0, 4);
      })();
  if (rawWords.length === 0) return;

  const displayWords = hasExplicitCase
    ? rawWords
    : rawWords.map((w) => (isUppercase ? w.toUpperCase() : w));
  const highlightedIndices = getHighlightedWordIndices(displayWords, seg.caption.highlight_word || '');

  // Snappy entry animation progress (first 0.11s of each active sub-caption beat)
  const fallbackSub = masterChunkOverride
    ? null
    : getActiveSubCaptionChunk(
        hasExplicitCase
          ? applyCaptionTextCase(seg.caption.text.trim(), seg.caption.text_case)
          : seg.caption.text.trim(),
        Math.max(0.4, capRangeDuration),
        segElapsed
      );
  const localElapsed = masterChunkOverride
    ? masterChunkOverride.chunkElapsedSec
    : fallbackSub
    ? fallbackSub.chunkElapsedSec
    : segElapsed;
  const animDur = seg.caption.animation === 'fade_clean' ? 0.14 : 0.11;
  const animT = Math.min(1, Math.max(0, localElapsed / animDur));
  const ease = 1 - Math.pow(1 - animT, 3);
  const punchAlpha = 0.35 + 0.65 * ease;
  let alpha = 1;
  let scale = 1;
  let offsetY = 0;

  switch (seg.caption.animation) {
    case 'pop_scale':
      alpha = punchAlpha;
      scale = 0.86 + 0.14 * ease;
      offsetY = (1 - ease) * 12;
      break;
    case 'slide_up':
      alpha = punchAlpha;
      offsetY = (1 - ease) * 22;
      break;
    case 'punch_impact':
      alpha = punchAlpha;
      scale = 1.18 - 0.18 * ease;
      break;
    case 'fade_clean':
      alpha = ease;
      break;
    case 'glitch_reveal':
      alpha = animT < 0.4 ? 0.72 : 1;
      scale = 0.94 + 0.06 * ease;
      break;
  }

  const fontScale = Math.min(
    1.45,
    Math.max(DEFAULT_CAPTION_FONT_SCALE, seg.caption.font_scale ?? DEFAULT_CAPTION_FONT_SCALE)
  );
  const baseFontSize = Math.round(
    (aspectMode === '9:16' ? width * 0.07 : height * 0.078) * fontScale
  );
  const styleFontHint = (plan.style_profile?.font_style || '').toLowerCase();
  const isSerifCaption =
    plan.style_profile?.card_style === 'editorial_paper' ||
    (styleFontHint.includes('serif') && !styleFontHint.includes('sans-serif'));
  const fontFamily = isSerifCaption
    ? '"Playfair Display", "Merriweather", Georgia, serif'
    : plan.style_profile?.card_style === 'glass_clean'
    ? '"Inter", "Plus Jakarta Sans", sans-serif'
    : '"Plus Jakarta Sans", sans-serif';

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `800 ${baseFontSize}px ${fontFamily}`;
  ctx.textBaseline = 'middle';

  // Split into 1 or 2 balanced lines if wide (respecting 9:16 safe-zone width)
  const boxStyle = seg.caption.box_style || 'none';
  const rawSpaceWidth = ctx.measureText(' ').width;
  // Thick strokes extend outward by lineWidth/2 on each glyph side; reserve real visible gap
  // so adjacent words (especially scaled highlighted words) never visually merge.
  const strokeBleed =
    boxStyle === 'outline_thick'
      ? Math.max(8, baseFontSize * 0.16)
      : boxStyle === 'none'
      ? Math.max(4, baseFontSize * 0.09)
      : 0;
  const spaceWidth = Math.max(rawSpaceWidth, baseFontSize * 0.3) + strokeBleed;
  const highlightScale = 1.07;
  const highlightSidePad = Math.max(3, baseFontSize * 0.045);

  const measureTokenWidth = (word: string, flatIdx: number): number => {
    const baseW = ctx.measureText(word).width;
    if (highlightedIndices.has(flatIdx)) {
      return baseW * highlightScale + highlightSidePad * 2;
    }
    return baseW;
  };

  const maxLineWidth = height > width ? width * 0.78 : width * 0.84;
  const lines: Array<Array<{ word: string; flatIdx: number; tokenW: number }>> = [];
  let currentLine: Array<{ word: string; flatIdx: number; tokenW: number }> = [];
  let currentLineW = 0;

  displayWords.forEach((w, flatIdx) => {
    const tokenW = measureTokenWidth(w, flatIdx);
    const nextW = currentLine.length > 0 ? currentLineW + spaceWidth + tokenW : tokenW;
    if (currentLine.length > 0 && nextW > maxLineWidth) {
      lines.push(currentLine);
      currentLine = [{ word: w, flatIdx, tokenW }];
      currentLineW = tokenW;
    } else {
      currentLine.push({ word: w, flatIdx, tokenW });
      currentLineW = nextW;
    }
  });
  if (currentLine.length > 0) lines.push(currentLine);

  // Rebalance 2-line captions when a single short word wraps awkwardly onto line 2
  if (lines.length === 2 && lines[0].length >= 2 && lines[1].length === 1 && displayWords.length >= 3) {
    const moved = lines[0][lines[0].length - 1];
    const newLine2W = moved.tokenW + spaceWidth + lines[1][0].tokenW;
    if (newLine2W <= maxLineWidth) {
      lines[0].pop();
      lines[1].unshift(moved);
    }
  }

  const lineHeight = baseFontSize * 1.18;
  const totalBlockHeight = lines.length * lineHeight;

  const isVerticalFrame = height > width;
  let anchorY = height * 0.5;
  if (seg.caption.position === 'upper_center') {
    anchorY = isVerticalFrame ? height * 0.25 : height * 0.22;
  } else if (seg.caption.position === 'lower_third') {
    // Vertical 9:16 safe-zone text bottom boundary sits cleanly above bottom UI
    anchorY = isVerticalFrame ? height * 0.69 : height * 0.78;
  }

  // True horizontal center so captions always look balanced inside the frame
  const anchorX = width / 2;
  ctx.translate(anchorX, anchorY + offsetY);
  ctx.scale(scale, scale);

  const lineWidths = lines.map((lineTokens) => {
    const sumTokens = lineTokens.reduce((acc, t) => acc + t.tokenW, 0);
    return sumTokens + spaceWidth * Math.max(0, lineTokens.length - 1);
  });

  // CapCut-style rounded caption box background if enabled
  const hasBackdropBox =
    boxStyle === 'dark_box' ||
    boxStyle === 'accent_box' ||
    boxStyle === 'white_box' ||
    boxStyle === 'highlight_pill';
  if (hasBackdropBox && lineWidths.length > 0) {
    const maxW = Math.max(...lineWidths);
    const padX = baseFontSize * 0.48;
    const padY = baseFontSize * 0.26;
    const boxW = maxW + padX * 2;
    const boxH = totalBlockHeight + padY * 2;
    const r = Math.min(18, baseFontSize * 0.28);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-boxW / 2 + r, -boxH / 2);
    ctx.lineTo(boxW / 2 - r, -boxH / 2);
    ctx.quadraticCurveTo(boxW / 2, -boxH / 2, boxW / 2, -boxH / 2 + r);
    ctx.lineTo(boxW / 2, boxH / 2 - r);
    ctx.quadraticCurveTo(boxW / 2, boxH / 2, boxW / 2 - r, boxH / 2);
    ctx.lineTo(-boxW / 2 + r, boxH / 2);
    ctx.quadraticCurveTo(-boxW / 2, boxH / 2, -boxW / 2, boxH / 2 - r);
    ctx.lineTo(-boxW / 2, -boxH / 2 + r);
    ctx.quadraticCurveTo(-boxW / 2, -boxH / 2, -boxW / 2 + r, -boxH / 2);
    ctx.closePath();
    ctx.fillStyle =
      boxStyle === 'accent_box'
        ? '#EA580C'
        : boxStyle === 'white_box'
        ? '#FFFFFF'
        : boxStyle === 'highlight_pill'
        ? 'rgba(11, 14, 20, 0.9)'
        : 'rgba(8, 11, 16, 0.84)';
    ctx.fill();
    if (boxStyle === 'highlight_pill') {
      ctx.clip();
      ctx.fillStyle = highlightColor;
      ctx.fillRect(-boxW / 2, -boxH / 2, Math.max(6, baseFontSize * 0.14), boxH);
    }
    ctx.restore();
  }

  const drawSingleToken = (
    token: { word: string; flatIdx: number; tokenW: number },
    centerX: number,
    y: number,
    pass: 'stroke' | 'fill'
  ) => {
    const isHighlight = highlightedIndices.has(token.flatIdx);
    ctx.save();
    ctx.translate(centerX, y);
    if (isHighlight) {
      ctx.scale(highlightScale, highlightScale);
    }
    ctx.textAlign = 'center';

    if (pass === 'stroke') {
      ctx.lineJoin = 'round';
      ctx.miterLimit = 2;
      ctx.lineWidth =
        boxStyle === 'outline_thick'
          ? Math.max(10, baseFontSize * 0.22)
          : Math.max(6, baseFontSize * 0.14);
      ctx.strokeStyle = boxStyle === 'outline_thick' ? '#0B0E14' : 'rgba(8, 11, 16, 0.92)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      ctx.shadowBlur = boxStyle === 'outline_thick' ? 4 : 16;
      ctx.shadowOffsetY = boxStyle === 'outline_thick' ? 6 : 4;
      ctx.strokeText(token.word, 0, 0);
    } else {
      if (boxStyle === 'neon_glow') {
        ctx.shadowColor = highlightColor;
        ctx.shadowBlur = Math.max(18, baseFontSize * 0.45);
        ctx.shadowOffsetY = 0;
      }
      ctx.fillStyle =
        boxStyle === 'accent_box'
          ? isHighlight
            ? '#FEF08A'
            : '#FFFFFF'
          : boxStyle === 'white_box'
          ? isHighlight
            ? highlightColor === '#FFFFFF' || highlightColor === '#FEF08A'
              ? '#EA580C'
              : highlightColor
            : '#0B0E14'
          : isHighlight
          ? highlightColor
          : primaryColor;
      ctx.fillText(token.word, 0, 0);
    }
    ctx.restore();
  };

  lines.forEach((lineTokens, lineIdx) => {
    const y = (lineIdx - (lines.length - 1) / 2) * lineHeight;
    const totalLineW = lineWidths[lineIdx];
    const hasStrokePass = boxStyle === 'none' || boxStyle === 'outline_thick';

    const positions: Array<{ token: { word: string; flatIdx: number; tokenW: number }; centerX: number }> = [];
    let cursorX = -totalLineW / 2;
    lineTokens.forEach((token) => {
      positions.push({ token, centerX: cursorX + token.tokenW / 2 });
      cursorX += token.tokenW + spaceWidth;
    });

    if (hasStrokePass) {
      positions.forEach(({ token, centerX }) => drawSingleToken(token, centerX, y, 'stroke'));
    }
    positions.forEach(({ token, centerX }) => drawSingleToken(token, centerX, y, 'fill'));
  });

  ctx.restore();
}

/**
 * Renders the full edited video in-browser (Canvas 30fps + Web Audio mix + MediaRecorder)
 * burning in camera motions, <=4-word captions, attached B-Roll cutaways, and synthesized SFX.
 */
export async function renderEditedVideo(options: RenderOptions): Promise<RenderResult> {
  const {
    plan,
    videoUrl,
    bgmUrl,
    audioMix,
    aspectMode,
    videoRotation,
    sfxEnabled,
    trackVisibility,
    brollAssets,
    footageMediaAssets,
    narratorClips,
    fallbackCreatorImageUrl,
    fallbackBrollImageUrl,
    signal,
    onProgress,
  } = options;

  const tv = trackVisibility ?? DEFAULT_TRACK_VISIBILITY;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Browser Anda tidak mendukung MediaRecorder untuk ekspor video.');
  }

  const preset = STYLE_PRESETS.find((p) => p.id === plan.selected_style);
  const highlightColor = plan.style_profile?.highlight_color || preset?.accentHex || '#FACC15';
  const voiceVolume = audioMix?.voiceVolume ?? 1;
  const narratorVolume = audioMix?.narratorVolume ?? 1;
  const narratorDucking = audioMix?.narratorDucking !== false;
  const bgmVolume = tv.bgm ? audioMix?.bgmVolume ?? 0.28 : 0;
  const sfxScale = audioMix?.sfxVolume ?? 0.85;
  const autoDucking = Boolean(audioMix?.autoDucking);
  const cssColorFilter = buildCssFilterString(plan.color_filter);

  // Load main video or demo studio images first so we can match native source resolution (up to 1080p)
  let mainVideo: HTMLVideoElement | null = null;
  let creatorFallbackImg: HTMLImageElement | null = null;
  let brollFallbackImg: HTMLImageElement | null = null;

  if (videoUrl) {
    mainVideo = await loadVideoElement(videoUrl, false);
  } else {
    [creatorFallbackImg, brollFallbackImg] = await Promise.all([
      loadImage(fallbackCreatorImageUrl),
      loadImage(fallbackBrollImageUrl),
    ]);
  }

  const videoClips = getEffectiveVideoClips(
    plan,
    mainVideo && Number.isFinite(mainVideo.duration) && mainVideo.duration > 0
      ? mainVideo.duration
      : plan.total_duration_sec
  );
  const baseTotalDuration = Math.max(1, computePlanTotalDuration(plan, videoClips));

  const srcMaxDim = mainVideo ? Math.max(mainVideo.videoWidth || 0, mainVideo.videoHeight || 0) : 1280;
  const useFullHd = srcMaxDim >= 1600;
  const width = aspectMode === '9:16' ? (useFullHd ? 1080 : 720) : useFullHd ? 1920 : 1280;
  const height = aspectMode === '9:16' ? (useFullHd ? 1920 : 1280) : useFullHd ? 1080 : 720;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Gagal menginisialisasi Canvas 2D untuk render video.');
  }

  // Preload user-attached B-Roll assets per segment
  const loadedBrollMap = new Map<number, HTMLVideoElement | HTMLImageElement>();
  for (const [segIdStr, asset] of Object.entries(brollAssets)) {
    const segId = Number(segIdStr);
    if (asset.kind === 'image') {
      const img = await loadImage(asset.url);
      if (img) loadedBrollMap.set(segId, img);
    } else {
      try {
        const bVid = await loadVideoElement(asset.url, true);
        bVid.loop = true;
        loadedBrollMap.set(segId, bVid);
      } catch {
        // Ignore broken B-Roll video and fallback gracefully
      }
    }
  }

  // Set up Web Audio graph for mixing original video audio + BGM + synthesized SFX
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioContextClass();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  const audioDestination = audioCtx.createMediaStreamDestination();

  // Keep audio track alive even during silence with a silent constant oscillator gain = 0
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;
  const silentOsc = audioCtx.createOscillator();
  silentOsc.connect(silentGain);
  silentGain.connect(audioDestination);
  silentOsc.start();

  // Preload extra uploaded multi-layer footage video assets
  const loadedExtraFootageMap = new Map<
    string,
    { video: HTMLVideoElement; gainNode: GainNode | null }
  >();
  if (footageMediaAssets) {
    const referencedMediaIds = new Set<string>();
    for (const clip of videoClips) {
      if (clip.media_id && footageMediaAssets[clip.media_id]) {
        referencedMediaIds.add(clip.media_id);
      }
    }
    for (const mediaId of referencedMediaIds) {
      const asset = footageMediaAssets[mediaId];
      try {
        const extraVid = await loadVideoElement(asset.url, false);
        let extraGain: GainNode | null = null;
        try {
          const srcNode = audioCtx.createMediaElementSource(extraVid);
          extraGain = audioCtx.createGain();
          extraGain.gain.value = 0;
          srcNode.connect(extraGain);
          extraGain.connect(audioDestination);
        } catch {
          extraGain = null;
        }
        loadedExtraFootageMap.set(mediaId, { video: extraVid, gainNode: extraGain });
      } catch {
        // Ignore broken extra footage asset gracefully
      }
    }
  }
  const activeExtraFootageClipIdMap = new Map<string, number>();

  let voiceGainNode: GainNode | null = null;
  if (mainVideo) {
    try {
      const sourceNode = audioCtx.createMediaElementSource(mainVideo);
      voiceGainNode = audioCtx.createGain();
      voiceGainNode.gain.value = tv.footage ? Math.max(0, Math.min(1.5, voiceVolume)) : 0;
      sourceNode.connect(voiceGainNode);
      voiceGainNode.connect(audioDestination);
    } catch {
      // Fallback if media element audio capture isn't supported
    }
  }

  let bgmAudio: HTMLAudioElement | null = null;
  let bgmGainNode: GainNode | null = null;
  if (bgmUrl && bgmVolume > 0) {
    try {
      bgmAudio = document.createElement('audio');
      bgmAudio.src = bgmUrl;
      bgmAudio.loop = true;
      bgmAudio.crossOrigin = 'anonymous';
      const bgmSource = audioCtx.createMediaElementSource(bgmAudio);
      bgmGainNode = audioCtx.createGain();
      bgmGainNode.gain.setValueAtTime(0.001, audioCtx.currentTime);
      bgmSource.connect(bgmGainNode);
      bgmGainNode.connect(audioDestination);
    } catch {
      bgmAudio = null;
    }
  }

  // Decode generated AI narrator WAV clips for sample-accurate mixing into rendered video
  const decodedNarratorClips: Array<{
    segmentId: number;
    startSec: number;
    buffer: AudioBuffer;
  }> = [];
  const narratorGainNode = audioCtx.createGain();
  narratorGainNode.gain.value = Math.max(0, Math.min(1.5, narratorVolume));
  narratorGainNode.connect(audioDestination);
  if (narratorClips && Object.keys(narratorClips).length > 0 && narratorVolume > 0) {
    const masterClip = narratorClips[MASTER_NARRATOR_SEGMENT_ID];
    if (masterClip) {
      try {
        const arr = await masterClip.blob.arrayBuffer();
        const buffer = await audioCtx.decodeAudioData(arr.slice(0));
        decodedNarratorClips.push({
          segmentId: MASTER_NARRATOR_SEGMENT_ID,
          startSec: 0,
          buffer,
        });
      } catch {
        // Ignore broken master clip gracefully
      }
    } else {
      for (const seg of plan.segments) {
        const clip = narratorClips[seg.segment_id];
        if (!clip) continue;
        try {
          const arr = await clip.blob.arrayBuffer();
          const buffer = await audioCtx.decodeAudioData(arr.slice(0));
          decodedNarratorClips.push({
            segmentId: seg.segment_id,
            startSec: Math.max(0, seg.start_time),
            buffer,
          });
        } catch {
          // Ignore single broken clip so export still succeeds
        }
      }
    }
  }
  const activeNarratorSources: AudioBufferSourceNode[] = [];
  let currentNarratorSource: AudioBufferSourceNode | null = null;
  const triggeredNarratorSegIds = new Set<number>();

  // Guarantee +0.6s tail buffer after BOTH timeline end and last narrator clip end so CTA audio finishes 100%
  const narratorMaxEnd = decodedNarratorClips.reduce(
    (max, entry) => Math.max(max, entry.startSec + entry.buffer.duration),
    0
  );
  const RENDER_TAIL_BUFFER_SEC = 0.6;
  const totalDuration = Math.max(1, Math.max(baseTotalDuration, narratorMaxEnd) + RENDER_TAIL_BUFFER_SEC);

  const canvasStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...audioDestination.stream.getAudioTracks(),
  ]);

  const { mimeType, extension } = pickSupportedMimeType();
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: useFullHd ? 8_000_000 : 5_000_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let rafId = 0;
  let activeBrollVideo: HTMLVideoElement | null = null;
  let lastTriggeredBrollSegId: number | null = null;
  let activeFootageClipId: number | null = null;
  const triggeredSfxSegIds = new Set<number>();

  const cleanup = () => {
    cancelAnimationFrame(rafId);
    if (mainVideo) {
      mainVideo.pause();
      mainVideo.src = '';
    }
    if (bgmAudio) {
      bgmAudio.pause();
      bgmAudio.src = '';
    }
    if (activeBrollVideo) {
      activeBrollVideo.pause();
    }
    loadedBrollMap.forEach((media) => {
      if (media instanceof HTMLVideoElement) {
        media.pause();
        media.src = '';
      }
    });
    loadedExtraFootageMap.forEach(({ video: extraVid }) => {
      extraVid.pause();
      extraVid.src = '';
    });
    loadedExtraFootageMap.clear();
    activeNarratorSources.forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    });
    activeNarratorSources.length = 0;
    try {
      silentOsc.stop();
    } catch {
      // ignore
    }
    audioCtx.close().catch(() => {});
  };

  return new Promise<RenderResult>((resolve, reject) => {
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
      reject(new Error('Proses render dibatalkan oleh pengguna.'));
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
      reject(new Error('MediaRecorder mengalami kendala saat merekam frame video.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', handleAbort);
      cleanup();
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      resolve({ blob, url, extension, mimeType });
    };

    const startRenderLoop = async () => {
      try {
        const firstClip = findFootageClipAtTime(videoClips, 0);
        if (mainVideo && tv.footage && firstClip) {
          activeFootageClipId = firstClip.clip_id;
          const initSpeed = getClipPlaybackStateAtTime(firstClip, 0);
          mainVideo.currentTime = firstClip.source_start;
          mainVideo.playbackRate = initSpeed.rate;
          applyVideoPreservesPitch(mainVideo, firstClip.preserve_pitch !== false);
          mainVideo.muted = Boolean(firstClip.muted);
          await mainVideo.play();
        }
        const bgmTiming = audioMix?.bgmTiming;
        if (bgmAudio) {
          const trimStart = Math.max(0, bgmTiming?.trim_start_sec ?? 0);
          bgmAudio.currentTime = trimStart;
          if (!bgmTiming || bgmTiming.start_sec <= 0.05) {
            bgmAudio.play().catch(() => {});
          }
        }
        recorder.start(250);

        const startedAt = performance.now();

        const renderFrame = (now: number) => {
          if (settled || signal.aborted) return;

          const elapsed = (now - startedAt) / 1000;
          const clampedTime = Math.min(totalDuration, elapsed);
          onProgress(Math.min(1, clampedTime / totalDuration), clampedTime, totalDuration);

          // Hold final visual frame smoothly during the +0.6s audio tail buffer instead of flashing black
          const visualTime = Math.min(clampedTime, Math.max(0, baseTotalDuration - 0.01));
          const stackedFootageClips = tv.footage
            ? findStackedFootageClipsAtTime(videoClips, visualTime, plan.footage_layers)
            : [];
          const activeClip = stackedFootageClips.find((c) => !c.media_id) || null;
          // Precompute last fullscreen clip on timeline so shorter background footage
          // cleanly holds its final frame instead of turning pure black under Master VO.
          const getClipEnd = (c: typeof videoClips[number]) => c.timeline_start + c.duration;
          const maxFootageTimelineEnd = videoClips.reduce(
            (max, c) => Math.max(max, getClipEnd(c)),
            0
          );
          const isHoldingTailFrame =
            tv.footage &&
            stackedFootageClips.length === 0 &&
            videoClips.length > 0 &&
            visualTime >= maxFootageTimelineEnd - 0.02;
          const tailHoldClip = isHoldingTailFrame
            ? [...videoClips]
                .filter((c) => c.overlay?.mode !== 'overlay')
                .sort((a, b) => getClipEnd(b) - getClipEnd(a))[0] ||
              [...videoClips].sort((a, b) => getClipEnd(b) - getClipEnd(a))[0] ||
              null
            : null;
          const holdMainVideo = Boolean(tailHoldClip && !tailHoldClip.media_id && mainVideo);
          if (mainVideo) {
            if (activeClip) {
              const { rate, sourceTime: expectedSrc } = getClipPlaybackStateAtTime(
                activeClip,
                visualTime
              );
              const switched = activeFootageClipId !== activeClip.clip_id;
              activeFootageClipId = activeClip.clip_id;
              if (mainVideo.muted !== Boolean(activeClip.muted)) {
                mainVideo.muted = Boolean(activeClip.muted);
              }
              if (switched) {
                applyVideoPreservesPitch(mainVideo, activeClip.preserve_pitch !== false);
              }
              if (Math.abs(mainVideo.playbackRate - rate) > 0.01) {
                try {
                  mainVideo.playbackRate = rate;
                } catch {
                  // ignore
                }
              }
              if (switched || Math.abs(mainVideo.currentTime - expectedSrc) > 0.28) {
                try {
                  mainVideo.currentTime = expectedSrc;
                } catch {
                  // ignore
                }
              }
              if (mainVideo.paused && !mainVideo.ended) {
                mainVideo.play().catch(() => {});
              }
              if (voiceGainNode) {
                const targetVoice = activeClip.muted ? 0 : Math.max(0, Math.min(1.5, voiceVolume));
                voiceGainNode.gain.setTargetAtTime(targetVoice, audioCtx.currentTime, 0.02);
              }
            } else if (holdMainVideo && tailHoldClip) {
              activeFootageClipId = tailHoldClip.clip_id;
              if (!mainVideo.paused) mainVideo.pause();
              const rawHoldEnd = Number.isFinite(mainVideo.duration) && mainVideo.duration > 0
                ? Math.min(tailHoldClip.source_end, mainVideo.duration)
                : tailHoldClip.source_end;
              const holdTime = Math.max(0, rawHoldEnd - 0.05);
              if (Math.abs(mainVideo.currentTime - holdTime) > 0.15) {
                try {
                  mainVideo.currentTime = holdTime;
                } catch {
                  // ignore
                }
              }
              if (voiceGainNode) {
                voiceGainNode.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02);
              }
            } else {
              activeFootageClipId = null;
              if (!mainVideo.paused) mainVideo.pause();
              if (voiceGainNode) {
                voiceGainNode.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02);
              }
            }
          }

          // Sync all extra uploaded multi-layer footage videos
          const activeExtraByMedia = new Map<string, typeof stackedFootageClips[number]>();
          for (const sc of stackedFootageClips) {
            if (sc.media_id && loadedExtraFootageMap.has(sc.media_id)) {
              activeExtraByMedia.set(sc.media_id, sc);
            }
          }
          loadedExtraFootageMap.forEach(({ video: extraVid, gainNode: extraGain }, mediaId) => {
            const sc = activeExtraByMedia.get(mediaId);
            if (!sc) {
              activeExtraFootageClipIdMap.delete(mediaId);
              if (!extraVid.paused) extraVid.pause();
              if (extraGain) extraGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.02);
              return;
            }
            const { rate, sourceTime: expectedSrc } = getClipPlaybackStateAtTime(sc, visualTime);
            const switched = activeExtraFootageClipIdMap.get(mediaId) !== sc.clip_id;
            activeExtraFootageClipIdMap.set(mediaId, sc.clip_id);
            if (extraVid.muted !== Boolean(sc.muted)) extraVid.muted = Boolean(sc.muted);
            if (switched) applyVideoPreservesPitch(extraVid, sc.preserve_pitch !== false);
            if (Math.abs(extraVid.playbackRate - rate) > 0.01) {
              try {
                extraVid.playbackRate = rate;
              } catch {
                // ignore
              }
            }
            if (switched || Math.abs(extraVid.currentTime - expectedSrc) > 0.28) {
              try {
                extraVid.currentTime = expectedSrc;
              } catch {
                // ignore
              }
            }
            if (extraVid.paused && !extraVid.ended) {
              extraVid.play().catch(() => {});
            }
            if (extraGain) {
              const targetVol = sc.muted ? 0 : Math.max(0, Math.min(1.5, voiceVolume));
              extraGain.gain.setTargetAtTime(targetVol, audioCtx.currentTime, 0.02);
            }
          });

          const activeSeg =
            plan.segments.find((s) => clampedTime >= s.start_time && clampedTime < s.end_time) ||
            null;

          // Trigger decoded AI narrator clips at their exact segment start_time (stopping any prior clip to prevent overlap)
          if (decodedNarratorClips.length > 0 && narratorVolume > 0) {
            for (let i = 0; i < decodedNarratorClips.length; i++) {
              const entry = decodedNarratorClips[i];
              if (triggeredNarratorSegIds.has(entry.segmentId)) continue;
              const offset = clampedTime - entry.startSec;
              if (offset >= -0.04 && offset < entry.buffer.duration - 0.05) {
                triggeredNarratorSegIds.add(entry.segmentId);
                if (currentNarratorSource) {
                  try {
                    currentNarratorSource.stop();
                    currentNarratorSource.disconnect();
                  } catch {
                    // Ignore already-ended source
                  }
                  currentNarratorSource = null;
                }
                try {
                  const src = audioCtx.createBufferSource();
                  src.buffer = entry.buffer;
                  src.connect(narratorGainNode);
                  const safeOffset = Math.max(0, offset);
                  src.start(audioCtx.currentTime, safeOffset);
                  currentNarratorSource = src;
                  src.onended = () => {
                    if (currentNarratorSource === src) {
                      currentNarratorSource = null;
                    }
                  };
                  activeNarratorSources.push(src);
                } catch {
                  // Ignore scheduling errors
                }
              }
            }
          }

          // Smooth BGM fade-in, trim window, speech-aware & narrator -10 dB auto-ducking, and fade-out
          if (bgmAudio && bgmGainNode && bgmVolume > 0) {
            const bStart = Math.max(0, bgmTiming?.start_sec ?? 0);
            const bDur = Math.max(0.3, bgmTiming?.duration_sec ?? totalDuration);
            const bTrim = Math.max(0, bgmTiming?.trim_start_sec ?? 0);
            const bEnd = bStart + bDur;
            const bgmActiveNow = !bgmTiming || (clampedTime >= bStart - 0.01 && clampedTime <= bEnd + 0.01);

            if (bgmActiveNow) {
              if (bgmAudio.paused) {
                try {
                  bgmAudio.currentTime =
                    (bTrim + Math.max(0, clampedTime - bStart)) % Math.max(1, bgmAudio.duration || 60);
                } catch {
                  // ignore
                }
                bgmAudio.play().catch(() => {});
              }
              const bgmLocalElapsed = Math.max(0, clampedTime - bStart);
              const bgmRemaining = Math.max(0, bEnd - clampedTime);
              const fadeInDur = Math.min(1.0, bDur * 0.2);
              const fadeInFrac =
                fadeInDur > 0 ? Math.min(1, Math.max(0.05, bgmLocalElapsed / fadeInDur)) : 1;
              const fadeOutFrac = bgmRemaining <= 1.2 ? Math.max(0.02, bgmRemaining / 1.2) : 1;
              const hasSpeech = Boolean(activeSeg?.transcript_excerpt?.trim());
              const speechDuck = autoDucking && hasSpeech ? 0.42 : 1;
              const isNarratorNow = isNarratorSpeakingAtTime(plan, narratorClips, clampedTime);
              const narratorDuck = narratorDucking && isNarratorNow ? NARRATOR_DUCK_FACTOR : 1;
              const duckFactor = Math.min(speechDuck, narratorDuck);
              const targetBgmGain = Math.max(
                0.001,
                bgmVolume * fadeInFrac * fadeOutFrac * duckFactor
              );
              bgmGainNode.gain.setTargetAtTime(targetBgmGain, audioCtx.currentTime, 0.06);
            } else {
              if (!bgmAudio.paused) bgmAudio.pause();
              bgmGainNode.gain.setTargetAtTime(0.001, audioCtx.currentTime, 0.03);
            }
          }

          // Resolve independent track windows at visualTime
          const brollMatch = tv.broll ? findActiveTrackSegmentAtTime(plan, 'broll', visualTime) : null;
          const motionMatch = tv.motion ? findActiveTrackSegmentAtTime(plan, 'motion', visualTime) : null;
          const capMatch = tv.caption ? findActiveTrackSegmentAtTime(plan, 'caption', visualTime) : null;

          const brollSeg = brollMatch?.seg ?? null;
          const brollRange = brollMatch?.range ?? null;

          if ((brollSeg?.segment_id ?? null) !== lastTriggeredBrollSegId) {
            lastTriggeredBrollSegId = brollSeg?.segment_id ?? null;
            if (activeBrollVideo) {
              activeBrollVideo.pause();
              activeBrollVideo = null;
            }
            if (brollSeg) {
              const nextBroll = loadedBrollMap.get(brollSeg.segment_id);
              if (nextBroll instanceof HTMLVideoElement) {
                nextBroll.currentTime = 0;
                nextBroll.play().catch(() => {});
                activeBrollVideo = nextBroll;
              }
            }
          }

          // Trigger SFX across ALL segments by independent global SFX timing
          if (sfxEnabled && tv.sfx) {
            for (let i = 0; i < plan.segments.length; i++) {
              const s = plan.segments[i];
              if (!s.sfx?.type || s.sfx.type === 'none') continue;
              if (triggeredSfxSegIds.has(s.segment_id)) continue;
              const sfxRange = resolveGlobalTrackRange(s, s.sfx.timing);
              if (clampedTime >= sfxRange.start - 0.01 && clampedTime <= sfxRange.end + 0.1) {
                triggeredSfxSegIds.add(s.segment_id);
                triggerSfxOnNode(
                  audioCtx,
                  audioDestination,
                  s.sfx.type,
                  s.sfx.volume_db,
                  sfxScale
                );
              }
            }
          }

          // Clear canvas background
          ctx.fillStyle = '#080B10';
          ctx.fillRect(0, 0, width, height);

          const attachedBroll = brollSeg ? loadedBrollMap.get(brollSeg.segment_id) : undefined;
          const isOverlayMode = Boolean(brollSeg?.b_roll.overlay?.mode === 'overlay');
          const useMotionGraphic = Boolean(brollSeg && !attachedBroll && hasActiveMotionGraphic(brollSeg));

          // Main fullscreen layer: either fullscreen B-Roll or active Footage VideoClip
          let baseVisual: HTMLVideoElement | HTMLImageElement | null = null;
          const useFullscreenMg = useMotionGraphic && !isOverlayMode;
          if (!useFullscreenMg) {
            if (brollSeg && !isOverlayMode) {
              if (attachedBroll) {
                baseVisual = attachedBroll;
              } else if (!mainVideo && brollFallbackImg) {
                baseVisual = brollFallbackImg;
              }
            }
            const holdExtraEntry =
              tailHoldClip && tailHoldClip.media_id
                ? loadedExtraFootageMap.get(tailHoldClip.media_id)
                : undefined;
            if (!baseVisual && (activeClip || holdMainVideo || (!mainVideo && clampedTime >= baseTotalDuration - 0.02))) {
              baseVisual = mainVideo || creatorFallbackImg;
            } else if (!baseVisual && holdExtraEntry && tailHoldClip) {
              const extraVid = holdExtraEntry.video;
              if (!extraVid.paused) extraVid.pause();
              const rawHoldEnd =
                Number.isFinite(extraVid.duration) && extraVid.duration > 0
                  ? Math.min(tailHoldClip.source_end, extraVid.duration)
                  : tailHoldClip.source_end;
              const holdTime = Math.max(0, rawHoldEnd - 0.05);
              if (Math.abs(extraVid.currentTime - holdTime) > 0.15) {
                try {
                  extraVid.currentTime = holdTime;
                } catch {
                  // ignore
                }
              }
              baseVisual = extraVid;
            }
          }

          const segElapsed = activeSeg ? Math.max(0, clampedTime - activeSeg.start_time) : 999;
          const motionElapsed = motionMatch ? Math.max(0, clampedTime - motionMatch.range.start) : 0;
          const motionDuration = motionMatch ? motionMatch.range.duration : 1;

          let flashWhiteAlpha = 0;
          if (useFullscreenMg || baseVisual) {
            const tf = computeCameraTransform(
              activeSeg,
              motionMatch?.seg ?? null,
              motionElapsed,
              motionDuration,
              segElapsed,
              width,
              height
            );
            flashWhiteAlpha = tf.flashWhiteAlpha;

            ctx.save();
            ctx.globalAlpha = tf.fadeAlpha;
            ctx.translate(width / 2 + tf.tx, height / 2 + tf.ty);
            if (tf.rot !== 0) ctx.rotate(tf.rot);
            ctx.scale(tf.scale, tf.scale);
            ctx.translate(-width / 2, -height / 2);

            if (useFullscreenMg && brollSeg && brollRange) {
              const brollElapsed = Math.max(0, clampedTime - brollRange.start);
              drawMotionGraphicBRoll(
                ctx,
                brollSeg,
                brollElapsed,
                width,
                height,
                highlightColor,
                false,
                plan.style_profile
              );
            } else if (baseVisual) {
              if (cssColorFilter !== 'none') {
                ctx.filter = cssColorFilter;
              }
              const activeRotation: VideoRotation =
                baseVisual === mainVideo ? videoRotation ?? plan.video_rotation ?? 0 : 0;
              const activeCropX =
                baseVisual === mainVideo ? activeClip?.crop_x ?? tailHoldClip?.crop_x ?? 50 : 50;
              drawCover(ctx, baseVisual, width, height, activeRotation, activeCropX);
              ctx.filter = 'none';
            }

            if (tf.glitchActive) {
              ctx.globalCompositeOperation = 'screen';
              ctx.fillStyle = 'rgba(234, 88, 12, 0.16)';
              ctx.fillRect(0, height * 0.25, width, height * 0.08);
              ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
              ctx.fillRect(0, height * 0.62, width, height * 0.06);
              ctx.globalCompositeOperation = 'source-over';
            }
            ctx.restore();
          }

          // Composite stacked upper footage layers (bottom-to-top: fullscreen covers, overlay draws PIP card)
          if (stackedFootageClips.length > 0 && !useFullscreenMg) {
            for (const sc of stackedFootageClips) {
              if (!sc.media_id) continue;
              const entry = loadedExtraFootageMap.get(sc.media_id);
              if (!entry) continue;
              const extraVid = entry.video;
              const isPip = sc.overlay?.mode === 'overlay';
              // Skip if this is the base fullscreen media already drawn or still loading
              if (!isPip) {
                ctx.save();
                if (cssColorFilter !== 'none') ctx.filter = cssColorFilter;
                drawCover(ctx, extraVid, width, height, 0);
                ctx.filter = 'none';
                ctx.restore();
              } else {
                const rect = computeOverlayRectPct(aspectMode, sc.overlay);
                const ox = (rect.leftPct / 100) * width;
                const oy = (rect.topPct / 100) * height;
                const ow = (rect.widthPct / 100) * width;
                const oh = (rect.heightPct / 100) * height;
                const radius = 20;
                ctx.save();
                ctx.globalAlpha = rect.opacity;
                ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
                ctx.shadowBlur = 28;
                ctx.shadowOffsetY = 10;
                ctx.beginPath();
                ctx.moveTo(ox + radius, oy);
                ctx.lineTo(ox + ow - radius, oy);
                ctx.quadraticCurveTo(ox + ow, oy, ox + ow, oy + radius);
                ctx.lineTo(ox + ow, oy + oh - radius);
                ctx.quadraticCurveTo(ox + ow, oy + oh, ox + ow - radius, oy + oh);
                ctx.lineTo(ox + radius, oy + oh);
                ctx.quadraticCurveTo(ox, oy + oh, ox, oy + oh - radius);
                ctx.lineTo(ox, oy + radius);
                ctx.quadraticCurveTo(ox, oy, ox + radius, oy);
                ctx.closePath();
                ctx.fillStyle = '#0B0E14';
                ctx.fill();
                ctx.save();
                ctx.clip();
                ctx.translate(ox, oy);
                if (cssColorFilter !== 'none') ctx.filter = cssColorFilter;
                drawCover(ctx, extraVid, ow, oh, 0);
                ctx.filter = 'none';
                ctx.restore();
                ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.restore();
              }
            }
          }

          if (flashWhiteAlpha > 0.01) {
            ctx.fillStyle = `rgba(255, 255, 255, ${flashWhiteAlpha.toFixed(3)})`;
            ctx.fillRect(0, 0, width, height);
          }

          // Measured contrast scrim behind floating overlays so captions stay legible without dimming overlays
          const scrim = ctx.createLinearGradient(0, 0, 0, height);
          scrim.addColorStop(0, useFullscreenMg ? 'rgba(0, 0, 0, 0.06)' : 'rgba(0, 0, 0, 0.22)');
          scrim.addColorStop(0.5, useFullscreenMg ? 'rgba(0, 0, 0, 0.05)' : 'rgba(0, 0, 0, 0.18)');
          scrim.addColorStop(1, useFullscreenMg ? 'rgba(0, 0, 0, 0.55)' : 'rgba(0, 0, 0, 0.68)');
          ctx.fillStyle = scrim;
          ctx.fillRect(0, 0, width, height);

          // Floating Overlay B-Roll Layer (PIP / Card floating over main footage)
          if (brollSeg && isOverlayMode && brollRange) {
            const brollElapsed = Math.max(0, clampedTime - brollRange.start);
            const rect = computeOverlayRectPct(aspectMode, brollSeg.b_roll.overlay);
            const ox = (rect.leftPct / 100) * width;
            const oy = (rect.topPct / 100) * height;
            const ow = (rect.widthPct / 100) * width;
            const oh = (rect.heightPct / 100) * height;
            const radius = 20;

            ctx.save();
            ctx.globalAlpha = rect.opacity;
            ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
            ctx.shadowBlur = 28;
            ctx.shadowOffsetY = 10;

            ctx.beginPath();
            ctx.moveTo(ox + radius, oy);
            ctx.lineTo(ox + ow - radius, oy);
            ctx.quadraticCurveTo(ox + ow, oy, ox + ow, oy + radius);
            ctx.lineTo(ox + ow, oy + oh - radius);
            ctx.quadraticCurveTo(ox + ow, oy + oh, ox + ow - radius, oy + oh);
            ctx.lineTo(ox + radius, oy + oh);
            ctx.quadraticCurveTo(ox, oy + oh, ox, oy + oh - radius);
            ctx.lineTo(ox, oy + radius);
            ctx.quadraticCurveTo(ox, oy, ox + radius, oy);
            ctx.closePath();

            if (useMotionGraphic) {
              ctx.save();
              ctx.clip();
              ctx.translate(ox, oy);
              drawMotionGraphicBRoll(
                ctx,
                brollSeg,
                brollElapsed,
                ow,
                oh,
                highlightColor,
                true,
                plan.style_profile
              );
              ctx.restore();
            } else {
              const overlayMedia = attachedBroll || (!mainVideo ? brollFallbackImg : null);
              if (overlayMedia) {
                ctx.fillStyle = '#0B0E14';
                ctx.fill();
                ctx.save();
                ctx.clip();
                ctx.translate(ox, oy);
                if (cssColorFilter !== 'none') {
                  ctx.filter = cssColorFilter;
                }
                drawCover(ctx, overlayMedia, ow, oh);
                ctx.filter = 'none';
                ctx.restore();
              }
            }
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.restore();
          }

          // Burn-in dynamic caption: prefer real Master VO word timestamps when available
          // so captions never drift or get chopped by segment cuts; fallback to segment chunking.
          const masterVoClipForCap = narratorClips?.[MASTER_NARRATOR_SEGMENT_ID];
          const masterWordChunk =
            tv.caption && masterVoClipForCap?.wordTimings?.length
              ? getActiveMasterCaptionChunkAtTime(masterVoClipForCap.wordTimings, clampedTime)
              : null;
          if (tv.caption && (masterWordChunk || capMatch)) {
            const styleSeg = capMatch?.seg || activeSeg || plan.segments[0];
            if (styleSeg) {
              const capElapsed = capMatch ? Math.max(0, clampedTime - capMatch.range.start) : clampedTime;
              const capDuration = capMatch ? Math.max(0.4, capMatch.range.end - capMatch.range.start) : 1;
              drawDynamicCaption(
                ctx,
                styleSeg,
                capElapsed,
                capDuration,
                width,
                height,
                plan,
                aspectMode,
                masterWordChunk
              );
            }
          }

          const finished = clampedTime >= totalDuration;

          if (finished) {
            onProgress(1, totalDuration, totalDuration);
            if (recorder.state !== 'inactive') {
              recorder.stop();
            }
            return;
          }

          rafId = requestAnimationFrame(renderFrame);
        };

        rafId = requestAnimationFrame(renderFrame);
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error('Gagal memulai proses render video.'));
        }
      }
    };

    startRenderLoop();
  });
}
