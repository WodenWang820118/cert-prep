import { Injectable } from '@angular/core';
import { recordingTimeRange } from '../../core/domain';
import type { QuestionCitation, SourceLabel } from '../domain';

@Injectable({ providedIn: 'root' })
export class ReviewDisplayService {
  sourceLabel(
    sources: readonly SourceLabel[],
    sourceId: string | null,
  ): string | null {
    if (sourceId === null) {
      return null;
    }
    return (
      sources.find((source) => source.id === sourceId)?.filename ??
      sourceId
    );
  }

  requiredSourceLabel(
    sources: readonly SourceLabel[],
    sourceId: string | null,
  ): string {
    return this.sourceLabel(sources, sourceId) ?? 'No source';
  }

  pageLabel(page: number | null): string {
    return page === null ? 'Page n/a' : `Page ${page}`;
  }

  /** A recording question's time range, as the evidence preview shows it, or its page. */
  citationLabel(citation: QuestionCitation): string {
    const startMs = citation.citation_start_ms ?? null;
    const endMs = citation.citation_end_ms ?? null;
    if (startMs !== null && endMs !== null) {
      return recordingTimeRange(startMs, endMs);
    }
    return this.pageLabel(citation.citation_page);
  }

  reviewDateLabel(value: string | null): string {
    return value === null ? 'None' : value.slice(0, 10);
  }
}
