import type {
  QuestionGenerationJobRead,
  SourceRead,
} from '../../core/domain';
import type { QuestionJobSummary } from './questions.contracts';

const ACTIVE = ['pending', 'running', 'cancel_requested'];
const SKIPPED = ['skipped_missing_model', 'skipped_provider_unavailable'];

export function hasActiveQuestionJobs(
  jobs: readonly QuestionGenerationJobRead[],
): boolean {
  return jobs.some(({ status }) => ACTIVE.includes(status));
}

/** The import of a source with text makes jobs for its pages. */
export function canHaveQuestionJobs(source: SourceRead | null): boolean {
  return (
    source !== null &&
    ['processing', 'ready'].includes(source.status) &&
    source.chunks_count > 0
  );
}

export function summarizeQuestionJobs(
  jobs: readonly QuestionGenerationJobRead[],
): QuestionJobSummary {
  const count = (statuses: readonly string[]): number =>
    jobs.filter(({ status }) => statuses.includes(status)).length;
  return {
    total: jobs.length,
    active: count(ACTIVE),
    succeeded: count(['succeeded']),
    skipped: count(SKIPPED),
    failed: count(['failed']),
    generatedCount: jobs.reduce((sum, job) => sum + job.generated_count, 0),
  };
}
