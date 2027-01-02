# Changelog

## 0.1.0-alpha.1 - Unreleased

- Capture Runtime 0.16.0. It reports the blank lines a paper prints, so order
  questions and fill-in questions now show them. Pages scanned on their side or
  upside down are read upright; on such a page only blanks whose place in the
  text is reported are written. An update downloads the text recognition and
  speech recognition engines again (#260).

- Blank lines a paper prints in an order question, and in a fill-in question
  with choices A to D, are written into the imported text. Where recognition
  missed the star and the gap is as wide as a blank, the star is written there
  too. A line in an instruction, a passage, a table or any other part of the
  page is left as recognition wrote it, and text a learner has corrected is not
  changed. A row of blanks printed with commas between the places is read as
  one row. An order question never keeps an answer a model inferred, whether or
  not that row was read: on 53 questions, three runs, 11 were right each time;
  asked to order the choices first, 18, 13 and 13; chance is 13. An answer
  printed in the source stays. Questions without an answer are still listed
  first; the count no longer says the blanks could not be read, and a card whose
  row was read says this kind is not answered reliably (#257).

- The interface is available in Traditional Chinese and English. It starts in
  the system's language, a select in Settings switches it while the app runs,
  and the choice is kept on this computer. The controls share one look, with
  green and red kept for graded answers, and the Settings and Account buttons
  that did nothing are gone.

- One bar at the top replaces the sidebar, the header and the footer. It holds
  the project select, the button "New project" beside it, and four
  destinations: Sources, Practice, Mistakes and Settings, the first with the
  number of sources, the third with how many mistakes are due today. The Capture Workbench is reached from Sources.
  Settings holds what the runtime and
  about dialogs and the footer held. The addresses are now `/sources`,
  `/sources/capture`, `/practice`, `/mistakes` and
  `/settings`; the app opens on the practice. A project list that cannot be
  loaded is reported, with a button that loads it again.

- Practice asks one question at a time and keeps it on screen after the answer:
  the chosen and the correct answer are marked, with the explanation and the
  source below, before the learner goes on. An answer sheet along the lower edge
  shows every question of the practice and opens the answered ones again; the
  result names the right answers and leads to the mistakes. A practice takes all
  questions, one source, or now the mistakes that are due today, says beside
  "Start practice" how many questions it will have, and can be done with the
  keyboard: 1 to 9 choose, Enter submits and goes on. The practice page says at
  which question an unfinished practice stopped. A source with more than 100
  questions can be practised, 100 at a time, instead of being refused. Session
  numbers, metrics and the button that cleared a choice are gone.

- A mistake is reviewed at growing distances: it leaves the list after right
  answers on three days, 1, 3 and 7 days apart, instead of after one right
  answer. A wrong answer starts over. Mistakes that were already cleared stay
  cleared. A day on which the answer was shown does not count, whether the
  learner looked at it or a choice had been removed before a right answer; the
  question is then due the next day. A line at "Show the answer" says so before
  the look. The number of mistakes that are due is right again when the learner
  comes back to the app on another day.

- The mistakes have one page. Its head says how many are due today and starts a
  review of those alone, or names the next day. The list shows every mistake by
  source and page with its day; beside it stand the three review days of the
  chosen question, a practice of it alone, its answer on request, and the
  correction of a wrong answer key, now for every question. The wrong-answer
  summary with its statistics is gone.

- The review of a mistake asks it again first. One wrong choice can be removed
  before the answer, never the right one nor the last wrong answer; a right
  answer then does not count, and the page says so beforehand. The choice stays
  removed when the learner leaves and comes back. After the answer stand the last
  wrong answer beside the right one, whether the answer counted and why not, and
  the next date. One more question on the same passage, from the same page or
  from the same part of a recording can follow, and the end lists the next day of
  every question, or that it is due by then.

- While questions are generated, the page shows how many pages are done and how
  many there are. After "Cancel" it says that it is canceling until the language
  model has finished its current answer. Both are shown again after the page is
  loaded again. An exam page that the language model has answered in full is not
  sent to it again, so asking a finished source once more ends at once and says
  that no more questions were found.

- A source that is no longer there is named "Removed source" among the mistakes,
  not by its internal id. Several faults of the page of the mistakes are gone:
  corrections of two questions no longer mix, a failed one is said once, loading again after a failure keeps
  the focus and does not say that there are no mistakes, an AI explanation does
  not outlast the answer it explained, and no empty choice is marked as correct.

- After an answer and among the mistakes, the words of the source come before the
  explanation, and are left out when they only repeat the question. An explanation the model wrote is folded under "Explanation
  written by AI" and opens on request; those of the reading dictionary and of the
  learner stay open.

- An answer the model inferred keeps its mark when the learner corrects something
  else of the question. Only another answer is the learner's own (#220). The
  answer follows when the text of the right choice is corrected; before, such a
  question could no longer be practised.

- The whole text of a page is given to the language model. Of a page with more
  than 3,000 characters the rest was left out without a word, and with it the
  questions at the foot of the page (#247).

- A sentence with a blank is no longer lost when text recognition dropped the
  blank and the model wrote the choices in its place. A stem that names its own
  choices is no longer cut off there. The questions found differ less from
  one import of the same paper to the next (#248).

- Questions without a number are shown and can be practised. Papers whose
  questions the model found, such as certification and English ones, had none
  that could (#235).

- A choice that the model stops inside a word is completed from the page, or the
  question is left out when the end is not certain. A question is no longer lost
  because the model wrote its answer without the label and with a full stop (#242).

- Each file among the uploads shows the state its source has now. A canceled one
  no longer stays at "Canceling", none can be canceled once its work is known to
  have ended, and canceling one source no longer stops the progress of the one on
  screen (#226).

- A running practice can be abandoned at the head of its question, in two steps.
  The answers given so far stay.

- The passage of a reading question is shown with it, in a practice and among the
  mistakes: beside the question in a wide window, above it in a narrow one, each
  with its own scrolling, also by keyboard. It stays after the answer and for the
  next question on the same passage; those questions now follow each other in
  every practice. Among the mistakes "Show the passage" opens it, which does not
  count as a look at the answer. The text fits the width of the window, while the
  rows of a notice and the notes below a text stay lines. A cloze question names
  its blank instead of showing a bare number, and a question whose passage could
  not be read says so with its source and page.

- A Japanese question that asks which choice stands at the "★" says when its row
  of blanks could not be read, with its source and page, because nothing else
  shows which place is asked for. The model no longer guesses its answer. Such
  questions come first on the page of the questions; they can be practised once
  the learner has looked up the answer and chosen it (#250).

- A question below a text says that the text was not read also when the paper has
  no instruction such as "問題10 …": a page imported as a photo, a short paper, an
  English one. So does one whose table the model left out. Words, grammar and
  single questions do not say it. Questions stored before are unchanged (#237).

- A reading or cloze question keeps the whole passage it is about, also when that
  is printed on an earlier page, with its notes and line breaks and apart from the
  instruction of its group. Its last choice no longer runs on into the next
  passage. Where it is not certain which passage belongs to a question, it has
  none. The passage is given to the model that infers an answer, and copied into a
  practice when it starts. A correction of a passage applies to every question of
  its group. Questions stored before have none.

- What the page of the sources says when a file is added is right and names the
  next step. A request that brings nothing new says that there are no more
  questions, and how many the source has. The questions of an import appear by
  themselves, with the button to practise them. A request that fails says whether
  the AI model is missing, cannot be used, took too long or gave an answer of no
  use, and what to do; the words of the error are in the log. A PDF with a
  password says so, and a file that is too large names the limit in MB, also in
  the Capture Workbench. A file whose content the project already has is not added
  a second time without a word: the learner can go to that source or add the file
  anyway. In the API, `POST /projects/{project_id}/sources` answers 409
  `source_already_added` for such a file unless the form has `allow_same_file`,
  and 422 with `source_password_protected` or `source_too_large` instead of
  `validation_error`; `error` of a question generation is a code (#239).

- The model infers more right answers: for a cloze question it is shown the sentence
  with each choice in the blank instead of the number alone, and for a question
  without a passage the instruction above it, for example to choose the word with
  the closest meaning (#238).

- Most questions of a printed paper are found without a language model, reading
  and cloze questions included: the pages of a source are read together, so a
  question can go on over a page; numbers are known in the forms "45", "45.",
  "45）" and "（45）"; choices can stand in one, two or four columns; and one label
  or number that text recognition lost is filled in where the lines show where
  the choice or the question starts. Notes, page numbers and the choices of the
  listening part no longer become questions or parts of them. A question that is
  not certain is left out and counted in the log, also when it is open where the
  last choice ends or when the choices have letters, and one that was found does
  not come a second time from the model. The number of a page below its last
  question is known as such on a page that stands alone, too. Pages in which no
  question is found this way are given to the model, every page of the source and
  not only its beginning. What a model makes up on a page of an exam is refused;
  from notes, a chapter or a recording it may still write questions of its own. Each question belongs to the instruction
  above it, not to the first one of its page. A request brings up to 50
  questions; a further one now brings the next, where it used to bring the same
  again, and a question the learner corrected is not added a second time. A request
  that is canceled ends after the step in work instead of running through the whole
  source, and the page says that it was canceled.
  Sources imported before are read again only
  when their questions are generated again.

- The AI explains a mistake only from words the model did not write: it is
  offered for questions whose explanation came from the reading dictionary or the
  learner, in the Chinese interface alone, and checks that the words it quotes
  are in the question. An answer that comes after a switch of the project is
  dropped, and a failed one is no longer reported as ready. When the model is unavailable it says so
  instead of showing a substitute. Where an explanation comes from is now stored;
  for existing questions it counts as the model's unless the reading dictionary
  wrote it. The fixed sentences that stood in for a missing explanation are gone,
  and a question without one can be practised.

- An explanation or an answer that is cleared in the form of a question is gone
  after saving; the service kept the old one. When another answer is set and the
  explanation is not changed, an explanation of the reading dictionary or the
  model is removed, because it argues for the former answer; the learner's own
  stays, also when the answer key is corrected among the mistakes. What the model
  wrote while thinking no longer appears in an explanation.

- Adopt Capture Runtime 0.15.0. A source imported while Capture Runtime
  re-checks an unchanged engine after an update fails retryably with "Capture
  Runtime is checking the installed ... engine after an update. Try again in a
  moment." instead of reporting the engine unavailable. A recording whose
  speech recognition runs out of memory stores "Speech recognition ran out of
  memory. Close other programs and start this recording again." Cert Prep does
  not offer the optional high-accuracy speech recognition unit.

- The transcript of a recording is stored as soon as it is finished, and then
  translated one part after the other. It no longer depends on the language model:
  without a model, after a failure, a cancellation or a restart the transcript and
  the translations made so far stay, and "Translate unfinished segments" adds the
  rest. Before, the import could fail and lose the finished transcript, and most
  parts of a long recording came back in Japanese instead of Chinese. An answer
  that is still Japanese is no longer shown as a translation, and trying again after
  a cancellation goes on with the translation (#234).

- Without a connection to the local service the English interface says so instead
  of showing the browser's own words.

- Practice session questions and wrong answers of the service return a recording
  question's time range as `citation_start_ms` and `citation_end_ms`; the mistakes
  show it
  (`3:12 – 3:40`) in place of `Page n/a`. Migration 37 adds the two columns to
  `practice_session_questions` and fills them for an earlier session's copy
  only when its question still exists and stores a time range; other copies
  keep no range.

- Rename imported study material to **source**. Under `/projects/{project_id}`,
  `/documents` becomes `/sources`, `{document_id}` becomes `{source_id}`,
  and `/document-operations` becomes `/source-operations`. The nested
  `/document-operation/events` path becomes `/source-operation/events`.
  A recording's audio file moves from `/documents/{document_id}/source` to
  `/sources/{source_id}/audio`.
  Cert JSON references change from `document_id` to `source_id`, and the
  capture review operation's `documentId` becomes `sourceId`.
- Rename the `document-operation` SSE event to `source-operation`. Its payload
  key changes from `document` to `source`. Rename retry codes
  `document_source_missing` to `source_file_missing`, `document_retry_conflict`
  to `source_retry_conflict`, and `document_retry_not_allowed` to
  `source_retry_not_allowed`. The practice mode `full_document` becomes
  `full_source`.
- Migration 34 will rename `documents`, `document_chunks`, and
  `document_operations` to `sources`, `source_chunks`, and
  `source_operations`. It will rename `document_id` to `source_id` in
  `source_chunks`, `source_operations`, `questions`, `question_generation_jobs`,
  `manual_question_generations`, `capture_review_sessions`, and
  `practice_session_questions`. It will rename `practice_sessions.source_document_id`
  to `source_id` and migrate saved `full_document` practice modes.
- Rename `CERT_PREP_DOCUMENT_PROCESSING_PARALLELISM` to
  `CERT_PREP_SOURCE_PROCESSING_PARALLELISM`.

- Store and return source kinds as `pdf`, `image`, and `recording`.
  Existing source records are migrated when the database opens.
- Rename `CERT_PREP_MAX_UPLOAD_BYTES` to `CERT_PREP_MAX_PAGE_SOURCE_UPLOAD_BYTES`
  and `CERT_PREP_MAX_AUDIO_UPLOAD_BYTES` to `CERT_PREP_MAX_RECORDING_UPLOAD_BYTES`.
  Update configurations that set either upload limit. The old variables are ignored.
- Renamed `CERT_PREP_RUNTIME_INSTALL_TIMEOUT_SECONDS` to
  `CERT_PREP_LLM_INSTALL_TIMEOUT_SECONDS`.
- Rename the project question collection from `/question-drafts` to
  `/questions` and its edit path parameter from `draft_id` to `question_id`.
  Under `/projects/{project_id}/documents/{document_id}`, rename `/drafts` to
  `/questions`, `/draft-jobs` to `/question-jobs`, and `/draft-operations`
  to `/question-generations`. SSE event names change from `draft-jobs` and
  `draft-operation` to `question-jobs` and `question-generation`.
- Questions no longer have an approval status or rejection reason.
  The answer key source value `pdf` becomes `source`, and the document
  field `exam_item_count` becomes `question_count`.
- Rename `CERT_PREP_AUTO_GENERATE_EXAM_ON_UPLOAD` and
  `CERT_PREP_AUTO_GENERATE_EXAM_LIMIT` to `CERT_PREP_WRITE_QUESTIONS_ON_UPLOAD`
  and `CERT_PREP_WRITE_QUESTIONS_ON_UPLOAD_LIMIT`. Rename
  `CERT_PREP_STREAMING_DRAFT_GENERATION_ON_UPLOAD`,
  `CERT_PREP_STREAMING_DRAFT_GENERATION_STRATEGY`,
  `CERT_PREP_STREAMING_DRAFT_GENERATION_PAGE_LIMIT`, and
  `CERT_PREP_STREAMING_DRAFT_WORKERS` to `CERT_PREP_QUESTION_JOBS_ON_UPLOAD`,
  `CERT_PREP_QUESTION_JOBS_STRATEGY`, `CERT_PREP_QUESTION_JOBS_CHUNK_LIMIT`,
  and `CERT_PREP_QUESTION_JOB_WORKERS`, respectively. Old names are not aliases.
- Migration 33 renames `question_drafts`, `draft_generation_jobs`,
  `manual_draft_generation_operations`, and `runtime_installation_jobs` to
  `questions`, `question_generation_jobs`, `manual_question_generations`,
  and `llm_installation_jobs`, and recomputes each source's `question_count`.
  Questions their author rejected are deleted, with their practice attempts;
  questions with any other status, awaiting approval included, become ordinary
  questions. Only releases before Cert Prep wrote statuses other than approved.
- `question_count` is always the source's total number of questions:
  generating questions again no longer records only the new ones, and a run
  that clears the source's text no longer sets it to 0.
- Serve capture reviews at `/projects/{project_id}/capture-reviews`. Report missing
  Capture engines as `capture_requirement_unavailable` and failed reviews as
  `capture_review_failed` with their stored cause.
- Record extraction provenance at publication and mark historical projections
  `reconstructed`. Review ingestion IDs come from Capture when available.
- Return the Desktop runtime installation release identity as `artifact`.
- Define the public unsigned Windows alpha release contract.
- Bundle the backend runtime and move WindowsML OCR to a verified release
  download.

Pending before the public Alpha release:

- Complete local runtime/model onboarding and provider attribution evidence.
- Complete resumable sessions, cancellation, and visible polling recovery.
- Pass installer-content, fresh-install, SBOM/license, and recorded hardware
  acceptance gates.
