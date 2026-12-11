import { realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

/** The real path of a workspace file; a path that leaves the workspace fails. */
export function workspaceFile(root: string, path: string): string {
  const file = realpathSync(join(root, path));
  const rel = relative(realpathSync(root), file);
  if (
    isAbsolute(rel) ||
    rel === '..' ||
    rel.startsWith(`..\\`) ||
    rel.startsWith('../')
  ) {
    throw new Error(`Version owner escapes workspace: ${path}`);
  }
  return file;
}

/**
 * Writes each changed file; when a write fails, restores every file written
 * before it and reports a restoration that failed as well.
 */
export function writeFilesWithRollback(
  root: string,
  files: readonly Readonly<{ path: string; before: string; after: string }>[],
  write: (path: string, content: string) => void = writeFileSync,
): void {
  const written: (typeof files)[number][] = [];
  try {
    for (const file of files) {
      if (file.before === file.after) continue;
      written.push(file);
      write(workspaceFile(root, file.path), file.after);
    }
  } catch (error) {
    const restoreErrors: Error[] = [];
    for (const file of written.reverse()) {
      try {
        write(workspaceFile(root, file.path), file.before);
      } catch (restoreError) {
        restoreErrors.push(
          new Error(`Rollback failed for ${file.path}`, {
            cause: restoreError,
          }),
        );
      }
    }
    if (restoreErrors.length)
      throw new AggregateError(
        [error, ...restoreErrors],
        'Version apply failed; rollback is incomplete. Inspect the listed files.',
      );
    throw error;
  }
}
