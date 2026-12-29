export interface SubCaptionChunk {
  text: string;
  words: string[];
  chunkIndex: number;
  chunkCount: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  chunkElapsedSec: number;
}

const MAX_WORDS_PER_DISPLAY_CHUNK = 4;

function getWordPauseWeight(word: string): number {
  const len = Math.max(2, word.replace(/[^\p{L}\p{N}]/gu, '').length);
  let weight = 0.65 + len * 0.14;
  if (/[.!?]["”']?$/.test(word)) {
    weight += 0.9;
  } else if (/[,;:—–]["”']?$/.test(word)) {
    weight += 0.55;
  }
  return weight;
}

const GLUE_WORDS_ID = new Set([
  'di',
  'ke',
  'dari',
  'yang',
  'dan',
  'atau',
  'pada',
  'saat',
  'bukan',
  'tanpa',
  'sejak',
  'dalam',
  'karena',
  'untuk',
  'dengan',
  'si',
  'sang',
  'para',
  'tiap',
  'setiap',
  'paling',
  'lebih',
  'sudah',
  'belum',
  'akan',
  'bisa',
  'harus',
  'mau',
  'gak',
  'nggak',
  'tidak',
  'tak',
  'cuma',
  'hanya',
  'biar',
  'agar',
  'buat',
  'rp',
]);

function shouldAvoidBreakAfter(word: string): boolean {
  const trimmed = word.trim();
  if (!trimmed) return false;
  // Never break on a word that ends a clause/sentence — punctuation breaks are good!
  if (/[,;:—–.!?]["”']?$/.test(trimmed)) return false;
  // Strip outer quotes/symbols for token check
  const bare = trimmed.replace(/^["“'(\[]+|["”')\]]+$/g, '').toLowerCase();
  if (!bare) return false;
  // Keep numbers glued to their following unit/noun (e.g., "7 harinya", "10 episode", "1 tempat")
  if (/^\d+([.,]\d+)?%?$/.test(bare)) return true;
  // Keep currency/short glue words attached to the next word
  if (GLUE_WORDS_ID.has(bare)) return true;
  return false;
}

/**
 * Splits a full spoken sentence into punchy, viral 3–4 word display chunks
 * while preferring natural punctuation pauses (comma, dash, semicolon) and
 * keeping numbers / short prepositions glued to their following word.
 */
export function splitCaptionIntoDisplayChunks(text: string): string[][] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  if (words.length <= MAX_WORDS_PER_DISPLAY_CHUNK + 1) {
    // 1–5 words fit nicely in a single clean caption beat
    return [words];
  }

  const chunks: string[][] = [];
  let cursor = 0;

  while (cursor < words.length) {
    const remaining = words.length - cursor;
    if (remaining <= MAX_WORDS_PER_DISPLAY_CHUNK + 1) {
      chunks.push(words.slice(cursor));
      break;
    }

    // Prefer natural pause punctuation within 2..4 words
    let chosenTake = -1;
    for (let take = 4; take >= 2; take--) {
      if (cursor + take >= words.length) continue;
      const tail = words[cursor + take - 1];
      if (/[,;:—–.!?]["”']?$/.test(tail)) {
        const leftAfter = words.length - (cursor + take);
        if (leftAfter >= 2) {
          chosenTake = take;
          break;
        }
      }
    }

    if (chosenTake === -1) {
      // Avoid leaving a lonely 1-word trailing orphan
      if (remaining === 6) {
        chosenTake = 3;
      } else if (remaining === 7) {
        chosenTake = 4;
      } else {
        chosenTake = MAX_WORDS_PER_DISPLAY_CHUNK;
      }

      // Adjust boundary so we never end a chunk on a bare number or short glue word
      if (shouldAvoidBreakAfter(words[cursor + chosenTake - 1])) {
        let adjusted = -1;
        // Prefer stepping back (2..chosenTake-1) so the number/glue word starts the next chunk
        for (let back = chosenTake - 1; back >= 2; back--) {
          if (
            !shouldAvoidBreakAfter(words[cursor + back - 1]) &&
            words.length - (cursor + back) >= 2
          ) {
            adjusted = back;
            break;
          }
        }
        // Otherwise allow expanding slightly to 5 words if it cleanly captures the next word
        if (
          adjusted === -1 &&
          chosenTake + 1 <= MAX_WORDS_PER_DISPLAY_CHUNK + 1 &&
          words.length - (cursor + chosenTake + 1) >= 2 &&
          !shouldAvoidBreakAfter(words[cursor + chosenTake])
        ) {
          adjusted = chosenTake + 1;
        }
        if (adjusted !== -1) {
          chosenTake = adjusted;
        }
      }
    }

    chunks.push(words.slice(cursor, cursor + chosenTake));
    cursor += chosenTake;
  }

  return chunks;
}

export function buildTimedSubCaptionChunks(
  text: string,
  totalDurationSec: number
): Array<{
  words: string[];
  text: string;
  startSec: number;
  endSec: number;
  durationSec: number;
}> {
  const groups = splitCaptionIntoDisplayChunks(text);
  if (groups.length === 0) return [];
  const safeDuration = Math.max(0.25, Number.isFinite(totalDurationSec) ? totalDurationSec : 1);

  const weights = groups.map((group) =>
    group.reduce((sum, w) => sum + getWordPauseWeight(w), 0)
  );
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || groups.length;

  let cursor = 0;
  return groups.map((words, idx) => {
    const dur =
      idx === groups.length - 1
        ? Math.max(0.08, safeDuration - cursor)
        : Math.max(0.18, (weights[idx] / totalWeight) * safeDuration);
    const startSec = cursor;
    const endSec = idx === groups.length - 1 ? safeDuration : Math.min(safeDuration, cursor + dur);
    cursor = endSec;
    return {
      words,
      text: words.join(' '),
      startSec,
      endSec,
      durationSec: Math.max(0.08, endSec - startSec),
    };
  });
}

/**
 * Returns the active 3–4 word display chunk for a given segment's elapsed time.
 * Full sentences play uninterrupted on the audio track while on-screen captions
 * step smoothly word-group by word-group across the exact same duration.
 */
export function getActiveSubCaptionChunk(
  text: string,
  totalDurationSec: number,
  elapsedSec: number
): SubCaptionChunk | null {
  const timed = buildTimedSubCaptionChunks(text, totalDurationSec);
  if (timed.length === 0) return null;

  const clampedElapsed = Math.max(0, Math.min(Math.max(0.25, totalDurationSec), elapsedSec));
  let chosenIdx = timed.length - 1;
  for (let i = 0; i < timed.length; i++) {
    if (clampedElapsed < timed[i].endSec - 0.001) {
      chosenIdx = i;
      break;
    }
  }

  const chosen = timed[chosenIdx];
  return {
    text: chosen.text,
    words: chosen.words,
    chunkIndex: chosenIdx,
    chunkCount: timed.length,
    startSec: chosen.startSec,
    endSec: chosen.endSec,
    durationSec: chosen.durationSec,
    chunkElapsedSec: Math.max(0, clampedElapsed - chosen.startSec),
  };
}
