/** Starts and stops what a first use needs: the published runtime, the interface, and a service with an empty folder. */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Browser } from '@playwright/test';

import { DEFAULT_SPEECH_MODEL, RUNTIME_EXECUTABLE } from '../real-engines/budgets.mts';
import type { ServiceAccess } from '../real-engines/journey.mts';
import { freePort, listAdapters, stageRuntime, startBackend, startFrontend, startRuntime, stopOwned, type OwnedProcess } from '../real-engines/run.mts';

/** What the desktop app sets for its service. */
const PRODUCT_SETTINGS = { CERT_PREP_LLM_PROVIDER: 'auto', CERT_PREP_QUESTION_JOBS_ON_UPLOAD: 'true' };

export interface Options {
  readonly root: string;
  readonly cases: readonly string[];
  /** Folder of each private case by its name. */
  readonly privateCases: ReadonlyMap<string, string>;
  readonly withoutBrowser: boolean;
  readonly ollamaModels: string;
  readonly rounds: number;
  /** How many questions a round asks for. */
  readonly questions: number;
  readonly minutes: number;
  readonly serve: boolean;
}

export interface Stack {
  readonly options: Options;
  readonly workspace: string;
  readonly runtimeVersion: string;
  readonly secrets: string[];
  readonly ports: { readonly runtime: number; readonly frontend: number };
  readonly tokens: { readonly runtime: string; readonly api: string };
  readonly shared: OwnedProcess[];
  readonly browser: Browser;
}

/** Starts what all cases share. */
export async function startShared(stack: Stack): Promise<void> {
  const { options, workspace, secrets, shared, ports, tokens, runtimeVersion } = stack;
  await listAdapters(workspace, options.root, secrets);
  if (!existsSync(join(options.root, 'runtime', RUNTIME_EXECUTABLE))) await stageRuntime(workspace, options.root, secrets, shared);
  const inputs = { runtimeVersion, speechModel: DEFAULT_SPEECH_MODEL, engineCache: process.env['CAPTURE_ENGINE_CACHE_DIR']?.trim() || null };
  await startRuntime(options.root, ports.runtime, tokens.runtime, inputs, secrets, shared, { workerIdleSeconds: 120 });
  if (!options.withoutBrowser) await startFrontend(workspace, options.root, ports.frontend, secrets, shared);
}

export async function makeRunFolder(root: string, name: string): Promise<string> {
  const stamp = new Date().toISOString().replaceAll(/[-:]|\.\d+/gu, '');
  const runDir = join(root, 'runs', `${stamp}-${name}`);
  for (const folder of ['temp', 'logs', 'cert-data']) await mkdir(join(runDir, folder), { recursive: true });
  return runDir;
}

export interface RunningService {
  readonly access: ServiceAccess;
  stop(): Promise<void>;
}

export async function stopAndReport(runDir: string, owned: readonly OwnedProcess[], ollamaPort: number | undefined): Promise<void> {
  const checks = await stopOwned(runDir, owned, ollamaPort);
  for (const { check, passed } of checks) if (!passed) process.stderr.write(`Clean-up: ${check} failed.\n`);
}

/**
 * The service with an empty data folder, set as the desktop app sets it. With
 * a clock file its clock is as many days ahead as the file says.
 */
export async function startService(stack: Stack, runDir: string, clockFile?: string): Promise<RunningService> {
  const { workspace, options, tokens, runtimeVersion, secrets } = stack;
  const ports = { ...stack.ports, backend: await freePort(), ollama: await freePort() };
  const owned: OwnedProcess[] = [];
  // Nx opens a socket below the temp folder, and the path of a run is too long for one.
  const temp = join(options.root, 'temp');
  const settings = { ...PRODUCT_SETTINGS, TEMP: temp, TMP: temp, ...(clockFile ? { FIRST_USE_CLOCK_FILE: clockFile, PYTHONPATH: fileURLToPath(new URL('./movable-clock', import.meta.url)) } : {}) };
  if (clockFile) await writeFile(clockFile, '0');
  const stop = (): Promise<void> => stopAndReport(runDir, owned, ports.ollama);
  try {
    await startBackend(workspace, runDir, ports, tokens, { runtimeVersion, ollamaModels: options.ollamaModels }, secrets, owned, settings);
  } catch (error) {
    await stop();
    throw error;
  }
  return { access: { apiBase: `http://127.0.0.1:${ports.backend}`, token: tokens.api }, stop };
}
