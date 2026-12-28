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
