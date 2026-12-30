import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { QuestionsStore } from '../../data';
import { OperationStore } from '../../../core/data';
import { SourceLibraryStore } from '../../../source-library/data';
import { QuestionGenerationStatusComponent } from '../../ui';
import { QuestionEditorCardComponent } from '../../ui';
import type {
  QuestionGenerationAction,
  QuestionGenerationStatusViewModel,
  QuestionEditorAction,
  QuestionEditorViewModel,
} from '../../domain';
import {
  AUTHORING_TEXTS,
  cloneQuestionEdit,
  formatQuestionGenerationMessage,
} from '../../domain';
import {
  contentLanguage,
  injectTexts,
  type ManualQuestionGenerationRead,
} from '../../../core/domain';
import { AppIconComponent, ButtonComponent } from '../../../core/ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmEmpty } from '@spartan-ng/helm/empty';
import { HlmInput } from '@spartan-ng/helm/input';

interface OfASource {
  readonly project_id: string;
  readonly source_id: string;
}

function isAbout(
  operation: OfASource | null,
  source: { readonly id: string; readonly project_id: string } | null,
): boolean {
  return (
    operation?.source_id === source?.id && operation?.project_id === source?.project_id
  );
}

function hasEndedWithoutQuestions(operation: ManualQuestionGenerationRead | null): boolean {
  if (operation?.status !== 'succeeded') return false;
  const generated =
    'generatedCount' in operation ? operation.generatedCount : operation.generated_count;
  return generated === 0;
}

/** Asked again, the language model may answer for them. With new questions the numbers tell nothing:
 * the request ends as soon as it has as many as the learner wanted. */
function hasPagesWithoutAnswer(operation: ManualQuestionGenerationRead | null): boolean {
  return (
    operation !== null &&
    hasEndedWithoutQuestions(operation) &&
    operation.pages_done < operation.pages_total
  );
}

