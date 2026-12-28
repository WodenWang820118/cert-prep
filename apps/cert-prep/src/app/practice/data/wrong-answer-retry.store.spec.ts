import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API } from '../../core/data';
import type {
  ProjectRead,
  WrongAnswerExplanationRead,
  WrongAnswerRead,
} from '../../core/domain';
import { CORE_TEXTS, CURRENT_LANGUAGE, messageText } from '../../core/domain';
import { OperationStore } from '../../core/data';
import { ProjectStore } from '../../projects/data';
import { WrongAnswerRetryStore } from './wrong-answer-retry.store';
import { provideCertPrepHttpResourceClientFake } from '../../core/testing';

describe('WrongAnswerRetryStore', () => {
  const project: ProjectRead = {
    id: 'project-1',
    name: 'Security Study',
    description: 'Practice set',
    created_at: '2026-06-23T00:00:00Z',
    updated_at: '2026-06-23T00:00:00Z',
  };
  const wrongAnswer: WrongAnswerRead = {
    attempt_id: 'attempt-1',
    session_id: 'session-1',
    question_id: 'question-1',
    question: 'Which control applies?',
    selected_answer: 'B',
    correct_answer: 'A',
    rationale: 'The citation supports A.',
    rationale_origin: 'learner',
    citation_page: 3,
    source_excerpt: 'Relevant source excerpt.',
    source_id: 'source-1',
    created_at: '2026-06-23T00:00:00Z',
    answer_key_source: null,
    miss_count: 1,
    review_days_done: 0,
    next_review_on: '2026-06-24',
    is_due: true,
  };
  const summary = {
    current_wrong_count: 1,
    cleared_count: 2,
    last_wrong_date: wrongAnswer.created_at,
    repeated_misses: [
      {
        question_id: wrongAnswer.question_id,
        question: wrongAnswer.question,
        source_id: wrongAnswer.source_id,
        citation_page: wrongAnswer.citation_page,
        source_excerpt: wrongAnswer.source_excerpt,
        miss_count: 2,
        last_wrong_at: wrongAnswer.created_at,
      },
    ],
    clusters: [
      {
        source_id: wrongAnswer.source_id,
        citation_page: wrongAnswer.citation_page,
        current_wrong_count: 1,
        cleared_count: 2,
        last_wrong_at: wrongAnswer.created_at,
      },
    ],
  };
  const explanation: WrongAnswerExplanationRead = {
    attempt_id: wrongAnswer.attempt_id,
    clue: 'Which control',
    why_correct: 'The citation supports A.',
    check_next_time: 'Look for the control first.',
    provider: 'ollama',
    model: 'qwen3.5:4b',
  };
  let apiClient: {
    listWrongAnswers: ReturnType<typeof vi.fn>;
    summarizeWrongAnswers: ReturnType<typeof vi.fn>;
    explainWrongAnswer: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    apiClient = {
      listWrongAnswers: vi.fn(),
      summarizeWrongAnswers: vi.fn().mockReturnValue(of(summary)),
      explainWrongAnswer: vi
        .fn()
        .mockReturnValue(throwError(() => new Error('AI provider unavailable'))),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: apiClient },
        provideCertPrepHttpResourceClientFake(apiClient),
      ],
    });

    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([project]);
    projects.select(project.id);
  });

  it('loads wrong answers directly for a project', () => {
    apiClient.listWrongAnswers.mockReturnValue(of({ items: [wrongAnswer] }));
    const store = TestBed.inject(WrongAnswerRetryStore);

    store.load(project.id);
    TestBed.tick();

    expect(apiClient.listWrongAnswers).toHaveBeenCalledWith(project.id);
    expect(apiClient.summarizeWrongAnswers).toHaveBeenCalledWith(project.id);
    expect(store.wrongAnswers()).toEqual([wrongAnswer]);
    expect(store.summary()).toEqual(summary);
  });

  it('guards refresh until a project is selected', () => {
    const projects = TestBed.inject(ProjectStore);
    projects.selectedProjectId.set(null);
    const operations = TestBed.inject(OperationStore);
    const store = TestBed.inject(WrongAnswerRetryStore);

    store.refresh();

    expect(apiClient.listWrongAnswers).not.toHaveBeenCalled();
    expect(apiClient.summarizeWrongAnswers).not.toHaveBeenCalled();
    expect(operations.error()).toBe(
      'Select a project before refreshing review.',
    );
  });

  it('refreshes review rows through the operation store', () => {
    apiClient.listWrongAnswers.mockReturnValue(of({ items: [wrongAnswer] }));
    const operations = TestBed.inject(OperationStore);
    const store = TestBed.inject(WrongAnswerRetryStore);

    store.refresh();
    TestBed.tick();

    expect(apiClient.listWrongAnswers).toHaveBeenCalledWith(project.id);
    expect(apiClient.summarizeWrongAnswers).toHaveBeenCalledWith(project.id);
    expect(store.wrongAnswers()).toEqual([wrongAnswer]);
    expect(store.summary()).toEqual(summary);
    expect(operations.status()).toBe('Review refreshed');
  });

  it('tracks per-attempt loading and AI explanation results', () => {
    const response = new Subject<WrongAnswerExplanationRead>();
    apiClient.explainWrongAnswer = vi.fn(() => response.asObservable());
    const store = TestBed.inject(WrongAnswerRetryStore);

    store.discussMistake(wrongAnswer);

    expect(store.explanationFor(wrongAnswer.attempt_id)).toEqual({
      loading: true,
      result: null,
      error: null,
    });

    response.next(explanation);
    response.complete();
    TestBed.tick();

    expect(store.explanationFor(wrongAnswer.attempt_id)).toEqual({
      loading: false,
      result: explanation,
      error: null,
    });
  });

  it('asks for the explanation in the language on screen', () => {
    apiClient.explainWrongAnswer.mockReturnValue(of(explanation));
    const store = TestBed.inject(WrongAnswerRetryStore);

    for (const language of ['en', 'zh-Hant'] as const) {
      TestBed.inject(CURRENT_LANGUAGE).set(language);
      store.discussMistake(wrongAnswer);
      expect(apiClient.explainWrongAnswer).toHaveBeenLastCalledWith(
        project.id,
        wrongAnswer.attempt_id,
        { language },
        { signal: expect.any(AbortSignal) },
      );
    }
  });

  it('shows why there is no explanation, and nothing in its place', () => {
    apiClient.explainWrongAnswer.mockReturnValue(
      throwError(() => ({
        status: 503,
        error: { code: 'provider_unavailable', message: 'Not installed.' },
      })),
    );
    const store = TestBed.inject(WrongAnswerRetryStore);

    store.discussMistake(wrongAnswer);
    TestBed.tick();

    expect(store.explanationFor(wrongAnswer.attempt_id)).toEqual({
      loading: false,
      result: null,
      error: 'Not installed.',
    });
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(store.explanationFor(wrongAnswer.attempt_id).error).toBe(
      CORE_TEXTS['zh-Hant'].requestErrors['provider_unavailable'],
    );
  });

  it('keeps the reason a key was not corrected, in the language on screen', () => {
    Object.assign(apiClient, {
      updateQuestion: vi.fn().mockReturnValue(throwError(() => ({ status: 0 }))),
    });
    const operations = TestBed.inject(OperationStore);
    const store = TestBed.inject(WrongAnswerRetryStore);

    store.correctAnswerKey(wrongAnswer.question_id, 'B');
    TestBed.tick();
    const reason = (): string | null => {
      const { error } = store.answerKeyCorrection();
      return error === null ? null : messageText(error);
    };
    expect(reason()).toBe(CORE_TEXTS.en.requestFailed);

    // The next operation clears its own error, not the one kept here.
    operations.error.set(null);
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');

    expect(reason()).toBe(CORE_TEXTS['zh-Hant'].noConnection);
  });

  it('keeps refresh and clearing available after AI explanation failure', () => {
    apiClient.explainWrongAnswer = vi
      .fn()
      .mockReturnValue(throwError(() => new Error('AI provider unavailable')));
    apiClient.listWrongAnswers.mockReturnValue(of({ items: [wrongAnswer] }));
    const store = TestBed.inject(WrongAnswerRetryStore);

    store.discussMistake(wrongAnswer);
    store.refresh();
    TestBed.tick();

    expect(apiClient.listWrongAnswers).toHaveBeenCalledWith(project.id);
    expect(store.wrongAnswers()).toEqual([wrongAnswer]);

    store.reset();

    expect(store.wrongAnswers()).toEqual([]);
    expect(store.summary()).toBeNull();
    expect(store.explanations()).toEqual({});
  });
});
