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

/** One session from its start or resume to its end, and what interrupts it. */
describe('PracticeStore during a session', () => {
  const project = appProject;
  const session = sessionOf(['question-1', 'question-2']);
  const unfinished = {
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
  });

  /** Everything a request sets off, down to the last effect. */
  function settle(): void {
    TestBed.tick();
    TestBed.tick();
  }

  function offerUnfinished(): void {
    api.listActivePracticeSessions.mockReturnValue(of({ items: [unfinished] }));
    store.loadActiveSession(project.id);
    settle();
  }

  it('records an answer and then loads the wrong answers', () => {
    api.recordPracticeAttempt.mockReturnValue(
      of(attemptOf('question-1', 'B', false)),
    );
    store.practiceSession.set(session);
    store.selectAnswer('B');

    store.submitAnswer();
    settle();

    expect(api.recordPracticeAttempt).toHaveBeenCalledWith(
      project.id,
      session.id,
      { question_id: 'question-1', selected_answer: 'B' },
      { signal: expect.any(AbortSignal) },
    );
    expect(store.selectedAnswer()).toBe('');
    expect(store.sessionComplete()).toBe(false);
    expect(api.listWrongAnswers).toHaveBeenCalledWith(project.id);
  });

  it('is complete once every question has an answer', () => {
    store.practiceSession.set(session);
    for (const id of session.question_ids) {
      api.recordPracticeAttempt.mockReturnValue(of(attemptOf(id, 'A', true)));
      store.selectAnswer('A');
      store.submitAnswer();
      settle();
    }

    expect(api.recordPracticeAttempt).toHaveBeenCalledTimes(2);
    expect(store.sessionComplete()).toBe(true);
    expect(store.activeQuestion()).toBeNull();
  });

  it('asks for an answer before it sends one', () => {
    store.practiceSession.set(session);
    store.submitAnswer();
    settle();

    expect(api.recordPracticeAttempt).not.toHaveBeenCalled();
    expect(operations.error()).toBe('Choose an answer before submitting.');
  });

  it('keeps the chosen answer when it could not be recorded', () => {
    api.recordPracticeAttempt.mockReturnValue(
      throwError(() => new Error('refused')),
    );
    store.practiceSession.set(session);
    store.selectAnswer('B');
    store.submitAnswer();
    settle();

    expect(operations.error()).not.toBeNull();
    expect(store.selectedAnswer()).toBe('B');
    expect(store.activeQuestion()?.id).toBe('question-1');
    expect(api.listWrongAnswers).not.toHaveBeenCalled();
  });

  it('keeps an unfinished practice until its abandoning is confirmed', () => {
    offerUnfinished();
    store.requestAbandonActiveSession();
    store.cancelAbandonActiveSession();
    store.confirmAbandonActiveSession();
    settle();

    expect(api.abandonPracticeSession).not.toHaveBeenCalled();
    expect(store.resumableSession()?.id).toBe(session.id);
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

    expect(store.practiceSession()).toBeNull();
  });

  it('leaves the practice of the next project alone when an abandoning ends late', () => {
    offerUnfinished();
    const answer = new Subject<PracticeSessionRead>();
    api.abandonPracticeSession.mockReturnValue(answer);
    store.requestAbandonActiveSession();
    store.confirmAbandonActiveSession();
    settle();

    projects.select(secondAppProject.id);
    store.reset();
    const other = { ...session, id: 'session-2' };
    store.practiceSession.set(other);
    answer.next({ ...session, status: 'abandoned' });
    settle();

    expect(store.practiceSession()).toEqual(other);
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
      citation_page: 1,
      source_excerpt: 'Source excerpt.',
      source_id: 'source-1',
      answer_key_source: null,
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
  };
}
