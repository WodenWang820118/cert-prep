# Parsing and reasoning domain

## Ownership

Capture Runtime owns PDF/image/audio extraction, OCR, speech recognition,
runtime requirements, readiness, and extraction failures. This domain owns only Cert
Prep's Ollama reasoning, study profile, question generation, and practice
readiness after a validated CaptureDocument has been persisted.

## Reasoning contract

- The supported provider is Ollama with the fixed `qwen3.5:4b` study profile.
- `auto` resolves to that local provider/profile; there is no alternate model
  or provider fallback.
- CPU execution is an explicit execution mode with an explicit warning. It is
  not a provider or model fallback.
- The Ollama server Cert Prep starts runs on the device the machine inventory
  selects: a dedicated GPU, else an integrated GPU through Vulkan, else CPU
  (`packages/cert-prep-ollama`: `device_policy.py`, `server_coordinator.py`).
  The server log shows where each model loads; a mismatch restarts the server
  once on the matched device. An Ollama that was already running is external
  and is never stopped or reconfigured.
- `GET /llm/health` reports that loaded device when the provider is Ollama:
  who runs the server, the requested target, whether the load is verified, and
  the observed backend and adapter when the log shows them. A provider that is
  not Ollama has no device. An external server, including a non-local host, is
  not observable. The monotonic clock and the English verification sentence
  stay inside the Ollama package.
- `GET /llm/device-preference` and `PUT /llm/device-preference` store `auto`,
  `cpu`, or one currently selectable adapter. No row means Auto. Unknown
  adapters and adapters that share a key are listed and not selectable. A
  missing adapter keeps the stored choice, falls back to Auto, and reports
  `adapter_missing`. An external server is not reconfigured (`external_server`);
  a CPU choice still sends `num_gpu=0` on each generation and translation
  request. `PUT` does not wait for a restart: it answers `pending`, and the
  owned server switches in the background once no generation, model download,
  profile install or translation is using it.
- Generated questions remain editable and require source evidence before they
  become playable.
- Parsed blocks are completed independently: grounded completions are persisted
  as playable questions, while blocks that cannot be completed are retained as
  operation-level `needs_review` annotations with their source order, question
  number, page, excerpt, and reason. A partial completion must not be replaced
  by a broad prompt or another provider.
- Pages without a parsed question go to the model, also when the whole source has
  none: a page of an exam alone and with its whole text, in parts when it is
  too long for one reply, pages of other material as many as one prompt
  holds, the segments of a recording together. A call that fails is left out. An
  operation fails when it brought nothing and every call failed, also when earlier ones
  stored questions: that does not say that the source has no more.
- The questions a source has are taken out before the limit of a request counts,
  so a further request brings the next ones in the order of the source. Whether
  two questions are one is decided in one place
  (`authoring/domain/known_questions.py`), when they are generated and again
  under the write lock, also for a question the learner edited or a model wrote
  in other words.
- A canceled generation makes no further model call: the cancellation is looked for
  before each one, and the call that runs ends first. Nothing of it is stored.
- A page of an exam prints exam content or stands beside a page that does
  (`authoring/domain/exam_chunks.py`). There a question of the model needs its stem
  and more than half of its choices in print. Study material and recordings have
  no printed questions, so the rules for printed pages do not apply to them.
- Reasoning failure does not corrupt or remove a successfully persisted source
  source or its raw capture provenance.

- The questions of a source are read from all its pages together
  (`source_library/domain/exam_questions.py`), one way for every paper: numbers
  that follow each other, each with four labelled choices. One lost label or
  number is filled in only where the lines show where the part starts. Where a
  number, a stem or a choice is not certain there is no question, and the log
  counts it by its reason. That holds for the end of the last choice, too: a
  short line whose continuation is neither certain nor excluded gives none, and
  neither does a last line that can be the number of its page or text. A
  question with lettered or with five choices is never read as another one. A
  question that was read does not come again from a model's reply
  (`already_read`); the number and the choices tell, never the stem alone.
- A reading or cloze question has the text it is about in `passage`, read from the
  stored pages of the whole source (`source_library/domain/exam_passages.py`) and
  never from a model's reply. `group_prompt` holds the instruction alone, and
  `group_key` joins the questions about one passage. Where the start or the end of
  a passage is not certain the question has none; it stays a `grouped_question`,
  and the reasons are counted in the log. A passage has at most 6,000 characters.
- A question with no numbered instruction above it has no passage, but the page
  can show that it is about a text (`source_library/domain/exam_unread_texts.py`):
  sentences above it, an instruction to read one, or a table that a model left out
  of the question. Its `item_kind` is then `about_a_text`, which a model's reply
  cannot claim. In doubt it says nothing.
- A `word_order` question asks for the choice at the star in a row of blanks
  (`authoring/domain/order_questions.py`). Only the instruction above it tells the kind
  (`source_library/domain/exam_order_questions.py`): a star alone can be a mark or a
  rating, and a model's reply cannot claim it. No answer a model infers is taken, whether
  or not the row was read; an answer printed in the source stays. On 53 questions, three
  runs, a whole row was right 11 times each; asked to order the choices first, 18, 13 and
  13; chance is 13. The question is stored without that inferred answer. `blanks_not_read`
  says only whether the row was read, and is worked out from the stored question, never stored.
- The prompt that infers one answer has the passage above the question, up to
  2,400 characters; a longer one is left out, never cut.

## Source boundary

The source pipeline validates the uploaded envelope locally, then routes PDF,
image, and audio to `CertPrepCaptureCoordinator` and `CaptureRuntimeClient`.
Only the sidecar-validated v2 `CaptureDocument` enters host structuring and
SQLite persistence. See `capture-runtime-integration.md` for the capture
contract and fail-closed policy.

## Recovery

Source cancellation, retry, timeout, and runtime-unavailable states are
durable and explicit. Raw/result validation, review confirmation, and process
cleanup must complete before the capture job is removed. Question generation jobs
remain isolated by project and source and retain their existing restart and
wrong-answer recovery contracts.

## Verification

Use the backend/frontend/desktop Nx tests, package QA, release contract tests,
real Capture Runtime consumer smoke, and `git diff --check`. Do not add a Cert
Prep extraction provider, health endpoint, runtime installer, package, or
fallback to satisfy a failed smoke.
