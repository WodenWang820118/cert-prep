import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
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
  emptyWrongAnswerSummary,
} from '../testing';
import { OperationStore } from '../data';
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

  it('renders grouped human task navigation with route-backed page links', () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const studyNav = compiled.querySelector<HTMLElement>(
      'nav[aria-label="Study pages"]',
    );
    expect(compiled.querySelector('h1')?.textContent).toContain('Cert Prep');
    expect(compiled.textContent).toContain('Create project');
    expect(apiClient.llmDevicePreference).not.toHaveBeenCalled();
    expect(
      Array.from(
        studyNav?.querySelectorAll<HTMLElement>('[role="group"]') ?? [],
      ).map((group) =>
        group.querySelector('.workbench-section-label')?.textContent?.trim(),
      ),
    ).toEqual(['Build', 'Practice', 'Review']);
    expect(
      Array.from(
        studyNav?.querySelectorAll<HTMLElement>('[role="group"]') ?? [],
      ).map((group) =>
        Array.from(group.querySelectorAll('a')).map((link) =>
          link.textContent?.trim(),
        ),
      ),
    ).toEqual([
      ['Questions', 'Capture Workbench'],
      ['Whole source', 'Random draw'],
      ['Wrong-answer summary', 'Wrong-answer retry'],
    ]);
    expect(studyNav?.querySelector('a[href="/runtime"]')).toBeNull();
    expect(linkByText(compiled, 'Wrong-answer retry')).not.toBeNull();

    router.navigateByUrl('/questions');
    fixture.detectChanges();
    TestBed.tick();
    return vi
      .waitFor(() => {
        fixture.detectChanges();
        expect(compiled.textContent).not.toContain('Python 3.13.5');
        expect(compiled.textContent).not.toContain(
          'Reasoning model: reasoner:7b',
        );
        expect(
          compiled.querySelector('[aria-label="Runtime status"]'),
        ).toBeNull();
        expect(compiled.textContent).toContain('Source files');
        expect(compiled.querySelector('app-questions-panel h2')?.textContent).toBe('Questions');
        expect(
          compiled.querySelector('.workbench-main')?.textContent,
        ).not.toContain('Wrong-answer retry');
        expect(
          linkByText(compiled, 'Questions')?.getAttribute('aria-current'),
        ).toBe('page');
      })
      .then(() => {
        router.navigateByUrl('/whole-source');
        fixture.detectChanges();
        TestBed.tick();
        return vi.waitFor(() => {
          fixture.detectChanges();
          expect(
            compiled.querySelector('#practice-setup-title')?.textContent?.trim(),
          ).toBe('Source');
          expect(compiled.textContent).toContain('security.pdf');
          expect(compiled.textContent).toContain('Start whole source');
          expect(compiled.textContent).not.toContain('Source files');
        });
      })
      .then(() => {
        router.navigateByUrl('/random-draw');
        fixture.detectChanges();
        TestBed.tick();
        return vi.waitFor(() => {
          fixture.detectChanges();
          expect(compiled.textContent).toContain('Random draw');
          expect(compiled.textContent).toContain('Start random draw');
        });
      })
      .then(() => {
        router.navigateByUrl('/wrong-answers/summary');
        fixture.detectChanges();
        TestBed.tick();
        return vi.waitFor(() => {
          fixture.detectChanges();
          expect(compiled.textContent).toContain('Project weakness analysis');
          expect(
            compiled.querySelector('.workbench-main')?.textContent,
          ).not.toContain('Wrong-answer retry');
        });
      })
      .then(() => {
        router.navigateByUrl('/wrong-answer-retry');
        fixture.detectChanges();
        TestBed.tick();
        return vi.waitFor(() => {
          fixture.detectChanges();
          expect(compiled.textContent).toContain('Wrong-answer retry');
        });
      });
  });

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

  it('switches every shell text and the page title with the language select', async () => {
    const fixture = TestBed.createComponent(App);
    const compiled = fixture.nativeElement as HTMLElement;
    TestBed.inject(Router).navigateByUrl('/questions');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(document.title).toBe('Questions - Cert Prep');
    });
    const select = compiled.querySelector<HTMLSelectElement>('header select');
    expect(select?.value).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    if (select === null) throw new Error('Expected the language select.');

    select.value = 'zh-Hant';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(document.documentElement.lang).toBe('zh-Hant');
    expect(document.title).toBe('題目 - Cert Prep');
    expect(linkByText(compiled, '隨機抽題')).not.toBeNull();
    expect(buttonByText(compiled, '管理執行環境')).not.toBeNull();
    expect(buttonByText(compiled, '建立專案')).not.toBeNull();
    expect(compiled.textContent).not.toContain('Random draw');
    expect(localStorage.getItem('certPrepLanguage')).toBe('zh-Hant');
  });

  it('has no controls without a function and exposes packaged legal links', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelectorAll('header button:disabled')).toHaveLength(0);

    const footerLinks = Array.from(
      compiled.querySelectorAll<HTMLAnchorElement>('footer nav a'),
    );
    expect(footerLinks.map((link) => link.textContent?.trim())).toEqual([
      'Documentation',
      'Privacy Policy',
      'License',
      'Third-Party Notices',
      'Changelog',
    ]);
    for (const link of footerLinks) {
      expect(link.getAttribute('href')).toMatch(/^legal\//);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener');
    }
  });

  it('identifies the unsigned public alpha and exposes verification guidance', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const aboutButton = buttonByLabel(compiled, 'About Cert Prep');
    expect(aboutButton?.disabled).toBe(false);
    aboutButton?.click();
    fixture.detectChanges();

    const dialog = compiled.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.textContent).toContain('unsigned_public_alpha');
    expect(dialog?.textContent).toContain('Cert Prep 0.1.0-alpha.1');
    expect(dialog?.textContent).toContain('SmartScreen');
    expect(dialog?.textContent).toContain('SHA-256');
    expect(dialog?.textContent).toContain(
      'Source files, generated questions, practice answers',
    );
    if (dialog === null) {
      throw new Error('Expected the About dialog to be open.');
    }

    buttonByLabel(dialog, 'Close About Cert Prep')?.click();
    fixture.detectChanges();
    expect(compiled.querySelector('[role="dialog"]')).toBeNull();
  });

  it('renders the runtime route before a project exists', () => {
    apiClient.listProjects.mockReturnValueOnce(of({ items: [] }));
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    router.navigateByUrl('/runtime');
    fixture.detectChanges();
    TestBed.tick();
    return vi.waitFor(() => {
      fixture.detectChanges();
      expect(router.url).toBe('/runtime');
      expect(compiled.textContent).toContain('Manage runtime');
      expect(apiClient.llmDevicePreference).toHaveBeenCalledTimes(1);
      expect(compiled.querySelector('app-runtime-device-section')).toBeNull();
      expect(compiled.textContent).toContain('Python backend');
      expect(
        compiled.querySelector('[aria-label="Close runtime manager"]'),
      ).toBeNull();
      expect(buttonByText(compiled, 'Cancel')).toBeNull();
      expect(compiled.textContent).not.toContain('Select or create a project.');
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

    router.navigateByUrl('/capture');
    fixture.detectChanges();
    TestBed.tick();
    return vi.waitFor(() => {
      fixture.detectChanges();
      expect(router.url).toBe('/capture');
      expect(compiled.textContent).toContain('Capture Workbench');
      expect(compiled.querySelector('capture-workbench')).not.toBeNull();
      expect(compiled.textContent).not.toContain(
        'Install the Python backend runtime',
      );
    });
  });

  it('opens the topbar runtime manager as an accessible modal dialog', () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    const initialUrl = router.url;

    const manageRuntimeButton = buttonByText(compiled, 'Manage runtime');
    expect(manageRuntimeButton).not.toBeNull();

    manageRuntimeButton?.focus();
    manageRuntimeButton?.click();
    fixture.detectChanges();
    TestBed.tick();
    return vi
      .waitFor(() => {
        const dialog = compiled.querySelector<HTMLElement>('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.getAttribute('aria-modal')).toBe('true');
        expect(dialog?.getAttribute('aria-labelledby')).toBe(
          'runtime-manager-modal-title',
        );
        expect(
          compiled.querySelector('#runtime-manager-modal-title')?.textContent,
        ).toContain('Manage runtime');
        expect(router.url).toBe(initialUrl);
        expect(document.activeElement).toBe(
          dialog?.querySelector('[aria-label="Close runtime manager"]'),
        );
        expect(
          dialog
            ?.querySelector('.runtime-manager-backdrop')
            ?.getAttribute('tabindex'),
        ).toBe('-1');
      })
      .then(() => {
        const dialog = compiled.querySelector<HTMLElement>('[role="dialog"]');
        dialog?.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
        );
        fixture.detectChanges();
        expect(compiled.querySelector('[role="dialog"]')).toBeNull();
      });
  });
});

function linkByText(root: ParentNode, text: string): HTMLAnchorElement | null {
  return (
    Array.from(root.querySelectorAll('a')).find((link) =>
      link.textContent?.includes(text),
    ) ?? null
  );
}

function buttonByLabel(
  root: ParentNode,
  label: string,
): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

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
    listProjects: vi.fn().mockReturnValue(of({ items: [appProject] })),
    listSources: vi.fn().mockReturnValue(of({ items: [appSource] })),
    getSource: vi.fn().mockReturnValue(of(appSource)),
    listSourceChunks: vi.fn().mockReturnValue(of({ items: [] })),
    listQuestions: vi
      .fn()
      .mockReturnValue(of({ items: [editableAppQuestion] })),
    listWrongAnswers: vi.fn().mockReturnValue(of({ items: [] })),
    summarizeWrongAnswers: vi
      .fn()
      .mockReturnValue(of(emptyWrongAnswerSummary())),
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
