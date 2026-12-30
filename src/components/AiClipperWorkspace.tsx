import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Scissors,
  X,
  Upload,
  Sparkles,
  Loader2,
  CheckSquare,
  Square,
  Film,
  FileText,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  Clock,
  Flame,
  Link2,
  Youtube,
} from 'lucide-react';
import {
  cuesFromExtractedSegments,
  formatCuesAsTimestampedText,
  formatSecShort,
  getCuesTotalDurationSec,
  parseSrtOrVtt,
  type ClipperTranscriptCue,
  type ViralClipCandidate,
} from '../utils/clipperSrt';
import { buildEditingPlanFromViralClip } from '../utils/clipperToPlanAdapter';
import { extractCompactSpeechAudio } from '../utils/audioExtractor';
import { clipperSourceKey, saveClipperSourceVideo } from '../utils/mediaStorage';
import {
  createLibraryProject,
  type LocalProjectMeta,
} from '../utils/projectLibrary';
import { STYLE_PRESETS } from '../types/editor';

interface AiClipperWorkspaceProps {
  open: boolean;
  onClose: () => void;
  onClipsCreated: (projects: LocalProjectMeta[], openProjectId?: string) => void;
}

type InputMode = 'srt' | 'video' | 'url';

function isYoutubeUrlClient(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'youtube.com' ||
      host === 'www.youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtu.be' ||
      host === 'music.youtube.com'
    );
  } catch {
    return false;
  }
}

interface DurationPreset {
  id: string;
  label: string;
  minSec: number;
  maxSec: number;
}

const DURATION_PRESETS: DurationPreset[] = [
  { id: '30-45', label: '30–45 dtk', minSec: 30, maxSec: 45 },
  { id: '30-60', label: '30–60 dtk', minSec: 30, maxSec: 60 },
  { id: '45-75', label: '45–75 dtk', minSec: 45, maxSec: 75 },
];

const CROP_PRESETS: Array<{ label: string; value: number }> = [
  { label: 'Kiri', value: 20 },
  { label: 'Tengah', value: 50 },
  { label: 'Kanan', value: 80 },
];

const SAMPLE_SRT = `1
00:00:00,000 --> 00:00:04,200
Banyak orang mengira bisnis gagal karena produknya kurang bagus.

2
00:00:04,300 --> 00:00:08,800
Padahal hampir delapan puluh persen masalahnya ada di arus kas yang bocor.

3
00:00:09,000 --> 00:00:13,500
Mereka fokus bakar uang untuk iklan sebelum unit ekonominya benar-benar sehat.

4
00:00:13,600 --> 00:00:18,400
Coba mulai cek margin bersih per transaksi minggu ini juga.

5
00:00:18,600 --> 00:00:23,500
Kalau margin naik dua puluh persen saja, ruang napas bisnis langsung terasa jauh berbeda.

6
00:00:23,800 --> 00:00:28,900
Jadi jangan buru-buru scale up sebelum fondasi kas kamu benar-benar tahan banting.

7
00:00:29,200 --> 00:00:34,000
Nah rahasia kedua yang jarang dibahas adalah retensi pelanggan lama.

8
00:00:34,100 --> 00:00:38,800
Biaya mendapatkan pembeli baru bisa lima kali lebih mahal dibanding merawat pelanggan setia.`;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file audio.'));
    reader.readAsDataURL(blob);
  });
}

