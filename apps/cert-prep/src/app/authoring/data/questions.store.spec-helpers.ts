import type {
  SourceRead,
  QuestionGenerationJobRead,
  ManualQuestionGenerationRead,
  QuestionRead,
} from '../../core/domain';

export function questionFixture(
  overrides: Partial<QuestionRead> = {},
): QuestionRead {
  return {
    id: 'question-1',
    project_id: 'project-1',
    source_id: 'source-1',
    chunk_id: 'chunk-1',
    question: 'Which answer is supported by the cited source?',
    choices: ['A', 'B', 'C', 'D'],
    answer: 'A',
    answer_key_source: 'ai_inferred',
    rationale: 'The source supports A.',
    rationale_origin: 'learner',
    citation_page: 1,
    source_excerpt: 'The cited source supports answer A.',
    confidence: null,
    source_order: 10001,
    source_question_number: '1',
    item_kind: 'vocabulary_single',
    group_key: null,
    group_prompt: null,
    passage: null,
    blanks_not_read: false,
    created_at: '2026-06-09T00:00:00Z',
    updated_at: '2026-06-09T00:00:00Z',
    ...overrides,
  };
}

export function sourceRead(
  overrides: Partial<SourceRead> = {},
): SourceRead {
  return {
    id: 'source-1',
    project_id: 'project-1',
    filename: 'jlpt-n1.pdf',
    source_kind: 'pdf',
    sha256: 'source-sha',
    language_hint: 'ja',
    page_count: 46,
    has_text: true,
    status: 'ready',
    extraction_method: 'text_recognition',
    ocr_device: 'directml',
    extraction_warnings: null,
    failure_message: null,
    processed_page_count: 46,
    question_count: 0,
    content_profile: 'vocabulary_single_questions',
    classification_detail: '{"profile":"vocabulary_single_questions"}',
    chunks_count: 46,
    created_at: '2026-06-09T00:00:00Z',
    updated_at: '2026-06-09T00:00:00Z',
    ...overrides,
  };
}

export function questionJob(
  overrides: Partial<QuestionGenerationJobRead> = {},
): QuestionGenerationJobRead {
  return {
    id: 'job-1',
    project_id: 'project-1',
    source_id: 'source-1',
    chunk_id: 'chunk-1',
    page_number: 1,
    strategy: 'hybrid_reasoning',
    status: 'pending',
    phase: 'queued',
    cancellable: true,
    provider: 'ollama',
    model: 'qwen3.5:4b',
    effective_provider: null,
    effective_model: null,
    fallback_reason: null,
    generated_count: 0,
    retry_count: 0,
    last_error: null,
    created_at: '2026-06-09T00:00:00Z',
    updated_at: '2026-06-09T00:00:00Z',
    ...overrides,
  };
}

export function manualQuestionGeneration(
  overrides: Partial<ManualQuestionGenerationRead> = {},
): ManualQuestionGenerationRead {
  return {
    id: 'manual-operation-1',
    project_id: 'project-1',
    source_id: 'source-1',
    limit: 3,
    strategy: 'hybrid_reasoning',
    status: 'running',
    phase: 'generating',
    cancellable: true,
    provider: 'ollama',
    model: 'qwen3.5:4b',
    effective_provider: null,
    effective_model: null,
    fallback_reason: null,
    generated_count: 0,
    pages_done: 0,
    pages_total: 0,
    unavailable_blocks: [],
    error: null,
    created_at: '2026-07-11T00:00:00Z',
    updated_at: '2026-07-11T00:00:00Z',
    ...overrides,
  };
}
