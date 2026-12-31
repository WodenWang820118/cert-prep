import {
  HTTP_INTERCEPTORS,
  type HttpInterceptorFn,
  provideHttpClient,
  withInterceptors,
  withInterceptorsFromDi,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { CertPrepAuthInterceptor } from '../data';
import type { SourceRead, QuestionRead } from '../domain';
import {
  appSource,
  appProject,
  availableLlmHealth,
  backendHealth,
  buttonByText,
  editableAppQuestion,
  secondAppSource,
  secondAppProject,
} from '../testing';
import { App } from './app.component';
import { appRoutes } from './app-routes.constants';

/**
 * Characterization of when the `/questions` route reloads the project's
 * questions (DDD step C7, part 4). It drives the real route, shell and stores
 * against `HttpTestingController` and records every HTTP request and
 * server-sent event stream in the order they are issued. Moving the reload
 * from the page of the sources into Question Authoring's store must not change these
 * logs.
 */
const otherSource: SourceRead = {
  ...appSource,
  id: 'source-3',
  filename: 'controls.pdf',
  updated_at: '2026-06-16T00:00:00Z',
};
const uploadedSource: SourceRead = {
  ...appSource,
  id: 'source-uploaded',
  filename: 'uploaded.pdf',
};
const uploadedQuestion: QuestionRead = {
  ...editableAppQuestion,
  id: 'question-uploaded',
  source_id: uploadedSource.id,
  question: 'Which control was uploaded last?',
};

interface FakeServer {
  sources: Record<string, SourceRead[]>;
  questions: Record<string, QuestionRead[]>;
}

describe('Sources route reloads', () => {
  let fixture: ComponentFixture<App>;
  let http: HttpTestingController;
  let log: string[];
  let server: FakeServer;

  const recordRequests: HttpInterceptorFn = (request, next) => {
    log.push(`${request.method} ${pathOf(request.url)}`);
    return next(request);
  };

  beforeEach(() => {
    localStorage.clear();
    log = [];
    server = {
      sources: {
        [appProject.id]: [appSource, otherSource],
        [secondAppProject.id]: [secondAppSource],
      },
      questions: {
        [appProject.id]: [editableAppQuestion],
        [secondAppProject.id]: [],
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        log.push(`SSE ${pathOf(String(input))}`);
        return new Promise<Response>(() => undefined);
      }),
    );

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(
          withInterceptorsFromDi(),
          withInterceptors([recordRequests]),
        ),
        {
          provide: HTTP_INTERCEPTORS,
          useClass: CertPrepAuthInterceptor,
          multi: true,
        },
        provideHttpClientTesting(),
        provideRouter(appRoutes),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    fixture?.destroy();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  async function openQuestions(): Promise<void> {
    fixture = TestBed.createComponent(App);
    fixture.autoDetectChanges();
    await TestBed.inject(Router).navigateByUrl('/sources');
    await drain();
  }

  /** Answers every open request until the app stops issuing new ones. */
  async function drain(
    hold: (request: TestRequest) => boolean = () => false,
  ): Promise<TestRequest[]> {
    const held: TestRequest[] = [];
    for (let round = 0; round < 40; round += 1) {
      await settle();
      const open = http
        .match(() => true)
        .filter((request) => !request.cancelled);
      if (open.length === 0) {
        break;
      }
      for (const request of open) {
        if (hold(request)) {
          held.push(request);
        } else {
          respond(request);
        }
      }
    }
    await settle();
    return held;
  }

  async function settle(): Promise<void> {
    for (let pass = 0; pass < 4; pass += 1) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  function respond(request: TestRequest): void {
    const { method } = request.request;
    const path = pathOf(request.request.url);
    const project = /^\/projects\/([^/]+)/.exec(path)?.[1] ?? '';
    const sources = server.sources[project] ?? [];
    const routes: [RegExp, () => unknown][] = [
      [/^GET \/health$/, () => backendHealth()],
      [/^GET \/llm\/health$/, () => availableLlmHealth()],
      [/^GET \/runtime\/requirements$/, () => ({ items: [] })],
      [/^GET \/projects$/, () => ({ items: [appProject, secondAppProject] })],
      [/^GET \/projects\/[^/]+\/sources$/, () => ({ items: sources })],
      [
        /^POST \/projects\/[^/]+\/sources$/,
        () => {
          server.sources[project] = [uploadedSource, ...sources];
          server.questions[project] = [uploadedQuestion];
          return uploadedSource;
        },
      ],
      [
        /^GET \/projects\/[^/]+\/sources\/[^/]+$/,
        () => sources.find((source) => path.endsWith(`/${source.id}`)),
      ],
      [
        /^GET \/projects\/[^/]+\/sources\/[^/]+\/chunks$/,
        () => ({ items: [] }),
      ],
      [
        /^GET \/projects\/[^/]+\/sources\/[^/]+\/question-jobs$/,
        () => ({ items: [] }),
      ],
      [
        /^GET \/projects\/[^/]+\/sources\/[^/]+\/question-generations$/,
        () => ({ items: [] }),
      ],
      [
        /^GET \/projects\/[^/]+\/questions$/,
        () => ({ items: server.questions[project] ?? [] }),
      ],
      [/^GET \/projects\/[^/]+\/wrong-answers$/, () => ({ items: [] })],
      [/^GET \/projects\/[^/]+\/practice-sessions$/, () => ({ items: [] })],
    ];
    const route = routes.find(([pattern]) => pattern.test(`${method} ${path}`));
    const body = route?.[1]();
    if (body === undefined) {
      request.flush(null, { status: 404, statusText: 'Not Found' });
      return;
    }
    request.flush(body as Parameters<TestRequest['flush']>[0]);
  }

  function questionRequests(): string[] {
    return log.filter((entry) => entry.endsWith('/questions'));
  }

  function sourcePanel(): HTMLElement {
    return fixture.nativeElement.querySelector('app-source-import-panel');
  }

  function questionsPanelText(): string {
    return (
      fixture.nativeElement.querySelector('app-questions-panel')
        ?.textContent ?? ''
    );
  }

  async function selectSource(sourceId: string): Promise<void> {
    const select = sourcePanel().querySelector(
      'app-source-status select',
    ) as HTMLSelectElement;
    select.value = sourceId;
    select.dispatchEvent(new Event('change'));
    await drain();
  }

  async function uploadFile(): Promise<TestRequest[]> {
    const input = sourcePanel().querySelector(
      '#sourceFiles',
    ) as HTMLInputElement;
    const file = new File(['%PDF-1.7'], uploadedSource.filename, {
      type: 'application/pdf',
    });
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new Event('change'));
    await drain();
    buttonByText(sourcePanel(), 'Upload files')?.click();
    return drain(
      (request) =>
        request.request.method === 'POST' &&
        pathOf(request.request.url).endsWith('/sources'),
    );
  }

  function selectProject(id: string): Promise<TestRequest[]> {
    const select = fixture.nativeElement.querySelector('header select');
    select.value = id;
    select.dispatchEvent(new Event('change'));
    return drain();
  }

  it('a. loads the questions on open and again when the latest source becomes active', async () => {
    await openQuestions();

    expect(log).toEqual([
      'GET /projects',
      'GET /health',
      'GET /llm/health',
      'GET /llm/provider-selection',
      'GET /llm/requirements',
      'GET /projects/project-1/sources',
      'GET /projects/project-1/questions',
      'GET /projects/project-1/wrong-answers',
      'GET /projects/project-1/practice-sessions',
      'GET /projects/project-1/sources/source-1/question-jobs',
      'GET /projects/project-1/sources/source-1',
      'GET /projects/project-1/sources/source-1/chunks',
      'GET /projects/project-1/questions',
      'GET /projects/project-1/sources/source-1/question-generations',
    ]);
    expect(questionRequests()).toHaveLength(2);
    expect(questionsPanelText()).toContain(editableAppQuestion.question);
  });

  it('b. reloads the questions when an upload finishes after the first questions query returned empty', async () => {
    server.sources[appProject.id] = [];
    server.questions[appProject.id] = [];
    await openQuestions();
    expect(log).toEqual([
      'GET /projects',
      'GET /health',
      'GET /llm/health',
      'GET /llm/provider-selection',
      'GET /llm/requirements',
      'GET /projects/project-1/sources',
      'GET /projects/project-1/questions',
      'GET /projects/project-1/wrong-answers',
      'GET /projects/project-1/practice-sessions',
    ]);
    log = [];

    const heldUploads = await uploadFile();

    expect(heldUploads).toHaveLength(1);
    expect(log).toEqual([
      'POST /projects/project-1/sources',
      'GET /projects/project-1/questions',
    ]);
    expect(questionsPanelText()).toContain('No questions are ready yet.');
    log = [];

    heldUploads.forEach((request) => respond(request));
    await drain();

    expect(log).toEqual([
      'GET /projects/project-1/sources/source-uploaded',
      'GET /projects/project-1/sources/source-uploaded/chunks',
      'GET /projects/project-1/sources/source-uploaded/question-jobs',
      'GET /projects/project-1/questions',
      'GET /projects/project-1/sources/source-uploaded/question-generations',
      'GET /projects/project-1/sources/source-uploaded',
      'GET /projects/project-1/sources/source-uploaded/chunks',
    ]);
    expect(questionRequests()).toHaveLength(1);
    expect(questionsPanelText()).toContain(uploadedQuestion.question);
    expect(questionsPanelText()).not.toContain('No questions are ready yet.');
  });

  it('c. reloads the questions once when the learner selects a different source', async () => {
    await openQuestions();
    log = [];

    await selectSource(otherSource.id);

    expect(log).toEqual([
      'GET /projects/project-1/sources/source-3',
      'GET /projects/project-1/sources/source-3/chunks',
      'GET /projects/project-1/sources/source-3/question-jobs',
      'GET /projects/project-1/questions',
      'GET /projects/project-1/sources/source-3/question-generations',
    ]);
    expect(questionRequests()).toHaveLength(1);
  });

  it('d. reloads the questions when the learner re-selects the same source', async () => {
    await openQuestions();
    log = [];

    await selectSource(appSource.id);

    expect(log).toEqual([
      'GET /projects/project-1/sources/source-1',
      'GET /projects/project-1/sources/source-1/chunks',
      'GET /projects/project-1/questions',
    ]);
    expect(questionRequests()).toHaveLength(1);
  });

  it('e. loads the questions on a project switch and again when its latest source becomes active', async () => {
    await openQuestions();
    log = [];

    await selectProject(secondAppProject.id);

    expect(log).toEqual([
      'GET /projects/project-2/sources',
      'GET /projects/project-2/questions',
      'GET /projects/project-2/wrong-answers',
      'GET /projects/project-2/practice-sessions',
      'GET /projects/project-2/sources/source-2/question-jobs',
      'GET /projects/project-2/sources/source-2',
      'GET /projects/project-2/sources/source-2/chunks',
      'GET /projects/project-2/questions',
      'GET /projects/project-2/sources/source-2/question-generations',
    ]);
    expect(questionRequests()).toHaveLength(2);
  });
});

function pathOf(url: string): string {
  return new URL(url, 'http://cert-prep.test').pathname;
}
