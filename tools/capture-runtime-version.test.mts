import { CAPTURE_RUNTIME_VERSION } from './capture-runtime-version.mts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import {
  assertCaptureRuntimeConsumerVersions,
  CAPTURE_RUNTIME_CONSUMER_INVENTORY_FIELDS,
  captureRuntimeConsumerSnapshotFromWorkspace,
  inspectCaptureRuntimeConsumerInventory,
  readCaptureRuntimeConsumerInventory,
  readCaptureRuntimeConsumerInventoryFromSnapshot,
  verifyCaptureRuntimeConsumerSnapshotAgainstWorkspace,
  type CaptureRuntimeContractSource,
  type CaptureRuntimeConsumerInventoryEntry,
} from './capture-runtime-version-check.mts';
import {
  CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS,
  captureRuntimeConsumerSnapshot,
  readCaptureRuntimeConsumerSnapshot,
  type CaptureRuntimeConsumerSnapshotFile,
  type CaptureRuntimeConsumerSource,
} from './capture-runtime-consumer-source.mts';
import {
  frozenInstalls,
  parseWorkflow,
  permissionScope,
  requireJob,
  workflowScalars,
} from './workflow-structure.mts';

// The Capture consumer gate sets CAPTURE_CANDIDATE_INSTALL=1 for its own
// checks; these tests opt into candidate mode explicitly where they need it.
delete process.env.CAPTURE_CANDIDATE_INSTALL;

// Like a Capture 0.6.0 contract set: no schema pins the release version.
const CONTRACT_FIXTURE = JSON.stringify({
  contractSetVersion: '2',
  schemas: [
    {
      name: 'CaptureOcrProjection',
      schema: {
        properties: {
          apiVersion: { const: '2.0' },
          runtimeVersion: {
            type: 'string',
            pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$',
          },
          schemaVersion: { const: '3' },
        },
      },
    },
    {
      name: 'OcrComputePreflight',
      schema: {
        properties: {
          apiVersion: { const: '2.0' },
          contractSetVersion: { const: '2' },
          runtimeVersion: {
            type: 'string',
            pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$',
          },
          schemaVersion: { const: '1' },
        },
      },
    },
    {
      name: 'RuntimeReady',
      schema: {
        properties: {
          apiVersion: { const: '2.0' },
          captureDocumentSchemaVersion: { const: '2' },
          contractSetVersion: { const: '2' },
          runtimeVersion: {
            type: 'string',
            pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$',
          },
        },
      },
    },
  ],
});

function sha256(value: Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function contractSource(
  bytes = Buffer.from(CONTRACT_FIXTURE, 'utf8'),
): CaptureRuntimeContractSource {
  return {
    source: 'deterministic producer-contract fixture',
    bytes,
    declaredSha256: sha256(bytes),
    runtimeVersion: CAPTURE_RUNTIME_VERSION,
  };
}

function validEntries(): CaptureRuntimeConsumerInventoryEntry[] {
  return CAPTURE_RUNTIME_CONSUMER_INVENTORY_FIELDS.map((field) => ({
    key: field.key,
    source: `fixture/${field.key}`,
    value:
      field.kind === 'runtimeVersion'
        ? CAPTURE_RUNTIME_VERSION
        : field.kind === 'apiVersion'
          ? '2.0'
          : field.kind === 'documentSchemaVersion'
            ? '2'
            : field.kind === 'preflightIdentity'
              ? 'api=2.0;contractSet=2'
              : 'structural',
  }));
}

function inventoryInput(entries = validEntries(), source = contractSource()) {
  return { entries, contract: source };
}

function withInventoryWorkspace<T>(callback: (workspaceRoot: string) => T): T {
  const workspaceRoot = mkdtempSync(join(tmpdir(), 'cert-inventory-'));
  try {
    for (const relativePath of CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS) {
      const target = join(workspaceRoot, relativePath);
      mkdirSync(dirname(target), { recursive: true });
      cpSync(join(process.cwd(), relativePath), target);
    }
    return callback(workspaceRoot);
  } finally {
    rmSync(workspaceRoot, { recursive: true, force: true });
  }
}

function withDirectoryJunction<T>(
  workspaceRoot: string,
  relativeDirectory: 'apps' | 'tools',
  outsideWorkspace: boolean,
  callback: () => T,
): T {
  const directory = join(workspaceRoot, relativeDirectory);
  const backup = join(workspaceRoot, `${relativeDirectory}-original`);
  const outsideRoot = outsideWorkspace
    ? mkdtempSync(join(tmpdir(), 'cert-consumer-junction-outside-'))
    : undefined;
  const target = outsideRoot ? join(outsideRoot, relativeDirectory) : backup;
  renameSync(directory, backup);
  if (outsideRoot) renameSync(backup, target);
  try {
    symlinkSync(target, directory, 'junction');
    return callback();
  } finally {
    rmSync(directory, { recursive: true, force: true });
    renameSync(target, directory);
    if (outsideRoot) rmSync(outsideRoot, { recursive: true, force: true });
  }
}

function cloneSnapshot<T extends { readonly files: readonly unknown[] }>(
  snapshot: T,
): T {
  return structuredClone(snapshot);
}

function rewriteRuntimeVersion(workspaceRoot: string, version: string): void {
  for (const relativePath of CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS) {
    const path = join(workspaceRoot, relativePath);
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replaceAll(CAPTURE_RUNTIME_VERSION, version),
    );
  }
}

