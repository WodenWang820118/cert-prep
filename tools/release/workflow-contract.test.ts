import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

const workflow = readFileSync(
  resolve(import.meta.dirname, '../../.github/workflows/release-alpha.yml'),
  'utf8',
).replaceAll('\r\n', '\n');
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
const cleanInstall = readFileSync(
  resolve(import.meta.dirname, 'clean-install.ps1'),
  'utf8',
);
const assemble = readFileSync(
  resolve(import.meta.dirname, 'assemble.ts'),
  'utf8',
);
const captureAdoptionVersion = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, '../capture-runtime-version.json'),
    'utf8',
  ),
).runtimeVersion as string;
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
const corepackPath = resolve(
  dirname(process.execPath),
  'node_modules/corepack/dist/corepack.js',
);
const nxTargetsByProject = new Map<string, Set<string>>();

function nxTargets(project: string): Set<string> {
  const cached = nxTargetsByProject.get(project);
  if (cached) {
    return cached;
  }

  const args = ['nx', 'show', 'project', project, '--json'];
  const output = execFileSync(
    process.execPath,
    [corepackPath, 'pnpm', ...args],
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

function workflowJobNames(source) {
  return [
    ...source
      .slice(source.indexOf('\njobs:\n'))
      .matchAll(/^  ([a-z][a-z0-9-]+):$/gm),
  ].map((match) => match[1]);
}

const jobNames = workflowJobNames(workflow);

function workflowJobBody(source, name) {
  const names = workflowJobNames(source);
  const index = names.indexOf(name);
  assert.notEqual(index, -1, `job ${name} must exist`);
  const start = source.indexOf(`  ${name}:`, source.indexOf('\njobs:\n'));
  const nextName = names[index + 1];
  const end = nextName
    ? source.indexOf(`  ${nextName}:`, start + 1)
    : source.length;
  return source.slice(start, end);
}

function jobBody(name) {
  return workflowJobBody(workflow, name);
}

function assertSeparateNxQualitySteps(
  body,
  { stepLabel, projects, testProjects = projects, parallel, nextStepLabel },
) {
  const lintProjectPattern = projects.join('\\s+');
  const testProjectPattern = testProjects.join('\\s+');
  const lintStepStart = body.indexOf(`- name: Lint ${stepLabel}`);
  const testStepStart = body.indexOf(`- name: Test ${stepLabel}`);
  const nextStepStart = body.indexOf(`- name: ${nextStepLabel}`);

  assert.doesNotMatch(body, /pnpm nx run-many -t lint test/);
  assert.ok(lintStepStart >= 0 && lintStepStart < testStepStart);
  assert.ok(testStepStart < nextStepStart);
  assert.match(
    body.slice(lintStepStart, testStepStart),
    new RegExp(
      `pnpm nx run-many -t lint\\s+-p\\s+${lintProjectPattern}\\s+--parallel=${parallel}`,
    ),
  );
  assert.match(
    body.slice(testStepStart, nextStepStart),
    new RegExp(
      `pnpm nx run-many -t test\\s+-p\\s+${testProjectPattern}\\s+--parallel=${parallel}`,
    ),
  );
}

test('release workflow keeps only the four phased jobs', () => {
  assert.deepEqual(jobNames, [
    'build-candidate',
    'clean-install',
    'publish-alpha',
    'cleanup-incomplete-prerelease',
  ]);
  assert.match(jobBody('clean-install'), /needs:\s*build-candidate/);
  assert.match(
    jobBody('publish-alpha'),
    /needs:\s*\[build-candidate, clean-install\]/,
  );
});

test('dispatch and alpha-tag triggers require only public release confirmations', () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /cert-prep-v\*-alpha\.\*/);
  assert.match(workflow, /confirm_public_repository:/);
  assert.match(workflow, /confirm_release_environment_protected:/);
  assert.doesNotMatch(workflow, /confirm_hardware_runner_ready/);
  assert.match(workflow, /cancel-in-progress:\s*false/);
});