async function uploadMediaResumableForClipper(
  file: File,
  onStatus: (msg: string) => void
): Promise<{ fileUri: string; fileName: string; mimeType: string }> {
  const maxBytes = 150 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('Ukuran file melebihi batas maksimum 150 MB.');
  }

  onStatus('Menyiapkan unggahan audio/video...');
  const mimeType =
    (file.type || 'audio/wav').split(';')[0].trim().toLowerCase() || 'audio/wav';
  const initRes = await fetch('/api/gemini-upload-init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      file_name: file.name || 'clipper_audio.wav',
      mime_type: mimeType,
      total_size: file.size,
    }),
  });
  const initData = (await initRes.json().catch(() => ({}))) as Record<string, unknown>;
  const uploadToken = String(initData.uploadToken || initData.upload_token || '');
  if (!initRes.ok || !uploadToken) {
    throw new Error(String(initData.error || 'Gagal memulai unggahan media.'));
  }

  const chunkSize = 4 * 1024 * 1024;
  let offset = 0;
  let fileUri = '';
  let fileName = '';
  let resolvedMimeType = mimeType;
  let lastState = 'PROCESSING';

  while (offset < file.size) {
    const end = Math.min(file.size, offset + chunkSize);
    const chunk = file.slice(offset, end);
    const isFinal = end >= file.size;
    const pct = Math.min(99, Math.round((end / Math.max(1, file.size)) * 100));
    onStatus(`Mengunggah audio (${pct}%)...`);

    const binRes = await fetch('/api/gemini-upload-binary', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'x-upload-token': uploadToken,
        'x-upload-offset': String(offset),
        'x-upload-final': isFinal ? 'true' : 'false',
      },
      body: chunk,
    });
    const binData = (await binRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!binRes.ok) {
      throw new Error(String(binData.error || 'Gagal mengunggah potongan media.'));
    }
    if (isFinal) {
      fileUri = String(binData.fileUri || binData.file_uri || '');
      fileName = String(binData.fileName || binData.file_name || '');
      resolvedMimeType = String(binData.mimeType || mimeType);
      lastState = String(binData.state || 'PROCESSING').toUpperCase();
    }
    offset = end;
  }

  if (!fileUri || !fileName) {
    throw new Error('Server tidak mengembalikan referensi file setelah unggahan selesai.');
  }

  // Wait briefly while Gemini activates the uploaded file
  for (let i = 0; i < 18 && lastState !== 'ACTIVE'; i++) {
    if (lastState === 'FAILED') {
      throw new Error('Pemrosesan file audio/video di server gagal.');
    }
    onStatus('Memproses file audio di server...');
    await new Promise((r) => setTimeout(r, 1500));
    const statusRes = await fetch('/api/gemini-file-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_name: fileName }),
    });
    const statusData = (await statusRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (statusRes.ok) {
      lastState = String(statusData.state || 'PROCESSING').toUpperCase();
      if (statusData.uri) fileUri = String(statusData.uri);
      if (statusData.mimeType) resolvedMimeType = String(statusData.mimeType);
    }
  }

  return { fileUri, fileName, mimeType: resolvedMimeType };
}

function readVideoDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.muted = true;
    const done = (val: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(val) && val > 0 ? val : 0);
    };
    vid.onloadedmetadata = () => done(vid.duration);
    vid.onerror = () => done(0);
    vid.src = url;
  });
}

function formatScoreBadgeClass(score: number): string {
  if (score >= 85) return 'text-[#34D399] bg-[#064E3B]/50 border-[#059669]/50';
  if (score >= 70) return 'text-[#FBBF24] bg-[#78350F]/40 border-[#D97706]/50';
  return 'text-[#CBD5E1] bg-[#1E293B] border-[#334155]';
}

function getStyleLabel(styleId: string): string {
  return STYLE_PRESETS.find((p) => p.id === styleId)?.label || styleId;
}