function mutateLockEntry(
  content: string,
  section: 'packages' | 'snapshots',
  packageName: string,
  version: string,
  operation: 'remove' | 'duplicate',
): string {
  const lines = content.split(/\r?\n/u);
  const sectionStarts = lines.reduce<number[]>((starts, line, index) => {
    if (line === `${section}:`) starts.push(index);
    return starts;
  }, []);
  const sectionStart = sectionStarts.at(-1);
  assert.ok(sectionStart !== undefined);

  let sectionEnd = lines.length;
  for (let index = sectionStart + 1; index < lines.length; index += 1) {
    if (lines[index] === '---' || /^\S.*:$/u.test(lines[index])) {
      sectionEnd = index;
      break;
    }
  }

  const key = `  '${packageName}@${version}':`;
  const entryStart = lines.findIndex(
    (line, index) => index > sectionStart && index < sectionEnd && line === key,
  );
  assert.ok(entryStart >= 0);
  let entryEnd = entryStart + 1;
  while (entryEnd < sectionEnd && !/^  \S/u.test(lines[entryEnd])) {
    entryEnd += 1;
  }

  if (operation === 'remove') {
    lines.splice(entryStart, entryEnd - entryStart);
  } else {
    lines.splice(entryEnd, 0, ...lines.slice(entryStart, entryEnd));
  }
  return lines.join('\n');
}

test('all Cert Prep Capture Runtime consumers use one release version', () => {
  assert.doesNotThrow(() => assertCaptureRuntimeConsumerVersions());
});

test('CI installs the published Capture Workbench packages directly', () => {
  const workflow = parseWorkflow(
    readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', 'ci.yml'), 'utf8'),
  );
  assert.ok(frozenInstalls(workflow).length > 0);
  const scalars = workflowScalars(workflow.document);
  assert.equal(scalars.some((scalar) => scalar.includes('CAPTURE_PUBLISHED_')), false);
  assert.equal(scalars.some((scalar) => scalar.includes('prepublication-stable-version')), false);
});

test('the alpha release workflow is a published consumer with runtime gates', () => {
  const workflow = parseWorkflow(
    readFileSync(
      join(import.meta.dirname, '..', '.github', 'workflows', 'release-alpha.yml'),
      'utf8',
    ),
  );
  const scalars = workflowScalars(workflow.document);
  assert.equal(
    scalars.some((scalar) => scalar.includes('pre-publication Capture Workbench bridge')),
    false,
  );
  assert.equal(
    scalars.some((scalar) => scalar.includes('CAPTURE_REQUIRE_PUBLISHED_CAPTURE_ARTIFACTS')),
    false,
  );
  const build = requireJob(workflow, 'build-candidate');
  assert.equal(permissionScope(build.permissions, 'packages'), 'read');
  const setupNode = build.steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
  assert.equal(setupNode?.with['registry-url'], 'https://npm.pkg.github.com');
  const commands = build.steps.flatMap((step) => step.commands);
  assert.ok(commands.some((command) => command.tokens.includes('cert-prep-desktop:install-capture-runtime')));
  assert.ok(commands.some((command) => command.tokens.includes('cert-prep-desktop:capture-runtime-consumer-smoke')));
});

test('the complete inventory accepts a producer contract source only after hashing its bytes', () => {
  const report = inspectCaptureRuntimeConsumerInventory(inventoryInput());

  assert.equal(report.status, 'ready');
  assert.deepEqual(report.errors, []);
  assert.equal(report.contractSetSha256, sha256(Buffer.from(CONTRACT_FIXTURE)));
  assert.equal(report.ocrProjectionSchemaVersion, '3');
});

