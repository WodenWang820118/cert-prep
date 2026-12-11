import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
  type Command,
  type CommandResult,
  main,
  parseSchemaPinArguments,
  readReleasedCaptureDocumentSchema,
  type SchemaReleaseSource,
  updateSchemaPins,
} from './capture-bump.mts';
import {
  applyCaptureDocumentSchemaPins,
  assertCaptureDocumentSchemaPins,
  CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS,
  CAPTURE_DOCUMENT_SCHEMA_TEST_COPY,
  contractSetCaptureDocumentSchemaSha256,
  planCaptureDocumentSchemaPins,
  readCaptureDocumentSchemaPins,
  sha256,
} from './capture-document-schema-pins.mts';

const PATHS = [
  ...CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS.map((pin) => pin.path),
  CAPTURE_DOCUMENT_SCHEMA_TEST_COPY,
];
/** An invented adopted version, written into each fixture's adoption pin. */
const VERSION = '91.2.3';
/** A schema of an invented release, with the CRLF line endings Capture publishes. */
const CHANGED_SCHEMA = Buffer.from(
  '{\r\n  "$id": "https://example.invalid/capture-document-v2.schema.json",\r\n  "title": "Invented later schema",\r\n  "type": "object"\r\n}\r\n',
);

/** A workspace copy holding the pinned files and an adoption pin for VERSION. */
function fixture(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'cert-schema-pins-'));
  try {
    for (const path of PATHS) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      cpSync(join(process.cwd(), path), join(root, path));
    }
    mkdirSync(join(root, 'tools'), { recursive: true });
    writeFileSync(
      join(root, 'tools/capture-runtime-version.json'),
      `{\n  "runtimeVersion": "${VERSION}"\n}\n`,
    );
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const contents = (root: string) =>
  PATHS.map((path) => readFileSync(join(root, path)));

const json = (value: unknown) => Buffer.from(JSON.stringify(value));

type FakeRelease = {
  readonly version?: string;
  readonly attested?: boolean;
  readonly recordedSha256?: string;
};

/**
 * A fake gh for one release. `gh release download` writes the assets the
 * patterns ask for: the Route A manifest, the stable release manifest, the
 * candidate manifest it records, and the schema. Attestation passes unless
 * `attested` is false.
 */
function releaseRunner(schema: Buffer, release: FakeRelease = {}) {
  const candidate = json({
    releaseVersion: release.version ?? VERSION,
    candidateId: 'c'.repeat(64),
    artifacts: [
      {
        path: 'runtime/capture-document-v2.schema.json',
        bytes: schema.byteLength,
        sha256: release.recordedSha256 ?? sha256(schema),
      },
    ],
  });
  const full = json({
    releaseVersion: release.version ?? VERSION,
    candidateId: 'c'.repeat(64),
    components: { candidateManifestSha256: sha256(candidate) },
  });
  const assets: Record<string, Buffer> = {
    'capture-runtime-candidate-manifest.json': candidate,
    'capture-release-manifest-v*.json': full,
    'candidate-manifest.json': candidate,
    'capture-document-v2.schema.json': schema,
  };
  const calls: Command[] = [];
  const runner = (command: Command): CommandResult => {
    calls.push(command);
    if (command.args[0] === 'release' && command.args[1] === 'download') {
      const directory = command.args[command.args.indexOf('--dir') + 1];
      command.args.forEach((arg, index) => {
        if (command.args[index - 1] !== '--pattern') return;
        writeFileSync(join(directory, arg.replace('*', '2')), assets[arg]);
      });
    }
    const refused =
      command.args[0] === 'attestation' && release.attested === false;
    return { status: refused ? 1 : 0, stdout: '', stderr: '' };
  };
  return {
    runner,
    calls,
    routeA: { mode: 'route-a', manifestSha256: sha256(candidate) } as const,
    stable: { mode: 'stable', manifestSha256: sha256(full) } as const,
  };
}

function downloadDirectory(calls: readonly Command[]): string {
  const download = calls.find((call) => call.args[1] === 'download');
  return download?.args[download.args.indexOf('--dir') + 1] ?? '';
}

test('the checked-in pins and test schema copy are one schema', () => {
  const pins = readCaptureDocumentSchemaPins(process.cwd());
  assert.equal(pins.length, PATHS.length);
  assert.equal(new Set(pins.map((pin) => pin.sha256)).size, 1);
});

