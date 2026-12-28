import type { AuthoringTexts } from './authoring.texts';
import type {
  QuestionEditValuesLike,
  QuestionGenerationMessage,
  QuestionGenerationMessageInput,
  QuestionEditorViewModel,
} from './questions-panel.contracts';

export function formatQuestionGenerationMessage(
  texts: AuthoringTexts['generation'],
  input: QuestionGenerationMessageInput,
): QuestionGenerationMessage {
  if (!input.sourceReady) {
    return {
      message: texts.needsSource,
      tone: 'neutral',
    };
  }

  if (input.hasGenerationError && input.hasQuestions) {
    return {
      message: texts.partlyFailed,
      tone: 'warning',
    };
  }

  if (input.hasGenerationError) {
    return {
      message: texts.failed,
      tone: 'danger',
    };
  }

  if (input.isPreparing) {
    return {
      message: texts.preparing,
      tone: 'info',
    };
  }

  if (input.zeroQuestionsGenerated) {
    return {
      message: texts.noneFound,
      tone: 'info',
    };
  }

  if (input.hasQuestions && input.hasReviewEvidence) {
    return {
      message: texts.readyWithEvidence,
      tone: 'warning',
    };
  }

  if (input.hasQuestions) {
    return {
      message: texts.ready,
      tone: 'success',
    };
  }

  if (input.sourceProcessing) {
    return {
      message: texts.preparingSource,
      tone: 'info',
    };
  }

  return {
    message: texts.sourceReady,
    tone: 'neutral',
  };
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
