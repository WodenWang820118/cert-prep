# Backend Architecture Domain

## Purpose

This domain owns backend module boundaries, persistence contracts, generated
client ownership, and behavior-preserving refactor decisions across FastAPI,
SQLite, Capture Runtime integration, runtime installation, question generation,
and practice.

## Decisions

- Backend code is split into bounded contexts directly under
  `cert_prep_backend/` (`projects`, `source_library`, `capture_integration`,
  `authoring`, `practice`, `ai_providers`, `llm_provisioning`), each with
  `domain`, `application`, `infrastructure` and `api` layers, plus `platform`
  (settings, errors, database and migrations, SSE, background work) and
  `bootstrap` (app assembly). The plan, rules and decisions are in
  [`.agents/PLANS/ddd-refactor/`](../../PLANS/ddd-refactor/README.md); each
  context is described in [`docs/domain/`](../../../docs/domain/README.md).
  import-linter contracts in `apps/cert-prep-backend/pyproject.toml` enforce the
  direction.
- Public DTOs are owned by their context's `api` layer. OpenAPI client generation must
  be rerun after route/schema changes.
- Primitive JSON Schema `const` values emitted by public DTOs remain literal
  types in the generated TypeScript client. This is required for named
  discriminated unions such as `CaptureOcrProvenanceRead` to narrow exhaustively;
  generated output is never edited by hand.
- The pinned Capture Runtime SDK is the sole wire authority for Capture Runtime
  discovery, transport, retries, SSE decoding, wire DTOs, v2 ingestion/capture,
  and typed pull sessions. Cert Prep adapters may add product-facing
  validation, but must not duplicate runtime wire behavior.
- Endpoint paths and JSON field names stay stable unless a spec explicitly
  authorizes a contract change.
- Status-like fields may receive OpenAPI enum polish while preserving existing
  serialized string values.
- Historically string-backed fields can use enum-or-string DTO annotations so
  OpenAPI documents known values without rejecting legacy/custom strings.
- SQLite remains backend-owned; Angular must not read or write local files
  directly.
- Capture Runtime workers never write directly to SQLite. The backend processing
  thread owns idempotent chunk/progress persistence after host validation.
- Capture Runtime mapping, review, and persistence are consumer-local: Cert Prep
  owns the `CaptureDocument` mapping, review overrides, and SQLite writes after
  host confirmation. Typed pull-session batching, prompt/schema projection,
  semantic validation, and provenance reconstruction remain runtime-owned.
- Generated/AI questions must stay editable and user-governed. Older
  approval-only promotion behavior is retired.
- Behavior-preserving refactors should keep external Tauri command, REST, and
  generated client contracts stable unless the spec explicitly says otherwise.
- Practice session selection and attempt lookup share the backend playable
  predicate: question text, at least two nonempty choices, answer in
  choices, and source evidence from citation page or source excerpt. An
  explanation (`rationale`) is not needed.
- Every stored explanation has its origin, `rationale_origin`: `model`,
  `dictionary` (the reading dictionary) or `learner`; without an explanation it
  is null. The question writers set it, a question written through the API is the
  learner's, and an edit makes it the learner's only when the words change. An
  edit that gives another answer and the same words removes an explanation of the
  dictionary or the model, which argues for the former answer; the learner's own
  stays.
  `RationaleOrigin` is in `cert_prep_contracts.questions`. A writer that gets no
  explanation from the model stores none; no fixed sentence stands in for it,
  and what a model wrote while thinking is left out on every path.
- An edit of a question (`PATCH /projects/{project_id}/questions/{question_id}`)
  changes only the fields that are sent. Null takes a value away; `question`,
  `choices`, `answer_key_source` and `item_kind`, which every question has,
  refuse it with 422.
- `passage` is stored with each question. `group_key` names the questions of a
  source that share it: a correction of the passage changes all of them in one
  transaction, and questions generated later take the corrected text. Adding a
  passage, or taking it away with null, is about the one question; one with an
  added passage leaves its group (`group_key` null). Questions and session
  copies from before migration 40 have none.
