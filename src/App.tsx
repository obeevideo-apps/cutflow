import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, AlertCircle, Film, Sliders, FileCode2, ArrowRight, RotateCcw } from 'lucide-react';
import {
  SAMPLE_BRIEFS,
  type AudioMixConfig,
  type CaptionPosition,
  type ColorFilterConfig,
  type EditingPlan,
  type EditSegment,
} from './types/editor';
import { StudioSidebar, type InputMode } from './components/StudioSidebar';
import { PreviewMonitor, type SeekRequest } from './components/PreviewMonitor';
import { TimelineWorkbench } from './components/TimelineWorkbench';
import { JsonOutputPanel } from './components/JsonOutputPanel';
import {
  recalculateSegmentTimeline,
  serializePureJson,
  validateEditingPlan,
} from './utils/formatters';
import { generateSrtContent, type BRollAsset } from './utils/videoRenderer';
import { createManualEditingPlan } from './utils/manualStarterPlan';
import { playbackBus } from './utils/playbackBus';

type WorkspaceTab = 'studio' | 'timeline' | 'json';

const DRAFT_STORAGE_KEY = 'cutflow_studio_draft_v1';
const PREVIEW_WIDTH_STORAGE_KEY = 'cutflow_timeline_preview_width_v1';
const DEFAULT_PREVIEW_PANE_WIDTH = 420;
const MIN_PREVIEW_PANE_WIDTH = 300;
const MAX_PREVIEW_PANE_WIDTH = 740;

interface StoredDraft {
  plan?: EditingPlan | null;
  selectedStyle?: string;
  transcript?: string;
  visualContext?: string;
  targetDuration?: number;
  directorNotes?: string;
  selectedSegmentId?: number | null;
  audioMix?: AudioMixConfig;
}

interface HistorySnapshot {
  plan: EditingPlan;
  selectedSegmentId: number | null;
}

const DEFAULT_AUDIO_MIX: AudioMixConfig = {
  voiceVolume: 1,
  bgmVolume: 0.28,
  sfxVolume: 0.85,
};

const MAX_HISTORY = 40;