@Component({
  selector: 'app-questions-panel',
  imports: [QuestionGenerationStatusComponent, QuestionEditorCardComponent, FormsModule, RouterLink, AppIconComponent, ButtonComponent, HlmAlert, HlmEmpty, HlmInput],
  templateUrl: './questions-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class QuestionsPanelComponent {
  protected readonly texts = injectTexts(AUTHORING_TEXTS);
  protected readonly questionsStore = inject(QuestionsStore);
  protected readonly operations = inject(OperationStore);
  protected readonly sourceLibrary = inject(SourceLibraryStore);

  private readonly activeSourceId = computed(
    () => this.sourceLibrary.activeSource()?.id ?? null,
  );
  private readonly resumeOfActiveSource = effect((onCleanup) => {
    if (this.activeSourceId() === null) return;
    const lookup = untracked(() => this.questionsStore.resumeManualQuestionGeneration());
    onCleanup(() => lookup?.unsubscribe());
  });

  /** The learner's request for questions of the source that is shown. */
  private readonly request = computed(() => {
    const operation = this.questionsStore.manualQuestionGeneration();
    return isAbout(operation, this.sourceLibrary.activeSource()) ? operation : null;
  });

  protected readonly generationStatus =
    computed<QuestionGenerationStatusViewModel>(() => {
      const operation = this.request();
      const jobSummary = this.questionsStore.questionJobSummary();
      const hasQuestions =
        this.questionsStore.activeSourcePlayableQuestions().length > 0;
      const isPreparing =
        this.questionsStore.isManualQuestionGenerationActive() || jobSummary.active > 0;
      const hasGenerationError =
        operation?.status === 'failed' ||
        hasPagesWithoutAnswer(operation) ||
        jobSummary.failed > 0 ||
        (jobSummary.skipped > 0 && jobSummary.succeeded === 0) ||
        this.questionsStore.manualQuestionGenerationStreamError() !== null ||
        this.questionsStore.streamError() !== null;
      const reviewEvidence = (operation?.unavailable_blocks ?? [])
        .map((block) => ({
          citationPage: block.citation_page ?? null,
          sourceExcerpt: block.source_excerpt?.trim() || null,
        }))
        .filter(
          (evidence) =>
            evidence.citationPage !== null || evidence.sourceExcerpt !== null,
        );
      const message = formatQuestionGenerationMessage(this.texts().generation, {
        sourceReady: this.sourceLibrary.canGenerateQuestions(),
        sourceProcessing: this.sourceLibrary.isParsing(),
        hasQuestions,
        isCanceling: this.questionsStore.isCanceling(),
        isRequestRunning: this.questionsStore.isManualQuestionGenerationProgressActive(),
        pages: {
          done: operation?.pages_done ?? 0,
          total: operation?.pages_total ?? 0,
        },
        isPreparing,
        hasGenerationError,
        hasReviewEvidence: reviewEvidence.length > 0,
        wasCanceled: operation?.status === 'canceled',
        zeroQuestionsGenerated: hasEndedWithoutQuestions(operation),
      });

      return {
        ...message,
        canGenerate: this.sourceLibrary.canGenerateQuestions() && !isPreparing,
        generateBusy: this.operations.isBusyFor('questions') || isPreparing,
        canRetry:
          operation?.status === 'failed' ||
          hasPagesWithoutAnswer(operation) ||
          this.questionsStore.canRetryQuestionJobs() ||
          this.questionsStore.manualQuestionGenerationStreamError() !== null ||
          this.questionsStore.streamError() !== null,
        retryBusy: this.operations.isBusyFor('questions'),
        canCancel:
          this.questionsStore.canCancelManualQuestionGeneration() ||
          this.questionsStore.canCancelActiveQuestionJobs(),
        cancelBusy:
          this.questionsStore.manualQuestionGenerationCanceling() ||
          this.questionsStore.cancelingQuestionJobs(),
        reviewEvidence,
      };
    });

  protected readonly questionCards = computed<
    readonly QuestionEditorViewModel[]
  >(() =>
    this.questionsStore.activeSourcePlayableQuestions().map((question) => {
        const isEditing = this.questionsStore.isEditing(question);
        return {
          id: question.id,
          fieldPrefix: `question-${question.id}`,
          question: question.question,
          choices: [...question.choices],
          answer: question.answer ?? '',
          rationale: question.rationale ?? '',
          citationPage: question.citation_page,
          sourceExcerpt: question.source_excerpt?.trim() || null,
          contentLanguage: contentLanguage(this.sourceLibrary.activeSource()?.language_hint),
          isEditing,
          edit: isEditing ? cloneQuestionEdit(this.questionsStore.questionEdit(question)) : null,
          saveBusy: this.operations.isBusyFor('saveQuestion'),
          answerKeySource: question.answer_key_source,
        };
      }),
  );

  protected readonly hasPlayableQuestions = computed(
    () => this.questionsStore.activeSourcePlayableQuestions().length > 0,
  );

  protected readonly saveResult = computed(() =>
    this.operations.status() === 'Question saved'
      ? this.texts().saved
      : null,
  );

  protected handleGenerationAction(action: QuestionGenerationAction): void {
    switch (action.type) {
      case 'generate':
        this.questionsStore.generateQuestions('hybrid_reasoning');
        return;
      case 'cancel':
        if (this.questionsStore.canCancelManualQuestionGeneration()) {
          this.questionsStore.cancelManualQuestionGeneration();
        }
        if (this.questionsStore.canCancelActiveQuestionJobs()) {
          this.questionsStore.cancelActiveQuestionJobs();
        }
        return;
      case 'retry':
        this.retryGeneration();
        return;
    }
  }

  protected handleQuestionAction(
    card: QuestionEditorViewModel,
    action: QuestionEditorAction,
  ): void {
    const question = this.questionsStore
      .activeSourceQuestions()
      .find((candidate) => candidate.id === card.id);
    if (question === undefined) {
      return;
    }

    switch (action.type) {
      case 'start-edit':
        this.questionsStore.startEdit(question);
        return;
      case 'cancel-edit':
        this.questionsStore.cancelEdit(question);
        return;
      case 'save':
        this.questionsStore.saveQuestion(question);
        return;
      case 'set-question':
        this.questionsStore.setEditQuestion(question.id, action.value);
        return;
      case 'set-choice':
        this.questionsStore.setEditChoice(question.id, action.index, action.value);
        return;
      case 'add-choice':
        this.questionsStore.addEditChoice(question.id);
        return;
      case 'remove-choice':
        this.questionsStore.removeEditChoice(question.id, action.index);
        return;
      case 'set-answer':
        this.questionsStore.setEditAnswer(question.id, action.value);
        return;
      case 'set-rationale':
        this.questionsStore.setEditRationale(question.id, action.value);
        return;
    }
  }

  private retryGeneration(): void {
    const operation = this.questionsStore.manualQuestionGeneration();
    if (operation?.status === 'failed' || hasPagesWithoutAnswer(operation)) {
      this.questionsStore.generateQuestions('hybrid_reasoning');
      return;
    }
    if (
      this.questionsStore.manualQuestionGenerationStreamError() !== null &&
      this.questionsStore.isManualQuestionGenerationActive()
    ) {
      this.questionsStore.retryManualQuestionGenerationStream();
      return;
    }
    if (this.questionsStore.canRetryQuestionJobs()) {
      this.questionsStore.retryQuestionJobs();
      return;
    }
    if (this.questionsStore.streamError() !== null) {
      this.questionsStore.retryQuestionStream();
      return;
    }
    this.questionsStore.generateQuestions('hybrid_reasoning');
  }
}
