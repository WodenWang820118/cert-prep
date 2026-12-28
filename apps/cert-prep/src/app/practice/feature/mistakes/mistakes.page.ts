import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { OperationStore } from '../../../core/data';
import {
  contentLanguage,
  CURRENT_LANGUAGE,
  injectTexts,
  messageText,
} from '../../../core/domain';
import {
  ButtonComponent,
  PageHeadComponent,
  returnFocusAfter,
} from '../../../core/ui';
import { SourceImportStore } from '../../../source-library/data';
import {
  AnswerKeyCorrectionStore,
  PracticeStore,
  ReviewDisplayService,
  ReviewRetryNavigationService,
  WrongAnswersStore,
} from '../../data';
import {
  calendarDayLabel,
  MAX_PRACTICE_QUESTIONS,
  mistakesBySource,
  PRACTICE_TEXTS,
  type ListedMistakesOfSource,
} from '../../domain';
import { MistakeListComponent } from '../../ui';
import { MistakeDetailComponent } from '../mistake-detail/mistake-detail.component';

/** What is due today, all mistakes by source and page, and the chosen one. */
@Component({
  selector: 'app-mistakes-page',
  imports: [RouterLink, ButtonComponent, HlmAlert, MistakeDetailComponent, MistakeListComponent, PageHeadComponent],
  templateUrl: './mistakes.page.html',
  styleUrl: './mistakes.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block', '(window:focus)': 'mistakes.refresh()' },
})
export class MistakesPage {
  protected readonly corrections = inject(AnswerKeyCorrectionStore);
  protected readonly mistakes = inject(WrongAnswersStore);
  protected readonly operations = inject(OperationStore);
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly questionLimit = MAX_PRACTICE_QUESTIONS;
  private readonly display = inject(ReviewDisplayService);
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly practice = inject(PracticeStore);
  private readonly retryNavigation = inject(ReviewRetryNavigationService);
  private readonly sourceImport = inject(SourceImportStore);
  private readonly sources = this.sourceImport.sources;
  private readonly knownSources = computed(() =>
    this.sourceImport.sourcesLoading() || this.sourceImport.sourcesError()
      ? null
      : this.sources(),
  );
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly correctionMessageElement =
    viewChild<ElementRef<HTMLElement>>('corrected');

  protected readonly heading = computed(() => {
    const texts = this.texts().mistakes;
    const due = this.mistakes.due().length;
    if (due > 0) return texts.dueToday(due);
    const next = this.mistakes.nextReviewOn();
    return next === null ? texts.title : texts.noneDueToday(this.dayLabel(next));
  });
  /** Why no practice can start, such as an unfinished one. */
  protected readonly startBlocker = computed(() =>
    this.practice.startBlocker('review_retry'),
  );
  protected readonly correctionMessage = computed(() => {
    const { message } = this.corrections.state();
    return message === null ? null : messageText(message);
  });

  private readonly bySource = computed(() =>
    mistakesBySource(
      this.mistakes.wrongAnswers(),
      this.sources().map((source) => source.id),
    ),
  );
  protected readonly listed = computed<readonly ListedMistakesOfSource[]>(() =>
    this.bySource().map(({ sourceId, places }) => {
      const source = this.sources().find(({ id }) => id === sourceId);
      return {
        key: sourceId ?? '',
        label: source?.filename ?? this.display.sourceLabel(this.knownSources(), sourceId),
        places: places.map(({ key, missCount, wrongAnswers }) => ({
          key,
          label: this.display.citationLabel(wrongAnswers[0]),
          missCount,
          mistakes: wrongAnswers.map((wrongAnswer) => ({
            questionId: wrongAnswer.question_id,
            question: wrongAnswer.question,
            contentLanguage: contentLanguage(source?.language_hint),
            day: wrongAnswer.is_due
              ? this.texts().mistakes.today
              : this.dayLabel(wrongAnswer.next_review_on),
          })),
        })),
      };
    }),
  );

  private readonly chosenId = signal<string | null>(null);
  /** What the learner chose, else the first one due, else the first. */
  protected readonly chosen = computed(() => {
    const inOrder = this.bySource().flatMap(({ places }) =>
      places.flatMap(({ wrongAnswers }) => wrongAnswers),
    );
    const chosenId = this.chosenId();
    return (
      inOrder.find(({ question_id }) => question_id === chosenId) ??
      inOrder.find(({ is_due }) => is_due) ??
      inOrder[0] ??
      null
    );
  });

  constructor() {
    this.mistakes.refresh();
    this.corrections.clear();
    this.returnFocus();
  }

  protected choose(questionId: string): void {
    this.chosenId.set(questionId);
    this.corrections.clear();
    afterNextRender(
      () =>
        this.element.nativeElement
          .querySelector('#chosen-mistake')
          ?.scrollIntoView?.({ block: 'nearest' }),
      { injector: this.injector },
    );
  }

  private pressed: Element | null = null;

  protected review(attemptIds: readonly string[]): void {
    this.pressed = document.activeElement;
    this.retryNavigation.start(attemptIds).subscribe();
  }

  protected reviewDue(): void {
    this.review(this.mistakes.due().map(({ attempt_id }) => attempt_id));
  }

  private dayLabel(day: string): string {
    return calendarDayLabel(day, this.language());
  }

  private returnFocus(): void {
    returnFocusAfter(
      () => this.operations.isBusyFor('session'),
      () => this.pressed as HTMLElement | null,
    );
    // The saved form is gone, and the question may be gone with it.
    afterRenderEffect(() => {
      this.correctionMessageElement()?.nativeElement.focus();
    });
  }
}