- A mistake is cleared by right answers on three days: at least 1 day after the
  last wrong answer, then at least 3 and 7 days after the right answer counted
  before. A wrong answer starts over. A right answer before the day is due, or
  with a choice removed, does not count. `practice/domain/spaced_review.py`
  computes this from the attempts on every read. Stored for it are
  `choice_removed` and `answer_shown` of each attempt and, in
  `practice_answer_looks`, the moment of the last look at the answer of each
  question.
- A day on which the answer was shown does not count: after a look at it
  (`POST /projects/{project_id}/wrong-answers/{attempt_id}/show-correct-answer`),
  or after a right answer that did not count because a choice was removed, since
  its grade shows the answer. A question that was due is due the next day then;
  one that was not due yet keeps its day. The endpoint returns the mistake as it is
  afterwards, by its question when that was missed again since; it can be repeated,
  and answers 404 when the question is no mistake.
- An attempt stores in `answer_shown` whether such a look came before it on its
  day. A later look therefore changes no earlier answer, and the effect of an
  answer is computed from the attempts alone. It is null for attempts from before
  migration 39; for a right answer among them, help earlier on its day does not
  matter, as it did not then.
- One effect is named when several reasons hold: on a due question `answer_seen`
  before `choice_removed`, because after a look nothing else would have counted;
  on a question that is not due yet `choice_removed` before `not_due`, and never
  `answer_seen`, because the look took nothing away.
- `choice_removed` is null for attempts from before migration 38. A right answer
  among them clears its mistake at once, as it did then, so what was cleared
  stays cleared. New attempts always have a value.
- A review day is a calendar day in the time zone of the computer the service
  runs on, which is the learner's. Attempts are stored in UTC and converted when
  they are read, so a change of the time zone applies to all of them, with the
  next start of the app. `answer_shown` is the exception: whether the look fell on
  the day of the attempt is decided when the attempt is made, and stays. Attempts are ordered as they were written, not by time,
  and a question whose last counted day lies in the future (the clock was ahead)
  is due.
- Practice sessions persist selected question snapshots, with the passage, the
  explanation and its origin, when the session is created. Attempt grading and wrong-answer review prefer the immutable
  snapshot and fall back to the live question only for sessions created before the
  snapshot table exists.
- Wrong-answer explanation API is
  `POST /projects/{project_id}/wrong-answers/{attempt_id}/explanation` with the
  `language` of the interface (`zh-Hant` or `en`). It takes any wrong answer of
  the project, also one whose mistake is cleared, and answers with `clue`,
  `why_correct`, `check_next_time`, provider and model. It refuses with 409
  `rationale_written_by_model` or `rationale_missing` unless the explanation
  shown with the question came from the dictionary or the learner, and answers
  503 `provider_unavailable` when the model cannot be used or its reply is
  incomplete; there is no fallback text. The prompt is the measured one
  (`.agents/RESEARCH/mistake-analysis-local-model-2026-12-28.md`), which a test
  compares word by word; the English variant was not measured. The program checks
  that the quoted `clue` stands in the question and leaves it out otherwise.
- Practice sessions support `review_retry` mode. `PracticeSessionCreate` accepts
  optional `wrong_attempt_ids`; omitted means the wrong answers of the project
  that are due today, while a provided list takes those current wrong-answer
  attempts, whether they are due or not. Without any the request is refused with
  422.
- `GET /projects/{project_id}/practice-sessions/{session_id}/questions/{question_id}/same-passage`
  names one more playable question of the same source about the same passage, else
  on the same page (of the same time range for a recording), that the session does
  not ask yet: one never answered, else the one answered longest ago. A null `question_id` is a normal answer.
  `has_same_passage` says whether it is about the same passage or only from the same place.
  `POST` to the same path puts it right after the question and returns the
  session, unchanged when there is none; a completed session becomes active
  again, unless another one is active (409 `active_session_exists`).
