/**
 * The source's own words as far as they say more than the question on screen:
 * nothing when they repeat all of it. Spaces, line breaks and the width of the
 * characters do not matter, because the text of a scanned page has its own.
 */
export function quoteBeyondQuestion(
  excerpt: string | null,
  question: string,
): string | null {
  const asked = comparable(question);
  return excerpt !== null && asked !== '' && comparable(excerpt).includes(asked)
    ? null
    : excerpt;
}

/** NFKC gives half-width and full-width characters one form. */
function comparable(text: string): string {
  return text.normalize('NFKC').replace(/\s+/gu, '');
}
