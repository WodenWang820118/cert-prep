/**
 * Measures text recognition through the Cert Prep backend and the published
 * Capture Runtime, without a browser window: a headless Chromium only prints the
 * document. One warm-up capture is discarded, then every round starts a runtime, reads the printed document twice (the
 * first capture loads the models, the second finds them loaded) and stops it.
 *
 * The runtime decides the device; it has no setting for it. `--expect` says
 * which device the numbers are meant for, and the run fails when the runtime
 * reports, or the GPU and CPU samples show, another one. `--runtime-command`
 * starts another runtime program with the same arguments, for a device this
 * machine's published runtime would not choose; the record says so.
 *
 * `--root` keeps the staged runtime and the installed engine for later runs.
 * `text-recognition-<device>.json` there is always the last valid run; a run that
 * failed writes `text-recognition-<device>.failed.json` and leaves it alone.
 * Neither has recognized text, a token, a path or a host name.
 */
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { countAnchors } from './anchors.mts';
import { BENCHMARK_PAGES, benchmarkLines, printBenchmarkDocument } from './benchmark-document.mts';
import { CLEANUP_WAIT_MS, DEFAULT_SPEECH_MODEL, INSTALL_TIMEOUT_MS, MAX_ROOT_LENGTH, OCR_TIMEOUT_MS, RUNTIME_EXECUTABLE } from './budgets.mts';
import { adaptersFromFile, observationFromDirectory, readProcessCreationTicks, taskkillTree } from './devices.mts';
import { redactSecrets } from './redact.mts';
import {
  attachOwned,
  environmentTokens,
  fetchJson,
  freePort,
  keptRunTreeMarker,
  listAdapters,
  nodeStillRunning,
  pidAlive,
  readRuntimeVersion,
  recordOf,
  stageRuntime,
  startBackend,
  startRuntime,
  stopOwned,
  waitForExit,
  workspaceRoot,
  type OwnedProcess,
} from './run.mts';
import {
  captureTimes,
  deviceProblems,
  memoryPeaks,
  pageEvent,
  sampledProcesses,
  summarizeRounds,
  type BenchmarkRound,
  type CaptureTimes,
  type ComputeDevice,
  type PageEvent,
  type ProcessIdentity,
} from './text-recognition-benchmark-report.mts';

const TARGET = 'cert-prep-e2e:benchmark-real-text-recognition';
const DEVICES: readonly ComputeDevice[] = ['dedicated', 'integrated', 'cpu'];

interface Options {
  readonly root: string;
  readonly expected: ComputeDevice;
  readonly rounds: number;
  readonly runtimeCommand?: readonly string[];
}

interface Session {
  readonly options: Options;
  readonly workspace: string;
  readonly runtimeVersion: string;
  readonly secrets: string[];
  readonly owned: OwnedProcess[];
  readonly ports: { readonly runtime: number; readonly backend: number; readonly frontend: number; readonly ollama: number };
  readonly tokens: { readonly runtime: string; readonly api: string };
  readonly document: Buffer;
  /** Aborted by an interrupt. Checked right before a process starts, so none starts after the clean-up began. */
  readonly interrupt: AbortSignal;
}

interface Reading {
  readonly times: CaptureTimes;
  readonly linesFound: number;
  readonly device: string | null;
}

function readOptions(): Options {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      expect: { type: 'string' },
      rounds: { type: 'string', default: '3' },
      'runtime-command': { type: 'string' },
    },
  });
  if (!values.root || !isAbsolute(values.root) || values.root.length > MAX_ROOT_LENGTH) {
    throw new Error('--root must be a short absolute directory.');
  }
  const expected = DEVICES.find((device) => device === values.expect);
  if (!expected) throw new Error(`--expect must be one of ${DEVICES.join(', ')}.`);
  const rounds = Number(values.rounds);
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error('--rounds must be a positive integer.');
  const command: unknown = values['runtime-command'] ? JSON.parse(values['runtime-command']) : undefined;
  if (command !== undefined && !(Array.isArray(command) && command.length > 0 && command.every((part) => typeof part === 'string'))) {
    throw new Error('--runtime-command must be a JSON array of strings.');
  }
  return { root: resolve(values.root), expected, rounds, ...(command ? { runtimeCommand: command as string[] } : {}) };
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

