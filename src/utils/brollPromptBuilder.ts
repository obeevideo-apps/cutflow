import type { CharacterAnchorRef, EditSegment, StyleProfile } from '../types/editor';

export type PromptVisualMood =
  | 'handheld_ugc'
  | 'cinematic_dark'
  | 'documentary_editorial'
  | 'tech_isometric'
  | 'minimal_studio';

export const PROMPT_VISUAL_MOODS: Array<{
  id: PromptVisualMood;
  label: string;
  flowLook: string;
  geminiLook: string;
}> = [
  {
    id: 'handheld_ugc',
    label: 'Kamera HP Natural',
    flowLook:
      'authentic handheld smartphone video aesthetic, natural Indonesian daylight from window or soft ambient indoor light, candid unpolished realism, slight organic camera breathing, true-to-life skin texture, realistic smartphone depth of field',
    geminiLook:
      'authentic candid smartphone photograph, natural ambient daylight, realistic unretouched skin texture, real-world slightly imperfect background, natural framing, zero studio sheen, zero embedded text',
  },
  {
    id: 'cinematic_dark',
    label: 'Sinematik Gelap',
    flowLook:
      'moody high-contrast studio lighting, deep obsidian shadows, warm amber and subtle teal rim light, anamorphic 35mm cinema lens, shallow depth of field, filmic color grade',
    geminiLook:
      'moody editorial dark aesthetic, deep charcoal background, warm rim lighting, ultra-sharp focal subject, subtle film grain, zero embedded text',
  },
  {
    id: 'documentary_editorial',
    label: 'Dokumenter Editorial',
    flowLook:
      'authentic documentary 35mm Leica cinematography, natural directional window light, rich organic textures, handheld micro-movement, muted editorial color palette',
    geminiLook:
      'high-contrast documentary editorial photography, Leica 35mm style, natural dramatic shadows, tactile paper and real-world textures, clean composition',
  },
  {
    id: 'tech_isometric',
    label: '3D Tech / Analitik',
    flowLook:
      'sleek futuristic dark glass and brushed metallic 3D scene, crisp volumetric light beams, smooth orbital camera drift, precision studio reflections, modern fintech visual language',
    geminiLook:
      'clean 3D isometric studio render on matte dark slate, sleek glass and anodized metal accents, subtle rim glow, minimalist data aesthetic, no readable text',
  },
  {
    id: 'minimal_studio',
    label: 'Studio Minimalis',
    flowLook:
      'clean minimalist commercial studio lighting, soft diffused key light, uncluttered architectural geometry, crisp subject separation, smooth motorized slider motion',
    geminiLook:
      'minimalist commercial studio still, clean neutral backdrop, soft diffused directional lighting, sharp editorial framing, uncluttered negative space',
  },
];

export type SceneActionPresetId =
  | 'none'
  | 'talking_head'
  | 'working_desk'
  | 'holding_product'
  | 'walking_candid'
  | 'pose_reference';

export const SCENE_ACTION_PRESETS: Array<{
  id: SceneActionPresetId;
  label: string;
  directiveEn: string;
}> = [
  { id: 'none', label: 'Otomatis', directiveEn: '' },
  {
    id: 'talking_head',
    label: 'Ngomong ke Kamera',
    directiveEn: 'speaking naturally directly to camera with subtle expressive hand gestures and genuine eye contact',
  },
  {
    id: 'working_desk',
    label: 'Suasana Kerja',
    directiveEn: 'focused working at a real desk with laptop, notebook, and coffee cup in natural workspace environment',
  },
  {
    id: 'holding_product',
    label: 'Pegang Produk',
    directiveEn: 'casually holding and showcasing the featured product naturally toward camera with realistic fingers and grip',
  },
  {
    id: 'walking_candid',
    label: 'Candid Jalan',
    directiveEn: 'candid waist-up walking shot in an authentic everyday street or cafe setting looking relaxed and natural',
  },
  {
    id: 'pose_reference',
    label: 'Tiru Pose Referensi',
    directiveEn: 'matching the exact body posture and framing angle from the attached reference photo while keeping natural expression',
  },
];

export type PromptFixIssueId =
  | 'face_drift'
  | 'stiff_pose'
  | 'too_cgi'
  | 'bad_hands_product'
  | 'text_leak';

