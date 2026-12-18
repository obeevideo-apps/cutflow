import type { EditingPlan } from '../types/editor';
import {
  computePlanTotalDuration,
  formatTimecode,
  resolveGlobalTrackRange,
} from './formatters';
import { generateSrtContent } from './videoRenderer';

export interface ProjectExportOptions {
  width?: number;
  height?: number;
  fps?: number;
  projectName?: string;
}

export function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toFrames(seconds: number, fps: number): number {
  return Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * fps));
}

function toFcpxmlRational(frames: number, fps: number): string {
  if (frames <= 0) return '0s';
  return `${frames}/${fps}s`;
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const clampedMs = Math.min(999, Math.max(0, ms));
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(
    secs
  ).padStart(2, '0')},${String(clampedMs).padStart(3, '0')}`;
}

/**
 * Generates an Apple Final Cut Pro / DaVinci Resolve FCPXML v1.9 project file
 * carrying segment timing cuts, transition/B-Roll/SFX markers, and connected caption titles.
 */
export function generateFcpxml(
  plan: EditingPlan,
  options: ProjectExportOptions = {}
): string {
  const fps = options.fps ?? 30;
  const width = options.width ?? 1080;
  const height = options.height ?? 1920;
  const projectName =
    options.projectName || `CutFlow-${plan.selected_style || 'timeline'}`;

  const sortedSegments = [...plan.segments].sort(
    (a, b) => a.start_time - b.start_time
  );
  const totalSec = Math.max(1, computePlanTotalDuration(plan));
  const totalFrames = Math.max(fps, toFrames(totalSec, fps));

  const spineNodes: string[] = [];
  let cursorFrames = 0;

  sortedSegments.forEach((seg, idx) => {
    const startFrame = toFrames(seg.start_time, fps);
    const endFrame = Math.max(startFrame + 1, toFrames(seg.end_time, fps));
    const durFrames = Math.max(1, endFrame - startFrame);

    if (startFrame > cursorFrames) {
      const gapFrames = startFrame - cursorFrames;
      spineNodes.push(
        `            <gap name="Gap" offset="${toFcpxmlRational(
          cursorFrames,
          fps
        )}" duration="${toFcpxmlRational(gapFrames, fps)}" start="0s"/>`
      );
    }

    const capRange = resolveGlobalTrackRange(seg, seg.caption.timing);
    const capText = seg.caption.text.trim();
    const moodLabel = seg.intonation_mood || 'netral';
    const brollSummary = seg.b_roll.needed
      ? (seg.b_roll.motion_graphic?.template &&
        seg.b_roll.motion_graphic.template !== 'none'
          ? seg.b_roll.motion_graphic.template
          : seg.b_roll.stock_search_query_en) || 'b_roll'
      : 'none';
    const noteParts = [
      `Segment #${seg.segment_id} (${moodLabel})`,
      `Motion: ${seg.camera_motion.type}`,
      `Transition: ${seg.transition || 'none'}`,
      `SFX: ${seg.sfx.type} (${seg.sfx.sync_point})`,
      `B-Roll: ${brollSummary}`,
      capText ? `Caption: ${capText}` : '',
    ].filter(Boolean);

    const markerLabel = `#${seg.segment_id} ${moodLabel}${
      seg.transition && seg.transition !== 'none' ? ` [${seg.transition}]` : ''
    }`;

    const children: string[] = [
      `              <marker start="0s" duration="1/${fps}s" value="${escapeXml(
        markerLabel
      )}" note="${escapeXml(noteParts.join(' | '))}"/>`,
    ];

    if (capText) {
      const capStartFrame = toFrames(capRange.start, fps);
      const capEndFrame = Math.max(capStartFrame + 1, toFrames(capRange.end, fps));
      const capDurFrames = Math.max(1, capEndFrame - capStartFrame);
      const capRelOffsetFrames = Math.max(0, capStartFrame - startFrame);
      const styleId = `ts_seg_${seg.segment_id}_${idx}`;
      const fontName =
        plan.style_profile?.font_style === 'editorial_paper'
          ? 'Georgia'
          : 'Inter';

      children.push(
        `              <title ref="r2" lane="1" name="${escapeXml(
          capText
        )}" offset="${toFcpxmlRational(
          capRelOffsetFrames,
          fps
        )}" duration="${toFcpxmlRational(capDurFrames, fps)}" start="0s">
                <text>
                  <text-style ref="${styleId}">${escapeXml(capText)}</text-style>
                </text>
                <text-style-def id="${styleId}">
                  <text-style font="${escapeXml(
                    fontName
                  )}" fontSize="64" fontFace="Bold" alignment="center"/>
                </text-style-def>
              </title>`
      );
    }

    spineNodes.push(
      `            <gap name="${escapeXml(
        `Segmen #${seg.segment_id} - ${moodLabel}`
      )}" offset="${toFcpxmlRational(
        startFrame,
        fps
      )}" duration="${toFcpxmlRational(durFrames, fps)}" start="0s">
