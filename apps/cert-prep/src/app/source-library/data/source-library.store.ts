import {
  computed,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
} from '@angular/core';
import { Subject } from 'rxjs';
import { CertPrepHttpResourceClient } from '../../core/data';
import type { ChunkRead, SourceRead } from '../../core/domain';
import { ProjectStore } from '../../projects/data';
import {
  CHUNK_PREVIEW_STEP,
  INITIAL_CHUNK_PREVIEW_LIMIT,
  isBeingProcessed,
  type SourceActivity,
} from '../domain';

/** The sources of the project, which of them is active, and its excerpts. */
@Injectable({ providedIn: 'root' })
export class SourceLibraryStore {
  private readonly projects = inject(ProjectStore);
  private readonly resources = inject(CertPrepHttpResourceClient);
  private readonly visibleChunkLimit = signal(INITIAL_CHUNK_PREVIEW_LIMIT);
  private readonly latestActivity = signal<SourceActivity | null>(null);
  private readonly changes = new Subject<SourceRead>();

  readonly sources = signal<SourceRead[]>([]);
  readonly activeSourceId = signal<string | null>(null);
  readonly chunks = signal<ChunkRead[]>([]);

  private readonly queryEnabled = signal(false);
  private readonly queriedProjectId = computed(() =>
    this.queryEnabled() ? this.projects.selectedProjectId() : null,
  );
  private readonly queriedSourceId = computed(() =>
    this.queryEnabled() ? this.activeSourceId() : null,
  );
  private readonly sourcesResource = this.resources.sources(
    this.queriedProjectId,
  );
  private readonly activeSourceResource = this.resources.source(
    this.queriedProjectId,
    this.queriedSourceId,
  );
  private readonly chunksResource = this.resources.sourceChunks(
    this.queriedProjectId,
    this.queriedSourceId,
  );
  readonly sourcesLoading = this.sourcesResource.isLoading;
  readonly sourcesError = this.sourcesResource.error;

  readonly activeSource = computed(
    () =>
      this.sources().find((source) => source.id === this.activeSourceId()) ??
      null,
  );
  readonly previewChunks = computed(() =>
    this.chunks().slice(0, this.visibleChunkLimit()),
  );
  readonly hiddenChunkCount = computed(
    () => this.chunks().length - this.previewChunks().length,
  );
  readonly isParsing = computed(() => isBeingProcessed(this.activeSource()));
  readonly canGenerateQuestions = computed(() => {
    const source = this.activeSource();
    return (
      this.projects.selectedProject() !== null &&
      source !== null &&
      source.has_text &&
      source.chunks_count > 0
    );
  });

  /** The active source as it was read when it became active or was chosen again. */
  readonly readActiveSource = computed(() =>
    isSettled(this.activeSourceResource.status())
      ? this.activeSourceResource.value()
      : null,
  );
  /** The active source, each time work on it has brought it to a new state. */
  readonly activeSourceChanges = this.changes.asObservable();
  /**
   * The selected project's latest source activity: an upload, a
   * source selection (re-selecting the same source included) or a
   * source becoming active (an upload can finish after the first question
   * query ran). Source Library is upstream of Question Authoring and does not
   * know about questions; Authoring's `QuestionsStore` reloads the project's
   * questions on every activity (D19).
   */
  readonly sourceActivity = this.latestActivity.asReadonly();

  constructor() {
    // One effect for each answer: together, the answer to one question would
    // put the older answers to the others back into the store.
    effect(() => {
      if (isSettled(this.sourcesResource.status())) {
        const sources = this.sourcesResource.value();
        untracked(() => this.takeList(sources));
      }
    });
    effect(() => {
      const source = this.readActiveSource();
      if (source !== null) {
        untracked(() => this.putIntoList(source));
      }
    });
    effect(() => {
      if (isSettled(this.chunksResource.status())) {
        this.chunks.set(this.chunksResource.value());
      }
    });
    effect(() => {
      this.projects.selectedProject();
      if (this.activeSourceId() !== null) {
        untracked(() => this.reportActivity());
      }
    });
  }

