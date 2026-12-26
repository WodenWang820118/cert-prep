import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { validateCleanInstallEvidence } from './assemble.ts';
import { resolveNx } from '../nx-entry.mts';
import {
  frozenInstalls,
  parseWorkflow,
  permissionScope,
  requireJob,
  workflowScalars,
  type ShellCommand,
  type WorkflowFile,
  type WorkflowJob,
} from '../workflow-structure.mts';

const workflow = readFileSync(
  resolve(import.meta.dirname, '../../.github/workflows/release-alpha.yml'),
  'utf8',
).replaceAll('\r\n', '\n');
const parsedWorkflow = parseWorkflow(workflow);
const ciWorkflow = readFileSync(
  resolve(import.meta.dirname, '../../.github/workflows/ci.yml'),
  'utf8',
).replaceAll('\r\n', '\n');
const captureCandidateWorkflow = readFileSync(
  resolve(
    import.meta.dirname,
    '../../.github/workflows/capture-candidate-gate.yml',
  ),
  'utf8',
).replaceAll('\r\n', '\n');
const captureBumpWorkflow = readFileSync(
  resolve(import.meta.dirname, '../../.github/workflows/capture-bump.yml'),
  'utf8',
).replaceAll('\r\n', '\n');
const packageJson = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'),
);
const lockfile = readFileSync(
  resolve(import.meta.dirname, '../../pnpm-lock.yaml'),
  'utf8',
);
const npmrcExample = readFileSync(
  resolve(import.meta.dirname, '../../.npmrc.example'),
  'utf8',
).replaceAll('\r\n', '\n');
const gitAttributes = readFileSync(
  resolve(import.meta.dirname, '../../.gitattributes'),
  'utf8',
);
const cleanInstallPath = resolve(import.meta.dirname, 'clean-install.ps1');
const cleanInstall = readFileSync(cleanInstallPath, 'utf8');
const captureAdoptionVersion = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, '../capture-runtime-version.json'),
    'utf8',
  ),
).runtimeVersion as string;
const nodeVersion = readFileSync(
  resolve(import.meta.dirname, '../../.node-version'),
  'utf8',
).trim();
const expectedPnpmVersion = /^pnpm@(\d+\.\d+\.\d+)$/.exec(
  packageJson.packageManager,
)?.[1];

const windowsOwnedProjects = [
  'cert-prep-contracts',
  'cert-prep-ollama',
  'cert-prep-backend',
  'cert-prep-api',
  'cert-prep',
];

const portableProjects = [
  'cert-prep',
  'cert-prep-contracts',
  'cert-prep-ollama',
  'cert-prep-backend',
];

const windowsOwnedTestProjects = windowsOwnedProjects.filter(
  (project) => project !== 'cert-prep-api',
);

const workspaceRoot = resolve(import.meta.dirname, '../..');
const nxTargetsByProject = new Map<string, Set<string>>();

function nxTargets(project: string): Set<string> {
  const cached = nxTargetsByProject.get(project);
  if (cached) {
    return cached;
  }

  const output = execFileSync(
    process.execPath,
    [resolveNx(), 'show', 'project', project, '--json'],
    {
      cwd: workspaceRoot,
      encoding: 'utf8',
    },
  );
  const targets = new Set(Object.keys(JSON.parse(output).targets ?? {}));
  nxTargetsByProject.set(project, targets);
  return targets;
}

function assertNxTargetExists(project: string, target: string): void {
  assert.ok(
    nxTargets(project).has(target),
    `Nx target ${project}:${target} must exist`,
  );
}

function hasTokenSequence(
  tokens: readonly string[],
  sequence: readonly string[],
): boolean {
  if (sequence.length === 0 || tokens.length < sequence.length) return false;
  for (let i = 0; i <= tokens.length - sequence.length; i += 1) {
    if (sequence.every((token, offset) => tokens[i + offset] === token)) {
      return true;
    }
  }
  return false;
}

function jobCommands(job: WorkflowJob): readonly ShellCommand[] {
  return job.steps.flatMap((step) => step.commands);
}

function jobHasCommandSequence(
  job: WorkflowJob,
  sequence: readonly string[],
): boolean {
  return jobCommands(job).some((command) =>
    hasTokenSequence(command.tokens, sequence),
  );
}

function actionUses(parsed: WorkflowFile): string[] {
  const uses: string[] = [];
  for (const job of parsed.jobs) {
    if (job.uses) uses.push(job.uses);
    for (const step of job.steps) {
      if (step.uses) uses.push(step.uses);
    }
  }
  return uses;
}

function assertFrozenInstallAuth(parsed: WorkflowFile, label: string): void {
  const installs = frozenInstalls(parsed);
  assert.ok(installs.length > 0, `${label} must run a frozen install`);
  for (const step of parsed.jobs.flatMap((job) => job.steps)) {
    for (const command of step.commands) {
      if (command.tokens[0] !== 'pnpm' || command.tokens[1] !== 'install') continue;
      for (const flag of ['--trust-lockfile', '--offline', '--no-frozen-lockfile']) {
        assert.equal(command.tokens.includes(flag), false, `${label} must not pass ${flag}`);
      }
    }
  }
  for (const install of installs) {
    assert.equal(
      permissionScope(install.job.permissions, 'packages'),
      'read',
      `${label} frozen install job must grant packages: read`,
    );
    assert.match(
      install.step.effectiveEnv.NODE_AUTH_TOKEN ?? '',
      /^\$\{\{\s*github\.token\s*\}\}$/u,
      `${label} frozen installs must receive the GitHub token`,
    );
    const installAt = install.job.steps.indexOf(install.step);
    const setupNode = install.job.steps.slice(0, installAt).find(
      (step) =>
        step.uses?.startsWith('actions/setup-node@') === true &&
        step.with['registry-url'] === 'https://npm.pkg.github.com' &&
        step.with.scope === '@gx-capture',
    );
    assert.ok(
      setupNode,
      `${label} frozen install must follow a setup-node step with the GitHub Packages registry and @gx-capture scope`,
    );
  }
}

function assertSeparateNxQualitySteps(
  job: WorkflowJob,
  {
    stepLabel,
    projects,
    testProjects = projects,
    parallel,
    nextStepLabel,
  }: {
    stepLabel: string;
    projects: readonly string[];
    testProjects?: readonly string[];
    parallel: number;
    nextStepLabel: string;
  },
) {
  const lintCommand = [
    'pnpm',
    'nx',
    'run-many',
    '-t',
    'lint',
    '-p',
    ...projects,
    `--parallel=${parallel}`,
  ];
  const testCommand = [
    'pnpm',
    'nx',
    'run-many',
    '-t',
    'test',
    '-p',
    ...testProjects,
    `--parallel=${parallel}`,
  ];

  assert.equal(
    jobHasCommandSequence(job, ['pnpm', 'nx', 'run-many', '-t', 'lint', 'test']),
    false,
  );
  const lintStepIndex = job.steps.findIndex(
    (step) =>
      step.name === `Lint ${stepLabel}` &&
      step.commands.some((cmd) => hasTokenSequence(cmd.tokens, lintCommand)),
  );
  const testStepIndex = job.steps.findIndex(
    (step) =>
      step.name === `Test ${stepLabel}` &&
      step.commands.some((cmd) => hasTokenSequence(cmd.tokens, testCommand)),
  );
  const nextStepIndex = job.steps.findIndex(
    (step) => step.name === nextStepLabel,
  );

  assert.ok(lintStepIndex >= 0 && lintStepIndex < testStepIndex);
  assert.ok(testStepIndex < nextStepIndex);
}

test('release workflow keeps only the four phased jobs', () => {
  const parsed = parseWorkflow(workflow);
  assert.deepEqual(
    parsed.jobs.map((job) => job.id),
    [
      'build-candidate',
      'clean-install',
      'publish-alpha',
      'cleanup-incomplete-prerelease',
    ],
  );
  assert.deepEqual(requireJob(parsed, 'clean-install').needs, ['build-candidate']);
  assert.deepEqual(requireJob(parsed, 'publish-alpha').needs, [
    'build-candidate',
    'clean-install',
  ]);
});

