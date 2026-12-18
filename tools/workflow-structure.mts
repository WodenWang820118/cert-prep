/** Parsed GitHub Actions workflow: jobs, effective permissions, env, and commands.

Comments are discarded by the YAML parser, so a commented-out line cannot satisfy
a contract. Effective permissions inherit the workflow level when a job omits
`permissions` (a job value replaces the workflow value, including scalar
`read-all` / `write-all`). Effective env is workflow, then job, then step.
*/
import { parse } from 'yaml';

export interface ShellCommand {
  /** Continuation-joined command with quotes preserved and whitespace collapsed. */
  readonly text: string;
  /** Argv of `text` with quotes removed. */
  readonly tokens: readonly string[];
}

export interface WorkflowStep {
  readonly name?: string;
  readonly id?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly commands: readonly ShellCommand[];
  /** Env declared on the step. */
  readonly env: Readonly<Record<string, string>>;
  /** Workflow, then job, then step. */
  readonly effectiveEnv: Readonly<Record<string, string>>;
  readonly with: Readonly<Record<string, string>>;
}

export type PermissionMode = 'absent' | 'read-all' | 'write-all' | 'none' | 'map';

export interface Permissions {
  readonly mode: PermissionMode;
  /** Set when `mode` is `map`. GitHub treats omitted scopes as `none`. */
  readonly scopes: Readonly<Record<string, string>>;
  /** True when the job omits `permissions` and takes the workflow value. */
  readonly inherited: boolean;
}

export interface WorkflowJob {
  readonly id: string;
  readonly name?: string;
  readonly needs: readonly string[];
  readonly if?: string;
  readonly permissions: Permissions;
  readonly environment?: string;
  readonly uses?: string;
  readonly env: Readonly<Record<string, string>>;
  readonly effectiveEnv: Readonly<Record<string, string>>;
  readonly with: Readonly<Record<string, string>>;
  readonly steps: readonly WorkflowStep[];
}

export interface WorkflowFile {
  readonly permissions: Permissions;
  readonly env: Readonly<Record<string, string>>;
  readonly jobs: readonly WorkflowJob[];
  /** Parsed document. Comments are already discarded. */
  readonly document: unknown;
}

export interface FrozenInstall {
  readonly job: WorkflowJob;
  readonly step: WorkflowStep;
  readonly command: ShellCommand;
}

export function parseWorkflow(text: string): WorkflowFile {
  const document: unknown = parse(text);
  const root = asRecord(document) ?? {};
  const permissions = permissionsFrom(root.permissions, false);
  const env = stringMap(root.env);
  return {
    permissions,
    env,
    jobs: jobsFrom(root.jobs, permissions, env),
    document,
  };
}

export function requireJob(workflow: WorkflowFile, id: string): WorkflowJob {
  const job = workflow.jobs.find((candidate) => candidate.id === id);
  if (!job) throw new Error(`workflow is missing job ${id}`);
  return job;
}

/** Read grant for one scope. `metadata` stays `read` when a map omits it. */
export function permissionScope(permissions: Permissions, scope: string): string {
  if (permissions.mode === 'read-all') return 'read';
  if (permissions.mode === 'write-all') return 'write';
  if (permissions.mode === 'none') return 'none';
  if (permissions.mode === 'absent') return 'absent';
  if (scope === 'metadata' && permissions.scopes[scope] === undefined) return 'read';
  return permissions.scopes[scope] ?? 'none';
}

/** `pnpm install` commands that pass `--frozen-lockfile`, in job and step order. */
export function frozenInstalls(workflow: WorkflowFile): readonly FrozenInstall[] {
  const found: FrozenInstall[] = [];
  for (const job of workflow.jobs) {
    for (const step of job.steps) {
      for (const command of step.commands) {
        if (
          command.tokens[0] === 'pnpm' &&
          command.tokens[1] === 'install' &&
          command.tokens.includes('--frozen-lockfile')
        ) {
          found.push({ job, step, command });
        }
      }
    }
  }
  return found;
}

/** Every string key and scalar in a parsed document, comments excluded. */
export function workflowScalars(value: unknown): readonly string[] {
  const found: string[] = [];
  const seen = new WeakSet<object>();
  const visit = (item: unknown): void => {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      found.push(String(item));
      return;
    }
    if (Array.isArray(item)) {
      if (seen.has(item)) return;
      seen.add(item);
      for (const entry of item) visit(entry);
      return;
    }
    const record = asRecord(item);
    if (!record || seen.has(record)) return;
    seen.add(record);
    for (const [key, entry] of Object.entries(record)) {
      found.push(key);
      visit(entry);
    }
  };
  visit(value);
  return found;
}

