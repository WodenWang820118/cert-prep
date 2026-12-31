import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmCollapsibleImports } from '@spartan-ng/helm/collapsible';
import { OperationStore } from '../../../core/data';
import {
  contentLanguage,
  CURRENT_LANGUAGE,
  injectTexts,
  type WrongAnswerRead,
} from '../../../core/domain';
import { ButtonComponent } from '../../../core/ui';
import { SourceImportStore } from '../../../source-library/data';
import {
  AnswerKeyCorrectionStore,
  AnswerLookStore,
  QuestionPassageService,
  ReviewDisplayService,
  UnreadBlanksService,
} from '../../data';
import { calendarDayLabel, PRACTICE_TEXTS, reviewDays } from '../../domain';
import { BlanksNotReadComponent, PassageComponent, ReviewDaysComponent } from '../../ui';
import { MistakeAnswerComponent } from '../mistake-answer/mistake-answer.component';

/**
 * One mistake: the question, its review days, and what can be done with it. The
 * answer is not on the page before the learner asks for it.
 */
@Component({
  selector: 'app-mistake-detail',
  imports: [BlanksNotReadComponent, ButtonComponent, HlmAlert, HlmCollapsibleImports, MistakeAnswerComponent, PassageComponent, ReviewDaysComponent],
  templateUrl: './mistake-detail.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid content-start gap-5' },
})
export class MistakeDetailComponent {
  readonly wrongAnswer = input.required<WrongAnswerRead>();
  /** The id of the text that says why no practice can start now, if so. */
  readonly startBlocker = input<string | null>(null);
  readonly reviewRequested = output<void>();
  /** The question has to stay chosen: with its answer shown it is not due. */
  readonly answerRequested = output<void>();

  protected readonly corrections = inject(AnswerKeyCorrectionStore);
  protected readonly operations = inject(OperationStore);
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly looks = inject(AnswerLookStore);
  private readonly display = inject(ReviewDisplayService);
  private readonly passages = inject(QuestionPassageService);
  private readonly unreadBlanks = inject(UnreadBlanksService);
  private readonly sources = inject(SourceImportStore).sources;
  private readonly injector = inject(Injector);
  private readonly toggle = viewChild.required('toggle', {
    read: ElementRef<HTMLButtonElement>,
  });
  private readonly answer = viewChild('answer', {
    read: ElementRef<HTMLElement>,
  });

  private readonly source = computed(() =>
    this.sources().find(({ id }) => id === this.wrongAnswer().source_id),
  );
  protected readonly contentLanguage = computed(() =>
    contentLanguage(this.source()?.language_hint),
  );
  protected readonly words = computed(() =>
    this.display.questionWords(
      this.wrongAnswer().question,
      this.contentLanguage(),
    ),
  );
  protected readonly passage = computed(() =>
    this.passages.passageOf(this.wrongAnswer().question_id, this.wrongAnswer()),
  );
  protected readonly hasUnreadBlanks = computed(() =>
    this.unreadBlanks.has(this.wrongAnswer().question_id),
  );
  /** Folded for each question that is chosen. Reading it is no look at the answer. */
  protected readonly passageShown = linkedSignal({
    source: () => this.wrongAnswer().question_id,
    computation: () => false,
  });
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
  /**
   * Closed again for each question, not when the list is loaded again. It closes
   * also when the question becomes due, on a page left open until that day: the
   * service does not know that the answer is still on it.
   */
  protected readonly answerShown = linkedSignal<
    { readonly id: string; readonly due: boolean },
    boolean
  >({
    source: () => ({
      id: this.wrongAnswer().question_id,
      due: this.wrongAnswer().is_due,
    }),
    computation: ({ id, due }, previous) =>
      previous?.source.id === id &&
      (previous.source.due || !due) &&
      previous.value,
  });
  /** Whether a look at the answer costs the learner the review of today. */
  protected readonly showingCosts = computed(
    () => this.wrongAnswer().is_due && !this.answerShown(),
  );
  protected readonly failure = computed(() =>
    this.looks.failureOf(this.wrongAnswer().question_id),
  );

  constructor() {
    let openId: string | null = null;
    // Runs while a closed answer is still on the page, with the focus in it.
    effect(() => {
      const id = this.wrongAnswer().question_id;
      if (this.answerShown()) {
        openId = id;
        return;
      }
      const hadFocus = untracked(this.answer)?.nativeElement.contains(
        document.activeElement,
      );
      if (hadFocus && openId === id) {
        afterNextRender(() => this.toggle().nativeElement.focus(), {
          injector: this.injector,
        });
      }
    });
  }

  protected toggleAnswer(): void {
    if (this.answerShown()) {
      this.answerShown.set(false);
      return;
    }
    const asked = this.wrongAnswer();
    this.answerRequested.emit();
    this.looks.look(asked).subscribe((mayShow) => {
      if (mayShow && this.wrongAnswer().question_id === asked.question_id) {
        this.answerShown.set(true);
      }
    });
  }
}
