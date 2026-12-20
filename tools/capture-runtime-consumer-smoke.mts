import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

import {
  CAPTURE_RUNTIME_RELEASE_BASE_URL_ENV,
  CAPTURE_RUNTIME_RELEASE_DIRECTORY_ENV,
  CAPTURE_RUNTIME_ROOT_ENV,
  CAPTURE_RUNTIME_FILE,
  CAPTURE_RUNTIME_VERSION,
  DEFAULT_CAPTURE_RUNTIME_RELEASE_BASE_URL,
  installCaptureRuntime,
  verifyCaptureRuntimeReleaseDirectory,
} from './install-capture-runtime.mts';
import { CAPTURE_RUNTIME_RELEASE_BASE_URL } from './capture-runtime-version.mts';

const PUBLISHED_RELEASE_BASE_URL = CAPTURE_RUNTIME_RELEASE_BASE_URL;
// The runtime also lists its optional units; Cert Prep installs none of them
// (speech-recognition-high-accuracy, speaker-diarization, vertical-japanese-reader).
const EXPECTED_REQUIREMENT_IDS = Object.freeze([
  'text-recognition',
  'speech-recognition',
  'speech-recognition-high-accuracy',
  'speaker-diarization',
  'vertical-japanese-reader',
]);
const FORBIDDEN_RELEASE_OVERRIDES = Object.freeze([
  'CAPTURE_WORKBENCH_ROOT',
  CAPTURE_RUNTIME_RELEASE_BASE_URL_ENV,
  CAPTURE_RUNTIME_ROOT_ENV,
]);

function localReleaseDirectory(): string | undefined {
  const value = process.env[CAPTURE_RUNTIME_RELEASE_DIRECTORY_ENV]?.trim();
  return value || undefined;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolvePromise) =>
    setTimeout(resolvePromise, milliseconds),
  );
}

async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolvePromise());
  });
  const address = server.address();
  const port =
    typeof address === 'object' && address !== null ? address.port : undefined;
  await new Promise<void>((resolvePromise) =>
    server.close(() => resolvePromise()),
  );
  if (!port) throw new Error('Could not reserve a loopback port.');
  return port;
}

function assertPublishedReleaseInputs(): void {
  const present = FORBIDDEN_RELEASE_OVERRIDES.filter((name) =>
    Object.hasOwn(process.env, name),
  );
  if (present.length > 0) {
    throw new Error(
      `Published-byte smoke refuses release overrides: ${present.join(', ')}.`,
    );
  }
  if (DEFAULT_CAPTURE_RUNTIME_RELEASE_BASE_URL !== PUBLISHED_RELEASE_BASE_URL) {
    throw new Error(
      `Capture Runtime default URL drifted from ${PUBLISHED_RELEASE_BASE_URL}.`,
    );
  }
}

function listeningProcessIds(port: number): number[] {
  if (process.platform !== 'win32') return [];
  const result = spawnSync('netstat', ['-ano', '-p', 'tcp'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.status !== 0) return [];
  const ids = new Set<number>();
  for (const line of result.stdout.split(/\r?\n/u)) {
    const fields = line.trim().split(/\s+/u);
    if (fields[0] !== 'TCP' || fields[3] !== 'LISTENING') continue;
    if (!fields[1]?.endsWith(`:${port}`)) continue;
    const pid = Number(fields[4]);
    if (Number.isInteger(pid) && pid > 0) ids.add(pid);
  }
  return [...ids];
}

function killProcessTree(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 10_000,
    });
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // The process already exited.
    }
  }
}

function isPortAcceptingConnections(
  port: number,
  timeoutMilliseconds = 250,
): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const finish = (accepting: boolean): void => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolvePromise(accepting);
    };
    socket.setTimeout(timeoutMilliseconds);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.on('error', () => finish(false));
  });
}

// The published runtime is a PyInstaller one-file build: the spawned process is
// a bootloader whose child owns the HTTP listener. Killing the bootloader first
// orphans that child (taskkill /T cannot walk a tree whose root has exited), and
// the orphan keeps the inherited stderr pipe open, so node never exits. Kill the
// tree while the bootloader is alive. netstat does not list the listener on
// every machine (seen on Windows 11, 2026-11-09), so probe the port instead.
async function stopRuntime(child: ChildProcess, port: number): Promise<void> {
  try {
    if (process.platform === 'win32' && child.pid) {
      killProcessTree(child.pid);
    } else if (child.exitCode === null && child.signalCode === null) {
      child.kill();
    }
    await delay(250);
    const pids = new Set(listeningProcessIds(port));
    if (child.pid) pids.add(child.pid);
    for (const pid of pids) killProcessTree(pid);

    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      if (!(await isPortAcceptingConnections(port))) return;
      await delay(100);
    }
    if (await isPortAcceptingConnections(port)) {
      throw new Error(
        `Downloaded capture-runtime listener remained on port ${port}.`,
      );
    }
  } finally {
    child.stderr?.destroy();
  }
}

