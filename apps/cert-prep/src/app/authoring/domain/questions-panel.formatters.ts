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
  const hasQuestions = input.questionCount > 0;
  const states: readonly (readonly [boolean, string, QuestionGenerationTone])[] = [
    [!input.sourceReady, texts.needsSource, 'neutral'],
    [input.isCanceling, texts.canceling, 'info'],
    // A request that runs is newer than an error of the work before it.
    [input.isRequestRunning, preparing, 'info'],
    [input.progressLost !== null, input.progressLost ?? '', 'warning'],
    [input.failure !== null, failureText(texts, input.failure), 'danger'],
    [input.hasGenerationError && hasQuestions, texts.partlyFailed, 'warning'],
    [input.hasGenerationError, texts.failed, 'danger'],
    [input.isPreparing, texts.preparing, 'info'],
    [input.wasCanceled, texts.canceled, 'info'],
    [input.zeroQuestionsGenerated && input.hasReviewEvidence, texts.noUsableAnswer, 'warning'],
    [input.zeroQuestionsGenerated && !hasQuestions, texts.noneFound, 'info'],
    [hasQuestions && input.hasReviewEvidence, texts.readyWithEvidence, 'warning'],
    [input.zeroQuestionsGenerated, texts.noMoreFound(input.questionCount), 'info'],
    [hasQuestions, texts.ready, 'success'],
    [input.sourceProcessing, texts.preparingSource, 'info'],
  ];
  const state = states.find(([applies]) => applies);
  return state === undefined
    ? { message: texts.sourceReady, tone: 'neutral' }
    : { message: state[1], tone: state[2] };
}

function failureText(
  texts: AuthoringTexts['generation'],
  failure: string | null,
): string {
  return failure !== null && failure in texts.failures
    ? texts.failures[failure]
    : texts.failed;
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