test('the contract parser rejects duplicate required schemas and a wrong identity floor', () => {
  const duplicate = JSON.parse(CONTRACT_FIXTURE) as {
    contractSetVersion: string;
    schemas: Array<Record<string, unknown>>;
  };
  const runtimeReady = duplicate.schemas.find(
    (schema) => schema.name === 'RuntimeReady',
  );
  const projection = duplicate.schemas.find(
    (schema) => schema.name === 'CaptureOcrProjection',
  );
  assert.ok(runtimeReady);
  assert.ok(projection);
  duplicate.schemas.push(
    structuredClone(runtimeReady),
    structuredClone(projection),
  );
  const duplicateReport = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(
      validEntries(),
      contractSource(Buffer.from(JSON.stringify(duplicate))),
    ),
  );
  assert.equal(duplicateReport.status, 'blocked');
  assert.ok(
    duplicateReport.errors.some((error) =>
      error.includes('duplicate RuntimeReady'),
    ),
  );
  assert.ok(
    duplicateReport.errors.some((error) =>
      error.includes('duplicate CaptureOcrProjection'),
    ),
  );

  const wrongFloor = JSON.parse(CONTRACT_FIXTURE) as {
    schemas: Array<Record<string, any>>;
  };
  const ready = wrongFloor.schemas.find(
    (schema) => schema.name === 'RuntimeReady',
  );
  assert.ok(ready);
  ready.schema.properties.apiVersion.const = '9.0';
  const wrongFloorReport = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(
      validEntries(),
      contractSource(Buffer.from(JSON.stringify(wrongFloor))),
    ),
  );
  assert.equal(wrongFloorReport.status, 'blocked');
  assert.ok(
    wrongFloorReport.errors.some((error) =>
      error.includes('API version is incompatible'),
    ),
  );

  const wrongContractSet = JSON.parse(CONTRACT_FIXTURE) as {
    schemas: Array<Record<string, any>>;
  };
  const wrongReady = wrongContractSet.schemas.find(
    (schema) => schema.name === 'RuntimeReady',
  );
  assert.ok(wrongReady);
  wrongReady.schema.properties.contractSetVersion.const = '9';
  const wrongContractSetReport = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(
      validEntries(),
      contractSource(Buffer.from(JSON.stringify(wrongContractSet))),
    ),
  );
  assert.equal(wrongContractSetReport.status, 'blocked');
  assert.ok(
    wrongContractSetReport.errors.some((error) =>
      error.includes('runtime-ready contract-set version is incompatible'),
    ),
  );
});

test('the inventory rejects duplicate and missing consumer owners', () => {
  const entries = validEntries();
  entries.pop();
  entries.push({ ...entries[0] });

  const report = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(entries),
  );

  assert.equal(report.status, 'blocked');
  assert.ok(report.errors.some((error) => error.includes('duplicate')));
  assert.ok(report.errors.some((error) => error.includes('missing')));
});

test('the inventory rejects stale and mixed runtime owners', () => {
  const entries = validEntries();
  entries[0] = { ...entries[0], value: '0.4.1' };
  entries[1] = { ...entries[1], value: CAPTURE_RUNTIME_VERSION };

  const report = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(entries),
  );

  assert.equal(report.status, 'blocked');
  assert.ok(report.errors.some((error) => error.includes('0.4.1')));
  assert.ok(
    report.errors.some((error) => error.includes(CAPTURE_RUNTIME_VERSION)),
  );
});

test('the inventory rejects a missing projection schema and a corrupted contract digest', () => {
  const corruptedBytes = Buffer.from(
    JSON.stringify({
      schemas: [
        {
          name: 'RuntimeReady',
          schema: {
            properties: {
              apiVersion: { const: '2.0' },
              captureDocumentSchemaVersion: { const: '2' },
              runtimeVersion: { const: CAPTURE_RUNTIME_VERSION },
            },
          },
        },
      ],
    }),
    'utf8',
  );
  const source = contractSource(corruptedBytes);
  const originalBytes = Buffer.from(source.bytes);
  const report = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(validEntries(), {
      ...source,
      declaredSha256: 'f'.repeat(64),
    }),
  );

  assert.equal(report.status, 'blocked');
  assert.ok(report.errors.some((error) => error.includes('contract-set')));
  assert.ok(
    report.errors.some((error) =>
      error.includes('missing CaptureOcrProjection'),
    ),
  );
  assert.deepEqual(Buffer.from(source.bytes), originalBytes);
});

test('a producer contract without a version needs the version from its package', () => {
  const { runtimeVersion: _omitted, ...withoutVersion } = contractSource();
  const report = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(validEntries(), withoutVersion),
  );

  assert.equal(report.status, 'blocked');
  assert.ok(
    report.errors.includes(
      'producer contract-set is missing its runtime version identity.',
    ),
  );
});

test('a producer contract that pins another version in a schema is mixed', () => {
  const fixture = JSON.parse(CONTRACT_FIXTURE) as {
    schemas: {
      name: string;
      schema: { properties: Record<string, unknown> };
    }[];
  };
  const preflight = fixture.schemas.find(
    (schema) => schema.name === 'OcrComputePreflight',
  );
  assert.ok(preflight);
  preflight.schema.properties.runtimeVersion = { const: '99.0.0' };
  const report = inspectCaptureRuntimeConsumerInventory(
    inventoryInput(
      validEntries(),
      contractSource(Buffer.from(JSON.stringify(fixture), 'utf8')),
    ),
  );

  assert.equal(report.status, 'blocked');
  assert.ok(
    report.errors.some((error) =>
      error.includes('preflight runtime version is mixed'),
    ),
  );
});

