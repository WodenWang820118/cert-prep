import type { CaptureDocument as ApiCaptureDocument } from '@cert-prep/api';
import type { CaptureDocument, RawCaptureSegment } from '@gx-capture/capture-workbench-ui';

export function toApiCaptureDocument(document: CaptureDocument): ApiCaptureDocument {
  return {
    schemaVersion: document.schemaVersion,
    source: { ...document.source },
    rawSegments: document.rawSegments.map((segment) => ({
      ...segment,
      locator: toApiLocator(segment.locator),
    })),
    blocks: document.blocks.map((block) => ({
      ...block,
      locator: toApiLocator(block.locator),
    })),
    sourceText: document.sourceText,
    targetText: document.targetText,
    extractionEngine: { ...document.extractionEngine },
    structuringEngine: document.structuringEngine === null
      ? null
      : { ...document.structuringEngine },
    warnings: [...(document.warnings ?? [])],
    createdAt: document.createdAt,
    completedAt: document.completedAt,
  };
}

function toApiLocator(
  locator: RawCaptureSegment['locator'],
): ApiCaptureDocument['rawSegments'][number]['locator'] {
  if (locator.kind === 'time') {
    return {
      kind: 'time',
      startMs: locator.startMs,
      endMs: locator.endMs,
    };
  }
  return {
    kind: 'page',
    page: locator.page,
    boundingBox:
      locator.boundingBox === undefined || locator.boundingBox === null
        ? locator.boundingBox
        : [...locator.boundingBox],
  };
}