test('a bump whose schema did not change writes nothing', () =>
  fixture((root) => {
    const before = contents(root);
    const schema = readFileSync(join(root, CAPTURE_DOCUMENT_SCHEMA_TEST_COPY));
    const release = releaseRunner(schema);
    const writes: string[] = [];
    const lines: string[] = [];
    assert.deepEqual(
      updateSchemaPins(
        release.runner,
        root,
        release.routeA,
        (line) => lines.push(line),
        (path) => writes.push(path),
      ),
      [],
    );
    assert.deepEqual(writes, []);
    assert.deepEqual(contents(root), before);
    assert.match(lines.join('\n'), /already pinned/u);
  }));

for (const mode of ['route-a', 'stable'] as const) {
  test(`a ${mode} bump whose schema changed updates every pin and the test copy`, () =>
    fixture((root) => {
      const oldDigest = readCaptureDocumentSchemaPins(root)[0].sha256;
      const release = releaseRunner(CHANGED_SCHEMA);
      const source = mode === 'stable' ? release.stable : release.routeA;
      const changed = updateSchemaPins(
        release.runner,
        root,
        source,
        () => undefined,
      );
      assert.deepEqual([...changed].sort(), [...PATHS].sort());
      assert.ok(
        readFileSync(join(root, CAPTURE_DOCUMENT_SCHEMA_TEST_COPY)).equals(
          CHANGED_SCHEMA,
        ),
      );
      for (const pin of CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS) {
        const text = readFileSync(join(root, pin.path), 'utf8');
        assert.ok(text.includes(sha256(CHANGED_SCHEMA)), pin.path);
        assert.ok(!text.includes(oldDigest), pin.path);
      }
      assertCaptureDocumentSchemaPins(root, sha256(CHANGED_SCHEMA), 'the fake');
      assert.deepEqual(planCaptureDocumentSchemaPins(root, CHANGED_SCHEMA), []);
      const download = release.calls.find(
        (call) => call.args[1] === 'download',
      );
      assert.deepEqual(download?.args.slice(0, 5), [
        'release',
        'download',
        `v${VERSION}`,
        '--repo',
        'gx-capture/capture-workbench',
      ]);
      assert.equal(existsSync(downloadDirectory(release.calls)), false);
    }));
}

test('the released schema is used only from the manifest the resolver verified', () => {
  const unattested = releaseRunner(CHANGED_SCHEMA, { attested: false });
  const otherDigest = releaseRunner(CHANGED_SCHEMA, {
    recordedSha256: 'c'.repeat(64),
  });
  const otherRelease = releaseRunner(CHANGED_SCHEMA, { version: '91.2.2' });
  const resolved = releaseRunner(CHANGED_SCHEMA);
  const read = (
    release: ReturnType<typeof releaseRunner>,
    source: SchemaReleaseSource,
  ) => readReleasedCaptureDocumentSchema(release.runner, VERSION, source);
  const cases: [string, () => unknown, RegExp][] = [
    ['unattested', () => read(unattested, unattested.routeA), /not attested/u],
    [
      'schema digest',
      () => read(otherDigest, otherDigest.routeA),
      /is not the schema its verified manifest records/u,
    ],
    [
      'other release',
      () => read(otherRelease, otherRelease.routeA),
      /does not describe 91.2.3/u,
    ],
    [
      'Route A digest',
      () => read(resolved, { mode: 'route-a', manifestSha256: 'd'.repeat(64) }),
      /is not the manifest the resolver verified/u,
    ],
    [
      'stable digest',
      () => read(resolved, { mode: 'stable', manifestSha256: 'd'.repeat(64) }),
      /No release manifest of 91.2.3 has the resolver-verified digest/u,
    ],
    [
      'stable without digest',
      () => read(resolved, { mode: 'stable' }),
      /Stable mode needs the resolver-verified --manifest-sha256/u,
    ],
  ];
  for (const [label, run, error] of cases) assert.throws(run, error, label);
  for (const release of [unattested, otherDigest, otherRelease, resolved])
    assert.equal(existsSync(downloadDirectory(release.calls)), false);
  // Run by hand, without the resolver's digest, Route A relies on the attestation.
  assert.ok(read(resolved, { mode: 'route-a' }).equals(CHANGED_SCHEMA));
});

test('update-schema-pins reads the adopted version and validates its arguments', () =>
  fixture((root) => {
    const release = releaseRunner(CHANGED_SCHEMA);
    main(
      [
        'update-schema-pins',
        '--mode',
        'stable',
        '--manifest-sha256',
        release.stable.manifestSha256,
      ],
      root,
      release.runner,
    );
    assert.ok(
      readFileSync(join(root, CAPTURE_DOCUMENT_SCHEMA_TEST_COPY)).equals(
        CHANGED_SCHEMA,
      ),
    );
    assert.deepEqual(parseSchemaPinArguments([]), {
      mode: 'route-a',
      manifestSha256: undefined,
    });
    for (const args of [
      ['--version', VERSION],
      ['--mode', 'latest'],
      ['--manifest-sha256', 'x'],
      ['--mode', 'stable', '--mode', 'stable'],
    ])
      assert.throws(() => parseSchemaPinArguments(args), args.join(' '));
  }));

