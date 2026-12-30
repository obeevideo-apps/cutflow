import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Layers,
  Link2,
  Loader2,
  Maximize2,
  Monitor,
  Pause,
  PictureInPicture2,
  Play,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Wrench,
  X,
} from 'lucide-react';
import type {
  BRollMotionGraphic,
  BRollOverlayConfig,
  BRollOverlayPosition,
  CharacterAnchorRef,
  ChartDirection,
  EditSegment,
  MotionGraphicTemplate,
  StyleProfile,
} from '../types/editor';
import { clampTrackTiming, computeOverlayRectPct, formatTimecode } from '../utils/formatters';
import { drawMotionGraphicBRoll } from '../utils/brollMotionGraphics';
import {
  buildDeterministicBRollPrompts,
  PROMPT_FIX_ISSUES,
  PROMPT_VISUAL_MOODS,
  SCENE_ACTION_PRESETS,
  type PromptFixIssueId,
  type PromptVisualMood,
  type SceneActionPresetId,
} from '../utils/brollPromptBuilder';
import {
  CHARACTER_REF_ANGLES,
  toCharacterAnchorRef,
  type CharacterProfile,
} from '../utils/characterLibrary';
import {
  loadCharacterRefPhotos,
  type CharacterRefAngle,
} from '../utils/mediaStorage';
import type { BRollAsset } from '../utils/videoRenderer';
import { StockBRollSearchPanel } from './StockBRollSearchPanel';

export const MOTION_GRAPHIC_OPTIONS: Array<{ value: MotionGraphicTemplate; label: string }> = [
  { value: 'none', label: 'Tidak ada (Kamera / Stok)' },
  { value: 'headline_highlight', label: 'Sorotan Berita (Stabilo)' },
  { value: 'news_article_clip', label: 'Kliping Artikel Media (Stabilo)' },
  { value: 'social_proof_card', label: 'Kartu Viral / Notifikasi Sosial' },
  { value: 'notification_pop', label: 'Pop-Up Notifikasi (iOS / macOS)' },
  { value: 'chat_bubble_exchange', label: 'Percakapan Chat (2–3 Balon)' },
  { value: 'chat_popup', label: 'Chat Pop-Up (WA / DM)' },
  { value: 'browser_frame_scroll', label: 'Browser Frame (Scroll Halus)' },
  { value: 'donut_progress_metric', label: 'Grafik Donat / Persentase' },
  { value: 'split_pros_cons', label: '2 Kolom Pro vs Kontra' },
  { value: 'definition_card', label: 'Kartu Definisi / Glosarium' },
  { value: 'step_progress_bar', label: 'Progress Bar Langkah (Step 2/4)' },
  { value: 'checklist_steps', label: 'Checklist 3 Poin Progresif' },
  { value: 'kinetic_quote', label: 'Tipografi Kinetik / Kutipan' },
  { value: 'roadmap_timeline', label: 'Timeline Alur 3 Tahap' },
  { value: 'dashboard_mockup', label: 'Mockup Dashboard Analitik UI' },
  { value: 'trend_chart', label: 'Grafik Tren Data' },
  { value: 'big_stat', label: 'Statistik Angka Besar' },
  { value: 'comparison_card', label: 'Kartu Perbandingan A vs B' },
  { value: 'search_bar', label: 'Search Bar (Animasi Ketik)' },
  { value: 'photo_collage', label: 'Kolase Foto Dokumenter' },
];

export const CHART_DIRECTIONS: Array<{ value: ChartDirection; label: string }> = [
  { value: 'up', label: 'Naik (Hijau)' },
  { value: 'down', label: 'Turun (Merah)' },
  { value: 'volatile', label: 'Fluktuatif (Kuning)' },
];

export const OVERLAY_POSITIONS: Array<{ value: BRollOverlayPosition; label: string }> = [
  { value: 'top_left', label: 'Kiri Atas' },
  { value: 'top_center', label: 'Tengah Atas' },
  { value: 'top_right', label: 'Kanan Atas' },
  { value: 'center', label: 'Tengah' },
  { value: 'bottom_left', label: 'Kiri Bawah' },
  { value: 'bottom_right', label: 'Kanan Bawah' },
];

const CUSTOM_LINKS_STORAGE_KEY = 'cutflow_broll_custom_links_v1';

interface CustomToolLink {
  id: string;
  name: string;
  url: string;
}

const QUICK_EDITOR_SUGGESTIONS: Array<{ name: string; url: string }> = [
  { name: 'Canva', url: 'https://www.canva.com' },
  { name: 'Photopea', url: 'https://www.photopea.com' },
  { name: 'Remove.bg', url: 'https://www.remove.bg' },
  { name: 'Whisk', url: 'https://labs.google/fx/tools/whisk' },
  { name: 'CapCut', url: 'https://www.capcut.com/editor' },
];

function normalizeToolUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function loadCustomToolLinks(): CustomToolLink[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_LINKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const obj = item as Record<string, unknown>;
        const safeUrl = normalizeToolUrl(String(obj.url || ''));
        const name = String(obj.name || '').trim().slice(0, 32);
        if (!safeUrl || !name) return null;
        return {
          id: String(obj.id || `${name}-${safeUrl}`),
          name,
          url: safeUrl,
        };
      })
      .filter((item): item is CustomToolLink => item !== null)
      .slice(0, 20);
  } catch {
    return [];
  }
}

function buildStockSearchUrl(provider: 'pexels' | 'pixabay', rawQuery: string): string {
  const query = rawQuery.trim() || 'cinematic dark studio background';
  const encoded = encodeURIComponent(query);
  if (provider === 'pexels') {
    return `https://www.pexels.com/search/videos/${encoded}/`;
  }
  return `https://pixabay.com/videos/search/${encoded}/`;
}

export function ensureMotionGraphic(seg: EditSegment): BRollMotionGraphic {
  return (
    seg.b_roll.motion_graphic || {
      template: 'none',
      kicker: 'ANALISIS DATA',
      title: seg.caption.text || 'Fakta Penting Pasar',
      highlight_text: seg.caption.highlight_word || seg.caption.text || 'Poin Utama',
      metric_value: '80%',
      metric_label: 'Pertumbuhan dalam 12 bulan',
      chart_direction: 'up',
      compare_left: 'Tahap / Poin Pertama',
      compare_right: 'Tahap / Poin Ketiga',
    }
  );
}

export function ensureOverlayConfig(seg: EditSegment): BRollOverlayConfig {
  return (
    seg.b_roll.overlay || {
      mode: 'fullscreen',
      position: 'top_center',
      scale: 0.56,
      opacity: 1,
    }
  );
}

interface BRollEditModalProps {
  segment: EditSegment | null;
  attachedAsset?: BRollAsset;
  highlightColor?: string;
  selectedStyle?: string;
  styleProfile?: StyleProfile;
  defaultAspectMode?: '16:9' | '9:16';
  videoUrl?: string | null;
  characterProfiles?: CharacterProfile[];
  planCharacter?: CharacterAnchorRef | null;
  suggestedCharacter?: CharacterProfile | null;
  characterRefPhotoVersion?: number;
  onSelectPlanCharacter?: (profile: CharacterProfile | null) => void;
  onOpenCharacterLibrary?: () => void;
  onClose: () => void;
  onUpdateSegment: (segmentId: number, updater: (seg: EditSegment) => EditSegment) => void;
  onAttachBroll: (segmentId: number, file: File | null) => void;
}

