import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { catchError, of } from 'rxjs';
import { CERT_PREP_API } from '../../core/data';
import { injectTexts } from '../../core/domain';
import {
  INITIAL_SOURCE_AUDIO_PREVIEW_STATE,
  SOURCE_LIBRARY_TEXTS,
  type SourceAudioPreviewViewModel,
} from '../domain';

interface AudioRequestState {
  readonly url: string | null;
  readonly loading: boolean;
  readonly error: 'recordingNotLoaded' | 'playbackUnavailable' | null;
}

@Injectable()
export class SourceAudioPreviewService {
  private readonly api = inject(CERT_PREP_API);
  private readonly destroyRef = inject(DestroyRef);
  private readonly texts = injectTexts(SOURCE_LIBRARY_TEXTS);
  private readonly requestState = signal<AudioRequestState>(
    INITIAL_SOURCE_AUDIO_PREVIEW_STATE,
  );
  private requestId = 0;
  private requestedKey: string | null = null;
  private currentContext: { projectId: string; sourceId: string } | null =
    null;
  private abortController: AbortController | null = null;
  private objectUrl: string | null = null;
  private destroyed = false;

  readonly state = computed<SourceAudioPreviewViewModel>(() => {
    const state = this.requestState();
    return {
      ...state,
      error: state.error === null ? null : this.texts().evidence[state.error],
    };
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.destroy());
  }

  load(projectId: string | null, sourceId: string | null): void {
    const key =
      projectId === null || sourceId === null
        ? null
        : `${projectId}:${sourceId}`;
    if (key === this.requestedKey && !this.destroyed) {
      return;
    }

    this.requestedKey = key;
    this.currentContext =
      projectId === null || sourceId === null
        ? null
        : { projectId, sourceId };
    const requestId = ++this.requestId;
    this.abortController?.abort();
    this.abortController = null;
    this.releaseObjectUrl();
    this.requestState.set(INITIAL_SOURCE_AUDIO_PREVIEW_STATE);

    if (this.currentContext === null || this.destroyed) {
      return;
    }

    const controller = new AbortController();
    this.abortController = controller;
    const { projectId: currentProjectId, sourceId: currentSourceId } =
      this.currentContext;
    this.requestState.set({ url: null, loading: true, error: null });
    this.api
      .getSourceAudio(currentProjectId, currentSourceId, {
        signal: controller.signal,
      })
      .pipe(catchError(() => of(null)))
      .subscribe((source) => {
        if (
          this.destroyed ||
          requestId !== this.requestId ||
          controller.signal.aborted
        ) {
          return;
        }

        if (source === null) {
          this.requestedKey = null;
          this.requestState.set({
            url: null,
            loading: false,
            error: 'recordingNotLoaded',
          });
        } else if (typeof URL.createObjectURL !== 'function') {
          this.requestState.set({
            url: null,
            loading: false,
            error: 'playbackUnavailable',
          });
        } else {
          try {
            const objectUrl = URL.createObjectURL(source);
            this.objectUrl = objectUrl;
            this.requestState.set({
              url: objectUrl,
              loading: false,
              error: null,
            });
          } catch {
            this.requestState.set({
              url: null,
              loading: false,
              error: 'playbackUnavailable',
            });
          }
        }

        if (this.abortController === controller) {
          this.abortController = null;
        }
      });
  }

  retry(): void {
    const context = this.currentContext;
    if (context === null || this.destroyed) {
      return;
    }
    this.requestedKey = null;
    this.load(context.projectId, context.sourceId);
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.requestId += 1;
    this.abortController?.abort();
    this.abortController = null;
    this.currentContext = null;
    this.requestedKey = null;
    this.releaseObjectUrl();
    this.requestState.set(INITIAL_SOURCE_AUDIO_PREVIEW_STATE);
  }

  private releaseObjectUrl(): void {
    if (this.objectUrl !== null) {
      if (typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(this.objectUrl);
      }
      this.objectUrl = null;
    }
  }
}
