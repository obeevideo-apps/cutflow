import type { EditSegment, StyleProfile } from '../types/editor';

export type PromptVisualMood =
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
}): GeneratedBRollPrompts {
  const { segment, aspectMode, mood, selectedStyle, styleProfile } = params;
  const moodMeta = PROMPT_VISUAL_MOODS.find((m) => m.id === mood) || PROMPT_VISUAL_MOODS[0];
  const subject = cleanSubjectPhrase(segment);
  const visualNote = (segment.b_roll.visual_note || '').trim();
  const cameraMove = cameraMovementDirective(segment.camera_motion.type);
  const ratioLabel = aspectMode === '9:16' ? '9:16 vertical portrait framing' : '16:9 widescreen cinematic framing';
  const durationLabel = `${Math.max(2, Math.round(segment.duration))}s continuous B-roll shot`;
  const accentHint = styleProfile?.highlight_color
    ? `subtle ${styleProfile.highlight_color} accent highlights`
    : 'subtle warm gold accent highlights';

  const contextAddon =
    visualNote && !visualNote.toLowerCase().includes('motion graphic')
      ? `, inspired by context: ${visualNote.slice(0, 120)}`
      : '';

  const flowVeoPrompt = [
    `${durationLabel} in ${ratioLabel}.`,
    `Visual subject: ${subject}${contextAddon}.`,
    `Camera motion: ${cameraMove}.`,
    `Visual style: ${moodMeta.flowLook}, ${accentHint}.`,
    `Keep upper-center and center framing clean for overlay/caption legibility, smooth 24fps natural motion, no on-screen text, no watermarks, no UI overlays.`,
  ].join(' ');

  const geminiImagePrompt = [
    `Create a high-impact B-roll illustration / editorial photograph (${aspectMode} aspect ratio) depicting: ${subject}${contextAddon}.`,
    `Style direction: ${moodMeta.geminiLook}, ${accentHint}${selectedStyle ? `, tailored for ${selectedStyle.replace(/_/g, ' ')} video pacing` : ''}.`,
    `Compose with clean negative space so video captions stay legible, crisp focus, rich contrast, no text, no letters, no watermarks.`,
  ].join(' ');

  const stockKeywordsEn =
    segment.b_roll.stock_search_query_en.trim() ||
    subject
      .split(/\s+/)
      .slice(0, 5)
      .join(' ')
      .toLowerCase();

  const visualDirectionId =
    segment.b_roll.overlay?.mode === 'overlay'
      ? `Cocok dipasang sebagai B-Roll Overlay (${aspectMode}) selama ${segment.duration.toFixed(1)}d agar wajah pembicara tetap terlihat.`
      : `Cocok dipasang sebagai cut B-Roll penuh selama ${segment.duration.toFixed(1)}d dengan gerakan ${segment.camera_motion.type}.`;

  return {
    flowVeoPrompt,
    geminiImagePrompt,
    stockKeywordsEn,
    visualDirectionId,
  };
}
