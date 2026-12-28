import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  inject,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  signal,
} from '@angular/core';
import {
  CAPTURE_WORKBENCH_CUSTOM_EVENTS,
  defineCaptureWorkbenchElement,
  resolveCaptureWorkbenchMessages,
  type CaptureCompletedEvent,
  type CaptureWorkbenchElement,
} from '@gx-capture/capture-workbench-ui';
import { Subscription } from 'rxjs';
import { ProjectStore } from '../../../projects/data';
import { SourceImportStore } from '../../../source-library/data';
import { CertPrepCaptureClient } from '../../data';
import { DesktopRuntimeStore } from '../../../runtime/data';
import { CaptureRuntimePreflightStore } from '../../data';
import {
  AppIconComponent,
  ButtonComponent,
  PageHeadComponent,
} from '../../../core/ui';
import { HlmAlert } from '@spartan-ng/helm/alert';
import { HlmBadge } from '@spartan-ng/helm/badge';
import { HlmEmpty } from '@spartan-ng/helm/empty';

@Component({
  selector: 'app-capture-page',
  imports: [AppIconComponent, ButtonComponent, PageHeadComponent, HlmAlert, HlmBadge, HlmEmpty],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './capture-workbench.page.html',
  styleUrl: './capture-workbench.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CaptureWorkbenchPage implements AfterViewInit, OnDestroy {
  private captureWorkbench?: ElementRef<CaptureWorkbenchElement>;
  private captureWorkbenchDefined = false;

  @ViewChild('captureWorkbench')
  private set captureWorkbenchView(
    element: ElementRef<CaptureWorkbenchElement> | undefined,
  ) {
    this.captureWorkbench = element;
    this.configureElementWhenReady();
  }

  protected readonly client = inject(CertPrepCaptureClient);
  private readonly projects = inject(ProjectStore);
  protected readonly sourceImport = inject(SourceImportStore);
  protected readonly registrationState = signal<
    'runtime_unavailable' | 'registering' | 'ready' | 'error'
  >('runtime_unavailable');
  protected readonly registrationStatusLabel = computed(() => {
    switch (this.registrationState()) {
      case 'runtime_unavailable':
        return 'Capture Runtime unavailable';
      case 'registering':
        return 'Registering Capture Workbench';
      case 'ready':
        return 'Element registered';
      case 'error':
        return 'Capture Workbench could not start';
    }
  });
  protected readonly desktopRuntime = inject(DesktopRuntimeStore);
  protected readonly ocrPreflight = inject(CaptureRuntimePreflightStore);
  protected readonly status = signal(
    'Choose a source to run through Capture Workbench and Capture Runtime.',
  );
  protected readonly lastCompleted = signal<CaptureCompletedEvent | null>(null);
  protected readonly registrationError = signal<string | null>(null);
  protected readonly markdownDownloadState = signal<'idle' | 'downloading'>(
    'idle',
  );
  protected readonly markdownDownloadError = signal<string | null>(null);
  private readonly registration = new Subscription();
  private preflightLoadQueued = false;

  constructor() {
    effect(() => {
      if (!this.desktopRuntime.isCaptureRuntimeReady()) return;
      if (this.ocrPreflight.status() === 'idle' && !this.preflightLoadQueued) {
        this.preflightLoadQueued = true;
        queueMicrotask(() => {
          this.preflightLoadQueued = false;
          if (
            this.desktopRuntime.isCaptureRuntimeReady() &&
            this.ocrPreflight.status() === 'idle'
          ) {
            this.registration.add(this.ocrPreflight.load().subscribe());
          }
        });
      }
      if (
        this.ocrPreflight.canImport() &&
        this.registrationState() === 'runtime_unavailable'
      ) {
        queueMicrotask(() => this.registerCaptureWorkbench());
      }
    });
  }

  ngAfterViewInit(): void {
    this.desktopRuntime.loadCaptureRuntime().subscribe((status) => {
      if (!status?.running) {
        this.status.set(status?.detail ?? 'Capture Runtime is unavailable.');
      }
    });
  }

  protected installCaptureRuntime(): void {
    this.desktopRuntime.installCaptureRuntime();
  }

  protected startCaptureRuntime(): void {
    this.desktopRuntime.startCaptureRuntime();
  }

  protected retryOcrPreflight(): void {
    this.ocrPreflight.retry();
  }

  private registerCaptureWorkbench(): void {
    if (this.registrationState() !== 'runtime_unavailable') {
      return;
    }
    this.registrationState.set('registering');
    this.registration.add(
      defineCaptureWorkbenchElement().subscribe({
        next: () => {
          this.captureWorkbenchDefined = true;
          this.configureElementWhenReady();
        },
        error: (error: unknown) => {
          this.registrationState.set('error');
          this.registrationError.set(
            error instanceof Error ? error.message : String(error),
          );
        },
      }),
    );
  }

  ngOnDestroy(): void {
    const element = this.captureWorkbench?.nativeElement;
    if (element) {
      element.removeEventListener(
        CAPTURE_WORKBENCH_CUSTOM_EVENTS.completed,
        this.onCompleted,
      );
    }
    this.registration.unsubscribe();
  }

  private configureElementWhenReady(): void {
    if (
      !this.captureWorkbenchDefined ||
      this.registrationState() !== 'registering'
    ) {
      return;
    }
    const element = this.captureWorkbench?.nativeElement;
    if (!element) {
      return;
    }

    element.config = {
      enabledSources: ['pdf', 'image'],
      structuringMode: 'host',
      outputMode: 'json',
      multiple: false,
      showRuntimeSetup: false,
      hostStructuringOwner: 'component',
      hostManagedHandshake: true,
      reviewBeforeCommit: true,
      reviewEditable: true,
      labels: {
        reviewTitle: 'Review capture text',
        originalText: 'Original capture',
        reviewedText: 'Reviewed text',
        confirmReview: 'Confirm capture',
      },
      width: '100%',
      height: 'min(620px, 70vh)',
      density: 'comfortable',
    };
    element.client = this.client;
    element.structuringProvider = this.client;
    element.addEventListener(
      CAPTURE_WORKBENCH_CUSTOM_EVENTS.completed,
      this.onCompleted,
    );
    this.registrationState.set('ready');
    this.status.set(
      'Capture Workbench is ready. Capture Runtime can process PDF and image sources after the explicit OCR consent step. Import recordings on the Questions page.',
    );
  }

  private readonly onCompleted = (event: Event): void => {
    const completed = event as CustomEvent<CaptureCompletedEvent>;
    this.lastCompleted.set(completed.detail);
    const projectId = this.projects.selectedProjectId();
    const sourceId = this.client.sourceIdForSha256(
      completed.detail.document.source.sha256,
    );
    if (projectId !== null) {
      if (sourceId !== null) {
        this.sourceImport.refreshUploadedSource(projectId, sourceId);
      }
      // Re-select the source from the durable project list as well. This
      // closes the startup/resource race where an in-flight project refresh
      // can otherwise clear the just-completed active source.
      this.sourceImport.loadLatestSource(projectId);
    }
    this.status.set(
      completed.detail.document.blocks.length === 0
        ? resolveCaptureWorkbenchMessages(undefined, undefined).noRecognizedText
        : `Completed ${completed.detail.document.source.fileName}. Saved to your project.`,
    );
  };

  protected downloadMarkdown(): void {
    const completed = this.lastCompleted();
    const source = this.sourceImport.activeSource();
    if (
      completed === null ||
      completed.document.blocks.length === 0 ||
      source === null ||
      source.status !== 'ready' ||
      source.chunks_count < 1
    ) {
      return;
    }

    this.markdownDownloadState.set('downloading');
    this.markdownDownloadError.set(null);
    this.registration.add(
      this.client.getSourceMarkdown(source.project_id, source.id).subscribe({
        next: (blob) => {
          const objectUrl = URL.createObjectURL(blob);
          try {
            const anchor = window.document.createElement('a');
            anchor.href = objectUrl;
            anchor.download = markdownFilename(
              completed.document.source.fileName,
            );
            window.document.body.append(anchor);
            try {
              anchor.click();
            } finally {
              anchor.remove();
            }
          } finally {
            URL.revokeObjectURL(objectUrl);
            this.markdownDownloadState.set('idle');
          }
        },
        error: (error: unknown) => {
          this.markdownDownloadState.set('idle');
          this.markdownDownloadError.set(
            error instanceof Error
              ? error.message
              : 'Markdown download failed. Please try again.',
          );
        },
      }),
    );
  }
}

function markdownFilename(filename: string): string {
  const pathFreeName = filename.replace(/\\/g, '/').split('/').pop() ?? '';
  const stem = pathFreeName.replace(/\.[^.]*$/, '') || 'document';
  return `${stem}.md`;
}
