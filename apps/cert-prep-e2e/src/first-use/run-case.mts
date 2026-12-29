/** One case: an empty service, the files through the interface, and the comparison of paper, storage and practice. */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_SPEECH_MODEL } from '../real-engines/budgets.mts';
import { deviceVerdict, installCaptureRequirement, installOllamaModel, llmObserved, requestJson, withSamples, type ServiceAccess } from '../real-engines/journey.mts';
import { redactSecrets } from '../real-engines/redact.mts';
import { fetchJson, recordOf } from '../real-engines/run.mts';
import { makeRunFolder, startService, type Stack } from './app-stack.mts';
import { alsoWorthKnowing, closingLine, seriousProblems, type CaseOutcome } from './case-problems.mts';
import { countsOf, deniesQuestions, findingsOf, recognizedLines, saysSuccess, type CaseReport } from './comparison-report.mts';
import { compare, matchQuestions, printedChoiceOf, withoutCopies, withoutLabels, type ShownQuestion, type StoredQuestion } from './comparison.mts';
import { askForQuestions, createProject, importFiles, openEmptyApp, PageErrors, practiseEverything, visibleStatements, type AskedRound, type ImportResult } from './learner.mts';
import { recordingResult } from './recording.mts';
import { importWithoutBrowser } from './service-import.mts';
import { readStoredProject, type StoredProject } from './stored-questions.mts';
import { writeCase } from './test-files.mts';
import { readTruth, type Truth } from './truth.mts';

interface CaseRun {
  readonly stack: Stack;
  readonly name: string;
  readonly runDir: string;
  readonly service: ServiceAccess;
  readonly directory: string;
  readonly truth: Truth;
  readonly deadline: number;
}

interface Used {
  readonly projectId: string;
  readonly imported: ImportResult;
  readonly foundByImport: number;
  readonly storedByImport: number;
  readonly asked: readonly AskedRound[];
  readonly askedMs: number;
  /** Null when the case did not come as far as the practice. */
  readonly shown: readonly ShownQuestion[] | null;
  readonly last: readonly string[];
  readonly errors: readonly string[];
  readonly stopped: string | null;
}

const NOTHING_USED: Used = {
  projectId: '',
  imported: { statements: [], places: null, practiceOfferedMs: null, finishedMs: null },
  foundByImport: 0,
  storedByImport: 0,
  asked: [],
  askedMs: 0,
  shown: null,
  last: [],
  errors: [],
  stopped: null,
};

const DEVICES_CLI = fileURLToPath(new URL('../real-engines/devices.mts', import.meta.url));
const SAMPLES = 'first-use';
/** Kept free at the end of a case, so that a slow generation does not take the practice away. */
const PRACTICE_MS = 90_000;

/** The first line of an error without tokens. */
export function failureText(error: unknown, secrets: readonly string[]): string {
  const message = error instanceof Error ? error.message : 'unknown failure';
  return redactSecrets(message.split('\n')[0] ?? '', secrets).slice(0, 200);
}

const timeLeft = (run: CaseRun): number => Math.max(1_000, run.deadline - Date.now());
const byImport = (truth: Truth, stored: readonly StoredQuestion[]): Pick<Used, 'foundByImport' | 'storedByImport'> => ({
  foundByImport: matchQuestions(truth.questions, withoutCopies(truth, stored)).pairs.size,
  storedByImport: stored.length,
});

/** The choice to press: the printed right one, so that a stored wrong answer shows. A copy is not a second question. */
export function chooser(truth: Truth, stored: readonly StoredQuestion[]): (id: string, choices: readonly string[]) => number {
  const printedOf = new Map([...matchQuestions(truth.questions, withoutCopies(truth, stored)).pairs].map(([question, { id }]) => [id, question]));
  return (id, choices) => {
    const question = printedOf.get(id);
    if (!question) return 0;
    return Math.max(0, withoutLabels(choices).findIndex((choice) => question.answers.includes(printedChoiceOf(question, choice) ?? 0)));
  };
}

