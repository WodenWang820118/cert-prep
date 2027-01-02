import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { CERT_PREP_API, CertPrepSseClient } from '../../../core/data';
import { CURRENT_LANGUAGE } from '../../../core/domain';
import type {
  SourceRead,
  QuestionGenerationJobRead,
  ProjectRead,
  QuestionRead,
} from '../../../core/domain';
import { QuestionsStore } from '../../data';
import { manualQuestionGeneration } from '../../data/questions.store.spec-helpers';
import { OperationStore } from '../../../core/data';
import { ProjectStore } from '../../../projects/data';
import { SourceLibraryStore } from '../../../source-library/data';
import { AUTHORING_TEXTS } from '../../domain';
import { QuestionsPanelComponent } from './questions-panel.component';

describe('QuestionsPanelComponent', () => {
  const apiClient = {
    generateSourceQuestions: vi.fn(),
    cancelManualQuestionGeneration: vi.fn(() => NEVER),
    listUnfinishedManualQuestionGenerations: vi.fn(),
    listSourceQuestionJobs: vi.fn(),
    listQuestions: vi.fn(),
    retrySourceQuestionJobs: vi.fn(),
    updateQuestion: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    apiClient.listUnfinishedManualQuestionGenerations.mockReturnValue(of({ items: [] }));
    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: [] }));
    TestBed.configureTestingModule({
      imports: [QuestionsPanelComponent],
      providers: [
        { provide: CERT_PREP_API, useValue: apiClient },
        { provide: CertPrepSseClient, useValue: { streamJson: () => NEVER } },
        provideRouter([]),
      ],
    });
  });

  it('guides the user when no source with text is ready', () => {
    const fixture = TestBed.createComponent(QuestionsPanelComponent);

    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain(
      'Add a source file with text before generating questions.',
    );
    expect(text).toContain('No questions are ready yet.');
    expect(text.replace(/\s+/g, ' ')).toContain(
      'Add a source file with text, then generate questions when the source is ready.',
    );
    expect(text).not.toContain('Generate questions to create practice items from this source.');
  });

  it('shows the generation prompt when the selected source is ready and has no questions', () => {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead());
    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const text = (fixture.nativeElement.textContent as string).replace(/\s+/g, ' ');
    expect(text).toContain('Generate questions to create practice items from this source.');
    expect(text).not.toContain('Add a source file with text, then generate questions when the source is ready.');
    expect(text).not.toContain('No questions were generated');
  });

  it.each(['generated_count', 'generatedCount'])('explains a successful manual operation with zero questions (%s)', (countField) => {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead());
    TestBed.inject(QuestionsStore).manualQuestionGeneration.set(Object.assign(
      manualQuestionGeneration({ status: 'succeeded', generated_count: countField === 'generated_count' ? 0 : 1 }),
      { [countField]: 0 },
    ));
    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector('[data-testid="question-generation-status"]') as HTMLElement;
    expect(status.textContent).toContain(
      'No questions were generated from this source. It has no recognizable multiple-choice questions, for example a listening transcript whose choices are spoken.',
    );
    expect(fixture.nativeElement.textContent).toContain('Generate questions to create practice items from this source.');
    expect(fixture.nativeElement.textContent).not.toContain('Add a source file with text, then generate questions');
  });

  it.each([
    { status: 'running', generated_count: 0 },
    { status: 'failed', generated_count: 0 },
    { status: 'canceled', generated_count: 0 },
    { status: 'succeeded', generated_count: 1 },
    { status: 'succeeded', generated_count: 0, source_id: 'other-source' },
  ] as const)('does not show the zero-question notice for $status / $generated_count / $source_id', (operation) => {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead());
    TestBed.inject(QuestionsStore).manualQuestionGeneration.set(manualQuestionGeneration(operation));
    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('No questions were generated');
  });

  it.each([
    { sourceId: 'source-1', isShown: true },
    { sourceId: 'other-source', isShown: false },
  ])('says that a request for $sourceId was canceled: $isShown', ({ sourceId, isShown }) => {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead());
    TestBed.inject(QuestionsStore).manualQuestionGeneration.set(
      manualQuestionGeneration({ status: 'canceled', generated_count: 0, source_id: sourceId }),
    );
    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector('[data-testid="question-generation-status"]') as HTMLElement;
    expect((status.textContent ?? '').includes('Canceled. No questions were added.')).toBe(isShown);
  });

  it('shows order questions without an answer first, until they have one', () => {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead());
    const store = TestBed.inject(QuestionsStore);
    const waiting = questionFixture({
      id: 'waiting', question: '猫は ★ 寝る。', answer: null, item_kind: 'word_order',
      blanks_not_read: true,
    });
    store.questions.set([
      questionFixture({ question: 'Complete?' }),
      // Without an answer for no reason that could be told.
      questionFixture({ id: 'incomplete', question: 'Incomplete?', answer: null }),
      waiting,
    ]);
    store.manualQuestionGeneration.set(
      manualQuestionGeneration({ status: 'succeeded', generated_count: 2 }),
    );
    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();
    const shown = () =>
      [...fixture.nativeElement.querySelectorAll('[data-testid="question-card"] h3')].map(
        (heading) => (heading as HTMLElement).textContent,
      );
    const note = () =>
      fixture.nativeElement.querySelector('[data-testid="questions-without-answer"]')
        ?.textContent ?? '';

    expect(shown()).toEqual(['猫は ★ 寝る。', 'Complete?']);
    expect(note()).toContain('1 question has no answer yet. It is the first one below.');
    expect(note()).not.toContain('blanks could not be read');
    expect(fixture.nativeElement.textContent).toContain(
      'The blanks of this question could not be read',
    );

    store.questions.set([waiting]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Questions are ready to edit.');
    expect(
      fixture.nativeElement.querySelector('[data-testid="question-practice-link"]'),
    ).toBeNull();

    // The learner wrote the blanks and has not chosen the answer yet.
    store.questions.set([
      { ...waiting, question: '猫は ＿ ★ ＿ 寝る。', blanks_not_read: false },
    ]);
    fixture.detectChanges();
    expect(shown()).toEqual(['猫は ＿ ★ ＿ 寝る。']);
    expect(note()).toContain('1 question has no answer yet. It is the first one below.');
    expect(fixture.nativeElement.textContent).toContain(
      'The AI model does not answer this kind of question reliably, so it has no answer yet.',
    );
    expect(fixture.nativeElement.textContent).not.toContain('could not be read');

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    fixture.detectChanges();
    expect(note()).toContain('有 1 題還沒有答案，排在下方的最前面。');
    expect(fixture.nativeElement.textContent).toContain(
      'AI 模型對這種題型的推論不可靠，所以還沒有答案。',
    );
    TestBed.inject(CURRENT_LANGUAGE).set('en');
    fixture.detectChanges();

    store.questions.set([{ ...waiting, answer: 'A', answer_key_source: 'manual' }]);
    fixture.detectChanges();
    expect(shown()).toEqual(['猫は ★ 寝る。']);
    expect(note()).toBe('');
    expect(
      fixture.nativeElement.querySelector('[data-testid="question-practice-link"]'),
    ).not.toBeNull();
  });

  it('counts questions that have no answer yet, in both languages', () => {
    expect(AUTHORING_TEXTS.en.withoutAnswer(1)).toBe(
      '1 question has no answer yet. It is the first one below.',
    );
    expect(AUTHORING_TEXTS.en.withoutAnswer(2)).toBe(
      '2 questions have no answer yet. They are the first ones below.',
    );
    expect(AUTHORING_TEXTS['zh-Hant'].withoutAnswer(1)).toBe(
      '有 1 題還沒有答案，排在下方的最前面。',
    );
    expect(AUTHORING_TEXTS['zh-Hant'].withoutAnswer(4)).toBe(
      '有 4 題還沒有答案，排在下方的最前面。',
    );
  });

  function statusWith(
    operation: Parameters<typeof manualQuestionGeneration>[0],
    others: {
      readonly hasQuestion?: boolean;
      readonly jobs?: QuestionGenerationJobRead[];
      readonly before?: () => void;
    } = {},
  ): string {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead());
    const store = TestBed.inject(QuestionsStore);
    store.manualQuestionGeneration.set(manualQuestionGeneration(operation));
    if (others.hasQuestion) store.questions.set([questionFixture()]);
    apiClient.listSourceQuestionJobs.mockReturnValue(of({ items: others.jobs ?? [] }));
    others.before?.();
    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();
    const status = fixture.nativeElement.querySelector(
      '[data-testid="question-generation-status"]',
    ) as HTMLElement;
    return (status.textContent ?? '').replace(/\s+/g, ' ');
  }

  it.each([
    [{ pages_done: 0, pages_total: 0 }, 'Preparing questions...'],
    [{ pages_done: 0, pages_total: 1 }, 'Preparing questions: 0 of 1 page done'],
    [{ pages_done: 3, pages_total: 12 }, 'Preparing questions: 3 of 12 pages done'],
  ])('shows how many pages are done of a request with %o', (pages, message) => {
    expect(statusWith({ status: 'running', ...pages })).toContain(message);
  });

  it('shows the pages of a request that runs after a job had failed', () => {
    const status = statusWith(
      { status: 'running', pages_done: 3, pages_total: 12 },
      { hasQuestion: true, jobs: [questionJob({ status: 'failed' })] },
    );
    expect(status).toContain('3 of 12 pages done');
  });

  it('shows the pages in Traditional Chinese', () => {
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    const status = statusWith({ status: 'running', pages_done: 3, pages_total: 12 });
    expect(status).toContain('正在產生題目：已完成 3 頁，共 12 頁');
  });

  it('says that a request is being canceled until the model has answered', () => {
    const running = { status: 'running', pages_done: 3, pages_total: 12 } as const;
    const message = 'Canceling... The language model finishes its current answer first.';
    const clicked = statusWith(running, {
      before: () => TestBed.inject(QuestionsStore).cancelManualQuestionGeneration(),
    });
    expect(clicked).toContain(message);
    expect(clicked).not.toContain('Preparing questions');
    const answered = statusWith({ ...running, status: 'cancel_requested', cancellable: false });
    expect(answered).toContain(message);
    expect(answered).not.toContain('Cancel ');
  });

  it('says that the work after an import is being canceled', () => {
    const status = statusWith(
      { status: 'succeeded', generated_count: 1 },
      { jobs: [questionJob({ status: 'cancel_requested', cancellable: false })] },
    );
    expect(status).toContain('Canceling...');
  });

  it('says that a source with questions has no more, not that it has none', () => {
    const ended = { status: 'succeeded', generated_count: 0 } as const;
    const status = statusWith(ended, { hasQuestion: true });
    expect(status).toContain(
      'No more questions were found in this source. It has 1 question.',
    );
    expect(status).not.toContain('No questions were generated');
    expect(status).not.toContain('Retry');
  });

  it('says so after the jobs of the import had no model, too, and in Traditional Chinese', () => {
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    const status = statusWith(
      { status: 'succeeded', generated_count: 0 },
      { hasQuestion: true, jobs: [questionJob({ status: 'skipped_missing_model' })] },
    );
    expect(status).toContain('這份教材沒有找到更多題目，目前有 1 題。');
    expect(status).not.toContain('重試');
  });

  it.each([
    [{ status: 'succeeded', generated_count: 1 }, 'Questions are ready to edit.', false],
    [{ status: 'succeeded', generated_count: 0 }, 'It has 1 question.', false],
    [{ status: 'running' }, 'Preparing questions...', false],
    [{ status: 'canceled' }, 'Retry to prepare any missing questions.', true],
    [{ source_id: 'other-source' }, 'Retry to prepare any missing questions.', true],
  ] as const)(
    'offers to retry the jobs of an import only where the message says so: %o',
    (operation, message, isOffered) => {
      const status = statusWith(operation, {
        hasQuestion: true,
        jobs: [
          questionJob({ status: 'succeeded', generated_count: 1 }),
          questionJob({ id: 'job-2', status: 'skipped_missing_model' }),
        ],
      });
      expect(status).toContain(message);
      expect(status.replace(message, '').includes('Retry')).toBe(isOffered);
    },
  );

  it.each([
    [
      'model_missing',
      'The AI model that writes questions is not installed. Install it under Settings, then retry.',
      '出題用的 AI 模型尚未安裝。請到「設定」安裝，再按「重試」。',
    ],
    [
      'model_unavailable',
      'The AI model could not be used. Check under Settings that it is ready, then retry.',
      '無法使用 AI 模型。請到「設定」確認模型可以使用，再按「重試」。',
    ],
    [
      'model_timed_out',
      'The AI model took too long to answer. Retry, or ask for fewer questions.',
      'AI 模型太久沒有回答。請按「重試」，或減少題數。',
    ],
    [
      'answer_unreadable',
      'The answer of the AI model could not be used. Retry, or ask for fewer questions.',
      'AI 模型的回答無法使用。請按「重試」，或減少題數。',
    ],
    [
      'unexpected',
      'Could not prepare questions. Retry.',
      '題目沒有產生成功，請重試。',
    ],
    ['a reason of a later version', 'Could not prepare questions. Retry.', '題目沒有產生成功，請重試。'],
  ])('says what the learner can do when a request fails with %s', (error, english, chinese) => {
    const failed = { status: 'failed', error } as const;
    expect(statusWith(failed)).toContain(english);
    // The questions that are there do not hide it.
    expect(statusWith(failed, { hasQuestion: true })).toContain(english);
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(statusWith(failed)).toContain(chinese);
  });

  it.each([true, false])(
    'says that the answers were of no use, not that there are no questions (has questions: %s)',
    (hasQuestion) => {
      const status = statusWith(
        {
          status: 'succeeded',
          generated_count: 0,
          unavailable_blocks: [
            { chunk_id: 'chunk-1', citation_page: 2, source_excerpt: 'Which lamp?', reason: 'none' },
          ],
        },
        { hasQuestion },
      );
      expect(status).toContain(
        'The AI model gave no usable answer to these questions. Generate questions to try again.',
      );
      expect(status).toContain('Which lamp?');
    },
  );

  it('says that the progress is lost, not that the request has failed', () => {
    const status = statusWith(
      { status: 'running' },
      {
        before: () =>
          TestBed.inject(QuestionsStore).manualQuestionGenerationStreamError.set(
            () => AUTHORING_TEXTS.en.messages.generationProgressLost,
          ),
      },
    );
    expect(status).toContain('The progress is not known at the moment. Retry, or cancel the request.');
    expect(status).not.toContain('Could not prepare questions');
  });

  it.each([
    [true, 'Questions are ready to edit. Retry to prepare any missing questions.'],
    [false, 'Could not prepare questions. Retry.'],
  ])('offers to ask again for pages without an answer (has questions: %s)', (hasQuestion, message) => {
    const ended = { status: 'succeeded', generated_count: 0, pages_done: 4, pages_total: 5 } as const;
    expect(statusWith(ended, { hasQuestion })).toContain(message);
  });

  it('reports no pages without an answer when the request had enough questions', () => {
    const ended = { status: 'succeeded', generated_count: 3, pages_done: 1, pages_total: 5 } as const;
    expect(statusWith(ended, { hasQuestion: true })).toContain('Questions are ready to edit.');
    expect(statusWith(ended, { hasQuestion: true })).not.toContain('Retry');
  });

  it('shows a request that was being canceled when the page was loaded', () => {
    apiClient.listUnfinishedManualQuestionGenerations.mockReturnValue(
      of({ items: [manualQuestionGeneration({ status: 'cancel_requested', cancellable: false })] }),
    );
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(TestBed.inject(SourceLibraryStore), sourceRead());
    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();
    fixture.detectChanges();
    expect(apiClient.listUnfinishedManualQuestionGenerations).toHaveBeenCalledExactlyOnceWith(
      'project-1',
      'source-1',
    );
    expect(fixture.nativeElement.textContent).toContain('Canceling...');
  });

  it('shows human-only preparation status without generation telemetry', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    apiClient.listSourceQuestionJobs.mockReturnValue(
      of({ items: [questionJob({ status: 'running' })] }),
    );

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector(
      '[data-testid="question-generation-status"]',
    ) as HTMLElement;
    const text = status.textContent as string;
    expect(text).toContain('Preparing questions...');
    expect(text).not.toContain('Generating 1/1');
    expect(text).not.toContain('questions ready so far');
    expect(text).not.toContain('ollama');
    expect(text).not.toContain('qwen3.5:4b');
    expect(text).not.toContain('job-1');
    expect(text).not.toContain('phase');
  });

  it('shows a human retry state for failed generation without raw details', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    apiClient.listSourceQuestionJobs.mockReturnValue(
      of({
        items: [
          questionJob({
            status: 'skipped_missing_model',
            last_error: 'internal model detail',
          }),
        ],
      }),
    );

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector(
      '[data-testid="question-generation-status"]',
    ) as HTMLElement;
    expect(status.textContent).toContain(
      'The AI model that writes questions is not installed. Install it under Settings, then retry.',
    );
    expect(status.querySelector('[data-testid="question-retry"]')).not.toBeNull();
    expect(status.textContent).not.toContain('Model missing');
    expect(status.textContent).not.toContain('internal model detail');
  });

  it('renders editable question content and source evidence without internal fields', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.questions.set([questionFixture()]);

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Which answer is supported by the source?');
    expect(text).toContain('The source supports A.');
    expect(text).toContain('The cited source supports answer A.');
    expect(text).toContain('Page 1');
    expect(text).toContain('Answer');
    expect(text).toContain('System-inferred answer');
    expect(text).not.toContain('question-1');
    expect(text).not.toContain('ai_inferred');
  });

  it('does not render a question without source grounding', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.questions.set([
      questionFixture({
        question: 'Question without source evidence',
        citation_page: null,
        source_excerpt: null,
      }),
    ]);

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain(
      'Question without source evidence',
    );
    expect(fixture.nativeElement.textContent).toContain(
      'No questions are ready yet.',
    );
  });

  it('shows a question of the source that has no number', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.questions.set([
      questionFixture({
        question: 'Which control limits access?',
        source_question_number: null,
      }),
    ]);

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Which control limits access?',
    );
    expect(fixture.nativeElement.textContent).not.toContain(
      'No questions are ready yet.',
    );
  });

  it('shows only source evidence for unavailable items', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.manualQuestionGeneration.set(
      manualQuestionGeneration({
        status: 'succeeded',
        phase: 'completed',
        generated_count: 1,
        unavailable_blocks: [
          {
            status: 'needs_review',
            chunk_id: 'chunk-2',
            citation_page: 8,
            source_excerpt: 'Question source',
            source_order: 20002,
            source_question_number: '2',
            reason: 'Capture Runtime returned no playable answer.',
          },
        ],
      }),
    );

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Page 8');
    expect(text).toContain('Question source');
    expect(text).not.toContain('Capture Runtime returned no playable answer.');
    expect(text).not.toContain('completed');
    expect(text).not.toContain('generated_count');
  });

  it('keeps the visible questions scoped to the active source', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    const firstSource = sourceRead({
      id: 'source-1',
      filename: 'first.pdf',
    });
    const secondSource = sourceRead({
      id: 'source-2',
      filename: 'second.pdf',
    });
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    sourceLibrary.sources.set([firstSource, secondSource]);
    sourceLibrary.setActiveSourceId(secondSource.id);
    questionsStore.questions.set([
      questionFixture({ id: 'active-question', source_id: secondSource.id }),
      questionFixture({
        id: 'other-question',
        source_id: firstSource.id,
        question: 'Question from another PDF',
      }),
    ]);

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Which answer is supported by the source?');
    expect(text).not.toContain('Question from another PDF');
    expect(text).not.toContain('active-question');
  });

  it('shows the save result and a clear next step to the practice', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    const operations = TestBed.inject(OperationStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.questions.set([questionFixture()]);
    operations.status.set('Question saved');

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="question-save-result"]')
        ?.textContent,
    ).toContain('Question saved.');
    const practiceLink = fixture.nativeElement.querySelector(
      '[data-testid="question-practice-link"]',
    ) as HTMLAnchorElement;
    expect(practiceLink.textContent).toContain('Practice questions');
    expect(practiceLink.getAttribute('href')).toBe('/practice');
  });
});