async function api(session: Session, method: string, path: string, body?: FormData | object): Promise<Response> {
  const json = body !== undefined && !(body instanceof FormData);
  const response = await fetch(`http://127.0.0.1:${session.ports.backend}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${session.tokens.api}`,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      ...(path === '/capture-runtime/installations' ? { 'X-Idempotency-Key': randomUUID() } : {}),
    },
    ...(body === undefined ? {} : { body: json ? JSON.stringify(body) : (body as FormData) }),
    signal: AbortSignal.any([session.interrupt, AbortSignal.timeout(OCR_TIMEOUT_MS)]),
  });
  if (!response.ok) throw new Error(`${method} ${path.split('/')[1] ?? ''} answered HTTP ${response.status}.`);
  return response;
}

async function apiJson(session: Session, method: string, path: string, body?: FormData | object): Promise<Record<string, unknown>> {
  return recordOf(await (await api(session, method, path, body)).json()) ?? {};
}

async function installTextRecognition(session: Session): Promise<void> {
  const listed = (await apiJson(session, 'GET', '/capture-runtime/requirements'))['items'];
  const requirement = Array.isArray(listed) ? listed.map(recordOf).find((item) => item?.['requirementId'] === 'text-recognition') : undefined;
  if (requirement?.['status'] === 'ready') return;
  let current = await apiJson(session, 'POST', '/capture-runtime/installations', { requirementId: 'text-recognition', consent: true });
  const deadline = Date.now() + INSTALL_TIMEOUT_MS;
  while (current['status'] !== 'completed') {
    if (!['queued', 'running'].includes(String(current['status'])) || Date.now() > deadline) {
      throw new Error(`Installing text recognition ended as ${String(current['status'])}.`);
    }
    await delay(1_000);
    current = await apiJson(session, 'GET', `/capture-runtime/installations/${String(current['installationId'])}`);
  }
}

/** Follows the capture's events until the review can be opened. */
async function readPageEvents(session: Session, capturePath: string): Promise<{ readonly pages: readonly PageEvent[]; readonly readyMs: number }> {
  const response = await api(session, 'GET', `${capturePath}/events`);
  if (!response.body) throw new Error('The capture has no event stream.');
  const pages: PageEvent[] = [];
  let buffered = '';
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    buffered += decoder.decode(chunk as Uint8Array, { stream: true });
    const frames = buffered.split('\n\n');
    buffered = frames.pop() ?? '';
    for (const frame of frames) {
      const data = frame.split('\n').find((line) => line.startsWith('data: '));
      if (!data) continue;
      const event = recordOf(JSON.parse(data.slice(6)));
      const page = pageEvent(event);
      if (page) pages.push(page);
      if (event?.['stage'] === 'awaiting_structuring') return { pages, readyMs: Date.now() };
      if (['failed', 'cancelled'].includes(String(event?.['eventType']))) throw new Error('The capture did not finish.');
    }
  }
  throw new Error('The capture events ended before the review was ready.');
}

async function readDocument(session: Session, projectId: string): Promise<Reading> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(session.document)], { type: 'application/pdf' }), 'benchmark.pdf');
  const startedMs = Date.now();
  const created = await apiJson(session, 'POST', `/projects/${projectId}/capture-reviews`, form);
  const capturePath = `/projects/${projectId}/capture-reviews/${String(created['captureId'])}`;
  const { pages, readyMs } = await readPageEvents(session, capturePath);
  const raw = await apiJson(session, 'GET', `${capturePath}/raw`);
  await api(session, 'DELETE', capturePath);
  const device = recordOf(raw['extractionEngine'])?.['device'];
  return {
    times: captureTimes({ startedMs, reviewReadyMs: readyMs, pages, pageCount: BENCHMARK_PAGES }),
    linesFound: countAnchors(String(raw['sourceText']), benchmarkLines()).found,
    device: typeof device === 'string' ? device : null,
  };
}

