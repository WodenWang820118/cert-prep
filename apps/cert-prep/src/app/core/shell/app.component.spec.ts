import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { NEVER, of, throwError } from 'rxjs';
import { provideRouter, Router, TitleStrategy } from '@angular/router';
import { App } from './app.component';
import { appRoutes } from './app-routes.constants';
import { PageTitleStrategy } from './page-title.strategy';
import { CERT_PREP_API } from '../data';
import {
  appSource,
  appProject,
  buttonByText,
  editableAppQuestion,
  availableLlmHealth,
  backendHealth,
} from '../testing';
import { OperationStore } from '../data';
import { ProjectStore } from '../../projects/data';
import { provideCertPrepHttpResourceClientFake } from '../testing';
import { CaptureRuntimePreflightStore } from '../../capture/data';

describe('App', () => {
  let apiClient: ReturnType<typeof createApiClient>;

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    apiClient = createApiClient();

    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        { provide: CERT_PREP_API, useValue: apiClient },
        provideCertPrepHttpResourceClientFake(apiClient),
        provideRouter(appRoutes),
        { provide: TitleStrategy, useClass: PageTitleStrategy },
      ],
    });
  });

  it('leaves the page where it is while an answer is on its way', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.autoDetectChanges();
    const strip = () =>
      (fixture.nativeElement as HTMLElement).querySelector('.workbench-message-strip');
    await vi.waitFor(() => expect(strip()).toBeNull());
    const operations = TestBed.inject(OperationStore);

    for (const answeredAtOnce of ['attempt', 'answer-look'] as const) {
      const answer = operations
        .run(answeredAtOnce, 'Done', () => NEVER)
        .subscribe();
      TestBed.tick();
      expect(strip()).toBeNull();
      answer.unsubscribe();
    }
    const start = operations.run('session', 'Done', () => NEVER).subscribe();
    TestBed.tick();
    expect(strip()?.textContent).toContain('Working');
    start.unsubscribe();
  });

  it('leads to every page and marks its destination', async () => {
    TestBed.overrideProvider(CaptureRuntimePreflightStore, {
      useValue: fakeCaptureRuntimePreflightStore(),
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(apiClient.llmDevicePreference).not.toHaveBeenCalled();

    const pages: readonly (readonly [string, string, string, string])[] = [
      ['/sources', '/sources', 'Sources', 'Source files'],
      ['/sources/capture', '/sources', 'Capture Workbench', 'Capture Runtime'],
      ['/practice', '/practice', 'What will you practise today?', 'Start practice'],
      ['/mistakes', '/mistakes', 'Mistakes', 'There are no mistakes.'],
      ['/settings', '/settings', 'Settings', 'Python backend'],
    ];
    for (const [url, destination, heading, content] of pages) {
      await router.navigateByUrl(url);
      await vi.waitFor(() => {
        fixture.detectChanges();
        TestBed.tick();
        expect(compiled.querySelector('main h1')?.textContent).toBe(heading);
        expect(compiled.querySelector('main')?.textContent).toContain(content);
      });
      expect(router.url).toBe(url);
      expect(
        Array.from(compiled.querySelectorAll('header [aria-current="page"]')).map(
          (link) => link.getAttribute('href'),
        ),
      ).toEqual([destination]);
    }
    expect(compiled.querySelectorAll('h1')).toHaveLength(1);
  });

  it.each(['/', '/questions', '/whole-source', '/runtime', '/capture', '/mistakes/summary', '/unknown'])(
    'opens the practice for the address %s',
    async (url) => {
      const fixture = TestBed.createComponent(App);
      fixture.detectChanges();
      await TestBed.inject(Router).navigateByUrl(url);
      expect(TestBed.inject(Router).url).toBe('/practice');
    },
  );

  it('does not render routine operation success as a global strip', () => {
    const fixture = TestBed.createComponent(App);
    const operations = TestBed.inject(OperationStore);
    operations.status.set('Project saved');
    fixture.detectChanges();

    const status = (fixture.nativeElement as HTMLElement).querySelector(
      '[role="status"]',
    );
    expect(status).toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain(
      'Project saved',
    );
  });

  it('starts in the saved language', () => {
    localStorage.setItem('certPrepLanguage', 'zh-Hant');
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(document.documentElement.lang).toBe('zh-Hant');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('header nav')?.textContent,
    ).toContain('錯題');
  });

  it('switches every shell text and the page title with the language select', async () => {
    const fixture = TestBed.createComponent(App);
    const compiled = fixture.nativeElement as HTMLElement;
    TestBed.inject(Router).navigateByUrl('/settings');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(document.title).toBe('Settings - Cert Prep');
      expect(compiled.querySelector('main h1')?.textContent).toBe('Settings');
    });
    const select = compiled.querySelector<HTMLSelectElement>(
      'select[aria-labelledby="language-label"]',
    );
    expect(select?.value).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    if (select === null) throw new Error('Expected the language select.');

    select.value = 'zh-Hant';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(document.documentElement.lang).toBe('zh-Hant');
    expect(document.title).toBe('設定 - Cert Prep');
    expect(compiled.querySelector('main h1')?.textContent).toBe('設定');
    expect(
      Array.from(compiled.querySelectorAll('header nav a')).map((link) =>
        link.firstChild?.textContent?.trim(),
      ),
    ).toEqual(['教材', '練習', '錯題', '設定']);
    expect(compiled.textContent).not.toContain('Mistakes');
    expect(localStorage.getItem('certPrepLanguage')).toBe('zh-Hant');
  });

  it('has only the form for a project until there is one, and opens the page with it', async () => {
    apiClient.listProjects.mockReturnValue(of({ items: [] }));
    const fixture = TestBed.createComponent(App);
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/practice');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(compiled.querySelector('main form')).not.toBeNull();
    });
    expect(compiled.querySelector('main h1')?.textContent).toBe('Create project');
    expect(compiled.querySelector('main')?.textContent).not.toContain('Start random draw');
    expect(compiled.querySelector('header select')).toBeNull();

    apiClient.createProject.mockReturnValue(of(appProject));
    TestBed.inject(ProjectStore).setProjectName(appProject.name);
    fixture.detectChanges();
    compiled.querySelector('main form')?.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => {
      fixture.detectChanges();
      TestBed.tick();
      expect(compiled.querySelector('main h1')?.textContent).toBe('What will you practise today?');
    });
    expect(compiled.querySelector<HTMLSelectElement>('header select')?.value).toBe(appProject.id);
    expect(document.activeElement).toBe(compiled.querySelector('main'));
  });

  it('says that the projects could not be loaded instead of asking for a new one', async () => {
    apiClient.listProjects.mockReturnValueOnce(throwError(() => new Error('offline')));
    const fixture = TestBed.createComponent(App);
    const compiled = fixture.nativeElement as HTMLElement;
    document.body.append(compiled);
    fixture.detectChanges();
    await TestBed.inject(Router).navigateByUrl('/practice');
    await vi.waitFor(() => {
      fixture.detectChanges();
      TestBed.tick();
      expect(compiled.querySelector('main')?.textContent).toContain('The projects could not be loaded.');
    });
    expect(compiled.querySelector('main form')).toBeNull();

    buttonByText(compiled, 'Load again')?.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      TestBed.tick();
      expect(compiled.querySelector('main h1')?.textContent).toBe('What will you practise today?');
    });
    expect(TestBed.inject(ProjectStore).selectedProjectId()).toBe(appProject.id);
  });

  it('renders the settings before a project exists', () => {
    apiClient.listProjects.mockReturnValueOnce(of({ items: [] }));
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    router.navigateByUrl('/settings');
    fixture.detectChanges();
    TestBed.tick();
    return vi.waitFor(() => {
      fixture.detectChanges();
      expect(router.url).toBe('/settings');
      expect(compiled.textContent).toContain('Manage runtime');
      expect(apiClient.llmDevicePreference).toHaveBeenCalledTimes(1);
      expect(compiled.querySelector('app-runtime-device-section')).toBeNull();
      expect(compiled.textContent).toContain('Python backend');
      expect(compiled.querySelector('main form')).toBeNull();
    });
  });

  it('renders the capture workbench without backend readiness', () => {
    const api = createApiClient();
    api.health.mockReturnValue(of({ ...backendHealth(), status: 'offline' }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        provideCertPrepHttpResourceClientFake(api),
        provideRouter(appRoutes),
        {
          provide: CaptureRuntimePreflightStore,
          useValue: fakeCaptureRuntimePreflightStore(),
        },
      ],
    });

    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    router.navigateByUrl('/sources/capture');
    fixture.detectChanges();
    TestBed.tick();
    return vi.waitFor(() => {
      fixture.detectChanges();
      expect(router.url).toBe('/sources/capture');
      expect(compiled.textContent).toContain('Capture Workbench');
      expect(compiled.querySelector('capture-workbench')).not.toBeNull();
      expect(compiled.textContent).not.toContain(
        'Install the Python backend runtime',
      );
    });
  });
});

