import { TestBed } from '@angular/core/testing';
import { defer, type Observable, of, Subject } from 'rxjs';
import { CERT_PREP_API, CertPrepSseClient } from '../../core/data';
import type {
  SourceOperationRead,
  SourceRead,
} from '../../core/domain';
import type { SourceOperationEvent } from '../../core/domain';
import type {
  SourceUploadItem,
  SourceUploadLifecycleHooks,
} from '../domain';
import { SourceUploadLifecycle } from './source-upload-lifecycle';

describe('SourceUploadLifecycle', () => {
  let lifecycle: SourceUploadLifecycle;
  const api = {
    uploadSource: vi.fn(),
    getSource: vi.fn(() => of(sourceRead())),
    getSourceOperation: vi.fn(() => of(operationRead())),
    cancelSourceOperation: vi.fn(
      (): Observable<SourceOperationRead> => of(operationRead()),
    ),
  };
  const streamJson = vi.fn();

  beforeEach(() => {
    vi.stubGlobal('crypto', { randomUUID: () => 'operation-1' });
    TestBed.configureTestingModule({
      providers: [
        { provide: CERT_PREP_API, useValue: api },
        { provide: CertPrepSseClient, useValue: { streamJson } },
      ],
    });
    lifecycle = TestBed.inject(SourceUploadLifecycle);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('accepts configured hooks before starting a transport run', () => {
    const current = vi.fn(() => true);
    lifecycle.configure(hooks(current));

    const run = lifecycle.begin('project-1', 1, [], 2);

    expect(run.projectId).toBe('project-1');
    expect(run.contextEpoch).toBe(1);
    expect(current).toHaveBeenCalledWith('project-1', 1);

    lifecycle.invalidate();
    expect(lifecycle.hasActiveRun()).toBe(false);
  });

  it('does not starve cancellation behind a long-lived recovery stream', () => {
    let item = uploadItem();
    const uploadSubject = new Subject<SourceRead>();
    const progressSubject = new Subject<SourceOperationEvent>();
    const cancelSubject = new Subject<SourceOperationRead>();
    let progressSubscribed = false;
    let cancelSubscribed = false;
    api.cancelSourceOperation.mockReturnValue(
      defer(() => {
        cancelSubscribed = true;
        return cancelSubject.asObservable();
      }),
    );
    api.getSourceOperation.mockReturnValue(
      of(operationRead({ status: 'queued', phase: 'uploading' })),
    );
    streamJson.mockReturnValue(
      defer(() => {
        progressSubscribed = true;
        return progressSubject.asObservable();
      }),
    );

    api.uploadSource.mockReturnValue(uploadSubject);
    lifecycle.configure({
      item: () => item,
      current: () => true,
      patch: (_itemId, patch) => {
        item = { ...item, ...patch };
        return true;
      },
      accept: () => undefined,
      form: () => new FormData(),
    });

    lifecycle.begin('project-1', 1, ['item-1'], 1);
    uploadSubject.error(new Error('upload transport failed'));

    expect(progressSubscribed).toBe(true);

    lifecycle.cancel('item-1');

    expect(api.cancelSourceOperation).toHaveBeenCalledWith('project-1', 'operation-1');
    expect(cancelSubscribed).toBe(true);
    expect(item.status).toBe('cancel_requested');

    cancelSubject.next(
      operationRead({ status: 'canceled', phase: 'canceled', cancellable: false }),
    );

    expect(item.status).toBe('canceled');
    expect(item.error).toBeNull();
  });
});

function uploadItem(): SourceUploadItem {
  return {
    id: 'item-1',
    file: {} as File,
    status: 'queued',
    source: null,
    error: null,
  };
}

function hooks(current: () => boolean): SourceUploadLifecycleHooks {
  return {
    item: () => undefined,
    current,
    patch: () => true,
    accept: () => undefined,
    form: () => new FormData(),
  };
}

function sourceRead(): SourceRead {
  return {
    id: 'source-1',
    project_id: 'project-1',
    filename: 'guide.pdf',
    source_kind: 'pdf',
    status: 'ready',
    has_text: true,
    page_count: 1,
    processed_page_count: 1,
    chunks_count: 1,
    created_at: '2026-07-23T00:00:00Z',
    updated_at: '2026-07-23T00:00:01Z',
  } as SourceRead;
}

function operationRead(
  overrides: Partial<SourceOperationRead> = {},
): SourceOperationRead {
  return {
    id: 'operation-1',
    project_id: 'project-1',
    source_id: null,
    status: 'queued',
    phase: 'uploading',
    cancellable: true,
    error: null,
    created_at: '2026-07-23T00:00:00Z',
    updated_at: '2026-07-23T00:00:01Z',
    ...overrides,
  };
}
