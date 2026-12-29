import { TestBed } from '@angular/core/testing';
import { QuestionsStore } from '../../authoring/data';
import { CERT_PREP_API } from '../../core/data';
import { editableAppQuestion } from '../../core/testing';
import {
  practiceAttempt,
  practiceQuestion,
  practiceSession,
} from '../testing/practice.fixtures';
import { RunningPracticeStore } from './running-practice.store';

describe('RunningPracticeStore', () => {
  let running: RunningPracticeStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: CERT_PREP_API, useValue: {} }],
    });
    running = TestBed.inject(RunningPracticeStore);
    running.open(
      practiceSession([
        practiceQuestion('one'),
        practiceQuestion('two', { choices: ['A', 'B', 'C'] }),
        practiceQuestion('three'),
      ]),
    );
  });

  function sheet() {
    return running
      .answerSheet()
      .map(({ marks, state, shown, reachable }) =>
        [marks.join(' '), state, shown ? 'shown' : '', reachable ? 'reachable' : '']
          .filter(Boolean)
          .join(', '),
      );
  }

  it('names the blank of a question that has only a number', () => {
    running.open(
      practiceSession([
        practiceQuestion('one'),
        practiceQuestion('two', { question: '（41）' }),
      ]),
    );

    expect(running.answerSheet().map(({ blank }) => blank)).toEqual([null, '41']);
  });

  it('shows the passage of the question on screen, or that it was not read', () => {
    TestBed.inject(QuestionsStore).questions.set([
      {
        ...editableAppQuestion,
        id: 'two',
        item_kind: 'grouped_question',
        group_prompt: '次の文章を読んで、答えなさい。',
        passage: null,
      },
    ]);
    running.open(
      practiceSession([
        practiceQuestion('one', { passage: '猫は眠る。' }),
        practiceQuestion('two'),
        practiceQuestion('three'),
      ]),
    );
    const passages = ['one', 'two', 'three'].map((id) => {
      const passage = running.shownPassage();
      running.grade(practiceAttempt(id, 'A'));
      running.showNext();
      return passage;
    });

    expect(passages).toEqual([{ text: '猫は眠る。' }, { text: null }, null]);
    expect(running.shownPassage()).toBeNull();
  });

  it('stays on a graded question until the learner goes on', () => {
    running.selectAnswer('B');
    running.showNext();
    expect(running.shownQuestion()?.number).toBe(1);

    running.grade(practiceAttempt('one', 'B'));
    expect(running.shownQuestion()).toMatchObject({
      number: 1,
      attempt: { is_correct: false },
    });

    running.showNext();
    expect(running.shownQuestion()).toMatchObject({ number: 2, attempt: null });
    expect(running.selectedAnswer()).toBe('');
  });

  it('marks chosen and graded answers on a sheet as long as each question', () => {
    running.selectAnswer('B');
    expect(sheet()).toEqual([
      'empty chosen, open, shown, reachable',
      'empty empty empty, open',
      'empty empty, open',
    ]);

    running.grade(practiceAttempt('one', 'B'));
    running.showNext();
    running.grade(practiceAttempt('two', 'A'));
    expect(sheet()).toEqual([
      'empty wrong, wrong, reachable',
      'right empty empty, right, shown, reachable',
      'empty empty, open, reachable',
    ]);
  });

  it('goes back to answered questions and keeps the answer chosen meanwhile', () => {
    running.grade(practiceAttempt('one', 'A'));
    running.showNext();
    running.selectAnswer('C');

    running.showQuestion(3);
    expect(running.shownQuestion()?.number).toBe(2);
    running.showQuestion(1);
    expect(running.shownQuestion()).toMatchObject({
      number: 1,
      attempt: { is_correct: true },
    });
    // A graded question takes no other answer.
    running.selectAnswer('B');
    expect(running.selectedAnswer()).toBe('C');
    expect(running.nextOpenNumber()).toBe(2);

    running.showNext();
    expect(running.shownQuestion()?.number).toBe(2);
    expect(running.selectedAnswer()).toBe('C');
  });

  it('counts the right answers after the last question and shows each again', () => {
    for (const [id, answer] of [['one', 'A'], ['two', 'B'], ['three', 'A']]) {
      running.grade(practiceAttempt(id, answer));
      expect(running.result()).toBeNull();
      running.showNext();
    }
    expect(running.nextOpenNumber()).toBeNull();
    expect(running.result()).toEqual({ correct: 2, total: 3 });

    running.showQuestion(2);
    expect(running.result()).toBeNull();
    running.closeResult();
    expect(running.session()).not.toBeNull();

    running.showNext();
    running.closeResult();
    expect(running.session()).toBeNull();
    expect(running.answerSheet()).toEqual([]);
  });

  it('opens a session at its first question without an answer', () => {
    running.open(
      practiceSession([practiceQuestion('one'), practiceQuestion('two')], {
        attempts: [practiceAttempt('one', 'B')],
      }),
    );
    expect(running.shownQuestion()?.number).toBe(2);
    expect(running.answerSheet()[0].state).toBe('wrong');
  });

  it('keeps the place of a question that is gone', () => {
    running.open(
      practiceSession([], { question_ids: ['gone-1', 'gone-2'] }),
    );
    expect(running.shownQuestion()).toEqual({
      number: 1,
      total: 2,
      question: null,
      attempt: null,
    });
    expect(running.answerSheet()[0].marks).toEqual([]);
  });
});
