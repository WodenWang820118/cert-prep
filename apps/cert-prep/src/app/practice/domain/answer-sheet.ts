import type { PracticeAttemptRead } from '../../core/domain';
import { askedBlank } from './asked-blank';
import type { PracticeSessionQuestion } from './practice.contracts';

/** One bubble: not chosen, chosen and not sent yet, or graded. */
type AnswerSheetMark = 'empty' | 'chosen' | 'right' | 'wrong';

/** One question on the answer sheet, with a bubble for each of its choices. */
export interface AnswerSheetColumn {
  readonly number: number;
  /** The blank it asks for when it has no words of its own. */
  readonly blank: string | null;
  readonly state: 'right' | 'wrong' | 'open';
  readonly marks: readonly AnswerSheetMark[];
  /** The question on screen. */
  readonly shown: boolean;
  /** A graded question or the next open one; later ones have to wait. */
  readonly reachable: boolean;
}

interface AnswerSheetState {
  readonly questionIds: readonly string[];
  readonly questions: readonly (PracticeSessionQuestion | null)[];
  readonly attempts: ReadonlyMap<string, PracticeAttemptRead>;
  readonly shownIndex: number;
  readonly nextOpenIndex: number;
  /** The answer chosen for the next open question. */
  readonly selectedAnswer: string;
}

export function answerSheet(sheet: AnswerSheetState): AnswerSheetColumn[] {
  return sheet.questionIds.map((id, index) => {
    const attempt = sheet.attempts.get(id);
    const choices = sheet.questions[index]?.choices ?? [];
    const isNextOpen = index === sheet.nextOpenIndex;
    const answer =
      attempt?.selected_answer ?? (isNextOpen ? sheet.selectedAnswer : '');
    const grade = attempt?.is_correct ? 'right' : 'wrong';
    const filled = attempt === undefined ? 'chosen' : grade;
    const filledIndex = choices.indexOf(answer);
    return {
      number: index + 1,
      blank: askedBlank(sheet.questions[index]?.question ?? ''),
      state: attempt === undefined ? 'open' : grade,
      marks: choices.map((_, choice) =>
        choice === filledIndex ? filled : 'empty',
      ),
      shown: index === sheet.shownIndex,
      reachable: attempt !== undefined || isNextOpen,
    };
  });
}
