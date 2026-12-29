/** Imports one paper through the service alone. For real papers, which no browser and no other program gets to see. */
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';

import { requestJson, type ServiceAccess } from '../real-engines/journey.mts';
import { recordOf } from '../real-engines/run.mts';
import { FINISHED_JOB, FINISHED_SOURCE, generationResult, listOf, type AskedRound } from './learner.mts';

const delay = (milliseconds: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, milliseconds));

const KINDS: Readonly<Record<string, string>> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

/** The id of the source, or the refusal: its HTTP status and what the service said. */
type Uploaded = { readonly id: string } | { readonly status: number; readonly said: readonly string[] };

async function upload(service: ServiceAccess, projectId: string, file: string, language: string): Promise<Uploaded> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(await readFile(file))], { type: KINDS[extname(file).toLowerCase()] ?? 'application/octet-stream' }), basename(file));
  form.append('language_hint', language);
  const response = await fetch(`${service.apiBase}/projects/${projectId}/sources`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${service.token}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const body = recordOf(await response.json().catch(() => null));
  if (!response.ok) return { status: response.status, said: typeof body?.['message'] === 'string' ? [body['message']] : [] };
  if (typeof body?.['id'] !== 'string') throw new Error('The upload answered without a source.');
  return { id: body['id'] };
}

export interface ServiceImport {
  readonly projectId: string;
  readonly asked: readonly AskedRound[];
  readonly askedMs: number;
  /** What the service said to a refused file, and the refusal as an error. */
  readonly last: readonly string[];
  readonly errors: readonly string[];
}

/** What the service said about a source. The state stays, so it still counts when the sentence does not. */
function saidAbout(source: Readonly<Record<string, unknown>> | undefined): readonly string[] {
  const said = ['failure_message', 'extraction_warnings', 'transcription_warning'].flatMap((key) => {
    const text = source?.[key];
    return typeof text === 'string' && text.trim() !== '' ? [text] : [];
  });
  const status = source?.['status'];
  if (typeof status !== 'string' || status === '' || said.includes(status)) return said;
  return [...said, status];
}

export async function importWithoutBrowser(
  service: ServiceAccess,
  input: { readonly file: string; readonly language: string; readonly rounds: number; readonly questions: number; readonly timeoutMs: number },
  imported: (projectId: string, finishedMs: number | null) => Promise<void>,
): Promise<ServiceImport> {
  const started = Date.now();
  const deadline = started + input.timeoutMs;
  const created = await requestJson(service, 'POST', '/projects', { name: 'Own paper', description: '' });
  const projectId = String(recordOf(created.body)?.['id']);
  const uploaded = await upload(service, projectId, input.file, input.language);
  if (!('id' in uploaded)) {
    await imported(projectId, null);
    return { projectId, asked: [], askedMs: 0, last: uploaded.said, errors: [`HTTP ${uploaded.status} POST /projects/:id/sources`] };
  }
  const sourceId = uploaded.id;
  let source: Readonly<Record<string, unknown>> | undefined;
  let quiet = 0;
  while (quiet < 5 && Date.now() < deadline) {
    await delay(1_000);
    const [current] = await listOf(service, `/projects/${projectId}/sources`);
    source = current;
    const jobs = await listOf(service, `/projects/${projectId}/sources/${sourceId}/question-jobs`);
    const finished = FINISHED_SOURCE.has(String(source?.['status'])) && jobs.every((job) => FINISHED_JOB.has(String(job['status'])));
    quiet = finished ? quiet + 1 : 0;
  }
  await imported(projectId, quiet >= 5 ? Date.now() - started - 5_000 : null);
  if (String(source?.['status']) !== 'ready') return { projectId, asked: [], askedMs: 0, last: saidAbout(source), errors: [] };
  const askedFrom = Date.now();
  const asked: AskedRound[] = [];
  while (asked.length < input.rounds && Date.now() < deadline) {
    const round = await generate(service, `/projects/${projectId}/sources/${sourceId}/question-generations`, input.questions, deadline);
    asked.push(round);
    if (round.generated === 0) break;
  }
  return { projectId, asked, askedMs: Date.now() - askedFrom, last: [], errors: [] };
}

async function generate(service: ServiceAccess, path: string, questions: number, deadline: number): Promise<AskedRound> {
  const started = Date.now();
  const begun = recordOf((await requestJson(service, 'POST', path, { limit: questions, strategy: 'hybrid_reasoning' })).body);
  return { source: 1, ...(await generationResult(service, path, begun, deadline)), tookMs: Date.now() - started };
}
