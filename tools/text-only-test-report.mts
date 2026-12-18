/** Report tests that read implementation or documentation text and assert on the raw text.

Detection is per file and does not follow helpers into other files. A read counts
when this file calls `readFileSync` / `readFile`, `Path(...).read_text`, or
`open(...).read()`, the path literal is a text extension (`.yml`, `.yaml`, `.md`,
`.sh`, `.ps1`, `.ts`, `.mts`, `.js`, `.mjs`, `.py`, `.rs`, `.toml`, or `.json`),
and a later raw-text assertion uses that variable before `parse(`, `JSON.parse`,
`json.loads`, `yaml.safe_load`, or `tomllib.loads`. `.json` is not a finding once
parsed. A line comment `text-contract:` with a reason on the line before the
statement that reads suppresses that read. A test file is `*.test.ts`,
`*.spec.ts`, `*.test.mts`, `*.spec.mts`, `test_*.py`, or `*_test.py`, matched on
the file name so a nested `test_*.py` still counts. A leading `--` is ignored.

Findings do not fail the process. Bad arguments and git errors exit 1.
*/
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_BASE = 'origin/main';
const TEXT_PATH = /['"]([^'"]+\.(?:yml|yaml|md|sh|ps1|ts|mts|js|mjs|py|rs|toml|json))['"]/iu;
const READ_CALL = /readFileSync\s*\(|readFile\s*\(|\.read_text\s*\(|open\s*\([^)\n]*\)\s*\.read\s*\(/u;
const SKIP_DIRECTORIES = new Set(['node_modules', 'dist', '.git', 'tmp', 'coverage', 'target']);

export interface TextOnlyFinding {
  readonly path: string;
  readonly line: number;
  readonly file: string;
}

export interface TextOnlyReportOptions {
  readonly all: boolean;
  readonly base: string;
}

export function parseReportArgs(argv: readonly string[]): TextOnlyReportOptions {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  let all = false;
  let base = DEFAULT_BASE;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--all') {
      all = true;
    } else if (arg === '--base') {
      base = requireRef(args[index + 1] ?? '');
      index += 1;
    } else if (arg.startsWith('--base=')) {
      base = requireRef(arg.slice('--base='.length));
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { all, base };
}

export function findingsIn(source: string, path: string): readonly TextOnlyFinding[] {
  const lines = source.split(/\r?\n/u);
  const findings: TextOnlyFinding[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!READ_CALL.test(codeOf(lines[index] ?? ''))) continue;
    const extent = statementExtent(lines, index);
    if (isAllowance(lines[extent.start - 1] ?? '')) continue;
    const statement = lines.slice(extent.start, extent.end + 1).join('\n');
    const file = TEXT_PATH.exec(statement)?.[1];
    if (!file) continue;
    const variable = assignedVariable(statement);
    if (variable === undefined) {
      if (lineAssertsOn(statement, '') || assertsRawText(statement)) {
        findings.push({ path, line: index + 1, file });
      }
      continue;
    }
    const tail = lines.slice(extent.end + 1).join('\n');
    const assertionAt = assertionOffset(tail, variable);
    if (assertionAt < 0) continue;
    if (parsesVariable(tail.slice(0, assertionAt), variable)) continue;
    findings.push({ path, line: index + 1, file });
  }
  return findings;
}

export function formatFinding(finding: TextOnlyFinding): string {
  return `${finding.path}:${finding.line}: reads ${finding.file} and matches its raw text`;
}

export function formatAnnotation(finding: TextOnlyFinding): string {
  return `::warning file=${finding.path},line=${finding.line}::reads ${finding.file} and matches its raw text`;
}

export function collectTextOnlyFindings(
  root: string,
  options: TextOnlyReportOptions,
): readonly TextOnlyFinding[] {
  const paths = options.all ? everyTestFile(root) : changedTestFiles(root, options.base);
  const findings: TextOnlyFinding[] = [];
  for (const path of paths) {
    const full = resolve(root, path);
    if (!existsSync(full) || !statSync(full).isFile()) continue;
    findings.push(...findingsIn(readFileSync(full, 'utf8'), path));
  }
  return findings.sort((left, right) => left.path.localeCompare(right.path) || left.line - right.line);
}

export function runTextOnlyTestReport(
  root: string,
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env,
  write: (line: string) => void = (line) => console.log(line),
): number {
  const options = parseReportArgs(argv);
  const findings = collectTextOnlyFindings(root, options);
  for (const finding of findings) {
    write(formatFinding(finding));
    if (env.GITHUB_ACTIONS === 'true') write(formatAnnotation(finding));
  }
  return 0;
}

function requireRef(value: string): string {
  if (!value || value.startsWith('-')) throw new Error('--base requires a git ref.');
  return value;
}

function isTestFile(filePath: string): boolean {
  const name = basename(filePath);
  return (
    /\.(?:test|spec)\.(?:ts|mts)$/u.test(name) ||
    /^test_.*\.py$/u.test(name) ||
    /_test\.py$/u.test(name)
  );
}

function everyTestFile(root: string): string[] {
  const found: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      const full = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        visit(full);
      } else if (isTestFile(entry.name)) {
        found.push(toPosix(relative(root, full)));
      }
    }
  };
  visit(root);
  return found;
}

