import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';
import { HlmRadioGroupImports } from '@spartan-ng/helm/radio-group';
import { QuestionsStore } from '../../../authoring/data';
import { OperationStore } from '../../../core/data';
import { CURRENT_LANGUAGE, injectTexts } from '../../../core/domain';
import {
  ButtonComponent,
  PageHeadComponent,
  returnFocusAfter,
} from '../../../core/ui';
import {
  PracticeScopeStore,
  PracticeStore,
  UnfinishedPracticeStore,
  WrongAnswersStore,
} from '../../data';
import {
  calendarDayLabel,
  MAX_PRACTICE_QUESTIONS,
  PRACTICE_TEXTS,
} from '../../domain';
import { UnfinishedPracticeComponent } from '../unfinished-practice/unfinished-practice.component';

/** What the next practice takes its questions from, and its start. */
@Component({
  selector: 'app-practice-start',
  imports: [RouterLink, ButtonComponent, PageHeadComponent, UnfinishedPracticeComponent, HlmFieldImports, HlmInput, HlmNativeSelect, HlmRadioGroupImports],
  templateUrl: './practice-start.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { class: 'block' },
})
export class PracticeStartComponent {
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  protected readonly operations = inject(OperationStore);
  protected readonly scopes = inject(PracticeScopeStore);
  protected readonly unfinished = inject(UnfinishedPracticeStore);
  protected readonly mistakes = inject(WrongAnswersStore);
  protected readonly scopeOrder = [
    'random_draw',
    'full_source',
    'review_retry',
  ] as const;
  protected readonly questionLimit = MAX_PRACTICE_QUESTIONS;
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly practice = inject(PracticeStore);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly again = viewChild('again', {
    read: ElementRef<HTMLButtonElement>,
  });
  private loadsAgain = false;

  protected readonly blocker = computed(() =>
    this.practice.startBlocker(this.scopes.scope()),
  );
  protected readonly largestDraw = computed(() =>
    Math.min(this.questionLimit, this.scopes.questionCount()),
  );
  /**
   * What the learner is typing as the number of questions, or nothing. The field
   * is written anew with the number that counts, and that ends the typing.
   */
  protected readonly typedCount = linkedSignal<unknown, string | null>({
    source: () => [
      this.scopes.scope(),
      this.scopes.effectiveRandomQuestionCount(),
    ],
    computation: () => null,
  });
  /** How many questions the practice will have, if one can start with them. */
  protected readonly plannedCount = computed(() => {
    if (this.blocker() !== null) return null;
    const typed = this.typedCount();
    if (typed === null) return this.scopes.plannedCount();
    const count = Number(typed);
    return Number.isInteger(count) && count >= 1 && count <= this.largestDraw()
      ? count
      : null;
  });
  /**
   * Why there is nothing to choose. Nothing while something still loads, and
   * when the questions could not be loaded, which is said for the whole app.
   */
  protected readonly nothingToChoose = computed(() => {
    if (
      !this.scopes.isEmpty() ||
      this.questionsStore.questionsLoading() ||
      this.questionsStore.questionsError()
    ) {
      return null;
    }
    const { mistakes, start } = this.texts();
    if (this.mistakes.loadFailed()) return mistakes.notLoaded;
    const next = this.mistakes.nextReviewOn();
    if (next !== null) {
      return start.nothingBefore(calendarDayLabel(next, this.language()));
    }
    return this.mistakes.loaded() ? start.empty : null;
  });

  constructor() {
    returnFocusAfter(
      () => this.mistakes.loading(),
      () => {
        if (!this.loadsAgain) return null;
        this.loadsAgain = false;
        return this.again()?.nativeElement ?? this.firstChoice();
      },
    );
    let offered = false;
    afterRenderEffect(() => {
      const offers = this.unfinished.summary() !== null;
      // Given up: the button that had the focus is gone with its block.
      if (offered && !offers && document.activeElement === document.body) {
        this.focusScope();
      }
      offered = offers;
    });
  }

  /** For the learner who comes back from a result with the keyboard. */
  focusScope(): void {
    this.firstChoice()?.focus();
  }

  protected loadMistakesAgain(): void {
    this.loadsAgain = true;
    this.mistakes.refresh();
  }

  /** The chosen scope, else the heading of a page without any choice. */
  private firstChoice(): HTMLElement | null {
    const page = this.element.nativeElement;
    return (
      page.querySelector<HTMLElement>('input[name="practiceScope"]:checked') ??
      page.querySelector('h1')
    );
  }

  protected setQuestionCount(field: HTMLInputElement): void {
    this.scopes.setSessionQuestionCount(field.value);
    // The number that counts, also when it is the one from before.
    field.value = String(this.scopes.effectiveRandomQuestionCount());
    this.typedCount.set(null);
  }

  protected start(event: Event): void {
    event.preventDefault();
    this.practice.createPracticeSession();
  }
}