test('parsed workflow permissions, env and commands ignore comments', () => {
  const parsed = parseWorkflow(`
permissions: write-all
env:
  LEVEL: workflow
  SHARED: workflow
jobs:
  inherited:
    if: success()
    env:
      LEVEL: job
    steps:
      - run: echo inherited
        env:
          LEVEL: step
  narrowed:
    permissions: read-all
    steps:
      - run: echo narrowed
  mapped:
    permissions:
      contents: read
    steps: []
  closed:
    permissions: {}
    steps: []
#  ghost:
#    steps:
#      - run: pnpm install --frozen-lockfile
`);
  assert.deepEqual(
    parsed.jobs.map((job) => job.id),
    ['inherited', 'narrowed', 'mapped', 'closed'],
  );
  const inherited = requireJob(parsed, 'inherited');
  assert.equal(inherited.if, 'success()');
  assert.equal(inherited.permissions.inherited, true);
  assert.equal(inherited.permissions.mode, 'write-all');
  assert.equal(permissionScope(inherited.permissions, 'packages'), 'write');
  assert.equal(inherited.effectiveEnv.LEVEL, 'job');
  assert.equal(inherited.effectiveEnv.SHARED, 'workflow');
  assert.equal(inherited.steps[0]?.effectiveEnv.LEVEL, 'step');
  assert.equal(inherited.steps[0]?.effectiveEnv.SHARED, 'workflow');
  assert.equal(inherited.steps[0]?.env.LEVEL, 'step');
  assert.deepEqual(inherited.steps[0]?.commands[0]?.tokens, ['echo', 'inherited']);
  const narrowed = requireJob(parsed, 'narrowed');
  assert.equal(narrowed.permissions.inherited, false);
  assert.equal(narrowed.permissions.mode, 'read-all');
  assert.equal(permissionScope(narrowed.permissions, 'contents'), 'read');
  const mapped = requireJob(parsed, 'mapped');
  assert.equal(mapped.permissions.inherited, false);
  assert.equal(permissionScope(mapped.permissions, 'contents'), 'read');
  assert.equal(permissionScope(mapped.permissions, 'packages'), 'none');
  assert.equal(permissionScope(mapped.permissions, 'metadata'), 'read');
  assert.equal(requireJob(parsed, 'closed').permissions.mode, 'none');
  assert.deepEqual(frozenInstalls(parsed), []);
});

test('dispatch and alpha-tag triggers require only public release confirmations', () => {
  const document = parsedWorkflow.document as {
    on?: {
      workflow_dispatch?: { inputs?: Record<string, unknown> };
      push?: { tags?: unknown[] };
    };
    concurrency?: { 'cancel-in-progress'?: unknown };
  };
  const inputs = document.on?.workflow_dispatch?.inputs ?? {};
  assert.ok('confirm_public_repository' in inputs);
  assert.ok('confirm_release_environment_protected' in inputs);
  assert.equal('confirm_hardware_runner_ready' in inputs, false);
  assert.ok(document.on?.push?.tags?.includes('cert-prep-v*-alpha.*'));
  assert.equal(document.concurrency?.['cancel-in-progress'], false);
});

test('all third-party actions are pinned', () => {
  const parsed = parseWorkflow(workflow);
  const uses = actionUses(parsed);
  assert.ok(uses.length >= 10);
  for (const use of uses) {
    const at = use.lastIndexOf('@');
    assert.ok(at > 0, `${use} must use an immutable SHA`);
    assert.match(use.slice(at + 1), /^[0-9a-f]{40}$/u, `${use} must use an immutable SHA`);
  }
  assert.ok(uses.includes('astral-sh/setup-uv@11f9893b081a58869d3b5fccaea48c9e9e46f990'));
});

test('every workflow sets up the Node.js version that .node-version names', () => {
  assert.match(nodeVersion, /^\d+\.\d+\.\d+$/u);
  assert.equal(packageJson.engines?.node, `>=${nodeVersion}`);
  const workflowDirectory = resolve(workspaceRoot, '.github/workflows');
  let setups = 0;
  for (const file of readdirSync(workflowDirectory)) {
    if (!/\.ya?ml$/u.test(file)) continue;
    const parsed = parseWorkflow(
      readFileSync(join(workflowDirectory, file), 'utf8').replaceAll('\r\n', '\n'),
    );
    for (const job of parsed.jobs) {
      for (const [index, step] of job.steps.entries()) {
        if (!step.uses?.startsWith('actions/setup-node@')) continue;
        setups += 1;
        // The file exists only in a job that checked the repository out before.
        const checkedOut = job.steps
          .slice(0, index)
          .some((earlier) => earlier.uses?.startsWith('actions/checkout@'));
        assert.deepEqual(
          [step.with['node-version-file'], step.with['node-version']],
          checkedOut ? ['.node-version', undefined] : [undefined, nodeVersion],
          `${file}: Node setup ${index + 1} must follow .node-version`,
        );
      }
    }
  }
  assert.ok(setups > 0);
});

test('package-manager entrypoints use the exact root pnpm declaration', () => {
  assert.ok(
    expectedPnpmVersion,
    'packageManager must declare an exact pnpm version',
  );
  assert.equal(packageJson.engines?.pnpm, expectedPnpmVersion);
  const versionPattern = expectedPnpmVersion.replaceAll('.', '\\.');
  assert.match(
    lockfile,
    new RegExp(
      `packageManagerDependencies:\\s+pnpm:\\s+specifier: ${versionPattern}\\s+version: ${versionPattern}`,
    ),
  );

  for (const source of [
    ciWorkflow,
    captureCandidateWorkflow,
    captureBumpWorkflow,
    workflow,
  ]) {
    const setupSteps = [
      ...source.matchAll(
        /      - (?:name:[^\n]*\n\s+)?uses:\s*pnpm\/action-setup@[^\n]+\n(?:(?!      - )[^\n]*\n)*/g,
      ),
    ];
    assert.ok(setupSteps.length > 0, 'workflow must install the declared pnpm');
    for (const step of setupSteps) {
      assert.ok(
        source.lastIndexOf('uses: actions/checkout@', step.index) >= 0,
        'checkout must precede packageManager discovery',
      );
      assert.doesNotMatch(step[0], /^\s+version:/m);
      assert.doesNotMatch(step[0], /^\s+package_json_file:/m);
      assert.match(step[0], /run_install:\s*false/);
    }
    assert.doesNotMatch(source, /PNPM_VERSION:/);
  }

  // A script either goes through pnpm, which runs the version packageManager
  // names, or runs a repo-local Node script directly (`node tools/...`,
  // `node apps/...`), which needs no package manager. Anything else (`npx`, a
  // global CLI) would bypass the packageManager pin.
  for (const [name, command] of Object.entries(packageJson.scripts ?? {})) {
    assert.match(
      command,
      /^(?:pnpm |node (?:tools|apps)\/)/,
      `package script ${name} must invoke pnpm or a repo-local node script`,
    );
  }
});

test('each frozen install carries its own packages read, token, and prior setup-node', () => {
  const setup = [
    '      - uses: actions/setup-node@0123456789abcdef0123456789abcdef01234567',
    '        with:',
    '          registry-url: https://npm.pkg.github.com',
    "          scope: '@gx-capture'",
  ].join('\n');
  const tokenLine = '          NODE_AUTH_TOKEN: ${{ github.token }}';
  const inheritedToken = parseWorkflow(
    [
      'jobs:',
      '  build:',
      '    permissions:',
      '      packages: read',
      '    env:',
      '      NODE_AUTH_TOKEN: ${{ github.token }}',
      '    steps:',
      setup,
      '      - run: pnpm install --frozen-lockfile',
    ].join('\n'),
  );
  assertFrozenInstallAuth(inheritedToken, 'inherited token');

  const droppedPackages = parseWorkflow(
    [
      'permissions:',
      '  packages: read',
      'jobs:',
      '  unrelated:',
      '    permissions:',
      '      packages: read',
      '    steps: []',
      '  build:',
      '    permissions:',
      '      contents: read',
      '    steps:',
      setup,
      '      - run: echo ok; pnpm install --frozen-lockfile',
      '        env:',
      tokenLine,
    ].join('\n'),
  );
  assert.throws(
    () => assertFrozenInstallAuth(droppedPackages, 'dropped packages'),
    /packages: read/u,
  );

  const setupAfter = parseWorkflow(
    [
      'jobs:',
      '  build:',
      '    permissions:',
      '      packages: read',
      '    steps:',
      '      - run: pnpm install --frozen-lockfile',
      '        env:',
      tokenLine,
      setup,
    ].join('\n'),
  );
  assert.throws(
    () => assertFrozenInstallAuth(setupAfter, 'setup after install'),
    /setup-node/u,
  );
});

