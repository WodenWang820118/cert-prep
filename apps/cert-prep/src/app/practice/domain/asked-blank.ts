/**
 * The number of the blank a question asks for when it has no words of its own:
 * a cloze question is stored with its number alone, such as "41" or "（41）".
 * A question in words has none, also when it names a number.
 */
export function askedBlank(question: string): string | null {
  const [, number = null] =
    /^[\s()[\]〔〕【】]*(\d{1,3})[\s()[\]〔〕【】.。、,:]*$/u.exec(
      question.normalize('NFKC'),
    ) ?? [];
  return number;
}
