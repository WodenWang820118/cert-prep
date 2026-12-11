/**
 * A position in a recording as minutes and seconds (`3:12`), the way the
 * material's evidence preview and every citation of a recording show it.
 */
export function recordingTimestamp(milliseconds: number | null | undefined): string {
  const totalSeconds = Math.max(0, Math.floor((milliseconds ?? 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/** The part of a recording a segment or question cites (`3:12 – 3:40`). */
export function recordingTimeRange(
  startMs: number | null | undefined,
  endMs: number | null | undefined,
): string {
  return `${recordingTimestamp(startMs)} – ${recordingTimestamp(endMs)}`;
}
