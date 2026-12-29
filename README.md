# Cert Prep

Cert Prep is a local-first certification study application for Windows. It
turns source material into editable study content and practice sessions while
keeping application data and local processing under the user's control.

The main user journey is:

1. Create or select a study project.
2. Import PDFs, images, or recordings.
3. Review the captured text and source evidence.
4. Edit multiple-choice questions on the **Sources** page (`/sources`).
5. Practise all questions, one source or the mistakes alone (`/practice`).
6. Review the mistakes that are due today (`/mistakes`).

## Architecture

The repository is an Nx workspace containing the Angular application, Python
backend, Windows desktop host, shared contracts, and test tooling.

```text
Angular UI
    |  authenticated Cert Prep API
    v
FastAPI backend  ---->  SQLite and local source files
    |\
    | +------------->  Capture Runtime sidecar for source extraction
    +--------------->  Ollama for optional local language-model features

Tauri desktop host owns the backend and sidecar lifecycle and packages them
with the Angular UI.
```

The backend owns persistence and file I/O. The Angular application does not
read SQLite or the local filesystem directly. Capture Runtime owns extraction
and its wire protocol; Cert Prep owns the authenticated host proxy, review
workflow, Capture result mapping, and study features. Ollama is optional enrichment,
not a prerequisite for manual review or deterministic tests.

## Repository map

| Path | Responsibility |
| --- | --- |
| [`apps/cert-prep`](apps/cert-prep) | Angular standalone-component UI, workbench screens, signal stores, API services, and runtime status views. |
| [`apps/cert-prep-backend`](apps/cert-prep-backend) | FastAPI sidecar, SQLite persistence, study material import, question generation, practice, wrong-answer review, and runtime integration. |
| [`apps/cert-prep-desktop`](apps/cert-prep-desktop) | Tauri 2 Windows host, backend process management, sidecar installation/verification, packaging, and desktop smoke/QA scripts. |
| [`apps/cert-prep-e2e`](apps/cert-prep-e2e) | Playwright browser tests of the UI against a route-mocked API. |
| [`libs/cert-prep-api`](libs/cert-prep-api) | Generated TypeScript client and typed request helpers derived from the backend OpenAPI contract. |
| [`libs/ui`](libs/ui) | spartan-ng helm components (badge, button, dialog, input, progress) copied into the workspace as the app's own code. |
| [`packages/cert-prep-contracts`](packages/cert-prep-contracts) | Shared Python value types and provider protocols. |
| [`packages/cert-prep-ollama`](packages/cert-prep-ollama) | Ollama discovery, lifecycle, GPU device selection, model, profile, and installer utilities shared by the backend and related packages. |
| [`tools`](tools) | OpenAPI generation helpers, Capture Runtime consumer tooling, packaging checks, and release tooling. |
| [`docs/domain`](docs/domain) | The backend bounded contexts: model, rules, use cases and diagrams (Traditional Chinese). |
| [`.agents/SPECS`](.agents/SPECS) | Durable product and architecture specifications. Open work without a GitHub issue is in `.agents/TODOS`; the DDD plan is in `.agents/PLANS/ddd-refactor`. |

## Development prerequisites

The workspace uses:

