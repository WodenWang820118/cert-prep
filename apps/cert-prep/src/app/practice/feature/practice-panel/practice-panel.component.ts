import {
  ChangeDetectionStrategy,
  Component,
  effect,
  OnInit,
  computed,
  inject,
  input,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PracticeAttemptRead } from '../../../core/domain';
import { QuestionsStore } from '../../../authoring/data';
import { OperationStore } from '../../../core/data';
import type { PracticeSessionMode } from '../../domain';
import { PracticeStore } from '../../data';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import type { QuestionNavigatorItem } from '../../domain';
import { ChoiceKeyService } from '../../data';
import { displayChoice } from '../../../authoring/domain';
import {
  ButtonComponent,
  PageHeadComponent,
  RadioRowDirective,
} from '../../../core/ui';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmEmpty } from '@spartan-ng/helm/empty';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmNativeSelect } from '@spartan-ng/helm/native-select';
import { HlmProgressImports } from '@spartan-ng/helm/progress';

@Component({
  selector: 'app-practice-panel',
  imports: [FormsModule, ButtonComponent, PageHeadComponent, RadioRowDirective, HlmBadge, HlmEmpty, HlmInput, HlmNativeSelect, HlmProgressImports],
  templateUrl: './practice-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './practice-panel.component.css',
})
export class PracticePanelComponent implements OnInit {
  readonly sessionMode = input<PracticeSessionMode>('random_draw');

  private readonly questionsStore = inject(QuestionsStore);
  private readonly projects = inject(ProjectStore);
  private readonly sourceImport = inject(SourceImportStore);
  private readonly choiceKeys = inject(ChoiceKeyService);

  protected readonly operations = inject(OperationStore);
  protected readonly practice = inject(PracticeStore);
  protected readonly displayChoice = displayChoice;
  private readonly inputErrorSync = effect(() => {
    if (this.questionsStore.questionsError() !== undefined || this.sourceImport.sourcesError() !== undefined) {
      this.operations.fail(
        'Practice data could not be loaded. Try refreshing the project.',
      );
    }
  });

  protected readonly modeTitle = computed(() =>
    this.sessionMode() === 'full_source' ? 'Whole source' : 'Random draw',
  );

  protected readonly modeSummary = computed(() => {
    if (this.sessionMode() === 'full_source') {
      return `${this.practice.selectedSourceQuestionCount()} questions in selected source`;
    }

    return `${this.practice.questionCount()} questions available`;
  });

  protected readonly startButtonLabel = computed(() =>
    this.sessionMode() === 'full_source'
      ? 'Start whole source'
      : 'Start random draw',
  );

  protected readonly sessionTotal = computed(() => {
    const session = this.practice.practiceSession();
    if (session !== null) {
      return session.questions.length > 0
        ? session.questions.length
        : session.question_ids.length;
    }

    return this.sessionMode() === 'full_source'
      ? this.practice.selectedSourceQuestionCount()
      : this.practice.effectiveRandomQuestionCount();
  });

  protected readonly answeredCount = computed(() => new Set([
    ...this.practice.answeredQuestionIds(),
    ...(this.practice.practiceSession()?.attempts ?? []).map((attempt) => attempt.question_id),
  ]).size);

  protected readonly sessionDetails = computed(() => {
    const session = this.practice.practiceSession();
    let status = 'Ready';
    if (session !== null) {
      switch (session.status) {
        case 'active':
          status = this.practice.sessionComplete() ? 'Completed' : 'Active';
          break;
        case 'completed':
          status = 'Completed';
          break;
        case 'abandoned':
          status = 'Abandoned';
          break;
        default:
          status = 'Unknown';
      }
    }
    return {
      id: session?.id.slice(0, 8) ?? 'Not started',
      fullId: session?.id ?? null,
      status,
      answered: session === null ? '0 of 0' : `${this.answeredCount()} of ${this.sessionTotal()}`,
    };
  });

  protected readonly progressPercent = computed(() => {
    const total = this.sessionTotal();
    return total === 0 ? 0 : Math.round((this.answeredCount() / total) * 100);
  });

  protected readonly activeQuestionNumber = computed(() => {
    const session = this.practice.practiceSession();
    const question = this.practice.activeQuestion();
    if (session === null || question === null) {
      return Math.min(
        this.answeredCount() + 1,
        Math.max(this.sessionTotal(), 1),
      );
    }

    const questionIds =
      session.questions.length > 0
        ? session.questions.map((snapshotQuestion) => snapshotQuestion.id)
        : session.question_ids;
    const index = questionIds.indexOf(question.id);
    return index === -1 ? this.answeredCount() + 1 : index + 1;
  });

  protected choiceKey(index: number): string {
    return this.choiceKeys.key(index);
  }

  protected lastAnswerText(attempt: PracticeAttemptRead): string {
    const verdict = attempt.is_correct
      ? 'Last answer: Correct'
      : 'Last answer: Needs review';
    return this.answerKeySource(attempt.question_id) === 'ai_inferred'
      ? `${verdict} (answer key inferred automatically, not confirmed)`
      : verdict;
  }

  protected readonly questionNavigatorItems = computed<
    readonly QuestionNavigatorItem[]
  >(() => {
    const total = this.sessionTotal();
    const current = this.activeQuestionNumber();
    const answered = this.answeredCount();

    return Array.from({ length: total }, (_, index) => {
      const number = index + 1;
      if (number <= answered) {
        return { number, state: 'answered' };
      }
      if (number === current && this.practice.practiceSession() !== null) {
        return { number, state: 'current' };
      }
      return { number, state: 'pending' };
    });
  });

  protected startPracticeSession(): void {
    this.practice.createPracticeSession(this.sessionMode());
  }

  ngOnInit(): void {
    this.loadPracticeInputs();
  }

  private answerKeySource(questionId: string): string | null | undefined {
    const snapshot = this.practice
      .practiceSession()
      ?.questions.find((question) => question.id === questionId);
    if (snapshot !== undefined) {
      return snapshot.answer_key_source;
    }

    return this.questionsStore.questions().find((question) => question.id === questionId)
      ?.answer_key_source;
  }

  private loadPracticeInputs(): void {
    const project = this.projects.selectedProject();
    if (project === null) {
      return;
    }

    this.questionsStore.load(project.id);
    if (
      this.sessionMode() === 'full_source' &&
      this.sourceImport.sources().length === 0
    ) {
      this.sourceImport.loadLatestSource(project.id);
    }
  }
}
