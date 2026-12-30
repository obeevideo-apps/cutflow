import React, { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Copy,
  Check,
  Download,
  Upload,
  UserRound,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import {
  buildPromptAnchorEn,
  generateCharacterId,
  parseImportedCharacterJson,
  type CharacterProfile,
} from '../utils/characterLibrary';

interface CharacterLibraryModalProps {
  open: boolean;
  onClose: () => void;
  profiles: CharacterProfile[];
  activeCharacterId?: string | null;
  onSaveProfiles: (next: CharacterProfile[]) => void;
  onSelectActiveCharacter?: (profile: CharacterProfile | null) => void;
}

interface DraftState {
  id: string;
  name: string;
  brand_tag: string;
  appearance_en: string;
  hair_en: string;
  default_outfit_en: string;
  visual_tone_en: string;
  prompt_anchor_en: string;
  manualAnchor: boolean;
}

function emptyDraft(): DraftState {
  return {
    id: generateCharacterId(),
    name: '',
    brand_tag: '',
    appearance_en: '',
    hair_en: '',
    default_outfit_en: '',
    visual_tone_en: 'natural Indonesian daylight, candid smartphone realism',
    prompt_anchor_en: '',
    manualAnchor: false,
  };
}

function draftFromProfile(p: CharacterProfile): DraftState {
  const auto = buildPromptAnchorEn(p);
  return {
    id: p.id,
    name: p.name,
    brand_tag: p.brand_tag || '',
    appearance_en: p.appearance_en,
    hair_en: p.hair_en,
    default_outfit_en: p.default_outfit_en,
    visual_tone_en: p.visual_tone_en,
    prompt_anchor_en: p.prompt_anchor_en,
    manualAnchor: Boolean(p.prompt_anchor_en && p.prompt_anchor_en !== auto),
  };
}

export function CharacterLibraryModal({
  open,
  onClose,
  profiles,
  activeCharacterId,
  onSaveProfiles,
  onSelectActiveCharacter,
}: CharacterLibraryModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftState>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [importMode, setImportMode] = useState(false);
  const [importText, setImportText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setNotice(null);
    setImportMode(false);
    setImportText('');
    const initial =
      (activeCharacterId && profiles.find((p) => p.id === activeCharacterId)) ||
      profiles[0] ||
      null;
    if (initial) {
      setSelectedId(initial.id);
      setDraft(draftFromProfile(initial));
    } else {
      setSelectedId(null);
      setDraft(emptyDraft());
    }
  }, [open, activeCharacterId]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const updateDraftField = (
    field: keyof Omit<DraftState, 'id' | 'manualAnchor'>,
    value: string
  ) => {
    setDraft((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'prompt_anchor_en') {
        next.manualAnchor = true;
      } else if (!prev.manualAnchor) {
        next.prompt_anchor_en = buildPromptAnchorEn(next);
      }
      return next;
    });
  };

  const handleRebuildAnchor = () => {
    setDraft((prev) => ({
      ...prev,
      manualAnchor: false,
      prompt_anchor_en: buildPromptAnchorEn(prev),
    }));
  };

  const handleNew = () => {
    setSelectedId(null);
    setDraft(emptyDraft());
    setImportMode(false);
    setError(null);
    setNotice(null);
  };

  const handlePick = (p: CharacterProfile) => {
    setSelectedId(p.id);
    setDraft(draftFromProfile(p));
    setImportMode(false);
    setError(null);
    setNotice(null);
  };

  const handleSave = () => {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      setError('Isi nama karakter terlebih dahulu.');
      return;
    }
    const anchor =
      draft.prompt_anchor_en.trim() || buildPromptAnchorEn(draft);
    const saved: CharacterProfile = {
      id: selectedId || draft.id || generateCharacterId(),
      name: cleanName,
      ...(draft.brand_tag.trim() ? { brand_tag: draft.brand_tag.trim() } : {}),
      appearance_en: draft.appearance_en.trim(),
      hair_en: draft.hair_en.trim(),
      default_outfit_en: draft.default_outfit_en.trim(),
      visual_tone_en: draft.visual_tone_en.trim(),
      prompt_anchor_en: anchor,
      updated_at: new Date().toISOString(),
    };

    const exists = profiles.some((p) => p.id === saved.id);
    const next = exists
      ? profiles.map((p) => (p.id === saved.id ? saved : p))
      : [saved, ...profiles];

    onSaveProfiles(next);
    setSelectedId(saved.id);
    setDraft(draftFromProfile(saved));
    setError(null);
    setNotice('KTP Visual karakter tersimpan di perangkat.');
    window.setTimeout(() => setNotice(null), 2200);
  };

  const handleDelete = (id: string) => {
    const next = profiles.filter((p) => p.id !== id);
    onSaveProfiles(next);
    if (activeCharacterId === id) {
      onSelectActiveCharacter?.(null);
    }
    if (selectedId === id) {
      if (next[0]) {
        setSelectedId(next[0].id);
        setDraft(draftFromProfile(next[0]));
      } else {
        setSelectedId(null);
        setDraft(emptyDraft());
      }
    }
  };

  const handleCopyAnchor = async (p: CharacterProfile) => {
    try {
      await navigator.clipboard.writeText(p.prompt_anchor_en);
      setCopiedId(p.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === p.id ? null : cur)), 1600);
    } catch {
      // Ignore clipboard denial
    }
  };

  const handleExportJson = () => {
    const payload = JSON.stringify({ characters: profiles }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cutflow-characters.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleApplyImport = () => {
    try {
      const imported = parseImportedCharacterJson(importText);
      const merged = [...profiles];
      for (const item of imported) {
        const idx = merged.findIndex((p) => p.id === item.id);
        if (idx >= 0) merged[idx] = item;
        else merged.unshift(item);
      }
      onSaveProfiles(merged);
      setSelectedId(imported[0].id);
      setDraft(draftFromProfile(imported[0]));
      setImportMode(false);
      setImportText('');
      setError(null);
      setNotice(`${imported.length} karakter berhasil diimpor.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Format JSON karakter tidak valid.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="KTP Visual Karakter"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-[#242E3F] bg-[#0B0E14] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#1F2735] bg-[#11161F] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <UserRound className="w-4 h-4 text-[#EA580C] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">
                KTP Visual Karakter
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                Simpan lokal di browser · otomatis disuntikkan ke tab Prompt AI B-Roll
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setImportMode((v) => !v);
                setError(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[11px] text-[#CBD5E1] hover:text-white cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span className="hidden sm:inline">Impor JSON</span>
            </button>
            {profiles.length > 0 && (
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#242E3F] bg-[#0B0E14] hover:border-[#475569] text-[11px] text-[#CBD5E1] hover:text-white cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span className="hidden sm:inline">Ekspor</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="p-1.5 rounded text-[#94A3B8] hover:text-white hover:bg-[#1D2534] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          {/* Left: Character List */}
          <div className="sm:w-60 shrink-0 border-b sm:border-b-0 sm:border-r border-[#1F2735] bg-[#0D1219] flex flex-col max-h-44 sm:max-h-none">
            <div className="p-2.5 border-b border-[#1F2735]">
              <button
                type="button"
                onClick={handleNew}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Karakter Baru
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {profiles.length === 0 ? (
                <p className="px-2 py-4 text-[11px] text-[#64748B] text-center leading-relaxed">
                  Belum ada karakter. Buat profil host agar prompt Flow & Gemini tetap konsisten.
                </p>
              ) : (
                profiles.map((p) => {
                  const active = p.id === selectedId && !importMode;
                  const isLinked = p.id === activeCharacterId;
                  return (
                    <div
                      key={p.id}
                      onClick={() => handlePick(p)}
                      className={`group rounded-lg px-2.5 py-2 border cursor-pointer transition-colors ${
                        active
                          ? 'border-[#EA580C] bg-[#161D29] text-white'
                          : 'border-transparent hover:bg-[#141A24] text-[#CBD5E1]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{p.name}</p>
                          <p className="text-[10px] text-[#64748B] truncate">
                            {p.brand_tag || 'Umum'}
                            {isLinked ? ' · Dipakai proyek' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyAnchor(p);
                            }}
                            title="Salin Prompt Anchor"
                            className="p-1 rounded text-[#64748B] hover:text-white cursor-pointer"
                          >
                            {copiedId === p.id ? (
                              <Check className="w-3 h-3 text-[#4ADE80]" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(p.id);
                            }}
                            title="Hapus karakter"
                            className="p-1 rounded text-[#64748B] hover:text-[#F87171] cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Editor or JSON Import */}
          <div className="flex-1 min-w-0 overflow-y-auto p-4 space-y-3">
            {error && (
              <div className="flex items-start gap-2 rounded border border-[#7F1D1D] bg-[#450A0A]/50 px-3 py-2 text-xs text-[#FECACA]">
                <AlertCircle className="w-3.5 h-3.5 text-[#F87171] shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="rounded border border-[#166534] bg-[#052E16]/60 px-3 py-2 text-xs text-[#86EFAC]">
                {notice}
              </div>
            )}

            {importMode ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-white mb-1">
                    Tempel JSON Karakter (1 profil atau array `characters`)
                  </label>
                  <textarea
                    rows={10}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder='{"name":"Lalu Mahendra","brand_tag":"MARKETEAM","appearance_en":"Indonesian man in late 30s, warm friendly eyes, medium build","hair_en":"short neat black hair","default_outfit_en":"plain dark navy crew neck t-shirt","visual_tone_en":"natural Indonesian daylight"}'
                    className="w-full rounded-md border border-[#242E3F] bg-[#11161F] p-2.5 text-xs font-mono text-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setImportMode(false)}
                    className="px-3 py-1.5 rounded border border-[#242E3F] text-xs text-[#CBD5E1] hover:text-white cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyImport}
                    className="px-3.5 py-1.5 rounded bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white cursor-pointer"
                  >
                    Terapkan Impor
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Nama Karakter / Host *
                    </label>
                    <input
                      type="text"
                      value={draft.name}
                      onChange={(e) => updateDraftField('name', e.target.value)}
                      placeholder="Contoh: Lalu Mahendra"
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Tag Brand MARKETEAM (Opsional)
                    </label>
                    <input
                      type="text"
                      value={draft.brand_tag}
                      onChange={(e) => updateDraftField('brand_tag', e.target.value)}
                      placeholder="Contoh: MARKETEAM / OBEE"
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">
                    Ciri Fisik Utama (Bahasa Inggris — paling akurat untuk Flow/Veo)
                  </label>
                  <input
                    type="text"
                    value={draft.appearance_en}
                    onChange={(e) => updateDraftField('appearance_en', e.target.value)}
                    placeholder="Indonesian man late 30s, medium build, warm olive skin, subtle facial hair"
                    className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Gaya Rambut (EN)
                    </label>
                    <input
                      type="text"
                      value={draft.hair_en}
                      onChange={(e) => updateDraftField('hair_en', e.target.value)}
                      placeholder="short neat dark hair, slight side fade"
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Outfit Default (EN)
                    </label>
                    <input
                      type="text"
                      value={draft.default_outfit_en}
                      onChange={(e) => updateDraftField('default_outfit_en', e.target.value)}
                      placeholder="plain charcoal crew neck t-shirt"
                      className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">
                    Tone Visual / Kamera (EN)
                  </label>
                  <input
                    type="text"
                    value={draft.visual_tone_en}
                    onChange={(e) => updateDraftField('visual_tone_en', e.target.value)}
                    placeholder="natural Indonesian daylight, candid smartphone realism"
                    className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-[11px] font-medium text-[#CBD5E1]">
                      Prompt Anchor Final (Otomatis & bisa diedit manual)
                    </label>
                    <button
                      type="button"
                      onClick={handleRebuildAnchor}
                      className="inline-flex items-center gap-1 text-[10px] text-[#F97316] hover:text-[#FDBA74] cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      Susun Ulang Otomatis
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={draft.prompt_anchor_en}
                    onChange={(e) => updateDraftField('prompt_anchor_en', e.target.value)}
                    placeholder="Terisi otomatis dari ciri fisik, rambut, outfit, dan tone visual..."
                    className="w-full rounded border border-[#242E3F] bg-[#11161F] px-2.5 py-2 text-xs text-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#1F2735]">
                  {onSelectActiveCharacter && selectedId && (
                    <button
                      type="button"
                      onClick={() => {
                        const chosen = profiles.find((p) => p.id === selectedId);
                        if (chosen) {
                          onSelectActiveCharacter(chosen);
                          onClose();
                        }
                      }}
                      className="px-3 py-1.5 rounded border border-[#0284C7] bg-[#0C2D48] hover:bg-[#0E3A5D] text-xs font-medium text-[#BAE6FD] cursor-pointer"
                    >
                      Gunakan di Proyek Ini
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSave}
                    className="px-4 py-1.5 rounded bg-[#EA580C] hover:bg-[#F97316] text-xs font-semibold text-white cursor-pointer"
                  >
                    {selectedId ? 'Simpan Perubahan' : 'Simpan Karakter'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