test('all third-party actions are pinned and every Node setup uses Node 24', () => {
  const actionUses = [...workflow.matchAll(/uses:\s*([^\s@]+)@([^\s]+)/g)];
  assert.ok(actionUses.length >= 10);
  for (const [, action, ref] of actionUses) {
    assert.match(ref, /^[0-9a-f]{40}$/, `${action} must use an immutable SHA`);
  }
  const setupNodeCount = (workflow.match(/uses: actions\/setup-node@/g) ?? [])
    .length;
  assert.equal(
    (workflow.match(/node-version:\s*24/g) ?? []).length,
    setupNodeCount,
  );
  assert.match(
    workflow,
    /astral-sh\/setup-uv@11f9893b081a58869d3b5fccaea48c9e9e46f990/,
  );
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

  // A script either goes through the pinned Corepack pnpm or runs a repo-local
  // Node script directly (`node tools/...`, `node apps/...`), which needs no
  // package manager. Anything else (a bare `pnpm`, `npx`, a global CLI) would
  // bypass the packageManager pin.
  for (const [name, command] of Object.entries(packageJson.scripts ?? {})) {
    assert.match(
      command,
      /^(?:corepack pnpm |node (?:tools|apps)\/)/,
      `package script ${name} must invoke the pinned Corepack package manager or a repo-local node script`,
    );
  }
});