test('ordinary frozen installs retain registry auth and policy validation', () => {
  for (const [label, source] of [
    ['continuous integration', ciWorkflow],
    ['alpha release', workflow],
  ] as const) {
    assertFrozenInstallAuth(parseWorkflow(source), label);
  }

  assert.match(
    npmrcExample,
    /^@gx-capture:registry=https:\/\/npm\.pkg\.github\.com$/m,
  );
  assert.match(
    npmrcExample,
    /^\/\/npm\.pkg\.github\.com\/:_authToken=\$\{GITHUB_PACKAGES_TOKEN\}$/m,
  );
  assert.doesNotMatch(npmrcExample, /GITHUB_PACKAGES_TOKEN=(?!\$\{)/);
});

test('candidate build validates the exact public release source and runs quality through Nx', () => {
  const job = requireJob(parsedWorkflow, 'build-candidate');
  const checkout = job.steps.find((step) =>
    step.uses?.startsWith('actions/checkout@'),
  );
  assert.ok(checkout);
  assert.equal(checkout.with['fetch-depth'], '0');

  const metadataStep = job.steps.find((step) => step.id === 'metadata');
  assert.ok(metadataStep);
  assert.ok(
    metadataStep.commands.some(
      (cmd) =>
        cmd.tokens[0] === 'node' &&
        cmd.tokens[1] === 'tools/release/metadata.ts' &&
        hasTokenSequence(cmd.tokens, ['--sha', '${{ github.sha }}']),
    ),
  );
  assert.match(
    metadataStep.effectiveEnv.EXPECTED_REPOSITORY ?? '',
    /ALPHA_EXPECTED_REPOSITORY/,
  );

  assert.ok(
    jobHasCommandSequence(job, ['git', 'merge-base', '--is-ancestor']),
  );
  assert.ok(
    jobHasCommandSequence(job, ['gh', 'api', 'repos/$env:GITHUB_REPOSITORY']),
  );
  for (const target of [
    'typecheck-scripts',
    'package-qa-test',
    'release-tool-test',
    'cargo-test',
    'package-qa',
  ]) {
    assert.ok(
      jobHasCommandSequence(job, [
        'pnpm',
        'nx',
        'run',
        `cert-prep-desktop:${target}`,
      ]),
      `build-candidate must run cert-prep-desktop:${target}`,
    );
  }
  assert.ok(
    jobHasCommandSequence(job, [
      '--include-distribution',
      'PyInstaller==6.20.0',
    ]),
  );
  assert.equal(
    workflowScalars(parsedWorkflow.document).some((scalar) =>
      scalar.includes('collect-runtime-payloads.py'),
    ),
    false,
  );
  assert.ok(
    jobHasCommandSequence(job, [
      'node',
      'tools/release/assemble.ts',
      '--mode',
      'candidate',
    ]),
  );
  const candidateStep = job.steps.find((step) => step.id === 'candidate');
  assert.ok(candidateStep);
  assert.ok(
    candidateStep.commands.some((cmd) => cmd.text.includes('candidate_id=')),
  );
});

test('candidate build selects separate lint and test tasks for every Windows-owned project', () => {
  assertSeparateNxQualitySteps(requireJob(parsedWorkflow, 'build-candidate'), {
    stepLabel: 'Windows-owned projects',
    projects: windowsOwnedProjects,
    testProjects: windowsOwnedTestProjects,
    parallel: 2,
    nextStepLabel: 'Type-check desktop release scripts',
  });
});

test('release workflow quality targets exist in the resolved Nx projects', () => {
  for (const project of windowsOwnedProjects) {
    assertNxTargetExists(project, 'lint');
  }
  for (const project of windowsOwnedProjects.filter(
    (project) => project !== 'cert-prep-api',
  )) {
    assertNxTargetExists(project, 'test');
  }
  assertNxTargetExists('cert-prep-api', 'vite:test');
  assert.ok(
    jobHasCommandSequence(requireJob(parsedWorkflow, 'build-candidate'), [
      'pnpm',
      'nx',
      'run',
      'cert-prep-api:vite:test',
    ]),
  );
});

test('continuous integration lints and tests platform-neutral projects once, on Linux', () => {
  const parsedCi = parseWorkflow(ciWorkflow);
  assertSeparateNxQualitySteps(
    requireJob(parsedCi, 'portable-quality'),
    {
      stepLabel: 'portable projects',
      projects: portableProjects,
      parallel: 3,
      nextStepLabel: 'Test generated API client',
    },
  );
  const windowsJob = requireJob(parsedCi, 'windows-quality');
  assert.equal(jobHasCommandSequence(windowsJob, ['pnpm', 'nx', 'run-many', '-t', 'lint']), false);
  assert.equal(jobHasCommandSequence(windowsJob, ['pnpm', 'nx', 'run-many', '-t', 'test']), false);
});

test('downstream jobs reuse the exact candidate without checkout or rebuild', () => {
  for (const name of [
    'clean-install',
    'publish-alpha',
    'cleanup-incomplete-prerelease',
  ]) {
    const job = requireJob(parsedWorkflow, name);
    assert.ok(
      job.steps.some((step) =>
        step.uses?.startsWith('actions/download-artifact@'),
      ),
    );
    assert.equal(
      job.steps.some((step) => step.uses?.startsWith('actions/checkout@')),
      false,
    );
    assert.equal(
      jobCommands(job).some(
        (cmd) =>
          hasTokenSequence(cmd.tokens, ['pnpm', 'install']) ||
          hasTokenSequence(cmd.tokens, ['pnpm', 'nx']) ||
          cmd.tokens.includes('cargo') ||
          hasTokenSequence(cmd.tokens, ['uv', 'sync']),
      ),
      false,
    );
  }
  const document = parsedWorkflow.document as {
    jobs?: Record<string, { outputs?: Record<string, unknown> }>;
  };
  const buildOutputs = document.jobs?.['build-candidate']?.outputs ?? {};
  assert.ok('candidate_artifact' in buildOutputs);
  assert.ok('candidate_id' in buildOutputs);
  const cleanInstallJob = requireJob(parsedWorkflow, 'clean-install');
  assert.ok(
    jobCommands(cleanInstallJob).some(
      (cmd) =>
        cmd.tokens[0] === './candidate/harness/tools/release/clean-install.ps1' &&
        cmd.tokens.includes('-ExpectedCandidateId') &&
        cmd.tokens.includes('-ExpectedCommitSha'),
    ),
  );
});

function runPowerShell(script: string) {
  const executables = [
    'pwsh',
    resolve(
      process.env.SystemRoot ?? 'C:\\Windows',
      'System32/WindowsPowerShell/v1.0/powershell.exe',
    ),
  ];
  for (const executable of executables) {
    const result = spawnSync(
      executable,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
      {
        encoding: 'utf8',
        windowsHide: true,
      },
    );
    if (!result.error) {
      return result;
    }
  }
  assert.fail('A Windows PowerShell executable must be available.');
}

/** Brace block starting at `start`. Braces inside this clean-install slice are blocks. */
function sliceBraceBlock(source: string, start: number): string {
  assert.ok(start >= 0);
  let depth = 0;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail('unclosed brace block');
}

interface CleanInstallAstSummary {
  parseErrors: number;
  commandNames: string[];
  variableNames: string[];
  paramNames: string[];
  validateSetValues: string[];
  hasCaptureRuntimeVerifiedTrue: boolean;
  canonicalCandidateIdFn: {
    found: boolean;
    firstParamType: string | null;
    firstParamName: string | null;
    usesOrdinalArraySort: boolean;
  };
  computedCandidateIdCallsCanonicalHelper: boolean;
  computedCandidateIdHelperArguments: string[];
  computedCandidateIdUsesSortObject: boolean;
  uninstallFn: {
    found: boolean;
    hasErrorActionSilentlyContinue: boolean;
  };
  tryFinally: {
    hasTry: boolean;
    hasFinally: boolean;
    assignsInstallers: boolean;
    tryCallsStartProcess: boolean;
    tryAssignsResult: boolean;
    finallyCallsUninstall: boolean;
    postTryThrowsOnUnverified: boolean;
    postTrySetsUninstallVerifiedTrue: boolean;
  };
}

let cachedCleanInstallAst: CleanInstallAstSummary | undefined;

function cleanInstallAst(): CleanInstallAstSummary {
  if (cachedCleanInstallAst) {
    return cachedCleanInstallAst;
  }
  const escapedPath = cleanInstallPath.replaceAll("'", "''");
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `$path = '${escapedPath}'`,
    '$tokens = $null; $errors = $null',
    '$ast = [System.Management.Automation.Language.Parser]::ParseFile($path, [ref]$tokens, [ref]$errors)',
    '$commands = @($ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true))',
    '$commandNames = @($commands | ForEach-Object { $_.GetCommandName() } | Where-Object { $_ })',
    '$variables = @($ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] }, $true) | ForEach-Object { $_.VariablePath.UserPath })',
    '$paramNames = @(); $validateSetValues = @()',
    'if ($ast.ParamBlock) {',
    '  foreach ($p in $ast.ParamBlock.Parameters) { $paramNames += $p.Name.VariablePath.UserPath }',
    '}',
    'foreach ($a in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AttributeAst] -and $n.TypeName.Name -eq "ValidateSet" }, $true)) {',
    '  foreach ($arg in $a.PositionalArguments) { $validateSetValues += $arg.Value }',
    '}',
    '$captureVerified = $false',
    'foreach ($ht in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.HashtableAst] }, $true)) {',
    '  foreach ($kv in $ht.KeyValuePairs) {',
    "    if ($kv.Item1.Extent.Text -eq 'captureRuntimeVerified' -and $kv.Item2.Extent.Text -eq '$true') { $captureVerified = $true }",
    '  }',
    '}',
    '$fns = @($ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true))',
    '$canonFn = $fns | Where-Object { $_.Name -eq "Get-CanonicalCandidateId" } | Select-Object -First 1',
    '$canonSummary = @{ found = ($null -ne $canonFn); firstParamType = $null; firstParamName = $null; usesOrdinalArraySort = $false }',
    'if ($canonFn) {',
    '  $p0 = $canonFn.Parameters | Select-Object -First 1',
    '  if ($p0) { $canonSummary.firstParamName = $p0.Name.VariablePath.UserPath; $canonSummary.firstParamType = $p0.StaticType.Name }',
    '  foreach ($inv in $canonFn.FindAll({ param($n) $n -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true)) {',
    '    if ($inv.Expression.Extent.Text -eq "[Array]" -and $inv.Member.Value -eq "Sort" -and ($inv.Arguments.Extent.Text -join ",") -match "\\[StringComparer\\]::Ordinal") {',
    '      $canonSummary.usesOrdinalArraySort = $true',
    '    }',
    '  }',
    '}',
    "$computedAssign = $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and $n.Left.Extent.Text -eq '$computedCandidateId' }, $true) | Select-Object -First 1",
    '$computedCallsHelper = $false; $computedUsesSortObject = $false; $computedHelperArguments = @()',
    'if ($computedAssign) {',
    '  $rhsCmdAsts = @($computedAssign.Right.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true))',
    '  $rhsCmds = @($rhsCmdAsts | ForEach-Object { $_.GetCommandName() })',
    '  $computedCallsHelper = $rhsCmds -contains "Get-CanonicalCandidateId"',
    '  $computedHelperArguments = @($rhsCmdAsts | Where-Object { $_.GetCommandName() -eq "Get-CanonicalCandidateId" } | ForEach-Object { $_.CommandElements | Select-Object -Skip 1 | ForEach-Object { $_.Extent.Text } })',
    '  $computedUsesSortObject = $rhsCmds -contains "Sort-Object"',
    '}',
    '$uninstallFnAst = $fns | Where-Object { $_.Name -eq "Invoke-CertPrepNsisUninstall" } | Select-Object -First 1',
    '$uninstallSilent = $false',
    'if ($uninstallFnAst) {',
    '  foreach ($cmd in $uninstallFnAst.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {',
    '    $elems = $cmd.CommandElements',
    '    for ($i = 0; $i -lt $elems.Count; $i++) {',
    '      if ($elems[$i] -isnot [System.Management.Automation.Language.CommandParameterAst] -or $elems[$i].ParameterName -ne "ErrorAction") { continue }',
    '      $value = if ($elems[$i].Argument) { $elems[$i].Argument } elseif ($i + 1 -lt $elems.Count) { $elems[$i + 1] } else { $null }',
    '      if ($value -and ($value.Extent.Text -replace \'[^A-Za-z]\', \'\') -eq "SilentlyContinue") {',
    '        $uninstallSilent = $true',
    '      }',
    '    }',
    '  }',
    '}',
    '$stmts = @($ast.EndBlock.Statements)',
    '$tryIdx = -1',
    'for ($i = 0; $i -lt $stmts.Count; $i++) { if ($stmts[$i] -is [System.Management.Automation.Language.TryStatementAst]) { $tryIdx = $i } }',
    '$tryNode = if ($tryIdx -ge 0) { $stmts[$tryIdx] } else { $null }',
    '$tryBody = if ($tryNode) { $tryNode.Body } else { $null }',
    '$finallyNode = if ($tryNode) { $tryNode.Finally } else { $null }',
    '$assignsInstallers = $false; $tryCallsStartProcess = $false; $tryAssignsResult = $false',
    'if ($tryBody) {',
    "  $assignsInstallers = @($ast.EndBlock.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and $n.Left.Extent.Text -eq '$installers' }, $true)).Count -gt 0",
    '  $tryCallsStartProcess = @($tryBody.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq "Start-Process" }, $true)).Count -gt 0',
    "  $tryAssignsResult = @($tryBody.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and $n.Left.Extent.Text -eq '$result' }, $true)).Count -gt 0",
    '}',
    '$finallyCallsUninstall = $false',
    'if ($finallyNode) {',
    '  $finallyCallsUninstall = @($finallyNode.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq "Invoke-CertPrepNsisUninstall" }, $true)).Count -gt 0',
    '}',
    '$postStmts = if ($tryIdx -ge 0) { @($stmts[($tryIdx + 1)..($stmts.Count - 1)]) } else { @() }',
    '$postThrows = $false; $postSetsVerified = $false',
    'foreach ($s in $postStmts) {',
    '  if ($s -is [System.Management.Automation.Language.IfStatementAst]) {',
    '    $vars = @($s.Clauses[0].Item1.FindAll({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] }, $true) | ForEach-Object { $_.VariablePath.UserPath })',
    '    $hasThrow = @($s.Clauses[0].Item2.FindAll({ param($n) $n -is [System.Management.Automation.Language.ThrowStatementAst] }, $true)).Count -gt 0',
    '    if (($vars -contains "result") -and ($vars -contains "uninstallVerified") -and $hasThrow) { $postThrows = $true }',
    '  }',
    "  if ($s -is [System.Management.Automation.Language.AssignmentStatementAst] -and $s.Left.Extent.Text -match 'uninstallVerified' -and $s.Right.Extent.Text -eq '$true') {",
    '    $postSetsVerified = $true',
    '  }',
    '}',
    '@{',
    '  parseErrors = $errors.Count',
    '  commandNames = $commandNames',
    '  variableNames = $variables',
    '  paramNames = $paramNames',
    '  validateSetValues = $validateSetValues',
    '  hasCaptureRuntimeVerifiedTrue = $captureVerified',
    '  canonicalCandidateIdFn = $canonSummary',
    '  computedCandidateIdCallsCanonicalHelper = $computedCallsHelper',
    '  computedCandidateIdHelperArguments = @($computedHelperArguments)',
    '  computedCandidateIdUsesSortObject = $computedUsesSortObject',
    '  uninstallFn = @{ found = ($null -ne $uninstallFnAst); hasErrorActionSilentlyContinue = $uninstallSilent }',
    '  tryFinally = @{',
    '    hasTry = ($null -ne $tryNode)',
    '    hasFinally = ($null -ne $finallyNode)',
    '    assignsInstallers = $assignsInstallers',
    '    tryCallsStartProcess = $tryCallsStartProcess',
    '    tryAssignsResult = $tryAssignsResult',
    '    finallyCallsUninstall = $finallyCallsUninstall',
    '    postTryThrowsOnUnverified = $postThrows',
    '    postTrySetsUninstallVerifiedTrue = $postSetsVerified',
    '  }',
    '} | ConvertTo-Json -Depth 5',
  ].join('\n');
  const result = runPowerShell(script);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  cachedCleanInstallAst = JSON.parse(result.stdout) as CleanInstallAstSummary;
  assert.equal(cachedCleanInstallAst.parseErrors, 0);
  return cachedCleanInstallAst;
}

