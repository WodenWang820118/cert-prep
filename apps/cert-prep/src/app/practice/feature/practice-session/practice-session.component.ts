import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  output,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { OperationStore } from '../../../core/data';
import { contentLanguage, injectTexts } from '../../../core/domain';
import { ActionBarComponent, ButtonComponent } from '../../../core/ui';
import { SourceImportStore } from '../../../source-library/data';
import {
  PracticeStore,
  ReviewDisplayService,
  RunningPracticeStore,
  UnfinishedPracticeStore,
} from '../../data';
import { PRACTICE_TEXTS } from '../../domain';
import { AnswerSheetComponent, PracticeKeysDirective } from '../../ui';
import { AbandonPracticeComponent } from '../abandon-practice/abandon-practice.component';
import { PracticeQuestionComponent } from '../practice-question/practice-question.component';

/** The running practice with its answer sheet, by mouse or keyboard alone. */
@Component({
  selector: 'app-practice-session',
  imports: [RouterLink, AbandonPracticeComponent, ActionBarComponent, AnswerSheetComponent, ButtonComponent, PracticeKeysDirective, PracticeQuestionComponent],
  templateUrl: './practice-session.component.html',
  styleUrl: './practice-session.component.css',
  changeDetection: ChangeDetectionStrategy.Eager,
})
export class PracticeSessionComponent {
  readonly again = output<void>();

  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly practice = inject(PracticeStore);
  protected readonly running = inject(RunningPracticeStore);
  protected readonly unfinished = inject(UnfinishedPracticeStore);
  private readonly display = inject(ReviewDisplayService);
  private readonly sourceImport = inject(SourceImportStore);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly next = viewChild('next', {
    read: ElementRef<HTMLButtonElement>,
  });

  private readonly source = computed(() => {
    const sourceId = this.running.shownQuestion()?.question?.source_id;
    return this.sourceImport.sources().find((source) => source.id === sourceId);
  });
  protected readonly contentLanguage = computed(() =>
    contentLanguage(this.source()?.language_hint),
  );
  protected readonly citation = computed(() =>
    this.display.citedPlace(
      this.source()?.filename ?? null,
      this.running.shownQuestion()?.question ?? null,
    ),
  );
  protected readonly nextLabel = computed(() => {
    const texts = this.texts().session;
    const next = this.running.nextOpenNumber();
    if (next === null) return texts.seeResult;
    return next - 1 === this.running.shownQuestion()?.number
      ? texts.next
      : texts.backTo(next);
  });

  constructor() {
    // The control that led here is gone with its page.
    this.afterRender(() => {
      if (document.activeElement === document.body) this.focusHeading();
    });
    this.goOnWhenGraded();
  }

  protected goOn(): void {
    this.running.showNext();
    this.afterRender(() => this.focusHeading());
  }

  protected submitOrGoOn(): void {
    if (this.running.shownQuestion()?.attempt) this.goOn();
    else if (this.running.selectedAnswer()) this.practice.submitAnswer();
  }

  protected choose(number: number): void {
    const shown = this.running.shownQuestion();
    const choice = shown?.question?.choices[number - 1];
    if (choice !== undefined && shown?.attempt === null) {
      this.running.selectAnswer(choice);
      this.query('input[type="radio"]', number - 1)?.focus();
    }
  }

  /**
   * The grade of the question on screen brings the focus to what comes next,
   * but not away from the question whether to give the practice up.
   */
  private goOnWhenGraded(): void {
    let waitingFor: number | null = null;
    effect(() => {
      const shown = this.running.shownQuestion();
      const graded = shown?.attempt != null;
      if (graded && shown?.number === waitingFor) {
        this.afterRender(() => {
          const asked = this.query('app-abandon-practice [role="alert"]');
          if (!asked?.contains(document.activeElement)) {
            this.next()?.nativeElement.focus();
          }
          this.query('app-answer-explanation')?.scrollIntoView?.({
            block: 'nearest',
          });
        });
      }
      waitingFor = graded ? null : (shown?.number ?? null);
    });
  }

  private focusHeading(): void {
    this.query('h1')?.focus();
  }

  private query(selector: string, index = 0): HTMLElement | undefined {
    return this.element.nativeElement.querySelectorAll<HTMLElement>(selector)[
      index
    ];
  }

  private afterRender(callback: () => void): void {
    afterNextRender(callback, { injector: this.injector });
  }
}