async function useInBrowser(run: CaseRun): Promise<Used> {
  const { stack, service, truth, directory } = run;
  const context = await stack.browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors = new PageErrors(page);
  let used = NOTHING_USED;
  const keep = (change: Partial<Used>): void => {
    used = { ...used, ...change };
  };
  const picture = async (moment: string): Promise<void> => void (await page.screenshot({ path: join(run.runDir, `${moment}.png`), fullPage: true }));
  try {
    await openEmptyApp(page, `http://127.0.0.1:${stack.ports.frontend}/`, service);
    keep({ projectId: await createProject(page, run.name) });
    const { projectId } = used;
    const paths = truth.files.map((file) => join(directory, file.name));
    keep({ imported: await importFiles(page, service, { projectId, paths, language: truth.language, timeoutMs: timeLeft(run) }) });
    keep({ ...byImport(truth, (await readStoredProject(service, projectId)).questions), last: await visibleStatements(page) });
    await picture('after-import');
    const started = Date.now();
    keep({ asked: await askForQuestions(page, service, { projectId, rounds: stack.options.rounds, questions: stack.options.questions, timeoutMs: timeLeft(run) - PRACTICE_MS }) });
    keep({ askedMs: Date.now() - started, last: await visibleStatements(page) });
    await picture('after-asking');
    const { questions } = await readStoredProject(service, projectId);
    keep({ shown: await practiseEverything(page, { choose: chooser(truth, questions), timeoutMs: timeLeft(run) }) });
    if (Date.now() > run.deadline) keep({ stopped: 'time limit' });
  } catch (error) {
    await picture('stopped').catch(() => undefined);
    keep({ stopped: failureText(error, stack.secrets) });
  } finally {
    await context.close();
  }
  return { ...used, errors: errors.found };
}

async function useService(run: CaseRun): Promise<Used> {
  const { service, truth, directory, stack } = run;
  const [file] = truth.files;
  if (!file || truth.files.length > 1) throw new Error('Without a browser a case has one file.');
  let atImport = { finishedMs: null as number | null, ...byImport(truth, []) };
  const input = { file: join(directory, file.name), language: truth.language, rounds: stack.options.rounds, questions: stack.options.questions, timeoutMs: timeLeft(run) };
  const { projectId, asked, askedMs, last, errors } = await importWithoutBrowser(service, input, async (id, finishedMs) => {
    atImport = { finishedMs, ...byImport(truth, (await readStoredProject(service, id)).questions) };
  });
  const { finishedMs, ...questions } = atImport;
  return {
    ...NOTHING_USED,
    ...questions,
    projectId,
    asked,
    askedMs,
    last,
    errors,
    imported: { ...NOTHING_USED.imported, finishedMs },
    stopped: Date.now() > run.deadline ? 'time limit' : null,
  };
}

/** Which device did the work, by the samples of this machine, and what the language model reports. */
async function devicesOf(run: CaseRun, sources: StoredProject['sources']): Promise<Record<string, unknown>> {
  const { options, ports, tokens } = run.stack;
  const languageModel = llmObserved((await requestJson(run.service, 'GET', '/llm/health')).body);
  const verdict = (args: readonly string[]) => deviceVerdict({ runDir: run.runDir, adaptersPath: join(options.root, 'adapters.json'), devicesCli: DEVICES_CLI }, SAMPLES, args);
  const spoken = sources.find((source) => source['transcriptionDevice']);
  if (spoken) {
    const reported = ['--reported-device', String(spoken['transcriptionDevice']), '--reported-model', String(spoken['transcriptionModel'])];
    const speechRecognition = verdict(['--worker', 'speech-recognition', '--device', 'cuda', '--observed', 'dedicated-gpu', '--model', DEFAULT_SPEECH_MODEL, '--vendor', 'nvidia', ...reported]);
    return { speechRecognition, languageModel };
  }
  const read = sources.find((source) => source['textRecognitionDevice']);
  if (!read) return { languageModel };
  const ready = await fetchJson(`http://127.0.0.1:${ports.runtime}/v2/health/ready`, { Authorization: `Bearer ${tokens.runtime}` });
  const adapterClass = String(recordOf(recordOf(ready.body)?.['ocrCompute'])?.['adapterClass']);
  const reported = ['--reported-device', String(read['textRecognitionDevice']), '--reported-adapter', adapterClass];
  const textRecognition = verdict(['--worker', 'text-recognition', '--device', 'directml', '--observed', 'dedicated-gpu', '--adapter-class', 'dedicated', ...reported]);
  return { textRecognition, languageModel };
}

