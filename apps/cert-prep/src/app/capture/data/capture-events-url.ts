export function captureEventsUrl(
  baseUrl: string,
  projectId: string,
  captureId: string,
): string {
  const base = baseUrl.replace(/\/+$/u, '');
  return `${base}/projects/${encodeURIComponent(projectId)}/capture-reviews/${encodeURIComponent(captureId)}/events`;
}
