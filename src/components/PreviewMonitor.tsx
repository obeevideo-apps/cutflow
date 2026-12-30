import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Volume2,
  VolumeX,
  Film,
  Copy,
  Check,
  Monitor,
  Smartphone,
  Clapperboard,
  Download,
  Loader2,
  X,
  Subtitles,
  Frame,
  RotateCw,
  FolderOpen,
} from 'lucide-react';
import type {
  AudioMixConfig,
  EditingPlan,
  EditSegment,
  FootageMediaAsset,
  TrackVisibilityMap,
  VideoRotation,
} from '../types/editor';
import { DEFAULT_CAPTION_FONT_SCALE, DEFAULT_TRACK_VISIBILITY, STYLE_PRESETS } from '../types/editor';
import {
  buildCssFilterString,
  clampTrackTiming,
  computeOverlayRectPct,
  computePlanTotalDuration,
  findActiveTrackSegmentAtTime,
  findFootageClipAtTime,
  findStackedFootageClipsAtTime,
  formatFileSize,
  formatTimecode,
  getEffectiveVideoClips,
  getHighlightedWordIndices,
  resolveGlobalTrackRange,
} from '../utils/formatters';
import { playSfxCue } from '../utils/sfxEngine';
import { playbackBus } from '../utils/playbackBus';
import { generatePreviewProxy, type ProxyPreset } from '../utils/proxyGenerator';
import {
  renderEditedVideo,
  type BRollAsset,
  type RenderResult,
} from '../utils/videoRenderer';
import {
  drawMotionGraphicBRoll,
  hasActiveMotionGraphic,
} from '../utils/brollMotionGraphics';
import {
  buildRenderFilename,
  clearSavedRenderDirectory,
  loadSavedRenderDirectory,
  pickRenderDirectory,
  requestDirectoryWritePermission,
  saveBlobToDirectory,
  saveBlobWithFilePicker,
  supportsDirectoryPicker,
  supportsSaveFilePicker,
  type DirectoryHandleLike,
  type DirectoryPermissionState,
} from '../utils/renderDestination';
import {
  applyVideoPreservesPitch,
  getClipPlaybackStateAtTime,
  getClipTimelineTimeFromSource,
} from '../utils/speedCurve';
import {
  applyCaptionTextCase,
  findActiveNarratorAtTime,
  isNarratorSpeakingAtTime,
  MASTER_NARRATOR_SEGMENT_ID,
  NARRATOR_DUCK_FACTOR,
  type NarratorClip,
} from '../utils/narratorAudio';
import {
  buildTimedSubCaptionChunks,
  getActiveSubCaptionChunk,
} from '../utils/captionChunks';
import { getActiveMasterCaptionChunkAtTime } from '../utils/wordTimingAlign';

const DEMO_BROLL_FRAME = '/src/assets/images/demo_broll_workspace_1796439968287.jpg';

export interface SeekRequest {
  time: number;
  seq: number;
}

interface PreviewMonitorProps {
  videoUrl: string | null;
  videoFileSize?: number | null;
  bgmUrl?: string | null;
  audioMix?: AudioMixConfig;
  plan: EditingPlan | null;
  isPlaying: boolean;
  seekRequest: SeekRequest | null;
  onPlayStateChange: (playing: boolean) => void;
  onVideoDurationDetected: (duration: number) => void;
  activeSegment: EditSegment | null;
  onActiveSegmentChange: (segmentId: number) => void;
  onRequestSeek: (time: number, segmentId?: number) => void;
  brollAssets: Record<number, BRollAsset>;
  footageMediaAssets?: Record<string, FootageMediaAsset>;
  narratorClips?: Record<number, NarratorClip>;
  trackVisibility?: TrackVisibilityMap;
  onDownloadSrt: () => void;
  onProxyFileReady?: (file: File | null, preset: ProxyPreset | null) => void;
  onDoubleClickBroll?: (segmentId: number) => void;
  aspectMode?: '16:9' | '9:16';
  onAspectModeChange?: (mode: '16:9' | '9:16') => void;
  hasExplicitAspectMode?: boolean;
  videoRotation?: VideoRotation;
  onRotateVideo?: (nextRotation: VideoRotation, autoSwapAspect?: boolean) => void;
  compact?: boolean;
  fillHeight?: boolean;
}

function findSegmentAtTime(plan: EditingPlan | null, t: number): EditSegment | null {
  if (!plan || plan.segments.length === 0) return null;
  for (let i = 0; i < plan.segments.length; i++) {
    const s = plan.segments[i];
    if (t >= s.start_time && t < s.end_time) return s;
  }
  return t >= plan.segments[plan.segments.length - 1].end_time
    ? plan.segments[plan.segments.length - 1]
    : plan.segments[0];
}

