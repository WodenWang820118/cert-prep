// The hook never rejects a staged file that the repository's CI lint targets accept: it runs only those checks, with the same configuration and file scope.
// Staged files only, and every command checks without rewriting.
// An empty file list is how knip discovers the binaries; lint-staged calls
// these functions only with staged paths.
// ESLint is cert-prep:lint: apps/cert-prep/eslint.config.mts, including
// Angular HTML templates, with --no-warn-ignored so ignored files stay ignored.
// Stylelint is cert-prep:lint-styles, on the app's stylesheets.
// Ruff check --force-exclude covers the Python trees the CI lint targets pass
// to Ruff (backend, contracts src and tests, ollama src and tests).
import { relative, sep } from 'node:path';

const ESLINT = 'node ./node_modules/eslint/bin/eslint.js --no-warn-ignored';

const STYLELINT = 'node ./node_modules/stylelint/bin/stylelint.mjs';
const STYLELINT_PREFIX = 'apps/cert-prep/src/';

const ESLINT_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'mts',
  'cts',
  'js',
  'jsx',
  'mjs',
  'cjs',
  'html',
]);

const ESLINT_PROJECTS = [
  { root: 'apps/cert-prep/', config: 'apps/cert-prep/eslint.config.mts' },
];

const RUFF_PREFIXES = [
  'apps/cert-prep-backend/',
  'packages/cert-prep-contracts/src/',
  'packages/cert-prep-contracts/tests/',
  'packages/cert-prep-ollama/src/',
  'packages/cert-prep-ollama/tests/',
];

const RUFF_CHECK =
  'uv run --project apps/cert-prep-backend ruff check --force-exclude';

function repoPath(file) {
  return relative(process.cwd(), file).split(sep).join('/');
}

// lint-staged 17 parses the command with string-argv and spawns without a
// shell. string-argv keeps quotes but does not treat backslash as an escape,
// so a " inside a double-quoted argument is a single-quoted quote between
// quoted segments.
function quoteArg(value) {
  return `"${value.replaceAll('"', '"\'"\'"')}"`;
}

function quoted(files) {
  return files.map(quoteArg).join(' ');
}

function extensionOf(repoRelative) {
  const dot = repoRelative.lastIndexOf('.');
  const slash = repoRelative.lastIndexOf('/');
  if (dot <= slash) return '';
  return repoRelative.slice(dot + 1).toLowerCase();
}

function eslintTask(files) {
  if (files.length === 0) return 'eslint --no-warn-ignored';
  const commands = [];
  for (const project of ESLINT_PROJECTS) {
    const selected = files.filter((file) => {
      const repoRelative = repoPath(file);
      return (
        repoRelative.startsWith(project.root) &&
        ESLINT_EXTENSIONS.has(extensionOf(repoRelative))
      );
    });
    if (selected.length === 0) continue;
    commands.push(
      `${ESLINT} --config ${quoteArg(project.config)} -- ${quoted(selected)}`,
    );
  }
  return commands;
}

function stylelintTask(files) {
  if (files.length === 0) return STYLELINT;
  const selected = files.filter((file) =>
    repoPath(file).startsWith(STYLELINT_PREFIX),
  );
  if (selected.length === 0) return [];
  return `${STYLELINT} -- ${quoted(selected)}`;
}

function ruffOwned(repoRelative) {
  return RUFF_PREFIXES.some((prefix) => repoRelative.startsWith(prefix));
}

function ruffTask(files) {
  if (files.length === 0) return RUFF_CHECK;
  const selected = files.filter((file) => ruffOwned(repoPath(file)));
  if (selected.length === 0) return [];
  return `${RUFF_CHECK} -- ${quoted(selected)}`;
}

export default {
  '*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,html}': eslintTask,
  '*.css': stylelintTask,
  '*.py': ruffTask,
};
