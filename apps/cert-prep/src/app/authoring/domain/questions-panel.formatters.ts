import type { AuthoringTexts } from './authoring.texts';
import type {
  QuestionEditValuesLike,
  QuestionGenerationMessage,
  QuestionGenerationMessageInput,
  QuestionGenerationTone,
  QuestionEditorViewModel,
} from './questions-panel.contracts';

/** The first of these that applies. */
export function formatQuestionGenerationMessage(
  texts: AuthoringTexts['generation'],
  input: QuestionGenerationMessageInput,
): QuestionGenerationMessage {
  const preparing =
    input.pages.total > 0
      ? texts.preparingPages(input.pages.done, input.pages.total)
      : texts.preparing;
  const states: readonly (readonly [boolean, string, QuestionGenerationTone])[] = [
    [!input.sourceReady, texts.needsSource, 'neutral'],
    [input.isCanceling, texts.canceling, 'info'],
    // A request that runs is newer than an error of the work before it.
    [input.isRequestRunning, preparing, 'info'],
    [input.hasGenerationError && input.hasQuestions, texts.partlyFailed, 'warning'],
    [input.hasGenerationError, texts.failed, 'danger'],
    [input.isPreparing, texts.preparing, 'info'],
    [input.wasCanceled, texts.canceled, 'info'],
    [input.zeroQuestionsGenerated && !input.hasQuestions, texts.noneFound, 'info'],
    [input.hasQuestions && input.hasReviewEvidence, texts.readyWithEvidence, 'warning'],
    [input.zeroQuestionsGenerated, texts.noMoreFound, 'info'],
    [input.hasQuestions, texts.ready, 'success'],
    [input.sourceProcessing, texts.preparingSource, 'info'],
  ];
  const state = states.find(([applies]) => applies);
  return state === undefined
    ? { message: texts.sourceReady, tone: 'neutral' }
    : { message: state[1], tone: state[2] };
}

export function formatChoiceKey(index: number): string {
  let value = index + 1;
  let key = '';
  while (value > 0) {
    value -= 1;
    key = String.fromCharCode(65 + (value % 26)) + key;
    value = Math.floor(value / 26);
  }
  return key;
}

export function cloneQuestionEdit(
  edit: QuestionEditValuesLike,
): QuestionEditorViewModel['edit'] {
  return {
    question: edit.question,
    choices: [...edit.choices],
    answer: edit.answer,
    rationale: edit.rationale,
  };
}