function loadSavedDraft(): StoredDraft {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredDraft;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function App() {
  const initialDraft = useMemo(() => loadSavedDraft(), []);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [inputMode, setInputMode] = useState<InputMode>('video');

  // Video upload state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [proxyFileForAnalysis, setProxyFileForAnalysis] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);

  // Transcript / brief state (restored from draft or first Indonesian sample brief)
  const [transcript, setTranscript] = useState<string>(
    initialDraft.transcript || SAMPLE_BRIEFS[0].transcript
  );
  const [visualContext, setVisualContext] = useState<string>(
    initialDraft.visualContext || SAMPLE_BRIEFS[0].visualContext
  );
  const [targetDuration, setTargetDuration] = useState<number>(
    typeof initialDraft.targetDuration === 'number'
      ? initialDraft.targetDuration
      : SAMPLE_BRIEFS[0].durationSec
  );

  // Editing parameters
  const [selectedStyle, setSelectedStyle] = useState<string>(
    initialDraft.selectedStyle || 'viral_retention'
  );
  const [directorNotes, setDirectorNotes] = useState<string>(initialDraft.directorNotes || '');

  // Analysis & Playback state
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisStatus, setAnalysisStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [plan, setPlan] = useState<EditingPlan | null>(initialDraft.plan ?? null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedSegmentId, setSelectedSegmentId] = useState<number | null>(
    initialDraft.selectedSegmentId ?? initialDraft.plan?.segments?.[0]?.segment_id ?? null
  );
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const seekSeqRef = useRef<number>(0);
  const [brollAssets, setBrollAssets] = useState<Record<number, BRollAsset>>({});
  const brollAssetsRef = useRef<Record<number, BRollAsset>>({});
  brollAssetsRef.current = brollAssets;

  // BGM & Audio Mixer state
  const [bgmFile, setBgmFile] = useState<File | null>(null);
  const [bgmUrl, setBgmUrl] = useState<string | null>(null);
  const [audioMix, setAudioMix] = useState<AudioMixConfig>(() => ({
    voiceVolume: initialDraft.audioMix?.voiceVolume ?? DEFAULT_AUDIO_MIX.voiceVolume,
    bgmVolume: initialDraft.audioMix?.bgmVolume ?? DEFAULT_AUDIO_MIX.bgmVolume,
    sfxVolume: initialDraft.audioMix?.sfxVolume ?? DEFAULT_AUDIO_MIX.sfxVolume,
  }));

  // Undo / Redo history stacks
  const planRef = useRef<EditingPlan | null>(plan);
  planRef.current = plan;
  const selectedSegmentIdRef = useRef<number | null>(selectedSegmentId);
  selectedSegmentIdRef.current = selectedSegmentId;
  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const [historyCounts, setHistoryCounts] = useState<{ undo: number; redo: number }>({
    undo: 0,
    redo: 0,
  });

  // Resizable right-side Preview pane width in Timeline tab
  const splitWorkspaceRef = useRef<HTMLDivElement | null>(null);
  const [previewPaneWidth, setPreviewPaneWidth] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(PREVIEW_WIDTH_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= MIN_PREVIEW_PANE_WIDTH && saved <= MAX_PREVIEW_PANE_WIDTH) {
        return saved;
      }
    } catch {
      // ignore
    }
    return DEFAULT_PREVIEW_PANE_WIDTH;
  });
  const [isResizingPreview, setIsResizingPreview] = useState<boolean>(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREVIEW_WIDTH_STORAGE_KEY, String(Math.round(previewPaneWidth)));
    } catch {
      // ignore
    }
  }, [previewPaneWidth]);

  const clampPreviewWidth = useCallback((candidate: number) => {
    const containerW = splitWorkspaceRef.current?.getBoundingClientRect().width || 1280;
    const dynamicMax = Math.min(MAX_PREVIEW_PANE_WIDTH, Math.max(MIN_PREVIEW_PANE_WIDTH, containerW - 380));
    return Math.round(Math.min(dynamicMax, Math.max(MIN_PREVIEW_PANE_WIDTH, candidate)));
  }, []);

  const handleStartResizePreview = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = previewPaneWidth;
      setIsResizingPreview(true);

      const prevCursor = document.body.style.cursor;
      const prevSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onPointerMove = (moveEvent: PointerEvent) => {
        // Preview is on the right: dragging left widens preview, dragging right narrows it
        const deltaX = startX - moveEvent.clientX;
        setPreviewPaneWidth(clampPreviewWidth(startWidth + deltaX));
      };

      const onPointerUp = () => {
        setIsResizingPreview(false);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevSelect;
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [previewPaneWidth, clampPreviewWidth]
  );

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  }, []);

  const clearHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncHistoryCounts();
  }, [syncHistoryCounts]);

  const commitPlan = useCallback(
    (updater: EditingPlan | ((prev: EditingPlan) => EditingPlan), recordHistory = true) => {
      const current = planRef.current;
      const nextPlan =
        typeof updater === 'function'
          ? current
            ? updater(current)
            : null
          : updater;
      if (!nextPlan) return;

      if (recordHistory && current) {
        const snapshot: HistorySnapshot = {
          plan: JSON.parse(JSON.stringify(current)) as EditingPlan,
          selectedSegmentId: selectedSegmentIdRef.current,
        };
        undoStackRef.current = [...undoStackRef.current.slice(-(MAX_HISTORY - 1)), snapshot];
        redoStackRef.current = [];
        syncHistoryCounts();
      }
      setPlan(nextPlan);
    },
    [syncHistoryCounts]
  );

  // Persist editing plan and brief draft locally so page reloads never lose progress
  useEffect(() => {
    try {
      const payload: StoredDraft = {
        plan,
        selectedStyle,
        transcript,
        visualContext,
        targetDuration,
        directorNotes,
        selectedSegmentId,
        audioMix: {
          voiceVolume: audioMix.voiceVolume,
          bgmVolume: audioMix.bgmVolume,
          sfxVolume: audioMix.sfxVolume,
        },
      };
      window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [plan, selectedStyle, transcript, visualContext, targetDuration, directorNotes, selectedSegmentId, audioMix]);

  // Manage Object URL lifecycle cleanly
  useEffect(() => {
    if (!videoFile) {
      setVideoUrl(null);
      setVideoDuration(null);
      return;
    }
    const url = URL.createObjectURL(videoFile);
    setVideoUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [videoFile]);

  // Manage BGM Object URL lifecycle cleanly
  useEffect(() => {
    if (!bgmFile) {
      setBgmUrl(null);
      return;
    }
    const url = URL.createObjectURL(bgmFile);
    setBgmUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [bgmFile]);

  // Revoke any attached B-Roll URLs on unmount
  useEffect(() => {
    return () => {
      Object.values(brollAssetsRef.current).forEach((asset) => {
        URL.revokeObjectURL(asset.url);
      });
    };
  }, []);

  const activeSegment: EditSegment | null = useMemo(() => {
    if (!plan || plan.segments.length === 0) return null;
    if (selectedSegmentId !== null) {
      const matched = plan.segments.find((s) => s.segment_id === selectedSegmentId);
      if (matched) return matched;
    }
    return plan.segments[0];
  }, [plan, selectedSegmentId]);

  const handleProxyFileReady = useCallback((file: File | null) => {
    setProxyFileForAnalysis(file);
  }, []);

  const handleRequestSeek = useCallback((time: number, segmentId?: number) => {
    seekSeqRef.current += 1;
    setSeekRequest({ time, seq: seekSeqRef.current });
    if (typeof segmentId === 'number') {
      setSelectedSegmentId(segmentId);
    }
  }, []);

  const handleLoadSampleBrief = (briefId: string) => {
    const brief = SAMPLE_BRIEFS.find((b) => b.id === briefId);
    if (!brief) return;
    setInputMode('transcript');
    setTranscript(brief.transcript);
    setVisualContext(brief.visualContext);
    setTargetDuration(brief.durationSec);
    setSelectedStyle(brief.recommendedStyle);
    setErrorMsg(null);
  };

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Gagal membaca potongan file video di perangkat Anda.'));
      reader.readAsDataURL(blob);
    });

  const extractApiErrorMessage = (data: Record<string, unknown>, fallback: string): string => {
    const raw = data?.error;
    if (typeof raw === 'string' && raw.trim()) return raw;
    if (raw && typeof raw === 'object') {
      const errObj = raw as { message?: unknown; code?: unknown; error?: unknown };
      if (typeof errObj.message === 'string' && errObj.message.trim()) return errObj.message;
      if (errObj.error && typeof errObj.error === 'object') {
        const nested = (errObj.error as { message?: unknown }).message;
        if (typeof nested === 'string' && nested.trim()) return nested;
      }
      try {
        return JSON.stringify(raw);
      } catch {
        return fallback;
      }
    }
    if (typeof data?.message === 'string' && data.message.trim()) return data.message;
    return fallback;
  };

  const fetchApiJson = async (
    url: string,
    payload: Record<string, unknown>,
    stepLabel: string,
    maxRetries = 2
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> => {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }

      const response = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const text = await response.text();
      try {
        const data = JSON.parse(text) as Record<string, unknown>;
        return { ok: response.ok, status: response.status, data };
      } catch {
        const isHtml = /^\s*</.test(text);
        if (response.status === 413) {
          throw new Error('Ukuran payload melebihi batas server (413). Gunakan video maksimal 150 MB.');
        }
        // Retry automatically if reverse proxy returned a transient HTML wake-up page (HTTP 200) or 502/503
        if ((response.status === 200 || response.status === 502 || response.status === 503) && attempt < maxRetries) {
          lastError = new Error(
            isHtml
              ? `Preview server sedang memuat ulang saat ${stepLabel} (HTTP ${response.status}). Muat ulang halaman lalu coba lagi.`
              : `Respons server tidak valid saat ${stepLabel} (HTTP ${response.status}). Silakan coba lagi.`
          );
          continue;
        }
        if (response.status === 504 || response.status === 502 || response.status === 503) {
          throw new Error(
            `Server sedang sibuk atau waktu pemrosesan habis (${response.status}). Coba ulangi atau kompres video ke 360p Ringan terlebih dahulu.`
          );
        }
        throw (
          lastError ||
          new Error(
            isHtml
              ? `Koneksi sesi preview terputus saat ${stepLabel} (menerima halaman HTML HTTP ${response.status}). Muat ulang tab Preview lalu coba lagi.`
              : `Server mengembalikan respons tak terduga saat ${stepLabel} (HTTP ${response.status}). Silakan coba lagi.`
          )
        );
      }
    }

    throw lastError || new Error(`Gagal menghubungi server saat ${stepLabel}.`);
  };

  const uploadVideoToGeminiResumable = async (
    file: File
  ): Promise<{ fileName: string; fileUri: string; mimeType: string }> => {
    const maxBytes = 150 * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new Error('Ukuran file melebihi batas maksimum 150 MB.');
    }

    const startUploadSession = async () => {
      setAnalysisStatus('Menyiapkan sesi unggahan video...');
      const initRes = await fetchApiJson(
        '/api/gemini-upload-init',
        {
          file_name: file.name,
          mime_type: file.type || 'video/mp4',
          total_size: file.size,
        },
        'inisialisasi unggahan'
      );
      if (!initRes.ok || typeof initRes.data.uploadToken !== 'string') {
        throw new Error(extractApiErrorMessage(initRes.data, 'Gagal memulai unggahan video.'));
      }
      return {
        uploadToken: initRes.data.uploadToken,
        uploadUrl: typeof initRes.data.uploadUrl === 'string' ? initRes.data.uploadUrl : '',
        chunkGranularity: Number(initRes.data.chunkGranularity) || 8 * 1024 * 1024,
      };
    };

    const session = await startUploadSession();
    let finalFileName = '';
    let finalFileUri = '';
    let finalMimeType = file.type || 'video/mp4';
    let finalState = 'PROCESSING';

    const EIGHT_MIB = 8 * 1024 * 1024;
    const directChunkSize = session.chunkGranularity >= EIGHT_MIB ? session.chunkGranularity : EIGHT_MIB;
    let usedDirectUpload = false;

    if (session.uploadUrl) {
      let directHttpError: string | null = null;
      try {
        let offset = 0;

        while (offset < file.size) {
          const end = Math.min(file.size, offset + directChunkSize);
          const isFinal = end >= file.size;
          const slice = file.slice(offset, end);

          const directRes = await fetch(session.uploadUrl, {
            method: 'POST',
            headers: {
              'X-Goog-Upload-Offset': String(offset),
              'X-Goog-Upload-Command': isFinal ? 'upload, finalize' : 'upload',
            },
            body: slice,
          });

          if (!directRes.ok) {
            const errText = await directRes.text().catch(() => '');
            directHttpError = errText || `Unggahan ke Gemini ditolak (${directRes.status}).`;
            throw new Error(directHttpError);
          }

          offset = end;
          const pct = Math.round((offset / file.size) * 100);
          setAnalysisStatus(`Mengunggah video ${pct}%...`);

          if (isFinal) {
            const bodyData = (await directRes.json().catch(() => null)) as {
              file?: { name?: string; uri?: string; mimeType?: string; state?: string };
            } | null;

            if (bodyData?.file?.name && bodyData?.file?.uri) {
              finalFileName = bodyData.file.name;
              finalFileUri = bodyData.file.uri;
              finalMimeType = bodyData.file.mimeType || finalMimeType;
              finalState = bodyData.file.state || 'PROCESSING';
            } else {
              setAnalysisStatus('Menyelesaikan sesi unggahan video...');
              const resolveRes = await fetchApiJson(
                '/api/gemini-upload-chunk',
                {
                  upload_token: session.uploadToken,
                  offset: file.size,
                  is_final: true,
                  resolve_only: true,
                },
                'finalisasi unggahan video'
              );
              if (!resolveRes.ok) {
                throw new Error(
                  extractApiErrorMessage(resolveRes.data, 'Gagal memfinalisasi unggahan video.')
                );
              }
              finalFileName = String(resolveRes.data.fileName || '');
              finalFileUri = String(resolveRes.data.fileUri || '');
              finalMimeType = String(resolveRes.data.mimeType || finalMimeType);
              finalState = String(resolveRes.data.state || 'PROCESSING');
            }
          }
        }

        usedDirectUpload = true;
      } catch (err) {
        if (directHttpError) {
          throw err;
        }
        console.warn('Direct 8 MiB resumable upload failed:', err);
      }
    }

    if (!usedDirectUpload) {
      // Single-chunk proxy fallback is only valid when the entire file fits in 1 final chunk (<= 3 MB)
      // because Google Gemini File API requires 8 MiB (8388608 bytes) granularity for non-final chunks.
      if (file.size > 3 * 1024 * 1024) {
        throw new Error(
          'Browser gagal mengunggah langsung potongan 8 MiB ke server Gemini (periksa pemblokir iklan/ekstensi browser, atau kompres video ke 360p Ringan terlebih dahulu).'
        );
      }
      const fallbackSession = await startUploadSession();
      const chunkBase64 = await blobToBase64(file);
      const chunkRes = await fetchApiJson(
        '/api/gemini-upload-chunk',
        {
          upload_token: fallbackSession.uploadToken,
          offset: 0,
          is_final: true,
          chunk_base64: chunkBase64,
        },
        'mengunggah video'
      );
      if (!chunkRes.ok) {
        throw new Error(extractApiErrorMessage(chunkRes.data, 'Gagal mengunggah video.'));
      }
      setAnalysisStatus('Mengunggah video 100%...');
      finalFileName = String(chunkRes.data.fileName || '');
      finalFileUri = String(chunkRes.data.fileUri || '');
      finalMimeType = String(chunkRes.data.mimeType || finalMimeType);
      finalState = String(chunkRes.data.state || 'PROCESSING');
    }

    if (!finalFileName || !finalFileUri) {
      throw new Error('Referensi file tidak diterima setelah unggahan selesai.');
    }

    // Poll stateless Gemini file readiness so Vercel serverless never wastes execution time waiting
    const deadline = Date.now() + 120_000;
    while (finalState !== 'ACTIVE') {
      if (finalState === 'FAILED') {
        throw new Error('Pemrosesan video di server Gemini gagal. Coba kompres video ke 360p/540p.');
      }
      if (Date.now() > deadline) {
        throw new Error('Waktu tunggu pemrosesan video habis. Coba gunakan video yang lebih ringkas.');
      }
      setAnalysisStatus('Memproses video & audio di server Gemini...');
      await new Promise((r) => setTimeout(r, 2000));
      const statusRes = await fetchApiJson(
        '/api/gemini-file-status',
        { file_name: finalFileName },
        'memeriksa status pemrosesan video',
        2
      );
      if (!statusRes.ok) {
        throw new Error(
          extractApiErrorMessage(statusRes.data, 'Gagal memeriksa status pemrosesan video.')
        );
      }
      finalState = String(statusRes.data.state || 'PROCESSING');
      if (typeof statusRes.data.uri === 'string' && statusRes.data.uri) {
        finalFileUri = statusRes.data.uri;
      }
    }

    return {
      fileName: finalFileName,
      fileUri: finalFileUri,
      mimeType: finalMimeType,
    };
  };

  const handleAnalyze = async (modeOverride?: InputMode) => {
    const activeMode = modeOverride ?? inputMode;
    setErrorMsg(null);
    setIsAnalyzing(true);
    setIsPlaying(false);
    setAnalysisStatus('Memulai analisis...');

    try {
      let result: { ok: boolean; status: number; data: Record<string, unknown> };

      if (activeMode === 'video' && videoFile) {
        const fileToAnalyze = proxyFileForAnalysis || videoFile;
        const uploaded = await uploadVideoToGeminiResumable(fileToAnalyze);
        setAnalysisStatus('Menyusun rencana editing, caption & B-Roll dengan AI...');
        result = await fetchApiJson(
          '/api/analyze-video',
          {
            file_uri: uploaded.fileUri,
            file_name: uploaded.fileName,
            mime_type: uploaded.mimeType,
            selected_style: selectedStyle,
            duration_sec: videoDuration ?? undefined,
            director_notes: directorNotes.trim(),
          },
          'analisis video AI',
          1
        );
      } else {
        setAnalysisStatus('Menganalisis transkrip & konteks visual...');
        result = await fetchApiJson(
          '/api/analyze-video',
          {
            transcript,
            visual_context: visualContext,
            duration_sec: targetDuration,
            selected_style: selectedStyle,
            director_notes: directorNotes.trim(),
          },
          'analisis transkrip AI',
          1
        );
      }

      if (!result.ok || !result.data.plan) {
        throw new Error(extractApiErrorMessage(result.data, 'Gagal menganalisis video.'));
      }

      const nextPlan = result.data.plan as EditingPlan;
      clearHistory();
      setPlan(nextPlan);
      const firstId = nextPlan.segments[0]?.segment_id ?? null;
      setSelectedSegmentId(firstId);
      handleRequestSeek(0, firstId ?? undefined);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Terjadi kesalahan jaringan saat menghubungi server.';
      setErrorMsg(message);
    } finally {
      setIsAnalyzing(false);
      setAnalysisStatus('');
    }
  };

  const handleCreateManualTimeline = () => {
    const dur =
      inputMode === 'video' && videoDuration && videoDuration > 0
        ? videoDuration
        : targetDuration || 18;
    const manualPlan = createManualEditingPlan(dur, selectedStyle);
    setErrorMsg(null);
    clearHistory();
    setPlan(manualPlan);
    const firstId = manualPlan.segments[0]?.segment_id ?? null;
    setSelectedSegmentId(firstId);
    handleRequestSeek(0, firstId ?? undefined);
  };

  const handleUpdateSegment = (
    segmentId: number,
    updater: (seg: EditSegment) => EditSegment
  ) => {
    commitPlan((prev) => ({
      ...prev,
      segments: prev.segments.map((seg) =>
        seg.segment_id === segmentId ? updater(seg) : seg
      ),
    }));
  };

  const remapBrollAssetsByOldIds = (oldIdsInNewOrder: Array<number | null>) => {
    setBrollAssets((prev) => {
      const next: Record<number, BRollAsset> = {};
      const keptOldIds = new Set<number>();
      oldIdsInNewOrder.forEach((oldId, idx) => {
        if (oldId !== null && prev[oldId]) {
          next[idx + 1] = prev[oldId];
          keptOldIds.add(oldId);
        }
      });
      Object.entries(prev).forEach(([idStr, asset]) => {
        if (!keptOldIds.has(Number(idStr))) {
          URL.revokeObjectURL(asset.url);
        }
      });
      return next;
    });
  };

  const handleChangeSegmentDuration = (segmentId: number, nextDuration: number) => {
    commitPlan((prev) => {
      const updated = prev.segments.map((seg) =>
        seg.segment_id === segmentId ? { ...seg, duration: nextDuration } : seg
      );
      const { segments, totalDuration } = recalculateSegmentTimeline(updated);
      return {
        ...prev,
        total_duration_sec: totalDuration,
        segments,
      };
    });
  };

  const handleInsertSegmentAfter = (segmentId: number) => {
    if (!plan) return;
    const idx = plan.segments.findIndex((s) => s.segment_id === segmentId);
    if (idx < 0) return;

    const newSeg: EditSegment = {
      segment_id: 0,
      start_time: 0,
      end_time: 3,
      duration: 3,
      transcript_excerpt: 'Segmen tambahan — sunting teks ucapan dan caption di Inspektor.',
      intonation_mood: 'transisi',
      transition: 'none',
      playback_rate: 1,
      caption: {
        text: 'POIN BARU INI',
        highlight_word: 'BARU',
        animation: 'pop_scale',
        position: plan.segments[idx].caption.position,
        box_style: plan.segments[idx].caption.box_style ?? 'none',
        font_scale: plan.segments[idx].caption.font_scale ?? 1,
      },
      camera_motion: {
        type: 'zoom_in',
        intensity: 0.6,
        trigger_reason: 'Segmen sisipan manual.',
      },
      b_roll: {
        needed: false,
        stock_search_query_en: '',
        visual_note: 'Kamera pembicara utama.',
        motion_graphic: {
          template: 'none',
          kicker: '',
          title: '',
          highlight_text: '',
          metric_value: '',
          metric_label: '',
          chart_direction: 'up',
          compare_left: '',
          compare_right: '',
        },
      },
      sfx: {
        type: 'whoosh',
        sync_point: 'start',
        volume_db: -8,
      },
    };

    const rawNext = [
      ...plan.segments.slice(0, idx + 1),
      newSeg,
      ...plan.segments.slice(idx + 1),
    ];
    const oldIdsInNewOrder: Array<number | null> = [
      ...plan.segments.slice(0, idx + 1).map((s) => s.segment_id),
      null,
      ...plan.segments.slice(idx + 1).map((s) => s.segment_id),
    ];
    const { segments, totalDuration } = recalculateSegmentTimeline(rawNext);
    remapBrollAssetsByOldIds(oldIdsInNewOrder);
    commitPlan({ ...plan, total_duration_sec: totalDuration, segments });
    const inserted = segments[idx + 1];
    if (inserted) {
      setSelectedSegmentId(inserted.segment_id);
      handleRequestSeek(inserted.start_time + 0.01, inserted.segment_id);
    }
  };

  const handleDuplicateSegment = (segmentId: number) => {
    if (!plan) return;
    const idx = plan.segments.findIndex((s) => s.segment_id === segmentId);
    if (idx < 0) return;

    const source = plan.segments[idx];
    const copySeg: EditSegment = JSON.parse(JSON.stringify(source)) as EditSegment;
    const rawNext = [
      ...plan.segments.slice(0, idx + 1),
      copySeg,
      ...plan.segments.slice(idx + 1),
    ];
    const oldIdsInNewOrder: Array<number | null> = [
      ...plan.segments.slice(0, idx + 1).map((s) => s.segment_id),
      null,
      ...plan.segments.slice(idx + 1).map((s) => s.segment_id),
    ];
    const { segments, totalDuration } = recalculateSegmentTimeline(rawNext);
    remapBrollAssetsByOldIds(oldIdsInNewOrder);
    commitPlan({ ...plan, total_duration_sec: totalDuration, segments });
    const duplicated = segments[idx + 1];
    if (duplicated) {
      setSelectedSegmentId(duplicated.segment_id);
      handleRequestSeek(duplicated.start_time + 0.01, duplicated.segment_id);
    }
  };

  const handleDeleteSegment = (segmentId: number) => {
    if (!plan || plan.segments.length <= 1) return;
    const idx = plan.segments.findIndex((s) => s.segment_id === segmentId);
    if (idx < 0) return;

    const remaining = plan.segments.filter((s) => s.segment_id !== segmentId);
    const oldIdsInNewOrder = remaining.map((s) => s.segment_id);
    const { segments, totalDuration } = recalculateSegmentTimeline(remaining);
    remapBrollAssetsByOldIds(oldIdsInNewOrder);
    commitPlan({ ...plan, total_duration_sec: totalDuration, segments });
    const nextFocus = segments[Math.min(idx, segments.length - 1)];
    if (nextFocus) {
      setSelectedSegmentId(nextFocus.segment_id);
      handleRequestSeek(nextFocus.start_time + 0.01, nextFocus.segment_id);
    }
  };

  const handleSplitAtPlayhead = useCallback(() => {
    const currentPlan = planRef.current;
    if (!currentPlan || currentPlan.segments.length === 0) return;

    const cursorTime = playbackBus.getTime();
    let idx = currentPlan.segments.findIndex(
      (s) => cursorTime >= s.start_time && cursorTime < s.end_time
    );
    if (idx < 0) {
      const selId = selectedSegmentIdRef.current;
      idx = selId
        ? currentPlan.segments.findIndex((s) => s.segment_id === selId)
        : 0;
    }
    if (idx < 0) idx = 0;

    const targetSeg = currentPlan.segments[idx];
    if (!targetSeg) return;

    if (targetSeg.duration < 1.0) {
      setErrorMsg('Durasi segmen minimal 1.0 detik agar bisa dipotong (Split).');
      return;
    }

    const rawOffset = cursorTime - targetSeg.start_time;
    // If playhead sits right on segment start/end edge, split cleanly in the middle
    const splitOffset =
      rawOffset >= 0.25 && rawOffset <= targetSeg.duration - 0.25
        ? Math.min(targetSeg.duration - 0.5, Math.max(0.5, rawOffset))
        : targetSeg.duration / 2;

    const durA = Number(splitOffset.toFixed(2));
    const durB = Number((targetSeg.duration - durA).toFixed(2));

    const words = targetSeg.caption.text.trim().split(/\s+/).filter(Boolean);
    const midWord = Math.ceil(words.length / 2);
    const captionA = words.length >= 2 ? words.slice(0, midWord).join(' ') : targetSeg.caption.text;
    const captionB = words.length >= 2 ? words.slice(midWord).join(' ') : targetSeg.caption.text;

    const segA: EditSegment = {
      ...(JSON.parse(JSON.stringify(targetSeg)) as EditSegment),
      duration: durA,
      caption: {
        ...targetSeg.caption,
        text: captionA,
      },
    };
    const segB: EditSegment = {
      ...(JSON.parse(JSON.stringify(targetSeg)) as EditSegment),
      duration: durB,
      caption: {
        ...targetSeg.caption,
        text: captionB,
      },
      sfx: {
        ...targetSeg.sfx,
        type: 'none',
      },
    };

    const rawNext = [
      ...currentPlan.segments.slice(0, idx),
      segA,
      segB,
      ...currentPlan.segments.slice(idx + 1),
    ];
    const oldIdsInNewOrder: Array<number | null> = [
      ...currentPlan.segments.slice(0, idx + 1).map((s) => s.segment_id),
      null,
      ...currentPlan.segments.slice(idx + 1).map((s) => s.segment_id),
    ];

    const { segments, totalDuration } = recalculateSegmentTimeline(rawNext);
    remapBrollAssetsByOldIds(oldIdsInNewOrder);
    commitPlan({ ...currentPlan, total_duration_sec: totalDuration, segments });

    const createdSecond = segments[idx + 1];
    if (createdSecond) {
      setSelectedSegmentId(createdSecond.segment_id);
      handleRequestSeek(createdSecond.start_time + 0.01, createdSecond.segment_id);
    }
  }, [commitPlan, handleRequestSeek]);

  const handleUndo = useCallback(() => {
    const current = planRef.current;
    if (!current || undoStackRef.current.length === 0) return;

    const prevSnapshot = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [
      ...redoStackRef.current.slice(-(MAX_HISTORY - 1)),
      {
        plan: JSON.parse(JSON.stringify(current)) as EditingPlan,
        selectedSegmentId: selectedSegmentIdRef.current,
      },
    ];
    syncHistoryCounts();
    setPlan(prevSnapshot.plan);
    setSelectedSegmentId(prevSnapshot.selectedSegmentId);
  }, [syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    const current = planRef.current;
    if (!current || redoStackRef.current.length === 0) return;

    const nextSnapshot = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [
      ...undoStackRef.current.slice(-(MAX_HISTORY - 1)),
      {
        plan: JSON.parse(JSON.stringify(current)) as EditingPlan,
        selectedSegmentId: selectedSegmentIdRef.current,
      },
    ];
    syncHistoryCounts();
    setPlan(nextSnapshot.plan);
    setSelectedSegmentId(nextSnapshot.selectedSegmentId);
  }, [syncHistoryCounts]);

  const handleUpdateColorFilter = useCallback(
    (nextFilter: ColorFilterConfig) => {
      commitPlan((prev) => ({
        ...prev,
        color_filter: nextFilter,
      }));
    },
    [commitPlan]
  );

  const handleSelectBgm = useCallback((file: File | null) => {
    setBgmFile(file);
    setAudioMix((prev) => ({
      ...prev,
      bgmName: file ? file.name : undefined,
    }));
  }, []);

  const handleApplyCaptionPositionToAll = (position: CaptionPosition) => {
    commitPlan((prev) => ({
      ...prev,
      segments: prev.segments.map((seg) => ({
        ...seg,
        caption: { ...seg.caption, position },
      })),
    }));
  };

  const handleResetDraft = () => {
    setIsPlaying(false);
    Object.values(brollAssetsRef.current).forEach((asset) => {
      URL.revokeObjectURL(asset.url);
    });
    setBrollAssets({});
    setBgmFile(null);
    clearHistory();
    setPlan(null);
    setSelectedSegmentId(null);
    setErrorMsg(null);
    setActiveTab('studio');
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // Studio keyboard shortcuts: Space (Play/Pause), ArrowLeft/Right (Step), Ctrl/Cmd+Z/Y (Undo/Redo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.code === 'Space' && tag !== 'BUTTON' && activeTab !== 'json' && (plan || videoUrl)) {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && plan && plan.segments.length > 0) {
        e.preventDefault();
        const dir = e.key === 'ArrowLeft' ? -1 : 1;
        const currIdx = selectedSegmentId
          ? plan.segments.findIndex((s) => s.segment_id === selectedSegmentId)
          : 0;
        const nextIdx = Math.max(0, Math.min(plan.segments.length - 1, currIdx + dir));
        const nextSeg = plan.segments[nextIdx];
        if (nextSeg) {
          handleRequestSeek(nextSeg.start_time + 0.01, nextSeg.segment_id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, plan, videoUrl, selectedSegmentId, handleRequestSeek, handleUndo, handleRedo]);

  const handleAttachBroll = (segmentId: number, file: File | null) => {
    setBrollAssets((prev) => {
      const next = { ...prev };
      if (next[segmentId]) {
        URL.revokeObjectURL(next[segmentId].url);
        delete next[segmentId];
      }
      if (file) {
        const kind = file.type.startsWith('image/') ? 'image' : 'video';
        next[segmentId] = {
          file,
          url: URL.createObjectURL(file),
          kind,
        };
      }
      return next;
    });
  };

  const handleDownloadJson = () => {
    if (!plan) return;
    const pureJson = serializePureJson(plan, false);
    const blob = new Blob([pureJson], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cutflow-${plan.selected_style || 'plan'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadSrt = () => {
    if (!plan) return;
    const srtContent = generateSrtContent(plan);
    const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cutflow-${plan.selected_style || 'captions'}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const validation = useMemo(() => (plan ? validateEditingPlan(plan) : null), [plan]);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden flex flex-col bg-[#0B0E14] text-[#F1F5F9]">
      {/* Strict 3-Zone Top Bar Contract (wraps nav cleanly on narrow mobile screens) */}
      <header className="w-full px-3.5 sm:px-5 border-b border-[#1F2735] bg-[#0B0E14] flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 sm:gap-x-8 shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('studio');
          }}
          className="h-12 sm:h-14 flex items-center font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          CutFlow Studio
        </a>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav className="order-3 sm:order-none w-full sm:w-auto border-t border-[#1F2735] sm:border-t-0 grid grid-cols-3 sm:flex items-center sm:gap-6 text-xs sm:text-sm font-medium">
          {(
            [
              { id: 'studio', label: 'Studio' },
              { id: 'timeline', label: 'Timeline' },
              { id: 'json', label: 'Output JSON' },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-2.5 sm:py-4 text-center border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-[#EA580C] text-white'
                    : 'border-transparent text-[#94A3B8] hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="shrink-0 flex items-center">
          {plan ? (
            <button
              type="button"
              onClick={handleDownloadJson}
              className="flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor JSON
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (inputMode === 'video' && videoFile) {
                  handleAnalyze('video');
                } else {
                  setInputMode('transcript');
                  handleAnalyze('transcript');
                }
              }}
              disabled={isAnalyzing}
              className="flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Analisis Cepat
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 w-full min-w-0">
        <StudioSidebar
          inputMode={inputMode}
          onInputModeChange={setInputMode}
          videoFile={videoFile}
          videoDuration={videoDuration}
          onSelectVideo={(file) => {
            setVideoFile(file);
            setErrorMsg(null);
            setIsPlaying(false);
            handleRequestSeek(0);
          }}
          transcript={transcript}
          onTranscriptChange={setTranscript}
          visualContext={visualContext}
          onVisualContextChange={setVisualContext}
          targetDuration={targetDuration}
          onTargetDurationChange={setTargetDuration}
          selectedStyle={selectedStyle}
          onSelectedStyleChange={setSelectedStyle}
          directorNotes={directorNotes}
          onDirectorNotesChange={setDirectorNotes}
          isAnalyzing={isAnalyzing}
          analysisStatus={analysisStatus}
          onAnalyze={() => handleAnalyze()}
          onLoadSampleBrief={handleLoadSampleBrief}
          hasPlan={Boolean(plan)}
          hiddenInWorkspace={Boolean(plan && activeTab === 'timeline')}
        />

        {/* Right Main Viewport */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto">
          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="mx-3.5 sm:mx-5 mt-4 px-3.5 sm:px-4 py-3 rounded-lg border border-[#7F1D1D] bg-[#450A0A]/60 flex items-start gap-2.5 text-xs text-[#FECACA]"
            >
              <AlertCircle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-white">Analisis Gagal</p>
                <p className="mt-0.5 leading-relaxed break-words">{errorMsg}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateManualTimeline}
                    className="px-3 py-1.5 rounded-md border border-[#F59E0B]/50 bg-[#1C1608] hover:bg-[#2B220B] text-xs font-medium text-[#FDE047] transition-colors cursor-pointer"
                  >
                    Susun Timeline Manual (Tanpa AI)
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-[#FCA5A5] hover:text-white text-xs font-medium cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {/* Loading Skeleton State */}
          {isAnalyzing && (
            <div className="p-4 sm:p-6 space-y-5">
              <div className="rounded-lg border border-[#1F2735] bg-[#11161F] p-4 sm:p-5">
                <p className="text-sm font-semibold text-white">
                  {analysisStatus || 'Menganalisis ucapan, intonasi, jeda, dan konteks visual...'}
                </p>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Menyusun segmentasi 2–4 detik, caption &le;4 kata, gerakan kamera, kata kunci B-Roll Inggris, dan penanda SFX sesuai gaya{' '}
                  <span className="font-mono text-[#E2E8F0]">{selectedStyle}</span>.
                </p>
                <div className="mt-5 space-y-3">
                  <div className="h-40 rounded-md bg-[#161C27] animate-pulse" />
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                    <div className="h-12 rounded-md bg-[#161C27] animate-pulse" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Empty State Before First Analysis */}
          {!isAnalyzing && !plan && (
            <div className="flex-1 flex flex-col">
              <PreviewMonitor
                videoUrl={videoUrl}
                videoFileSize={videoFile?.size ?? null}
                bgmUrl={bgmUrl}
                audioMix={audioMix}
                plan={null}
                isPlaying={isPlaying}
                seekRequest={seekRequest}
                onPlayStateChange={setIsPlaying}
                onVideoDurationDetected={(dur) => setVideoDuration(dur)}
                activeSegment={null}
                onActiveSegmentChange={() => {}}
                onRequestSeek={handleRequestSeek}
                brollAssets={brollAssets}
                onDownloadSrt={handleDownloadSrt}
                onProxyFileReady={handleProxyFileReady}
              />

              <div className="p-4 sm:p-6 max-w-4xl">
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Ubah video mentah menjadi rencana editing JSON murni
                </h1>
                <p className="text-sm text-[#94A3B8] mt-2 leading-relaxed max-w-2xl">
                  Unggah rekaman mentah atau gunakan mode Transkrip &amp; Brief di panel kiri, pilih parameter{' '}
                  <span className="font-mono text-[#E2E8F0]">selected_style</span>, lalu jalankan analisis otomatis.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
                  <div className="p-4 rounded-lg border border-[#1F2735] bg-[#11161F]">
                    <Film className="w-4 h-4 text-[#EA580C] mb-2.5" />
                    <h2 className="text-sm font-semibold text-white">Potongan 2–4 Detik &amp; Motion</h2>
                    <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                      Segmentasi rapat dengan variasi zoom_in, zoom_out, shake, glitch, dan static pada titik emosi.
                    </p>
                  </div>
                  <div className="p-4 rounded-lg border border-[#1F2735] bg-[#11161F]">
                    <Sliders className="w-4 h-4 text-[#EA580C] mb-2.5" />
                    <h2 className="text-sm font-semibold text-white">Caption &le;4 Kata &amp; B-Roll EN</h2>
                    <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                      Ekstraksi kata kunci berdampak tinggi, kueri video stok berbahasa Inggris, serta sinkronisasi SFX.
                    </p>
                  </div>
                  <div className="p-4 rounded-lg border border-[#1F2735] bg-[#11161F]">
                    <FileCode2 className="w-4 h-4 text-[#EA580C] mb-2.5" />
                    <h2 className="text-sm font-semibold text-white">Siap Pakai JSON Murni</h2>
                    <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                      Format JSON bersih tanpa teks pengantar, siap disalin ke pipeline rendering atau NLE otomatis.
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setInputMode('transcript');
                      handleAnalyze('transcript');
                    }}
                    className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    Coba Analisis Contoh Video
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateManualTimeline}
                    className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 rounded-lg border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer"
                  >
                    Susun Timeline Manual (Tanpa AI)
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Populated Workspace Views */}
          {!isAnalyzing && plan && (
            <>
              {/* Clean Summary Strip (Zero-Pill Unboxed Metadata) */}
              <div className="px-3.5 sm:px-5 py-3 border-b border-[#1F2735] bg-[#0E131B] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-[#CBD5E1] leading-snug line-clamp-1">
                    {plan.video_summary}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#94A3B8] mt-1 font-mono tabular-nums">
                    <span className="text-[#EA580C]">{plan.selected_style}</span>
                    <span aria-hidden="true">·</span>
                    <span>{plan.style_profile.font_style}</span>
                    <span aria-hidden="true">·</span>
                    <span>{validation?.totalSegments} segmen</span>
                    <span aria-hidden="true">·</span>
                    <span>rata-rata {validation?.avgDuration}s</span>
                    <span aria-hidden="true">·</span>
                    <span>{validation?.brollCount} B-Roll</span>
                    <span aria-hidden="true">·</span>
                    <span>{validation?.sfxCount} SFX</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleResetDraft}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#94A3B8] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset Draf
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab(activeTab === 'json' ? 'studio' : 'json')}
                    className="text-xs font-medium text-[#EA580C] hover:text-[#F97316] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {activeTab === 'json' ? 'Kembali ke Studio' : 'Lihat JSON Murni'}
                  </button>
                </div>
              </div>

              {(activeTab === 'studio' || activeTab === 'timeline') && (
                <div
                  ref={splitWorkspaceRef}
                  className={
                    activeTab === 'timeline'
                      ? 'flex flex-col lg:flex-row lg:items-stretch flex-1 min-w-0'
                      : 'flex flex-col flex-1 min-w-0'
                  }
                >
                  {/* Timeline + Inspector (Left on Desktop Timeline tab, Below Preview on Mobile) */}
                  <div
                    className={
                      activeTab === 'timeline'
                        ? 'order-2 lg:order-1 flex-1 min-w-0 flex flex-col'
                        : 'order-2 flex-1 min-w-0 flex flex-col'
                    }
                  >
                    <TimelineWorkbench
                      plan={plan}
                      selectedSegmentId={selectedSegmentId}
                      onSelectSegment={(id, seekTime) => {
                        setSelectedSegmentId(id);
                        if (typeof seekTime === 'number') {
                          handleRequestSeek(seekTime, id);
                        }
                      }}
                      onUpdateSegment={handleUpdateSegment}
                      onChangeSegmentDuration={handleChangeSegmentDuration}
                      onInsertSegmentAfter={handleInsertSegmentAfter}
                      onDuplicateSegment={handleDuplicateSegment}
                      onDeleteSegment={handleDeleteSegment}
                      onSplitAtPlayhead={handleSplitAtPlayhead}
                      canUndo={historyCounts.undo > 0}
                      canRedo={historyCounts.redo > 0}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
                      onApplyCaptionPositionToAll={handleApplyCaptionPositionToAll}
                      brollAssets={brollAssets}
                      onAttachBroll={handleAttachBroll}
                      bgmName={bgmFile?.name ?? null}
                      onSelectBgm={handleSelectBgm}
                      audioMix={audioMix}
                      onAudioMixChange={setAudioMix}
                      onUpdateColorFilter={handleUpdateColorFilter}
                    />
                  </div>

                  {/* Interactive Drag Handle (Desktop Timeline tab only) */}
                  {activeTab === 'timeline' && (
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Geser untuk mengatur lebar panel pratinjau"
                      aria-valuemin={MIN_PREVIEW_PANE_WIDTH}
                      aria-valuemax={MAX_PREVIEW_PANE_WIDTH}
                      aria-valuenow={previewPaneWidth}
                      tabIndex={0}
                      title="Geser kiri/kanan untuk ubah ukuran pratinjau (klik ganda untuk reset)"
                      onPointerDown={handleStartResizePreview}
                      onDoubleClick={() => setPreviewPaneWidth(DEFAULT_PREVIEW_PANE_WIDTH)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowLeft') {
                          e.preventDefault();
                          setPreviewPaneWidth((w) => clampPreviewWidth(w + 24));
                        } else if (e.key === 'ArrowRight') {
                          e.preventDefault();
                          setPreviewPaneWidth((w) => clampPreviewWidth(w - 24));
                        }
                      }}
                      className="hidden lg:block lg:order-2 w-2.5 shrink-0 cursor-col-resize group relative bg-[#0B0E14] select-none focus:outline-none"
                    >
                      <div
                        className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-px transition-colors ${
                          isResizingPreview
                            ? 'bg-[#EA580C]'
                            : 'bg-[#1F2735] group-hover:bg-[#EA580C]/80 group-focus-visible:bg-[#EA580C]'
                        }`}
                      />
                      <div
                        className={`sticky top-1/2 -translate-y-1/2 mx-auto w-1 h-10 rounded-full transition-colors ${
                          isResizingPreview
                            ? 'bg-[#EA580C]'
                            : 'bg-[#334155] group-hover:bg-[#EA580C]'
                        }`}
                      />
                    </div>
                  )}

                  {/* Preview Monitor (Right on Desktop Timeline tab, Top on Studio & Mobile) */}
                  <div
                    style={
                      activeTab === 'timeline'
                        ? ({ '--preview-pane-w': `${previewPaneWidth}px` } as React.CSSProperties)
                        : undefined
                    }
                    className={
                      activeTab === 'timeline'
                        ? 'order-1 lg:order-3 w-full lg:w-[var(--preview-pane-w)] shrink-0 lg:sticky lg:top-0 lg:self-start bg-[#0B0E14] min-w-0'
                        : 'order-1 min-w-0'
                    }
                  >
                    <PreviewMonitor
                      videoUrl={videoUrl}
                      videoFileSize={videoFile?.size ?? null}
                      bgmUrl={bgmUrl}
                      audioMix={audioMix}
                      plan={plan}
                      isPlaying={isPlaying}
                      seekRequest={seekRequest}
                      onPlayStateChange={setIsPlaying}
                      onVideoDurationDetected={(dur) => setVideoDuration(dur)}
                      activeSegment={activeSegment}
                      onActiveSegmentChange={setSelectedSegmentId}
                      onRequestSeek={handleRequestSeek}
                      brollAssets={brollAssets}
                      onDownloadSrt={handleDownloadSrt}
                      onProxyFileReady={handleProxyFileReady}
                      compact={activeTab === 'timeline'}
                    />
                  </div>
                </div>
              )}

              {activeTab === 'json' && (
                <JsonOutputPanel
                  plan={plan}
                  onDownloadJson={handleDownloadJson}
                  onDownloadSrt={handleDownloadSrt}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