test('the current installed owners are ready against the pinned producer target', () => {
  const input = readCaptureRuntimeConsumerInventory(
    process.cwd(),
    contractSource(),
  );
  assert.equal(
    input.entries.length,
    CAPTURE_RUNTIME_CONSUMER_INVENTORY_FIELDS.length,
  );
  assert.equal(
    input.entries.find((entry) => entry.key === 'cert.lock.workbenchUi')?.value,
    CAPTURE_RUNTIME_VERSION,
  );
  assert.equal(
    input.entries.find((entry) => entry.key === 'cert.backend.uvLock')?.value,
    CAPTURE_RUNTIME_VERSION,
  );
  assert.equal(
    input.entries.find((entry) => entry.key === 'cert.desktop.cargoLock')
      ?.value,
    CAPTURE_RUNTIME_VERSION,
  );
  assert.equal(
    input.entries.find((entry) => entry.key === 'cert.desktop.captureManifest')
      ?.value,
    'structural',
  );
  assert.deepEqual(input.sourceErrors, []);
  const report = inspectCaptureRuntimeConsumerInventory(input);

  assert.equal(report.status, 'ready');
  assert.equal(report.expectedRuntimeVersion, CAPTURE_RUNTIME_VERSION);
  assert.deepEqual(report.errors, []);
});

test('a canonical snapshot reads the same inventory and survives workspace mutation', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const snapshot = captureRuntimeConsumerSnapshotFromWorkspace(
      workspaceRoot,
      'synthetic-consumer-head-1',
    );
    const repeatedSnapshot = captureRuntimeConsumerSnapshotFromWorkspace(
      workspaceRoot,
      'synthetic-consumer-head-1',
    );
    const diskInput = readCaptureRuntimeConsumerInventory(
      workspaceRoot,
      contractSource(),
    );
    const snapshotInput = readCaptureRuntimeConsumerInventoryFromSnapshot(
      snapshot,
      contractSource(),
    );
    const snapshotReport =
      inspectCaptureRuntimeConsumerInventory(snapshotInput);

    assert.equal(
      snapshot.files.length,
      CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS.length,
    );
    assert.equal(CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS.length, 25);
    assert.equal(CAPTURE_RUNTIME_CONSUMER_INVENTORY_FIELDS.length, 27);
    assert.equal(repeatedSnapshot.aggregateSha256, snapshot.aggregateSha256);
    assert.deepEqual(repeatedSnapshot.files, snapshot.files);
    assert.deepEqual(snapshotInput.entries, diskInput.entries);
    assert.deepEqual(snapshotInput.sourceErrors, diskInput.sourceErrors);
    assert.equal(snapshotReport.status, 'ready');
    assert.equal(
      snapshotReport.expectedRuntimeVersion,
      CAPTURE_RUNTIME_VERSION,
    );
    assert.deepEqual(snapshotReport.errors, []);

    rewriteRuntimeVersion(workspaceRoot, '99.0.0');
    assert.deepEqual(
      readCaptureRuntimeConsumerInventoryFromSnapshot(
        snapshot,
        contractSource(),
      ).entries,
      snapshotInput.entries,
    );
    assert.throws(
      () =>
        verifyCaptureRuntimeConsumerSnapshotAgainstWorkspace(
          snapshot,
          workspaceRoot,
          'synthetic-consumer-head-1',
        ),
      /source drifted/u,
    );
    assert.throws(
      () =>
        verifyCaptureRuntimeConsumerSnapshotAgainstWorkspace(
          snapshot,
          workspaceRoot,
          'synthetic-consumer-head-2',
        ),
      /sourceHead is stale/u,
    );

    rmSync(join(workspaceRoot, 'package.json'));
    assert.deepEqual(
      readCaptureRuntimeConsumerInventoryFromSnapshot(
        snapshot,
        contractSource(),
      ).entries,
      snapshotInput.entries,
    );
    assert.throws(
      () =>
        verifyCaptureRuntimeConsumerSnapshotAgainstWorkspace(
          snapshot,
          workspaceRoot,
          'synthetic-consumer-head-1',
        ),
      /package\.json is missing/u,
    );
  });
});

