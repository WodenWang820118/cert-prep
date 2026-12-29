import type {
  ChunkRead,
  SourceOperationRead,
  SourceRead,
} from '../../core/domain';
import { appProject, appSource } from '../../core/testing';

/** A source of the first project, `<id>.pdf`, ready to be read. */
export function source(
  id: string,
  overrides: Partial<SourceRead> = {},
): SourceRead {
  return { ...appSource, id, filename: `${id}.pdf`, ...overrides };
}

export function recording(
  id: string,
  overrides: Partial<SourceRead> = {},
): SourceRead {
  return source(id, {
    filename: `${id}.mp3`,
    source_kind: 'recording',
    page_count: null,
    processed_page_count: null,
    ...overrides,
  });
}

/** The service's work on a source, still going on. */
export function operation(
  overrides: Partial<SourceOperationRead> = {},
): SourceOperationRead {
  return {
    id: 'operation-1',
    project_id: appProject.id,
    source_id: null,
    status: 'running',
    phase: 'processing',
    cancellable: true,
    error: null,
    created_at: '2026-06-17T00:00:00Z',
    updated_at: '2026-06-17T00:00:00Z',
    ...overrides,
  };
}

/** The same work after its end. */
export function endedOperation(
  status: 'succeeded' | 'canceled' | 'failed',
  overrides: Partial<SourceOperationRead> = {},
): SourceOperationRead {
  return operation({
    status,
    phase: status === 'succeeded' ? 'completed' : status,
    cancellable: false,
    ...overrides,
  });
}

export function excerpt(
  id: string,
  overrides: Partial<ChunkRead> = {},
): ChunkRead {
  return {
    id,
    source_id: appSource.id,
    page_number: 1,
    chunk_index: 0,
    text: `Text ${id}`,
    raw_text: `Text ${id}`,
    line_start: 1,
    line_end: 1,
    line_count: 1,
    source_excerpt: `Text ${id}`,
    extraction_method: 'text',
    content_profile: 'general',
    created_at: '2026-06-17T00:00:00Z',
    translated_text: null,
    ...overrides,
  };
}

/** A part of a recording, with its time instead of a page. */
export function transcript(
  id: string,
  overrides: Partial<ChunkRead> = {},
): ChunkRead {
  return excerpt(id, {
    locator_kind: 'time',
    page_number: null,
    start_ms: 0,
    end_ms: 1000,
    ...overrides,
  });
}
