/** How far a recognized text is from the printed one, after one fixed normalization. */

/**
 * NFKC and no white space at all: where a line breaks is not a mistake. A drawn
 * line to write on is no text either, and recognition may or may not give it.
 */
export function comparable(text: string): string {
  return text.normalize('NFKC').replaceAll(/[\s_]+/gu, '');
}

interface Costs {
  /** The text around the pattern costs nothing. */
  readonly freeSurroundings: boolean;
}

/** Levenshtein; with free surroundings the best place of the pattern inside the text (Sellers). */
function distance(pattern: string, text: string, { freeSurroundings }: Costs): number {
  const letters = [...text];
  let row = Array.from({ length: letters.length + 1 }, (_, index) => (freeSurroundings ? 0 : index));
  for (const [line, letter] of [...pattern].entries()) {
    const next = [line + 1];
    for (const [column, other] of letters.entries()) {
      next.push(Math.min((row[column] ?? 0) + (letter === other ? 0 : 1), (row[column + 1] ?? 0) + 1, (next[column] ?? 0) + 1));
    }
    row = next;
  }
  return freeSurroundings ? Math.min(...row) : (row.at(-1) ?? 0);
}

const lengthOf = (text: string): number => [...text].length;

/** Wrong, missing and additional characters for each printed one; 0 when equal. */
export function wrongShare(printed: string, stored: string): number {
  const expected = comparable(printed);
  const actual = comparable(stored);
  if (expected === actual) return 0;
  return distance(expected, actual, { freeSurroundings: false }) / Math.max(1, lengthOf(expected));
}

/** From 0 to 1, the same both ways. */
export function similarity(left: string, right: string): number {
  const a = comparable(left);
  const b = comparable(right);
  if (a === b) return 1;
  return 1 - distance(a, b, { freeSurroundings: false }) / Math.max(1, lengthOf(a), lengthOf(b));
}

/** Which share of a printed text stands somewhere in another text, in one piece and in order. */
export function containedShare(printed: string, text: string): number {
  const expected = comparable(printed);
  if (expected === '') return 1;
  const actual = comparable(text);
  if (actual.includes(expected)) return 1;
  return 1 - distance(expected, actual, { freeSurroundings: true }) / lengthOf(expected);
}

export { lengthOf };