- `PracticeSessionRead` includes `questions`, a session snapshot DTO with
  question text, choices, answer, rationale and its origin, citation page, a recording
  question's time range (`citation_start_ms`, `citation_end_ms`), source excerpt,
  and nullable `source_id`. `question_ids` remains for compatibility.
- `WrongAnswerRead` is one mistake with the attempt of its last wrong answer, so
  `attempt_id` and `selected_answer` stay the same during its review. It carries
  `miss_count`, `review_days_done` (0 to 2), `next_review_on` (a local date) and
  `is_due`.
- `PracticeAttemptRead.review` says what the answer did to the review of its
  question: `effect` (`new_mistake`, `started_over`, `counted`, `cleared`,
  `not_due`, `choice_removed`, `answer_seen`), `review_days_done` (3 once
  cleared), `next_review_on` (null once cleared, never the day of the answer
  itself), and the last wrong answer up to this one (`last_miss_attempt_id`, `last_miss_answer`). It is null for a right
  answer to a question that was no mistake. It is computed from the attempts of
  the question, as of the day of the answer, for a new attempt and for those of a
  session that is read again; the interface repeats it and computes nothing.
- `WrongAnswerRead` includes nullable `source_id` and the time range.
- Mixed PDF/static-image upload remains a client-side batch workflow over the
  existing single-source boundary. Backend v1 keeps
  `POST /projects/{project_id}/sources` as the only upload endpoint; its
  multipart field, operation header, status codes, response DTOs, and error
  envelope remain unchanged. PNG, JPEG/JPG, and static WebP are additive
  accepted inputs, with no database migration, `SourceRead.media_type`, or
  image-specific endpoint/service. Chunks, generated questions, practice
  selection, attempts, and wrong-answer review stay scoped by `source_id`.
- `source_preparation.py` owns trusted content detection and normalized input
  validation; extraction belongs to Capture Runtime. Source storage/repository helpers use source-file terminology, retain
  original bytes and SHA-256, choose private suffixes from detected content,
  and revalidate stored content on Retry. Legacy `.pdf` paths remain readable.
- Rolling back this additive input support does not require database or chunk
  cleanup, but an older backend cannot retry image sources created by the
  newer version.

## Refactor Policy

Accepted:

- Bounded contexts and layers as described in the DDD plan; no layer-only
  top-level packages.
- Store every question without an approval status: a question is playable in
  practice as soon as it is written.
- Remove schema and non-schema compatibility facades after callers move to
  domain modules.
- Use `pnpm nx ...` for verification.
- Require a second-opinion implementation review before closing broad backend
  refactor slices when requested by the active plan.

Deferred:

- ORM adoption.
- SQLite schema redesign.
- Frontend UX changes bundled into backend refactors.
- Broad TypeScript generated-client inline-enum polish. Primitive `const`
  preservation required by an explicitly approved discriminated contract is
  not part of this deferral.
- Cross-platform Capture Runtime nodes beyond the published Windows x64 contract.

Guardrails:

- No catch-all `utils.py` or god service.
- No large unrelated cleanup.
- No direct Angular filesystem or SQLite access.
- No live provider calls in deterministic tests.
- Every behavior move must be covered by characterization tests or existing API
  tests.
- Behavior-preserving refactors must keep REST/OpenAPI, Tauri command, and
  package QA JSON contracts stable unless the owning spec says otherwise.

## Open Risks

- Backend schema changes require generated client updates and frontend tests.
- Page-level render/OCR failures should stay explicit; do not collapse a
  partial page failure into a misleading zero-chunk source.
- Source excerpts must remain grounded in normalized raw chunk text.
- UTF-8 handling remains important for PDF names, OCR text, SQLite evidence,
  Markdown reports, subprocess stderr, and PowerShell JSON reads.
- Keep the Capture Runtime sidecar protocol and authenticated error envelope
  clean; third-party logs belong on stderr.