async function openRuntime(session: Session): Promise<{ readonly process: OwnedProcess; readonly pid: number; readonly readyMs: number }> {
  session.interrupt.throwIfAborted();
  const started = Date.now();
  await startRuntime(
    session.options.root,
    session.ports.runtime,
    session.tokens.runtime,
    { runtimeVersion: session.runtimeVersion, speechModel: DEFAULT_SPEECH_MODEL, engineCache: process.env['CAPTURE_ENGINE_CACHE_DIR']?.trim() || null },
    session.secrets,
    session.owned,
    // The product keeps a worker loaded between captures; the journey does not.
    { workerIdleSeconds: 120, ...(session.options.runtimeCommand ? { command: session.options.runtimeCommand } : {}) },
  );
  const runtime = session.owned.at(-1);
  if (!runtime?.child.pid) throw new Error('Capture Runtime did not start.');
  return { process: runtime, pid: runtime.child.pid, readyMs: Date.now() - started };
}

/**
 * Time from the stop until every process of the runtime is gone. A process that
 * does not go in time is an error, never a time; a runtime that still runs then
 * stays owned, so the clean-up at the end of the run stops it.
 */
export async function closeRuntime(
  owned: OwnedProcess[],
  runtime: OwnedProcess,
  sampled: readonly ProcessIdentity[],
  options: {
    readonly waitMs?: number;
    readonly stop?: (pid: number) => void;
    readonly creationTicksOf?: (pid: number) => string | null;
  } = {},
): Promise<number> {
  const { waitMs = CLEANUP_WAIT_MS, stop = taskkillTree, creationTicksOf = readProcessCreationTicks } = options;
  const { child } = runtime;
  if (!child.pid || !nodeStillRunning(child)) throw new Error('Capture Runtime ended before it was stopped.');
  // A sampled process that ended earlier may have passed its number on. Reading the
  // creation time takes long, so before the clock starts; one that is not readable still counts.
  const remaining = sampled.filter(({ pid, creationTicks }) => pidAlive(pid) && (creationTicksOf(pid) ?? creationTicks) === creationTicks);
  const started = Date.now();
  stop(child.pid);
  await waitForExit(child, waitMs);
  if (nodeStillRunning(child)) throw new Error('Capture Runtime did not stop.');
  while (remaining.some(({ pid }) => pidAlive(pid))) {
    if (Date.now() - started > waitMs) {
      // Its parent is gone, so the clean-up would no longer find it below the runtime.
      // The number may belong to another program by now: only the sampled process is ended.
      for (const { pid, creationTicks } of remaining) if (pidAlive(pid) && creationTicksOf(pid) === creationTicks) stop(pid);
      throw new Error('A process of Capture Runtime did not stop.');
    }
    await delay(20);
  }
  owned.splice(owned.indexOf(runtime), 1);
  return Date.now() - started;
}

async function startSampler(session: Session, runtimePid: number, out: string): Promise<OwnedProcess> {
  await rm(out, { force: true, recursive: true });
  const cli = fileURLToPath(new URL('./devices.mts', import.meta.url));
  session.interrupt.throwIfAborted();
  const child = spawn(
    process.execPath,
    [cli, 'sample', '--root-pid', String(runtimePid), '--engine-root', join(session.options.root, 'capture-app-data', 'engines'), '--out', out],
    { windowsHide: true, stdio: 'ignore' },
  );
  child.once('error', () => undefined);
  const sampler = attachOwned('sampler', child, session.owned);
  const deadline = Date.now() + 30_000;
  while (!existsSync(join(out, 'started'))) {
    if (!nodeStillRunning(child) || Date.now() > deadline) throw new Error('The device sampler did not start.');
    await delay(100);
  }
  return sampler;
}

/** The sampler would otherwise go on for an hour after a failed capture. */
async function stopSampler(session: Session, sampler: OwnedProcess, out: string): Promise<void> {
  await writeFile(join(out, 'stop'), '');
  await waitForExit(sampler.child, 30_000);
  if (nodeStillRunning(sampler.child) && sampler.child.pid) {
    taskkillTree(sampler.child.pid);
    await waitForExit(sampler.child, 5_000);
  }
  if (nodeStillRunning(sampler.child)) throw new Error('The device sampler did not stop.');
  session.owned.splice(session.owned.indexOf(sampler), 1);
}