${children.join('\n')}
            </gap>`
    );

    cursorFrames = Math.max(cursorFrames, endFrame);
  });

  const formatName =
    width < height
      ? `FFVideoFormat${width}x${height}p${fps}`
      : `FFVideoFormat1080p${fps}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" name="${escapeXml(
      formatName
    )}" frameDuration="1/${fps}s" width="${width}" height="${height}" colorSpace="1-1-1 (Rec. 709)"/>
    <effect id="r2" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>
  </resources>
  <library>
    <event name="CutFlow Studio Export">
      <project name="${escapeXml(projectName)}">
        <sequence format="r1" duration="${toFcpxmlRational(
          totalFrames,
          fps
        )}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
${spineNodes.join('\n')}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`;
}

/**
 * Generates an Adobe Premiere Pro / FCP7 XMEML v4 (.xml) sequence file
 * with video cut track (V1), caption track (V2), B-Roll cues (V3), and timeline markers.
 */
export function generatePremiereXml(
  plan: EditingPlan,
  options: ProjectExportOptions = {}
): string {
  const fps = options.fps ?? 30;
  const width = options.width ?? 1080;
  const height = options.height ?? 1920;
  const projectName =
    options.projectName || `CutFlow-${plan.selected_style || 'timeline'}`;

  const sortedSegments = [...plan.segments].sort(
    (a, b) => a.start_time - b.start_time
  );
  const totalSec = Math.max(1, computePlanTotalDuration(plan));
  const totalFrames = Math.max(fps, toFrames(totalSec, fps));

  const sequenceMarkers: string[] = [];
  const v1Clips: string[] = [];
  const v2CaptionClips: string[] = [];
  const v3BrollClips: string[] = [];

  sortedSegments.forEach((seg) => {
    const startFrame = toFrames(seg.start_time, fps);
    const endFrame = Math.max(startFrame + 1, toFrames(seg.end_time, fps));
    const durFrames = Math.max(1, endFrame - startFrame);
    const capText = seg.caption.text.trim();
    const moodLabel = seg.intonation_mood || 'netral';
    const brollDesc = seg.b_roll.needed
      ? (seg.b_roll.motion_graphic?.template &&
        seg.b_roll.motion_graphic.template !== 'none'
          ? seg.b_roll.motion_graphic.template
          : seg.b_roll.stock_search_query_en) || 'b_roll'
      : 'none';

    const commentParts = [
      `Segmen #${seg.segment_id} (${moodLabel})`,
      `Transisi: ${seg.transition || 'none'}`,
      `Motion: ${seg.camera_motion.type}`,
      `SFX: ${seg.sfx.type} @ ${seg.sfx.sync_point}`,
      `B-Roll: ${brollDesc}`,
      capText ? `Caption: "${capText}"` : '',
    ].filter(Boolean);

    sequenceMarkers.push(`      <marker>
        <name>${escapeXml(`#${seg.segment_id} ${moodLabel}`)}</name>
        <comment>${escapeXml(commentParts.join(' | '))}</comment>
        <in>${startFrame}</in>
        <out>${endFrame}</out>
      </marker>`);

    v1Clips.push(`          <clipitem id="seg-${seg.segment_id}">
            <name>${escapeXml(
              `Segmen #${seg.segment_id} (${moodLabel})`
            )}</name>
            <duration>${durFrames}</duration>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <start>${startFrame}</start>
            <end>${endFrame}</end>
            <in>0</in>
            <out>${durFrames}</out>
            <enabled>TRUE</enabled>
            <labels>
              <label2>Mango</label2>
            </labels>
          </clipitem>`);

    if (capText) {
      const capRange = resolveGlobalTrackRange(seg, seg.caption.timing);
      const capStart = toFrames(capRange.start, fps);
      const capEnd = Math.max(capStart + 1, toFrames(capRange.end, fps));
      const capDur = Math.max(1, capEnd - capStart);
      v2CaptionClips.push(`          <clipitem id="caption-${seg.segment_id}">
            <name>${escapeXml(capText)}</name>
            <duration>${capDur}</duration>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <start>${capStart}</start>
            <end>${capEnd}</end>
            <in>0</in>
            <out>${capDur}</out>
            <enabled>TRUE</enabled>
            <labels>
              <label2>Iris</label2>
            </labels>
          </clipitem>`);
    }

    if (seg.b_roll.needed) {
      const brRange = resolveGlobalTrackRange(seg, seg.b_roll.timing);
      const brStart = toFrames(brRange.start, fps);
      const brEnd = Math.max(brStart + 1, toFrames(brRange.end, fps));
      const brDur = Math.max(1, brEnd - brStart);
      v3BrollClips.push(`          <clipitem id="broll-${seg.segment_id}">
            <name>${escapeXml(`B-Roll: ${brollDesc}`)}</name>
            <duration>${brDur}</duration>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <start>${brStart}</start>
            <end>${brEnd}</end>
            <in>0</in>
            <out>${brDur}</out>
            <enabled>TRUE</enabled>
            <labels>
              <label2>Caribbean</label2>
            </labels>
          </clipitem>`);
    }
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="cutflow-sequence">
    <name>${escapeXml(projectName)}</name>
    <duration>${totalFrames}</duration>
    <rate>
      <timebase>${fps}</timebase>
      <ntsc>FALSE</ntsc>
    </rate>
    <timecode>
      <rate>
        <timebase>${fps}</timebase>
        <ntsc>FALSE</ntsc>
      </rate>
      <string>00:00:00:00</string>
      <frame>0</frame>
      <displayformat>NDF</displayformat>
    </timecode>
${sequenceMarkers.join('\n')}
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <rate>
              <timebase>${fps}</timebase>
              <ntsc>FALSE</ntsc>
            </rate>
            <width>${width}</width>
            <height>${height}</height>
            <anamorphic>FALSE</anamorphic>
            <pixelaspectratio>square</pixelaspectratio>
            <fielddominance>none</fielddominance>
          </samplecharacteristics>
        </format>
        <track>
${v1Clips.join('\n')}
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
        <track>
${v2CaptionClips.join('\n')}
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
        <track>
${v3BrollClips.join('\n')}
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
      </video>
      <audio>
        <track>
          <enabled>TRUE</enabled>
          <locked>FALSE</locked>
        </track>
      </audio>
    </media>
  </sequence>
</xmeml>
`;
}

