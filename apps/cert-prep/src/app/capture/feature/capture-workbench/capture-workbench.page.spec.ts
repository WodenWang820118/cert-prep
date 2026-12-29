import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CURRENT_LANGUAGE } from '../../../core/domain';
import { computed, signal } from '@angular/core';
import type { SourceRead } from '@cert-prep/api';
import { CAPTURE_RUNTIME_VERSION } from '@cert-prep/capture-runtime-version';
import { of, Subject } from 'rxjs';
import type { CaptureCompletedEvent } from '@gx-capture/capture-workbench-ui';
import { ProjectStore } from '../../../projects/data';
import {
  SourceLibraryStore,
  SourceProcessingStore,
} from '../../../source-library/data';
import { DesktopRuntimeStore } from '../../../runtime/data';
import { DesktopRuntimeBridgeService } from '../../../runtime/data/desktop-runtime-bridge.service';
import { CertPrepRuntimeConfig } from '../../../core/data';
import { CertPrepCaptureClient } from '../../data';
import { CaptureWorkbenchPage } from './capture-workbench.page';
import { CaptureRuntimePreflightStore } from '../../data';

describe('CaptureWorkbenchPage', () => {
  const activeSource = signal<SourceRead | null>(null);
  const selectedProjectId = signal<string | null>(null);
  let captureClient: {
    sourceIdForSha256: ReturnType<typeof vi.fn>;
    extractionProvenanceForSourceSha256: ReturnType<typeof vi.fn>;
    getSourceMarkdown: ReturnType<typeof vi.fn>;
  };
  let refreshSource: ReturnType<typeof vi.fn>;
  let loadLatestSource: ReturnType<typeof vi.fn>;
  let preflightStore: ReturnType<typeof fakePreflightStore>;

  beforeEach(() => {
    activeSource.set(null);
    selectedProjectId.set(null);
    captureClient = {
      sourceIdForSha256: vi.fn().mockReturnValue(null),
      extractionProvenanceForSourceSha256: vi.fn().mockReturnValue(null),
      getSourceMarkdown: vi.fn().mockReturnValue(of(new Blob(['# scan']))),
    };
    refreshSource = vi.fn();
    loadLatestSource = vi.fn();
    preflightStore = fakePreflightStore('gpu');
    TestBed.configureTestingModule({
      imports: [CaptureWorkbenchPage],
      providers: [
        provideRouter([]),
        {
          provide: CertPrepCaptureClient,
          useValue: captureClient,
        },
        {
          provide: ProjectStore,
          useValue: { selectedProjectId },
        },
        {
          provide: SourceLibraryStore,
          useValue: { activeSource, loadLatestSource },
        },
        { provide: SourceProcessingStore, useValue: { refreshSource } },
        { provide: CaptureRuntimePreflightStore, useValue: preflightStore },
      ],
    });
  });

  it.each([
    ['runtime_unavailable', 'Capture Runtime unavailable'],
    ['registering', 'Registering Capture Workbench'],
    ['ready', 'Element registered'],
    ['error', 'Capture Workbench could not start'],
  ] as const)('displays a readable label for %s', (state, expected) => {
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    const page = fixture.componentInstance as unknown as {
      registrationState: { set(value: typeof state): void };
    };
    page.registrationState.set(state);
    fixture.detectChanges();

    const badge = fixture.nativeElement.querySelector('[data-state]') as HTMLElement;
    expect(badge.textContent?.trim()).toBe(expected);
    expect(badge.textContent?.trim()).not.toBe(state);
    expect(badge.textContent).not.toContain('_');
  });

  it('renders the Capture Workbench surface with the real client contract', async () => {
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Capture Workbench',
    );
    expect(
      fixture.nativeElement.querySelector('capture-workbench'),
    ).not.toBeNull();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Element registered');
    });
    expect(
      fixture.nativeElement.querySelector('capture-workbench').config,
    ).toMatchObject({
      enabledSources: ['pdf', 'image'],
      structuringMode: 'host',
      hostStructuringOwner: 'component',
      hostManagedHandshake: true,
      showRuntimeSetup: false,
      reviewBeforeCommit: true,
      reviewEditable: true,
    });
    expect(
      fixture.nativeElement.querySelector('capture-workbench')
        .structuringProvider,
    ).toBe(captureClient);
    expect(fixture.nativeElement.textContent).toContain(
      'PDF and image sources are processed',
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="ocr-compute-status"]'),
    ).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain(
      'OCR acceleration enabled (DirectML).',
    );
    expect(fixture.nativeElement.textContent).not.toContain('in-memory');
  });

  it('gives the element its language, and the new one after a switch', async () => {
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    fixture.detectChanges();
    const element = () =>
      fixture.nativeElement.querySelector('capture-workbench');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(element().config).toMatchObject({
        locale: 'en',
        labels: { confirmReview: 'Confirm capture' },
      });
    });

    TestBed.inject(CURRENT_LANGUAGE).set('zh-Hant');
    fixture.detectChanges();

    expect(element().config).toMatchObject({
      locale: 'zh-TW',
      labels: { confirmReview: '確認並儲存' },
    });
    expect(fixture.nativeElement.querySelector('h1').textContent).toBe(
      '擷取教材',
    );
  });

  it('offers no recordings because capture review accepts PDF and image only', async () => {
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Element registered');
    });

    const { enabledSources } = fixture.nativeElement.querySelector(
      'capture-workbench',
    ).config as { enabledSources: string[] };
    expect(enabledSources).toEqual(['pdf', 'image']);
    expect(enabledSources).not.toContain('audio');
    expect(enabledSources).not.toContain('recording');
    expect(fixture.nativeElement.textContent).not.toContain('speech recognition');
    const status = fixture.nativeElement.querySelector(
      '.capture-status',
    ) as HTMLElement;
    expect(status.textContent).toContain('Capture Workbench is ready.');
    expect(status.textContent).toContain('Import recordings on the Sources page.');
  });

  it('waits for the custom element view before configuring a defined component', async () => {
    const ready = signal(false);
    TestBed.overrideProvider(DesktopRuntimeStore, {
      useValue: {
        isDesktop: signal(true),
        captureRuntimeStatus: signal(captureRuntimeStatus('running')),
        isCaptureRuntimeReady: ready,
        canInstallCaptureRuntime: signal(false),
        canStartCaptureRuntime: signal(false),
        isCaptureRuntimeInstallActive: signal(false),
        loadCaptureRuntime: vi
          .fn()
          .mockReturnValue(of(captureRuntimeStatus('running'))),
      },
    });
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    const page = fixture.componentInstance as unknown as {
      registerCaptureWorkbench(): void;
      registrationState(): string;
    };

    page.registerCaptureWorkbench();
    await fixture.whenStable();
    expect(page.registrationState()).toBe('registering');

    ready.set(true);
    fixture.detectChanges();

    expect(page.registrationState()).toBe('ready');
    expect(
      fixture.nativeElement.querySelector('capture-workbench').config,
    ).toMatchObject({
      enabledSources: ['pdf', 'image'],
      showRuntimeSetup: false,
    });
  });

  it('shows the CPU fallback notice before mounting the import surface', async () => {
    TestBed.overrideProvider(CaptureRuntimePreflightStore, {
      useValue: fakePreflightStore('cpu-fallback'),
    });
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    fixture.detectChanges();

    expect(
      fixture.nativeElement
        .querySelector('[data-testid="ocr-compute-notice"]')
        ?.getAttribute('data-variant'),
    ).toBe('attention');
    expect(fixture.nativeElement.textContent).toContain(
      'no compatible GPU/DML, CPU may be slower',
    );
    expect(
      fixture.nativeElement.querySelector('[data-testid="ocr-compute-status"]'),
    ).toBeNull();
    const html = fixture.nativeElement.innerHTML as string;
    expect(html.indexOf('ocr-compute-notice')).toBeLessThan(
      html.indexOf('<capture-workbench'),
    );
  });

  it('keeps import blocked and surfaces a preflight authentication error', () => {
    const failedPreflight = fakePreflightStore('error');
    TestBed.overrideProvider(CaptureRuntimePreflightStore, {
      useValue: failedPreflight,
    });
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Capture Runtime authentication failed.',
    );
    expect(fixture.nativeElement.querySelector('capture-workbench')).toBeNull();
    const retry = fixture.nativeElement.querySelector('button') as
      | HTMLButtonElement
      | null;
    retry?.click();
    expect(failedPreflight.retry).toHaveBeenCalledTimes(1);
  });

  it('waits for an explicit Capture Runtime install before configuring the desktop capture client', () => {
    const captureRuntimeStatus = signal({
      kind: 'capture_runtime',
      label: 'Capture Runtime',
      available: false,
      running: false,
      status: 'missing',
      detail: 'Capture Runtime is not installed.',
      unavailableReason: 'capture_runtime_missing',
      version: null,
      installedPath: null,
      baseUrl: null,
      token: null,
      jobId: null,
      completed: null,
      total: null,
      error: null,
    });
    const installCaptureRuntime = vi.fn();
    TestBed.overrideProvider(DesktopRuntimeStore, {
      useValue: {
        isDesktop: signal(true),
        captureRuntimeStatus,
        isCaptureRuntimeReady: computed(() => false),
        canInstallCaptureRuntime: computed(() => true),
        canStartCaptureRuntime: computed(() => false),
        captureRuntimeInstallStarting: signal(false),
        isCaptureRuntimeInstallActive: signal(false),
        loadCaptureRuntime: vi.fn().mockReturnValue(of(captureRuntimeStatus())),
        installCaptureRuntime,
      },
    });
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);

    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'Capture Runtime is not installed.',
    );
    const root = fixture.nativeElement as HTMLElement;
    const install = Array.from(
      root.querySelectorAll<HTMLButtonElement>('button'),
    ).find((button) => button.textContent?.includes('Install Capture Runtime'));
    expect(install).toBeDefined();
    expect(root.querySelector('capture-workbench')).toBeNull();
    install?.click();
    expect(installCaptureRuntime).toHaveBeenCalledTimes(1);
  });

  it('does not mount or configure Capture Workbench while desktop status is pending', () => {
    const pendingStatus = new Subject();
    const invoke = vi.fn().mockReturnValue(pendingStatus);
    TestBed.overrideProvider(DesktopRuntimeBridgeService, {
      useValue: {
        isDesktop: () => true,
        invoke,
      },
    });
    TestBed.overrideProvider(CertPrepRuntimeConfig, {
      useValue: { invalidateBackendConfig: vi.fn() },
    });
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);

    fixture.detectChanges();

    const root = fixture.nativeElement as HTMLElement;
    expect(invoke).toHaveBeenCalledWith('capture_runtime_status');
    expect(root.textContent).toContain(
      'Checking Capture Runtime availability.',
    );
    expect(root.querySelector('capture-workbench')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
  });

  it('shows and downloads Markdown only after the saved PDF is ready', async () => {
    activeSource.set({
      id: 'source-1',
      project_id: 'project-1',
      filename: 'scan.pdf',
      status: 'ready',
      source_kind: 'pdf',
      chunks_count: 46,
    } as SourceRead);
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    const page = fixture.componentInstance as unknown as {
      lastCompleted: { set(value: CaptureCompletedEvent): void };
      downloadMarkdown(): void;
    };
    page.lastCompleted.set({
      taskId: 'task-1',
      document: {
        source: { fileName: 'scan.pdf', bytes: 4 },
        schemaVersion: '2',
        blocks: [{}],
        structuringEngine: { device: null, deviceName: null },
      },
    } as unknown as CaptureCompletedEvent);
    fixture.detectChanges();

    const createObjectUrl = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:markdown');
    const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL');
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    expect(fixture.nativeElement.textContent).toContain('Download Markdown');
    page.downloadMarkdown();
    await fixture.whenStable();

    expect(captureClient.getSourceMarkdown).toHaveBeenCalledWith(
      'project-1',
      'source-1',
    );
    expect(createObjectUrl).toHaveBeenCalledWith(expect.any(Blob));
    expect(anchorClick).toHaveBeenCalled();
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:markdown');
  });

  it.each([
    ['cuda', 'NVIDIA GeForce RTX 4060', 'cuda (NVIDIA GeForce RTX 4060)'],
    ['cpu', null, 'cpu'],
    [null, undefined, 'Unknown'],
  ])('shows structuring device %s and nullable adapter %s', (device, deviceName, expected) => {
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    const page = fixture.componentInstance as unknown as {
      lastCompleted: { set(value: CaptureCompletedEvent): void };
    };
    page.lastCompleted.set({ taskId: 'task-device', document: {
      source: { fileName: 'scan.pdf', bytes: 4 }, schemaVersion: '2', blocks: [{}],
      structuringEngine: { device, deviceName },
    } } as unknown as CaptureCompletedEvent);
    fixture.detectChanges();
    const deviceText = fixture.nativeElement.querySelector('[data-testid="structuring-device"]')
      .textContent.replace(/\s+/g, ' ').trim();
    expect(deviceText).toBe(expected);
  });

  it.each(['recorded', 'reconstructed'])('shows %s extraction provenance', (status) => {
    captureClient.extractionProvenanceForSourceSha256.mockReturnValue({ status });
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    const page = fixture.componentInstance as unknown as {
      lastCompleted: { set(value: CaptureCompletedEvent): void };
    };
    page.lastCompleted.set({
      taskId: 'task-provenance',
      document: {
        source: { fileName: 'source.pdf', bytes: 4, sha256: 'fixture-digest' },
        schemaVersion: '2',
        blocks: [],
        structuringEngine: null,
      },
    } as unknown as CaptureCompletedEvent);
    fixture.detectChanges();

    expect(captureClient.extractionProvenanceForSourceSha256)
      .toHaveBeenCalledWith('fixture-digest');
    expect(fixture.nativeElement.textContent).toContain(status);
  });

  it('refreshes the saved source after Capture Workbench completion', () => {
    selectedProjectId.set('project-1');
    captureClient.sourceIdForSha256.mockReturnValue('source-1');
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    const page = fixture.componentInstance as unknown as {
      onCompleted(event: Event): void;
    };

    page.onCompleted(
      new CustomEvent('capture-completed', {
        detail: {
          taskId: 'task-1',
          document: {
            source: {
              sha256: 'a'.repeat(64),
              fileName: 'scan.pdf',
            },
            blocks: [{}],
          },
        },
      }),
    );

    expect(refreshSource).toHaveBeenCalledWith(
      'project-1',
      'source-1',
    );
    expect(loadLatestSource).toHaveBeenCalledWith('project-1');
  });

  it('shows the localized completed status for blank pages with no retry or download', () => {
    activeSource.set({
      id: 'source-blank',
      project_id: 'project-1',
      filename: 'blank.pdf',
      status: 'ready',
      source_kind: 'pdf',
      chunks_count: 1,
    } as SourceRead);
    const fixture = TestBed.createComponent(CaptureWorkbenchPage);
    fixture.detectChanges();
    const page = fixture.componentInstance as unknown as { onCompleted(event: Event): void };
    page.onCompleted(new CustomEvent('capture-completed', {
      detail: {
        taskId: 'blank-pdf',
        document: {
          source: { sha256: 'a'.repeat(64), fileName: 'blank.pdf', bytes: 4 },
          schemaVersion: '2',
          blocks: [],
          structuringEngine: null,
        },
      },
    }));
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('[role="status"]')?.textContent).toContain('No text was recognized.');
    expect(root.querySelector('[data-testid="structuring-device"]')).toBeNull();
    expect(root.textContent).toContain('Cert Prep status');
    expect(root.textContent).not.toContain('Waiting for saved source refresh');
    expect(root.textContent).not.toMatch(/Retry|Download Markdown/);
  });
});

function captureRuntimeStatus(status: 'missing' | 'running') {
  const running = status === 'running';
  return {
    kind: 'capture_runtime',
    label: 'Capture Runtime',
    available: running,
    running,
    status,
    detail: `Capture Runtime is ${status}.`,
    unavailableReason: running ? null : 'capture_runtime_missing',
    version: CAPTURE_RUNTIME_VERSION,
    installedPath: null,
    baseUrl: null,
    token: null,
    jobId: null,
    completed: null,
    total: null,
    error: null,
  };
}

function fakePreflightStore(
  mode: 'gpu' | 'cpu-fallback' | 'error',
) {
  const isError = mode === 'error';
  return {
    status: signal(isError ? 'error' : 'ready'),
    canImport: signal(!isError),
    isLoading: signal(false),
    error: signal(isError ? 'Capture Runtime authentication failed.' : null),
    gpuAccelerationMessage: signal(
      mode === 'gpu' ? 'OCR acceleration enabled (DirectML).' : null,
    ),
    cpuFallbackNotice: signal(
      mode === 'cpu-fallback'
        ? 'no compatible GPU/DML, CPU may be slower'
        : null,
    ),
    retry: vi.fn(),
    load: vi.fn().mockReturnValue(of(null)),
  };
}