/**
 * Executable commands in a step `run`. Line continuations join, and `&&`, `||`,
 * `|`, and `;` split only outside quotes, substitutions, and `case` bodies.
 * Whitespace is collapsed in each command.
 */
function commandsIn(run: string): readonly ShellCommand[] {
  const commands: ShellCommand[] = [];
  let caseDepth = 0;
  let caseText = '';
  for (const line of logicalLines(run)) {
    const scanned = scanLine(line, caseDepth);
    if (caseDepth > 0) {
      const [continued, ...after] = scanned.parts;
      caseText = `${caseText} ${continued ?? ''}`.trim();
      if (scanned.caseDepth === 0) {
        pushCommand(commands, caseText);
        caseText = '';
        for (const part of after) pushCommand(commands, part);
      } else if (after.length > 0) {
        throw new Error('shell case must close before another command on the same line');
      }
    } else if (scanned.caseDepth > 0) {
      const opened = scanned.parts[scanned.parts.length - 1] ?? '';
      for (const part of scanned.parts.slice(0, -1)) pushCommand(commands, part);
      caseText = opened;
    } else {
      for (const part of scanned.parts) pushCommand(commands, part);
    }
    caseDepth = scanned.caseDepth;
  }
  if (caseDepth !== 0) throw new Error('shell case is missing esac');
  return commands;
}

function jobsFrom(
  value: unknown,
  workflowPermissions: Permissions,
  workflowEnv: Readonly<Record<string, string>>,
): WorkflowJob[] {
  const record = asRecord(value);
  if (!record) return [];
  return Object.entries(record).map(([id, entry]) => {
    const job = asRecord(entry) ?? {};
    const env = stringMap(job.env);
    const permissions = Object.prototype.hasOwnProperty.call(job, 'permissions')
      ? permissionsFrom(job.permissions, false)
      : { ...workflowPermissions, inherited: true };
    return {
      id,
      name: asString(job.name),
      needs: needsOf(job.needs),
      if: asString(job.if),
      permissions,
      environment: environmentName(job.environment),
      uses: asString(job.uses),
      env,
      effectiveEnv: mergeEnv(workflowEnv, env),
      with: stringMap(job.with),
      steps: stepsFrom(job.steps, mergeEnv(workflowEnv, env)),
    };
  });
}

function stepsFrom(
  value: unknown,
  jobEnv: Readonly<Record<string, string>>,
): WorkflowStep[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => {
    const step = asRecord(entry) ?? {};
    const env = stringMap(step.env);
    const run = typeof step.run === 'string' ? step.run : undefined;
    return {
      name: asString(step.name),
      id: asString(step.id),
      if: asString(step.if),
      uses: asString(step.uses),
      run,
      commands: run === undefined ? [] : commandsIn(run),
      env,
      effectiveEnv: mergeEnv(jobEnv, env),
      with: stringMap(step.with),
    };
  });
}

function permissionsFrom(value: unknown, inherited: boolean): Permissions {
  if (value === undefined) return { mode: 'absent', scopes: {}, inherited };
  if (value === 'read-all' || value === 'write-all') {
    return { mode: value, scopes: {}, inherited };
  }
  const record = asRecord(value);
  if (!record || Object.keys(record).length === 0) {
    return { mode: 'none', scopes: {}, inherited };
  }
  return { mode: 'map', scopes: stringMap(record), inherited };
}

function needsOf(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string');
}

function environmentName(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  return asString(asRecord(value)?.name);
}

function mergeEnv(
  ...layers: readonly Readonly<Record<string, string>>[]
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const layer of layers) Object.assign(merged, layer);
  return merged;
}

function stringMap(value: unknown): Record<string, string> {
  const record = asRecord(value);
  if (!record) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(record)) {
    const text = asString(entry);
    if (text !== undefined) result[key] = text;
  }
  return result;
}