export const PROMPT_FIX_ISSUES: Array<{
  id: PromptFixIssueId;
  label: string;
  directiveEn: string;
}> = [
  {
    id: 'face_drift',
    label: 'Wajah berubah',
    directiveEn:
      'Lock exact facial identity, bone structure, skin tone, and hairstyle strictly matching the character anchor from first frame to last; avoid morphing or shifting face angle too rapidly.',
  },
  {
    id: 'stiff_pose',
    label: 'Gerakan kaku',
    directiveEn:
      'Add natural micro-expressions, subtle blinking, relaxed shoulder posture, organic breathing, and fluid everyday hand movement.',
  },
  {
    id: 'too_cgi',
    label: 'Terlalu CGI',
    directiveEn:
      'Remove glossy AI sheen; enforce natural handheld smartphone grain, authentic skin pores, slightly imperfect real-world lighting, and candid unretouched realism.',
  },
  {
    id: 'bad_hands_product',
    label: 'Tangan / produk aneh',
    directiveEn:
      'Keep hands relaxed and naturally proportioned with five clear fingers; simplify grip on object and avoid rapid hand-crossing in front of face.',
  },
  {
    id: 'text_leak',
    label: 'Muncul teks acak',
    directiveEn:
      'Strictly zero visible text, letters, logos, captions, UI badges, or watermarks anywhere in the frame.',
  },
];

export interface GeneratedBRollPrompts {
  flowVeoPrompt: string;
  geminiImagePrompt: string;
  stockKeywordsEn: string;
  visualDirectionId: string;
}

function cameraMovementDirective(type: EditSegment['camera_motion']['type']): string {
  switch (type) {
    case 'zoom_in':
      return 'smooth slow dolly push-in toward the focal subject';
    case 'zoom_out':
      return 'controlled slow pull-back revealing surrounding environment';
    case 'shake':
      return 'energetic close-up handheld micro-motion';
    case 'glitch':
      return 'dynamic kinetic whip-pan cut into sharp detail';
    default:
      return 'steady motorized slider tracking shot';
  }
}

export function deriveExpressionHintFromMood(mood?: string): string {
  const m = (mood || '').toLowerCase();
  if (/(antusias|semangat|excited|hype|energik)/.test(m)) {
    return 'engaged enthusiastic expression, slight bright smile, energetic natural pacing';
  }
  if (/(tegas|serius|urgent|warning|hook|marah|kaget|tajam)/.test(m)) {
    return 'focused intense expression, raised eyebrow emphasis, confident direct gaze';
  }
  if (/(hangat|ramah|story|reflektif|tenang|empati|santai)/.test(m)) {
    return 'warm approachable expression, gentle reflective nod, relaxed conversational energy';
  }
  if (/(lucu|humoris|playful|sarkas)/.test(m)) {
    return 'subtle amused smirk, lively expressive brows, playful natural delivery';
  }
  return 'calm confident conversational expression with natural blinking and eye contact';
}

