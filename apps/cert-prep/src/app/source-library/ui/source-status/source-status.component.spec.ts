import { TestBed } from '@angular/core/testing';
import type { SourceRead } from '../../../core/domain';
import { appSource } from '../../../core/testing';
import type {
  SourceStatusViewModel,
  SourceImportAction,
} from '../../domain';
import { SourceStatusComponent } from './source-status.component';

describe('SourceStatusComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [SourceStatusComponent] });
  });

  it('guides the initial state without exposing operation internals', () => {
    const fixture = createFixture();
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Choose a source file');
    expect(text).not.toContain('processing');
    expect(text).not.toContain('operation');
    expect(text).not.toContain('elapsed');
  });

  it('shows a usable source and emits project-library selection', () => {
    const secondSource = { ...appSource, id: 'source-2', filename: 'network.pdf' };
    const fixture = createFixture({
      sources: [appSource, secondSource],
      activeSourceId: appSource.id,
      source: appSource,
    });
    const actions: SourceImportAction[] = [];
    fixture.componentInstance.action.subscribe((action) => actions.push(action));
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    select.value = secondSource.id;
    select.dispatchEvent(new Event('change'));

    expect(fixture.nativeElement.textContent).toContain('Ready to review');
    expect(fixture.nativeElement.textContent).toContain('Source evidence is ready');
    expect(actions).toEqual([{ type: 'select-source', sourceId: 'source-2' }]);
  });

  it('emits cancel and retry actions for processing and failed sources', () => {
    const processingFixture = createFixture({
      source: sourceRead({ status: 'processing', chunks_count: 1 }),
    });
    const processingActions: SourceImportAction[] = [];
    processingFixture.componentInstance.action.subscribe((action) => processingActions.push(action));
    buttonByText(processingFixture.nativeElement, 'Cancel').click();

    const failedFixture = createFixture({
      source: sourceRead({
        status: 'extraction_failed',
        has_text: false,
        failure_message: 'Text recognition is unavailable.',
      }),
    });
    const failedActions: SourceImportAction[] = [];
    failedFixture.componentInstance.action.subscribe((action) => failedActions.push(action));
    buttonByText(failedFixture.nativeElement, 'Retry source processing').click();

    expect(processingActions).toEqual([{ type: 'cancel-processing' }]);
    expect(failedActions).toEqual([{ type: 'retry-processing' }]);
    expect(failedFixture.nativeElement.querySelector('h3')?.textContent?.trim()).toBe('Source could not be read');
    expect(failedFixture.nativeElement.textContent).toContain('Retry source processing');
    expect(failedFixture.nativeElement.textContent).toContain('Text recognition is unavailable.');
  });

  it('shows the failure of a recording under its own heading', () => {
    const message = 'Speech recognition could not transcribe this recording.';
    const fixture = createFixture({
      source: sourceRead({
        source_kind: 'recording',
        status: 'transcription_failed',
        failure_message: message,
      }),
    });
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('h3')?.textContent?.trim()).toBe('Recording could not be processed');
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(message);
  });

  it('hides a stored failure message when the source completed without text', () => {
    const empty = createFixture({
      source: sourceRead({
        status: 'no_text_detected',
        has_text: false,
        failure_message: 'No reviewable text was found in this source.',
      }),
    });
    const readyAgain = createFixture({
      source: sourceRead({
        status: 'ready',
        failure_message: 'No reviewable text was found in this source.',
      }),
    });

    expect(empty.nativeElement.querySelector('[role="alert"]')).toBeNull();
    expect(empty.nativeElement.textContent).toContain('No text was recognized.');
    expect(empty.nativeElement.textContent).not.toContain('Why it failed');
    expect(empty.nativeElement.textContent).not.toContain('No reviewable text');
    expect(readyAgain.nativeElement.textContent).toContain('Ready to review');
    expect(readyAgain.nativeElement.textContent).not.toContain('No reviewable text');
    expect(readyAgain.nativeElement.textContent).not.toContain('Why it failed');
  });

  it('shows a completed empty source without a retry action or a failure alert', () => {
    const fixture = createFixture({
      source: sourceRead({
        status: 'no_text_detected',
        has_text: false,
        chunks_count: 0,
        failure_message: null,
      }),
    });
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('No text was recognized.');
    expect(root.textContent).toContain('No questions were generated');
    expect(root.textContent).not.toContain('Retry source processing');
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });

  it.each([
    [{ status: 'ready' }, 'Ready to review', 'plain'],
    [{ status: 'processing' }, 'Preparing source evidence', 'active'],
    [
      { status: 'processing', transcription_status: 'succeeded' },
      'Translating the transcript',
      'active',
    ],
    [{ status: 'cancel_requested' }, 'Stopping source preparation', 'plain'],
    [{ status: 'canceled' }, 'Source preparation canceled', 'plain'],
    [{ status: 'no_text_detected' }, 'No text was recognized.', 'plain'],
    [{ status: 'extraction_failed' }, 'Source could not be read', 'attention'],
    [
      { status: 'ready', has_text: false, chunks_count: 0 },
      'Source needs attention',
      'attention',
    ],
  ] as const)('marks %o as %s with the %s look', (overrides, label, variant) => {
    const fixture = createFixture({ source: sourceRead(overrides) });
    const badge = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-slot="badge"]',
    );

    expect(badge?.textContent?.trim()).toBe(label);
    expect(badge?.getAttribute('data-variant')).toBe(variant);
  });

  it('shows the active source as chosen when it is not the first', () => {
    const second = { ...appSource, id: 'source-2', filename: 'network.pdf' };
    const fixture = createFixture({
      sources: [appSource, second],
      activeSourceId: second.id,
      source: second,
    });

    expect(fixture.nativeElement.querySelector('select').value).toBe(second.id);
  });

  it('omits the retry action for a non-retryable capture failure', () => {
    const fixture = createFixture({
      source: sourceRead({
        status: 'extraction_failed',
        failure_message: 'Text recognition could not read this source.',
        failure_retryable: false,
      }),
    });
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Text recognition could not read this source.');
    expect(root.textContent).not.toContain('Retry');
  });

  it('keeps internal stream and fallback details out of the human-facing status', () => {
    const fixture = createFixture({
      source: sourceRead({
        status: 'ready',
        extraction_warnings: 'Internal extraction warning',
        transcription_warning: 'Internal transcription warning',
      }),
      streamError: 'SSE connection error: status=503',
    });

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('We could not update the source status.');
    expect(text).toContain('Retry source status');
    expect(text).not.toContain('Internal extraction warning');
    expect(text).not.toContain('Internal transcription warning');
    // The app gives no opinion on the quality of what was recognized.
    expect(text).not.toMatch(/before practice/i);
    expect(fixture.nativeElement.querySelector('[data-slot="alert"]')).toBeNull();
    expect(text).not.toContain('SSE connection error');
  });
});

function createFixture(
  overrides: Partial<SourceStatusViewModel> = {},
): ReturnType<typeof TestBed.createComponent<SourceStatusComponent>> {
  const fixture = TestBed.createComponent(SourceStatusComponent);
  fixture.componentRef.setInput('model', {
    sources: [],
    activeSourceId: null,
    source: null,
    streamError: null,
    cancelBusy: false,
    retryBusy: false,
    ...overrides,
  });
  fixture.detectChanges();
  return fixture;
}

function sourceRead(overrides: Partial<SourceRead> = {}): SourceRead {
  return {
    ...appSource,
    ...overrides,
  };
}

function buttonByText(root: HTMLElement, text: string): HTMLButtonElement {
  return Array.from(root.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === text,
  ) as HTMLButtonElement;
}
