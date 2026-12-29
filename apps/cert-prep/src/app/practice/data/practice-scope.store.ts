import { computed, inject, Injectable, signal } from '@angular/core';
import { QuestionsStore } from '../../authoring/data';
import { injectTexts } from '../../core/domain';
import { SourceImportStore } from '../../source-library/data';
import {
  PRACTICE_TEXTS,
  type PracticeSessionMode,
  type PracticeSessionPayload,
} from '../domain';
import { PracticeSessionPayloadService } from './practice-session-payload.service';
import { WrongAnswersStore } from './wrong-answers.store';

const SCOPES = ['random_draw', 'full_source', 'review_retry'] as const;

/** The questions a new practice can take, and what the learner chose of them. */
@Injectable({ providedIn: 'root' })
export class PracticeScopeStore {
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly payloads = inject(PracticeSessionPayloadService);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly sourceImport = inject(SourceImportStore);
  private readonly wrongAnswers = inject(WrongAnswersStore);

  private readonly chosenScope = signal<PracticeSessionMode>('random_draw');
  private readonly sessionQuestionCount = signal(5);
  private readonly selectedSourceId = signal<string | null>(null);

  readonly questionCount = computed(
    () => this.questionsStore.playableQuestions().length,
  );
  readonly effectiveRandomQuestionCount = computed(() =>
    this.payloads.effectiveRandomQuestionCount(
      this.sessionQuestionCount(),
      this.questionCount(),
    ),
  );
  private readonly questionsBySource = computed(() => {
    const counts = new Map<string, number>();
    for (const question of this.questionsStore.playableQuestions()) {
      if (question.source_id === null) {
        continue;
      }
      counts.set(question.source_id, (counts.get(question.source_id) ?? 0) + 1);
    }
    return counts;
  });
  readonly wholeSources = computed(() =>
    this.sourceImport
      .sources()
      .filter(
        (source) =>
          source.status === 'ready' &&
          this.questionCountForSource(source.id) > 0,
      ),
  );
  readonly effectiveWholeSourceId = computed(() => {
    const sources = this.wholeSources();
    const listed = [
      this.sourceImport.activeSourceId(),
      this.selectedSourceId(),
    ].find((id) => sources.some((source) => source.id === id));
    return listed ?? sources[0]?.id ?? null;
  });
  readonly selectedSourceQuestionCount = computed(() => {
    const sourceId = this.effectiveWholeSourceId();
    return sourceId === null ? 0 : this.questionCountForSource(sourceId);
  });

  /** How many questions each scope has. */
  readonly counts = computed<Readonly<Record<PracticeSessionMode, number>>>(
    () => ({
      random_draw: this.questionCount(),
      full_source: this.selectedSourceQuestionCount(),
      review_retry: this.wrongAnswers.due().length,
    }),
  );
  /** What the learner chose; without questions there, the first with some. */
  readonly scope = computed<PracticeSessionMode>(() => {
    const counts = this.counts();
    return (
      [this.chosenScope(), ...SCOPES].find((scope) => counts[scope] > 0) ??
      'random_draw'
    );
  });
  /** No scope has a question now, so there is nothing to choose from. */
  readonly isEmpty = computed(() =>
    SCOPES.every((scope) => this.counts()[scope] === 0),
  );
  /** How many questions the practice will have that can start now. */
  readonly plannedCount = computed(() => {
    const scope = this.scope();
    return this.counts()[scope] === 0
      ? 0
      : (this.payload(scope).question_count ?? 0);
  });

  reset(): void {
    this.chosenScope.set('random_draw');
    this.selectedSourceId.set(null);
  }

  choose(scope: PracticeSessionMode): void {
    this.chosenScope.set(scope);
  }

  setSessionQuestionCount(value: string | number): void {
    this.sessionQuestionCount.set(this.payloads.clampQuestionCount(value));
  }

  setSelectedSourceId(sourceId: string): void {
    const nextSource = this.wholeSources().find(
      (source) => source.id === sourceId,
    );
    this.selectedSourceId.set(nextSource?.id ?? null);
    if (nextSource !== undefined) {
      this.sourceImport.setActiveSourceId(nextSource.id);
    }
  }

  /** Why this scope has no questions now; empty while that is not known. */
  emptyReason(scope: PracticeSessionMode): string {
    const { mistakes, start } = this.texts();
    if (scope !== 'review_retry') {
      return start.noQuestions[scope];
    }
    // Also with a list: it is then the one of an earlier day.
    if (this.wrongAnswers.loadFailed()) {
      return mistakes.notLoaded;
    }
    if (this.wrongAnswers.wrongAnswers().length > 0) {
      return start.noneDueToday;
    }
    return this.wrongAnswers.loaded() ? start.noQuestions[scope] : '';
  }

  questionCountForSource(sourceId: string): number {
    return this.questionsBySource().get(sourceId) ?? 0;
  }

  payload(mode: PracticeSessionMode): PracticeSessionPayload {
    return this.payloads.createPayload({
      mode,
      wholeSourceId: this.effectiveWholeSourceId(),
      selectedSourceQuestionCount: this.selectedSourceQuestionCount(),
      sessionQuestionCount: this.sessionQuestionCount(),
      questionCount: this.questionCount(),
      wrongAttemptIds: this.wrongAnswers
        .due()
        .map((wrongAnswer) => wrongAnswer.attempt_id),
    });
  }
}
