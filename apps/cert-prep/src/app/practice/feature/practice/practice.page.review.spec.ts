import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { CERT_PREP_API } from '../../../core/data';
import {
  CURRENT_LANGUAGE,
  type PracticeSessionRead,
  type ReviewedAnswerRead,
} from '../../../core/domain';
import {
  appProject,
  appSource,
  buttonByText,
  provideCertPrepHttpResourceClientFake,
} from '../../../core/testing';
import { ProjectStore } from '../../../projects/data';
import { RunningPracticeStore, WrongAnswersStore } from '../../data';
import type { PracticeSessionQuestion } from '../../domain';
import {
  mistake,
  practiceAttempt,
  practiceQuestion,
  practiceSession,
  reviewedAnswer,
} from '../../testing/practice.fixtures';
import { PracticePage } from './practice.page';

/** A practice of mistakes: what the page adds to an ordinary one. */
describe('PracticePage in a review', () => {
  // A is right, B was chosen last time; the learner wrote the explanation.
  const choices = ['A', 'B', 'C', 'D'];
  const question = (
    id: string,
    overrides: Partial<PracticeSessionQuestion> = {},
  ) => practiceQuestion(id, { choices, source_id: appSource.id, ...overrides });
  const reviewOf = (
    questions: PracticeSessionQuestion[],
    overrides: Partial<PracticeSessionRead> = {},
  ) =>
    practiceSession(questions, {
      project_id: appProject.id,
      mode: 'review_retry',
      ...overrides,
    });
  const api = {
    listQuestions: vi.fn((): Observable<unknown> => of({ items: [] })),
    listSources: vi.fn((): Observable<unknown> => of({ items: [appSource] })),
    listWrongAnswers: vi.fn((): Observable<unknown> => of({ items: [] })),
    recordPracticeAttempt: vi.fn(),
    findSamePassageQuestion: vi.fn(),
    addSamePassageQuestion: vi.fn(),
    explainWrongAnswer: vi.fn(),
  };
  let page: HTMLElement;
  let running: RunningPracticeStore;

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    api.listQuestions.mockReturnValue(of({ items: [] }));
    api.listSources.mockReturnValue(of({ items: [appSource] }));
    api.listWrongAnswers.mockReturnValue(of({ items: [mistake('one')] }));
    api.findSamePassageQuestion.mockReturnValue(of({ question_id: null }));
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
    TestBed.inject(WrongAnswersStore).wrongAnswers.set([mistake('one')]);
    running = TestBed.inject(RunningPracticeStore);
  });

  afterEach(() => localStorage.clear());

  function render(session: PracticeSessionRead): void {
    running.open(session);
    const fixture = TestBed.createComponent(PracticePage);
    fixture.autoDetectChanges();
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
  }

  function graded(
    answer: string,
    review: Partial<ReviewedAnswerRead> | null,
    overrides: Partial<PracticeSessionQuestion> = {},
  ): PracticeSessionRead {
    const attempt = practiceAttempt(
      'one',
      answer,
      review === null ? null : reviewedAnswer(review),
    );
    return reviewOf([question('one', overrides), question('two')], {
      attempts: [attempt],
    });
  }

  /** The graded question of a review that is resumed at the one after it. */
  function renderGraded(...of: Parameters<typeof graded>): void {
    render(graded(...of));
    running.showQuestion(1);
    TestBed.tick();
  }

  const button = (text: string) => buttonByText(page, text) ?? null;
  const press = (key: string) =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
  const radios = () =>
    Array.from(page.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
  const statusText = () =>
    Array.from(
      page.querySelectorAll('app-answer-explanation [role="status"] > *'),
      (part) => part.textContent?.trim(),
    ).join(' ');
  const settled = () => TestBed.tick();

  describe('before the answer', () => {
    it('removes a wrong choice, said beforehand, and nobody can choose it', () => {
      render(reviewOf([question('one')]));
      const remove = button('Remove one wrong choice');
      const warning = remove?.getAttribute('aria-describedby') ?? '';
      expect(document.getElementById(warning)?.textContent?.trim()).toBe(
        'A right answer then does not count as one of the three review days.',
      );
      expect(radios().every((radio) => !radio.disabled)).toBe(true);

      remove?.click();
      settled();
      const removed = choices.indexOf(running.removedChoice() ?? '');
      expect([2, 3]).toContain(removed);
      expect(radios().map((radio) => radio.disabled)).toEqual(
        choices.map((_, index) => index === removed),
      );
      expect(radios()[removed].closest('label')?.textContent).toContain(
        'Removed',
      );
      expect(button('Remove one wrong choice')).toBeNull();
      expect(
        page.querySelector('app-choice-removal [role="status"]')?.textContent,
      ).toContain('One wrong choice is removed.');
      expect(document.activeElement).toBe(radios()[0]);

      radios()[removed].click();
      press(String(removed + 1));
      settled();
      expect(running.selectedAnswer()).toBe('');
      expect(document.activeElement).toBe(radios()[0]);
      press('1');
      expect(running.selectedAnswer()).toBe('A');
    });

    it('has no removal with two choices, nor in an ordinary practice', () => {
      render(reviewOf([practiceQuestion('one')]));
      expect(button('Remove one wrong choice')).toBeNull();
      running.open(reviewOf([question('one')], { mode: 'random_draw' }));
      settled();
      expect(page.querySelector('app-choice-removal')).toBeNull();
    });
  });

  describe('after the answer', () => {
    it.each<[string, Partial<ReviewedAnswerRead>, string, string]>([
      [
        'A',
        {},
        'Correct This answer counts: 1 of the 3 review days is done. Next review: Dec 31.',
        '答對了 這次答對計入複習，三個複習日已完成 1 個。 下次複習日是 12月31日。',
      ],
      [
        'A',
        { effect: 'cleared', review_days_done: 3, next_review_on: null },
        'Correct All 3 review days are done. The question has left your mistakes.',
        '答對了 三個複習日都完成了，這一題已從錯題移除。',
      ],
      [
        'A',
        { effect: 'not_due' },
        'Correct It was not due for review yet, so this answer does not count. Next review: Dec 31.',
        '答對了 還沒到複習日，這次答對不計入。 下次複習日是 12月31日。',
      ],
      [
        'A',
        { effect: 'choice_removed', is_due: true, next_review_on: '2026-12-27' },
        'Correct A choice was removed, so this answer does not count. The question is still due, since Dec 27.',
        '答對了 刪去過選項，這次答對不計入。 這一題仍待複習（12月27日到期）。',
      ],
      [
        'B',
        { effect: 'started_over', review_days_done: 0 },
        'Not correct The three review days start over. Next review: Dec 31.',
        '答錯了 三個複習日重新開始。 下次複習日是 12月31日。',
      ],
      [
        'B',
        { effect: 'new_mistake', review_days_done: 0 },
        'Not correct This question is now one of your mistakes. Next review: Dec 31.',
        '答錯了 這一題已加入錯題。 下次複習日是 12月31日。',
      ],
    ])(
      'says for %s and %o what the service said',
      (answer, review, english, chinese) => {
        renderGraded(answer, review);
        expect(statusText()).toBe(english);
        TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
        settled();
        expect(statusText()).toBe(chinese);
      },
    );

    it('says only the grade when the answer did nothing to a review', () => {
      renderGraded('A', null);
      expect(statusText()).toBe('Correct');
      expect(page.querySelector('app-answer-comparison')).toBeNull();
    });

    it('shows the last wrong answer beside the right one after a right answer', () => {
      renderGraded('A', { last_miss_answer: 'C' });
      const compared = page.querySelector('app-answer-comparison');
      expect(
        Array.from(compared?.querySelectorAll('dt, dd') ?? []).map((part) =>
          part.textContent?.trim(),
        ),
      ).toEqual(['Chosen last time', 'C', 'Correct answer', 'A']);
      const order = ['app-answer-comparison', 'figure', 'app-rationale'].map(
        (part) => page.querySelector(part) as Element,
      );
      expect(
        order[0].compareDocumentPosition(order[1]) &
          order[1].compareDocumentPosition(order[2]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('does not repeat a wrong answer that the choices show already', () => {
      renderGraded('B', { effect: 'started_over' });
      expect(page.querySelector('app-answer-comparison')).toBeNull();
      expect(page.textContent).toContain('Your answer');
    });

    it('offers the AI only for an explanation it did not write, in Chinese', () => {
      renderGraded('A', {});
      expect(button('Ask the AI to explain')).toBeNull();
      TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
      settled();
      expect(button('請 AI 解說')).not.toBeNull();
      running.open(graded('A', {}, { rationale_origin: 'model' }));
      running.showQuestion(1);
      settled();
      expect(button('請 AI 解說')).toBeNull();
    });

    it('explains the last wrong answer, also when its mistake is cleared', async () => {
      TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
      TestBed.inject(WrongAnswersStore).wrongAnswers.set([]);
      api.listWrongAnswers.mockReturnValue(of({ items: [] }));
      api.explainWrongAnswer.mockReturnValue(
        of({
          attempt_id: 'attempt-missed',
          clue: null,
          why_correct: '因為原文這樣寫。',
          check_next_time: '先看原文。',
          provider: 'fake',
          model: 'fake',
        }),
      );
      renderGraded('A', { effect: 'cleared', next_review_on: null });
      button('請 AI 解說')?.click();
      await vi.waitFor(() =>
        expect(page.textContent).toContain('因為原文這樣寫。'),
      );
      expect(api.explainWrongAnswer.mock.calls[0].slice(0, 2)).toEqual([
        appProject.id,
        'attempt-missed',
      ]);
    });

    it('goes on without the AI when it cannot answer', async () => {
      TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
      api.explainWrongAnswer.mockReturnValue(
        throwError(() => ({
          status: 503,
          error: { code: 'provider_unavailable', message: 'Not installed.' },
        })),
      );
      renderGraded('A', {});
      button('請 AI 解說')?.click();
      await vi.waitFor(() =>
        expect(page.querySelector('[role="alert"]')).not.toBeNull(),
      );
      button('下一題')?.click();
      settled();
      expect(page.querySelector('h1')?.textContent).toBe('Question two');
    });

    it('adds one more from the same passage and goes to it', async () => {
      api.findSamePassageQuestion.mockReturnValue(of({ question_id: 'added' }));
      const session = graded('A', {});
      api.addSamePassageQuestion.mockReturnValue(
        of({
          ...session,
          question_ids: ['one', 'added', 'two'],
          questions: [question('one'), question('added'), question('two')],
        }),
      );
      renderGraded('A', {});
      const add = 'One more from the same passage';
      await vi.waitFor(() => expect(button(add)).not.toBeNull());
      button(add)?.focus();
      button(add)?.click();
      await vi.waitFor(() =>
        expect(page.querySelector('h1')?.textContent).toBe('Question added'),
      );
      expect(document.activeElement).toBe(page.querySelector('h1'));
      expect(page.textContent).toContain('Question 2 of 3');
      expect(page.querySelectorAll('app-answer-sheet button')).toHaveLength(3);
      // It is no mistake, so there is no review day to lose.
      expect(button('Remove one wrong choice')).toBeNull();
    });

    it('has none of this in an ordinary practice', () => {
      api.findSamePassageQuestion.mockReturnValue(of({ question_id: 'added' }));
      TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
      render({ ...graded('A', {}), mode: 'random_draw' });
      running.showQuestion(1);
      settled();
      expect(statusText()).toBe('答對了');
      expect(page.querySelector('app-answer-comparison')).toBeNull();
      expect(page.querySelector('app-review-follow-up')).toBeNull();
      expect(api.findSamePassageQuestion).not.toHaveBeenCalled();
    });
  });

  it('ends with the next day of each question and the way to the mistakes', () => {
    render(reviewOf([question('one')]));
    running.open(
      reviewOf([question('one'), question('added'), question('two')], {
        attempts: [
          practiceAttempt('one', 'A', reviewedAnswer()),
          practiceAttempt('added', 'A'),
          practiceAttempt(
            'two',
            'A',
            reviewedAnswer({ effect: 'cleared', next_review_on: null }),
          ),
        ],
      }),
    );
    settled();
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('3 of 3 correct');
    expect(
      Array.from(page.querySelectorAll('app-review-result li')).map((row) =>
        Array.from(row.querySelectorAll('p')).map((part) => part.textContent),
      ),
    ).toEqual([
      [
        'Question one',
        'This answer counts: 1 of the 3 review days is done. Next review: Dec 31.',
      ],
      ['Question added', 'This question is not one of your mistakes.'],
      [
        'Question two',
        'All 3 review days are done. The question has left your mistakes.',
      ],
    ]);
    const links = Array.from(page.querySelectorAll('.practice-session-content a'));
    expect(links.map((link) => link.textContent?.trim())).toEqual([
      'Back to Mistakes',
    ]);
    expect(links[0].getAttribute('href')).toBe('/mistakes');
    expect(button('Practise again')).toBeNull();
  });
});