test('a failed write restores the files written before it', () =>
  fixture((root) => {
    const before = contents(root);
    const plan = planCaptureDocumentSchemaPins(root, CHANGED_SCHEMA);
    assert.equal(plan.length, PATHS.length);
    let writes = 0;
    const failSecond = (path: string, content: string) => {
      writes += 1;
      if (writes === 2) throw new Error('disk full');
      writeFileSync(path, content);
    };
    assert.throws(
      () =>
        applyCaptureDocumentSchemaPins(root, CHANGED_SCHEMA, plan, failSecond),
      /disk full/u,
    );
    assert.deepEqual(contents(root), before);
  }));

test('a file changed after planning fails before any write', () =>
  fixture((root) => {
    const plan = planCaptureDocumentSchemaPins(root, CHANGED_SCHEMA);
    const [constants] = CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS;
    writeFileSync(
      join(root, constants.path),
      `${readFileSync(join(root, constants.path), 'utf8')}\n// edited\n`,
    );
    const before = contents(root);
    const writes: string[] = [];
    assert.throws(
      () =>
        applyCaptureDocumentSchemaPins(root, CHANGED_SCHEMA, plan, (path) =>
          writes.push(path),
        ),
      /changed after planning/u,
    );
    assert.deepEqual(writes, []);
    assert.deepEqual(contents(root), before);
  }));

test('the check finds a stale pin and a stale test copy and names them', () =>
  fixture((root) => {
    const [constants, rust] = CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS;
    const current = readCaptureDocumentSchemaPins(root)[0].sha256;
    assertCaptureDocumentSchemaPins(root, current, 'the fake');
    assert.throws(
      () => assertCaptureDocumentSchemaPins(root, 'd'.repeat(64), 'the fake'),
      (error: Error) =>
        PATHS.every((path) => error.message.includes(path)) &&
        error.message.includes('update-schema-pins'),
    );
    const rustPath = join(root, rust.path);
    const rustText = readFileSync(rustPath, 'utf8');
    writeFileSync(rustPath, rustText.replace(current, 'e'.repeat(64)));
    assert.throws(
      () => assertCaptureDocumentSchemaPins(root, current, 'the fake'),
      (error: Error) =>
        error.message.includes(rust.path) &&
        !error.message.includes(constants.path),
    );
    writeFileSync(rustPath, rustText);
    writeFileSync(
      join(root, CAPTURE_DOCUMENT_SCHEMA_TEST_COPY),
      CHANGED_SCHEMA,
    );
    assert.throws(
      () => assertCaptureDocumentSchemaPins(root, current, 'the fake'),
      new RegExp(
        `${CAPTURE_DOCUMENT_SCHEMA_TEST_COPY} has ${sha256(CHANGED_SCHEMA)}`,
        'u',
      ),
    );
  }));

test('a missing or duplicated pin fails before any write', () =>
  fixture((root) => {
    const [constants] = CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS;
    const path = join(root, constants.path);
    const text = readFileSync(path, 'utf8');
    const declaration =
      /export const CAPTURE_DOCUMENT_SCHEMA_SHA256 =\s*'[^']*';/u.exec(
        text,
      )?.[0] ?? '';
    assert.ok(declaration);
    writeFileSync(path, `${text}\n${declaration}\n`);
    const before = contents(root);
    assert.throws(
      () => planCaptureDocumentSchemaPins(root, CHANGED_SCHEMA),
      /needs one pinned digest; found 2/u,
    );
    assert.deepEqual(contents(root), before);
  }));

test("the schema digest is read from the contract set's CaptureDocument entry", () => {
  const digest = 'f'.repeat(64);
  const contractSet = (schemas: unknown) =>
    json({ contractSetVersion: '2', schemas });
  assert.equal(
    contractSetCaptureDocumentSchemaSha256(
      contractSet([
        { name: 'CaptureBlock', schemaSha256: 'a'.repeat(64) },
        { name: 'CaptureDocument', schemaSha256: digest },
      ]),
    ),
    digest,
  );
  for (const schemas of [
    [],
    [{ name: 'CaptureDocument' }],
    [
      { name: 'CaptureDocument', schemaSha256: digest },
      { name: 'CaptureDocument', schemaSha256: digest },
    ],
  ])
    assert.throws(
      () => contractSetCaptureDocumentSchemaSha256(contractSet(schemas)),
      /no single CaptureDocument schema digest/u,
    );
});
