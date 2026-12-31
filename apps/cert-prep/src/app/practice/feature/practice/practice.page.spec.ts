import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../../core/data';
import type { PracticeAttemptRead } from '../../../core/domain';
import {
  appProject,
  appSource,
  buttonByText,
  editableAppQuestion,
  provideCertPrepHttpResourceClientFake,
} from '../../../core/testing';
import { ProjectStore } from '../../../projects/data';
import {
  RunningPracticeStore,
  UnfinishedPracticeStore,
  WrongAnswersStore,
} from '../../data';
import {
  mistake,
  practiceAttempt,
  practiceQuestion,
  practiceSession,
} from '../../testing/practice.fixtures';
import { PracticePage } from './practice.page';

describe('PracticePage', () => {
  const session = practiceSession(
    [practiceQuestion('one'), practiceQuestion('two')],
    { project_id: appProject.id },
  );
  const api = {
    listSourceQuestionJobs: () => of({ items: [] }),
    listQuestions: vi.fn((): Observable<unknown> => of({ items: [] })),
    listSources: vi.fn((): Observable<unknown> => of({ items: [] })),
    listWrongAnswers: vi.fn((): Observable<unknown> => of({ items: [] })),
    createPracticeSession: vi.fn((): Observable<unknown> => of(session)),
    abandonPracticeSession: vi.fn((): Observable<unknown> => of(session)),
    getPracticeSession: vi.fn((): Observable<unknown> => of(session)),
    recordPracticeAttempt: vi.fn(
      (
        _project: string,
        _session: string,
        sent: { question_id: string; selected_answer: string },
      ): Observable<PracticeAttemptRead> =>
        of(practiceAttempt(sent.question_id, sent.selected_answer)),
    ),
  };
  let page: HTMLElement;
  let running: RunningPracticeStore;

  beforeEach(() => {
    vi.clearAllMocks();
    api.listQuestions.mockReturnValue(of({ items: [] }));
    api.listSources.mockReturnValue(of({ items: [appSource] }));
    api.listWrongAnswers.mockReturnValue(of({ items: [] }));
    TestBed.configureTestingModule({
      imports: [PracticePage],
      providers: [
        provideRouter([]),
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject]);
    projects.select(appProject.id);
    running = TestBed.inject(RunningPracticeStore);
  });

  function render() {
    const fixture = TestBed.createComponent(PracticePage);
    fixture.autoDetectChanges();
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    return fixture;
  }

  function withQuestions(): void {
    const question = { ...editableAppQuestion, source_id: appSource.id };
    api.listQuestions.mockReturnValue(
      of({ items: [question, { ...question, id: 'question-2', source_id: null }] }),
    );
  }

  /** The app asks for them when a project is chosen. */
  function loadMistakes(): void {
    TestBed.inject(WrongAnswersStore).load(appProject.id);
  }

  function offerUnfinished(): UnfinishedPracticeStore {
    const unfinished = TestBed.inject(UnfinishedPracticeStore);
    unfinished.summary.set({
      id: session.id,
      project_id: appProject.id,
      mode: 'random_draw',
      source_id: null,
      status: 'active',
      created_at: session.created_at,
    });
    return unfinished;
  }

  const heading = () => page.querySelector('h1')?.textContent?.trim();
  const button = (text: string) => buttonByText(page, text) ?? null;
  const scope = (value: string) =>
    page.querySelector<HTMLInputElement>(
      `input[name="practiceScope"][value="${value}"]`,
    );
  /** The text that `aria-describedby` points to. */
  const described = (control: Element | null) =>
    document
      .getElementById(control?.getAttribute('aria-describedby') ?? '')
      ?.textContent?.trim();
  const shows = (text: string) =>
    vi.waitFor(() => expect(page.textContent).toContain(text));
  const press = (key: string, init: KeyboardEventInit = {}) =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    );

  it('leads to the sources while there is no question', async () => {
    loadMistakes();
    render();
    expect(heading()).toBe('What will you practise today?');
    await shows('There are no questions yet. Add a source to get some.');
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/sources');
    expect(button('Start practice')).toBeNull();
  });

  it('does not take questions that could not be loaded for none', async () => {
    api.listQuestions.mockReturnValue(throwError(() => new Error('refused')));
    render();
    await vi.waitFor(() =>
      expect(TestBed.inject(OperationStore).error()).toBe(
        'Practice data could not be loaded. Try refreshing the project.',
      ),
    );
    expect(page.textContent).not.toContain('There are no questions yet');
  });

  it('offers what has questions and says why the rest cannot be chosen', async () => {
    withQuestions();
    loadMistakes();
    render();
    await vi.waitFor(() => expect(scope('random_draw')?.checked).toBe(true));
    expect(scope('review_retry')?.disabled).toBe(true);
    await vi.waitFor(() =>
      expect(described(scope('review_retry'))).toBe(
        'There are no mistakes to practise.',
      ),
    );
    const size = page.querySelector<HTMLInputElement>('input[type="number"]');
    expect([size?.value, size?.max]).toEqual(['2', '2']);
    expect(described(button('Start practice'))).toBe('2 questions this time');

    scope('full_source')?.click();
    await vi.waitFor(() =>
      expect(page.querySelector('select')?.selectedOptions[0]?.text.trim()).toBe(
        `${appSource.filename} (1 question)`,
      ),
    );
    expect(page.querySelector('input[type="number"]')).toBeNull();
    expect(described(button('Start practice'))).toBe('1 question this time');
    button('Start practice')?.click();
    await vi.waitFor(() =>
      expect(api.createPracticeSession).toHaveBeenCalledWith(
        appProject.id,
        { mode: 'full_source', source_id: appSource.id, question_count: 1 },
        expect.anything(),
      ),
    );
  });

  it('says one thing in place of the choices while none has questions', async () => {
    api.listWrongAnswers.mockReturnValue(
      of({
        items: [
          mistake('1', { is_due: false, next_review_on: '2027-01-05' }),
          mistake('2', { is_due: false, next_review_on: '2027-01-02' }),
        ],
      }),
    );
    loadMistakes();
    render();

    await shows(
      'There are no questions to practise, and no mistakes are due before Jan 2. Add a source to get questions.',
    );
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/sources');
    expect(page.querySelector('form')).toBeNull();
    expect(page.querySelector('input, select')).toBeNull();
  });

  it('says nothing about mistakes while they load', async () => {
    const answer = new Subject<unknown>();
    api.listWrongAnswers.mockReturnValue(answer);
    loadMistakes();
    render();
    await vi.waitFor(() =>
      expect(TestBed.inject(WrongAnswersStore).loading()).toBe(true),
    );
    expect(page.querySelector('form, p, a')).toBeNull();

    answer.next({ items: [] });
    answer.complete();
    await shows('There are no questions yet. Add a source to get some.');
  });

  it.each([
    ['the choice they offer', [mistake('1')], () => scope('review_retry')],
    ['the page without any choice', [], () => page.querySelector('h1')],
  ])('says that the mistakes could not be loaded; loading them again leads to %s', async (_, items, target) => {
    api.listWrongAnswers.mockReturnValue(throwError(() => new Error('refused')));
    loadMistakes();
    render();
    await shows('The mistakes could not be loaded.');
    expect(page.textContent).not.toContain('There are no');
    expect(page.querySelector('form, a')).toBeNull();

    for (const load of ['fails', 'succeeds']) {
      const answer = new Subject<unknown>();
      api.listWrongAnswers.mockReturnValue(answer);
      button('Load again')?.focus();
      button('Load again')?.click();
      await vi.waitFor(() => expect(button('Load again')?.disabled).toBe(true));
      // A browser takes the focus from a disabled button; jsdom does not.
      page.querySelector('h1')?.focus();
      page.querySelector('h1')?.blur();
      if (load === 'fails') {
        answer.error(new Error('refused'));
        await vi.waitFor(() =>
          expect(document.activeElement).toBe(button('Load again')),
        );
      } else {
        answer.next({ items });
        answer.complete();
      }
    }
    await vi.waitFor(() => {
      expect(target()).not.toBeNull();
      expect(document.activeElement).toBe(target());
    });
    expect(page.textContent).not.toContain('could not be loaded');
  });

  it('reviews the mistakes that are due today, as the page of the mistakes does', async () => {
    withQuestions();
    const store = TestBed.inject(WrongAnswersStore);
    store.wrongAnswers.set([mistake('later', { is_due: false })]);
    render();
    await vi.waitFor(() => expect(scope('random_draw')?.checked).toBe(true));
    expect(scope('review_retry')?.disabled).toBe(true);
    expect(described(scope('review_retry'))).toBe('No mistakes are due today.');

    store.wrongAnswers.update((mistakes) => [
      ...mistakes,
      mistake('1'),
      mistake('2'),
    ]);
    await vi.waitFor(() => expect(scope('review_retry')?.disabled).toBe(false));
    scope('review_retry')?.click();
    await vi.waitFor(() =>
      expect(described(button('Start practice'))).toBe('2 questions this time'),
    );
    button('Start practice')?.click();
    await vi.waitFor(() =>
      expect(api.createPracticeSession).toHaveBeenCalledWith(
        appProject.id,
        {
          mode: 'review_retry',
          wrong_attempt_ids: ['attempt-1', 'attempt-2'],
          question_count: 2,
        },
        expect.anything(),
      ),
    );
  });

  it('asks again what is due when it is opened on another day', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29) });
    try {
      TestBed.inject(WrongAnswersStore).load(appProject.id);
      render();
      TestBed.tick();
      expect(api.listWrongAnswers).toHaveBeenCalledTimes(1);

      vi.setSystemTime(new Date(2026, 11, 30));
      render();
      TestBed.tick();
      expect(api.listWrongAnswers).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the number of questions within what there is', async () => {
    withQuestions();
    render();
    await vi.waitFor(() => expect(scope('random_draw')?.checked).toBe(true));
    const size = page.querySelector<HTMLInputElement>('input[type="number"]');
    if (size === null) throw new Error('Expected the number of questions.');
    for (const [typed, kept] of [['1', '1'], ['99', '2'], ['', '1'], ['0', '1']]) {
      size.value = typed;
      size.dispatchEvent(new Event('change'));
      expect(size.value).toBe(kept);
    }
  });

  it('follows the number while it is typed, and leaves the field alone', async () => {
    withQuestions();
    const fixture = render();
    await vi.waitFor(() => expect(scope('random_draw')?.checked).toBe(true));
    const size = page.querySelector<HTMLInputElement>('input[type="number"]');
    if (size === null) throw new Error('Expected the number of questions.');
    const start = () => button('Start practice');
    expect(described(start())).toBe('2 questions this time');

    for (const [typed, said] of [
      ['1', '1 question this time'],
      ['', null],
      ['02', '2 questions this time'],
      ['0', null],
      ['-1', null],
      ['1.5', null],
      ['12', null],
    ] as const) {
      size.value = typed;
      size.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(size.value).toBe(typed);
      if (said === null) {
        expect(page.textContent, typed).not.toContain('this time');
        expect(start()?.hasAttribute('aria-describedby'), typed).toBe(false);
      } else {
        expect(described(start()), typed).toBe(said);
      }
    }

    size.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(size.value).toBe('2');
    expect(described(start())).toBe('2 questions this time');
  });

  it('starts nothing until the unfinished practice is continued or given up', async () => {
    withQuestions();
    render();
    offerUnfinished();
    await shows('You stopped at question 1 of 2');
    await shows(
      'Continue or abandon your unfinished practice before starting another.',
    );
    expect(button('Start practice')?.disabled).toBe(true);

    button('Abandon')?.click();
    await shows(
      'You cannot continue it afterwards. The answers you gave are kept.',
    );
    expect(document.activeElement).toBe(button('Keep it'));
    button('Keep it')?.click();
    await vi.waitFor(() => expect(button('Continue practice')).not.toBeNull());
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(button('Abandon')),
    );
    button('Continue practice')?.click();
    await vi.waitFor(() => expect(heading()).toBe('Question one'));
  });

  it('brings the focus to the choices once a practice is given up', async () => {
    withQuestions();
    render();
    const unfinished = offerUnfinished();
    await shows('You stopped at question 1 of 2');
    button('Abandon')?.click();
    await shows('You cannot continue it afterwards.');
    vi.spyOn(unfinished, 'confirmAbandon').mockImplementation(() =>
      unfinished.reset(),
    );
    button('Abandon practice')?.focus();
    button('Abandon practice')?.click();
    await vi.waitFor(() => expect(document.activeElement).toBe(scope('random_draw')));
  });

  it('gives up a running practice in two steps, back to the choices', async () => {
    withQuestions();
    render();
    running.open(session);
    await vi.waitFor(() => expect(heading()).toBe('Question one'));

    button('Abandon')?.click();
    await shows('You cannot continue it afterwards.');
    expect(document.activeElement).toBe(button('Keep it'));
    button('Keep it')?.click();
    await vi.waitFor(() => {
      expect(button('Abandon')).not.toBeNull();
      expect(document.activeElement).toBe(button('Abandon'));
    });
    expect(heading()).toBe('Question one');
    expect(api.abandonPracticeSession).not.toHaveBeenCalled();

    button('Abandon')?.click();
    await shows('You cannot continue it afterwards.');
    button('Abandon practice')?.focus();
    button('Abandon practice')?.click();
    await vi.waitFor(() => {
      expect(scope('random_draw')).not.toBeNull();
      expect(document.activeElement).toBe(scope('random_draw'));
    });
    expect(heading()).toBe('What will you practise today?');
    expect(api.abandonPracticeSession).toHaveBeenCalledWith(
      appProject.id,
      session.id,
      expect.anything(),
    );
    expect(button('Start practice')?.disabled).toBe(false);
  });

  it('keeps the practice and its question when it could not be given up', async () => {
    const answer = new Subject<unknown>();
    api.abandonPracticeSession.mockReturnValueOnce(answer);
    render();
    running.open(session);
    running.selectAnswer('B');
    await vi.waitFor(() => expect(button('Abandon')).not.toBeNull());
    button('Abandon')?.click();
    await shows('You cannot continue it afterwards.');
    button('Abandon practice')?.click();
    // On its way: neither a change of mind nor an answer could be kept.
    await vi.waitFor(() => expect(button('Keep it')?.disabled).toBe(true));
    expect(button('Abandon practice')?.disabled).toBe(true);
    expect(button('Submit answer')?.disabled).toBe(true);
    // A browser takes the focus from a disabled button; jsdom does not.
    page.querySelector('h1')?.focus();
    page.querySelector('h1')?.blur();
    press('Enter');
    expect(api.recordPracticeAttempt).not.toHaveBeenCalled();

    answer.error(new Error('offline'));
    await vi.waitFor(() => {
      expect(button('Abandon practice')).not.toBeNull();
      expect(document.activeElement).toBe(button('Abandon practice'));
    });
    expect(TestBed.inject(OperationStore).error()).not.toBeNull();
    expect(heading()).toBe('Question one');
    expect(button('Submit answer')?.disabled).toBe(false);
  });

  it('waits for an answer on its way before the practice can be given up', async () => {
    const answer = new Subject<PracticeAttemptRead>();
    api.recordPracticeAttempt.mockReturnValueOnce(answer);
    render();
    running.open(session);
    running.selectAnswer('A');
    await vi.waitFor(() =>
      expect(button('Submit answer')?.disabled).toBe(false),
    );
    button('Submit answer')?.click();
    button('Abandon')?.click();
    await shows('You cannot continue it afterwards.');
    expect(button('Abandon practice')?.disabled).toBe(true);

    answer.next(practiceAttempt('one', 'A'));
    await vi.waitFor(() =>
      expect(button('Abandon practice')?.disabled).toBe(false),
    );
    await vi.waitFor(() => expect(button('Next question')).not.toBeNull());
    // The question that was asked keeps the focus.
    expect(document.activeElement).toBe(button('Keep it'));
  });

  it('offers no way to give up a practice after its last answer', async () => {
    const answer = new Subject<PracticeAttemptRead>();
    api.recordPracticeAttempt.mockReturnValueOnce(answer);
    render();
    running.open(practiceSession([practiceQuestion('one')]));
    running.selectAnswer('A');
    await vi.waitFor(() =>
      expect(button('Submit answer')?.disabled).toBe(false),
    );
    button('Submit answer')?.click();
    button('Abandon')?.click();
    await shows('You cannot continue it afterwards.');

    answer.next(practiceAttempt('one', 'A'));
    await vi.waitFor(() => {
      expect(button('See the result')).not.toBeNull();
      expect(document.activeElement).toBe(button('See the result'));
    });
    expect(page.textContent).not.toContain('You cannot continue it afterwards.');
    expect(button('Abandon')).toBeNull();
    button('See the result')?.click();
    await vi.waitFor(() => expect(heading()).toBe('1 of 1 correct'));
    expect(button('Abandon')).toBeNull();
  });

  it('asks again after a visit to another page', async () => {
    const first = render();
    running.open(session);
    await vi.waitFor(() => expect(button('Abandon')).not.toBeNull());
    button('Abandon')?.click();
    await shows('You cannot continue it afterwards.');
    first.destroy();

    render();
    await vi.waitFor(() => expect(button('Abandon')).not.toBeNull());
    expect(button('Abandon practice')).toBeNull();
  });

  it('goes from the first question to the result with the keyboard', async () => {
    render();
    running.open(session);
    await vi.waitFor(() => expect(heading()).toBe('Question one'));

    // Nothing is chosen yet, so there is nothing to send.
    press('Enter');
    expect(TestBed.inject(OperationStore).error()).toBeNull();
    press('2');
    await vi.waitFor(() =>
      expect(document.activeElement?.id).toBe('practice-choice-1'),
    );
    press('Enter');
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(button('Next question')),
    );
    expect(page.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      'Not correct',
    );
    expect(heading()).toBe('Question one');

    button('Next question')?.click();
    await vi.waitFor(() => {
      expect(heading()).toBe('Question two');
      expect(document.activeElement).toBe(page.querySelector('h1'));
    });
    press('1');
    press('Enter');
    await vi.waitFor(() => expect(button('See the result')).not.toBeNull());
    button('See the result')?.click();
    await vi.waitFor(() => expect(heading()).toBe('1 of 2 correct'));
    expect(page.querySelector('a')?.getAttribute('href')).toBe('/mistakes');
    expect(api.recordPracticeAttempt).toHaveBeenCalledTimes(2);
  });

  it('shows the same graded question after a visit to another page', async () => {
    const first = render();
    running.open(session);
    running.selectAnswer('B');
    running.grade(practiceAttempt('one', 'B'));
    first.destroy();

    render();
    await vi.waitFor(() => expect(heading()).toBe('Question one'));
    expect(button('Next question')).not.toBeNull();
  });

  it('offers the next practice after a result, here and after another page', async () => {
    withQuestions();
    const finish = () => {
      running.open(practiceSession([practiceQuestion('one')]));
      running.grade(practiceAttempt('one', 'A'));
      running.showNext();
    };
    const first = render();
    finish();
    await vi.waitFor(() => expect(heading()).toBe('1 of 1 correct'));
    expect(page.textContent).toContain('No mistakes this time.');
    expect(page.querySelector('a')).toBeNull();
    button('Practise again')?.click();
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(scope('random_draw')),
    );

    finish();
    first.destroy();
    render();
    expect(heading()).toBe('What will you practise today?');
  });

  it('shows that an answer is on its way', async () => {
    render();
    running.open(session);
    running.selectAnswer('A');
    TestBed.inject(OperationStore)
      .run('attempt', 'Done', () => new Observable())
      .subscribe();
    await vi.waitFor(() =>
      expect(button('Submit answer')?.getAttribute('aria-busy')).toBe('true'),
    );
  });

  it.each([
    ['ja', 'ja'],
    ['unknown', null],
  ])('marks a question from a source in %s with the language %s', async (hint, lang) => {
    api.listSources.mockReturnValue(
      of({ items: [{ ...appSource, id: 'source-1', language_hint: hint }] }),
    );
    render();
    running.open(session);
    running.grade(practiceAttempt('one', 'A'));
    await shows(`${appSource.filename}, Page 1`);
    expect(page.querySelector('h1')?.getAttribute('lang')).toBe(lang);
    expect(page.querySelector('blockquote')?.getAttribute('lang')).toBe(lang);
  });
});
