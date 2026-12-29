import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CERT_PREP_API } from '../../../core/data';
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
import { QuestionsPanelComponent } from './questions-panel.component';

describe('QuestionsPanelComponent', () => {
  const apiClient = {
    generateSourceQuestions: vi.fn(),
    listSourceQuestionJobs: vi.fn(),
    listQuestions: vi.fn(),
    retrySourceQuestionJobs: vi.fn(),
    updateQuestion: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [QuestionsPanelComponent],
      providers: [
        { provide: CERT_PREP_API, useValue: apiClient },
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

  it('shows human-only preparation status without generation telemetry', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.questionJobs.set([questionJob({ status: 'running' })]);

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
    const questionsStore = TestBed.inject(QuestionsStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.questionJobs.set([
      questionJob({
        status: 'skipped_missing_model',
        last_error: 'internal model detail',
      }),
    ]);

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    const status = fixture.nativeElement.querySelector(
      '[data-testid="question-generation-status"]',
    ) as HTMLElement;
    expect(status.textContent).toContain('Could not prepare questions. Retry.');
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

  it('does not render a source-grounded question without a source item number', () => {
    const projects = TestBed.inject(ProjectStore);
    const sourceLibrary = TestBed.inject(SourceLibraryStore);
    const questionsStore = TestBed.inject(QuestionsStore);
    projects.projects.set([projectRead()]);
    projects.select('project-1');
    activateSource(sourceLibrary, sourceRead());
    questionsStore.questions.set([
      questionFixture({
        question: 'Placeholder inferred from a source chunk',
        source_question_number: null,
      }),
    ]);

    const fixture = TestBed.createComponent(QuestionsPanelComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain(
      'Placeholder inferred from a source chunk',
    );
    expect(fixture.nativeElement.textContent).toContain(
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
