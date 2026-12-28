import {
  Component,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  contentLanguage,
  injectTexts,
  messageText,
  type Message,
  type WrongAnswerRead,
} from '../../../core/domain';
import {
  aiCanExplain,
  isWrittenByModel,
  PRACTICE_TEXTS,
} from '../../domain';
import { ReviewDisplayService } from '../../data';
import { displayChoice } from '../../../authoring/domain';
import { QuestionsStore } from '../../../authoring/data';
import { OperationStore } from '../../../core/data';
import { ReviewRetryNavigationService } from '../../data';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import { WrongAnswerRetryStore } from '../../data';
import { RationaleComponent } from '../../ui';
import {
  AiInferredAnswerBadgeComponent,
  AppIconComponent,
  ButtonComponent,
  PageHeadComponent,
  RadioRowDirective,
} from '../../../core/ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmEmpty } from '@spartan-ng/helm/empty';

@Component({
  selector: 'app-wrong-answer-retry',
  imports: [RouterLink, AiInferredAnswerBadgeComponent, AppIconComponent, ButtonComponent, PageHeadComponent, RadioRowDirective, RationaleComponent, HlmAlert, HlmBadge, HlmEmpty],
  templateUrl: './wrong-answer-retry.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './wrong-answer-retry.component.css',
})
export class WrongAnswerRetryComponent {
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly projects = inject(ProjectStore);
  protected readonly review = inject(WrongAnswerRetryStore);
  protected readonly sourceImport = inject(SourceImportStore);
  private readonly display = inject(ReviewDisplayService);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly retryNavigation = inject(ReviewRetryNavigationService);

  protected readonly aiCanExplain = aiCanExplain;
  protected readonly isWrittenByModel = isWrittenByModel;
  protected readonly busyActions = ['review', 'session'] as const;
  protected readonly correctingQuestionId = signal<string | null>(null);
  protected readonly selectedCorrection = signal('');

  protected readonly canStartWrongAnswerRetry = computed(
    () =>
      this.projects.selectedProject() !== null &&
      this.review.wrongAnswers().length > 0 &&
      !this.operations.isBusyFor(this.busyActions),
  );

  protected startWrongAnswerRetry(): void {
    this.startRetrySession(
      this.review.wrongAnswers().map((wrongAnswer) => wrongAnswer.attempt_id),
    );
  }

  protected retryWrongAnswer(
    wrongAnswer: WrongAnswerRead,
  ): void {
    this.startRetrySession([wrongAnswer.attempt_id]);
  }

  protected sourceLabel(sourceId: string | null): string | null {
    return this.display.sourceLabel(this.sourceImport.sources(), sourceId);
  }

  protected citationLabel(wrong: WrongAnswerRead): string {
    return this.display.citationLabel(wrong);
  }

  protected contentLanguage(wrong: WrongAnswerRead): string | null {
    return contentLanguage(
      this.sourceImport.sources().find((source) => source.id === wrong.source_id)
        ?.language_hint,
    );
  }

  protected lastWrongDateLabel(value: string | null): string {
    return this.display.reviewDateLabel(value);
  }

  protected answerLabel(wrong: WrongAnswerRead, answer: string): string {
    return displayChoice(this.correctionChoices(wrong), answer);
  }

  protected correctionChoices(wrong: WrongAnswerRead): readonly string[] {
    return (
      this.questionsStore.questions().find((question) => question.id === wrong.question_id)
        ?.choices ?? []
    );
  }

  protected correctionBusy(wrong: WrongAnswerRead): boolean {
    const correction = this.review.answerKeyCorrection();
    return correction.saving && correction.questionId === wrong.question_id;
  }

  protected correctionMessage(wrong: WrongAnswerRead): string | null {
    const correction = this.review.answerKeyCorrection();
    return correction.questionId === wrong.question_id
      ? textOrNull(correction.message)
      : null;
  }

  protected correctionError(wrong: WrongAnswerRead): string | null {
    const correction = this.review.answerKeyCorrection();
    return correction.questionId === wrong.question_id
      ? textOrNull(correction.error)
      : null;
  }

  protected clearedCorrectionMessage(): string | null {
    const correction = this.review.answerKeyCorrection();
    if (correction.message === null || correction.questionId === null) {
      return null;
    }
    const listed = this.review
      .wrongAnswers()
      .some((wrong) => wrong.question_id === correction.questionId);
    return listed ? null : messageText(correction.message);
  }

  protected beginAnswerKeyCorrection(questionId: string): void {
    this.correctingQuestionId.set(questionId);
    this.selectedCorrection.set('');
  }

  protected cancelAnswerKeyCorrection(): void {
    this.correctingQuestionId.set(null);
    this.selectedCorrection.set('');
  }

  protected saveCorrectAnswer(wrong: WrongAnswerRead): void {
    const answer = this.selectedCorrection();
    if (answer.length === 0 || this.correctionBusy(wrong)) {
      return;
    }
    this.review.correctAnswerKey(wrong.question_id, answer);
  }

  private startRetrySession(
    attemptIds: readonly string[],
  ): void {
    this.retryNavigation.start(attemptIds).subscribe();
  }
}

function textOrNull(message: Message | null): string | null {
  return message === null ? null : messageText(message);
}
