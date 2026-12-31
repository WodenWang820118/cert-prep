/** Reads what the service has stored for a project, in the form the comparison takes. */
import type { ServiceAccess } from '../real-engines/journey.mts';
import type { StoredQuestion } from './comparison.mts';
import { listOf } from './learner.mts';
import type { SpokenPart } from './recording.mts';

type Row = Readonly<Record<string, unknown>>;

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

export function storedQuestion(row: Row, fileOf: ReadonlyMap<string, string>): StoredQuestion {
  const choices = row['choices'];
  return {
    id: textOf(row['id']),
    file: fileOf.get(textOf(row['source_id'])) ?? '',
    number: typeof row['source_question_number'] === 'string' ? row['source_question_number'] : null,
    page: typeof row['citation_page'] === 'number' ? row['citation_page'] : null,
    stem: textOf(row['question']),
    choices: Array.isArray(choices) ? choices.map(String) : [],
    answer: typeof row['answer'] === 'string' ? row['answer'] : null,
    answerSource: textOf(row['answer_key_source']),
    passage: textOf(row['passage']),
    blanksNotRead: row['blanks_not_read'] === true,
    itemKind: textOf(row['item_kind']),
  };
}

export interface StoredProject {
  readonly questions: readonly StoredQuestion[];
  /** One entry for each source: state, device and counts, no text. */
  readonly sources: readonly Row[];
  /** The parts of the recordings, in the order of the service. */
  readonly spoken: readonly SpokenPart[];
  readonly textOf: (file: string, page: number) => string;
}

export async function readStoredProject(service: ServiceAccess, projectId: string): Promise<StoredProject> {
  const sources = await listOf(service, `/projects/${projectId}/sources`);
  const fileOf = new Map(sources.map((source) => [textOf(source['id']), textOf(source['filename'])]));
  const rows = await listOf(service, `/projects/${projectId}/questions`);
  const texts = new Map<string, string>();
  const kept: Row[] = [];
  const spoken: SpokenPart[] = [];
  for (const source of sources) {
    const chunks = await listOf(service, `/projects/${projectId}/sources/${textOf(source['id'])}/chunks`);
    for (const chunk of chunks) {
      const { start_ms: startMs, end_ms: endMs } = chunk;
      if (typeof startMs === 'number' && typeof endMs === 'number') spoken.push({ startMs, endMs, text: textOf(chunk['text']), durationMs: Number(source['duration_ms'] ?? 0) });
      const key = `${textOf(source['filename'])}\n${String(chunk['page_number'])}`;
      texts.set(key, `${texts.get(key) ?? ''}\n${textOf(chunk['raw_text']) || textOf(chunk['text'])}`);
    }
    const jobs = await listOf(service, `/projects/${projectId}/sources/${textOf(source['id'])}/question-jobs`);
    kept.push({
      file: source['filename'],
      status: source['status'],
      extractionMethod: source['extraction_method'],
      textRecognitionDevice: source['ocr_device'],
      transcriptionDevice: source['transcription_device'],
      transcriptionModel: source['effective_transcription_model'],
      contentProfile: source['content_profile'],
      pages: source['processed_page_count'],
      chunks: chunks.length,
      jobs: jobs.map((job) => ({ page: job['page_number'], status: job['status'], generated: job['generated_count'], model: job['effective_model'] })),
    });
  }
  return {
    questions: rows.map((row) => storedQuestion(row, fileOf)),
    sources: kept,
    spoken,
    textOf: (file, page) => texts.get(`${file}\n${page}`) ?? '',
  };
}