test('a consistent synthetic workspace has identical disk and snapshot reports', () => {
  withInventoryWorkspace((workspaceRoot) => {
    rewriteRuntimeVersion(workspaceRoot, CAPTURE_RUNTIME_VERSION);
    const snapshot = captureRuntimeConsumerSnapshotFromWorkspace(
      workspaceRoot,
      'synthetic-consumer-head-2',
    );
    const diskReport = inspectCaptureRuntimeConsumerInventory(
      readCaptureRuntimeConsumerInventory(workspaceRoot, contractSource()),
    );
    const snapshotReport = inspectCaptureRuntimeConsumerInventory(
      readCaptureRuntimeConsumerInventoryFromSnapshot(
        snapshot,
        contractSource(),
      ),
    );

    assert.equal(diskReport.status, 'ready');
    assert.deepEqual(snapshotReport, diskReport);

    const packagePath = join(workspaceRoot, 'package.json');
    writeFileSync(packagePath, `${readFileSync(packagePath, 'utf8')}\n`);
    assert.throws(
      () =>
        verifyCaptureRuntimeConsumerSnapshotAgainstWorkspace(
          snapshot,
          workspaceRoot,
          'synthetic-consumer-head-2',
        ),
      /source drifted at package\.json/u,
    );
  });
});

test('snapshot validation rejects missing, extra, duplicate, traversal, byte, and digest tampering', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const snapshot = captureRuntimeConsumerSnapshotFromWorkspace(
      workspaceRoot,
      'synthetic-consumer-head-3',
    );
    const missing = cloneSnapshot(snapshot) as typeof snapshot;
    (missing.files as CaptureRuntimeConsumerSnapshotFile[]).pop();
    assert.throws(
      () => readCaptureRuntimeConsumerSnapshot(missing),
      /exactly .* files/u,
    );

    const extra = cloneSnapshot(snapshot) as typeof snapshot;
    (extra.files as CaptureRuntimeConsumerSnapshotFile[]).push(
      structuredClone(extra.files[0]),
    );
    assert.throws(
      () => readCaptureRuntimeConsumerSnapshot(extra),
      /exactly .* files/u,
    );

    const duplicate = cloneSnapshot(snapshot) as typeof snapshot;
    (duplicate.files as CaptureRuntimeConsumerSnapshotFile[])[1] =
      structuredClone(duplicate.files[0]);
    assert.throws(
      () => readCaptureRuntimeConsumerSnapshot(duplicate),
      /canonical at index 1/u,
    );

    const traversal = cloneSnapshot(snapshot) as typeof snapshot;
    (traversal.files as Array<{ path: string }>)[0].path = '../package.json';
    assert.throws(
      () => readCaptureRuntimeConsumerSnapshot(traversal),
      /outside the canonical registry/u,
    );

    const bytes = cloneSnapshot(snapshot) as typeof snapshot;
    (bytes.files[0].bytes as Uint8Array)[0] ^= 1;
    assert.throws(
      () => readCaptureRuntimeConsumerSnapshot(bytes),
      /bytes do not match/u,
    );

    const digest = cloneSnapshot(snapshot) as typeof snapshot;
    (digest as { aggregateSha256: string }).aggregateSha256 = '0'.repeat(64);
    assert.throws(
      () => readCaptureRuntimeConsumerSnapshot(digest),
      /aggregate SHA-256/u,
    );
  });
});

test('snapshot capture rejects symlink, missing, and non-file source owners', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const baseline = captureRuntimeConsumerSnapshotFromWorkspace(
      workspaceRoot,
      'synthetic-consumer-head-4',
    );
    const baselineSource = readCaptureRuntimeConsumerSnapshot(baseline);
    const alteredSource = (
      kind: 'symlink' | 'missing' | 'other',
    ): CaptureRuntimeConsumerSource => ({
      readFile(path) {
        if (path === CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS[0]) {
          return { kind };
        }
        return baselineSource.readFile(path);
      },
    });

    for (const kind of ['symlink', 'missing', 'other'] as const) {
      assert.throws(
        () =>
          captureRuntimeConsumerSnapshot(
            alteredSource(kind),
            'synthetic-consumer-head-4',
          ),
        new RegExp(`${kind}.*regular file`, 'u'),
      );
    }
  });
});

test('disk source rejects parent junctions before reading ordinary child files', (testContext) => {
  withInventoryWorkspace((workspaceRoot) => {
    for (const relativeDirectory of ['apps', 'tools'] as const) {
      for (const outsideWorkspace of [false, true]) {
        try {
          withDirectoryJunction(
            workspaceRoot,
            relativeDirectory,
            outsideWorkspace,
            () =>
              assert.throws(
                () =>
                  captureRuntimeConsumerSnapshotFromWorkspace(
                    workspaceRoot,
                    `junction-${relativeDirectory}-${outsideWorkspace}`,
                  ),
                new RegExp(`${relativeDirectory}.*symlink.*regular file`, 'u'),
              ),
          );
        } catch (error) {
          if (
            error &&
            typeof error === 'object' &&
            'code' in error &&
            (error.code === 'EPERM' || error.code === 'EACCES')
          ) {
            testContext.skip(
              `junction creation unavailable: ${String(error.code)}`,
            );
            return;
          }
          throw error;
        }
      }
    }
  });
});