  loadLatestSource(projectId: string): void {
    if (this.projects.selectedProjectId() !== projectId) {
      return;
    }
    if (!this.queryEnabled()) {
      this.queryEnabled.set(true);
      return;
    }
    this.sourcesResource.reload();
  }

  reset(): void {
    this.sources.set([]);
    this.activate(null);
  }

  /** Makes a listed source the active one; an unknown id changes nothing. */
  setActiveSourceId(sourceId: string | null): void {
    if (
      sourceId === null ||
      this.sources().some((source) => source.id === sourceId)
    ) {
      this.activate(sourceId);
    }
  }

  showLatestSource(): void {
    this.activate(this.sources()[0]?.id ?? null);
  }

  /** The learner chose a source; the active one again to have it read anew. */
  selectSource(sourceId: string): void {
    this.setActiveSourceId(sourceId);
    if (
      this.projects.selectedProject() !== null &&
      this.activeSourceId() === sourceId
    ) {
      if (this.queryEnabled()) {
        this.activeSourceResource.reload();
        this.chunksResource.reload();
      } else {
        this.queryEnabled.set(true);
      }
    }
    this.reportActivity();
  }

  /** Makes a source active that the list may not have yet. */
  awaitSource(sourceId: string): void {
    this.activeSourceId.set(sourceId);
  }

  /** A file has become a source, which is the active one now. */
  addSource(source: SourceRead): void {
    this.putIntoList(source);
    this.activate(source.id);
    this.changes.next(source);
  }

  /** Takes the state of a source after work on it. */
  updateSource(source: SourceRead): void {
    this.putIntoList(source);
    if (this.isActive(source.project_id, source.id)) {
      this.changes.next(source);
    }
  }

  setChunks(chunks: ChunkRead[]): void {
    this.chunks.set(chunks);
  }

  /** Puts changed excerpts in the places of the ones before. */
  replaceChunks(changed: readonly ChunkRead[]): void {
    const byId = new Map(changed.map((chunk) => [chunk.id, chunk]));
    this.chunks.update((chunks) =>
      chunks.map((chunk) => byId.get(chunk.id) ?? chunk),
    );
  }

  showMoreChunks(): void {
    this.visibleChunkLimit.update((limit) => limit + CHUNK_PREVIEW_STEP);
  }

  reportActivity(): void {
    const project = this.projects.selectedProject();
    if (project !== null) {
      this.latestActivity.set({ projectId: project.id });
    }
  }

  isActive(projectId: string, sourceId: string): boolean {
    return (
      this.projects.selectedProjectId() === projectId &&
      this.activeSourceId() === sourceId
    );
  }

  private activate(sourceId: string | null): void {
    if (this.activeSourceId() !== sourceId) {
      this.chunks.set([]);
      this.visibleChunkLimit.set(INITIAL_CHUNK_PREVIEW_LIMIT);
      this.activeSourceId.set(sourceId);
    }
  }

  private takeList(loaded: readonly SourceRead[]): void {
    const projectId = this.projects.selectedProjectId();
    const loadedIds = new Set(loaded.map(({ id }) => id));
    // A file can become a source while the list is on its way.
    const added = this.sources().filter(
      (source) => source.project_id === projectId && !loadedIds.has(source.id),
    );
    this.sources.set([...added, ...loaded]);
    if (this.activeSource() === null) {
      this.showLatestSource();
    }
  }

  private putIntoList(source: SourceRead): void {
    this.sources.update((sources) =>
      sources.some(({ id }) => id === source.id)
        ? sources.map((listed) => (listed.id === source.id ? source : listed))
        : [source, ...sources],
    );
  }
}

function isSettled(status: string): boolean {
  return status === 'resolved' || status === 'local';
}
