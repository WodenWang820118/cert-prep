/**
 * The pinned Capture document schema: its SHA-256 in packaging and in the
 * desktop host, and the test copy of the published schema file.
 *
 * All of them follow the adopted Capture release. The Capture bump writes them
 * from that release's verified content (`capture-bump.mts update-schema-pins`),
 * so a schema change shows in the bump branch's diff, and
 * `version-owner.mts check` compares them with the schema digest in the
 * installed SDK's contract set. The checks that compare the pin with a running
 * runtime stay where they are.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { writeFilesWithRollback } from './workspace-file-writes.mts';

/** The schema asset of a Capture Runtime release. */
export const CAPTURE_DOCUMENT_SCHEMA_ASSET = 'capture-document-v2.schema.json';
/** The schema's artifact path in the release's candidate manifest. */
export const CAPTURE_DOCUMENT_SCHEMA_ARTIFACT = `runtime/${CAPTURE_DOCUMENT_SCHEMA_ASSET}`;

type DigestPin = { readonly path: string; readonly pattern: RegExp };

/** Every literal copy of the schema digest; each pattern matches once. */
export const CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS: readonly DigestPin[] = [
  {
    path: 'apps/cert-prep-desktop/scripts/package-qa/constants.mts',
    pattern:
      /(export const CAPTURE_DOCUMENT_SCHEMA_SHA256 =\s*')([^'\r\n]*)(')/gu,
  },
  {
    path: 'apps/cert-prep-desktop/src-tauri/src/constants.rs',
    pattern:
      /(pub\(crate\) const CAPTURE_DOCUMENT_SCHEMA_SHA256: &str =\s*")([^"\r\n]*)(")/gu,
  },
];

/**
 * The published schema bytes the tests read, kept exactly as released:
 * `.gitattributes` turns off line-ending conversion for it.
 */
export const CAPTURE_DOCUMENT_SCHEMA_TEST_COPY =
  'apps/cert-prep-desktop/test-fixtures/capture-document-v2.schema.json';

export type SchemaPinChange = {
  readonly path: string;
  readonly before: string;
  readonly after: string;
};

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function onlyMatch(text: string, pin: DigestPin): RegExpExecArray {
  const matches = [...text.matchAll(pin.pattern)];
  if (matches.length !== 1)
    throw new Error(
      `${pin.path}: CAPTURE_DOCUMENT_SCHEMA_SHA256 needs one pinned digest; found ${matches.length}.`,
    );
  return matches[0] as RegExpExecArray;
}

/** Each pinned digest and the digest of the test copy, as checked out. */
export function readCaptureDocumentSchemaPins(
  root: string,
): readonly { readonly path: string; readonly sha256: string }[] {
  return [
    ...CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS.map((pin) => ({
      path: pin.path,
      sha256: onlyMatch(readFileSync(join(root, pin.path), 'utf8'), pin)[2],
    })),
    {
      path: CAPTURE_DOCUMENT_SCHEMA_TEST_COPY,
      sha256: sha256(
        readFileSync(join(root, CAPTURE_DOCUMENT_SCHEMA_TEST_COPY)),
      ),
    },
  ];
}

/** The edits that pin `schema`; none when every pin and the copy already match. */
export function planCaptureDocumentSchemaPins(
  root: string,
  schema: Uint8Array,
): readonly SchemaPinChange[] {
  const digest = sha256(schema);
  const text = Buffer.from(schema).toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(schema))
    throw new Error('The Capture document schema is not UTF-8 text.');
  const changes: SchemaPinChange[] = [];
  for (const pin of CAPTURE_DOCUMENT_SCHEMA_DIGEST_PINS) {
    const before = readFileSync(join(root, pin.path), 'utf8');
    if (onlyMatch(before, pin)[2] === digest) continue;
    const after = before.replace(
      pin.pattern,
      (_whole, prefix: string, _old: string, suffix: string) =>
        `${prefix}${digest}${suffix}`,
    );
    changes.push({ path: pin.path, before, after });
  }
  const copy = readFileSync(join(root, CAPTURE_DOCUMENT_SCHEMA_TEST_COPY));
  if (!copy.equals(schema))
    changes.push({
      path: CAPTURE_DOCUMENT_SCHEMA_TEST_COPY,
      before: copy.toString('utf8'),
      after: text,
    });
  return changes;
}

/**
 * Writes a plan from `planCaptureDocumentSchemaPins`. A file changed since
 * planning fails before any write; a failed write restores the files written
 * before it.
 */
export function applyCaptureDocumentSchemaPins(
  root: string,
  schema: Uint8Array,
  plan: readonly SchemaPinChange[],
  write: (path: string, content: string) => void = writeFileSync,
): readonly string[] {
  if (
    JSON.stringify(planCaptureDocumentSchemaPins(root, schema)) !==
    JSON.stringify(plan)
  )
    throw new Error(
      'Capture document schema pins changed after planning; nothing was written.',
    );
  writeFilesWithRollback(root, plan, write);
  return plan.map((change) => change.path);
}

/**
 * Fails, naming each stale location, when a pin or the test copy is not the
 * schema whose digest is `expected`. `source` says where `expected` came from.
 */
export function assertCaptureDocumentSchemaPins(
  root: string,
  expected: string,
  source: string,
): void {
  const stale = readCaptureDocumentSchemaPins(root).filter(
    (pin) => pin.sha256 !== expected,
  );
  if (stale.length)
    throw new Error(
      `Capture document schema pins do not match ${source} (${expected}): ${stale
        .map((pin) => `${pin.path} has ${pin.sha256}`)
        .join(
          '; ',
        )}. The Capture bump writes them with \`node tools/capture-bump.mts update-schema-pins\`.`,
    );
}

/** The CaptureDocument schema digest recorded in a Capture contract set. */
export function contractSetCaptureDocumentSchemaSha256(
  contractSet: Uint8Array,
): string {
  const parsed = JSON.parse(Buffer.from(contractSet).toString('utf8')) as {
    schemas?: unknown;
  };
  const documents = Array.isArray(parsed.schemas)
    ? parsed.schemas.filter(
        (schema): schema is { schemaSha256?: unknown } =>
          typeof schema === 'object' &&
          schema !== null &&
          (schema as { name?: unknown }).name === 'CaptureDocument',
      )
    : [];
  const digest = documents.length === 1 ? documents[0].schemaSha256 : '';
  if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/u.test(digest))
    throw new Error(
      'The Capture contract set has no single CaptureDocument schema digest.',
    );
  return digest;
}
