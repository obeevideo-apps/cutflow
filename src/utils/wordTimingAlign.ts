import { splitCaptionIntoDisplayChunks } from './captionChunks';

export interface WordTiming {
  word: string;
  startSec: number;
  endSec: number;
}

export interface TimedMasterCaptionChunk {
  words: string[];
  text: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  chunkIndex: number;
  chunkCount: number;
  chunkElapsedSec: number;
}

function getWordWeight(word: string): number {
  const cleanLen = Math.max(2, word.replace(/[^\p{L}\p{N}]/gu, '').length);
  let w = 0.65 + cleanLen * 0.14;
  if (/[.!?]["”']?$/.test(word)) w += 0.3;
  else if (/[,;:—–]["”']?$/.test(word)) w += 0.15;
  return w;
}

/**
 * Sanitizes and clamps a raw word timing list so timestamps are strictly monotonic
 * and stay inside [0, durationSec].
 */
export function normalizeWordTimings(
  raw: WordTiming[] | undefined | null,
  durationSec: number
): WordTiming[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const safeDur = Math.max(0.2, Number.isFinite(durationSec) ? durationSec : 1);
  const out: WordTiming[] = [];
  let prevEnd = 0;

  for (const item of raw) {
    const word = String(item?.word ?? '').trim();
    if (!word) continue;
    const rawStart = Number(item?.startSec);
    const rawEnd = Number(item?.endSec);
    if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) continue;
    const startSec = Math.max(prevEnd, Math.min(safeDur - 0.02, rawStart));
    const endSec = Math.max(startSec + 0.02, Math.min(safeDur, rawEnd));
    out.push({
      word,
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
    });
    prevEnd = endSec;
  }

  return out;
}

/**
 * Shifts word timings after leading silence is trimmed from an audio clip.
 */
export function shiftWordTimings(
  timings: WordTiming[] | undefined,
  offsetSec: number,
  maxDurationSec: number
): WordTiming[] {
  if (!timings || timings.length === 0) return [];
  const shifted = timings.map((t) => ({
    word: t.word,
    startSec: Math.max(0, t.startSec + offsetSec),
    endSec: Math.max(0.02, t.endSec + offsetSec),
  }));
  return normalizeWordTimings(shifted, maxDurationSec);
}

/**
 * Acoustic speech-island aligner (local in-browser, zero extra API calls).
 * Used when a TTS provider (e.g. Gemini TTS) does not emit native word boundaries:
 * detects real spoken islands vs breath pauses in the PCM waveform, then maps
 * sentence clauses and words onto those real spoken islands.
 */
export function alignWordsToAudioPcm(
  text: string,
  mono: Float32Array,
  sampleRate: number,
  durationSec: number
): WordTiming[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const safeDur = Math.max(0.2, durationSec);

  const fallbackProportional = (): WordTiming[] => {
    const weights = words.map((w) => {
      const base = getWordWeight(w);
      if (/[.!?]["”']?$/.test(w)) return base + 0.8;
      if (/[,;:—–]["”']?$/.test(w)) return base + 0.45;
      return base;
    });
    const total = weights.reduce((a, b) => a + b, 0) || words.length;
    let cursor = 0;
    return words.map((word, idx) => {
      const dur =
        idx === words.length - 1
          ? Math.max(0.05, safeDur - cursor)
          : Math.max(0.05, (weights[idx] / total) * safeDur);
      const startSec = Number(cursor.toFixed(3));
      const endSec = Number(Math.min(safeDur, cursor + dur).toFixed(3));
      cursor = endSec;
      return { word, startSec, endSec };
    });
  };

  if (!mono.length || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return fallbackProportional();
  }

  // Compute RMS energy in 20ms frames
  const frameSize = Math.max(64, Math.floor(sampleRate * 0.02));
  const frameCount = Math.floor(mono.length / frameSize);
  if (frameCount < 10) return fallbackProportional();

  const rmsValues = new Float32Array(frameCount);
  let maxRms = 0;
  for (let f = 0; f < frameCount; f++) {
    let sumSq = 0;
    const base = f * frameSize;
    for (let i = 0; i < frameSize; i++) {
      const s = mono[base + i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / frameSize);
    rmsValues[f] = rms;
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms < 0.005) return fallbackProportional();

  // Adaptive silence threshold: ~8% of peak RMS, clamped gently for quiet recordings
  const threshold = Math.max(0.007, Math.min(0.032, maxRms * 0.08));
  const minSilenceFrames = 9; // >= 180ms pause separates speech islands
  const minIslandFrames = 5; // >= 100ms speech island

  // Identify raw speech islands
  const islands: Array<{ start: number; end: number }> = [];
  let inSpeech = false;
  let islandStart = 0;
  let silenceRun = 0;

  for (let f = 0; f < frameCount; f++) {
    if (rmsValues[f] >= threshold) {
      if (!inSpeech) {
        inSpeech = true;
        islandStart = f;
      }
      silenceRun = 0;
    } else if (inSpeech) {
      silenceRun += 1;
      if (silenceRun >= minSilenceFrames) {
        const islandEnd = f - silenceRun + 1;
        if (islandEnd - islandStart >= minIslandFrames) {
          islands.push({
            start: Number(((islandStart * frameSize) / sampleRate).toFixed(3)),
            end: Number(((islandEnd * frameSize) / sampleRate).toFixed(3)),
          });
        }
        inSpeech = false;
        silenceRun = 0;
      }
    }
  }
  if (inSpeech) {
    const islandEnd = frameCount;
    if (islandEnd - islandStart >= minIslandFrames) {
      islands.push({
        start: Number(((islandStart * frameSize) / sampleRate).toFixed(3)),
        end: Number(Math.min(safeDur, (islandEnd * frameSize) / sampleRate).toFixed(3)),
      });
    }
  }

  // Filter out tiny breath blips and guarantee sensible island count
  if (islands.length === 0) return fallbackProportional();
  const totalSpeechSec = islands.reduce((acc, isl) => acc + Math.max(0.05, isl.end - isl.start), 0);
  if (totalSpeechSec < safeDur * 0.25) return fallbackProportional();

  // Map words continuously across concatenated real speech duration (skipping detected pauses!)
  const wordWeights = words.map(getWordWeight);
  const totalWeight = wordWeights.reduce((a, b) => a + b, 0) || words.length;

  // Helper: map virtual speech time [0, totalSpeechSec] back to real audio time [0, safeDur]
  const mapSpeechTimeToReal = (speechT: number, preferNextIsland = false): number => {
    let acc = 0;
    for (let i = 0; i < islands.length; i++) {
      const isl = islands[i];
      const len = Math.max(0.02, isl.end - isl.start);
      const inCurrent = preferNextIsland
        ? speechT < acc + len - 0.0005
        : speechT <= acc + len + 0.0005;
      if (inCurrent || i === islands.length - 1) {
        const local = Math.max(0, Math.min(len, speechT - acc));
        return isl.start + local;
      }
      acc += len;
    }
    return islands[islands.length - 1].end;
  };

  // Prefer snapping clause ends (punctuation) onto nearby island ends within ±0.9s speech time
  const islandCumEnds: number[] = [];
  let running = 0;
  for (const isl of islands) {
    running += Math.max(0.02, isl.end - isl.start);
    islandCumEnds.push(running);
  }

  const out: WordTiming[] = [];
  let speechCursor = 0;
  let remainingWeight = totalWeight;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const wWeight = wordWeights[i];
    const remainingSpeech = Math.max(0.04, totalSpeechSec - speechCursor);
    let speechDur = (wWeight / Math.max(0.01, remainingWeight)) * remainingSpeech;

    const isClauseEnd = /[.!?]["”']?$/.test(word) || /[,;:—–]["”']?$/.test(word);
    if (isClauseEnd && i < words.length - 1) {
      const predictedEnd = speechCursor + speechDur;
      let bestSnap = -1;
      let bestDist = /[.!?]["”']?$/.test(word) ? 0.95 : 0.55;
      for (const cumEnd of islandCumEnds) {
        if (cumEnd <= speechCursor + 0.06) continue;
        const dist = Math.abs(cumEnd - predictedEnd);
        if (dist < bestDist) {
          bestDist = dist;
          bestSnap = cumEnd;
        }
      }
      if (bestSnap > speechCursor + 0.04 && bestSnap < totalSpeechSec - 0.06) {
        speechDur = bestSnap - speechCursor;
      }
    }

    const realStart = mapSpeechTimeToReal(speechCursor, true);
    const nextSpeechCursor = Math.min(totalSpeechSec, speechCursor + speechDur);
    // Keep end strictly on the same real island side before jumping across a pause
    const realEnd =
      i === words.length - 1
        ? islands[islands.length - 1].end
        : Math.max(realStart + 0.03, mapSpeechTimeToReal(Math.max(speechCursor + 0.02, nextSpeechCursor - 0.002), false));

    out.push({
      word,
      startSec: Number(realStart.toFixed(3)),
      endSec: Number(Math.min(safeDur, realEnd).toFixed(3)),
    });

    speechCursor = nextSpeechCursor;
    remainingWeight -= wWeight;
  }

  return normalizeWordTimings(out, safeDur);
}

/**
 * Re-computes real segment start/end/durations directly from Master VO word timings
 * so every segment aligns cleanly with the exact spoken sentence boundaries.
 */
export function computeSegmentDurationsFromWordTimings(
  segments: Array<{
    segment_id: number;
    transcript_excerpt?: string;
    caption?: { text?: string };
  }>,
  wordTimings: WordTiming[],
  masterDurationSec: number
): Record<number, number> {
  const result: Record<number, number> = {};
  if (!segments.length || !wordTimings.length) return result;

  const safeDur = Math.max(segments.length * 0.4, masterDurationSec);
  const segWordCounts = segments.map((seg) => {
    const raw = (seg.transcript_excerpt || seg.caption?.text || '').trim();
    return raw ? raw.split(/\s+/).filter(Boolean).length : 0;
  });
  const totalWords = segWordCounts.reduce((a, b) => a + b, 0);
  if (totalWords <= 0) return result;

  let wordIdx = 0;
  let assignedStart = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const count = segWordCounts[i];
    const isLast = i === segments.length - 1;

    if (isLast) {
      result[seg.segment_id] = Math.max(0.4, Number((safeDur - assignedStart).toFixed(2)));
      break;
    }

    const mappedEndIdx = Math.min(
      wordTimings.length - 1,
      Math.max(0, Math.round(((wordIdx + count) / totalWords) * wordTimings.length) - 1)
    );
    const nextStartIdx = Math.min(wordTimings.length - 1, mappedEndIdx + 1);
    const segEndTime =
      nextStartIdx > mappedEndIdx
        ? (wordTimings[mappedEndIdx].endSec + wordTimings[nextStartIdx].startSec) / 2
        : wordTimings[mappedEndIdx].endSec;

    const dur = Math.max(0.4, Number((segEndTime - assignedStart).toFixed(2)));
    result[seg.segment_id] = dur;
    assignedStart += dur;
    wordIdx += count;
  }

  return result;
}

/**
 * Builds exact 3–4 word display chunks from Master VO word timings so Preview & Export
 * switch captions strictly on the narrator's real spoken words — never drifted by segment math.
 */
export function buildMasterCaptionChunksFromWordTimings(
  wordTimings: WordTiming[] | undefined
): Array<{
  words: string[];
  text: string;
  startSec: number;
  endSec: number;
  durationSec: number;
}> {
  if (!wordTimings || wordTimings.length === 0) return [];
  const fullText = wordTimings.map((w) => w.word).join(' ');
  const groups = splitCaptionIntoDisplayChunks(fullText);
  if (groups.length === 0) return [];

  const chunks: Array<{
    words: string[];
    text: string;
    startSec: number;
    endSec: number;
    durationSec: number;
  }> = [];
  let cursor = 0;

  for (let i = 0; i < groups.length; i++) {
    const words = groups[i];
    const startIdx = Math.min(cursor, wordTimings.length - 1);
    const endIdx = Math.min(startIdx + words.length - 1, wordTimings.length - 1);
    const startSec = i === 0 ? Math.max(0, wordTimings[startIdx].startSec) : wordTimings[startIdx].startSec;
    const nextStart =
      endIdx + 1 < wordTimings.length ? wordTimings[endIdx + 1].startSec : wordTimings[endIdx].endSec + 0.12;
    const endSec = Math.max(startSec + 0.12, wordTimings[endIdx].endSec, Math.min(nextStart, wordTimings[endIdx].endSec + 0.35));

    chunks.push({
      words,
      text: words.join(' '),
      startSec: Number(startSec.toFixed(3)),
      endSec: Number(endSec.toFixed(3)),
      durationSec: Number(Math.max(0.12, endSec - startSec).toFixed(3)),
    });
    cursor += words.length;
  }

  return chunks;
}

export function getActiveMasterCaptionChunkAtTime(
  wordTimings: WordTiming[] | undefined,
  timeSec: number
): TimedMasterCaptionChunk | null {
  const chunks = buildMasterCaptionChunksFromWordTimings(wordTimings);
  if (chunks.length === 0) return null;

  const lastEnd = chunks[chunks.length - 1].endSec;
  if (timeSec > lastEnd + 0.6) return null;

  let chosenIdx = chunks.length - 1;
  for (let i = 0; i < chunks.length; i++) {
    const nextStart = i + 1 < chunks.length ? chunks[i + 1].startSec : lastEnd + 0.6;
    if (timeSec < nextStart) {
      chosenIdx = i;
      break;
    }
  }

  const chosen = chunks[chosenIdx];
  return {
    ...chosen,
    chunkIndex: chosenIdx,
    chunkCount: chunks.length,
    chunkElapsedSec: Math.max(0, timeSec - chosen.startSec),
  };
}
