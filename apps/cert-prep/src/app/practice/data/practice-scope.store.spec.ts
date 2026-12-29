import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QuestionsStore } from '../../authoring/data';
import { CERT_PREP_API } from '../../core/data';
import type { QuestionRead, WrongAnswerRead } from '../../core/domain';
import { PracticeScopeStore } from './practice-scope.store';
import { WrongAnswersStore } from './wrong-answers.store';

describe('PracticeScopeStore', () => {
  let scopes: PracticeScopeStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: CERT_PREP_API, useValue: {} }],
    });
    scopes = TestBed.inject(PracticeScopeStore);
  });

  it('takes a scope with questions while the chosen one has none', () => {
    expect(scopes.isEmpty()).toBe(true);
    TestBed.inject(QuestionsStore).questions.set([question('question-1')]);
    expect(scopes.scope()).toBe('random_draw');

    setMistakes(1);
    scopes.choose('review_retry');
    expect(scopes.scope()).toBe('review_retry');

    setMistakes(0);
    expect(scopes.scope()).toBe('random_draw');
  });

  it('offers mistakes whose questions can no longer be practised otherwise', () => {
    setMistakes(1);
    expect(scopes.isEmpty()).toBe(false);
    expect(scopes.counts()).toEqual({
      random_draw: 0,
      full_source: 0,
      review_retry: 1,
    });
    expect(scopes.scope()).toBe('review_retry');
  });

  it('takes the mistakes that are due today, and says why there are none', () => {
    const reason = () => scopes.emptyReason('review_retry');
    setMistakes(2, false);
    expect(scopes.counts().review_retry).toBe(0);
    expect(reason()).toBe('No mistakes are due today.');
    expect(scopes.isEmpty()).toBe(true);

    TestBed.inject(WrongAnswersStore).wrongAnswers.update((mistakes) => [
      { attempt_id: 'due', is_due: true } as WrongAnswerRead,
      ...mistakes,
    ]);
    expect(scopes.payload('review_retry')).toEqual({
      mode: 'review_retry',
      wrong_attempt_ids: ['due'],
      question_count: 1,
    });
    expect(scopes.isEmpty()).toBe(false);
  });

  it('says that there are no mistakes only once that is known', () => {
    const store = TestBed.inject(WrongAnswersStore);
    const [loaded, failed] = [signal(false), signal(false)];
    Object.assign(store, { loaded, loadFailed: failed });
    const reason = () => scopes.emptyReason('review_retry');
    expect(reason()).toBe('');

    failed.set(true);
    expect(reason()).toBe('The mistakes could not be loaded.');
    // The list is the one of an earlier day.
    setMistakes(1, false);
    expect(reason()).toBe('The mistakes could not be loaded.');

    failed.set(false);
    loaded.set(true);
    setMistakes(0);
    expect(reason()).toBe('There are no mistakes to practise.');
  });

  it('knows how many questions the practice will have, after the limit', () => {
    expect(scopes.plannedCount()).toBe(0);

    TestBed.inject(QuestionsStore).questions.set([
      question('question-1'),
      question('question-2'),
    ]);
    expect(scopes.plannedCount()).toBe(2);
    scopes.setSessionQuestionCount(1);
    expect(scopes.plannedCount()).toBe(1);

    setMistakes(130);
    scopes.choose('review_retry');
    expect(scopes.plannedCount()).toBe(100);
  });

  it('never asks the service for more than it takes into one practice', () => {
    setMistakes(130);
    const payload = scopes.payload('review_retry');
    expect(payload.question_count).toBe(100);
    expect(payload.wrong_attempt_ids).toHaveLength(100);
    expect(payload.wrong_attempt_ids?.[0]).toBe('attempt-0');

    TestBed.inject(QuestionsStore).questions.set(
      Array.from({ length: 130 }, (_, index) => question(`question-${index}`)),
    );
    scopes.setSessionQuestionCount('400');
    expect(scopes.payload('random_draw').question_count).toBe(100);
  });
});

function setMistakes(count: number, isDue = true): void {
  TestBed.inject(WrongAnswersStore).wrongAnswers.set(
    Array.from(
      { length: count },
      (_, index) =>
        ({ attempt_id: `attempt-${index}`, is_due: isDue }) as WrongAnswerRead,
    ),
  );
}

function question(id: string): QuestionRead {
  return {
    id,
    source_id: null,
    question: 'Question?',
    choices: ['A', 'B'],
    answer: 'A',
    rationale: 'Because.',
    citation_page: 1,
    source_question_number: '1',
  } as QuestionRead;
}