test('Capture Runtime remains candidate-bound and fail-closed through clean install', () => {
  const cleanInstallJob = requireJob(parsedWorkflow, 'clean-install');
  assert.equal(cleanInstallJob.environment, 'alpha-release');
  const reserveStep = cleanInstallJob.steps.find(
    (step) => step.id === 'reserve_release',
  );
  assert.ok(reserveStep);
  assert.ok(
    reserveStep.commands.some(
      (cmd) =>
        hasTokenSequence(cmd.tokens, ['--mode', 'reserve']) &&
        hasTokenSequence(cmd.tokens, ['--candidate-root', 'candidate']) &&
        cmd.tokens.includes('--candidate-id') &&
        cmd.tokens.includes('--publication-owner'),
    ),
  );
  if (process.platform === 'win32') {
    const ast = cleanInstallAst();
    assert.equal(ast.hasCaptureRuntimeVerifiedTrue, true);
    assert.equal(ast.commandNames.includes('Invoke-WebRequest'), false);
  }
});

test(
  'clean-install Assert-InstalledRuntimeContract verifies Capture Runtime manifests and fails closed',
  { skip: process.platform !== 'win32' },
  () => {
    const shaHelperStart = cleanInstall.indexOf('function Get-Sha256');
    const shaHelperEnd = cleanInstall.indexOf('function Get-StringSha256');
    assert.ok(shaHelperStart >= 0 && shaHelperEnd > shaHelperStart);
    const shaHelper = cleanInstall.slice(shaHelperStart, shaHelperEnd);

    const contractStart = cleanInstall.indexOf(
      'function Assert-InstalledRuntimeContract',
    );
    const contractEnd = cleanInstall.indexOf('$candidateRoot = ');
    assert.ok(contractStart >= 0 && contractEnd > contractStart);
    const contractHelper = cleanInstall.slice(contractStart, contractEnd);

    const installRoot = mkdtempSync(
      join(tmpdir(), 'cert-prep-clean-install-contract-'),
    );
    try {
      const zipBytes = Buffer.from('fake-backend-zip-bytes');
      const zipSha256 = createHash('sha256').update(zipBytes).digest('hex');
      writeFileSync(join(installRoot, 'backend-runtime.zip'), zipBytes);
      writeFileSync(
        join(installRoot, 'backend-runtime-manifest.json'),
        JSON.stringify({
          version: '9.9.9-test',
          artifact: {
            url: null,
            file_name: 'backend-runtime.zip',
            bytes: zipBytes.length,
            sha256: zipSha256,
          },
        }),
      );
      const captureManifestPath = join(
        installRoot,
        'capture-runtime-manifest.json',
      );
      writeFileSync(
        captureManifestPath,
        JSON.stringify({
          runtimeVersion: captureAdoptionVersion,
          apiVersion: '2.0',
          captureDocumentSchemaVersion: '2',
        }),
      );

      const escapedRoot = installRoot.replaceAll("'", "''");
      const escapedCaptureManifest = captureManifestPath.replaceAll("'", "''");
      const mismatchManifest = JSON.stringify({
        runtimeVersion: '0.0.0',
        apiVersion: '2.0',
        captureDocumentSchemaVersion: '2',
      }).replaceAll("'", "''");

      // Text that a release manifest must never hold: a drive path in either slash
      // form (JSON writes a backslash twice) and a file URL.
      const drivePathCases = [
        ['forwardPath', 'D:/example/checkout/apps'],
        ['backwardPath', 'd:\\\\example\\\\checkout'],
        ['fileUrl', 'file:///D:/example'],
      ] as const;
      const script = [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        `$captureAdoptionVersion = '${captureAdoptionVersion.replaceAll("'", "''")}'`,
        shaHelper,
        contractHelper,
        "$plan = [pscustomobject]@{ version = '9.9.9-test' }",
        `$valid = Assert-InstalledRuntimeContract '${escapedRoot}' $plan`,
        "$missingError = ''",
        `Remove-Item -LiteralPath '${escapedCaptureManifest}'`,
        'try {',
        `  [void](Assert-InstalledRuntimeContract '${escapedRoot}' $plan)`,
        '} catch {',
        '  $missingError = $_.Exception.Message',
        '}',
        `Set-Content -LiteralPath '${escapedCaptureManifest}' -Encoding utf8 -Value '${mismatchManifest}'`,
        "$mismatchError = ''",
        'try {',
        `  [void](Assert-InstalledRuntimeContract '${escapedRoot}' $plan)`,
        '} catch {',
        '  $mismatchError = $_.Exception.Message',
        '}',
        ...drivePathCases.flatMap(([name, text]) => [
          `$note = '${text.replaceAll("'", "''")}'`,
          `$setNote = '{"runtimeVersion":"' + $captureAdoptionVersion + '","apiVersion":"2.0","captureDocumentSchemaVersion":"2","note":"' + $note + '"}'`,
          `Set-Content -LiteralPath '${escapedCaptureManifest}' -Encoding utf8 -Value $setNote`,
          `$${name}Error = ''`,
          'try {',
          `  [void](Assert-InstalledRuntimeContract '${escapedRoot}' $plan)`,
          '} catch {',
          `  $${name}Error = $_.Exception.Message`,
          '}',
        ]),
        '[pscustomobject]@{',
        '  runtimeVersion = $valid.capture.runtimeVersion',
        '  captureManifestPath = $valid.captureManifestPath',
        '  missingError = $missingError',
        '  mismatchError = $mismatchError',
        ...drivePathCases.map(([name]) => `  ${name}Error = $${name}Error`),
        '} | ConvertTo-Json -Compress',
      ].join('\n');

      const invocation = runPowerShell(script);
      assert.equal(invocation.status, 0, invocation.stderr);
      const result = JSON.parse(invocation.stdout.trim());
      assert.equal(result.runtimeVersion, captureAdoptionVersion);
      assert.equal(result.captureManifestPath, captureManifestPath);
      assert.match(
        result.missingError,
        /Installed runtime manifests were not found/,
      );
      assert.match(
        result.mismatchError,
        /Installed Capture Runtime manifest does not describe the pinned contract/,
      );
      for (const [name] of drivePathCases) {
        assert.match(result[`${name}Error`], /development reference/);
      }
    } finally {
      rmSync(installRoot, { recursive: true, force: true });
    }
  },
);