async function measureRound(session: Session, projectId: string, index: number): Promise<{ readonly round: BenchmarkRound; readonly devices: readonly (string | null)[] }> {
  const runtime = await openRuntime(session);
  const out = join(session.options.root, 'samples', String(index + 1));
  const sampler = await startSampler(session, runtime.pid, out);
  let cold: Reading;
  let warm: Reading;
  try {
    cold = await readDocument(session, projectId);
    warm = await readDocument(session, projectId);
  } finally {
    await stopSampler(session, sampler, out);
  }
  const samples = await readFile(join(out, 'windows-devices.csv'), 'utf8');
  const cleanupMs = await closeRuntime(session.owned, runtime.process, sampledProcesses(samples));
  const observation = await observationFromDirectory(out, await adaptersFromFile(join(session.options.root, 'adapters.json')), 'text-recognition');
  return {
    round: {
      runtimeReadyMs: runtime.readyMs,
      cold: cold.times,
      warm: warm.times,
      memory: memoryPeaks(samples),
      cleanupMs,
      linesFound: Math.min(cold.linesFound, warm.linesFound),
      observed: observation.observedDevice,
      evidence: observation.unobservedReason ? [observation.unobservedReason] : observation.evidence,
    },
    devices: [cold.device, warm.device],
  };
}

async function measure(session: Session): Promise<Record<string, unknown>> {
  const { options, ports } = session;
  const warmUp = await openRuntime(session);
  session.interrupt.throwIfAborted();
  await startBackend(
    session.workspace,
    options.root,
    ports,
    session.tokens,
    { runtimeVersion: session.runtimeVersion, ollamaModels: null },
    session.secrets,
    session.owned,
  );
  await installTextRecognition(session);
  const ready = await fetchJson(`http://127.0.0.1:${ports.runtime}/v2/health/ready`, { Authorization: `Bearer ${session.tokens.runtime}` });
  const compute = recordOf(recordOf(ready.body)?.['ocrCompute']);
  const mode = typeof compute?.['mode'] === 'string' ? compute['mode'] : null;
  const adapterClass = typeof compute?.['adapterClass'] === 'string' ? compute['adapterClass'] : null;
  const early = deviceProblems({ expected: options.expected, mode, adapterClass, observed: [] });
  if (early.length > 0) throw new Error(`The runtime chose another device: ${early.join('; ')}.`);
  const project = await apiJson(session, 'POST', '/projects', { name: 'Text recognition benchmark', description: '' });
  const projectId = String(project['id']);
  await readDocument(session, projectId);
  await closeRuntime(session.owned, warmUp.process, []);

  const rounds: BenchmarkRound[] = [];
  const devices: (string | null)[] = [];
  for (let index = 0; index < options.rounds; index += 1) {
    const measured = await measureRound(session, projectId, index);
    rounds.push(measured.round);
    devices.push(...measured.devices);
    process.stdout.write(`round ${index + 1} of ${options.rounds} done\n`);
  }
  const problems = [...deviceProblems({ expected: options.expected, mode, adapterClass, observed: rounds })];
  const expectedDevice = options.expected === 'cpu' ? 'cpu' : 'directml';
  if (devices.some((device) => device !== expectedDevice)) problems.push(`provenance ${devices.join(', ')}, expected ${expectedDevice}`);
  return {
    schemaVersion: 1,
    target: TARGET,
    finishedAt: new Date().toISOString(),
    runtimeVersion: session.runtimeVersion,
    runtime: options.runtimeCommand ? 'substitute' : 'published',
    pages: BENCHMARK_PAGES,
    lines: benchmarkLines().length,
    device: { expected: options.expected, mode, adapterClass, provenance: devices, problems },
    summary: summarizeRounds(rounds),
    rounds,
  };
}

/**
 * Writes the record of a valid run, or the failure beside it: numbers of another
 * device, or of a run that left a process behind, never get the valid run's name.
 */
export async function saveOutcome(
  root: string,
  options: Pick<Options, 'expected' | 'runtimeCommand'>,
  outcome: { readonly record: Record<string, unknown> | null; readonly failures: readonly string[] },
): Promise<{ readonly valid: boolean; readonly file: string }> {
  const valid = outcome.record !== null && outcome.failures.length === 0;
  const name = `text-recognition-${options.expected}${options.runtimeCommand ? '-substitute' : ''}`;
  const file = join(root, `${name}${valid ? '' : '.failed'}.json`);
  const content = valid
    ? outcome.record
    : { schemaVersion: 1, target: TARGET, failedAt: new Date().toISOString(), failures: outcome.failures, measured: outcome.record };
  await writeFile(file, `${JSON.stringify(content, null, 2)}\n`);
  return { valid, file };
}