function changedTestFiles(root: string, base: string): string[] {
  const paths = new Set<string>([
    ...gitLines(root, ['diff', '--name-only', base]),
    ...gitLines(root, ['ls-files', '--others', '--exclude-standard']),
  ]);
  return [...paths].map(toPosix).filter((path) => isTestFile(path));
}

function gitLines(root: string, args: readonly string[]): string[] {
  const result = spawnSync('git', [...args], { cwd: root, encoding: 'utf8' });
  if (result.error || result.status !== 0) {
    const detail = (result.stderr || result.error?.message || '').trim();
    throw new Error(`git ${args.join(' ')} failed${detail ? `: ${detail}` : ''}`);
  }
  return result.stdout.split(/\r?\n/u).filter(Boolean);
}

function isAllowance(line: string): boolean {
  return /^\s*(?:\/\/|#|\/\*)\s*text-contract:\s*\S/u.test(line);
}

function codeOf(line: string): string {
  const trimmed = line.trim();
  if (trimmed.startsWith('//') || trimmed.startsWith('#')) return '';
  return line;
}

function statementExtent(lines: readonly string[], index: number): { start: number; end: number } {
  let start = index;
  const previous = lines[index - 1]?.trim() ?? '';
  if (/(?:const|let|var\s+)?[A-Za-z_]\w*\s*=\s*$/u.test(previous)) start = index - 1;
  let depth = 0;
  let opened = false;
  let end = start;
  for (let cursor = start; cursor < lines.length && cursor <= start + 12; cursor += 1) {
    for (const character of lines[cursor] ?? '') {
      if (character === '(') {
        depth += 1;
        opened = true;
      } else if (character === ')') {
        depth -= 1;
      }
    }
    end = cursor;
    if (opened && depth <= 0) break;
    if (!opened && /;\s*(?:\/\/.*)?$/u.test(lines[cursor] ?? '')) break;
  }
  return { start, end };
}

function assignedVariable(statement: string): string | undefined {
  return /(?:const|let|var\s+)?([A-Za-z_]\w*)\s*=/.exec(statement)?.[1];
}

function parsesVariable(segment: string, variable: string): boolean {
  const tokens = ['parse(', 'JSON.parse', 'json.loads', 'yaml.safe_load', 'tomllib.loads'];
  return tokens.some((token) => {
    let from = 0;
    while (from < segment.length) {
      const at = segment.indexOf(token, from);
      if (at < 0) return false;
      const call = segment.slice(at, at + token.length + variable.length + 80);
      if (new RegExp(`\\b${variable}\\b`, 'u').test(call)) return true;
      from = at + token.length;
    }
    return false;
  });
}

function assertionOffset(source: string, variable: string): number {
  let offset = 0;
  for (const line of source.split('\n')) {
    if (lineAssertsOn(line, variable)) return offset;
    offset += line.length + 1;
  }
  return -1;
}

function lineAssertsOn(line: string, variable: string): boolean {
  if (!variable) return false;
  const name = variable.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const patterns = [
    `\\bassert\\.match\\s*\\(\\s*${name}\\b`,
    `\\b${name}\\s*\\.match\\s*\\(`,
    `\\b${name}\\s*\\.includes\\s*\\(`,
    `\\b${name}\\s*\\.indexOf\\s*\\(`,
    `\\b${name}\\s*\\.count\\s*\\(`,
    `\\btoContain\\s*\\(\\s*${name}\\b`,
    `\\btoMatch\\s*\\(\\s*${name}\\b`,
    `\\bexpect\\s*\\(\\s*${name}\\b[^\\n]{0,120}\\.\\s*to(?:Contain|Match)\\s*\\(`,
    `\\bre\\.search\\s*\\([^\\n]*\\b${name}\\b`,
    `\\bin\\s+${name}\\b`,
  ];
  return patterns.some((pattern) => new RegExp(pattern, 'u').test(line));
}

function assertsRawText(statement: string): boolean {
  return /assert\.match\s*\(|\.match\s*\(|\.includes\s*\(|\.indexOf\s*\(|toContain|toMatch|re\.search|\.count\s*\(/u.test(
    statement,
  );
}

function toPosix(path: string): string {
  return path.replaceAll('\\', '/');
}

function main(): number {
  try {
    return runTextOnlyTestReport(resolve(fileURLToPath(import.meta.url), '..', '..'), process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
