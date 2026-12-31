import type {
  ManualQuestionGenerationRead,
  QuestionGenerationJobRead,
} from '../../core/domain';
import { summarizeQuestionJobs } from './question-jobs';

export function hasEndedWithoutQuestions(
  operation: ManualQuestionGenerationRead | null,
): boolean {
  if (operation?.status !== 'succeeded') return false;
  const generated =
    'generatedCount' in operation ? operation.generatedCount : operation.generated_count;
  return generated === 0;
}

/** Asked again, the language model may answer for them. With new questions the numbers tell nothing:
 * the request ends as soon as it has as many as the learner wanted. */
export function hasPagesWithoutAnswer(
  operation: ManualQuestionGenerationRead | null,
): boolean {
  return (
    operation !== null &&
    hasEndedWithoutQuestions(operation) &&
    operation.pages_done < operation.pages_total
  );
}

export interface QuestionGenerationProblem {
  /** There is something to try again: the message says so and the button offers it. */
  readonly hasGenerationError: boolean;
  /** The reason, which the learner is told; null when there is none to tell. */
  readonly failure: string | null;
}

/** What went wrong in the learner's request, else in the work after the import. */
export function questionGenerationProblem(
  operation: ManualQuestionGenerationRead | null,
  jobs: readonly QuestionGenerationJobRead[],
  questionCount: number,
): QuestionGenerationProblem {
  if (operation?.status === 'failed') {
    return {
      hasGenerationError: true,
      failure: operation.error ?? 'unexpected',
    };
  }
  // A request that runs or has ended well works on the pages of the jobs, too.
  const haveJobsFailed =
    (operation === null || operation.status === 'canceled') &&
    hasJobsToTryAgain(jobs);
  return {
    hasGenerationError: haveJobsFailed || hasPagesWithoutAnswer(operation),
    failure: haveJobsFailed && questionCount === 0 ? failureOfJobs(jobs) : null,
  };
}

function hasJobsToTryAgain(jobs: readonly QuestionGenerationJobRead[]): boolean {
  const { failed, skipped } = summarizeQuestionJobs(jobs);
  return failed > 0 || skipped > 0;
}

function failureOfJobs(jobs: readonly QuestionGenerationJobRead[]): string | null {
  const statuses = jobs.map(({ status }) => status);
  if (statuses.includes('skipped_missing_model')) return 'model_missing';
  return statuses.includes('skipped_provider_unavailable') ? 'model_unavailable' : null;
}
