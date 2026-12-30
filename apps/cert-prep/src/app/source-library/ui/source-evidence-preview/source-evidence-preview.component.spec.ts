import { TestBed } from '@angular/core/testing';
import type { ChunkRead, SourceRead } from '../../../core/domain';
import { appSource } from '../../../core/testing';
import type {
  SourceEvidenceViewModel,
  SourceImportAction,
} from '../../domain';
import { SourceEvidencePreviewComponent } from './source-evidence-preview.component';

// A recording has no pages; its chunks are located by time.
const recording: SourceRead = {
  ...appSource,
  source_kind: 'recording',
  page_count: null,
  processed_page_count: null,
};

describe('SourceEvidencePreviewComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [SourceEvidencePreviewComponent] });
  });

  it('renders an input-only empty state without a store dependency', () => {
    const fixture = createFixture();
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Select a source to inspect its evidence.');
    expect(text).not.toContain('Capture Runtime');
    expect(text).not.toContain('elapsed');
    expect(text).not.toContain('concurrency');
  });

  it('renders source evidence without internal extraction metrics', () => {
    const fixture = createFixture({
      source: appSource,
      chunks: [chunkRead()],
    });
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Source evidence');
    expect(text).toContain('Page 2 · Evidence 1');
    expect(text).toContain('Readable source excerpt');
    expect(text).not.toContain('Extraction');
    expect(text).not.toContain('chunks');
    expect(text).not.toContain('device');
  });

  it('emits transcript actions from typed inputs and one action output', () => {
    const fixture = createFixture({
      source: recording,
      chunks: [
        chunkRead({
          locator_kind: 'time',
          page_number: null,
          start_ms: 1_000,
          end_ms: 2_000,
          translated_text: 'Translated excerpt',
          translation_stale: true,
        }),
      ],
      hiddenChunkCount: 2,
      audio: { url: 'blob:audio', loading: false, error: null },
    });
    const actions: SourceImportAction[] = [];
    fixture.componentInstance.action.subscribe((action) => actions.push(action));
    const root = fixture.nativeElement as HTMLElement;
    const textarea = root.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'Edited transcript';
    (buttonByText(root, 'Save transcript')).click();
    buttonByText(root, 'Translate').click();
    buttonByText(root, 'Translate unfinished segments').click();
    buttonByText(root, 'Show more').click();

    expect(actions).toEqual([
      {
        type: 'update-transcript',
        chunkId: 'chunk-1',
        text: 'Edited transcript',
      },
      { type: 'translate-transcript', chunkId: 'chunk-1' },
      { type: 'translate-stale-transcript' },
      { type: 'show-more-evidence' },
    ]);
  });

  it.each([
    ['Translated excerpt', 'Translation needs updating.', 'Translation is not available yet.'],
    [null, 'Translation is not available yet.', 'Translation needs updating.'],
  ])('says of the translation "%s" what holds for it', (translated_text, said, unsaid) => {
    const fixture = createFixture({
      source: recording,
      chunks: [
        chunkRead({
          locator_kind: 'time',
          page_number: null,
          start_ms: 0,
          end_ms: 1_000,
          translated_text,
          translation_stale: true,
        }),
      ],
    });

    expect(fixture.nativeElement.textContent).toContain(said);
    expect(fixture.nativeElement.textContent).not.toContain(unsaid);
  });

  it('offers an audio retry when the authenticated preview fails', () => {
    const fixture = createFixture({
      source: recording,
      chunks: [
        chunkRead({ locator_kind: 'time', page_number: null, start_ms: 0, end_ms: 1_000 }),
      ],
      audio: {
        url: null,
        loading: false,
        error: 'The recording could not be loaded.',
      },
    });
    const actions: SourceImportAction[] = [];
    fixture.componentInstance.action.subscribe((action) => actions.push(action));
    buttonByText(fixture.nativeElement, 'Retry recording playback').click();

    expect(actions).toEqual([{ type: 'retry-audio' }]);
  });
});

function createFixture(
  overrides: Partial<SourceEvidenceViewModel> = {},
): ReturnType<typeof TestBed.createComponent<SourceEvidencePreviewComponent>> {
  const fixture = TestBed.createComponent(SourceEvidencePreviewComponent);
  fixture.componentRef.setInput('model', {
    source: null,
    chunks: [],
    hiddenChunkCount: 0,
    audio: { url: null, loading: false, error: null },
    transcriptMutationBusy: false,
    ...overrides,
  });
  fixture.detectChanges();
  return fixture;
}

function chunkRead(overrides: Partial<ChunkRead> = {}): ChunkRead {
  return {
    id: 'chunk-1',
    source_id: appSource.id,
    page_number: 2,
    chunk_index: 0,
    text: 'Readable source excerpt',
    raw_text: 'Readable source excerpt',
    line_start: null,
    line_end: null,
    line_count: 1,
    source_excerpt: 'Readable source excerpt',
    extraction_method: 'text',
    content_profile: 'general',
    created_at: '2026-06-17T00:00:00Z',
    ...overrides,
  };
}

function buttonByText(root: HTMLElement, text: string): HTMLButtonElement {
  return Array.from(root.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === text,
  ) as HTMLButtonElement;
}
