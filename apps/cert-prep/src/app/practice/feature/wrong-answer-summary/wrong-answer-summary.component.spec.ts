import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { CERT_PREP_API } from '../../../core/data';
import type {
  SourceRead,
  PracticeSessionRead,
  ProjectRead,
  WrongAnswerRead,
  WrongAnswerSummaryRead,
} from '../../../core/domain';
import { CURRENT_LANGUAGE } from '../../../core/domain';
import { ProjectStore } from '../../../projects/data';
import { OperationStore } from '../../../core/data';
import { SourceImportStore } from '../../../source-library/data';
import { WrongAnswerRetryStore } from '../../data';
import { WrongAnswerSummaryComponent } from './wrong-answer-summary.component';

describe('WrongAnswerSummaryComponent', () => {
  const project: ProjectRead = {
    id: 'project-1',
    name: 'Security Study',
    description: 'Practice set',
    created_at: '2026-06-23T00:00:00Z',
    updated_at: '2026-06-23T00:00:00Z',
  };
  const source: SourceRead = {
    id: 'source-1',
    project_id: project.id,
    filename: 'security.pdf',
    source_kind: 'pdf',
    sha256: 'abc123',
    language_hint: 'en',
    page_count: 10,
    has_text: true,
    status: 'ready',
    extraction_method: 'text',
    ocr_device: null,
    extraction_warnings: null,
    failure_message: null,
    processed_page_count: 10,
    question_count: 1,
    content_profile: 'vocabulary_single_questions',
    classification_detail: '{"profile":"vocabulary_single_questions"}',
    chunks_count: 4,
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
    source_id: source.id,
    created_at: '2026-06-23T00:00:00Z',
    answer_key_source: null,
    miss_count: 1,
    review_days_done: 0,
    next_review_on: '2026-06-24',
    is_due: true,
  };
  const fallbackSourceWrongAnswer: WrongAnswerRead = {
    ...wrongAnswer,
    attempt_id: 'attempt-2',
    question_id: 'question-2',
    question: 'Which source should be checked?',
    selected_answer: 'Only the model name',
    correct_answer: 'The cited page and excerpt',
    citation_page: 7,
    source_id: 'missing-source',
  };
  const summary: WrongAnswerSummaryRead = {
    current_wrong_count: 2,
    cleared_count: 1,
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
      {
        question_id: 'cleared-question',
        question: 'Which cleared item should stay visible?',
        source_id: source.id,
        citation_page: 4,
        source_excerpt: 'Cleared source excerpt.',
        miss_count: 2,
        last_wrong_at: '2026-06-20T00:00:00Z',
      },
    ],
    clusters: [
      {
        source_id: wrongAnswer.source_id,
        citation_page: wrongAnswer.citation_page,
        current_wrong_count: 1,
        cleared_count: 0,
        last_wrong_at: wrongAnswer.created_at,
      },
      {
        source_id: fallbackSourceWrongAnswer.source_id,
        citation_page: fallbackSourceWrongAnswer.citation_page,
        current_wrong_count: 1,
        cleared_count: 0,
        last_wrong_at: fallbackSourceWrongAnswer.created_at,
      },
      {
        source_id: source.id,
        citation_page: 4,
        current_wrong_count: 0,
        cleared_count: 1,
        last_wrong_at: '2026-06-20T00:00:00Z',
      },
    ],
  };
  const reviewSession: PracticeSessionRead = {
    id: 'session-review-1',
    project_id: project.id,
    question_ids: [wrongAnswer.question_id],
    questions: [
      {
        id: wrongAnswer.question_id,
        question: wrongAnswer.question,
        choices: ['A', 'B'],
        answer: wrongAnswer.correct_answer,
        rationale: wrongAnswer.rationale,
        rationale_origin: wrongAnswer.rationale_origin,
        citation_page: wrongAnswer.citation_page,
        source_excerpt: wrongAnswer.source_excerpt,
        source_id: wrongAnswer.source_id,
        answer_key_source: null,
      },
    ],
    mode: 'review_retry',
    source_id: null,
    question_count: 1,
    random_seed: null,
    status: 'active',
    created_at: '2026-06-23T00:00:00Z',
    completed_at: null,
    abandoned_at: null,
    attempts: [],
  };
  let apiClient: {
    createPracticeSession: ReturnType<typeof vi.fn>;
    getPracticeSession: ReturnType<typeof vi.fn>;
    listQuestions: ReturnType<typeof vi.fn>;
    listWrongAnswers: ReturnType<typeof vi.fn>;
    summarizeWrongAnswers: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    apiClient = {
      createPracticeSession: vi.fn().mockReturnValue(of(reviewSession)),
      getPracticeSession: vi.fn().mockReturnValue(of(reviewSession)),
      listQuestions: vi.fn().mockReturnValue(of({ items: [] })),
      listWrongAnswers: vi
        .fn()
        .mockReturnValue(of({ items: [wrongAnswer, fallbackSourceWrongAnswer] })),
      summarizeWrongAnswers: vi.fn().mockReturnValue(of(summary)),
    };
    TestBed.configureTestingModule({
      imports: [WrongAnswerSummaryComponent],
      providers: [
        provideRouter([]),
        { provide: CERT_PREP_API, useValue: apiClient },
      ],
    });
  });

  it('renders the empty summary state', () => {
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);

    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('Wrong-answer summary');
    expect(element.textContent).toContain('No weakness data yet.');
    expect(element.textContent).toContain('Practice questions in this project');
  });

  it('renders KPIs, weak areas, repeated misses, and answer patterns', () => {
    seedSummaryState();
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);

    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(metricValue(element, 'Current Wrong')).toBe('2');
    expect(metricValue(element, 'Cleared')).toBe('1');
    expect(metricValue(element, 'Repeated Misses')).toBe('2');
    expect(metricValue(element, 'Weak Areas')).toBe('3');
    expect(metricValue(element, 'Last Wrong')).toBe('2026-06-23');
    expect(element.textContent).toContain(
      'grouped by source and page',
    );
    expect(element.textContent).toContain('security.pdf');
    expect(element.textContent).toContain('Page 3');
    expect(element.textContent).toContain('missing-source');
    expect(element.textContent).toContain('Which control applies?');
    expect(element.textContent).toContain('Relevant source excerpt.');
    expect(element.textContent).toContain('B');
    expect(element.textContent).toContain('A');
    expect(element.textContent).toContain('Only the model name');
    expect(element.textContent).toContain('The cited page and excerpt');
  });

  it('keeps an empty answer apart from an answer with the words for it', () => {
    seedSummaryState();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([
      { ...wrongAnswer, selected_answer: '' },
      { ...wrongAnswer, attempt_id: 'attempt-3', selected_answer: 'Blank answer' },
    ]);
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);

    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelectorAll('.answer-pattern-row')).toHaveLength(2);
  });

  it('keeps the rows of the figures when the language changes', () => {
    seedSummaryState();
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const before = [...element.querySelectorAll('.summary-kpis div')];

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    fixture.detectChanges();

    expect(element.textContent).toContain('最近答錯');
    expect([...element.querySelectorAll('.summary-kpis div')]).toEqual(before);
    expect(before.every((row) => row.isConnected)).toBe(true);
  });

  it('starts a cluster retry with only current wrong answers in that source area', () => {
    seedSummaryState();
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);
    const router = TestBed.inject(Router);
    const navigateByUrl = vi
      .spyOn(router, 'navigateByUrl')
      .mockResolvedValue(true);
    fixture.detectChanges();

    buttonInRow(
      fixture.nativeElement,
      '.weak-area-row',
      'security.pdf',
      'Retry 1 question',
    )?.click();
    TestBed.tick();

    expect(apiClient.createPracticeSession).toHaveBeenCalledWith(
      project.id,
      {
        mode: 'review_retry',
        wrong_attempt_ids: [wrongAnswer.attempt_id],
        question_count: 1,
      },
      { signal: expect.any(AbortSignal) },
    );
    expect(navigateByUrl).toHaveBeenCalledWith('/practice');
  });

  it('cites a repeated recording miss by its time range and keeps the weak areas by page', () => {
    const recording: SourceRead = {
      ...source,
      id: 'recording-1',
      filename: 'lecture.m4a',
      source_kind: 'recording',
    };
    const timeRange = { citation_start_ms: 192_000, citation_end_ms: 220_000 };
    const recorded: WrongAnswerRead = {
      ...wrongAnswer,
      attempt_id: 'attempt-recorded',
      question_id: 'question-recorded',
      source_id: recording.id,
      citation_page: null,
      ...timeRange,
    };
    // Another segment of the same recording: still the same weak area.
    const laterRecorded: WrongAnswerRead = {
      ...recorded,
      attempt_id: 'attempt-later',
      question_id: 'question-later',
      citation_start_ms: 300_000,
      citation_end_ms: 330_000,
    };
    seedSummaryState();
    TestBed.inject(SourceImportStore).sources.set([source, recording]);
    const review = TestBed.inject(WrongAnswerRetryStore);
    review.wrongAnswers.set([recorded, laterRecorded]);
    review.summary.set({
      ...summary,
      repeated_misses: [
        {
          question_id: recorded.question_id,
          question: recorded.question,
          source_id: recording.id,
          citation_page: null,
          source_excerpt: recorded.source_excerpt,
          miss_count: 2,
          last_wrong_at: recorded.created_at,
          ...timeRange,
        },
      ],
      clusters: [
        {
          source_id: recording.id,
          citation_page: null,
          current_wrong_count: 2,
          cleared_count: 0,
          last_wrong_at: recorded.created_at,
        },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(rowByText(element, '.repeated-row', recorded.question)?.textContent).toContain(
      'lecture.m4a - 3:12 – 3:40 -',
    );
    const area = rowByText(element, '.weak-area-row', 'lecture.m4a');
    expect(area?.querySelector('strong')?.textContent?.trim()).toBe('Page n/a');

    buttonByText(area, 'Retry 2 questions')?.click();
    TestBed.tick();

    expect(apiClient.createPracticeSession).toHaveBeenCalledWith(
      project.id,
      {
        mode: 'review_retry',
        wrong_attempt_ids: [recorded.attempt_id, laterRecorded.attempt_id],
        question_count: 2,
      },
      { signal: expect.any(AbortSignal) },
    );
  });

  it('does not offer retry for cleared-only repeated misses', () => {
    seedSummaryState();
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);

    fixture.detectChanges();

    const clearedMissRow = rowByText(
      fixture.nativeElement,
      '.repeated-row',
      'Which cleared item should stay visible?',
    );
    expect(clearedMissRow).not.toBeNull();
    expect(clearedMissRow?.textContent).toContain('Cleared');
    expect(buttonByText(clearedMissRow, 'Cleared')?.disabled).toBe(true);
  });

  it('renders repeated answer-pattern samples with identical question text', () => {
    seedSummaryState();
    const review = TestBed.inject(WrongAnswerRetryStore);
    review.wrongAnswers.set([
      wrongAnswer,
      {
        ...wrongAnswer,
        attempt_id: 'attempt-duplicate',
        question_id: 'question-duplicate',
      },
    ]);
    review.summary.set({
      ...summary,
      current_wrong_count: 2,
      clusters: [],
      repeated_misses: [],
    });
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);

    fixture.detectChanges();

    const samples = fixture.nativeElement.querySelectorAll(
      '.answer-pattern-row li',
    );
    expect(samples.length).toBe(2);
    expect(fixture.nativeElement.textContent).toContain(
      'Which control applies?',
    );
  });

  it('disables refresh and retry actions while review or session work is running', () => {
    seedSummaryState();
    const operations = TestBed.inject(OperationStore);
    const fixture = TestBed.createComponent(WrongAnswerSummaryComponent);

    operations.busy.set('session');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(refreshButton(element)?.disabled).toBe(true);

    operations.busy.set('review');
    fixture.detectChanges();

    const weakAreaRetry = buttonInRow(
      element,
      '.weak-area-row',
      'security.pdf',
      'Retry 1 question',
    );
    expect(weakAreaRetry?.disabled).toBe(true);
  });

  function seedSummaryState(): void {
    const projects = TestBed.inject(ProjectStore);
    const sourceImport = TestBed.inject(SourceImportStore);
    const review = TestBed.inject(WrongAnswerRetryStore);
    projects.projects.set([project]);
    projects.select(project.id);
    sourceImport.sources.set([source]);
    review.wrongAnswers.set([wrongAnswer, fallbackSourceWrongAnswer]);
    review.summary.set(summary);
  }

  function metricValue(root: ParentNode, label: string): string | null {
    const metric = Array.from(root.querySelectorAll('.summary-kpis div')).find(
      (item) => item.querySelector('dt')?.textContent?.trim() === label,
    );
    return metric?.querySelector('dd')?.textContent?.trim() ?? null;
  }

  function rowByText(
    root: ParentNode | null,
    selector: string,
    text: string,
  ): HTMLElement | null {
    if (root === null) {
      return null;
    }
    return (
      Array.from(root.querySelectorAll<HTMLElement>(selector)).find((row) =>
        row.textContent?.includes(text),
      ) ?? null
    );
  }

  function buttonInRow(
    root: ParentNode,
    selector: string,
    rowText: string,
    buttonText: string,
  ): HTMLButtonElement | null {
    return buttonByText(rowByText(root, selector, rowText), buttonText);
  }

  function refreshButton(element: HTMLElement): HTMLButtonElement | null {
    return buttonByText(element, 'Refresh');
  }

  function buttonByText(
    root: ParentNode | null,
    text: string,
  ): HTMLButtonElement | null {
    if (root === null) {
      return null;
    }
    return (
      Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
        (button) => button.textContent?.includes(text),
      ) ?? null
    );
  }
});
