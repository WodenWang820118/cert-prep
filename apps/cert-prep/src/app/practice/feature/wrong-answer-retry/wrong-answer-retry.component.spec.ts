import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API } from '../../../core/data';
import type {
  SourceRead,
  PracticeSessionRead,
  ProjectRead,
  QuestionRead,
  WrongAnswerExplanationRead,
  WrongAnswerRead,
} from '../../../core/domain';
import { OperationStore } from '../../../core/data';
import { QuestionsStore } from '../../../authoring/data';
import { editableAppQuestion } from '../../../core/testing';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import { WrongAnswerRetryStore } from '../../data';
import { provideCertPrepHttpResourceClientFake } from '../../../core/testing';
import { WrongAnswerRetryComponent } from './wrong-answer-retry.component';

describe('WrongAnswerRetryComponent', () => {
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
  const source: SourceRead = {
    id: wrongAnswer.source_id ?? 'source-1',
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
  const explanation: WrongAnswerExplanationRead = {
    attempt_id: wrongAnswer.attempt_id,
    clue: 'Which control',
    why_correct: 'The citation supports A.',
    check_next_time: 'Look for the control first.',
    provider: 'ollama',
    model: 'qwen3.5:4b',
  };
  let apiClient: {
    createPracticeSession: ReturnType<typeof vi.fn>;
    getPracticeSession: ReturnType<typeof vi.fn>;
    explainWrongAnswer: ReturnType<typeof vi.fn>;
    listWrongAnswers: ReturnType<typeof vi.fn>;
    summarizeWrongAnswers: ReturnType<typeof vi.fn>;
    updateQuestion: ReturnType<typeof vi.fn>;
    regradePracticeQuestion: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    apiClient = {
      createPracticeSession: vi.fn().mockReturnValue(of(reviewSession)),
      getPracticeSession: vi.fn().mockReturnValue(of(reviewSession)),
      explainWrongAnswer: vi
        .fn()
        .mockReturnValue(throwError(() => new Error('AI provider unavailable'))),
      listWrongAnswers: vi.fn().mockReturnValue(of({ items: [wrongAnswer] })),
      summarizeWrongAnswers: vi.fn().mockReturnValue(of(summary)),
      updateQuestion: vi.fn().mockReturnValue(of(editableAppQuestion)),
      regradePracticeQuestion: vi.fn().mockReturnValue(
        of({
          question_id: wrongAnswer.question_id,
          regraded_attempts: 0,
          latest_attempt_wrong: true,
        }),
      ),
    };
    TestBed.configureTestingModule({
      imports: [WrongAnswerRetryComponent],
      providers: [
        provideRouter([]),
        { provide: CERT_PREP_API, useValue: apiClient },
        provideCertPrepHttpResourceClientFake(apiClient),
      ],
    });
  });

  it('renders the empty review state', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);

    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Wrong-answer retry');
    expect(fixture.nativeElement.textContent).toContain(
      'Wrong answers will appear here after a practice attempt needs review.',
    );
  });

  it('renders e2e-visible wrong-answer details and disabled refresh state', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    const projects = TestBed.inject(ProjectStore);
    const sourceImport = TestBed.inject(SourceImportStore);
    const review = TestBed.inject(WrongAnswerRetryStore);
    projects.projects.set([project]);
    projects.selectedProjectId.set(null);
    sourceImport.sources.set([source]);
    review.wrongAnswers.set([wrongAnswer]);

    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const refresh = refreshButton(element);
    expect(element.textContent).toContain('1 recorded');
    expect(element.textContent).toContain('Page 3');
    expect(element.textContent).toContain('security.pdf');
    expect(
      element.querySelector('[aria-label="Your answer"] p')?.textContent,
    ).toContain('B');
    expect(
      element.querySelector('[aria-label="Correct answer"] p')?.textContent,
    ).toContain('A');
    expect(element.textContent).toContain('The citation supports A.');
    expect(element.textContent).toContain('Relevant source excerpt.');
    expect(element.textContent).toContain(
      'Answer a question correctly after 1, 3 and 7 days, and it leaves this page.',
    );
    expect(element.textContent).toContain('Retry');
    expect(element.textContent).toContain('Discuss mistake with AI');
    expect(refresh?.disabled).toBe(true);
  });

  it('cites a recording question by its time range and an unplaced question as before', () => {
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([
      {
        ...wrongAnswer,
        citation_page: null,
        citation_start_ms: 192_000,
        citation_end_ms: 220_000,
      },
      {
        ...wrongAnswer,
        attempt_id: 'attempt-unplaced',
        question_id: 'question-unplaced',
        citation_page: null,
      },
    ]);
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);

    fixture.detectChanges();

    const chips = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '.wrong-answer-card [data-slot="badge"]:first-child',
      ),
      (chip) => chip.textContent?.trim(),
    );
    expect(chips).toEqual(['3:12 – 3:40', 'Page n/a']);
  });

  it.each([
    [['1. First', '2. Second'], 'Second', 'First'],
    [['1. First', 'Second'], 'Second', '1. First'],
    [[], '2. Second', '1. First'],
  ] as const)('formats answers only when the complete question has sequential ordinals (%j)', (choices, selected, correct) => {
    TestBed.inject(QuestionsStore).questions.set([
      { ...editableAppQuestion, id: wrongAnswer.question_id, choices: [...choices] },
    ]);
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([{
      ...wrongAnswer, selected_answer: choices[1] ?? '2. Second', correct_answer: '1. First',
    }]);
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[aria-label="Your answer"] p')?.textContent?.trim()).toBe(selected);
    expect(root.querySelector('[aria-label="Correct answer"] p')?.textContent?.trim()).toBe(correct);
  });

  it('renders compact weak-area summary metrics', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    const review = TestBed.inject(WrongAnswerRetryStore);
    review.summary.set(summary);

    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(summaryMetric(element, 'Current')).toBe('1');
    expect(summaryMetric(element, 'Cleared')).toBe('2');
    expect(summaryMetric(element, 'Repeated')).toBe('1');
    expect(summaryMetric(element, 'Last wrong')).toBe('2026-06-23');
    expect(summaryMetric(element, 'Weak areas')).toBe('1');
  });

  it('enables refresh when a project is selected and review is not busy', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();

    fixture.detectChanges();

    expect(refreshButton(fixture.nativeElement as HTMLElement)?.disabled).toBe(
      false,
    );
  });

  it('disables review actions while review or session work is running', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([wrongAnswer]);
    const operations = TestBed.inject(OperationStore);

    operations.busy.set('session');
    fixture.detectChanges();

    let element = fixture.nativeElement as HTMLElement;
    expect(refreshButton(element)?.disabled).toBe(true);
    expect(buttonByText(element, 'Start wrong-answer retry')?.disabled).toBe(true);
    expect(buttonByText(element, 'Retry')?.disabled).toBe(true);

    operations.busy.set('review');
    fixture.detectChanges();

    element = fixture.nativeElement as HTMLElement;
    expect(refreshButton(element)?.disabled).toBe(true);
    expect(buttonByText(element, 'Start wrong-answer retry')?.disabled).toBe(true);
    expect(buttonByText(element, 'Retry')?.disabled).toBe(true);
  });

  it('starts a retry for all current wrong answers', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([wrongAnswer]);
    const router = TestBed.inject(Router);
    const navigateByUrl = vi
      .spyOn(router, 'navigateByUrl')
      .mockResolvedValue(true);
    fixture.detectChanges();

    buttonByText(fixture.nativeElement, 'Start wrong-answer retry')?.click();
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

  it('starts a retry session for one wrong answer card', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([wrongAnswer]);
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    fixture.detectChanges();

    buttonByText(fixture.nativeElement, 'Retry')?.click();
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
  });

  it('says why the AI gives no explanation, and shows none in its place', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([wrongAnswer]);
    fixture.detectChanges();

    clickAiButton(fixture.nativeElement as HTMLElement);
    TestBed.tick();
    fixture.detectChanges();

    const alert = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('AI provider unavailable');
    expect(fixture.nativeElement.querySelector('.ai-explanation')).toBeNull();
  });

  it('shows the parts of an AI explanation, and no clue without one', () => {
    apiClient.explainWrongAnswer.mockReturnValue(of(explanation));
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([wrongAnswer]);
    fixture.detectChanges();
    const shown = (): string[] => {
      clickAiButton(fixture.nativeElement as HTMLElement);
      TestBed.tick();
      fixture.detectChanges();
      return [
        ...fixture.nativeElement.querySelectorAll('.ai-explanation > *'),
      ].map((part: Element) => part.textContent?.trim() ?? '');
    };

    expect(shown()).toEqual([
      'AI explanation',
      'Look at these words of the question: “Which control”',
      'The citation supports A.',
      'Next time: Look for the control first.',
    ]);

    apiClient.explainWrongAnswer.mockReturnValue(
      of({ ...explanation, clue: null }),
    );
    expect(shown()).toEqual([
      'AI explanation',
      'The citation supports A.',
      'Next time: Look for the control first.',
    ]);
  });

  it.each([
    ['dictionary', true],
    ['learner', true],
    ['model', false],
    [null, false],
  ])('offers an AI explanation for words from %s: %s', (origin, offered) => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([
      { ...wrongAnswer, rationale_origin: origin },
    ]);
    fixture.detectChanges();

    const button = buttonByText(
      fixture.nativeElement,
      'Discuss mistake with AI',
    );
    expect(button !== null).toBe(offered);
  });

  it('shows the source, then the explanation, folded when the model wrote it', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([
      { ...wrongAnswer, rationale_origin: 'model' },
      { ...wrongAnswer, attempt_id: 'attempt-2', question_id: 'question-2' },
      {
        ...wrongAnswer,
        attempt_id: 'attempt-3',
        question_id: 'question-3',
        rationale: null,
        rationale_origin: null,
      },
    ]);
    fixture.detectChanges();
    const cards = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('article'),
    );
    const labels = (card: HTMLElement) =>
      Array.from(card.querySelectorAll('section[aria-label]')).map((section) =>
        section.getAttribute('aria-label'),
      );
    const written = ['Source excerpt', 'Rationale', 'Discuss mistake with AI'];
    expect(cards.map((card) => labels(card).slice(2))).toEqual([
      written,
      written,
      ['Source excerpt', 'Discuss mistake with AI'],
    ]);
    expect(
      cards.map((card) =>
        card.querySelector('button[aria-expanded]')?.textContent?.trim(),
      ),
    ).toEqual(['Explanation written by AI', undefined, undefined]);
    expect(
      cards[1].querySelector('section[aria-label="Rationale"]')?.textContent,
    ).toContain('The citation supports A.');
  });

  it('marks an AI-inferred correct answer and offers to replace the key', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([
      { ...wrongAnswer, answer_key_source: 'ai_inferred' },
    ]);
    fixture.detectChanges();

    const correct = fixture.nativeElement.querySelector(
      '[aria-label="Correct answer"]',
    ) as HTMLElement;
    const badge = correct.querySelector('[data-testid="ai-inferred-answer"]');
    expect(badge?.textContent?.trim()).toBe('System-inferred answer');
    expect(badge?.getAttribute('aria-description')).toBe(
      'The answer was inferred automatically, by the local AI model or a dictionary rule, and has not been confirmed. Check it against the source.',
    );
    expect(buttonByText(fixture.nativeElement, 'Answer key is wrong')).not.toBeNull();
  });

  it('hides the inferred-key marker and correction for a confirmed key', () => {
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([
      { ...wrongAnswer, answer_key_source: 'manual' },
    ]);
    fixture.detectChanges();

    expect(
      fixture.nativeElement.querySelector('[data-testid="ai-inferred-answer"]'),
    ).toBeNull();
    expect(buttonByText(fixture.nativeElement, 'Answer key is wrong')).toBeNull();
  });

  it('saves the original choice, regrades, reloads, and reports the result', () => {
    const updated = new Subject<QuestionRead>();
    apiClient.updateQuestion.mockReturnValue(updated.asObservable());
    apiClient.regradePracticeQuestion.mockReturnValue(
      of({
        question_id: wrongAnswer.question_id,
        regraded_attempts: 2,
        latest_attempt_wrong: false,
      }),
    );
    apiClient.listWrongAnswers.mockReturnValue(of({ items: [] }));
    apiClient.summarizeWrongAnswers.mockReturnValue(
      of({ ...summary, current_wrong_count: 0 }),
    );
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(QuestionsStore).questions.set([
      {
        ...editableAppQuestion,
        id: wrongAnswer.question_id,
        choices: ['1. First', '2. Second'],
        answer: '1. First',
      },
    ]);
    const review = TestBed.inject(WrongAnswerRetryStore);
    review.wrongAnswers.set([
      {
        ...wrongAnswer,
        answer_key_source: 'ai_inferred',
        selected_answer: '1. First',
        correct_answer: '1. First',
      },
    ]);
    fixture.detectChanges();

    buttonByText(fixture.nativeElement, 'Answer key is wrong')?.click();
    fixture.detectChanges();
    const radio = Array.from(
      fixture.nativeElement.querySelectorAll('input[type="radio"]'),
    ).find((input) => (input as HTMLInputElement).value === '2. Second') as
      | HTMLInputElement
      | undefined;
    expect(radio?.closest('label')?.textContent).toContain('Second');
    expect(radio?.closest('label')?.textContent).not.toContain('2. Second');
    radio?.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    buttonByText(fixture.nativeElement, 'Save correct answer')?.click();
    fixture.detectChanges();

    expect(buttonByText(fixture.nativeElement, 'Save correct answer')?.disabled).toBe(true);
    expect(buttonByText(fixture.nativeElement, 'Cancel')?.disabled).toBe(true);
    expect(buttonByText(fixture.nativeElement, 'Retry')?.disabled).toBe(true);
    expect(buttonByText(fixture.nativeElement, 'Discuss mistake with AI')?.disabled).toBe(true);
    expect(apiClient.regradePracticeQuestion).not.toHaveBeenCalled();

    TestBed.tick();
    updated.next({
      ...editableAppQuestion,
      id: wrongAnswer.question_id,
      answer: '2. Second',
      answer_key_source: 'manual',
    });
    updated.complete();
    TestBed.tick();
    TestBed.flushEffects();
    TestBed.tick();
    fixture.detectChanges();

    expect(apiClient.updateQuestion).toHaveBeenCalledWith(
      project.id,
      wrongAnswer.question_id,
      { answer: '2. Second', answer_key_source: 'manual', rationale: '' },
      { signal: expect.any(AbortSignal) },
    );
    expect(apiClient.regradePracticeQuestion).toHaveBeenCalledWith(
      project.id,
      wrongAnswer.question_id,
      { signal: expect.any(AbortSignal) },
    );
    expect(apiClient.updateQuestion.mock.invocationCallOrder[0]).toBeLessThan(
      apiClient.regradePracticeQuestion.mock.invocationCallOrder[0],
    );
    expect(apiClient.listWrongAnswers).toHaveBeenCalledWith(project.id);
    expect(apiClient.summarizeWrongAnswers).toHaveBeenCalledWith(project.id);
    expect(review.wrongAnswers()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain(
      'Answer key corrected. 2 attempt(s) regraded.',
    );
    expect(fixture.nativeElement.textContent).not.toContain(wrongAnswer.question);
  });

  it('shows the API error and does not regrade when the key update fails', () => {
    apiClient.updateQuestion.mockReturnValue(
      throwError(() => ({ error: { message: 'Question update failed' } })),
    );
    const fixture = TestBed.createComponent(WrongAnswerRetryComponent);
    selectProject();
    TestBed.inject(QuestionsStore).questions.set([
      {
        ...editableAppQuestion,
        id: wrongAnswer.question_id,
        choices: ['1. First', '2. Second'],
      },
    ]);
    TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set([
      { ...wrongAnswer, answer_key_source: 'ai_inferred' },
    ]);
    fixture.detectChanges();

    buttonByText(fixture.nativeElement, 'Answer key is wrong')?.click();
    fixture.detectChanges();
    const radio = fixture.nativeElement.querySelector(
      'input[type="radio"]',
    ) as HTMLInputElement;
    radio.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    buttonByText(fixture.nativeElement, 'Save correct answer')?.click();
    TestBed.tick();
    fixture.detectChanges();

    expect(apiClient.updateQuestion).toHaveBeenCalledWith(
      project.id,
      wrongAnswer.question_id,
      { answer: '1. First', answer_key_source: 'manual', rationale: '' },
      { signal: expect.any(AbortSignal) },
    );
    expect(apiClient.regradePracticeQuestion).not.toHaveBeenCalled();
    expect(apiClient.listWrongAnswers).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Question update failed');
    expect(fixture.nativeElement.textContent).not.toContain('Answer key corrected');
    expect(buttonByText(fixture.nativeElement, 'Save correct answer')).not.toBeNull();
  });

  function selectProject(): void {
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([project]);
    projects.select(project.id);
  }

  function clickAiButton(element: HTMLElement): void {
    buttonByText(element, 'Discuss mistake with AI')?.click();
  }

  function refreshButton(element: HTMLElement): HTMLButtonElement | null {
    return buttonByText(element, 'Refresh');
  }

  function summaryMetric(root: ParentNode, label: string): string | null {
    const metric = Array.from(
      root.querySelectorAll('.review-summary div'),
    ).find((item) => item.querySelector('dt')?.textContent?.trim() === label);
    return metric?.querySelector('dd')?.textContent?.trim() ?? null;
  }

  function buttonByText(
    root: ParentNode,
    text: string,
  ): HTMLButtonElement | null {
    return (
      Array.from(root.querySelectorAll('button')).find((button) =>
        button.textContent?.includes(text),
      ) ?? null
    );
  }
});
