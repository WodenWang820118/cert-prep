import { TestBed } from '@angular/core/testing';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API } from '../../core/data';
import { CertPrepSseClient } from '../../core/data';
import { QuestionsStore } from './questions.store';
import { provideCertPrepHttpResourceClientFake } from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { SourceLibraryStore } from '../../source-library/data';
import {
  manualQuestionGeneration,
  sourceRead,
  questionJob,
  questionFixture,
} from './questions.store.spec-helpers';

describe('QuestionsStore question jobs', () => {
  const apiClient = {
    cancelSourceQuestionJob: vi.fn(),
    generateSourceQuestions: vi.fn(),
    getSource: vi.fn(),
    listSourceChunks: vi.fn(),
    listSourceQuestionJobs: vi.fn(),
    listQuestions: vi.fn(),
    retrySourceQuestionJobs: vi.fn(),
    updateQuestion: vi.fn(),
  };
  let questionJobsStream: Subject<{ items: ReturnType<typeof questionJob>[] }>;
  const sseClient = { streamJson: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    questionJobsStream = new Subject();
    sseClient.streamJson.mockReturnValue(questionJobsStream.asObservable());
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: apiClient },
        { provide: CertPrepSseClient, useValue: sseClient },
        provideCertPrepHttpResourceClientFake(apiClient),
      ],
    });

    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([
      {
        id: 'project-1',
        name: 'JLPT N1',
        description: '',
        created_at: '2026-06-09T00:00:00Z',
        updated_at: '2026-06-09T00:00:00Z',
      },
    ]);
    projects.select('project-1');

    apiClient.getSource.mockReturnValue(of(sourceRead()));
    apiClient.listSourceChunks.mockReturnValue(of({ items: [] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: [] }));
  });

  it('refreshes questions while a processing source has completed chunks', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const question = questionFixture();
    apiClient.listQuestions.mockReturnValue(of({ items: [question] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(of({
      items: [
        questionJob({ status: 'running' }),
        questionJob({ id: 'job-2', status: 'succeeded', generated_count: 1 }),
      ],
    }));

    activateSource(
      sourceLibrary,
      sourceRead({ status: 'processing', chunks_count: 1 }),
    );
    TestBed.tick();

    expect(apiClient.listQuestions).toHaveBeenCalledWith('project-1');
    expect(apiClient.listSourceQuestionJobs).toHaveBeenCalledWith(
      'project-1',
      'source-1',
    );
    expect(sseClient.streamJson).toHaveBeenCalledWith(
      '/projects/project-1/sources/source-1/question-jobs/events',
      'question-jobs',
      { isTerminal: expect.any(Function) },
    );
    expect(store.questions()).toEqual([question]);
    expect(store.questionJobSummary()).toEqual(
      expect.objectContaining({
        active: 1,
        generatedCount: 1,
      }),
    );

    activateSource(sourceLibrary, sourceRead({ status: 'ready' }));
    TestBed.tick();
  });

  it('shows the questions of an import whose jobs begin once the source is ready', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    activateSource(sourceLibrary, sourceRead({ status: 'processing', chunks_count: 0 }));
    TestBed.tick();
    expect(sseClient.streamJson).not.toHaveBeenCalled();

    activateSource(sourceLibrary, sourceRead({ status: 'ready' }));
    TestBed.tick();
    expect(store.questions()).toEqual([]);

    apiClient.listQuestions.mockReturnValue(of({ items: [questionFixture()] }));
    questionJobsStream.next({ items: [questionJob({ status: 'succeeded', generated_count: 1 })] });
    TestBed.tick();

    expect(store.activeSourcePlayableQuestions()).toEqual([questionFixture()]);
  });

  it('is quiet when it loses sight of a ready source without question jobs', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    activateSource(sourceLibrary, sourceRead({ status: 'processing', chunks_count: 0 }));
    TestBed.tick();
    activateSource(sourceLibrary, sourceRead({ status: 'ready' }));
    TestBed.tick();

    questionJobsStream.error(new Error('offline'));
    TestBed.tick();

    expect(store.streamError()).toBeNull();
    expect(sseClient.streamJson).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['whose jobs have ended', 'succeeded', true],
    ['whose jobs have ended while another one was shown', 'succeeded', false],
    ['without question jobs', null, true],
  ] as const)('does not follow an imported source %s again', (_name, status, wasFollowed) => {
    TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const other = sourceRead({ id: 'source-2' });
    const jobs = status === null ? [] : [questionJob({ status })];
    const show = (source: ReturnType<typeof sourceRead>): void => {
      activateSource(sourceLibrary, source, [source, other]);
      TestBed.tick();
    };
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    show(sourceRead({ status: 'processing', chunks_count: 0 }));
    if (wasFollowed) {
      show(sourceRead({ status: 'ready' }));
      expect(questionJobsStream.observed).toBe(true);
      questionJobsStream.next({ items: jobs });
      if (status !== null) questionJobsStream.complete();
    }
    show(other);
    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: jobs }));
    sseClient.streamJson.mockClear();

    show(sourceRead({ status: 'ready' }));

    expect(sseClient.streamJson).not.toHaveBeenCalled();
  });

  it('follows each of two sources that are imported at a time', () => {
    TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const inWork = ['source-1', 'source-2'].map((id) =>
      sourceRead({ id, status: 'processing', chunks_count: 0 }),
    );
    const ready = inWork.map(({ id }) => sourceRead({ id, status: 'ready' }));
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));

    for (const sources of [inWork, ready]) {
      for (const source of sources) {
        activateSource(sourceLibrary, source, sources);
        TestBed.tick();
      }
    }

    expect(sseClient.streamJson.mock.calls.map(([path]) => path)).toEqual([
      '/projects/project-1/sources/source-1/question-jobs/events',
      '/projects/project-1/sources/source-2/question-jobs/events',
    ]);
  });

  it('says that the progress is lost when the jobs of a ready source cannot be read', () => {
    const store = TestBed.inject(QuestionsStore);
    const answer = new Subject<never>();
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(answer);
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead({ status: 'ready' }));
    TestBed.tick();
    answer.error(new Error('offline'));
    TestBed.tick();
    expect(store.streamError()).toContain('could not be refreshed');

    store.retryQuestionStream();
    TestBed.tick();
    expect(store.streamError()).toBeNull();
    questionJobsStream.error(new Error('still offline'));
    TestBed.tick();
    expect(store.streamError()).toContain('could not be refreshed');

    // The learner's next request reads them again, so that its result is not hidden.
    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: [] }));
    store.manualQuestionGeneration.set(manualQuestionGeneration({ status: 'succeeded' }));
    TestBed.tick();
    expect(store.streamError()).toBeNull();
  });

  it('follows the jobs that are tried again after all had ended', () => {
    const store = TestBed.inject(QuestionsStore);
    const skipped = questionJob({ status: 'skipped_missing_model' });
    const pending = questionJob({ status: 'pending' });
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: [skipped] }));
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead({ status: 'ready' }));
    TestBed.tick();
    expect(store.questionJobSummary().skipped).toBe(1);
    expect(questionJobsStream.observed).toBe(false);

    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: [pending] }));
    apiClient.retrySourceQuestionJobs.mockReturnValue(of({ items: [pending] }));
    store.retryQuestionJobs();
    TestBed.tick();

    expect(questionJobsStream.observed).toBe(true);
  });

  it('keeps refreshing questions when job status is temporarily unavailable', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const question = questionFixture();
    apiClient.listQuestions.mockReturnValue(of({ items: [question] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(
      throwError(() => new Error('jobs offline')),
    );

    activateSource(
      sourceLibrary,
      sourceRead({ status: 'processing', chunks_count: 1 }),
    );
    TestBed.tick();

    expect(store.questions()).toEqual([question]);
    expect(store.questionJobs()).toEqual([]);
  });

  it('surfaces an event-stream error and reconnects only on explicit retry', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: [] }));

    activateSource(
      sourceLibrary,
      sourceRead({ status: 'processing', chunks_count: 1 }),
    );
    TestBed.tick();
    questionJobsStream.error(new Error('jobs offline'));
    TestBed.tick();

    expect(store.streamError()).toContain('could not be refreshed');

    const retryStream = new Subject<{ items: ReturnType<typeof questionJob>[] }>();
    sseClient.streamJson.mockReturnValueOnce(retryStream.asObservable());
    store.retryQuestionStream();
    TestBed.tick();

    expect(store.streamError()).toBeNull();
    expect(sseClient.streamJson).toHaveBeenCalledTimes(2);
  });

  it('surfaces skipped question jobs when the reasoning model is missing', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(of({
      items: [
        questionJob({
          status: 'skipped_missing_model',
          last_error: 'qwen3.5:4b is not installed',
        }),
      ],
    }));

    activateSource(
      sourceLibrary,
      sourceRead({ status: 'processing', chunks_count: 1 }),
    );
    TestBed.tick();

    expect(store.questionJobSummary()).toEqual(
      expect.objectContaining({
        skipped: 1,
      }),
    );
  });

  it('ignores stale question job responses after the active source changes', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const firstSource = sourceRead({
      id: 'source-1',
      status: 'processing',
      chunks_count: 1,
    });
    const secondSource = sourceRead({
      id: 'source-2',
      filename: 'second.pdf',
      status: 'ready',
    });
    const questionJobs = deferred<{
      items: ReturnType<typeof questionJob>[];
    }>();
    apiClient.listQuestions.mockReturnValue(of({ items: [] }));
    apiClient.listSourceQuestionJobs.mockReturnValueOnce(questionJobs.observable);

    activateSource(sourceLibrary, firstSource, [firstSource, secondSource]);
    TestBed.tick();

    activateSource(sourceLibrary, secondSource, [firstSource, secondSource]);
    TestBed.tick();
    questionJobs.resolve({
      items: [questionJob({ source_id: firstSource.id, status: 'running' })],
    });
    TestBed.tick();

    expect(store.questionJobs()).toEqual([]);
  });

  it.each(['are on their way', 'cannot be read'])(
    'shows no jobs of the source before while those of a source in work %s',
    (outcome) => {
      const store = TestBed.inject(QuestionsStore);
      const sourceLibrary = TestBed.inject(SourceLibraryStore);
      const sources = ['source-1', 'source-2'].map((id) =>
        sourceRead({ id, status: 'processing', chunks_count: 1 }),
      );
      const canceling = questionJob({ status: 'cancel_requested', cancellable: false });
      apiClient.listQuestions.mockReturnValue(of({ items: [] }));
      apiClient.listSourceQuestionJobs.mockReturnValueOnce(of({ items: [canceling] }));
      activateSource(sourceLibrary, sources[0], sources);
      TestBed.tick();
      expect(store.isCanceling()).toBe(true);

      apiClient.listSourceQuestionJobs.mockReturnValueOnce(
        outcome === 'cannot be read' ? throwError(() => new Error('jobs offline')) : NEVER,
      );
      activateSource(sourceLibrary, sources[1], sources);
      TestBed.tick();

      expect(store.questionJobs()).toEqual([]);
      expect(store.isCanceling()).toBe(false);
    },
  );

  it('retries skipped question jobs for the current source', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const question = questionFixture();
    const skippedJob = questionJob({
      status: 'skipped_missing_model',
      last_error: 'qwen3.5:4b is not installed',
    });
    const succeededJob = questionJob({
      status: 'succeeded',
      generated_count: 1,
      retry_count: 1,
    });
    activateSource(sourceLibrary, sourceRead());
    store.questionJobs.set([skippedJob]);
    apiClient.retrySourceQuestionJobs.mockReturnValue(of({ items: [succeededJob] }));
    apiClient.listQuestions.mockReturnValue(of({ items: [question] }));

    store.retryQuestionJobs();
    TestBed.tick();

    expect(apiClient.retrySourceQuestionJobs).toHaveBeenCalledWith(
      'project-1',
      'source-1',
      { signal: expect.any(AbortSignal) },
    );
    expect(store.questionJobs()).toEqual([succeededJob]);
    expect(store.questions()).toEqual([question]);
    expect(apiClient.getSource).toHaveBeenCalledWith('project-1', 'source-1');
  });

  it('cancels every cancellable background generation job for the active source', () => {
    const store = TestBed.inject(QuestionsStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const runningJob = questionJob({ status: 'running', phase: 'generating' });
    const canceledJob = questionJob({
      status: 'cancel_requested',
      phase: 'canceling',
    });
    activateSource(sourceLibrary, sourceRead());
    store.questionJobs.set([runningJob]);
    apiClient.cancelSourceQuestionJob.mockReturnValue(of(canceledJob));

    store.cancelActiveQuestionJobs();
    TestBed.tick();

    expect(apiClient.cancelSourceQuestionJob).toHaveBeenCalledWith(
      'project-1',
      'source-1',
      'job-1',
    );
    expect(store.questionJobs()).toEqual([canceledJob]);
  });

  it.each(['answers', 'fails'])(
    'is canceling only for the source whose jobs were canceled when the service %s late',
    (outcome) => {
      const store = TestBed.inject(QuestionsStore);
      const sourceLibrary = TestBed.inject(SourceLibraryStore);
      const sources = [sourceRead(), sourceRead({ id: 'source-2' })];
      activateSource(sourceLibrary, sources[0], sources);
      TestBed.tick();
      store.questionJobs.set([questionJob({ status: 'running' })]);
      const answer = new Subject<ReturnType<typeof questionJob>>();
      apiClient.cancelSourceQuestionJob.mockReturnValue(answer);
      store.cancelActiveQuestionJobs();
      expect(store.isCanceling()).toBe(true);

      activateSource(sourceLibrary, sources[1], sources);
      TestBed.tick();
      expect(store.isCanceling()).toBe(false);
      expect(store.cancelingQuestionJobs()).toBe(false);

      if (outcome === 'answers') {
        answer.next(questionJob({ status: 'cancel_requested', cancellable: false }));
        answer.complete();
      } else {
        answer.error(new Error('offline'));
      }
      activateSource(sourceLibrary, sources[0], sources);
      TestBed.tick();
      expect(store.cancelingQuestionJobs()).toBe(false);
    },
  );
});

function activateSource(
  sourceLibrary: SourceLibraryStore,
  source: ReturnType<typeof sourceRead>,
  sources: ReturnType<typeof sourceRead>[] = [source],
): void {
  sourceLibrary.sources.set(sources);
  sourceLibrary.setActiveSourceId(source.id);
}

function deferred<T>(): {
  readonly observable: Subject<T>;
  readonly resolve: (value: T) => void;
} {
  const observable = new Subject<T>();
  return {
    observable,
    resolve: (value) => {
      observable.next(value);
      observable.complete();
    },
  };
}
