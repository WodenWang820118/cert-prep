import { inject, Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { CertPrepSseClient } from '../../core/data';
import {
  isSourceOperationEventTerminal,
  type SourceOperationEvent,
} from '../../core/domain';

/** What the service reports about its work on a source, until the work ends. */
@Injectable({ providedIn: 'root' })
export class SourceOperationEventsService {
  private readonly sse = inject(CertPrepSseClient);

  ofOperation(
    projectId: string,
    operationId: string,
  ): Observable<SourceOperationEvent> {
    return this.stream(
      projectId,
      `source-operations/${encodeURIComponent(operationId)}/events`,
    );
  }

  /** For a source whose operation is not known. */
  ofSource(
    projectId: string,
    sourceId: string,
  ): Observable<SourceOperationEvent> {
    return this.stream(
      projectId,
      `sources/${encodeURIComponent(sourceId)}/source-operation/events`,
    );
  }

  private stream(
    projectId: string,
    path: string,
  ): Observable<SourceOperationEvent> {
    return this.sse.streamJson<SourceOperationEvent>(
      `/projects/${encodeURIComponent(projectId)}/${path}`,
      'source-operation',
      { isTerminal: isSourceOperationEventTerminal },
    );
  }
}
