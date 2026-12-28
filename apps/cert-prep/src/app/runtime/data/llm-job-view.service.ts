import { computed, inject, Injectable } from '@angular/core';
import type { LLMRequirementKind } from '../../core/domain';
import type {
  DownloadPhase,
  ModelDownloadView,
  ModelDownloadViewContext,
  LLMInstallationView,
  LLMInstallationViewContext,
  LLMJobRecord,
} from '../domain';
import { RuntimeHealthDerivationService } from './runtime-health-derivation.service';
import { RUNTIME_TEXTS } from '../domain';
import { injectTexts, withMessages, type Message } from '../../core/domain';
import { RequestErrorWording } from '../../core/data';

@Injectable({ providedIn: 'root' })
export class LLMJobViewService {
  private readonly derivation = inject(RuntimeHealthDerivationService);
  private readonly requestErrors = inject(RequestErrorWording);
  private readonly catalogue = injectTexts(RUNTIME_TEXTS);
  private readonly texts = computed(() => this.catalogue().jobs);

  toModelDownloadView(
    response: unknown,
    fallbackPhase: DownloadPhase,
    context: ModelDownloadViewContext,
  ): ModelDownloadView {
    const record = this.asRecord(response);
    const { status, error, phase, progress } = this.readJobProgress(
      record,
      fallbackPhase,
    );
    const message = (): string =>
      error ??
      this.texts().detail(this.readString(record, 'detail')) ??
      this.texts().download[phase];

    return withMessages(
      {
        jobId: this.readString(record, 'id') ?? context.currentJobId,
        model: this.readString(record, 'model') ?? context.modelName ?? 'model',
        phase,
        status,
        progress,
        error,
        cancellable: this.readBoolean(record, 'cancellable'),
      },
      { message },
    );
  }

  toLLMInstallationView(
    response: unknown,
    fallbackKind: LLMRequirementKind,
    fallbackPhase: DownloadPhase,
    context: LLMInstallationViewContext,
  ): LLMInstallationView {
    const record = this.asRecord(response);
    const kind = this.runtimeKindFrom(record, fallbackKind);
    const { status, error, phase, progress } = this.readJobProgress(
      record,
      fallbackPhase,
    );
    const message = (): string =>
      error ??
      this.texts().detail(this.readString(record, 'detail')) ??
      this.texts().install[phase](this.requirementLabel(kind));

    return withMessages(
      {
        jobId: this.readString(record, 'id') ?? context.currentJobId,
        kind,
        phase,
        status,
        progress,
        error,
        cancellable: this.readBoolean(record, 'cancellable'),
      },
      { label: () => this.requirementLabel(kind), message },
    );
  }

  startingDownload(modelName: string | null): ModelDownloadView {
    return withMessages(
      {
        jobId: null,
        model: modelName ?? 'model',
        phase: 'starting',
        status: 'starting',
        progress: null,
        error: null,
        cancellable: false,
      },
      { message: () => this.texts().download.starting },
    );
  }

  startingLLMEngineInstall(kind: LLMRequirementKind): LLMInstallationView {
    return withMessages(
      {
        jobId: null,
        kind,
        phase: 'starting',
        status: 'starting',
        progress: null,
        error: null,
        cancellable: false,
      },
      {
        label: () => this.requirementLabel(kind),
        message: () =>
          this.texts().install.starting(this.requirementLabel(kind)),
      },
    );
  }

  failedDownload(
    failure: Message,
    current: ModelDownloadView | null,
    modelName: string | null | undefined,
  ): ModelDownloadView {
    return withMessages(
      {
        jobId: current?.jobId ?? null,
        model: modelName ?? 'model',
        phase: 'failed',
        status: 'failed',
        progress: current?.progress ?? null,
        cancellable: false,
      },
      { message: failure, error: failure },
    );
  }

  failedLLMEngineInstall(
    kind: LLMRequirementKind,
    failure: Message,
    current: LLMInstallationView | null,
  ): LLMInstallationView {
    return withMessages(
      {
        jobId: current?.jobId ?? null,
        kind,
        phase: 'failed',
        status: 'failed',
        progress: current?.progress ?? null,
        cancellable: false,
      },
      {
        label: () => this.requirementLabel(kind),
        message: failure,
        error: failure,
      },
    );
  }

  requirementLabel(kind: LLMRequirementKind | null): string {
    switch (kind) {
      case 'ollama':
        return this.texts().ollama;
      case 'ollama_model':
        return this.texts().ollamaModel;
      default:
        return this.texts().runtime;
    }
  }

  errorMessage(error: unknown): Message {
    return this.requestErrors.message(error, () => this.texts().incomplete);
  }

  private readJobProgress(
    record: LLMJobRecord,
    fallbackPhase: DownloadPhase,
  ): {
    status: string;
    error: string | null;
    phase: DownloadPhase;
    progress: number | null;
  } {
    const status =
      this.readString(record, 'status') ??
      this.readString(record, 'phase') ??
      fallbackPhase;
    const error = this.readString(record, 'error');
    const phase = this.phaseFrom(
      this.derivation.normalizedCode(status),
      fallbackPhase,
      error,
    );
    return { status, error, phase, progress: this.progressFrom(record, phase) };
  }

  private phaseFrom(
    status: string,
    fallbackPhase: DownloadPhase,
    error: string | null,
  ): DownloadPhase {
    if (status === 'canceled') {
      return 'canceled';
    }

    if (status === 'cancel_requested') {
      return 'cancel_requested';
    }

    if (error !== null || status === 'failed') {
      return 'failed';
    }

    if (status === 'waiting_for_user') {
      return 'waiting_for_user';
    }

    if (status === 'succeeded') {
      return 'succeeded';
    }

    return fallbackPhase === 'starting' ? 'starting' : 'running';
  }

  private progressFrom(
    record: LLMJobRecord,
    phase: DownloadPhase,
  ): number | null {
    const direct = this.readNumber(record, 'progress');
    if (direct !== null) {
      return this.percent(direct);
    }

    const completed = this.readNumber(record, 'completed');
    const total = this.readNumber(record, 'total');
    if (completed !== null && total !== null && total > 0) {
      return this.percent((completed / total) * 100);
    }

    return phase === 'succeeded' ? 100 : null;
  }

  private percent(value: number): number {
    const percentValue = value > 0 && value <= 1 ? value * 100 : value;
    return Math.max(0, Math.min(100, Math.round(percentValue)));
  }

  private asRecord(value: unknown): LLMJobRecord {
    if (typeof value === 'object' && value !== null) {
      return value as LLMJobRecord;
    }

    return {};
  }

  private readString(
    record: LLMJobRecord,
    key: keyof LLMJobRecord,
  ): string | null {
    const value = record[key];
    return typeof value === 'string' && value.length > 0 ? value : null;
  }

  private readNumber(
    record: LLMJobRecord,
    key: keyof LLMJobRecord,
  ): number | null {
    const value = record[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  private readBoolean(
    record: LLMJobRecord,
    key: keyof LLMJobRecord,
  ): boolean {
    return record[key] === true;
  }

  private runtimeKindFrom(
    record: LLMJobRecord,
    fallbackKind: LLMRequirementKind,
  ): LLMRequirementKind {
    const kind = this.derivation.normalizedCode(
      this.readString(record, 'kind') ?? fallbackKind,
    );
    return kind === 'ollama' || kind === 'ollama_model' ? kind : fallbackKind;
  }
}
