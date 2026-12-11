import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  type Command,
  type CommandResult,
  type ResolvedRelease,
  bumpBranch,
  parseOpenArguments,
  readPinnedContractSet,
  runCaptureBump,
} from './capture-bump.mts';

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);
const REPOSITORY = 'gx-capture/cert-prep';
const ISSUE_URL = `https://github.com/${REPOSITORY}/issues/42`;

/** The resolve-capture-release outputs for a newer release. */
function release(overrides: Partial<ResolvedRelease> = {}): ResolvedRelease {
  return {
    tag: 'v0.8.1',
    version: '0.8.1',
    manifestSha256: SHA_A,
    contractClassification: 'additive',
    contractSetSha256: SHA_B,
    changed: true,
    mode: 'route-a',
    ...overrides,
  };
}

type FakeState = {
  readonly branchExists?: boolean;
  readonly pulls?: readonly { number: number; state: string }[];
};

/** A fake runner for git, gh, node, pnpm, uv and cargo that records calls. */
function fakeRunner(state: FakeState = {}) {
  const calls: Command[] = [];
  const ok = (stdout = ''): CommandResult => ({
    status: 0,
    stdout,
    stderr: '',
  });
  const runner = (command: Command): CommandResult => {
    calls.push(command);
    const [first, second] = command.args;
    if (command.command === 'git' && first === 'ls-remote')
      return ok(
        state.branchExists ? `abc\trefs/heads/${command.args[3]}\n` : '',
      );
    if (command.command === 'gh' && first === 'pr' && second === 'list')
      return ok(JSON.stringify(state.pulls ?? []));
    if (command.command === 'git' && first === 'status')
      return ok(' M release/capture-version.json\n');
    if (command.command === 'node' && command.args[1] === 'plan')
      return ok('{"mode":"plan"}');
    if (command.command === 'gh' && first === 'issue' && second === 'create')
      return ok(`${ISSUE_URL}\n`);
    return ok();
  };
  return { runner, calls };
}

const words = (calls: readonly Command[]) =>
  calls.map((call) => [call.command, ...call.args].join(' '));

function run(target: ResolvedRelease, state: FakeState = {}, dryRun = false) {
  const { runner, calls } = fakeRunner(state);
  const lines: string[] = [];
  const decision = runCaptureBump(target, runner, {
    dryRun,
    from: '0.8.0',
    repository: REPOSITORY,
    log: (line) => lines.push(line),
  });
  return { decision, calls, lines };
}

function issueCommand(
  calls: readonly Command[],
  verb: 'create' | 'edit',
): Command {
  const command = calls.find(
    (call) =>
      call.command === 'gh' &&
      call.args[0] === 'issue' &&
      call.args[1] === verb,
  );
  assert.ok(command, `gh issue ${verb}`);
  return command;
}

function argument(command: Command, name: string): string {
  const index = command.args.indexOf(name);
  const value = index >= 0 ? command.args[index + 1] : undefined;
  assert.equal(typeof value, 'string', name);
  if (typeof value !== 'string') throw new Error(name);
  return value;
}

/**
 * Title and body from the compare link, decoded with `decodeURIComponent`.
 * `encodeURIComponent` leaves parentheses in place, so the destination is
 * read by matching balanced parentheses rather than stopping at the first one.
 */
function compareLink(body: string): {
  href: string;
  title: string;
  pullBody: string;
} {
  const label = '[Open the pull request](';
  const start = body.indexOf(label);
  assert.ok(start >= 0, 'compare link');
  let index = start + label.length;
  let depth = 1;
  while (index < body.length && depth > 0) {
    const char = body[index];
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    if (depth > 0) index += 1;
  }
  assert.equal(depth, 0, 'compare link parentheses');
  const href = body.slice(start + label.length, index);
  const query = href.slice(href.indexOf('?') + 1);
  const read = (name: string): string => {
    const part = query.split('&').find((item) => item.startsWith(`${name}=`));
    if (!part) throw new Error(`missing ${name}`);
    return decodeURIComponent(part.slice(name.length + 1));
  };
  return { href, title: read('title'), pullBody: read('body') };
}