function startRuntime(
  runtimeRoot: string,
  port: number,
  token: string,
  dataRoot: string,
  tempRoot: string,
): ChildProcess {
  const environment = {
    ...process.env,
    // The PyInstaller bootloader unpacks into %TEMP%\_MEI*, and a forced tree
    // kill skips its cleanup; keep that folder inside the smoke's own root.
    TEMP: tempRoot,
    TMP: tempRoot,
    CAPTURE_HOST: '127.0.0.1',
    CAPTURE_PORT: String(port),
    CAPTURE_API_TOKEN: token,
    CAPTURE_ALLOWED_HOSTS: `127.0.0.1:${port}`,
    CAPTURE_ALLOWED_ORIGINS: '',
    CAPTURE_ENABLE_API_DOCS: 'false',
    CAPTURE_APP_DATA_DIR: dataRoot,
    CAPTURE_STRUCTURING_PROVIDER: 'host',
  } as NodeJS.ProcessEnv;
  delete environment.CAPTURE_EXTRACTION_PROVIDER;
  return spawn(
    join(runtimeRoot, CAPTURE_RUNTIME_FILE),
    ['serve', '--host', '127.0.0.1', '--port', String(port)],
    {
      cwd: runtimeRoot,
      env: environment,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
}

async function waitForPublishedRuntimeContract(
  runtime: ChildProcess,
  port: number,
  token: string,
): Promise<void> {
  let runtimeError = '';
  runtime.stderr?.on('data', (chunk) => {
    runtimeError += String(chunk);
  });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (runtime.exitCode !== null || runtime.signalCode !== null) {
      throw new Error(
        `Downloaded capture-runtime exited before readiness: ${runtimeError}`,
      );
    }
    try {
      const baseUrl = `http://127.0.0.1:${port}`;
      const [unauthenticatedReady, unauthenticatedRequirements] =
        await Promise.all([
          fetch(`${baseUrl}/v2/health/ready`, {
            headers: { Connection: 'close' },
            signal: AbortSignal.timeout(1_000),
          }),
          fetch(`${baseUrl}/v2/runtime/requirements`, {
            headers: { Connection: 'close' },
            signal: AbortSignal.timeout(1_000),
          }),
        ]);
      if (unauthenticatedReady.status !== 401) {
        throw new Error(
          `Readiness endpoint accepted an unauthenticated request: ${unauthenticatedReady.status}`,
        );
      }
      if (unauthenticatedRequirements.status !== 401) {
        throw new Error(
          `Requirements endpoint accepted an unauthenticated request: ${unauthenticatedRequirements.status}`,
        );
      }
      const headers = {
        Authorization: `Bearer ${token}`,
        Connection: 'close',
      };
      const [readyResponse, requirementsResponse] = await Promise.all([
        fetch(`${baseUrl}/v2/health/ready`, {
          headers,
          signal: AbortSignal.timeout(1_000),
        }),
        fetch(`${baseUrl}/v2/runtime/requirements`, {
          headers,
          signal: AbortSignal.timeout(1_000),
        }),
      ]);
      if (!readyResponse.ok || !requirementsResponse.ok) {
        await delay(250);
        continue;
      }
      const health = (await readyResponse.json()) as {
        service?: unknown;
        runtimeVersion?: unknown;
        apiVersion?: unknown;
        captureDocumentSchemaVersion?: unknown;
        capabilities?: { structuringModes?: unknown };
      };
      if (
        health.service !== 'capture-runtime' ||
        health.runtimeVersion !== CAPTURE_RUNTIME_VERSION ||
        health.apiVersion !== '2.0' ||
        health.captureDocumentSchemaVersion !== '2' ||
        JSON.stringify(health.capabilities?.structuringModes) !== '["host"]'
      ) {
        throw new Error(
          'Downloaded capture-runtime readiness contract mismatch.',
        );
      }
      const requirements = (await requirementsResponse.json()) as {
        items?: unknown;
      };
      if (!Array.isArray(requirements.items)) {
        throw new Error(
          'Downloaded capture-runtime requirements response is invalid.',
        );
      }
      const compactRequirements = requirements.items.map((item) => {
        if (typeof item !== 'object' || item === null) return item;
        const record = item as Record<string, unknown>;
        return {
          requirementId: record.requirementId,
          status: record.status,
          detail: record.detail,
        };
      });
      const requirementIds = compactRequirements.map((item) =>
        typeof item === 'object' && item !== null
          ? (item as { requirementId?: unknown }).requirementId
          : undefined,
      );
      if (
        JSON.stringify(requirementIds) !==
          JSON.stringify(EXPECTED_REQUIREMENT_IDS) ||
        compactRequirements.some(
          (item) =>
            typeof item !== 'object' ||
            item === null ||
            ![
              'ready',
              'missing',
              'installable',
              'manual_action_required',
              'unavailable',
            ].includes(String((item as { status?: unknown }).status)),
        )
      ) {
        throw new Error(
          `Downloaded capture-runtime requirements contract mismatch: ${JSON.stringify(compactRequirements)}.`,
        );
      }
      return;
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('accepted an unauthenticated') ||
          error.message.includes('contract mismatch') ||
          error.message.includes('response is invalid'))
      ) {
        throw error;
      }
    }
    await delay(250);
  }
  throw new Error(`capture-runtime did not become ready: ${runtimeError}`);
}

