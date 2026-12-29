/**
 * Uses the app for the first time, with files whose content is known, and
 * compares question by question what is printed, what is stored and what the
 * practice shows:
 *
 *   node apps/cert-prep-e2e/src/first-use/first-use.mts --root <short folder> --case short
 *
 * Every case begins with an empty data folder. `--root` keeps the staged
 * runtime, the installed engines and the language model for later runs; a new
 * folder is a start from nothing. `--private <folder>` adds the cases below
 * that folder, each with its files and a `truth.json`, for papers that must not
 * enter the repository. `--without-browser` leaves the interface out. `--serve`
 * only starts everything with an empty folder and waits, for a person or a
 * program that wants to play a learner. The spec is
 * `.agents/SPECS/first-use-comparison.md`.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from '@playwright/test';

import { MAX_ROOT_LENGTH } from '../real-engines/budgets.mts';
import { environmentTokens, freePort, keptRunTreeMarker, ollamaInstalled, readRuntimeVersion, workspaceRoot } from '../real-engines/run.mts';
import { makeRunFolder, startService, startShared, stopAndReport, type Options, type Stack } from './app-stack.mts';
import { reportTable } from './comparison-report.mts';
import { runEach, runEvenAfterFailure } from './in-turn.mts';
import { failureText, runCase } from './run-case.mts';
import { CASE_NAMES } from './test-files.mts';

const TARGET = 'cert-prep-e2e:compare-first-use';

async function privateCases(folder: string | undefined): Promise<ReadonlyMap<string, string>> {
  if (!folder) return new Map();
  const names = (await readdir(folder)).filter((name) => existsSync(join(folder, name, 'truth.json')));
  return new Map(names.map((name) => [name, resolve(folder, name)]));
}

async function readOptions(): Promise<Options> {
  const { values } = parseArgs({
    options: {
      root: { type: 'string' },
      case: { type: 'string', multiple: true },
      private: { type: 'string' },
      'without-browser': { type: 'boolean', default: false },
      'ollama-models': { type: 'string' },
      rounds: { type: 'string', default: '3' },
      questions: { type: 'string', default: '50' },
      minutes: { type: 'string', default: '8' },
      serve: { type: 'boolean', default: false },
    },
  });
  if (!values.root || !isAbsolute(values.root) || values.root.length > MAX_ROOT_LENGTH) throw new Error('--root must be a short absolute folder.');
  const rounds = Number(values.rounds);
  const questions = Number(values.questions);
  const minutes = Number(values.minutes);
  if (!Number.isInteger(rounds) || rounds < 0 || !(minutes > 0)) throw new Error('--rounds and --minutes must be numbers.');
  if (!Number.isInteger(questions) || questions < 1 || questions > 50) throw new Error('--questions must be 1 to 50, as in the interface.');
  const ownCases = await privateCases(values.private);
  const known = [...CASE_NAMES, ...ownCases.keys()];
  const cases = values.case ?? known;
  const unknown = cases.find((name) => !known.includes(name));
  if (unknown) throw new Error(`There is no case ${unknown}. Cases: ${known.join(', ')}.`);
  const root = resolve(values.root);
  const ollamaModels = values['ollama-models'] ? resolve(values['ollama-models']) : join(root, 'ollama-models');
  return { root, cases, privateCases: ownCases, withoutBrowser: values['without-browser'], ollamaModels, rounds, questions, minutes, serve: values.serve };
}

/** Starts an empty app and leaves it running until Ctrl+C or the file `stop`. */
async function serve(stack: Stack, interrupt: AbortSignal): Promise<void> {
  const runDir = await makeRunFolder(stack.options.root, 'serve');
  const clockFile = join(runDir, 'days.txt');
  const stopFile = join(runDir, 'stop');
  const session = join(runDir, 'session.json');
  const service = await startService(stack, runDir, clockFile);
  try {
    const localStorage = { certPrepApiBaseUrl: service.access.apiBase, certPrepApiToken: service.access.token };
    await writeFile(session, `${JSON.stringify({ address: `http://127.0.0.1:${stack.ports.frontend}/`, localStorage, clockFile, stopFile }, null, 1)}\n`);
    process.stdout.write(`ready: ${session}\n`);
    while (!interrupt.aborted && !existsSync(stopFile)) await new Promise((next) => setTimeout(next, 500));
  } finally {
    // It holds the token of the service.
    await rm(session, { force: true });
    await service.stop();
  }
}

async function runCases(stack: Stack, interrupt: AbortSignal): Promise<boolean> {
  const { done: reports, notRun } = await runEach(stack.options.cases, {
    interrupt,
    run: (name) => runCase(stack, name),
    failed: (name, error) => process.stderr.write(`${name} did not run: ${failureText(error, stack.secrets)}\n`),
  });
  process.stdout.write(`${reportTable(reports)}\n`);
  const scope = stack.options.withoutBrowser ? ' (the practice was not looked at)' : '';
  for (const report of reports) process.stdout.write(`${report.closingLine}${scope}\n`);
  for (const name of notRun) process.stdout.write(`${name}: did not run\n`);
  return notRun.length === 0;
}

function interruptSignal(): AbortSignal {
  const controller = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(name, () => controller.abort());
  return controller.signal;
}

async function main(): Promise<number> {
  if (process.platform !== 'win32') throw new Error('The published runtime and the device samples are for Windows.');
  const options = await readOptions();
  if (!ollamaInstalled()) throw new Error('Ollama is not installed. This program does not install it.');
  const interrupt = interruptSignal();
  const workspace = workspaceRoot();
  for (const folder of ['temp', 'logs', 'capture-app-data', 'ollama-models', 'runs']) await mkdir(join(options.root, folder), { recursive: true });
  await writeFile(join(options.root, 'kept-run-tree.json'), `${JSON.stringify(keptRunTreeMarker(new Date().toISOString(), TARGET), null, 2)}\n`);
  const tokens = { runtime: randomBytes(32).toString('hex'), api: randomBytes(32).toString('hex') };
  const stack: Stack = {
    options,
    workspace,
    runtimeVersion: await readRuntimeVersion(workspace),
    secrets: [...environmentTokens(process.env), tokens.runtime, tokens.api],
    ports: { runtime: await freePort(), frontend: await freePort() },
    tokens,
    shared: [],
    browser: await chromium.launch(),
  };
  try {
    await startShared(stack);
    if (!options.serve) return (await runCases(stack, interrupt)) ? 0 : 1;
    await serve(stack, interrupt);
    return 0;
  } finally {
    const steps = [() => stack.browser.close(), () => stopAndReport(options.root, stack.shared, undefined)];
    await runEvenAfterFailure(steps, (error) => process.stderr.write(`Clean-up: ${failureText(error, stack.secrets)}\n`));
  }
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'The first use failed.'}\n`);
    process.exitCode = 1;
  });