test('the canonical source registry cannot be mutated at runtime', () => {
  const original = [...CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS];
  const mutableView =
    CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS as unknown as string[];
  assert.throws(() => mutableView.push('unexpected.ts'), TypeError);
  assert.throws(() => mutableView.sort(), TypeError);
  assert.throws(() => {
    mutableView[0] = 'unexpected.ts';
  }, TypeError);
  assert.deepEqual([...CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS], original);
});

test('snapshot capture copies source bytes and rejects mutation of its own bytes', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const original = captureRuntimeConsumerSnapshotFromWorkspace(
      workspaceRoot,
      'synthetic-consumer-head-5',
    );
    const bytesByPath = new Map(
      original.files.map((file) => [file.path, Uint8Array.from(file.bytes)]),
    );
    const mutableSource: CaptureRuntimeConsumerSource = {
      readFile(path) {
        return { kind: 'file', bytes: bytesByPath.get(path) };
      },
    };
    const captured = captureRuntimeConsumerSnapshot(
      mutableSource,
      'synthetic-consumer-head-5',
    );
    const mutablePackageBytes = bytesByPath.get(
      CAPTURE_RUNTIME_CONSUMER_SOURCE_PATHS[0],
    );
    assert.ok(mutablePackageBytes);
    mutablePackageBytes[0] ^= 1;
    assert.equal(sha256(captured.files[0].bytes), original.files[0].sha256);

    (captured.files[0].bytes as Uint8Array)[0] ^= 1;
    assert.throws(
      () => readCaptureRuntimeConsumerSnapshot(captured),
      /bytes do not match/u,
    );
  });
});

test('the lock reader separates package and snapshot ownership', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const lockPath = join(workspaceRoot, 'pnpm-lock.yaml');
    const original = readFileSync(lockPath, 'utf8');
    writeFileSync(
      lockPath,
      mutateLockEntry(
        mutateLockEntry(
          original,
          'packages',
          '@gx-capture/capture-runtime-client',
          CAPTURE_RUNTIME_VERSION,
          'duplicate',
        ),
        'snapshots',
        '@gx-capture/capture-runtime-client',
        CAPTURE_RUNTIME_VERSION,
        'remove',
      ),
    );

    const input = readCaptureRuntimeConsumerInventory(
      workspaceRoot,
      contractSource(),
    );
    assert.ok(
      input.sourceErrors?.some((error) =>
        error.includes('packages section; found 2'),
      ),
    );
    assert.ok(
      input.sourceErrors?.some((error) =>
        error.includes('snapshots section; found 0'),
      ),
    );
    assert.equal(
      inspectCaptureRuntimeConsumerInventory(input).status,
      'blocked',
    );
  });

  withInventoryWorkspace((workspaceRoot) => {
    const lockPath = join(workspaceRoot, 'pnpm-lock.yaml');
    const original = readFileSync(lockPath, 'utf8');
    writeFileSync(
      lockPath,
      mutateLockEntry(
        mutateLockEntry(
          original,
          'packages',
          '@gx-capture/capture-runtime-client',
          CAPTURE_RUNTIME_VERSION,
          'remove',
        ),
        'snapshots',
        '@gx-capture/capture-runtime-client',
        CAPTURE_RUNTIME_VERSION,
        'duplicate',
      ),
    );

    const input = readCaptureRuntimeConsumerInventory(
      workspaceRoot,
      contractSource(),
    );
    assert.ok(
      input.sourceErrors?.some((error) =>
        error.includes('packages section; found 0'),
      ),
    );
    assert.ok(
      input.sourceErrors?.some((error) =>
        error.includes('snapshots section; found 2'),
      ),
    );
    assert.equal(
      inspectCaptureRuntimeConsumerInventory(input).status,
      'blocked',
    );
  });
});

test('the lock reader rejects duplicate sections and ignores unrelated blocks', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const lockPath = join(workspaceRoot, 'pnpm-lock.yaml');
    writeFileSync(
      lockPath,
      `${readFileSync(lockPath, 'utf8')}\npackages:\nsnapshots:\n`,
    );
    const input = readCaptureRuntimeConsumerInventory(
      workspaceRoot,
      contractSource(),
    );
    assert.ok(
      input.sourceErrors?.some((error) =>
        error.includes('packages section in the owning lock document; found 2'),
      ),
    );
    assert.ok(
      input.sourceErrors?.some((error) =>
        error.includes(
          'snapshots section in the owning lock document; found 2',
        ),
      ),
    );
  });

  withInventoryWorkspace((workspaceRoot) => {
    const lockPath = join(workspaceRoot, 'pnpm-lock.yaml');
    const lockWithoutPackage = mutateLockEntry(
      readFileSync(lockPath, 'utf8'),
      'packages',
      '@gx-capture/capture-runtime-client',
      CAPTURE_RUNTIME_VERSION,
      'remove',
    );
    writeFileSync(
      lockPath,
      `${lockWithoutPackage}\nforeign:\n  '@gx-capture/capture-runtime-client@${CAPTURE_RUNTIME_VERSION}': {}\n`,
    );
    const input = readCaptureRuntimeConsumerInventory(
      workspaceRoot,
      contractSource(),
    );
    assert.ok(
      input.sourceErrors?.some((error) =>
        error.includes(
          'must have exactly one declaration in the packages section; found 0',
        ),
      ),
    );
    assert.equal(
      inspectCaptureRuntimeConsumerInventory(input).status,
      'blocked',
    );
  });
});