function createApiClient() {
  return {
    health: vi.fn().mockReturnValue(
      of({
        ...backendHealth(),
      }),
    ),
    llmHealth: vi.fn().mockReturnValue(of(availableLlmHealth())),
    llmDevicePreference: vi
      .fn()
      .mockReturnValue(
        throwError(() => new Error('Device preference unavailable')),
      ),
    llmRequirements: vi.fn().mockReturnValue(of({ items: [] })),
    startLlmInstallation: vi.fn(),
    getLlmInstallation: vi.fn(),
    createProject: vi.fn(),
    listProjects: vi.fn().mockReturnValue(of({ items: [appProject] })),
    listSources: vi.fn().mockReturnValue(of({ items: [appSource] })),
    getSource: vi.fn().mockReturnValue(of(appSource)),
    listSourceChunks: vi.fn().mockReturnValue(of({ items: [] })),
    listUnfinishedManualQuestionGenerations: vi.fn().mockReturnValue(of({ items: [] })),
    listSourceQuestionJobs: () => of({ items: [] }),
    listQuestions: vi
      .fn()
      .mockReturnValue(of({ items: [editableAppQuestion] })),
    listWrongAnswers: vi.fn().mockReturnValue(of({ items: [] })),
  };
}

function fakeCaptureRuntimePreflightStore() {
  return {
    status: signal('ready'),
    canImport: signal(true),
    isLoading: signal(false),
    error: signal<string | null>(null),
    gpuAccelerationMessage: signal('OCR acceleration enabled (DirectML).'),
    cpuFallbackNotice: signal<string | null>(null),
    retry: vi.fn(),
    load: vi.fn().mockReturnValue(of(null)),
  };
}
