import { computed, inject, Injectable } from '@angular/core';
import { from, map, Observable, of, switchMap } from 'rxjs';
import { QuestionsStore } from '../../authoring/data';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import { injectTexts, type PracticeSessionRead } from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import {
  PRACTICE_TEXTS,
  type PracticeSessionMode,
  type PracticeSessionPayload,
} from '../domain';
import { PracticeScopeStore } from './practice-scope.store';
import { PracticeSessionPayloadService } from './practice-session-payload.service';
import { RunningPracticeStore } from './running-practice.store';
import { UnfinishedPracticeStore } from './unfinished-practice.store';
import { WrongAnswersStore } from './wrong-answers.store';

/** Starts and resumes a practice and sends its answers. */
@Injectable({ providedIn: 'root' })
export class PracticeStore {
  private readonly api = inject(CERT_PREP_API);
  private readonly texts = injectTexts(PRACTICE_TEXTS);
  private readonly questionsStore = inject(QuestionsStore);
  private readonly running = inject(RunningPracticeStore);
  private readonly operations = inject(OperationStore);
  private readonly projects = inject(ProjectStore);
  private readonly payloads = inject(PracticeSessionPayloadService);
  private readonly scopes = inject(PracticeScopeStore);
  private readonly unfinished = inject(UnfinishedPracticeStore);
  private readonly wrongAnswers = inject(WrongAnswersStore);

  reset(): void {
    this.running.open(null);
    this.scopes.reset();
    this.unfinished.reset();
  }

  /** Why no practice at all can start, or nothing. */
  readonly sessionBlocker = computed<(() => string) | null>(() => {
    if (this.projects.selectedProject() === null) {
      return () => this.texts().messages.projectRequired;
    }
    const isRunning =
      this.running.session() !== null && !this.running.sessionComplete();
    return isRunning || this.unfinished.summary() !== null
      ? () => this.texts().messages.sessionStillActive
      : null;
  });

  /** Why no practice can start in this mode, or nothing. */
  startBlocker(mode: PracticeSessionMode): (() => string) | null {
    const blocker = this.sessionBlocker();
    return blocker === null && this.scopes.counts()[mode] === 0
      ? () => this.scopes.emptyReason(mode)
      : blocker;
  }

  createPracticeSession(mode: PracticeSessionMode = this.scopes.scope()): void {
    const projectId = this.projects.selectedProjectId();
    const blocker = this.startBlocker(mode);
    if (blocker !== null) {
      this.operations.fail(blocker);
    } else if (projectId !== null) {
      this.startSession(projectId, this.scopes.payload(mode)).subscribe();
    }
  }

  createReviewRetrySession(
    attemptIds: readonly string[],
  ): Observable<boolean> {
    const project = this.projects.selectedProject();
    if (project === null) {
      this.operations.fail(() => this.texts().messages.projectRequiredForRetry);
      return of(false);
    }
    if (attemptIds.length === 0) {
      this.operations.fail(() => this.texts().messages.wrongAnswerRequired);
      return of(false);
    }
    return this.startSession(
      project.id,
      this.payloads.createRetryPayload(attemptIds),
    );
  }

  resumeActiveSession(): void {
    const summary = this.unfinished.summary();
    if (summary === null) {
      return;
    }
    this.operations
      .run('session', 'Practice session resumed', (signal) =>
        from(
          this.api.getPracticeSession(summary.project_id, summary.id, {
            signal,
          }),
        ),
        () => this.projects.selectedProjectId() === summary.project_id,
      )
      .subscribe((session) => this.openSession(summary.project_id, session));
  }

  submitAnswer(): void {
    const session = this.running.session();
    const shown = this.running.shownQuestion();
    const answer = this.running.selectedAnswer();
    // An answer would be lost with a practice that is just being given up.
    if (shown?.attempt || this.operations.isBusyFor(['attempt', 'session'])) {
      return;
    }
    if (session === null || !shown?.question || answer.length === 0) {
      this.operations.fail(() => this.texts().messages.answerRequired);
      return;
    }

    const sent = {
      question_id: shown.question.id,
      selected_answer: answer,
      ...(this.running.removedChoice() === null ? {} : { choice_removed: true }),
    };
    this.operations
      .run('attempt', 'Answer recorded', (signal) =>
        from(
          this.api.recordPracticeAttempt(
            session.project_id,
            session.id,
            sent,
            { signal },
          ),
        ),
        () => this.projects.selectedProjectId() === session.project_id,
      )
      .subscribe((attempt) => {
        if (attempt === null || this.running.session()?.id !== session.id) {
          return;
        }
        this.running.grade(attempt);
        this.wrongAnswers.load(session.project_id);
      });
  }

  private startSession(
    projectId: string,
    payload: PracticeSessionPayload,
  ): Observable<boolean> {
    return this.operations
      .run('session', 'Practice session ready', (signal) =>
        from(
          this.api.createPracticeSession(projectId, payload, { signal }),
        ).pipe(
          switchMap((created) =>
            from(
              this.api.getPracticeSession(projectId, created.id, { signal }),
            ),
          ),
        ),
        () => this.projects.selectedProjectId() === projectId,
      )
      .pipe(map((session) => this.openSession(projectId, session)));
  }

  /** Not in another project: the learner may have changed it meanwhile. */
  private openSession(
    projectId: string,
    session: PracticeSessionRead | null,
  ): boolean {
    if (session === null || this.projects.selectedProjectId() !== projectId) {
      return false;
    }
    this.unfinished.clear();
    this.running.open(session);
    this.questionsStore.load(projectId);
    return true;
  }
}