test('candidate build verifies the staged Capture release attestation with the exact signer', () => {
  const job = requireJob(parsedWorkflow, 'build-candidate');
  assert.equal(permissionScope(job.permissions, 'attestations'), 'read');
  const stageIndex = job.steps.findIndex(
    (step) => step.name === 'Stage the published Capture Runtime release',
  );
  const verifyIndex = job.steps.findIndex(
    (step) =>
      step.name === 'Verify the staged Capture Runtime release attestation',
  );
  const smokeIndex = job.steps.findIndex(
    (step) => step.name === 'Run the Capture Runtime consumer smoke',
  );
  assert.ok(stageIndex >= 0 && stageIndex < verifyIndex);
  assert.ok(verifyIndex < smokeIndex);
  const verifyStep = job.steps[verifyIndex];
  const verifyCommand = verifyStep.commands.find(
    (cmd) =>
      cmd.tokens[0] === 'node' &&
      cmd.tokens[1] === 'tools/verify-capture-release-attestation.mts',
  );
  assert.ok(verifyCommand);
  assert.ok(
    hasTokenSequence(verifyCommand.tokens, [
      '--repo',
      'gx-capture/capture-workbench',
    ]),
  );
  assert.ok(
    hasTokenSequence(verifyCommand.tokens, [
      '--signer-workflow',
      'gx-capture/capture-workbench/.github/workflows/_publish-github-release.yml',
    ]),
  );
  assert.ok(
    hasTokenSequence(verifyCommand.tokens, [
      '--release-manifest',
      '(Join-Path',
      '$attested',
      '$manifestName)',
    ]),
  );
  assert.ok(
    verifyStep.commands.some((cmd) =>
      /if \(\$LASTEXITCODE -ne 0\) \{ throw/.test(cmd.text),
    ),
  );
});

function releaseManifestSelection(): string {
  const job = requireJob(parsedWorkflow, 'build-candidate');
  const step = job.steps.find(
    (candidate) =>
      candidate.name ===
      'Verify the staged Capture Runtime release attestation',
  );
  assert.ok(step?.run, 'attestation verification step must define run');
  const lines = step.run.split('\n').map((line) => line.trim());
  const start = lines.findIndex((line) => line.startsWith('if ($version -notmatch'));
  const end = lines.findIndex((line) => line.startsWith('$manifestName = '));
  assert.ok(start >= 0 && end > start, 'manifest selection lines not found');
  return lines.slice(start, end + 1).join('\n');
}

function selectReleaseManifest(
  version: string,
  assetNames: readonly string[],
  selection = releaseManifestSelection(),
) {
  const assets = JSON.stringify({ assets: assetNames.map((name) => ({ name })) });
  const script = [
    "$ErrorActionPreference = 'Stop'",
    // Stands in for the gh CLI. It answers only the exact asset query for this
    // release's tag and repository, token by token, so a wrong query fails.
    'function gh {',
    `  $expected = @('release', 'view', 'v${version}', '-R', 'gx-capture/capture-workbench', '--json', 'assets')`,
    "  $call = \"unexpected gh call: $(($args | ForEach-Object { \"[$_]\" }) -join ' ')\"",
    '  if ($args.Count -ne $expected.Count) { throw $call }',
    '  for ($i = 0; $i -lt $expected.Count; $i++) {',
    '    if ([string]$args[$i] -cne $expected[$i]) { throw $call }',
    '  }',
    '  $global:LASTEXITCODE = 0',
    `  '${assets}'`,
    '}',
    `$version = '${version}'`,
    selection,
    'Write-Output $manifestName',
  ].join('\n');
  return runPowerShell(script);
}

test(
  'candidate build takes the one release manifest the Capture release carries',
  { skip: process.platform !== 'win32' },
  () => {
    const v1 = selectReleaseManifest('0.10.0', [
      'capture-runtime-0.10.0.zip',
      'capture-release-manifest-v1.json',
    ]);
    assert.equal(v1.status, 0, v1.stderr);
    assert.equal(v1.stdout.trim(), 'capture-release-manifest-v1.json');

    const v2 = selectReleaseManifest('0.11.0-rc.1', [
      'capture-release-manifest-v2.json',
      'capture-release-manifest-v2.json.sha256',
      'capture-runtime-0.11.0-rc.1.zip',
    ]);
    assert.equal(v2.status, 0, v2.stderr);
    assert.equal(v2.stdout.trim(), 'capture-release-manifest-v2.json');

    for (const assets of [
      ['capture-release-manifest-v1.json', 'capture-release-manifest-v2.json'],
      ['capture-runtime-0.11.0.zip'],
      [],
    ]) {
      const result = selectReleaseManifest('0.11.0', assets);
      assert.notEqual(result.status, 0, `accepted ${JSON.stringify(assets)}`);
      assert.match(
        result.stderr + result.stdout,
        /exactly one release manifest/,
      );
    }

    for (const [from, to] of [
      ['-R gx-capture/capture-workbench', '-R gx-capture/other'],
      // Two tokens merged into one join to the same text but are one argument.
      ['gh release view "v$version"', `gh 'release view' "v$version"`],
    ]) {
      const selection = releaseManifestSelection();
      assert.ok(selection.includes(from), `selection lacks ${from}`);
      const wrongQuery = selectReleaseManifest(
        '0.11.0',
        ['capture-release-manifest-v2.json'],
        selection.replace(from, to),
      );
      assert.notEqual(wrongQuery.status, 0, `accepted ${to}`);
      assert.match(
        wrongQuery.stderr + wrongQuery.stdout,
        /unexpected gh call/,
      );
    }
  },
);

test(
  'clean-install computes the candidate id with ordinal canonical hashing',
  { skip: process.platform !== 'win32' },
  () => {
    const ast = cleanInstallAst();
    assert.equal(ast.canonicalCandidateIdFn.found, true);
    assert.equal(ast.canonicalCandidateIdFn.firstParamName, 'Files');
    assert.equal(ast.canonicalCandidateIdFn.firstParamType, 'Object[]');
    assert.equal(ast.canonicalCandidateIdFn.usesOrdinalArraySort, true);
    assert.equal(ast.computedCandidateIdCallsCanonicalHelper, true);
    assert.deepEqual(ast.computedCandidateIdHelperArguments, ['$candidate.files']);
    assert.equal(ast.computedCandidateIdUsesSortObject, false);
  },
);

test(
  'clean-install PowerShell hashing matches Node ordinal ordering for mixed-case and punctuation identities',
  { skip: process.platform !== 'win32' },
  () => {
    const identities = [
      `harness/tools/release/assemble.test.ts:${'a'.repeat(64)}`,
      `harness/tools/release/README.md:${'b'.repeat(64)}`,
      `harness/tools/release/_helper.ts:${'c'.repeat(64)}`,
    ];
    const expected = createHash('sha256')
      .update([...identities].sort().join('\n'))
      .digest('hex');
    const helperStart = cleanInstall.indexOf('function Get-StringSha256');
    const helperEnd = cleanInstall.indexOf('function Assert-CandidateFiles');
    assert.ok(helperStart >= 0 && helperEnd > helperStart);
    const helpers = cleanInstall.slice(helperStart, helperEnd);
    const callStart = cleanInstall.indexOf(
      '$computedCandidateId = Get-CanonicalCandidateId $candidate.files',
    );
    const callEnd = cleanInstall.indexOf('$installers = @(Get-ChildItem');
    assert.ok(callStart >= 0 && callEnd > callStart);
    const identityCall = cleanInstall.slice(callStart, callEnd);
    const identityLiterals = identities.map((identity) => `'${identity}'`);
    const files = `[string[]]@(${identityLiterals.join(', ')})`;
    const invocation = runPowerShell(
      [
        helpers,
        `$identities = ${files}`,
        '[pscustomobject]@{',
        '  canonical = Get-CanonicalCandidateId $identities',
        '  legacy = Get-StringSha256 (($identities | Sort-Object) -join [char]10)',
        '} | ConvertTo-Json -Compress',
      ].join('\n'),
    );
    assert.equal(invocation.status, 0, invocation.stderr);
    const result = JSON.parse(invocation.stdout.trim());
    assert.equal(result.canonical, expected);
    assert.notEqual(result.legacy, expected);

    const accepted = runPowerShell(
      [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        helpers,
        `$candidate = [pscustomobject]@{ files = ${files}; candidateId = '${expected}' }`,
        identityCall,
        "if (-not $computedCandidateId) { throw 'canonical id was not computed' }",
        'Write-Output $computedCandidateId',
      ].join('\n'),
    );
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.equal(accepted.stdout.trim(), expected);

    const rejected = runPowerShell(
      [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        helpers,
        `$candidate = [pscustomobject]@{ files = ${files}; candidateId = '${result.legacy}' }`,
        identityCall,
        'Write-Output $computedCandidateId',
      ].join('\n'),
    );
    assert.notEqual(rejected.status, 0);
    assert.match(
      rejected.stderr + rejected.stdout,
      /Candidate ID does not match the verified file identity set/,
    );
  },
);

test('clean-install proves one fresh NSIS install, launch, health check and uninstall', async () => {
  const job = requireJob(parseWorkflow(workflow), 'clean-install');
  const installStep = job.steps.find((step) =>
    step.commands.some((command) =>
      command.tokens.some((token) => token.includes('clean-install.ps1')),
    ),
  );
  assert.ok(installStep);
  const installCommand = installStep.commands.find((command) =>
    command.tokens.some((token) => token.includes('clean-install.ps1')),
  );
  assert.ok(installCommand);
  assert.ok(installCommand.tokens.includes('-CandidateRoot'));
  assert.ok(installCommand.tokens.includes('-ExpectedCandidateId'));
  assert.ok(installCommand.tokens.includes('-ExpectedCommitSha'));
  assert.ok(installCommand.tokens.includes('-Output'));
  assert.ok(installCommand.tokens.includes('./clean-evidence/clean-install-nsis.json'));
  const upload = job.steps.slice(job.steps.indexOf(installStep) + 1).find(
    (step) => step.with.path === 'clean-evidence/clean-install-nsis.json',
  );
  assert.ok(upload);
  assert.equal(upload.with['if-no-files-found'], 'error');
  for (const step of job.steps) {
    for (const command of step.commands) {
      assert.equal(command.tokens.includes('msiexec'), false);
    }
  }

  const root = mkdtempSync(join(tmpdir(), 'cert-prep-clean-evidence-'));
  try {
    const candidateRoot = join(root, 'candidate');
    const installers = join(candidateRoot, 'release', 'installers');
    mkdirSync(installers, { recursive: true });
    const installerName = 'Cert-Prep-setup.exe';
    const installerBytes = Buffer.from('nsis-bytes');
    writeFileSync(join(installers, installerName), installerBytes);
    const evidence = {
      schemaVersion: 1,
      packageKind: 'nsis',
      version: '0.1.0-alpha.1',
      tag: 'cert-prep-v0.1.0-alpha.1',
      commitSha: 'a'.repeat(40),
      candidateId: 'b'.repeat(64),
      installer: installerName,
      installerSha256: createHash('sha256').update(installerBytes).digest('hex'),
      backendBundled: true,
      captureRuntimeVerified: true,
      appLaunchVerified: true,
      freshAppDataVerified: true,
      backendInstallVerified: true,
      backendHealthVerified: true,
      uninstallVerified: true,
      backendVersion: '0.1.0-alpha.1',
      backendRuntimeMode: 'packaged',
      backendPythonVersion: '3.14.0',
      backendExecutable: 'cert-prep-backend.exe',
      backendPort: 8123,
      functionalSmoke: 'fresh-install-launch-backend-health',
    };
    const evidenceRoot = join(root, 'clean-evidence');
    mkdirSync(evidenceRoot);
    const evidencePath = join(evidenceRoot, 'clean-install-nsis.json');
    writeFileSync(evidencePath, JSON.stringify(evidence));
    const plan = {
      version: evidence.version,
      tag: evidence.tag,
      commitSha: evidence.commitSha,
      pythonRuntimeVersion: '3.14',
    };
    const candidate = { candidateId: evidence.candidateId };
    const accepted = await validateCleanInstallEvidence(
      evidenceRoot,
      candidateRoot,
      candidate,
      plan,
    );
    assert.equal(accepted[0].packageKind, 'nsis');
    assert.equal(accepted[0].freshAppDataVerified, true);
    assert.equal(accepted[0].backendHealthVerified, true);
    assert.equal(accepted[0].uninstallVerified, true);
    writeFileSync(evidencePath, JSON.stringify({ ...evidence, uninstallVerified: false }));
    await assert.rejects(
      () => validateCleanInstallEvidence(evidenceRoot, candidateRoot, candidate, plan),
      /Clean-install evidence contract failed: nsis/,
    );
    writeFileSync(evidencePath, JSON.stringify({ ...evidence, packageKind: 'msi' }));
    await assert.rejects(
      () => validateCleanInstallEvidence(evidenceRoot, candidateRoot, candidate, plan),
      /Clean-install evidence contract failed: nsis/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }

  if (process.platform !== 'win32') return;

  const selection = cleanInstall.slice(
    cleanInstall.indexOf('$installers = @(Get-ChildItem'),
    cleanInstall.indexOf('$beforeEntries = @(Get-CertPrepUninstallEntries)'),
  );
  const launch = cleanInstall.slice(
    cleanInstall.indexOf('$process = Start-Process -FilePath $installer.FullName'),
    cleanInstall.indexOf('$afterEntries = @(Get-CertPrepUninstallEntries)'),
  );
  const evidenceStart = cleanInstall.indexOf('$result = [ordered]@{');
  assert.ok(evidenceStart >= 0);
  // The evidence object ends at the script's top-level `} finally`, after it.
  const evidenceEnd = cleanInstall.indexOf('\n} finally', evidenceStart);
  assert.ok(evidenceEnd > evidenceStart);
  const evidenceObject = cleanInstall.slice(evidenceStart, evidenceEnd);
  const uninstallCall = sliceBraceBlock(
    cleanInstall,
    cleanInstall.lastIndexOf('if ($newEntries.Count -gt 0)'),
  );
  const uninstallRecordStart = cleanInstall.indexOf(
    'if (-not $result -or -not $uninstallVerified)',
  );
  const uninstallRecordEnd = cleanInstall.indexOf('$outputPath = ');
  assert.ok(uninstallRecordStart >= 0 && uninstallRecordEnd > uninstallRecordStart);
  const uninstallGate = `${uninstallCall}\n${cleanInstall.slice(uninstallRecordStart, uninstallRecordEnd)}`;
  const uninstallFn = cleanInstall.slice(
    cleanInstall.indexOf('function Invoke-CertPrepNsisUninstall('),
    cleanInstall.indexOf('function Find-InstalledExecutable'),
  );

  const ast = cleanInstallAst();
  assert.equal(ast.validateSetValues.includes('msi'), false);
  assert.equal(ast.paramNames.includes('PackageKind'), false);
  assert.equal(ast.variableNames.includes('PackageKind'), false);
  assert.equal(ast.tryFinally.hasTry, true);
  assert.equal(ast.tryFinally.hasFinally, true);
  assert.equal(ast.tryFinally.assignsInstallers, true);
  assert.equal(ast.tryFinally.tryCallsStartProcess, true);
  assert.equal(ast.tryFinally.tryAssignsResult, true);
  assert.equal(ast.tryFinally.finallyCallsUninstall, true);
  assert.equal(ast.tryFinally.postTryThrowsOnUnverified, true);
  assert.equal(ast.tryFinally.postTrySetsUninstallVerifiedTrue, true);
  assert.equal(ast.uninstallFn.found, true);
  assert.equal(ast.uninstallFn.hasErrorActionSilentlyContinue, false);

  const layout = mkdtempSync(join(tmpdir(), 'cert-prep-clean-install-layout-'));
  try {
    const installers = join(layout, 'release', 'installers');
    mkdirSync(installers, { recursive: true });
    const setupPath = join(installers, 'Cert-Prep-setup.exe');
    writeFileSync(setupPath, Buffer.from('installer-bytes'));
    writeFileSync(join(installers, 'Cert-Prep.msi'), Buffer.from('msi-bytes'));
    const escapedRoot = layout.replaceAll("'", "''");
    const escapedSetup = setupPath.replaceAll("'", "''");
    const selected = runPowerShell(
      [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        '$global:fakeExit = 0',
        'function Start-Process {',
        '  param([string]$FilePath, [string]$ArgumentList, [string]$WindowStyle, [switch]$Wait, [switch]$PassThru)',
        '  $global:recordedFile = $FilePath',
        '  $global:recordedArgs = $ArgumentList',
        '  [pscustomobject]@{ ExitCode = $global:fakeExit }',
        '}',
        `$candidateRoot = '${escapedRoot}'`,
        selection,
        launch,
        '[pscustomobject]@{ file = $global:recordedFile; args = $global:recordedArgs; name = $installer.Name } | ConvertTo-Json -Compress',
      ].join('\n'),
    );
    assert.equal(selected.status, 0, selected.stderr);
    const recorded = JSON.parse(selected.stdout.trim());
    assert.equal(recorded.file, setupPath);
    assert.equal(recorded.args, '/S');
    assert.equal(recorded.name, 'Cert-Prep-setup.exe');

    const failedLaunch = runPowerShell(
      [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        '$global:fakeExit = 3',
        'function Start-Process {',
        '  param([string]$FilePath, [string]$ArgumentList, [string]$WindowStyle, [switch]$Wait, [switch]$PassThru)',
        '  [pscustomobject]@{ ExitCode = $global:fakeExit }',
        '}',
        `$candidateRoot = '${escapedRoot}'`,
        selection,
        launch,
      ].join('\n'),
    );
    assert.notEqual(failedLaunch.status, 0);
    assert.match(failedLaunch.stderr + failedLaunch.stdout, /NSIS installation failed with exit code 3/);

    const shaHelper = cleanInstall.slice(
      cleanInstall.indexOf('function Get-Sha256'),
      cleanInstall.indexOf('function Get-StringSha256'),
    );
    const healthFnStart = cleanInstall.indexOf('function Wait-InstalledBackendHealth(');
    const healthFn = cleanInstall.slice(
      healthFnStart,
      cleanInstall.indexOf('function Stop-OwnedProcessTree'),
    );
    const healthCallStart = cleanInstall.indexOf('$backendEvidence = Wait-InstalledBackendHealth');
    const healthCall = cleanInstall.slice(healthCallStart, cleanInstall.indexOf('$appProcess.Refresh()'));
    assert.ok(healthFnStart >= 0 && healthFn.includes('runtime_mode -eq \'packaged\''));
    assert.ok(healthCallStart >= 0 && healthCall.includes('-ExpectedPythonRuntime'));
    const appData = join(layout, 'app-data');
    const backendDir = join(appData, 'backend');
    mkdirSync(backendDir, { recursive: true });
    const backendExe = join(backendDir, 'cert-prep-backend.exe');
    writeFileSync(backendExe, Buffer.from('backend'));
    writeFileSync(join(backendDir, 'runtime-manifest.json'), '{}');
    const escapedAppData = appData.replaceAll("'", "''");
    const escapedBackend = backendExe.replaceAll("'", "''");
    const healthHarness = [
      "$ErrorActionPreference = 'Stop'",
      'Set-StrictMode -Version Latest',
      'function Get-DescendantProcesses {',
      '  param($ParentPid)',
      '  [pscustomobject]@{ Name = \'cert-prep-backend.exe\'; ExecutablePath = $global:backendExe; ProcessId = 42 }',
      '}',
      'function Get-NetTCPConnection {',
      '  [CmdletBinding()]',
      '  param($State, $OwningProcess)',
      '  [pscustomobject]@{ LocalAddress = \'127.0.0.1\'; LocalPort = 8123 }',
      '}',
      'function Invoke-RestMethod {',
      '  param($Uri, $TimeoutSec)',
      '  [pscustomobject]@{ status = \'ok\'; runtime_mode = $global:runtimeMode; version = \'0.1.0-alpha.1\'; python_version = \'3.14.0\' }',
      '}',
      "function Start-Sleep { throw 'backend health polled' }",
      healthFn,
    ];
    const reported = runPowerShell(
      [
        ...healthHarness,
        shaHelper,
        `$installer = [pscustomobject]@{ Name = 'Cert-Prep-setup.exe'; FullName = '${escapedSetup}' }`,
        "$plan = [pscustomobject]@{ version = '0.1.0-alpha.1'; tag = 'cert-prep-v0.1.0-alpha.1'; commitSha = 'abc'; pythonRuntimeVersion = '3.14' }",
        "$candidate = [pscustomobject]@{ candidateId = 'candidate-id' }",
        '$appProcess = [pscustomobject]@{ Id = 1 }',
        `$freshAppData = '${escapedAppData}'`,
        `$global:backendExe = '${escapedBackend}'`,
        "$global:runtimeMode = 'packaged'",
        healthCall,
        evidenceObject,
        '$result | ConvertTo-Json -Compress',
      ].join('\n'),
    );
    assert.equal(reported.status, 0, reported.stderr);
    const report = JSON.parse(reported.stdout.trim());
    assert.equal(report.packageKind, 'nsis');
    assert.equal(report.functionalSmoke, 'fresh-install-launch-backend-health');
    assert.equal(report.freshAppDataVerified, true);
    assert.equal(report.backendHealthVerified, true);
    assert.equal(report.backendRuntimeMode, 'packaged');
    assert.equal(report.uninstallVerified, undefined);

    const rejectedHealth = runPowerShell(
      [
        ...healthHarness,
        `$global:backendExe = '${escapedBackend}'`,
        "$global:runtimeMode = 'source'",
        `$freshAppData = '${escapedAppData}'`,
        "$plan = [pscustomobject]@{ version = '0.1.0-alpha.1'; pythonRuntimeVersion = '3.14' }",
        '$appProcess = [pscustomobject]@{ Id = 1 }',
        healthCall,
      ].join('\n'),
    );
    assert.notEqual(rejectedHealth.status, 0);
    assert.match(
      rejectedHealth.stderr + rejectedHealth.stdout,
      /backend health polled|did not install/,
    );

    const verified = runPowerShell(
      [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        '$global:called = $false',
        'function Invoke-CertPrepNsisUninstall {',
        '  if ($result.Contains(\'uninstallVerified\') -and $result[\'uninstallVerified\'] -eq $true) {',
        '    throw \'verified before uninstall\'',
        '  }',
        '  $global:called = $true',
        '}',
        "$result = [ordered]@{ schemaVersion = 1 }",
        '$uninstallVerified = $false',
        "$newEntries = @([pscustomobject]@{ UninstallString = 'stub' })",
        '$executable = $null',
        "$installRoot = ''",
        uninstallGate,
        'if (-not $global:called) { throw \'uninstall was not called\' }',
        '$result | ConvertTo-Json -Compress',
      ].join('\n'),
    );
    assert.equal(verified.status, 0, verified.stderr);
    assert.equal(JSON.parse(verified.stdout.trim()).uninstallVerified, true);

    const blocked = runPowerShell(
      [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        'function Invoke-CertPrepNsisUninstall { throw \'NSIS uninstall failed with exit code 1.\' }',
        "$result = [ordered]@{ schemaVersion = 1 }",
        '$uninstallVerified = $false',
        "$newEntries = @([pscustomobject]@{ UninstallString = 'stub' })",
        '$executable = $null',
        "$installRoot = ''",
        uninstallGate,
        '$result | ConvertTo-Json -Compress',
      ].join('\n'),
    );
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr + blocked.stdout, /NSIS uninstall failed with exit code 1/);
    assert.doesNotMatch(blocked.stdout, /"uninstallVerified"\s*:\s*true/);

    const uninstallerPath = join(layout, 'uninstall.exe');
    writeFileSync(uninstallerPath, Buffer.from('uninstaller'));
    const keptRoot = join(layout, 'kept-root');
    mkdirSync(keptRoot);
    const goneRoot = join(layout, 'gone-root');
    const escapedUninstaller = uninstallerPath.replaceAll("'", "''");
    const escapedKept = keptRoot.replaceAll("'", "''");
    const escapedGone = goneRoot.replaceAll("'", "''");
    const uninstallHarness = [
      "$ErrorActionPreference = 'Stop'",
      'Set-StrictMode -Version Latest',
      'function Get-CertPrepUninstallEntries { return @() }',
      "function Start-Sleep { throw 'uninstall polled' }",
      '$global:fakeExit = 0',
      'function Start-Process {',
      '  param([string]$FilePath, [string]$ArgumentList, [string]$WindowStyle, [switch]$Wait, [switch]$PassThru)',
      '  $global:recordedFile = $FilePath',
      '  $global:recordedArgs = $ArgumentList',
      '  [pscustomobject]@{ ExitCode = $global:fakeExit }',
      '}',
      uninstallFn,
    ];
    const removedRoot = runPowerShell(
      [
        ...uninstallHarness,
        `$uninstaller = '${escapedUninstaller}'`,
        "$entry = [pscustomobject]@{ UninstallString = '\"' + $uninstaller + '\"'; PSPath = 'HKLM:\\Software\\Cert Prep' }",
        `Invoke-CertPrepNsisUninstall @($entry) '' '${escapedGone}'`,
        "$global:recordedFile",
        "$global:recordedArgs",
      ].join('\n'),
    );
    assert.equal(removedRoot.status, 0, removedRoot.stderr);
    assert.match(removedRoot.stdout, new RegExp(uninstallerPath.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')));
    assert.match(removedRoot.stdout, /\/S/);

    const kept = runPowerShell(
      [
        ...uninstallHarness,
        `$uninstaller = '${escapedUninstaller}'`,
        "$entry = [pscustomobject]@{ UninstallString = '\"' + $uninstaller + '\"'; PSPath = 'HKLM:\\Software\\Cert Prep' }",
        `Invoke-CertPrepNsisUninstall @($entry) '' '${escapedKept}'`,
      ].join('\n'),
    );
    assert.notEqual(kept.status, 0);
    assert.match(kept.stderr + kept.stdout, /uninstall polled/);

    const failedUninstall = runPowerShell(
      [
        ...uninstallHarness,
        '$global:fakeExit = 1',
        `$uninstaller = '${escapedUninstaller}'`,
        "$entry = [pscustomobject]@{ UninstallString = '\"' + $uninstaller + '\"'; PSPath = 'HKLM:\\Software\\Cert Prep' }",
        `Invoke-CertPrepNsisUninstall @($entry) '' '${escapedGone}'`,
      ].join('\n'),
    );
    assert.notEqual(failedUninstall.status, 0);
    assert.match(
      failedUninstall.stderr + failedUninstall.stdout,
      /NSIS uninstall failed with exit code 1/,
    );

    // A non-terminating error from Start-Process must fail the uninstall.
    // -ErrorAction SilentlyContinue would swallow it, return exit 0, and the
    // already-missing install root would make the call look successful.
    const noisyStart = runPowerShell(
      [
        "$ErrorActionPreference = 'Stop'",
        'Set-StrictMode -Version Latest',
        'function Get-CertPrepUninstallEntries { return @() }',
        'function Start-Sleep { }',
        'function Start-Process {',
        '  [CmdletBinding()]',
        '  param([string]$FilePath, [string]$ArgumentList, [string]$WindowStyle, [switch]$Wait, [switch]$PassThru)',
        "  Write-Error 'start-process failed'",
        '  [pscustomobject]@{ ExitCode = 0 }',
        '}',
        uninstallFn,
        `$uninstaller = '${escapedUninstaller}'`,
        "$entry = [pscustomobject]@{ UninstallString = '\"' + $uninstaller + '\"'; PSPath = 'HKLM:\\Software\\Cert Prep' }",
        `Invoke-CertPrepNsisUninstall @($entry) '' '${escapedGone}'`,
      ].join('\n'),
    );
    assert.notEqual(noisyStart.status, 0);
    assert.match(noisyStart.stderr + noisyStart.stdout, /start-process failed/);
  } finally {
    rmSync(layout, { recursive: true, force: true });
  }
});

test('final publish keeps SPDX, notices, checksums and anonymous verification', () => {
  const publish = requireJob(parsedWorkflow, 'publish-alpha');
  assert.ok(
    jobHasCommandSequence(publish, [
      'node',
      'candidate/harness/tools/release/assemble.ts',
      '--mode',
      'finalize',
      '--candidate',
      'candidate',
      '--clean-evidence',
      'clean-evidence',
    ]),
  );
  assert.ok(
    jobHasCommandSequence(publish, [
      'node',
      'candidate/harness/tools/release/publish-assets.ts',
      '--mode',
      'final',
    ]),
  );
  const anonymousIndex = publish.steps.findIndex((step) =>
    step.commands.some(
      (cmd) =>
        cmd.tokens[0] === 'node' &&
        cmd.tokens[1] === 'candidate/harness/tools/release/publish-assets.ts' &&
        hasTokenSequence(cmd.tokens, ['--mode', 'verify-public']),
    ),
  );
  const summaryIndex = publish.steps.findIndex(
    (step) => step.name === 'Write release summary',
  );
  assert.ok(anonymousIndex >= 0 && anonymousIndex < summaryIndex);
  const anonymousStep = publish.steps[anonymousIndex];
  assert.equal('GH_TOKEN' in anonymousStep.effectiveEnv, false);
  assert.equal('Authorization' in anonymousStep.effectiveEnv, false);
  assert.doesNotMatch(anonymousStep.run ?? '', /GH_TOKEN|Authorization/);
  assert.equal(
    parsedWorkflow.jobs.some((job) =>
      jobCommands(job).some((cmd) => cmd.tokens.includes('--clobber')),
    ),
    false,
  );
});

test('failed pre-finalization publication cleans up only the owned prerelease', () => {
  const cleanup = requireJob(parsedWorkflow, 'cleanup-incomplete-prerelease');
  assert.equal(cleanup.environment, 'alpha-release');
  assert.match(cleanup.if ?? '', /always\(\)/);
  assert.match(
    cleanup.if ?? '',
    /needs\.clean-install\.outputs\.release_owned_by_run == 'true'/,
  );
  assert.match(
    cleanup.if ?? '',
    /needs\.publish-alpha\.outputs\.release_finalized != 'true'/,
  );
  assert.match(cleanup.if ?? '', /needs\.publish-alpha\.result != 'success'/);
  assert.ok(
    jobHasCommandSequence(cleanup, [
      'node',
      'candidate/harness/tools/release/publish-assets.ts',
      '--mode',
      'cleanup',
    ]),
  );
});

test('removed release gates and artifact formats cannot return unnoticed', () => {
  const forbidden = [
    /alpha-hardware/i,
    /self-hosted/i,
    /ALPHA_HARDWARE/i,
    /acceptance[_ -]pdf/i,
    /ffprobe/i,
    /verify-hardware-result/i,
    /hardware-evidence/i,
    /CycloneDX|\.cdx\.json/i,
    // The unsigned alpha must not produce or claim its own attestations;
    // verifying the upstream Capture release attestation stays allowed.
    /actions\/attest|attest-build-provenance|attest-release/i,
    /attestations:\s*write|id-token:\s*write/i,
    /provenance/i,
    /recording|video-evidence/i,
    /\bmsi\b/i,
  ];
  const scalars = workflowScalars(parsedWorkflow.document);
  for (const pattern of forbidden) {
    assert.equal(
      scalars.some((scalar) => pattern.test(scalar)),
      false,
      `release workflow must not contain ${pattern}`,
    );
  }
  assert.doesNotMatch(gitAttributes, /alpha-acceptance-pdf-manifest\.json/);
});

test('the Capture bump workflow is pinned, least-privilege and secret-free', () => {
  const parsed = parseWorkflow(captureBumpWorkflow);
  const uses = actionUses(parsed);
  assert.ok(uses.length >= 5);
  for (const use of uses) {
    const at = use.lastIndexOf('@');
    assert.ok(at > 0, `${use} must use an immutable SHA`);
    assert.match(use.slice(at + 1), /^[0-9a-f]{40}$/u, `${use} must use an immutable SHA`);
  }
  assert.ok(
    uses.some((use) =>
      /^gx-capture\/capture-workbench\/\.github\/actions\/resolve-capture-release@[0-9a-f]{40}$/u.test(
        use,
      ),
    ),
  );
  const bump = requireJob(parsed, 'bump');
  assert.equal(bump.permissions.inherited, true);
  assert.equal(bump.permissions.mode, 'map');
  assert.deepEqual(bump.permissions.scopes, {
    contents: 'write',
    issues: 'write',
    'pull-requests': 'read',
    attestations: 'read',
    packages: 'read',
  });
  const trigger = parsed.document as {
    on?: { schedule?: unknown; workflow_dispatch?: unknown };
  };
  assert.deepEqual(trigger.on?.schedule, [{ cron: '41 2 * * 1,4' }]);
  assert.notEqual(trigger.on?.workflow_dispatch, undefined);
  assert.equal(
    workflowScalars(parsed.document).some((scalar) => scalar.includes('secrets.')),
    false,
  );
  const install = frozenInstalls(parsed);
  assert.equal(install.length, 1);
  assert.match(
    install[0].step.effectiveEnv.NODE_AUTH_TOKEN ?? '',
    /^\$\{\{\s*github\.token\s*\}\}$/u,
  );
  const setupNode = bump.steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
  assert.equal(setupNode?.with['registry-url'], 'https://npm.pkg.github.com');
  assert.equal(setupNode?.with.scope, '@gx-capture');
  assert.ok(
    bump.steps.some((step) =>
      step.commands.some(
        (command) =>
          command.tokens[0] === 'node' &&
          command.tokens[1] === 'tools/capture-bump.mts' &&
          command.tokens[2] === 'open',
      ),
    ),
  );
});
