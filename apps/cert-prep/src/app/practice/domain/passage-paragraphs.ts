import { isWholeRow, rowsAmong } from './passage-rows';

/** A page prints lines this wide; others are paragraphs of their own or a list. */
const PRINTED_LINE = { narrowest: 20, widest: 60 };
/** The mark of a note: "（注1）", "注1" or "※1". */
const NOTE_MARK = /[(（]\s*注[^)）]{0,2}[)）]|注\s*\d{1,2}|[※＊*]\s*\d{1,2}/gu;
const MARK_FIRST =
  /^(?:[(（]\s*注[^)）]{0,2}[)）]|注\s*\d{1,2}|[※＊*]\s*\d{1,2})/u;
/** Printed small above its word, a mark is read as a line of its own. */
const MARKS_ALONE = /^(?:[(（]\s*注[^)）]{0,2}[)）]|[※＊*]\s*\d{1,2})+$/u;
/** A note such as "（注1）庭師：…", and not a line that opens with a mark. */
const NOTE_WITH_COLON = /^[(（]\s*注[^)）]{0,2}[)）][^:：]{1,30}[:：]/u;
const SENTENCE_END = /[。.!！?？」』)）]$/u;
const HYPHEN_AT_END = /[\p{L}\d][-\u00ad\u2010\u2011]$/u;
/** Characters that are printed without spaces between them. */
const UNSPACED = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/u;

/**
 * The paragraphs of a passage as they are printed. The stored text breaks each
 * line where the page does; a line that is not full ends its paragraph.
 */
export function passageParagraphs(text: string): readonly string[] {
  const lines = text.split('\n').map((line) => line.trim());
  const printed = lines.filter((line) => line !== '');
  const fullWidth = Math.max(...printed.map(widthOf));
  if (fullWidth < PRINTED_LINE.narrowest || fullWidth > PRINTED_LINE.widest) {
    return printed;
  }

  const rows = rowsAmong(printed);
  const notes = notesAmong(printed);
  const paragraphs: string[] = [];
  const addToLast = (more: string) => {
    paragraphs.push(joined(paragraphs.pop() ?? '', more));
  };
  let goesOn = false;
  /** Marks after an ended paragraph: they stand at the text that follows. */
  let marks = '';
  for (const line of lines) {
    if (line === '') {
      goesOn = false;
    } else if (MARKS_ALONE.test(line)) {
      if (goesOn) addToLast(line);
      else marks += line;
    } else {
      if (notes.has(line) && marks !== '') {
        addToLast(marks);
        marks = '';
      }
      if (goesOn && !notes.has(line) && !rows.has(line)) addToLast(line);
      else paragraphs.push(joined(marks, line));
      marks = '';
      goesOn = !isWholeRow(line) && isFull(line, fullWidth);
    }
  }
  if (marks !== '') addToLast(marks);
  return paragraphs;
}

/**
 * The notes below the text. One without a colon is known by its mark, which the
 * text has already had at the word.
 */
function notesAmong(lines: readonly string[]): ReadonlySet<string> {
  const seen = new Set<string>();
  return new Set(
    lines.filter((line) => {
      const mark = MARK_FIRST.exec(line)?.[0];
      const isNote =
        NOTE_WITH_COLON.test(line) ||
        (mark !== undefined && seen.has(nameOf(mark)));
      for (const each of line.match(NOTE_MARK) ?? []) seen.add(nameOf(each));
      return isNote;
    }),
  );
}

/** One name for "（注1）", "注1" and "(注Ⅰ)": recognition reads the small number so. */
function nameOf(mark: string): string {
  return mark
    .normalize('NFKC')
    .replace(/[()\s]/gu, '')
    .replace(/[Il|]/gu, '1');
}

/** A line that ends a sentence has to fill the page: it can end a paragraph, too. */
function isFull(line: string, fullWidth: number): boolean {
  return (
    widthOf(line) >=
    (SENTENCE_END.test(line) ? fullWidth - 1.5 : fullWidth * 0.8)
  );
}

/**
 * Words in Latin letters need a space where Japanese and Chinese go on without
 * one; digits and signs belong to the nearest letter. After a hyphen nothing
 * tells whether it belongs to the word: it stays, and the word goes on.
 */
function joined(before: string, after: string): string {
  const atSeam = [
    before.slice(-1),
    after.slice(0, 1),
    /\p{L}(?=\P{L}*$)/u.exec(before)?.[0] ?? '',
    /\p{L}/u.exec(after)?.[0] ?? '',
  ];
  const needsSpace =
    before !== '' &&
    !HYPHEN_AT_END.test(before) &&
    !atSeam.some((character) => UNSPACED.test(character));
  return needsSpace ? `${before} ${after}` : before + after;
}

/** In full-width characters, of which a Latin letter takes half a one. */
function widthOf(line: string): number {
  return [...line].reduce(
    (sum, character) => sum + (/[\u0020-\u024f]/u.test(character) ? 0.5 : 1),
    0,
  );
}
