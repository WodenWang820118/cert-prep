import type { QuestionRead } from '../../core/domain';

/** The text a question is about; `null` when the source has one that was not read. */
export interface QuestionPassage {
  readonly text: string | null;
}

/** What the instruction of a group says when its questions are about a text. */
const ABOUT_A_TEXT = /文章|を読ん|ページ|passage/iu;

/**
 * The passage a question was asked with. Without one, the question as it is
 * stored now tells whether one is missing: it belongs to a group whose
 * instruction speaks of a text. Single sentences are grouped, too, and have none.
 */
export function questionPassage(
  asked: Pick<QuestionRead, 'passage'>,
  stored: Pick<QuestionRead, 'item_kind' | 'group_prompt'> | undefined,
): QuestionPassage | null {
  if (asked.passage) return { text: asked.passage };
  return stored?.item_kind === 'grouped_question' &&
    ABOUT_A_TEXT.test(stored.group_prompt ?? '')
    ? { text: null }
    : null;
}

/** A page prints lines this wide; others are paragraphs of their own or a list. */
const PRINTED_LINE = { narrowest: 20, widest: 60 };
/** The mark of a note, printed small above its word and read as a line of its own. */
const NOTE_MARK = /^[(（]\s*注[^)）]{0,2}[)）]$/u;
/** A note below the text, such as "（注1）仙人：…", and not a line that opens with a mark. */
const NOTE = /^[(（]\s*注[^)）]{0,2}[)）][^:：]{1,30}[:：]/u;
const SENTENCE_END = /[。.!！?？」』)）]$/u;

/**
 * The paragraphs of a passage as they are printed. The stored text breaks each
 * line where the page does; a line that is not full ends its paragraph.
 */
export function passageParagraphs(text: string): readonly string[] {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const fullWidth = Math.max(...lines.map(widthOf));
  if (fullWidth < PRINTED_LINE.narrowest || fullWidth > PRINTED_LINE.widest) {
    return lines;
  }

  const paragraphs: string[] = [];
  let goesOn = false;
  for (const line of lines) {
    const isMark = NOTE_MARK.test(line);
    const last = paragraphs.length - 1;
    if (last >= 0 && (isMark || (goesOn && !NOTE.test(line)))) {
      paragraphs[last] = joined(paragraphs[last], line);
    } else {
      paragraphs.push(line);
    }
    if (!isMark) goesOn = isFull(line, fullWidth);
  }
  return paragraphs;
}

/** A line that ends a sentence has to fill the page: it can end a paragraph, too. */
function isFull(line: string, fullWidth: number): boolean {
  return (
    widthOf(line) >=
    (SENTENCE_END.test(line) ? fullWidth - 1.5 : fullWidth * 0.8)
  );
}

/** Words in Latin letters need a space where Japanese goes on without one. */
function joined(before: string, after: string): string {
  const needsSpace =
    /[\p{Script=Latin}\d,;.]$/u.test(before) &&
    /^\p{Script=Latin}/u.test(after);
  return needsSpace ? `${before} ${after}` : before + after;
}

/** In full-width characters, of which a Latin letter takes half a one. */
function widthOf(line: string): number {
  return [...line].reduce(
    (sum, character) => sum + (/[\u0020-\u024f]/u.test(character) ? 0.5 : 1),
    0,
  );
}