/**
 * Generates a structured Marker + Caption JSON fallback tailored for CapCut / Premiere import helpers.
 */
export function generateMarkerJson(plan: EditingPlan): string {
  const sortedSegments = [...plan.segments].sort(
    (a, b) => a.start_time - b.start_time
  );
  const totalDuration = computePlanTotalDuration(plan);

  const markers = sortedSegments.map((seg) => {
    const capRange = resolveGlobalTrackRange(seg, seg.caption.timing);
    const brRange = resolveGlobalTrackRange(seg, seg.b_roll.timing);
    const sfxRange = resolveGlobalTrackRange(seg, seg.sfx.timing);
    const moodLabel = seg.intonation_mood || 'netral';
    const brollLabel = seg.b_roll.needed
      ? (seg.b_roll.motion_graphic?.template &&
        seg.b_roll.motion_graphic.template !== 'none'
          ? seg.b_roll.motion_graphic.template
          : seg.b_roll.stock_search_query_en) || 'b_roll'
      : null;

    return {
      segment_id: seg.segment_id,
      intonation_mood: moodLabel,
      start_time: Number(seg.start_time.toFixed(2)),
      end_time: Number(seg.end_time.toFixed(2)),
      duration: Number(seg.duration.toFixed(2)),
      timecode_start: formatTimecode(seg.start_time),
      timecode_end: formatTimecode(seg.end_time),
      transition: seg.transition || 'none',
      camera_motion: {
        type: seg.camera_motion.type,
        intensity: seg.camera_motion.intensity,
      },
      caption: {
        text: seg.caption.text,
        highlight_word: seg.caption.highlight_word,
        animation: seg.caption.animation,
        position: seg.caption.position,
        box_style: seg.caption.box_style,
        start_time: capRange.start,
        end_time: capRange.end,
      },
      b_roll: {
        needed: seg.b_roll.needed,
        template: seg.b_roll.motion_graphic?.template ?? null,
        query: seg.b_roll.stock_search_query_en || null,
        visual_note: seg.b_roll.visual_note || null,
        start_time: brRange.start,
        end_time: brRange.end,
      },
      sfx: {
        type: seg.sfx.type,
        sync_point: seg.sfx.sync_point,
        volume_db: seg.sfx.volume_db,
        start_time: sfxRange.start,
      },
      notes: [
        `#${seg.segment_id} ${moodLabel}`,
        `Tr:${seg.transition || 'none'}`,
        `Cam:${seg.camera_motion.type}`,
        seg.sfx.type !== 'none' ? `SFX:${seg.sfx.type}` : null,
        brollLabel ? `BRoll:${brollLabel}` : null,
      ]
        .filter(Boolean)
        .join(' | '),
    };
  });

  const captions = sortedSegments
    .filter((seg) => seg.caption.text.trim().length > 0)
    .map((seg, idx) => {
      const capRange = resolveGlobalTrackRange(seg, seg.caption.timing);
      return {
        index: idx + 1,
        segment_id: seg.segment_id,
        start_time: capRange.start,
        end_time: capRange.end,
        srt_start: formatSrtTimestamp(capRange.start),
        srt_end: formatSrtTimestamp(capRange.end),
        text: seg.caption.text.trim(),
        highlight_word: seg.caption.highlight_word,
      };
    });

  const payload = {
    exporter: 'cutflow-marker-v1',
    exported_at: new Date().toISOString(),
    selected_style: plan.selected_style,
    total_duration_sec: totalDuration,
    style_profile: plan.style_profile ?? null,
    srt_preview: generateSrtContent(plan),
    markers,
    captions,
  };

  return JSON.stringify(payload, null, 2);
}
