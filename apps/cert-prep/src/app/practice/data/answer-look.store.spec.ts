import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../core/data';
import {
  CORE_TEXTS,
  CURRENT_LANGUAGE,
  type WrongAnswerRead,
} from '../../core/domain';
import {
  appProject,
  provideCertPrepHttpResourceClientFake,
  secondAppProject,
} from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { mistake } from '../testing/practice.fixtures';
import { AnswerLookStore } from './answer-look.store';
import { WrongAnswersStore } from './wrong-answers.store';

describe('AnswerLookStore', () => {
  const looked = mistake('1', { is_due: false, next_review_on: '2026-12-31' });
  const api = { showCorrectAnswer: vi.fn() };
  let store: AnswerLookStore;
  let wrongAnswers: WrongAnswersStore;
  let shown: boolean[];

  beforeEach(() => {
    api.showCorrectAnswer.mockReset().mockReturnValue(of(looked));
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject, secondAppProject]);
    projects.select(appProject.id);
    store = TestBed.inject(AnswerLookStore);
    wrongAnswers = TestBed.inject(WrongAnswersStore);
    wrongAnswers.wrongAnswers.set([mistake('1'), mistake('2')]);
    shown = [];
  });

  function look(at: WrongAnswerRead = mistake('1')): void {
    store.look(at).subscribe((mayShow) => shown.push(mayShow));
    TestBed.tick();
  }

  it('shows the answer once the service knows, with the new day in the list', () => {
    const answer = new Subject<WrongAnswerRead>();
    api.showCorrectAnswer.mockReturnValue(answer);

    look();
    expect(api.showCorrectAnswer).toHaveBeenCalledWith(
      appProject.id,
      'attempt-1',
      { signal: expect.any(AbortSignal) },
    );
    expect(shown).toEqual([]);
    expect(wrongAnswers.due()).toHaveLength(2);

    answer.next(looked);
    answer.complete();
    TestBed.tick();
    expect(shown).toEqual([true]);
    expect(wrongAnswers.wrongAnswers()).toEqual([looked, mistake('2')]);
  });

  it('asks once while the first press is on its way, and again after it', () => {
    const answer = new Subject<WrongAnswerRead>();
    api.showCorrectAnswer.mockReturnValue(answer);
    look();
    look();
    expect(shown).toEqual([false]);
    expect(api.showCorrectAnswer).toHaveBeenCalledTimes(1);

    answer.next(looked);
    answer.complete();
    TestBed.tick();
    look();
    expect(api.showCorrectAnswer).toHaveBeenCalledTimes(2);
  });

  it('says a failure with its question alone, in the language on screen', () => {
    api.showCorrectAnswer.mockReturnValue(throwError(() => ({ status: 0 })));

    look();

    expect(shown).toEqual([false]);
    expect(wrongAnswers.due()).toHaveLength(2);
    expect(store.failureOf('1')).toBe(CORE_TEXTS.en.noConnection);
    expect(store.failureOf('2')).toBeNull();
    expect(TestBed.inject(OperationStore).error()).toBeNull();
    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    expect(store.failureOf('1')).toBe(CORE_TEXTS['zh-Hant'].noConnection);

    api.showCorrectAnswer.mockReturnValue(of(looked));
    look();
    expect(shown).toEqual([false, true]);
    expect(store.failureOf('1')).toBeNull();
  });

  it('keeps the state of each question while another one is asked', () => {
    const answers = [new Subject<WrongAnswerRead>(), new Subject<WrongAnswerRead>()];
    api.showCorrectAnswer
      .mockReturnValueOnce(answers[0])
      .mockReturnValueOnce(answers[1]);
    look(mistake('1'));
    look(mistake('2'));
    look(mistake('1'));
    expect(api.showCorrectAnswer).toHaveBeenCalledTimes(2);
    expect(shown).toEqual([false]);

    answers[0].error({ status: 0 });
    TestBed.tick();
    expect(store.failureOf('1')).toBe(CORE_TEXTS.en.noConnection);
    expect(store.failureOf('2')).toBeNull();
    expect(TestBed.inject(OperationStore).error()).toBeNull();

    answers[1].error({});
    TestBed.tick();
    expect(store.failureOf('2')).toBe('The answer could not be shown.');
    store.clear('2');
    expect(store.failureOf('2')).toBeNull();
    expect(store.failureOf('1')).toBe(CORE_TEXTS.en.noConnection);
  });

  it('forgets a failure when it is told to', () => {
    api.showCorrectAnswer.mockReturnValue(throwError(() => ({})));
    look();
    expect(store.failureOf('1')).toBe('The answer could not be shown.');

    store.clear();
    expect(store.failureOf('1')).toBeNull();
  });

  it.each(['answer', 'error'])('drops a late %s after a switch of the project', (kind) => {
    const answer = new Subject<WrongAnswerRead>();
    api.showCorrectAnswer.mockReturnValue(answer);
    look();

    TestBed.inject(ProjectStore).select(secondAppProject.id);
    if (kind === 'answer') {
      answer.next(looked);
      answer.complete();
    } else {
      answer.error({ status: 0 });
    }
    TestBed.tick();

    expect(shown).toEqual([false]);
    expect(wrongAnswers.wrongAnswers()).toEqual([mistake('1'), mistake('2')]);
    expect(store.failureOf('1')).toBeNull();
    expect(TestBed.inject(OperationStore).error()).toBeNull();
  });
});
