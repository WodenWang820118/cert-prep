import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import type {
  PracticeAttemptRead,
  PracticeSessionRead,
} from '../../core/domain';
import {
  appProject,
  provideCertPrepHttpResourceClientFake,
  secondAppProject,
} from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { PracticeStore } from './practice.store';
import { RunningPracticeStore } from './running-practice.store';
import { UnfinishedPracticeStore } from './unfinished-practice.store';

/** One session from its start or resume to its end, and what interrupts it. */
describe('PracticeStore during a session', () => {
  const project = appProject;
  const session = sessionOf(['question-1', 'question-2']);
  const summary = {
    id: session.id,
    project_id: project.id,
    mode: 'random_draw',
    source_id: null,
    status: 'active',
    created_at: session.created_at,
  };
  const api = {
    createPracticeSession: vi.fn(),
    getPracticeSession: vi.fn(),
    recordPracticeAttempt: vi.fn(),
    abandonPracticeSession: vi.fn(),
    listActivePracticeSessions: vi.fn(),
    listWrongAnswers: vi.fn(),
  };
  let store: PracticeStore;
  let running: RunningPracticeStore;
  let unfinished: UnfinishedPracticeStore;
  let projects: ProjectStore;
  let operations: OperationStore;

  beforeEach(() => {
    vi.resetAllMocks();
    api.getPracticeSession.mockReturnValue(of(session));
    api.listActivePracticeSessions.mockReturnValue(of({ items: [] }));
    api.listWrongAnswers.mockReturnValue(of({ items: [] }));
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    projects = TestBed.inject(ProjectStore);
    projects.projects.set([project, secondAppProject]);
    projects.select(project.id);
    operations = TestBed.inject(OperationStore);
    store = TestBed.inject(PracticeStore);
    running = TestBed.inject(RunningPracticeStore);
    unfinished = TestBed.inject(UnfinishedPracticeStore);
  });

  /** Everything a request sets off, down to the last effect. */
  function settle(): void {
    TestBed.tick();
    TestBed.tick();
  }

  function offerUnfinished(): void {
    api.listActivePracticeSessions.mockReturnValue(of({ items: [summary] }));
    unfinished.load(project.id);
    settle();
  }

  it('records an answer and then loads the wrong answers', () => {
    api.recordPracticeAttempt.mockReturnValue(
      of(attemptOf('question-1', 'B', false)),
    );
    running.open(session);
    running.selectAnswer('B');

    store.submitAnswer();
    settle();

    expect(api.recordPracticeAttempt).toHaveBeenCalledWith(
      project.id,
      session.id,
      { question_id: 'question-1', selected_answer: 'B' },
      { signal: expect.any(AbortSignal) },
    );
    expect(running.selectedAnswer()).toBe('');
    // The question stays, now with its grade.
    expect(running.shownQuestion()).toMatchObject({
      number: 1,
      question: { id: 'question-1' },
      attempt: { selected_answer: 'B', is_correct: false },
    });
    expect(running.sessionComplete()).toBe(false);
    expect(api.listWrongAnswers).toHaveBeenCalledWith(project.id);
  });

  it('is complete once every question has an answer', () => {
    running.open(session);
    for (const id of session.question_ids) {
      api.recordPracticeAttempt.mockReturnValue(of(attemptOf(id, 'A', true)));
      running.selectAnswer('A');
      store.submitAnswer();
      settle();
      running.showNext();
    }

    expect(api.recordPracticeAttempt).toHaveBeenCalledTimes(2);
    expect(running.sessionComplete()).toBe(true);
    expect(running.shownQuestion()).toBeNull();
    expect(running.result()).toEqual({ correct: 2, total: 2 });
  });

  it('asks for an answer before it sends one', () => {
    running.open(session);
    store.submitAnswer();
    settle();

    expect(api.recordPracticeAttempt).not.toHaveBeenCalled();
    expect(operations.error()).toBe('Choose an answer before submitting.');
  });

  it('keeps the chosen answer when it could not be recorded', () => {
    api.recordPracticeAttempt.mockReturnValue(
      throwError(() => new Error('refused')),
    );
    running.open(session);
    running.selectAnswer('B');
    store.submitAnswer();
    settle();

    expect(operations.error()).not.toBeNull();
    expect(running.selectedAnswer()).toBe('B');
    expect(running.shownQuestion()?.question?.id).toBe('question-1');
    expect(api.listWrongAnswers).not.toHaveBeenCalled();
  });

  it('keeps an unfinished practice until its abandoning is confirmed', () => {
    offerUnfinished();
    unfinished.requestAbandon();
    unfinished.cancelAbandon();
    unfinished.confirmAbandon();
    settle();

    expect(api.abandonPracticeSession).not.toHaveBeenCalled();
    expect(unfinished.summary()?.id).toBe(session.id);
  });

  it('sends an answer once, however often it is asked to', () => {
    const answer = new Subject<PracticeAttemptRead>();
    api.recordPracticeAttempt.mockReturnValue(answer);
    running.open(session);
    running.selectAnswer('B');
    store.submitAnswer();
    settle();
    store.submitAnswer();
    settle();
    answer.next(attemptOf('question-1', 'B', false));
    settle();
    store.submitAnswer();
    settle();

    expect(api.recordPracticeAttempt).toHaveBeenCalledTimes(1);
    expect(operations.error()).toBeNull();
  });

  it('does not open a started practice in a project the learner has changed to', () => {
    const created = new Subject<PracticeSessionRead>();
    api.createPracticeSession.mockReturnValue(created);
    let opened: boolean | null = null;
    store
      .createReviewRetrySession(['attempt-1'])
      .subscribe((result) => (opened = result));
    settle();

    projects.select(secondAppProject.id);
    store.reset();
    created.next(session);
    settle();

    expect(opened).toBe(false);
    expect(running.session()).toBeNull();
  });

  it('does not grade the practice of the next project with a late answer', () => {
    const answer = new Subject<PracticeAttemptRead>();
    api.recordPracticeAttempt.mockReturnValue(answer);
    running.open(session);
    running.selectAnswer('B');
    store.submitAnswer();
    settle();

    projects.select(secondAppProject.id);
    store.reset();
    running.open({ ...session, id: 'session-2' });
    running.selectAnswer('A');
    answer.next(attemptOf('question-1', 'B', false));
    settle();

    expect(running.shownQuestion()?.attempt).toBeNull();
    expect(running.selectedAnswer()).toBe('A');
    expect(api.listWrongAnswers).not.toHaveBeenCalled();
  });

  it('does not show the next project why an answer of the last one failed', () => {
    const answer = new Subject<PracticeAttemptRead>();
    api.recordPracticeAttempt.mockReturnValue(answer);
    running.open(session);
    running.selectAnswer('A');
    store.submitAnswer();
    settle();

    projects.select(secondAppProject.id);
    answer.error(new Error('offline'));
    settle();
    expect(operations.error()).toBeNull();
  });

  it('says where the unfinished practice stopped once it is read', async () => {
    const answer = new Subject<PracticeSessionRead>();
    api.getPracticeSession.mockReturnValue(answer);
    offerUnfinished();
    expect(unfinished.summary()).not.toBeNull();
    expect(unfinished.position()).toBeNull();

    answer.next({
      ...session,
      attempts: [attemptOf('question-1', 'A', true)],
    });
    await vi.waitFor(() =>
      expect(unfinished.position()).toEqual({ number: 2, total: 2 }),
    );
  });

  it('offers the unfinished practice without numbers when it cannot be read', async () => {
    api.getPracticeSession.mockReturnValue(
      throwError(() => new Error('refused')),
    );
    offerUnfinished();
    await Promise.resolve();
    settle();

    expect(unfinished.summary()?.id).toBe(session.id);
    expect(unfinished.position()).toBeNull();
    expect(operations.error()).toBeNull();
  });

  it('does not resume in a project the learner has left', () => {
    offerUnfinished();
    const answer = new Subject<PracticeSessionRead>();
    api.getPracticeSession.mockReturnValue(answer);
    store.resumeActiveSession();
    settle();

    projects.select(secondAppProject.id);
    store.reset();
    answer.next(session);
    settle();

    expect(running.session()).toBeNull();
  });

  it('gives up the running practice, and keeps it when that fails', () => {
    api.abandonPracticeSession.mockReturnValueOnce(
      throwError(() => new Error('refused')),
    );
    running.open(session);
    unfinished.requestAbandon();
    unfinished.confirmAbandon();
    settle();
    expect(running.session()).toEqual(session);
    expect(operations.error()).not.toBeNull();

    api.abandonPracticeSession.mockReturnValue(
      of({ ...session, status: 'abandoned' }),
    );
    unfinished.confirmAbandon();
    settle();
    expect(api.abandonPracticeSession).toHaveBeenLastCalledWith(
      project.id,
      session.id,
      { signal: expect.any(AbortSignal) },
    );
    expect(running.session()).toBeNull();
    expect(unfinished.abandonConfirmationPending()).toBe(false);
  });

  it('has nothing to give up once every question has an answer', () => {
    running.open({
      ...session,
      attempts: session.question_ids.map((id) => attemptOf(id, 'A', true)),
    });
    unfinished.requestAbandon();
    unfinished.confirmAbandon();
    settle();

    expect(unfinished.canAbandon()).toBe(false);
    expect(api.abandonPracticeSession).not.toHaveBeenCalled();
  });

  it('sends neither an answer nor the giving up while the other is on its way', () => {
    const answer = new Subject<PracticeAttemptRead>();
    const abandoned = new Subject<PracticeSessionRead>();
    api.recordPracticeAttempt.mockReturnValue(answer);
    api.abandonPracticeSession.mockReturnValue(abandoned);
    running.open(session);
    running.selectAnswer('A');
    store.submitAnswer();
    settle();
    unfinished.requestAbandon();
    unfinished.confirmAbandon();
    settle();
    expect(api.abandonPracticeSession).not.toHaveBeenCalled();

    answer.next(attemptOf('question-1', 'A', true));
    settle();
    unfinished.confirmAbandon();
    settle();
    unfinished.confirmAbandon();
    settle();
    expect(api.abandonPracticeSession).toHaveBeenCalledTimes(1);
    running.showNext();
    running.selectAnswer('A');
    store.submitAnswer();
    settle();
    expect(api.recordPracticeAttempt).toHaveBeenCalledTimes(1);
  });

  it('leaves the practice of the next project alone when an abandoning ends late', () => {
    offerUnfinished();
    const answer = new Subject<PracticeSessionRead>();
    api.abandonPracticeSession.mockReturnValue(answer);
    unfinished.requestAbandon();
    unfinished.confirmAbandon();
    settle();

    projects.select(secondAppProject.id);
    store.reset();
    const other = { ...session, id: 'session-2' };
    running.open(other);
    answer.next({ ...session, status: 'abandoned' });
    settle();

    expect(running.session()).toEqual(other);
  });
});

function sessionOf(questionIds: string[]): PracticeSessionRead {
  return {
    id: 'session-1',
    project_id: appProject.id,
    question_ids: questionIds,
    questions: questionIds.map((id) => ({
      id,
      question: `Question ${id}`,
      choices: ['A', 'B'],
      answer: 'A',
      rationale: 'Because A is cited.',
      rationale_origin: 'learner',
      citation_page: 1,
      source_excerpt: 'Source excerpt.',
      source_id: 'source-1',
      answer_key_source: null,
      passage: null,
    })),
    mode: 'random_draw',
    source_id: null,
    question_count: questionIds.length,
    random_seed: 1,
    status: 'active',
    created_at: '2026-06-17T00:00:00Z',
    completed_at: null,
    abandoned_at: null,
    attempts: [],
  };
}

function attemptOf(
  questionId: string,
  answer: string,
  isCorrect: boolean,
): PracticeAttemptRead {
  return {
    id: `attempt-${questionId}`,
    session_id: 'session-1',
    project_id: appProject.id,
    question_id: questionId,
    selected_answer: answer,
    is_correct: isCorrect,
    created_at: '2026-06-17T00:01:00Z',
    choice_removed: false,
    review: null,
  };
}
