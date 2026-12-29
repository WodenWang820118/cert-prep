import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import type { PracticeSessionRead } from '../../core/domain';
import {
  appProject,
  provideCertPrepHttpResourceClientFake,
  secondAppProject,
} from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import {
  mistake,
  practiceAttempt,
  practiceQuestion,
  practiceSession,
  reviewedAnswer,
} from '../testing/practice.fixtures';
import { PracticeStore } from './practice.store';
import { ReviewStore } from './review.store';
import { RunningPracticeStore } from './running-practice.store';
import { WrongAnswersStore } from './wrong-answers.store';

describe('ReviewStore', () => {
  // A is right, B was chosen last time: C and D can go.
  const choices = ['A', 'B', 'C', 'D'];
  const one = practiceQuestion('one', { choices });
  const two = practiceQuestion('two', { choices });
  const added = practiceQuestion('added', { choices });
  const mistakes = [mistake('one'), mistake('two')];
  const review = (overrides: Partial<PracticeSessionRead> = {}) =>
    practiceSession([one, two], {
      project_id: appProject.id,
      mode: 'review_retry',
      ...overrides,
    });
  const api = {
    listWrongAnswers: vi.fn(),
    recordPracticeAttempt: vi.fn(),
    findSamePassageQuestion: vi.fn(),
    addSamePassageQuestion: vi.fn(),
  };
  let store: ReviewStore;
  let running: RunningPracticeStore;

  /** The app as it starts, also again on the same computer. */
  function startApp(): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject, secondAppProject]);
    projects.select(appProject.id);
    TestBed.inject(WrongAnswersStore).wrongAnswers.set(mistakes);
    running = TestBed.inject(RunningPracticeStore);
    store = TestBed.inject(ReviewStore);
  }

  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    api.listWrongAnswers.mockReturnValue(of({ items: mistakes }));
    api.findSamePassageQuestion.mockReturnValue(of({ question_id: 'added', has_same_passage: true }));
    startApp();
  });

  afterEach(() => localStorage.clear());

  const settle = () => {
    TestBed.tick();
    TestBed.tick();
  };

  function answer(choice: string): void {
    const questionId = running.shownQuestion()?.question?.id ?? '';
    api.recordPracticeAttempt.mockReturnValue(
      of(practiceAttempt(questionId, choice, reviewedAnswer())),
    );
    running.selectAnswer(choice);
    TestBed.inject(PracticeStore).submitAnswer();
    settle();
  }

  describe('the removal of a choice', () => {
    it('takes one wrong choice away, once for a question', () => {
      running.open(review());
      expect(store.canRemoveChoice()).toBe(true);
      expect(running.removedChoice()).toBeNull();

      store.removeChoice();
      const removed = running.removedChoice();
      expect(['C', 'D']).toContain(removed);
      expect(store.canRemoveChoice()).toBe(false);
      store.removeChoice();
      running.removeChoice('B');
      expect(running.removedChoice()).toBe(removed);
    });

    it('does not let the removed choice be chosen, nor stay chosen', () => {
      running.open(review());
      for (const choice of ['C', 'D']) {
        running.selectAnswer(choice);
        store.removeChoice();
        const removed = running.removedChoice() ?? '';
        expect(running.selectedAnswer()).toBe(choice === removed ? '' : choice);
        running.selectAnswer('A');
        running.selectAnswer(removed);
        expect(running.selectedAnswer()).toBe('A');
        localStorage.clear();
        startApp();
        running.open(review());
      }
    });

    it('is sent with the answer, and only with that one', () => {
      running.open(review());
      store.removeChoice();
      answer('A');
      expect(api.recordPracticeAttempt.mock.calls[0][2]).toEqual({
        question_id: 'one',
        selected_answer: 'A',
        choice_removed: true,
      });
      expect(running.removedChoice()).toBeNull();
      expect(store.canRemoveChoice()).toBe(false);

      running.showNext();
      expect(store.canRemoveChoice()).toBe(true);
      answer('A');
      expect(api.recordPracticeAttempt.mock.calls[1][2]).toEqual({
        question_id: 'two',
        selected_answer: 'A',
      });
    });

    it('is still known after the app was closed and the review is resumed', () => {
      running.open(review());
      store.removeChoice();
      const removed = running.removedChoice();

      startApp();
      running.open(review());
      expect(running.removedChoice()).toBe(removed);
      expect(store.canRemoveChoice()).toBe(false);
      answer('A');
      expect(api.recordPracticeAttempt.mock.calls[0][2]).toMatchObject({
        choice_removed: true,
      });

      startApp();
      running.open(review());
      expect(running.removedChoice()).toBeNull();
    });

    it('belongs to its practice alone', () => {
      running.open(review());
      store.removeChoice();
      running.open(review({ id: 'session-2' }));
      expect(running.removedChoice()).toBeNull();
      expect(store.canRemoveChoice()).toBe(true);
    });

    it('stays while another project is reviewed', () => {
      running.open(review());
      store.removeChoice();
      const removed = running.removedChoice();
      running.open(
        review({ id: 'session-2', project_id: secondAppProject.id }),
      );
      store.removeChoice();
      running.open(review());
      expect(removed).not.toBeNull();
      expect(running.removedChoice()).toBe(removed);
    });

    it('works when nothing can be kept on this computer', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const setItem = vi
        .spyOn(Storage.prototype, 'setItem')
        .mockImplementation(() => {
          throw new Error('full');
        });
      running.open(review());
      store.removeChoice();
      expect(running.removedChoice()).not.toBeNull();
      setItem.mockRestore();
    });

    it.each(['not json', '[1]', '{"project-1":{"sessionId":1}}'])(
      'does not stumble over what else was kept there: %s',
      (kept) => {
        localStorage.setItem('certPrepRemovedChoices', kept);
        startApp();
        running.open(review());
        expect(running.removedChoice()).toBeNull();
      },
    );

    it.each([
      [
        'a question with two choices',
        () => running.open(review({ questions: [practiceQuestion('one')] })),
      ],
      [
        'an ordinary practice',
        () => running.open(review({ mode: 'random_draw' })),
      ],
      [
        'a question that is no mistake',
        () => {
          TestBed.inject(WrongAnswersStore).wrongAnswers.set([mistake('two')]);
          running.open(review());
        },
      ],
    ])('is not offered for %s', (_what, open) => {
      open();
      expect(store.canRemoveChoice()).toBe(false);
      store.removeChoice();
      expect(running.removedChoice()).toBeNull();
    });

    it('waits while an answer is on its way', () => {
      api.recordPracticeAttempt.mockReturnValue(new Subject<never>());
      running.open(review());
      running.selectAnswer('A');
      TestBed.inject(PracticeStore).submitAnswer();
      store.removeChoice();
      expect(running.removedChoice()).toBeNull();
    });
  });

  describe('one more from the same passage', () => {
    const extended = review({
      question_ids: ['one', 'added', 'two'],
      questions: [one, added, two],
      attempts: [practiceAttempt('one', 'A', reviewedAnswer())],
    });

    it('is looked for once the question is graded, and only in a review', () => {
      running.open(review({ mode: 'random_draw' }));
      answer('A');
      expect(api.findSamePassageQuestion).not.toHaveBeenCalled();

      running.open(review());
      settle();
      expect(api.findSamePassageQuestion).not.toHaveBeenCalled();
      expect(store.hasSamePassageQuestion()).toBe(false);
      answer('A');
      expect(api.findSamePassageQuestion).toHaveBeenCalledExactlyOnceWith(
        appProject.id,
        'session-1',
        'one',
        { signal: expect.any(AbortSignal) },
      );
      expect(store.hasSamePassageQuestion()).toBe(true);
      expect(store.isAboutSamePassage()).toBe(true);
    });

    it.each([
      ['there is none', of({ question_id: null, has_same_passage: false })],
      ['the service refuses', throwError(() => new Error('refused'))],
    ])('is not offered when %s, without an error', (_why, found) => {
      api.findSamePassageQuestion.mockReturnValue(found);
      running.open(review());
      answer('A');
      expect(store.hasSamePassageQuestion()).toBe(false);
      expect(store.isAboutSamePassage()).toBe(false);
      store.addSamePassageQuestion();
      expect(api.addSamePassageQuestion).not.toHaveBeenCalled();
      expect(TestBed.inject(OperationStore).error()).toBeNull();
    });

    it('comes right after the graded question', () => {
      api.addSamePassageQuestion.mockReturnValue(of(extended));
      running.open(review());
      answer('A');
      store.addSamePassageQuestion();
      settle();

      expect(api.addSamePassageQuestion).toHaveBeenCalledExactlyOnceWith(
        appProject.id,
        'session-1',
        'one',
        { signal: expect.any(AbortSignal) },
      );
      expect(running.shownQuestion()).toMatchObject({
        number: 2,
        total: 3,
        question: { id: 'added' },
        attempt: null,
      });
      expect(running.answerSheet().map(({ state }) => state)).toEqual([
        'right',
        'open',
        'open',
      ]);
    });

    it('leaves a learner who went on where they are, with the choice made', () => {
      const late = new Subject<PracticeSessionRead>();
      api.addSamePassageQuestion.mockReturnValue(late);
      running.open(review());
      answer('A');
      store.addSamePassageQuestion();
      running.showNext();
      running.selectAnswer('C');

      late.next(extended);
      late.complete();
      settle();

      expect(running.shownQuestion()).toMatchObject({
        number: 3,
        total: 3,
        question: { id: 'two' },
      });
      expect(running.selectedAnswer()).toBe('C');
      expect(running.answerSheet().map(({ state }) => state)).toEqual([
        'right',
        'open',
        'open',
      ]);
    });

    it('goes on with a review that was complete', () => {
      api.addSamePassageQuestion.mockReturnValue(
        of({
          ...extended,
          question_ids: ['one', 'added'],
          questions: [one, added],
        }),
      );
      running.open(review({ question_ids: ['one'], questions: [one] }));
      answer('A');
      expect(running.sessionComplete()).toBe(true);
      store.addSamePassageQuestion();
      settle();
      expect(running.sessionComplete()).toBe(false);
      expect(running.shownQuestion()?.number).toBe(2);
    });

    it('stays where it is when there is none any more', () => {
      api.addSamePassageQuestion.mockReturnValue(of(review()));
      running.open(review());
      answer('A');
      api.findSamePassageQuestion.mockReturnValue(of({ question_id: null, has_same_passage: false }));
      store.addSamePassageQuestion();
      settle();
      expect(running.shownQuestion()?.number).toBe(1);
      expect(running.shownQuestion()?.attempt).not.toBeNull();
      expect(store.hasSamePassageQuestion()).toBe(false);
    });

    it('says a failure and leaves the review as it was', () => {
      api.addSamePassageQuestion.mockReturnValue(
        throwError(() => new Error('refused')),
      );
      running.open(review());
      answer('A');
      store.addSamePassageQuestion();
      settle();
      expect(TestBed.inject(OperationStore).error()).not.toBeNull();
      expect(running.shownQuestion()?.number).toBe(1);
      expect(store.hasSamePassageQuestion()).toBe(true);
    });

    it('does not open the review again after it was left', () => {
      const late = new Subject<PracticeSessionRead>();
      api.addSamePassageQuestion.mockReturnValue(late);
      running.open(review());
      answer('A');
      store.addSamePassageQuestion();
      running.open(null);
      late.next(extended);
      late.complete();
      settle();
      expect(running.session()).toBeNull();
    });
  });
});
