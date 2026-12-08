import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, AlertCircle, Film, Sliders, FileCode2, ArrowRight } from 'lucide-react';
import {
  SAMPLE_BRIEFS,
  type EditingPlan,
  type EditSegment,
} from './types/editor';
import { StudioSidebar, type InputMode } from './components/StudioSidebar';
import { PreviewMonitor, type SeekRequest } from './components/PreviewMonitor';
import { TimelineWorkbench } from './components/TimelineWorkbench';
import { JsonOutputPanel } from './components/JsonOutputPanel';
import { serializePureJson, validateEditingPlan } from './utils/formatters';
import { generateSrtContent, type BRollAsset } from './utils/videoRenderer';
import { createManualEditingPlan } from './utils/manualStarterPlan';

type WorkspaceTab = 'studio' | 'timeline' | 'json';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('studio');
  const [inputMode, setInputMode] = useState<InputMode>('video');

  // Video upload state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [proxyFileForAnalysis, setProxyFileForAnalysis] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);

  // Transcript / brief state (pre-populated with first Indonesian sample brief for instant testing)
  const [transcript, setTranscript] = useState<string>(SAMPLE_BRIEFS[0].transcript);
  const [visualContext, setVisualContext] = useState<string>(SAMPLE_BRIEFS[0].visualContext);
  const [targetDuration, setTargetDuration] = useState<number>(SAMPLE_BRIEFS[0].durationSec);

  // Editing parameters
  const [selectedStyle, setSelectedStyle] = useState<string>('viral_retention');
  const [directorNotes, setDirectorNotes] = useState<string>('');

  // Analysis & Playback state
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisStatus, setAnalysisStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [plan, setPlan] = useState<EditingPlan | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedSegmentId, setSelectedSegmentId] = useState<number | null>(null);
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const seekSeqRef = useRef<number>(0);
  const [brollAssets, setBrollAssets] = useState<Record<number, BRollAsset>>({});
  const brollAssetsRef = useRef<Record<number, BRollAsset>>({});
  brollAssetsRef.current = brollAssets;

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
    // 2 MiB exact multiple of 256 KiB (required by Google Resumable Upload) -> ~2.67 MB JSON (< 4.5 MB Vercel limit)
    const CHUNK_SIZE = 2 * 1024 * 1024;
    const maxBytes = 150 * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new Error('Ukuran file melebihi batas maksimum 150 MB.');
    }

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
      throw new Error(String(initRes.data.error || 'Gagal memulai unggahan video.'));
    }

    const uploadToken = initRes.data.uploadToken;
    let offset = 0;
    let finalFileName = '';
    let finalFileUri = '';
    let finalMimeType = file.type || 'video/mp4';
    let finalState = 'PROCESSING';

    while (offset < file.size) {
      const end = Math.min(file.size, offset + CHUNK_SIZE);
      const isFinal = end >= file.size;
      const slice = file.slice(offset, end);
      const chunkBase64 = await blobToBase64(slice);

      const chunkRes = await fetchApiJson(
        '/api/gemini-upload-chunk',
        {
          upload_token: uploadToken,
          offset,
          is_final: isFinal,
          chunk_base64: chunkBase64,
        },
        'mengunggah potongan video'
      );
      if (!chunkRes.ok) {
        throw new Error(String(chunkRes.data.error || 'Gagal mengunggah potongan video.'));
      }

      offset = end;
      const pct = Math.round((offset / file.size) * 100);
      setAnalysisStatus(`Mengunggah video ${pct}%...`);

      if (isFinal) {
        finalFileName = String(chunkRes.data.fileName || '');
        finalFileUri = String(chunkRes.data.fileUri || '');
        finalMimeType = String(chunkRes.data.mimeType || finalMimeType);
        finalState = String(chunkRes.data.state || 'PROCESSING');
      }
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
        throw new Error(String(statusRes.data.error || 'Gagal memeriksa status pemrosesan video.'));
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
        throw new Error(String(result.data.error || 'Gagal menganalisis video.'));
      }

      const nextPlan = result.data.plan as EditingPlan;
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
    setPlan(manualPlan);
    const firstId = manualPlan.segments[0]?.segment_id ?? null;
    setSelectedSegmentId(firstId);
    handleRequestSeek(0, firstId ?? undefined);
  };

  const handleUpdateSegment = (
    segmentId: number,
    updater: (seg: EditSegment) => EditSegment
  ) => {
    setPlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        segments: prev.segments.map((seg) =>
          seg.segment_id === segmentId ? updater(seg) : seg
        ),
      };
    });
  };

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
    <div className="min-h-screen flex flex-col bg-[#0B0E14] text-[#F1F5F9]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 px-5 border-b border-[#1F2735] bg-[#0B0E14] flex items-center justify-between gap-8 shrink-0">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('studio');
          }}
          className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          CutFlow Studio
        </a>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium">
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
                className={`py-4 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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
        <div className="shrink-0">
          {plan ? (
            <button
              type="button"
              onClick={handleDownloadJson}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-45 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Analisis Cepat
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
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
        />

        {/* Right Main Viewport */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto">
          {/* Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="mx-5 mt-4 px-4 py-3 rounded-lg border border-[#7F1D1D] bg-[#450A0A]/60 flex items-start gap-2.5 text-xs text-[#FECACA]"
            >
              <AlertCircle className="w-4 h-4 text-[#F87171] shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-semibold text-white">Analisis Gagal</p>
                <p className="mt-0.5 leading-relaxed">{errorMsg}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCreateManualTimeline}
                    className="px-3 py-1.5 rounded-md border border-[#F59E0B]/50 bg-[#1C1608] hover:bg-[#2B220B] text-xs font-medium text-[#FDE047] transition-colors cursor-pointer whitespace-nowrap"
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
            <div className="p-6 space-y-5">
              <div className="rounded-lg border border-[#1F2735] bg-[#11161F] p-5">
                <p className="text-sm font-semibold text-white">
                  {analysisStatus || 'Menganalisis ucapan, intonasi, jeda, dan konteks visual...'}
                </p>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Menyusun segmentasi 2–4 detik, caption &le;4 kata, gerakan kamera, kata kunci B-Roll Inggris, dan penanda SFX sesuai gaya{' '}
                  <span className="font-mono text-[#E2E8F0]">{selectedStyle}</span>.
                </p>
                <div className="mt-5 space-y-3">
                  <div className="h-40 rounded-md bg-[#161C27] animate-pulse" />
                  <div className="grid grid-cols-4 gap-2">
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

              <div className="p-6 max-w-4xl">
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
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Coba Analisis Contoh Video
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateManualTimeline}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer whitespace-nowrap"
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
              <div className="px-5 py-3 border-b border-[#1F2735] bg-[#0E131B] flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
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

                <button
                  type="button"
                  onClick={() => setActiveTab(activeTab === 'json' ? 'studio' : 'json')}
                  className="text-xs font-medium text-[#EA580C] hover:text-[#F97316] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {activeTab === 'json' ? 'Kembali ke Studio' : 'Lihat JSON Murni'}
                </button>
              </div>

              {activeTab === 'studio' && (
                <>
                  <PreviewMonitor
                    videoUrl={videoUrl}
                    videoFileSize={videoFile?.size ?? null}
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
                  />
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
                    brollAssets={brollAssets}
                    onAttachBroll={handleAttachBroll}
                  />
                </>
              )}

              {activeTab === 'timeline' && (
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
                  brollAssets={brollAssets}
                  onAttachBroll={handleAttachBroll}
                />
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
