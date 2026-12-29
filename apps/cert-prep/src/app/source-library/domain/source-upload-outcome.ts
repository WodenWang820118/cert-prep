import type { SourceUploadItem } from './source-import.contracts';

/** How a round of uploads has ended. */
export function uploadOutcome(
  items: readonly SourceUploadItem[],
  itemIds: readonly string[],
  acceptedCount: number,
): string {
  const count = itemIds.length;
  if (acceptedCount > 0) {
    const accepted =
      acceptedCount === 1
        ? '1 source file uploaded'
        : `${acceptedCount} source files uploaded`;
    return acceptedCount >= count
      ? accepted
      : `${accepted}; ${count - acceptedCount} did not complete`;
  }
  const canceled = items.filter(
    ({ id, status }) => status === 'canceled' && itemIds.includes(id),
  );
  if (canceled.length === count) {
    return count === 1
      ? 'Source file upload canceled'
      : `${count} source file uploads canceled`;
  }
  return count === 1
    ? 'Source file upload did not complete'
    : 'No source file uploads completed';
}
