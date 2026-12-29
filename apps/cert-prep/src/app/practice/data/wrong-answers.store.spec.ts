import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { CERT_PREP_API } from '../../core/data';
import type { WrongAnswerRead } from '../../core/domain';
import {
  appProject,
  provideCertPrepHttpResourceClientFake,
  secondAppProject,
} from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { mistake } from '../testing/practice.fixtures';
import { WrongAnswersStore } from './wrong-answers.store';

describe('WrongAnswersStore', () => {
  let api: { listWrongAnswers: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    api = {
      listWrongAnswers: vi.fn().mockReturnValue(of({ items: [mistake('1')] })),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
      ],
    });
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject, secondAppProject]);
    projects.select(appProject.id);
  });

  it('loads the mistakes of the selected project alone', () => {
    const store = TestBed.inject(WrongAnswersStore);

    store.load(secondAppProject.id);
    TestBed.tick();
    expect(api.listWrongAnswers).not.toHaveBeenCalled();

    store.load(appProject.id);
    TestBed.tick();
    expect(api.listWrongAnswers).toHaveBeenCalledWith(appProject.id);
    expect(store.wrongAnswers()).toEqual([mistake('1')]);
  });

  it('knows that there are no mistakes only after the service said so', () => {
    const answer = new Subject<{ items: WrongAnswerRead[] }>();
    api.listWrongAnswers.mockReturnValue(answer);
    const store = TestBed.inject(WrongAnswersStore);

    store.load(appProject.id);
    TestBed.tick();
    expect(store.loaded()).toBe(false);

    answer.next({ items: [] });
    TestBed.tick();
    expect(store.loaded()).toBe(true);

    store.reset();
    expect(store.loaded()).toBe(false);
  });

  it('keeps the mistakes when they cannot be loaded again, and says so', () => {
    const store = TestBed.inject(WrongAnswersStore);
    store.load(appProject.id);
    TestBed.tick();
    expect(store.loadFailed()).toBe(false);

    api.listWrongAnswers.mockReturnValue(throwError(() => ({ status: 0 })));
    store.refresh();
    TestBed.tick();

    expect(store.loadFailed()).toBe(true);
    expect(store.wrongAnswers()).toHaveLength(1);
  });

  it('asks again on another day alone, and after a failure', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 29, 23, 59) });
    try {
      const store = TestBed.inject(WrongAnswersStore);
      const lookAgain = (): number => {
        store.refreshOnAnotherDay();
        TestBed.tick();
        return api.listWrongAnswers.mock.calls.length;
      };
      expect(lookAgain()).toBe(0);
      store.load(appProject.id);
      expect(lookAgain()).toBe(1);

      vi.setSystemTime(new Date(2026, 11, 30, 0, 1));
      api.listWrongAnswers.mockReturnValue(throwError(() => ({ status: 0 })));
      expect(lookAgain()).toBe(2);
      api.listWrongAnswers.mockReturnValue(of({ items: [] }));
      expect(lookAgain()).toBe(3);
      expect(lookAgain()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts a changed mistake in the place of the one before', () => {
    const store = TestBed.inject(WrongAnswersStore);
    store.wrongAnswers.set([mistake('1'), mistake('2'), mistake('3')]);
    const changed = mistake('2', { attempt_id: 'attempt-later', is_due: false });

    store.replace(changed);

    expect(store.wrongAnswers()).toEqual([mistake('1'), changed, mistake('3')]);
  });

  it('tells which are due, and the nearest day of the others', () => {
    const store = TestBed.inject(WrongAnswersStore);
    expect(store.nextReviewOn()).toBeNull();

    store.wrongAnswers.set([
      mistake('far', { is_due: false, next_review_on: '2027-01-04' }),
      mistake('overdue', { next_review_on: '2026-12-20' }),
      mistake('near', { is_due: false, next_review_on: '2026-12-31' }),
    ]);

    expect(store.due().map(({ question_id }) => question_id)).toEqual(['overdue']);
    expect(store.nextReviewOn()).toBe('2026-12-31');
  });
});

/** With the resource of the app itself, which knows requests on their way. */
describe('WrongAnswersStore with a list on its way', () => {
  let http: HttpTestingController;
  let store: WrongAnswersStore;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject]);
    projects.select(appProject.id);
    store = TestBed.inject(WrongAnswersStore);
    store.load(appProject.id);
    await answerWith(mistake('1'));
    expect(store.wrongAnswers()).toEqual([mistake('1')]);
  });

  function request() {
    TestBed.tick();
    const open = http
      .match(({ url }) => url.endsWith('/wrong-answers'))
      .filter(({ cancelled }) => !cancelled);
    expect(open).toHaveLength(1);
    return open[0];
  }

  async function answerWith(...items: WrongAnswerRead[]): Promise<void> {
    request().flush({ items });
    await TestBed.inject(ApplicationRef).whenStable();
  }

  it('drops the one from before an answer and asks for the new one', async () => {
    store.refresh();
    const before = request();

    store.load(appProject.id);
    TestBed.tick();
    expect(before.cancelled).toBe(true);
    await answerWith();

    expect(store.wrongAnswers()).toEqual([]);
  });

  it('drops the one from before a look at an answer', async () => {
    store.refresh();
    const before = request();
    const looked = mistake('1', { is_due: false });

    store.replace(looked);
    TestBed.tick();

    expect(before.cancelled).toBe(true);
    expect(store.wrongAnswers()).toEqual([looked]);
    // It was asked for because of something else, such as another day.
    await answerWith(looked, mistake('2'));
    expect(store.wrongAnswers()).toEqual([looked, mistake('2')]);
  });
});
