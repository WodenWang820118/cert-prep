import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { QuestionsStore } from '../../../authoring/data';
import { CERT_PREP_API, OperationStore } from '../../../core/data';
import { CURRENT_LANGUAGE, type WrongAnswerRead } from '../../../core/domain';
import {
  appProject,
  appSource,
  buttonByText,
  editableAppQuestion,
  provideCertPrepHttpResourceClientFake,
} from '../../../core/testing';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import { RunningPracticeStore, WrongAnswersStore } from '../../data';
import {
  mistake,
  practiceQuestion,
  practiceSession,
} from '../../testing/practice.fixtures';
import { MistakesPage } from './mistakes.page';

const NEXT = { is_due: false, next_review_on: '2026-12-31' };

describe('MistakesPage', () => {
  const session = practiceSession([practiceQuestion('1')], {
    mode: 'review_retry',
  });
  let api: Record<
    | 'listWrongAnswers'
    | 'createPracticeSession'
    | 'getPracticeSession'
    | 'explainWrongAnswer'
    | 'showCorrectAnswer'
    | 'updateQuestion'
    | 'regradePracticeQuestion',
    ReturnType<typeof vi.fn>
  >;
  let fixture: ComponentFixture<MistakesPage>;
  let page: HTMLElement;

  beforeEach(() => {
    api = {
      listWrongAnswers: vi.fn(),
      createPracticeSession: vi.fn().mockReturnValue(of(session)),
      getPracticeSession: vi.fn().mockReturnValue(of(session)),
      explainWrongAnswer: vi.fn(),
      // As the service does: a due question is due the next day after a look.
      showCorrectAnswer: vi.fn((_project: string, attemptId: string) => {
        const items = TestBed.inject(WrongAnswersStore)
          .wrongAnswers()
          .map((listed) =>
            listed.attempt_id === attemptId && listed.is_due
              ? { ...listed, ...NEXT }
              : listed,
          );
        api.listWrongAnswers.mockReturnValue(of({ items }));
        return of(items.find(({ attempt_id }) => attempt_id === attemptId));
      }),
      updateQuestion: vi.fn().mockReturnValue(of(editableAppQuestion)),
      regradePracticeQuestion: vi
        .fn()
        .mockReturnValue(of({ regraded_attempts: 1 })),
    };
    TestBed.configureTestingModule({
      imports: [MistakesPage],
      providers: [
        provideRouter([]),
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject]);
    projects.select(appProject.id);
    TestBed.inject(SourceImportStore).sources.set([
      { ...appSource, id: 'source-1', filename: 'N1.pdf', language_hint: 'ja' },
      { ...appSource, id: 'source-2', filename: 'Talk.mp3', language_hint: 'auto' },
    ]);
    TestBed.inject(QuestionsStore).questions.set(
      ['1', '2', '3'].map((id) => ({
        ...editableAppQuestion,
        id,
        choices: ['A', 'B', 'C'],
      })),
    );
  });

  afterEach(() => fixture.nativeElement.remove());

  function open(...wrongAnswers: WrongAnswerRead[]): void {
    api.listWrongAnswers.mockReturnValue(of({ items: wrongAnswers }));
    show();
  }

  function show(): void {
    fixture = TestBed.createComponent(MistakesPage);
    page = fixture.nativeElement;
    // Only what is in the document can have the focus.
    document.body.append(page);
    render();
  }

  function render(): void {
    TestBed.tick();
    fixture.detectChanges();
    TestBed.tick();
    fixture.detectChanges();
  }

  function press(name: string): void {
    const button = buttonByText(page, name);
    expect(button, name).not.toBeNull();
    button?.focus();
    button?.click();
    render();
  }

  /** Unlike this one, a browser takes the focus from a disabled button. */
  function loseFocus(): void {
    const other = document.body.appendChild(document.createElement('input'));
    other.focus();
    other.remove();
    expect(document.activeElement).toBe(document.body);
  }

  function failLate(
    request: ReturnType<typeof vi.fn>,
    name: string,
    error: unknown,
  ): void {
    const answer = new Subject<never>();
    request.mockReturnValue(answer);
    press(name);
    loseFocus();
    answer.error(error);
    render();
  }

  function choose(value: string): void {
    const radio = [
      ...page.querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ].find((input) => input.closest('label')?.textContent?.includes(value));
    expect(radio, value).toBeDefined();
    radio?.focus();
    radio?.click();
    render();
  }

  const heading = () => page.querySelector('h1')?.textContent;
  const shown = () => page.querySelector('#chosen-mistake')?.textContent;
  const text = () => page.textContent?.replace(/\s+/g, ' ') ?? '';

  describe('its head', () => {
    it('counts what is due and reviews that alone', () => {
      open(mistake('1'), mistake('2', NEXT), mistake('3'));

      expect(heading()).toBe('2 to review today');
      expect(text()).toContain(
        'Answer a question correctly after 1, 3 and 7 days, and it leaves this page.',
      );
      expect(text()).toContain('3 mistakes in all');

      press('Start review');

      expect(api.createPracticeSession).toHaveBeenCalledWith(
        appProject.id,
        {
          mode: 'review_retry',
          wrong_attempt_ids: ['attempt-1', 'attempt-3'],
          question_count: 2,
        },
        { signal: expect.any(AbortSignal) },
      );
      expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith(
        '/practice',
      );
    });

    it('says when the next one is due, without a button that does nothing', () => {
      open(
        mistake('1', { ...NEXT, next_review_on: '2027-01-04' }),
        mistake('2', NEXT),
      );

      expect(heading()).toBe('Nothing to review until Dec 31');
      expect(buttonByText(page, 'Start review')).toBeNull();
    });

    it('leads to the practice when there are no mistakes', () => {
      open();

      expect(heading()).toBe('Mistakes');
      expect(text()).toContain('There are no mistakes.');
      expect(page.querySelector('a[href="/practice"]')?.textContent).toContain(
        'Go to Practice',
      );
      expect(page.querySelectorAll('button')).toHaveLength(0);
    });

    it('does not say that there are none while they load or when they cannot be loaded', () => {
      const answer = new Subject<{ items: WrongAnswerRead[] }>();
      api.listWrongAnswers.mockReturnValue(answer);
      show();
      expect(text()).not.toContain('There are no mistakes.');

      answer.error({ status: 0 });
      render();
      expect(page.querySelector('[role="alert"]')?.textContent).toContain(
        'The mistakes could not be loaded.',
      );
      expect(text()).not.toContain('There are no mistakes.');

      api.listWrongAnswers.mockReturnValue(of({ items: [mistake('1')] }));
      press('Load again');
      expect(page.querySelector('[role="alert"]')).toBeNull();
      expect(heading()).toBe('1 to review today');
    });

    it('keeps the focus with the failure while it loads again, then gives it to the page', () => {
      const failed = new Subject<never>();
      api.listWrongAnswers.mockReturnValue(failed);
      show();
      failed.error({ status: 0 });
      render();

      failLate(api.listWrongAnswers, 'Load again', { status: 0 });
      expect(document.activeElement).toBe(buttonByText(page, 'Load again'));

      const answer = new Subject<{ items: WrongAnswerRead[] }>();
      api.listWrongAnswers.mockReturnValue(answer);
      press('Load again');
      expect(page.querySelector('[role="alert"]')).not.toBeNull();
      loseFocus();
      answer.next({ items: [mistake('1')] });
      answer.complete();
      render();
      expect(page.querySelector('[role="alert"]')).toBeNull();
      expect(document.activeElement?.textContent).toBe('1 to review today');
    });

    it('leaves the focus alone when it loads by itself', () => {
      open(mistake('1'));
      const answer = new Subject<{ items: WrongAnswerRead[] }>();
      api.listWrongAnswers.mockReturnValue(answer);
      loseFocus();
      window.dispatchEvent(new Event('focus'));
      render();
      answer.next({ items: [mistake('1')] });
      answer.complete();
      render();
      expect(document.activeElement).toBe(document.body);
    });

    it('says only the failure when a list without mistakes cannot be loaded again', () => {
      open();
      expect(text()).toContain('There are no mistakes.');

      api.listWrongAnswers.mockReturnValue(
        throwError(() => ({ status: 0 })),
      );
      window.dispatchEvent(new Event('focus'));
      render();

      expect(text()).toContain('The mistakes could not be loaded.');
      expect(text()).not.toContain('There are no mistakes.');
    });

    it('says that one practice takes at most 100', () => {
      open(...Array.from({ length: 101 }, (_, index) => mistake(`${index}`)));

      expect(heading()).toBe('101 to review today');
      expect(text()).toContain('One practice takes at most 100 questions.');
    });

    it('leads to an unfinished practice first, and says so', () => {
      TestBed.inject(RunningPracticeStore).open(session);
      open(mistake('1'));

      expect(buttonByText(page, 'Start review')).toBeNull();
      expect(page.querySelector('a[href="/practice"]')?.textContent).toContain(
        'Continue practice',
      );
      const single = buttonByText(page, 'Review only this one');
      expect(single?.disabled).toBe(true);
      expect(
        page.querySelector(`#${single?.getAttribute('aria-describedby')}`)
          ?.textContent,
      ).toContain('Continue or abandon your unfinished practice');
    });

    it('asks again which are due when the learner comes back to the window', () => {
      open(mistake('1', NEXT));
      expect(heading()).toBe('Nothing to review until Dec 31');

      api.listWrongAnswers.mockReturnValue(of({ items: [mistake('1')] }));
      window.dispatchEvent(new Event('focus'));
      render();

      expect(heading()).toBe('1 to review today');
    });

    it('gives the focus back to the button when a review cannot start', () => {
      open(mistake('1'));

      failLate(api.createPracticeSession, 'Start review', { status: 0 });

      expect(document.activeElement).toBe(buttonByText(page, 'Start review'));
    });
  });

  describe('its list', () => {
    it('groups by source and page, each with today or its next day', () => {
      open(
        mistake('talk', {
          source_id: 'source-2',
          citation_page: null,
          citation_start_ms: 192_000,
          citation_end_ms: 220_000,
        }),
        mistake('2', { ...NEXT, citation_page: 18, miss_count: 3 }),
        mistake('1', { citation_page: 14 }),
      );

      const parts = page.querySelectorAll('app-mistake-list :is(h3, p, label)');
      expect(
        [...parts].map((part) => part.textContent?.trim().replace(/\s+/g, ' ')),
      ).toEqual([
        'N1.pdf',
        'Page 14Missed 1 time',
        'Question 1 Today',
        'Page 18Missed 3 times',
        'Question 2 Dec 31',
        'Talk.mp3',
        '3:12 – 3:40Missed 1 time',
        'Question talk Today',
      ]);
      // The source's own words keep their glyphs, whatever the interface speaks.
      expect(
        page.querySelector('app-mistake-list [lang="ja"]')?.textContent,
      ).toBe('Question 1');
    });

    it('says that a source was removed, and not its id', () => {
      open(mistake('1', { source_id: 'source-gone' }), mistake('2'));
      const sources = () =>
        [...page.querySelectorAll('app-mistake-list h3')].map((heading) =>
          heading.textContent?.trim(),
        );

      expect(sources()).toEqual(['N1.pdf', 'Removed source']);
      TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
      render();
      expect(sources()).toEqual(['N1.pdf', '已移除的教材']);
    });

    it('shows the first one due, then the one the learner chooses', () => {
      open(
        mistake('1', { ...NEXT, citation_page: 1 }),
        mistake('2', { citation_page: 2 }),
      );
      expect(shown()).toBe('Question 2');

      choose('Question 1');

      expect(shown()).toBe('Question 1');
      expect(
        page.querySelector<HTMLInputElement>('input[name="mistake"]:checked')
          ?.id,
      ).toBe('mistake-1');
    });
  });

  describe('the chosen question', () => {
    const days = () =>
      [...page.querySelectorAll('app-review-days li')].map((day) =>
        day.textContent?.trim().split(/\s{2,}/),
      );

    it('tells which of the three days are done and which is next', () => {
      open(mistake('1', { review_days_done: 1 }));

      expect(days().map((day) => day?.join(' '))).toEqual([
        'After 1 day Right',
        'After 3 days Due since Dec 28, ready today',
        'After 7 days Later',
      ]);
      expect(
        page.querySelector('app-review-days [aria-current="step"]')?.textContent,
      ).toContain('After 3 days');
    });

    it('can be practised before its day, and says that it does not count yet', () => {
      open(mistake('1', { ...NEXT, review_days_done: 2 }));

      expect(days()[2]?.join(' ')).toBe('After 7 days Dec 31');
      expect(text()).toContain(
        'Due on Dec 31. You can practise it before then, but it does not count yet.',
      );

      press('Review only this one');

      expect(api.createPracticeSession).toHaveBeenCalledWith(
        appProject.id,
        {
          mode: 'review_retry',
          wrong_attempt_ids: ['attempt-1'],
          question_count: 1,
        },
        { signal: expect.any(AbortSignal) },
      );
    });

    it('keeps the answer off the page until the learner asks for it', () => {
      const secret = {
        selected_answer: 'Chosen before',
        correct_answer: 'Right one',
        source_excerpt: 'Quote with the answer.',
        rationale: 'Why it is right.',
      };
      open(
        mistake('1', { ...secret, answer_key_source: 'ai_inferred' }),
        mistake('2', secret),
      );
      const hidden = () =>
        [...Object.values(secret), 'System-inferred', 'Correct the answer key'].filter(
          (words) => page.innerHTML.includes(words),
        );
      expect(hidden()).toEqual([]);
      const toggle = () => page.querySelector('button[aria-expanded]');
      expect(toggle()?.getAttribute('aria-expanded')).toBe('false');

      press('Show the answer');

      expect(hidden()).toHaveLength(6);
      expect(toggle()?.getAttribute('aria-expanded')).toBe('true');
      const marks = [
        ...page.querySelectorAll('app-mistake-answer label'),
      ].map((row) => row.textContent?.trim().split(/\s{2,}|(?<=\d)(?=\D)/));
      expect(marks.map((row) => row?.join('|'))).toEqual([
        '1|A',
        '2|B',
        '3|C',
        '4|Right oneCorrect answer',
        '5|Chosen beforeYour answer',
      ]);

      choose('Question 2');
      expect(hidden()).toEqual([]);

      press('Show the answer');
      press('Hide the answer');
      expect(hidden()).toEqual([]);
    });

    it('says that the blanks were not read, with the source and page', () => {
      open(mistake('1', { citation_page: 4 }));
      expect(page.querySelector('app-blanks-not-read')).toBeNull();

      TestBed.inject(QuestionsStore).questions.update((questions) =>
        questions.map((question) => ({ ...question, blanks_not_read: true })),
      );
      TestBed.tick();

      expect(page.querySelector('app-blanks-not-read')?.textContent).toContain(
        'N1.pdf, Page 4',
      );
    });

    describe('about a passage', () => {
      const region = () => page.querySelector('[role="region"]');
      const visible = () => region()?.closest('[data-state="closed"]') === null;

      it('shows the passage when asked, which is no look at the answer', () => {
        open(
          mistake('1', { passage: '猫は眠る。' }),
          mistake('2', { passage: '猫は眠る。' }),
          mistake('3'),
        );
        expect(visible()).toBe(false);

        press('Show the passage');
        expect(visible()).toBe(true);
        expect(region()?.textContent).toContain('猫は眠る。');
        expect(api.showCorrectAnswer).not.toHaveBeenCalled();
        expect(page.querySelector('app-choice-list')).toBeNull();

        press('Hide the passage');
        expect(visible()).toBe(false);
        press('Show the passage');
        choose('Question 2');
        expect(visible()).toBe(false);

        choose('Question 3');
        expect(region()).toBeNull();
        expect(buttonByText(page, 'Show the passage')).toBeNull();
      });

      it('says that it was not read, with its source and page', () => {
        TestBed.inject(QuestionsStore).questions.update((questions) =>
          questions.map((question) => ({
            ...question,
            item_kind: 'grouped_question' as const,
            group_prompt: '次の文章を読んで、答えなさい。',
          })),
        );
        open(mistake('1', { citation_page: 4 }));

        expect(buttonByText(page, 'Show the passage')).toBeNull();
        const passage = page.querySelector('app-passage')?.textContent;
        expect(passage).toContain('please look at the original file.');
        expect(passage).toContain('N1.pdf, Page 4');
      });

      it('names the blank it asks for, in the list, too', () => {
        open(mistake('1', { question: '41' }), mistake('2'));

        expect(shown()).toBe('Blank 41');
        expect(
          page.querySelector('#chosen-mistake')?.getAttribute('lang'),
        ).toBeNull();
        const words = page.querySelector('app-mistake-list label .line-clamp-3');
        expect(words?.textContent).toBe('Blank 41');
        expect(words?.getAttribute('lang')).toBeNull();
      });
    });

    it('keeps the answer open when the list is loaded again', () => {
      open(mistake('1'));
      press('Show the answer');

      api.listWrongAnswers.mockReturnValue(
        of({ items: [mistake('1', { ...NEXT, rationale: 'Said anew.' })] }),
      );
      window.dispatchEvent(new Event('focus'));
      render();

      expect(text()).toContain('Said anew.');
    });

    describe('when the learner looks at its answer', () => {
      const costs = 'a right answer today does not count as a review day.';
      const show = () => buttonByText(page, 'Show the answer');
      const answer = () => page.querySelector('app-mistake-answer');

      it('says before what it costs, then keeps the question with its new day', () => {
        open(mistake('1'), mistake('2'));
        choose('Question 2');
        expect(
          page.querySelector(`#${show()?.getAttribute('aria-describedby')}`)
            ?.textContent,
        ).toContain(costs);

        const told = new Subject<WrongAnswerRead>();
        api.showCorrectAnswer.mockReturnValue(told);
        press('Show the answer');
        expect(api.showCorrectAnswer).toHaveBeenCalledWith(
          appProject.id,
          'attempt-2',
          { signal: expect.any(AbortSignal) },
        );
        expect(answer()).toBeNull();
        expect(document.activeElement).toBe(show());

        told.next(mistake('2', NEXT));
        told.complete();
        render();
        expect(answer()).not.toBeNull();
        expect(document.activeElement).toBe(buttonByText(page, 'Hide the answer'));
        expect(text()).not.toContain(costs);
        expect(shown()).toBe('Question 2');
        expect(
          page.querySelector('label[for="mistake-2"]')?.textContent,
        ).toContain('Dec 31');
        expect(heading()).toBe('1 to review today');
      });

      it('keeps the question also when the page had chosen it', () => {
        open(mistake('1'), mistake('2'));
        press('Show the answer');

        expect(shown()).toBe('Question 1');
        expect(answer()).not.toBeNull();
      });

      it('says why it cannot, beside the button alone, and shows nothing', () => {
        open(mistake('1'), mistake('2'));

        failLate(api.showCorrectAnswer, 'Show the answer', { status: 0 });

        expect(answer()).toBeNull();
        expect(show()?.parentElement?.querySelector('[role="alert"]')?.textContent)
          .toBe('The local service could not be reached.');
        expect(TestBed.inject(OperationStore).error()).toBeNull();
        expect(text()).toContain(costs);

        choose('Question 2');
        choose('Question 1');
        expect(page.querySelector('[role="alert"]')).toBeNull();
      });

      it('says a late failure at its own question, not at the one chosen meanwhile', () => {
        const told = new Subject<WrongAnswerRead>();
        api.showCorrectAnswer.mockReturnValueOnce(told);
        open(mistake('1'), mistake('2'));
        press('Show the answer');
        choose('Question 2');
        press('Show the answer');

        told.error({ status: 0 });
        render();
        expect(page.querySelector('[role="alert"]')).toBeNull();

        choose('Question 1');
        expect(answer()).toBeNull();
        expect(page.querySelector('[role="alert"]')?.textContent).toBe(
          'The local service could not be reached.',
        );
      });

      it('does not open the answer of a question chosen meanwhile', () => {
        const told = new Subject<WrongAnswerRead>();
        api.showCorrectAnswer.mockReturnValue(told);
        open(mistake('1'), mistake('2'));
        press('Show the answer');
        choose('Question 2');

        told.next(mistake('1', NEXT));
        told.complete();
        render();

        expect(shown()).toBe('Question 2');
        expect(answer()).toBeNull();
      });

      it('has nothing to say while the question is not due', () => {
        open(mistake('1', NEXT));
        expect(text()).not.toContain(costs);
        expect(show()?.getAttribute('aria-describedby')).toBeNull();

        press('Show the answer');
        expect(api.showCorrectAnswer).toHaveBeenCalledOnce();
        expect(answer()).not.toBeNull();
      });

      it('closes the answer when the question is due again', () => {
        open(mistake('1'));
        press('Show the answer');
        expect(answer()).not.toBeNull();

        api.listWrongAnswers.mockReturnValue(of({ items: [mistake('1')] }));
        window.dispatchEvent(new Event('focus'));
        render();

        expect(answer()).toBeNull();
        expect(text()).toContain(costs);
      });

      it.each([
        ['goes to the button when it stood in the answer', 'Correct the answer key', 'Show the answer'],
        ['stays where it is outside the answer', 'Review only this one', 'Review only this one'],
      ])('closes the answer, and the focus %s', (_, from, to) => {
        open(mistake('1'));
        press('Show the answer');
        buttonByText(page, from)?.focus();

        api.listWrongAnswers.mockReturnValue(of({ items: [mistake('1')] }));
        window.dispatchEvent(new Event('focus'));
        render();

        expect(answer()).toBeNull();
        expect(document.activeElement).toBe(buttonByText(page, to));
      });
    });

    it('does not quote a source that repeats the question', () => {
      open(mistake('1', { source_excerpt: '1 Question 1 A B' }));
      press('Show the answer');

      expect(page.querySelector('blockquote')).toBeNull();
      expect(page.querySelector('figcaption')?.textContent).toBe('N1.pdf, Page 1');
    });

    it('marks no choice as right without a right answer, an empty one neither', () => {
      TestBed.inject(QuestionsStore).questions.set([
        { ...editableAppQuestion, id: '1', choices: ['A', ''] },
      ]);
      open(mistake('1', { correct_answer: null, selected_answer: '' }));
      press('Show the answer');

      expect(page.querySelectorAll('app-mistake-answer label')).toHaveLength(2);
      expect(page.querySelector('.is-right')).toBeNull();
      expect(text()).not.toContain('Correct answer');
    });

    it('folds an explanation of the model, and says when there is no answer', () => {
      open(mistake('1', { rationale_origin: 'model', correct_answer: null }));
      press('Show the answer');

      expect(
        buttonByText(page, 'Explanation written by AI')?.getAttribute(
          'aria-expanded',
        ),
      ).toBe('false');
      expect(text()).toContain('This question has no correct answer yet.');
      expect(page.querySelector('.is-right')).toBeNull();
    });
  });

  describe('the AI explanation', () => {
    const explanation = {
      attempt_id: 'attempt-1',
      clue: '題目的字',
      why_correct: '因為如此。',
      check_next_time: '先看這裡。',
    };

    it.each([
      ['zh-Hant', 'learner', true],
      ['zh-Hant', 'dictionary', true],
      ['zh-Hant', 'model', false],
      ['en', 'learner', false],
    ] as const)('in %s for words of %s: %s', (language, origin, offered) => {
      TestBed.inject(CURRENT_LANGUAGE).set(language);
      open(mistake('1', { rationale_origin: origin }));
      press(language === 'en' ? 'Show the answer' : '直接看答案');

      expect(page.querySelector('app-ai-explanation') !== null).toBe(offered);
    });

    it('shows its three parts, and no clue without one', () => {
      TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
      open(mistake('1'));
      press('直接看答案');
      const parts = () =>
        [
          ...page.querySelectorAll('app-ai-explanation [role="status"] :is(h3, p)'),
        ].map((part) => part.textContent?.replace(/\s+/g, ' ').trim());

      api.explainWrongAnswer.mockReturnValue(of(explanation));
      press('請 AI 解說');
      expect(parts()).toEqual([
        'AI 解說',
        '請看題目裡的這幾個字： 題目的字',
        '因為如此。',
        '下次遇到時：先看這裡。',
      ]);
      expect(page.querySelector('app-ai-explanation [lang]')?.textContent).toBe(
        '題目的字',
      );

      api.explainWrongAnswer.mockReturnValue(of({ ...explanation, clue: null }));
      press('請 AI 解說');
      expect(parts()).toEqual(['AI 解說', '因為如此。', '下次遇到時：先看這裡。']);
    });

    it('says why there is none, and gives the focus back', () => {
      TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
      open(mistake('1'));
      press('直接看答案');
      failLate(api.explainWrongAnswer, '請 AI 解說', { status: 0 });

      expect(page.querySelector('[role="alert"]')?.textContent).toBe(
        '無法連線到本機服務。',
      );
      expect(document.activeElement).toBe(buttonByText(page, '請 AI 解說'));
    });
  });

  describe('the correction of an answer', () => {
    function correctTo(answer: string): void {
      press('Show the answer');
      press('Correct the answer key');
      choose(answer);
    }

    it('saves the choice as it is stored, and tells how it ended', () => {
      TestBed.inject(QuestionsStore).questions.set([
        { ...editableAppQuestion, id: '1', choices: ['1. First', '2. Second'] },
      ]);
      const updated = new Subject<unknown>();
      api.updateQuestion.mockReturnValue(updated);
      open(
        mistake('1', {
          correct_answer: '1. First',
          selected_answer: '2. Second',
          rationale_origin: 'dictionary',
        }),
        mistake('2'),
      );
      press('Show the answer');
      press('Correct the answer key');

      expect(page.querySelectorAll('app-mistake-answer label')).toHaveLength(2);
      expect(document.activeElement).toBe(
        page.querySelector('app-mistake-answer input'),
      );
      expect(text()).toContain('is removed with it');
      expect(buttonByText(page, 'Save the answer key')?.disabled).toBe(true);
      expect(text()).not.toContain('2. Second');

      choose('Second');
      press('Save the answer key');
      for (const name of [
        'Save the answer key',
        'Cancel',
        'Review only this one',
        'Start review',
      ]) {
        expect(buttonByText(page, name)?.disabled, name).toBe(true);
      }

      api.listWrongAnswers.mockReturnValue(of({ items: [mistake('2')] }));
      updated.next({});
      updated.complete();
      render();
      render();

      expect(api.updateQuestion).toHaveBeenCalledWith(
        appProject.id,
        '1',
        { answer: '2. Second', answer_key_source: 'manual' },
        { signal: expect.any(AbortSignal) },
      );
      expect(shown()).toBe('Question 2');
      expect(document.activeElement?.textContent).toBe(
        'The answer key is corrected, and 1 answer of yours graded again.',
      );
    });

    it.each([
      ['model', true],
      ['dictionary', true],
      ['learner', false],
      [null, false],
    ] as const)(
      'says whether an explanation from %s goes with the answer key',
      (origin, goes) => {
        open(
          mistake('1', {
            rationale: origin === null ? null : 'Because A is cited.',
            rationale_origin: origin,
          }),
        );
        press('Show the answer');
        press('Correct the answer key');
        expect(text().includes('is removed with it')).toBe(goes);
      },
    );

    it('says no more of the last correction once the next one begins', () => {
      open(mistake('1'), mistake('2'));
      correctTo('C');
      api.listWrongAnswers.mockReturnValue(of({ items: [mistake('2')] }));
      press('Save the answer key');
      render();
      expect(shown()).toBe('Question 2');
      expect(text()).toContain('The answer key is corrected');

      correctTo('C');
      expect(text()).not.toContain('The answer key is corrected');
    });

    it('keeps the form and its focus when the answer cannot be saved', () => {
      open(mistake('1'));
      correctTo('C');

      failLate(api.updateQuestion, 'Save the answer key', {
        error: { message: 'Question update failed' },
      });

      expect(
        page.querySelector('app-mistake-answer [role="alert"]')?.textContent,
      ).toBe('Question update failed');
      expect(TestBed.inject(OperationStore).error()).toBeNull();
      expect(document.activeElement).toBe(
        buttonByText(page, 'Save the answer key'),
      );

      press('Cancel');
      expect(page.querySelector('[role="alert"]')).toBeNull();
      expect(document.activeElement).toBe(
        buttonByText(page, 'Correct the answer key'),
      );
    });

    describe('while the one of another question is saved', () => {
      let first: Subject<unknown>;
      const save = () => buttonByText(page, 'Save the answer key');

      beforeEach(() => {
        first = new Subject<unknown>();
        open(mistake('1'), mistake('2'));
        correctTo('C');
        api.updateQuestion.mockReturnValue(first);
        press('Save the answer key');

        choose('Question 2');
        correctTo('C');
      });

      it('has its own state and stays open', () => {
        expect(save()?.getAttribute('aria-busy')).toBeNull();
        expect(save()?.disabled).toBe(false);
        save()?.focus();

        first.next({});
        first.complete();
        render();
        render();

        expect(shown()).toBe('Question 2');
        expect(save()?.disabled).toBe(false);
        expect(document.activeElement).toBe(save());
        expect(text()).not.toContain('The answer key is corrected');

        choose('Question 1');
        expect(text()).toContain('The answer key is corrected');
        expect(document.activeElement?.id).toBe('mistake-1');
      });

      it('says a failure with the question it belongs to', () => {
        const second = new Subject<unknown>();
        api.updateQuestion.mockReturnValue(second);
        press('Save the answer key');

        first.error({ error: { message: 'First failed' } });
        render();
        expect(
          page.querySelector('app-mistake-answer [role="alert"]'),
        ).toBeNull();
        expect(save()?.getAttribute('aria-busy')).toBe('true');

        second.next({});
        second.complete();
        render();
        render();
        choose('Question 1');
        press('Show the answer');
        expect(
          page.querySelector('app-mistake-answer [role="alert"]')?.textContent,
        ).toBe('First failed');
      });
    });

    it('is not offered for a question that is no longer there', () => {
      open(mistake('deleted'));
      press('Show the answer');

      expect(buttonByText(page, 'Correct the answer key')).toBeNull();
      expect(text()).toContain('Correct answer');
    });

    it('forgets its message when the page is opened again', () => {
      open(mistake('1'));
      correctTo('C');
      press('Save the answer key');
      expect(text()).toContain('The answer key is corrected');

      fixture.destroy();
      show();

      expect(text()).not.toContain('The answer key is corrected');
    });
  });
});