/** Errors of file and process calls name a local path; their code says enough. */
function failureText(error: unknown, secrets: readonly string[]): string {
  if (!(error instanceof Error)) return 'The benchmark failed.';
  if ('path' in error) return `A file or program could not be used (${'code' in error ? String(error.code) : error.name}).`;
  return redactSecrets(error.message, secrets);
}

function interruptSignal(): AbortSignal {
  const controller = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) {
    process.on(name, () => controller.abort(new Error(`The benchmark was interrupted (${name}).`)));
  }
  return controller.signal;
}

/** Settles with the work, or fails as soon as the run is interrupted. */
async function untilInterrupted<T>(interrupt: AbortSignal, work: Promise<T>): Promise<T> {
  const interrupted = new Promise<never>((_, reject) => {
    const stop = (): void => reject(interrupt.reason as Error);
    if (interrupt.aborted) stop();
    else interrupt.addEventListener('abort', stop, { once: true });
  });
  return Promise.race([work, interrupted]);
}

async function prepareAndMeasure(session: Session): Promise<Record<string, unknown>> {
  const { options, workspace, secrets, owned } = session;
  session.interrupt.throwIfAborted();
  await listAdapters(workspace, options.root, secrets);
  session.interrupt.throwIfAborted();
  if (!existsSync(join(options.root, 'runtime', RUNTIME_EXECUTABLE))) await stageRuntime(workspace, options.root, secrets, owned);
  return measure(session);
}

async function stopEverything(session: Session): Promise<readonly string[]> {
  try {
    const checks = await stopOwned(session.options.root, session.owned, session.ports.ollama);
    return checks.filter((check) => !check.passed).map((check) => `Clean-up: ${check.check} failed.`);
  } catch (error) {
    return [`Clean-up: ${failureText(error, session.secrets)}`];
  }
}

async function main(): Promise<number> {
  if (process.platform !== 'win32') throw new Error('The benchmark runs on Windows only.');
  const options = readOptions();
  const interrupt = interruptSignal();
  const workspace = workspaceRoot();
  for (const name of ['temp', 'logs', 'cert-data', 'capture-app-data', 'ollama-models']) await mkdir(join(options.root, name), { recursive: true });
  await writeFile(join(options.root, 'kept-run-tree.json'), `${JSON.stringify(keptRunTreeMarker(new Date().toISOString(), TARGET), null, 2)}\n`);
  const tokens = { runtime: randomBytes(32).toString('hex'), api: randomBytes(32).toString('hex') };
  const session: Session = {
    options,
    workspace,
    runtimeVersion: await readRuntimeVersion(workspace),
    secrets: [...environmentTokens(process.env), tokens.runtime, tokens.api],
    owned: [],
    ports: { runtime: await freePort(), backend: await freePort(), frontend: await freePort(), ollama: await freePort() },
    tokens,
    document: await printBenchmarkDocument(),
    interrupt,
  };
  let record: Record<string, unknown> | null = null;
  const failures: string[] = [];
  try {
    record = await untilInterrupted(interrupt, prepareAndMeasure(session));
    const problems = recordOf(record['device'])?.['problems'];
    if (Array.isArray(problems)) failures.push(...problems.map(String));
  } catch (error) {
    failures.push(failureText(error, session.secrets));
  }
  failures.push(...(await stopEverything(session)));
  const { valid, file } = await saveOutcome(options.root, options, { record, failures });
  if (valid) process.stdout.write(`${JSON.stringify({ device: record?.['device'], summary: record?.['summary'] }, null, 2)}\n`);
  else process.stderr.write(`${failures.join('\n')}\nNot a valid measurement; see ${basename(file)}.\n`);
  return valid ? 0 : 1;
}

function invokedDirectly(): boolean {
  const argvPath = process.argv[1];
  return argvPath !== undefined && pathToFileURL(resolve(argvPath)).href.toLowerCase() === import.meta.url.toLowerCase();
}

if (invokedDirectly()) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : 'The benchmark failed.'}\n`);
      process.exitCode = 1;
    })
    .finally(() => {
      // After an interrupt an abandoned wait must not keep this process.
      setTimeout(() => process.exit(), 1_000).unref();
    });
}