function applyMotionTransform(
  el: HTMLDivElement | null,
  glitchOverlay: HTMLDivElement | null,
  flashOverlay: HTMLDivElement | null,
  seg: EditSegment | null,
  motionSeg: EditSegment | null,
  t: number,
  motionEnabled = true
) {
  if (!el) return;
  if ((!seg && !motionSeg) || !motionEnabled) {
    el.style.transform = 'translate3d(0, 0, 0) scale(1)';
    el.style.opacity = '1';
    if (glitchOverlay) glitchOverlay.style.opacity = '0';
    if (flashOverlay) flashOverlay.style.opacity = '0';
    return;
  }

  const activeMotSeg = motionSeg;
  const motionWin = activeMotSeg
    ? resolveGlobalTrackRange(activeMotSeg, activeMotSeg.camera_motion.timing)
    : null;
  const motionActiveNow = Boolean(
    activeMotSeg && motionWin && t >= motionWin.start - 0.001 && t <= motionWin.end + 0.001
  );
  const motionElapsed = motionActiveNow && motionWin ? Math.max(0, t - motionWin.start) : 0;
  const progress = motionWin ? Math.min(1, motionElapsed / Math.max(motionWin.duration, 0.2)) : 0;
  const easeOut = 1 - Math.pow(1 - progress, 3);
  const intensity = activeMotSeg
    ? Math.min(1, Math.max(0.2, activeMotSeg.camera_motion.intensity))
    : 0.5;

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let rot = 0;
  let glitchOpacity = 0;
  let layerOpacity = 1;
  let flashOpacity = 0;

  if (motionActiveNow && activeMotSeg) {
    switch (activeMotSeg.camera_motion.type) {
      case 'zoom_in':
        scale = 1 + 0.14 * intensity * easeOut;
        break;
      case 'zoom_out':
        scale = 1 + 0.14 * intensity * (1 - easeOut);
        break;
      case 'shake': {
        const decay = Math.max(0, 1 - motionElapsed / 0.8);
        scale = 1.05;
        tx = Math.sin(motionElapsed * 44) * 7 * intensity * decay;
        ty = Math.cos(motionElapsed * 52) * 5 * intensity * decay;
        rot = Math.sin(motionElapsed * 38) * 0.9 * intensity * decay;
        break;
      }
      case 'glitch': {
        scale = 1.03;
        const pulse = (motionElapsed % 0.85) < 0.16;
        if (pulse) {
          tx = (Math.sin(motionElapsed * 110) > 0 ? 1 : -1) * 6 * intensity;
          glitchOpacity = 0.22;
        }
        break;
      }
    }
  }

  // CapCut-style entry transitions (first 0.28s of segment)
  const segElapsed = seg ? Math.max(0, t - seg.start_time) : 999;
  const trDur = 0.28;
  if (seg && seg.transition && seg.transition !== 'none' && segElapsed < trDur) {
    const tProg = Math.min(1, Math.max(0, segElapsed / trDur));
    const tEase = 1 - Math.pow(1 - tProg, 3);
    switch (seg.transition) {
      case 'fade_flash':
        layerOpacity = 0.25 + 0.75 * tEase;
        flashOpacity = Math.max(flashOpacity, (1 - tProg) * 0.65);
        break;
      case 'whip_pan_left':
        tx += (1 - tEase) * 84;
        scale *= 1 + (1 - tEase) * 0.08;
        break;
      case 'slide_up':
        ty += (1 - tEase) * 64;
        layerOpacity = 0.35 + 0.65 * tEase;
        break;
      case 'glitch_cut':
        tx += Math.sin(segElapsed * 140) * (1 - tProg) * 14;
        glitchOpacity = Math.max(glitchOpacity, (1 - tProg) * 0.45);
        scale *= 1 + (1 - tProg) * 0.05;
        break;
      case 'crossfade':
        layerOpacity = 0.2 + 0.8 * tEase;
        break;
      case 'whip_slide':
        tx += (1 - tEase) * 56;
        break;
      case 'flash_white':
        flashOpacity = (1 - tProg) * 0.82;
        break;
      case 'zoom_blur':
        scale *= 1 + (1 - tEase) * 0.24;
        flashOpacity = Math.max(flashOpacity, (1 - tProg) * 0.22);
        break;
    }
  }

  el.style.opacity = String(layerOpacity);
  el.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) scale(${scale.toFixed(4)}) rotate(${rot.toFixed(2)}deg)`;
  if (glitchOverlay) {
    glitchOverlay.style.opacity = String(glitchOpacity);
  }
  if (flashOverlay) {
    flashOverlay.style.opacity = String(flashOpacity);
  }
}

export function PreviewMonitor({
  videoUrl,
  videoFileSize,
  bgmUrl,
  audioMix,
  plan,
  isPlaying,
  seekRequest,
  onPlayStateChange,
  onVideoDurationDetected,
  activeSegment,
  onActiveSegmentChange,
  onRequestSeek,
  brollAssets,
  footageMediaAssets,
  narratorClips,
  trackVisibility,
  onDownloadSrt,
  onProxyFileReady,
  onDoubleClickBroll,
  aspectMode: controlledAspectMode,
  onAspectModeChange,
  hasExplicitAspectMode = false,
  videoRotation: controlledVideoRotation,
  onRotateVideo,
  compact = false,
  fillHeight = false,
}: PreviewMonitorProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const narratorAudioRef = useRef<HTMLAudioElement | null>(null);
  const brollVideoRef = useRef<HTMLVideoElement | null>(null);
  const customBrollLayerRef = useRef<HTMLDivElement | null>(null);
  const demoBrollRef = useRef<HTMLDivElement | null>(null);
  const brollCueBannerRef = useRef<HTMLDivElement | null>(null);
  const captionLayerRef = useRef<HTMLDivElement | null>(null);
  const mgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const motionLayerRef = useRef<HTMLDivElement | null>(null);
  const glitchOverlayRef = useRef<HTMLDivElement | null>(null);
  const flashOverlayRef = useRef<HTMLDivElement | null>(null);
  const scrubberRef = useRef<HTMLInputElement | null>(null);
  const overlayTimecodeRef = useRef<HTMLDivElement | null>(null);
  const barTimecodeRef = useRef<HTMLSpanElement | null>(null);

  const planRef = useRef<EditingPlan | null>(plan);
  planRef.current = plan;
  const brollAssetsRef = useRef<Record<number, BRollAsset>>(brollAssets);
  brollAssetsRef.current = brollAssets;
  const narratorClipsRef = useRef<Record<number, NarratorClip> | undefined>(narratorClips);
  narratorClipsRef.current = narratorClips;
  const activeNarratorSegIdRef = useRef<number | null>(null);
  const tv = trackVisibility ?? DEFAULT_TRACK_VISIBILITY;
  const trackVisibilityRef = useRef<TrackVisibilityMap>(tv);
  trackVisibilityRef.current = tv;
  const sfxEnabledRef = useRef(true);
  const audioMixRef = useRef<AudioMixConfig | undefined>(audioMix);
  audioMixRef.current = audioMix;
  const onPlayStateChangeRef = useRef(onPlayStateChange);
  onPlayStateChangeRef.current = onPlayStateChange;
  const onActiveSegmentChangeRef = useRef(onActiveSegmentChange);
  onActiveSegmentChangeRef.current = onActiveSegmentChange;
  const activeSegIdRef = useRef<number | null>(activeSegment?.segment_id ?? null);
  const liveCapSegIdRef = useRef<number | null>(null);
  const liveCapChunkIdxRef = useRef<number>(0);
  const liveMasterCapKeyRef = useRef<string>('');
  const liveBrollSegIdRef = useRef<number | null>(null);
  const [liveCaptionSegId, setLiveCaptionSegId] = useState<number | null>(null);
  const [liveCaptionChunkIdx, setLiveCaptionChunkIdx] = useState<number>(0);
  const [liveMasterCaption, setLiveMasterCaption] = useState<{
    key: string;
    words: string[];
  } | null>(null);
  const [liveBrollSegId, setLiveBrollSegId] = useState<number | null>(null);
  const activeFootageClipIdRef = useRef<number | null>(null);
  const triggeredSfxSegIdsRef = useRef<Set<number>>(new Set());
  const isScrubbingRef = useRef(false);
  const virtualTimeRef = useRef(0);
  const lastPlayAttemptRef = useRef(0);
  const lastSeekAttemptRef = useRef(0);
  const playInFlightRef = useRef(false);
  const pendingRecoverRef = useRef<{ sourceTime: number; resumePlay: boolean } | null>(null);
  const lastObservedVideoTimeRef = useRef(-1);
  const lastVideoAdvanceAtRef = useRef(0);
  const seekingStartedAtRef = useRef(0);
  const stallRecoveryAttemptsRef = useRef(0);
  const tabResumedAtRef = useRef(0);
  const isRenderingRef = useRef(false);

  const abortRenderRef = useRef<AbortController | null>(null);
  const abortProxyRef = useRef<AbortController | null>(null);

  const [internalAspectMode, setInternalAspectMode] = useState<'16:9' | '9:16'>('16:9');
  const aspectMode = controlledAspectMode ?? internalAspectMode;
  const setAspectMode = (next: '16:9' | '9:16') => {
    if (onAspectModeChange) {
      onAspectModeChange(next);
    } else {
      setInternalAspectMode(next);
    }
  };
  const aspectModeRef = useRef<'16:9' | '9:16'>(aspectMode);
  aspectModeRef.current = aspectMode;

  const [internalRotation, setInternalRotation] = useState<VideoRotation>(0);
  const videoRotation: VideoRotation =
    controlledVideoRotation ?? plan?.video_rotation ?? internalRotation;
  const isQuarterTurn = videoRotation === 90 || videoRotation === 270;
  const handleRotate90 = () => {
    const nextRotation = (((videoRotation + 90) % 360) as VideoRotation);
    if (onRotateVideo) {
      onRotateVideo(nextRotation, true);
    } else {
      setInternalRotation(nextRotation);
      const prevQuarter = videoRotation === 90 || videoRotation === 270;
      const nextQuarter = nextRotation === 90 || nextRotation === 270;
      if (prevQuarter !== nextQuarter) {
        setAspectMode(aspectMode === '16:9' ? '9:16' : '16:9');
      }
    }
  };
  const [sfxEnabled, setSfxEnabled] = useState(true);
  sfxEnabledRef.current = sfxEnabled;
  const [showBrollPreview, setShowBrollPreview] = useState(true);
  const showBrollPreviewRef = useRef(true);
  showBrollPreviewRef.current = showBrollPreview;
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [copiedQuery, setCopiedQuery] = useState(false);
  const [creatorImgError, setCreatorImgError] = useState(false);
  const [brollImgError, setBrollImgError] = useState(false);
  const [videoRes, setVideoRes] = useState<{ w: number; h: number } | null>(null);
  const [detectedDuration, setDetectedDuration] = useState<number>(18);
  const detectedDurationRef = useRef<number>(18);
  detectedDurationRef.current = detectedDuration;

  // Preview quality & compressed proxy state (original footage is ALWAYS preserved for final render)
  const [previewQuality, setPreviewQuality] = useState<'original' | ProxyPreset>('original');
  const [proxyCache, setProxyCache] = useState<
    Partial<Record<ProxyPreset, { url: string; file: File; sizeBytes: number }>>
  >({});
  const proxyCacheRef = useRef(proxyCache);
  proxyCacheRef.current = proxyCache;
  const [buildingPreset, setBuildingPreset] = useState<ProxyPreset | null>(null);
  const [proxyProgress, setProxyProgress] = useState(0);
  const [proxyError, setProxyError] = useState<string | null>(null);

  // Render pipeline state
  const [isRendering, setIsRendering] = useState(false);
  isRenderingRef.current = isRendering;
  const [renderProgress, setRenderProgress] = useState(0);
  const [renderTimeSec, setRenderTimeSec] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderedResult, setRenderedResult] = useState<RenderResult | null>(null);
  const [renderDirHandle, setRenderDirHandle] = useState<DirectoryHandleLike | null>(null);
  const [renderDirName, setRenderDirName] = useState<string | null>(null);
  const [renderDirPermission, setRenderDirPermission] = useState<DirectoryPermissionState | null>(null);
  const [renderDirMenuOpen, setRenderDirMenuOpen] = useState(false);
  const [renderDirNotice, setRenderDirNotice] = useState<{
    tone: 'info' | 'warning' | 'success';
    text: string;
  } | null>(null);
  const [renderSaveStatus, setRenderSaveStatus] = useState<{
    tone: 'success' | 'warning' | 'info';
    text: string;
  } | null>(null);
  const renderDirMenuRef = useRef<HTMLDivElement | null>(null);
  const dirPickerSupported = supportsDirectoryPicker();
  const savePickerSupported = supportsSaveFilePicker();

  const totalDuration = plan ? computePlanTotalDuration(plan) : detectedDuration || 18;
  const totalDurationRef = useRef(totalDuration);
  totalDurationRef.current = totalDuration;

  const activeProxyEntry =
    previewQuality === 'original' ? undefined : proxyCache[previewQuality];
  const useProxy = Boolean(activeProxyEntry);
  const isBuildingProxy = buildingPreset !== null;
  const playbackVideoUrl = activeProxyEntry ? activeProxyEntry.url : videoUrl;
  const playbackVideoUrlRef = useRef(playbackVideoUrl);
  playbackVideoUrlRef.current = playbackVideoUrl;
  const footageMediaAssetsRef = useRef<Record<string, FootageMediaAsset>>({});
  footageMediaAssetsRef.current = footageMediaAssets ?? {};
  const extraFootageVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const extraFootageWrapperRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const activeExtraClipByMediaRef = useRef<Map<string, number>>(new Map());

  // Reset proxies when user uploads a new video file
  useEffect(() => {
    abortProxyRef.current?.abort();
    Object.values(proxyCacheRef.current).forEach((entry) => {
      if (entry?.url) URL.revokeObjectURL(entry.url);
    });
    setProxyCache({});
    setPreviewQuality('original');
    setBuildingPreset(null);
    setProxyError(null);
    setVideoRes(null);
    onProxyFileReady?.(null, null);
    virtualTimeRef.current = 0;
    pendingRecoverRef.current = null;
    playInFlightRef.current = false;
    stallRecoveryAttemptsRef.current = 0;
    playbackBus.emit(0);
  }, [videoUrl, onProxyFileReady]);

  // Cleanup URLs and controllers on unmount
  useEffect(() => {
    return () => {
      abortRenderRef.current?.abort();
      abortProxyRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (renderedResult?.url) URL.revokeObjectURL(renderedResult.url);
    };
  }, [renderedResult]);

  // Load persisted render destination folder handle from IndexedDB
  useEffect(() => {
    let cancelled = false;
    loadSavedRenderDirectory().then((saved) => {
      if (cancelled || !saved) return;
      setRenderDirHandle(saved.handle);
      setRenderDirName(saved.name);
      setRenderDirPermission(saved.permission);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Close folder destination popover on outside click or Escape
  useEffect(() => {
    if (!renderDirMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (renderDirMenuRef.current && !renderDirMenuRef.current.contains(e.target as Node)) {
        setRenderDirMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRenderDirMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [renderDirMenuOpen]);

  // Helper to update DOM time indicators directly without React re-renders
  const updateTimeDom = (t: number) => {
    const dur = totalDurationRef.current;
    const clamped = Math.max(0, Math.min(dur, t));
    const tc = formatTimecode(clamped);
    if (overlayTimecodeRef.current) {
      overlayTimecodeRef.current.textContent = `${tc} / ${formatTimecode(dur)}`;
    }
    if (barTimecodeRef.current) {
      barTimecodeRef.current.textContent = tc;
    }
    if (scrubberRef.current && !isScrubbingRef.current) {
      scrubberRef.current.value = String(clamped);
    }
    playbackBus.emit(clamped);
  };

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Direct 60fps Canvas & DOM timing updater (resolves independent Captions, Motion, B-Roll & Footage tracks)
  const applyVisualTimingsToDom = (t: number) => {
    const canvas = mgCanvasRef.current;
    const customLayer = customBrollLayerRef.current;
    const demoBroll = demoBrollRef.current;
    const captionLayer = captionLayerRef.current;
    const bannerEl = brollCueBannerRef.current;
    const mainVideo = videoRef.current;
    const currentPlan = planRef.current;

    if (!currentPlan) {
      if (canvas) {
        canvas.style.opacity = '0';
        canvas.style.pointerEvents = 'none';
      }
      if (customLayer) {
        customLayer.style.opacity = '0';
        customLayer.style.pointerEvents = 'none';
      }
      if (demoBroll) {
        demoBroll.style.opacity = '0';
        demoBroll.style.pointerEvents = 'none';
      }
      if (captionLayer) captionLayer.style.opacity = '0';
      if (bannerEl) {
        bannerEl.style.opacity = '0';
        bannerEl.style.pointerEvents = 'none';
      }
      if (mainVideo) mainVideo.style.opacity = trackVisibilityRef.current.footage ? '1' : '0';
      return;
    }

    const vis = trackVisibilityRef.current;
    const capMatch = findActiveTrackSegmentAtTime(currentPlan, 'caption', t);
    const brollMatch = findActiveTrackSegmentAtTime(currentPlan, 'broll', t);
    const clips = getEffectiveVideoClips(currentPlan, detectedDurationRef.current || totalDurationRef.current);
    const stackedClips = vis.footage
      ? findStackedFootageClipsAtTime(clips, t, currentPlan.footage_layers)
      : [];
    const mainActiveClip = stackedClips.find((c) => !c.media_id) || null;
    const getClipEnd = (c: typeof clips[number]) => c.timeline_start + c.duration;
    const maxFootageEnd = clips.reduce((max, c) => Math.max(max, getClipEnd(c)), 0);
    const tailHoldClip =
      vis.footage && stackedClips.length === 0 && clips.length > 0 && t >= maxFootageEnd - 0.02
        ? [...clips]
            .filter((c) => c.overlay?.mode !== 'overlay')
            .sort((a, b) => getClipEnd(b) - getClipEnd(a))[0] ||
          [...clips].sort((a, b) => getClipEnd(b) - getClipEnd(a))[0] ||
          null
        : null;
    const hasFullscreenUpperClip = stackedClips.some(
      (c) => (c.layer ?? 0) > 0 && c.overlay?.mode !== 'overlay' && Boolean(c.media_id && footageMediaAssetsRef.current[c.media_id])
    );
    const footageVisibleNow = Boolean(
      vis.footage && (mainActiveClip || (tailHoldClip && !tailHoldClip.media_id))
    );

    const nextCapId = capMatch?.seg.segment_id ?? null;
    if (nextCapId !== liveCapSegIdRef.current) {
      liveCapSegIdRef.current = nextCapId;
      setLiveCaptionSegId(nextCapId);
    }
    const masterVoClip = narratorClipsRef.current?.[MASTER_NARRATOR_SEGMENT_ID];
    const masterCapChunk =
      masterVoClip?.wordTimings && masterVoClip.wordTimings.length > 0
        ? getActiveMasterCaptionChunkAtTime(masterVoClip.wordTimings, t)
        : null;
    if (masterVoClip?.wordTimings && masterVoClip.wordTimings.length > 0) {
      const nextKey = masterCapChunk
        ? `m-${masterCapChunk.chunkIndex}-${masterCapChunk.text}`
        : '';
      if (nextKey !== liveMasterCapKeyRef.current) {
        liveMasterCapKeyRef.current = nextKey;
        setLiveMasterCaption(
          masterCapChunk ? { key: nextKey, words: masterCapChunk.words } : null
        );
      }
    } else if (liveMasterCapKeyRef.current !== '') {
      liveMasterCapKeyRef.current = '';
      setLiveMasterCaption(null);
    }

    let nextChunkIdx = 0;
    if (capMatch) {
      const capText = applyCaptionTextCase(
        capMatch.seg.caption?.text || '',
        capMatch.seg.caption?.text_case
      );
      const capDuration = Math.max(0.4, capMatch.range.end - capMatch.range.start);
      const capElapsed = Math.max(0, t - capMatch.range.start);
      const activeChunk = getActiveSubCaptionChunk(capText, capDuration, capElapsed);
      nextChunkIdx = activeChunk?.chunkIndex ?? 0;
    }
    if (nextChunkIdx !== liveCapChunkIdxRef.current) {
      liveCapChunkIdxRef.current = nextChunkIdx;
      setLiveCaptionChunkIdx(nextChunkIdx);
    }
    const nextBrollId = brollMatch?.seg.segment_id ?? null;
    if (nextBrollId !== liveBrollSegIdRef.current) {
      liveBrollSegIdRef.current = nextBrollId;
      setLiveBrollSegId(nextBrollId);
    }

    const brollSeg = brollMatch?.seg ?? null;
    const brollRange = brollMatch?.range ?? null;
    const brollActiveNow = Boolean(vis.broll && showBrollPreviewRef.current && brollSeg);
    const captionActiveNow = Boolean(vis.caption && (masterCapChunk || capMatch));

    const isOverlayMode = Boolean(brollActiveNow && brollSeg?.b_roll.overlay?.mode === 'overlay');
    const attached = brollSeg ? brollAssetsRef.current[brollSeg.segment_id] : undefined;
    const hasMg = Boolean(brollActiveNow && brollSeg && !attached && hasActiveMotionGraphic(brollSeg));
    const hasStockDemo = Boolean(
      !playbackVideoUrlRef.current &&
        !hasFullscreenUpperClip &&
        brollActiveNow &&
        brollSeg &&
        !attached &&
        !hasMg &&
        brollSeg.b_roll.stock_search_query_en.trim().length > 0
    );

    const rect = computeOverlayRectPct(aspectModeRef.current, brollSeg?.b_roll.overlay);

    if (mainVideo) {
      const rawCropX = mainActiveClip?.crop_x ?? tailHoldClip?.crop_x ?? 50;
      const safeCropX = Number.isFinite(rawCropX) ? Math.min(100, Math.max(0, rawCropX)) : 50;
      mainVideo.style.objectPosition = `${safeCropX}% 50%`;
      if (!footageVisibleNow) {
        mainVideo.style.opacity = '0';
      } else {
        mainVideo.style.opacity =
          hasFullscreenUpperClip || (brollActiveNow && attached && !isOverlayMode) ? '0' : '1';
      }
    }

    // Sync stacked extra uploaded video layers (layer 0..N with media_id) completely via DOM refs
    const activeByMedia = new Map<string, typeof stackedClips[number]>();
    for (const sc of stackedClips) {
      if (sc.media_id && footageMediaAssetsRef.current[sc.media_id]) {
        activeByMedia.set(sc.media_id, sc);
      }
    }
    const currentVoiceVol = Math.max(0, Math.min(1, audioMixRef.current?.voiceVolume ?? 1));
    extraFootageWrapperRefs.current.forEach((wrapper, mediaId) => {
      const vidEl = extraFootageVideoRefs.current.get(mediaId);
      const sc = activeByMedia.get(mediaId);
      if (!sc || !vis.footage) {
        wrapper.style.opacity = '0';
        wrapper.style.pointerEvents = 'none';
        activeExtraClipByMediaRef.current.delete(mediaId);
        if (vidEl && !vidEl.paused) {
          vidEl.pause();
        }
        return;
      }

      const layerNum = sc.layer ?? 0;
      const isPip = sc.overlay?.mode === 'overlay';
      if (isPip) {
        const pipRect = computeOverlayRectPct(aspectModeRef.current, sc.overlay);
        wrapper.style.left = `${pipRect.leftPct}%`;
        wrapper.style.top = `${pipRect.topPct}%`;
        wrapper.style.width = `${pipRect.widthPct}%`;
        wrapper.style.height = `${pipRect.heightPct}%`;
        wrapper.style.right = '';
        wrapper.style.bottom = '';
        wrapper.style.borderRadius = '12px';
        wrapper.style.border = '1px solid rgba(255,255,255,0.28)';
        wrapper.style.boxShadow = '0 12px 28px rgba(0,0,0,0.55)';
        wrapper.style.opacity = String(pipRect.opacity);
        wrapper.style.zIndex = String(6 + layerNum);
      } else {
        wrapper.style.left = '0';
        wrapper.style.top = '0';
        wrapper.style.width = '100%';
        wrapper.style.height = '100%';
        wrapper.style.borderRadius = '0';
        wrapper.style.border = 'none';
        wrapper.style.boxShadow = 'none';
        wrapper.style.opacity = '1';
        wrapper.style.zIndex = String(2 + layerNum);
      }

      if (vidEl) {
        const { rate, sourceTime } = getClipPlaybackStateAtTime(sc, t);
        const hasDur = Number.isFinite(vidEl.duration) && vidEl.duration > 0;
        const clampedSrc = hasDur
          ? Math.max(0, Math.min(vidEl.duration - 0.02, sourceTime))
          : Math.max(0, sourceTime);
        const switched = activeExtraClipByMediaRef.current.get(mediaId) !== sc.clip_id;
        activeExtraClipByMediaRef.current.set(mediaId, sc.clip_id);

        if (vidEl.muted !== Boolean(sc.muted)) vidEl.muted = Boolean(sc.muted);
        if (Math.abs(vidEl.volume - currentVoiceVol) > 0.01) vidEl.volume = currentVoiceVol;
        if (switched) applyVideoPreservesPitch(vidEl, sc.preserve_pitch !== false);
        if (vidEl.readyState >= 1 && Math.abs(vidEl.playbackRate - rate) > 0.01) {
          try {
            vidEl.playbackRate = rate;
          } catch {
            // ignore
          }
        }
        if (!vidEl.seeking && (switched || Math.abs(vidEl.currentTime - clampedSrc) > 0.35)) {
          try {
            vidEl.currentTime = clampedSrc;
          } catch {
            // ignore
          }
        }
        if (isPlayingRef.current) {
          if (vidEl.paused && !vidEl.ended && vidEl.readyState >= 1) {
            vidEl.play().catch(() => {});
          }
        } else if (!vidEl.paused) {
          vidEl.pause();
        }
      }
    });

    if (customLayer) {
      if (brollActiveNow && attached) {
        customLayer.style.opacity = isOverlayMode ? String(rect.opacity) : '1';
        customLayer.style.zIndex = isOverlayMode ? '10' : '0';
        customLayer.style.pointerEvents = 'auto';
      } else {
        customLayer.style.opacity = '0';
        customLayer.style.pointerEvents = 'none';
      }
    }

    if (demoBroll) {
      if (hasStockDemo) {
        demoBroll.style.opacity = isOverlayMode ? String(rect.opacity) : '1';
        demoBroll.style.zIndex = isOverlayMode ? '10' : '0';
        demoBroll.style.pointerEvents = 'auto';
      } else {
        demoBroll.style.opacity = '0';
        demoBroll.style.pointerEvents = 'none';
      }
    }

    if (captionLayer) {
      captionLayer.style.opacity = captionActiveNow ? '1' : '0';
    }

    if (bannerEl) {
      const showBanner = Boolean(
        brollActiveNow &&
          brollSeg &&
          !hasMg &&
          (attached || brollSeg.b_roll.stock_search_query_en.trim().length > 0)
      );
      bannerEl.style.opacity = showBanner ? '1' : '0';
      bannerEl.style.pointerEvents = showBanner ? 'auto' : 'none';
    }

    if (canvas) {
      if (!hasMg || !brollSeg || !brollRange) {
        canvas.style.opacity = '0';
        canvas.style.pointerEvents = 'none';
        return;
      }

      const baseW = aspectModeRef.current === '9:16' ? 540 : 960;
      const baseH = aspectModeRef.current === '9:16' ? 960 : 540;
      const targetW = isOverlayMode
        ? Math.max(240, Math.round((baseW * rect.widthPct) / 100))
        : baseW;
      const targetH = isOverlayMode
        ? Math.max(160, Math.round((baseH * rect.heightPct) / 100))
        : baseH;

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      if (isOverlayMode) {
        canvas.style.left = `${rect.leftPct}%`;
        canvas.style.top = `${rect.topPct}%`;
        canvas.style.width = `${rect.widthPct}%`;
        canvas.style.height = `${rect.heightPct}%`;
        canvas.style.borderRadius = '12px';
        canvas.style.border = '1px solid rgba(255, 255, 255, 0.24)';
        canvas.style.boxShadow = '0 16px 38px rgba(0, 0, 0, 0.65)';
        canvas.style.zIndex = '10';
      } else {
        canvas.style.left = '0%';
        canvas.style.top = '0%';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.borderRadius = '0px';
        canvas.style.border = 'none';
        canvas.style.boxShadow = 'none';
        canvas.style.zIndex = '0';
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, targetW, targetH);

      const preset = STYLE_PRESETS.find((p) => p.id === currentPlan?.selected_style);
      const accent = currentPlan?.style_profile?.highlight_color || preset?.accentHex || '#FACC15';
      const rawElapsed = Math.max(0, t - brollRange.start);
      const mgElapsed = isPlayingRef.current ? rawElapsed : Math.max(rawElapsed, 0.95);

      drawMotionGraphicBRoll(
        ctx,
        brollSeg,
        mgElapsed,
        targetW,
        targetH,
        accent,
        isOverlayMode,
        currentPlan?.style_profile
      );
      canvas.style.opacity = isOverlayMode ? String(rect.opacity) : '1';
      canvas.style.pointerEvents = 'auto';
    }
  };

  const resolveBgmState = (t: number) => {
    const timing = audioMixRef.current?.bgmTiming;
    if (!timing) {
      return { active: true, offsetSec: t };
    }
    const start = Math.max(0, timing.start_sec);
    const dur = Math.max(0.3, timing.duration_sec);
    const trimStart = Math.max(0, timing.trim_start_sec ?? 0);
    const active = t >= start - 0.01 && t <= start + dur + 0.01;
    return {
      active,
      offsetSec: Math.max(0, t - start) + trimStart,
    };
  };

  // Keep activeSegIdRef aligned when user selects a segment while paused
  useEffect(() => {
    if (!isPlaying) {
      activeSegIdRef.current = activeSegment?.segment_id ?? null;
    }
  }, [activeSegment?.segment_id, isPlaying]);

  const getClipSourceTarget = (t: number) => {
    const currentPlan = planRef.current;
    const clips = getEffectiveVideoClips(currentPlan, detectedDurationRef.current || totalDurationRef.current);
    const clip = findFootageClipAtTime(clips, t);
    if (!clip) return null;
    const { rate, sourceTime } = getClipPlaybackStateAtTime(clip, t);
    return { clip, rate, sourceTime };
  };

  const safePlayVideo = (video: HTMLVideoElement, opts?: { stopOnDenied?: boolean }) => {
    if (playInFlightRef.current || video.ended || video.seeking) return;
    if (!isPlayingRef.current) return;
    playInFlightRef.current = true;
    lastPlayAttemptRef.current = performance.now();
    try {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            playInFlightRef.current = false;
            lastVideoAdvanceAtRef.current = performance.now();
            lastObservedVideoTimeRef.current = video.currentTime;
          })
          .catch((err: unknown) => {
            playInFlightRef.current = false;
            const errName = err instanceof DOMException ? err.name : '';
            if (errName === 'AbortError' || !isPlayingRef.current) return;
            if (errName === 'NotAllowedError' && opts?.stopOnDenied) {
              onPlayStateChangeRef.current(false);
            }
          });
      } else {
        playInFlightRef.current = false;
      }
    } catch {
      playInFlightRef.current = false;
    }
  };

  const recoverVideoElement = (targetSourceTime: number, resumePlay: boolean, forceReload: boolean) => {
    const video = videoRef.current;
    if (!video || !playbackVideoUrlRef.current) return;
    const now = performance.now();
    lastSeekAttemptRef.current = now;
    lastVideoAdvanceAtRef.current = now;
    seekingStartedAtRef.current = 0;
    playInFlightRef.current = false;

    const maxSrc =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.max(0, video.duration - 0.02)
        : Math.max(0, targetSourceTime);
    const clampedSrc = Math.max(0, Math.min(maxSrc, targetSourceTime));
    pendingRecoverRef.current = { sourceTime: clampedSrc, resumePlay };

    if (forceReload || video.error || video.readyState === 0) {
      try {
        video.pause();
      } catch {
        // Ignore
      }
      try {
        video.load();
      } catch {
        pendingRecoverRef.current = null;
      }
      return;
    }

    try {
      video.currentTime = clampedSrc;
      seekingStartedAtRef.current = now;
    } catch {
      // Wait for metadata/canplay handler
    }
  };

  // Handle browser tab switching & bfcache restore so decoder never stays stuck in a slideshow/seek-loop
  useEffect(() => {
    const onVisibilityChange = () => {
      const video = videoRef.current;
      const bgmEl = bgmAudioRef.current;
      const bVid = brollVideoRef.current;

      if (document.visibilityState === 'hidden') {
        if (isRenderingRef.current) return;
        // Snap virtualTimeRef from active video clock before browser throttles rAF/decoder
        if (video && playbackVideoUrlRef.current && video.readyState >= 2 && !video.seeking) {
          const target = getClipSourceTarget(virtualTimeRef.current);
          if (target) {
            const derivedT = getClipTimelineTimeFromSource(target.clip, video.currentTime);
            if (Number.isFinite(derivedT) && derivedT >= 0) {
              virtualTimeRef.current = Math.min(totalDurationRef.current, derivedT);
              updateTimeDom(virtualTimeRef.current);
            }
          }
        }
        // Pause preview cleanly while hidden so audio/clock never drifts or triggers decoder eviction loops
        if (isPlayingRef.current) {
          if (video && !video.paused) video.pause();
          if (bgmEl && !bgmEl.paused) bgmEl.pause();
          if (bVid && !bVid.paused) bVid.pause();
          playInFlightRef.current = false;
          onPlayStateChangeRef.current(false);
        }
        return;
      }

      // Returned to visible tab: check decoder health and re-sync current frame
      tabResumedAtRef.current = performance.now();
      playInFlightRef.current = false;
      stallRecoveryAttemptsRef.current = 0;
      seekingStartedAtRef.current = 0;
      lastVideoAdvanceAtRef.current = performance.now();

      if (video && playbackVideoUrlRef.current && trackVisibilityRef.current.footage) {
        const target = getClipSourceTarget(virtualTimeRef.current);
        if (target) {
          if (video.error || video.readyState === 0) {
            recoverVideoElement(target.sourceTime, isPlayingRef.current, true);
          } else {
            const maxSrc =
              Number.isFinite(video.duration) && video.duration > 0
                ? Math.max(0, video.duration - 0.02)
                : target.sourceTime;
            const clampedSrc = Math.max(0, Math.min(maxSrc, target.sourceTime));
            if (Math.abs(video.currentTime - clampedSrc) > 0.05) {
              try {
                video.currentTime = clampedSrc;
                lastSeekAttemptRef.current = performance.now();
              } catch {
                recoverVideoElement(clampedSrc, isPlayingRef.current, true);
              }
            }
          }
        }
      }

      if (bVid && bVid.error) {
        try {
          bVid.load();
        } catch {
          // Ignore
        }
      }
      if (bgmEl && bgmEl.error) {
        try {
          bgmEl.load();
        } catch {
          // Ignore
        }
      }
    };

    const onPageShow = () => {
      if (document.visibilityState === 'visible') {
        onVisibilityChange();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  // Explicit imperative seek (runs when user scrubs timeline ruler, playhead, or clicks segment)
  useEffect(() => {
    if (!seekRequest) return;
    triggeredSfxSegIdsRef.current.clear();
    const clamped = Math.max(0, Math.min(totalDurationRef.current, seekRequest.time));
    virtualTimeRef.current = clamped;
    const currentPlan = planRef.current;
    const seg = findSegmentAtTime(currentPlan, clamped);
    const motionSeg = findActiveTrackSegmentAtTime(currentPlan, 'motion', clamped)?.seg ?? null;
    const clips = getEffectiveVideoClips(currentPlan, detectedDurationRef.current || totalDurationRef.current);
    const clip = findFootageClipAtTime(clips, clamped);
    activeFootageClipIdRef.current = clip?.clip_id ?? null;

    const video = videoRef.current;
    if (video && playbackVideoUrl) {
      if (clip && trackVisibilityRef.current.footage) {
        const { rate, sourceTime: rawSrc } = getClipPlaybackStateAtTime(clip, clamped);
        const maxSrc =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.max(0, video.duration - 0.02)
            : rawSrc;
        const targetSourceTime = Math.max(0, Math.min(maxSrc, rawSrc));
        if (video.error || video.readyState === 0) {
          recoverVideoElement(targetSourceTime, isPlayingRef.current, true);
        } else {
          try {
            video.currentTime = targetSourceTime;
            lastSeekAttemptRef.current = performance.now();
            seekingStartedAtRef.current = performance.now();
          } catch {
            // Ignore if metadata not yet loaded
          }
        }
        video.muted = Boolean(clip.muted);
        applyVideoPreservesPitch(video, clip.preserve_pitch !== false);
        if (video.readyState >= 1 && Math.abs(video.playbackRate - rate) > 0.01) {
          try {
            video.playbackRate = rate;
          } catch {
            // Ignore unsupported playbackRate
          }
        }
        if (isPlayingRef.current && video.paused && !video.ended && !video.seeking) {
          safePlayVideo(video);
        }
      } else if (!video.paused) {
        video.pause();
      }
    }
    updateTimeDom(clamped);

    const bgmEl = bgmAudioRef.current;
    if (bgmEl && bgmUrl) {
      const bgmState = resolveBgmState(clamped);
      try {
        bgmEl.currentTime = bgmState.offsetSec % Math.max(1, bgmEl.duration || 60);
      } catch {
        // Ignore if BGM metadata not yet loaded
      }
      if (isPlayingRef.current && trackVisibilityRef.current.bgm && bgmState.active) {
        bgmEl.play().catch(() => {});
      } else {
        bgmEl.pause();
      }
    }

    const narEl = narratorAudioRef.current;
    if (narEl) {
      const narMatch = findActiveNarratorAtTime(currentPlan, narratorClipsRef.current, clamped);
      if (isPlayingRef.current && narMatch) {
        if (activeNarratorSegIdRef.current !== narMatch.clip.segmentId || narEl.dataset.clipUrl !== narMatch.clip.url) {
          activeNarratorSegIdRef.current = narMatch.clip.segmentId;
          narEl.src = narMatch.clip.url;
          narEl.dataset.clipUrl = narMatch.clip.url;
        }
        narEl.volume = Math.max(0, Math.min(1, audioMixRef.current?.narratorVolume ?? 1));
        try {
          narEl.currentTime = Math.max(0, narMatch.offsetSec);
        } catch {
          // Ignore seek error before metadata loads
        }
        narEl.play().catch(() => {});
      } else {
        narEl.pause();
      }
    }

    applyMotionTransform(
      motionLayerRef.current,
      glitchOverlayRef.current,
      flashOverlayRef.current,
      seg,
      motionSeg,
      clamped,
      trackVisibilityRef.current.motion
    );
    applyVisualTimingsToDom(clamped);
    if (seg && seg.segment_id !== activeSegIdRef.current) {
      activeSegIdRef.current = seg.segment_id;
      onActiveSegmentChangeRef.current(seg.segment_id);
    }
  }, [seekRequest, playbackVideoUrl, bgmUrl]);

  // Sync HTML5 video play/pause cleanly
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playbackVideoUrl) return;
    if (isPlaying) {
      const target = getClipSourceTarget(virtualTimeRef.current);
      if (target && tv.footage) {
        const { clip, rate, sourceTime } = target;
        activeFootageClipIdRef.current = clip.clip_id;
        video.muted = Boolean(clip.muted);
        video.volume = Math.max(0, Math.min(1, audioMixRef.current?.voiceVolume ?? 1));
        applyVideoPreservesPitch(video, clip.preserve_pitch !== false);
        stallRecoveryAttemptsRef.current = 0;
        lastObservedVideoTimeRef.current = video.currentTime;
        lastVideoAdvanceAtRef.current = performance.now();
        seekingStartedAtRef.current = video.seeking ? performance.now() : 0;

        if (video.error || video.readyState === 0) {
          recoverVideoElement(sourceTime, true, true);
          return;
        }

        if (video.readyState >= 1 && Math.abs(video.playbackRate - rate) > 0.01) {
          try {
            video.playbackRate = rate;
          } catch {
            // Ignore unsupported playbackRate
          }
        }

        const maxSrc =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.max(0, video.duration - 0.02)
            : sourceTime;
        const clampedSrc = Math.max(0, Math.min(maxSrc, sourceTime));
        if (Math.abs(video.currentTime - clampedSrc) > 0.25 && !video.seeking) {
          try {
            video.currentTime = clampedSrc;
            lastSeekAttemptRef.current = performance.now();
            seekingStartedAtRef.current = performance.now();
          } catch {
            // Ignore
          }
        }
        safePlayVideo(video, { stopOnDenied: true });
      }
    } else {
      pendingRecoverRef.current = null;
      playInFlightRef.current = false;
      video.pause();
      triggeredSfxSegIdsRef.current.clear();
    }
  }, [isPlaying, playbackVideoUrl, tv.footage]);

  // Sync voice, narrator & BGM audio volumes + Auto-Ducking (-10 dB when narrator speaks)
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, audioMix?.voiceVolume ?? 1));
    }
    if (narratorAudioRef.current) {
      narratorAudioRef.current.volume = Math.max(0, Math.min(1, audioMix?.narratorVolume ?? 1));
    }
    if (bgmAudioRef.current) {
      const baseBgm = Math.max(0, Math.min(1, audioMix?.bgmVolume ?? 0.28));
      const hasSpeech = Boolean(activeSegment?.transcript_excerpt?.trim());
      const speechDuck = audioMix?.autoDucking && hasSpeech ? 0.42 : 1;
      const narratorActiveNow = isNarratorSpeakingAtTime(plan, narratorClips, virtualTimeRef.current);
      const narratorDuck = audioMix?.narratorDucking !== false && narratorActiveNow ? NARRATOR_DUCK_FACTOR : 1;
      const duckFactor = Math.min(speechDuck, narratorDuck);
      bgmAudioRef.current.volume = Number((baseBgm * duckFactor).toFixed(3));
    }
  }, [
    audioMix?.voiceVolume,
    audioMix?.bgmVolume,
    audioMix?.narratorVolume,
    audioMix?.narratorDucking,
    audioMix?.autoDucking,
    activeSegment?.transcript_excerpt,
    narratorClips,
    plan,
    playbackVideoUrl,
    bgmUrl,
  ]);

  useEffect(() => {
    const narEl = narratorAudioRef.current;
    if (!narEl) return;
    if (!isPlaying) {
      narEl.pause();
    } else {
      const narMatch = findActiveNarratorAtTime(plan, narratorClips, virtualTimeRef.current);
      if (narMatch) {
        if (activeNarratorSegIdRef.current !== narMatch.clip.segmentId || narEl.dataset.clipUrl !== narMatch.clip.url) {
          activeNarratorSegIdRef.current = narMatch.clip.segmentId;
          narEl.src = narMatch.clip.url;
          narEl.dataset.clipUrl = narMatch.clip.url;
        }
        narEl.volume = Math.max(0, Math.min(1, audioMixRef.current?.narratorVolume ?? 1));
        try {
          narEl.currentTime = Math.max(0, narMatch.offsetSec);
        } catch {
          // Ignore
        }
        narEl.play().catch(() => {});
      } else {
        narEl.pause();
      }
    }
  }, [isPlaying, plan, narratorClips]);

  useEffect(() => {
    const bgmEl = bgmAudioRef.current;
    if (!bgmEl || !bgmUrl) return;
    const bgmState = resolveBgmState(virtualTimeRef.current);
    if (isPlaying && tv.bgm && bgmState.active) {
      bgmEl.play().catch(() => {});
    } else {
      bgmEl.pause();
    }
  }, [isPlaying, bgmUrl, tv.bgm, audioMix?.bgmTiming]);

  // Sync attached B-Roll video preview play/pause
  const displayBrollSeg =
    (liveBrollSegId !== null
      ? plan?.segments.find((s) => s.segment_id === liveBrollSegId)
      : null) ?? activeSegment;
  const attachedBroll = displayBrollSeg ? brollAssets[displayBrollSeg.segment_id] : undefined;
  useEffect(() => {
    const bVid = brollVideoRef.current;
    if (!bVid || !attachedBroll || attachedBroll.kind !== 'video') return;
    bVid.muted = true;
    if (isPlaying && tv.broll && showBrollPreview) {
      try {
        if (bVid.readyState >= 1) bVid.currentTime = 0;
      } catch {
        // Ignore if B-Roll metadata not yet loaded
      }
      bVid.play().catch(() => {});
    } else {
      bVid.pause();
    }
  }, [isPlaying, attachedBroll, displayBrollSeg?.segment_id, tv.broll, showBrollPreview]);

  // Single stable 60fps GPU loop: ZERO React re-renders per frame!
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - lastNow) / 1000));
      lastNow = now;

      const currentPlan = planRef.current;
      const dur = totalDurationRef.current;
      const clips = getEffectiveVideoClips(currentPlan, detectedDurationRef.current || dur);
      const video = videoRef.current;
      let t = virtualTimeRef.current;

      if (video && playbackVideoUrl && trackVisibilityRef.current.footage) {
        const stackedNow = findStackedFootageClipsAtTime(clips, t, currentPlan?.footage_layers);
        const clip = stackedNow.find((c) => !c.media_id) || null;
        if (clip) {
          const { rate, sourceTime: rawExpectedSrc } = getClipPlaybackStateAtTime(clip, t);
          const hasDuration = Number.isFinite(video.duration) && video.duration > 0;
          const maxSrc = hasDuration ? Math.max(0, video.duration - 0.02) : rawExpectedSrc;
          const expectedSrc = Math.max(0, Math.min(maxSrc, rawExpectedSrc));
          const pastSourceEnd = hasDuration && rawExpectedSrc >= maxSrc;
          const switchedClip = activeFootageClipIdRef.current !== clip.clip_id;
          activeFootageClipIdRef.current = clip.clip_id;

          if (video.muted !== Boolean(clip.muted)) {
            video.muted = Boolean(clip.muted);
          }
          if (switchedClip) {
            applyVideoPreservesPitch(video, clip.preserve_pitch !== false);
          }
          if (video.readyState >= 1 && Math.abs(video.playbackRate - rate) > 0.01) {
            try {
              video.playbackRate = rate;
            } catch {
              // Ignore
            }
          }

          if (video.seeking) {
            if (seekingStartedAtRef.current === 0) {
              seekingStartedAtRef.current = now;
            } else if (now - seekingStartedAtRef.current > 1200 && stallRecoveryAttemptsRef.current < 2) {
              stallRecoveryAttemptsRef.current += 1;
              recoverVideoElement(expectedSrc, true, true);
            }
          } else {
            seekingStartedAtRef.current = 0;
          }

          if (video.error) {
            if (stallRecoveryAttemptsRef.current < 2 && now - lastSeekAttemptRef.current > 400) {
              stallRecoveryAttemptsRef.current += 1;
              recoverVideoElement(expectedSrc, true, true);
            }
          } else if (pastSourceEnd) {
            // Reached end of underlying source file for this clip: continue timeline cleanly
            t += dt;
          } else if (pendingRecoverRef.current) {
            // Wait for recovery reload/seek to settle without re-triggering seek loops
            if (now - lastSeekAttemptRef.current > 2000 && stallRecoveryAttemptsRef.current < 2) {
              stallRecoveryAttemptsRef.current += 1;
              recoverVideoElement(expectedSrc, true, true);
            }
          } else {
            if (
              !video.seeking &&
              (switchedClip ||
                (Math.abs(video.currentTime - expectedSrc) > 0.6 &&
                  now - lastSeekAttemptRef.current > 450))
            ) {
              try {
                lastSeekAttemptRef.current = now;
                seekingStartedAtRef.current = now;
                video.currentTime = expectedSrc;
              } catch {
                // Ignore
              }
            }

            if (
              video.paused &&
              !video.ended &&
              !video.seeking &&
              video.readyState >= 1 &&
              now - lastPlayAttemptRef.current > 500
            ) {
              safePlayVideo(video);
            }

            if (video.readyState >= 2 && !video.paused && !video.seeking && !switchedClip) {
              // Track real decoder frame progress to catch Chromium silent background-tab stalls
              if (Math.abs(video.currentTime - lastObservedVideoTimeRef.current) > 0.002) {
                lastObservedVideoTimeRef.current = video.currentTime;
                lastVideoAdvanceAtRef.current = now;
                stallRecoveryAttemptsRef.current = 0;
              } else {
                const justResumed = now - tabResumedAtRef.current < 4000;
                const stallThreshold = justResumed ? 650 : 1000;
                if (
                  lastVideoAdvanceAtRef.current > 0 &&
                  now - lastVideoAdvanceAtRef.current > stallThreshold &&
                  stallRecoveryAttemptsRef.current < 2
                ) {
                  stallRecoveryAttemptsRef.current += 1;
                  recoverVideoElement(expectedSrc, true, true);
                }
              }

              // Always follow the real hardware video clock so video & captions never fight/seek-loop
              const derivedT = getClipTimelineTimeFromSource(clip, video.currentTime);
              if (Number.isFinite(derivedT) && Math.abs(derivedT - t) < 0.75) {
                t = derivedT;
              }
            }
            // Do NOT blindly run t += dt while video is seeking/buffering/stalled —
            // that caused the infinite seek-loop / slideshow effect after tab switching!
          }
        } else {
          activeFootageClipIdRef.current = null;
          if (!video.paused) {
            video.pause();
          }
          t += dt;
        }
      } else {
        if (video && !video.paused) {
          video.pause();
        }
        t += dt;
      }

      if (t >= dur) {
        virtualTimeRef.current = dur;
        updateTimeDom(dur);
        if (video && !video.paused) video.pause();
        extraFootageVideoRefs.current.forEach((ev) => {
          if (!ev.paused) ev.pause();
        });
        if (narratorAudioRef.current && !narratorAudioRef.current.paused) {
          narratorAudioRef.current.pause();
        }
        onPlayStateChangeRef.current(false);
        return;
      }
      virtualTimeRef.current = t;

      // Sync AI narrator audio clip with Timeline playhead (works with or without uploaded video)
      const narEl = narratorAudioRef.current;
      const narMatch = findActiveNarratorAtTime(currentPlan, narratorClipsRef.current, t);
      if (narEl) {
        if (narMatch) {
          const switchedClip =
            activeNarratorSegIdRef.current !== narMatch.clip.segmentId ||
            narEl.dataset.clipUrl !== narMatch.clip.url;
          if (switchedClip) {
            activeNarratorSegIdRef.current = narMatch.clip.segmentId;
            narEl.src = narMatch.clip.url;
            narEl.dataset.clipUrl = narMatch.clip.url;
            try {
              narEl.currentTime = Math.max(0, narMatch.offsetSec);
            } catch {
              // Ignore
            }
          } else if (
            narEl.readyState >= 1 &&
            Math.abs(narEl.currentTime - narMatch.offsetSec) > 0.18
          ) {
            try {
              narEl.currentTime = Math.max(0, narMatch.offsetSec);
            } catch {
              // Ignore
            }
          }
          narEl.volume = Math.max(0, Math.min(1, audioMixRef.current?.narratorVolume ?? 1));
          if (narEl.paused) {
            narEl.play().catch(() => {});
          }
        } else if (!narEl.paused) {
          narEl.pause();
        }
      }

      // Sync BGM playback, trim window & dynamic -10 dB Auto-Ducking when narrator speaks
      const bgmEl = bgmAudioRef.current;
      if (bgmEl && bgmUrl) {
        const bgmState = resolveBgmState(t);
        if (trackVisibilityRef.current.bgm && bgmState.active) {
          const baseBgm = Math.max(0, Math.min(1, audioMixRef.current?.bgmVolume ?? 0.28));
          const activeNowSeg = findSegmentAtTime(currentPlan, t);
          const hasSpeech = Boolean(activeNowSeg?.transcript_excerpt?.trim());
          const speechDuck = audioMixRef.current?.autoDucking && hasSpeech ? 0.42 : 1;
          const narratorDuck =
            audioMixRef.current?.narratorDucking !== false && Boolean(narMatch)
              ? NARRATOR_DUCK_FACTOR
              : 1;
          const desiredVol = Number((baseBgm * Math.min(speechDuck, narratorDuck)).toFixed(3));
          if (Math.abs(bgmEl.volume - desiredVol) > 0.01) {
            bgmEl.volume = desiredVol;
          }
          if (bgmEl.paused) {
            try {
              bgmEl.currentTime = bgmState.offsetSec % Math.max(1, bgmEl.duration || 60);
            } catch {
              // Ignore
            }
            bgmEl.play().catch(() => {});
          }
        } else if (!bgmEl.paused) {
          bgmEl.pause();
        }
      }

      updateTimeDom(t);
      const seg = findSegmentAtTime(currentPlan, t);
      const motionSeg = findActiveTrackSegmentAtTime(currentPlan, 'motion', t)?.seg ?? null;
      try {
        applyMotionTransform(
          motionLayerRef.current,
          glitchOverlayRef.current,
          flashOverlayRef.current,
          seg,
          motionSeg,
          t,
          trackVisibilityRef.current.motion
        );
        applyVisualTimingsToDom(t);
      } catch {
        // Keep RAF loop alive across transient canvas/layout states
      }

      if (seg && seg.segment_id !== activeSegIdRef.current) {
        activeSegIdRef.current = seg.segment_id;
        onActiveSegmentChangeRef.current(seg.segment_id);
      }

      // Check SFX across ALL segments by each SFX clip's independent global window
      if (currentPlan && sfxEnabledRef.current && trackVisibilityRef.current.sfx) {
        for (let i = 0; i < currentPlan.segments.length; i++) {
          const s = currentPlan.segments[i];
          if (!s.sfx?.type || s.sfx.type === 'none') continue;
          const sfxRange = resolveGlobalTrackRange(s, s.sfx.timing);
          if (t >= sfxRange.start - 0.01 && t <= sfxRange.end + 0.15) {
            if (!triggeredSfxSegIdsRef.current.has(s.segment_id)) {
              triggeredSfxSegIdsRef.current.add(s.segment_id);
              try {
                playSfxCue(s.sfx.type, s.sfx.volume_db, audioMixRef.current?.sfxVolume ?? 0.85);
              } catch {
                // Ignore Web Audio failures
              }
            }
          } else if (t < sfxRange.start - 0.1) {
            triggeredSfxSegIdsRef.current.delete(s.segment_id);
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, playbackVideoUrl, bgmUrl]);

  // Keep timecode, transform & motion graphic preview aligned when paused and plan/controls update
  useEffect(() => {
    if (isPlaying) return;
    const t = Math.max(0, Math.min(totalDuration, virtualTimeRef.current));
    virtualTimeRef.current = t;
    updateTimeDom(t);
    const seg = findSegmentAtTime(plan, t);
    const motionSeg = findActiveTrackSegmentAtTime(plan, 'motion', t)?.seg ?? null;
    applyMotionTransform(
      motionLayerRef.current,
      glitchOverlayRef.current,
      flashOverlayRef.current,
      seg,
      motionSeg,
      t,
      tv.motion
    );
    applyVisualTimingsToDom(t);
  }, [plan, totalDuration, isPlaying, showBrollPreview, aspectMode, brollAssets, footageMediaAssets, narratorClips, tv]);

  const handleStepSegment = (direction: -1 | 1) => {
    if (!plan || plan.segments.length === 0) return;
    const currentIdx = activeSegment
      ? plan.segments.findIndex((s) => s.segment_id === activeSegment.segment_id)
      : 0;
    const nextIdx = Math.max(0, Math.min(plan.segments.length - 1, currentIdx + direction));
    const target = plan.segments[nextIdx];
    onRequestSeek(target.start_time + 0.01, target.segment_id);
  };

  const handleCopyBroll = () => {
    if (!activeSegment?.b_roll.stock_search_query_en) return;
    navigator.clipboard?.writeText(activeSegment.b_roll.stock_search_query_en).catch(() => {});
    setCopiedQuery(true);
    setTimeout(() => setCopiedQuery(false), 1600);
  };

  const handleSelectPreviewQuality = async (target: 'original' | ProxyPreset) => {
    if (!videoUrl || isBuildingProxy || isRendering) return;
    setProxyError(null);

    if (target === 'original') {
      const t = virtualTimeRef.current;
      setPreviewQuality('original');
      onRequestSeek(t);
      return;
    }

    // Reuse cached compressed proxy instantly if already generated
    const existing = proxyCache[target];
    if (existing) {
      const t = virtualTimeRef.current;
      setPreviewQuality(target);
      onProxyFileReady?.(existing.file, target);
      onRequestSeek(t);
      return;
    }

    onPlayStateChange(false);
    setProxyProgress(0);
    const controller = new AbortController();
    abortProxyRef.current = controller;
    setBuildingPreset(target);

    try {
      const res = await generatePreviewProxy(videoUrl, target, controller.signal, (p) =>
        setProxyProgress(p)
      );
      setProxyCache((prev) => {
        const old = prev[target];
        if (old?.url) URL.revokeObjectURL(old.url);
        return {
          ...prev,
          [target]: { url: res.url, file: res.file, sizeBytes: res.sizeBytes },
        };
      });
      setPreviewQuality(target);
      onProxyFileReady?.(res.file, target);
    } catch (err: unknown) {
      setProxyError(err instanceof Error ? err.message : `Gagal mengompres proxy ${target}.`);
    } finally {
      setBuildingPreset(null);
      abortProxyRef.current = null;
    }
  };

  const triggerDownloadRendered = (res: RenderResult, customFilename?: string) => {
    const a = document.createElement('a');
    a.href = res.url;
    a.download =
      customFilename || buildRenderFilename(plan?.selected_style, aspectMode, res.extension, false);
    a.click();
  };

  const handlePickRenderFolder = async () => {
    setRenderDirNotice(null);
    const result = await pickRenderDirectory();
    if (result.status === 'selected') {
      setRenderDirHandle(result.handle);
      setRenderDirName(result.name);
      setRenderDirPermission('granted');
      setRenderDirNotice({
        tone: 'success',
        text: `Folder tujuan diatur ke "${result.name}".`,
      });
    } else if (result.status === 'unsupported' || result.status === 'blocked' || result.status === 'error') {
      setRenderDirNotice({
        tone: 'warning',
        text: result.message,
      });
    }
  };

  const handleResetRenderFolder = async () => {
    await clearSavedRenderDirectory();
    setRenderDirHandle(null);
    setRenderDirName(null);
    setRenderDirPermission(null);
    setRenderDirNotice({
      tone: 'info',
      text: 'Kembali ke folder unduhan default browser.',
    });
  };

  const handleSaveRenderedAs = async (res: RenderResult) => {
    const suggested = buildRenderFilename(plan?.selected_style, aspectMode, res.extension, true);
    if (savePickerSupported) {
      const outcome = await saveBlobWithFilePicker(
        suggested,
        res.blob,
        res.blob.type || 'video/webm',
        res.extension
      );
      if (outcome.status === 'saved') {
        setRenderSaveStatus({
          tone: 'success',
          text: `Berhasil disimpan sebagai "${outcome.filename}".`,
        });
        return;
      }
      if (outcome.status === 'cancelled') return;
      setRenderSaveStatus({
        tone: 'warning',
        text: outcome.message,
      });
      triggerDownloadRendered(res, suggested);
      return;
    }

    if (renderDirHandle) {
      const saveOutcome = await saveBlobToDirectory(renderDirHandle, suggested, res.blob);
      if (saveOutcome.ok) {
        setRenderDirPermission('granted');
        setRenderSaveStatus({
          tone: 'success',
          text: `Tersimpan di folder "${saveOutcome.folderName}" sebagai ${saveOutcome.filename}.`,
        });
        return;
      }
      setRenderSaveStatus({
        tone: 'warning',
        text: `${saveOutcome.message} Mengunduh lewat browser sebagai gantinya.`,
      });
    }
    triggerDownloadRendered(res, suggested);
  };

  const handleStartRender = async () => {
    if (!plan || isRendering) return;
    onPlayStateChange(false);
    setRenderError(null);
    setRenderSaveStatus(null);
    setRenderProgress(0);
    setRenderTimeSec(0);
    if (renderedResult?.url) {
      URL.revokeObjectURL(renderedResult.url);
      setRenderedResult(null);
    }

    // Request write permission while still inside the user's click gesture
    let activeDirHandle: DirectoryHandleLike | null = renderDirHandle;
    if (activeDirHandle) {
      const perm = await requestDirectoryWritePermission(activeDirHandle);
      setRenderDirPermission(perm);
      if (perm !== 'granted') {
        setRenderSaveStatus({
          tone: 'warning',
          text: `Izin folder "${activeDirHandle.name}" tidak diberikan — hasil render akan diunduh ke folder default browser.`,
        });
        activeDirHandle = null;
      }
    }

    const controller = new AbortController();
    abortRenderRef.current = controller;
    setIsRendering(true);

    try {
      // Always render from the original full-quality videoUrl (never the 540p preview proxy)
      const result = await renderEditedVideo({
        plan,
        videoUrl,
        bgmUrl,
        audioMix,
        aspectMode,
        videoRotation,
        sfxEnabled,
        trackVisibility: tv,
        brollAssets,
        footageMediaAssets,
        narratorClips,
        fallbackCreatorImageUrl: DEMO_BROLL_FRAME,
        fallbackBrollImageUrl: DEMO_BROLL_FRAME,
        signal: controller.signal,
        onProgress: (p, sec) => {
          setRenderProgress(p);
          setRenderTimeSec(sec);
        },
      });
      setRenderedResult(result);

      if (activeDirHandle) {
        const filename = buildRenderFilename(
          plan?.selected_style,
          aspectMode,
          result.extension,
          true
        );
        const saved = await saveBlobToDirectory(activeDirHandle, filename, result.blob);
        if (saved.ok) {
          setRenderSaveStatus({
            tone: 'success',
            text: `Tersimpan langsung ke folder "${saved.folderName}" sebagai ${saved.filename}.`,
          });
        } else {
          setRenderSaveStatus({
            tone: 'warning',
            text: `${saved.message} Beralih ke unduhan default browser.`,
          });
          triggerDownloadRendered(result, filename);
        }
      } else {
        triggerDownloadRendered(result);
        setRenderSaveStatus({
          tone: 'info',
          text: 'Diunduh ke folder default browser.',
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal merender video.';
      setRenderError(msg);
    } finally {
      setIsRendering(false);
      abortRenderRef.current = null;
    }
  };

  const displayCaptionSeg =
    (liveCaptionSegId !== null
      ? plan?.segments.find((s) => s.segment_id === liveCaptionSegId)
      : null) ?? activeSegment ?? plan?.segments[0] ?? null;
  const activePreset = STYLE_PRESETS.find((p) => p.id === plan?.selected_style);
  const highlightColor = plan?.style_profile?.highlight_color || activePreset?.accentHex || '#FACC15';
  const primaryColor = plan?.style_profile?.primary_color || '#FFFFFF';

  const effectiveBrollPreview = showBrollPreview && tv.broll;
  const isBrollCueActive = Boolean(
    effectiveBrollPreview && displayBrollSeg?.b_roll.needed && displayBrollSeg.b_roll.stock_search_query_en
  );
  const hasCustomBrollVisible = Boolean(
    effectiveBrollPreview && displayBrollSeg?.b_roll.needed && attachedBroll
  );
  const hasMotionGraphicVisible = Boolean(
    effectiveBrollPreview &&
      displayBrollSeg?.b_roll.needed &&
      !attachedBroll &&
      hasActiveMotionGraphic(displayBrollSeg)
  );
  const activeOverlayConfig = displayBrollSeg?.b_roll.overlay;
  const isActiveOverlayMode = Boolean(
    effectiveBrollPreview && displayBrollSeg?.b_roll.needed && activeOverlayConfig?.mode === 'overlay'
  );
  const activeOverlayRect = computeOverlayRectPct(aspectMode, activeOverlayConfig);

  const isHeavyFootage = Boolean(
    videoUrl &&
      ((videoRes && Math.max(videoRes.w, videoRes.h) > 1280) ||
        (videoFileSize && videoFileSize > 15 * 1024 * 1024))
  );

  const captionPositionClass = (() => {
    const isVertical = aspectMode === '9:16';
    switch (displayCaptionSeg?.caption.position) {
      case 'upper_center':
        return isVertical
          ? 'items-start pt-[20%] px-[8%]'
          : 'items-start pt-[10%] px-[8%]';
      case 'lower_third':
        return isVertical
          ? 'items-end pb-[24%] px-[8%]'
          : 'items-end pb-[10%] px-[8%]';
      default:
        return isVertical
          ? 'items-center px-[8%]'
          : 'items-center px-[8%]';
    }
  })();

  const cssColorFilter = buildCssFilterString(plan?.color_filter);

  const renderStyledCaption = (seg: EditSegment) => {
    const hasMasterWordTimings = Boolean(
      narratorClips?.[MASTER_NARRATOR_SEGMENT_ID]?.wordTimings?.length
    );
    const hasExplicitCase = Boolean(seg.caption?.text_case);
    const segDuration = Math.max(0.4, seg.duration || seg.end_time - seg.start_time || 1);
    const casedText = applyCaptionTextCase(seg.caption?.text || '', seg.caption?.text_case);
    const timedChunks = buildTimedSubCaptionChunks(casedText, segDuration);
    const isLiveSeg = liveCaptionSegId === seg.segment_id;
    const chunkIdx =
      isLiveSeg && liveCaptionChunkIdx >= 0 && liveCaptionChunkIdx < timedChunks.length
        ? liveCaptionChunkIdx
        : 0;
    const words =
      hasMasterWordTimings && liveMasterCaption && liveMasterCaption.words.length > 0
        ? liveMasterCaption.words.map((w) =>
            hasExplicitCase ? applyCaptionTextCase(w, seg.caption?.text_case) : w
          )
        : timedChunks.length > 0
        ? timedChunks[chunkIdx].words
        : casedText.split(/\s+/).filter(Boolean);
    const captionAnimKey =
      hasMasterWordTimings && liveMasterCaption
        ? liveMasterCaption.key
        : `cap-${seg.segment_id}-${isLiveSeg ? chunkIdx : 0}`;
    const highlightedIndices = getHighlightedWordIndices(words, seg.caption?.highlight_word || '');
    const animClass = `caption-${seg.caption?.animation || 'pop_scale'}`;
    const boxStyle = seg.caption?.box_style || 'none';
    const fontScale = Math.min(
      1.45,
      Math.max(DEFAULT_CAPTION_FONT_SCALE, seg.caption.font_scale ?? DEFAULT_CAPTION_FONT_SCALE)
    );
    const segTextColor = seg.caption.text_color || primaryColor;
    const segHighlightColor = seg.caption.highlight_color || highlightColor;
    const fontSizeExpr =
      aspectMode === '9:16'
        ? `clamp(11px, ${(7.0 * fontScale).toFixed(2)}cqw, ${Math.round(30 * fontScale)}px)`
        : `clamp(12px, ${(4.9 * fontScale).toFixed(2)}cqw, ${Math.round(34 * fontScale)}px)`;

    const boxClass =
      boxStyle === 'accent_box'
        ? 'bg-[#EA580C] rounded-lg px-2.5 py-1 sm:px-3.5 sm:py-1.5 shadow-lg'
        : boxStyle === 'dark_box'
        ? 'bg-[#080B10]/85 border border-white/10 rounded-lg px-2.5 py-1 sm:px-3.5 sm:py-1.5 shadow-lg'
        : boxStyle === 'white_box'
        ? 'bg-white rounded-lg px-2.5 py-1 sm:px-3.5 sm:py-1.5 shadow-xl'
        : boxStyle === 'highlight_pill'
        ? 'bg-[#0B0E14]/90 rounded-lg px-2.5 py-1 sm:px-3.5 sm:py-1.5 shadow-lg border-l-4'
        : 'px-2 py-1';

    const resolvedBaseColor =
      boxStyle === 'accent_box'
        ? '#FFFFFF'
        : boxStyle === 'white_box'
        ? '#0B0E14'
        : segTextColor;

    const textShadowStyle =
      boxStyle === 'outline_thick'
        ? '0 2px 0 #0B0E14, -1.5px -1.5px 0 #0B0E14, 1.5px -1.5px 0 #0B0E14, -1.5px 1.5px 0 #0B0E14, 1.5px 1.5px 0 #0B0E14, 0 4px 10px rgba(0,0,0,0.95)'
        : boxStyle === 'neon_glow'
        ? `0 0 10px ${segHighlightColor}, 0 0 20px ${segHighlightColor}99, 0 2px 5px rgba(0,0,0,0.9)`
        : boxStyle === 'none'
        ? '0 2px 8px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,0.9)'
        : undefined;

    const styleFontHint = (plan?.style_profile?.font_style || '').toLowerCase();
    const isSerifCaption =
      plan?.style_profile?.card_style === 'editorial_paper' ||
      (styleFontHint.includes('serif') && !styleFontHint.includes('sans-serif'));
    const captionFontFamily = isSerifCaption
      ? '"Playfair Display", "Merriweather", Georgia, serif'
      : plan?.style_profile?.card_style === 'glass_clean'
      ? '"Inter", "Plus Jakarta Sans", sans-serif'
      : undefined;

    return (
      <div
        key={captionAnimKey}
        style={boxStyle === 'highlight_pill' ? { borderLeftColor: segHighlightColor } : undefined}
        className={`${animClass} text-center max-w-[96%] mx-auto ${boxClass}`}
      >
        <p
          className={`font-display leading-[1.18] tracking-tight inline-flex flex-wrap items-center justify-center gap-x-[0.26em] gap-y-[0.06em] [text-wrap:balance] ${
            activePreset?.fontWeight || 'font-extrabold'
          } ${
            hasExplicitCase || activePreset?.captionCase === 'title' || isSerifCaption
              ? ''
              : 'uppercase'
          }`}
          style={{
            color: resolvedBaseColor,
            fontSize: fontSizeExpr,
            fontFamily: captionFontFamily,
            textShadow: textShadowStyle,
          }}
        >
          {words.map((word, idx) => {
            const isMatch = highlightedIndices.has(idx);
            const matchColor =
              boxStyle === 'accent_box'
                ? '#FEF08A'
                : boxStyle === 'white_box'
                ? segHighlightColor === '#FFFFFF' || segHighlightColor === '#FEF08A'
                  ? '#EA580C'
                  : segHighlightColor
                : segHighlightColor;
            return (
              <span
                key={`${word}-${idx}`}
                style={isMatch ? { color: matchColor } : undefined}
                className={isMatch ? 'inline-block scale-[1.05] origin-center' : 'inline-block'}
              >
                {word}
              </span>
            );
          })}
        </p>
      </div>
    );
  };

  return (
    <section
      className={`flex flex-col bg-[#0B0E14] min-w-0 ${
        fillHeight ? 'h-full overflow-hidden' : ''
      }`}
    >
      {/* Monitor Header Toolbar (Single-row on desktop, clean wrapped layout on mobile) */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2735] bg-[#11161F] shrink-0 w-full min-w-0 ${
          compact ? 'px-3 py-2' : 'px-3 sm:px-5 py-2'
        }`}
      >
        <div className="flex items-center gap-1.5 text-xs text-[#94A3B8] min-w-0 truncate">
          <span className="font-semibold text-[#F1F5F9] shrink-0">Pratinjau</span>
          {activeSegment && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#E2E8F0] shrink-0">
                Seg {activeSegment.segment_id}
              </span>
            </>
          )}
          {videoRes && !compact && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#94A3B8] truncate">
                {useProxy ? `Proxy ${previewQuality}` : `${videoRes.w}×${videoRes.h}`}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0 max-w-full">
          {/* Compact Aspect Ratio Switch */}
          <div className="flex items-center p-0.5 rounded-md bg-[#0B0E14] border border-[#1F2735]">
            <button
              type="button"
              onClick={() => setAspectMode('16:9')}
              disabled={isRendering}
              title="Rasio 16:9 Lanskap"
              className={`flex items-center gap-1 px-1.5 sm:px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 ${
                aspectMode === '16:9' ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Monitor className="w-3 h-3" />
              <span>16:9</span>
            </button>
            <button
              type="button"
              onClick={() => setAspectMode('9:16')}
              disabled={isRendering}
              title="Rasio 9:16 Vertikal (Reels / TikTok)"
              className={`flex items-center gap-1 px-1.5 sm:px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 ${
                aspectMode === '9:16' ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Smartphone className="w-3 h-3" />
              <span>9:16</span>
            </button>
          </div>

          {/* Rotate Footage Button (0° -> 90° -> 180° -> 270°) */}
          <button
            type="button"
            onClick={handleRotate90}
            disabled={isRendering}
            title={`Putar video 90° searah jarum jam (saat ini ${videoRotation}°) — otomatis menyesuaikan rasio 16:9 ↔ 9:16`}
            className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 ${
              videoRotation !== 0
                ? 'border-[#EA580C]/70 bg-[#EA580C]/15 text-[#FDBA74] hover:bg-[#EA580C]/25'
                : 'border-[#1F2735] bg-[#0B0E14] text-[#94A3B8] hover:border-[#475569] hover:text-white'
            }`}
          >
            <RotateCw className="w-3 h-3" />
            <span>{videoRotation === 0 ? 'Rotate' : `${videoRotation}°`}</span>
          </button>

          {/* Compact Preview Quality Dropdown (Asli | 360p Ringan | 540p) */}
          {videoUrl && (
            <div className="flex items-center">
              {isBuildingProxy ? (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#1F2735] bg-[#0B0E14] text-[11px] font-mono text-[#86EFAC] whitespace-nowrap">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {Math.round(proxyProgress * 100)}%
                </span>
              ) : (
                <select
                  aria-label="Kualitas pratinjau"
                  value={previewQuality}
                  disabled={isRendering}
                  onChange={(e) =>
                    handleSelectPreviewQuality(e.target.value as 'original' | '360p' | '540p')
                  }
                  className={`rounded-md border bg-[#0B0E14] px-2 py-1 text-[11px] font-medium text-white focus:outline-none focus:border-[#EA580C] cursor-pointer ${
                    isHeavyFootage && previewQuality === 'original'
                      ? 'border-[#B45309]'
                      : 'border-[#1F2735]'
                  }`}
                >
                  <option value="original" className="bg-[#11161F]">
                    Asli
                  </option>
                  <option value="360p" className="bg-[#11161F]">
                    360p Ringan
                  </option>
                  <option value="540p" className="bg-[#11161F]">
                    540p
                  </option>
                </select>
              )}
            </div>
          )}

          {/* Compact Icon Toggles (B-Roll, SFX, Safe Zone) */}
          <button
            type="button"
            onClick={() => setShowBrollPreview((p) => !p)}
            title={showBrollPreview ? 'Sembunyikan B-Roll di pratinjau' : 'Tampilkan B-Roll di pratinjau'}
            aria-label="Toggle B-Roll pratinjau"
            className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
              showBrollPreview
                ? 'border-[#334155] bg-[#161C27] text-[#F1F5F9]'
                : 'border-[#1F2735] bg-[#0B0E14] text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setSfxEnabled((p) => !p)}
            title={sfxEnabled ? 'Matikan SFX di pratinjau' : 'Aktifkan SFX di pratinjau'}
            aria-label="Toggle SFX pratinjau"
            className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
              sfxEnabled
                ? 'border-[#334155] bg-[#161C27] text-[#F1F5F9]'
                : 'border-[#1F2735] bg-[#0B0E14] text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            {sfxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowSafeZone((p) => !p)}
            title={`Panduan Safe-Zone (${aspectMode === '9:16' ? 'Reels / TikTok MARKETEAM' : '16:9 Title Safe'})`}
            aria-label="Toggle panduan Safe-Zone 9:16"
            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              showSafeZone
                ? 'border-[#38BDF8]/60 bg-[#0F2038] text-[#7DD3FC]'
                : 'border-[#1F2735] bg-[#0B0E14] text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            <Frame className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">
              {aspectMode === '9:16' ? 'Safe-Zone 9:16' : 'Safe-Zone'}
            </span>
          </button>

          {plan && (
            <>
              {!compact && (
                <button
                  type="button"
                  onClick={onDownloadSrt}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Subtitles className="w-3.5 h-3.5" />
                  Unduh .srt
                </button>
              )}

              <div ref={renderDirMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setRenderDirMenuOpen((p) => !p)}
                  disabled={isRendering}
                  aria-label="Pilih folder tujuan simpan hasil render"
                  title={
                    renderDirName
                      ? `Folder simpan render: ${renderDirName} (klik untuk ubah)`
                      : 'Pilih folder tujuan simpan hasil render (default: Downloads browser)'
                  }
                  className={`flex items-center gap-1 px-2 py-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 ${
                    renderDirName
                      ? 'border-[#22C55E]/50 bg-[#14532D]/25 text-[#86EFAC] hover:bg-[#14532D]/40'
                      : 'border-[#242E3F] bg-[#161C27] text-[#CBD5E1] hover:border-[#475569] hover:text-white'
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  {!compact && renderDirName && (
                    <span className="max-w-[96px] truncate hidden sm:inline">{renderDirName}</span>
                  )}
                </button>

                {renderDirMenuOpen && (
                  <div className="absolute right-0 top-full mt-1.5 z-50 w-72 rounded-lg border border-[#242E3F] bg-[#11161F] shadow-xl p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="font-semibold text-white">Folder Simpan Render</span>
                      <button
                        type="button"
                        onClick={() => setRenderDirMenuOpen(false)}
                        aria-label="Tutup menu folder simpan"
                        className="p-0.5 text-[#64748B] hover:text-white rounded cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="rounded-md border border-[#1F2735] bg-[#0B0E14] px-2.5 py-2 mb-2.5">
                      <div className="text-[10px] text-[#64748B] mb-0.5">Tujuan saat ini</div>
                      {renderDirName ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[#E2E8F0] truncate" title={renderDirName}>
                            {renderDirName}
                          </span>
                          <span
                            className={`text-[10px] shrink-0 ${
                              renderDirPermission === 'granted'
                                ? 'text-[#86EFAC]'
                                : renderDirPermission === 'denied'
                                ? 'text-[#FCA5A5]'
                                : 'text-[#FCD34D]'
                            }`}
                          >
                            {renderDirPermission === 'granted'
                              ? 'Siap'
                              : renderDirPermission === 'denied'
                              ? 'Ditolak'
                              : 'Minta izin'}
                          </span>
                        </div>
                      ) : (
                        <div className="text-[#94A3B8]">Default browser (Downloads)</div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handlePickRenderFolder}
                        className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-white font-semibold transition-colors cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>{renderDirName ? 'Ubah Folder' : 'Pilih Folder'}</span>
                      </button>
                      {renderDirName && (
                        <button
                          type="button"
                          onClick={handleResetRenderFolder}
                          className="px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-[#CBD5E1] transition-colors cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>

                    {renderDirNotice && (
                      <p
                        className={`mt-2 text-[11px] leading-relaxed ${
                          renderDirNotice.tone === 'success'
                            ? 'text-[#86EFAC]'
                            : renderDirNotice.tone === 'warning'
                            ? 'text-[#FCD34D]'
                            : 'text-[#94A3B8]'
                        }`}
                      >
                        {renderDirNotice.text}
                      </p>
                    )}

                    {!dirPickerSupported && !renderDirNotice && (
                      <p className="mt-2 text-[11px] leading-relaxed text-[#94A3B8]">
                        Browser ini tidak mendukung pemilihan folder langsung. Gunakan Chrome/Edge desktop, atau aktifkan opsi &ldquo;Tanya lokasi simpan&rdquo; di pengaturan browser.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleStartRender}
                disabled={isRendering || isBuildingProxy}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-50 text-[11px] font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
              >
                {isRendering ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Render...</span>
                  </>
                ) : (
                  <>
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>{compact ? 'Render' : 'Render Video'}</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Proxy Build Progress / Active Compression Info */}
      {(isBuildingProxy || proxyError || activeProxyEntry) && (
        <div className="px-3.5 sm:px-5 py-2.5 border-b border-[#1F2735] bg-[#0E131B] text-xs flex flex-wrap items-center justify-between gap-3">
          {isBuildingProxy ? (
            <>
              <span className="text-[#E2E8F0]">
                Mengompres video ke proxy <span className="font-mono">{buildingPreset}</span> ringan untuk pratinjau &amp; analisis cepat (render akhir tetap kualitas asli)...
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono tabular-nums text-[#94A3B8]">
                  {Math.round(proxyProgress * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => abortProxyRef.current?.abort()}
                  className="text-[#F87171] hover:text-[#FCA5A5] cursor-pointer"
                >
                  Batalkan
                </button>
              </div>
            </>
          ) : proxyError ? (
            <>
              <span className="text-[#FCA5A5]">{proxyError}</span>
              <button
                type="button"
                onClick={() => setProxyError(null)}
                className="text-[#CBD5E1] hover:text-white cursor-pointer"
              >
                Tutup
              </button>
            </>
          ) : activeProxyEntry ? (
            <span className="text-[#94A3B8]">
              Pratinjau <span className="text-[#86EFAC] font-medium">{previewQuality} Ringan</span>{' '}
              <span className="font-mono tabular-nums">
                ({videoFileSize ? `${formatFileSize(videoFileSize)} → ` : ''}{formatFileSize(activeProxyEntry.sizeBytes)})
              </span>{' '}
              · Analisis AI lebih cepat &amp; Render Video tetap menggunakan kualitas asli.
            </span>
          ) : null}
        </div>
      )}

      {/* Inline Render Progress / Result / Error Strip */}
      {(isRendering || renderedResult || renderError) && (
        <div className="px-3.5 sm:px-5 py-3 border-b border-[#1F2735] bg-[#0E131B]">
          {isRendering && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 text-xs">
                <span className="text-[#E2E8F0] font-medium">
                  Merender video ({aspectMode}) dari footage asli beserta motion kamera, caption, dan SFX...
                </span>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono tabular-nums text-[#94A3B8]">
                    {formatTimecode(renderTimeSec)} / {formatTimecode(totalDuration)} ·{' '}
                    {Math.round(renderProgress * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => abortRenderRef.current?.abort()}
                    className="text-xs font-medium text-[#F87171] hover:text-[#FCA5A5] cursor-pointer whitespace-nowrap"
                  >
                    Batalkan
                  </button>
                </div>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#1D2534] overflow-hidden">
                <div
                  className="h-full bg-[#EA580C] transition-[width] duration-150"
                  style={{ width: `${Math.round(renderProgress * 100)}%` }}
                />
              </div>
            </div>
          )}

          {!isRendering && renderedResult && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-col gap-0.5 min-w-0">
                <div className="flex items-center gap-2 text-[#CBD5E1]">
                  <Check className="w-4 h-4 text-[#22C55E] shrink-0" />
                  <span>
                    Video selesai dirender ({aspectMode}, format{' '}
                    <span className="font-mono text-white">.{renderedResult.extension}</span>,{' '}
                    <span className="font-mono tabular-nums">
                      {(renderedResult.blob.size / (1024 * 1024)).toFixed(1)} MB
                    </span>
                    ).
                  </span>
                </div>
                {renderSaveStatus && (
                  <span
                    className={`pl-6 text-[11px] ${
                      renderSaveStatus.tone === 'success'
                        ? 'text-[#86EFAC]'
                        : renderSaveStatus.tone === 'warning'
                        ? 'text-[#FCD34D]'
                        : 'text-[#94A3B8]'
                    }`}
                  >
                    {renderSaveStatus.text}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(savePickerSupported || renderDirHandle) && (
                  <button
                    type="button"
                    onClick={() => handleSaveRenderedAs(renderedResult)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#242E3F] bg-[#161C27] hover:border-[#475569] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    Simpan ke...
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => triggerDownloadRendered(renderedResult)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#16A34A] hover:bg-[#15803D] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh Video (.{renderedResult.extension})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(renderedResult.url);
                    setRenderedResult(null);
                    setRenderSaveStatus(null);
                  }}
                  aria-label="Tutup pemberitahuan render"
                  className="p-1.5 text-[#94A3B8] hover:text-white rounded hover:bg-[#1D2534] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {!isRendering && renderError && (
            <div className="flex items-center justify-between gap-3 text-xs text-[#FCA5A5]">
              <span>{renderError}</span>
              <button
                type="button"
                onClick={() => setRenderError(null)}
                className="text-[#CBD5E1] hover:text-white cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}
        </div>
      )}

      {/* Video / Cinema Canvas */}
      <div
        className={`flex items-center justify-center bg-[#080B10] ${
          fillHeight
            ? 'flex-1 min-h-[180px] w-full [container-type:size] p-1.5 sm:p-2 overflow-hidden'
            : compact
            ? 'px-3 py-2.5'
            : 'px-3.5 sm:px-5 py-4 sm:py-5'
        }`}
      >
        <div
          style={
            fillHeight
              ? {
                  width:
                    aspectMode === '9:16'
                      ? 'min(calc(100cqw - 6px), calc((100cqh - 6px) * 9 / 16))'
                      : 'min(calc(100cqw - 6px), calc((100cqh - 6px) * 16 / 9))',
                }
              : undefined
          }
          className={`relative overflow-hidden rounded-lg border border-[#1F2735] bg-[#0E131B] [container-type:inline-size] ${
            fillHeight
              ? aspectMode === '9:16'
                ? 'aspect-[9/16]'
                : 'aspect-video'
              : aspectMode === '9:16'
              ? compact
                ? 'w-[210px] sm:w-[220px] lg:w-[clamp(180px,64%,360px)] aspect-[9/16]'
                : 'w-[240px] sm:w-[270px] aspect-[9/16]'
              : compact
              ? 'w-full max-w-full aspect-video'
              : 'w-full max-w-[740px] aspect-video'
          }`}
        >
          {/* Stable GPU-accelerated Motion Layer — NEVER keyed by segment_id so <video> never remounts! */}
          <div ref={motionLayerRef} className="relative w-full h-full gpu-video-layer [container-type:size]">
            {bgmUrl && <audio ref={bgmAudioRef} src={bgmUrl} loop preload="auto" />}
            <audio ref={narratorAudioRef} preload="auto" />
            {playbackVideoUrl && (
              <video
                ref={videoRef}
                src={playbackVideoUrl}
                playsInline
                preload="auto"
                disablePictureInPicture
                onLoadedMetadata={(e) => {
                  const vid = e.currentTarget;
                  if (Number.isFinite(vid.duration) && vid.duration > 0) {
                    setDetectedDuration(vid.duration);
                    onVideoDurationDetected(vid.duration);
                  }
                  if (vid.videoWidth && vid.videoHeight && !useProxy) {
                    setVideoRes({ w: vid.videoWidth, h: vid.videoHeight });
                    if (!hasExplicitAspectMode && videoRotation === 0) {
                      setAspectMode(vid.videoHeight > vid.videoWidth ? '9:16' : '16:9');
                    }
                  }
                  vid.volume = Math.max(0, Math.min(1, audioMixRef.current?.voiceVolume ?? 1));
                  const rec = pendingRecoverRef.current;
                  if (rec) {
                    const maxSrc =
                      Number.isFinite(vid.duration) && vid.duration > 0
                        ? Math.max(0, vid.duration - 0.02)
                        : rec.sourceTime;
                    const clampedSrc = Math.max(0, Math.min(maxSrc, rec.sourceTime));
                    try {
                      vid.currentTime = clampedSrc;
                      lastSeekAttemptRef.current = performance.now();
                      seekingStartedAtRef.current = performance.now();
                    } catch {
                      // Ignore
                    }
                  }
                }}
                onSeeked={(e) => {
                  const vid = e.currentTarget;
                  seekingStartedAtRef.current = 0;
                  lastObservedVideoTimeRef.current = vid.currentTime;
                  lastVideoAdvanceAtRef.current = performance.now();
                  const rec = pendingRecoverRef.current;
                  if (rec && Math.abs(vid.currentTime - rec.sourceTime) <= 0.5) {
                    pendingRecoverRef.current = null;
                    if (rec.resumePlay && isPlayingRef.current) {
                      safePlayVideo(vid);
                    }
                  }
                }}
                onCanPlay={(e) => {
                  const vid = e.currentTarget;
                  const rec = pendingRecoverRef.current;
                  if (rec) {
                    if (vid.seeking) return;
                    if (Math.abs(vid.currentTime - rec.sourceTime) > 0.35) {
                      try {
                        vid.currentTime = rec.sourceTime;
                        lastSeekAttemptRef.current = performance.now();
                        seekingStartedAtRef.current = performance.now();
                        return;
                      } catch {
                        // Ignore
                      }
                    }
                    pendingRecoverRef.current = null;
                    if (rec.resumePlay && isPlayingRef.current) {
                      safePlayVideo(vid);
                    }
                  } else if (isPlayingRef.current && vid.paused && !vid.ended && !vid.seeking) {
                    safePlayVideo(vid);
                  }
                }}
                onError={() => {
                  const target = getClipSourceTarget(virtualTimeRef.current);
                  if (target && stallRecoveryAttemptsRef.current < 2) {
                    stallRecoveryAttemptsRef.current += 1;
                    recoverVideoElement(target.sourceTime, isPlayingRef.current, true);
                  }
                }}
                onEnded={() => onPlayStateChangeRef.current(false)}
                style={{
                  ...(cssColorFilter !== 'none' ? { filter: cssColorFilter } : {}),
                  ...(videoRotation === 0
                    ? {}
                    : isQuarterTurn
                    ? {
                        position: 'absolute',
                        left: '50%',
                        top: '50%',
                        width: '100cqh',
                        height: '100cqw',
                        maxWidth: 'none',
                        maxHeight: 'none',
                        transform: `translate(-50%, -50%) rotate(${videoRotation}deg)`,
                      }
                    : {
                        transform: `rotate(${videoRotation}deg)`,
                      }),
                }}
                className="w-full h-full object-cover"
              />
            )}

            {/* Demo Studio Creator Frame when no user video is uploaded */}
            {!playbackVideoUrl && (
              creatorImgError ? (
                <div className="w-full h-full bg-gradient-to-br from-[#141B26] to-[#0B0E14] flex flex-col items-center justify-center p-6 text-center">
                  <Monitor className="w-8 h-8 text-[#64748B] mb-2" />
                  <p className="text-xs text-[#94A3B8]">Pratinjau Studio Siap</p>
                </div>
              ) : (
                <img
                  src={DEMO_BROLL_FRAME}
                  alt="Latar suasana kerja faceless untuk pratinjau motion dan caption"
                  referrerPolicy="no-referrer"
                  onError={() => setCreatorImgError(true)}
                  style={cssColorFilter !== 'none' ? { filter: cssColorFilter } : undefined}
                  className="w-full h-full object-cover"
                />
              )
            )}
          </div>

          {/* Stacked Multi-Layer Uploaded Footage Videos (Layer 0..N above base footage) */}
          {footageMediaAssets &&
            Object.values(footageMediaAssets).map((asset) => (
              <div
                key={`extra-footage-${asset.id}`}
                ref={(el) => {
                  if (el) extraFootageWrapperRefs.current.set(asset.id, el);
                  else extraFootageWrapperRefs.current.delete(asset.id);
                }}
                style={{ opacity: 0, pointerEvents: 'none' }}
                className="absolute overflow-hidden bg-black transition-opacity duration-75"
              >
                <video
                  ref={(el) => {
                    if (el) extraFootageVideoRefs.current.set(asset.id, el);
                    else extraFootageVideoRefs.current.delete(asset.id);
                  }}
                  src={asset.url}
                  playsInline
                  preload="auto"
                  onLoadedData={() => {
                    applyVisualTimingsToDom(virtualTimeRef.current);
                  }}
                  style={cssColorFilter !== 'none' ? { filter: cssColorFilter } : undefined}
                  className="w-full h-full object-cover"
                />
              </div>
            ))}

          {/* Demo B-Roll Cutaway/Overlay when no user video & no attached B-Roll */}
          {!playbackVideoUrl && isBrollCueActive && !attachedBroll && !hasMotionGraphicVisible && (
            <div
              ref={demoBrollRef}
              onDoubleClick={() => {
                if (displayBrollSeg) onDoubleClickBroll?.(displayBrollSeg.segment_id);
              }}
              title="Klik ganda untuk edit B-Roll & mode overlay"
              style={
                isActiveOverlayMode
                  ? {
                      left: `${activeOverlayRect.leftPct}%`,
                      top: `${activeOverlayRect.topPct}%`,
                      width: `${activeOverlayRect.widthPct}%`,
                      height: `${activeOverlayRect.heightPct}%`,
                      opacity: activeOverlayRect.opacity,
                    }
                  : { opacity: 1 }
              }
              className={
                isActiveOverlayMode
                  ? 'absolute z-10 overflow-hidden rounded-xl border border-white/25 bg-[#0B0E14] shadow-2xl cursor-pointer'
                  : 'absolute inset-0 z-0 cursor-pointer'
              }
            >
              {brollImgError ? (
                <div className="w-full h-full bg-gradient-to-br from-[#161F2D] to-[#0B0E14] flex flex-col items-center justify-center p-4 text-center">
                  <Film className="w-7 h-7 text-[#94A3B8] mb-1.5" />
                  <p className="text-xs font-mono text-[#CBD5E1]">
                    {displayBrollSeg?.b_roll.stock_search_query_en}
                  </p>
                </div>
              ) : (
                <img
                  src={DEMO_BROLL_FRAME}
                  alt="Pratinjau cutaway B-Roll studio"
                  referrerPolicy="no-referrer"
                  onError={() => setBrollImgError(true)}
                  style={cssColorFilter !== 'none' ? { filter: cssColorFilter } : undefined}
                  className="w-full h-full object-cover"
                />
              )}
            </div>
          )}

          {/* Attached Custom B-Roll Layer (supports both Fullscreen Cutaway & Floating Overlay PIP) */}
          {hasCustomBrollVisible && attachedBroll && (
            <div
              ref={customBrollLayerRef}
              onDoubleClick={() => {
                if (displayBrollSeg) onDoubleClickBroll?.(displayBrollSeg.segment_id);
              }}
              title="Klik ganda untuk atur overlay & detail B-Roll"
              style={{
                ...(isActiveOverlayMode
                  ? {
                      left: `${activeOverlayRect.leftPct}%`,
                      top: `${activeOverlayRect.topPct}%`,
                      width: `${activeOverlayRect.widthPct}%`,
                      height: `${activeOverlayRect.heightPct}%`,
                      opacity: activeOverlayRect.opacity,
                    }
                  : { opacity: 1 }),
                ...(cssColorFilter !== 'none' ? { filter: cssColorFilter } : {}),
              }}
              className={
                isActiveOverlayMode
                  ? 'absolute z-10 overflow-hidden rounded-xl border border-white/25 shadow-2xl cursor-pointer bg-[#0B0E14]'
                  : 'absolute inset-0 z-0 cursor-pointer'
              }
            >
              {attachedBroll.kind === 'video' ? (
                <video
                  ref={brollVideoRef}
                  src={attachedBroll.url}
                  muted
                  loop
                  playsInline
                  preload="auto"
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={attachedBroll.url}
                  alt={`Klip B-Roll segmen ${displayBrollSeg?.segment_id ?? ''}`}
                  className="w-full h-full object-cover"
                />
              )}
            </div>
          )}

          {/* 60fps Canvas Motion Graphic B-Roll Layer (supports Fullscreen & Floating Overlay Card) */}
          <canvas
            ref={mgCanvasRef}
            onDoubleClick={() => {
              if (displayBrollSeg) onDoubleClickBroll?.(displayBrollSeg.segment_id);
            }}
            title="Klik ganda untuk edit teks & mode overlay B-Roll"
            style={{ opacity: 0, pointerEvents: 'none' }}
            className="absolute inset-0 w-full h-full cursor-pointer"
          />

          {/* Pure GPU opacity-only Glitch Flash Overlay */}
          <div
            ref={glitchOverlayRef}
            style={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-b from-transparent via-[#EA580C]/40 to-[#38BDF8]/30 mix-blend-screen"
          />

          {/* Pure GPU opacity-only CapCut White Flash Transition Overlay */}
          <div
            ref={flashOverlayRef}
            style={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 z-[2] bg-white"
          />

          {/* Measured Scrim for Caption Contrast (placed behind floating B-Roll overlays so overlays stay 100% opaque & vivid) */}
          <div
            className={`pointer-events-none absolute inset-0 z-[1] bg-gradient-to-t ${
              hasMotionGraphicVisible && !isActiveOverlayMode
                ? 'from-black/55 via-transparent to-transparent'
                : 'from-black/75 via-black/20 to-black/30'
            }`}
          />

          {/* Active B-Roll Cutaway Overlay Banner (shown for stock cues & attached files; hidden during Motion Graphic B-Roll) */}
          {(isBrollCueActive || hasCustomBrollVisible) && !hasMotionGraphicVisible && displayBrollSeg && (
            <div
              ref={brollCueBannerRef}
              onDoubleClick={() => onDoubleClickBroll?.(displayBrollSeg.segment_id)}
              title="Klik ganda untuk edit detail & overlay B-Roll"
              className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#0B0E14]/90 border border-white/10 cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#94A3B8]">
                  {attachedBroll
                    ? `B-Roll ${isActiveOverlayMode ? 'Overlay' : 'Terpasang'} · ${attachedBroll.file.name}`
                    : `B-Roll ${isActiveOverlayMode ? 'Overlay' : 'Cutaway'} · Kata Kunci Stok (EN)`}
                </p>
                <p className="text-xs font-mono text-white truncate">
                  {displayBrollSeg.b_roll.stock_search_query_en || 'Klip B-Roll Kustom'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!displayBrollSeg.b_roll.stock_search_query_en) return;
                  navigator.clipboard?.writeText(displayBrollSeg.b_roll.stock_search_query_en).catch(() => {});
                  setCopiedQuery(true);
                  setTimeout(() => setCopiedQuery(false), 1600);
                }}
                className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#E2E8F0] hover:text-white bg-white/10 hover:bg-white/15 rounded transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                {copiedQuery ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
                {copiedQuery ? 'Disalin' : 'Salin'}
              </button>
            </div>
          )}

          {/* Live Dynamic Caption Layer */}
          {displayCaptionSeg && tv.caption && (
            <div
              ref={captionLayerRef}
              className={`pointer-events-none absolute inset-0 z-20 flex justify-center transition-opacity duration-75 ${captionPositionClass}`}
            >
              {renderStyledCaption(displayCaptionSeg)}
            </div>
          )}

          {/* Safe-Zone Guide Overlay (Preview-only, never burned into render export) */}
          {showSafeZone && (
            <div className="pointer-events-none absolute inset-0 z-30">
              {aspectMode === '9:16' ? (
                <>
                  {/* Top danger zone: 13.5% */}
                  <div className="absolute top-0 left-0 right-0 h-[13.5%] bg-red-500/18 border-b border-red-400/50 flex items-center justify-center">
                    <span className="text-[8px] font-mono tracking-wide text-red-200/90 bg-black/55 px-1 rounded">
                      ATAS 13.5%
                    </span>
                  </div>
                  {/* Bottom danger zone: 24.0% */}
                  <div className="absolute bottom-0 left-0 right-0 h-[24%] bg-red-500/18 border-t border-red-400/50 flex items-center justify-center">
                    <span className="text-[8px] font-mono tracking-wide text-red-200/90 bg-black/55 px-1 rounded">
                      BAWAH 24.0%
                    </span>
                  </div>
                  {/* Right danger zone (icons): 16.5% */}
                  <div className="absolute top-[13.5%] bottom-[24%] right-0 w-[16.5%] bg-amber-500/15 border-l border-amber-400/45 flex items-center justify-center">
                    <span className="-rotate-90 text-[8px] font-mono tracking-wide text-amber-200/90 whitespace-nowrap bg-black/55 px-1 rounded">
                      IKON 16.5%
                    </span>
                  </div>
                  {/* Safe text box: top 22.0%, bottom 25.5%, left 8.0%, right 16.5% */}
                  <div className="absolute top-[22%] bottom-[25.5%] left-[8%] right-[16.5%] border border-dashed border-[#34D399]/85 rounded-md">
                    <span className="absolute -top-4 left-0 text-[8px] font-mono font-semibold tracking-wide text-[#6EE7B7] bg-black/75 px-1.5 py-0.5 rounded whitespace-nowrap">
                      SAFE-ZONE TEKS
                    </span>
                  </div>
                </>
              ) : (
                <div className="absolute inset-[8%] border border-dashed border-[#38BDF8]/70 rounded">
                  <span className="absolute -top-4 left-1 text-[9px] font-mono text-[#7DD3FC] bg-black/75 px-1 rounded">
                    Title Safe 16:9
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Direct DOM-updated Timecode Readout */}
          <div
            ref={overlayTimecodeRef}
            className="pointer-events-none absolute bottom-2 left-2 text-[10px] font-mono tabular-nums text-white/85 bg-black/70 px-1.5 py-0.5 rounded"
          >
            00:00.0 / {formatTimecode(totalDuration)}
          </div>
        </div>
      </div>

      {/* Slim Transport Controls Bar */}
      <div
        className={`border-t border-[#1F2735] bg-[#11161F] flex items-center gap-2 shrink-0 ${
          compact ? 'px-2.5 py-1.5' : 'px-3.5 sm:px-5 py-2.5 sm:gap-3'
        }`}
      >
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => handleStepSegment(-1)}
            disabled={!plan || isRendering}
            aria-label="Segmen sebelumnya"
            className="p-1.5 rounded-md text-[#CBD5E1] hover:text-white hover:bg-[#1D2534] disabled:opacity-35 transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (virtualTimeRef.current >= totalDuration - 0.05) {
                onRequestSeek(0);
              }
              onPlayStateChange(!isPlaying);
            }}
            disabled={(!plan && !playbackVideoUrl) || isRendering || isBuildingProxy}
            aria-label={isPlaying ? 'Jeda pratinjau' : 'Putar pratinjau'}
            className="flex items-center justify-center w-7 h-7 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-40 text-white transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>

          <button
            type="button"
            onClick={() => handleStepSegment(1)}
            disabled={!plan || isRendering}
            aria-label="Segmen berikutnya"
            className="p-1.5 rounded-md text-[#CBD5E1] hover:text-white hover:bg-[#1D2534] disabled:opacity-35 transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              onPlayStateChange(false);
              onRequestSeek(0, plan?.segments[0]?.segment_id);
            }}
            disabled={(!plan && !playbackVideoUrl) || isRendering}
            aria-label="Ulang dari awal"
            className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1D2534] disabled:opacity-35 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Uncontrolled Direct-DOM Scrubber (zero React re-renders during playback!) */}
        <div className="flex-1 min-w-0 flex items-center gap-2">
          <input
            ref={scrubberRef}
            type="range"
            min={0}
            max={totalDuration || 1}
            step={0.05}
            defaultValue={0}
            onPointerDown={() => {
              isScrubbingRef.current = true;
            }}
            onPointerUp={() => {
              isScrubbingRef.current = false;
            }}
            onPointerCancel={() => {
              isScrubbingRef.current = false;
            }}
            onBlur={() => {
              isScrubbingRef.current = false;
            }}
            onChange={(e) => {
              const nextT = Number(e.target.value);
              onRequestSeek(nextT);
            }}
            disabled={(!plan && !playbackVideoUrl) || isRendering}
            aria-label="Scrubber waktu video"
            className="w-full min-w-0 accent-[#EA580C] cursor-pointer disabled:opacity-40"
          />
          <span
            ref={barTimecodeRef}
            className="text-[11px] font-mono tabular-nums text-[#94A3B8] shrink-0"
          >
            00:00.0
          </span>
        </div>
      </div>
    </section>
  );
}