export function AiClipperWorkspace({
  open,
  onClose,
  onClipsCreated,
}: AiClipperWorkspaceProps) {
  const [inputMode, setInputMode] = useState<InputMode>('srt');
  const [rawSrtText, setRawSrtText] = useState('');
  const [cues, setCues] = useState<ClipperTranscriptCue[]>([]);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [sourceId, setSourceId] = useState<string>('');
  const [sourceSaved, setSourceSaved] = useState(false);

  const [targetCount, setTargetCount] = useState<number>(5);
  const [durationPresetId, setDurationPresetId] = useState<string>('30-60');
  const [nicheHint, setNicheHint] = useState('');

  const [sourceUrl, setSourceUrl] = useState('');
  const [urlPreferredLang, setUrlPreferredLang] = useState<'auto' | 'id' | 'en'>('auto');
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [urlSourceTitle, setUrlSourceTitle] = useState('');
  const [urlSourceInfo, setUrlSourceInfo] = useState('');

  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStatus, setTranscribeStatus] = useState('');
  const [isDetecting, setIsDetecting] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [candidates, setCandidates] = useState<ViralClipCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [cropById, setCropById] = useState<Record<string, number>>({});
  const [titleById, setTitleById] = useState<Record<string, string>>({});

  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!videoFile) {
      setVideoPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(videoFile);
    setVideoPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [videoFile]);

  // Parse SRT/VTT live whenever user edits/pastes text
  const parsedSrtCues = useMemo(() => parseSrtOrVtt(rawSrtText), [rawSrtText]);
  const activeCues = cues.length > 0 && rawSrtText.trim() === '' ? cues : parsedSrtCues.length > 0 ? parsedSrtCues : cues;
  const totalCueDurationSec = useMemo(
    () => Math.max(videoDurationSec, getCuesTotalDurationSec(activeCues)),
    [videoDurationSec, activeCues]
  );

  if (!open) return null;

  const trimmedUrl = sourceUrl.trim();
  const detectedYoutubeUrl = isYoutubeUrlClient(trimmedUrl);

  const handleClose = () => {
    if (isDetecting || isTranscribing || isSending || isFetchingUrl) return;
    onClose();
  };

  const handleFetchYoutubeSubtitles = async () => {
    if (!trimmedUrl) {
      setErrorMsg('Tempel link YouTube terlebih dahulu.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setUrlSourceTitle('');
    setUrlSourceInfo('');
    setIsFetchingUrl(true);

    try {
      const res = await fetch('/api/clipper/youtube-transcript', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmedUrl,
          preferred_lang: urlPreferredLang,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        title?: string;
        durationSec?: number;
        languageCode?: string;
        isAutoGenerated?: boolean;
        cues?: ClipperTranscriptCue[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mengambil subtitle dari link YouTube.');
      }

      const fetchedCues = Array.isArray(data.cues) ? data.cues : [];
      if (fetchedCues.length === 0) {
        throw new Error('Subtitle YouTube kosong atau tidak tersedia.');
      }

      setCues(fetchedCues);
      setRawSrtText('');
      if (typeof data.durationSec === 'number' && data.durationSec > 0) {
        setVideoDurationSec(data.durationSec);
      }
      const title = String(data.title || 'Video YouTube').trim();
      const langLabel = String(data.languageCode || 'id').toUpperCase();
      const autoLabel = data.isAutoGenerated ? 'otomatis' : 'manual';
      setUrlSourceTitle(title);
      setUrlSourceInfo(
        `${fetchedCues.length} baris · ${langLabel} (${autoLabel}) · ${formatSecShort(
          data.durationSec || getCuesTotalDurationSec(fetchedCues)
        )}`
      );
      setNoticeMsg(
        `Subtitle YouTube "${title}" berhasil dimuat. Langsung klik "Deteksi Klip Viral" untuk mencari momen terbaik.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengambil subtitle YouTube.');
    } finally {
      setIsFetchingUrl(false);
    }
  };

  const handleFetchDirectVideoUrl = async () => {
    if (!trimmedUrl) {
      setErrorMsg('Tempel URL file video (.mp4 / .webm / .mov) terlebih dahulu.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setUrlSourceTitle('');
    setUrlSourceInfo('');
    setIsFetchingUrl(true);

    try {
      const res = await fetch('/api/clipper/fetch-video-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmedUrl }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'Gagal memuat video dari URL tersebut.');
      }

      const contentType = (res.headers.get('content-type') || 'video/mp4').split(';')[0].trim();
      const disposition = res.headers.get('content-disposition') || '';
      const nameMatch = disposition.match(/filename="([^"]+)"/i);
      const fileName = nameMatch?.[1] || 'video-url.mp4';

      const blob = await res.blob();
      const file = new File([blob], fileName, { type: contentType || 'video/mp4' });

      setVideoFile(file);
      setSourceSaved(false);
      const nextSourceId = `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      setSourceId(nextSourceId);

      const dur = await readVideoDuration(file);
      setVideoDurationSec(dur);

      const saved = await saveClipperSourceVideo(nextSourceId, file);
      setSourceSaved(saved);
      setUrlSourceTitle(fileName);
      setUrlSourceInfo(
        `${(file.size / (1024 * 1024)).toFixed(1)} MB${dur > 0 ? ` · ${formatSecShort(dur)}` : ''}${
          saved ? ' · tersimpan 1× lokal' : ''
        }`
      );
      setNoticeMsg(
        `Video "${fileName}" berhasil dimuat dari URL! Klik "Transkrip Audio via AI" jika belum punya subtitle.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat video dari URL.');
    } finally {
      setIsFetchingUrl(false);
    }
  };

  const handleSrtFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const text = await file.text();
      setRawSrtText(text);
      const parsed = parseSrtOrVtt(text);
      setCues(parsed);
      if (parsed.length === 0) {
        setErrorMsg('Format file subtitle tidak dikenali. Pastikan berformat .srt atau .vtt.');
      } else {
        setNoticeMsg(`${parsed.length} baris subtitle dimuat (${formatSecShort(getCuesTotalDurationSec(parsed))}).`);
      }
    } catch {
      setErrorMsg('Gagal membaca file subtitle.');
    }
  };

  const handleVideoFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setNoticeMsg(null);
    setVideoFile(file);
    setSourceSaved(false);
    const nextSourceId = `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    setSourceId(nextSourceId);

    const dur = await readVideoDuration(file);
    setVideoDurationSec(dur);

    const saved = await saveClipperSourceVideo(nextSourceId, file);
    setSourceSaved(saved);
    if (saved) {
      setNoticeMsg(
        `Video sumber siap (${file.name}${dur > 0 ? ` · ${formatSecShort(dur)}` : ''}) dan disimpan 1× di perangkat.`
      );
    } else {
      setNoticeMsg(`Video sumber dimuat (${file.name}). Penyimpanan lokal perangkat penuh — tetap bisa dipakai selama sesi ini.`);
    }
  };

  const handleTranscribeVideo = async () => {
    if (!videoFile) {
      setErrorMsg('Pilih file video panjang terlebih dahulu.');
      return;
    }
    setErrorMsg(null);
    setNoticeMsg(null);
    setIsTranscribing(true);
    setTranscribeStatus('Mengekstrak jalur audio ringkas...');

    try {
      const speechAudio = await extractCompactSpeechAudio(videoFile);
      let body: Record<string, unknown>;

      if (speechAudio && speechAudio.canInline) {
        setTranscribeStatus('Menyiapkan audio untuk transkripsi...');
        const audioBase64 = await blobToBase64(speechAudio.file);
        setTranscribeStatus('Mentranskrip ucapan ber-timestamp...');
        body = {
          audio_base64: audioBase64,
          mime_type: speechAudio.mimeType,
          duration_sec: videoDurationSec || speechAudio.durationSec || undefined,
        };
      } else {
        const mediaToUpload = speechAudio?.file || videoFile;
        const uploaded = await uploadMediaResumableForClipper(mediaToUpload, setTranscribeStatus);
        setTranscribeStatus('Mentranskrip ucapan ber-timestamp...');
        body = {
          file_uri: uploaded.fileUri,
          file_name: uploaded.fileName,
          mime_type: uploaded.mimeType,
          duration_sec: videoDurationSec || speechAudio?.durationSec || undefined,
        };
      }

      const res = await fetch('/api/extract-captions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(String(data.error || 'Gagal mentranskrip audio video.'));
      }

      const rawSegs = Array.isArray(data.segments) ? data.segments : [];
      const extracted = cuesFromExtractedSegments(
        rawSegs as Array<{
          start_time: number;
          end_time: number;
          transcript_excerpt?: string;
          caption_text?: string;
        }>
      );
      if (extracted.length === 0) {
        throw new Error('Tidak ditemukan ucapan yang jelas pada audio video.');
      }
      setCues(extracted);
      setRawSrtText('');
      setNoticeMsg(
        `Transkrip AI selesai: ${extracted.length} segmen ucapan terdeteksi. Sekarang klik "Deteksi Klip Viral".`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mentranskrip video.');
    } finally {
      setIsTranscribing(false);
      setTranscribeStatus('');
    }
  };

  const handleDetectViralClips = async () => {
    if (activeCues.length === 0) {
      setErrorMsg('Tempel/unggah file SRT/VTT atau transkrip video terlebih dahulu.');
      return;
    }

    const preset = DURATION_PRESETS.find((p) => p.id === durationPresetId) || DURATION_PRESETS[1];
    setErrorMsg(null);
    setNoticeMsg(null);
    setIsDetecting(true);

    try {
      const cuesText = formatCuesAsTimestampedText(activeCues);
      const res = await fetch('/api/detect-viral-clips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cues_text: cuesText,
          target_count: targetCount,
          min_sec: preset.minSec,
          max_sec: preset.maxSec,
          total_duration_sec: totalCueDurationSec,
          niche_hint: nicheHint.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        clips?: ViralClipCandidate[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal mendeteksi momen viral dari transkrip.');
      }

      const found = Array.isArray(data.clips) ? data.clips : [];
      if (found.length === 0) {
        setCandidates([]);
        setSelectedIds(new Set());
        setErrorMsg('Tidak ada kandidat klip yang memenuhi syarat. Coba ubah rentang durasi.');
        return;
      }

      setCandidates(found);
      setSelectedIds(new Set(found.slice(0, Math.min(3, found.length)).map((c) => c.id)));
      const initialCrops: Record<string, number> = {};
      const initialTitles: Record<string, string> = {};
      found.forEach((c) => {
        initialCrops[c.id] = 50;
        initialTitles[c.id] = c.title;
      });
      setCropById(initialCrops);
      setTitleById(initialTitles);
      setNoticeMsg(`${found.length} kandidat klip ditemukan, diurutkan dari skor viral tertinggi.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghubungi server deteksi klip.');
    } finally {
      setIsDetecting(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = () => {
    if (selectedIds.size === candidates.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(candidates.map((c) => c.id)));
    }
  };

  const handleCreateClips = (targetList: ViralClipCandidate[], openFirst = false) => {
    if (targetList.length === 0) return;
    setErrorMsg(null);
    setIsSending(true);
    try {
      const sharedKey = videoFile && sourceSaved && sourceId ? clipperSourceKey(sourceId) : undefined;
      let latestProjects: LocalProjectMeta[] = [];
      let firstCreatedId = '';

      for (const candidate of targetList) {
        const finalTitle = (titleById[candidate.id] || candidate.title || 'Klip Viral').trim();
        const cropX = cropById[candidate.id] ?? 50;
        const { plan, transcript, targetDuration } = buildEditingPlanFromViralClip({
          candidate: { ...candidate, title: finalTitle },
          cues: activeCues,
          sourceDurationSec: totalCueDurationSec,
          cropX,
          sourceVideoName: videoFile?.name,
        });

        const created = createLibraryProject(finalTitle, {
          plan,
          aspectMode: '9:16',
          selectedStyle: plan.selected_style,
          transcript,
          targetDuration,
          sourceVideoName: videoFile?.name || '',
          sharedVideoKey: sharedKey,
          activeTab: 'timeline',
        });

        if (!firstCreatedId) firstCreatedId = created.meta.id;
        latestProjects = created.projects;
      }

      onClipsCreated(latestProjects, openFirst ? firstCreatedId : undefined);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat draf proyek dari klip.');
    } finally {
      setIsSending(false);
    }
  };

  const selectedCandidates = candidates.filter((c) => selectedIds.has(c.id));

  return (
    <div className="fixed inset-0 z-50 bg-[#05070B]/90 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-full sm:h-[92vh] sm:max-w-6xl bg-[#0B0E14] sm:border border-[#1F2735] sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#1F2735] bg-[#11161F] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#EA580C]/15 border border-[#EA580C]/40 flex items-center justify-center shrink-0">
              <Scissors className="w-4 h-4 text-[#F97316]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                AI Clipper <span className="text-xs font-medium text-[#94A3B8]">· 16:9 → 9:16</span>
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                Potong video panjang menjadi draf klip vertikal tanpa menduplikasi file video sumber.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup AI Clipper"
            className="p-2 rounded-lg text-[#94A3B8] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Left Panel: Input & Controls */}
          <div className="w-full lg:w-[390px] xl:w-[420px] border-b lg:border-b-0 lg:border-r border-[#1F2735] bg-[#0E131B] p-4 sm:p-5 flex flex-col gap-4 lg:overflow-y-auto shrink-0">
            {/* Mode Switcher */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#11161F] border border-[#1F2735]">
              <button
                type="button"
                onClick={() => setInputMode('srt')}
                className={`inline-flex items-center justify-center gap-1 py-2 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === 'srt'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                SRT / VTT
              </button>
              <button
                type="button"
                onClick={() => setInputMode('video')}
                className={`inline-flex items-center justify-center gap-1 py-2 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === 'video'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Film className="w-3.5 h-3.5 shrink-0" />
                Video
              </button>
              <button
                type="button"
                onClick={() => setInputMode('url')}
                className={`inline-flex items-center justify-center gap-1 py-2 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === 'url'
                    ? 'bg-[#EA580C] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Link2 className="w-3.5 h-3.5 shrink-0" />
                Tempel URL
              </button>
            </div>

            {inputMode === 'srt' ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#E2E8F0]">
                    Subtitle / Transkrip Ber-timestamp
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRawSrtText(SAMPLE_SRT);
                        setCues(parseSrtOrVtt(SAMPLE_SRT));
                        setErrorMsg(null);
                      }}
                      className="text-[11px] font-medium text-[#F97316] hover:text-[#FDBA74] cursor-pointer"
                    >
                      Contoh
                    </button>
                    <button
                      type="button"
                      onClick={() => srtInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#2B3548] bg-[#141B27] hover:border-[#475569] text-[11px] font-medium text-[#E2E8F0] cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      Unggah .srt/.vtt
                    </button>
                  </div>
                </div>
                <input
                  ref={srtInputRef}
                  type="file"
                  accept=".srt,.vtt,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    void handleSrtFileSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <textarea
                  value={rawSrtText}
                  onChange={(e) => {
                    setRawSrtText(e.target.value);
                    if (cues.length > 0) setCues([]);
                  }}
                  placeholder={`Tempel isi file .srt atau .vtt di sini...\n\n1\n00:00:00,000 --> 00:00:04,000\nContoh kalimat pembuka...`}
                  className="w-full h-40 rounded-lg border border-[#1F2735] bg-[#11161F] focus:border-[#EA580C] outline-none p-3 text-xs text-[#E2E8F0] placeholder-[#64748B] font-mono leading-relaxed resize-none"
                />
                <div className="flex items-center justify-between text-[11px] text-[#94A3B8] tabular-nums">
                  <span>{activeCues.length} baris cue terdeteksi</span>
                  <span>Durasi: {formatSecShort(totalCueDurationSec)}</span>
                </div>
              </div>
            ) : inputMode === 'video' ? (
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-dashed border-[#2B3548] bg-[#11161F] p-4 flex flex-col items-center text-center gap-2.5">
                  <Film className="w-6 h-6 text-[#F97316]" />
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {videoFile ? videoFile.name : 'Pilih Video Podcast / Webinar'}
                    </p>
                    <p className="text-[11px] text-[#94A3B8] mt-0.5">
                      {videoFile
                        ? `${(videoFile.size / (1024 * 1024)).toFixed(1)} MB${
                            videoDurationSec > 0 ? ` · ${formatSecShort(videoDurationSec)}` : ''
                          }${sourceSaved ? ' · tersimpan 1× lokal' : ''}`
                        : 'MP4, MOV, atau WebM — file disimpan 1× lalu dibagi ke semua klip'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2B3548] bg-[#182030] hover:border-[#475569] text-xs font-medium text-white cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {videoFile ? 'Ganti Video' : 'Pilih Video'}
                    </button>
                    {videoFile && (
                      <button
                        type="button"
                        disabled={isTranscribing}
                        onClick={() => void handleTranscribeVideo()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
                      >
                        {isTranscribing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {isTranscribing ? 'Memproses...' : 'Transkrip Audio via AI'}
                      </button>
                    )}
                  </div>
                </div>
                {transcribeStatus && (
                  <p className="text-[11px] text-[#FDBA74] flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                    {transcribeStatus}
                  </p>
                )}
                {activeCues.length > 0 && (
                  <div className="rounded-lg border border-[#1E293B] bg-[#11161F] px-3 py-2 text-[11px] text-[#86EFAC] flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {activeCues.length} segmen transkrip siap dianalisis ({formatSecShort(totalCueDurationSec)}).
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-[#1F2735] bg-[#11161F] p-3.5 flex flex-col gap-3">
                  <div>
                    <label className="text-xs font-semibold text-[#E2E8F0] block mb-1.5">
                      Link YouTube atau Video Langsung (.mp4 / .webm)
                    </label>
                    <input
                      type="url"
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://youtube.com/watch?v=... atau https://.../video.mp4"
                      className="w-full rounded-lg border border-[#2B3548] bg-[#0B0E14] focus:border-[#EA580C] outline-none px-3 py-2 text-xs text-white placeholder-[#64748B]"
                    />
                  </div>

                  {detectedYoutubeUrl ? (
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[#FCA5A5] bg-[#450A0A]/40 border border-[#7F1D1D]/50 rounded-lg px-2.5 py-1.5">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Youtube className="w-3.5 h-3.5 shrink-0" />
                          Link YouTube terdeteksi (ambil subtitle publik)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[#94A3B8] shrink-0">Bahasa:</span>
                        <div className="grid grid-cols-3 gap-1 flex-1">
                          {(
                            [
                              { id: 'auto', label: 'Otomatis' },
                              { id: 'id', label: 'ID' },
                              { id: 'en', label: 'EN' },
                            ] as const
                          ).map((lang) => (
                            <button
                              key={lang.id}
                              type="button"
                              onClick={() => setUrlPreferredLang(lang.id)}
                              className={`py-1 rounded border text-[11px] font-semibold cursor-pointer ${
                                urlPreferredLang === lang.id
                                  ? 'border-[#EA580C] bg-[#EA580C]/15 text-[#FDBA74]'
                                  : 'border-[#1F2735] bg-[#0B0E14] text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              {lang.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isFetchingUrl || !trimmedUrl}
                        onClick={() => void handleFetchYoutubeSubtitles()}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#182030] hover:bg-[#1E293B] border border-[#2B3548] hover:border-[#EA580C] disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
                      >
                        {isFetchingUrl ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Youtube className="w-3.5 h-3.5 text-[#F97316]" />
                        )}
                        {isFetchingUrl ? 'Mengambil Subtitle...' : 'Ambil Subtitle YouTube'}
                      </button>
                      <p className="text-[10px] text-[#94A3B8] leading-relaxed">
                        Klip &amp; draf Timeline dibuat langsung dari subtitle YouTube. Jika siap render video final, lampirkan file MP4 lokalnya sekali.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        disabled={isFetchingUrl || !trimmedUrl}
                        onClick={() => void handleFetchDirectVideoUrl()}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#182030] hover:bg-[#1E293B] border border-[#2B3548] hover:border-[#EA580C] disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
                      >
                        {isFetchingUrl ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5 text-[#F97316]" />
                        )}
                        {isFetchingUrl ? 'Mengunduh Video...' : 'Muat Video dari URL'}
                      </button>
                      <p className="text-[10px] text-[#94A3B8] leading-relaxed">
                        Mendukung link langsung publik <span className="text-[#CBD5E1]">.mp4 / .webm / .mov</span> (maks. 100 MB) atau link YouTube untuk ambil subtitle otomatis.
                      </p>
                    </div>
                  )}

                  {urlSourceTitle && (
                    <div className="rounded-lg border border-[#1E3A2F] bg-[#0B241A] px-3 py-2 text-[11px] flex flex-col gap-0.5">
                      <span className="font-semibold text-[#86EFAC] truncate">{urlSourceTitle}</span>
                      <span className="text-[#A7F3D0]/80 tabular-nums">{urlSourceInfo}</span>
                    </div>
                  )}

                  {videoFile && !detectedYoutubeUrl && (
                    <button
                      type="button"
                      disabled={isTranscribing}
                      onClick={() => void handleTranscribeVideo()}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#EA580C]/15 hover:bg-[#EA580C]/25 border border-[#EA580C]/50 disabled:opacity-60 text-xs font-semibold text-[#FDBA74] cursor-pointer"
                    >
                      {isTranscribing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {isTranscribing ? 'Memproses Audio...' : 'Transkrip Audio via AI'}
                    </button>
                  )}

                  {transcribeStatus && (
                    <p className="text-[11px] text-[#FDBA74] flex items-center gap-1.5">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      {transcribeStatus}
                    </p>
                  )}
                </div>

                {/* Optional local video attach when using YouTube subtitles */}
                {detectedYoutubeUrl && (
                  <div className="rounded-lg border border-[#1F2735] bg-[#11161F] px-3 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#E2E8F0] truncate">
                        {videoFile ? videoFile.name : 'Video MP4 lokal (opsional)'}
                      </p>
                      <p className="text-[10px] text-[#94A3B8] truncate">
                        {videoFile
                          ? `${formatSecShort(videoDurationSec)} · terhubung ke semua klip`
                          : 'Lampirkan jika ingin pratinjau crop & render final.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="px-2.5 py-1.5 rounded border border-[#2B3548] bg-[#182030] hover:border-[#475569] text-[11px] font-medium text-white shrink-0 cursor-pointer"
                    >
                      {videoFile ? 'Ganti' : 'Lampirkan'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Shared video attach shortcut when in SRT mode */}
            {inputMode === 'srt' && (
              <div className="rounded-lg border border-[#1F2735] bg-[#11161F] px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#E2E8F0] truncate">
                    {videoFile ? videoFile.name : 'Video sumber (opsional)'}
                  </p>
                  <p className="text-[10px] text-[#94A3B8] truncate">
                    {videoFile
                      ? `${formatSecShort(videoDurationSec)} · otomatis terhubung ke semua klip`
                      : 'Lampirkan MP4 agar klip langsung siap diputar & dirender.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="px-2.5 py-1.5 rounded border border-[#2B3548] bg-[#182030] hover:border-[#475569] text-[11px] font-medium text-white shrink-0 cursor-pointer"
                >
                  {videoFile ? 'Ganti' : 'Lampirkan'}
                </button>
              </div>
            )}

            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                void handleVideoFileSelected(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {/* Detection Options */}
            <div className="border-t border-[#1F2735] pt-4 flex flex-col gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[#CBD5E1] block mb-1.5">
                  Jumlah Kandidat Klip
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[3, 5, 8].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setTargetCount(n)}
                      className={`py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        targetCount === n
                          ? 'border-[#EA580C] bg-[#EA580C]/15 text-[#FDBA74]'
                          : 'border-[#1F2735] bg-[#11161F] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {n} klip
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#CBD5E1] block mb-1.5">
                  Target Durasi Klip
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {DURATION_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDurationPresetId(preset.id)}
                      className={`py-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                        durationPresetId === preset.id
                          ? 'border-[#EA580C] bg-[#EA580C]/15 text-[#FDBA74]'
                          : 'border-[#1F2735] bg-[#11161F] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#CBD5E1] block mb-1.5">
                  Fokus Topik / Niche (opsional)
                </label>
                <input
                  type="text"
                  value={nicheHint}
                  onChange={(e) => setNicheHint(e.target.value)}
                  placeholder="Misal: bisnis UMKM, edukasi finansial, podcast motivasi"
                  className="w-full rounded-lg border border-[#1F2735] bg-[#11161F] focus:border-[#EA580C] outline-none px-3 py-2 text-xs text-white placeholder-[#64748B]"
                />
              </div>

              <button
                type="button"
                disabled={isDetecting || activeCues.length === 0}
                onClick={() => void handleDetectViralClips()}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-bold text-white transition-colors cursor-pointer mt-1"
              >
                {isDetecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Menganalisis Momen Viral...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Deteksi Klip Viral
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Right Panel: Candidate Clips */}
          <div className="flex-1 min-h-0 flex flex-col p-4 sm:p-5 gap-3 lg:overflow-y-auto">
            {errorMsg && (
              <div className="rounded-lg border border-[#7F1D1D] bg-[#2A0E0E] px-3.5 py-2.5 text-xs text-[#FCA5A5] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {noticeMsg && !errorMsg && (
              <div className="rounded-lg border border-[#1E3A2F] bg-[#0B241A] px-3.5 py-2 text-xs text-[#86EFAC] flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{noticeMsg}</span>
              </div>
            )}

            {candidates.length === 0 ? (
              <div className="flex-1 min-h-[260px] rounded-xl border border-dashed border-[#1F2735] bg-[#11161F]/50 flex flex-col items-center justify-center text-center p-8 gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#182030] border border-[#2B3548] flex items-center justify-center">
                  <Flame className="w-5 h-5 text-[#F97316]" />
                </div>
                <div className="max-w-sm">
                  <h3 className="text-sm font-semibold text-white">Siap Mencari Momen Terbaik</h3>
                  <p className="text-xs text-[#94A3B8] mt-1 leading-relaxed">
                    Masukkan subtitle <span className="text-[#CBD5E1]">.srt/.vtt</span> atau transkrip video panjang di panel kiri, lalu tekan <span className="text-[#FDBA74] font-medium">Deteksi Klip Viral</span>.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#E2E8F0] tabular-nums">
                    {candidates.length} Kandidat Klip · {selectedIds.size} dipilih
                  </p>
                  <button
                    type="button"
                    onClick={handleToggleAll}
                    className="text-[11px] font-medium text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    {selectedIds.size === candidates.length ? 'Bersihkan Pilihan' : 'Pilih Semua'}
                  </button>
                </div>

                <div className="flex flex-col gap-3">
                  {candidates.map((clip) => {
                    const isSelected = selectedIds.has(clip.id);
                    const cropX = cropById[clip.id] ?? 50;
                    const durSec = Math.max(0, clip.end_sec - clip.start_sec);

                    return (
                      <div
                        key={clip.id}
                        className={`rounded-xl border p-3.5 transition-colors flex flex-col sm:flex-row gap-3.5 ${
                          isSelected
                            ? 'border-[#EA580C]/70 bg-[#151B26]'
                            : 'border-[#1F2735] bg-[#11161F]'
                        }`}
                      >
                        {/* Optional mini 9:16 crop preview when source video attached */}
                        {videoPreviewUrl && (
                          <div className="w-16 h-[112px] rounded-lg overflow-hidden bg-black border border-[#2B3548] shrink-0 hidden sm:block">
                            <video
                              src={`${videoPreviewUrl}#t=${Math.max(0, clip.start_sec).toFixed(1)}`}
                              muted
                              playsInline
                              preload="metadata"
                              className="w-full h-full object-cover"
                              style={{ objectPosition: `${cropX}% 50%` }}
                            />
                          </div>
                        )}

                        <div className="flex-1 min-w-0 flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 flex-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => toggleSelect(clip.id)}
                                aria-label={`Pilih ${clip.title}`}
                                className="mt-0.5 text-[#94A3B8] hover:text-white shrink-0 cursor-pointer"
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-[#F97316]" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                              <input
                                type="text"
                                value={titleById[clip.id] ?? clip.title}
                                onChange={(e) =>
                                  setTitleById((prev) => ({ ...prev, [clip.id]: e.target.value }))
                                }
                                className="flex-1 min-w-0 bg-transparent border-b border-transparent focus:border-[#EA580C] outline-none text-xs sm:text-sm font-semibold text-white pb-0.5"
                              />
                            </div>
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold tabular-nums shrink-0 ${formatScoreBadgeClass(
                                clip.viral_score
                              )}`}
                            >
                              <Flame className="w-3 h-3" />
                              {clip.viral_score}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#94A3B8] tabular-nums pl-6">
                            <span className="inline-flex items-center gap-1 text-[#E2E8F0]">
                              <Clock className="w-3 h-3 text-[#64748B]" />
                              {formatSecShort(clip.start_sec)} – {formatSecShort(clip.end_sec)} ({Math.round(durSec)} dtk)
                            </span>
                            <span>Gaya: {getStyleLabel(clip.suggested_style)}</span>
                          </div>

                          {clip.hook_text && (
                            <p className="text-xs text-[#E2E8F0] pl-6 leading-snug italic">
                              “{clip.hook_text}”
                            </p>
                          )}

                          {clip.reason_id && (
                            <p className="text-[11px] text-[#94A3B8] pl-6 leading-relaxed">
                              {clip.reason_id}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pl-6 pt-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] font-medium text-[#64748B]">Crop 9:16:</span>
                              {CROP_PRESETS.map((cp) => (
                                <button
                                  key={cp.label}
                                  type="button"
                                  onClick={() =>
                                    setCropById((prev) => ({ ...prev, [clip.id]: cp.value }))
                                  }
                                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors cursor-pointer ${
                                    cropX === cp.value
                                      ? 'border-[#EA580C] bg-[#EA580C]/20 text-[#FDBA74]'
                                      : 'border-[#1F2735] bg-[#0B0E14] text-[#94A3B8] hover:text-white'
                                  }`}
                                >
                                  {cp.label}
                                </button>
                              ))}
                            </div>

                            <button
                              type="button"
                              disabled={isSending}
                              onClick={() => handleCreateClips([clip], true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#2B3548] bg-[#182030] hover:border-[#EA580C] text-[11px] font-semibold text-white transition-colors cursor-pointer"
                            >
                              Buka
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 border-t border-[#1F2735] bg-[#11161F] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-[#94A3B8] tabular-nums">
            {selectedCandidates.length > 0
              ? `${selectedCandidates.length} klip siap dibuat jadi draf 9:16${
                  videoFile && sourceSaved ? ' · memakai 1 file video sumber bersama' : ''
                }`
              : 'Auto-padding (-0.15s / +0.25s) & auto-hook segmen #1 aktif otomatis.'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-3.5 py-2 rounded-lg border border-[#1F2735] text-xs font-medium text-[#CBD5E1] hover:text-white hover:border-[#475569] cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={isSending || selectedCandidates.length === 0}
              onClick={() => handleCreateClips(selectedCandidates, false)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              {isSending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Scissors className="w-3.5 h-3.5" />
              )}
              Kirim {selectedCandidates.length || ''} Klip ke Projects
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
