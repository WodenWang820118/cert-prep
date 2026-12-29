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
import { RouterLink } from '@angular/router';
import {
  CAPTURE_WORKBENCH_CUSTOM_EVENTS,
  defineCaptureWorkbenchElement,
  type CaptureCompletedEvent,
  type CaptureWorkbenchConfig,
  type CaptureWorkbenchElement,
} from '@gx-capture/capture-workbench-ui';
import { Subscription } from 'rxjs';
import { ProjectStore } from '../../../projects/data';
import { SourceLibraryStore, SourceProcessingStore } from '../../../source-library/data';
import { CaptureRuntimePreflightStore, CertPrepCaptureClient } from '../../data';
import { DesktopRuntimeStore } from '../../../runtime/data';
import type { RuntimeStatus } from '../../../runtime/domain';
import { CAPTURE_TEXTS, captureElementConfig } from '../../domain';
import { CURRENT_LANGUAGE, injectTexts, messageSignal } from '../../../core/domain';
import { RequestErrorWording } from '../../../core/data';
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
  imports: [RouterLink, AppIconComponent, ButtonComponent, PageHeadComponent, HlmAlert, HlmBadge, HlmEmpty],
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

  protected readonly texts = injectTexts(CAPTURE_TEXTS);
  private readonly language = inject(CURRENT_LANGUAGE);
  private readonly requestErrors = inject(RequestErrorWording);
  protected readonly client = inject(CertPrepCaptureClient);
  private readonly projects = inject(ProjectStore);
  protected readonly sourceLibrary = inject(SourceLibraryStore);
  private readonly sourceProcessing = inject(SourceProcessingStore);
  protected readonly registrationState = signal<
    'runtime_unavailable' | 'registering' | 'ready' | 'error'
  >('runtime_unavailable');
  protected readonly registrationStatusLabel = computed(
    () => this.texts().registration[this.registrationState()],
  );
  protected readonly desktopRuntime = inject(DesktopRuntimeStore);
  protected readonly ocrPreflight = inject(CaptureRuntimePreflightStore);
  protected readonly status = messageSignal();
  protected readonly lastCompleted = signal<CaptureCompletedEvent | null>(null);
  protected readonly registrationError = messageSignal();
  protected readonly markdownDownloadState = signal<'idle' | 'downloading'>(
    'idle',
  );
  protected readonly markdownDownloadError = messageSignal();
  private readonly registration = new Subscription();
  private preflightLoadQueued = false;

  constructor() {
    this.status.set(() => this.texts().chooseSource);
    effect(() => this.followLanguage());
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
        this.status.set(() =>
          status === null
            ? this.texts().runtimeUnavailableDetail
            : this.runtimeDetail(status),
        );
      }
    });
  }

  protected runtimeDetail(status: RuntimeStatus): string {
    return this.texts().runtimeStates[status.status] ?? status.detail;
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

    element.config = this.elementConfig();
    element.client = this.client;
    element.structuringProvider = this.client;
    element.addEventListener(
      CAPTURE_WORKBENCH_CUSTOM_EVENTS.completed,
      this.onCompleted,
    );
    this.registrationState.set('ready');
    this.status.set(() => this.texts().ready);
  }

  /** A new configuration only changes the element's texts; its work goes on. */
  private followLanguage(): void {
    const config = this.elementConfig();
    if (
      this.captureWorkbench?.nativeElement.config?.locale !== undefined &&
      this.captureWorkbench.nativeElement.config.locale !== config.locale
    ) {
      this.captureWorkbench.nativeElement.config = config;
    }
  }

  private elementConfig(): CaptureWorkbenchConfig {
    return captureElementConfig(this.language(), this.texts().review);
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
        this.sourceProcessing.refreshSource(projectId, sourceId);
      }
      // Re-select the source from the durable project list as well. This
      // closes the startup/resource race where an in-flight project refresh
      // can otherwise clear the just-completed active source.
      this.sourceLibrary.loadLatestSource(projectId);
    }
    const { blocks, source } = completed.detail.document;
    this.status.set(() =>
      blocks.length === 0
        ? this.texts().noText
        : this.texts().completed(source.fileName),
    );
  };

  protected downloadMarkdown(): void {
    const completed = this.lastCompleted();
    const source = this.sourceLibrary.activeSource();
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
              ? this.requestErrors.message(
                  error,
                  () => this.texts().result.markdownFailed,
                )
              : () => this.texts().result.markdownFailed,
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
