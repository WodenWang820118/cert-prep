import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { QuestionRead } from '../../core/domain';
import { appProject } from '../../core/testing';
import { ProjectStore } from '../../projects/data';
import { SourceLibraryStore } from '../../source-library/data';
import { QuestionsStore } from './questions.store';
import { questionFixture, sourceRead } from './questions.store.spec-helpers';

/** With the resource of the app itself, which knows requests on their way. */
describe('QuestionsStore with a list on its way', () => {
  let http: HttpTestingController;
  let store: QuestionsStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const projects = TestBed.inject(ProjectStore);
    projects.projects.set([appProject]);
    projects.select(appProject.id);
    store = TestBed.inject(QuestionsStore);
  });

  function openRequests(): TestRequest[] {
    TestBed.tick();
    return http
      .match(({ url }) => url.endsWith('/questions'))
      .filter(({ cancelled }) => !cancelled);
  }

  async function answer(request: TestRequest, ...items: QuestionRead[]) {
    if (!request.cancelled) {
      request.flush({ items });
    }
    // Not `whenStable`, which waits for the other requests too.
    await new Promise((resolve) => setTimeout(resolve, 0));
    TestBed.tick();
  }

  it('has the questions of an upload that ends before the list from before it', async () => {
    store.load(appProject.id);
    const [before] = openRequests();

    TestBed.inject(SourceLibraryStore).addSource(sourceRead());
    const after = openRequests();
    await answer(before);
    for (const request of [...after, ...openRequests()]) {
      await answer(request, questionFixture());
    }

    expect(store.questions()).toEqual([questionFixture()]);
  });

  it('keeps the questions on screen while it asks for them again', async () => {
    store.load(appProject.id);
    await answer(openRequests()[0], questionFixture());

    store.load(appProject.id);
    openRequests();
    store.load(appProject.id);
    const [latest] = openRequests();

    expect(store.questions()).toEqual([questionFixture()]);
    const added = questionFixture({ id: 'question-2' });
    await answer(latest, questionFixture(), added);
    expect(store.questions()).toEqual([questionFixture(), added]);
  });
});