test('consumer checks require exact Cargo pins in published and candidate modes', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const cargo = join(
      workspaceRoot,
      'apps/cert-prep-desktop/src-tauri/Cargo.toml',
    );
    const original = readFileSync(cargo, 'utf8');
    const setRequirement = (requirement: string) =>
      writeFileSync(
        cargo,
        original.replace(
          /^capture-sidecar-launcher[^\r\n]*/mu,
          `capture-sidecar-launcher = "${requirement}"`,
        ),
      );
    setRequirement(`=${CAPTURE_RUNTIME_VERSION}`);
    assert.doesNotThrow(() =>
      assertCaptureRuntimeConsumerVersions(workspaceRoot),
    );
    const exact = readCaptureRuntimeConsumerInventory(
      workspaceRoot,
      contractSource(),
    );
    assert.equal(
      exact.entries.find((entry) => entry.key === 'cert.desktop.cargoToml')
        ?.value,
      CAPTURE_RUNTIME_VERSION,
    );
    assert.equal(inspectCaptureRuntimeConsumerInventory(exact).status, 'ready');

    for (const requirement of [
      CAPTURE_RUNTIME_VERSION,
      `^${CAPTURE_RUNTIME_VERSION}`,
      `~${CAPTURE_RUNTIME_VERSION}`,
      `>=${CAPTURE_RUNTIME_VERSION}`,
      `=${CAPTURE_RUNTIME_VERSION}, <1.0.0`,
      '*',
    ]) {
      setRequirement(requirement);
      assert.throws(
        () => assertCaptureRuntimeConsumerVersions(workspaceRoot),
        /Cargo\.toml/,
      );
      const report = inspectCaptureRuntimeConsumerInventory(
        readCaptureRuntimeConsumerInventory(workspaceRoot, contractSource()),
      );
      assert.equal(report.status, 'blocked', requirement);
      assert.ok(report.errors.some((error) => error.includes('Cargo.toml')));
      const previous = process.env.CAPTURE_CANDIDATE_INSTALL;
      process.env.CAPTURE_CANDIDATE_INSTALL = '1';
      try {
        assert.throws(
          () =>
            assertCaptureRuntimeConsumerVersions(workspaceRoot, {
              contractSource: contractSource(),
            }),
          /Cargo\.toml/,
        );
      } finally {
        if (previous === undefined)
          delete process.env.CAPTURE_CANDIDATE_INSTALL;
        else process.env.CAPTURE_CANDIDATE_INSTALL = previous;
      }
    }
  });
});

test('the reader rejects duplicate or mixed package and lock source owners', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const lockPath = join(workspaceRoot, 'pnpm-lock.yaml');
    writeFileSync(
      lockPath,
      `${readFileSync(lockPath, 'utf8')}\n  '@gx-capture/capture-runtime-client@${CAPTURE_RUNTIME_VERSION}':\n    resolution: {}\n`,
    );
    assert.doesNotThrow(() =>
      assertCaptureRuntimeConsumerVersions(workspaceRoot),
    );
    const input = readCaptureRuntimeConsumerInventory(
      workspaceRoot,
      contractSource(),
    );
    const report = inspectCaptureRuntimeConsumerInventory(input);
    assert.equal(report.status, 'blocked');
    assert.ok(
      report.errors.some((error) =>
        error.includes(
          'pnpm-lock.yaml:@gx-capture/capture-runtime-client must have exactly one declaration in the snapshots section; found 2',
        ),
      ),
    );
  });

  withInventoryWorkspace((workspaceRoot) => {
    const uvPath = join(workspaceRoot, 'apps/cert-prep-backend/uv.lock');
    writeFileSync(
      uvPath,
      `${readFileSync(uvPath, 'utf8')}\n[[package]]\nname = "capture-runtime-client"\nversion = "${CAPTURE_RUNTIME_VERSION}"\n`,
    );
    assert.doesNotThrow(() =>
      assertCaptureRuntimeConsumerVersions(workspaceRoot),
    );
    const report = inspectCaptureRuntimeConsumerInventory(
      readCaptureRuntimeConsumerInventory(workspaceRoot, contractSource()),
    );
    assert.equal(report.status, 'blocked');
    assert.ok(
      report.errors.some((error) =>
        error.includes(
          'uv.lock must contain exactly one capture-runtime-client package block',
        ),
      ),
    );
  });

  withInventoryWorkspace((workspaceRoot) => {
    const cargoPath = join(
      workspaceRoot,
      'apps/cert-prep-desktop/src-tauri/Cargo.lock',
    );
    writeFileSync(
      cargoPath,
      `${readFileSync(cargoPath, 'utf8')}\n[[package]]\nname = "capture-sidecar-launcher"\nversion = "${CAPTURE_RUNTIME_VERSION}"\n`,
    );
    assert.doesNotThrow(() =>
      assertCaptureRuntimeConsumerVersions(workspaceRoot),
    );
    const report = inspectCaptureRuntimeConsumerInventory(
      readCaptureRuntimeConsumerInventory(workspaceRoot, contractSource()),
    );
    assert.equal(report.status, 'blocked');
    assert.ok(
      report.errors.some((error) =>
        error.includes(
          'Cargo.lock must contain exactly one capture-sidecar-launcher package block',
        ),
      ),
    );
  });
});

