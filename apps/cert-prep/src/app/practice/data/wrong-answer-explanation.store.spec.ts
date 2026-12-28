import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import {
  CORE_TEXTS,
  CURRENT_LANGUAGE,
  type WrongAnswerExplanationRead,
} from '../../core/domain';
import {
  appProject,
  provideCertPrepHttpResourceClientFake,
  secondAppProject,
} from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { mistake } from '../testing/practice.fixtures';
import { AnswerKeyCorrectionStore } from './answer-key-correction.store';
import { WrongAnswerExplanationStore } from './wrong-answer-explanation.store';
import { WrongAnswersStore } from './wrong-answers.store';

describe('WrongAnswerExplanationStore', () => {
  const wrongAnswer = mistake('1');
  const attemptId = wrongAnswer.attempt_id;
  const nothing = { loading: false, result: null, error: null };
  const explanation: WrongAnswerExplanationRead = {
    attempt_id: attemptId,
    clue: 'Which control',
    why_correct: 'The citation supports A.',
    check_next_time: 'Look for the control first.',
    provider: 'ollama',
    model: 'qwen3.5:4b',
  };
  let api: { explainWrongAnswer: ReturnType<typeof vi.fn> };
  let operations: OperationStore;
  let projects: ProjectStore;
  let store: WrongAnswerExplanationStore;

  beforeEach(() => {
    api = { explainWrongAnswer: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject, secondAppProject]);
    projects.select(appProject.id);
    TestBed.inject(WrongAnswersStore).wrongAnswers.set([wrongAnswer]);
    operations = TestBed.inject(OperationStore);
    operations.status.set('Project loaded');
    store = TestBed.inject(WrongAnswerExplanationStore);
  });

  it('shows that it is asked, then the explanation', () => {
    const response = new Subject<WrongAnswerExplanationRead>();
    api.explainWrongAnswer.mockReturnValue(response);

    store.explain(attemptId);
    expect(store.explanationFor(attemptId)).toEqual({ ...nothing, loading: true });

    response.next(explanation);
    response.complete();
    TestBed.tick();
    expect(store.explanationFor(attemptId)).toEqual({
      ...nothing,
      result: explanation,
    });
    expect(operations.status()).toBe('AI explanation ready');
  });

  it('asks in the language on screen', () => {
    api.explainWrongAnswer.mockReturnValue(of(explanation));

    for (const language of ['en', 'zh-Hant'] as const) {
      TestBed.inject(CURRENT_LANGUAGE).set(language);
      store.explain(attemptId);
      expect(api.explainWrongAnswer).toHaveBeenLastCalledWith(
        appProject.id,
        attemptId,
        { language },
        { signal: expect.any(AbortSignal) },
      );
    }
  });

  it('says why there is no explanation, and not that one is ready', () => {
    api.explainWrongAnswer.mockReturnValue(
      throwError(() => ({
        status: 503,
        error: { code: 'provider_unavailable', message: 'Not installed.' },
      })),
    );

    store.explain(attemptId);
    TestBed.tick();

    expect(store.explanationFor(attemptId)).toEqual({
      ...nothing,
      error: 'Not installed.',
    });
    expect(operations.error()).toBe('Not installed.');
    expect(operations.status()).toBe('Project loaded');
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(store.explanationFor(attemptId).error).toBe(
      CORE_TEXTS['zh-Hant'].requestErrors['provider_unavailable'],
    );
  });

  describe('of a question whose answer is corrected', () => {
    beforeEach(() => {
      Object.assign(api, {
        updateQuestion: vi.fn().mockReturnValue(of({})),
        regradePracticeQuestion: vi
          .fn()
          .mockReturnValue(of({ regraded_attempts: 0 })),
        listWrongAnswers: vi.fn().mockReturnValue(of({ items: [wrongAnswer] })),
      });
    });

    function correct(questionId: string): void {
      TestBed.inject(AnswerKeyCorrectionStore).correct(questionId, 'C');
      TestBed.tick();
      TestBed.tick();
    }

    it('goes, since it argued for the old answer', () => {
      api.explainWrongAnswer.mockReturnValue(of(explanation));
      store.explain(attemptId);
      TestBed.tick();

      correct('another');
      expect(store.explanationFor(attemptId).result).toEqual(explanation);
      correct(wrongAnswer.question_id);
      expect(store.explanationFor(attemptId)).toEqual(nothing);
    });

    it('is dropped when it comes after the correction', () => {
      const response = new Subject<WrongAnswerExplanationRead>();
      api.explainWrongAnswer.mockReturnValue(response);
      store.explain(attemptId);
      correct(wrongAnswer.question_id);
      expect(store.explanationFor(attemptId)).toEqual(nothing);

      response.next(explanation);
      response.complete();
      TestBed.tick();
      expect(store.explanationFor(attemptId)).toEqual(nothing);
    });
  });

  describe.each([
    [
      'after a switch of the project',
      () => {
        projects.select(secondAppProject.id);
        // Even if the other project listed an attempt of the same name.
        TestBed.inject(WrongAnswersStore).wrongAnswers.set([wrongAnswer]);
      },
    ],
    [
      'after the mistake has left the list',
      () => TestBed.inject(WrongAnswersStore).wrongAnswers.set([]),
    ],
  ])('%s', (_when, leave) => {
    it.each(['answer', 'error'])('drops a late %s', (kind) => {
      const response = new Subject<WrongAnswerExplanationRead>();
      api.explainWrongAnswer.mockReturnValue(response);
      store.explain(attemptId);
      leave();

      if (kind === 'answer') {
        response.next(explanation);
        response.complete();
      } else {
        response.error({ status: 503, error: { message: 'Not installed.' } });
      }
      TestBed.tick();

      expect(store.explanationFor(attemptId)).toEqual(nothing);
      expect(operations.error()).toBeNull();
      expect(operations.status()).toBe('Project loaded');
    });
  });
});
