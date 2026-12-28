import { computed, inject, Injectable, signal } from '@angular/core';
import { catchError, Observable, of, tap } from 'rxjs';
import { CertPrepCaptureClient } from './cert-prep-capture-client';
import {
  CAPTURE_TEXTS,
  type CaptureRuntimeReady,
  type OcrComputePreflight,
} from '../domain';
import {
  injectTexts,
  messageSignal,
  withMessages,
  type Message,
} from '../../core/domain';
import { RequestErrorWording } from '../../core/data';

export type CaptureRuntimePreflightStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'error';

@Injectable({ providedIn: 'root' })
export class CaptureRuntimePreflightStore {
  private readonly client = inject(CertPrepCaptureClient);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly texts = injectTexts(CAPTURE_TEXTS);

  readonly status = signal<CaptureRuntimePreflightStatus>('idle');
  readonly ready = signal<CaptureRuntimeReady | null>(null);
  readonly error = messageSignal();
  readonly ocrCompute = computed<OcrComputePreflight | null>(
    () => this.ready()?.ocrCompute ?? null,
  );
  readonly gpuAccelerationMessage = computed(() =>
    this.ocrCompute()?.mode === 'gpu' ? this.texts().accelerated : null,
  );
  readonly cpuFallbackNotice = computed(() => {
    const preflight = this.ocrCompute();
    // The producer contract owns mode/reason consistency. The host only
    // localizes the authenticated notice flag and code it received.
    return preflight?.userNoticeRequired &&
      preflight.noticeCode === 'ocr_cpu_fallback'
      ? this.texts().cpuFallback
      : null;
  });
  readonly isLoading = computed(() => this.status() === 'loading');
  readonly isReady = computed(
    () => this.status() === 'ready' && this.ready()?.ready === true,
  );
  readonly canImport = computed(() => this.isReady() && this.ocrCompute() !== null);

  load(): Observable<CaptureRuntimeReady | null> {
    if (this.status() === 'loading') return of(this.ready());

    this.status.set('loading');
    this.error.set(null);
    return this.client.getReady().pipe(
      tap((ready) => {
        if (!ready.ready) {
          throw withMessages(new Error(), {
            message: ready.message ?? (() => this.texts().runtimeNotReady),
          });
        }
        if (ready.ocrCompute === null) {
          throw withMessages(new Error(), {
            message: () => this.texts().recognitionCheckMissing,
          });
        }
        this.ready.set(ready);
        this.status.set('ready');
      }),
      catchError((error: unknown) => {
        this.ready.set(null);
        this.status.set('error');
        this.error.set(this.errorMessage(error));
        return of(null);
      }),
    );
  }

  retry(): void {
    this.load().subscribe();
  }

  private errorMessage(error: unknown): Message {
    return error instanceof Error && error.message.trim()
      ? this.requestErrors.message(error, () => error.message)
      : () => this.texts().recognitionCheckFailed;
  }
}