test('the reader validates generated identity and backend launch forwarding from workspace source', () => {
  withInventoryWorkspace((workspaceRoot) => {
    const generatedPath = join(
      workspaceRoot,
      'libs/cert-prep-api/src/lib/cert-prep-api.generated.ts',
    );
    const generated = readFileSync(generatedPath, 'utf8');
    writeFileSync(
      generatedPath,
      generated.replace(
        /(OcrComputePreflight:\s*\{[\s\S]*?"apiVersion"\??:\s*)"2\.0"/u,
        '$1"9.0"',
      ),
    );
    assert.doesNotThrow(() =>
      assertCaptureRuntimeConsumerVersions(workspaceRoot),
    );
    const report = inspectCaptureRuntimeConsumerInventory(
      readCaptureRuntimeConsumerInventory(workspaceRoot, contractSource()),
    );
    assert.equal(report.status, 'blocked');
    assert.ok(
      report.errors.some((error) =>
        error.includes('generated.ts:OcrComputePreflight is stale or mixed'),
      ),
    );
  });

  withInventoryWorkspace((workspaceRoot) => {
    const constantsPath = join(
      workspaceRoot,
      'apps/cert-prep-desktop/src-tauri/src/constants.rs',
    );
    const constants = readFileSync(constantsPath, 'utf8');
    writeFileSync(
      constantsPath,
      constants.replace(
        'CAPTURE_RUNTIME_API_VERSION: &str = "2.0"',
        'CAPTURE_RUNTIME_API_VERSION: &str = "9.0"',
      ),
    );
    assert.doesNotThrow(() =>
      assertCaptureRuntimeConsumerVersions(workspaceRoot),
    );
    const report = inspectCaptureRuntimeConsumerInventory(
      readCaptureRuntimeConsumerInventory(workspaceRoot, contractSource()),
    );
    assert.equal(report.status, 'blocked');
    assert.ok(
      report.errors.some((error) =>
        error.includes(
          'constants.rs:CAPTURE_RUNTIME_API_VERSION is stale or mixed',
        ),
      ),
    );
  });

  withInventoryWorkspace((workspaceRoot) => {
    const launchPath = join(
      workspaceRoot,
      'apps/cert-prep-desktop/src-tauri/src/backend_process.rs',
    );
    const launch = readFileSync(launchPath, 'utf8');
    writeFileSync(
      launchPath,
      launch.replace(
        'capture_runtime.api_version.clone()',
        'capture_runtime.runtime_version.clone()',
      ),
    );
    assert.doesNotThrow(() =>
      assertCaptureRuntimeConsumerVersions(workspaceRoot),
    );
    const report = inspectCaptureRuntimeConsumerInventory(
      readCaptureRuntimeConsumerInventory(workspaceRoot, contractSource()),
    );
    assert.equal(report.status, 'blocked');
    assert.ok(
      report.errors.some((error) =>
        error.includes('missing inventory owner cert.desktop.backendLaunchEnv'),
      ),
    );
  });
});

test('candidate mode fails closed when its producer identity source is missing', () => {
  const previous = process.env.CAPTURE_CANDIDATE_INSTALL;
  process.env.CAPTURE_CANDIDATE_INSTALL = '1';
  try {
    assert.throws(
      () => assertCaptureRuntimeConsumerVersions(),
      /requires a producer contract identity source/u,
    );
  } finally {
    if (previous === undefined) delete process.env.CAPTURE_CANDIDATE_INSTALL;
    else process.env.CAPTURE_CANDIDATE_INSTALL = previous;
  }
});
