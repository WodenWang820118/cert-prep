# Scoped version management

Capture adoption and the Cert product release are independent version domains.

- `tools/capture-runtime-version.json` owns the adopted Capture release. Existing TypeScript tooling imports its facade, Rust embeds it during compilation, and Python packaging/CI read the same source. Installed Python code uses the packaged SDK's constant; package and contract checks still compare actual artifacts with adoption intent.
- `apps/cert-prep-desktop/src-tauri/tauri.conf.json` owns Cert's product alpha release. QA reads it. Python packaging reads its own native pyproject mirror. Protocol/schema versions, document schema hashes and third-party dependencies have separate ownership.

Use the existing desktop Nx project, without manually replacing version text:

```powershell
pnpm nx run cert-prep-desktop:version-plan --args="--version 0.4.5"
pnpm nx run cert-prep-desktop:version-apply --args="--version 0.4.5"
node tools/capture-bump.mts update-schema-pins
# re-lock and install the Capture packages, regenerate libs/cert-prep-api (see below)
pnpm nx run cert-prep-desktop:version-check

pnpm nx run cert-prep-desktop:version-plan --args="--scope product --version 0.1.0-alpha.2"
pnpm nx run cert-prep-desktop:version-apply --args="--scope product --version 0.1.0-alpha.2"
pnpm nx run cert-prep-desktop:version-check --scope product
```

`plan` and `check` never write. `apply` validates every declared field before writing any file and rejects missing/duplicate owners, invalid versions, escaped workspace paths and a source changed since planning. It edits only the shared owner and named native declaration fields. An unchanged version is a no-op. The tool does not search/replace the repository.

An apply result is **source-prepared**, not a synchronized release. Resolve npm, Python and Cargo lockfiles using their package managers and the exact published/candidate artifacts. Run `cert-prep-backend:generate-openapi-client` with the adopted Python SDK. No lock checksum, generated contract, source hash or historical evidence is rewritten by the updater. `version-check` verifies declarations, installed npm versions and contract bytes/digests through the existing strict consumer inventory; candidate identity gates and installed acceptance remain separate. Product check reuses `assertWorkspaceVersions` and explicitly retains package-manager lock/release verification as pending.

The Capture document schema is pinned in `apps/cert-prep-desktop/scripts/package-qa/constants.mts` and `apps/cert-prep-desktop/src-tauri/src/constants.rs` (`CAPTURE_DOCUMENT_SCHEMA_SHA256`), and the tests read the published schema bytes from `apps/cert-prep-desktop/test-fixtures/capture-document-v2.schema.json`. The test copy is stored byte for byte as released (`.gitattributes` turns off line-ending conversion for it). `node tools/capture-bump.mts update-schema-pins` writes all three for the version in `tools/capture-runtime-version.json`, so run it after `version-apply` (`apply` lists it among its pending steps). It downloads the release's candidate manifest and published schema file and accepts the schema only when its SHA-256 and byte count are the ones the manifest records. Run by hand, it uses the attested runtime candidate manifest (Route A). The Capture bump passes the resolver's `--mode` and `--manifest-sha256`: in Route A the attested manifest must have that digest; in stable mode the step takes the full release manifest with that digest and the candidate manifest it records by digest. An unchanged schema writes nothing. The files are re-checked before writing, and a failed write restores those written before it. A schema change shows in the bump branch's diff. `version-check` fails when a pin or the test schema is not the schema whose digest the installed SDK's contract set records (`tools/capture-document-schema-pins.mts`). The desktop host and packaging still compare the pin with the runtime's manifest and schema file.

`cert-prep-desktop:version-management-test` rehearses an alternate version in an isolated temporary workspace and tests scope, no-op, read-only checks, duplicate owners, stale plans, rejection of a wrong installed SDK and stale schema pins. These tests also run in `capture-runtime-consumer-test`, with `tools/capture-document-schema-pins.test.mts` for the schema update from a faked release. `version-check` runs in `pnpm ci:local` (`desktop-version-check`) whenever `cert-prep-desktop`, which holds the pins and the test copy, is affected.

The checked-in versions are the ones in the two owners above. Existing schemas and lockfiles are unchanged by this reference refactor.
