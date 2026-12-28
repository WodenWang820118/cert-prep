import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { HlmFieldImports } from '@spartan-ng/helm/field';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';
import { HlmRadioGroupImports } from '@spartan-ng/helm/radio-group';
import { QuestionsStore } from '../../../authoring/data';
import { OperationStore } from '../../../core/data';
import { injectTexts } from '../../../core/domain';
import { ButtonComponent, PageHeadComponent } from '../../../core/ui';
import {
  PracticeScopeStore,
  PracticeStore,
  UnfinishedPracticeStore,
} from '../../data';
import { MAX_PRACTICE_QUESTIONS, PRACTICE_TEXTS } from '../../domain';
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
  protected readonly scopeOrder = [
    'random_draw',
    'full_source',
    'review_retry',
  ] as const;
  protected readonly questionLimit = MAX_PRACTICE_QUESTIONS;
  private readonly practice = inject(PracticeStore);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly blocker = computed(() =>
    this.practice.startBlocker(this.scopes.scope()),
  );
  protected readonly largestDraw = computed(() =>
    Math.min(this.questionLimit, this.scopes.questionCount()),
  );
  /** Not while the questions load, and not when they could not be loaded. */
  protected readonly hasNoQuestions = computed(
    () =>
      this.scopes.isEmpty() &&
      !this.questionsStore.questionsLoading() &&
      !this.questionsStore.questionsError(),
  );

  constructor() {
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
    this.element.nativeElement
      .querySelector<HTMLInputElement>('input[name="practiceScope"]:checked')
      ?.focus();
  }

  protected setQuestionCount(field: HTMLInputElement): void {
    this.scopes.setSessionQuestionCount(field.value);
    // The number that counts, also when it is the one from before.
    field.value = String(this.scopes.effectiveRandomQuestionCount());
  }

  protected start(event: Event): void {
    event.preventDefault();
    this.practice.createPracticeSession();
  }
}
