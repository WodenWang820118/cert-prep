import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  signal,
} from '@angular/core';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { QuestionsStore } from '../../../authoring/data';
import {
  CURRENT_LANGUAGE,
  injectTexts,
  messageText,
  type WrongAnswerRead,
} from '../../../core/domain';
import {
  AiInferredAnswerBadgeComponent,
  ButtonComponent,
  returnFocusAfter,
} from '../../../core/ui';
import { AnswerKeyCorrectionStore } from '../../data';
import { aiCanExplain, PRACTICE_TEXTS } from '../../domain';
import {
  ChoiceListComponent,
  RationaleComponent,
  SourceQuoteComponent,
} from '../../ui';
import { AiExplanationComponent } from '../ai-explanation/ai-explanation.component';

/**
 * The answer of a mistake: the choices with the correct one and the one chosen
 * last, the source, the explanation, and the way to correct a wrong answer.
 */
@Component({
  selector: 'app-mistake-answer',
  imports: [AiExplanationComponent, AiInferredAnswerBadgeComponent, ButtonComponent, ChoiceListComponent, RationaleComponent, SourceQuoteComponent, HlmAlert],
  templateUrl: './mistake-answer.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'grid gap-4' },
})
export class MistakeAnswerComponent {
  readonly wrongAnswer = input.required<WrongAnswerRead>();
  /** The `lang` of the source's own text. */
  readonly contentLanguage = input<string | null>(null);
  /** The source and the place in it, as far as they are known. */
  readonly citation = input<string | null>(null);

  private readonly corrections = inject(AnswerKeyCorrectionStore);
  protected readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly questions = inject(QuestionsStore);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly questionId = computed(() => this.wrongAnswer().question_id);
  /** The choices as the question has them now; none when it was deleted. */
  protected readonly presentChoices = computed<readonly string[]>(
    () =>
      this.questions
        .questions()
        .find((question) => question.id === this.questionId())?.choices ?? [],
  );
  /** With both answers, also when the question was changed or deleted since. */
  protected readonly choices = computed(() => {
    const { selected_answer: selected, correct_answer: correct } =
      this.wrongAnswer();
    const answers = correct === null ? [selected] : [correct, selected];
    return [...new Set([...this.presentChoices(), ...answers])];
  });
  protected readonly offersAi = computed(() =>
    aiCanExplain(this.wrongAnswer(), this.language()),
  );

  protected readonly correction = computed(() =>
    this.corrections.correctionOf(this.questionId()),
  );
  private readonly asked = linkedSignal({
    source: this.questionId,
    computation: () => false,
  });
  /** Until the correction is saved, which its message tells. */
  protected readonly correcting = computed(
    () => this.asked() && this.correction().message === null,
  );
  protected readonly newAnswer = signal('');
  protected readonly error = computed(() => {
    const { error } = this.correction();
    return error === null ? null : messageText(error);
  });

  constructor() {
    returnFocusAfter(
      () => this.correction().saving,
      () => this.query('button[data-save]'),
    );
  }

  protected beginCorrection(): void {
    this.corrections.clear(this.questionId());
    this.newAnswer.set('');
    this.asked.set(true);
    this.focusAfterRender('input[type="radio"]');
  }

  protected cancelCorrection(): void {
    this.corrections.clear(this.questionId());
    this.asked.set(false);
    this.focusAfterRender('button[data-correct]');
  }

  protected save(): void {
    this.corrections.correct(this.questionId(), this.newAnswer());
  }

  private focusAfterRender(selector: string): void {
    afterNextRender(() => this.query(selector)?.focus(), {
      injector: this.injector,
    });
  }

  private query(selector: string): HTMLElement | null {
    return this.element.nativeElement.querySelector<HTMLElement>(selector);
  }
}
