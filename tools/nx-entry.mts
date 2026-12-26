import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const packageJsonPath = join(
  resolve(import.meta.dirname, '..'),
  'package.json',
);

/**
 * The installed Nx command-line script, to run with this Node: pnpm is a .cmd
 * shim on Windows, which only a shell can start. Resolved on every call, so a
 * script that installs node_modules finds the version it installed.
 */
export function resolveNx(): string {
  return createRequire(packageJsonPath).resolve('nx/bin/nx');
}
