import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { QuestionsStore } from '../../../authoring/data';
import { CERT_PREP_API } from '../../../core/data';
import { CURRENT_LANGUAGE } from '../../../core/domain';
import {
  appProject,
  appSource,
  editableAppQuestion,
  provideCertPrepHttpResourceClientFake,
} from '../../../core/testing';
import { SourceImportStore } from '../../../source-library/data';
import { RunningPracticeStore } from '../../data';
import type { PracticeSessionQuestion } from '../../domain';
import {
  practiceAttempt,
  practiceQuestion,
  practiceSession,
} from '../../testing/practice.fixtures';
import { PracticePage } from './practice.page';

const CATS = '猫は眠る。\n犬は走る。';
const BIRDS = '鳥は飛ぶ。';

describe('PracticePage with a passage', () => {
  let page: HTMLElement;
  let running: RunningPracticeStore;

  beforeEach(() => {
    const api = {
      listSourceQuestionJobs: () => of({ items: [] }),
      listQuestions: () => of({ items: [] }),
      listSources: () => of({ items: [] }),
      listWrongAnswers: () => of({ items: [] }),
    };
    TestBed.configureTestingModule({
      imports: [PracticePage],
      providers: [
        provideRouter([]),
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    TestBed.inject(SourceImportStore).sources.set([
      { ...appSource, id: 'source-1', filename: 'N1.pdf', language_hint: 'ja' },
    ]);
    running = TestBed.inject(RunningPracticeStore);
  });

  afterEach(() => page.remove());

  function open(questions: PracticeSessionQuestion[], mode = 'random_draw'): void {
    running.open(
      practiceSession(questions, { project_id: appProject.id, mode: mode as 'random_draw' }),
    );
    const fixture = TestBed.createComponent(PracticePage);
    fixture.autoDetectChanges();
    page = fixture.nativeElement as HTMLElement;
    document.body.append(page);
    TestBed.tick();
  }

  function answerAndGoOn(id: string): void {
    running.grade(practiceAttempt(id, 'A'));
    TestBed.tick();
    page
      .querySelector<HTMLButtonElement>('app-action-bar button[variant="main"]')
      ?.click();
    TestBed.tick();
  }

  const region = () => page.querySelector<HTMLElement>('[role="region"]');
  const heading = () => page.querySelector('h1');
  /** What a screen reader adds to the heading. */
  const described = () =>
    (heading()?.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent?.trim());
  /** How often a screen reader that goes through the page comes to these words. */
  const inReadingOrder = (words: string) =>
    [...page.querySelectorAll('p')].filter(
      (p) => p.textContent?.includes(words) && p.closest('[hidden]') === null,
    ).length;

  it('has it before the question, and the heading says so without reading it', () => {
    open([practiceQuestion('one', { passage: CATS }), practiceQuestion('two')]);

    expect(
      [...(region()?.querySelectorAll('p') ?? [])].map((p) => p.textContent),
    ).toEqual(['猫は眠る。', '犬は走る。']);
    expect(region()?.querySelector('[lang]')?.getAttribute('lang')).toBe('ja');
    expect(
      (region()?.compareDocumentPosition(heading() as Node) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(described()).toEqual([
      'Question 1 of 2',
      'This question is about a passage.',
    ]);
    expect(inReadingOrder('This question is about a passage.')).toBe(0);
    expect(inReadingOrder('Question 1 of 2')).toBe(1);

    answerAndGoOn('one');
    expect(heading()?.textContent).toBe('Question two');
    expect(region()).toBeNull();
    expect(described()).toEqual(['Question 2 of 2']);
  });

  it('stays after the answer and for the next question, and a new one starts at its top', () => {
    open([
      practiceQuestion('one', { passage: CATS }),
      practiceQuestion('two', { passage: CATS }),
      practiceQuestion('three', { passage: BIRDS }),
    ]);
    const box = region();
    if (box === null) throw new Error('The passage is not on the page.');
    box.scrollTop = 30;

    answerAndGoOn('one');
    expect(heading()?.textContent).toBe('Question two');
    expect(region()).toBe(box);
    expect(box.scrollTop).toBe(30);

    answerAndGoOn('two');
    expect(heading()?.textContent).toBe('Question three');
    expect(region()?.textContent).toContain('鳥は飛ぶ。');
    expect(region()?.scrollTop).toBe(0);
  });

  it('says that one was not read, with its source and page', () => {
    TestBed.inject(QuestionsStore).questions.set([
      {
        ...editableAppQuestion,
        id: 'one',
        item_kind: 'grouped_question',
        group_prompt: '次の文章を読んで、答えなさい。',
      },
    ]);
    open([practiceQuestion('one', { citation_page: 4 })]);
    const message =
      'The passage of this question could not be read; please look at the original file.';

    expect(region()).toBeNull();
    const shown = page.querySelector('app-passage')?.textContent ?? '';
    expect(shown).toContain(message);
    expect(shown).toContain('N1.pdf, Page 4');
    expect(described()).toEqual(['Question 1 of 1', message]);
    expect(inReadingOrder(message)).toBe(1);
  });

  it('says that the blanks were not read, with the source and page', () => {
    TestBed.inject(QuestionsStore).questions.set([
      { ...editableAppQuestion, id: 'one', blanks_not_read: true },
    ]);
    open([practiceQuestion('one', { citation_page: 4 }), practiceQuestion('two')]);
    const message =
      'The blanks of this question could not be read, so it does not show which of them is asked for; please look at the original file.';

    expect(page.querySelector('app-blanks-not-read')?.textContent).toContain('N1.pdf, Page 4');
    expect(described()).toEqual(['Question 1 of 2', message]);
    expect(inReadingOrder(message)).toBe(1);

    answerAndGoOn('one');
    expect(page.querySelector('app-blanks-not-read')).toBeNull();
    expect(described()).toEqual(['Question 2 of 2']);
  });

  it('names the blank of a question that has only a number, in the language of the interface', () => {
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    open(
      [practiceQuestion('one', { question: '（41）', passage: CATS })],
      'review_retry',
    );

    expect(heading()?.textContent).toBe('空格 41');
    expect(heading()?.getAttribute('lang')).toBeNull();
    expect(
      page.querySelector('app-answer-sheet button')?.getAttribute('aria-label'),
    ).toBe('第 1 題，空格 41，還沒作答');

    answerAndGoOn('one');
    expect(page.querySelector('app-review-result li p')?.textContent).toBe('空格 41');
  });
});