- Windows for the Tauri desktop and packaged sidecar workflows.
- Node.js in the version that [`.node-version`](.node-version) names, for the Nx/Angular workspace.
- pnpm. Node.js no longer ships Corepack, so install pnpm once with
  `npm install --global pnpm@12` or another way from
  [pnpm.io/installation](https://pnpm.io/installation). In this repository it
  downloads and runs the version that `package.json#packageManager` names.
- Python 3.14 with `uv` for the backend and Python packages.
- Stable Rust with the MSVC Windows toolchain for Tauri.

Install JavaScript dependencies from the repository root:

```bash
pnpm install
```

The workspace consumes private `@gx-capture` packages from GitHub Packages.
For local installs, use [`.npmrc.example`](.npmrc.example) as a user-level npm
configuration and provide `GITHUB_PACKAGES_TOKEN`; keep credentials outside the
repository.

The backend declares the local Python packages as editable sources. Sync its
environment when working on Python code:

```bash
uv sync --project apps/cert-prep-backend
```

## Run locally

Run the browser UI and backend independently when working on web/API features:

```bash
pnpm nx run cert-prep:serve
pnpm nx run cert-prep-backend:serve
```

Run the desktop application when testing Tauri integration, process ownership,
runtime setup, or packaged behavior:

```bash
pnpm nx run cert-prep-desktop:dev
```

Live local-model features use Ollama. The application can still be developed
and tested with deterministic fake providers when Ollama is unavailable.

## Verification

A commit runs the staged-file pre-commit hook (ESLint and Ruff, only where
the CI lint targets already run them; see [`AGENTS.md`](AGENTS.md)). Before a pull request, run
`pnpm ci:local` and paste its summary into the description. Pull requests do
not run GitHub CI. `.github/workflows/ci.yml` runs weekly and on dispatch.
`release-alpha.yml` reruns those checks on the release source.

Nx is the task entry point for this workspace. Use the target defined by each
project rather than invoking the underlying test runner directly.

### Application and backend

```bash
pnpm nx run cert-prep:lint
pnpm nx run cert-prep:test
pnpm nx run cert-prep:build
pnpm nx run cert-prep-backend:lint
pnpm nx run cert-prep-backend:test
pnpm nx run cert-prep-api:lint
pnpm nx run cert-prep-api:vite:test
```

### Shared packages and browser flows

```bash
pnpm nx run cert-prep-contracts:lint
pnpm nx run cert-prep-contracts:test
pnpm nx run cert-prep-ollama:lint
pnpm nx run cert-prep-ollama:test
pnpm nx run cert-prep-e2e:e2e
```

The browser suite answers every API call from a route mock. Full-page
screenshots of that journey are `cert-prep-e2e:screenshots-mocked-journey`
(manual; not part of `e2e-mocked-api`, `pnpm ci:local`, or `ci.yml`) and are
written under `output/playwright/cert-prep/e2e-route-mocked-cycle`. Real
OCR on the packaged app is `cert-prep-desktop:acceptance-real`.
The dev-server real-engine journey is `cert-prep-e2e:smoke-real-engines-dev-server` (manual; not part of `pnpm ci:local`).
Text recognition times and memory on one device are measured with
`cert-prep-e2e:benchmark-real-text-recognition --root=<short directory> --expect=dedicated|integrated|cpu`
(manual, headless; see `.agents/SPECS/real-engines-dev-server-journey.md`).
A first use with files of known content, compared question by question with what is stored and shown, is
`cert-prep-e2e:compare-first-use --args="--root=<short directory>"` (manual, headless; see
`.agents/SPECS/first-use-comparison.md`).

### Desktop and packaging

```bash
pnpm nx run cert-prep-desktop:lint
pnpm nx run cert-prep-desktop:typecheck-scripts
pnpm nx run cert-prep-desktop:cargo-test
pnpm nx run cert-prep-desktop:package-qa-test
pnpm nx run cert-prep-desktop:release-tool-test
```

Build the Tauri application with the desktop project targets:

```bash
pnpm nx run cert-prep-desktop:build
pnpm nx run cert-prep-desktop:build-windows-x64
```

## Contracts and generated code

The backend REST/OpenAPI document is the contract between Python and Angular.
Cert identifies imported PDFs, images, and recordings through the `/sources`
resource and its `source_id` references. A capture review operation carries the
same source identifier as `sourceId`.
After changing backend routes or response models, regenerate the TypeScript
client and run its checks:

```bash
pnpm nx run cert-prep-backend:generate-openapi-client
pnpm nx run cert-prep-api:lint
pnpm nx run cert-prep-api:vite:test
```

The generated client is written to
[`libs/cert-prep-api/src/lib/cert-prep-api.generated.ts`](libs/cert-prep-api/src/lib/cert-prep-api.generated.ts).
Capture Runtime integration uses the pinned typed client and its authenticated
host boundary; Cert Prep should not duplicate the sidecar wire protocol in
Angular or in backend adapters.

## Data and privacy

The backend stores projects, source metadata, parsed chunks, questions,
practice sessions, and wrong-answer history in SQLite. Original source files
are retained under the application data directory and can be redirected with
`CERT_PREP_DATA_DIR`.

See [`PRIVACY.md`](PRIVACY.md) for data-handling details. License and
redistribution information is in [`LICENSE`](LICENSE) and
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md); release-specific workflow
documentation is kept with the tooling in [`tools/release`](tools/release).

## Nx workspace commands

Use these commands to inspect the workspace before selecting a target:

```bash
pnpm nx show projects --json
pnpm nx show project cert-prep --json
pnpm nx graph
pnpm nx affected --targets=lint,test,build
```

The root [`AGENTS.md`](AGENTS.md) contains workspace operating rules. Product
and architecture decisions belong in the specifications under
[`.agents/SPECS`](.agents/SPECS) and the context pages under
[`docs/domain`](docs/domain), while this README remains a stable guide to
what the repository contains and how its main surfaces fit together.
