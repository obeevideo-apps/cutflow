import type { CharacterAnchorRef, EditingPlan } from '../types/editor';

export const CHARACTER_STORAGE_KEY = 'cutflow_character_profiles_v1';

export interface CharacterProfile {
  id: string;
  name: string;
  brand_tag?: string;
  appearance_en: string;
  hair_en: string;
  default_outfit_en: string;
  visual_tone_en: string;
  prompt_anchor_en: string;
  updated_at: string;
}

export function generateCharacterId(): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `char_${Date.now().toString(36)}_${rand}`;
}

export function buildPromptAnchorEn(parts: {
  name?: string;
  appearance_en?: string;
  hair_en?: string;
  default_outfit_en?: string;
  visual_tone_en?: string;
}): string {
  const segments: string[] = [];
  const appearance = (parts.appearance_en || '').trim().replace(/[.]+$/, '');
  const hair = (parts.hair_en || '').trim().replace(/[.]+$/, '');
  const outfit = (parts.default_outfit_en || '').trim().replace(/[.]+$/, '');
  const tone = (parts.visual_tone_en || '').trim().replace(/[.]+$/, '');

  if (appearance) segments.push(appearance);
  if (hair) segments.push(`hair: ${hair}`);
  if (outfit) segments.push(`wearing ${outfit}`);
  if (tone) segments.push(`visual tone: ${tone}`);

  if (segments.length === 0 && parts.name?.trim()) {
    return `Consistent recurring host ${parts.name.trim()}`;
  }
  return segments.join(', ');
}

export function normalizeCharacterProfile(raw: unknown): CharacterProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const name = String(obj.name ?? '').trim().slice(0, 80);
  if (!name) return null;

  const id = String(obj.id ?? '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || generateCharacterId();
  const brandTag = String(obj.brand_tag ?? '').trim().slice(0, 60);
  const appearanceEn = String(obj.appearance_en ?? '').trim().slice(0, 400);
  const hairEn = String(obj.hair_en ?? '').trim().slice(0, 200);
  const defaultOutfitEn = String(obj.default_outfit_en ?? '').trim().slice(0, 240);
  const visualToneEn = String(obj.visual_tone_en ?? '').trim().slice(0, 240);
  const rawAnchor = String(obj.prompt_anchor_en ?? '').trim().slice(0, 700);
  const promptAnchorEn =
    rawAnchor ||
    buildPromptAnchorEn({
      name,
      appearance_en: appearanceEn,
      hair_en: hairEn,
      default_outfit_en: defaultOutfitEn,
      visual_tone_en: visualToneEn,
    });

  return {
    id,
    name,
    ...(brandTag ? { brand_tag: brandTag } : {}),
    appearance_en: appearanceEn,
    hair_en: hairEn,
    default_outfit_en: defaultOutfitEn,
    visual_tone_en: visualToneEn,
    prompt_anchor_en: promptAnchorEn,
    updated_at: String(obj.updated_at ?? new Date().toISOString()),
  };
}

export function normalizeCharacterAnchorRef(raw: unknown): CharacterAnchorRef | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id ?? '').trim().slice(0, 64);
  const name = String(obj.name ?? '').trim().slice(0, 80);
  const anchor = String(obj.prompt_anchor_en ?? '').trim().slice(0, 700);
  if (!id || !name || !anchor) return undefined;
  const brandTag = String(obj.brand_tag ?? '').trim().slice(0, 60);
  const outfitEn = String(obj.outfit_en ?? '').trim().slice(0, 240);
  return {
    id,
    name,
    ...(brandTag ? { brand_tag: brandTag } : {}),
    prompt_anchor_en: anchor,
    ...(outfitEn ? { outfit_en: outfitEn } : {}),
  };
}

export function toCharacterAnchorRef(
  profile: CharacterProfile,
  outfitOverride?: string
): CharacterAnchorRef {
  const effectiveOutfit = (outfitOverride ?? '').trim() || profile.default_outfit_en.trim();
  return {
    id: profile.id,
    name: profile.name,
    ...(profile.brand_tag?.trim() ? { brand_tag: profile.brand_tag.trim() } : {}),
    prompt_anchor_en: profile.prompt_anchor_en.trim(),
    ...(effectiveOutfit ? { outfit_en: effectiveOutfit } : {}),
  };
}

export function loadCharacterProfiles(): CharacterProfile[] {
  try {
    const raw = window.localStorage.getItem(CHARACTER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => normalizeCharacterProfile(item))
      .filter((item): item is CharacterProfile => item !== null);
  } catch {
    return [];
  }
}

export function saveCharacterProfiles(profiles: CharacterProfile[]): boolean {
  try {
    window.localStorage.setItem(CHARACTER_STORAGE_KEY, JSON.stringify(profiles));
    return true;
  } catch {
    return false;
  }
}

/**
 * Passively reads an optional `[Brand]` prefix created by MARKETEAM bridge
 * inside `plan.video_summary` without modifying `marketeamBridge.ts` at all.
 */
export function extractBrandTagFromPlan(plan?: EditingPlan | null): string {
  const summary = (plan?.video_summary || '').trim();
  const match = summary.match(/^\[([^\]]{1,60})\]/);
  return match ? match[1].trim() : '';
}

/**
 * Finds the best matching character profile for a plan:
 * 1) Explicit `plan.character_profile.id` if still present in library
 * 2) Passive case-insensitive match between `character.brand_tag` and `[Brand]` in `plan.video_summary`
 */
export function findMatchingCharacterForPlan(
  plan: EditingPlan | null | undefined,
  profiles: CharacterProfile[]
): CharacterProfile | null {
  if (!profiles.length || !plan) return null;
  if (plan.character_profile?.id) {
    const byId = profiles.find((p) => p.id === plan.character_profile?.id);
    if (byId) return byId;
  }
  const brandTag = extractBrandTagFromPlan(plan).toLowerCase();
  if (!brandTag) return null;
  return (
    profiles.find((p) => {
      const candidate = (p.brand_tag || '').trim().toLowerCase();
      return Boolean(candidate) && (candidate === brandTag || brandTag.includes(candidate) || candidate.includes(brandTag));
    }) ?? null
  );
}

export function parseImportedCharacterJson(rawText: string): CharacterProfile[] {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).characters)
    ? ((parsed as Record<string, unknown>).characters as unknown[])
    : [parsed];

  const valid = items
    .map((item) => normalizeCharacterProfile(item))
    .filter((item): item is CharacterProfile => item !== null);
  if (valid.length === 0) {
    throw new Error('JSON karakter tidak valid: minimal harus memiliki field "name".');
  }
  return valid;
}

export const CHARACTER_REF_ANGLES: Array<{
  id: 'front' | 'left' | 'right';
  label: string;
  hint: string;
}> = [
  { id: 'front', label: 'Tampak Depan', hint: 'Wajah lurus, cahaya merata' },
  { id: 'left', label: 'Samping Kiri', hint: 'Profil 45°–90° kiri' },
  { id: 'right', label: 'Samping Kanan', hint: 'Profil 45°–90° kanan' },
];

/**
 * Downscales a photo to <= 1024px JPEG inside the browser so Vision analysis
 * is fast, accurate, and stays well inside API payload limits.
 */
export async function resizeImageForVisionBase64(
  file: File,
  maxSide = 1024,
  quality = 0.84
): Promise<{ mimeType: string; dataBase64: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kanvas browser tidak tersedia.');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) throw new Error('Gagal mengompresi foto.');
    return {
      mimeType: 'image/jpeg',
      dataBase64: dataUrl.slice(commaIdx + 1),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