async function runSmoke(): Promise<void> {
  if (process.platform !== 'win32') {
    throw new Error('capture-runtime consumer smoke requires Windows x64.');
  }
  const releaseDirectory = localReleaseDirectory();
  if (!releaseDirectory) assertPublishedReleaseInputs();
  else if (Object.hasOwn(process.env, CAPTURE_RUNTIME_RELEASE_BASE_URL_ENV)) {
    throw new Error(
      `Local release smoke refuses ${CAPTURE_RUNTIME_RELEASE_BASE_URL_ENV}; use only ${CAPTURE_RUNTIME_RELEASE_DIRECTORY_ENV}.`,
    );
  }
  const temporaryRoot = await mkdtemp(
    join(tmpdir(), 'cert-prep-capture-runtime-consumer-'),
  );
  let runtime: ChildProcess | undefined;
  let runtimePort: number | undefined;
  try {
    const consumerWorkspace = join(temporaryRoot, 'consumer');
    await mkdir(consumerWorkspace, { recursive: true });

    const installed = await installCaptureRuntime({
      workspaceRoot: consumerWorkspace,
      releaseDirectory,
    });
    const manifest = await verifyCaptureRuntimeReleaseDirectory(
      installed.outputRoot,
    );
    if (manifest.runtimeVersion !== CAPTURE_RUNTIME_VERSION) {
      throw new Error('Downloaded capture-runtime manifest version mismatch.');
    }
    const token = `cert-prep-capture-runtime-smoke-${randomUUID()}`;
    runtimePort = await findFreePort();
    const runtimeData = join(temporaryRoot, 'runtime-data-published-release');
    await mkdir(runtimeData, { recursive: true });
    const runtimeTemp = join(temporaryRoot, 'runtime-temp');
    await mkdir(runtimeTemp, { recursive: true });
    runtime = startRuntime(
      installed.outputRoot,
      runtimePort,
      token,
      runtimeData,
      runtimeTemp,
    );
    await waitForPublishedRuntimeContract(runtime, runtimePort, token);
    // The runtime is OCR-only: its fake extraction mode still requires the real OCR
    // compute preflight, so the former fake host-protocol leg cannot run here.
    // Host protocol is covered by backend integration tests and real OCR by
    // the installed acceptance; this smoke proves the published runtime only.
    console.log(
      `cert-prep ${releaseDirectory ? 'local' : 'published'} capture-runtime@${CAPTURE_RUNTIME_VERSION} download, verification and handshake passed (not OCR/STT evidence).`,
    );
  } finally {
    if (runtime && runtimePort) await stopRuntime(runtime, runtimePort);
    const relativeRoot = relative(resolve(tmpdir()), resolve(temporaryRoot));
    if (
      !relativeRoot ||
      relativeRoot === '..' ||
      relativeRoot.startsWith(`..${sep}`)
    ) {
      throw new Error(
        `Refusing to remove unexpected smoke path: ${temporaryRoot}`,
      );
    }
    await rm(temporaryRoot, {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 250,
    });
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  runSmoke().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
