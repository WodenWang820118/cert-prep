import { Injectable } from '@angular/core';
import { injectTexts, withMessages, type Message } from '../../core/domain';
import {
  RUNTIME_TEXTS,
  type RuntimeInstallation,
  type RuntimeStatus,
  type RuntimePhase,
  type RuntimeUpdateNotice,
} from '../domain';

/** A job the desktop host was asked for and has not answered yet. */
const STARTING_INSTALLATION = {
  id: '',
  status: 'running',
  completed: null,
  total: null,
  createdAt: '',
  updatedAt: '',
  error: null,
} as const;

/**
 * Maps raw runtime command data into stable UI/runtime state primitives.
 */
@Injectable({ providedIn: 'root' })
export class DesktopRuntimeViewService {
  private readonly texts = injectTexts(RUNTIME_TEXTS);

  browserStatus(): RuntimeStatus {
    return withMessages(
      {
        kind: 'developer_backend',
        label: 'Developer backend',
        available: true,
        running: true,
        status: 'running',
        unavailableReason: null,
        version: null,
        installedPath: null,
        baseUrl: null,
        token: null,
        jobId: null,
        completed: null,
        total: null,
        error: null,
      },
      { detail: () => this.texts().backend.developer },
    );
  }

  browserCaptureRuntimeStatus(): RuntimeStatus {
    return withMessages(
      {
        kind: 'capture_runtime',
        label: 'Capture Runtime',
        available: true,
        running: true,
        status: 'running',
        unavailableReason: null,
        version: null,
        installedPath: null,
        baseUrl: null,
        token: null,
        jobId: null,
        completed: null,
        total: null,
        error: null,
      },
      { detail: () => this.texts().capture.developer },
    );
  }

  pendingCaptureRuntimeStatus(): RuntimeStatus {
    return withMessages(
      {
        kind: 'capture_runtime',
        label: 'Capture Runtime',
        available: false,
        running: false,
        status: 'checking',
        unavailableReason: 'capture_runtime_checking',
        version: null,
        installedPath: null,
        baseUrl: null,
        token: null,
        jobId: null,
        completed: null,
        total: null,
        error: null,
      },
      { detail: () => this.texts().capture.checking },
    );
  }

  startingInstallation(): RuntimeInstallation {
    return withMessages(
      {
        ...STARTING_INSTALLATION,
        kind: 'python_backend',
        provider: 'pyinstaller',
        artifact: 'cert-prep-backend',
      },
      { detail: () => this.texts().backend.starting },
    );
  }

  startingCaptureRuntimeInstallation(
    action: 'install' | 'start',
    status: RuntimeStatus | null,
  ): RuntimeInstallation {
    return withMessages(
      {
        ...STARTING_INSTALLATION,
        kind: 'capture_runtime',
        provider: 'bundled-release',
        artifact: this.captureRuntimeArtifact(status),
      },
      {
        detail: () =>
          action === 'install'
            ? this.texts().capture.installing
            : this.texts().capture.starting,
      },
    );
  }

  failedInstallation(
    failure: Message,
    current: RuntimeInstallation | null,
  ): RuntimeInstallation {
    return withMessages(
      {
        id: current?.id ?? '',
        kind: 'python_backend',
        provider: 'pyinstaller',
        artifact: 'cert-prep-backend',
        status: 'failed',
        completed: current?.completed ?? null,
        total: current?.total ?? null,
        createdAt: current?.createdAt ?? '',
        updatedAt: current?.updatedAt ?? '',
      },
      { detail: failure, error: failure },
    );
  }

  failedCaptureRuntimeInstallation(
    failure: Message,
    current: RuntimeInstallation | null,
  ): RuntimeInstallation {
    return withMessages(
      {
        id: current?.id ?? '',
        kind: 'capture_runtime',
        provider: 'bundled-release',
        artifact: current?.artifact ?? 'capture-runtime',
        status: 'failed',
        completed: current?.completed ?? null,
        total: current?.total ?? null,
        createdAt: current?.createdAt ?? '',
        updatedAt: current?.updatedAt ?? '',
      },
      { detail: failure, error: failure },
    );
  }

  private captureRuntimeArtifact(status: RuntimeStatus | null): string {
    const version = status?.version?.trim();
    return version === undefined || version.length === 0
      ? 'capture-runtime'
      : `capture-runtime@${version}`;
  }

  progressFrom(
    value: RuntimeInstallation | RuntimeStatus | null,
  ): number | null {
    if (
      value === null ||
      value.completed === null ||
      value.completed === undefined
    ) {
      return null;
    }
    if (value.total === null || value.total === undefined || value.total <= 0) {
      return null;
    }
    return Math.max(
      0,
      Math.min(100, Math.round((value.completed / value.total) * 100)),
    );
  }

  phase(status: string): RuntimePhase {
    const normalized = status
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_');
    if (
      normalized === 'succeeded' ||
      normalized === 'success' ||
      normalized === 'completed'
    ) {
      return 'succeeded';
    }
    if (normalized === 'failed' || normalized === 'error') {
      return 'failed';
    }
    if (normalized === 'queued') {
      return 'queued';
    }
    if (normalized === 'running' || normalized === 'starting') {
      return 'running';
    }
    if (normalized === 'installed') {
      return 'installed';
    }
    return 'missing';
  }

  /**
   * Accepts only a well-formed, non-idle `runtime_update_status` snapshot;
   * anything else means there is no update notice to show.
   */
  runtimeUpdateNotice(value: unknown): RuntimeUpdateNotice | null {
    if (typeof value !== 'object' || value === null) {
      return null;
    }
    const raw = value as Record<string, unknown>;
    const phase = raw['phase'];
    if (phase !== 'applying' && phase !== 'succeeded' && phase !== 'failed') {
      return null;
    }
    const count = (field: unknown): number =>
      typeof field === 'number' && Number.isFinite(field) && field >= 0
        ? field
        : 0;
    const runtimes = raw['runtimes'];
    const estimated = raw['estimatedSeconds'];
    const error = raw['error'];
    return {
      phase,
      runtimes: Array.isArray(runtimes)
        ? runtimes.filter(
            (runtime): runtime is string => typeof runtime === 'string',
          )
        : [],
      completed: count(raw['completed']),
      total: count(raw['total']),
      estimatedSeconds:
        typeof estimated === 'number' && estimated > 0 ? estimated : null,
      error: typeof error === 'string' && error.length > 0 ? error : null,
    };
  }

  /** The update notice shown in the shell. */
  runtimeUpdateMessage(notice: RuntimeUpdateNotice): string {
    const texts = this.texts().update;
    if (notice.phase === 'succeeded') {
      return texts.succeeded;
    }
    if (notice.phase === 'failed') {
      return texts.failed(
        (notice.error ?? texts.unknownError).trim().replace(/[.。]+$/u, ''),
      );
    }
    const names = notice.runtimes.map(
      (runtime) => texts.runtimes[runtime] ?? texts.otherRuntime,
    );
    return texts.applying(
      names.length > 0
        ? texts.join([...new Set(names)])
        : texts.otherRuntime,
      notice.estimatedSeconds,
    );
  }

  errorMessage(error: unknown): Message {
    if (typeof error === 'string' && error.length > 0) {
      return error;
    }
    const maybe = error as { message?: unknown };
    return typeof maybe.message === 'string' && maybe.message.length > 0
      ? maybe.message
      : () => this.texts().jobs.runtimeIncomplete;
  }
}