test('an unchanged release is a no-op that runs no command', () => {
  const { decision, calls } = run(
    release({ version: '0.8.0', tag: 'v0.8.0', changed: false }),
  );
  assert.equal(decision.action, 'no-op');
  assert.deepEqual(calls, []);
});

test('an existing PR for the version skips the bump', () => {
  const { decision, calls } = run(release(), {
    pulls: [{ number: 41, state: 'CLOSED' }],
  });
  assert.equal(decision.action, 'skip');
  assert.match(decision.action === 'skip' ? decision.reason : '', /#41/u);
  assert.deepEqual(
    calls.map((call) => call.command),
    ['git', 'gh'],
  );
});

test('an existing branch for the version skips the bump', () => {
  const { decision, calls } = run(release(), { branchExists: true });
  assert.equal(decision.action, 'skip');
  assert.ok(!words(calls).some((call) => call.startsWith('node')));
});

for (const classification of ['additive', 'no-impact'] as const) {
  test(`a ${classification} release pushes the branch and opens an issue after the bump steps`, () => {
    const { decision, calls } = run(
      release({ contractClassification: classification }),
    );
    assert.equal(decision.action, 'open-issue');
    assert.ok(decision.action === 'open-issue');
    const commands = words(calls);
    const order = [
      'node tools/version-owner.mts apply --version 0.8.1',
      `node tools/capture-bump.mts update-schema-pins --mode route-a --manifest-sha256 ${SHA_A}`,
      'pnpm install --lockfile-only',
      'uv lock --upgrade-package capture-runtime-client',
      'cargo metadata --format-version 1 --manifest-path apps/cert-prep-desktop/src-tauri/Cargo.toml',
      'pnpm install --frozen-lockfile',
      'pnpm nx run cert-prep-backend:generate-openapi-client --skip-nx-cache',
      'node tools/version-owner.mts check',
      'git status --porcelain',
      'git switch --create bot/capture-bump-0.8.1',
      'git add --all',
      'git -c user.name=github-actions[bot] -c user.email=41898282+github-actions[bot]@users.noreply.github.com commit --message',
      'git push origin HEAD:refs/heads/bot/capture-bump-0.8.1',
      'gh issue create',
      'gh issue edit 42',
    ].map((expected) => commands.findIndex((call) => call.startsWith(expected)));
    assert.ok(
      order.every((index) => index >= 0),
      commands.join('\n'),
    );
    assert.deepEqual(
      order,
      [...order].sort((a, b) => a - b),
    );
    assert.ok(!commands.some((call) => call.startsWith('gh pr create')));
    // Locks are refreshed only for Capture packages, never a blanket upgrade.
    assert.ok(
      !commands.some((call) =>
        /^(?:pnpm|cargo) (?:update|up)\b|--upgrade(?!-package)/u.test(call),
      ),
    );
    const create = issueCommand(calls, 'create');
    const edit = issueCommand(calls, 'edit');
    assert.equal(edit.args[2], '42');
    assert.ok(!create.args.includes('--draft'));
    assert.equal(
      argument(create, '--title'),
      'Capture Runtime 0.8.1 is available: open the bump pull request',
    );
    const createBody = argument(create, '--body');
    const editBody = argument(edit, '--body');
    assert.doesNotMatch(createBody, /\[Open the pull request\]/u);
    assert.match(
      createBody,
      /does not allow GitHub Actions to open pull requests/u,
    );
    assert.match(createBody, new RegExp(`\`${classification}\``, 'u'));
    assert.match(createBody, new RegExp(SHA_A, 'u'));
    assert.match(createBody, new RegExp(SHA_B, 'u'));
    assert.match(createBody, /`pnpm ci:local`/u);
    assert.match(createBody, /## Before merging/u);
    assert.doesNotMatch(create.args.join(' '), /需遷移/u);
    assert.doesNotMatch(`${createBody}\n${editBody}`, /GITHUB_TOKEN/u);
    assert.doesNotMatch(editBody, /as a draft/u);
    const link = compareLink(editBody);
    assert.match(
      link.href,
      new RegExp(
        `^https://github.com/${REPOSITORY}/compare/main\\.\\.\\.bot/capture-bump-0\\.8\\.1\\?expand=1&title=[^&]+&body=[^&]+$`,
        'u',
      ),
    );
    assert.equal(link.title, decision.title);
    assert.equal(link.pullBody, `${decision.body}\n\nCloses #42`);
    assert.equal(link.pullBody.split('\n').at(-1), 'Closes #42');
    assert.equal(
      createBody,
      editBody.replace(`\n\n[Open the pull request](${link.href})`, ''),
    );
  });
}

for (const classification of ['breaking', 'manual-review'] as const) {
  test(`a ${classification} release opens an issue that asks for a draft pull request`, () => {
    const { decision, calls } = run(
      release({ contractClassification: classification }),
    );
    assert.equal(decision.action, 'open-issue');
    assert.ok(decision.action === 'open-issue');
    const create = issueCommand(calls, 'create');
    const edit = issueCommand(calls, 'edit');
    assert.ok(!create.args.includes('--draft'));
    assert.equal(
      argument(create, '--title'),
      'Capture Runtime 0.8.1 is available: open the bump pull request (需遷移 / migration required)',
    );
    const createBody = argument(create, '--body');
    assert.match(createBody, /Open the pull request as a draft/u);
    assert.match(createBody, /a link cannot make a draft/u);
    const editBody = argument(edit, '--body');
    const link = compareLink(editBody);
    assert.equal(
      createBody,
      editBody.replace(`\n\n[Open the pull request](${link.href})`, ''),
    );
    assert.equal(
      link.title,
      `chore(capture): bump Capture Runtime to 0.8.1 (需遷移 / migration required)`,
    );
    assert.equal(link.title, decision.title);
    assert.match(link.pullBody, /需遷移 \/ migration required/u);
    assert.match(link.pullBody, new RegExp(`\`${classification}\``, 'u'));
    assert.equal(link.pullBody, `${decision.body}\n\nCloses #42`);
    assert.match(argument(edit, '--body'), /Open the pull request as a draft/u);
  });
}

test('a dry run plans the bump without running any write', () => {
  const { decision, calls, lines } = run(release(), {}, true);
  assert.equal(decision.action, 'open-issue');
  assert.deepEqual(words(calls), [
    'git ls-remote --heads origin refs/heads/bot/capture-bump-0.8.1',
    'gh pr list --head bot/capture-bump-0.8.1 --state all --json number,state --limit 1',
    'node tools/version-owner.mts plan --version 0.8.1',
  ]);
  assert.ok(lines.some((line) => line.includes('gh issue create')));
  assert.ok(
    lines.some((line) => line.includes('gh issue edit') && line.includes('<n>')),
  );
  assert.ok(!lines.some((line) => line.includes('gh pr create')));
});

test('a failing step stops before anything is committed or pushed', () => {
  const { runner, calls } = fakeRunner();
  const failing = (command: Command): CommandResult =>
    command.command === 'uv'
      ? (calls.push(command), { status: 1, stdout: '', stderr: 'no index' })
      : runner(command);
  assert.throws(
    () =>
      runCaptureBump(release(), failing, {
        dryRun: false,
        from: '0.8.0',
        repository: REPOSITORY,
        log: () => undefined,
      }),
    /uv lock --upgrade-package failed/u,
  );
  assert.ok(!words(calls).some((call) => call.startsWith('git push')));
});

test('a failed issue create stops after the push and does not edit the issue', () => {
  const { runner, calls } = fakeRunner();
  const failing = (command: Command): CommandResult => {
    if (
      command.command === 'gh' &&
      command.args[0] === 'issue' &&
      command.args[1] === 'create'
    ) {
      calls.push(command);
      return { status: 1, stdout: '', stderr: 'createPullRequest denied' };
    }
    return runner(command);
  };
  assert.throws(
    () =>
      runCaptureBump(release(), failing, {
        dryRun: false,
        from: '0.8.0',
        repository: REPOSITORY,
        log: () => undefined,
      }),
    /gh issue create failed/u,
  );
  const commands = words(calls);
  const pushAt = commands.findIndex((call) => call.startsWith('git push'));
  const createAt = commands.findIndex((call) =>
    call.startsWith('gh issue create'),
  );
  assert.ok(pushAt >= 0 && createAt > pushAt);
  assert.ok(!commands.some((call) => call.startsWith('gh issue edit')));
});

test('an unparseable issue URL fails after the push and does not edit the issue', () => {
  const { runner, calls } = fakeRunner();
  const unparseable = (command: Command): CommandResult => {
    if (
      command.command === 'gh' &&
      command.args[0] === 'issue' &&
      command.args[1] === 'create'
    ) {
      calls.push(command);
      return {
        status: 0,
        stdout: `https://github.com/${REPOSITORY}/pull/42\n`,
        stderr: '',
      };
    }
    return runner(command);
  };
  assert.throws(
    () =>
      runCaptureBump(release(), unparseable, {
        dryRun: false,
        from: '0.8.0',
        repository: REPOSITORY,
        log: () => undefined,
      }),
    /printed no issue URL/u,
  );
  const commands = words(calls);
  const pushAt = commands.findIndex((call) => call.startsWith('git push'));
  const createAt = commands.findIndex((call) =>
    call.startsWith('gh issue create'),
  );
  assert.ok(pushAt >= 0 && createAt > pushAt);
  assert.ok(!commands.some((call) => call.startsWith('gh issue edit')));
});

test('arguments are validated before anything runs', () => {
  const args = [
    '--tag',
    'v0.8.1',
    '--version',
    '0.8.1',
    '--manifest-sha256',
    SHA_A,
    '--contract-classification',
    'additive',
    '--contract-set-sha256',
    SHA_B,
    '--changed',
    'true',
    '--repository',
    REPOSITORY,
  ];
  assert.equal(parseOpenArguments(args).release.version, '0.8.1');
  assert.equal(parseOpenArguments(args).repository, REPOSITORY);
  assert.equal(parseOpenArguments([...args, '--dry-run']).dryRun, true);
  const replace = (name: string, value: string) => {
    const copy = [...args];
    copy[copy.indexOf(name) + 1] = value;
    return copy;
  };
  assert.throws(() => parseOpenArguments(replace('--tag', 'v0.8.2')));
  assert.throws(() => parseOpenArguments(replace('--version', '0.8.1; rm')));
  assert.throws(() => parseOpenArguments(replace('--manifest-sha256', 'x')));
  assert.throws(() =>
    parseOpenArguments(replace('--contract-classification', 'minor')),
  );
  assert.throws(() => parseOpenArguments(replace('--changed', 'yes')));
  assert.throws(() => parseOpenArguments([...args, '--tag', 'v0.8.1']));
  assert.throws(() => parseOpenArguments(replace('--repository', 'cert-prep')));
  assert.throws(() =>
    parseOpenArguments(replace('--repository', 'owner/name/extra')),
  );
  assert.throws(() =>
    parseOpenArguments(replace('--repository', 'owner/bad name')),
  );
  assert.throws(() =>
    parseOpenArguments(replace('--repository', 'owner/name?')),
  );
  assert.equal(
    parseOpenArguments(replace('--repository', 'my-org/cert_prep.v1'))
      .repository,
    'my-org/cert_prep.v1',
  );
  assert.throws(() =>
    parseOpenArguments(
      args.filter(
        (arg, index) =>
          arg !== '--repository' && args[index - 1] !== '--repository',
      ),
    ),
  );
});

test('the pinned contract-set digest comes only from an attested manifest', () => {
  for (const attested of [true, false]) {
    let directory = '';
    const lines: string[] = [];
    const digest = readPinnedContractSet(
      (command) => {
        if (command.args[1] === 'download') {
          directory = command.args[command.args.indexOf('--dir') + 1];
          writeFileSync(
            join(directory, 'capture-runtime-candidate-manifest.json'),
            JSON.stringify({
              releaseVersion: '0.8.0',
              contractSetSha256: SHA_B,
            }),
          );
        }
        const verify = command.args[0] === 'attestation';
        return { status: verify && !attested ? 1 : 0, stdout: '', stderr: '' };
      },
      '0.8.0',
      (line) => lines.push(line),
    );
    assert.equal(digest, attested ? SHA_B : '');
    assert.equal(lines.length, attested ? 0 : 1);
    assert.equal(existsSync(directory), false, 'temp directory is removed');
  }
});

test('bump branches are versioned', () => {
  assert.equal(bumpBranch('1.2.3'), 'bot/capture-bump-1.2.3');
});
