import { TestBed } from '@angular/core/testing';
import { QuestionsStore } from '../../authoring/data';
import { CERT_PREP_API } from '../../core/data';
import type { QuestionRead, WrongAnswerRead } from '../../core/domain';
import { PracticeScopeStore } from './practice-scope.store';
import { WrongAnswerRetryStore } from './wrong-answer-retry.store';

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

function setMistakes(count: number): void {
  TestBed.inject(WrongAnswerRetryStore).wrongAnswers.set(
    Array.from(
      { length: count },
      (_, index) => ({ attempt_id: `attempt-${index}` }) as WrongAnswerRead,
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
