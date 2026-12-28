import type { PracticeSessionQuestion } from './practice.contracts';

/** Fewer choices than this and only the right one and the last mistake are left. */
const FEWEST_CHOICES = 3;

/**
 * The wrong choice that can be taken away before the answer, or nothing when
 * too few would be left. Never the right one, nor the last wrong answer: the
 * learner has to decide against that one alone.
 *
 * The same seed gives the same choice, so that asking again takes away nothing
 * more. It is not simply the first wrong one, because then every choice above
 * it would be the right one or the last mistake.
 */
export function removableChoice(
  question: Pick<PracticeSessionQuestion, 'answer' | 'choices'>,
  lastWrongAnswer: string,
  seed: string,
): string | null {
  const { answer } = question;
  const choices = [
    ...new Map(
      question.choices
        .filter((choice) => choice.trim() !== '')
        .map((choice) => [choice.trim(), choice]),
    ),
  ];
  if (answer === null || choices.length < FEWEST_CHOICES) {
    return null;
  }
  const kept = [answer.trim(), lastWrongAnswer.trim()];
  const removable = choices.filter(([text]) => !kept.includes(text));
  return removable.length === 0
    ? null
    : removable[hashOf(seed) % removable.length][1];
}

/** FNV-1a, its bits mixed once more, since the remainder uses the lowest ones. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return (hash ^ (hash >>> 16)) >>> 0;
}