function projectRead(): ProjectRead {
  return {
    id: 'project-1',
    name: 'JLPT Prep',
    description: 'Local prep',
    created_at: '2026-06-09T00:00:00Z',
    updated_at: '2026-06-09T00:00:00Z',
  };
}

function sourceRead(overrides: Partial<SourceRead> = {}): SourceRead {
  return {
    id: 'source-1',
    project_id: 'project-1',
    filename: 'jlpt-n1.pdf',
    source_kind: 'pdf',
    sha256: 'source-sha',
    language_hint: 'ja',
    page_count: 46,
    has_text: true,
    status: 'ready',
    extraction_method: 'text_recognition',
    ocr_device: 'gpu:0',
    extraction_warnings: null,
    failure_message: null,
    processed_page_count: 46,
    question_count: 0,
    content_profile: 'vocabulary_single_questions',
    classification_detail: '{"profile":"vocabulary_single_questions"}',
    chunks_count: 46,
    created_at: '2026-06-09T00:00:00Z',
    updated_at: '2026-06-09T00:00:00Z',
    ...overrides,
  };
}

function questionJob(
  overrides: Partial<QuestionGenerationJobRead> = {},
): QuestionGenerationJobRead {
  return {
    id: 'job-1',
    project_id: 'project-1',
    source_id: 'source-1',
    chunk_id: 'chunk-1',
    page_number: 1,
    strategy: 'hybrid_reasoning',
    status: 'pending',
    phase: 'queued',
    cancellable: true,
    provider: 'ollama',
    model: 'qwen3.5:4b',
    effective_provider: null,
    effective_model: null,
    fallback_reason: null,
    generated_count: 0,
    retry_count: 0,
    last_error: null,
    created_at: '2026-06-09T00:00:00Z',
    updated_at: '2026-06-09T00:00:00Z',
    ...overrides,
  };
}

function questionFixture(
  overrides: Partial<QuestionRead> = {},
): QuestionRead {
  return {
    id: 'question-1',
    project_id: 'project-1',
    source_id: 'source-1',
    chunk_id: 'chunk-1',
    question: 'Which answer is supported by the source?',
    choices: ['A', 'B'],
    answer: 'A',
    answer_key_source: 'ai_inferred',
    rationale: 'The source supports A.',
    rationale_origin: 'learner',
    citation_page: 1,
    source_excerpt: 'The cited source supports answer A.',
    confidence: null,
    source_order: 10001,
    source_question_number: '1',
    item_kind: 'vocabulary_single',
    group_key: null,
    group_prompt: null,
    passage: null,
    blanks_not_read: false,
    created_at: '2026-06-09T00:00:00Z',
    updated_at: '2026-06-09T00:00:00Z',
    ...overrides,
  };
}

function activateSource(
  sourceLibrary: SourceLibraryStore,
  source: SourceRead,
): void {
  sourceLibrary.sources.set([source]);
  sourceLibrary.setActiveSourceId(source.id);
}
