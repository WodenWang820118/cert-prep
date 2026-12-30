import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import type {
  SourceRead,
  PracticeSessionRead,
  ProjectRead,
  QuestionRead,
} from '../../core/domain';
import { QuestionsStore } from '../../authoring/data';
import { PracticeScopeStore } from './practice-scope.store';
import { PracticeStore } from './practice.store';
import { RunningPracticeStore } from './running-practice.store';
import { UnfinishedPracticeStore } from './unfinished-practice.store';
import { ProjectStore } from '../../projects/data';
import { SourceImportStore } from '../../source-library/data';
import { provideCertPrepHttpResourceClientFake } from '../../core/testing';

describe('PracticeStore session modes', () => {
  const project: ProjectRead = {
    id: 'project-1',
    name: 'Security Study',
    description: 'Local prep',
    created_at: '2026-06-17T00:00:00Z',
    updated_at: '2026-06-17T00:00:00Z',
  };
  const sources: SourceRead[] = [
    sourceRead('source-1', 'domain-a.pdf'),
    sourceRead('source-2', 'domain-b.pdf'),
  ];
  const questions: QuestionRead[] = [
    editableQuestion('question-1', sources[0].id),
    editableQuestion('question-2', sources[1].id),
    editableQuestion('question-3', sources[1].id),
    editableQuestion('question-4', sources[1].id),
    editableQuestion('question-5', sources[0].id, { question: '   ' }),
    editableQuestion('question-6', sources[1].id, { answer: 'C' }),
    editableQuestion('question-7', sources[1].id, {
      citation_page: null,
      source_excerpt: null,
    }),
  ];
  const session: PracticeSessionRead = {
    id: 'session-1',
    project_id: project.id,
    question_ids: ['question-1'],
    questions: [],
    mode: 'random_draw',
    source_id: null,
    question_count: 1,
    random_seed: 1234,
    status: 'active',
    created_at: '2026-06-17T00:00:00Z',
    completed_at: null,
    abandoned_at: null,
    attempts: [],
  };
  const apiClient = {
    createPracticeSession: vi.fn().mockReturnValue(of(session)),
    getPracticeSession: vi.fn().mockReturnValue(of(session)),
    listSourceQuestionJobs: () => of({ items: [] }),
    listQuestions: vi.fn().mockReturnValue(of({ items: questions })),
    listActivePracticeSessions: vi.fn().mockReturnValue(of({ items: [] })),
    abandonPracticeSession: vi.fn().mockReturnValue(of(session)),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: apiClient },
        provideCertPrepHttpResourceClientFake(apiClient),
      ],
    });

    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([project]);
    projects.select(project.id);

    TestBed.inject(SourceImportStore).sources.set(sources);
    TestBed.inject(QuestionsStore).questions.set(questions);
  });

  it('sends a full-source payload for the selected parsed source', () => {
    const store = TestBed.inject(PracticeStore);
    const scopes = TestBed.inject(PracticeScopeStore);
    scopes.setSelectedSourceId(sources[1].id);

    expect(scopes.selectedSourceQuestionCount()).toBe(3);

    store.createPracticeSession('full_source');
    TestBed.tick();

    expect(apiClient.createPracticeSession).toHaveBeenCalledWith(project.id, {
      mode: 'full_source',
      source_id: sources[1].id,
      question_count: 3,
    }, { signal: expect.any(AbortSignal) });
    expect(apiClient.getPracticeSession).toHaveBeenCalledWith(
      project.id,
      session.id,
      { signal: expect.any(AbortSignal) },
    );
  });

  it('defaults full-source sessions to the active source when playable', () => {
    const store = TestBed.inject(PracticeStore);
    TestBed.inject(SourceImportStore).setActiveSourceId(sources[1].id);

    store.createPracticeSession('full_source');
    TestBed.tick();

    expect(apiClient.createPracticeSession).toHaveBeenCalledWith(project.id, {
      mode: 'full_source',
      source_id: sources[1].id,
      question_count: 3,
    }, { signal: expect.any(AbortSignal) });
  });

  it('sends a random-draw payload capped to playable question count', () => {
    const store = TestBed.inject(PracticeStore);
    const scopes = TestBed.inject(PracticeScopeStore);
    scopes.setSessionQuestionCount(10);

    expect(scopes.questionCount()).toBe(4);
    expect(scopes.effectiveRandomQuestionCount()).toBe(4);

    store.createPracticeSession('random_draw');
    TestBed.tick();

    expect(apiClient.createPracticeSession).toHaveBeenCalledWith(project.id, {
      mode: 'random_draw',
      question_count: 4,
    }, { signal: expect.any(AbortSignal) });
  });

  it('excludes non-playable questions from practice availability', () => {
    const store = TestBed.inject(PracticeStore);
    const scopes = TestBed.inject(PracticeScopeStore);
    scopes.setSelectedSourceId(sources[1].id);

    expect(scopes.questionCount()).toBe(4);
    expect(scopes.selectedSourceQuestionCount()).toBe(3);

    store.createPracticeSession('full_source');
    TestBed.tick();

    expect(apiClient.createPracticeSession).toHaveBeenCalledWith(project.id, {
      mode: 'full_source',
      source_id: sources[1].id,
      question_count: 3,
    }, { signal: expect.any(AbortSignal) });
  });

  it('surfaces a complete in-session question from the live question list', () => {
    const running = TestBed.inject(RunningPracticeStore);
    running.open({
      ...session,
      question_ids: ['question-4'],
      question_count: 1,
    });

    expect(running.shownQuestion()?.question).toEqual(questions.find((question) => question.id === 'question-4'));
    expect(running.sessionComplete()).toBe(false);
  });

  it('does not surface an incomplete in-session question as active', () => {
    const running = TestBed.inject(RunningPracticeStore);
    running.open({
      ...session,
      id: 'session-incomplete',
      question_ids: ['question-5'],
      question_count: 1,
    });

    expect(running.shownQuestion()?.question).toBeNull();
    expect(running.sessionComplete()).toBe(false);
  });

  it('surfaces session snapshot questions before live question rows', () => {
    const running = TestBed.inject(RunningPracticeStore);
    running.open({
      ...session,
      question_ids: ['question-1'],
      questions: [
        {
          id: 'question-1',
          question: 'Snapshot question text?',
          choices: ['Snapshot A', 'Snapshot B'],
          answer: 'Snapshot A',
          rationale: 'Snapshot rationale.',
          rationale_origin: 'learner',
          citation_page: 7,
          source_excerpt: 'Snapshot source excerpt.',
          source_id: sources[0].id,
          answer_key_source: null,
          passage: null,
        },
      ],
    });

    expect(running.shownQuestion()?.question).toEqual({
      id: 'question-1',
      question: 'Snapshot question text?',
      choices: ['Snapshot A', 'Snapshot B'],
      answer: 'Snapshot A',
      rationale: 'Snapshot rationale.',
      rationale_origin: 'learner',
      citation_page: 7,
      source_excerpt: 'Snapshot source excerpt.',
      source_id: sources[0].id,
      answer_key_source: null,
      passage: null,
    });
  });

  it('creates review retry sessions for wrong attempts', () => {
    const store = TestBed.inject(PracticeStore);
    const running = TestBed.inject(RunningPracticeStore);
    let created = false;

    store.createReviewRetrySession(['attempt-1']).subscribe((result) => {
      created = result;
    });
    TestBed.tick();
    expect(created).toBe(true);

    expect(apiClient.createPracticeSession).toHaveBeenCalledWith(project.id, {
      mode: 'review_retry',
      wrong_attempt_ids: ['attempt-1'],
      question_count: 1,
    }, { signal: expect.any(AbortSignal) });
    expect(running.session()).toEqual(session);
  });

  it('blocks a new practice while one is running', () => {
    const store = TestBed.inject(PracticeStore);
    const running = TestBed.inject(RunningPracticeStore);
    running.open({
      ...session,
      mode: 'review_retry',
      questions: [
        {
          id: 'question-1',
          question: 'Retry the missed question?',
          choices: ['A', 'B'],
          answer: 'A',
          rationale: 'Because A is cited.',
          rationale_origin: 'learner',
          citation_page: 1,
          source_excerpt: 'Source excerpt.',
          source_id: sources[0].id,
          answer_key_source: null,
          passage: null,
        },
      ],
    });

    expect(store.startBlocker('random_draw')?.()).toBe(
      'Continue or abandon your unfinished practice before starting another.',
    );

    store.createPracticeSession('random_draw');
    TestBed.tick();

    expect(apiClient.createPracticeSession).not.toHaveBeenCalled();
  });

  it.each([
    ['a project', 'random_draw', 'Select a project before starting practice.'],
    ['a project', 'full_source', 'Select a project before starting practice.'],
    [
      'questions',
      'random_draw',
      'There are no questions yet.',
    ],
    [
      'questions',
      'full_source',
      'No source has questions yet.',
    ],
    [
      'an end of the last practice',
      'random_draw',
      'Continue or abandon your unfinished practice before starting another.',
    ],
    [
      'an end of the last practice',
      'full_source',
      'Continue or abandon your unfinished practice before starting another.',
    ],
  ] as const)('needs %s to start a %s practice', (missing, mode, reason) => {
    const store = TestBed.inject(PracticeStore);
    const unfinished = TestBed.inject(UnfinishedPracticeStore);
    if (missing === 'a project') {
      TestBed.inject(ProjectStore).projects.set([]);
    } else if (missing === 'questions') {
      TestBed.inject(QuestionsStore).questions.set([]);
    } else {
      unfinished.summary.set({
        id: 'session-unfinished',
        project_id: project.id,
        mode: 'random_draw',
        source_id: null,
        status: 'active',
        created_at: '2026-06-17T00:00:00Z',
      });
    }

    store.createPracticeSession(mode);
    TestBed.tick();

    expect(apiClient.createPracticeSession).not.toHaveBeenCalled();
    expect(TestBed.inject(OperationStore).error()).toBe(reason);
  });

  it('requires an explicit resume and rebuilds progress from ordered attempts', () => {
    const store = TestBed.inject(PracticeStore);
    const running = TestBed.inject(RunningPracticeStore);
    const unfinished = TestBed.inject(UnfinishedPracticeStore);
    const resumable = {
      id: 'session-resume',
      project_id: project.id,
      mode: 'random_draw' as const,
      source_id: null,
      status: 'active' as const,
      created_at: '2026-07-11T00:00:00Z',
    };
    const firstAttempt = {
      id: 'attempt-1',
      session_id: resumable.id,
      project_id: project.id,
      question_id: 'question-1',
      selected_answer: 'A',
      is_correct: true,
      created_at: '2026-07-11T00:01:00Z',
      choice_removed: false,
    };
    apiClient.listActivePracticeSessions.mockReturnValue(of({
      items: [resumable],
    }));
    apiClient.getPracticeSession.mockReturnValue(of({
      ...session,
      id: resumable.id,
      question_ids: ['question-1', 'question-2'],
      questions: [
        sessionQuestion('question-1', 'First?'),
        sessionQuestion('question-2', 'Second?'),
      ],
      question_count: 2,
      attempts: [firstAttempt],
    }));

    unfinished.load(project.id);
    TestBed.tick();

    expect(unfinished.summary()).toEqual(resumable);
    expect(running.session()).toBeNull();
    expect(store.startBlocker('random_draw')).not.toBeNull();

    store.resumeActiveSession();
    TestBed.tick();
    TestBed.tick();
    TestBed.flushEffects();

    expect(running.session()?.id).toBe(resumable.id);
    expect(unfinished.summary()).toBeNull();
    expect(running.shownQuestion()).toMatchObject({
      number: 2,
      total: 2,
      question: { id: 'question-2' },
      attempt: null,
    });
    running.showQuestion(1);
    expect(running.shownQuestion()?.attempt).toEqual(firstAttempt);
  });

  it('requires two steps before abandoning a resumable session', () => {
    const unfinished = TestBed.inject(UnfinishedPracticeStore);
    const resumable = {
      id: 'session-abandon',
      project_id: project.id,
      mode: 'full_source' as const,
      source_id: sources[0].id,
      status: 'active' as const,
      created_at: '2026-07-11T00:00:00Z',
    };
    unfinished.summary.set(resumable);
    apiClient.abandonPracticeSession.mockReturnValue(of({
      ...session,
      id: resumable.id,
      status: 'abandoned',
      abandoned_at: '2026-07-11T00:02:00Z',
    }));

    unfinished.confirmAbandon();
    expect(apiClient.abandonPracticeSession).not.toHaveBeenCalled();

    unfinished.requestAbandon();
    expect(unfinished.abandonConfirmationPending()).toBe(true);
    unfinished.confirmAbandon();
    TestBed.tick();

    expect(apiClient.abandonPracticeSession).toHaveBeenCalledWith(
      project.id,
      resumable.id,
      { signal: expect.any(AbortSignal) },
    );
    expect(unfinished.summary()).toBeNull();
  });
});

