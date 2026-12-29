/**
 * Opens a row wherever it stands. "○○" and "○月" leave a name or a date out, and
 * "【41】" is a blank.
 */
const BULLET =
  /^(?:[・･·•●◎◆◇■□▲△▼▽★☆※]|【(?!\s*\d)|[○◯〇](?![○◯〇月日年])|[-–]\s)/u;
/** Opens a row only beside its neighbours: a text numbers its blanks and parts, too. */
const NUMBER =
  /^(?<before>\(?)\s*(?<label>[12]?\d|[A-Ja-jア-コ一二三四五六七八九十])\s*(?<after>[).:、]?)(?![\d.])/u;
const CIRCLED = /^[①-⑳]/u;
const LABELS =
  'ABCDEFGHIJ abcdefghij アイウエオカキクケコ 一二三四五六七八九十';

/** Ends within a sentence: another one ends before it on the same line. */
const BREAKS_OFF =
  /(?:[。!?！？]|\p{L}\.)[^。!?！？]*[^。.!?！？」』)）]$/u;

/** "締切：三日前": a word that says what its line is about, not "9:00". */
const LABEL = /^[^、。:：\s]{0,11}[^\d、。:：\s][:：]/u;
const SENTENCE_END = /[。.!?！？」』)）]$/u;

/** Cells apart by a gap, but not the space after a sentence or a blank in brackets. */
const COLUMNS =
  /[^\s.!?:。！？：(（「『](?:\s{2,}|\t|\u3000)[^\s)）」』]/u;
/** Nothing but what a time or a price belongs to, and that at its end. */
const TIME_OR_PRICE =
  /^[^、。]*(?:\d[:：]\d\d|\d[時分円]|[$¥€£]\s?\d[\d.,]*)(?:まで|から)?\s*(?:[(（][^()（）]*[)）])?$/u;

/** A row of a table, or a time or a price of a notice: complete on its line. */
export function isWholeRow(line: string): boolean {
  return COLUMNS.test(line) || TIME_OR_PRICE.test(line);
}

/**
 * The lines that open an item of a list or are a row as a whole. A number opens
 * an item when another line has the one before or after it, and when it follows
 * an item or a line that does not break off: a text numbers its parts, too. A
 * label opens a row after another one or after a sentence.
 */
export function rowsAmong(lines: readonly string[]): ReadonlySet<string> {
  const numbers = new Set(lines.map((line) => itemOf(line)?.name(0)));
  const items = new Set<string>();
  return new Set(
    lines.filter((line, index) => {
      const item = itemOf(line);
      const previous = lines[index - 1] ?? '';
      const isItem =
        item !== null &&
        (numbers.has(item.name(-1)) || numbers.has(item.name(1))) &&
        (items.has(item.name(-1)) || !BREAKS_OFF.test(previous));
      if (isItem) items.add(item.name(0));
      const isLabelled =
        LABEL.test(line) && (LABEL.test(previous) || SENTENCE_END.test(previous));
      return isItem || isLabelled || BULLET.test(line) || isWholeRow(line);
    }),
  );
}

/** The numbered item a line opens, and the names of the items beside it. */
function itemOf(line: string): { name(step: number): string } | null {
  // Full-width and circled numbers become plain ones.
  const { before, label, after } =
    NUMBER.exec(line.normalize('NFKC'))?.groups ?? {};
  const isCircled = CIRCLED.test(line);
  if (label === undefined || (after === '' && !isCircled)) return null;
  const place = /\d/u.test(label) ? Number(label) : 100 + LABELS.indexOf(label);
  const kind = isCircled ? '○' : before + after;
  return { name: (step) => `${kind}${place + step}` };
}