test('ordinary frozen installs retain registry auth and policy validation', () => {
  for (const [label, source] of [
    ['continuous integration', ciWorkflow],
    ['alpha release', workflow],
  ] as const) {
    const installCount =
      source.match(/run:\s*pnpm install --frozen-lockfile/g)?.length ?? 0;
    assert.ok(installCount > 0, `${label} must run a frozen install`);
    assert.equal(
      source.match(/NODE_AUTH_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/g)
        ?.length ?? 0,
      installCount,
      `${label} frozen installs must receive the GitHub token`,
    );
    assert.equal(
      source.match(/registry-url:\s*https:\/\/npm\.pkg\.github\.com/g)
        ?.length ?? 0,
      installCount,
      `${label} must configure the GitHub Packages registry`,
    );
    assert.equal(
      source.match(/scope:\s*'@gx-capture'/g)?.length ?? 0,
      installCount,
      `${label} must scope Capture packages to GitHub Packages`,
    );
    assert.match(source, /packages:\s*read/);
    assert.doesNotMatch(
      source,
      /pnpm install[^\n]*(?:--trust-lockfile|--offline|--no-frozen-lockfile)/,
    );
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
  const body = jobBody('build-candidate');
  assert.match(body, /actions\/checkout@/);
  assert.match(body, /fetch-depth:\s*0/);
  assert.match(body, /--sha "\$\{\{ github\.sha \}\}"/);
  assert.match(body, /git merge-base --is-ancestor/);
  assert.match(body, /ALPHA_EXPECTED_REPOSITORY/);
  assert.match(body, /gh api "repos\/\$env:GITHUB_REPOSITORY"/);
  assert.match(body, /pnpm nx run cert-prep-desktop:typecheck-scripts/);
  assert.match(body, /pnpm nx run cert-prep-desktop:package-qa-test/);
  assert.match(body, /pnpm nx run cert-prep-desktop:release-tool-test/);
  assert.match(body, /pnpm nx run cert-prep-desktop:cargo-test/);
  assert.match(body, /pnpm nx run cert-prep-desktop:package-qa/);
  assert.match(body, /--include-distribution PyInstaller==6\.20\.0/);
  assert.doesNotMatch(body, /collect-runtime-payloads\.py/);
  assert.match(body, /--mode candidate/);
  assert.match(body, /candidate_id=/);
});

test('candidate build selects separate lint and test tasks for every Windows-owned project', () => {
  assertSeparateNxQualitySteps(jobBody('build-candidate'), {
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
  assert.match(workflow, /pnpm nx run cert-prep-api:vite:test/);
});

test('continuous integration lints and tests platform-neutral projects once, on Linux', () => {
  assertSeparateNxQualitySteps(
    workflowJobBody(ciWorkflow, 'portable-quality'),
    {
      stepLabel: 'portable projects',
      projects: portableProjects,
      parallel: 3,
      nextStepLabel: 'Test generated API client',
    },
  );
  const windowsJob = workflowJobBody(ciWorkflow, 'windows-quality');
  assert.doesNotMatch(windowsJob, /pnpm nx run-many -t (?:lint|test)/);
});

test('downstream jobs reuse the exact candidate without checkout or rebuild', () => {
  for (const name of [
    'clean-install',
    'publish-alpha',
    'cleanup-incomplete-prerelease',
  ]) {
    const body = jobBody(name);
    assert.match(body, /actions\/download-artifact@/);
    assert.doesNotMatch(body, /actions\/checkout@/);
    assert.doesNotMatch(body, /pnpm (?:install|nx)|cargo |uv sync/);
  }
  assert.match(workflow, /candidate_artifact:/);
  assert.match(workflow, /candidate_id:/);
  assert.match(workflow, /ExpectedCandidateId/);
  assert.match(workflow, /ExpectedCommitSha/);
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

test('Capture Runtime remains candidate-bound and fail-closed through clean install', () => {
  const body = jobBody('clean-install');
  assert.match(body, /environment:\s*alpha-release/);
  assert.match(body, /id:\s*reserve_release/);
  assert.match(body, /--mode reserve/);
  assert.match(body, /--candidate-root candidate/);
  assert.match(body, /--candidate-id/);
  assert.match(body, /--publication-owner/);
  assert.match(cleanInstall, /captureRuntimeVerified = \$true/);
  assert.doesNotMatch(cleanInstall, /Invoke-WebRequest/);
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
  const body = jobBody('build-candidate');
  assert.match(body, /attestations:\s*read/);
  const stageStart = body.indexOf(
    '- name: Stage the published Capture Runtime release',
  );
  const verifyStart = body.indexOf(
    '- name: Verify the staged Capture Runtime release attestation',
  );
  const smokeStart = body.indexOf(
    '- name: Run the Capture Runtime consumer smoke',
  );
  assert.ok(stageStart >= 0 && stageStart < verifyStart);
  assert.ok(verifyStart < smokeStart);
  const step = body.slice(verifyStart, smokeStart);
  assert.match(step, /node tools\/verify-capture-release-attestation\.mts/);
  assert.match(step, /--repo gx-capture\/capture-workbench /);
  assert.match(
    step,
    /--signer-workflow gx-capture\/capture-workbench\/\.github\/workflows\/_publish-github-release\.yml /,
  );
  assert.match(step, /--release-manifest \(Join-Path \$attested \$manifestName\)/);
  assert.match(step, /if \(\$LASTEXITCODE -ne 0\) \{ throw/);
});

function releaseManifestSelection(): string {
  const body = jobBody('build-candidate');
  const step = body.slice(
    body.indexOf('- name: Verify the staged Capture Runtime release attestation'),
    body.indexOf('- name: Run the Capture Runtime consumer smoke'),
  );
  const lines = step.split('\n').map((line) => line.trim());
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

test('clean-install canonicalizes candidate identities through Get-CanonicalCandidateId', () => {
  assert.match(
    cleanInstall,
    /\$computedCandidateId\s*=\s*Get-CanonicalCandidateId \$candidate\.files/,
  );
  assert.doesNotMatch(cleanInstall, /\$candidate\.files\s*\|\s*Sort-Object/);
});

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
    const identityLiterals = identities.map((identity) => `'${identity}'`);
    const script = [
      helpers,
      `$identities = [string[]]@(${identityLiterals.join(', ')})`,
      '[pscustomobject]@{',
      '  canonical = Get-CanonicalCandidateId $identities',
      '  legacy = Get-StringSha256 (($identities | Sort-Object) -join [char]10)',
      '} | ConvertTo-Json -Compress',
    ].join('\n');
    const invocation = runPowerShell(script);
    assert.equal(invocation.status, 0, invocation.stderr);
    const result = JSON.parse(invocation.stdout.trim());
    assert.equal(result.canonical, expected);
    assert.notEqual(result.legacy, expected);
  },
);

test('clean-install proves one fresh NSIS install, launch, health check and uninstall', () => {
  assert.doesNotMatch(cleanInstall, /ValidateSet\('msi'/i);
  assert.doesNotMatch(cleanInstall, /\$PackageKind|msiexec/i);
  assert.match(cleanInstall, /-Filter '\*setup\.exe'/);
  assert.match(cleanInstall, /-ArgumentList '\/S'/);
  assert.match(cleanInstall, /Wait-InstalledBackendHealth/);
  assert.match(cleanInstall, /runtime_mode -eq 'packaged'/);
  assert.match(cleanInstall, /freshAppDataVerified = \$true/);
  assert.match(cleanInstall, /backendHealthVerified = \$true/);
  assert.match(cleanInstall, /Invoke-CertPrepNsisUninstall/);
  assert.match(cleanInstall, /uninstallVerified = \$true/);
  assert.match(
    cleanInstall,
    /functionalSmoke = 'fresh-install-launch-backend-health'/,
  );
  assert.match(jobBody('clean-install'), /clean-install-nsis\.json/);
  const uninstallFunction = cleanInstall.slice(
    cleanInstall.indexOf('function Invoke-CertPrepNsisUninstall'),
    cleanInstall.indexOf('function Find-InstalledExecutable'),
  );
  assert.doesNotMatch(uninstallFunction, /ErrorAction SilentlyContinue/);
  assert.match(uninstallFunction, /installRootRemoved/);
  assert.match(uninstallFunction, /Test-Path -LiteralPath \$InstallRoot/);
  assert.ok(
    cleanInstall.lastIndexOf('Invoke-CertPrepNsisUninstall') <
      cleanInstall.indexOf("$result['uninstallVerified'] = $true"),
    'the report must be marked verified only after uninstall succeeds',
  );
  assert.match(assemble, /['"]uninstallVerified['"]/);
});

test('final publish keeps SPDX, notices, checksums and anonymous verification', () => {
  const body = jobBody('publish-alpha');
  assert.match(body, /--mode finalize/);
  assert.match(body, /--clean-evidence clean-evidence/);
  assert.match(body, /--mode final/);
  assert.match(body, /--mode verify-public/);
  assert.match(body, /Verify every public asset anonymously against its hash/);
  const anonymousStep = body.slice(
    body.indexOf(
      '- name: Verify every public asset anonymously against its hash',
    ),
    body.indexOf('- name: Write release summary'),
  );
  assert.doesNotMatch(anonymousStep, /GH_TOKEN|Authorization/);
  assert.match(workflow, /SPDX SBOM/);
  assert.match(workflow, /licenses and checksums/);
  assert.doesNotMatch(workflow, /--clobber/);
});

test('failed pre-finalization publication cleans up only the owned prerelease', () => {
  const body = jobBody('cleanup-incomplete-prerelease');
  assert.match(body, /always\(\)/);
  assert.match(body, /clean-install\.outputs\.release_owned_by_run == 'true'/);
  assert.match(body, /publish-alpha\.outputs\.release_finalized != 'true'/);
  assert.match(body, /publish-alpha\.result != 'success'/);
  assert.match(body, /--mode cleanup/);
  assert.match(body, /environment:\s*alpha-release/);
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
  for (const pattern of forbidden) {
    assert.doesNotMatch(workflow, pattern);
  }
  assert.doesNotMatch(gitAttributes, /alpha-acceptance-pdf-manifest\.json/);
});

test('the Capture bump workflow is pinned, least-privilege and secret-free', () => {
  const actionUses = [
    ...captureBumpWorkflow.matchAll(/uses:\s*([^\s@]+)@([^\s]+)/g),
  ];
  assert.ok(actionUses.length >= 5);
  for (const [, action, ref] of actionUses) {
    assert.match(ref, /^[0-9a-f]{40}$/, `${action} must use an immutable SHA`);
  }
  assert.match(
    captureBumpWorkflow,
    /uses: gx-capture\/capture-workbench\/\.github\/actions\/resolve-capture-release@[0-9a-f]{40}\n/,
  );
  assert.match(
    captureBumpWorkflow,
    /\npermissions:\n {2}contents: write\n {2}issues: write\n {2}pull-requests: read\n {2}attestations: read\n {2}packages: read\n\n/,
  );
  const captureBump = parse(captureBumpWorkflow) as {
    on: { schedule: unknown; workflow_dispatch?: unknown };
  };
  assert.deepEqual(captureBump.on.schedule, [{ cron: '41 2 * * 1,4' }]);
  assert.notEqual(captureBump.on.workflow_dispatch, undefined);
  // GITHUB_TOKEN only: no PAT or repository secret.
  assert.doesNotMatch(captureBumpWorkflow, /secrets\./);
  assert.match(captureBumpWorkflow, /run: pnpm install --frozen-lockfile/);
  assert.match(
    captureBumpWorkflow,
    /registry-url: https:\/\/npm\.pkg\.github\.com/,
  );
  assert.match(captureBumpWorkflow, /scope: '@gx-capture'/);
  assert.match(captureBumpWorkflow, /node tools\/capture-bump\.mts open/);
});
