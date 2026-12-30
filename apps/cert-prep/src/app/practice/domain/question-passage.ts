import type { QuestionRead } from '../../core/domain';

/** The text a question is about; `null` when the source has one that was not read. */
export interface QuestionPassage {
  readonly text: string | null;
}

/** What the instruction of a group says when its questions are about a text. */
const ABOUT_A_TEXT = /文章|を読ん|ページ|passage/iu;

/**
 * The passage a question was asked with. Without one, the question as it is
 * stored now tells whether one is missing: the page shows a text for it, or it
 * belongs to a group whose instruction speaks of one. Single sentences are
 * grouped, too, and have none.
 */
export function questionPassage(
  asked: Pick<QuestionRead, 'passage'>,
  stored: Pick<QuestionRead, 'item_kind' | 'group_prompt'> | undefined,
): QuestionPassage | null {
  if (asked.passage?.trim()) return { text: asked.passage };
  const isMissing =
    stored?.item_kind === 'about_a_text' ||
    (stored?.item_kind === 'grouped_question' &&
      ABOUT_A_TEXT.test(stored.group_prompt ?? ''));
  return isMissing ? { text: null } : null;
}