function sessionQuestion(id: string, question: string) {
  return {
    id,
    question,
    choices: ['A', 'B'],
    answer: 'A',
    rationale: 'Grounded.',
    rationale_origin: 'learner',
    citation_page: 1,
    source_excerpt: 'Source.',
    source_id: 'source-1',
    answer_key_source: null,
    passage: null,
  };
}

function sourceRead(id: string, filename: string): SourceRead {
  return {
    id,
    project_id: 'project-1',
    filename,
    source_kind: 'pdf',
    sha256: id,
    language_hint: 'en',
    page_count: 10,
    has_text: true,
    status: 'ready',
    extraction_method: 'text',
    ocr_device: null,
    extraction_warnings: null,
    failure_message: null,
    processed_page_count: 10,
    question_count: 3,
    content_profile: 'vocabulary_single_questions',
    classification_detail: '{"profile":"vocabulary_single_questions"}',
    chunks_count: 8,
    created_at: '2026-06-17T00:00:00Z',
    updated_at: '2026-06-17T00:00:00Z',
  };
}

function editableQuestion(
  id: string,
  sourceId: string,
  overrides: Partial<QuestionRead> = {},
): QuestionRead {
  return {
    id,
    project_id: 'project-1',
    source_id: sourceId,
    chunk_id: `${id}-chunk`,
    question: `Question ${id}`,
    choices: ['A', 'B'],
    answer: 'A',
    answer_key_source: 'manual',
    rationale: 'Because A is cited.',
    rationale_origin: 'learner',
    citation_page: 1,
    source_excerpt: 'Source excerpt.',
    confidence: null,
    source_order: 10001,
    source_question_number: '1',
    item_kind: 'vocabulary_single',
    group_key: null,
    group_prompt: null,
    passage: null,
    blanks_not_read: false,
    created_at: '2026-06-17T00:00:00Z',
    updated_at: '2026-06-17T00:00:00Z',
    ...overrides,
  };
}