function cleanSubjectPhrase(segment: EditSegment): string {
  const stock = (segment.b_roll.stock_search_query_en || '').trim();
  if (stock) return stock;
  const excerpt = (segment.transcript_excerpt || '').trim();
  const caption = (segment.caption.text || '').trim();
  const raw = excerpt || caption || 'focused creator workspace and glowing monitor';
  return raw.replace(/["\n\r]+/g, ' ').slice(0, 140);
}

export function buildDeterministicBRollPrompts(params: {
  segment: EditSegment;
  aspectMode: '16:9' | '9:16';
  mood: PromptVisualMood;
  selectedStyle?: string;
  styleProfile?: StyleProfile;
  characterAnchor?: CharacterAnchorRef | null;
  scenePreset?: SceneActionPresetId;
  outfitOverride?: string;
}): GeneratedBRollPrompts {
  const {
    segment,
    aspectMode,
    mood,
    selectedStyle,
    styleProfile,
    characterAnchor,
    scenePreset = 'none',
    outfitOverride,
  } = params;
  const moodMeta = PROMPT_VISUAL_MOODS.find((m) => m.id === mood) || PROMPT_VISUAL_MOODS[0];
  const sceneMeta = SCENE_ACTION_PRESETS.find((s) => s.id === scenePreset);
  const subject = cleanSubjectPhrase(segment);
  const visualNote = (segment.b_roll.visual_note || '').trim();
  const cameraMove =
    mood === 'handheld_ugc' && segment.camera_motion.type === 'static'
      ? 'authentic subtle handheld smartphone movement'
      : cameraMovementDirective(segment.camera_motion.type);
  const ratioLabel = aspectMode === '9:16' ? '9:16 vertical portrait framing' : '16:9 widescreen cinematic framing';
  const durationLabel = `${Math.max(2, Math.round(segment.duration))}s continuous ${characterAnchor ? 'scene shot' : 'B-roll shot'}`;
  const accentHint =
    mood === 'handheld_ugc'
      ? 'true-to-life natural color balance'
      : styleProfile?.highlight_color
      ? `subtle ${styleProfile.highlight_color} accent highlights`
      : 'subtle warm gold accent highlights';

  const contextAddon =
    visualNote && !visualNote.toLowerCase().includes('motion graphic')
      ? `, inspired by context: ${visualNote.slice(0, 120)}`
      : '';

  const effectiveOutfit = (outfitOverride || '').trim() || characterAnchor?.outfit_en?.trim() || '';
  const characterLine = characterAnchor?.prompt_anchor_en
    ? `Consistent subject (${characterAnchor.name}): ${characterAnchor.prompt_anchor_en}${
        effectiveOutfit && !characterAnchor.prompt_anchor_en.toLowerCase().includes(effectiveOutfit.toLowerCase())
          ? `, wearing ${effectiveOutfit}`
          : ''
      }.`
    : '';
  const sceneLine = sceneMeta?.directiveEn ? `Action / Pose: ${sceneMeta.directiveEn}.` : '';
  const expressionLine = characterAnchor
    ? `Expression & delivery: ${deriveExpressionHintFromMood(segment.intonation_mood)}.`
    : '';

  const flowVeoPrompt = [
    `${durationLabel} in ${ratioLabel}.`,
    characterLine,
    sceneLine,
    `Scene context: ${subject}${contextAddon}.`,
    expressionLine,
    `Camera motion: ${cameraMove}.`,
    `Visual style: ${moodMeta.flowLook}, ${accentHint}.`,
    `Keep upper-center and center framing clean for overlay/caption legibility, smooth 24fps natural motion, no on-screen text, no watermarks, no UI overlays.`,
  ]
    .filter(Boolean)
    .join(' ');

  const geminiImagePrompt = [
    characterAnchor
      ? `Create an authentic high-resolution photograph (${aspectMode} aspect ratio) featuring consistent subject (${characterAnchor.name}): ${characterAnchor.prompt_anchor_en}${
          effectiveOutfit && !characterAnchor.prompt_anchor_en.toLowerCase().includes(effectiveOutfit.toLowerCase())
            ? `, wearing ${effectiveOutfit}`
            : ''
        }.`
      : `Create a high-impact B-roll illustration / editorial photograph (${aspectMode} aspect ratio) depicting: ${subject}${contextAddon}.`,
    characterAnchor ? `Scene & action: ${sceneMeta?.directiveEn || subject}${contextAddon}.` : '',
    characterAnchor ? `Expression: ${deriveExpressionHintFromMood(segment.intonation_mood)}.` : '',
    `Style direction: ${moodMeta.geminiLook}, ${accentHint}${selectedStyle && mood !== 'handheld_ugc' ? `, tailored for ${selectedStyle.replace(/_/g, ' ')} video pacing` : ''}.`,
    `Compose with clean negative space so video captions stay legible, crisp focus, rich contrast, no text, no letters, no watermarks.`,
  ]
    .filter(Boolean)
    .join(' ');

  const stockKeywordsEn =
    segment.b_roll.stock_search_query_en.trim() ||
    subject
      .split(/\s+/)
      .slice(0, 5)
      .join(' ')
      .toLowerCase();

  const characterTip = characterAnchor ? ` Karakter ${characterAnchor.name} dikunci untuk konsistensi.` : '';
  const visualDirectionId =
    segment.b_roll.overlay?.mode === 'overlay'
      ? `Cocok dipasang sebagai B-Roll Overlay (${aspectMode}) selama ${segment.duration.toFixed(1)}d agar wajah pembicara tetap terlihat.${characterTip}`
      : `Cocok dipasang sebagai cut penuh selama ${segment.duration.toFixed(1)}d dengan gerakan ${segment.camera_motion.type}.${characterTip}`;

  return {
    flowVeoPrompt,
    geminiImagePrompt,
    stockKeywordsEn,
    visualDirectionId,
  };
}