export function BRollEditModal({
  segment,
  attachedAsset,
  highlightColor = '#FACC15',
  selectedStyle,
  styleProfile,
  defaultAspectMode = '9:16',
  videoUrl = null,
  characterProfiles = [],
  planCharacter = null,
  suggestedCharacter = null,
  characterRefPhotoVersion = 0,
  onSelectPlanCharacter,
  onOpenCharacterLibrary,
  onClose,
  onUpdateSegment,
  onAttachBroll,
}: BRollEditModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgVideoRef = useRef<HTMLVideoElement | null>(null);
  const brollVideoRef = useRef<HTMLVideoElement | null>(null);

  const [previewAspect, setPreviewAspect] = useState<'16:9' | '9:16'>(defaultAspectMode);
  const [isPlaying, setIsPlaying] = useState(true);
  const [loopEnabled, setLoopEnabled] = useState(true);
  const [previewElapsed, setPreviewElapsed] = useState(0);
  const [modalTab, setModalTab] = useState<'editor' | 'stock' | 'prompts'>('editor');
  const [promptMood, setPromptMood] = useState<PromptVisualMood>('handheld_ugc');
  const [scenePreset, setScenePreset] = useState<SceneActionPresetId>('none');
  const [outfitOverride, setOutfitOverride] = useState('');
  const [selectedFixIssue, setSelectedFixIssue] = useState<PromptFixIssueId | ''>('');
  const [fixNote, setFixNote] = useState('');
  const [showFixBar, setShowFixBar] = useState(false);
  const [customIdea, setCustomIdea] = useState('');
  const [flowPrompt, setFlowPrompt] = useState('');
  const [geminiPrompt, setGeminiPrompt] = useState('');
  const [suggestedStock, setSuggestedStock] = useState('');
  const [visualTipId, setVisualTipId] = useState('');
  const [isGeneratingPrompts, setIsGeneratingPrompts] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<'flow' | 'gemini' | null>(null);
  const [customLinks, setCustomLinks] = useState<CustomToolLink[]>(() => loadCustomToolLinks());
  const [isAddingCustomLink, setIsAddingCustomLink] = useState(false);
  const [newLinkName, setNewLinkName] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkError, setNewLinkError] = useState<string | null>(null);
  const [charRefFiles, setCharRefFiles] = useState<Partial<Record<CharacterRefAngle, File>>>({});
  const [charRefUrls, setCharRefUrls] = useState<Partial<Record<CharacterRefAngle, string>>>({});
  const charRefUrlsRef = useRef<Partial<Record<CharacterRefAngle, string>>>({});
  charRefUrlsRef.current = charRefUrls;
  const elapsedRef = useRef(0);

  const resolvedCharacterAnchor: CharacterAnchorRef | null = (() => {
    if (planCharacter) {
      const liveProfile = characterProfiles.find((p) => p.id === planCharacter.id);
      if (liveProfile) return toCharacterAnchorRef(liveProfile, outfitOverride || planCharacter.outfit_en);
      return outfitOverride.trim()
        ? { ...planCharacter, outfit_en: outfitOverride.trim() }
        : planCharacter;
    }
    return null;
  })();

  useEffect(() => {
    let cancelled = false;
    Object.values(charRefUrlsRef.current).forEach((u) => {
      if (u) URL.revokeObjectURL(u);
    });
    setCharRefUrls({});
    setCharRefFiles({});

    const charId = resolvedCharacterAnchor?.id;
    if (!segment || !charId) return;

    const createdUrls: string[] = [];
    loadCharacterRefPhotos(charId).then((loaded) => {
      if (cancelled) return;
      const urls: Partial<Record<CharacterRefAngle, string>> = {};
      (['front', 'left', 'right'] as CharacterRefAngle[]).forEach((ang) => {
        const f = loaded[ang];
        if (f) {
          const u = URL.createObjectURL(f);
          urls[ang] = u;
          createdUrls.push(u);
        }
      });
      setCharRefFiles(loaded);
      setCharRefUrls(urls);
    });

    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [segment?.segment_id, resolvedCharacterAnchor?.id, characterRefPhotoVersion]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_LINKS_STORAGE_KEY, JSON.stringify(customLinks));
    } catch {
      // Ignore storage quota errors
    }
  }, [customLinks]);

  useEffect(() => {
    setPreviewAspect(defaultAspectMode);
  }, [defaultAspectMode, segment?.segment_id]);

  useEffect(() => {
    if (!segment) return;
    elapsedRef.current = 0;
    setPreviewElapsed(0);
    setIsPlaying(true);
    setPromptError(null);
    setCustomIdea('');
    setSelectedFixIssue('');
    setFixNote('');
    setShowFixBar(false);
  }, [segment?.segment_id]);

  useEffect(() => {
    if (!segment) return;
    const built = buildDeterministicBRollPrompts({
      segment,
      aspectMode: previewAspect,
      mood: promptMood,
      selectedStyle,
      styleProfile,
      characterAnchor: resolvedCharacterAnchor,
      scenePreset,
      outfitOverride,
    });
    setFlowPrompt(built.flowVeoPrompt);
    setGeminiPrompt(built.geminiImagePrompt);
    setSuggestedStock(built.stockKeywordsEn);
    setVisualTipId(built.visualDirectionId);
  }, [
    segment?.segment_id,
    previewAspect,
    promptMood,
    selectedStyle,
    styleProfile,
    planCharacter?.id,
    planCharacter?.prompt_anchor_en,
    characterProfiles,
    scenePreset,
    outfitOverride,
  ]);

  useEffect(() => {
    if (!segment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [segment, onClose]);

  const brollWin = segment
    ? clampTrackTiming(segment.b_roll.timing, segment.duration)
    : { offset: 0, duration: 3, end: 3, isTrimmed: false };
  const previewDuration = Math.max(0.5, brollWin.duration);

  // Sync background video frame cleanly to segment offset when opened/seeked
  useEffect(() => {
    const bgVid = bgVideoRef.current;
    if (!bgVid || !segment || !videoUrl) return;
    try {
      bgVid.currentTime = Math.max(0, segment.start_time + brollWin.offset + elapsedRef.current);
    } catch {
      // Ignore if metadata not loaded
    }
  }, [segment?.segment_id, videoUrl, brollWin.offset]);

  // 60fps Interactive Preview + Loop Engine inside the Pop-up
  useEffect(() => {
    if (!segment) return;

    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawFrameAt = (sec: number) => {
      const baseW = previewAspect === '9:16' ? 360 : 640;
      const baseH = previewAspect === '9:16' ? 640 : 360;
      if (canvas.width !== baseW || canvas.height !== baseH) {
        canvas.width = baseW;
        canvas.height = baseH;
      }
      ctx.clearRect(0, 0, baseW, baseH);

      const hasMg = !attachedAsset && segment.b_roll.motion_graphic && segment.b_roll.motion_graphic.template !== 'none';
      if (!segment.b_roll.needed || !hasMg) {
        return;
      }

      const ov = ensureOverlayConfig(segment);
      const isOv = ov.mode === 'overlay';

      if (isOv) {
        const rect = computeOverlayRectPct(previewAspect, ov);
        const ox = (rect.leftPct / 100) * baseW;
        const oy = (rect.topPct / 100) * baseH;
        const ow = (rect.widthPct / 100) * baseW;
        const oh = (rect.heightPct / 100) * baseH;

        ctx.save();
        ctx.globalAlpha = rect.opacity;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
        ctx.shadowBlur = 20;
        ctx.shadowOffsetY = 8;

        const r = 12;
        ctx.beginPath();
        ctx.moveTo(ox + r, oy);
        ctx.lineTo(ox + ow - r, oy);
        ctx.quadraticCurveTo(ox + ow, oy, ox + ow, oy + r);
        ctx.lineTo(ox + ow, oy + oh - r);
        ctx.quadraticCurveTo(ox + ow, oy + oh, ox + ow - r, oy + oh);
        ctx.lineTo(ox + r, oy + oh);
        ctx.quadraticCurveTo(ox, oy + oh, ox, oy + oh - r);
        ctx.lineTo(ox, oy + r);
        ctx.quadraticCurveTo(ox, oy, ox + r, oy);
        ctx.closePath();

        ctx.save();
        ctx.clip();
        ctx.translate(ox, oy);
        drawMotionGraphicBRoll(ctx, segment, sec, ow, oh, highlightColor, true, styleProfile);
        ctx.restore();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      } else {
        drawMotionGraphicBRoll(ctx, segment, sec, baseW, baseH, highlightColor, false, styleProfile);
      }
    };

    if (!isPlaying) {
      drawFrameAt(elapsedRef.current);
      return;
    }

    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastNow) / 1000);
      lastNow = now;
      let next = elapsedRef.current + dt;
      if (next >= previewDuration) {
        if (loopEnabled) {
          next = next % previewDuration;
        } else {
          next = previewDuration;
          elapsedRef.current = next;
          setPreviewElapsed(next);
          drawFrameAt(next);
          setIsPlaying(false);
          return;
        }
      }
      elapsedRef.current = next;
      setPreviewElapsed(next);
      drawFrameAt(next);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    segment,
    attachedAsset,
    highlightColor,
    styleProfile,
    previewAspect,
    isPlaying,
    loopEnabled,
    previewDuration,
  ]);

  // Sync optional attached B-Roll video play/pause with modal preview play state
  useEffect(() => {
    const vid = brollVideoRef.current;
    if (!vid || !attachedAsset || attachedAsset.kind !== 'video') return;
    if (isPlaying) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [isPlaying, attachedAsset]);

  if (!segment) return null;

  const overlay = ensureOverlayConfig(segment);
  const mg = ensureMotionGraphic(segment);
  const tpl = mg.template;
  const isOverlayMode = segment.b_roll.needed && overlay.mode === 'overlay';
  const overlayRect = computeOverlayRectPct(previewAspect, overlay);

  const isThreeStep =
    tpl === 'checklist_steps' || tpl === 'roadmap_timeline' || tpl === 'photo_collage';
  const isChat = tpl === 'chat_popup' || tpl === 'chat_bubble_exchange';
  const isSearch = tpl === 'search_bar';
  const isCollage = tpl === 'photo_collage';
  const isComparison = tpl === 'comparison_card' || tpl === 'split_pros_cons';
  const hasHighlightInput =
    tpl === 'headline_highlight' ||
    tpl === 'news_article_clip' ||
    tpl === 'social_proof_card' ||
    tpl === 'notification_pop' ||
    tpl === 'browser_frame_scroll' ||
    tpl === 'donut_progress_metric' ||
    tpl === 'definition_card' ||
    tpl === 'step_progress_bar' ||
    tpl === 'kinetic_quote' ||
    isSearch;
  const hasMetricInput =
    tpl === 'trend_chart' ||
    tpl === 'big_stat' ||
    tpl === 'social_proof_card' ||
    tpl === 'dashboard_mockup' ||
    tpl === 'news_article_clip' ||
    tpl === 'notification_pop' ||
    tpl === 'browser_frame_scroll' ||
    tpl === 'donut_progress_metric' ||
    tpl === 'definition_card' ||
    tpl === 'step_progress_bar' ||
    isSearch;
  const hasChartDirInput = tpl === 'trend_chart' || tpl === 'dashboard_mockup';

  const kickerLabel =
    tpl === 'social_proof_card'
      ? 'Handle / Akun'
      : tpl === 'dashboard_mockup' || tpl === 'browser_frame_scroll' || isSearch
      ? 'Domain / URL / Sumber'
      : tpl === 'news_article_clip'
      ? 'Nama Media'
      : tpl === 'notification_pop'
      ? 'Nama Aplikasi / Pengirim'
      : tpl === 'definition_card'
      ? 'Kategori / Jenis Kata'
      : isChat
      ? 'Nama Kontak Chat'
      : isCollage
      ? 'Label Arsip'
      : 'Kicker / Label Atas';
  const titleLabel =
    tpl === 'social_proof_card'
      ? 'Isi Postingan'
      : tpl === 'kinetic_quote'
      ? 'Kalimat Kutipan'
      : tpl === 'definition_card'
      ? 'Kata / Istilah Utama'
      : tpl === 'step_progress_bar'
      ? 'Judul Langkah Aktif'
      : isSearch
      ? 'Kata Kunci Pencarian (Ketik)'
      : isChat
      ? 'Topik / Balasan Penutup'
      : 'Judul / Teks Utama Kartu';

  const handleCopyPrompt = async (kind: 'flow' | 'gemini', value: string) => {
    if (!value.trim()) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedTarget(kind);
      window.setTimeout(() => setCopiedTarget((cur) => (cur === kind ? null : cur)), 1800);
    } catch {
      // Fallback ignored if clipboard denied
    }
  };

  const handleRefinePromptsWithAi = async (asFixRequest = false) => {
    setIsGeneratingPrompts(true);
    setPromptError(null);
    try {
      const fixMeta = selectedFixIssue
        ? PROMPT_FIX_ISSUES.find((i) => i.id === selectedFixIssue)
        : undefined;
      const sceneMeta = SCENE_ACTION_PRESETS.find((s) => s.id === scenePreset);
      const res = await fetch('/api/generate-broll-prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript_excerpt: segment.transcript_excerpt,
          caption_text: segment.caption.text,
          intonation_mood: segment.intonation_mood,
          visual_note: segment.b_roll.visual_note,
          stock_search_query_en: segment.b_roll.stock_search_query_en,
          aspect_mode: previewAspect,
          duration_sec: brollWin.duration,
          camera_motion: segment.camera_motion.type,
          mood: promptMood,
          selected_style: selectedStyle,
          custom_idea: customIdea,
          ...(sceneMeta?.directiveEn ? { scene_preset: `${sceneMeta.label}: ${sceneMeta.directiveEn}` } : {}),
          ...(outfitOverride.trim() ? { outfit_override: outfitOverride.trim() } : {}),
          ...(resolvedCharacterAnchor
            ? {
                character_anchor: {
                  name: resolvedCharacterAnchor.name,
                  prompt_anchor_en: resolvedCharacterAnchor.prompt_anchor_en,
                  outfit_en: resolvedCharacterAnchor.outfit_en,
                },
              }
            : {}),
          ...(asFixRequest && (fixMeta || fixNote.trim())
            ? {
                fix_request: {
                  previous_flow_prompt: flowPrompt,
                  previous_gemini_prompt: geminiPrompt,
                  issue: fixMeta ? `${fixMeta.label} (${fixMeta.directiveEn})` : undefined,
                  note: fixNote.trim() || undefined,
                },
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        flow_veo_prompt?: string;
        gemini_image_prompt?: string;
        stock_keywords_en?: string;
        visual_direction_id?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Gagal meracik prompt (${res.status}).`);
      }
      if (data.flow_veo_prompt) setFlowPrompt(data.flow_veo_prompt);
      if (data.gemini_image_prompt) setGeminiPrompt(data.gemini_image_prompt);
      if (data.stock_keywords_en) setSuggestedStock(data.stock_keywords_en);
      if (data.visual_direction_id) setVisualTipId(data.visual_direction_id);
      if (asFixRequest) {
        setShowFixBar(false);
        setFixNote('');
      }
    } catch (err: unknown) {
      setPromptError(err instanceof Error ? err.message : 'Gagal menghubungi layanan AI prompt.');
    } finally {
      setIsGeneratingPrompts(false);
    }
  };

  const handleAddCustomLink = (nameInput: string, urlInput: string): boolean => {
    const cleanName = nameInput.trim().slice(0, 32);
    const safeUrl = normalizeToolUrl(urlInput);
    if (!cleanName) {
      setNewLinkError('Isi nama editor atau tool terlebih dahulu.');
      return false;
    }
    if (!safeUrl) {
      setNewLinkError('Masukkan URL yang valid (contoh: https://www.canva.com).');
      return false;
    }
    setCustomLinks((prev) => {
      const exists = prev.some(
        (item) => item.url.toLowerCase() === safeUrl.toLowerCase() || item.name.toLowerCase() === cleanName.toLowerCase()
      );
      if (exists) return prev;
      return [...prev.slice(-19), { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: cleanName, url: safeUrl }];
    });
    setNewLinkError(null);
    return true;
  };

  const handleRemoveCustomLink = (id: string) => {
    setCustomLinks((prev) => prev.filter((item) => item.id !== id));
  };

  const activeStockQuery =
    segment.b_roll.stock_search_query_en.trim() ||
    suggestedStock.trim() ||
    'cinematic dark studio background';
  const pexelsSearchUrl = buildStockSearchUrl('pexels', activeStockQuery);
  const pixabaySearchUrl = buildStockSearchUrl('pixabay', activeStockQuery);
  const suggestedPexelsUrl = buildStockSearchUrl('pexels', suggestedStock || activeStockQuery);
  const suggestedPixabayUrl = buildStockSearchUrl('pixabay', suggestedStock || activeStockQuery);

  const renderFavoriteToolsSection = () => (
    <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white">
          <Link2 className="w-3.5 h-3.5 text-[#38BDF8]" />
          <span>Editor Foto / Video &amp; Pembuat Aset Favorit</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setIsAddingCustomLink((v) => !v);
            setNewLinkError(null);
          }}
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#EA580C] text-[11px] font-medium text-[#FDBA74] hover:text-white transition-colors cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          {isAddingCustomLink ? 'Tutup Form' : '+ Tambah Link Sendiri'}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <a
          href="https://flow.google"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => handleCopyPrompt('flow', flowPrompt)}
          title="Salin prompt Flow & buka Google Flow di tab baru"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#EA580C]/45 bg-[#EA580C]/10 hover:bg-[#EA580C] text-[11px] font-medium text-[#FDBA74] hover:text-white transition-colors"
        >
          <span>Google Flow</span>
          <ExternalLink className="w-2.5 h-2.5" />
        </a>
        <a
          href="https://gemini.google.com/app"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => handleCopyPrompt('gemini', geminiPrompt)}
          title="Salin prompt Gemini & buka Gemini di tab baru"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#38BDF8]/45 bg-[#38BDF8]/10 hover:bg-[#0284C7] text-[11px] font-medium text-[#7DD3FC] hover:text-white transition-colors"
        >
          <span>Gemini</span>
          <ExternalLink className="w-2.5 h-2.5" />
        </a>

        {customLinks.map((link) => (
          <div
            key={link.id}
            className="inline-flex items-center rounded border border-[#242E3F] bg-[#11161F] overflow-hidden"
          >
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              title={link.url}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#E2E8F0] hover:text-white hover:bg-[#1D2534] transition-colors"
            >
              <span>{link.name}</span>
              <ExternalLink className="w-2.5 h-2.5 text-[#94A3B8]" />
            </a>
            <button
              type="button"
              onClick={() => handleRemoveCustomLink(link.id)}
              title={`Hapus ${link.name}`}
              aria-label={`Hapus ${link.name}`}
              className="px-1.5 py-1 text-[#64748B] hover:text-[#FCA5A5] hover:bg-[#1D2534] transition-colors cursor-pointer border-l border-[#1F2735]"
            >
              <Trash2 className="w-2.5 h-2.5" />
            </button>
          </div>
        ))}
      </div>

      {isAddingCustomLink && (
        <div className="rounded-md border border-[#1F2735] bg-[#11161F] p-2.5 space-y-2.5">
          <div>
            <span className="block text-[10px] text-[#94A3B8] mb-1.5">
              Saran Cepat (klik untuk langsung simpan):
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_EDITOR_SUGGESTIONS.map((item) => {
                const alreadyAdded = customLinks.some(
                  (c) => c.name.toLowerCase() === item.name.toLowerCase()
                );
                return (
                  <button
                    key={item.name}
                    type="button"
                    disabled={alreadyAdded}
                    onClick={() => handleAddCustomLink(item.name, item.url)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[10px] font-medium transition-colors cursor-pointer disabled:cursor-default ${
                      alreadyAdded
                        ? 'border-[#166534] bg-[#0B2416] text-[#86EFAC]'
                        : 'border-[#242E3F] bg-[#0B0E14] text-[#CBD5E1] hover:border-[#EA580C] hover:text-white'
                    }`}
                  >
                    {alreadyAdded ? <Check className="w-2.5 h-2.5" /> : <Plus className="w-2.5 h-2.5" />}
                    {item.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.4fr_auto] gap-2 items-end">
            <div>
              <label className="block text-[10px] text-[#94A3B8] mb-1">Nama Tool</label>
              <input
                type="text"
                value={newLinkName}
                onChange={(e) => {
                  setNewLinkName(e.target.value);
                  setNewLinkError(null);
                }}
                placeholder="Mis. Kling AI / Runway"
                className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-[11px] text-white focus:outline-none focus:border-[#EA580C]"
              />
            </div>
            <div>
              <label className="block text-[10px] text-[#94A3B8] mb-1">Alamat URL</label>
              <input
                type="url"
                value={newLinkUrl}
                onChange={(e) => {
                  setNewLinkUrl(e.target.value);
                  setNewLinkError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (handleAddCustomLink(newLinkName, newLinkUrl)) {
                      setNewLinkName('');
                      setNewLinkUrl('');
                    }
                  }
                }}
                placeholder="https://..."
                className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-[11px] text-white focus:outline-none focus:border-[#EA580C]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (handleAddCustomLink(newLinkName, newLinkUrl)) {
                  setNewLinkName('');
                  setNewLinkUrl('');
                }
              }}
              className="px-3 py-1 rounded bg-[#EA580C] hover:bg-[#F97316] text-[11px] font-semibold text-white transition-colors cursor-pointer shrink-0"
            >
              Simpan Link
            </button>
          </div>
          {newLinkError && <p className="text-[10px] text-[#FCA5A5]">{newLinkError}</p>}
        </div>
      )}
    </div>
  );

  const updateBroll = (patch: Partial<EditSegment['b_roll']>) => {
    onUpdateSegment(segment.segment_id, (seg) => ({
      ...seg,
      b_roll: {
        ...seg.b_roll,
        ...patch,
      },
    }));
  };

  const updateMg = (patch: Partial<BRollMotionGraphic>) => {
    onUpdateSegment(segment.segment_id, (seg) => ({
      ...seg,
      b_roll: {
        ...seg.b_roll,
        needed: true,
        motion_graphic: {
          ...ensureMotionGraphic(seg),
          ...patch,
        },
      },
    }));
  };

  const updateOverlay = (patch: Partial<BRollOverlayConfig>) => {
    onUpdateSegment(segment.segment_id, (seg) => ({
      ...seg,
      b_roll: {
        ...seg.b_roll,
        needed: true,
        overlay: {
          ...ensureOverlayConfig(seg),
          ...patch,
        },
      },
    }));
  };

  const handleRestartPreview = () => {
    elapsedRef.current = 0;
    setPreviewElapsed(0);
    setIsPlaying(true);
    if (brollVideoRef.current) {
      brollVideoRef.current.currentTime = 0;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="broll-modal-title"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl rounded-xl border border-[#242E3F] bg-[#11161F] shadow-2xl overflow-hidden my-auto flex flex-col max-h-[92vh]"
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#1F2735] bg-[#0E131B] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#EA580C]/15 border border-[#EA580C]/40 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4 text-[#EA580C]" />
            </div>
            <div className="min-w-0">
              <h2 id="broll-modal-title" className="text-sm font-semibold text-white truncate">
                Editor &amp; Preview B-Roll · Segmen #{segment.segment_id}
              </h2>
              <p className="text-[11px] font-mono tabular-nums text-[#94A3B8] mt-0.5">
                {formatTimecode(segment.start_time)} – {formatTimecode(segment.end_time)} · Tampil{' '}
                {brollWin.offset.toFixed(1)}s–{brollWin.end.toFixed(1)}s ({brollWin.duration.toFixed(1)}s)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#E2E8F0] cursor-pointer">
              <input
                type="checkbox"
                checked={segment.b_roll.needed}
                onChange={(e) => updateBroll({ needed: e.target.checked })}
                className="accent-[#EA580C] cursor-pointer"
              />
              Aktif
            </label>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup popup B-Roll"
              className="p-1.5 rounded-md text-[#94A3B8] hover:text-white hover:bg-[#1D2534] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body: Left = Live Interactive Preview & Loop, Right = Detailed Controls */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4 items-start">
          {/* LEFT: Live Preview + Loop Controller */}
          <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3 space-y-2.5 lg:sticky lg:top-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">Pratinjau B-Roll</span>
              <div className="flex items-center p-0.5 rounded bg-[#11161F] border border-[#242E3F]">
                <button
                  type="button"
                  onClick={() => setPreviewAspect('16:9')}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                    previewAspect === '16:9' ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Monitor className="w-2.5 h-2.5" />
                  16:9
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewAspect('9:16')}
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer ${
                    previewAspect === '9:16' ? 'bg-[#1D2534] text-white' : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  <Smartphone className="w-2.5 h-2.5" />
                  9:16
                </button>
              </div>
            </div>

            {/* Interactive Preview Stage */}
            <div className="flex items-center justify-center rounded-md bg-[#06080C] border border-[#1F2735] p-2">
              <div
                className={`relative overflow-hidden rounded-md bg-[#0E131B] border border-[#242E3F] ${
                  previewAspect === '9:16' ? 'w-[185px] aspect-[9/16]' : 'w-full aspect-video'
                }`}
              >
                {/* Background video / studio silhouette */}
                {videoUrl ? (
                  <video
                    ref={bgVideoRef}
                    src={videoUrl}
                    muted
                    playsInline
                    preload="auto"
                    className="w-full h-full object-cover opacity-85"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#1A2434] via-[#101622] to-[#080B10] flex flex-col items-center justify-end pb-5">
                    <div className="w-16 h-16 rounded-full bg-[#243044]/60 mb-2 border border-white/10" />
                    <div className="w-28 h-14 rounded-t-3xl bg-[#1C2536]/60 border-t border-x border-white/10" />
                  </div>
                )}

                {/* Custom attached B-Roll asset preview if present */}
                {segment.b_roll.needed && attachedAsset && (
                  <div
                    style={
                      isOverlayMode
                        ? {
                            left: `${overlayRect.leftPct}%`,
                            top: `${overlayRect.topPct}%`,
                            width: `${overlayRect.widthPct}%`,
                            height: `${overlayRect.heightPct}%`,
                            opacity: overlayRect.opacity,
                          }
                        : { opacity: 1 }
                    }
                    className={
                      isOverlayMode
                        ? 'absolute z-10 overflow-hidden rounded-lg border border-white/25 bg-[#0B0E14] shadow-xl'
                        : 'absolute inset-0 z-10'
                    }
                  >
                    {attachedAsset.kind === 'video' ? (
                      <video
                        ref={brollVideoRef}
                        src={attachedAsset.url}
                        muted
                        loop={loopEnabled}
                        playsInline
                        preload="auto"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={attachedAsset.url}
                        alt="Preview B-Roll kustom"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                )}

                {/* Live 60fps Motion Graphic Preview Canvas */}
                <canvas
                  ref={previewCanvasRef}
                  className="pointer-events-none absolute inset-0 w-full h-full z-10"
                />

                {!segment.b_roll.needed && (
                  <div className="absolute inset-0 z-20 bg-black/60 flex items-center justify-center p-3 text-center">
                    <span className="text-[11px] font-medium text-[#94A3B8]">
                      B-Roll nonaktif pada segmen ini
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Playback + Loop Controls */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!isPlaying && elapsedRef.current >= previewDuration - 0.02) {
                        elapsedRef.current = 0;
                        setPreviewElapsed(0);
                      }
                      setIsPlaying((p) => !p);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#EA580C] hover:bg-[#F97316] text-[11px] font-semibold text-white cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                    {isPlaying ? 'Jeda' : 'Putar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoopEnabled((v) => !v)}
                    title="Ulangi animasi B-Roll secara otomatis saat mengedit"
                    className={`flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium cursor-pointer transition-colors ${
                      loopEnabled
                        ? 'border-[#EA580C]/70 bg-[#EA580C]/15 text-[#FDBA74]'
                        : 'border-[#242E3F] bg-[#11161F] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Repeat className="w-3 h-3" />
                    Loop
                  </button>
                  <button
                    type="button"
                    onClick={handleRestartPreview}
                    title="Ulang dari awal"
                    className="p-1.5 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#475569] text-[#CBD5E1] hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-[#94A3B8]">
                  {previewElapsed.toFixed(1)}s / {previewDuration.toFixed(1)}s
                </span>
              </div>

              <input
                type="range"
                aria-label="Scrubber pratinjau B-Roll"
                min={0}
                max={previewDuration}
                step={0.05}
                value={Math.min(previewDuration, previewElapsed)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  elapsedRef.current = val;
                  setPreviewElapsed(val);
                  if (brollVideoRef.current && attachedAsset?.kind === 'video') {
                    try {
                      brollVideoRef.current.currentTime = val;
                    } catch {
                      // ignore
                    }
                  }
                }}
                className="w-full accent-[#EA580C] cursor-pointer"
              />
            </div>
          </div>

          {/* RIGHT: Mode Tabs (Editor & Overlay vs Google Flow & Gemini Prompt Builder) */}
          <div className="space-y-3.5 min-w-0">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0E14] border border-[#1F2735]">
              <button
                type="button"
                onClick={() => setModalTab('editor')}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  modalTab === 'editor'
                    ? 'bg-[#1D2534] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#EA580C]" />
                Editor &amp; Overlay
              </button>
              <button
                type="button"
                onClick={() => setModalTab('stock')}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  modalTab === 'stock'
                    ? 'bg-[#1D2534] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Search className="w-3.5 h-3.5 text-[#38BDF8]" />
                Cari Stok
              </button>
              <button
                type="button"
                onClick={() => setModalTab('prompts')}
                className={`flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  modalTab === 'prompts'
                    ? 'bg-[#1D2534] text-white'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 text-[#FACC15]" />
                Prompt AI
              </button>
            </div>

            {modalTab === 'stock' ? (
              <StockBRollSearchPanel
                initialQuery={
                  segment.b_roll.stock_search_query_en ||
                  suggestedStock ||
                  segment.caption.text ||
                  ''
                }
                defaultAspectMode={defaultAspectMode}
                onQueryChange={(nextQuery) =>
                  updateBroll({ stock_search_query_en: nextQuery })
                }
                onAttachBrollFile={(file, usedQuery) => {
                  onAttachBroll(segment.segment_id, file);
                  updateBroll({
                    needed: true,
                    stock_search_query_en: usedQuery,
                  });
                }}
              />
            ) : modalTab === 'prompts' ? (
              <div className="space-y-3">
                {/* Mood + AI Enhance Controls */}
                <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-white">
                        Generator Prompt B-Roll AI
                      </span>
                      <p className="text-[11px] text-[#94A3B8] mt-0.5">
                        {previewAspect} · {brollWin.duration.toFixed(1)}s · Gerak{' '}
                        {segment.camera_motion.type}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRefinePromptsWithAi(false)}
                      disabled={isGeneratingPrompts}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] disabled:opacity-50 text-xs font-semibold text-white transition-colors cursor-pointer"
                    >
                      {isGeneratingPrompts ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {isGeneratingPrompts ? 'Meracik...' : 'Perkaya via AI'}
                    </button>
                  </div>

                  {/* Character Anchor & Scene Preset (Non-destructive KTP Visual injection) */}
                  <div className="rounded-md border border-[#1F2735] bg-[#11161F]/70 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <UserRound className="w-3.5 h-3.5 text-[#F97316] shrink-0" />
                      <select
                        value={planCharacter?.id || ''}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          if (!nextId) {
                            onSelectPlanCharacter?.(null);
                            return;
                          }
                          const chosen = characterProfiles.find((p) => p.id === nextId) || null;
                          onSelectPlanCharacter?.(chosen);
                        }}
                        aria-label="Pilih KTP Visual Karakter"
                        className="flex-1 min-w-[140px] rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-[11px] text-white focus:outline-none focus:border-[#EA580C]"
                      >
                        <option value="">Tanpa karakter khusus (B-Roll umum)</option>
                        {characterProfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.brand_tag ? ` · ${p.brand_tag}` : ''}
                          </option>
                        ))}
                      </select>
                      {onOpenCharacterLibrary && (
                        <button
                          type="button"
                          onClick={onOpenCharacterLibrary}
                          className="px-2.5 py-1 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#EA580C] text-[11px] font-medium text-[#CBD5E1] hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Kelola KTP
                        </button>
                      )}
                    </div>

                    {!resolvedCharacterAnchor && suggestedCharacter && onSelectPlanCharacter && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1F2735] text-[11px]">
                        <span className="text-[#94A3B8]">
                          Cocok dengan brand proyek:{' '}
                          <strong className="text-[#E2E8F0]">{suggestedCharacter.name}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectPlanCharacter(suggestedCharacter)}
                          className="px-2 py-0.5 rounded border border-[#EA580C]/50 bg-[#EA580C]/15 hover:bg-[#EA580C] text-[10px] font-semibold text-[#FDBA74] hover:text-white cursor-pointer transition-colors"
                        >
                          Pakai Sekarang
                        </button>
                      </div>
                    )}

                    {resolvedCharacterAnchor && (
                      <div className="space-y-2 pt-1 border-t border-[#1F2735]">
                        <div className="flex flex-wrap gap-1">
                          {SCENE_ACTION_PRESETS.map((sp) => (
                            <button
                              key={sp.id}
                              type="button"
                              onClick={() => setScenePreset(sp.id)}
                              className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                                scenePreset === sp.id
                                  ? 'border-[#38BDF8] bg-[#0C2D48] text-[#BAE6FD]'
                                  : 'border-[#242E3F] bg-[#0B0E14] text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              {sp.label}
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={outfitOverride}
                          onChange={(e) => setOutfitOverride(e.target.value)}
                          placeholder={`Ganti outfit khusus segmen ini (default: ${resolvedCharacterAnchor.outfit_en || 'sesuai KTP'})`}
                          className="w-full rounded border border-[#242E3F] bg-[#0B0E14] px-2 py-1 text-[11px] text-white placeholder-[#64748B] focus:outline-none focus:border-[#38BDF8]"
                        />
                        {(['front', 'left', 'right'] as CharacterRefAngle[]).some((a) => Boolean(charRefUrls[a])) && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <span className="text-[10px] text-[#94A3B8] mr-1">
                              Foto referensi (lampirkan di Flow/Gemini):
                            </span>
                            {CHARACTER_REF_ANGLES.filter((a) => Boolean(charRefUrls[a.id])).map((ang) => {
                              const url = charRefUrls[ang.id];
                              const file = charRefFiles[ang.id];
                              if (!url || !file) return null;
                              const safeName = resolvedCharacterAnchor.name
                                .toLowerCase()
                                .replace(/[^a-z0-9_-]+/g, '-');
                              const ext =
                                file.type === 'image/png'
                                  ? 'png'
                                  : file.type === 'image/webp'
                                  ? 'webp'
                                  : 'jpg';
                              return (
                                <a
                                  key={ang.id}
                                  href={url}
                                  download={`${safeName}-${ang.id}.${ext}`}
                                  title={`Unduh foto ${ang.label} untuk dilampirkan`}
                                  className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#38BDF8] text-[10px] text-[#E2E8F0] transition-colors"
                                >
                                  <img
                                    src={url}
                                    alt={ang.label}
                                    className="w-5 h-5 rounded-sm object-cover"
                                  />
                                  <span>{ang.label}</span>
                                  <Download className="w-2.5 h-2.5 text-[#38BDF8]" />
                                </a>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {PROMPT_VISUAL_MOODS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPromptMood(m.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                          promptMood === m.id
                            ? 'border-[#EA580C] bg-[#EA580C]/15 text-white'
                            : 'border-[#242E3F] bg-[#11161F] text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Arahan Visual Tambahan (Opsional)
                    </label>
                    <input
                      type="text"
                      value={customIdea}
                      onChange={(e) => setCustomIdea(e.target.value)}
                      placeholder="Contoh: close-up tangan mengetik laptop di meja gelap dengan cahaya lampu meja hangat"
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>

                  {promptError && (
                    <div className="flex items-start gap-2 rounded border border-[#7F1D1D] bg-[#450A0A]/50 px-2.5 py-2 text-[11px] text-[#FECACA]">
                      <AlertCircle className="w-3.5 h-3.5 text-[#F87171] shrink-0 mt-0.5" />
                      <span>{promptError}</span>
                    </div>
                  )}

                  {visualTipId && (
                    <p className="text-[11px] text-[#94A3B8] border-t border-[#1F2735] pt-2">
                      {visualTipId}
                    </p>
                  )}
                </div>

                {/* Box 1: Google Flow / Veo Video Prompt */}
                <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      Prompt Video — Google Flow (Veo)
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowFixBar((v) => !v)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer ${
                          showFixBar
                            ? 'border-[#F59E0B] bg-[#451A03]/50 text-[#FDE68A]'
                            : 'border-[#242E3F] bg-[#11161F] hover:border-[#F59E0B] text-[#CBD5E1] hover:text-white'
                        }`}
                      >
                        <Wrench className="w-3 h-3" />
                        Perbaiki Prompt
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyPrompt('flow', flowPrompt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#EA580C] text-[11px] font-medium text-[#E2E8F0] hover:text-white transition-colors cursor-pointer"
                      >
                        {copiedTarget === 'flow' ? (
                          <Check className="w-3 h-3 text-[#4ADE80]" />
                        ) : (
                          <Copy className="w-3 h-3 text-[#EA580C]" />
                        )}
                        {copiedTarget === 'flow' ? 'Tersalin!' : 'Salin'}
                      </button>
                      <a
                        href="https://flow.google"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleCopyPrompt('flow', flowPrompt)}
                        title="Salin prompt & buka Google Flow di tab baru"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#EA580C]/50 bg-[#EA580C]/15 hover:bg-[#EA580C] text-[11px] font-semibold text-[#FDBA74] hover:text-white transition-colors"
                      >
                        <span>Buka Google Flow</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                  {showFixBar && (
                    <div className="rounded border border-[#92400E]/70 bg-[#1C1206] p-2.5 space-y-2">
                      <p className="text-[11px] text-[#FDE68A]">
                        Pilih kendala hasil render eksternal untuk merevisi prompt ini:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {PROMPT_FIX_ISSUES.map((issue) => (
                          <button
                            key={issue.id}
                            type="button"
                            onClick={() =>
                              setSelectedFixIssue((cur) => (cur === issue.id ? '' : issue.id))
                            }
                            className={`px-2 py-0.5 rounded text-[10px] font-medium border cursor-pointer ${
                              selectedFixIssue === issue.id
                                ? 'border-[#F59E0B] bg-[#F59E0B]/20 text-white'
                                : 'border-[#451A03] bg-[#0B0E14] text-[#CBD5E1] hover:text-white'
                            }`}
                          >
                            {issue.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={fixNote}
                          onChange={(e) => setFixNote(e.target.value)}
                          placeholder="Catatan tambahan (opsional, mis. kurangi gerak kamera)"
                          className="flex-1 rounded border border-[#451A03] bg-[#0B0E14] px-2.5 py-1 text-[11px] text-white placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]"
                        />
                        <button
                          type="button"
                          disabled={isGeneratingPrompts || (!selectedFixIssue && !fixNote.trim())}
                          onClick={() => handleRefinePromptsWithAi(true)}
                          className="inline-flex items-center justify-center gap-1 px-3 py-1 rounded bg-[#D97706] hover:bg-[#F59E0B] disabled:opacity-50 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
                        >
                          {isGeneratingPrompts ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Wrench className="w-3 h-3" />
                          )}
                          Revisi via AI
                        </button>
                      </div>
                    </div>
                  )}
                  <textarea
                    rows={4}
                    value={flowPrompt}
                    onChange={(e) => setFlowPrompt(e.target.value)}
                    className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-2 text-xs text-[#F1F5F9] leading-relaxed focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                {/* Box 2: Gemini Image Prompt */}
                <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      Prompt Gambar / Ilustrasi — Gemini
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyPrompt('gemini', geminiPrompt)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#38BDF8] text-[11px] font-medium text-[#E2E8F0] hover:text-white transition-colors cursor-pointer"
                      >
                        {copiedTarget === 'gemini' ? (
                          <Check className="w-3 h-3 text-[#4ADE80]" />
                        ) : (
                          <Copy className="w-3 h-3 text-[#38BDF8]" />
                        )}
                        {copiedTarget === 'gemini' ? 'Tersalin!' : 'Salin'}
                      </button>
                      <a
                        href="https://gemini.google.com/app"
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleCopyPrompt('gemini', geminiPrompt)}
                        title="Salin prompt & buka Gemini di tab baru"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#38BDF8]/50 bg-[#38BDF8]/15 hover:bg-[#0284C7] text-[11px] font-semibold text-[#7DD3FC] hover:text-white transition-colors"
                      >
                        <span>Buka Gemini</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={geminiPrompt}
                    onChange={(e) => setGeminiPrompt(e.target.value)}
                    className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-2 text-xs text-[#F1F5F9] leading-relaxed focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>

                {/* Apply suggested stock keywords + direct Pexels / Pixabay search */}
                <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <span className="block text-[10px] text-[#94A3B8]">
                        Kata Kunci Stok Disarankan (EN)
                      </span>
                      <span className="block text-xs font-mono text-white truncate">
                        {suggestedStock}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateBroll({ needed: true, stock_search_query_en: suggestedStock })
                      }
                      className="px-2.5 py-1.5 rounded border border-[#242E3F] bg-[#11161F] hover:border-[#EA580C] text-[11px] font-medium text-[#FDBA74] hover:text-white transition-colors cursor-pointer shrink-0"
                    >
                      Pakai ke Segmen
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#1F2735]">
                    <span className="text-[10px] text-[#94A3B8] mr-1">Cari video stok langsung:</span>
                    <a
                      href={suggestedPexelsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#14B8A6]/45 bg-[#14B8A6]/10 hover:bg-[#0D9488] text-[11px] font-medium text-[#5EEAD4] hover:text-white transition-colors"
                    >
                      <Search className="w-3 h-3" />
                      <span>Pexels</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                    <a
                      href={suggestedPixabayUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#22C55E]/45 bg-[#22C55E]/10 hover:bg-[#16A34A] text-[11px] font-medium text-[#86EFAC] hover:text-white transition-colors"
                    >
                      <Search className="w-3 h-3" />
                      <span>Pixabay</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                </div>

                {renderFavoriteToolsSection()}
              </div>
            ) : (
              <>
            {/* 1. Overlay Mode & Framing Controls */}
            <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <Layers className="w-3.5 h-3.5 text-[#38BDF8]" />
                  Mode Tampilan B-Roll
                </div>
                <div className="flex items-center p-0.5 rounded-md bg-[#11161F] border border-[#242E3F]">
                  <button
                    type="button"
                    onClick={() => updateOverlay({ mode: 'fullscreen' })}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      overlay.mode === 'fullscreen'
                        ? 'bg-[#1D2534] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <Maximize2 className="w-3 h-3" />
                    Layar Penuh
                  </button>
                  <button
                    type="button"
                    onClick={() => updateOverlay({ mode: 'overlay' })}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                      overlay.mode === 'overlay'
                        ? 'bg-[#EA580C] text-white'
                        : 'text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <PictureInPicture2 className="w-3 h-3" />
                    Overlay Mengambang
                  </button>
                </div>
              </div>

              {overlay.mode === 'overlay' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#1F2735]">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Posisi Overlay</label>
                    <select
                      value={overlay.position}
                      onChange={(e) =>
                        updateOverlay({ position: e.target.value as BRollOverlayPosition })
                      }
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    >
                      {OVERLAY_POSITIONS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                      <span>Ukuran Kartu / PIP</span>
                      <span className="font-mono tabular-nums text-white">
                        {Math.round(overlay.scale * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.35}
                      max={0.88}
                      step={0.02}
                      value={overlay.scale}
                      onChange={(e) => updateOverlay({ scale: Number(e.target.value) })}
                      className="w-full accent-[#EA580C] cursor-pointer mt-1.5"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                      <span>Opasitas</span>
                      <span className="font-mono tabular-nums text-white">
                        {Math.round(overlay.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.25}
                      max={1}
                      step={0.05}
                      value={overlay.opacity}
                      onChange={(e) => updateOverlay({ opacity: Number(e.target.value) })}
                      className="w-full accent-[#38BDF8] cursor-pointer mt-1.5"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 2. Motion Graphic Template & Text Fields */}
            <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
              <div>
                <label className="block text-[11px] text-[#94A3B8] mb-1">
                  Template Teks / Motion Graphic B-Roll
                </label>
                <select
                  value={tpl}
                  onChange={(e) => {
                    updateMg({ template: e.target.value as MotionGraphicTemplate });
                    handleRestartPreview();
                  }}
                  className="w-full rounded-md border border-[#242E3F] bg-[#11161F] px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                >
                  {MOTION_GRAPHIC_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {tpl !== 'none' && (
                <div className="space-y-3 pt-2 border-t border-[#1F2735]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">{kickerLabel}</label>
                      <input
                        type="text"
                        value={mg.kicker}
                        onChange={(e) => updateMg({ kicker: e.target.value })}
                        placeholder={
                          tpl === 'social_proof_card'
                            ? '@creator.id'
                            : tpl === 'dashboard_mockup'
                            ? 'analytics.app'
                            : 'DATA PASAR'
                        }
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">{titleLabel}</label>
                      <input
                        type="text"
                        value={mg.title}
                        onChange={(e) => updateMg({ title: e.target.value })}
                        placeholder="Tulis judul B-Roll..."
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>

                  {hasHighlightInput && (
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        {tpl === 'kinetic_quote'
                          ? 'Frasa Blok Highlight'
                          : isSearch
                          ? 'Hasil Teratas / Jawaban Sorotan'
                          : 'Teks Sorotan / Stabilo Kuning'}
                      </label>
                      <input
                        type="text"
                        value={mg.highlight_text}
                        onChange={(e) => updateMg({ highlight_text: e.target.value })}
                        placeholder="Frasa yang disorot..."
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  )}

                  {hasMetricInput && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">
                          {tpl === 'social_proof_card'
                            ? 'Angka Viral'
                            : tpl === 'donut_progress_metric'
                            ? 'Persentase Donat (mis. 84%)'
                            : tpl === 'step_progress_bar'
                            ? 'Posisi Langkah (mis. 2/4)'
                            : tpl === 'definition_card'
                            ? 'Cara Baca / Fonetik'
                            : tpl === 'news_article_clip'
                            ? 'Edisi / Tanggal'
                            : isSearch
                            ? 'Badge Jumlah Hasil'
                            : 'Angka / Metrik'}
                        </label>
                        <input
                          type="text"
                          value={mg.metric_value}
                          onChange={(e) => updateMg({ metric_value: e.target.value })}
                          placeholder={
                            tpl === 'donut_progress_metric'
                              ? '84%'
                              : tpl === 'step_progress_bar'
                              ? '2/4'
                              : tpl === 'definition_card'
                              ? '/re·ten·si/'
                              : isSearch
                              ? '1.4M hasil'
                              : '+240% / 24.8K'
                          }
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">
                          {isSearch ? 'Cuplikan Deskripsi' : 'Keterangan Metrik / Catatan'}
                        </label>
                        <input
                          type="text"
                          value={mg.metric_label}
                          onChange={(e) => updateMg({ metric_label: e.target.value })}
                          placeholder="Dalam 6 bulan"
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                    </div>
                  )}

                  {hasChartDirInput && (
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Arah Grafik</label>
                      <select
                        value={mg.chart_direction}
                        onChange={(e) =>
                          updateMg({ chart_direction: e.target.value as ChartDirection })
                        }
                        className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                      >
                        {CHART_DIRECTIONS.map((d) => (
                          <option key={d.value} value={d.value}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {isComparison && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">
                          {tpl === 'split_pros_cons'
                            ? 'Kolom Kontra / Mitos (pisahkan |)'
                            : 'Sisi Kiri'}
                        </label>
                        <input
                          type="text"
                          value={mg.compare_left}
                          onChange={(e) => updateMg({ compare_left: e.target.value })}
                          placeholder={
                            tpl === 'split_pros_cons'
                              ? 'Visual datar | Tanpa hook'
                              : 'Umum / Lama'
                          }
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">
                          {tpl === 'split_pros_cons'
                            ? 'Kolom Pro / Fakta (pisahkan |)'
                            : 'Sisi Kanan'}
                        </label>
                        <input
                          type="text"
                          value={mg.compare_right}
                          onChange={(e) => updateMg({ compare_right: e.target.value })}
                          placeholder={
                            tpl === 'split_pros_cons'
                              ? 'Hook kuat | B-Roll dinamis'
                              : 'Strategi / Baru'
                          }
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                    </div>
                  )}

                  {isChat && (
                    <div className="space-y-2.5">
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">
                          Pesan Masuk (Balon Kiri)
                        </label>
                        <input
                          type="text"
                          value={mg.compare_left}
                          onChange={(e) => updateMg({ compare_left: e.target.value })}
                          placeholder="Pesan pertanyaan..."
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">
                          Balasan Utama (Balon Kanan · Sorot)
                        </label>
                        <input
                          type="text"
                          value={mg.highlight_text}
                          onChange={(e) => updateMg({ highlight_text: e.target.value })}
                          placeholder="Jawaban utama..."
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">
                          Balasan Penutup (Opsional)
                        </label>
                        <input
                          type="text"
                          value={mg.compare_right}
                          onChange={(e) => updateMg({ compare_right: e.target.value })}
                          placeholder="Respons lanjutan..."
                          className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                    </div>
                  )}

                  {isThreeStep && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-[#94A3B8] mb-1">
                            {tpl === 'roadmap_timeline'
                              ? 'Tahap 01'
                              : isCollage
                              ? 'Label Foto Kiri'
                              : 'Poin 1'}
                          </label>
                          <input
                            type="text"
                            value={mg.compare_left}
                            onChange={(e) => updateMg({ compare_left: e.target.value })}
                            placeholder="Langkah pertama..."
                            className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#94A3B8] mb-1">
                            {tpl === 'roadmap_timeline'
                              ? 'Tahap 02 (Sorotan)'
                              : isCollage
                              ? 'Label Foto Utama'
                              : 'Poin 2 (Sorotan)'}
                          </label>
                          <input
                            type="text"
                            value={mg.highlight_text}
                            onChange={(e) => updateMg({ highlight_text: e.target.value })}
                            placeholder="Langkah kedua..."
                            className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-[#FDE047] focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#94A3B8] mb-1">
                            {tpl === 'roadmap_timeline'
                              ? 'Tahap 03'
                              : isCollage
                              ? 'Label Foto Kanan'
                              : 'Poin 3'}
                          </label>
                          <input
                            type="text"
                            value={mg.compare_right}
                            onChange={(e) => updateMg({ compare_right: e.target.value })}
                            placeholder="Langkah ketiga..."
                            className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      </div>
                      {isCollage && (
                        <div>
                          <label className="block text-[11px] text-[#94A3B8] mb-1">
                            Teks Stempel Bukti (Misal TERBUKTI / +320%)
                          </label>
                          <input
                            type="text"
                            value={mg.metric_value}
                            onChange={(e) => updateMg({ metric_value: e.target.value })}
                            placeholder="TERBUKTI"
                            className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs font-mono text-[#FCA5A5] focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 3. Stock Query, Custom Media & Timing Reset */}
            <div className="rounded-lg border border-[#1F2735] bg-[#0B0E14] p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">
                    Kata Kunci Video Stok (Inggris)
                  </label>
                  <input
                    type="text"
                    value={segment.b_roll.stock_search_query_en}
                    onChange={(e) => updateBroll({ stock_search_query_en: e.target.value })}
                    placeholder="close up smartphone screen night"
                    className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                  />
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setModalTab('stock')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#38BDF8]/50 bg-[#38BDF8]/15 hover:bg-[#0284C7] text-[10px] font-medium text-[#7DD3FC] hover:text-white transition-colors cursor-pointer"
                    >
                      <Search className="w-2.5 h-2.5" />
                      <span>Cari Stok di Aplikasi</span>
                    </button>
                    <a
                      href={pexelsSearchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Cari "${activeStockQuery}" di Pexels Video`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#14B8A6]/45 bg-[#14B8A6]/10 hover:bg-[#0D9488] text-[10px] font-medium text-[#5EEAD4] hover:text-white transition-colors"
                    >
                      <Search className="w-2.5 h-2.5" />
                      <span>Cari Pexels</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                    <a
                      href={pixabaySearchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Cari "${activeStockQuery}" di Pixabay Video`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#22C55E]/45 bg-[#22C55E]/10 hover:bg-[#16A34A] text-[10px] font-medium text-[#86EFAC] hover:text-white transition-colors"
                    >
                      <Search className="w-2.5 h-2.5" />
                      <span>Cari Pixabay</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">
                    Media B-Roll Kustom (Foto / Video)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/*,image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      if (file) {
                        onAttachBroll(segment.segment_id, file);
                        if (!segment.b_roll.needed) {
                          updateBroll({ needed: true });
                        }
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  {attachedAsset ? (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[#166534] bg-[#0B2416] text-xs text-[#86EFAC]">
                      <span className="truncate font-mono text-[11px]">
                        {attachedAsset.file.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAttachBroll(segment.segment_id, null)}
                        className="text-[#86EFAC] hover:text-white cursor-pointer shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded border border-dashed border-[#2A3548] hover:border-[#475569] bg-[#11161F] text-xs text-[#CBD5E1] transition-colors cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Unggah Foto / Video B-Roll
                    </button>
                  )}
                </div>
              </div>

              {renderFavoriteToolsSection()}

              {brollWin.isTrimmed && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1F2735] text-[11px] text-[#94A3B8]">
                  <span>
                    Durasi B-Roll dipangkas: {brollWin.offset.toFixed(2)}s – {brollWin.end.toFixed(2)}s
                    (dari {segment.duration.toFixed(2)}s)
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBroll({ timing: undefined })}
                    className="inline-flex items-center gap-1 text-[#FDBA74] hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Kembalikan Penuh
                  </button>
                </div>
              )}
            </div>
              </>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#1F2735] bg-[#0E131B] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[#64748B]">
            Perubahan langsung tampil di Monitor Pratinjau &amp; hasil Render Video.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
