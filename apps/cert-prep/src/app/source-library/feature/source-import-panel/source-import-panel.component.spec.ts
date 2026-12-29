import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { CERT_PREP_API, OperationStore } from '../../../core/data';
import type { SourceRead, ProjectRead } from '../../../core/domain';
import { ProjectStore } from '../../../projects/data';
import { appSource, appProject, secondAppProject } from '../../../core/testing';
import {
  SourceLibraryStore,
  SourceProcessingStore,
  SourceTranscriptStore,
  SourceUploadQueueStore,
} from '../../data';
import type { SourceImportAction, SourceUploadItem } from '../../domain';
import { SourceImportPanelComponent } from './source-import-panel.component';

describe('SourceImportPanelComponent', () => {
  let projects: ReturnType<typeof createProjectsFake>;
  let library: ReturnType<typeof createLibraryFake>;
  let uploads: ReturnType<typeof createUploadsFake>;
  let operations: ReturnType<typeof createOperationsFake>;
  let api: { getSourceAudio: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:panel-audio');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    projects = createProjectsFake(appProject);
    library = createLibraryFake();
    uploads = createUploadsFake();
    operations = createOperationsFake();
    api = {
      getSourceAudio: vi.fn(() => of(new Blob(['audio'], { type: 'audio/mpeg' }))),
    };
    TestBed.configureTestingModule({
      imports: [SourceImportPanelComponent],
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        { provide: OperationStore, useValue: operations },
        { provide: ProjectStore, useValue: projects },
        { provide: SourceLibraryStore, useValue: library },
        { provide: SourceUploadQueueStore, useValue: uploads },
        {
          provide: SourceProcessingStore,
          useValue: { streamError: signal<string | null>(null) },
        },
        { provide: SourceTranscriptStore, useValue: { isBusy: signal(false) } },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the initial source journey with only the next useful actions', () => {
    const fixture = TestBed.createComponent(SourceImportPanelComponent);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Choose files');
    expect(text).toContain('Choose a source file to check whether its evidence is ready.');
    expect(text).not.toContain('Concurrent uploads');
    expect(text).not.toContain('Elapsed time');
    expect(text).not.toContain('Capture Runtime Device');
    expect(text).not.toContain('Extraction');
  });

  it('keeps upload and source selection orchestration at the coordinator', () => {
    const fixture = TestBed.createComponent(SourceImportPanelComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance as unknown as {
      handleAction(action: SourceImportAction): void;
    };

    component.handleAction({ type: 'upload' });
    component.handleAction({ type: 'select-source', sourceId: 'source-1' });

    expect(uploads.uploadSources).toHaveBeenCalledTimes(1);
    expect(library.selectSource).toHaveBeenCalledWith('source-1');
  });

  it('preserves append upload intent through a sequential crop queue', () => {
    uploads.shouldAppendNewSelection.mockReturnValue(true);
    const fixture = TestBed.createComponent(SourceImportPanelComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance as unknown as {
      handleAction(action: SourceImportAction): void;
    };
    const image = new File(['image'], 'scan.png', { type: 'image/png' });
    const pdf = new File(['pdf'], 'guide.pdf', { type: 'application/pdf' });
    const cropped = new File(['cropped'], 'scan-cropped.png', { type: 'image/png' });

    component.handleAction({ type: 'set-crop-images', enabled: true });
    component.handleAction({ type: 'choose-files', files: [image, pdf] });
    fixture.detectChanges();
    // The crop dialog renders in the overlay container, outside the fixture.
    expect(document.body.textContent).toContain('Image 1 of 1');

    component.handleAction({ type: 'crop-applied', file: cropped });

    expect(uploads.chooseFiles).toHaveBeenCalledWith([cropped, pdf], true);
  });

  it('routes partial-failure cancel and retry actions without changing store contracts', () => {
    uploads.items.set([
      uploadItem('upload-1', 'failed', 'The source upload failed.'),
      uploadItem('upload-2', 'queued', null),
    ]);
    const fixture = TestBed.createComponent(SourceImportPanelComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance as unknown as {
      handleAction(action: SourceImportAction): void;
    };

    component.handleAction({ type: 'cancel-upload', itemId: 'upload-2' });
    component.handleAction({ type: 'retry-upload', itemId: 'upload-1' });

    expect(uploads.cancelItem).toHaveBeenCalledWith('upload-2');
    expect(uploads.retryItem).toHaveBeenCalledWith('upload-1');
    expect(fixture.nativeElement.textContent).toContain('The source upload failed.');
  });

  it('does not let a previous project/source audio response replace the active preview', () => {
    const firstResponse = new Subject<Blob>();
    const secondResponse = new Subject<Blob>();
    api.getSourceAudio
      .mockReset()
      .mockReturnValueOnce(firstResponse)
      .mockReturnValueOnce(secondResponse);
    library.activeSource.set(audioSource('audio-1'));
    library.previewChunks.set([{} as never]);
    const fixture = TestBed.createComponent(SourceImportPanelComponent);
    fixture.detectChanges();
    expect(api.getSourceAudio).toHaveBeenCalledWith(
      appProject.id,
      'audio-1',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    projects.selectedProject.set(secondAppProject);
    fixture.detectChanges();
    expect(api.getSourceAudio).toHaveBeenNthCalledWith(
      2,
      secondAppProject.id,
      'audio-1',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    firstResponse.next(new Blob(['stale'], { type: 'audio/mpeg' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('audio')).toBeNull();

    secondResponse.next(new Blob(['current'], { type: 'audio/mpeg' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('audio')).not.toBeNull();
  });
});

function createProjectsFake(project: ProjectRead) {
  const selectedProject = signal<ProjectRead | null>(project);
  return {
    selectedProject,
    selectedProjectId: computed(() => selectedProject()?.id ?? null),
  };
}

function createOperationsFake() {
  return {
    error: signal<string | null>(null),
    isBusyFor: vi.fn(() => false),
  };
}

function createLibraryFake() {
  return {
    sources: signal<SourceRead[]>([]),
    activeSourceId: signal<string | null>(null),
    activeSource: signal<SourceRead | null>(null),
    previewChunks: signal<never[]>([]),
    hiddenChunkCount: signal(0),
    selectSource: vi.fn(),
    showMoreChunks: vi.fn(),
  };
}

function createUploadsFake() {
  return {
    items: signal<SourceUploadItem[]>([]),
    languageHint: signal<'auto' | 'ja'>('auto'),
    canUpload: signal(false),
    isUploading: signal(false),
    shouldAppendNewSelection: vi.fn(() => false),
    chooseFiles: vi.fn(),
    uploadSources: vi.fn(),
    cancelItem: vi.fn(),
    retryItem: vi.fn(),
  };
}

function uploadItem(
  id: string,
  status: SourceUploadItem['status'],
  error: string | null,
): SourceUploadItem {
  return {
    id,
    file: new File(['source'], `${id}.pdf`, { type: 'application/pdf' }),
    status,
    source: null,
    error,
  };
}

function audioSource(id: string): SourceRead {
  return {
    ...appSource,
    id,
    source_kind: 'recording',
    page_count: null,
    processed_page_count: null,
    chunks_count: 1,
    has_text: true,
  };
}