function normalizeSpace(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

function pushCommand(commands: ShellCommand[], command: string): void {
  const text = normalizeSpace(command);
  if (!text) return;
  commands.push({ text, tokens: tokenize(command) });
}

function logicalLines(run: string): readonly string[] {
  const lines: string[] = [];
  let buffer = '';
  let joining = false;
  for (const raw of run.split(/\r?\n/u)) {
    const code = stripComment(raw.trimEnd()).trim();
    // A comment or blank line is not a continuation, even when it ends in ` or \.
    if (code.length === 0) {
      if (!joining) continue;
      lines.push(buffer);
      buffer = '';
      joining = false;
      continue;
    }
    const continued = /(?:`|\\)$/u.test(code);
    const piece = (continued ? code.slice(0, -1) : code).trim();
    buffer = joining ? `${buffer} ${piece}` : piece;
    if (continued) {
      joining = true;
      continue;
    }
    lines.push(buffer);
    buffer = '';
    joining = false;
  }
  if (buffer.length > 0) lines.push(buffer);
  return lines;
}

function stripComment(line: string): string {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index] ?? '';
    if (quote === '"') {
      if (character === '\\') {
        index += 1;
        continue;
      }
      if (character === '"') quote = null;
      continue;
    }
    if (quote === "'") {
      if (character === "'") quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '\\') {
      index += 1;
      continue;
    }
    if (character === '#' && startsWord(line, index)) return line.slice(0, index).trimEnd();
  }
  return line;
}

/** A shell word starts at the beginning of the line or after whitespace or a metacharacter. */
function startsWord(line: string, index: number): boolean {
  if (index === 0) return true;
  return /[\s;|&()<>]/u.test(line[index - 1] ?? '');
}

type ShellFrame = 'squote' | 'dquote' | 'subst' | 'paren';

interface LineScan {
  readonly parts: readonly string[];
  readonly caseDepth: number;
}

/**
 * Splits one logical line. `case`/`esac` stay intact because `|` and `;;` are
 * pattern syntax there. `$(...)` and parentheses keep their separators.
 * Heredocs, `|&`, and unquoted backticks are rejected.
 */
function scanLine(line: string, caseDepth: number): LineScan {
  const parts: string[] = [];
  const stack: ShellFrame[] = [];
  let current = '';
  let depth = caseDepth;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index] ?? '';
    const top = stack[stack.length - 1];
    if (top === 'squote') {
      current += character;
      if (character === "'") stack.pop();
      continue;
    }
    if (character === '\\') {
      current += character;
      const escaped = line[index + 1];
      if (escaped !== undefined) {
        current += escaped;
        index += 1;
      }
      continue;
    }
    if (top === 'dquote') {
      if (character === '$' && line[index + 1] === '(') {
        current += '$(';
        stack.push('subst');
        index += 1;
        continue;
      }
      current += character;
      if (character === '"') stack.pop();
      continue;
    }
    if (character === '`') throw new Error('shell backtick substitution is not supported');
    if (character === '"' || character === "'") {
      current += character;
      stack.push(character === '"' ? 'dquote' : 'squote');
      continue;
    }
    if (character === '$' && line[index + 1] === '(') {
      current += '$(';
      stack.push('subst');
      index += 1;
      continue;
    }
    if (character === '(') {
      current += character;
      stack.push('paren');
      continue;
    }
    if (character === ')') {
      current += character;
      if (top === 'subst' || top === 'paren') stack.pop();
      continue;
    }
    if (stack.length > 0) {
      current += character;
      continue;
    }
    if (character === '<' && line[index + 1] === '<') {
      throw new Error('shell heredoc is not supported');
    }
    if (character === '|' && line[index + 1] === '&') {
      throw new Error('shell operator |& is not supported');
    }
    const width = separatorWidth(line, index);
    if (width > 0 && depth === 0) {
      current = pushPart(parts, current);
      index += width - 1;
      continue;
    }
    if (/[A-Za-z_]/u.test(character) && startsWord(line, index)) {
      const word = readWord(line, index);
      if (word === 'case') depth += 1;
      else if (word === 'esac' && depth > 0) depth -= 1;
      current += word;
      index += word.length - 1;
      continue;
    }
    current += character;
  }
  pushPart(parts, current);
  return { parts, caseDepth: depth };
}

function separatorWidth(line: string, index: number): number {
  const character = line[index];
  const next = line[index + 1];
  if (character === '&' && next === '&') return 2;
  if (character === '|' && next === '|') return 2;
  if (character === '|' && next !== '&') return 1;
  if (character === ';' && next !== ';') return 1;
  return 0;
}

function readWord(line: string, index: number): string {
  let end = index;
  while (end < line.length && /[A-Za-z0-9_]/u.test(line[end] ?? '')) end += 1;
  return line.slice(index, end);
}

function pushPart(parts: string[], current: string): string {
  const text = current.trim();
  if (text.length > 0) parts.push(text);
  return '';
}

function tokenize(command: string): readonly string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index] ?? '';
    if (quote === '"') {
      if (character === '\\') {
        current += command[index + 1] ?? '';
        index += 1;
        continue;
      }
      if (character === '"') quote = null;
      else current += character;
      continue;
    }
    if (quote === "'") {
      if (character === "'") quote = null;
      else current += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      hasToken = true;
      continue;
    }
    if (character === ' ' || character === '\t') {
      if (hasToken) tokens.push(current);
      current = '';
      hasToken = false;
      continue;
    }
    current += character;
    hasToken = true;
  }
  if (hasToken) tokens.push(current);
  return tokens;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return undefined;
}
