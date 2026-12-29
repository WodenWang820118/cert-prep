/** Compares the transcript of a recording with its script. No text is kept. */
import { comparable, containedShare } from './text-distance.mts';

export interface SpokenPart {
  readonly startMs: number;
  readonly endMs: number;
  readonly text: string;
  /** Length of the whole recording. */
  readonly durationMs: number;
}

export interface RecordingResult {
  /**
   * Share of the script's characters found in order. What is spoken beside the
   * script costs nothing, because printed scripts leave out instructions and
   * repetitions. Unrelated texts already share some characters in order.
   */
  readonly scriptFound: number;
  /** Sentences of at least ten characters that stand in the transcript almost unchanged. */
  readonly sentences: { readonly found: number; readonly printed: number };
  readonly parts: number;
  /** Every part ends after it begins, begins after the one before, and lies inside the recording. */
  readonly timesInOrder: boolean;
  readonly lastEndMs: number | null;
  readonly durationMs: number | null;
  /** Places that the page names, how many of them are the stored ones, and how many of the parts it begins with have none. Null without a page. */
  readonly namedPlaces: { readonly right: number; readonly shown: number; readonly missing: number } | null;
}

/** The page shows so many parts until it is asked for more. */
const PARTS_AT_FIRST = 6;

/** Characters of the pattern that a text has in the same order, whatever stands between them. */
export function foundInOrder(pattern: string, text: string): number {
  const letters = Array.from(text, (letter) => letter.codePointAt(0) ?? 0);
  let row = new Int32Array(letters.length + 1);
  for (const letter of pattern) {
    const code = letter.codePointAt(0);
    const next = new Int32Array(letters.length + 1);
    for (let column = 0; column < letters.length; column += 1) {
      next[column + 1] = letters[column] === code ? (row[column] ?? 0) + 1 : Math.max(row[column + 1] ?? 0, next[column] ?? 0);
    }
    row = next;
  }
  return row[letters.length] ?? 0;
}

/** `1:05 – 2:10`, as the page writes it. */
function placeOf({ startMs, endMs }: SpokenPart): string {
  const clock = (milliseconds: number): string => {
    const seconds = Math.floor(milliseconds / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  };
  return `${clock(startMs)} – ${clock(endMs)}`;
}

function comparePlaces(parts: readonly SpokenPart[], places: readonly string[]): NonNullable<RecordingResult['namedPlaces']> {
  const shown = places.filter((place) => place !== '').length;
  const right = places.filter((place, index) => parts[index] !== undefined && placeOf(parts[index]) === place).length;
  return { right, shown, missing: Math.max(0, Math.min(parts.length, PARTS_AT_FIRST) - shown) };
}

export function recordingResult(script: string, parts: readonly SpokenPart[], places: readonly string[] | null): RecordingResult {
  const printed = comparable(script);
  const transcript = comparable(parts.map((part) => part.text).join('\n'));
  const sentences = script.split(/[。？?\n]/u).filter((sentence) => comparable(sentence).length >= 10);
  const last = parts.at(-1);
  return {
    scriptFound: printed.length === 0 ? 0 : foundInOrder(printed, transcript) / printed.length,
    sentences: { found: sentences.filter((sentence) => containedShare(sentence, transcript) >= 0.8).length, printed: sentences.length },
    parts: parts.length,
    timesInOrder: parts.every((part, index) => part.endMs > part.startMs && part.startMs >= (parts[index - 1]?.startMs ?? 0) && part.endMs <= part.durationMs),
    lastEndMs: last?.endMs ?? null,
    durationMs: last?.durationMs ?? null,
    namedPlaces: places === null ? null : comparePlaces(parts, places),
  };
}
