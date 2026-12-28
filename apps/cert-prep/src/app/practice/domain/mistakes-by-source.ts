import type { WrongAnswerRead } from '../../core/domain';

/** The mistakes from one page of a source, or from one part of a recording. */
export interface MistakesOfPlace {
  readonly key: string;
  /** How often its questions were missed, together. */
  readonly missCount: number;
  readonly wrongAnswers: readonly WrongAnswerRead[];
}

export interface MistakesOfSource {
  readonly sourceId: string | null;
  readonly places: readonly MistakesOfPlace[];
}

/**
 * The mistakes in the order of the learner's sources, then of their pages.
 * What has no known source or no page comes last.
 */
export function mistakesBySource(
  wrongAnswers: readonly WrongAnswerRead[],
  sourceIds: readonly string[],
): readonly MistakesOfSource[] {
  const sourceOrder = (sourceId: string | null): number => {
    const index = sourceId === null ? -1 : sourceIds.indexOf(sourceId);
    return index < 0 ? sourceIds.length : index;
  };
  return [...grouped(wrongAnswers, (wrong) => wrong.source_id)]
    .sort(([left], [right]) => sourceOrder(left) - sourceOrder(right))
    .map(([sourceId, ofSource]) => ({
      sourceId,
      places: [...grouped(ofSource, placeKey)]
        .sort(([, [left]], [, [right]]) => placeOrder(left) - placeOrder(right))
        .map(([key, ofPlace]) => ({
          key,
          missCount: ofPlace.reduce((sum, wrong) => sum + wrong.miss_count, 0),
          wrongAnswers: ofPlace,
        })),
    }));
}

function placeKey(wrong: WrongAnswerRead): string {
  return [
    wrong.citation_page,
    wrong.citation_start_ms,
    wrong.citation_end_ms,
  ].join(':');
}

function placeOrder(wrong: WrongAnswerRead): number {
  return (
    wrong.citation_page ?? wrong.citation_start_ms ?? Number.MAX_SAFE_INTEGER
  );
}

function grouped<T, TKey>(
  items: readonly T[],
  keyOf: (item: T) => TKey,
): Map<TKey, T[]> {
  const groups = new Map<TKey, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}
