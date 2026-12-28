import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { OperationStore } from '../../../core/data';
import {
  contentLanguage,
  CURRENT_LANGUAGE,
  injectTexts,
  type WrongAnswerRead,
} from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { SourceImportStore } from '../../../source-library/data';
import { AnswerKeyCorrectionStore, ReviewDisplayService } from '../../data';
import { calendarDayLabel, PRACTICE_TEXTS, reviewDays } from '../../domain';
import { ReviewDaysComponent } from '../../ui';
import { MistakeAnswerComponent } from '../mistake-answer/mistake-answer.component';

/**
 * One mistake: the question, its review days, and what can be done with it. The
 * answer is not on the page before the learner asks for it.
 */
@Component({
  selector: 'app-mistake-detail',
  imports: [ButtonComponent, MistakeAnswerComponent, ReviewDaysComponent],
  templateUrl: './mistake-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid content-start gap-5' },
})
export class MistakeDetailComponent {
  readonly wrongAnswer = input.required<WrongAnswerRead>();
  /** The id of the text that says why no practice can start now, if so. */
  readonly startBlocker = input<string | null>(null);
  readonly reviewRequested = output<void>();

  protected readonly corrections = inject(AnswerKeyCorrectionStore);
  protected readonly operations = inject(OperationStore);
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly display = inject(ReviewDisplayService);
  private readonly sources = inject(SourceImportStore).sources;

  private readonly source = computed(() =>
    this.sources().find(({ id }) => id === this.wrongAnswer().source_id),
  );
  protected readonly contentLanguage = computed(() =>
    contentLanguage(this.source()?.language_hint),
  );
  protected readonly citation = computed(() =>
    this.display.citedPlace(this.source()?.filename ?? null, this.wrongAnswer()),
  );
  protected readonly days = computed(() => reviewDays(this.wrongAnswer()));
  private readonly nextDay = computed(() =>
    calendarDayLabel(this.wrongAnswer().next_review_on, this.language()),
  );
  protected readonly nextLabel = computed(() =>
    this.wrongAnswer().is_due
      ? this.texts().mistakes.dueSince(this.nextDay())
      : this.nextDay(),
  );
  protected readonly note = computed(() =>
    this.wrongAnswer().is_due
      ? this.texts().mistakes.tryAgainFirst
      : this.texts().mistakes.notDueYet(this.nextDay()),
  );
  private readonly questionId = computed(() => this.wrongAnswer().question_id);
  /** Closed again for each question, not when the list is loaded again. */
  protected readonly answerShown = linkedSignal({
    source: this.questionId,
    computation: () => false,
  });
}