const NOTHING_STORED: StoredProject = { questions: [], sources: [], spoken: [], textOf: () => '' };

async function reportOf(run: CaseRun, used: Used, startedAt: string): Promise<CaseReport> {
  const { truth, stack } = run;
  const project = used.projectId ? await readStoredProject(run.service, used.projectId) : NOTHING_STORED;
  const details = compare(truth, withoutCopies(truth, project.questions), used.shown ?? []);
  const { found, stored, practised, ...counts } = countsOf(details);
  const outcome: CaseOutcome = {
    name: run.name,
    files: truth.files,
    sources: project.sources,
    asked: used.asked,
    findings: findingsOf(details, used.shown !== null),
    recording: truth.script === undefined ? null : recordingResult(truth.script, project.spoken, used.imported.places),
    recognizedLines: recognizedLines(truth.files.filter((file) => file.sameAs === undefined), project.textOf),
    practiceOffered: stack.options.withoutBrowser || used.imported.practiceOfferedMs !== null || used.storedByImport === 0,
    deniesQuestions: deniesQuestions(used.last, stored),
    said: used.imported.statements.map((statement) => statement.text),
    last: used.last,
    errors: used.errors,
    device: await devicesOf(run, project.sources).catch((error: unknown) => ({ failure: failureText(error, stack.secrets) })),
    stopped: used.stopped,
  };
  const serious = seriousProblems(outcome);
  return {
    schemaVersion: 1,
    name: run.name,
    startedAt,
    runtimeVersion: stack.runtimeVersion,
    questions: { printed: truth.questions.length, foundByImport: used.foundByImport, found, stored, practised },
    ...counts,
    recognizedLines: outcome.recognizedLines,
    recording: outcome.recording,
    times: { practiceOfferedMs: used.imported.practiceOfferedMs, importFinishedMs: used.imported.finishedMs, askedMs: used.askedMs },
    said: { during: used.imported.statements, last: used.last, successWhileWrong: saysSuccess(used.last) && serious.length > 0, deniesQuestions: outcome.deniesQuestions },
    errors: used.errors,
    device: outcome.device,
    sources: project.sources,
    asked: used.asked,
    serious,
    also: alsoWorthKnowing(outcome),
    closingLine: closingLine(outcome),
    findings: outcome.findings,
    details,
    stopped: used.stopped,
  };
}

async function filesOf(stack: Stack, name: string): Promise<{ readonly directory: string; readonly truth: Truth }> {
  const own = stack.options.privateCases.get(name);
  return own ? { directory: own, truth: await readTruth(join(own, 'truth.json')) } : writeCase(stack.browser, join(stack.options.root, 'files'), name);
}

/** The first question for the installed engines can take longer than one request may. */
async function waitForRequirements(service: ServiceAccess): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await requestJson(service, 'GET', '/capture-runtime/requirements');
      return;
    } catch (error) {
      if (attempt === 5) throw error;
    }
  }
}

export async function runCase(stack: Stack, name: string): Promise<CaseReport> {
  const { options, shared } = stack;
  const startedAt = new Date().toISOString();
  const { directory, truth } = await filesOf(stack, name);
  const runDir = await makeRunFolder(options.root, name);
  const service = await startService(stack, runDir);
  try {
    await waitForRequirements(service.access);
    await installCaptureRequirement(service.access, 'text-recognition');
    if (truth.script !== undefined) await installCaptureRequirement(service.access, 'speech-recognition');
    await installOllamaModel(service.access);
    const run: CaseRun = { stack, name, runDir, service: service.access, directory, truth, deadline: Date.now() + options.minutes * 60_000 };
    const runtimePid = String(shared.find((owned) => owned.name === 'runtime')?.child.pid ?? '');
    let used = NOTHING_USED;
    await withSamples(
      { runDir, adaptersPath: join(options.root, 'adapters.json'), devicesCli: DEVICES_CLI },
      SAMPLES,
      ['--root-pid', runtimePid, '--engine-root', join(options.root, 'capture-app-data', 'engines')],
      async () => {
        used = options.withoutBrowser ? await useService(run) : await useInBrowser(run);
      },
    );
    const report = await reportOf(run, used, startedAt);
    await writeFile(join(runDir, 'report.json'), `${JSON.stringify(report, null, 1)}\n`);
    return report;
  } finally {
    await service.stop();
  }
}
